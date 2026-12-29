import {
  CATEGORIES, CYCLES, DEFAULT_LEAD_DAYS, addDays, compare, compareBill, expectedAt, isISODate, latestBill,
  newId, normalizeData, parseAmount, reminders, sortedBills, summarize, toISO, yearlyImpact,
} from './model.js';
import * as store from './store.js';
import { buildICS } from './ics.js';
import { glyphs, icons } from './icons.js';
import { createMotion } from './motion.js';
import { choose, openSheet, setError } from './sheet.js';

const stage = document.getElementById('stage');
const rootScreen = document.getElementById('root');
const detailScreen = document.getElementById('detail');
const dock = document.getElementById('dock');
const toastBox = document.getElementById('toast');

const BACKUP_KEY = 'fixed-bills.last-backup';
const CHART_BARS = 8;
const RANGE = 30; // percent at which the comparison marks are full; the dial has one tick per percent

let today = toISO(new Date());
const state = { tab: 'services', serviceId: null, billId: null };

// ---------- formatting ----------

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const plainMoney = (n) => {
  const fraction = Number.isInteger(n) ? 0 : 2;
  return `₪${n.toLocaleString('en-US', { minimumFractionDigits: fraction, maximumFractionDigits: fraction })}`;
};
const money = (n) => `<bdi dir="ltr" class="num">${plainMoney(n)}</bdi>`;

const formatter = (options) => new Intl.DateTimeFormat('he-IL', { ...options, timeZone: 'UTC' });
const dayMonth = formatter({ day: 'numeric', month: 'long' });
const dayMonthYear = formatter({ day: 'numeric', month: 'long', year: 'numeric' });
const shortMonth = formatter({ month: 'short' });
const asDate = (iso) => new Date(`${iso}T00:00:00Z`);
const fmtDate = (iso) => (iso.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear).format(asDate(iso));

function relativeDays(n) {
  if (n === 0) return 'היום';
  if (n === 1) return 'מחר';
  if (n === -1) return 'אתמול';
  if (n === 2) return 'בעוד יומיים';
  if (n === -2) return 'לפני יומיים';
  // Hard spaces: a lone last word never drops to its own line.
  return n > 0 ? `בעוד\u00a0${n}\u00a0ימים` : `לפני\u00a0${-n}\u00a0ימים`;
}

function deltaText(c) {
  if (c.state === 'same') return 'ללא שינוי';
  return `${money(Math.abs(c.diff))} ${c.diff > 0 ? 'יותר' : 'פחות'}`;
}
const percentText = (c) =>
  c.pct == null || c.state === 'same' || Math.abs(c.pct) >= 1000 ? '' : `<bdi dir="ltr" class="num">${c.pct > 0 ? '+' : '−'}${Math.round(Math.abs(c.pct))}%</bdi>`;

function versusExpected(c) {
  if (c.state === 'same') return 'כמו המחיר הצפוי';
  return `${deltaText(c)} מהצפוי`;
}

/** Headline amount; long numbers step down a size instead of wrapping. */
const headline = (n) => `<p class="total ${plainMoney(n).length > 7 ? 'long' : ''}">${money(n)}</p>`;

const tile = (category) => `<span class="tile" data-category="${category}">${glyphs[category]}</span>`;

const versusPrevious = (c) => (c.state === 'same' ? 'כמו החשבונית הקודמת' : `${deltaText(c)} מהקודמת`);

/** Signed distance from the base in whole percents, from -RANGE to RANGE. */
function offset(c) {
  if (!c || c.state === 'same') return 0;
  if (c.pct == null) return RANGE;
  return Math.sign(c.pct) * Math.max(1, Math.min(RANGE, Math.round(Math.abs(c.pct))));
}

/** Small mark for lists. Like any number line it grows to the right, in Hebrew too. */
function meter(c) {
  if (!c) return '';
  return `<span class="meter ${c.state}" style="--share:${(Math.abs(offset(c)) / RANGE).toFixed(3)}" aria-hidden="true"><i></i></span>`;
}

const TICKS = Array.from({ length: RANGE * 2 + 1 }, (_, i) => i - RANGE);

/** The signature: a utility-meter dial. The top tick is the expected price, each tick is 1% away from it. */
function gauge(c, body, extra = '') {
  const n = offset(c);
  const ticks = TICKS.map((t) => {
    const size = t === 0 ? 'mid' : t % 10 === 0 ? 'major' : '';
    const end = t === 0 ? 34 : t % 10 === 0 ? 27 : 23;
    return `<line data-t="${t}" class="${size} ${isLit(t, n) ? 'on' : ''}" style="--i:${Math.abs(t)}"
      x1="160" y1="10" x2="160" y2="${end}" transform="rotate(${(t * 3.1).toFixed(1)} 160 160)"/>`;
  }).join('');
  return `<div class="gauge ${c?.state ?? 'none'} ${extra}">
    <svg viewBox="0 0 320 172" aria-hidden="true">${ticks}</svg>
    <div class="gauge-body">${body}</div>
  </div>`;
}

