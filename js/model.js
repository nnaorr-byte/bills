// Pure domain logic: no DOM, no storage. Dates are local 'YYYY-MM-DD' strings.

export const CATEGORIES = {
  electricity: { label: 'חשמל', cycle: 2 },
  water: { label: 'מים', cycle: 2 },
  gas: { label: 'גז', cycle: 2 },
  internet: { label: 'אינטרנט', cycle: 1 },
  mobile: { label: 'סלולר', cycle: 1 },
  tv: { label: 'טלוויזיה', cycle: 1 },
  arnona: { label: 'ארנונה', cycle: 2 },
  building: { label: 'ועד בית', cycle: 1 },
  insurance: { label: 'ביטוח', cycle: 1 },
  subscription: { label: 'מנוי', cycle: 1 },
  other: { label: 'אחר', cycle: 1 },
};

export const CYCLES = { 1: 'כל חודש', 2: 'כל חודשיים', 3: 'כל רבעון', 6: 'כל חצי שנה', 12: 'כל שנה' };

export const SOON_DAYS = 14;
export const DEFAULT_LEAD_DAYS = 30;
const MAX_AMOUNT = 1_000_000;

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

export const sortedBills = (service) =>
  [...service.bills].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

export const latestBill = (service) => sortedBills(service)[0] ?? null;

/** Expected price on a date: once a package has ended, its follow-up price applies. */
export function expectedAt(service, date) {
  const { plan } = service;
  if (plan && plan.nextPrice != null && date > plan.endDate) return plan.nextPrice;
  return service.expected;
}

/** Compares one bill with the expected price, the bill before it, and the same season last year. */
export function compareBill(service, bill) {
  const others = sortedBills(service).filter((b) => b.id !== bill.id);
  const previous = others.find((b) => b.date < bill.date) ?? null;
  const yearAgo = others
    .map((b) => ({ b, gap: Math.abs(daysBetween(b.date, bill.date) - 365) }))
    .filter(({ gap }) => gap <= 25)
    .sort((x, y) => x.gap - y.gap)[0]?.b ?? null;
  return {
    expected: compare(bill.amount, expectedAt(service, bill.date)),
    previous: previous && { bill: previous, ...compare(bill.amount, previous.amount) },
    yearAgo: yearAgo && yearAgo !== previous
      ? { bill: yearAgo, ...compare(bill.amount, yearAgo.amount) }
      : null,
  };
}

/** Monthly picture: the latest bill of each service, or its expected price when there is no bill. */
export function summarize(services, today) {
  let total = 0;
  let expected = 0;
  let billed = 0;
  let counted = 0;
  for (const s of services) {
    const bill = latestBill(s);
    const due = expectedAt(s, bill ? bill.date : today);
    const actual = bill ? bill.amount : due;
    if (actual == null) continue;
    counted += 1;
    if (bill && due != null) billed += 1;
    total += actual / s.cycle;
    expected += (due ?? actual) / s.cycle;
  }
  total = round2(total);
  expected = round2(expected);
  return { total, expected, counted, comparison: billed ? compare(total, expected) : null };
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

// ---------- backup validation ----------

const text = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const amountOrNull = (v) => (typeof v === 'number' && v >= 0 && v <= MAX_AMOUNT ? round2(v) : null);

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
  const services = raw.services.map((s) => {
    if (!s || typeof s !== 'object' || !text(s.name, 60)) throw new Error('invalid service');
    const category = Object.hasOwn(CATEGORIES, s.category) ? s.category : 'other';
    let plan = null;
    if (s.plan && isISODate(s.plan.endDate)) {
      plan = {
        endDate: s.plan.endDate,
        nextPrice: amountOrNull(s.plan.nextPrice),
        contactDate: isISODate(s.plan.contactDate)
          ? s.plan.contactDate
          : addDays(s.plan.endDate, -DEFAULT_LEAD_DAYS),
      };
    }
    return {
      id: uniqueId(s.id),
      name: text(s.name, 60),
      category,
      provider: text(s.provider, 60),
      phone: text(s.phone, 24).replace(/[^\d+*#\-\s()]/g, ''),
      expected: amountOrNull(s.expected),
      cycle: Object.hasOwn(CYCLES, s.cycle) ? Number(s.cycle) : 1,
      plan,
      bills: (Array.isArray(s.bills) ? s.bills : [])
        .filter((b) => b && amountOrNull(b.amount) != null && isISODate(b.date))
        .map((b) => ({ id: uniqueId(b.id), amount: amountOrNull(b.amount), date: b.date })),
    };
  });
  return { version: 1, services };
}

// randomUUID needs a secure context; the fallback covers testing over plain HTTP on a LAN.
export const newId = () =>
  globalThis.crypto?.randomUUID?.() ??
  `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
