'use client';

import React, { createContext, useContext, useState, useMemo, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { Account, Transaction, CryptoHolding, StockHolding, NetWorthSnapshot, MonthlyData, AccountSnapshot, AnnualBudget, Category, MonthRange } from './types';
import { ACCOUNT_TYPES, DEBT_TYPES, LIQUID_ACCOUNT_TYPES } from './utils';
import { useAuth } from './auth-context';
import { createClient } from './supabase';

type CategoryBreakdownItem = {
  category: string;
  name: string;
  amount: number;
  percentage: number;
  color: string;
  icon: string;
};

interface AppState {
  // Loading
  loading: boolean;

  // Data
  accounts: Account[];
  transactions: Transaction[];
  cryptoHoldings: CryptoHolding[];
  stockHoldings: StockHolding[];
  netWorthHistory: NetWorthSnapshot[];

  // Account actions
  addAccount: (account: Omit<Account, 'id' | 'createdAt'>) => Promise<void>;
  updateAccount: (id: string, updates: Partial<Account>) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;

  // Household members (accounts can be owned by a person; no owner = joint)
  householdMembers: string[];
  addHouseholdMember: (name: string) => Promise<boolean>;
  renameHouseholdMember: (oldName: string, newName: string) => Promise<boolean>;
  removeHouseholdMember: (name: string) => Promise<boolean>;

  // Transaction actions
  addTransaction: (transaction: Omit<Transaction, 'id' | 'createdAt'>) => Promise<void>;
  updateTransaction: (id: string, updates: Partial<Omit<Transaction, 'id' | 'createdAt'>>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;

  // Categories
  defaultCategories: Category[];
  userCategories: Category[];
  hiddenCategoryIds: string[];
  expenseCategories: Category[];
  incomeCategories: Category[];
  addCategory: (cat: { name: string; icon: string; color: string; type: 'income' | 'expense' }) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  restoreCategory: (id: string) => Promise<void>;

  // Crypto actions
  addCryptoHolding: (holding: Omit<CryptoHolding, 'id'>) => Promise<void>;
  updateCryptoHolding: (id: string, updates: Partial<CryptoHolding>) => Promise<void>;
  deleteCryptoHolding: (id: string) => Promise<void>;

  // Stock actions
  addStockHolding: (holding: Omit<StockHolding, 'id'>) => Promise<void>;
  updateStockHolding: (id: string, updates: Partial<StockHolding>) => Promise<void>;
  deleteStockHolding: (id: string) => Promise<void>;
  getStocksByAccount: (accountId: string) => StockHolding[];

  // Price refresh
  refreshCryptoPrices: () => Promise<void>;
  refreshStockPrices: () => Promise<void>;
  pricesLoading: boolean;

  // Computed from accounts + crypto
  totalAssets: number;
  totalDebts: number;
  netWorth: number;
  totalCryptoValue: number;
  totalLiquidAssets: number;
  liquidNetWorth: number;

  // Month-specific helpers
  selectedMonth: string;
  setSelectedMonth: (month: string) => void;
  availableMonths: string[];

  monthIncome: number;
  monthExpenses: number;
  monthSavings: number;
  monthSavingsRate: number;

  prevMonthIncome: number;
  prevMonthExpenses: number;
  prevMonthSavings: number;
  prevMonthSavingsRate: number;

  incomeChange: number;
  expenseChange: number;
  savingsChange: number;

  monthlyData: MonthlyData[];
  getCategoryBreakdown: (type: 'income' | 'expense', period?: string | MonthRange) => CategoryBreakdownItem[];
  getCategoryInfo: (id: string) => { name: string; color: string; icon: string };
  getMonthTotals: (month: string) => { income: number; expenses: number; savings: number; savingsRate: number };

  totalDividends: number;
  monthlyAvgDividend: number;
  dividendMonths: number;

  // Live projected dividend income from stock holdings (dividend yield API)
  dividendYields: Record<string, { annualDividendPerShare: number; yieldPercent: number }>;
  refreshDividendYields: () => Promise<void>;
  projectedAnnualDividendIncome: number;
  projectedMonthlyDividendIncome: number;
  projectedDailyDividendIncome: number;
  projectedHourlyDividendIncome: number;
  dividendByHolding: { ticker: string; name: string; shares: number; annualDividendPerShare: number; yieldPercent: number; annualIncome: number }[];

  getCategoryHistory: (category: string) => { month: string; label: string; amount: number }[];

  // Account snapshots (month-over-month balances)
  accountSnapshots: AccountSnapshot[];
  upsertAccountSnapshot: (accountId: string, month: string, balance: number) => Promise<void>;
  getAccountBalanceForMonth: (accountId: string, month: string) => number | null;
  snapshotMonths: string[];

  // Crypto portfolio value per month (crypto isn't an account, so it has its own history)
  cryptoSnapshots: CryptoSnapshot[];
  upsertCryptoSnapshot: (month: string, value: number, source?: CryptoSnapshot['source']) => Promise<void>;

  // Years typed in by hand (monthly average per category), for years with no transactions
  annualBudgets: AnnualBudget[];
  saveAnnualBudget: (year: number, monthly: Record<string, number>) => Promise<boolean>;
  deleteAnnualBudget: (year: number) => Promise<boolean>;
}

export type CryptoSnapshot = { month: string; value: number; source: 'manual' | 'auto' | 'estimated'; note?: string };

const AppContext = createContext<AppState | null>(null);

const ACCOUNT_AND_DEBT_TYPES = [...ACCOUNT_TYPES, ...DEBT_TYPES];

function getMonthLabel(yyyymm: string): string {
  const [y, m] = yyyymm.split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[parseInt(m, 10) - 1]} ${y}`;
}

function getPrevMonth(yyyymm: string): string {
  const [y, m] = yyyymm.split('-').map(Number);
  if (m === 1) return `${y - 1}-12`;
  return `${y}-${String(m - 1).padStart(2, '0')}`;
}

function getCurrentMonth(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

// Supabase returns at most 1,000 rows per request, and drops the rest silently.
const PAGE_SIZE = 1000;
async function fetchAllTransactions(supabase: ReturnType<typeof createClient>, userId: string) {
  const rows: any[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase.from('transactions').select('*').eq('user_id', userId)
      .order('date', { ascending: false }).order('id').range(from, from + PAGE_SIZE - 1);
    if (error) console.error('Loading transactions failed', error);
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

// Map DB row to app types
function mapAccount(row: any): Account {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    balance: Number(row.balance),
    institution: row.institution || undefined,
    color: row.color || '#14b8a6',
    icon: row.icon || '💰',
    isDebt: row.is_debt,
    interestRate: row.interest_rate ? Number(row.interest_rate) : undefined,
    owner: row.owner || undefined,
    createdAt: row.created_at,
  };
}

function mapTransaction(row: any): Transaction {
  return {
    id: row.id,
    date: row.date,
    description: row.description,
    amount: Number(row.amount),
    type: row.type,
    category: row.category,
    accountId: row.account_id || undefined,
    notes: row.notes || undefined,
    createdAt: row.created_at,
  };
}

function mapCrypto(row: any): CryptoHolding {
  return {
    id: row.id,
    symbol: (row.symbol || '').toUpperCase(),
    name: row.name,
    quantity: Number(row.quantity),
    avgBuyPrice: Number(row.avg_buy_price),
    currentPrice: Number(row.current_price) || 0,
    priceChange24h: Number(row.price_change_24h) || 0,
    coingeckoId: row.coingecko_id || undefined,
    isFavorite: !!row.is_favorite,
    costBasisVerified: !!row.cost_basis_verified,
    costBasisNote: row.cost_basis_note || null,
    targetPrice: row.target_price == null ? null : Number(row.target_price),
    loanQuantity: Number(row.loan_quantity) || 0,
  };
}

function mapStock(row: any): StockHolding {
  return {
    id: row.id,
    accountId: row.account_id,
    ticker: (row.ticker || '').toUpperCase(),
    name: row.name,
    shares: Number(row.shares),
    avgCostBasis: Number(row.avg_cost_basis),
    currentPrice: Number(row.current_price) || 0,
    priceChange24h: Number(row.price_change_24h) || 0,
  };
}

function mapSnapshot(row: any): NetWorthSnapshot {
  return {
    date: row.date,
    totalAssets: Number(row.total_assets),
    totalDebts: Number(row.total_debts),
    netWorth: Number(row.net_worth),
  };
}

function mapCategory(row: any): Category {
  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    type: row.type,
    sortOrder: Number(row.sort_order ?? 0),
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const supabase = createClient();

  const [loading, setLoading] = useState(true);
  const [pricesLoading, setPricesLoading] = useState(false);
  const [pricesReady, setPricesReady] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [cryptoHoldings, setCryptoHoldings] = useState<CryptoHolding[]>([]);
  const [stockHoldings, setStockHoldings] = useState<StockHolding[]>([]);
  const [netWorthHistory, setNetWorthHistory] = useState<NetWorthSnapshot[]>([]);
  const [accountSnapshots, setAccountSnapshots] = useState<AccountSnapshot[]>([]);
  const [cryptoSnapshots, setCryptoSnapshots] = useState<CryptoSnapshot[]>([]);
  const [annualBudgets, setAnnualBudgets] = useState<AnnualBudget[]>([]);
  const [defaultCategories, setDefaultCategories] = useState<Category[]>([]);
  const [userCategories, setUserCategories] = useState<Category[]>([]);
  const [hiddenCategoryIds, setHiddenCategoryIds] = useState<string[]>([]);
  const [householdMembers, setHouseholdMembers] = useState<string[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(getCurrentMonth());
  const [dividendYields, setDividendYields] = useState<Record<string, { annualDividendPerShare: number; yieldPercent: number }>>({});

  // === Fetch all data when user changes ===
  useEffect(() => {
    if (!user) {
      setAccounts([]);
      setTransactions([]);
      setCryptoHoldings([]);
      setStockHoldings([]);
      setNetWorthHistory([]);
      setAccountSnapshots([]);
      setCryptoSnapshots([]);
      setAnnualBudgets([]);
      setDefaultCategories([]);
      setUserCategories([]);
      setHiddenCategoryIds([]);
      setHouseholdMembers([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    async function fetchAll() {
      setLoading(true);
      const [accRes, txnRows, cryptoRes, stockRes, snapRes, accSnapRes, defCatRes, userCatRes, profileRes, cryptoSnapRes, annualRes] = await Promise.all([
        supabase.from('accounts').select('*').eq('user_id', user!.id).order('created_at', { ascending: false }),
        fetchAllTransactions(supabase, user!.id),
        supabase.from('crypto_holdings').select('*').eq('user_id', user!.id),
        supabase.from('stock_holdings').select('*').eq('user_id', user!.id),
        supabase.from('net_worth_snapshots').select('*').eq('user_id', user!.id).order('date', { ascending: true }),
        supabase.from('account_snapshots').select('*').eq('user_id', user!.id).order('month', { ascending: true }),
        supabase.from('default_categories').select('*').order('sort_order', { ascending: true }),
        supabase.from('user_categories').select('*').eq('user_id', user!.id).order('sort_order', { ascending: true }),
        supabase.from('profiles').select('hidden_category_ids, household_members').eq('id', user!.id).single(),
        supabase.from('crypto_snapshots').select('month, value, source, note').eq('user_id', user!.id).order('month', { ascending: true }),
        supabase.from('annual_budgets').select('year, category, monthly').eq('user_id', user!.id),
      ]);

      if (cancelled) return;

      setAccounts((accRes.data || []).map(mapAccount));
      setTransactions(txnRows.map(mapTransaction));
      setCryptoHoldings((cryptoRes.data || []).map(mapCrypto));
      setStockHoldings((stockRes.data || []).map(mapStock));
      setNetWorthHistory((snapRes.data || []).map(mapSnapshot));
      setAccountSnapshots((accSnapRes.data || []).map((r: any) => ({
        id: r.id, accountId: r.account_id, month: r.month, balance: Number(r.balance),
      })));
      setCryptoSnapshots((cryptoSnapRes.data || []).map((r: any) => ({ month: r.month, value: Number(r.value), source: r.source || 'manual', note: r.note || undefined })));
      setAnnualBudgets((annualRes.data || []).map((r: any) => ({ year: r.year, category: r.category, monthly: Number(r.monthly) })));
      setDefaultCategories((defCatRes.data || []).map(mapCategory));
      setUserCategories((userCatRes.data || []).map(mapCategory));
      setHiddenCategoryIds(profileRes.data?.hidden_category_ids || []);
      // Members list = saved list + any owner already on an account (keeps them in sync)
      const savedMembers: string[] = profileRes.data?.household_members || [];
      const ownersOnAccounts = (accRes.data || []).map((r: any) => r.owner).filter(Boolean) as string[];
      setHouseholdMembers(Array.from(new Set([...savedMembers, ...ownersOnAccounts])));

      setLoading(false);
    }

    fetchAll();
    return () => { cancelled = true; };
  }, [user, supabase]);

  // Auto-refresh prices on initial load (once per session)
  const [pricesRefreshed, setPricesRefreshed] = useState(false);
  useEffect(() => {
    if (loading || pricesRefreshed) return;
    if (stockHoldings.length === 0 && cryptoHoldings.length === 0) {
      setPricesReady(true);
      return;
    }
    setPricesRefreshed(true);

    async function autoRefresh() {
      setPricesLoading(true);
      try {
        const promises: Promise<void>[] = [];
        if (stockHoldings.length > 0) {
          const tickers = Array.from(new Set(stockHoldings.map(h => h.ticker)));
          promises.push(
            fetch(`/api/prices?type=stock&symbols=${tickers.join(',')}`)
              .then(r => r.json())
              .then(({ prices }) => {
                if (prices) {
                  for (const holding of stockHoldings) {
                    const p = prices[holding.ticker];
                    if (p) {
                      supabase.from('stock_holdings').update({
                        current_price: p.price,
                        price_change_24h: p.change24h,
                        updated_at: new Date().toISOString(),
                      }).eq('id', holding.id).then(() => {});
                    }
                  }
                  setStockHoldings(prev => prev.map(h => {
                    const p = prices[h.ticker];
                    return p ? { ...h, currentPrice: p.price, priceChange24h: p.change24h } : h;
                  }));
                }
              })
          );
          promises.push(
            fetch(`/api/dividends?symbols=${tickers.join(',')}`)
              .then(r => r.json())
              .then(({ dividends }) => {
                if (dividends) setDividendYields(prev => ({ ...prev, ...dividends }));
              })
              .catch(err => console.error('Failed to fetch dividend yields:', err))
          );
        }
        if (cryptoHoldings.length > 0) {
          const symbols = cryptoHoldings.map(h => h.symbol);
          promises.push(
            fetch(`/api/prices?type=crypto&symbols=${symbols.join(',')}`)
              .then(r => r.json())
              .then(({ prices }) => {
                if (prices) {
                  for (const holding of cryptoHoldings) {
                    const p = prices[holding.symbol];
                    if (p) {
                      supabase.from('crypto_holdings').update({
                        current_price: p.price,
                        price_change_24h: p.change24h,
                        updated_at: new Date().toISOString(),
                      }).eq('id', holding.id).then(() => {});
                    }
                  }
                  setCryptoHoldings(prev => prev.map(h => {
                    const p = prices[h.symbol];
                    return p ? { ...h, currentPrice: p.price, priceChange24h: p.change24h } : h;
                  }));
                }
              })
          );
        }
        await Promise.all(promises);
      } catch (err) {
        console.error('Auto-refresh prices failed:', err);
      }
      setPricesLoading(false);
      setPricesReady(true);
    }
    autoRefresh();
  }, [loading, stockHoldings.length, cryptoHoldings.length, pricesRefreshed]);

  // === Account Actions ===
  const addAccount = useCallback(async (account: Omit<Account, 'id' | 'createdAt'>) => {
    if (!user) return;
    const { data, error } = await supabase.from('accounts').insert({
      user_id: user.id,
      name: account.name,
      type: account.type,
      balance: account.balance,
      institution: account.institution || null,
      color: account.color,
      icon: account.icon,
      is_debt: account.isDebt,
      interest_rate: account.interestRate || null,
      owner: account.owner || null,
    }).select().single();
    if (!error && data) setAccounts(prev => [mapAccount(data), ...prev]);
  }, [user, supabase]);

  const updateAccount = useCallback(async (id: string, updates: Partial<Account>) => {
    const dbUpdates: any = {};
    if (updates.name !== undefined) dbUpdates.name = updates.name;
    if (updates.balance !== undefined) dbUpdates.balance = updates.balance;
    if (updates.type !== undefined) dbUpdates.type = updates.type;
    if (updates.institution !== undefined) dbUpdates.institution = updates.institution;
    if (updates.color !== undefined) dbUpdates.color = updates.color;
    if (updates.icon !== undefined) dbUpdates.icon = updates.icon;
    if (updates.isDebt !== undefined) dbUpdates.is_debt = updates.isDebt;
    if (updates.interestRate !== undefined) dbUpdates.interest_rate = updates.interestRate;
    if ('owner' in updates) dbUpdates.owner = updates.owner || null;
    dbUpdates.updated_at = new Date().toISOString();

    const { error } = await supabase.from('accounts').update(dbUpdates).eq('id', id);
    if (!error) setAccounts(prev => prev.map(a => a.id === id ? { ...a, ...updates } : a));
  }, [supabase]);

  const deleteAccount = useCallback(async (id: string) => {
    const { error } = await supabase.from('accounts').delete().eq('id', id);
    if (!error) {
      setAccounts(prev => prev.filter(a => a.id !== id));
      setStockHoldings(prev => prev.filter(s => s.accountId !== id));
    }
  }, [supabase]);

  // === Household Members ===
  const saveMembers = useCallback(async (next: string[]) => {
    if (!user) return false;
    const { error } = await supabase.from('profiles').update({ household_members: next }).eq('id', user.id);
    if (error) return false;
    setHouseholdMembers(next);
    return true;
  }, [user, supabase]);

  const addHouseholdMember = useCallback(async (name: string) => {
    const clean = name.trim();
    if (!clean || householdMembers.some(m => m.toLowerCase() === clean.toLowerCase())) return false;
    return saveMembers([...householdMembers, clean]);
  }, [householdMembers, saveMembers]);

  const renameHouseholdMember = useCallback(async (oldName: string, newName: string) => {
    if (!user) return false;
    const clean = newName.trim();
    if (!clean || clean === oldName) return false;
    if (householdMembers.some(m => m !== oldName && m.toLowerCase() === clean.toLowerCase())) return false;
    const { error } = await supabase.from('accounts').update({ owner: clean }).eq('user_id', user.id).eq('owner', oldName);
    if (error) return false;
    setAccounts(prev => prev.map(a => a.owner === oldName ? { ...a, owner: clean } : a));
    return saveMembers(householdMembers.map(m => m === oldName ? clean : m));
  }, [user, supabase, householdMembers, saveMembers]);

  const removeHouseholdMember = useCallback(async (name: string) => {
    if (!user) return false;
    // Their accounts are kept and move to Joint
    const { error } = await supabase.from('accounts').update({ owner: null }).eq('user_id', user.id).eq('owner', name);
    if (error) return false;
    setAccounts(prev => prev.map(a => a.owner === name ? { ...a, owner: undefined } : a));
    return saveMembers(householdMembers.filter(m => m !== name));
  }, [user, supabase, householdMembers, saveMembers]);

  // === Transaction Actions ===
  const addTransaction = useCallback(async (transaction: Omit<Transaction, 'id' | 'createdAt'>) => {
    if (!user) return;
    const { data, error } = await supabase.from('transactions').insert({
      user_id: user.id,
      date: transaction.date,
      description: transaction.description,
      amount: transaction.amount,
      type: transaction.type,
      category: transaction.category,
      account_id: transaction.accountId || null,
      notes: transaction.notes || null,
    }).select().single();
    if (!error && data) setTransactions(prev => [mapTransaction(data), ...prev]);
  }, [user, supabase]);

  const updateTransaction = useCallback(async (id: string, updates: Partial<Omit<Transaction, 'id' | 'createdAt'>>) => {
    const dbUpdates: any = {};
    if (updates.date !== undefined) dbUpdates.date = updates.date;
    if (updates.description !== undefined) dbUpdates.description = updates.description;
    if (updates.amount !== undefined) dbUpdates.amount = updates.amount;
    if (updates.type !== undefined) dbUpdates.type = updates.type;
    if (updates.category !== undefined) dbUpdates.category = updates.category;
    if (updates.accountId !== undefined) dbUpdates.account_id = updates.accountId;
    if (updates.notes !== undefined) dbUpdates.notes = updates.notes;

    const { error } = await supabase.from('transactions').update(dbUpdates).eq('id', id);
    if (error) throw error;
    setTransactions(prev => prev.map(t => t.id === id ? { ...t, ...updates } : t));
  }, [supabase]);

  const deleteTransaction = useCallback(async (id: string) => {
    const { error } = await supabase.from('transactions').delete().eq('id', id);
    if (!error) setTransactions(prev => prev.filter(t => t.id !== id));
  }, [supabase]);

  // === Category Actions ===
  const addCategory = useCallback(async (cat: { name: string; icon: string; color: string; type: 'income' | 'expense' }) => {
    if (!user) return;
    const baseId = cat.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'custom';
    let id = baseId;
    const taken = new Set([...defaultCategories.map(c => c.id), ...userCategories.map(c => c.id)]);
    let n = 2;
    while (taken.has(id)) { id = `${baseId}_${n++}`; }
    const nextSort = userCategories.filter(c => c.type === cat.type).reduce((m, c) => Math.max(m, c.sortOrder), 100) + 1;
    const { data, error } = await supabase.from('user_categories').insert({
      user_id: user.id,
      id,
      name: cat.name.trim(),
      icon: cat.icon,
      color: cat.color,
      type: cat.type,
      sort_order: nextSort,
    }).select().single();
    if (!error && data) setUserCategories(prev => [...prev, mapCategory(data)]);
  }, [user, supabase, defaultCategories, userCategories]);

  const deleteCategory = useCallback(async (id: string) => {
    if (!user) return;
    const isDefault = defaultCategories.some(c => c.id === id);
    if (isDefault) {
      if (hiddenCategoryIds.includes(id)) return;
      const next = [...hiddenCategoryIds, id];
      const { error } = await supabase.from('profiles').update({ hidden_category_ids: next }).eq('id', user.id);
      if (!error) setHiddenCategoryIds(next);
    } else {
      const { error } = await supabase.from('user_categories').delete().eq('user_id', user.id).eq('id', id);
      if (!error) setUserCategories(prev => prev.filter(c => c.id !== id));
    }
  }, [user, supabase, defaultCategories, hiddenCategoryIds]);

  const restoreCategory = useCallback(async (id: string) => {
    if (!user) return;
    if (!hiddenCategoryIds.includes(id)) return;
    const next = hiddenCategoryIds.filter(h => h !== id);
    const { error } = await supabase.from('profiles').update({ hidden_category_ids: next }).eq('id', user.id);
    if (!error) setHiddenCategoryIds(next);
  }, [user, supabase, hiddenCategoryIds]);

  // How often each category was used in the last 6 months — most-used categories sort first
  const categoryUsage = useMemo(() => {
    const cutoff = new Date();
    cutoff.setMonth(cutoff.getMonth() - 6);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const counts: Record<string, number> = {};
    for (const t of transactions) {
      if (t.category && t.date && t.date.slice(0, 10) >= cutoffStr) {
        counts[t.category] = (counts[t.category] || 0) + 1;
      }
    }
    return counts;
  }, [transactions]);

  const byUsage = useCallback(
    (a: Category, b: Category) =>
      (categoryUsage[b.id] || 0) - (categoryUsage[a.id] || 0) || a.sortOrder - b.sortOrder,
    [categoryUsage],
  );

  const expenseCategories = useMemo(() => {
    const hidden = new Set(hiddenCategoryIds);
    const visibleDefaults = defaultCategories.filter(c => c.type === 'expense' && !hidden.has(c.id));
    const additions = userCategories.filter(c => c.type === 'expense');
    return [...visibleDefaults, ...additions].sort(byUsage);
  }, [defaultCategories, userCategories, hiddenCategoryIds, byUsage]);

  const incomeCategories = useMemo(() => {
    const hidden = new Set(hiddenCategoryIds);
    const visibleDefaults = defaultCategories.filter(c => c.type === 'income' && !hidden.has(c.id));
    const additions = userCategories.filter(c => c.type === 'income');
    return [...visibleDefaults, ...additions].sort(byUsage);
  }, [defaultCategories, userCategories, hiddenCategoryIds, byUsage]);

  // Full lookup (includes hidden defaults) for rendering historical transactions
  const allCategoriesLookup = useMemo(() => {
    const map: Record<string, Category> = {};
    for (const c of defaultCategories) map[c.id] = c;
    for (const c of userCategories) map[c.id] = c;
    return map;
  }, [defaultCategories, userCategories]);

  // === Crypto Actions ===
  const addCryptoHolding = useCallback(async (holding: Omit<CryptoHolding, 'id'>) => {
    if (!user) return;
    const { data, error } = await supabase.from('crypto_holdings').insert({
      user_id: user.id,
      symbol: holding.symbol,
      name: holding.name || holding.symbol,
      quantity: holding.quantity,
      avg_buy_price: holding.avgBuyPrice || 0,
      current_price: holding.currentPrice || 0,
      price_change_24h: holding.priceChange24h || 0,
      loan_quantity: holding.loanQuantity || 0,
    }).select().single();
    if (error) throw error;
    if (data) setCryptoHoldings(prev => [...prev, mapCrypto(data)]);
  }, [user, supabase]);

  const updateCryptoHolding = useCallback(async (id: string, updates: Partial<CryptoHolding>) => {
    const dbUpdates: any = {};
    if (updates.quantity !== undefined) dbUpdates.quantity = updates.quantity;
    if (updates.avgBuyPrice !== undefined) dbUpdates.avg_buy_price = updates.avgBuyPrice;
    if (updates.currentPrice !== undefined) dbUpdates.current_price = updates.currentPrice;
    if (updates.priceChange24h !== undefined) dbUpdates.price_change_24h = updates.priceChange24h;
    dbUpdates.updated_at = new Date().toISOString();

    if (updates.loanQuantity !== undefined) dbUpdates.loan_quantity = updates.loanQuantity;
    if (updates.isFavorite !== undefined) dbUpdates.is_favorite = updates.isFavorite;
    if (updates.costBasisVerified !== undefined) dbUpdates.cost_basis_verified = updates.costBasisVerified;
    if (updates.costBasisNote !== undefined) dbUpdates.cost_basis_note = updates.costBasisNote;
    if (updates.targetPrice !== undefined) dbUpdates.target_price = updates.targetPrice;
    const { error } = await supabase.from('crypto_holdings').update(dbUpdates).eq('id', id);
    if (error) throw error;
    setCryptoHoldings(prev => prev.map(h => h.id === id ? { ...h, ...updates } : h));
  }, [supabase]);

  const deleteCryptoHolding = useCallback(async (id: string) => {
    const { error } = await supabase.from('crypto_holdings').delete().eq('id', id);
    if (!error) setCryptoHoldings(prev => prev.filter(h => h.id !== id));
  }, [supabase]);

  // === Stock Actions ===
  const addStockHolding = useCallback(async (holding: Omit<StockHolding, 'id'>) => {
    if (!user) return;
    const { data, error } = await supabase.from('stock_holdings').insert({
      user_id: user.id,
      account_id: holding.accountId,
      ticker: holding.ticker,
      name: holding.name,
      shares: holding.shares,
      avg_cost_basis: holding.avgCostBasis,
      current_price: holding.currentPrice || 0,
      price_change_24h: holding.priceChange24h || 0,
    }).select().single();
    if (!error && data) setStockHoldings(prev => [...prev, mapStock(data)]);
  }, [user, supabase]);

  const updateStockHolding = useCallback(async (id: string, updates: Partial<StockHolding>) => {
    const dbUpdates: any = {};
    if (updates.shares !== undefined) dbUpdates.shares = updates.shares;
    if (updates.avgCostBasis !== undefined) dbUpdates.avg_cost_basis = updates.avgCostBasis;
    if (updates.currentPrice !== undefined) dbUpdates.current_price = updates.currentPrice;
    if (updates.priceChange24h !== undefined) dbUpdates.price_change_24h = updates.priceChange24h;
    dbUpdates.updated_at = new Date().toISOString();

    const { error } = await supabase.from('stock_holdings').update(dbUpdates).eq('id', id);
    if (!error) setStockHoldings(prev => prev.map(h => h.id === id ? { ...h, ...updates } : h));
  }, [supabase]);

  const deleteStockHolding = useCallback(async (id: string) => {
    const { error } = await supabase.from('stock_holdings').delete().eq('id', id);
    if (!error) setStockHoldings(prev => prev.filter(h => h.id !== id));
  }, [supabase]);

  const getStocksByAccount = useCallback((accountId: string) => {
    return stockHoldings.filter(s => s.accountId === accountId);
  }, [stockHoldings]);

  // === Account Snapshots ===
  const upsertAccountSnapshot = useCallback(async (accountId: string, month: string, balance: number) => {
    if (!user) return;
    const { data, error } = await supabase.from('account_snapshots').upsert({
      user_id: user.id,
      account_id: accountId,
      month,
      balance,
    }, { onConflict: 'account_id,month' }).select().single();
    if (!error && data) {
      setAccountSnapshots(prev => {
        const filtered = prev.filter(s => !(s.accountId === accountId && s.month === month));
        return [...filtered, { id: data.id, accountId: data.account_id, month: data.month, balance: Number(data.balance) }];
      });
      // Also update the account's current balance to the latest snapshot
      const allSnaps = [...accountSnapshots.filter(s => s.accountId !== accountId || s.month !== month), { accountId, month, balance, id: data.id }];
      const latestSnap = allSnaps.filter(s => s.accountId === accountId).sort((a, b) => b.month.localeCompare(a.month))[0];
      if (latestSnap) {
        await updateAccount(accountId, { balance: latestSnap.balance });
      }
    }
  }, [user, supabase, accountSnapshots, updateAccount]);

  const getAccountBalanceForMonth = useCallback((accountId: string, month: string): number | null => {
    const snap = accountSnapshots.find(s => s.accountId === accountId && s.month === month);
    return snap ? snap.balance : null;
  }, [accountSnapshots]);

  const upsertCryptoSnapshot = useCallback(async (month: string, value: number, source: CryptoSnapshot['source'] = 'manual') => {
    if (!user) return;
    const { error } = await supabase.from('crypto_snapshots').upsert({
      user_id: user.id, month, value, source, note: null, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,month' });
    if (!error) {
      setCryptoSnapshots(prev => [...prev.filter(s => s.month !== month), { month, value, source }].sort((a, b) => a.month.localeCompare(b.month)));
    }
  }, [user, supabase]);

  const saveAnnualBudget = useCallback(async (year: number, monthly: Record<string, number>) => {
    if (!user) return false;
    const entries = Object.entries(monthly).filter(([, v]) => v > 0);
    if (entries.length === 0) return false;
    const { error } = await supabase.from('annual_budgets').upsert(
      entries.map(([category, v]) => ({ user_id: user.id, year, category, monthly: v, updated_at: new Date().toISOString() })),
      { onConflict: 'user_id,year,category' },
    );
    if (error) return false;
    // Rows the user cleared
    const gone = annualBudgets.filter(b => b.year === year && !(monthly[b.category] > 0)).map(b => b.category);
    if (gone.length > 0) {
      const { error: delError } = await supabase.from('annual_budgets').delete().eq('user_id', user.id).eq('year', year).in('category', gone);
      if (delError) return false;
    }
    setAnnualBudgets(prev => [...prev.filter(b => b.year !== year), ...entries.map(([category, v]) => ({ year, category, monthly: v }))]);
    return true;
  }, [user, supabase, annualBudgets]);

  const deleteAnnualBudget = useCallback(async (year: number) => {
    if (!user) return false;
    const { error } = await supabase.from('annual_budgets').delete().eq('user_id', user.id).eq('year', year);
    if (error) return false;
    setAnnualBudgets(prev => prev.filter(b => b.year !== year));
    return true;
  }, [user, supabase]);

  const snapshotMonths = useMemo(() => {
    const set = new Set([...accountSnapshots.map(s => s.month), ...cryptoSnapshots.map(s => s.month)]);
    return Array.from(set).sort().reverse();
  }, [accountSnapshots, cryptoSnapshots]);

  // === Derived Net Worth History from Account Snapshots ===
  const derivedNetWorthHistory = useMemo(() => {
    if (accountSnapshots.length === 0 && cryptoSnapshots.length === 0) return [];
    const accountDebtMap = new Map(accounts.map(a => [a.id, a.isDebt]));
    const monthly = new Map<string, { assets: number; debts: number }>();
    for (const snap of accountSnapshots) {
      const isDebt = accountDebtMap.get(snap.accountId) ?? false;
      const entry = monthly.get(snap.month) || { assets: 0, debts: 0 };
      if (isDebt) {
        entry.debts += snap.balance;
      } else {
        entry.assets += snap.balance;
      }
      monthly.set(snap.month, entry);
    }
    // Only add crypto to months that have account balances; a crypto-only month
    // would otherwise plot as net worth = crypto.
    for (const c of cryptoSnapshots) {
      const entry = monthly.get(c.month);
      if (entry) entry.assets += c.value;
    }
    return Array.from(monthly.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, { assets, debts }]) => ({
        date: month,
        totalAssets: assets,
        totalDebts: debts,
        netWorth: assets - debts,
      }));
  }, [accountSnapshots, cryptoSnapshots, accounts]);

  const effectiveNetWorthHistory = useMemo(() => {
    if (netWorthHistory.length > 0) {
      const dbDates = new Set(netWorthHistory.map(s => s.date.slice(0, 7)));
      const extra = derivedNetWorthHistory.filter(d => !dbDates.has(d.date.slice(0, 7)));
      return [...netWorthHistory, ...extra].sort((a, b) => a.date.localeCompare(b.date));
    }
    return derivedNetWorthHistory;
  }, [netWorthHistory, derivedNetWorthHistory]);

  // === Price Refresh ===
  const refreshCryptoPrices = useCallback(async () => {
    if (cryptoHoldings.length === 0) return;
    setPricesLoading(true);
    try {
      const symbols = cryptoHoldings.map(h => h.symbol);
      const res = await fetch(`/api/prices?type=crypto&symbols=${symbols.join(',')}`);
      const { prices } = await res.json();
      if (prices) {
        for (const holding of cryptoHoldings) {
          const p = prices[holding.symbol];
          if (p) {
            await updateCryptoHolding(holding.id, { currentPrice: p.price, priceChange24h: p.change24h });
          }
        }
      }
    } catch (err) {
      console.error('Failed to refresh crypto prices:', err);
    }
    setPricesLoading(false);
  }, [cryptoHoldings, updateCryptoHolding]);

  const refreshDividendYields = useCallback(async () => {
    if (stockHoldings.length === 0) return;
    try {
      const tickers = Array.from(new Set(stockHoldings.map(h => h.ticker)));
      const res = await fetch(`/api/dividends?symbols=${tickers.join(',')}`);
      const { dividends } = await res.json();
      if (dividends) setDividendYields(prev => ({ ...prev, ...dividends }));
    } catch (err) {
      console.error('Failed to refresh dividend yields:', err);
    }
  }, [stockHoldings]);

  const refreshStockPrices = useCallback(async () => {
    if (stockHoldings.length === 0) return;
    setPricesLoading(true);
    try {
      const tickers = Array.from(new Set(stockHoldings.map(h => h.ticker)));
      const [priceRes] = await Promise.all([
        fetch(`/api/prices?type=stock&symbols=${tickers.join(',')}`),
        refreshDividendYields(),
      ]);
      const { prices } = await priceRes.json();
      if (prices) {
        for (const holding of stockHoldings) {
          const p = prices[holding.ticker];
          if (p) {
            await updateStockHolding(holding.id, { currentPrice: p.price, priceChange24h: p.change24h });
          }
        }
      }
    } catch (err) {
      console.error('Failed to refresh stock prices:', err);
    }
    setPricesLoading(false);
  }, [stockHoldings, updateStockHolding, refreshDividendYields]);

  // === Computed ===
  // Gross holdings on purpose: crypto loans are only netted out on the Crypto page
  const totalCryptoValue = useMemo(() => cryptoHoldings.reduce((s, h) => s + h.quantity * h.currentPrice, 0), [cryptoHoldings]);
  const totalAssets = useMemo(() => accounts.filter(a => !a.isDebt).reduce((s, a) => s + a.balance, 0) + totalCryptoValue, [accounts, totalCryptoValue]);
  const totalDebts = useMemo(() => accounts.filter(a => a.isDebt).reduce((s, a) => s + a.balance, 0), [accounts]);
  const netWorth = totalAssets - totalDebts;
  const totalLiquidAssets = useMemo(() =>
    accounts.filter(a => !a.isDebt && LIQUID_ACCOUNT_TYPES.includes(a.type)).reduce((s, a) => s + a.balance, 0) + totalCryptoValue,
    [accounts, totalCryptoValue]
  );
  const liquidNetWorth = totalLiquidAssets - totalDebts;

  // Auto-upsert net worth snapshot for current month (waits for prices to be ready)
  const snapshotCreated = useRef(false);
  useEffect(() => {
    if (loading || !pricesReady || snapshotCreated.current || !user || accounts.length === 0) return;
    snapshotCreated.current = true;
    const currentMonth = getCurrentMonth();
    (async () => {
      const { data, error } = await supabase.from('net_worth_snapshots').upsert({
        user_id: user.id,
        date: `${currentMonth}-01`,
        total_assets: totalAssets,
        total_debts: totalDebts,
        net_worth: netWorth,
      }, { onConflict: 'user_id,date' }).select().single();
      // Live value for this month — never overwrite a balance the user typed
      const existing = cryptoSnapshots.find(c => c.month === currentMonth);
      if (cryptoHoldings.length > 0 && totalCryptoValue > 0 && existing?.source !== 'manual') {
        await upsertCryptoSnapshot(currentMonth, Math.round(totalCryptoValue * 100) / 100, 'auto');
      }
      if (!error && data) {
        const mapped = mapSnapshot(data);
        setNetWorthHistory(prev => {
          const filtered = prev.filter(s => s.date.slice(0, 7) !== currentMonth);
          return [...filtered, mapped].sort((a, b) => a.date.localeCompare(b.date));
        });
      }
    })();
  }, [loading, pricesReady, user, accounts.length, totalAssets, totalDebts, netWorth, supabase, cryptoHoldings.length, totalCryptoValue, upsertCryptoSnapshot, cryptoSnapshots]);

  const availableMonths = useMemo(() => {
    const set = new Set(transactions.map(t => t.date.slice(0, 7)));
    const currentMonth = getCurrentMonth();
    set.add(currentMonth);
    return Array.from(set).sort().reverse();
  }, [transactions]);

  // Auto-select the most recent month that has transactions
  useEffect(() => {
    if (transactions.length === 0) return;
    const months = Array.from(new Set(transactions.map(t => t.date.slice(0, 7)))).sort().reverse();
    const currentMonth = getCurrentMonth();
    // If current month has no transactions, select the most recent month that does
    const hasCurrentMonth = transactions.some(t => t.date.startsWith(currentMonth));
    if (!hasCurrentMonth && months.length > 0) {
      setSelectedMonth(months[0]);
    }
  }, [transactions]);

  const getMonthTotals = useCallback((month: string) => {
    const txns = transactions.filter(t => t.date.startsWith(month));
    const income = txns.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const expenses = txns.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const savings = income - expenses;
    const savingsRate = income > 0 ? (savings / income) * 100 : 0;
    return { income, expenses, savings, savingsRate };
  }, [transactions]);

  const current = useMemo(() => getMonthTotals(selectedMonth), [getMonthTotals, selectedMonth]);
  const prevMonth = getPrevMonth(selectedMonth);
  const prev = useMemo(() => getMonthTotals(prevMonth), [getMonthTotals, prevMonth]);

  const incomeChange = prev.income > 0 ? ((current.income - prev.income) / prev.income) * 100 : 0;
  const expenseChange = prev.expenses > 0 ? ((current.expenses - prev.expenses) / prev.expenses) * 100 : 0;
  const savingsChange = prev.savings > 0 ? ((current.savings - prev.savings) / prev.savings) * 100 : 0;

  const monthlyData: MonthlyData[] = useMemo(() => {
    const sorted = [...availableMonths].sort();
    return sorted.map(m => {
      const totals = getMonthTotals(m);
      return {
        key: m,
        month: getMonthLabel(m),
        income: Math.round(totals.income * 100) / 100,
        expenses: Math.round(totals.expenses * 100) / 100,
        savings: Math.round(totals.savings * 100) / 100,
        savingsRate: Math.round(totals.savingsRate * 10) / 10,
      };
    });
  }, [availableMonths, getMonthTotals]);

  const categoryLookup = useMemo(() => {
    const lookup: Record<string, { name: string; color: string; icon: string }> = {};
    for (const c of Object.values(allCategoriesLookup)) lookup[c.id] = { name: c.name, color: c.color, icon: c.icon };
    for (const c of ACCOUNT_AND_DEBT_TYPES) if (!lookup[c.id]) lookup[c.id] = { name: c.name, color: c.color, icon: c.icon };
    return lookup;
  }, [allCategoriesLookup]);

  const getCategoryInfo = useCallback((id: string) => {
    return categoryLookup[id] || { name: id, color: '#868e96', icon: '📦' };
  }, [categoryLookup]);

  const getCategoryBreakdown = useCallback((type: 'income' | 'expense', period?: string | MonthRange): CategoryBreakdownItem[] => {
    const p = period || selectedMonth;
    const inPeriod = typeof p === 'string'
      ? (t: Transaction) => t.date.startsWith(p)
      : (t: Transaction) => { const m = t.date.slice(0, 7); return m >= p.from && m <= p.to; };
    const filteredTxns = transactions.filter(t => t.type === type && inPeriod(t));
    const total = filteredTxns.reduce((s, t) => s + t.amount, 0);
    const grouped: Record<string, number> = {};
    filteredTxns.forEach(t => { grouped[t.category] = (grouped[t.category] || 0) + t.amount; });
    return Object.entries(grouped)
      .map(([cat, amount]) => {
        const catInfo = getCategoryInfo(cat);
        return { category: cat, name: catInfo.name, amount: Math.round(amount * 100) / 100, percentage: total > 0 ? Math.round((amount / total) * 1000) / 10 : 0, color: catInfo.color, icon: catInfo.icon };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [transactions, selectedMonth, getCategoryInfo]);

  const getCategoryHistory = useCallback((category: string) => {
    const sorted = [...availableMonths].sort();
    return sorted.map(m => {
      const total = transactions
        .filter(t => t.category === category && t.date.startsWith(m))
        .reduce((s, t) => s + t.amount, 0);
      return { month: m, label: getMonthLabel(m), amount: Math.round(total * 100) / 100 };
    });
  }, [transactions, availableMonths]);

  const { totalDividends, monthlyAvgDividend, dividendMonths } = useMemo(() => {
    const divTxns = transactions.filter(t => t.category === 'dividend');
    const total = divTxns.reduce((s, t) => s + t.amount, 0);
    const divMonths = new Set(divTxns.map(t => t.date.slice(0, 7)));
    const numMonths = Math.max(divMonths.size, 1);
    return { totalDividends: total, monthlyAvgDividend: total / numMonths, dividendMonths: numMonths };
  }, [transactions]);

  // === Live projected dividend income (from stock holdings + dividend yield API) ===
  const dividendByHolding = useMemo(() => {
    return stockHoldings
      .map(h => {
        const d = dividendYields[h.ticker];
        if (!d || d.annualDividendPerShare <= 0) return null;
        return {
          ticker: h.ticker,
          name: h.name,
          shares: h.shares,
          annualDividendPerShare: d.annualDividendPerShare,
          yieldPercent: d.yieldPercent,
          annualIncome: h.shares * d.annualDividendPerShare,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.annualIncome - a.annualIncome);
  }, [stockHoldings, dividendYields]);

  const projectedAnnualDividendIncome = useMemo(() =>
    dividendByHolding.reduce((s, h) => s + h.annualIncome, 0),
    [dividendByHolding]
  );
  const projectedMonthlyDividendIncome = projectedAnnualDividendIncome / 12;
  const projectedDailyDividendIncome = projectedAnnualDividendIncome / 365;
  const projectedHourlyDividendIncome = projectedAnnualDividendIncome / (365 * 24);

  return (
    <AppContext.Provider value={{
      loading,
      accounts, transactions, cryptoHoldings, stockHoldings, netWorthHistory: effectiveNetWorthHistory,
      addAccount, updateAccount, deleteAccount,
      householdMembers, addHouseholdMember, renameHouseholdMember, removeHouseholdMember,
      addTransaction, updateTransaction, deleteTransaction,
      defaultCategories, userCategories, hiddenCategoryIds,
      expenseCategories, incomeCategories,
      addCategory, deleteCategory, restoreCategory,
      addCryptoHolding, updateCryptoHolding, deleteCryptoHolding,
      addStockHolding, updateStockHolding, deleteStockHolding, getStocksByAccount,
      refreshCryptoPrices, refreshStockPrices, pricesLoading,
      totalAssets, totalDebts, netWorth, totalCryptoValue, totalLiquidAssets, liquidNetWorth,
      selectedMonth, setSelectedMonth, availableMonths,
      monthIncome: current.income, monthExpenses: current.expenses,
      monthSavings: current.savings, monthSavingsRate: current.savingsRate,
      prevMonthIncome: prev.income, prevMonthExpenses: prev.expenses,
      prevMonthSavings: prev.savings, prevMonthSavingsRate: prev.savingsRate,
      incomeChange, expenseChange, savingsChange,
      monthlyData, getCategoryBreakdown, getCategoryInfo, getMonthTotals,
      totalDividends, monthlyAvgDividend, dividendMonths, getCategoryHistory,
      dividendYields, refreshDividendYields,
      projectedAnnualDividendIncome, projectedMonthlyDividendIncome, projectedDailyDividendIncome, projectedHourlyDividendIncome, dividendByHolding,
      accountSnapshots, upsertAccountSnapshot, getAccountBalanceForMonth, snapshotMonths,
      cryptoSnapshots, upsertCryptoSnapshot,
      annualBudgets, saveAnnualBudget, deleteAnnualBudget,
    }}>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