const isLit = (tick, n) => tick !== 0 && Math.sign(tick) === Math.sign(n) && Math.abs(tick) <= Math.abs(n);

/** Moves an existing dial, so that ticks light up one by one while an amount is typed. */
function setGauge(element, c) {
  const n = offset(c);
  element.classList.remove('over', 'under', 'same', 'none');
  element.classList.add(c?.state ?? 'none');
  element.querySelectorAll('line').forEach((l) => l.classList.toggle('on', isLit(Number(l.dataset.t), n)));
}

// ---------- screens ----------

const screen = (title, content, lead = '') => `
  <header class="bar">${lead}<span class="bar-title" aria-hidden="true">${title}</span></header>
  <main class="content"><h1>${title}</h1>${content}</main>`;

function rowComparison(service) {
  const bill = latestBill(service);
  if (!bill) return null;
  const c = compareBill(service, bill);
  return c.expected ?? c.previous;
}

function serviceRow(service) {
  const bill = latestBill(service);
  const c = rowComparison(service);
  const amount = bill ? bill.amount : expectedAt(service, today);
  const sub = [service.provider, service.cycle > 1 ? CYCLES[service.cycle] : ''].filter(Boolean).map(esc).join(', ');
  return `<li><button type="button" class="row service" data-action="open" data-id="${service.id}">
    ${tile(service.category)}
    <span class="row-main"><span class="row-name">${esc(service.name)}</span>${sub ? `<span class="row-sub">${sub}</span>` : ''}</span>
    <span class="row-end">
      <span class="row-amount">${amount == null ? '' : money(amount)}</span>
      <span class="row-delta ${c?.state ?? ''}">${c ? deltaText(c) : bill ? 'חשבונית ראשונה' : 'אין חשבונית'}</span>
    </span>
    ${meter(c)}
  </button></li>`;
}

function attentionText({ service, status, days, daysToEnd }) {
  const { endDate, nextPrice } = service.plan;
  if (status === 'ended') {
    return nextPrice == null
      ? `החבילה נגמרה ב-${fmtDate(endDate)}`
      : `החבילה נגמרה ב-${fmtDate(endDate)}, המחיר עכשיו ${money(nextPrice)}`;
  }
  if (status === 'due') {
    return `הגיע הזמן להתקשר. החבילה נגמרת ${relativeDays(daysToEnd)}`;
  }
  return `להתקשר ב-${fmtDate(service.plan.contactDate)}, ${relativeDays(days)}`;
}

function themeButton() {
  const night = billsTheme.resolved() === 'dark';
  return `<button type="button" class="round" data-action="flip-theme" aria-label="${night ? 'מעבר למצב יום' : 'מעבר למצב לילה'}">${night ? icons.light : icons.dark}</button>`;
}

function installNotice() {
  // navigator.standalone exists only on iOS: false means a regular Safari tab.
  if (navigator.standalone !== false) return '';
  return `<section class="notice">
    <h2>להתקין לפני שמתחילים</h2>
    <p>ב-Safari: כפתור השיתוף, ואז ״הוספה למסך הבית״. מה שמזינים כאן בדפדפן לא עובר לאפליקציה המותקנת.</p>
  </section>`;
}

function servicesScreen() {
  const { services } = store.getData();
  if (!services.length) {
    const starters = ['electricity', 'water', 'gas', 'internet', 'mobile', 'tv', 'arnona', 'building', 'insurance', 'subscription', 'other'];
    return screen('שירותים', `
      ${installNotice()}
      <p class="lead">בוחרים שירות, מזינים כמה הוא אמור לעלות, ומשווים כל חשבונית שמגיעה.</p>
      <ul class="starters">${starters.map((key) => `
        <li><button type="button" data-action="new-service" data-category="${key}">
          ${tile(key)}<span>${CATEGORIES[key].label}</span>
        </button></li>`).join('')}</ul>`, themeButton());
  }
  const sum = summarize(services, today);
  const urgent = reminders(services, today).filter((r) => r.status !== 'later');
  const mixed = services.some((s) => s.cycle > 1);
  return screen('שירותים', `
    ${installNotice()}
    <section class="summary" aria-label="סיכום חודשי">
      ${gauge(sum.comparison, `
        <p class="gauge-label">בממוצע לחודש</p>
        ${sum.counted ? headline(Math.round(sum.total)) : '<p class="total">—</p>'}
        ${sum.comparison ? `<p class="gauge-delta">${versusExpected({ ...sum.comparison, diff: Math.round(sum.comparison.diff) })}</p>` : ''}`)}
    </section>
    ${urgent.length ? `<h2 class="group-title">דורש טיפול</h2>
      <ul class="group">${urgent.map((r) => `
        <li><button type="button" class="row" data-action="open" data-id="${r.service.id}">
          ${tile(r.service.category)}
          <span class="row-main"><span class="row-name">${esc(r.service.name)}</span>
          <span class="row-sub ${r.status === 'soon' ? '' : 'alert'}">${attentionText(r)}</span></span>
          <span class="chevron">${icons.forward}</span>
        </button></li>`).join('')}</ul>` : ''}
    <h2 class="group-title">החשבונית האחרונה</h2>
    <ul class="group">${services.map(serviceRow).join('')}
      <li><button type="button" class="row link" data-action="new-service">הוספת שירות</button></li>
    </ul>
    <p class="footnote">הקו באמצע הוא המחיר הצפוי, וכל שנתה במחוון היא 1% ממנו.${mixed ? ' בסכום לחודש, חיוב דו-חודשי או ארוך יותר מחולק לפי מספר החודשים.' : ''}</p>`, themeButton());
}

