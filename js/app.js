import {
  CATEGORIES, CYCLES, DEFAULT_LEAD_DAYS, GROUPS, KINDS, addDays, addMonths, arranged, backupDue, compare, compareBill, expectedAt, fingerprint, groupOf,
  isISODate, monthSpan, monthsIn, moved, newId, normalizeData, parseAmount, pastPeriods, reminders, renewed, sortedBills, standing, suggestMonths,
  summarize, toISO, validSpan, withOrder, yearEnd, yearlyImpact,
} from './model.js';
import * as store from './store.js';
import { buildICS } from './ics.js';
import { icons } from './icons.js';
import { LIQUIDS, dyeTank, installGlass, pour, setTank, tank, tankSurface, vessel } from './glass.js';
import { createMotion } from './motion.js';
import { enableArranging } from './arrange.js';
import { createTabs } from './tabs.js';
import { choose, clearError, openSheet, setError } from './sheet.js';

const stage = document.getElementById('stage');
const rootScreen = document.getElementById('root');
const detailScreen = document.getElementById('detail');
const dock = document.getElementById('dock');
const toastBox = document.getElementById('toast');

const VERSION = '2.7.0'; // the same as in sw.js
const UPDATED_KEY = 'fixed-bills.updated';
const BACKUP_KEY = 'fixed-bills.last-backup';
const BACKUP_MARK_KEY = 'fixed-bills.backup-mark';
const SINCE_KEY = 'fixed-bills.since';
const CHART_BARS = 8;
const RANGE = 30; // percent at which a vessel is as full, or as low, as it gets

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
const shortMonthYear = formatter({ month: 'short', year: 'numeric' });
const fullDate = formatter({ day: 'numeric', month: 'numeric', year: 'numeric' });
const asDate = (iso) => new Date(`${iso}T00:00:00Z`);
const fmtDate = (iso) => (iso.slice(0, 4) === today.slice(0, 4) ? dayMonth : dayMonthYear).format(asDate(iso));

const monthName = formatter({ month: 'long' });
const monthYear = formatter({ month: 'long', year: 'numeric' });
const monthDate = (m) => asDate(`${m}-01`);

/** The months a bill pays for, or its payment date when they were not filled in. */
function billName({ from, to, date }) {
  if (!from) return fmtDate(date);
  if (from === to) return monthYear.format(monthDate(from));
  const start = (from.slice(0, 4) === to.slice(0, 4) ? monthName : monthYear).format(monthDate(from));
  return `${start} עד ${monthYear.format(monthDate(to))}`;
}
/** Short form for the chart: 10-11. */
const billTag = ({ from, to, date }) => {
  if (!from) return shortMonth.format(asDate(date));
  const [a, b] = [from, to].map((m) => Number(m.slice(5)));
  return `<bdi dir="ltr">${from === to ? a : `${a}-${b}`}</bdi>`;
};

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

/** What a comparison is made with: when equal, when different, and as a row label. */
const AGAINST = {
  expected: ['כמו המחיר שסוכם', 'מהמחיר שסוכם', 'המחיר שסוכם'],
  estimate: ['כמו הסכום המשוער', 'מהמשוער', 'הסכום המשוער'],
  previous: ['כמו החשבונית הקודמת', 'מהקודמת', 'החשבונית הקודמת'],
  yearAgo: ['כמו בשנה שעברה', 'מהשנה שעברה', 'השנה שעברה'],
  period: ['כמו בתקופה הקודמת', 'מהתקופה הקודמת', 'התקופה הקודמת'],
};
const versus = (c) => (c.state === 'same' ? AGAINST[c.against][0] : `${deltaText(c)} ${AGAINST[c.against][1]}`);
const perMonth = (amount, months) => `${money(Math.round(amount / months))} לחודש`;

/** Headline amount; long numbers step down a size instead of wrapping. */
const headline = (n) => {
  const { length } = plainMoney(n);
  return `<p class="total ${length > 8 ? 'longer' : length > 6 ? 'long' : ''}">${money(n)}</p>`;
};

/** Signed distance from the base in whole percents, from -RANGE to RANGE; null when there is no base. */
function offset(c) {
  if (!c) return null;
  if (c.state === 'same') return 0;
  if (c.pct == null) return RANGE;
  return Math.sign(c.pct) * Math.max(1, Math.min(RANGE, Math.round(Math.abs(c.pct))));
}

/** The vessel of a service, filled by what it costs now. */
function serviceVessel(service, line = false) {
  const { amount, bill, main } = standing(service, today);
  return vessel(service.category, { percent: offset(main), empty: amount == null || (service.kind === 'usage' && !bill), line });
}

// ---------- screens ----------

const screen = (title, content, lead = '') => `
  <header class="bar">${lead}<span class="bar-title" aria-hidden="true">${title}</span></header>
  <main class="content"><h1>${title}</h1>${content}</main>`;

/** One line under the amount: a package that needs a call comes before the price difference. */
function serviceNote(service, { amount, bill, main }) {
  const reminder = reminders([service], today)[0];
  const isTerm = service.kind === 'term';
  let price;
  if (amount == null) price = service.kind === 'usage' ? 'אין חשבונית' : 'חסר מחיר';
  else if (service.kind === 'usage' && !bill) price = 'סכום משוער';
  else if (service.kind === 'fixed' && !bill) price = 'מחיר קבוע';
  else if (main) price = deltaText(main);
  else price = isTerm ? `עד ${shortMonthYear.format(asDate(service.plan.endDate))}` : 'חשבונית ראשונה';
  if (!reminder || reminder.status === 'later') return `<span class="service-note ${main?.state ?? ''}">${price}</span>`;
  const plan = reminder.status === 'ended' ? (isTerm ? 'התקופה נגמרה' : 'החבילה נגמרה')
    : reminder.status === 'due' ? (isTerm ? 'זמן לחדש' : 'להתקשר עכשיו') : `נגמר ${relativeDays(reminder.daysToEnd)}`;
  return `<span class="service-note over">${plan}<span class="sr-only">, ${price}</span></span>`;
}

