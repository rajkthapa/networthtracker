'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import { useApp } from '@/lib/store';
import { useToast } from '@/lib/toast-context';
import { formatCurrency, formatPrice, formatPercent, formatQuantity } from '@/lib/utils';
import { CryptoHolding } from '@/lib/types';
import type { StakingYield } from '@/lib/staking-yields';
import { TrendingUp, TrendingDown, ArrowUpRight, ArrowDownRight, RefreshCcw, Bitcoin, Plus, Trash2, Pencil, ChevronUp, ChevronDown, Star, BadgeCheck } from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from 'recharts';
import { AddCryptoModal } from '@/components/modals/AddCryptoModal';
import { AddCryptoLoanModal } from '@/components/modals/AddCryptoLoanModal';
import { EditCryptoModal } from '@/components/modals/EditCryptoModal';

const CRYPTO_COLORS: Record<string, string> = {
  BTC: '#f7931a', ETH: '#627eea', SOL: '#9945ff', ADA: '#0033ad', LINK: '#2a5ada', DOT: '#e6007a',
};

const CRYPTO_ICONS: Record<string, string> = {
  BTC: '₿', ETH: 'Ξ', SOL: '◎', ADA: '₳', LINK: '⬡', DOT: '●',
};

type SortKey = 'favorite' | 'symbol' | 'price' | 'target' | 'change24h' | 'yield' | 'quantity' | 'loan' | 'net' | 'pnl' | 'pnlPercent';

// Inline target price: saves on Enter or blur, Escape reverts, empty clears the target
function TargetPriceInput({ symbol, value, onSave }: { symbol: string; value: number | null; onSave: (v: number | null) => Promise<void> }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);

  const commit = async () => {
    if (cancelled.current) {
      cancelled.current = false;
      setDraft(null);
      return;
    }
    if (draft === null) return;
    const text = draft.replace(/[$,\s]/g, '');
    const next = text === '' ? null : Number(text);
    if (next !== null && !(Number.isFinite(next) && next > 0)) {
      toast('Enter a target price above 0');
      setDraft(null);
      return;
    }
    try {
      if (next !== value) await onSave(next);
    } catch {
      toast('Could not save target. Please try again.');
    }
    setDraft(null);
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`Target price for ${symbol}`}
      placeholder="Set target"
      value={draft ?? (value === null ? '' : formatPrice(value))}
      onFocus={() => setDraft(value === null ? '' : String(value))}
      onChange={e => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          e.currentTarget.blur();
        }
      }}
      className="w-28 px-2 py-1.5 text-sm text-right rounded-lg bg-transparent border border-[var(--border-color)] text-th-heading placeholder:text-th-faint focus:outline-none focus:border-primary-500"
    />
  );
}

