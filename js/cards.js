// Credit cards: one charge a month, and what a whole month really cost.
// A service that is paid by card is already inside the charge of that card, so it is never counted twice.
// Pure logic, like model.js. Months are 'YYYY-MM'; the month of a charge is the month it is billed in.
import { addDays, addMonths, billMonths, compare, monthSpan, standing } from './model.js';

export const chargeDate = (card, month) => `${month}-${String(card.day).padStart(2, '0')}`;

/** The days a charge covers: from the billing day of the month before, up to the day before this one. */
export const chargePeriod = (card, month) => ({
  from: chargeDate(card, addMonths(month, -1)),
  to: addDays(chargeDate(card, month), -1),
});

export const sortedCharges = (card) => [...card.charges].sort((a, b) => (a.month < b.month ? 1 : -1));
export const chargeIn = (card, month) => card.charges.find((c) => c.month === month) ?? null;
/** Against the month before; null when that month was not entered. */
export const compareCharge = (card, { month, amount }) => compare(amount, chargeIn(card, addMonths(month, -1))?.amount);

/** The last month whose billing day has come. */
function lastBilled(card, today) {
  const month = today.slice(0, 7);
  return chargeDate(card, month) <= today ? month : addMonths(month, -1);
}

/** The month that is waiting for its amount, or null. A new card is not asked about the time before it. */
export function dueMonth(card, today) {
  const month = lastBilled(card, today);
  const last = sortedCharges(card)[0]?.month;
  return (last ? last < month : month === today.slice(0, 7)) ? month : null;
}

/** The month a new charge most likely belongs to: the first one from the last billing day on that is still empty. */
export function suggestChargeMonth(card, today) {
  let month = lastBilled(card, today);
  while (chargeIn(card, month)) month = addMonths(month, 1);
  return month;
}

/** The month to show first: this one, unless nothing was billed in it yet. */
export function shownMonth(cards, today) {
  const month = today.slice(0, 7);
  const before = addMonths(month, -1);
  const started = cards.some((card) => chargeIn(card, month) || chargeDate(card, month) <= today);
  return !started && cards.some((card) => chargeIn(card, before)) ? before : month;
}

const sumOf = (list) => Math.round(list.reduce((sum, n) => sum + n, 0));
const lastDay = (month) => addDays(`${addMonths(month, 1)}-01`, -1);

/** The charge that a payment by card comes down in: from the billing day on it waits for the next month. */
export const chargeMonth = (card, date) => addMonths(date.slice(0, 7), Number(date.slice(8)) < card.day ? 0 : 1);

/** The agreed price of one month, as it was known on that date; null when there is none. */
function priceOn(service, date) {
  const known = service.bills.filter((b) => b.date <= date);
  const { amount, months } = standing({
    ...service,
    bills: known.length ? known : service.bills,
    // A price that changed later says nothing about this date.
    priceSince: service.priceSince > date ? null : service.priceSince,
  }, date);
  return amount == null ? null : amount / months;
}

/**
 * What left the account for a service in a month: in full, by the date of payment, and by card in the charge that holds that date.
 * cost 0: nothing was due. cost null: a payment is probably due, but none was entered.
 * part and parts: which payment this is, when the price of a period was split. assumed: the date is only the start of the period.
 */
export function paymentIn(service, month, today, card = null) {
  const { kind, plan, cycle, bills } = service;
  const monthOf = (date) => (card ? chargeMonth(card, date) : date.slice(0, 7));
  // A term is paid when it starts, unless its day of payment is known; its past periods are kept as bills.
  const payments = [...bills, ...(kind === 'term' ? [{ ...plan, date: plan.startDate, amount: service.expected }] : [])]
    .map(({ date, endDate, paidOn, amount, payments: parts = 1 }) => ({ date: paidOn ?? date, assumed: Boolean(endDate) && !paidOn, amount, parts }))
    .map((p) => ({ ...p, part: monthSpan(monthOf(p.date), month) }))
    .filter((p) => p.part >= 1 && p.part <= p.parts)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  if (payments.length) {
    const cost = payments.some((p) => p.amount == null) ? null : payments.reduce((sum, p) => sum + p.amount / p.parts, 0);
    const [{ date, assumed, part, parts }] = payments;
    return { cost, date, assumed, part, parts };
  }
  if (kind === 'term') return { cost: 0 };
  // An agreed price for every month needs no bill.
  if (kind === 'fixed' && cycle === 1) {
    const end = card ? chargePeriod(card, month).to : lastDay(month);
    return { cost: priceOn(service, end < today ? end : today) };
  }
  const covered = bills.some((b) => {
    const gap = monthSpan(monthOf(b.date), month) - 1;
    return gap >= 0 ? gap < billMonths(service, b) : -gap < cycle;
  });
  return { cost: covered ? 0 : null };
}

