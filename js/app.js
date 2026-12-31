import {
  CARD_COLORS, CATEGORIES, CYCLES, DEFAULT_LEAD_DAYS, EXTRA_TYPES, GROUPS, KINDS, addDays, addMonths, arranged, backupDue, compare, compareBill, expectedAt, fingerprint, groupOf,
  LAST_CARD_DAY, MAX_PAYMENTS, isISODate, lateBills, monthSpan, monthsIn, moved, newId, normalizeData, parseAmount, pastPeriods, reminders, renewed, sortedBills, standing, suggestMonths,
  summarize, toISO, validSpan, withOrder, yearEnd, yearlyImpact,
} from './model.js';
import {
  averageMonth, chargeDate, chargeIn, chargeMonth, chargePeriod, chargedMonths, compareCharge, compareMonth, dueMonth, monthPicture, openMonths, paidBy, shownMonth,
  sortedCharges, suggestChargeMonth,
} from './cards.js';
import { amountIn, incomeIn, leftByMonth, leftIn, regularIn, savedIn, withAmount } from './income.js';
import * as store from './store.js';
import { buildICS } from './ics.js';
import { icons } from './icons.js';
import { LIQUIDS, dyeTank, installGlass, pour, setTank, tank, tankSurface, vessel } from './glass.js';
import { createMotion } from './motion.js';
import { enableArranging } from './arrange.js';
import { createTabs } from './tabs.js';
import { createGate } from './lock.js';
import { MIN_CODE, canLock, canUseFace, openWithCode, wrapWithFace } from './vault.js';
import { choose, clearError, openSheet, pickFile, setError } from './sheet.js';

const stage = document.getElementById('stage');
const rootScreen = document.getElementById('root');
const detailScreen = document.getElementById('detail');
const dock = document.getElementById('dock');
const toastBox = document.getElementById('toast');

const VERSION = '2.13.0'; // the same as in sw.js
const UPDATED_KEY = 'fixed-bills.updated';
const BACKUP_KEY = 'fixed-bills.last-backup';
const BACKUP_MARK_KEY = 'fixed-bills.backup-mark';
const SINCE_KEY = 'fixed-bills.since';
const RESET_KEY = 'fixed-bills.reset';
const LOCK_AFTER = 3 * 60_000; // ms away from the app before it asks again
const CHART_BARS = 8;
const RANGE = 30; // percent at which a vessel is as full, or as low, as it gets

let today = toISO(new Date());
const state = { tab: 'services', serviceId: null, billId: null, cardId: null, chargeId: null, month: null, reveal: false };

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
/** The year is said only when it is not this one. */
const monthTitle = (m) => (m.slice(0, 4) === today.slice(0, 4) ? monthName : monthYear).format(monthDate(m));
const dayAndMonth = formatter({ day: 'numeric', month: 'numeric' });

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
    <ul class="shelf" data-arrange>${services.map(serviceTile).join('')}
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

/** The charge a payment by card is counted in. */
const chargeFact = (card, date, label = 'נספר בחיוב') =>
  `<div class="fact"><dt>${label}<small>${esc(card.name)}</small></dt><dd>${monthTitle(chargeMonth(card, date))}</dd></div>`;

