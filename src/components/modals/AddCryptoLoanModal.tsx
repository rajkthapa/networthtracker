'use client';

import { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { useApp } from '@/lib/store';
import { useToast } from '@/lib/toast-context';
import { formatCurrency, formatQuantity } from '@/lib/utils';

export function AddCryptoLoanModal({ onClose }: { onClose: () => void }) {
  const { cryptoHoldings, addCryptoHolding, updateCryptoHolding } = useApp();
  const { toast } = useToast();
  const [symbolInput, setSymbolInput] = useState('');
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const symbol = symbolInput.trim().toUpperCase();
  const qty = parseFloat(amount) || 0;
  const matches = cryptoHoldings.filter(h => h.symbol === symbol);
  // The same coin can be listed twice: keep the loan on the row that already has one
  const target = matches.find(h => h.loanQuantity > 0) || matches[0];
  const held = matches.reduce((s, h) => s + h.quantity, 0);
  const owed = matches.reduce((s, h) => s + h.loanQuantity, 0);
  const net = held - owed - qty;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!symbol || qty <= 0) {
      setError('Enter a coin and a loan amount greater than 0');
      return;
    }
    setSaving(true);
    try {
      if (target) {
        await updateCryptoHolding(target.id, { loanQuantity: target.loanQuantity + qty });
      } else {
        // Without a price the loan would count as $0, so look it up first
        const res = await fetch(`/api/prices?type=crypto&symbols=${encodeURIComponent(symbol)}`);
        const { prices } = await res.json();
        const p = prices?.[symbol];
        if (!p) {
          setError(`Couldn't get a price for ${symbol}. Check the symbol or try again in a minute.`);
          setSaving(false);
          return;
        }
        await addCryptoHolding({
          symbol, name: symbol, quantity: 0, loanQuantity: qty, avgBuyPrice: 0,
          currentPrice: p.price, priceChange24h: p.change24h,
        });
      }
      toast(`${symbol} loan added`);
      onClose();
    } catch {
      setError('Failed to save loan. Please try again.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[var(--bg-overlay)] backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-th-card rounded-3xl shadow-[var(--shadow-glass)] border border-[var(--border-color)] animate-scale-in overflow-hidden">
        <div className="flex items-center justify-between p-6 pb-4">
          <h2 className="text-xl font-bold text-th-heading">Add Crypto Loan</h2>
          <button onClick={onClose} aria-label="Close" className="p-2 rounded-xl hover:bg-[var(--bg-hover-strong)] transition-colors">
            <X className="w-5 h-5 text-th-muted" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-[var(--bg-negative-subtle)] border border-danger-500/30 text-[var(--text-negative)] text-sm">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="loan-symbol" className="block text-sm font-medium text-th-body mb-1.5">Coin borrowed <span className="text-[var(--text-negative)]">*</span></label>
            <input id="loan-symbol" type="text" list="loan-symbols" value={symbolInput} onChange={e => setSymbolInput(e.target.value)} placeholder="ETH or USDC" className="input-field uppercase" required />
            <datalist id="loan-symbols">
              {Array.from(new Set(['USDC', 'USDT', ...cryptoHoldings.map(h => h.symbol)])).map(s => <option key={s} value={s} />)}
            </datalist>
          </div>

          <div>
            <label htmlFor="loan-amount" className="block text-sm font-medium text-th-body mb-1.5">Amount borrowed <span className="text-[var(--text-negative)]">*</span></label>
            <input id="loan-amount" type="number" step="any" min="0" value={amount} onChange={e => setAmount(e.target.value)} placeholder="20" className="input-field" required />
          </div>

          {symbol && qty > 0 && (
            <div className="p-3 rounded-xl bg-[var(--bg-subtle)] text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-th-muted">Holding</span>
                <span className="font-semibold text-th-heading num">{formatQuantity(held)} {symbol}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-th-muted">Loan{owed > 0 ? ` (${formatQuantity(owed)} + ${formatQuantity(qty)})` : ''}</span>
                <span className="font-semibold text-[var(--text-negative)] num">-{formatQuantity(owed + qty)} {symbol}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-th-muted">Net</span>
                <span className="font-semibold text-th-heading num">
                  {formatQuantity(net)} {symbol}{target ? ` (${formatCurrency(net * target.currentPrice)})` : ''}
                </span>
              </div>
            </div>
          )}

          <button type="submit" disabled={saving} className="w-full py-3.5 btn-primary disabled:opacity-50 flex items-center justify-center gap-2">
            {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : 'Add Loan'}
          </button>
        </form>
      </div>
    </div>
  );
}