function planActions(r) {
  const { service, status } = r;
  const { contactDate, nextPrice } = service.plan;
  const id = `data-id="${service.id}"`;
  return `<div class="actions">
    ${service.phone ? `<a class="pill primary" href="tel:${esc(service.phone.replace(/[^\d+*#]/g, '').replaceAll('#', '%23'))}">התקשרות</a>` : ''}
    ${contactDate >= today ? `<button type="button" class="pill" data-action="calendar" ${id}>הוספה ליומן</button>` : ''}
    <button type="button" class="pill" data-action="edit-service" ${id}>עדכון חבילה</button>
    ${status === 'ended' && nextPrice != null ? `<button type="button" class="pill" data-action="accept-price" ${id}>להישאר במחיר החדש</button>` : ''}
  </div>`;
}

function planFacts(service) {
  const { endDate, contactDate, nextPrice } = service.plan;
  const impact = yearlyImpact(service);
  const price = (label, value, tone = '') => `<div class="${tone}"><dt>${label}</dt><dd>${value}</dd></div>`;
  return `<dl class="prices">
      ${service.expected == null ? '' : price('בחבילה', money(service.expected))}
      ${price('אחרי הסיום', nextPrice == null ? 'לא ידוע' : money(nextPrice))}
      ${impact ? price(impact > 0 ? 'תוספת בשנה' : 'חיסכון בשנה', money(Math.abs(impact)), impact > 0 ? 'over' : 'under') : ''}
    </dl>
    <dl class="facts">
      <div class="fact"><dt>ליצור קשר עד</dt><dd>${fmtDate(contactDate)}</dd></div>
      <div class="fact"><dt>סיום החבילה</dt><dd>${fmtDate(endDate)}</dd></div>
    </dl>`;
}

function remindersScreen() {
  const list = reminders(store.getData().services, today);
  if (!list.length) {
    return screen('תזכורות', `<div class="empty">
      <p class="empty-title">אין חבילות עם תאריך סיום</p>
      <p>כשמוסיפים לשירות תאריך סיום, התזכורת ליצור קשר עם הספק מופיעה כאן.</p>
    </div>`);
  }
  return screen('תזכורות', `<ul class="cards">${list.map((r) => `
    <li class="card">
      <button type="button" class="row" data-action="open" data-id="${r.service.id}">
        ${tile(r.service.category)}
        <span class="row-main"><span class="row-name">${esc(r.service.name)}</span>
        <span class="row-sub ${r.status === 'due' || r.status === 'ended' ? 'alert' : ''}">${attentionText(r)}</span></span>
        <span class="chevron">${icons.forward}</span>
      </button>
      ${planFacts(r.service)}
      ${planActions(r)}
    </li>`).join('')}</ul>`);
}

function settingsScreen() {
  const last = localStorage.getItem(BACKUP_KEY);
  const count = store.getData().services.length;
  return screen('הגדרות', `
    ${installNotice()}
    <h2 class="group-title">תצוגה</h2>
    <div class="segments" role="radiogroup" aria-label="תצוגה">${[['light', 'יום'], ['dark', 'לילה'], ['auto', 'אוטומטי']].map(([key, label]) => `
      <button type="button" role="radio" aria-checked="${billsTheme.choice() === key}" data-action="set-theme" data-theme-choice="${key}">${icons[key]}<span>${label}</span></button>`).join('')}
    </div>
    <p class="footnote">במצב אוטומטי האפליקציה מתחלפת יחד עם ה-iPhone.</p>
    <h2 class="group-title">גיבוי</h2>
    <ul class="group">
      <li><button type="button" class="row link" data-action="backup" ${count ? '' : 'disabled'}>שמירת גיבוי לקובץ</button></li>
      <li><button type="button" class="row link" data-action="restore">שחזור מגיבוי</button></li>
    </ul>
    <p class="footnote">הנתונים שמורים רק במכשיר הזה. ${isISODate(last) ? `גיבוי אחרון: ${fmtDate(last)}.` : 'עוד לא נשמר גיבוי.'}</p>
    <ul class="group">
      <li><button type="button" class="row link destructive" data-action="erase" ${count ? '' : 'disabled'}>מחיקת כל הנתונים</button></li>
    </ul>`);
}

