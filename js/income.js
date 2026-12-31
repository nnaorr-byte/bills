// Income: what came into the account each month, and what was left after the money that went out.
// The month of an income is the month it reached the bank, just as an expense counts in the month it left.
// Pure logic, like cards.js.
//
// An income keeps its amounts as steps. A regular step holds from its month on, until the next one.
// A step marked `only` is for that month alone and wins there: another salary, or a bonus with no regular amount.
import { chargedMonths, monthPicture } from './cards.js';

/** The regular amount of a month; 0 before the first step. */
export const regularIn = (income, month) =>
  income.steps.filter((s) => !s.only && s.month <= month).sort((a, b) => (a.month < b.month ? 1 : -1))[0]?.amount ?? 0;

const exceptionIn = (income, month) => income.steps.find((s) => s.only && s.month === month) ?? null;
export const amountIn = (income, month) => exceptionIn(income, month)?.amount ?? regularIn(income, month);

/** Changes one month, or everything from it on. What changes nothing is not kept, so going back to the regular amount clears an exception. */
export function withAmount(income, { month, amount, only }) {
  let steps = income.steps.filter((s) => s.month !== month || (only && !s.only));
  if (amount !== regularIn({ steps }, month)) steps = [...steps, { month, amount, ...(only && { only }) }];
  return { ...income, steps };
}

/** What came in during a month, the largest first. */
export function incomeIn(incomes, month) {
  const list = incomes
    .map((income) => ({ income, amount: amountIn(income, month), regular: regularIn(income, month), only: Boolean(exceptionIn(income, month)) }))
    .filter((x) => x.amount || x.regular)
    .sort((a, b) => b.amount - a.amount);
  return { list, total: Math.round(list.reduce((sum, x) => sum + x.amount, 0)) };
}

/** What is left of a month. null as long as an amount is missing, or when no income is known for it. */
export function leftIn(incomes, picture) {
  const { total } = incomeIn(incomes, picture.month);
  return total && picture.complete ? total - picture.total : null;
}

/** The last full months with an income, a year at most, newest first. The average needs two of them. */
export function leftByMonth(data, today) {
  const months = chargedMonths(data.cards).slice(0, 12)
    .map((month) => ({ month, left: leftIn(data.incomes, monthPicture(data, month, today)) }))
    .filter((x) => x.left != null);
  return { months, average: months.length < 2 ? null : Math.round(months.reduce((sum, x) => sum + x.left, 0) / months.length) };
}

/** What was put aside in a month: money that left the account, but not money that is gone. */
export const savedIn = (picture) => Math.round(picture.payers.flatMap((p) => p.list)
  .filter((x) => x.service.category === 'invest').reduce((sum, x) => sum + (x.cost ?? 0), 0));
