'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Pencil, Plus, Trash2, Users, X } from 'lucide-react';
import { useApp } from '@/lib/store';
import { useToast } from '@/lib/toast-context';
import { formatCurrency } from '@/lib/utils';

/** 'all' = everyone, 'joint' = accounts with no owner, otherwise a member name */
export type OwnerFilter = 'all' | 'joint' | string;

export const JOINT_LABEL = 'Joint';

const PERSON_COLORS = ['#4c6ef5', '#e64980', '#12b886', '#f59f00', '#7950f2', '#15aabf'];

export function personColor(name: string | undefined, members: string[]) {
  if (!name) return '#868e96';
  const i = members.indexOf(name);
  return PERSON_COLORS[(i >= 0 ? i : name.length) % PERSON_COLORS.length];
}

export function PersonAvatar({ name, members, size = 'md' }: { name?: string; members: string[]; size?: 'sm' | 'md' }) {
  const color = personColor(name, members);
  const dims = size === 'sm' ? 'w-5 h-5 text-[10px]' : 'w-8 h-8 text-xs';
  return (
    <span
      className={`${dims} rounded-full flex items-center justify-center font-bold shrink-0`}
      style={{ backgroundColor: color + '22', color }}
    >
      {name ? name.charAt(0).toUpperCase() : <Users className={size === 'sm' ? 'w-3 h-3' : 'w-4 h-4'} />}
    </span>
  );
}

