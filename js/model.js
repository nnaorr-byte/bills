// Pure domain logic: no DOM, no storage. Dates are local 'YYYY-MM-DD' strings.

/** short: the label inside its own group, where "insurance" is already said. */
export const CATEGORIES = {
  electricity: { label: 'חשמל', cycle: 2, kind: 'usage' },
  water: { label: 'מים', cycle: 2, kind: 'usage' },
  gas: { label: 'גז', cycle: 2, kind: 'usage' },
  internet: { label: 'אינטרנט', cycle: 1, kind: 'fixed' },
  mobile: { label: 'סלולר', cycle: 1, kind: 'fixed' },
  tv: { label: 'טלוויזיה', cycle: 1, kind: 'fixed' },
  arnona: { label: 'ארנונה', cycle: 2, kind: 'fixed' },
  building: { label: 'ועד בית', cycle: 1, kind: 'fixed' },
  rent: { label: 'שכר דירה', cycle: 1, kind: 'fixed' },
  loan: { label: 'משכנתא והלוואה', cycle: 1, kind: 'fixed' },
  alarm: { label: 'מוקד ואבטחה', cycle: 1, kind: 'fixed' },
  bundle: { label: 'אינטרנט וטלוויזיה', cycle: 1, kind: 'fixed' },
  streaming: { label: 'סטרימינג', cycle: 1, kind: 'fixed' },
  cloud: { label: 'אחסון בענן', cycle: 1, kind: 'fixed' },
  subscription: { label: 'מנוי', cycle: 1, kind: 'fixed' },
  car: { label: 'ביטוח רכב', short: 'רכב', cycle: 1, kind: 'term' },
  home: { label: 'ביטוח דירה', short: 'דירה', cycle: 1, kind: 'term' },
  health: { label: 'ביטוח בריאות', short: 'בריאות', cycle: 1, kind: 'fixed' },
  illness: { label: 'ביטוח מחלות קשות', short: 'מחלות קשות', cycle: 1, kind: 'fixed' },
  life: { label: 'ביטוח חיים', short: 'חיים', cycle: 1, kind: 'fixed' },
  travel: { label: 'ביטוח נסיעות', short: 'נסיעות', cycle: 1, kind: 'term' },
  insurance: { label: 'ביטוח', short: 'אחר', cycle: 1, kind: 'term' },
  invest: { label: 'קופת גמל והשקעה', short: 'גמל והשקעה', cycle: 1, kind: 'fixed' },
  education: { label: 'חינוך וחוגים', cycle: 1, kind: 'fixed' },
  gym: { label: 'חדר כושר', cycle: 1, kind: 'fixed' },
  vehicle: { label: 'רכב', cycle: 1, kind: 'fixed' },
  other: { label: 'אחר', cycle: 1, kind: 'fixed' },
};

/** How the categories are laid out when one is chosen. */
export const GROUPS = {
  house: { label: 'בית', categories: ['electricity', 'water', 'gas', 'arnona', 'building', 'rent', 'loan', 'alarm'] },
  media: { label: 'תקשורת', categories: ['internet', 'bundle', 'tv', 'mobile', 'streaming', 'cloud', 'subscription'] },
  insurance: { label: 'ביטוח', categories: ['car', 'home', 'health', 'illness', 'life', 'travel', 'insurance'] },
  more: { label: 'עוד', categories: ['invest', 'education', 'gym', 'vehicle', 'other'] },
};
export const groupOf = (category) => Object.keys(GROUPS).find((g) => GROUPS[g].categories.includes(category));