export default function CryptoPage() {
  const { cryptoHoldings, deleteCryptoHolding, updateCryptoHolding, refreshCryptoPrices, pricesLoading } = useApp();
  const { toast } = useToast();
  const [showAddModal, setShowAddModal] = useState(false);
  const [showLoanModal, setShowLoanModal] = useState(false);
  const [editingHolding, setEditingHolding] = useState<CryptoHolding | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('net');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [stakingYields, setStakingYields] = useState<Record<string, StakingYield>>({});

  useEffect(() => {
    fetch('/api/staking-yields')
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`Staking yields returned ${res.status}`))))
      .then(data => setStakingYields(data.yields))
      .catch(err => console.error('Failed to load staking yields:', err));
  }, []);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(d => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'symbol' ? 'asc' : 'desc');
    }
  };

  const totalValue = cryptoHoldings.reduce((s, h) => s + h.quantity * h.currentPrice, 0);
  const totalCost = cryptoHoldings.reduce((s, h) => s + h.quantity * h.avgBuyPrice, 0);
  const totalLoan = cryptoHoldings.reduce((s, h) => s + h.loanQuantity * h.currentPrice, 0);
  const totalNet = totalValue - totalLoan;
  const totalPnL = totalValue - totalCost;
  const totalPnLPercent = totalCost > 0 ? (totalPnL / totalCost) * 100 : 0;

  // Value if every coin with a target reaches it, net of loans (owed in the same coin); no target counts as 0
  const targetHoldings = cryptoHoldings.filter(h => !!h.targetPrice);
  const totalAtTarget = targetHoldings.reduce((s, h) => s + (h.quantity - h.loanQuantity) * (h.targetPrice ?? 0), 0);
  const targetHoldingsNow = targetHoldings.reduce((s, h) => s + (h.quantity - h.loanQuantity) * h.currentPrice, 0);

  const pieData = cryptoHoldings.filter(h => h.quantity > 0).map(h => ({
    name: h.symbol,
    value: Math.round(h.quantity * h.currentPrice * 100) / 100,
    color: CRYPTO_COLORS[h.symbol] || '#868e96',
  }));

  const performers = cryptoHoldings.filter(h => h.quantity > 0).map(h => ({
    symbol: h.symbol,
    pnlPercent: h.avgBuyPrice > 0 ? ((h.currentPrice - h.avgBuyPrice) / h.avgBuyPrice) * 100 : 0,
  })).sort((a, b) => b.pnlPercent - a.pnlPercent);

  const bestPerformer = performers[0];
  const worstPerformer = performers[performers.length - 1];

  const btcHolding = cryptoHoldings.find(h => h.symbol === 'BTC');
  const btcValue = btcHolding ? btcHolding.quantity * btcHolding.currentPrice : 0;
  const btcDominance = totalValue > 0 ? (btcValue / totalValue) * 100 : 0;

  const enrichedHoldings = useMemo(() => cryptoHoldings.map(h => {
    const value = h.quantity * h.currentPrice;
    const cost = h.quantity * h.avgBuyPrice;
    const pnl = value - cost;
    const pnlPercent = cost > 0 ? (pnl / cost) * 100 : 0;
    const loanValue = h.loanQuantity * h.currentPrice;
    const netQuantity = h.quantity - h.loanQuantity;
    const net = value - loanValue;
    const targetReached = !!h.targetPrice && h.currentPrice >= h.targetPrice;
    const targetValue = h.targetPrice ? netQuantity * h.targetPrice : 0;
    return { ...h, value, loanValue, netQuantity, net, cost, pnl, pnlPercent, targetReached, targetValue };
  }), [cryptoHoldings]);

  const sortedHoldings = useMemo(() => {
    const arr = [...enrichedHoldings];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        // Favorites stay ordered by net value (largest first) in both directions
        case 'favorite':
          cmp = Number(!!a.isFavorite) - Number(!!b.isFavorite);
          if (cmp === 0) return b.net - a.net;
          break;
        case 'symbol': cmp = a.symbol.localeCompare(b.symbol); break;
        case 'price': cmp = a.currentPrice - b.currentPrice; break;
        // Progress toward target; coins without a target always go last
        case 'target':
          if (!a.targetPrice || !b.targetPrice) return Number(!!b.targetPrice) - Number(!!a.targetPrice);
          cmp = a.currentPrice / a.targetPrice - b.currentPrice / b.targetPrice;
          break;
        case 'change24h': cmp = a.priceChange24h - b.priceChange24h; break;
        // Coins with a rate first, then stakeable without a rate, then no staking
        case 'yield': {
          const rank = (symbol: string) => {
            const y = stakingYields[symbol.toUpperCase()];
            return y?.apy ?? (y?.status === 'unrated' ? 0 : y ? -1 : -2);
          };
          cmp = rank(a.symbol) - rank(b.symbol);
          break;
        }
        case 'quantity': cmp = a.value - b.value; break;
        case 'loan': cmp = a.loanValue - b.loanValue; break;
        case 'net': cmp = a.net - b.net; break;
        case 'pnl': cmp = a.pnl - b.pnl; break;
        case 'pnlPercent': cmp = a.pnlPercent - b.pnlPercent; break;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [enrichedHoldings, sortKey, sortDir, stakingYields]);

  const SortIcon = ({ active }: { active: boolean }) => {
    if (!active) return null;
    return sortDir === 'asc' ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />;
  };

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="page-header">Crypto Portfolio</h1>
          <p className="text-sm text-th-muted mt-1">{cryptoHoldings.length} assets tracked</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={refreshCryptoPrices} disabled={pricesLoading} className="btn-secondary flex items-center gap-2 text-sm disabled:opacity-50">
            <RefreshCcw className={`w-4 h-4 ${pricesLoading ? 'animate-spin' : ''}`} />
            {pricesLoading ? 'Refreshing...' : 'Refresh Prices'}
          </button>
          <button onClick={() => setShowLoanModal(true)} className="btn-secondary flex items-center gap-2 text-sm">
            <Plus className="w-4 h-4" />
            Add Loan
          </button>
          <button onClick={() => setShowAddModal(true)} className="btn-primary flex items-center gap-2 text-sm">
            <Plus className="w-4 h-4" />
            Add Coin
          </button>
        </div>
      </div>

      {/* Hero */}
      <div className="relative overflow-hidden rounded-3xl p-8" style={{ background: 'var(--hero-section-bg)', color: 'var(--hero-section-text)' }}>
        <div className="absolute -top-20 -right-20 w-60 h-60 bg-warning-500/10 rounded-full blur-3xl" />
        <div className="absolute -top-20 -right-20 w-60 h-60 bg-white/10 rounded-full blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-2 mb-2">
            <Bitcoin className="w-5 h-5" />
            <p className="text-white/80 text-sm font-medium">{totalLoan > 0 ? 'Net Crypto Value' : 'Total Portfolio Value'}</p>
          </div>
          <h2 className="text-4xl md:text-5xl font-bold mb-3 num">{formatCurrency(totalNet)}</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl ${totalPnL >= 0 ? 'bg-green-500/20' : 'bg-red-500/20'}`}>
              {totalPnL >= 0 ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownRight className="w-4 h-4" />}
              <span className="font-semibold text-sm">{formatCurrency(totalPnL)} ({formatPercent(totalPnLPercent)})</span>
            </div>
            <span className="text-white/50 text-sm">All Time P&L</span>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-sm text-white/70">
            {totalLoan > 0 && <span>Holdings: {formatCurrency(totalValue)}</span>}
            {totalLoan > 0 && <span>Loans: -{formatCurrency(totalLoan)}</span>}
            <span>Cost basis: {formatCurrency(totalCost)}</span>
          </div>
          <div className="mt-5 pt-4 border-t border-white/20">
            <p className="text-white/80 text-sm font-medium">Total if all targets are reached</p>
            <p className="text-2xl md:text-3xl font-bold mt-1 num">{formatCurrency(totalAtTarget)}</p>
            <p className="text-sm text-white/70 mt-1">
              {targetHoldings.length > 0
                ? `${targetHoldings.length} of ${cryptoHoldings.length} coins have a target. Those coins are worth ${formatCurrency(targetHoldingsNow)} now${totalLoan > 0 ? ', after loans' : ''}.`
                : 'Set a target price on a coin below to see this total.'}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Allocation */}
        <div className="lg:col-span-3 order-last chart-container">
          <h3 className="section-header mb-4">Holdings Allocation</h3>
          {pieData.length > 0 ? (
            <>
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={95} paddingAngle={4} strokeWidth={0}>
                    {pieData.map((entry, i) => (
                      <Cell key={i} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: any) => formatCurrency(v)} />
                </PieChart>
              </ResponsiveContainer>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2 mt-3">
                {pieData.map(d => (
                  <div key={d.name} className="flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5">
                      <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: d.color }} />
                      <span className="font-medium text-th-body">{d.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-th-muted">{formatCurrency(d.value)}</span>
                      <span className="text-th-faint">({totalValue > 0 ? ((d.value / totalValue) * 100).toFixed(1) : 0}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-64 text-th-faint">
              <p>No holdings yet</p>
              <button onClick={() => setShowAddModal(true)} className="mt-2 text-sm text-[var(--text-accent)] hover:underline">Add your first coin</button>
            </div>
          )}
        </div>

        {/* Holdings Table */}
        <div className="lg:col-span-3 chart-container">
          <h3 className="section-header mb-4">Holdings</h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--border-color)]">
                  <th className="text-left text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button
                      onClick={() => handleSort('favorite')}
                      title="Sort by favorites"
                      aria-label="Sort by favorites"
                      className="inline-flex items-center gap-1 p-1 ml-6 mr-2 align-middle hover:text-th-heading transition-colors"
                    >
                      <Star className={`w-4 h-4 ${sortKey === 'favorite' ? 'fill-yellow-400 text-yellow-400' : ''}`} />
                      <SortIcon active={sortKey === 'favorite'} />
                    </button>
                    <button onClick={() => handleSort('symbol')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Asset <SortIcon active={sortKey === 'symbol'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button onClick={() => handleSort('price')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Price <SortIcon active={sortKey === 'price'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button onClick={() => handleSort('target')} title="Sort by how close the price is to your target" className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Target <SortIcon active={sortKey === 'target'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2 hidden sm:table-cell">
                    <button onClick={() => handleSort('change24h')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      24h <SortIcon active={sortKey === 'change24h'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button onClick={() => handleSort('yield')} title="Yearly staking yield. N = no staking rewards, Y = can earn but no live rate" className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Yield <SortIcon active={sortKey === 'yield'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button onClick={() => handleSort('quantity')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Holdings <SortIcon active={sortKey === 'quantity'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button onClick={() => handleSort('loan')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Loan <SortIcon active={sortKey === 'loan'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <button onClick={() => handleSort('net')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                      Net <SortIcon active={sortKey === 'net'} />
                    </button>
                  </th>
                  <th className="text-right text-xs font-semibold text-th-faint uppercase tracking-wider py-3 px-2">
                    <div className="inline-flex items-center gap-2">
                      <button onClick={() => handleSort('pnlPercent')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                        % <SortIcon active={sortKey === 'pnlPercent'} />
                      </button>
                      <button onClick={() => handleSort('pnl')} className="inline-flex items-center gap-1 hover:text-th-heading transition-colors">
                        P&L <SortIcon active={sortKey === 'pnl'} />
                      </button>
                    </div>
                  </th>
                  <th className="py-3 px-2 w-10"></th>
                </tr>
              </thead>
              <tbody>
                {sortedHoldings.map(holding => {
                  const cost = holding.cost;
                  const pnl = holding.pnl;
                  const pnlPercent = holding.pnlPercent;
                  const color = CRYPTO_COLORS[holding.symbol] || '#868e96';
                  const stakingYield = stakingYields[holding.symbol.toUpperCase()];

                  return (
                    <tr key={holding.id} className={`border-b border-[var(--border-color)] transition-colors group ${holding.targetReached ? 'bg-green-500/25 hover:bg-green-500/30' : 'hover:bg-[var(--bg-inset)]'}`}>
                      <td className="py-4 px-2">
                        <div className="flex items-center gap-3">
                          {holding.costBasisVerified ? (
                            <button
                              onClick={() => toast(holding.costBasisNote || 'Cost basis verified on-chain')}
                              title={holding.costBasisNote || 'Cost basis verified on-chain'}
                              aria-label={`${holding.symbol} cost basis verified on-chain. Show details`}
                              className="shrink-0 -mr-2"
                            >
                              <BadgeCheck className="w-5 h-5 fill-blue-500 text-white" />
                            </button>
                          ) : (
                            <span className="w-5 shrink-0 -mr-2" aria-hidden="true" />
                          )}
                          <button
                            onClick={() => updateCryptoHolding(holding.id, { isFavorite: !holding.isFavorite }).catch(() => toast('Could not save favorite. Please try again.'))}
                            title={holding.isFavorite ? 'Remove from favorites' : 'Add to favorites'}
                            aria-label={`${holding.isFavorite ? 'Remove' : 'Add'} ${holding.symbol} ${holding.isFavorite ? 'from' : 'to'} favorites`}
                            aria-pressed={!!holding.isFavorite}
                            className="p-1 shrink-0 text-th-faint hover:text-yellow-400 transition-colors"
                          >
                            <Star className={`w-4 h-4 ${holding.isFavorite ? 'fill-yellow-400 text-yellow-400' : ''}`} />
                          </button>
                          <div className="w-10 h-10 rounded-xl flex items-center justify-center text-lg font-bold text-white" style={{ backgroundColor: color }}>
                            {CRYPTO_ICONS[holding.symbol] || holding.symbol[0]}
                          </div>
                          <div>
                            <p className="font-semibold text-sm text-th-heading">{holding.name}</p>
                            <p className="text-xs text-th-faint">{holding.symbol}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-2 text-right">
                        <p className="text-sm font-semibold text-th-heading">{formatPrice(holding.currentPrice)}</p>
                        {holding.avgBuyPrice > 0 && <p className="text-xs text-th-faint">Avg: {formatPrice(holding.avgBuyPrice)}</p>}
                      </td>
                      <td className="py-4 px-2 text-right">
                        <TargetPriceInput
                          symbol={holding.symbol}
                          value={holding.targetPrice ?? null}
                          onSave={targetPrice => updateCryptoHolding(holding.id, { targetPrice })}
                        />
                        {!!holding.targetPrice && (
                          <p className="text-xs text-th-faint mt-1 whitespace-nowrap" title={`Net ${holding.symbol} value at your target price`}>
                            Value: {formatCurrency(holding.targetValue)}
                          </p>
                        )}
                        {holding.targetReached && <p className="text-xs font-semibold text-[var(--text-positive)] mt-1">Target hit</p>}
                      </td>
                      <td className="py-4 px-2 text-right hidden sm:table-cell">
                        <div className={`inline-flex items-center gap-1 tag ${holding.priceChange24h >= 0 ? 'tag-success' : 'tag-danger'}`}>
                          {holding.priceChange24h >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
                          {Math.abs(holding.priceChange24h).toFixed(2)}%
                        </div>
                      </td>
                      <td className="py-4 px-2 text-right whitespace-nowrap">
                        {stakingYield ? (
                          <button
                            onClick={() => toast(`${holding.symbol}: ${stakingYield.note}`)}
                            title={stakingYield.note}
                            className={`text-sm font-medium ${stakingYield.status === 'no' ? 'text-th-faint' : 'text-[var(--text-positive)]'}`}
                          >
                            {stakingYield.apy !== null ? `${stakingYield.apy.toFixed(1)}%` : stakingYield.status === 'unrated' ? 'Y' : 'N'}
                          </button>
                        ) : (
                          <span className="text-sm text-th-faint">-</span>
                        )}
                      </td>
                      <td className="py-4 px-2 text-right whitespace-nowrap">
                        <p className="text-sm font-medium text-th-heading">{formatQuantity(holding.quantity)} {holding.symbol}</p>
                        <p className="text-xs text-th-faint">{formatCurrency(holding.value)}</p>
                      </td>
                      <td className="py-4 px-2 text-right whitespace-nowrap">
                        {holding.loanQuantity > 0 ? (
                          <>
                            <p className="text-sm font-medium text-[var(--text-negative)]">-{formatQuantity(holding.loanQuantity)} {holding.symbol}</p>
                            <p className="text-xs text-th-faint">-{formatCurrency(holding.loanValue)}</p>
                          </>
                        ) : (
                          <span className="text-sm text-th-faint">-</span>
                        )}
                      </td>
                      <td className="py-4 px-2 text-right whitespace-nowrap">
                        <p className={`text-sm font-bold ${holding.net < 0 ? 'text-[var(--text-negative)]' : 'text-th-heading'}`}>{formatCurrency(holding.net)}</p>
                        <p className="text-xs text-th-faint">{formatQuantity(holding.netQuantity)} {holding.symbol}</p>
                      </td>
                      <td className="py-4 px-2 text-right">
                        <p className={`text-sm font-bold ${pnl >= 0 ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]'}`}>
                          {pnl >= 0 ? '+' : ''}{formatCurrency(pnl)}
                        </p>
                        <p className={`text-xs ${pnl >= 0 ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]'}`}>
                          {formatPercent(pnlPercent)}
                        </p>
                        {cost > 0 && <p className="text-xs text-th-faint">Cost: {formatCurrency(cost)}</p>}
                      </td>
                      <td className="py-4 px-2">
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all">
                          <button
                            onClick={() => setEditingHolding(holding)}
                            className="p-1.5 rounded-lg text-th-faint hover:text-primary-500 hover:bg-primary-500/10"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            title={holding.loanQuantity > 0 ? `Delete ${holding.symbol} holding and loan` : `Delete ${holding.symbol}`}
                            onClick={() => { deleteCryptoHolding(holding.id); toast(`${holding.symbol} removed`); }}
                            className="p-1.5 rounded-lg text-th-faint hover:text-danger-400 hover:bg-danger-500/10"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              {cryptoHoldings.length > 0 && (
                <tfoot>
                  <tr className="border-t-2 border-[var(--border-strong)]">
                    <td colSpan={2} className="py-3 px-2 text-sm font-bold text-th-heading">Total</td>
                    <td className="py-3 px-2 text-right text-sm font-bold text-th-heading" title="Net value if every coin with a target reaches it">{formatCurrency(totalAtTarget)}</td>
                    <td className="hidden sm:table-cell"></td>
                    <td></td>
                    <td className="py-3 px-2 text-right text-sm font-bold text-th-heading">{formatCurrency(totalValue)}</td>
                    <td className={`py-3 px-2 text-right text-sm font-bold ${totalLoan > 0 ? 'text-[var(--text-negative)]' : 'text-th-faint'}`}>{totalLoan > 0 ? `-${formatCurrency(totalLoan)}` : '-'}</td>
                    <td className="py-3 px-2 text-right text-sm font-bold text-th-heading">{formatCurrency(totalNet)}</td>
                    <td className={`py-3 px-2 text-right text-sm font-bold ${totalPnL >= 0 ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]'}`}>
                      {totalPnL >= 0 ? '+' : ''}{formatCurrency(totalPnL)}
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              )}
            </table>
            {cryptoHoldings.length === 0 && (
              <div className="text-center py-12 text-th-faint">
                <p className="text-lg mb-2">No crypto holdings yet</p>
                <button onClick={() => setShowAddModal(true)} className="text-sm text-[var(--text-accent)] hover:underline">Add your first position</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Stats */}
      {cryptoHoldings.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="stat-card border-l-4 border-warning-500/50">
            <p className="stat-label">Bitcoin Dominance</p>
            <p className="text-lg font-bold text-th-heading num">{btcDominance.toFixed(1)}%</p>
          </div>
          <div className="stat-card border-l-4 border-success-500/50">
            <p className="stat-label">Total Cost Basis</p>
            <p className="text-lg font-bold text-th-heading num">{formatCurrency(totalCost)}</p>
          </div>
          <div className="stat-card border-l-4 border-grape-500/50">
            <p className="stat-label">Best Performer</p>
            <p className="text-lg font-bold text-[var(--text-positive)] num">{bestPerformer?.symbol} {formatPercent(bestPerformer?.pnlPercent || 0)}</p>
          </div>
          <div className="stat-card border-l-4 border-danger-500/50">
            <p className="stat-label">Worst Performer</p>
            <p className="text-lg font-bold text-[var(--text-negative)] num">{worstPerformer?.symbol} {formatPercent(worstPerformer?.pnlPercent || 0)}</p>
          </div>
        </div>
      )}

      {showLoanModal && <AddCryptoLoanModal onClose={() => setShowLoanModal(false)} />}
      {showAddModal && <AddCryptoModal onClose={() => setShowAddModal(false)} />}
      {editingHolding && <EditCryptoModal holding={editingHolding} onClose={() => setEditingHolding(null)} />}
    </div>
  );
}