/** Small pill on an account row; click to move the account to another person. */
export function OwnerPill({ accountId, owner }: { accountId: string; owner?: string }) {
  const { householdMembers, updateAccount } = useApp();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (householdMembers.length === 0) return null;

  const choose = async (next?: string) => {
    setOpen(false);
    if (next === owner) return;
    await updateAccount(accountId, { owner: next });
    toast(`Moved to ${next || JOINT_LABEL}`);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1 pl-0.5 pr-2 py-0.5 rounded-full border border-[var(--border-color)] hover:border-[var(--border-stronger)] text-[10px] font-medium text-th-body transition-colors"
        title="Change owner"
      >
        <PersonAvatar name={owner} members={householdMembers} size="sm" />
        {owner || JOINT_LABEL}
      </button>
      {open && (
        <div className="absolute z-30 left-0 mt-1 min-w-[140px] rounded-xl border border-[var(--border-color)] bg-th-card shadow-[var(--shadow-glass)] p-1">
          {[...householdMembers, undefined].map(m => (
            <button
              key={m || '__joint'}
              type="button"
              onClick={() => choose(m)}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs text-th-body hover:bg-[var(--bg-hover)]"
            >
              <PersonAvatar name={m} members={householdMembers} size="sm" />
              <span className="flex-1 text-left">{m || JOINT_LABEL}</span>
              {m === owner && <Check className="w-3.5 h-3.5 text-[var(--text-accent)]" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Household strip: one chip per person with their net worth; click to filter. */
export function HouseholdBar({ filter, onFilter, netByOwner, everyoneNet }: {
  filter: OwnerFilter;
  onFilter: (f: OwnerFilter) => void;
  netByOwner: (owner: OwnerFilter) => { net: number; count: number };
  everyoneNet: number;
}) {
  const { householdMembers, addHouseholdMember, renameHouseholdMember, removeHouseholdMember } = useApp();
  const { toast } = useToast();
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');

  const submitAdd = async () => {
    const name = newName.trim();
    if (!name) { setAdding(false); return; }
    const ok = await addHouseholdMember(name);
    if (ok) { toast(`Added ${name}`); setNewName(''); setAdding(false); }
    else toast(`"${name}" already exists`);
  };

  const submitRename = async (old: string) => {
    const name = editName.trim();
    if (!name || name === old) { setEditing(null); return; }
    const ok = await renameHouseholdMember(old, name);
    if (ok) { if (filter === old) onFilter(name); toast(`Renamed to ${name}`); setEditing(null); }
    else toast(`"${name}" already exists`);
  };

  const remove = async (name: string) => {
    const ok = await removeHouseholdMember(name);
    if (ok) { if (filter === name) onFilter('all'); toast(`Removed ${name}. Their accounts moved to ${JOINT_LABEL}.`); setEditing(null); }
  };

  const joint = netByOwner('joint');
  const chipBase = 'flex items-center gap-2.5 pl-1.5 pr-3.5 py-1.5 rounded-2xl border transition-all text-left';
  const chipState = (active: boolean) => active
    ? 'border-primary-500 bg-primary-500/10'
    : 'border-[var(--border-color)] hover:border-[var(--border-stronger)] bg-th-card';

  return (
    <div className="chart-container !py-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="section-header flex items-center gap-2"><Users className="w-5 h-5 text-[var(--text-accent)]" />Household</h3>
        {householdMembers.length === 0 && !adding && (
          <p className="text-xs text-th-faint hidden sm:block">Add people to split accounts by owner</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {householdMembers.length > 0 && (
          <button type="button" onClick={() => onFilter('all')} className={`${chipBase} ${chipState(filter === 'all')}`}>
            <PersonAvatar members={householdMembers} />
            <span>
              <span className="block text-xs font-semibold text-th-heading">Everyone</span>
              <span className="block text-[11px] text-th-muted num">{formatCurrency(everyoneNet)}</span>
            </span>
          </button>
        )}

        {householdMembers.map(m => {
          const { net, count } = netByOwner(m);
          if (editing === m) {
            return (
              <div key={m} className={`${chipBase} border-primary-500 bg-th-card`}>
                <PersonAvatar name={m} members={householdMembers} />
                <input
                  value={editName}
                  onChange={e => setEditName(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') submitRename(m); if (e.key === 'Escape') setEditing(null); }}
                  className="input-field w-28 py-1 text-sm"
                  autoFocus
                />
                <button type="button" onClick={() => submitRename(m)} className="p-1 rounded-lg text-[var(--text-positive)] hover:bg-[var(--bg-positive-subtle)]" title="Save"><Check className="w-4 h-4" /></button>
                <button type="button" onClick={() => remove(m)} className="p-1 rounded-lg text-th-faint hover:text-danger-400 hover:bg-danger-500/10" title={`Remove ${m}`}><Trash2 className="w-4 h-4" /></button>
                <button type="button" onClick={() => setEditing(null)} className="p-1 rounded-lg text-th-faint hover:bg-[var(--bg-hover)]" title="Cancel"><X className="w-4 h-4" /></button>
              </div>
            );
          }
          return (
            <div key={m} className="relative group">
              <button type="button" onClick={() => onFilter(m)} className={`${chipBase} ${chipState(filter === m)}`}>
                <PersonAvatar name={m} members={householdMembers} />
                <span>
                  <span className="block text-xs font-semibold text-th-heading">{m}</span>
                  <span className="block text-[11px] text-th-muted num">{formatCurrency(net)} · {count} acct{count !== 1 ? 's' : ''}</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => { setEditing(m); setEditName(m); }}
                className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-th-card border border-[var(--border-color)] flex items-center justify-center text-th-faint hover:text-[var(--text-accent)] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                title={`Rename or remove ${m}`}
              >
                <Pencil className="w-2.5 h-2.5" />
              </button>
            </div>
          );
        })}

        {householdMembers.length > 0 && joint.count > 0 && (
          <button type="button" onClick={() => onFilter('joint')} className={`${chipBase} ${chipState(filter === 'joint')}`}>
            <PersonAvatar members={householdMembers} />
            <span>
              <span className="block text-xs font-semibold text-th-heading">{JOINT_LABEL}</span>
              <span className="block text-[11px] text-th-muted num">{formatCurrency(joint.net)} · {joint.count} acct{joint.count !== 1 ? 's' : ''}</span>
            </span>
          </button>
        )}

        {adding ? (
          <div className={`${chipBase} border-primary-500 bg-th-card`}>
            <input
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') submitAdd(); if (e.key === 'Escape') setAdding(false); }}
              placeholder="Name"
              className="input-field w-32 py-1 text-sm"
              autoFocus
            />
            <button type="button" onClick={submitAdd} className="p-1 rounded-lg text-[var(--text-positive)] hover:bg-[var(--bg-positive-subtle)]"><Check className="w-4 h-4" /></button>
            <button type="button" onClick={() => setAdding(false)} className="p-1 rounded-lg text-th-faint hover:bg-[var(--bg-hover)]"><X className="w-4 h-4" /></button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl border border-dashed border-[var(--border-strong)] text-xs font-medium text-th-muted hover:text-[var(--text-accent)] hover:border-primary-500 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Add person
          </button>
        )}
      </div>
      {householdMembers.length > 0 && (
        <p className="text-[11px] text-th-faint mt-3">
          Tap a person to see only their accounts. Use the name pill on any account to move it. Accounts with no owner count as {JOINT_LABEL}{filter !== 'all' ? '; crypto holdings only show under Everyone' : ''}.
        </p>
      )}
    </div>
  );
}
