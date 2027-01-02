import type { AnnualBudget, Transaction } from './types';

// Same blocks as the yearly budget sheet, in the order they are read down each column.
export const ANNUAL_SECTIONS: { id: string; label: string; column: 0 | 1; categories: string[] }[] = [
  { id: 'housing', label: 'Housing', column: 0, categories: ['mortgage', 'rent', 'home_insurance', 'property_tax', 'home_maintenance', 'hoa'] },
  { id: 'travel', label: 'Travel', column: 0, categories: ['travel', 'travel_food', 'travel_hotel', 'travel_other'] },
  { id: 'food', label: 'Food', column: 0, categories: ['groceries', 'dining'] },
  { id: 'transportation', label: 'Transportation', column: 1, categories: ['car_payment', 'car_maintenance', 'car_gas', 'gas', 'car_insurance', 'transportation'] },
  { id: 'utilities', label: 'Utilities', column: 1, categories: ['utility_electric', 'utility_gas', 'water_sewer', 'utility_garbage', 'internet', 'phone', 'utilities'] },
  { id: 'misc', label: 'Miscellaneous', column: 1, categories: ['gifts', 'subscriptions', 'personal', 'childcare', 'shopping', 'entertainment', 'healthcare', 'insurance', 'education', 'fitness', 'pets', 'taxes'] },
  { id: 'business', label: 'Business', column: 0, categories: ['business_expense'] },
];

const SECTION_BY_CATEGORY = new Map(ANNUAL_SECTIONS.flatMap(s => s.categories.map(c => [c, s.id] as const)));

/** Anything not listed above (custom categories, "Others") goes to Miscellaneous. */
export const sectionOf = (category: string) => SECTION_BY_CATEGORY.get(category) ?? 'misc';

/** Sheet order inside a section; unlisted categories after, "Others" last. */
export function sortCategories(ids: string[]): string[] {
  const rank = (id: string) => {
    if (id === 'other_expense') return 1000;
    const i = ANNUAL_SECTIONS.find(s => s.id === sectionOf(id))!.categories.indexOf(id);
    return i === -1 ? 999 : i;
  };
  return [...ids].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

export interface YearSpend {
  year: number;
  source: 'transactions' | 'typed';
  from: number; // first month counted, 1-12
  months: number; // how many months the average is over
  inProgress: boolean;
  totals: Record<string, number>; // category -> spent over those months
  unusedTransactions: number; // typed years win over transactions in the same year
}

/** Every year with spending, oldest first. `today` is yyyy-mm. */
export function buildYears(transactions: Transaction[], budgets: AnnualBudget[], today: string): YearSpend[] {
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  const spent = new Map<number, { totals: Record<string, number>; first: number; count: number }>();
  for (const t of transactions) {
    if (t.type !== 'expense' || t.date.slice(0, 7) > today) continue;
    const year = Number(t.date.slice(0, 4));
    const month = Number(t.date.slice(5, 7));
    const y = spent.get(year) ?? { totals: {}, first: month, count: 0 };
    y.totals[t.category] = (y.totals[t.category] ?? 0) + t.amount;
    y.first = Math.min(y.first, month);
    y.count++;
    spent.set(year, y);
  }
  const typed = new Map<number, Record<string, number>>();
  for (const b of budgets) typed.set(b.year, { ...typed.get(b.year), [b.category]: b.monthly * 12 });

  const firstTracked = Math.min(...Array.from(spent.keys()));
  const years = Array.from(new Set([...Array.from(spent.keys()), ...Array.from(typed.keys())])).sort((a, b) => a - b);
  return years.map(year => {
    const manual = typed.get(year);
    const auto = spent.get(year);
    if (manual) {
      return { year, source: 'typed', from: 1, months: 12, inProgress: false, totals: manual, unusedTransactions: auto?.count ?? 0 };
    }
    // Someone who started tracking in June has 7 months that year, not 12.
    const from = year === firstTracked ? auto!.first : 1;
    const inProgress = year === thisYear;
    const to = inProgress ? thisMonth : 12;
    return { year, source: 'transactions', from, months: to - from + 1, inProgress, totals: auto!.totals, unusedTransactions: 0 };
  });
}

export interface SpendView {
  monthly: Record<string, number>;
  yearly: Record<string, number>;
}

const mapValues = (o: Record<string, number>, f: (v: number) => number) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));

export const yearView = (y: YearSpend): SpendView => ({ monthly: mapValues(y.totals, v => v / y.months), yearly: y.totals });

/** Years that go into the combined view: finished ones, or all if none is finished yet. */
export function combinable(years: YearSpend[]): YearSpend[] {
  const done = years.filter(y => !y.inProgress);
  return done.length ? done : years;
}

/** All years as one: every month weighs the same, yearly is the average month times 12. */
export function combineYears(years: YearSpend[]): SpendView {
  const months = years.reduce((s, y) => s + y.months, 0);
  const totals: Record<string, number> = {};
  for (const y of years) for (const [c, v] of Object.entries(y.totals)) totals[c] = (totals[c] ?? 0) + v;
  const monthly = mapValues(totals, v => (months ? v / months : 0));
  return { monthly, yearly: mapValues(monthly, v => v * 12) };
}

export const sumOf = (values: Record<string, number>, categories: string[]) =>
  categories.reduce((s, c) => s + (values[c] ?? 0), 0);
