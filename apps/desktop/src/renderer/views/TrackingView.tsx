import React, { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import type { LedgerEntryRow } from '@mydas/sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn } from '@/lib/utils';
import { mydas } from '../api';

interface TrackingViewProps {
  refreshToken: number;
  onOpenQuickEntry: () => void;
  onNotify: (msg: string) => void;
  onDataChanged: () => void;
}

const PAGE_SIZE = 25;

function badgeVariant(
  entryType: LedgerEntryRow['entryType'],
): 'income' | 'expenses' | 'savings' | 'secondary' {
  switch (entryType) {
    case 'Income':
      return 'income';
    case 'Expenses':
      return 'expenses';
    case 'Savings':
      return 'savings';
    default:
      return 'secondary';
  }
}

export const TrackingView: React.FC<TrackingViewProps> = ({
  refreshToken,
  onOpenQuickEntry,
  onNotify,
  onDataChanged,
}) => {
  const [rows, setRows] = useState<LedgerEntryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [lastRecordDate, setLastRecordDate] = useState<string>('—');
  const [operatingBalance, setOperatingBalance] = useState<string>('0.00');
  const [balanceCurrency, setBalanceCurrency] = useState<string>('MYR');
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const [pageRes, latestRes] = await Promise.all([
        mydas.queryView<LedgerEntryRow>('v_ledger_entries', {
          search: search || undefined,
          account: accountFilter || undefined,
          includeVoided,
          limit: PAGE_SIZE,
          offset: page * PAGE_SIZE,
        }),
        mydas.queryView<LedgerEntryRow>('v_ledger_entries', {
          includeVoided: false,
          limit: 1,
          offset: 0,
        }),
      ]);
      if (!active) return;
      setRows(pageRes.rows);
      setTotal(pageRes.total);
      const latest = latestRes.rows[0];
      if (latest) {
        setLastRecordDate(latest.date || latest.effectiveDate);
        setOperatingBalance(latest.runningBalance);
        setBalanceCurrency(latest.primaryCurrency);
      } else {
        setLastRecordDate('—');
        setOperatingBalance('0.00');
      }
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [search, accountFilter, includeVoided, page, refreshToken]);

  const handleVoid = async (entry: LedgerEntryRow) => {
    const res = await mydas.write({
      kind: 'void_event',
      targetEventId: entry.eventId,
      effectiveDate: new Date().toISOString().slice(0, 10),
      reason: `Voided ${entry.payee || entry.categoryLabel}`,
    });
    if (res.ok) {
      onNotify(`Appended void for ${entry.eventId.slice(0, 10)}…`);
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const balTone =
    Number(operatingBalance) > 0
      ? 'text-inflow'
      : Number(operatingBalance) < 0
        ? 'text-outflow'
        : 'text-muted-foreground';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b pb-5">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Ledger</h1>
          <p className="mt-1 font-mono text-[11.5px] text-muted-foreground">
            Actual transactions log · Append-only ledger
          </p>
        </div>
        <Button onClick={onOpenQuickEntry}>
          <Plus className="h-3.5 w-3.5" /> New Entry
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Last Record</div>
          <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums">
            {lastRecordDate}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            most recent posted entry
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Tracked Records</div>
          <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums">{total}</div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {includeVoided ? 'including voided' : 'active entries'}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs font-medium text-muted-foreground">Operating Balance</div>
          <div className={cn('mt-1.5 font-mono text-xl font-semibold tabular-nums', balTone)}>
            {operatingBalance}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {balanceCurrency} · income − expenses − savings
          </div>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <Input
          className="w-72"
          placeholder="Search details, category, account, tag, date…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <Input
          className="w-64"
          placeholder="Filter category or account (e.g. Food, Maybank)"
          value={accountFilter}
          onChange={(e) => {
            setAccountFilter(e.target.value);
            setPage(0);
          }}
        />
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            checked={includeVoided}
            onChange={(e) => {
              setIncludeVoided(e.target.checked);
              setPage(0);
            }}
          />
          Show voided
        </label>
      </div>

      <Card className="overflow-hidden">
        {loading && rows.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted-foreground">Reading ledger…</div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center">
            <h3 className="text-sm font-semibold">No entries yet</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Press Ctrl+N (or Cmd+N) to record your first transaction.
            </p>
            <Button className="mt-4" onClick={onOpenQuickEntry}>
              <Plus className="h-3.5 w-3.5" /> Record Entry
            </Button>
          </div>
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead>Effective Date</TableHead>
                  <TableHead>Tags</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((entry) => {
                  const absAmt = Math.abs(Number(entry.primaryAmount)).toFixed(2);
                  const amtClass =
                    entry.entryType === 'Income'
                      ? 'text-inflow'
                      : entry.entryType === 'Expenses'
                        ? 'text-outflow'
                        : entry.entryType === 'Savings'
                          ? 'text-savings'
                          : 'text-muted-foreground';
                  const isShifted = entry.date && entry.date !== entry.effectiveDate;
                  return (
                    <TableRow
                      key={entry.eventId}
                      className={cn(entry.isVoided && 'opacity-45 line-through')}
                    >
                      <TableCell className="whitespace-nowrap font-mono tabular-nums">
                        {entry.date}
                      </TableCell>
                      <TableCell>
                        <Badge variant={badgeVariant(entry.entryType)}>{entry.entryType}</Badge>
                      </TableCell>
                      <TableCell
                        className="font-mono"
                        title={entry.postings
                          .map((p) => `${p.account} ${p.amount} ${p.currency}`)
                          .join('\n')}
                      >
                        {entry.categoryLabel || entry.primaryAccount}
                        {entry.postings.length > 2 && (
                          <div className="text-[10px] text-muted-foreground">
                            split · {entry.postings.length} postings
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'whitespace-nowrap text-right font-mono font-medium tabular-nums',
                          amtClass,
                        )}
                      >
                        {absAmt} {entry.primaryCurrency}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{entry.payee || '—'}</div>
                        {entry.narration && (
                          <div className="text-[10.5px] text-muted-foreground">
                            {entry.narration}
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className="whitespace-nowrap text-muted-foreground"
                        title={entry.paymentAccount}
                      >
                        {entry.paymentAccountLabel || '—'}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right font-mono tabular-nums">
                        {entry.runningBalance}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'whitespace-nowrap font-mono tabular-nums',
                          isShifted && 'font-medium text-savings',
                        )}
                      >
                        {entry.effectiveDate}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {entry.tags.map((t) => (
                            <Badge key={t} variant="secondary" className="font-mono text-[10px]">
                              {t}
                            </Badge>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        {!entry.isVoided && entry.type === 'transaction' && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 text-outflow hover:bg-outflow-subtle hover:text-outflow"
                            onClick={() => handleVoid(entry)}
                          >
                            Void
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>

            <div className="flex items-center justify-between border-t bg-muted/40 px-4 py-2.5 font-mono text-[11px] text-muted-foreground">
              <span>
                Page {page + 1} of {totalPages} · {total} total
              </span>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </Card>
    </div>
  );
};