function planFacts(service) {
  const { startDate, endDate, contactDate, nextPrice, payments, paidOn } = service.plan;
  const payer = store.getCard(service.card);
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
      <dl class="facts">${fact('תחילת התקופה', startDate)}${fact('סיום התקופה', endDate)}${fact('לחדש עד', contactDate)}${paidOn ? fact('תאריך תשלום', paidOn) : ''}${payer
        ? chargeFact(payer, paidOn ?? startDate, payments ? 'נספר החל מחיוב' : 'נספר בחיוב') : ''}${payments && service.expected != null
        ? `<div class="fact"><dt>תשלומים</dt><dd>${payments} של ${money(Math.round(service.expected / payments))}</dd></div>` : ''}</dl>`;
  }
  return `${service.kind === 'usage' && nextPrice == null ? '' : `<dl class="prices">
      ${service.expected == null ? '' : price('בחבילה', money(service.expected))}
      ${price('אחרי הסיום', nextPrice == null ? 'לא ידוע' : money(nextPrice))}
      ${impact ? price(impact > 0 ? 'תוספת בשנה' : 'חיסכון בשנה', money(Math.abs(impact)), impact > 0 ? 'over' : 'under') : ''}
    </dl>`}
    <dl class="facts">${fact('ליצור קשר עד', contactDate)}${fact('סיום החבילה', endDate)}</dl>`;
}

const needsBackup = () => backupDue(store.getData(), {
  last: localStorage.getItem(BACKUP_KEY),
  mark: localStorage.getItem(BACKUP_MARK_KEY),
  since: localStorage.getItem(SINCE_KEY),
}, today);

const isEmpty = ({ services, cards, incomes, extras } = store.getData()) => ![services, cards, incomes, extras].some((list) => list.length);

/** Remembers when the first service or card was added, for the first backup reminder. */
function noteFirstUse() {
  if (isEmpty()) localStorage.removeItem(SINCE_KEY);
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

function lateBill({ service, last }) {
  return `<li class="card">
    <button type="button" class="row" data-action="open" data-id="${service.id}">
      ${serviceVessel(service)}
      <span class="row-main"><span class="row-name">${esc(service.name)}</span>
      <span class="row-sub alert">התשלום הקודם היה ב-${fmtDate(last.date)}, והבא עוד לא הוזן</span></span>
      <span class="chevron">${icons.forward}</span>
    </button>
    <div class="actions"><button type="button" class="pill primary" data-action="new-bill" data-id="${service.id}">הזנת החשבונית</button></div>
  </li>`;
}

function remindersScreen() {
  const list = reminders(store.getData().services, today);
  const card = needsBackup() ? backupCard() : '';
  const charges = store.getData().cards.map((c) => ({ card: c, month: dueMonth(c, today) })).filter((x) => x.month);
  const late = lateBills(store.getData().services, today);
  if (!list.length && !charges.length && !late.length) {
    return screen('תזכורות', `${card}<div class="empty">
      <p class="empty-title">אין תזכורות</p>
      <p>כאן מופיעים חבילה או ביטוח שצריך לחדש, וחשבונית שהגיע זמנה ועוד לא הוזנה.</p>
    </div>`);
  }
  return screen('תזכורות', `${card}<ul class="cards">${charges.map(chargeReminder).join('')}${late.map(lateBill).join('')}${list.map((r) => `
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

let faceReady = false; // whether this phone has Face ID that a web app may ask for
function lockSettings() {
  if (!canLock()) return '';
  const row = (action, label, tone = '') => `<li><button type="button" class="row link ${tone}" data-action="${action}">${label}</button></li>`;
  return `<h2 class="group-title">נעילה</h2>
    <ul class="group">${!store.hasLock() ? row('set-lock', faceReady ? 'נעילה עם קוד ו-Face ID' : 'נעילה עם קוד') : `
      ${store.hasFace() ? row('remove-face', 'ביטול Face ID') : faceReady ? row('add-face', 'הוספת Face ID') : ''}
      ${row('change-code', 'שינוי הקוד')}
      ${row('remove-lock', 'ביטול הנעילה', 'destructive')}`}
    </ul>
    <p class="footnote">${store.hasLock()
      ? `הנתונים שמורים מוצפנים. האפליקציה ננעלת בכל הפעלה, ואחרי ${LOCK_AFTER / 60_000} דקות מחוץ לה. אם הקוד נשכח, ממשיכים מקובץ גיבוי. קובץ הגיבוי עצמו לא נעול.`
      : 'הנתונים יישמרו מוצפנים, והאפליקציה תיפתח רק אחרי זיהוי.'}</p>`;
}

function settingsScreen() {
  const last = localStorage.getItem(BACKUP_KEY);
  const empty = isEmpty();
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
      <li><button type="button" class="row link" data-action="backup" ${empty ? 'disabled' : ''}>שמירת גיבוי לקובץ</button></li>
      <li><button type="button" class="row link" data-action="restore">שחזור מגיבוי</button></li>
    </ul>
    <p class="footnote">הנתונים שמורים רק במכשיר הזה. ${isISODate(last) ? `גיבוי אחרון: ${fmtDate(last)}.` : 'עוד לא נשמר גיבוי.'}${store.getData().incomes.length ? ' קובץ הגיבוי כולל גם את ההכנסות, בלי הסתרה.' : ''}</p>
    <ul class="group">
      <li><button type="button" class="row link destructive" data-action="erase" ${empty ? 'disabled' : ''}>מחיקת כל הנתונים</button></li>
    </ul>
    ${lockSettings()}
    <p class="footnote">גרסה <bdi dir="ltr">${VERSION}</bdi>. גרסה חדשה נטענת לבד כשיש אינטרנט.</p>`);
}

/** One column of a chart. base: what the amount went over, painted red from there up. */
const tube = ({ attributes, on, name, tag, amount, base = null, max, partial = false }) => `
  <button type="button" class="column ${partial ? 'partial' : ''}" ${attributes} aria-pressed="${on}" aria-label="${name}, ${plainMoney(amount)}">
    <span class="column-area"><span class="tube"><i style="--h:${(amount / max).toFixed(4)}"></i>${base == null ? ''
      : `<b style="--from:${(base / max).toFixed(4)};--h:${(amount / max).toFixed(4)}"></b>`}</span></span>
    <span class="column-label">${tag}</span>
  </button>`;

function chart(service, bills, selected) {
  if (bills.length < 2) return '';
  const shown = bills.slice(0, CHART_BARS).reverse();
  const agreed = service.kind === 'fixed' ? expectedAt(service, today) : null;
  const max = Math.max(...shown.map((b) => b.amount), agreed ?? 0) || 1;
  const column = (b) => {
    const { main } = compareBill(service, b);
    return tube({
      attributes: `data-action="select-bill" data-bill="${b.id}"`, on: b.id === selected?.id, name: billName(b), tag: billTag(b),
      amount: b.amount, base: main?.state === 'over' ? main.base : null, max,
    });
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

/** Paid once in a few months: the date of every payment decides which month or which charge it belongs to. */
const needsDates = (cycle) => cycle > 1 && store.getData().cards.length > 0;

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
      lines: [], add: true, hint: needsDates(service.cycle)
        ? 'מזינים כל תשלום עם התאריך שלו, כדי שייספר בחודש הנכון.' : 'אין צורך להזין כל חיוב. מוסיפים חשבונית רק כשהסכום השתנה.',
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
  const payer = store.getCard(service.card);
  const card = [
    hero.paid ? `<dl class="facts"><div class="fact"><dt>תאריך תשלום</dt><dd>${fmtDate(hero.paid)}</dd></div>${payer ? chargeFact(payer, hero.paid) : ''}${hero.lines.join('')}</dl>`
      : hero.lines.length ? `<dl class="facts">${hero.lines.join('')}</dl>` : '',
    !hero.lines.length && hero.hint ? `<p class="hint">${hero.hint}</p>` : '',
    hero.add ? '<div class="actions"><button type="button" class="pill primary" data-action="new-bill">הוספת חשבונית</button></div>' : '',
    isTerm ? '' : chart(service, bills, selected),
  ].join('');

  const status = reminder && reminder.status !== 'later'
    ? `<p class="plan-status ${reminder.status === 'soon' ? '' : 'alert'}">${attentionText(reminder)}</p>` : '';
  const meta = [service.provider, isTerm ? KINDS.term : service.kind === 'usage' ? `${KINDS.usage}, ${CYCLES[service.cycle]}` : CYCLES[service.cycle], store.getCard(service.card)?.name]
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

// ---------- credit cards ----------

const cardKey = (card) => `card-${card.color}`;
const chargeDay = (card, month) => fmtDate(chargeDate(card, month));
const sum = (n) => money(Math.round(n));

function cardTile(card, month) {
  const charge = chargeIn(card, month);
  const c = charge && compareCharge(card, charge);
  const due = chargeDate(card, month) <= today;
  const note = c ? `<span class="service-note ${c.state}">${deltaText(c)}</span>`
    : charge ? '' : `<span class="service-note ${due ? 'over' : ''}">${due ? 'חסר חיוב' : `החיוב ב-${dayAndMonth.format(asDate(chargeDate(card, month)))}`}</span>`;
  return `<li><button type="button" class="service" data-action="open-card" data-id="${card.id}">
    ${vessel(cardKey(card), { percent: offset(c), empty: !charge, line: true })}
    <span class="service-name">${esc(card.name)}</span>
    <span class="service-amount ${charge && plainMoney(charge.amount).length > 7 ? 'long' : ''}">${charge ? money(charge.amount) : '—'}</span>
    ${note}
  </button></li>`;
}

/** What stands between this month and its final amount. A charge that is late comes before one that is still to come. */
function missingText({ missing, waiting, month }) {
  const late = missing.filter((r) => r.due);
  const count = late.length + waiting.length;
  if (count > 1) return `חסרים ${count} סכומים`;
  if (late.length) return `חסר החיוב של ${esc(late[0].card.name)}`;
  if (waiting.length) return `חסר התשלום של ${esc(waiting[0].service.name)}`;
  return missing.length ? `החיוב של ${esc(missing[0].card.name)} ב-${chargeDay(missing[0].card, month)}` : '';
}

/** A month with something missing: this month is still open, an older one is only partial. */
const openLabel = (month) => `${monthTitle(month)}, ${month >= today.slice(0, 7) ? 'עד עכשיו' : 'חלקי'}`;

/** Payments that no card makes, and that were not entered for the month on the screen. */
function waitingCard({ waiting, month }) {
  const [first] = waiting;
  const pills = waiting.map(({ service }) => `<button type="button" class="pill" data-id="${service.id}" ${service.kind === 'term'
    ? 'data-action="open"' : `data-action="new-bill" data-month="${month}"`}>${esc(service.name)}</button>`).join('');
  return `<section class="card ask-card">
    <h2 class="row-name">${waiting.length === 1 ? `חסר התשלום של ${esc(first.service.name)}` : `חסרים ${waiting.length} תשלומים`}</h2>
    <p class="row-sub">לא הוזן תשלום שמתאים ל${monthTitle(month)}. מזינים את הסכום ואת תאריך התשלום, והוא נספר בחודש שבו שולם.</p>
    <div class="actions">${pills}</div>
  </section>`;
}

/** How a service was paid in the month or the charge on the screen. */
function paymentText({ cost, date, assumed, part, parts }) {
  if (cost == null) return 'לא הוזן תשלום';
  if (parts > 1) return `תשלום ${part} מתוך ${parts}`;
  if (date) return `${assumed ? 'התקופה התחילה' : 'שולם'} ב-${dayAndMonth.format(asDate(date))}`;
  return cost ? 'מחיר קבוע לכל חודש' : 'אין תשלום בחיוב הזה';
}

const paymentRow = (payment) => `<li><button type="button" class="row" data-action="open" data-id="${payment.service.id}">
    ${serviceVessel(payment.service)}<span class="row-main"><span class="row-name">${esc(payment.service.name)}</span>
    <span class="row-sub ${payment.cost == null ? 'alert' : ''}">${paymentText(payment)}</span></span>${payment.cost ? money(Math.round(payment.cost * 100) / 100) : ''}<span class="chevron">${icons.forward}</span>
  </button></li>`;

const TOO_MUCH = 'השירותים גדולים מהחיוב. כדאי לבדוק את תאריכי התשלום ואת הסימון.';

// Income is private: its amounts, and whatever gives them away, are covered until the eye is pressed.
const secret = (html) => (state.reveal ? html : '<span class="secret"><span aria-hidden="true">••••</span><span class="sr-only">מוסתר</span></span>');
/** What is left, or what is missing when more went out than came in. */
const leftText = (n) => `<span class="${n < 0 ? 'over' : ''}">${n < 0 ? '<span class="sr-only">מינוס </span>' : ''}${n < 0 ? `<bdi dir="ltr" class="num">−${plainMoney(-n)}</bdi>` : money(n)}</span>`;

/** The top of the month: what came in, and what is left after everything that went out. */
function incomeCard(data, picture) {
  const { total } = incomeIn(data.incomes, picture.month);
  if (!total) return '';
  const left = leftIn(data.incomes, picture);
  const fixed = summarize(data.services, today).total;
  return `<section class="card income-card" aria-label="הכנסות מול הוצאות">
    <button type="button" class="round" data-action="reveal" aria-pressed="${state.reveal}" aria-label="הצגת הסכומים">${state.reveal ? icons.hide : icons.show}</button>
    <dl class="prices">
      <div><dt>נכנס</dt><dd>${secret(money(total))}</dd></div>
      <div><dt>${left == null ? 'נשאר' : 'נשאר לפי מה שהוזן'}</dt><dd>${left == null ? '—' : secret(leftText(left))}</dd></div>
    </dl>
    ${left == null ? '<p class="footnote">כמה נשאר יוצג כשכל הסכומים של החודש יוזנו.</p>' : ''}
    ${fixed ? `<dl class="facts"><div class="fact"><dt>שירותים קבועים<small>הממוצע לחודש, מתוך ההכנסה</small></dt><dd>${secret(`<bdi dir="ltr" class="num">${Math.round((fixed / total) * 100)}%</bdi>`)}</dd></div></dl>` : ''}
  </section>`;
}

function incomeList({ incomes }, month) {
  const { list } = incomeIn(incomes, month);
  // An income of other months only is still reachable from here.
  const others = incomes.filter((x) => !list.some((y) => y.income === x)).map((income) => ({ income, amount: 0, regular: 0, only: true }));
  const text = ({ amount, regular, only }) => (!amount ? 'לא נכנס בחודש הזה' : !only ? 'סכום רגיל' : regular ? 'סכום שונה בחודש הזה' : 'חד-פעמי');
  return `<h2 class="group-title">הכנסות</h2>
    <ul class="group">${[...list, ...others].map((x) => `<li><button type="button" class="row" data-action="edit-income" data-id="${x.income.id}">
      <span class="row-main"><span class="row-name">${esc(x.income.name)}</span><span class="row-sub">${text(x)}</span></span>${x.amount ? secret(money(x.amount)) : ''}<span class="chevron">${icons.forward}</span>
    </button></li>`).join('')}
      <li><button type="button" class="row link" data-action="new-income">הוספת הכנסה</button></li>
    </ul>
    ${incomes.length ? '' : '<p class="footnote">מזינים משכורת פעם אחת, ורואים כמה נשאר בכל חודש. הסכומים מוסתרים עד שלוחצים על העין.</p>'}`;
}

function extraList({ once, extra, month }) {
  return `<h2 class="group-title">הוצאות חד-פעמיות</h2>
    <ul class="group">${once.length > 1 ? `<li class="row sum"><span class="row-main">ב${monthTitle(month)}</span>${money(extra)}</li>` : ''}${once.map((x) => `<li><button type="button" class="row" data-action="edit-extra" data-id="${x.id}">
      <span class="row-main"><span class="row-name">${esc(x.note || EXTRA_TYPES[x.type])}</span><span class="row-sub">${x.note ? `${EXTRA_TYPES[x.type]}, ` : ''}${fmtDate(x.date)}</span></span>${money(x.amount)}<span class="chevron">${icons.forward}</span>
    </button></li>`).join('')}
      <li><button type="button" class="row link" data-action="new-extra">הוספת הוצאה</button></li>
    </ul>
    ${once.length ? '' : '<p class="footnote">מה שירד ישירות מהחשבון, כמו משיכת מזומן או ביט. קנייה בכרטיס כבר נמצאת בחיוב שלו.</p>'}`;
}

/** What was left in each full month, the newest first. */
function leftList(data) {
  const { months, average } = leftByMonth(data, today);
  if (average == null) return '';
  return `<h2 class="group-title">כמה נשאר בכל חודש</h2>
    <dl class="group facts breakdown">${months.map(({ month, left }) => `<div class="fact"><dt>${monthYear.format(monthDate(month))}</dt><dd>${secret(leftText(left))}</dd></div>`).join('')}
      <div class="fact sum"><dt>בממוצע לחודש</dt><dd>${secret(leftText(average))}</dd></div></dl>
    <p class="footnote">לפי מה שהוזן. מזומן, ביט או העברה שלא נרשמו באפליקציה לא ירדו מהסכום.</p>`;
}

function breakdown(picture) {
  const { charged, inCards, rest, extra, total, complete, month } = picture;
  const row = (label, value, extra = '') => `<div class="fact ${extra}"><dt>${label}</dt><dd>${money(value)}</dd></div>`;
  const saved = savedIn(picture);
  const inside = inCards ? row('שירותים', inCards, 'part') + (inCards <= charged ? row('קניות וכל השאר', charged - inCards, 'part') : '') : '';
  return `<h2 class="group-title">ממה זה מורכב</h2>
    <dl class="group facts breakdown">
      ${row('חיובי הכרטיסים', charged)}${inside}
      ${row('שירותים שלא בכרטיס', rest)}
      ${extra ? row('הוצאות חד-פעמיות', extra) : ''}
      ${row(complete ? 'סך הכול בפועל' : openLabel(month), total, 'sum')}${saved ? row('מתוכו לחיסכון והשקעה', saved, 'part') : ''}
    </dl>
    ${inCards > charged ? `<p class="footnote">${TOO_MUCH}</p>` : ''}`;
}

/** Every service that took money this month, by who paid for it. */
function paymentList({ payers, inCards, rest, month }) {
  if (!payers.length) return '';
  const idle = payers.flatMap((p) => p.list).filter((x) => x.cost === 0).map((x) => esc(x.service.name));
  const groups = payers.map(({ card, list, total }) => ({ card, total, shown: list.filter((x) => x.cost !== 0) })).filter((p) => p.shown.length);
  return `<h2 class="group-title">השירותים ששולמו ב${monthTitle(month)}</h2>
    ${groups.map(({ card, total, shown }) => `<ul class="group payer">
      <li class="row sum"><span class="row-main">${card ? esc(card.name) : 'לא בכרטיס'}</span>${money(total)}</li>${shown.map(paymentRow).join('')}</ul>`).join('')}
    <dl class="group facts breakdown"><div class="fact sum"><dt>סך השירותים</dt><dd>${money(inCards + rest)}</dd></div></dl>
    <p class="footnote">${idle.length ? `בלי תשלום החודש: ${idle.join(', ')}. ` : ''}תשלום בכרטיס נספר בחיוב שבו ירד, ותשלום אחר בחודש שבו שולם.</p>`;
}

/** Totals of the months that were entered; pressing one shows it. */
function monthsChart(data, shown) {
  const months = openMonths(data).slice(0, CHART_BARS).reverse();
  if (months.length < 2) return '';
  const pictures = months.map((month) => monthPicture(data, month, today));
  const average = averageMonth(data, today);
  const max = Math.max(...pictures.map((p) => p.total), average?.amount ?? 0) || 1;
  const { hi, lo } = LIQUIDS.total;
  return `<h2 class="group-title">לפי חודשים</h2>
    <div class="chart" style="--hi:${hi};--lo:${lo}" role="group" aria-label="סך הכול בכל חודש, מהישן לחדש"><div class="plot">
      ${average ? `<span class="baseline" style="--at:${(average.amount / max).toFixed(4)}"></span>` : ''}${pictures.map((p) => tube({
      attributes: `data-action="select-month" data-month="${p.month}"`, on: p.month === shown,
      name: `${monthYear.format(monthDate(p.month))}${p.complete ? '' : ', חלקי'}`, tag: Number(p.month.slice(5)), amount: p.total, max, partial: !p.complete,
    })).join('')}</div>
      ${average ? `<p class="chart-key"><i></i><span>בממוצע לחודש ${money(average.amount)}, לפי ${average.months} חודשים מלאים</span></p>` : ''}
    </div>
    <p class="footnote chart-note">${[
      average ? 'הממוצע כולל את החודשים המלאים מתוך 12 האחרונים שהוזנו.' : 'ממוצע יופיע כשיהיו שני חודשים מלאים.',
      pictures.some((p) => !p.complete) && 'עמודה בהירה היא חודש שחסר בו סכום.',
    ].filter(Boolean).join(' ')}</p>`;
}

function monthOnScreen() {
  const data = store.getData();
  return state.month && openMonths(data).includes(state.month) ? state.month : shownMonth(data.cards, today);
}

function cardsScreen() {
  const data = store.getData();
  const { cards, services } = data;
  if (!cards.length) {
    return screen('החודש', `
      <p class="lead">מזינים פעם בחודש את החיוב של כל כרטיס, ורואים כמה החודש עלה באמת. בוחרים צבע לכרטיס הראשון.</p>
      <ul class="starters">${Object.entries(CARD_COLORS).map(([color, label]) => `
        <li><button type="button" data-action="new-card" data-color="${color}">${vessel(`card-${color}`)}<span>${label}</span></button></li>`).join('')}</ul>
      <p class="footnote starters-note">לא צריך מספר כרטיס. מספיק שם.</p>`);
  }
  const month = monthOnScreen();
  const picture = monthPicture(data, month, today);
  const c = compareMonth(data, picture, today);
  const note = c ? (c.state === 'same' ? `כמו ב${monthTitle(addMonths(month, -1))}` : `${deltaText(c)} מ${monthTitle(addMonths(month, -1))}`)
    : missingText(picture);
  const unmarked = services.filter((s) => !s.card).length;
  return screen('החודש', `
    <section aria-label="סיכום ${monthTitle(month)}">
      ${tank('total', offset(c), `
        <p class="tank-label">${picture.complete ? `${incomeIn(data.incomes, month).total ? 'יצא' : 'סך הכול'} ב${monthTitle(month)}` : openLabel(month)}</p>
        ${headline(picture.total)}
        <p class="tank-note">${note}</p>`)}
    </section>
    ${incomeCard(data, picture)}
    <h2 class="sr-only">החיוב של כל כרטיס</h2>
    <ul class="shelf">${cards.map((card) => cardTile(card, month)).join('')}
      <li><button type="button" class="service new" data-action="new-card"><span class="vessel">${icons.plus}</span><span class="service-name">הוספת כרטיס</span></button></li>
    </ul>
    ${unmarked ? `<section class="card ask-card">
      <h2 class="row-name">${unmarked === 1 ? 'שירות אחד עוד לא סומן' : `${unmarked} שירותים עוד לא סומנו`}</h2>
      <p class="row-sub">כרגע הם נספרים כלא בכרטיס. שירות שמחויב בכרטיס נספר ככה פעמיים, עד שמסמנים אותו.</p>
      <div class="actions"><button type="button" class="pill primary" data-action="assign">סימון השירותים</button></div>
    </section>` : picture.waiting.length ? waitingCard(picture) : ''}
    ${incomeList(data, month)}
    ${extraList(picture)}
    ${breakdown(picture)}
    ${monthsChart(data, month)}
    ${leftList(data)}
    ${paymentList(picture)}`);
}

function chargeReminder({ card, month }) {
  const date = chargeDate(card, month);
  return `<li class="card">
    <button type="button" class="row" data-action="open-card" data-id="${card.id}">
      ${vessel(cardKey(card), { empty: true })}
      <span class="row-main"><span class="row-name">${esc(card.name)}</span>
      <span class="row-sub alert">${date === today ? 'היום יום החיוב' : `יום החיוב היה ב-${fmtDate(date)}`}, והסכום עוד לא הוזן</span></span>
      <span class="chevron">${icons.forward}</span>
    </button>
    <div class="actions"><button type="button" class="pill primary" data-action="new-charge" data-id="${card.id}">הזנת החיוב</button></div>
  </li>`;
}

function cardView(card) {
  const charges = sortedCharges(card);
  const { services } = store.getData();
  const selected = charges.find((c) => c.id === state.chargeId) ?? charges[0];
  const c = selected && compareCharge(card, selected);
  const { list, total } = paidBy(card, services, selected?.month ?? chargeMonth(card, today), today);
  const previous = selected && monthTitle(addMonths(selected.month, -1));
  const fact = (label, value, detail = '') => `<div class="fact"><dt>${label}${detail ? `<small>${detail}</small>` : ''}</dt><dd>${value}</dd></div>`;
  const shown = charges.slice(0, CHART_BARS).reverse();
  const max = Math.max(...shown.map((x) => x.amount), 0) || 1;
  const span = (month) => {
    const { from, to } = chargePeriod(card, month);
    return `<bdi>${dayAndMonth.format(asDate(from))} עד ${dayAndMonth.format(asDate(to))}</bdi>`;
  };
  const facts = selected && [
    fact('תאריך החיוב', chargeDay(card, selected.month)),
    fact('תקופת החיוב', span(selected.month)),
    ...(list.length ? [
      fact('שירותים', money(total), total > selected.amount ? TOO_MUCH : ''),
      total <= selected.amount ? fact('קניות וכל השאר', sum(selected.amount - total)) : '',
    ] : []),
  ].join('');
  return `
    <header class="bar"><button type="button" class="text-button back" data-action="back">${icons.back}<span>חזרה</span></button>
      <button type="button" class="text-button edit" data-action="edit-card" data-id="${card.id}">עריכה</button>
      <span class="bar-title" aria-hidden="true">${esc(card.name)}</span></header>
    <main class="content">
      <div class="title-row"><div><h1>${esc(card.name)}</h1><p>החיוב ב-${card.day} בכל חודש</p></div></div>
      ${tank(cardKey(card), offset(c), selected ? `<p class="tank-label">חיוב ${monthTitle(selected.month)}</p>
        ${headline(selected.amount)}
        <p class="tank-note">${c ? (c.state === 'same' ? `כמו ב${previous}` : `${deltaText(c)} מ${previous}`) : ''}</p>`
        : '<p class="tank-label">חיוב חודשי</p><p class="total word">לא הוזן</p><p class="tank-note"></p>')}
      <section class="card bill-card" style="--hi:${LIQUIDS[cardKey(card)].hi};--lo:${LIQUIDS[cardKey(card)].lo}">
        ${selected ? `<dl class="facts">${facts}</dl>` : `<p class="hint">מזינים סכום אחד לחודש, כמו שהוא מופיע בפירוט החיוב.</p>
        <div class="actions"><button type="button" class="pill primary" data-action="new-charge" data-id="${card.id}">הזנת חיוב</button></div>`}
        ${shown.length > 1 ? `<div class="chart" role="group" aria-label="חיובים אחרונים, מהישן לחדש"><div class="plot">${shown.map((x) => tube({
          attributes: `data-action="select-charge" data-charge="${x.id}"`, on: x.id === selected.id,
          name: monthYear.format(monthDate(x.month)), tag: Number(x.month.slice(5)), amount: x.amount, max,
        })).join('')}</div></div>` : ''}
      </section>
      ${services.length ? `<h2 class="group-title">${selected ? `השירותים בחיוב ${monthTitle(selected.month)}` : 'מה מחויב בכרטיס'}</h2>
      <ul class="group">${list.map(paymentRow).join('')}
        <li><button type="button" class="row link" data-action="assign">סימון השירותים</button></li></ul>` : ''}
      ${charges.length ? `<h2 class="group-title">כל החיובים</h2>
      <ul class="group">${charges.map((x) => `<li><button type="button" class="row bill" data-action="edit-charge" data-charge="${x.id}">
        <span class="row-main">${monthYear.format(monthDate(x.month))}<span class="row-sub">${span(x.month)}</span></span>${money(x.amount)}<span class="chevron">${icons.forward}</span>
      </button></li>`).join('')}</ul>` : ''}
    </main>`;
}

// ---------- rendering and navigation ----------

const SCREENS = { services: servicesScreen, cards: cardsScreen, reminders: remindersScreen, settings: settingsScreen };
const TABS = [['services', 'שירותים'], ['cards', 'החודש'], ['reminders', 'תזכורות'], ['settings', 'הגדרות']];

let started = false; // nothing is drawn before the data is there, which may take a code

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

/** What the plus button does here: a card gets a charge, a term gets a new period, anything else gets a bill. */
function addTarget() {
  if (state.cardId || (state.tab === 'cards' && !state.serviceId)) return store.getData().cards.length ? 'charge' : 'card';
  if (state.serviceId && store.getService(state.serviceId)?.kind === 'term') return 'renew';
  return store.getData().services.some((s) => s.kind !== 'term') ? 'bill' : 'service';
}

/** Updates the dock in place, so that the selection slides from tab to tab. */
function renderDock() {
  const { services, cards } = store.getData();
  const urgent = reminders(services, today).filter((r) => r.status !== 'later').length
    + lateBills(services, today).length + cards.filter((card) => dueMonth(card, today)).length + (needsBackup() ? 1 : 0);
  tabs.select(TABS.findIndex(([key]) => key === state.tab));
  dock.querySelectorAll('[data-tab]').forEach((button, i) => {
    const [key, label] = TABS[i];
    button.setAttribute('aria-label', key === 'reminders' && urgent ? `${label}, דורשות טיפול: ${urgent}` : label);
    if (button.dataset.tab === state.tab) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });
  dock.querySelectorAll('.badge').forEach((badge) => badge.remove());
  if (urgent) dock.querySelectorAll('[data-face=reminders]').forEach((face) => face.insertAdjacentHTML('beforeend', `<b class="badge">${urgent}</b>`));
  dock.querySelector('.add').setAttribute('aria-label', { bill: 'הוספת חשבונית', renew: 'חידוש התקופה', service: 'הוספת שירות', charge: 'הוספת חיוב', card: 'הוספת כרטיס' }[addTarget()]);
}

/** The service or the card that is open over the tab. */
const opened = () => state.serviceId ?? state.cardId;
function openedView() {
  const service = store.getService(state.serviceId);
  if (service) return detailView(service);
  const card = store.getCard(state.cardId);
  return card && cardView(card);
}
function paintDetail() {
  paint(detailScreen, openedView());
  settle(detailScreen, opened());
}

function render({ entering = false } = {}) {
  if (!started) return;
  paint(rootScreen, SCREENS[state.tab]());
  if (entering) fillShelf();
  settle(rootScreen, state.tab, entering);
  if (openedView()) paintDetail();
  renderDock();
}

const push = createMotion((x) => {
  // The new screen arrives from the left, as in every right-to-left iOS app.
  const width = stage.clientWidth;
  detailScreen.style.transform = x ? `translate3d(${-x}px, 0, 0)` : '';
  rootScreen.style.transform = x < width ? `translate3d(${(width - x) * 0.25}px, 0, 0)` : '';
});

function showDetail(name, id, animate = true) {
  const wasHidden = detailScreen.hidden;
  Object.assign(state, { serviceId: null, cardId: null, billId: null, chargeId: null, [name === 'card' ? 'cardId' : 'serviceId']: id });
  detailScreen.hidden = false;
  paint(detailScreen, openedView());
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
  const id = opened();
  if (!id) return;
  Object.assign(state, { serviceId: null, cardId: null });
  renderDock();
  rootScreen.inert = false;
  const finish = () => {
    detailScreen.hidden = true;
    detailScreen.innerHTML = '';
    rootScreen.style.transform = '';
  };
  if (animate) push.to(stage.clientWidth, { response: 0.36, onDone: finish });
  else { push.set(stage.clientWidth); finish(); }
  rootScreen.querySelector(`button[data-id="${id}"]`)?.focus({ preventScroll: true });
}

function applyRoute(animate) {
  if (!started) return;
  const [, name, id] = location.hash.split('/');
  if ((name === 'service' && store.getService(id)) || (name === 'card' && store.getCard(id))) {
    if (opened() !== id) showDetail(name, id, animate);
    return;
  }
  hideDetail(animate);
  const tab = Object.hasOwn(SCREENS, name ?? '') ? name : 'services';
  if (tab !== state.tab) {
    state.tab = tab;
    state.month = null;
    render({ entering: true });
    rootScreen.scrollTop = 0;
  }
}

function openDetail(name, id) {
  history.pushState({ pushed: true }, '', `#/${name}/${id}`);
  applyRoute(true);
}
const openService = (id) => openDetail('service', id);
const openCard = (id) => openDetail('card', id);

function goBack() {
  if (history.state?.pushed) return history.back();
  history.replaceState(null, '', `#/${state.tab}`);
  applyRoute(true);
}

function openTab(tab) {
  if (tab === state.tab && !opened()) {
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
    toast(SAVE_FAILED);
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

/** How many payments the price of a period is split into. A number from a backup that is not on the list is added to it. */
const paymentOptions = (selected = 1) => options([...new Set([...Array(12).keys()].map((i) => i + 1).concat(18, 24, MAX_PAYMENTS, selected))]
  .sort((a, b) => a - b).map((n) => [n, n === 1 ? 'תשלום אחד' : `${n} תשלומים`]), selected);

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
    plan = { startDate, endDate, contactDate: addDays(endDate, -DEFAULT_LEAD_DAYS), nextPrice: null, payments: plan.payments };
  }
  const limited = Boolean(plan) || withPlan;
  const { cards } = store.getData();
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
      note.textContent = needsDates(Number(f.cycle.value))
        ? 'המחיר לחיוב אחד. מוסיפים חשבונית בכל תשלום, כדי שייספר בחודש שבו שולם.'
        : 'המחיר לחיוב אחד. מזינים אותו פעם אחת, וחשבונית מוסיפים רק כשהסכום השתנה.';
    } else {
      const amount = parseAmount(f.expected.value);
      const [from, to] = [f.startDate.value, f.endDate.value];
      const dated = isISODate(from) && isISODate(to) && from <= to;
      const change = renew ? compare(amount, service.expected) : null;
      note.innerHTML = amount != null && dated
        ? [perMonth(amount, monthsIn(from, to)), !f.paidOn.value && cards.length > 0 && 'בלי תאריך תשלום, נספר בתחילת התקופה', change && versus({ ...change, against: 'period' })].filter(Boolean).join(', ')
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
        <div data-for="term">${field('מספר תשלומים', `<select name="payments">${paymentOptions(plan?.payments)}</select>`)}</div>
        <div data-for="term">${field('תאריך תשלום<small>לא חובה</small>', `<input type="date" name="paidOn" value="${plan?.paidOn ?? ''}" />`)}</div>
      </div>
      <p class="footnote" data-note aria-live="polite"></p>
      ${cards.length && !renew ? `<h2 class="group-title pay-title" id="pay-title">איך משלמים</h2>
      <div class="kinds pay" role="radiogroup" aria-labelledby="pay-title">${[...cards.map((c) => [c.id, `card-${c.color}`, c.name]), ['none', 'other', 'לא בכרטיס']].map(([value, key, label]) => `
        <label><input type="radio" name="pay" value="${value}" ${service?.card === value ? 'checked' : ''} />${vessel(key)}<span>${esc(label)}</span></label>`).join('')}</div>
      <p class="footnote">שירות שמחויב בכרטיס כבר נמצא בתוך החיוב שלו, ולכן לא נספר שוב בסך הכול.</p>` : ''}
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
          const payments = Number(f.payments.value);
          nextPlan = { ...(isTerm && { startDate }), endDate, contactDate, nextPrice: next.value, ...(isTerm && payments > 1 && { payments }), ...(isTerm && isISODate(f.paidOn.value) && { paidOn: f.paidOn.value }) };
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
        card: f.pay?.value || service?.card,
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

/** The tank of a form, with the amount typed right into it. */
const amountTank = (key, amount) => tank(key, null, `<label class="field amount-field"><span class="sr-only">סכום בשקלים</span>
    <span class="amount-box" dir="ltr"><span aria-hidden="true">₪</span>
    <input name="amount" inputmode="decimal" placeholder="0" value="${amount ?? ''}" enterkeyhint="done" /></span>
  </label>
  <p class="tank-note live" aria-live="polite"></p>`, 'entry');
function sizeAmount(form) {
  const typed = form.elements.amount.value.trim().length;
  form.querySelector('.amount-box').className = `amount-box ${typed > 7 ? 'longer' : typed > 5 ? 'long' : ''}`;
}

function billForm({ serviceId = null, bill = null, date = today } = {}) {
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
    sizeAmount(form);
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
      ${amountTank(chosen.category, bill?.amount)}
      <div class="fields">
        ${field('שירות', `<select name="service" ${bill ? 'disabled' : ''}>${options(services.map((s) => [s.id, s.name]), chosen.id)}</select>`)}
        ${field(bill?.endDate ? 'תחילת התקופה' : 'תאריך תשלום', `<input type="date" name="date" value="${bill?.date ?? date}" />`)}
        ${bill?.endDate ? field('תאריך תשלום<small>לא חובה</small>', `<input type="date" name="paidOn" value="${bill.paidOn ?? ''}" />`) : ''}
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
        ...(bill?.endDate && { endDate: bill.endDate, payments: bill.payments, paidOn: f.paidOn.value }), ...months,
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

function cardForm({ card = null, color = null } = {}) {
  const used = store.getData().cards.map((c) => c.color);
  const chosen = card?.color ?? color ?? Object.keys(CARD_COLORS).find((c) => !used.includes(c)) ?? 'blue';
  openSheet({
    title: card ? 'עריכת כרטיס' : 'כרטיס חדש',
    save: 'שמירת הכרטיס',
    body: `
      <div class="kinds" role="radiogroup" aria-label="צבע הכרטיס">${Object.entries(CARD_COLORS).map(([key, label]) => `
        <label><input type="radio" name="color" value="${key}" ${key === chosen ? 'checked' : ''} />${vessel(`card-${key}`)}<span>${label}</span></label>`).join('')}</div>
      <div class="fields">
        ${field('שם', `<input name="name" maxlength="30" placeholder="למשל ויזה" value="${esc(card?.name ?? '')}" enterkeyhint="done" />`)}
        ${field('יום החיוב', `<select name="day">${options(Array.from({ length: LAST_CARD_DAY }, (_, i) => [i + 1, `${i + 1} בחודש`]), card?.day ?? 10)}</select>`)}
      </div>
      <p class="footnote">לא צריך מספר כרטיס. מספיק שם שמבדיל בין הכרטיסים.</p>
      ${card ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת הכרטיס</button></div>' : ''}`,
    async onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      const count = card.charges.length;
      const linked = store.getData().services.some((s) => s.card === card.id);
      const yes = await choose({
        title: `למחוק את ${card.name}?`,
        message: [
          count && (count === 1 ? 'גם החיוב שנשמר יימחק.' : `גם ${count} החיובים שנשמרו יימחקו.`),
          linked && 'השירותים שמחויבים בו יישארו, בלי סימון.',
          'אי אפשר לשחזר.',
        ].filter(Boolean).join(' '),
        actions: [{ label: 'מחיקת הכרטיס', value: true, destructive: true }],
      });
      if (!yes) return;
      if (save((d) => { d.cards = d.cards.filter((c) => c.id !== card.id); })) {
        close();
        if (state.cardId === card.id) goBack();
        toast('הכרטיס נמחק');
      }
    },
    onSave(form) {
      const f = form.elements;
      const name = f.name.value.trim();
      // The app keeps no card numbers, also when one is typed by habit.
      const number = name.replace(/\D/g, '').length >= 8;
      if (!name || number) {
        setError(form, 'name', number ? 'לא שומרים מספר כרטיס. מספיק שם' : 'חסר שם');
        return false;
      }
      const id = card?.id ?? newId();
      const values = { name, color: f.color.value, day: Number(f.day.value) };
      const saved = save((d) => {
        const existing = d.cards.find((c) => c.id === id);
        if (existing) Object.assign(existing, values);
        else d.cards.push({ id, ...values, charges: [] });
      });
      if (!saved) return false;
      if (!card) openCard(id);
      toast(card ? 'השינויים נשמרו' : 'הכרטיס נוסף');
      return true;
    },
  });
}

function chargeForm({ cardId = null, charge = null } = {}) {
  const { cards } = store.getData();
  // From the list of cards, the one that is waiting for its amount comes first.
  const chosen = cards.find((c) => c.id === cardId) ?? cards.find((c) => dueMonth(c, today)) ?? cards[0];
  let monthTouched = Boolean(charge);
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: 28 }, (_, i) => addMonths(thisMonth, 2 - i));
  const setMonth = (select, value) => {
    if (![...select.options].some((o) => o.value === value)) select.add(new Option(monthYear.format(monthDate(value)), value), 0);
    select.value = value;
  };

  const preview = (form) => {
    const f = form.elements;
    const card = store.getCard(f.card.value);
    const month = f.month.value;
    const amount = parseAmount(f.amount.value);
    const box = form.querySelector('.tank');
    sizeAmount(form);
    dyeTank(box, cardKey(card));
    const c = compareCharge(card, { month, amount: amount ?? 0 });
    const before = monthTitle(addMonths(month, -1));
    setTank(box, amount == null ? null : offset(c));
    form.querySelector('.live').innerHTML = !c ? '' : amount == null ? `ב${before}: ${money(c.base)}`
      : c.state === 'same' ? `כמו ב${before}` : `${deltaText(c)} מ${before}`;
    const { from, to } = chargePeriod(card, month);
    form.querySelector('[data-period]').textContent = `החיוב ב-${chargeDay(card, month)}, על התקופה ${dayAndMonth.format(asDate(from))} עד ${dayAndMonth.format(asDate(to))}.`;
  };

  openSheet({
    title: charge ? 'עריכת חיוב' : 'חיוב חדש',
    save: 'שמירת החיוב',
    body: `
      ${amountTank(cardKey(chosen), charge?.amount)}
      <div class="fields">
        ${field('כרטיס', `<select name="card" ${charge ? 'disabled' : ''}>${options(cards.map((c) => [c.id, c.name]), chosen.id)}</select>`)}
        ${field('חודש החיוב', `<select name="month">${options(months.map((m) => [m, monthYear.format(monthDate(m))]), '')}</select>`)}
      </div>
      <p class="footnote" data-period aria-live="polite"></p>
      ${charge ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת החיוב</button></div>' : ''}`,
    onReady(form) {
      setMonth(form.elements.month, charge?.month ?? suggestChargeMonth(chosen, today));
      preview(form);
      if (!charge) form.elements.amount.focus({ preventScroll: true });
    },
    onInput(form, target) {
      const f = form.elements;
      if (target.name === 'month') monthTouched = true;
      if (target.name === 'card') {
        clearError(f.month.closest('.field'));
        if (!monthTouched) setMonth(f.month, suggestChargeMonth(store.getCard(f.card.value), today));
      }
      preview(form);
    },
    onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      const owner = chosen.id;
      if (!save((d) => {
        const card = d.cards.find((c) => c.id === owner);
        card.charges = card.charges.filter((c) => c.id !== charge.id);
      })) return;
      close();
      toast('החיוב נמחק', () => save((d) => { d.cards.find((c) => c.id === owner)?.charges.push(charge); }));
    },
    onSave(form) {
      const f = form.elements;
      const amount = readAmount(form, 'amount', { required: true });
      const month = f.month.value;
      const taken = chargeIn(store.getCard(f.card.value), month);
      const double = Boolean(taken) && taken.id !== charge?.id;
      if (double) setError(form, 'month', `כבר הוזן חיוב לחודש הזה: ${plainMoney(taken.amount)}`);
      if (!amount.ok || double) return false;
      const entry = { id: charge?.id ?? newId(), month, amount: amount.value };
      const target = f.card.value;
      // Set before saving, so that the month that was entered is the one on the screen. The tab behind an open card keeps its own.
      const before = { month: state.month, chargeId: state.chargeId };
      Object.assign(state, state.cardId ? { chargeId: entry.id } : { month });
      const saved = save((d) => {
        const card = d.cards.find((c) => c.id === target);
        card.charges = [...card.charges.filter((c) => c.id !== entry.id), entry];
      });
      if (!saved) {
        Object.assign(state, before);
        return false;
      }
      toast('החיוב נשמר');
      return true;
    },
  });
}

/** A new income, or another amount for one: for a single month, or from a month on. */
function incomeForm({ income = null } = {}) {
  const shown = monthOnScreen();
  // A new regular income starts with the first month that was entered, so that the older months are right as well.
  const first = chargedMonths(store.getData().cards).at(-1) ?? shown;
  const thisMonth = today.slice(0, 7);
  const months = [...new Set([...Array.from({ length: 28 }, (_, i) => addMonths(thisMonth, 2 - i)), shown, first])].sort().reverse();
  const steps = income?.steps ?? [];
  const known = (month) => (income ? amountIn(income, month) : '');
  const start = !income ? first : known(shown) ? shown : steps.at(-1).month;
  let monthTouched = Boolean(income);
  let amountTouched = !income;

  const preview = (form) => {
    const f = form.elements;
    const month = f.month.value;
    const only = f.scope.value === 'only';
    const name = monthTitle(month);
    sizeAmount(form);
    form.querySelector('.live').textContent = only ? `רק ב${name}` : `מ${name} והלאה`;
    const regular = only ? regularIn({ steps }, month) : 0;
    form.querySelector('[data-note]').innerHTML = regular ? `הסכום הרגיל נשאר ${money(regular)}. כדי לבטל שינוי של חודש, מזינים שוב את הסכום הרגיל.`
      : only ? 'מתאים לבונוס, החזר מס או מתנה.'
        : income ? 'החודשים שלפני כן לא ישתנו. אם ההכנסה הפסיקה, מזינים 0.' : 'הסכום נספר לבד בכל חודש, עד שמשנים אותו.';
  };

  openSheet({
    title: income ? 'עדכון הכנסה' : 'הכנסה חדשה',
    save: 'שמירת ההכנסה',
    body: `
      ${amountTank('income', known(start))}
      <div class="fields">
        ${field('שם', `<input name="name" maxlength="30" value="${esc(income?.name ?? 'משכורת')}" enterkeyhint="done" />`)}
        ${field('חודש', `<select name="month">${options(months.map((m) => [m, monthYear.format(monthDate(m))]), start)}</select>`)}
      </div>
      <fieldset class="segments charge"><legend class="sr-only">לאילו חודשים</legend>${[['on', 'מהחודש והלאה'], ['only', 'רק בחודש הזה']].map(([key, label]) => `
        <label><input type="radio" name="scope" value="${key}" ${key === (income ? 'only' : 'on') ? 'checked' : ''} /><span>${label}</span></label>`).join('')}</fieldset>
      <p class="footnote" data-note aria-live="polite"></p>
      <p class="footnote">מזינים נטו, לפי החודש שבו הכסף נכנס לבנק. משכורת נובמבר שנכנסה בדצמבר נספרת בדצמבר.</p>
      ${income ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת ההכנסה</button></div>' : ''}`,
    onReady(form) {
      preview(form);
      if (!income) form.elements.amount.focus({ preventScroll: true });
    },
    onInput(form, target) {
      const f = form.elements;
      if (target.name === 'amount') amountTouched = true;
      if (target.name === 'month') monthTouched = true;
      // A bonus most likely belongs to the month on the screen, a salary to all of them.
      if (target.name === 'scope' && !monthTouched) f.month.value = target.value === 'only' ? shown : first;
      if (target.name === 'month' && !amountTouched) f.amount.value = known(target.value);
      preview(form);
    },
    async onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      const yes = await choose({
        title: `למחוק את ${income.name}?`,
        message: steps.every((s) => s.only) ? 'היא תרד מהסכום של החודש שבו נרשמה.'
          : 'ההכנסה תימחק מכל החודשים, גם מהקודמים. אם היא רק הפסיקה, עדיף להזין 0 מהחודש והלאה.',
        actions: [{ label: 'מחיקת ההכנסה', value: true, destructive: true }],
      });
      if (!yes || !save((d) => { d.incomes = d.incomes.filter((x) => x.id !== income.id); })) return;
      close();
      toast('ההכנסה נמחקה', () => save((d) => { d.incomes.push(income); }));
    },
    onSave(form) {
      const f = form.elements;
      const name = f.name.value.trim();
      if (!name) setError(form, 'name', 'חסר שם');
      const amount = readAmount(form, 'amount', { required: true });
      if (!name || !amount.ok) return false;
      const next = withAmount({ id: income?.id ?? newId(), steps, name }, { month: f.month.value, amount: amount.value, only: f.scope.value === 'only' });
      if (!next.steps.length) {
        setError(form, 'amount', income ? 'כדי להסיר, לוחצים על מחיקת ההכנסה' : 'מזינים סכום גדול מ-0');
        return false;
      }
      const saved = save((d) => {
        const at = d.incomes.findIndex((x) => x.id === next.id);
        if (at < 0) d.incomes.push(next);
        else d.incomes[at] = next;
      });
      if (saved) toast('ההכנסה נשמרה');
      return saved;
    },
  });
}

