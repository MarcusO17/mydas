import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Pencil,
  Plus,
  X,
} from 'lucide-react';
import type { FundSummaryRow, LedgerEntryRow } from '@mydas/sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { cn, formatCategoryLabel } from '@/lib/utils';
import { mydas } from '../api';

interface FundDetailDrawerProps {
  fund: FundSummaryRow | null;
  refreshToken: number;
  onClose: () => void;
  onOpenQuickEntry: () => void;
}

interface FundActivityRow {
  eventId: string;
  date: string;
  kind: 'in' | 'out';
  title: string;
  subtitle: string;
  amount: number;
  currency: string;
  runningBalance: number;
}

function readFundNote(fundKey: string): string {
  try {
    return window.localStorage.getItem(`mydas.fundNote.${fundKey}`) ?? '';
  } catch {
    return '';
  }
}

function saveFundNote(fundKey: string, note: string): void {
  try {
    if (note.trim()) {
      window.localStorage.setItem(`mydas.fundNote.${fundKey}`, note.trim());
    } else {
      window.localStorage.removeItem(`mydas.fundNote.${fundKey}`);
    }
  } catch {
    // ignore storage errors
  }
}

export const FundDetailDrawer: React.FC<FundDetailDrawerProps> = ({
  fund,
  refreshToken,
  onClose,
  onOpenQuickEntry,
}) => {
  const [entries, setEntries] = useState<LedgerEntryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'in' | 'out'>('all');
  const [note, setNote] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  const [draftNote, setDraftNote] = useState('');

  // Close with Escape
  useEffect(() => {
    if (!fund) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !editingNote) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fund, editingNote, onClose]);

  useEffect(() => {
    if (!fund) return;
    setFilter('all');
    const saved = readFundNote(fund.fund);
    setNote(saved);
    setDraftNote(saved);
    setEditingNote(false);

    let active = true;
    setLoading(true);
    mydas
      .queryView<LedgerEntryRow>('v_ledger_entries', { limit: 2000, offset: 0 })
      .then((res) => {
        if (!active) return;
        setEntries(res.rows);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [fund, refreshToken]);

  const { activity, spentBreakdown } = useMemo(() => {
    if (!fund) return { activity: [] as FundActivityRow[], spentBreakdown: [] as Array<{ label: string; total: number; pct: number }> };
    const targetFund = fund.fund.trim().toLowerCase();
    const targetCur = fund.currency.trim().toUpperCase();

    const matched: Omit<FundActivityRow, 'runningBalance'>[] = [];
    const spentMap = new Map<string, number>();

    for (const entry of entries) {
      if (entry.isVoided) continue;

      // 1. Contribution / transfer postings touching this fund directly
      const fundPosting = entry.postings.find(
        (p) => p.account.toLowerCase() === targetFund && p.currency.toUpperCase() === targetCur,
      );
      if (fundPosting) {
        const amt = Number(fundPosting.amount) || 0;
        if (amt !== 0) {
          matched.push({
            eventId: `${entry.eventId}-post`,
            date: entry.effectiveDate || entry.date,
            kind: amt > 0 ? 'in' : 'out',
            title: entry.payee || (amt > 0 ? 'Added to fund' : 'Moved out of fund'),
            subtitle: entry.paymentAccountLabel || formatCategoryLabel(entry.paymentAccount || ''),
            amount: Math.abs(amt),
            currency: targetCur,
          });
          continue;
        }
      }

      // 2. Draws referencing this fund in meta.fund (what you paid for from the fund)
      if (entry.fund && entry.fund.toLowerCase() === targetFund) {
        const expensePosting =
          entry.postings.find((p) => p.account.toLowerCase().startsWith('expenses:')) ??
          entry.postings[0];
        if (!expensePosting || expensePosting.currency.toUpperCase() !== targetCur) continue;
        const amt = Math.abs(Number(expensePosting.amount) || 0);
        const catLabel = formatCategoryLabel(expensePosting.account);
        matched.push({
          eventId: `${entry.eventId}-draw`,
          date: entry.effectiveDate || entry.date,
          kind: 'out',
          title: entry.payee || catLabel,
          subtitle: catLabel + (entry.narration ? ` · ${entry.narration}` : ''),
          amount: amt,
          currency: targetCur,
        });
        spentMap.set(catLabel, (spentMap.get(catLabel) ?? 0) + amt);
      }
    }

    // Compute chronological running balance
    matched.sort((a, b) => a.date.localeCompare(b.date) || a.eventId.localeCompare(b.eventId));
    let running = 0;
    const withBalance: FundActivityRow[] = matched.map((row) => {
      running += row.kind === 'in' ? row.amount : -row.amount;
      return { ...row, runningBalance: running };
    });

    // Show newest first in the drawer
    withBalance.reverse();

    const totalSpent = Array.from(spentMap.values()).reduce((s, n) => s + n, 0);
    const breakdown = Array.from(spentMap.entries())
      .map(([label, total]) => ({
        label,
        total,
        pct: totalSpent > 0 ? Math.round((total / totalSpent) * 100) : 0,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);

    return { activity: withBalance, spentBreakdown: breakdown };
  }, [entries, fund]);

  if (!fund) return null;

  const visibleActivity = activity.filter((row) =>
    filter === 'all' ? true : row.kind === filter,
  );
  const contrib = Math.max(0, Number(fund.contributed));
  const bal = Number(fund.balance);
  const pctRemaining =
    contrib > 0 ? Math.min(100, Math.max(0, (bal / contrib) * 100)) : bal > 0 ? 100 : 0;

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    saveFundNote(fund.fund, draftNote);
    setNote(draftNote.trim());
    setEditingNote(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={fund.label}>
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close fund details"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-200 cursor-pointer"
      />

      {/* Slide-over Panel */}
      <aside className="mydas-drawer-in relative z-10 flex h-full w-full max-w-md flex-col border-l border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-lg font-semibold tracking-tight text-foreground">
                {fund.label}
              </h2>
              <Badge variant="secondary" className="font-mono text-[10px]">
                {fund.currency}
              </Badge>
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
              {fund.fund}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-card-elevated text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Balance Summary */}
          <div className="rounded-[12px] border border-border bg-card-elevated p-4">
            <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
              Remaining Balance
            </div>
            <div
              className={cn(
                'kpi-value mt-1 text-3xl',
                bal < 0 ? 'text-outflow' : bal > 0 ? 'text-inflow' : 'text-foreground',
              )}
            >
              {fund.currency} {fund.balance}
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  'progress-fill h-full rounded-full',
                  bal < 0 ? 'bg-outflow' : 'bg-accent',
                )}
                style={{ width: `${Math.max(pctRemaining, bal > 0 ? 4 : 0)}%` }}
              />
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums">
              <div className="rounded-[8px] bg-card px-2.5 py-1.5">
                <div className="text-[9.5px] uppercase text-muted-foreground">Saved In</div>
                <div className="mt-0.5 text-inflow">+{fund.contributed}</div>
              </div>
              <div className="rounded-[8px] bg-card px-2.5 py-1.5">
                <div className="text-[9.5px] uppercase text-muted-foreground">Drawn Out</div>
                <div className="mt-0.5 text-outflow">-{fund.drawn}</div>
              </div>
            </div>
          </div>

          {/* What is this fund for? */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">
                What this fund is for
              </span>
              {!editingNote && (
                <button
                  type="button"
                  onClick={() => {
                    setDraftNote(note);
                    setEditingNote(true);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  <Pencil className="h-3 w-3" />
                  <span>{note ? 'Edit' : 'Add note'}</span>
                </button>
              )}
            </div>

            {editingNote ? (
              <form onSubmit={handleSaveNote} className="space-y-2">
                <textarea
                  rows={2}
                  autoFocus
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setEditingNote(false);
                    }
                  }}
                  placeholder="e.g. Annual car insurance, tyres, and 10k km service"
                  className="w-full resize-none rounded-[8px] border border-border bg-background px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground/60 focus:border-ring focus:outline-none"
                />
                <div className="flex items-center justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setEditingNote(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Save
                  </Button>
                </div>
              </form>
            ) : note ? (
              <p className="rounded-[8px] border border-border/70 bg-card-elevated/50 px-3 py-2 text-xs leading-relaxed text-foreground/90">
                {note}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                No description yet — add a quick note on what expenses this fund covers.
              </p>
            )}
          </div>

          {/* What you've been paying for from this fund */}
          {spentBreakdown.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-foreground">Spent on</div>
              <div className="flex flex-wrap gap-1.5">
                {spentBreakdown.map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card-elevated px-2.5 py-1 text-[11px]"
                  >
                    <span className="font-medium text-foreground">{item.label}</span>
                    <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {item.total.toFixed(2)} ({item.pct}%)
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Fund Transactions */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-foreground">
                Activity ({activity.length})
              </span>

              <div className="flex items-center gap-1 rounded-full border border-border bg-card-elevated p-0.5 text-[10.5px]">
                {(['all', 'in', 'out'] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={cn(
                      'rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer',
                      filter === tab
                        ? 'bg-card text-foreground shadow-sm'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {tab === 'all' ? 'All' : tab === 'in' ? 'Saved' : 'Drawn'}
                  </button>
                ))}
              </div>
            </div>

            {loading ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Loading fund activity…
              </div>
            ) : visibleActivity.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-border py-8 text-center text-xs text-muted-foreground">
                No {filter === 'all' ? 'transactions' : filter === 'in' ? 'contributions' : 'draws'}{' '}
                for this fund yet.
              </div>
            ) : (
              <div className="space-y-1.5">
                {visibleActivity.map((row) => (
                  <div
                    key={row.eventId}
                    className="flex items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 transition-colors hover:bg-card-elevated"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <div
                        className={cn(
                          'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                          row.kind === 'in'
                            ? 'bg-inflow-subtle text-inflow'
                            : 'bg-outflow-subtle text-outflow',
                        )}
                      >
                        {row.kind === 'in' ? (
                          <ArrowDownLeft className="h-3.5 w-3.5" />
                        ) : (
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-foreground">
                          {row.title}
                        </div>
                        <div className="truncate font-mono text-[10px] text-muted-foreground">
                          {row.date}
                          {row.subtitle ? ` · ${row.subtitle}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div
                        className={cn(
                          'text-xs font-medium',
                          row.kind === 'in' ? 'text-inflow' : 'text-outflow',
                        )}
                      >
                        {row.kind === 'in' ? '+' : '-'}
                        {row.amount.toFixed(2)}
                      </div>
                      <div className="text-[9.5px] text-muted-foreground">
                        bal {row.runningBalance.toFixed(2)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer Action */}
        <div className="border-t border-border px-5 py-3.5">
          <Button className="w-full" onClick={onOpenQuickEntry}>
            <Plus className="h-4 w-4" />
            Record Entry for Fund
          </Button>
        </div>
      </aside>
    </div>
  );
};