/** Data from version 1 knew only "insurance" and "internet"; the name says which kind it is. The first match wins. */
const FINER = {
  insurance: [
    ['illness', /מחלות? קש/], ['car', /רכב|מקיף|חובה/], ['life', /חיים|ריסק/], ['home', /דירה|מבנה|תכולה/],
    ['travel', /נסיעות|חו["״']?ל/], ['health', /בריאות|שיניים|סיעוד/],
  ],
  internet: [['bundle', /טלו?ויזיה/]],
  tv: [['bundle', /אינטרנט/]],
};
const finer = (category, name) => FINER[category]?.find(([, words]) => words.test(name))?.[0] ?? category;

/**
 * How a service is charged.
 * usage: the amount is known only when a bill arrives. fixed: one agreed price per charge.
 * term: one price for a whole period; a past period is kept as a bill that also has an endDate.
 */
export const KINDS = { usage: 'לפי שימוש', fixed: 'מחיר קבוע', term: 'לתקופה' };

export const CYCLES = { 1: 'כל חודש', 2: 'כל חודשיים', 3: 'כל רבעון', 6: 'כל חצי שנה', 12: 'כל שנה' };

/** A card is known by its name and colour only. Its number is never asked for. */
export const CARD_COLORS = { blue: 'כחול', rose: 'ורוד', gold: 'זהב', green: 'ירוק', violet: 'סגול', black: 'שחור' };
export const LAST_CARD_DAY = 28; // a day that every month has

/** How a one-time expense left the account. By card it is already inside the charge. */
export const EXTRA_TYPES = { cash: 'מזומן', bit: 'ביט', transfer: 'העברה', check: 'צ׳ק', other: 'אחר' };

export const SOON_DAYS = 14;
const LATE_DAYS = 7; // a bill rarely comes on the same day every time
export const DEFAULT_LEAD_DAYS = 30;
const MAX_AMOUNT = 1_000_000;
/** In how many payments the price of a period can be split. One payment is not written down. */
export const MAX_PAYMENTS = 36;

// ---------- dates ----------

export function toISO(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

export function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const utc = (iso) => Date.parse(`${iso}T00:00:00Z`);

export const daysBetween = (from, to) => Math.round((utc(to) - utc(from)) / 86_400_000);

export const addDays = (iso, days) => new Date(utc(iso) + days * 86_400_000).toISOString().slice(0, 10);

/** Last day of a year that starts on this date. */
export function yearEnd(iso) {
  const d = new Date(utc(iso));
  d.setUTCFullYear(d.getUTCFullYear() + 1);
  return addDays(d.toISOString().slice(0, 10), -1);
}

export const monthsIn = (from, to) => Math.max(1, Math.round((daysBetween(from, to) + 1) / 30.4375));

// ---------- months ('YYYY-MM') ----------

const MAX_BILL_MONTHS = 24;
export const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const monthIndex = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1;
export const addMonths = (m, n) => {
  const i = monthIndex(m) + n;
  return `${String(Math.floor(i / 12)).padStart(4, '0')}-${String((i % 12) + 1).padStart(2, '0')}`;
};
/** Number of months from one to the other, both included. */
export const monthSpan = (from, to) => monthIndex(to) - monthIndex(from) + 1;
export const validSpan = (from, to) =>
  isMonth(from) && isMonth(to) && monthSpan(from, to) >= 1 && monthSpan(from, to) <= MAX_BILL_MONTHS;

/** How many months a bill pays for: its own months when they are known, otherwise the usual cycle. */
export const billMonths = (service, bill) => (bill.from ? monthSpan(bill.from, bill.to) : service.cycle);

/** The months a bill paid on this date most likely covers: right after the last bill, or up to last month. */
export function suggestMonths(service, date) {
  const recent = addMonths(date.slice(0, 7), -1);
  const last = sortedBills(service).find((b) => b.from && b.date < date);
  if (last) {
    const from = addMonths(last.to, 1);
    const to = addMonths(from, service.cycle - 1);
    if (Math.abs(monthSpan(to, recent) - 1) <= service.cycle) return { from, to };
  }
  return { from: addMonths(recent, 1 - service.cycle), to: recent };
}

// ---------- amounts ----------

/** Parses user input such as "1,284.50" or "₪99". Returns null when it is not a valid amount. */
export function parseAmount(input) {
  const s = String(input ?? '').replace(/[₪\s\u200e\u200f]/g, '');
  if (!/^(\d+|\d{1,3}(,\d{3})+)(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s.replaceAll(',', ''));
  return n <= MAX_AMOUNT ? n : null;
}

const round2 = (n) => Math.round(n * 100) / 100;

/** Compares an amount with a base. Under 1% either way counts as the same. */
export function compare(amount, base) {
  if (amount == null || base == null) return null;
  const diff = round2(amount - base);
  const pct = base === 0 ? null : (diff / base) * 100;
  const same = pct == null ? diff === 0 : Math.abs(pct) < 1;
  return { diff, pct, base, state: same ? 'same' : diff > 0 ? 'over' : 'under' };
}

// ---------- services ----------

/** By payment date; two bills paid on one day follow their months. */
const isBefore = (a, b) => a.date < b.date || (a.date === b.date && (a.from ?? '') < (b.from ?? ''));
const newestFirst = (bills) => [...bills].sort((a, b) => (isBefore(a, b) ? 1 : isBefore(b, a) ? -1 : 0));

/** Regular bills and past periods never mix: a price for a year is not comparable to a monthly bill. */
export const sortedBills = (service) => newestFirst(service.bills.filter((b) => !b.endDate));
export const pastPeriods = (service) => newestFirst(service.bills.filter((b) => b.endDate));

export const latestBill = (service) => sortedBills(service)[0] ?? null;

/** Expected price on a date: once a package has ended, its follow-up price applies. */
export function expectedAt(service, date) {
  const { plan } = service;
  if (plan && plan.nextPrice != null && date > plan.endDate) return plan.nextPrice;
  return service.expected;
}

/** Months between a bill and one from the same season a year before; null when it is another season. */
function seasonGap(b, bill) {
  if (b.from && bill.from) {
    const gap = Math.abs(monthSpan(b.from, bill.from) - 13);
    return gap <= 1 ? gap : null;
  }
  const days = Math.abs(daysBetween(b.date, bill.date) - 365);
  return days <= 25 ? days / 30 : null;
}

/**
 * Compares one bill with the expected price, the bill before it, and the same season last year.
 * `main` is the comparison that matters for this kind of service, and `main.against` names it.
 */
export function compareBill(service, bill) {
  const others = (bill.endDate ? pastPeriods : sortedBills)(service).filter((b) => b.id !== bill.id);
  const previous = others.find((b) => isBefore(b, bill)) ?? null;
  const yearAgo = others
    .map((b) => ({ b, gap: seasonGap(b, bill) }))
    .filter(({ gap }) => gap != null)
    .sort((x, y) => x.gap - y.gap)[0]?.b ?? null;
  // Three months against two would always look expensive, so the base is brought to the same length.
  const months = bill.endDate ? 1 : billMonths(service, bill);
  const against = (amount, length) => {
    const scaled = amount != null && length !== months;
    const c = compare(bill.amount, scaled ? round2((amount / length) * months) : amount);
    return c && scaled ? { ...c, scaled: months } : c;
  };
  const withBill = (b) => ({ bill: b, ...against(b.amount, b.endDate ? 1 : billMonths(service, b)) });
  // The price of a term is not a price per bill, and a changed price says nothing about older bills.
  const priced = service.kind !== 'term' && !bill.endDate && !(service.priceSince && bill.date < service.priceSince);
  const c = {
    expected: priced ? against(expectedAt(service, bill.date), service.cycle) : null,
    previous: previous && withBill(previous),
    yearAgo: yearAgo && yearAgo !== previous ? withBill(yearAgo) : null,
  };
  const order = {
    usage: [['yearAgo', c.yearAgo], ['previous', c.previous], ['estimate', c.expected]],
    fixed: [['expected', c.expected], ['previous', c.previous]],
    term: [[bill.endDate ? 'period' : 'previous', c.previous]],
  }[bill.endDate ? 'term' : service.kind];
  const [name, main] = order.find(([, value]) => value) ?? [];
  return { ...c, main: main ? { ...main, against: name } : null };
}

/** What a service costs now: the amount, the months it covers, the bill it came from, and its comparison. */
export function standing(service, today) {
  const { kind, plan } = service;
  if (kind === 'term') {
    const past = pastPeriods(service).find((b) => b.date < plan.startDate);
    const c = compare(service.expected, past?.amount);
    return {
      amount: service.expected, months: monthsIn(plan.startDate, plan.endDate), bill: null,
      main: c && { ...c, bill: past, against: 'period' },
    };
  }
  const bill = latestBill(service);
  const price = expectedAt(service, today);
  if (kind === 'fixed' && price != null) {
    // An agreed price holds until a newer bill says otherwise.
    const since = plan?.nextPrice != null && today > plan.endDate ? addDays(plan.endDate, 1) : service.priceSince;
    if (!bill || (since && bill.date < since)) {
      return { amount: price, months: service.cycle, bill: null, main: { ...compare(price, price), against: 'expected' } };
    }
  }
  if (!bill) return { amount: price, months: service.cycle, bill: null, main: null };
  return { amount: bill.amount, months: billMonths(service, bill), bill, main: compareBill(service, bill).main };
}

/** Monthly picture of all services, next to what they usually cost. */
export function summarize(services, today) {
  let total = 0;
  let usual = 0;
  let counted = 0;
  let compared = 0;
  for (const s of services) {
    const { amount, months, bill, main } = standing(s, today);
    if (amount == null) continue;
    counted += 1;
    if (main && (bill || s.kind === 'term')) compared += 1;
    total += amount / months;
    usual += (main ? main.base : amount) / months;
  }
  total = round2(total);
  usual = round2(usual);
  return { total, usual, counted, comparison: compared ? compare(total, usual) : null };
}

// ---------- order on the screen ----------

/** By what a service costs in a month, so that a yearly insurance is not measured against a monthly bill. */
function byCost(services, today) {
  const cost = new Map(services.map((s) => {
    const { amount, months } = standing(s, today);
    return [s, amount == null ? -1 : amount / months];
  }));
  return [...services].sort((a, b) => cost.get(b) - cost.get(a));
}

/** The services as they are shown: from the most expensive down, until the owner arranges them. */
export const arranged = ({ order, services }, today) => (order === 'own' ? services : byCost(services, today));

/** Puts one service in another place. From here on every service keeps the place it has now. */
export function moved(data, today, id, index) {
  const services = [...arranged(data, today)];
  const [service] = services.splice(services.findIndex((s) => s.id === id), 1);
  services.splice(index, 0, service);
  return { ...data, order: 'own', arranged: true, services };
}

/** Switches between the two orders. An arrangement that was made before comes back as it was. */
export function withOrder(data, today, order) {
  if (order !== 'own') return { ...data, order: 'cost' };
  return { ...data, order, arranged: true, services: data.arranged ? data.services : byCost(data.services, today) };
}

/** Closes the current period of a term into the history and opens the next one. */
export function renewed(service, { price, plan }) {
  const { startDate, endDate, payments, paidOn } = service.plan;
  const past = service.expected == null ? [] : [{
    id: newId(), amount: service.expected, date: startDate, endDate, ...(payments && { payments }), ...(paidOn && { paidOn }),
  }];
  return { ...service, expected: price, plan, bills: [...service.bills, ...past] };
}

/** What the end of a package adds (or saves) over a year. */
export function yearlyImpact(service) {
  if (!service.plan || service.plan.nextPrice == null || service.expected == null) return null;
  return round2(((service.plan.nextPrice - service.expected) * 12) / service.cycle);
}

export function reminders(services, today) {
  return services
    .filter((s) => s.plan)
    .map((service) => {
      const { endDate, contactDate } = service.plan;
      const days = daysBetween(today, contactDate);
      const status = today > endDate ? 'ended' : days <= 0 ? 'due' : days <= SOON_DAYS ? 'soon' : 'later';
      return { service, status, days, daysToEnd: daysBetween(today, endDate) };
    })
    .sort((a, b) => (a.service.plan.contactDate < b.service.plan.contactDate ? -1 : 1));
}

/** The same day some months later, or the last day of a shorter month. */
function monthsLater(iso, n) {
  const month = addMonths(iso.slice(0, 7), n);
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const day = month + iso.slice(7);
  return day < last ? day : last;
}

/**
 * Services whose next bill should have been entered by now, the longest wait first.
 * Only where a bill is entered every time: a price for every month needs none, and before the first bill nothing is known.
 */
export function lateBills(services, today) {
  return services
    .filter((s) => s.kind === 'usage' || (s.kind === 'fixed' && s.cycle > 1))
    .map((service) => ({ service, last: latestBill(service) }))
    .filter(({ last }) => last)
    .map((x) => ({ ...x, expected: monthsLater(x.last.date, Math.max(x.service.cycle, billMonths(x.service, x.last))) }))
    .filter(({ expected }) => addDays(expected, LATE_DAYS) <= today)
    .sort((a, b) => (a.expected < b.expected ? -1 : 1));
}

// ---------- backup reminder ----------

const BACKUP_DAYS = 30; // between backups, once something changed
const FIRST_BACKUP_DAYS = 7; // from the first service, when nothing was ever saved

/** A short mark of the content. The order of the services is left out: moving one is no reason for a backup. */
export function fingerprint({ services, cards = [], incomes = [], extras = [] }) {
  let hash = 5381;
  const content = JSON.stringify([...services].sort((a, b) => (a.id < b.id ? -1 : 1))) 
    + (cards.length ? JSON.stringify(cards) : '') + (incomes.length ? JSON.stringify(incomes) : '') + (extras.length ? JSON.stringify(extras) : '');
  for (const char of content) hash = (Math.imul(hash, 33) ^ char.codePointAt(0)) >>> 0;
  return hash.toString(36);
}

/** last: date of the last backup. mark: its fingerprint. since: the day the first service or card was added. */
export function backupDue(data, { last, mark, since }, today) {
  if (!data.services.length && !data.cards?.length && !data.incomes?.length && !data.extras?.length) return false;
  if (!isISODate(last)) return isISODate(since) && daysBetween(since, today) >= FIRST_BACKUP_DAYS;
  return daysBetween(last, today) >= BACKUP_DAYS && fingerprint(data) !== mark;
}

// ---------- backup validation ----------

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const amountOrNull = (v) => (typeof v === 'number' && v >= 0 && v <= MAX_AMOUNT ? round2(v) : null);

/** How a period was paid, when it was not all at once on its first day. */
const payment = ({ payments, paidOn }) => ({
  ...(Number.isInteger(payments) && payments > 1 && payments <= MAX_PAYMENTS && { payments }),
  ...(isISODate(paidOn) && { paidOn }),
});

/** Turns untrusted JSON into clean data. Throws when it is not a backup of this app. */
export function normalizeData(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.services)) throw new Error('not a backup');
  const ids = new Set();
  const uniqueId = (id) => {
    const ok = typeof id === 'string' && /^[\w-]{1,64}$/.test(id) && !ids.has(id);
    const result = ok ? id : newId();
    ids.add(result);
    return result;
  };
  const cards = (Array.isArray(raw.cards) ? raw.cards : []).filter((c) => c && typeof c === 'object').map((c) => {
    const months = new Set();
    return {
      id: uniqueId(c.id === 'none' ? null : c.id),
      name: text(c.name, 30) || 'כרטיס',
      color: Object.hasOwn(CARD_COLORS, c.color) ? c.color : 'blue',
      day: Number.isInteger(c.day) && c.day >= 1 && c.day <= LAST_CARD_DAY ? c.day : 10,
      // One charge a month: a second one for the same month is dropped.
      charges: (Array.isArray(c.charges) ? c.charges : [])
        .filter((x) => x && amountOrNull(x.amount) != null && isMonth(x.month) && !months.has(x.month) && months.add(x.month))
        .map((x) => ({ id: uniqueId(x.id), month: x.month, amount: amountOrNull(x.amount) })),
    };
  });
  const payers = new Set(['none', ...cards.map((c) => c.id)]);
  const services = raw.services.map((s) => {
    if (!s || typeof s !== 'object' || !text(s.name, 60)) throw new Error('invalid service');
    let category = Object.hasOwn(CATEGORIES, s.category) ? s.category : 'other';
    // Data from before there were kinds: insurance stays a fixed price until its dates are filled in.
    let kind = Object.hasOwn(KINDS, s.kind) ? s.kind : CATEGORIES[category].kind;
    // Once only, so that a symbol chosen by hand later is never changed back.
    if (!(raw.version >= 2)) category = finer(category, text(s.name, 60));
    const { startDate, endDate } = s.plan ?? {};
    if (kind === 'term' && !(isISODate(startDate) && isISODate(endDate) && startDate <= endDate)) kind = 'fixed';
    let plan = null;
    if (isISODate(endDate)) {
      plan = {
        ...(kind === 'term' && { startDate }),
        endDate,
        nextPrice: kind === 'term' ? null : amountOrNull(s.plan.nextPrice),
        contactDate: isISODate(s.plan.contactDate)
          ? s.plan.contactDate
          : addDays(s.plan.endDate, -DEFAULT_LEAD_DAYS),
        ...(kind === 'term' && payment(s.plan)),
      };
    }
    return {
      id: uniqueId(s.id),
      name: text(s.name, 60),
      category,
      kind,
      provider: text(s.provider, 60),
      phone: text(s.phone, 24).replace(/[^\d+*#\-\s()]/g, ''),
      expected: amountOrNull(s.expected),
      priceSince: isISODate(s.priceSince) ? s.priceSince : null,
      cycle: Object.hasOwn(CYCLES, s.cycle) ? Number(s.cycle) : 1,
      plan,
      bills: (Array.isArray(s.bills) ? s.bills : [])
        .filter((b) => b && amountOrNull(b.amount) != null && isISODate(b.date))
        .map((b) => ({
          id: uniqueId(b.id), amount: amountOrNull(b.amount), date: b.date,
          ...(isISODate(b.endDate) && b.endDate >= b.date
            ? { endDate: b.endDate, ...payment(b) }
            : validSpan(b.from, b.to) && { from: b.from, to: b.to }),
        })),
      // Which card pays: its id, 'none' for no card, or nothing at all while the owner has not said.
      ...(payers.has(s.card) && { card: s.card }),
    };
  });
  const incomes = (Array.isArray(raw.incomes) ? raw.incomes : []).filter((x) => x && typeof x === 'object').map((x) => {
    const taken = new Set();
    return {
      id: uniqueId(x.id),
      name: text(x.name, 30) || 'הכנסה',
      // One regular amount and one exception for a month at most.
      steps: (Array.isArray(x.steps) ? x.steps : [])
        .filter((s) => s && isMonth(s.month) && amountOrNull(s.amount) != null)
        .map((s) => ({ month: s.month, amount: amountOrNull(s.amount), ...(s.only === true && { only: true }) }))
        .filter((s) => !taken.has(s.month + Boolean(s.only)) && taken.add(s.month + Boolean(s.only)))
        .sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : 0)),
    };
  }).filter((x) => x.steps.length);
  const extras = (Array.isArray(raw.extras) ? raw.extras : [])
    .filter((x) => x && amountOrNull(x.amount) && isISODate(x.date))
    .map((x) => ({ id: uniqueId(x.id), type: Object.hasOwn(EXTRA_TYPES, x.type) ? x.type : 'other', note: text(x.note, 60), amount: amountOrNull(x.amount), date: x.date }));
  // `arranged` remembers that the list holds an order made by hand, also while it is shown by cost.
  const own = raw.order === 'own';
  return { version: 2, order: own ? 'own' : 'cost', arranged: own || raw.arranged === true, cards, services, incomes, extras };
}

// randomUUID needs a secure context; the fallback covers testing over plain HTTP on a LAN.
export const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
