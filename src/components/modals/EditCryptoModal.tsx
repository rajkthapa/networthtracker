'use client';

import { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { useApp } from '@/lib/store';
import { useToast } from '@/lib/toast-context';
import { CryptoHolding } from '@/lib/types';
import { formatCurrency, formatPrice, formatQuantity } from '@/lib/utils';

export function EditCryptoModal({ holding, onClose }: { holding: CryptoHolding; onClose: () => void }) {
  const { updateCryptoHolding } = useApp();
  const { toast } = useToast();
  const [quantity, setQuantity] = useState(holding.quantity.toString());
  const [loan, setLoan] = useState(holding.loanQuantity.toString());
  const [avgBuyPrice, setAvgBuyPrice] = useState(holding.avgBuyPrice.toString());
  const [name, setName] = useState(holding.name);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const qty = parseFloat(quantity) || 0;
  const loanQty = parseFloat(loan) || 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!(qty >= 0) || !(loanQty >= 0) || (qty === 0 && loanQty === 0)) {
      setError('Enter a holding or a loan greater than 0');
      return;
    }
    setSaving(true);
    const newAvg = avgBuyPrice ? parseFloat(avgBuyPrice) : holding.avgBuyPrice;
    // A hand-edited cost or quantity no longer matches what was traced on-chain
    const unverify = holding.costBasisVerified && (newAvg !== holding.avgBuyPrice || qty !== holding.quantity);
    try {
      await updateCryptoHolding(holding.id, {
        name: name || holding.symbol,
        quantity: qty,
        loanQuantity: loanQty,
        avgBuyPrice: newAvg,
        ...(unverify ? { costBasisVerified: false, costBasisNote: null } : {}),
      });
      toast(`${holding.symbol} updated`);
      onClose();
    } catch {
      setError('Failed to update. Please try again.');
      setSaving(false);
    }
  };

  const curPrice = holding.currentPrice;
  const buyPrice = parseFloat(avgBuyPrice) || 0;
  const netQty = qty - loanQty;
  const positionValue = netQty * curPrice;
  const pnl = (curPrice - buyPrice) * qty;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[var(--bg-overlay)] backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full max-w-md bg-th-card rounded-3xl shadow-[var(--shadow-glass)] border border-[var(--border-color)] animate-scale-in overflow-hidden">
        <div className="flex items-center justify-between p-6 pb-4">
          <h2 className="text-xl font-bold text-th-heading">Edit {holding.symbol}</h2>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-[var(--bg-hover-strong)] transition-colors">
            <X className="w-5 h-5 text-th-muted" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="px-6 pb-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-[var(--bg-negative-subtle)] border border-danger-500/30 text-[var(--text-negative)] text-sm">
              {error}
            </div>
          )}

          <div className="p-3 rounded-xl bg-[var(--bg-subtle)] flex items-center justify-between">
            <span className="text-sm text-th-muted">Current Price</span>
            <span className="text-sm font-bold text-th-heading num">{formatPrice(curPrice)}</span>
          </div>

          <div>
            <label className="block text-sm font-medium text-th-body mb-1.5">Name</label>
            <input type="text" value={name} onChange={e => setName(e.target.value)} className="input-field" />
          </div>

          <div>
            <label className="block text-sm font-medium text-th-body mb-1.5">Holding <span className="text-[var(--text-negative)]">*</span></label>
            <input type="number" step="any" min="0" value={quantity} onChange={e => setQuantity(e.target.value)} className="input-field" required />
          </div>

          <div>
            <label htmlFor="edit-loan" className="block text-sm font-medium text-th-body mb-1.5">Loan (set to 0 when repaid)</label>
            <input id="edit-loan" type="number" step="any" min="0" value={loan} onChange={e => setLoan(e.target.value)} className="input-field" />
          </div>

          <div>
            <label className="block text-sm font-medium text-th-body mb-1.5">Avg Buy Price ($)</label>
            <input type="number" step="any" min="0" value={avgBuyPrice} onChange={e => setAvgBuyPrice(e.target.value)} className="input-field" />
          </div>

          {(qty > 0 || loanQty > 0) && curPrice > 0 && (
            <div className="p-3 rounded-xl bg-[var(--bg-subtle)] text-sm space-y-1">
              <div className="flex justify-between">
                <span className="text-th-muted">Net ({formatQuantity(netQty)} {holding.symbol})</span>
                <span className="font-semibold text-th-heading num">{formatCurrency(positionValue)}</span>
              </div>
              {buyPrice > 0 && (
                <div className="flex justify-between">
                  <span className="text-th-muted">P&L</span>
                  <span className={`font-semibold num ${pnl >= 0 ? 'text-[var(--text-positive)]' : 'text-[var(--text-negative)]'}`}>
                    ${pnl.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3.5 btn-primary disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              'Save Changes'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