const byCost = (a, b) => (b.cost ?? -1) - (a.cost ?? -1);

/** The services one card pays for, and what each of them put into the charge of a month. The most expensive comes first. */
export function paidBy(card, services, month, today) {
  const list = services.filter((s) => s.card === card.id)
    .map((service) => ({ service, ...paymentIn(service, month, today, card) }))
    .sort(byCost);
  return { list, total: sumOf(list.map((x) => x.cost ?? 0)) };
}

/**
 * The money that went out in one month: the charges of the cards, and what was paid for services that no card pays for,
 * and one-time expenses from the account. It is complete only when every card has its charge and no payment is waiting.
 */
export function monthPicture({ cards, services, extras = [] }, month, today) {
  const rows = cards
    .filter((card) => {
      const first = sortedCharges(card).at(-1)?.month;
      return first ? first <= month : month === today.slice(0, 7);
    })
    .map((card) => ({ card, charge: chargeIn(card, month), due: chargeDate(card, month) <= today }));
  const outside = services.filter((s) => !s.card || s.card === 'none')
    .map((service) => ({ service, ...paymentIn(service, month, today) }))
    .sort(byCost);
  const inside = rows.filter((r) => r.charge).map(({ card }) => ({ card, ...paidBy(card, services, month, today) }));
  const waiting = outside.filter((x) => x.cost == null);
  const missing = rows.filter((r) => !r.charge);
  const charged = sumOf(rows.map((r) => r.charge?.amount ?? 0));
  const rest = sumOf(outside.map((x) => x.cost ?? 0));
  const once = extras.filter((x) => x.date.slice(0, 7) === month).sort((a, b) => (a.date < b.date ? 1 : -1));
  const extra = sumOf(once.map((x) => x.amount));
  const inCards = sumOf(inside.map((x) => x.total));
  return {
    month, rows, missing, waiting, charged, inCards, rest, once, extra, total: charged + rest + extra,
    payers: [{ card: null, list: outside, total: rest }, ...inside].filter((p) => p.list.length),
    complete: rows.length > 0 && !missing.length && !waiting.length,
  };
}

/** Two months are compared only when both are complete and have the same cards. */
export function compareMonth(data, picture, today) {
  const month = addMonths(picture.month, -1);
  if (!picture.complete || !picture.rows.every((r) => chargeIn(r.card, month))) return null;
  const before = monthPicture(data, month, today);
  return before.complete ? compare(picture.total, before.total) : null;
}

/** Months in which any card was charged, newest first. */
export const chargedMonths = (cards) => [...new Set(cards.flatMap((card) => card.charges.map((c) => c.month)))].sort().reverse();

/** Months that can be looked at, newest first: the charged ones, and any later one that already has a one-time expense. */
export function openMonths({ cards, extras = [] }) {
  const charged = chargedMonths(cards);
  return [...new Set([...charged, ...extras.map((x) => x.date.slice(0, 7)).filter((month) => month > charged.at(-1))])].sort().reverse();
}

/** The average of the last complete months, a year at most; null until there are two. */
export function averageMonth(data, today) {
  const full = chargedMonths(data.cards).slice(0, 12).map((month) => monthPicture(data, month, today)).filter((p) => p.complete);
  return full.length < 2 ? null : { months: full.length, amount: Math.round(full.reduce((sum, p) => sum + p.total, 0) / full.length) };
}
