'use client';

import { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Pencil, Plus, Printer, Trash2 } from 'lucide-react';
import { useApp } from '@/lib/store';
import { useDrilldown } from '@/lib/drilldown-context';
import { useToast } from '@/lib/toast-context';
import { cn, formatCurrency } from '@/lib/utils';
import {
  ANNUAL_SECTIONS, buildYears, combinable, combineYears, sectionOf, sortCategories, sumOf, yearView, type SpendView,
} from '@/lib/annual';

const BUSINESS_PREF_KEY = 'annual:includeBusiness';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// Older categories that were split up later but still have transactions
const OLD_NAMES: Record<string, string> = { gas: 'Other gas', utilities: 'Other utilities' };
const parseAmount = (s: string | undefined) => {
  const v = parseFloat((s ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0;
};

export default function AnnualPage() {
  const { transactions, annualBudgets, saveAnnualBudget, deleteAnnualBudget, expenseCategories, getCategoryInfo, loading } = useApp();
  const { openTransactions } = useDrilldown();
  const { toast } = useToast();

  // Inside the Travel block, "Travel - Food" is just "Food"
  const nameOf = (id: string) => {
    const name = getCategoryInfo(id).name;
    return name === id && OLD_NAMES[id] ? OLD_NAMES[id] : name.replace(/^Travel - /, '');
  };

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const years = useMemo(() => buildYears(transactions, annualBudgets, today), [transactions, annualBudgets, today]);
  const combined = useMemo(() => combinable(years), [years]);

  const [picked, setPicked] = useState<number | 'all' | null>(null);
  const [includeBusiness, setIncludeBusinessState] = useState(false);
  useEffect(() => {
    try { setIncludeBusinessState(localStorage.getItem(BUSINESS_PREF_KEY) === '1'); } catch {}
  }, []);
  const setIncludeBusiness = (v: boolean) => {
    setIncludeBusinessState(v);
    try { localStorage.setItem(BUSINESS_PREF_KEY, v ? '1' : '0'); } catch {}
  };
  const [compareMode, setCompareMode] = useState<'monthly' | 'yearly'>('monthly');

  // Typing in a year: its number plus the text in each box
  const [editYear, setEditYear] = useState<number | null>(null);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [newYear, setNewYear] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saving, setSaving] = useState(false);

  // Opens on the latest finished year
  const fallback = combined.length ? combined[combined.length - 1].year : null;
  const selected = picked === 'all' || years.some(y => y.year === picked) ? picked : fallback;
  const current = years.find(y => y.year === selected) ?? null;
  const editing = editYear !== null;

  const view: SpendView = useMemo(() => {
    if (editYear !== null) {
      const monthly = Object.fromEntries(Object.entries(draft).map(([c, v]) => [c, parseAmount(v)]));
      return { monthly, yearly: Object.fromEntries(Object.entries(monthly).map(([c, v]) => [c, v * 12])) };
    }
    if (selected === 'all') return combineYears(combined);
    return current ? yearView(current) : { monthly: {}, yearly: {} };
  }, [editYear, draft, selected, combined, current]);

  const showSection = (id: string) => id !== 'business' || includeBusiness || editing;
  const rowsFor = (sectionId: string, ids: string[]) => sortCategories(ids.filter(c => sectionOf(c) === sectionId));
  const visibleIds = editing
    ? Array.from(new Set([...expenseCategories.map(c => c.id), ...Object.keys(draft)]))
    : Object.keys(view.monthly).filter(c => view.monthly[c] > 0);
  const counted = visibleIds.filter(c => showSection(sectionOf(c)));
  const monthlyTotal = sumOf(view.monthly, counted);
  const yearlyTotal = sumOf(view.yearly, counted);
  const businessYearly = view.yearly.business_expense ?? 0;

  const startEdit = (year: number) => {
    setDraft(Object.fromEntries(annualBudgets.filter(b => b.year === year).map(b => [b.category, String(b.monthly)])));
    setEditYear(year);
    setAdding(false);
    setConfirmDelete(false);
  };
  const addYear = () => {
    const y = Number(newYear);
    if (!Number.isInteger(y) || y < 1950 || y > now.getFullYear()) return toast(`Enter a year up to ${now.getFullYear()}`, 'error');
    const existing = years.find(x => x.year === y);
    if (existing?.source === 'transactions') return toast(`${y} already comes from your transactions`, 'error');
    setNewYear('');
    setPicked(y);
    startEdit(y);
  };
  const save = async () => {
    if (editYear === null) return;
    const monthly = Object.fromEntries(Object.entries(draft).map(([c, v]) => [c, parseAmount(v)]));
    if (!Object.values(monthly).some(v => v > 0)) return toast('Enter at least one amount', 'error');
    setSaving(true);
    const ok = await saveAnnualBudget(editYear, monthly);
    setSaving(false);
    if (!ok) return toast('Could not save. Your numbers are still here, try again.', 'error');
    toast(`${editYear} saved`);
    setPicked(editYear);
    setEditYear(null);
  };
  const remove = async () => {
    if (editYear === null) return;
    setSaving(true);
    const ok = await deleteAnnualBudget(editYear);
    setSaving(false);
    if (!ok) return toast(`Could not delete ${editYear}`, 'error');
    toast(`${editYear} deleted`);
    setEditYear(null);
    setPicked(null);
  };

  // The print window also saves a PDF; browsers name the file after the page title
  const print = () => {
    const title = document.title;
    document.title = `Annual spending ${selected === 'all' ? combinedLabel : selected}`;
    window.addEventListener('afterprint', () => { document.title = title; }, { once: true });
    window.print();
  };

  if (loading) return <div className="py-20 text-center text-th-muted">Loading…</div>;

  const combinedLabel = combined.length > 1 ? `${combined[0].year}–${combined[combined.length - 1].year}` : combined[0]?.year;
  const subtitle = editing
    ? 'Type the monthly average for each line. Yearly is worked out for you.'
    : selected === 'all'
      ? `Average of ${combined.map(y => y.year).join(', ')}. Yearly is the average month × 12.${combined.length < years.length ? ` ${now.getFullYear()} joins when it is finished.` : ''}`
      : !current ? ''
        : current.source === 'typed'
          ? `Typed in by hand.${current.unusedTransactions ? ` ${current.unusedTransactions} transactions from ${current.year} are not used.` : ''}`
          : `From your transactions, ${MONTHS[current.from - 1]}–${MONTHS[current.from + current.months - 2]}${current.inProgress ? ' so far' : ''}.`;
  const yearlyLabel = current && !editing && current.months < 12 ? `${current.months} mo total` : 'Yearly';

  const openLine = current?.source === 'transactions' && !editing
    ? (category: string) => openTransactions({
        title: `${getCategoryInfo(category).name} ${current.year}`,
        range: { from: `${current.year}-01`, to: `${current.year}-12` },
        type: 'expense',
        category,
      })
    : undefined;

  const block = (s: (typeof ANNUAL_SECTIONS)[number]) => {
    const ids = rowsFor(s.id, visibleIds);
    if (!showSection(s.id) || ids.length === 0) return null;
    return (
      <section key={s.id}>
        <h2 className="flex items-center justify-between bg-black text-white px-4 py-2.5 text-base font-bold">{s.label}</h2>
        <table className="w-full text-sm">
          <caption className="sr-only">{s.label}, monthly average and yearly</caption>
          <thead>
            <tr className="text-xs text-th-muted">
              <th className="text-left font-medium px-4 pt-2 pb-1"><span className="sr-only">Category</span></th>
              <th className="text-right font-medium px-2 pt-2 pb-1 w-[34%]">Monthly avg</th>
              <th className="text-right font-medium pl-2 pr-4 pt-2 pb-1 w-[28%]">{yearlyLabel}</th>
            </tr>
          </thead>
          <tbody>
            {ids.map(c => (
              <tr key={c} className="border-t border-[var(--border-color)]">
                <td className="px-4 py-2 text-th-body">
                  {openLine
                    ? <button onClick={() => openLine(c)} className="text-left hover:text-th-heading hover:underline underline-offset-2">{nameOf(c)}</button>
                    : nameOf(c)}
                </td>
                <td className="px-2 py-2 text-right num text-th-heading whitespace-nowrap">
                  {editing ? (
                    <input
                      inputMode="decimal"
                      aria-label={`${getCategoryInfo(c).name}, monthly average`}
                      placeholder="0.00"
                      value={draft[c] ?? ''}
                      onChange={e => setDraft(d => ({ ...d, [c]: e.target.value }))}
                      className="input-field !px-2 !py-1.5 text-right num"
                    />
                  ) : formatCurrency(view.monthly[c])}
                </td>
                <td className="pl-2 pr-4 py-2 text-right num text-th-muted whitespace-nowrap">{formatCurrency(view.yearly[c] ?? 0)}</td>
              </tr>
            ))}
            <tr className="border-t border-[var(--border-stronger)] font-bold text-th-heading">
              <td className="px-4 py-2.5">Total</td>
              <td className="px-2 py-2.5 text-right num whitespace-nowrap">{formatCurrency(sumOf(view.monthly, ids))}</td>
              <td className="pl-2 pr-4 py-2.5 text-right num whitespace-nowrap">{formatCurrency(sumOf(view.yearly, ids))}</td>
            </tr>
          </tbody>
        </table>
      </section>
    );
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="page-header">Annual</h1>
          <p className="text-sm text-th-muted mt-1">What a month costs, year by year.</p>
        </div>
        {!editing && (
          adding ? (
            <form className="flex items-center gap-2" onSubmit={e => { e.preventDefault(); addYear(); }}>
              <input autoFocus inputMode="numeric" maxLength={4} aria-label="Year to add" placeholder={String((years[0]?.year ?? now.getFullYear()) - 1)}
                value={newYear} onChange={e => setNewYear(e.target.value)} className="input-field !w-24 !py-2 num" />
              <button type="submit" className="btn-primary !px-4 !py-2 text-sm">Next</button>
              <button type="button" onClick={() => setAdding(false)} className="btn-secondary !px-4 !py-2 text-sm">Cancel</button>
            </form>
          ) : (
            <button onClick={() => setAdding(true)} className="btn-secondary !px-4 !py-2 text-sm flex items-center gap-2">
              <Plus className="w-4 h-4" /> Add a past year
            </button>
          )
        )}
      </div>

      {years.length === 0 && !editing ? (
        <div className="chart-container flex flex-col items-center py-16 text-center">
          <CalendarRange className="w-12 h-12 text-th-faint mb-3" />
          <p className="text-th-heading font-semibold mb-1">No spending yet</p>
          <p className="text-sm text-th-muted max-w-sm">Add transactions and this page fills itself in, or add a past year from your own records.</p>
        </div>
      ) : (
        <>
          {!editing && (
            <div className="flex flex-wrap items-center gap-3 print:hidden">
              <Segmented label="Year" value={String(selected)} onChange={v => setPicked(v === 'all' ? 'all' : Number(v))}
                options={[...(years.length > 1 ? [{ value: 'all', label: 'All years' }] : []), ...[...years].reverse().map(y => ({ value: String(y.year), label: String(y.year) }))]} />
              {years.some(y => y.totals.business_expense > 0) && (
                <Segmented label="Business spending" value={includeBusiness ? 'with' : 'home'} onChange={v => setIncludeBusiness(v === 'with')}
                  options={[{ value: 'home', label: 'Household' }, { value: 'with', label: 'With business' }]} />
              )}
            </div>
          )}

          <div className="print-sheet bg-th-card rounded-2xl overflow-hidden shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4">
              <div>
                <p className="text-xl font-bold text-th-heading num"><span className="hidden print:inline">Annual spending, </span>{editing ? editYear : selected === 'all' ? `All years, ${combinedLabel}` : selected}</p>
                <p className="text-sm text-th-muted mt-0.5">{subtitle}{openLine && <span className="print:hidden"> Click a line to see them.</span>}</p>
                {!editing && !includeBusiness && businessYearly > 0 && (
                  <p className="text-sm text-th-muted mt-0.5">Leaves out {formatCurrency(businessYearly)} a year of business spending.</p>
                )}
              </div>
              {editing ? (
                <div className="flex flex-wrap items-center gap-2">
                  {annualBudgets.some(b => b.year === editYear) && (
                    confirmDelete
                      ? <button onClick={remove} disabled={saving} className="btn-secondary !px-4 !py-2 text-sm !text-[var(--text-negative)]">Delete all of {editYear}?</button>
                      : <button onClick={() => setConfirmDelete(true)} aria-label={`Delete ${editYear}`} className="btn-secondary !px-3 !py-2"><Trash2 className="w-4 h-4" /></button>
                  )}
                  <button onClick={() => setEditYear(null)} disabled={saving} className="btn-secondary !px-4 !py-2 text-sm">Cancel</button>
                  <button onClick={save} disabled={saving} className="btn-primary !px-4 !py-2 text-sm">{saving ? 'Saving…' : 'Save'}</button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2 print:hidden">
                  {current?.source === 'typed' && (
                    <button onClick={() => startEdit(current.year)} className="btn-secondary !px-4 !py-2 text-sm flex items-center gap-2">
                      <Pencil className="w-4 h-4" /> Edit
                    </button>
                  )}
                  <button onClick={print} className="btn-secondary !px-4 !py-2 text-sm flex items-center gap-2">
                    <Printer className="w-4 h-4" /> Print or save PDF
                  </button>
                </div>
              )}
            </div>

            <div className="grid lg:grid-cols-2 print:grid-cols-2 lg:divide-x print:divide-x divide-[var(--border-color)]">
              {[0, 1].map(col => <div key={col}>{ANNUAL_SECTIONS.filter(s => s.column === col).map(block)}</div>)}
            </div>

            <dl className="grid grid-cols-2 border-t-2 border-[var(--border-stronger)]">
              <div className="px-4 py-4">
                <dt className="text-sm text-th-muted">Monthly average</dt>
                <dd className="text-xl md:text-2xl font-bold text-th-heading num">{formatCurrency(monthlyTotal)}</dd>
              </div>
              <div className="px-4 py-4 text-right">
                <dt className="text-sm text-th-muted">{yearlyLabel === 'Yearly' ? 'Annual' : yearlyLabel}</dt>
                <dd className="text-xl md:text-2xl font-bold text-th-heading num">{formatCurrency(yearlyTotal)}</dd>
              </div>
            </dl>
          </div>

          {!editing && years.length > 1 && (
            <Compare mode={compareMode} setMode={setCompareMode} includeBusiness={includeBusiness}
              columns={years.map(y => ({ key: String(y.year), label: String(y.year), note: y.inProgress ? 'so far' : undefined, view: yearView(y), done: !y.inProgress && y.months === 12 }))}
              all={combineYears(combined)} nameOf={nameOf} />
          )}
        </>
      )}
    </div>
  );
}

interface CompareColumn { key: string; label: string; note?: string; view: SpendView; done: boolean }

function Compare({ mode, setMode, includeBusiness, columns, all, nameOf }: {
  mode: 'monthly' | 'yearly';
  setMode: (m: 'monthly' | 'yearly') => void;
  includeBusiness: boolean;
  columns: CompareColumn[];
  all: SpendView;
  nameOf: (category: string) => string;
}) {
  const ids = Array.from(new Set(columns.flatMap(c => Object.keys(c.view.monthly).filter(k => c.view.monthly[k] > 0))))
    .filter(c => includeBusiness || sectionOf(c) !== 'business');
  // Yearly totals only compare fairly between full years
  const done = columns.filter(c => c.done);
  const [before, after] = done.length > 1 ? done.slice(-2) : [];

  const cells = (cats: string[]) => (
    <>
      {columns.map(c => {
        const v = sumOf(c.view[mode], cats);
        return <td key={c.key} className="text-right num px-3 py-2 whitespace-nowrap">{v > 0 ? formatCurrency(v) : <span className="text-th-faint">–</span>}</td>;
      })}
      <td className="text-right num px-3 py-2 whitespace-nowrap bg-[var(--bg-hover)]">{formatCurrency(sumOf(all[mode], cats))}</td>
      {after && <Change before={sumOf(before.view[mode], cats)} after={sumOf(after.view[mode], cats)} />}
    </>
  );

  return (
    <div className="bg-th-card rounded-2xl overflow-hidden shadow-[var(--shadow-card)] print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-4">
        <h2 className="section-header">Years side by side</h2>
        <Segmented label="Show" value={mode} onChange={v => setMode(v as 'monthly' | 'yearly')}
          options={[{ value: 'monthly', label: 'Monthly avg' }, { value: 'yearly', label: 'Yearly' }]} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-th-muted border-b border-[var(--border-strong)]">
              <th className="sticky left-0 z-10 bg-th-card text-left font-medium px-4 py-2">Category</th>
              {columns.map(c => <th key={c.key} className="text-right font-medium px-3 py-2 whitespace-nowrap">{c.label}{c.note ? ` ${c.note}` : ''}</th>)}
              <th className="text-right font-medium px-3 py-2 whitespace-nowrap bg-[var(--bg-hover)]">All years</th>
              {after && <th className="text-right font-medium pl-3 pr-4 py-2 whitespace-nowrap">{before.label} to {after.label}</th>}
            </tr>
          </thead>
          {ANNUAL_SECTIONS.map(s => {
            const cats = sortCategories(ids.filter(c => sectionOf(c) === s.id));
            if (cats.length === 0) return null;
            return (
              <tbody key={s.id}>
                <tr className="border-t border-[var(--border-stronger)] font-bold text-th-heading">
                  <th scope="row" className="sticky left-0 z-10 bg-th-card text-left px-4 py-2">{s.label}</th>
                  {cells(cats)}
                </tr>
                {cats.length > 1 && cats.map(c => (
                  <tr key={c} className="border-t border-[var(--border-color)] text-th-body">
                    <th scope="row" className="sticky left-0 z-10 bg-th-card text-left font-normal pl-7 pr-3 py-2 min-w-[140px]">{nameOf(c)}</th>
                    {cells([c])}
                  </tr>
                ))}
              </tbody>
            );
          })}
          <tfoot>
            <tr className="border-t-2 border-[var(--border-stronger)] font-bold text-th-heading">
              <th scope="row" className="sticky left-0 z-10 bg-th-card text-left px-4 py-3">Total</th>
              {cells(ids)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}

// Spending going up is red, going down is green
function Change({ before, after }: { before: number; after: number }) {
  const diff = after - before;
  if (Math.abs(diff) < 0.005) return <td className="text-right pl-3 pr-4 py-2 font-normal text-th-muted">Same</td>;
  const pct = before > 0 && after > 0 ? Math.round((diff / before) * 100) : 0;
  return (
    <td className={cn('text-right num pl-3 pr-4 py-2 whitespace-nowrap font-normal', diff > 0 ? 'text-[var(--text-negative)]' : 'text-[var(--text-positive)]')}>
      {diff > 0 ? '+' : '−'}{formatCurrency(Math.abs(diff))}
      {pct !== 0 && <span className="ml-1.5 text-xs">{pct > 0 ? '+' : '−'}{Math.abs(pct)}%</span>}
    </td>
  );
}

function Segmented({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div role="group" aria-label={label} className="flex max-w-full overflow-x-auto scrollbar-hide rounded-xl border border-[var(--border-color)] bg-th-card p-1">
      {options.map(o => (
        <button key={o.value} onClick={() => onChange(o.value)} aria-pressed={value === o.value}
          className={cn('px-3 py-1.5 rounded-lg text-sm font-medium whitespace-nowrap transition-colors', value === o.value ? 'bg-primary-500/15 text-[var(--text-accent)]' : 'text-th-muted hover:text-th-heading')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
