'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { ChevronLeft, ChevronRight, History as HistoryIcon } from 'lucide-react';
import { useApp } from '@/lib/store';
import { formatCurrency, formatPercent, ACCOUNT_TYPES, DEBT_TYPES, ILLIQUID_ACCOUNT_TYPES } from '@/lib/utils';
import type { Account } from '@/lib/types';

const CRYPTO_KEY = 'crypto';

// Loans secured by illiquid assets leave with them (home -> mortgage, car -> auto loan),
// so "liquid only" matches the sheet's Liquid figure: investments + banks.
const SECURED_DEBT_TYPES = ['mortgage_debt', 'auto_loan'];
const isIlliquid = (a: Account) =>
  a.isDebt ? SECURED_DEBT_TYPES.includes(a.type) : ILLIQUID_ACCOUNT_TYPES.includes(a.type);
const LIQUID_PREF_KEY = 'history:liquidOnly';

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Same buckets as the budget spreadsheet: Investments / Banks / Assets / Debts
const SECTIONS: { id: string; label: string; types: string[] | null; isDebt: boolean }[] = [
  { id: 'investments', label: 'Investments', types: ['401k', 'ira', 'roth_ira', 'brokerage', 'hsa', '529', 'crypto_wallet'], isDebt: false },
  { id: 'banks', label: 'Banks', types: ['checking', 'savings'], isDebt: false },
  { id: 'assets', label: 'Assets', types: null, isDebt: false }, // everything else that isn't debt
  { id: 'debts', label: 'Debts', types: null, isDebt: true },
];

const typeMeta = (id: string) =>
  ACCOUNT_TYPES.find(t => t.id === id) || DEBT_TYPES.find(t => t.id === id) || { id, name: id, icon: '💰', color: '#868e96' };

type Row = {
  key: string;
  label: string;
  sub?: string;
  icon?: string;
  color: string;
  values: (number | null)[]; // 12 months
  isDebt: boolean;
};

type Mode = 'type' | 'account';

const sumMonth = (rows: Row[], m: number): number | null => {
  let any = false;
  let total = 0;
  for (const r of rows) {
    const v = r.values[m];
    if (v !== null) { any = true; total += v; }
  }
  return any ? total : null;
};

const firstLast = (values: (number | null)[]) => {
  const filled = values.map((v, i) => ({ v, i })).filter((x): x is { v: number; i: number } => x.v !== null);
  if (filled.length === 0) return null;
  return { first: filled[0], last: filled[filled.length - 1] };
};