function chart(service, bills, selected) {
  if (bills.length < 2) return '';
  const shown = bills.slice(0, CHART_BARS).reverse();
  const base = expectedAt(service, bills[0].date);
  const max = Math.max(...shown.map((b) => b.amount), base ?? 0) || 1;
  return `<div class="chart" role="group" aria-label="חשבוניות אחרונות, מהישנה לחדשה">
    <div class="plot">
      ${base == null ? '' : `<span class="baseline" style="--at:${(base / max).toFixed(4)}"></span>`}
      ${shown.map((b) => `<button type="button" class="column" data-action="select-bill" data-bill="${b.id}"
        aria-pressed="${b.id === selected.id}" aria-label="${fmtDate(b.date)}, ${plainMoney(b.amount)}">
        <span class="column-area"><i style="--h:${(b.amount / max).toFixed(4)}"></i></span>
        <span class="column-label">${shortMonth.format(asDate(b.date))}</span>
      </button>`).join('')}
    </div>
    ${base == null ? '' : `<p class="chart-key"><i></i>המחיר הצפוי, ${money(base)}</p>`}
  </div>`;
}

function comparisonRow(label, c, detail) {
  return `<div class="fact"><dt>${label}<small>${detail}</small></dt>
    <dd class="${c.state}">${deltaText(c)} <span class="percent">${percentText(c)}</span></dd></div>`;
}

function detailView(service) {
  const bills = sortedBills(service);
  const selected = bills.find((b) => b.id === state.billId) ?? bills[0];
  const reminder = reminders([service], today)[0];
  const expected = expectedAt(service, today);
  const lead = `<button type="button" class="text-button back" data-action="back">${icons.back}<span>חזרה</span></button>
    <button type="button" class="text-button edit" data-action="edit-service" data-id="${service.id}">עריכה</button>`;

  let hero;
  if (selected) {
    const c = compareBill(service, selected);
    const lines = [
      c.expected && comparisonRow('מול הצפוי', c.expected, money(c.expected.base)),
      c.previous && comparisonRow('מול הקודמת', c.previous, `${money(c.previous.base)}, ${fmtDate(c.previous.bill.date)}`),
      c.yearAgo && comparisonRow('מול שנה קודמת', c.yearAgo, `${money(c.yearAgo.base)}, ${fmtDate(c.yearAgo.bill.date)}`),
    ].filter(Boolean);
    hero = `<section class="card bill-card">
      ${gauge(c.expected ?? c.previous, `
        <p class="gauge-label">${fmtDate(selected.date)}</p>
        ${headline(selected.amount)}
        <p class="gauge-delta">${c.expected ? versusExpected(c.expected) : c.previous ? versusPrevious(c.previous) : 'חשבונית ראשונה'}</p>`)}
      ${lines.length ? `<dl class="facts">${lines.join('')}</dl>` : '<p class="hint">בחשבונית הבאה תופיע כאן השוואה.</p>'}
      ${chart(service, bills, selected)}
    </section>`;
  } else {
    hero = `<section class="card bill-card">
      ${gauge(null, `<p class="gauge-label">מחיר צפוי</p>
        ${expected == null ? '<p class="total long">לא הוגדר</p>' : headline(expected)}`)}
      <p class="hint">${expected == null ? 'מזינים את החשבונית הראשונה, והבאות יושוו אליה.' : 'מזינים חשבונית ורואים מיד אם היא תואמת.'}</p>
      <div class="actions"><button type="button" class="pill primary" data-action="new-bill">הוספת חשבונית</button></div>
    </section>`;
  }

  const meta = [service.provider, CYCLES[service.cycle]].filter(Boolean).map(esc).join(', ');
  return `
    <header class="bar">${lead}<span class="bar-title" aria-hidden="true">${esc(service.name)}</span></header>
    <main class="content">
      <div class="title-row">${tile(service.category)}<div><h1>${esc(service.name)}</h1><p>${meta}</p></div></div>
      ${hero}
      <h2 class="group-title">חבילה</h2>
      ${reminder
        ? `<section class="card">${reminder.status === 'later' ? '' : `<p class="plan-status ${reminder.status === 'soon' ? '' : 'alert'}">${attentionText(reminder)}</p>`}
            ${planFacts(service)}${planActions(reminder)}</section>`
        : `<ul class="group"><li><button type="button" class="row link" data-action="add-plan" data-id="${service.id}">הוספת תאריך סיום לחבילה</button></li></ul>`}
      ${bills.length ? `<h2 class="group-title">כל החשבוניות</h2>
        <ul class="group">${bills.map((b) => `<li><button type="button" class="row bill" data-action="edit-bill" data-bill="${b.id}">
          <span class="row-main">${fmtDate(b.date)}</span>${money(b.amount)}<span class="chevron">${icons.forward}</span>
        </button></li>`).join('')}</ul>` : ''}
    </main>`;
}

// ---------- rendering and navigation ----------