/** Money that left the account once, outside the cards. */
function extraForm({ extra = null } = {}) {
  const first = chargedMonths(store.getData().cards).at(-1);
  const preview = (form) => {
    const f = form.elements;
    sizeAmount(form);
    form.querySelector('.live').textContent = isISODate(f.date.value) ? `נספר ב${monthTitle(f.date.value.slice(0, 7))}` : '';
  };
  openSheet({
    title: extra ? 'עריכת הוצאה' : 'הוצאה חד-פעמית',
    save: 'שמירת ההוצאה',
    body: `
      ${amountTank('other', extra?.amount)}
      <fieldset class="segments charge"><legend class="sr-only">איך שולם</legend>${Object.entries(EXTRA_TYPES).map(([key, label]) => `
        <label><input type="radio" name="type" value="${key}" ${key === (extra?.type ?? 'cash') ? 'checked' : ''} /><span>${label}</span></label>`).join('')}</fieldset>
      <div class="fields">
        ${field('מה זה היה', `<input name="note" maxlength="60" placeholder="לא חובה" value="${esc(extra?.note ?? '')}" enterkeyhint="done" />`)}
        ${field('תאריך', `<input type="date" name="date" value="${extra?.date ?? (monthOnScreen() < today.slice(0, 7) ? '' : today)}" />`)}
      </div>
      <p class="footnote">רק מה שירד ישירות מהחשבון. קנייה בכרטיס כבר נמצאת בחיוב שלו, ורישום כאן יספור אותה פעמיים.</p>
      ${extra ? '<div class="fields"><button type="button" class="row link destructive" data-delete>מחיקת ההוצאה</button></div>' : ''}`,
    onReady(form) {
      preview(form);
      if (!extra) form.elements.amount.focus({ preventScroll: true });
    },
    onInput: preview,
    onClick(form, target, close) {
      if (!target.closest('[data-delete]')) return;
      if (!save((d) => { d.extras = d.extras.filter((x) => x.id !== extra.id); })) return;
      close();
      toast('ההוצאה נמחקה', () => save((d) => { d.extras.push(extra); }));
    },
    onSave(form) {
      const f = form.elements;
      const amount = readAmount(form, 'amount', { required: true });
      if (amount.value === 0) setError(form, 'amount', 'מזינים סכום גדול מ-0');
      const date = f.date.value;
      const month = date.slice(0, 7);
      // A month from before the first charge has no screen of its own, so the expense would never be seen.
      const problem = !isISODate(date) ? 'חסר תאריך' : date > today ? 'התאריך עוד לא הגיע'
        : first && month < first ? `החודש הראשון שהוזן הוא ${monthYear.format(monthDate(first))}` : null;
      if (problem) setError(form, 'date', problem);
      if (!amount.value || problem) return false;
      const entry = { id: extra?.id ?? newId(), type: f.type.value, note: f.note.value, amount: amount.value, date };
      const before = state.month;
      state.month = month;
      const saved = save((d) => { d.extras = [...d.extras.filter((x) => x.id !== entry.id), entry]; });
      if (saved) toast(`ההוצאה נשמרה ב${monthTitle(month)}`);
      else state.month = before;
      return saved;
    },
  });
}