function serviceTile(service) {
  const now = standing(service, today);
  const { amount, bill } = now;
  return `<li><button type="button" class="service" data-action="open" data-id="${service.id}">
    ${serviceVessel(service, true)}
    <span class="service-name">${esc(service.name)}</span>
    <span class="service-amount ${service.kind === 'usage' && !bill ? 'pending' : ''} ${amount != null && plainMoney(amount).length > 7 ? 'long' : ''}">${amount == null ? '' : money(amount)}</span>
    ${serviceNote(service, now)}
  </button></li>`;
}

const periodWord = (service) => (service.kind === 'term' ? 'התקופה' : 'החבילה');

function attentionText({ service, status, days, daysToEnd }) {
  const what = periodWord(service);
  const { endDate, nextPrice } = service.plan;
  if (status === 'ended') {
    return nextPrice == null
      ? `${what} נגמרה ב-${fmtDate(endDate)}`
      : `החבילה נגמרה ב-${fmtDate(endDate)}, המחיר עכשיו ${money(nextPrice)}`;
  }
  if (status === 'due') {
    return `${service.kind === 'term' ? 'הגיע הזמן לחדש' : 'הגיע הזמן להתקשר'}. ${what} נגמרת ${relativeDays(daysToEnd)}`;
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
  const services = arranged(store.getData(), today);
  if (!services.length) {
    const starters = ['electricity', 'water', 'gas', 'internet', 'mobile', 'tv', 'arnona', 'building', 'car', 'health', 'subscription', 'other'];
    return screen('שירותים', `
      ${installNotice()}
      <p class="lead">בוחרים שירות, מזינים כמה הוא אמור לעלות, ומשווים כל חשבונית שמגיעה.</p>
      <ul class="starters">${starters.map((key) => `
        <li><button type="button" data-action="new-service" data-category="${key}">
          ${vessel(key)}<span>${CATEGORIES[key].label}</span>
        </button></li>`).join('')}</ul>`, themeButton());
  }
  const sum = summarize(services, today);
  const mixed = services.some((s) => s.kind === 'term' || s.cycle > 1);
  return screen('שירותים', `
    ${installNotice()}
    <section aria-label="סיכום חודשי">
      ${tank('total', offset(sum.comparison), `
        <p class="tank-label">בממוצע לחודש</p>
        ${sum.counted ? headline(Math.round(sum.total)) : '<p class="total">—</p>'}
        ${sum.comparison ? `<p class="tank-note">${sum.comparison.state === 'same' ? 'כמו הרגיל' : `${deltaText({ ...sum.comparison, diff: Math.round(sum.comparison.diff) })} מהרגיל`}</p>` : ''}`)}
    </section>
    <h2 class="sr-only">כמה עולה כל שירות</h2>
    <ul class="shelf">${services.map(serviceTile).join('')}
      <li><button type="button" class="service new" data-action="new-service"><span class="vessel">${icons.plus}</span><span class="service-name">הוספת שירות</span></button></li>
    </ul>
    ${services.length > 1 ? '<p class="footnote">כדי להזיז סמל, לוחצים עליו לחיצה ארוכה וגוררים.</p>' : ''}
    <p class="footnote">הקו המקווקו הוא הסכום הרגיל: המחיר שסוכם, ובחשבון לפי שימוש אותה עונה בשנה שעברה או החשבונית הקודמת. נוזל שעבר אותו נצבע באדום.${mixed ? ' בסכום לחודש, חיוב לתקופה ארוכה מחולק לפי מספר החודשים.' : ''}</p>`, themeButton());
}

function planActions(r) {
  const { service, status } = r;
  const { contactDate, nextPrice } = service.plan;
  const id = `data-id="${service.id}"`;
  return `<div class="actions">
    ${service.phone ? `<a class="pill primary" href="tel:${esc(service.phone.replace(/[^\d+*#]/g, '').replaceAll('#', '%23'))}">התקשרות</a>` : ''}
    ${contactDate >= today ? `<button type="button" class="pill" data-action="calendar" ${id}>הוספה ליומן</button>` : ''}
    ${service.kind === 'term'
      ? `<button type="button" class="pill ${service.phone ? '' : 'primary'}" data-action="renew" ${id}>חידוש</button>`
      : `<button type="button" class="pill" data-action="edit-service" ${id}>עדכון חבילה</button>`}
    ${status === 'ended' && nextPrice != null ? `<button type="button" class="pill" data-action="accept-price" ${id}>להישאר במחיר החדש</button>` : ''}
  </div>`;
}

function planFacts(service) {
  const { startDate, endDate, contactDate, nextPrice } = service.plan;
  const impact = yearlyImpact(service);
  const price = (label, value, tone = '') => `<div class="${tone}"><dt>${label}</dt><dd>${value}</dd></div>`;
  // A period always shows its years: 18 January to 17 January says nothing.
  const written = (date) => (service.kind === 'term' ? dayMonthYear.format(asDate(date)) : fmtDate(date));
  const fact = (label, date) => `<div class="fact"><dt>${label}</dt><dd>${written(date)}</dd></div>`;
  if (service.kind === 'term') {
    return `${service.expected == null ? '' : `<dl class="prices">
        ${price('לכל התקופה', money(service.expected))}
        ${price('לחודש', money(Math.round(service.expected / monthsIn(startDate, endDate))))}
      </dl>`}
      <dl class="facts">${fact('תחילת התקופה', startDate)}${fact('סיום התקופה', endDate)}${fact('לחדש עד', contactDate)}</dl>`;
  }
  return `${service.kind === 'usage' && nextPrice == null ? '' : `<dl class="prices">
      ${service.expected == null ? '' : price('בחבילה', money(service.expected))}
      ${price('אחרי הסיום', nextPrice == null ? 'לא ידוע' : money(nextPrice))}
      ${impact ? price(impact > 0 ? 'תוספת בשנה' : 'חיסכון בשנה', money(Math.abs(impact)), impact > 0 ? 'over' : 'under') : ''}
    </dl>`}
    <dl class="facts">${fact('ליצור קשר עד', contactDate)}${fact('סיום החבילה', endDate)}</dl>`;
}

const needsBackup = () => backupDue(store.getData().services, {
  last: localStorage.getItem(BACKUP_KEY),
  mark: localStorage.getItem(BACKUP_MARK_KEY),
  since: localStorage.getItem(SINCE_KEY),
}, today);

/** Remembers when the first service was added, for the first backup reminder. */
function noteFirstUse() {
  if (!store.getData().services.length) localStorage.removeItem(SINCE_KEY);
  else if (!localStorage.getItem(SINCE_KEY)) {
    try { localStorage.setItem(SINCE_KEY, today); } catch { /* No room: only this reminder is lost. */ }
  }
}

function backupCard() {
  const last = localStorage.getItem(BACKUP_KEY);
  const changed = localStorage.getItem(BACKUP_MARK_KEY) ? ', והנתונים השתנו מאז' : '';
  return `<section class="card backup-card">
    <h2 class="row-name">הגיע הזמן לשמור גיבוי</h2>
    <p class="row-sub">${isISODate(last) ? `הגיבוי האחרון נשמר ב-${fmtDate(last)}${changed}.` : 'עוד לא נשמר גיבוי.'} הנתונים שמורים רק במכשיר הזה.</p>
    <div class="actions"><button type="button" class="pill primary" data-action="backup">שמירת גיבוי</button></div>
  </section>`;
}

function remindersScreen() {
  const list = reminders(store.getData().services, today);
  const card = needsBackup() ? backupCard() : '';
  if (!list.length) {
    return screen('תזכורות', `${card}<div class="empty">
      <p class="empty-title">אין תאריכי סיום</p>
      <p>כשמוסיפים תאריך סיום לחבילה או לביטוח, התזכורת לחדש או ליצור קשר מופיעה כאן.</p>
    </div>`);
  }
  return screen('תזכורות', `${card}<ul class="cards">${list.map((r) => `
    <li class="card">
      <button type="button" class="row" data-action="open" data-id="${r.service.id}">
        ${serviceVessel(r.service)}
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
    <h2 class="group-title">סדר השירותים</h2>
    <div class="segments" role="radiogroup" aria-label="סדר השירותים">${[['cost', 'לפי הוצאה'], ['own', 'הסדר שלי']].map(([key, label]) => `
      <button type="button" role="radio" aria-checked="${store.getData().order === key}" data-action="set-order" data-order="${key}"><span>${label}</span></button>`).join('')}
    </div>
    <p class="footnote">${store.getData().order === 'own'
      ? 'כל סמל נשאר במקום ששמת אותו. שירות חדש נכנס בסוף.'
      : 'מההוצאה הגדולה לקטנה, לפי הסכום לחודש. הזזה של סמל עוברת לסדר שלך.'}</p>
    <h2 class="group-title">גיבוי</h2>
    <ul class="group">
      <li><button type="button" class="row link" data-action="backup" ${count ? '' : 'disabled'}>שמירת גיבוי לקובץ</button></li>
      <li><button type="button" class="row link" data-action="restore">שחזור מגיבוי</button></li>
    </ul>
    <p class="footnote">הנתונים שמורים רק במכשיר הזה. ${isISODate(last) ? `גיבוי אחרון: ${fmtDate(last)}.` : 'עוד לא נשמר גיבוי.'}</p>
    <ul class="group">
      <li><button type="button" class="row link destructive" data-action="erase" ${count ? '' : 'disabled'}>מחיקת כל הנתונים</button></li>
    </ul>
    <p class="footnote">גרסה <bdi dir="ltr">${VERSION}</bdi>. גרסה חדשה נטענת לבד כשיש אינטרנט.</p>`);
}

function chart(service, bills, selected) {
  if (bills.length < 2) return '';
  const shown = bills.slice(0, CHART_BARS).reverse();
  const agreed = service.kind === 'fixed' ? expectedAt(service, today) : null;
  const max = Math.max(...shown.map((b) => b.amount), agreed ?? 0) || 1;
  const column = (b) => {
    const { main } = compareBill(service, b);
    const over = main?.state === 'over'
      ? `<b style="--from:${(main.base / max).toFixed(4)};--h:${(b.amount / max).toFixed(4)}"></b>` : '';
    return `<button type="button" class="column" data-action="select-bill" data-bill="${b.id}"
        aria-pressed="${b.id === selected?.id}" aria-label="${billName(b)}, ${plainMoney(b.amount)}">
        <span class="column-area"><span class="tube"><i style="--h:${(b.amount / max).toFixed(4)}"></i>${over}</span></span>
        <span class="column-label">${billTag(b)}</span>
      </button>`;
  };
  return `<div class="chart" role="group" aria-label="חשבוניות אחרונות, מהישנה לחדשה">
    <div class="plot">
      ${agreed == null ? '' : `<span class="baseline" style="--at:${(agreed / max).toFixed(4)}"></span>`}
      ${shown.map(column).join('')}
    </div>
    ${agreed == null ? '' : `<p class="chart-key"><i></i>המחיר שסוכם, ${money(agreed)}</p>`}
  </div>`;
}

function comparisonRow(label, c, detail) {
  return `<div class="fact"><dt>${label}<small>${detail}</small></dt>
    <dd class="${c.state}">${deltaText(c)} <span class="percent">${percentText(c)}</span></dd></div>`;
}

const billList = (title, bills, name) => (bills.length ? `<h2 class="group-title">${title}</h2>
    <ul class="group">${bills.map((b) => `<li><button type="button" class="row bill" data-action="edit-bill" data-bill="${b.id}">
      <span class="row-main">${name(b)}</span>${money(b.amount)}<span class="chevron">${icons.forward}</span>
    </button></li>`).join('')}</ul>` : '');

/** Comparison rows of one bill or period; the one that matters comes first. */
function comparisons(c) {
  const row = (key, value) => value && comparisonRow(`מול ${AGAINST[key][2]}`, value,
    [money(value.base), value.bill && billName(value.bill), value.scaled && `מחושב ל-${value.scaled} חודשים`].filter(Boolean).join(', '));
  const rest = [[c.main?.against === 'estimate' ? 'estimate' : 'expected', c.expected], ['previous', c.previous], ['yearAgo', c.yearAgo]]
    .filter(([key]) => key !== c.main?.against);
  return [c.main && row(c.main.against, c.main), ...rest.map(([key, value]) => row(key, value))].filter(Boolean);
}

function billHero(service, bill) {
  const c = compareBill(service, bill);
  return {
    percent: offset(c.main), label: billName(bill), amount: bill.amount, paid: bill.date,
    note: c.main ? versus(c.main) : 'חשבונית ראשונה',
    lines: comparisons(service.kind === 'usage' && c.main?.against !== 'estimate' ? { ...c, expected: null } : c),
    hint: 'בחשבונית הבאה תופיע כאן השוואה.',
  };
}

function priceHero(service, now) {
  const { amount, months, main } = now;
  if (service.kind === 'term') {
    return {
      percent: offset(main), label: 'לכל התקופה', amount,
      note: main ? versus(main) : amount == null ? '' : perMonth(amount, months),
      lines: main ? comparisons({ main }) : [],
    };
  }
  if (service.kind === 'fixed') {
    return {
      percent: offset(main), label: 'מחיר קבוע', amount, note: amount == null ? '' : CYCLES[service.cycle],
      lines: [], hint: 'אין צורך להזין כל חיוב. מוסיפים חשבונית רק כשהסכום השתנה.', add: true,
    };
  }
  return {
    percent: null, label: 'סכום משוער', amount, note: '',
    lines: [], hint: 'כשמגיעה חשבונית מזינים את הסכום, והבאות יושוו אליה.', add: true,
  };
}

function detailView(service) {
  const isTerm = service.kind === 'term';
  const bills = sortedBills(service);
  const now = standing(service, today);
  const selected = isTerm ? null : bills.find((b) => b.id === state.billId) ?? now.bill;
  const reminder = reminders([service], today)[0];
  const lead = `<button type="button" class="text-button back" data-action="back">${icons.back}<span>חזרה</span></button>
    <button type="button" class="text-button edit" data-action="edit-service" data-id="${service.id}">עריכה</button>`;

  const hero = selected ? billHero(service, selected) : priceHero(service, now);
  const card = [
    hero.paid ? `<dl class="facts"><div class="fact"><dt>תאריך תשלום</dt><dd>${fmtDate(hero.paid)}</dd></div>${hero.lines.join('')}</dl>`
      : hero.lines.length ? `<dl class="facts">${hero.lines.join('')}</dl>` : '',
    !hero.lines.length && hero.hint ? `<p class="hint">${hero.hint}</p>` : '',
    hero.add ? '<div class="actions"><button type="button" class="pill primary" data-action="new-bill">הוספת חשבונית</button></div>' : '',
    isTerm ? '' : chart(service, bills, selected),
  ].join('');

  const status = reminder && reminder.status !== 'later'
    ? `<p class="plan-status ${reminder.status === 'soon' ? '' : 'alert'}">${attentionText(reminder)}</p>` : '';
  const meta = [service.provider, isTerm ? KINDS.term : service.kind === 'usage' ? `${KINDS.usage}, ${CYCLES[service.cycle]}` : CYCLES[service.cycle]]
    .filter(Boolean).map(esc).join(', ');
  return `
    <header class="bar">${lead}<span class="bar-title" aria-hidden="true">${esc(service.name)}</span></header>
    <main class="content">
      <div class="title-row"><div><h1>${esc(service.name)}</h1><p>${meta}</p></div></div>
      ${tank(service.category, hero.percent, `<p class="tank-label">${hero.label}</p>
        ${hero.amount == null ? '<p class="total word">לא הוגדר</p>' : headline(hero.amount)}
        <p class="tank-note">${hero.note}</p>`)}
      ${card ? `<section class="card bill-card" style="--hi:${LIQUIDS[service.category].hi};--lo:${LIQUIDS[service.category].lo}">${card}</section>` : ''}
      <h2 class="group-title">${isTerm ? 'התקופה הנוכחית' : 'חבילה'}</h2>
      ${reminder
        ? `<section class="card">${status}${planFacts(service)}${planActions(reminder)}</section>`
        : `<ul class="group"><li><button type="button" class="row link" data-action="add-plan" data-id="${service.id}">הוספת תאריך סיום לחבילה</button></li></ul>`}
      ${billList('תקופות קודמות', pastPeriods(service), (b) => `${fullDate.format(asDate(b.date))} עד ${fullDate.format(asDate(b.endDate))}`)}
      ${billList(isTerm ? 'חשבוניות' : 'כל החשבוניות', bills,
        (b) => (b.from ? `${billName(b)}<span class="row-sub">תשלום: ${fmtDate(b.date)}</span>` : fmtDate(b.date)))}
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

const lastLevel = new Map();
/** Lets the liquid move from the level seen last on this screen to the one just drawn. */
function settle(element, key, fromEmpty = false) {
  const box = element.querySelector('.tank');
  if (!box) return lastLevel.delete(key);
  if (fromEmpty) pour(box);
  else if (lastLevel.has(key)) pour(box, lastLevel.get(key));
  lastLevel.set(key, tankSurface(box));
}

let filling;
/** The vessels fill once when a tab opens, not on every update. */
function fillShelf() {
  clearTimeout(filling);
  rootScreen.classList.add('filling');
  filling = setTimeout(() => rootScreen.classList.remove('filling'), 1600);
}

function updateBar(element) {
  element.classList.toggle('scrolled', element.scrollTop > 44);
}
for (const el of [rootScreen, detailScreen]) el.addEventListener('scroll', () => updateBar(el), { passive: true });

const tabFaces = TABS.map(([key, label]) => `<span class="tab-face" data-face="${key}">${icons[key]}<span>${label}</span></span>`).join('');
dock.innerHTML = `
  <nav class="tabs" aria-label="ניווט ראשי">
    <div class="tab-row" aria-hidden="true">${tabFaces}</div>
    <div class="tab-hits">${TABS.map(([key]) => `<button type="button" data-action="tab" data-tab="${key}"></button>`).join('')}</div>
  </nav>
  <div class="tab-lens" aria-hidden="true"><i class="tab-glass"></i><i class="tab-fill"></i><div class="tab-view"><div class="tab-row">${tabFaces}</div></div></div>
  <button type="button" class="add" data-action="add">${icons.plus}</button>`;
const tabs = createTabs({
  bar: dock.querySelector('.tabs'),
  row: dock.querySelector('.tabs .tab-row'),
  lens: dock.querySelector('.tab-lens'),
  copy: dock.querySelector('.tab-view .tab-row'),
}, { count: TABS.length, onPick: (index) => openTab(TABS[index][0]) });

/** What the plus button does here: a term gets a new period, anything else gets a bill. */
function addTarget() {
  if (state.serviceId && store.getService(state.serviceId)?.kind === 'term') return 'renew';
  return store.getData().services.some((s) => s.kind !== 'term') ? 'bill' : 'service';
}

/** Updates the dock in place, so that the selection slides from tab to tab. */
function renderDock() {
  const { services } = store.getData();
  const urgent = reminders(services, today).filter((r) => r.status !== 'later').length + (needsBackup() ? 1 : 0);
  tabs.select(TABS.findIndex(([key]) => key === state.tab));
  dock.querySelectorAll('[data-tab]').forEach((button, i) => {
    const [key, label] = TABS[i];
    button.setAttribute('aria-label', key === 'reminders' && urgent ? `${label}, דורשות טיפול: ${urgent}` : label);
    if (button.dataset.tab === state.tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  dock.querySelectorAll('.badge').forEach((badge) => badge.remove());
  if (urgent) dock.querySelectorAll('[data-face=reminders]').forEach((face) => face.insertAdjacentHTML('beforeend', `<b class="badge">${urgent}</b>`));
  dock.querySelector('.add').setAttribute('aria-label', { bill: 'הוספת חשבונית', renew: 'חידוש התקופה', service: 'הוספת שירות' }[addTarget()]);
}

function render({ entering = false } = {}) {
  paint(rootScreen, SCREENS[state.tab]());
  if (entering) fillShelf();
  settle(rootScreen, state.tab, entering);
  const service = state.serviceId && store.getService(state.serviceId);
  if (service) {
    paint(detailScreen, detailView(service));
    settle(detailScreen, service.id);
  }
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
  settle(detailScreen, id, true);
  detailScreen.scrollTop = 0;
  updateBar(detailScreen);
  renderDock();
  rootScreen.inert = true;
  if (wasHidden) push.set(stage.clientWidth);
  if (animate) push.to(0, { response: 0.38 });
  else push.set(0);
}

function hideDetail(animate = true) {
  if (!state.serviceId) return;
  const id = state.serviceId;
  state.serviceId = null;
  renderDock();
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
    render({ entering: true });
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

const KIND_FORM = {
  usage: { price: 'סכום משוער', hint: 'לא חובה', contact: 'ליצור קשר עד', end: 'סיום החבילה' },
  fixed: { price: 'מחיר', hint: '₪', contact: 'ליצור קשר עד', end: 'סיום החבילה' },
  term: { price: 'מחיר לכל התקופה', hint: '₪', contact: 'תזכורת לחידוש', end: 'עד תאריך' },
};

/** New service, edit, or `renew`: the next period of a term, prefilled from where the current one ends. */
function serviceForm({ service = null, category = null, withPlan = false, renew = false } = {}) {
  const cat = service?.category ?? category ?? 'electricity';
  const startKind = service?.kind ?? CATEGORIES[cat].kind;
  // After a package ended its follow-up price is the real one, so that is what gets edited.
  const expected = service && !renew ? expectedAt(service, today) : null;
  let plan = service?.plan;
  if (renew) {
    const startDate = addDays(plan.endDate, 1);
    const endDate = yearEnd(startDate);
    plan = { startDate, endDate, contactDate: addDays(endDate, -DEFAULT_LEAD_DAYS), nextPrice: null };
  }
  const limited = Boolean(plan) || withPlan;
  let kindTouched = Boolean(service);
  let cycleTouched = Boolean(service);
  let endTouched = Boolean(plan) && !renew;
  let contactTouched = Boolean(plan) && !renew;
  let lastCategory = cat;

  /** Shows only the fields this kind of charge needs. */
  const arrange = (form) => {
    const f = form.elements;
    const kind = f.kind.value;
    const words = KIND_FORM[kind];
    form.dataset.kind = kind;
    form.querySelectorAll('[data-for]').forEach((el) => { el.hidden = !el.dataset.for.split(' ').includes(kind); });
    form.querySelector('[data-plan]').hidden = kind !== 'term' && !f.limited.checked;
    for (const [name, key] of [['expected', 'price'], ['endDate', 'end'], ['contactDate', 'contact']]) {
      f[name].closest('.field').querySelector('.field-label').textContent = words[key];
    }
    f.expected.placeholder = words.hint;
    explain(form);
  };

  const explain = (form) => {
    const f = form.elements;
    const note = form.querySelector('[data-note]');
    if (f.kind.value === 'usage') {
      note.textContent = 'את הסכום מזינים כשמגיעה חשבונית. היא מושווית לאותה עונה בשנה שעברה, ועד שיש כזו, לחשבונית הקודמת.';
    } else if (f.kind.value === 'fixed') {
      note.textContent = 'המחיר לחיוב אחד. מזינים אותו פעם אחת, וחשבונית מוסיפים רק כשהסכום השתנה.';
    } else {
      const amount = parseAmount(f.expected.value);
      const [from, to] = [f.startDate.value, f.endDate.value];
      const dated = isISODate(from) && isISODate(to) && from <= to;
      const change = renew ? compare(amount, service.expected) : null;
      note.innerHTML = amount != null && dated
        ? [perMonth(amount, monthsIn(from, to)), change && versus({ ...change, against: 'period' })].filter(Boolean).join(', ')
        : renew && service.expected != null ? `התקופה הקודמת: ${money(service.expected)}`
          : 'המחיר לכל התקופה, גם אם משלמים בתשלומים. בסכום לחודש הוא מחולק לפי מספר החודשים.';
    }
  };

  openSheet({
    title: renew ? `חידוש ${service.name}` : service ? 'עריכת שירות' : 'שירות חדש',
    save: renew ? 'שמירת החידוש' : 'שמירת השירות',
    body: `
      <fieldset class="segments charge groups" ${renew ? 'hidden' : ''}><legend class="sr-only">תחום</legend>${Object.entries(GROUPS).map(([key, { label }]) => `
        <label><input type="radio" name="group" value="${key}" ${key === groupOf(cat) ? 'checked' : ''} /><span>${label}</span></label>`).join('')}</fieldset>
      <div role="radiogroup" aria-label="סוג השירות" ${renew ? 'hidden' : ''}>${Object.entries(GROUPS).map(([group, { categories }]) => `
        <div class="kinds" data-group="${group}" ${group === groupOf(cat) ? '' : 'hidden'}>${categories.map((key) => `
          <label><input type="radio" name="category" value="${key}" ${key === cat ? 'checked' : ''} />${vessel(key)}<span>${CATEGORIES[key].short ?? CATEGORIES[key].label}</span></label>`).join('')}</div>`).join('')}</div>
      <div class="fields" ${renew ? 'hidden' : ''}>
        ${field('שם', `<input name="name" maxlength="60" value="${esc(service?.name ?? CATEGORIES[cat].label)}" />`)}
        ${field('ספק', `<input name="provider" maxlength="60" placeholder="לא חובה" value="${esc(service?.provider ?? '')}" />`)}
        ${field('טלפון', `<input name="phone" type="tel" dir="ltr" maxlength="24" placeholder="לא חובה" value="${esc(service?.phone ?? '')}" />`)}
      </div>
      <fieldset class="segments charge" ${renew ? 'hidden' : ''}><legend class="sr-only">איך מחייבים</legend>${Object.entries(KINDS).map(([key, label]) => `
        <label><input type="radio" name="kind" value="${key}" ${key === startKind ? 'checked' : ''} /><span>${label}</span></label>`).join('')}</fieldset>
      <div class="fields">
        ${field('מחיר', amountInput('expected', expected))}
        <div data-for="usage fixed">${field('חיוב', `<select name="cycle">${options(Object.entries(CYCLES), service?.cycle ?? CATEGORIES[cat].cycle)}</select>`)}</div>
      </div>
      <p class="footnote" data-note aria-live="polite"></p>
      <div class="fields">
        <div data-for="usage fixed"><label class="field"><span class="field-label">החבילה מוגבלת בזמן</span>
          <input type="checkbox" role="switch" class="switch" name="limited" ${limited ? 'checked' : ''} /></label></div>
        <div data-plan>
          <div data-for="term">${field('מתאריך', `<input type="date" name="startDate" value="${plan?.startDate ?? ''}" />`)}</div>
          ${field('סיום החבילה', `<input type="date" name="endDate" value="${plan?.endDate ?? ''}" />`)}
          <div data-for="fixed">${field('מחיר אחרי הסיום', amountInput('nextPrice', plan?.nextPrice))}</div>
          ${field('ליצור קשר עד', `<input type="date" name="contactDate" value="${plan?.contactDate ?? ''}" />`)}
        </div>
      </div>
      ${service && !renew ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת השירות</button></div>' : ''}`,
    onReady(form) {
      arrange(form);
      if (renew) return;
      const picked = form.querySelector('.kinds :checked').parentElement;
      const row = picked.parentElement;
      row.scrollLeft += picked.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - picked.offsetWidth) / 2;
    },
    onInput(form, target) {
      const f = form.elements;
      if (target.name === 'group') {
        form.querySelectorAll('[data-group]').forEach((el) => { el.hidden = el.dataset.group !== target.value; });
        // A new service takes the first of the group, so that what is chosen is always in sight. An existing one is only browsed.
        if (!service) form.querySelector('.kinds:not([hidden]) input').click();
      }
      if (target.name === 'kind') kindTouched = true;
      if (target.name === 'cycle') cycleTouched = true;
      if (target.name === 'endDate') endTouched = Boolean(target.value);
      if (target.name === 'contactDate') contactTouched = Boolean(target.value);
      if (target.name === 'category') {
        if (!f.name.value.trim() || f.name.value === CATEGORIES[lastCategory].label) f.name.value = CATEGORIES[target.value].label;
        if (!cycleTouched) f.cycle.value = CATEGORIES[target.value].cycle;
        if (!kindTouched) f.kind.value = CATEGORIES[target.value].kind;
        lastCategory = target.value;
      }
      if (target.name === 'startDate' && !endTouched && isISODate(target.value)) f.endDate.value = yearEnd(target.value);
      if (['startDate', 'endDate'].includes(target.name) && !contactTouched && isISODate(f.endDate.value)) {
        const end = f.endDate.value;
        const lead = addDays(end, -DEFAULT_LEAD_DAYS);
        f.contactDate.value = lead < today && end >= today ? today : lead;
      }
      if (['kind', 'category', 'limited'].includes(target.name)) arrange(form);
      else explain(form);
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
      const kind = f.kind.value;
      const isTerm = kind === 'term';
      const name = f.name.value.trim();
      if (!name) setError(form, 'name', 'חסר שם');
      const price = readAmount(form, 'expected', { required: isTerm });
      let ok = Boolean(name) && price.ok;
      let nextPlan = null;
      if (isTerm || f.limited.checked) {
        const endDate = f.endDate.value;
        const startDate = f.startDate.value;
        // A follow-up price has no field for usage, but one that was saved before is not thrown away.
        const next = kind === 'fixed' ? readAmount(form, 'nextPrice') : { ok: true, value: isTerm ? null : service?.plan?.nextPrice ?? null };
        ok &&= next.ok;
        if (isTerm && !isISODate(startDate)) {
          setError(form, 'startDate', 'חסר תאריך התחלה');
          ok = false;
        }
        if (!isISODate(endDate)) {
          setError(form, 'endDate', 'חסר תאריך סיום');
          ok = false;
        } else {
          if (isTerm && startDate > endDate) {
            setError(form, 'endDate', 'צריך להיות אחרי תאריך ההתחלה');
            ok = false;
          }
          const contactDate = f.contactDate.value || addDays(endDate, -DEFAULT_LEAD_DAYS);
          if (contactDate > endDate) {
            setError(form, 'contactDate', isTerm ? 'צריך להיות לפני סיום התקופה' : 'צריך להיות לפני סיום החבילה');
            ok = false;
          }
          nextPlan = { ...(isTerm && { startDate }), endDate, contactDate, nextPrice: next.value };
        }
      }
      if (!ok) return false;
      if (renew) {
        const done = save((d) => {
          d.services = d.services.map((s) => (s.id === service.id ? renewed(s, { price: price.value, plan: nextPlan }) : s));
        });
        if (done) toast('התקופה חודשה');
        return done;
      }
      const id = service?.id ?? newId();
      // Bills from before a price change are not measured against the new price.
      let priceSince = service?.priceSince ?? null;
      if (expected != null && price.value !== expected) priceSince = today;
      else if (service?.plan?.nextPrice != null && today > service.plan.endDate) priceSince = addDays(service.plan.endDate, 1);
      const values = {
        id, name, kind, category: f.category.value, provider: f.provider.value, phone: f.phone.value,
        expected: price.value, priceSince, cycle: Number(f.cycle.value), plan: nextPlan,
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
  const services = arranged(store.getData(), today).filter((s) => bill || s.kind !== 'term');
  const chosen = services.find((s) => s.id === serviceId) ?? services[0];
  let fromTouched = Boolean(bill);
  let toTouched = Boolean(bill?.to);

  // Months matter wherever one bill covers several, or where seasons are compared.
  const hasMonths = (service) => !bill?.endDate && (service.kind === 'usage' || service.cycle > 1 || Boolean(bill?.from));
  const thisMonth = today.slice(0, 7);
  const monthOptions = (selected) => {
    const list = Array.from({ length: 28 }, (_, i) => addMonths(thisMonth, 3 - i));
    if (selected && !list.includes(selected)) list.push(selected);
    return options([['', 'לא צוין'], ...list.map((m) => [m, monthYear.format(monthDate(m))])], selected ?? '');
  };
  /** Sets a month even when it is older than the list. */
  const setMonth = (select, value) => {
    if (![...select.options].some((o) => o.value === value)) select.add(new Option(monthYear.format(monthDate(value)), value));
    select.value = value;
  };
  const span = (form) => {
    const { from, to, service } = form.elements;
    return hasMonths(store.getService(service.value)) && from.value ? { from: from.value, to: to.value } : null;
  };

  /** Fills in the months that nobody chose yet. */
  const fillMonths = (form) => {
    const f = form.elements;
    const service = store.getService(f.service.value);
    form.querySelector('[data-months]').hidden = !hasMonths(service);
    if (!hasMonths(service)) return;
    if (!fromTouched && isISODate(f.date.value)) setMonth(f.from, suggestMonths(service, f.date.value).from);
    if (!f.from.value) f.to.value = '';
    else if (!toTouched || !f.to.value) setMonth(f.to, addMonths(f.from.value, service.cycle - 1));
    f.to.closest('.field').hidden = !f.from.value;
  };

  const preview = (form) => {
    const f = form.elements;
    const box = form.querySelector('.tank');
    const note = form.querySelector('.live');
    const amount = parseAmount(f.amount.value);
    const service = store.getService(f.service.value);
    const typed = f.amount.value.trim().length;
    form.querySelector('.amount-box').className = `amount-box ${typed > 7 ? 'longer' : typed > 5 ? 'long' : ''}`;
    dyeTank(box, service.category);
    const { main } = compareBill(service, {
      id: bill?.id, endDate: bill?.endDate, amount: amount ?? 0, date: f.date.value || today,
      ...(validSpan(span(form)?.from, span(form)?.to) && span(form)),
    });
    setTank(box, amount == null ? null : offset(main));
    if (!main) note.innerHTML = bill?.endDate ? '' : 'חשבונית ראשונה';
    else note.innerHTML = amount == null ? `${AGAINST[main.against][2]}: ${money(main.base)}` : versus(main);
  };

  openSheet({
    title: bill?.endDate ? 'תקופה קודמת' : bill ? 'עריכת חשבונית' : 'חשבונית חדשה',
    save: bill?.endDate ? 'שמירת התקופה' : 'שמירת החשבונית',
    body: `
      ${tank(chosen.category, null, `<label class="field amount-field"><span class="sr-only">סכום בשקלים</span>
        <span class="amount-box" dir="ltr"><span aria-hidden="true">₪</span>
        <input name="amount" inputmode="decimal" placeholder="0" value="${bill?.amount ?? ''}" enterkeyhint="done" /></span>
      </label>
      <p class="tank-note live" aria-live="polite"></p>`, 'entry')}
      <div class="fields">
        ${field('שירות', `<select name="service" ${bill ? 'disabled' : ''}>${options(services.map((s) => [s.id, s.name]), chosen.id)}</select>`)}
        ${field(bill?.endDate ? 'תחילת התקופה' : 'תאריך תשלום', `<input type="date" name="date" value="${bill?.date ?? today}" />`)}
      </div>
      <div class="fields" data-months>
        ${field('מחודש', `<select name="from">${monthOptions(bill?.from)}</select>`)}
        ${field('עד חודש', `<select name="to">${monthOptions(bill?.to)}</select>`)}
      </div>
      ${bill ? `<div class="fields"><button type="button" class="row link destructive" data-delete>${bill.endDate ? 'מחיקת התקופה' : 'מחיקת החשבונית'}</button></div>` : ''}`,
    onReady(form) {
      fillMonths(form);
      preview(form);
      if (!bill) form.elements.amount.focus({ preventScroll: true });
    },
    onInput(form, target) {
      if (target.name === 'from') {
        fromTouched = true;
        toTouched = false;
        clearError(form.elements.to.closest('.field'));
      }
      if (target.name === 'to') toTouched = Boolean(target.value);
      if (target.name !== 'amount') fillMonths(form);
      preview(form);
    },
    onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      const owner = chosen.id;
      const removed = save((d) => {
        const s = d.services.find((x) => x.id === owner);
        s.bills = s.bills.filter((b) => b.id !== bill.id);
      });
      if (!removed) return;
      close();
      toast(bill.endDate ? 'התקופה נמחקה' : 'החשבונית נמחקה', () => save((d) => { d.services.find((s) => s.id === owner)?.bills.push(bill); }));
    },
    onSave(form) {
      const f = form.elements;
      const amount = readAmount(form, 'amount', { required: true });
      const date = f.date.value;
      if (!isISODate(date)) setError(form, 'date', 'חסר תאריך');
      const late = Boolean(bill?.endDate) && date > bill.endDate;
      if (late) setError(form, 'date', `צריך להיות לפני ${fullDate.format(asDate(bill.endDate))}`);
      const months = span(form);
      const badSpan = Boolean(months) && !validSpan(months.from, months.to);
      if (badSpan) setError(form, 'to', monthSpan(months.from, months.to) < 1 ? 'לא יכול להיות לפני חודש ההתחלה' : 'עד 24 חודשים בחשבונית');
      if (!amount.ok || !isISODate(date) || late || badSpan) return false;
      const entry = {
        id: bill?.id ?? newId(), amount: amount.value, date,
        ...(bill?.endDate && { endDate: bill.endDate }), ...months,
      };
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
      toast(bill?.endDate ? 'התקופה נשמרה' : 'החשבונית נשמרה');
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
  const isTerm = service.kind === 'term';
  const title = `${isTerm ? 'לחדש' : 'לעדכן חבילה'}: ${service.name}${service.provider ? `, ${service.provider}` : ''}`;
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
      `${periodWord(service)} נגמרת ב-${dayMonthYear.format(asDate(endDate))}.`,
      service.expected != null && `${isTerm ? 'מחיר התקופה' : 'מחיר היום'}: ${plainMoney(service.expected)}.`,
      nextPrice != null && `מחיר אחרי הסיום: ${plainMoney(nextPrice)}.`,
      service.phone && `טלפון: ${service.phone}`,
    ].filter(Boolean).join('\n');
    const ics = buildICS({ uid: `${service.id}-${contactDate}@fixed-bills`, date: contactDate, title, description });
    await deliver(new File([ics], 'reminder.ics', { type: 'text/calendar' }));
  }
}

async function backup() {
  const data = store.getData();
  const file = new File([JSON.stringify(data, null, 2)], `bills-backup-${today}.json`, { type: 'application/json' });
  if (!(await deliver(file))) return;
  localStorage.setItem(BACKUP_KEY, today);
  localStorage.setItem(BACKUP_MARK_KEY, fingerprint(data.services));
  render();
  toast('הגיבוי נשמר');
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
    if (!yes || !save(() => incoming)) return;
    // What is on the device now is also in the file.
    localStorage.setItem(BACKUP_MARK_KEY, fingerprint(store.getData().services));
    render();
    toast('הגיבוי שוחזר');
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
  add: () => ({
    bill: () => billForm({ serviceId: state.serviceId }),
    renew: () => actions.renew({ id: state.serviceId }),
    service: () => serviceForm(),
  })[addTarget()](),
  renew: (d) => serviceForm({ service: store.getService(d.id), renew: true }),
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
    settle(detailScreen, state.serviceId);
    detailScreen.querySelector(`.column[data-bill="${d.bill}"]`)?.focus({ preventScroll: true });
  },
  'accept-price': (d) => {
    const saved = save((data) => {
      const s = data.services.find((x) => x.id === d.id);
      s.expected = s.plan.nextPrice;
      s.priceSince = addDays(s.plan.endDate, 1);
      s.plan = null;
    });
    if (saved) toast('המחיר עודכן');
  },
  'flip-theme': () => billsTheme.set(billsTheme.resolved() === 'dark' ? 'light' : 'dark', render),
  'set-order': (d) => { save((data) => withOrder(data, today, d.order)); },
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

enableArranging(rootScreen, {
  list: '.shelf',
  bounds: () => ({ top: rootScreen.querySelector('.bar').getBoundingClientRect().bottom, bottom: dock.getBoundingClientRect().top }),
  onMove(id, index) {
    const first = store.getData().order !== 'own';
    if (!save((data) => moved(data, today, id, index))) return render();
    if (first) toast('מעכשיו נשמר הסדר שלך', () => save((data) => withOrder(data, today, 'cost')));
  },
});

document.addEventListener('visibilitychange', () => {
  const now = toISO(new Date());
  if (!document.hidden && now !== today) {
    today = now;
    render();
  }
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());

// ---------- start ----------

installGlass();
store.load();
noteFirstUse();
store.subscribe(() => {
  noteFirstUse();
  render();
});
render({ entering: true });
applyRoute(false);
if (store.loadFailed) toast('הנתונים השמורים לא נקראו. אפשר לשחזר מגיבוי בהגדרות.');
navigator.storage?.persist?.();

const wantsWorker = location.protocol === 'https:' || new URLSearchParams(location.search).has('sw');
if (wantsWorker && navigator.serviceWorker) keepUpdated(navigator.serviceWorker);
if (sessionStorage.getItem(UPDATED_KEY)) {
  sessionStorage.removeItem(UPDATED_KEY);
  toast(`האפליקציה עודכנה לגרסה ${VERSION}`);
}

/** Looks for a new version whenever the app comes back to the front, and moves to it once no form is open. */
function keepUpdated(worker) {
  let controlled = Boolean(worker.controller);
  let moving = false;
  const reload = () => {
    if (document.querySelector('.layer, .lifted, .tab-lens.glass')) return setTimeout(reload, 1000);
    sessionStorage.setItem(UPDATED_KEY, '1');
    location.reload();
  };
  worker.addEventListener('controllerchange', () => {
    // The very first worker brings no new files, so there is nothing to reload for.
    if (!controlled) controlled = true;
    else if (!moving) {
      moving = true;
      reload();
    }
  });
  worker.register('sw.js').then((registration) => {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(() => {}); // offline: next time
    });
  }).catch(() => {});
}