const SCREENS = { services: servicesScreen, reminders: remindersScreen, settings: settingsScreen };
const TABS = [['services', 'שירותים'], ['reminders', 'תזכורות'], ['settings', 'הגדרות']];

function paint(element, html) {
  const { scrollTop } = element;
  element.innerHTML = html;
  element.scrollTop = scrollTop;
  updateBar(element);
}

function updateBar(element) {
  element.classList.toggle('scrolled', element.scrollTop > 44);
}
for (const el of [rootScreen, detailScreen]) el.addEventListener('scroll', () => updateBar(el), { passive: true });

dock.innerHTML = `
  <nav class="tabs" aria-label="ניווט ראשי"><span class="tab-pill" aria-hidden="true"></span>${TABS.map(([key, label]) => `
    <button type="button" data-action="tab" data-tab="${key}">${icons[key]}<span>${label}</span></button>`).join('')}</nav>
  <button type="button" class="add" data-action="add">${icons.plus}</button>`;

/** Updates the dock in place, so that the selection slides from tab to tab. */
function renderDock() {
  const { services } = store.getData();
  const urgent = reminders(services, today).filter((r) => r.status !== 'later').length;
  dock.style.setProperty('--tab', TABS.findIndex(([key]) => key === state.tab));
  dock.querySelectorAll('[data-tab]').forEach((button) => {
    if (button.dataset.tab === state.tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  dock.querySelector('.badge')?.remove();
  if (urgent) {
    dock.querySelector('[data-tab=reminders]').insertAdjacentHTML('beforeend',
      `<b class="badge"><span class="sr-only">דורשות טיפול: </span>${urgent}</b>`);
  }
  dock.querySelector('.add').setAttribute('aria-label', services.length ? 'הוספת חשבונית' : 'הוספת שירות');
}

function render() {
  paint(rootScreen, SCREENS[state.tab]());
  const service = state.serviceId && store.getService(state.serviceId);
  if (service) paint(detailScreen, detailView(service));
  renderDock();
}

const push = createMotion((x) => {
  // The new screen arrives from the left, as in every right-to-left iOS app.
  const width = stage.clientWidth;
  detailScreen.style.transform = x ? `translate3d(${-x}px, 0, 0)` : '';
  rootScreen.style.transform = x < width ? `translate3d(${(width - x) * 0.25}px, 0, 0)` : '';
});

function showDetail(id, animate = true) {
  const wasHidden = detailScreen.hidden;
  state.serviceId = id;
  state.billId = null;
  detailScreen.hidden = false;
  paint(detailScreen, detailView(store.getService(id)));
  detailScreen.scrollTop = 0;
  updateBar(detailScreen);
  rootScreen.inert = true;
  if (wasHidden) push.set(stage.clientWidth);
  if (animate) push.to(0, { response: 0.38 });
  else push.set(0);
}

function hideDetail(animate = true) {
  if (!state.serviceId) return;
  const id = state.serviceId;
  state.serviceId = null;
  rootScreen.inert = false;
  const finish = () => {
    detailScreen.hidden = true;
    detailScreen.innerHTML = '';
    rootScreen.style.transform = '';
  };
  if (animate) push.to(stage.clientWidth, { response: 0.36, onDone: finish });
  else { push.set(stage.clientWidth); finish(); }
  rootScreen.querySelector(`[data-action=open][data-id="${id}"]`)?.focus({ preventScroll: true });
}

function applyRoute(animate) {
  const [, name, id] = location.hash.split('/');
  if (name === 'service' && store.getService(id)) {
    if (state.serviceId !== id) showDetail(id, animate);
    return;
  }
  hideDetail(animate);
  const tab = Object.hasOwn(SCREENS, name ?? '') ? name : 'services';
  if (tab !== state.tab) {
    state.tab = tab;
    render();
    rootScreen.scrollTop = 0;
  }
}

function openService(id) {
  history.pushState({ pushed: true }, '', `#/service/${id}`);
  applyRoute(true);
}

function goBack() {
  if (history.state?.pushed) return history.back();
  history.replaceState(null, '', `#/${state.tab}`);
  applyRoute(true);
}

function openTab(tab) {
  if (tab === state.tab && !state.serviceId) {
    rootScreen.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  history.replaceState(null, '', `#/${tab}`);
  applyRoute(tab === state.tab);
}

// Safari animates its own edge swipe; animating again would play the transition twice.
addEventListener('popstate', (e) => applyRoute(!e.hasUAVisualTransition));

// ---------- feedback ----------

let toastTimer;
function toast(message, undo) {
  clearTimeout(toastTimer);
  toastBox.innerHTML = `<div class="toast"><span></span>${undo ? '<button type="button">ביטול הפעולה</button>' : ''}</div>`;
  toastBox.querySelector('span').textContent = message;
  if (undo) {
    toastBox.querySelector('button').onclick = () => {
      toastBox.innerHTML = '';
      undo();
    };
  }
  toastTimer = setTimeout(() => { toastBox.innerHTML = ''; }, undo ? 7000 : 3000);
}

function save(change) {
  try {
    store.update(change);
    return true;
  } catch {
    toast('השמירה נכשלה. כדאי לפנות מקום במכשיר ולנסות שוב.');
    return false;
  }
}

// ---------- forms ----------

const options = (entries, selected) =>
  entries.map(([value, label]) => `<option value="${value}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`).join('');

const field = (label, control) => `<label class="field"><span class="field-label">${label}</span>${control}</label>`;
const amountInput = (name, value) =>
  `<input name="${name}" inputmode="decimal" dir="ltr" placeholder="₪" value="${value ?? ''}" enterkeyhint="done" />`;

/** Reads an optional or required amount; marks the field when the text is not a number. */
function readAmount(form, name, { required = false } = {}) {
  const raw = form.elements[name].value.trim();
  if (!raw && !required) return { ok: true, value: null };
  const value = parseAmount(raw);
  if (value == null) setError(form, name, raw ? 'מזינים מספר, למשל 129.90' : 'חסר סכום');
  return { ok: value != null, value };
}

function serviceForm({ service = null, category = null, withPlan = false } = {}) {
  const cat = service?.category ?? category ?? 'electricity';
  // After a package ended its follow-up price is the real one, so that is what gets edited.
  const expected = service ? expectedAt(service, today) : null;
  const plan = service?.plan;
  const limited = Boolean(plan) || withPlan;
  let cycleTouched = Boolean(service);
  let contactTouched = Boolean(plan);
  let lastCategory = cat;

  const showPlan = (form) => { form.querySelector('[data-plan]').hidden = !form.elements.limited.checked; };

  openSheet({
    title: service ? 'עריכת שירות' : 'שירות חדש',
    save: 'שמירת השירות',
    body: `
      <div class="fields">
        ${field('סוג', `<select name="category">${options(Object.entries(CATEGORIES).map(([k, v]) => [k, v.label]), cat)}</select>`)}
        ${field('שם', `<input name="name" maxlength="60" value="${esc(service?.name ?? CATEGORIES[cat].label)}" />`)}
        ${field('ספק', `<input name="provider" maxlength="60" placeholder="לא חובה" value="${esc(service?.provider ?? '')}" />`)}
        ${field('טלפון', `<input name="phone" type="tel" dir="ltr" maxlength="24" placeholder="לא חובה" value="${esc(service?.phone ?? '')}" />`)}
      </div>
      <div class="fields">
        ${field('מחיר צפוי', amountInput('expected', expected))}
        ${field('חיוב', `<select name="cycle">${options(Object.entries(CYCLES), service?.cycle ?? CATEGORIES[cat].cycle)}</select>`)}
      </div>
      <p class="footnote">המחיר לחיוב אחד. כל חשבונית תושווה אליו.</p>
      <div class="fields">
        <label class="field"><span class="field-label">החבילה מוגבלת בזמן</span>
          <input type="checkbox" role="switch" class="switch" name="limited" ${limited ? 'checked' : ''} /></label>
        <div data-plan>
          ${field('סיום החבילה', `<input type="date" name="endDate" value="${plan?.endDate ?? ''}" />`)}
          ${field('מחיר אחרי הסיום', amountInput('nextPrice', plan?.nextPrice))}
          ${field('ליצור קשר עד', `<input type="date" name="contactDate" value="${plan?.contactDate ?? ''}" />`)}
        </div>
      </div>
      ${service ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת השירות</button></div>' : ''}`,
    onReady: showPlan,
    onInput(form, target) {
      const f = form.elements;
      if (target.name === 'limited') showPlan(form);
      if (target.name === 'cycle') cycleTouched = true;
      if (target.name === 'contactDate') contactTouched = Boolean(target.value);
      if (target.name === 'category') {
        if (!f.name.value.trim() || f.name.value === CATEGORIES[lastCategory].label) f.name.value = CATEGORIES[target.value].label;
        if (!cycleTouched) f.cycle.value = CATEGORIES[target.value].cycle;
        lastCategory = target.value;
      }
      if (target.name === 'endDate' && !contactTouched && isISODate(target.value)) {
        const lead = addDays(target.value, -DEFAULT_LEAD_DAYS);
        f.contactDate.value = lead < today && target.value >= today ? today : lead;
      }
    },
    async onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      const count = service.bills.length;
      const yes = await choose({
        title: `למחוק את ${service.name}?`,
        message: count ? `גם ${count === 1 ? 'החשבונית שנשמרה תימחק' : `${count} החשבוניות שנשמרו יימחקו`}. אי אפשר לשחזר.` : 'אי אפשר לשחזר.',
        actions: [{ label: 'מחיקת השירות', value: true, destructive: true }],
      });
      if (!yes) return;
      if (save((d) => { d.services = d.services.filter((s) => s.id !== service.id); })) {
        close();
        if (state.serviceId === service.id) goBack();
        toast('השירות נמחק');
      }
    },
    onSave(form) {
      const f = form.elements;
      const name = f.name.value.trim();
      if (!name) setError(form, 'name', 'חסר שם');
      const price = readAmount(form, 'expected');
      let ok = Boolean(name) && price.ok;
      let nextPlan = null;
      if (f.limited.checked) {
        const endDate = f.endDate.value;
        const next = readAmount(form, 'nextPrice');
        ok &&= next.ok;
        if (!isISODate(endDate)) {
          setError(form, 'endDate', 'חסר תאריך סיום');
          ok = false;
        } else {
          const contactDate = f.contactDate.value || addDays(endDate, -DEFAULT_LEAD_DAYS);
          if (contactDate > endDate) {
            setError(form, 'contactDate', 'צריך להיות לפני סיום החבילה');
            ok = false;
          }
          nextPlan = { endDate, contactDate, nextPrice: next.value };
        }
      }
      if (!ok) return false;
      const id = service?.id ?? newId();
      const values = {
        id, name, category: f.category.value, provider: f.provider.value, phone: f.phone.value,
        expected: price.value, cycle: Number(f.cycle.value), plan: nextPlan,
      };
      const saved = save((d) => {
        const existing = d.services.find((s) => s.id === id);
        if (existing) Object.assign(existing, values);
        else d.services.push({ ...values, bills: [] });
      });
      if (!saved) return false;
      if (!service) openService(id);
      toast(service ? 'השינויים נשמרו' : 'השירות נוסף');
      return true;
    },
  });
}

function billForm({ serviceId = null, bill = null } = {}) {
  const { services } = store.getData();
  const chosen = store.getService(serviceId) ?? services[0];

  const preview = (form) => {
    const f = form.elements;
    const dial = form.querySelector('.gauge');
    const note = form.querySelector('.live');
    const amount = parseAmount(f.amount.value);
    const service = store.getService(f.service.value);
    if (amount == null) {
      const expected = expectedAt(service, f.date.value || today);
      setGauge(dial, null);
      note.innerHTML = expected == null ? 'לא הוגדר מחיר צפוי' : `צפוי ${money(expected)}`;
      return;
    }
    const c = compareBill(service, { id: bill?.id, amount, date: f.date.value || today });
    setGauge(dial, c.expected ?? c.previous);
    note.innerHTML = c.expected ? versusExpected(c.expected) : c.previous ? versusPrevious(c.previous) : 'חשבונית ראשונה';
  };

  openSheet({
    title: bill ? 'עריכת חשבונית' : 'חשבונית חדשה',
    save: 'שמירת החשבונית',
    body: `
      ${gauge(null, `<label class="field amount-field"><span class="sr-only">סכום בשקלים</span>
        <span class="amount-box" dir="ltr"><span aria-hidden="true">₪</span>
        <input name="amount" inputmode="decimal" placeholder="0" value="${bill?.amount ?? ''}" enterkeyhint="done" /></span>
      </label>
      <p class="gauge-delta live" aria-live="polite"></p>`, 'entry')}
      <div class="fields">
        ${field('שירות', `<select name="service" ${bill ? 'disabled' : ''}>${options(services.map((s) => [s.id, s.name]), chosen.id)}</select>`)}
        ${field('תאריך', `<input type="date" name="date" value="${bill?.date ?? today}" />`)}
      </div>
      ${bill ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת החשבונית</button></div>' : ''}`,
    onReady(form) {
      preview(form);
      if (!bill) form.elements.amount.focus({ preventScroll: true });
    },
    onInput: preview,
    onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      const owner = chosen.id;
      const removed = save((d) => {
        const s = d.services.find((x) => x.id === owner);
        s.bills = s.bills.filter((b) => b.id !== bill.id);
      });
      if (!removed) return;
      close();
      toast('החשבונית נמחקה', () => save((d) => { d.services.find((s) => s.id === owner)?.bills.push(bill); }));
    },
    onSave(form) {
      const f = form.elements;
      const amount = readAmount(form, 'amount', { required: true });
      const date = f.date.value;
      if (!isISODate(date)) setError(form, 'date', 'חסר תאריך');
      if (!amount.ok || !isISODate(date)) return false;
      const entry = { id: bill?.id ?? newId(), amount: amount.value, date };
      const target = f.service.value;
      const saved = save((d) => {
        const s = d.services.find((x) => x.id === target);
        s.bills = [...s.bills.filter((b) => b.id !== entry.id), entry];
      });
      if (!saved) return false;
      if (state.serviceId === target) {
        state.billId = entry.id;
        render();
      }
      toast('החשבונית נשמרה');
      return true;
    },
  });
}

// ---------- files and calendar ----------

/** Share sheet on phones, regular download elsewhere. Resolves to false when the user cancels. */
async function deliver(file) {
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (error) {
      if (error.name === 'AbortError') return false;
    }
  }
  const url = URL.createObjectURL(file);
  const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

async function addToCalendar(service) {
  const { contactDate, endDate, nextPrice } = service.plan;
  const title = `לעדכן חבילה: ${service.name}${service.provider ? `, ${service.provider}` : ''}`;
  const where = await choose({
    title: 'לאיזה יומן להוסיף?',
    message: `${fmtDate(contactDate)} בשעה 10:00, עם התראה.`,
    actions: [{ label: 'היומן של iPhone', value: 'file' }, { label: 'Google Calendar', value: 'google' }],
  });
  if (where === 'google') {
    const day = contactDate.replaceAll('-', '');
    const query = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${day}T100000/${day}T101500` });
    window.open(`https://calendar.google.com/calendar/render?${query}`, '_blank', 'noopener');
  } else if (where === 'file') {
    const description = [
      `החבילה נגמרת ב-${dayMonthYear.format(asDate(endDate))}.`,
      service.expected != null && `מחיר היום: ${plainMoney(service.expected)}.`,
      nextPrice != null && `מחיר אחרי הסיום: ${plainMoney(nextPrice)}.`,
      service.phone && `טלפון: ${service.phone}`,
    ].filter(Boolean).join('\n');
    const ics = buildICS({ uid: `${service.id}-${contactDate}@fixed-bills`, date: contactDate, title, description });
    await deliver(new File([ics], 'reminder.ics', { type: 'text/calendar' }));
  }
}

async function backup() {
  const file = new File([JSON.stringify(store.getData(), null, 2)], `bills-backup-${today}.json`, { type: 'application/json' });
  if (!(await deliver(file))) return;
  localStorage.setItem(BACKUP_KEY, today);
  render();
}

function restore() {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    let incoming;
    try {
      incoming = normalizeData(JSON.parse(await input.files[0].text()));
    } catch {
      toast('הקובץ אינו גיבוי של האפליקציה');
      return;
    }
    const current = store.getData().services.length;
    const yes = await choose({
      title: 'לשחזר מהגיבוי?',
      message: `בגיבוי ${incoming.services.length} שירותים.${current ? ` הם יחליפו את ${current} השירותים שבמכשיר.` : ''}`,
      actions: [{ label: 'שחזור', value: true, destructive: current > 0 }],
    });
    if (yes && save(() => incoming)) toast('הגיבוי שוחזר');
  };
  input.click();
}

async function erase() {
  const yes = await choose({
    title: 'למחוק את כל הנתונים?',
    message: 'כל השירותים והחשבוניות יימחקו מהמכשיר. אפשר לשחזר רק מקובץ גיבוי.',
    actions: [{ label: 'מחיקת הכול', value: true, destructive: true }],
  });
  if (yes && save(() => ({ services: [] }))) toast('הנתונים נמחקו');
}

// ---------- actions ----------

const actions = {
  tab: (d) => openTab(d.tab),
  open: (d) => openService(d.id),
  back: goBack,
  add: () => (store.getData().services.length ? billForm({ serviceId: state.serviceId }) : serviceForm()),
  'new-service': (d) => serviceForm({ category: d.category }),
  'edit-service': (d) => serviceForm({ service: store.getService(d.id) }),
  'add-plan': (d) => serviceForm({ service: store.getService(d.id), withPlan: true }),
  'new-bill': () => billForm({ serviceId: state.serviceId }),
  'edit-bill': (d) => billForm({
    serviceId: state.serviceId,
    bill: store.getService(state.serviceId).bills.find((b) => b.id === d.bill),
  }),
  'select-bill': (d) => {
    state.billId = d.bill;
    paint(detailScreen, detailView(store.getService(state.serviceId)));
    detailScreen.querySelector(`.column[data-bill="${d.bill}"]`)?.focus({ preventScroll: true });
  },
  'accept-price': (d) => {
    const saved = save((data) => {
      const s = data.services.find((x) => x.id === d.id);
      s.expected = s.plan.nextPrice;
      s.plan = null;
    });
    if (saved) toast('המחיר הצפוי עודכן');
  },
  'flip-theme': () => billsTheme.set(billsTheme.resolved() === 'dark' ? 'light' : 'dark', render),
  'set-theme': (d) => billsTheme.set(d.themeChoice, render),
  calendar: (d) => addToCalendar(store.getService(d.id)),
  backup,
  restore,
  erase,
};

stage.addEventListener('click', (e) => {
  const target = e.target.closest('[data-action]');
  if (target) actions[target.dataset.action](target.dataset);
});

document.addEventListener('visibilitychange', () => {
  const now = toISO(new Date());
  if (!document.hidden && now !== today) {
    today = now;
    render();
  }
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);

// ---------- start ----------

store.load();
store.subscribe(render);
render();
applyRoute(false);
if (store.loadFailed) toast('הנתונים השמורים לא נקראו. אפשר לשחזר מגיבוי בהגדרות.');
navigator.storage?.persist?.();

const wantsWorker = location.protocol === 'https:' || new URLSearchParams(location.search).has('sw');
if (wantsWorker) navigator.serviceWorker?.register('sw.js');