/** One sheet for all services. What was not marked yet starts as "not by card", so only the exceptions need a touch. */
function assignForm() {
  const data = store.getData();
  const services = arranged(data, today);
  const choices = [['none', 'לא בכרטיס'], ...data.cards.map((c) => [c.id, c.name])];
  openSheet({
    title: 'איך משלמים',
    save: 'שמירת הסימון',
    body: `
      <p class="footnote assign-note">בוחרים כרטיס לכל שירות שמחויב בו. כל השאר יישמרו כלא בכרטיס.</p>
      <div class="fields assign">${services.map((s) => field(esc(s.name), `<select name="pay-${s.id}">${options(choices, s.card ?? 'none')}</select>`)).join('')}</div>`,
    onInput: (form, target) => target.classList.toggle('off', target.value === 'none'),
    onReady: (form) => form.querySelectorAll('select').forEach((el) => el.classList.toggle('off', el.value === 'none')),
    onSave(form) {
      const saved = save((d) => {
        for (const s of d.services) s.card = form.elements[`pay-${s.id}`]?.value ?? s.card;
      });
      if (saved) toast('הסימון נשמר');
      return saved;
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
  if (!(await deliver(file))) return false;
  localStorage.setItem(BACKUP_KEY, today);
  localStorage.setItem(BACKUP_MARK_KEY, fingerprint(data));
  render();
  toast('הגיבוי נשמר');
  return true;
}

const contentsText = ({ services, cards, incomes, extras }) => `${services.length} שירותים${cards.length > 1 ? ` ו-${cards.length} כרטיסים` : cards.length ? ' וכרטיס אחד' : ''}${incomes.length ? ', עם הכנסות' : ''}${extras.length ? `, ${extras.length === 1 ? 'והוצאה חד-פעמית אחת' : `ו-${extras.length} הוצאות חד-פעמיות`}` : ''}`;

function restore() {
  pickFile(async (file) => {
    let incoming;
    try {
      incoming = normalizeData(JSON.parse(await file.text()));
    } catch {
      toast('הקובץ אינו גיבוי של האפליקציה');
      return;
    }
    const now = store.getData();
    const yes = await choose({
      title: 'לשחזר מהגיבוי?',
      message: `בגיבוי ${contentsText(incoming)}.${isEmpty(now) ? '' : ` הם יחליפו את מה שבמכשיר: ${contentsText(now)}.`}`,
      actions: [{ label: 'שחזור', value: true, destructive: !isEmpty(now) }],
    });
    if (!yes || !save(() => incoming)) return;
    // What is on the device now is also in the file.
    localStorage.setItem(BACKUP_MARK_KEY, fingerprint(store.getData()));
    render();
    toast('הגיבוי שוחזר');
  });
}

async function erase() {
  const yes = await choose({
    title: 'למחוק את כל הנתונים?',
    message: 'כל השירותים, החשבוניות, הכרטיסים, ההכנסות וההוצאות החד-פעמיות יימחקו מהמכשיר. אפשר לשחזר רק מקובץ גיבוי.',
    actions: [{ label: 'מחיקת הכול', value: true, destructive: true }],
  });
  if (yes && save(() => ({ services: [] }))) toast('הנתונים נמחקו');
}

// ---------- the lock ----------

const SAVE_FAILED = 'השמירה נכשלה. כדאי לפנות מקום במכשיר ולנסות שוב.';
// Typed as text and drawn as dots: a password field would offer to invent a code that nobody remembers.
const codeField = (label, name) => field(label, `<input name="${name}" class="code" type="text" dir="ltr" maxlength="64" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" />`);

/** Asks for a new code twice, and hands it over. */
function newCodeForm({ title, save, onCode }) {
  openSheet({
    title,
    save,
    body: `<div class="fields">${codeField('קוד חדש', 'code')}${codeField('שוב, לאישור', 'again')}</div>
      <p class="footnote">לפחות ${MIN_CODE} ספרות או אותיות. ככל שהקוד ארוך יותר, קשה יותר לנחש אותו.</p>
      <p class="footnote">הקוד לא נשמר בשום מקום ואי אפשר לשחזר אותו. אם הוא נשכח, ממשיכים מקובץ גיבוי.</p>`,
    onReady: (form) => form.elements.code.focus({ preventScroll: true }),
    async onSave(form) {
      const { code, again } = form.elements;
      if (code.value.length < MIN_CODE) return setError(form, 'code', `לפחות ${MIN_CODE} תווים`);
      if (again.value !== code.value) return setError(form, 'again', 'הקוד השני שונה מהראשון');
      try {
        await onCode(code.value);
        return true;
      } catch {
        return toast(SAVE_FAILED);
      }
    },
  });
}

/** Asks for the present code, and goes on with the key it opens. */
function askCode({ title, save, onKey }) {
  let raw;
  openSheet({
    title,
    save,
    body: `<div class="fields">${codeField('הקוד הנוכחי', 'code')}</div>`,
    onReady: (form) => form.elements.code.focus({ preventScroll: true }),
    async onSave(form) {
      raw = await openWithCode(store.getVault(), form.elements.code.value);
      if (!raw) return setError(form, 'code', 'הקוד לא נכון');
      setTimeout(() => onKey(raw)); // after this sheet has closed
      return true;
    },
  });
}

async function setLock() {
  const saved = isEmpty() || localStorage.getItem(BACKUP_MARK_KEY) === fingerprint(store.getData());
  if (!saved) {
    const first = await choose({
      title: 'לשמור גיבוי לפני הנעילה?',
      message: 'אם הקוד יישכח, רק קובץ גיבוי יחזיר את הנתונים.',
      actions: [{ label: 'שמירת גיבוי', value: 'backup' }, { label: 'להמשיך בלי גיבוי', value: 'go' }],
    });
    if (!first || (first === 'backup' && !(await backup()))) return;
  }
  newCodeForm({
    title: 'נעילת האפליקציה',
    save: 'הפעלת הנעילה',
    async onCode(code) {
      const raw = await store.lock(code);
      render();
      // The question about Face ID says it as well; a message would cover its button.
      if (faceReady) setTimeout(() => addFace(raw, 'הנעילה הופעלה. '), 400);
      else toast('הנעילה הופעלה');
    },
  });
}

async function addFace(raw, news = '') {
  // The phone shows Face ID only right after a tap, so there is always one here.
  const yes = await choose({
    title: 'לפתוח גם עם Face ID?',
    message: `${news}האייפון ישמור מפתח גישה לאפליקציה, והקוד ימשיך לעבוד תמיד.`,
    actions: [{ label: 'הפעלת Face ID', value: true }],
    cancel: 'רק עם קוד',
  });
  if (!yes) return;
  try {
    const face = await wrapWithFace(raw, () => choose({
      title: 'עוד אישור אחד', message: 'צריך זיהוי נוסף כדי לסיים.', actions: [{ label: 'המשך', value: true }],
    }));
    if (!face) return toast('Face ID לא זמין כאן. האפליקציה נפתחת עם הקוד.');
    await store.setFace(face);
    render();
    toast('Face ID הופעל');
  } catch {
    toast('Face ID לא הופעל. אפשר לנסות שוב בהגדרות.');
  }
}

const changeCode = () => askCode({
  title: 'שינוי הקוד',
  save: 'המשך',
  onKey: (raw) => newCodeForm({
    title: 'קוד חדש',
    save: 'שמירת הקוד',
    async onCode(code) {
      await store.setCode(raw, code);
      toast('הקוד שונה');
    },
  }),
});

const removeLock = () => askCode({
  title: 'ביטול הנעילה',
  save: 'ביטול הנעילה',
  async onKey() {
    try {
      await store.unlockForGood();
      render();
      toast('הנעילה בוטלה');
    } catch { toast(SAVE_FAILED); }
  },
});

async function removeFace() {
  try {
    await store.setFace(undefined);
    render();
    toast('Face ID בוטל. האפליקציה נפתחת עם הקוד.');
  } catch { toast(SAVE_FAILED); }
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
    charge: () => chargeForm({ cardId: state.cardId }),
    card: () => cardForm(),
  })[addTarget()](),
  renew: (d) => serviceForm({ service: store.getService(d.id), renew: true }),
  'new-service': (d) => serviceForm({ category: d.category }),
  'edit-service': (d) => serviceForm({ service: store.getService(d.id) }),
  'add-plan': (d) => serviceForm({ service: store.getService(d.id), withPlan: true }),
  // For an older month the date is left empty, so that today is not saved by mistake.
  'new-bill': (d) => billForm({ serviceId: d.id ?? state.serviceId, date: d.month && d.month < today.slice(0, 7) ? '' : today }),
  'edit-bill': (d) => billForm({
    serviceId: state.serviceId,
    bill: store.getService(state.serviceId).bills.find((b) => b.id === d.bill),
  }),
  'select-bill': (d) => {
    state.billId = d.bill;
    paintDetail();
    detailScreen.querySelector(`.column[data-bill="${d.bill}"]`)?.focus({ preventScroll: true });
  },
  'open-card': (d) => openCard(d.id),
  'new-card': (d) => cardForm({ color: d.color }),
  'edit-card': (d) => cardForm({ card: store.getCard(d.id) }),
  'new-charge': (d) => chargeForm({ cardId: d.id }),
  'edit-charge': (d) => chargeForm({ cardId: state.cardId, charge: store.getCard(state.cardId).charges.find((c) => c.id === d.charge) }),
  'select-charge': (d) => {
    state.chargeId = d.charge;
    paintDetail();
    detailScreen.querySelector(`.column[data-charge="${d.charge}"]`)?.focus({ preventScroll: true });
  },
  'select-month': (d) => {
    state.month = d.month;
    render();
    rootScreen.querySelector(`.column[data-month="${d.month}"]`)?.focus({ preventScroll: true });
  },
  assign: assignForm,
  'new-income': () => incomeForm(),
  'new-extra': () => extraForm(),
  'edit-extra': (d) => extraForm({ extra: store.getData().extras.find((x) => x.id === d.id) }),
  'edit-income': (d) => incomeForm({ income: store.getIncome(d.id) }),
  reveal: () => {
    state.reveal = !state.reveal;
    render();
    rootScreen.querySelector('[data-action="reveal"]')?.focus({ preventScroll: true });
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
  'set-lock': setLock,
  'change-code': changeCode,
  'remove-lock': removeLock,
  'add-face': () => askCode({ title: 'הוספת Face ID', save: 'המשך', onKey: addFace }),
  'remove-face': removeFace,
  backup,
  restore,
  erase,
};

stage.addEventListener('click', (e) => {
  const target = e.target.closest('[data-action]');
  if (target) actions[target.dataset.action](target.dataset);
});

enableArranging(rootScreen, {
  list: '[data-arrange]',
  bounds: () => ({ top: rootScreen.querySelector('.bar').getBoundingClientRect().bottom, bottom: dock.getBoundingClientRect().top }),
  onMove(id, index) {
    const first = store.getData().order !== 'own';
    if (!save((data) => moved(data, today, id, index))) return render();
    if (first) toast('מעכשיו נשמר הסדר שלך', () => save((data) => withOrder(data, today, 'cost')));
  },
});

let leftAt = Date.now();
document.addEventListener('visibilitychange', () => {
  const now = toISO(new Date());
  // With a lock, the picture of the app among the open apps stays empty as well.
  if (document.hidden) leftAt = Date.now();
  else if (store.hasLock() && Date.now() - leftAt >= LOCK_AFTER) showGate();
  document.documentElement.classList.toggle('away', document.hidden && store.hasLock());
  // Whoever picks up the phone next does not see the income.
  if (document.hidden && state.reveal) {
    state.reveal = false;
    render();
  }
  if (!document.hidden && now !== today) {
    today = now;
    render();
  }
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render());

// ---------- start ----------

installGlass();
store.load();
store.whenSaveFails(() => toast(SAVE_FAILED));

function start() {
  if (started) return;
  started = true;
  noteFirstUse();
  store.subscribe(() => {
    noteFirstUse();
    render();
  });
  render({ entering: true });
  applyRoute(false);
}

const gate = createGate({
  onOpen: start,
  onReset(restored) {
    // What is on the device now is also in the file.
    if (restored) localStorage.setItem(BACKUP_MARK_KEY, fingerprint(store.getData()));
    else for (const old of [BACKUP_KEY, BACKUP_MARK_KEY, SINCE_KEY]) localStorage.removeItem(old);
    sessionStorage.setItem(RESET_KEY, restored ? 'restored' : 'empty');
    // A clean start: nothing of the old data stays on the screen or in memory.
    history.replaceState(null, '', location.pathname + location.search);
    location.reload();
  },
  describe: contentsText,
  backupText() {
    const last = localStorage.getItem(BACKUP_KEY);
    return isISODate(last) ? `הגיבוי האחרון מהמכשיר הזה נשמר ב-${fmtDate(last)}.` : 'מהמכשיר הזה עוד לא נשמר גיבוי.';
  },
});
function showGate() {
  toastBox.innerHTML = '';
  gate.show();
}
if (store.hasLock()) showGate();
else start();

canUseFace().then((ready) => {
  faceReady = ready;
  if (state.tab === 'settings') render();
});
const wasReset = sessionStorage.getItem(RESET_KEY);
if (wasReset) {
  sessionStorage.removeItem(RESET_KEY);
  toast(wasReset === 'restored' ? 'הגיבוי שוחזר. אפשר לקבוע קוד חדש בהגדרות.' : 'האפליקציה אופסה');
}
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
    // An open lock would have to be opened again, so with one the change waits for the next time it closes.
    const busy = store.hasLock() ? !gate.isIdle() : document.querySelector('.layer, .lifted, .tab-lens.glass');
    if (busy) return setTimeout(reload, 1000);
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
