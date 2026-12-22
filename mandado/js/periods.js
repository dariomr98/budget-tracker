// Fortnights ("quincenas"). They start on two days of the month; 31 means the last day.
// Default: the paydays, the 15th and the last day of the month.
import { addDays, today, ymd } from './util.js';

export const DEFAULT_DAYS = { first_day: 15, second_day: 31 };

const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

export function periodFor(date, days = DEFAULT_DAYS) {
  const [y, m] = date.split('-').map(Number);
  const starts = [];
  for (let k = -1; k <= 1; k++) {
    const d = new Date(Date.UTC(y, m - 1 + k, 1));
    const yy = d.getUTCFullYear(), mm = d.getUTCMonth() + 1;
    starts.push(ymd(yy, mm, days.first_day), ymd(yy, mm, Math.min(days.second_day, lastDay(yy, mm))));
  }
  const i = starts.findLastIndex(s => s <= date);
  return { start: starts[i], end: addDays(starts[i + 1], -1) };
}

export const nextPeriod = (p, days) => periodFor(addDays(p.end, 1), days);
export const prevPeriod = (p, days) => periodFor(addDays(p.start, -1), days);
export const daysLeft = (p, now = today()) => Math.round((Date.parse(p.end) - Date.parse(now)) / 864e5) + 1;

// The latest budget set up to the end of the period, so a new fortnight keeps the previous amount.
export function budgetFor(budgets, period) {
  let best = null;
  for (const b of budgets) if (b.start_date <= period.end && (!best || b.start_date > best.start_date)) best = b;
  return best;
}

export function summary({ budgets, purchases, period }) {
  const budget = budgetFor(budgets, period);
  const spent = purchases.filter(p => p.date >= period.start && p.date <= period.end)
    .reduce((s, p) => s + Math.round(p.total * 100), 0) / 100;
  const amount = budget?.amount ?? null;
  return {
    amount, spent,
    available: amount === null ? null : Math.round((amount - spent) * 100) / 100,
    pct: amount ? spent / amount * 100 : null,
    inherited: !!budget && budget.start_date < period.start,
  };
}