export default function HistoryPage() {
  const { accounts: allAccounts, accountSnapshots, snapshotMonths, loading, cryptoHoldings: allCryptoRows, cryptoSnapshots, totalCryptoValue, upsertCryptoSnapshot } = useApp();
  const cryptoHoldings = useMemo(() => allCryptoRows.filter(h => h.quantity > 0), [allCryptoRows]); // skip loan-only coins

  const years = useMemo(() => {
    const set = new Set(snapshotMonths.map(m => Number(m.slice(0, 4))));
    set.add(new Date().getFullYear());
    return Array.from(set).sort((a, b) => a - b);
  }, [snapshotMonths]);

  const latestDataYear = snapshotMonths.length ? Number(snapshotMonths[0].slice(0, 4)) : new Date().getFullYear();
  const [year, setYear] = useState<number | null>(null);
  const activeYear = year ?? latestDataYear;
  const [mode, setMode] = useState<Mode>('type');
  const [showChange, setShowChange] = useState(false);
  const [liquidOnly, setLiquidOnlyState] = useState(false);
  useEffect(() => {
    try { setLiquidOnlyState(localStorage.getItem(LIQUID_PREF_KEY) === '1'); } catch {}
  }, []);
  const setLiquidOnly = (v: boolean) => {
    setLiquidOnlyState(v);
    try { localStorage.setItem(LIQUID_PREF_KEY, v ? '1' : '0'); } catch {}
  };
  const accounts = useMemo(
    () => (liquidOnly ? allAccounts.filter(a => !isIlliquid(a)) : allAccounts),
    [allAccounts, liquidOnly],
  );
  const hiddenNames = liquidOnly ? allAccounts.filter(isIlliquid).map(a => a.name) : [];
  const [chartKeys, setChartKeys] = useState<string[]>(['__networth']);

  // balance lookup: accountId -> month index -> balance (for active year)
  const byAccount = useMemo(() => {
    const map = new Map<string, (number | null)[]>();
    const prefix = `${activeYear}-`;
    for (const s of accountSnapshots) {
      if (!s.month.startsWith(prefix)) continue;
      const m = Number(s.month.slice(5, 7)) - 1;
      if (m < 0 || m > 11) continue;
      const arr = map.get(s.accountId) || Array(12).fill(null);
      arr[m] = s.balance;
      map.set(s.accountId, arr);
    }
    return map;
  }, [accountSnapshots, activeYear]);

  // A month only gets subtotals / net worth if account balances were entered for it.
  // Otherwise a month with just crypto (auto-recorded or estimated) would read as
  // "net worth = crypto" and look like a crash.
  const monthHasAccounts = useMemo(() => {
    const has = Array(12).fill(false) as boolean[];
    byAccount.forEach(arr => arr.forEach((v, m) => { if (v !== null) has[m] = true; }));
    return has;
  }, [byAccount]);

  // December of the previous year, so January can show its change too
  const prevDec = useMemo(() => {
    const month = `${activeYear - 1}-12`;
    const map = new Map<string, number>();
    for (const s of accountSnapshots) if (s.month === month) map.set(s.accountId, s.balance);
    return map;
  }, [accountSnapshots, activeYear]);

  // Crypto isn't an account: it comes from its own monthly snapshots. The current
  // month falls back to the live portfolio value until it's been recorded.
  const cryptoValues = useMemo(() => {
    const arr: (number | null)[] = Array(12).fill(null);
    for (const c of cryptoSnapshots) {
      if (c.month.startsWith(`${activeYear}-`)) arr[Number(c.month.slice(5, 7)) - 1] = c.value;
    }
    const now = new Date();
    if (now.getFullYear() === activeYear && arr[now.getMonth()] === null && totalCryptoValue > 0) {
      arr[now.getMonth()] = totalCryptoValue;
    }
    return arr;
  }, [cryptoSnapshots, activeYear, totalCryptoValue]);
  const cryptoMeta = useMemo(() => {
    const arr: { source: string; note?: string }[] = Array.from({ length: 12 }, () => ({ source: 'live' }));
    for (const c of cryptoSnapshots) {
      if (c.month.startsWith(`${activeYear}-`)) arr[Number(c.month.slice(5, 7)) - 1] = { source: c.source, note: c.note };
    }
    return arr;
  }, [cryptoSnapshots, activeYear]);
  const hasEstimates = cryptoMeta.some((m, i) => m.source === 'estimated' && cryptoValues[i] !== null);
  const cryptoPrevDec = cryptoSnapshots.find(c => c.month === `${activeYear - 1}-12`)?.value ?? null;
  const showCrypto = cryptoHoldings.length > 0 || cryptoSnapshots.length > 0;

  const sectionOf = (a: Account) =>
    SECTIONS.find(s => s.isDebt === a.isDebt && (s.types === null || s.types.includes(a.type)))!;

  const sections = useMemo(() => {
    return SECTIONS.map(section => {
      const accs = accounts.filter(a => sectionOf(a).id === section.id);
      let rows: Row[];
      if (mode === 'account') {
        rows = accs.map(a => ({
          key: a.id,
          label: a.name,
          sub: [typeMeta(a.type).name, a.owner].filter(Boolean).join(' · '),
          icon: a.icon || typeMeta(a.type).icon,
          color: a.color || typeMeta(a.type).color,
          values: byAccount.get(a.id) || Array(12).fill(null),
          isDebt: a.isDebt,
        }));
      } else {
        const byType = new Map<string, Account[]>();
        for (const a of accs) byType.set(a.type, [...(byType.get(a.type) || []), a]);
        rows = Array.from(byType.entries()).map(([type, list]) => {
          const meta = typeMeta(type);
          const accountRows = list.map(a => ({ values: byAccount.get(a.id) || Array(12).fill(null) } as Row));
          return {
            key: `type:${type}`,
            label: meta.name,
            sub: `${list.length} account${list.length === 1 ? '' : 's'}`,
            icon: meta.icon,
            color: meta.color,
            values: Array.from({ length: 12 }, (_, m) => sumMonth(accountRows, m)),
            isDebt: section.isDebt,
          };
        });
      }
      if (section.id === 'investments' && showCrypto) {
        rows.push({
          key: CRYPTO_KEY,
          label: 'Crypto',
          sub: `${cryptoHoldings.length} coin${cryptoHoldings.length === 1 ? '' : 's'} · click a month to edit`,
          icon: '₿',
          color: '#f7931a',
          values: cryptoValues,
          isDebt: false,
        });
      }
      // Biggest first, by latest filled value
      rows.sort((a, b) => (firstLast(b.values)?.last.v ?? -Infinity) - (firstLast(a.values)?.last.v ?? -Infinity));
      let prevDecTotal = accs.reduce<number | null>((t, a) => (prevDec.has(a.id) ? (t ?? 0) + prevDec.get(a.id)! : t), null);
      if (section.id === 'investments' && showCrypto && cryptoPrevDec !== null) prevDecTotal = (prevDecTotal ?? 0) + cryptoPrevDec;
      return {
        ...section,
        rows,
        accountIds: accs.map(a => a.id),
        total: Array.from({ length: 12 }, (_, m) => (monthHasAccounts[m] ? sumMonth(rows, m) : null)),
        prevDecTotal,
      };
    }).filter(s => s.rows.length > 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accounts, byAccount, monthHasAccounts, prevDec, mode, showCrypto, cryptoValues, cryptoPrevDec, cryptoHoldings.length]);

  const totals = useMemo(() => {
    const assetSecs = sections.filter(s => !s.isDebt);
    const debtSecs = sections.filter(s => s.isDebt);
    const assets = Array.from({ length: 12 }, (_, m) => sumMonth(assetSecs.map(s => ({ values: s.total } as Row)), m));
    const debts = Array.from({ length: 12 }, (_, m) => sumMonth(debtSecs.map(s => ({ values: s.total } as Row)), m));
    const netWorth = assets.map((a, m) => (a === null && debts[m] === null ? null : (a ?? 0) - (debts[m] ?? 0)));
    return { assets, debts, netWorth };
  }, [sections]);

  const hasData = sections.some(s => s.total.some(v => v !== null));

  // Rows the chart can plot
  const plottable = useMemo(() => {
    const map = new Map<string, { label: string; color: string; values: (number | null)[] }>();
    map.set('__networth', { label: 'Net Worth', color: '#14b8a6', values: totals.netWorth });
    map.set('__assets', { label: 'Total Assets', color: '#10b981', values: totals.assets });
    map.set('__debts', { label: 'Total Debts', color: '#ef4444', values: totals.debts });
    for (const s of sections) {
      map.set(`section:${s.id}`, { label: s.label, color: '#6366f1', values: s.total });
      for (const r of s.rows) map.set(r.key, { label: r.label, color: r.color, values: r.values });
    }
    return map;
  }, [sections, totals]);

  const activeChartKeys = chartKeys.filter(k => plottable.has(k));
  const chartData = MONTH_LABELS.map((label, m) => {
    const point: Record<string, number | string | null> = { month: label };
    for (const k of activeChartKeys) point[k] = plottable.get(k)!.values[m];
    return point;
  });

  const toggleChart = (key: string) =>
    setChartKeys(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));

  const yearIdx = years.indexOf(activeYear);

  if (loading) {
    return <div className="py-20 text-center text-th-muted">Loading…</div>;
  }

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-header">History</h1>
          <p className="text-sm text-th-muted mt-1">Every balance, month by month. Click a row to plot it.</p>
          {liquidOnly && hiddenNames.length > 0 && (
            <p className="text-xs text-th-faint mt-1" title={hiddenNames.join(', ')}>
              Liquid only: hiding {hiddenNames.length} illiquid item{hiddenNames.length === 1 ? '' : 's'} (homes, cars and their mortgage / car loans).
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl border border-[var(--border-color)] bg-th-card">
            <button
              className="p-2 disabled:opacity-30"
              disabled={yearIdx <= 0}
              onClick={() => setYear(years[yearIdx - 1])}
              aria-label="Previous year"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <select
              value={activeYear}
              onChange={e => setYear(Number(e.target.value))}
              className="bg-transparent text-sm font-semibold text-th-heading px-1 py-2 outline-none"
            >
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
            <button
              className="p-2 disabled:opacity-30"
              disabled={yearIdx >= years.length - 1}
              onClick={() => setYear(years[yearIdx + 1])}
              aria-label="Next year"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <Segmented
            value={mode}
            onChange={v => setMode(v as Mode)}
            options={[{ value: 'type', label: 'By type' }, { value: 'account', label: 'By account' }]}
          />
          <Segmented
            value={liquidOnly ? 'liquid' : 'all'}
            onChange={v => setLiquidOnly(v === 'liquid')}
            options={[{ value: 'all', label: 'All assets' }, { value: 'liquid', label: 'Liquid only' }]}
          />
          <Segmented
            value={showChange ? 'change' : 'balance'}
            onChange={v => setShowChange(v === 'change')}
            options={[{ value: 'balance', label: 'Balances' }, { value: 'change', label: 'Change' }]}
          />
        </div>
      </div>

      {!hasData ? (
        <div className="chart-container flex flex-col items-center justify-center py-16 text-center">
          <HistoryIcon className="w-12 h-12 text-th-faint mb-3" />
          <p className="text-th-heading font-semibold mb-1">No balances recorded for {activeYear}</p>
          <p className="text-sm text-th-muted max-w-sm">
            Enter each month&apos;s balances under <Link href="/accounts" className="text-[var(--text-accent)] underline">Accounts → Monthly Balance Tracking</Link> and they&apos;ll show up here.
          </p>
        </div>
      ) : (
        <>
          {/* Year summary */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <YearStat label={liquidOnly ? 'Liquid Net Worth' : 'Net Worth'} values={totals.netWorth} />
            <YearStat label="Assets" values={totals.assets} />
            <YearStat label="Debts" values={totals.debts} invert />
            {sections.filter(s => s.id === 'investments').map(s => (
              <YearStat key={s.id} label="Investments" values={s.total} />
            ))}
          </div>

          {/* Chart */}
          <div className="chart-container">
            <div className="flex items-baseline justify-between mb-4 gap-2">
              <h3 className="section-header">{activeYear} by month</h3>
              <span className="text-[11px] text-th-faint">Click rows below to add or remove lines</span>
            </div>
            {activeChartKeys.length === 0 ? (
              <p className="py-16 text-center text-sm text-th-muted">Pick a row in the table to chart it.</p>
            ) : (
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={chartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="month" stroke="var(--chart-axis)" fontSize={12} tickLine={false} />
                  <YAxis stroke="var(--chart-axis)" fontSize={12} tickLine={false} tickFormatter={v => formatCurrency(v, true)} width={64} />
                  <Tooltip formatter={(v: any, k: any) => [formatCurrency(v), plottable.get(k)?.label ?? k]} />
                  <Legend formatter={(k: any) => plottable.get(k)?.label ?? k} />
                  {activeChartKeys.map(k => (
                    <Line
                      key={k}
                      type="monotone"
                      dataKey={k}
                      stroke={plottable.get(k)!.color}
                      strokeWidth={k === '__networth' ? 3 : 2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Month-by-month table */}
          <div className="chart-container !p-0 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse min-w-[1100px]">
                <thead>
                  <tr className="text-[11px] uppercase tracking-wide text-th-faint">
                    <th className="sticky left-0 z-10 bg-th-card text-left font-semibold px-4 py-3 min-w-[190px]">Account</th>
                    {MONTH_LABELS.map(m => <th key={m} className="text-right font-semibold px-3 py-3">{m}</th>)}
                    <th className="text-right font-semibold px-4 py-3 min-w-[110px]">{activeYear} change</th>
                  </tr>
                </thead>
                <tbody>
                  {sections.map(section => (
                    <SectionRows
                      key={section.id}
                      section={section}
                      prevDec={prevDec}
                      mode={mode}
                      accounts={accounts}
                      showChange={showChange}
                      chartKeys={activeChartKeys}
                      onToggle={toggleChart}
                      cryptoPrevDec={cryptoPrevDec}
                      cryptoMeta={cryptoMeta}
                      onEditCrypto={(m, v) => upsertCryptoSnapshot(`${activeYear}-${String(m + 1).padStart(2, '0')}`, v)}
                    />
                  ))}
                  <TotalRow label="Total Assets" values={totals.assets} chartKey="__assets" showChange={showChange} chartKeys={activeChartKeys} onToggle={toggleChart} />
                  <TotalRow label="Total Debts" values={totals.debts} chartKey="__debts" showChange={showChange} chartKeys={activeChartKeys} onToggle={toggleChart} invert />
                  <TotalRow label={liquidOnly ? 'Liquid Net Worth' : 'Net Worth'} values={totals.netWorth} chartKey="__networth" showChange={showChange} chartKeys={activeChartKeys} onToggle={toggleChart} strong />
                </tbody>
              </table>
            </div>
            {hasEstimates && (
              <p className="px-4 py-3 text-[11px] text-th-faint border-t border-[var(--border-color)]">
                <span className="italic">est.</span> = crypto estimated from each month&apos;s closing coin prices (top 10 holdings × current quantities; smaller coins moved by the same %). Hover a cell for details, click to replace it with your real balance.
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div className="flex rounded-xl border border-[var(--border-color)] bg-th-card p-0.5">
      {options.map(o => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
            value === o.value ? 'bg-primary-500/15 text-[var(--text-accent)]' : 'text-th-muted hover:text-th-heading'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function YearStat({ label, values, invert = false }: { label: string; values: (number | null)[]; invert?: boolean }) {
  const fl = firstLast(values);
  if (!fl) return null;
  const change = fl.last.v - fl.first.v;
  const pct = fl.first.v !== 0 ? (change / Math.abs(fl.first.v)) * 100 : 0;
  const good = invert ? change <= 0 : change >= 0;
  return (
    <div className="stat-card">
      <p className="stat-label">{label} · {MONTH_LABELS[fl.last.i]}</p>
      <p className="text-lg font-bold text-th-heading num">{formatCurrency(fl.last.v)}</p>
      {fl.last.i !== fl.first.i && (
        <p className={`text-xs font-semibold num mt-1 ${good ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]'}`}>
          {change >= 0 ? '+' : '−'}{formatCurrency(Math.abs(change))} ({formatPercent(pct)}) since {MONTH_LABELS[fl.first.i]}
        </p>
      )}
    </div>
  );
}

function Cell({ value, prev, showChange, invert, strong }: { value: number | null; prev: number | null; showChange: boolean; invert?: boolean; strong?: boolean }) {
  if (value === null) return <td className="text-right px-3 py-2 text-th-faint">—</td>;
  const diff = prev !== null ? value - prev : null;
  const good = diff === null ? true : invert ? diff <= 0 : diff >= 0;
  const color = diff === null || diff === 0 ? 'text-th-faint' : good ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]';
  const pct = diff !== null && prev ? (diff / Math.abs(prev)) * 100 : null;
  const title = diff !== null ? `${diff >= 0 ? '+' : '−'}${formatCurrency(Math.abs(diff))}${pct !== null ? ` (${formatPercent(pct)})` : ''} vs prior month` : undefined;

  if (showChange) {
    return (
      <td className={`text-right px-3 py-2 num whitespace-nowrap ${color} ${strong ? 'font-bold' : ''}`} title={formatCurrency(value)}>
        {diff === null ? <span className="text-th-faint">{formatCurrency(value, true)}</span> : `${diff >= 0 ? '+' : '−'}${formatCurrency(Math.abs(diff), true)}`}
      </td>
    );
  }
  return (
    <td className="text-right px-3 py-2 whitespace-nowrap" title={title}>
      <div className={`num text-th-heading ${strong ? 'font-bold' : ''}`}>{formatCurrency(value, true)}</div>
      {pct !== null && diff !== 0 && <div className={`num text-[10px] ${color}`}>{formatPercent(pct)}</div>}
    </td>
  );
}

function YearChange({ values, invert }: { values: (number | null)[]; invert?: boolean }) {
  const fl = firstLast(values);
  if (!fl || fl.first.i === fl.last.i) return <td className="text-right px-4 py-2 text-th-faint">—</td>;
  const diff = fl.last.v - fl.first.v;
  const pct = fl.first.v !== 0 ? (diff / Math.abs(fl.first.v)) * 100 : 0;
  const good = invert ? diff <= 0 : diff >= 0;
  const color = diff === 0 ? 'text-th-faint' : good ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]';
  return (
    <td className={`text-right px-4 py-2 whitespace-nowrap num ${color}`}>
      <div className="font-semibold">{diff >= 0 ? '+' : '−'}{formatCurrency(Math.abs(diff), true)}</div>
      <div className="text-[10px]">{formatPercent(pct)}</div>
    </td>
  );
}

function rowCells(values: (number | null)[], seed: number | null, showChange: boolean, invert?: boolean, strong?: boolean) {
  let prev = seed;
  return values.map((v, m) => {
    const cell = <Cell key={m} value={v} prev={prev} showChange={showChange} invert={invert} strong={strong} />;
    if (v !== null) prev = v;
    return cell;
  });
}

const SOURCE_LABEL: Record<string, string> = {
  manual: 'Entered manually',
  auto: 'Recorded automatically from live prices',
  estimated: 'Estimated from historical coin prices',
  live: 'Live value (not recorded yet this month)',
};

function EditableCryptoCell({ value, prev, showChange, meta, onSave }: { value: number | null; prev: number | null; showChange: boolean; meta: { source: string; note?: string }; onSave: (v: number) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  if (editing) {
    const commit = async () => {
      const v = parseFloat(draft.replace(/[$,\s]/g, ''));
      if (!isNaN(v) && v >= 0 && v !== value) await onSave(v);
      setEditing(false);
    };
    return (
      <td className="px-1 py-1" onClick={e => e.stopPropagation()}>
        <input
          autoFocus
          inputMode="decimal"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false); }}
          className="w-24 text-right num text-sm rounded-lg border border-primary-500 bg-th-card px-2 py-1 outline-none"
        />
      </td>
    );
  }
  const cell = <Cell value={value} prev={prev} showChange={showChange} />;
  const estimated = value !== null && meta.source === 'estimated';
  const title = value === null
    ? 'Click to enter this month\'s crypto balance'
    : `${SOURCE_LABEL[meta.source] ?? meta.source}${meta.note ? `\n\n${meta.note}` : ''}\n\nClick to replace with your actual balance`;
  return (
    <td
      className={`p-0 cursor-text hover:outline hover:outline-1 hover:outline-[var(--border-strong)] rounded ${estimated ? 'bg-[var(--bg-hover)]' : ''}`}
      title={title}
      onClick={e => { e.stopPropagation(); setDraft(value !== null && !estimated ? String(Math.round(value)) : ''); setEditing(true); }}
    >
      <table className={`w-full ${estimated ? 'italic opacity-75' : ''}`}><tbody><tr>{cell}</tr></tbody></table>
      {estimated && <div className="text-[9px] text-right pr-3 -mt-1 pb-1 text-th-faint not-italic">est.</div>}
    </td>
  );
}

function SectionRows({ section, prevDec, mode, accounts, showChange, chartKeys, onToggle, cryptoPrevDec, cryptoMeta, onEditCrypto }: {
  section: { id: string; label: string; isDebt: boolean; rows: Row[]; total: (number | null)[]; prevDecTotal: number | null; accountIds: string[] };
  prevDec: Map<string, number>;
  mode: Mode;
  accounts: Account[];
  showChange: boolean;
  chartKeys: string[];
  onToggle: (key: string) => void;
  cryptoPrevDec: number | null;
  cryptoMeta: { source: string; note?: string }[];
  onEditCrypto: (monthIdx: number, value: number) => Promise<void>;
}) {
  const seedFor = (row: Row): number | null => {
    if (row.key === CRYPTO_KEY) return cryptoPrevDec;
    if (mode === 'account') return prevDec.get(row.key) ?? null;
    const type = row.key.slice(5);
    const ids = accounts.filter(a => a.type === type && a.isDebt === section.isDebt).map(a => a.id);
    return ids.reduce<number | null>((t, id) => (prevDec.has(id) ? (t ?? 0) + prevDec.get(id)! : t), null);
  };
  const sectionKey = `section:${section.id}`;
  return (
    <>
      <tr className="border-t border-[var(--border-color)] bg-[var(--bg-hover)]">
        <td
          className={`sticky left-0 z-10 bg-[var(--bg-hover)] px-4 py-2 font-bold text-th-heading cursor-pointer ${chartKeys.includes(sectionKey) ? 'text-[var(--text-accent)]' : ''}`}
          onClick={() => onToggle(sectionKey)}
        >
          {section.label}
        </td>
        {rowCells(section.total, section.prevDecTotal, showChange, section.isDebt, true)}
        <YearChange values={section.total} invert={section.isDebt} />
      </tr>
      {section.rows.map(row => {
        const active = chartKeys.includes(row.key);
        return (
          <tr
            key={row.key}
            onClick={() => onToggle(row.key)}
            className={`border-t border-[var(--border-color)] cursor-pointer hover:bg-[var(--bg-hover)] ${active ? 'bg-primary-500/5' : ''}`}
          >
            <td className="sticky left-0 z-10 bg-th-card px-4 py-2">
              <div className="flex items-center gap-2">
                <span className="w-1 self-stretch rounded-full" style={{ background: active ? row.color : 'transparent' }} />
                <span className="text-base leading-none">{row.icon}</span>
                <div className="min-w-0">
                  <div className="font-medium text-th-heading truncate max-w-[150px]">{row.label}</div>
                  {row.sub && <div className="text-[10px] text-th-faint truncate max-w-[150px]">{row.sub}</div>}
                </div>
              </div>
            </td>
            {row.key === CRYPTO_KEY
              ? (() => {
                  let prev = seedFor(row);
                  return row.values.map((v, m) => {
                    const el = <EditableCryptoCell key={m} value={v} prev={prev} showChange={showChange} meta={cryptoMeta[m]} onSave={val => onEditCrypto(m, val)} />;
                    if (v !== null) prev = v;
                    return el;
                  });
                })()
              : rowCells(row.values, seedFor(row), showChange, row.isDebt)}
            <YearChange values={row.values} invert={row.isDebt} />
          </tr>
        );
      })}
    </>
  );
}

function TotalRow({ label, values, chartKey, showChange, chartKeys, onToggle, invert, strong }: {
  label: string; values: (number | null)[]; chartKey: string; showChange: boolean; chartKeys: string[]; onToggle: (k: string) => void; invert?: boolean; strong?: boolean;
}) {
  const active = chartKeys.includes(chartKey);
  return (
    <tr className={`border-t-2 border-[var(--border-strong)] cursor-pointer hover:bg-[var(--bg-hover)] ${strong ? 'bg-primary-500/5' : ''}`} onClick={() => onToggle(chartKey)}>
      <td className={`sticky left-0 z-10 bg-th-card px-4 py-3 font-bold ${active ? 'text-[var(--text-accent)]' : 'text-th-heading'}`}>{label}</td>
      {rowCells(values, null, showChange, invert, true)}
      <YearChange values={values} invert={invert} />
    </tr>
  );
}
