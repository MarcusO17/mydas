import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  FileText,
  Layers,
  List,
  PiggyBank,
  Plus,
  Sparkles,
  Upload,
  Users,
} from 'lucide-react';
import { addDecimal, subDecimal } from '@mydas/core';
import type {
  AccountDefinition,
  AccountKind,
  FundSummaryRow,
  LedgerEntryRow,
  ReceivableSummaryRow,
  StatementRecord,
} from '@mydas/sdk';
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
import { mydas, peekCachedView } from '../api';
import { FundDetailDrawer } from '../components/FundDetailDrawer';
import { BrandLogo, PaymentCardVisual } from '../components/PaymentCard';

interface WalletViewProps {
  currency: string;
  refreshToken: number;
  onOpenQuickEntry: () => void;
  onNavigate: (tab: 'dashboard' | 'tracking' | 'budgeting' | 'wallet' | 'settings') => void;
  onNotify: (msg: string) => void;
}

const KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking',
  savings: 'Savings',
  credit_card: 'Credit Card',
  ewallet: 'E-Wallet',
  cash: 'Cash',
  investment: 'Investment',
  other: 'Other',
};

function nextDayOccurrence(dayOfMonth?: string): { day: number; daysUntil: number } | null {
  if (!dayOfMonth) return null;
  const day = Number(dayOfMonth);
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const makeTarget = (year: number, monthIdx: number) => {
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    return new Date(year, monthIdx, Math.min(day, lastDay));
  };

  let target = makeTarget(today.getFullYear(), today.getMonth());
  if (target < today) {
    target = makeTarget(today.getFullYear(), today.getMonth() + 1);
  }
  const daysUntil = Math.round((target.getTime() - today.getTime()) / 86400000);
  return { day, daysUntil };
}

function formatOrdinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
}

export const WalletView: React.FC<WalletViewProps> = ({
  currency,
  refreshToken,
  onOpenQuickEntry,
  onNavigate,
  onNotify,
}) => {
  const [accounts, setAccounts] = useState<AccountDefinition[]>(
    () => peekCachedView<AccountDefinition>('v_accounts')?.rows ?? [],
  );
  const [funds, setFunds] = useState<FundSummaryRow[]>(
    () => peekCachedView<FundSummaryRow>('v_funds')?.rows ?? [],
  );
  const [receivables, setReceivables] = useState<ReceivableSummaryRow[]>(
    () => peekCachedView<ReceivableSummaryRow>('v_receivables')?.rows ?? [],
  );
  const [settling, setSettling] = useState<ReceivableSummaryRow | null>(null);
  const [settleInto, setSettleInto] = useState('');
  const [addingFund, setAddingFund] = useState(false);
  const [newFundName, setNewFundName] = useState('');
  const [selectedFund, setSelectedFund] = useState<FundSummaryRow | null>(null);
  const [selectedAccountPath, setSelectedAccountPath] = useState<string | null>(null);
  const [activeCardIdx, setActiveCardIdx] = useState(0);
  const [cardViewMode, setCardViewMode] = useState<'fan' | 'list'>('fan');
  const cardDeckRef = useRef<HTMLDivElement | null>(null);

  // Detail-view state
  const [accountEntries, setAccountEntries] = useState<LedgerEntryRow[]>([]);
  const [accountStatements, setAccountStatements] = useState<StatementRecord[]>([]);
  const [entriesLoading, setEntriesLoading] = useState(false);
  const [txSearch, setTxSearch] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [accRes, fundsRes, recRes] = await Promise.all([
        mydas.queryView<AccountDefinition>('v_accounts'),
        mydas.queryView<FundSummaryRow>('v_funds'),
        mydas.queryView<ReceivableSummaryRow>('v_receivables'),
      ]);
      if (!active) return;
      setAccounts(accRes.rows);
      setFunds(fundsRes.rows);
      setReceivables(recRes.rows);
      if (accRes.rows.length > 0) {
        const preferred =
          accRes.rows.find((a) => a.kind === 'checking') ?? accRes.rows[0];
        setSettleInto((prev) =>
          prev && accRes.rows.some((a) => a.account === prev) ? prev : preferred.account,
        );
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [refreshToken]);

  const handleCreateFund = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFundName.trim();
    if (!clean) return;
    const slug = clean
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!slug) return;
    const res = await mydas.write({
      kind: 'define_category',
      category: `funds:${slug}`,
    });
    if (res.ok) {
      setNewFundName('');
      setAddingFund(false);
      onNotify(`Created fund: ${clean}`);
      const refreshed = await mydas.queryView<FundSummaryRow>('v_funds');
      setFunds(refreshed.rows);
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const handleSettleReceivable = async (item: ReceivableSummaryRow) => {
    const targetAcc = settleInto || bankAccounts[0]?.account || accounts[0]?.account;
    if (!targetAcc) return;
    const today = new Date().toISOString().slice(0, 10);
    const res = await mydas.write({
      kind: 'record_transaction',
      date: today,
      effectiveDate: today,
      payee: `Reimbursement · ${item.label}`,
      tags: ['reimbursement'],
      postings: [
        { account: targetAcc, amount: item.balance, currency: item.currency },
        { account: item.account, amount: `-${item.balance}`, currency: item.currency },
      ],
    });
    if (res.ok) {
      setSettling(null);
      onNotify(`Settled ${item.balance} ${item.currency} from ${item.label}`);
      const [accRes, recRes] = await Promise.all([
        mydas.queryView<AccountDefinition>('v_accounts'),
        mydas.queryView<ReceivableSummaryRow>('v_receivables'),
      ]);
      setAccounts(accRes.rows);
      setReceivables(recRes.rows);
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.account === selectedAccountPath) ?? null,
    [accounts, selectedAccountPath],
  );

  useEffect(() => {
    if (!selectedAccount) {
      setAccountEntries([]);
      setAccountStatements([]);
      return;
    }
    let active = true;
    setEntriesLoading(true);
    const load = async () => {
      const [entriesRes, stmtsRes] = await Promise.all([
        mydas.queryView<LedgerEntryRow>('v_ledger_entries', {
          account: selectedAccount.account,
          includeVoided: false,
          limit: 100,
          offset: 0,
        }),
        mydas.queryView<StatementRecord>('v_statements', {
          account: selectedAccount.account,
        }),
      ]);
      if (!active) return;
      setAccountEntries(entriesRes.rows);
      setAccountStatements(stmtsRes.rows);
      setEntriesLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [selectedAccount, refreshToken]);

  const handleAttachStatement = async (accountPath: string, period: string) => {
    const res = await mydas.attachStatement({ account: accountPath, period });
    if (res.ok) {
      onNotify(
        res.deduplicated
          ? `Linked existing PDF (${res.record.sha256.slice(0, 8)}…) to ${period}`
          : `Attached ${res.record.originalName} (${period})`,
      );
      const stmtsRes = await mydas.queryView<StatementRecord>('v_statements', {
        account: accountPath,
      });
      setAccountStatements(stmtsRes.rows);
    } else if (!res.canceled && res.error) {
      onNotify(`Attach failed: ${res.error}`);
    }
  };

  const handleOpenStatement = async (sha256: string) => {
    const res = await mydas.openStatement(sha256);
    if (!res.ok) {
      onNotify(`Open failed: ${res.error}`);
    }
  };

  const creditCards = useMemo(
    () => accounts.filter((a) => a.kind === 'credit_card'),
    [accounts],
  );

  // Non-passive wheel listener so scrolling over the card deck cycles cards
  // WITHOUT scrolling the outer Wallet page.
  useEffect(() => {
    const el = cardDeckRef.current;
    if (!el || cardViewMode !== 'fan' || creditCards.length <= 1) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 6 && Math.abs(e.deltaX) < 6) return;
      e.preventDefault();
      e.stopPropagation();
      const dir = e.deltaY + e.deltaX > 0 ? 1 : -1;
      setActiveCardIdx((prev) => (prev + dir + creditCards.length) % creditCards.length);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [cardViewMode, creditCards.length, selectedAccountPath]);
  const bankAccounts = useMemo(
    () => accounts.filter((a) => a.kind === 'checking' || a.kind === 'savings'),
    [accounts],
  );
  const otherAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.kind === 'ewallet' || a.kind === 'cash' || a.kind === 'investment' || a.kind === 'other',
      ),
    [accounts],
  );

  const sameCurAccounts = accounts.filter((a) => a.currency === currency);
  let liquidAssets = '0.00';
  let cardDebt = '0.00';
  for (const acc of sameCurAccounts) {
    const bal = acc.currentBalance ?? '0.00';
    if (acc.kind === 'credit_card') {
      const owed = Number(bal) < 0 ? Math.abs(Number(bal)).toFixed(2) : '0.00';
      cardDebt = addDecimal(cardDebt, owed, 2);
    } else {
      liquidAssets = addDecimal(liquidAssets, bal, 2);
    }
  }
  const netBalance = subDecimal(liquidAssets, cardDebt, 2);

  // -------------------- ACCOUNT / CARD DETAIL VIEW --------------------
  if (selectedAccount) {
    const isCard = selectedAccount.kind === 'credit_card';
    const currentMonth = new Date().toISOString().slice(0, 7);
    const balNum = Number(selectedAccount.currentBalance ?? '0');
    const owedNum = isCard && balNum < 0 ? Math.abs(balNum) : 0;
    const limitNum = selectedAccount.creditLimit ? Number(selectedAccount.creditLimit) : 0;
    const utilPct = limitNum > 0 ? Math.min(100, (owedNum / limitNum) * 100) : 0;

    let monthSpent = 0;
    let monthInflow = 0;
    let cashbackTotal = 0;
    let cashbackCount = 0;

    for (const entry of accountEntries) {
      const amt = Math.abs(Number(entry.primaryAmount)) || 0;
      const isThisMonth = entry.period === currentMonth;
      if (isThisMonth) {
        if (entry.entryType === 'Expenses') monthSpent += amt;
        else if (entry.entryType === 'Income') monthInflow += amt;
      }
      if (isCard) {
        const hay = `${entry.payee} ${entry.narration} ${entry.tags.join(' ')}`.toLowerCase();
        if (hay.includes('cashback') || hay.includes('cash back') || hay.includes('reward')) {
          cashbackTotal += amt;
          cashbackCount += 1;
        }
      }
    }

    const filteredEntries = txSearch.trim()
      ? accountEntries.filter((e) => {
          const q = txSearch.trim().toLowerCase();
          return (
            e.payee.toLowerCase().includes(q) ||
            e.categoryLabel.toLowerCase().includes(q) ||
            e.narration.toLowerCase().includes(q) ||
            e.date.includes(q)
          );
        })
      : accountEntries;

    const stmtInfo = nextDayOccurrence(selectedAccount.statementDay);
    const dueInfo = nextDayOccurrence(selectedAccount.dueDay);

    return (
      <div className="space-y-5">
        <div
          className="motion-stagger flex flex-wrap items-center justify-between gap-4 border-b pb-4"
          style={{ '--stagger-index': 0 } as React.CSSProperties}
        >
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                setSelectedAccountPath(null);
                setTxSearch('');
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Wallet
            </Button>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">{selectedAccount.label}</h1>
              <p className="font-mono text-[11px] text-muted-foreground">
                {KIND_LABELS[selectedAccount.kind]}
                {selectedAccount.institution ? ` · ${selectedAccount.institution}` : ''}
                {selectedAccount.last4 ? ` · •••• ${selectedAccount.last4}` : ''} ·{' '}
                {selectedAccount.currency}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => onNavigate('settings')}>
              Manage in Settings
            </Button>
            <Button size="sm" className="group" onClick={onOpenQuickEntry}>
              <Plus className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90" />
              New Entry
            </Button>
          </div>
        </div>

        {/* Top Detail Grid: Hero Card + Key Metrics */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div
            className="motion-stagger lg:col-span-5"
            style={{ '--stagger-index': 1 } as React.CSSProperties}
          >
            <PaymentCardVisual
              label={selectedAccount.label}
              kind={selectedAccount.kind}
              currency={selectedAccount.currency}
              institution={selectedAccount.institution}
              last4={selectedAccount.last4}
              balance={
                isCard
                  ? owedNum.toFixed(2)
                  : (selectedAccount.currentBalance ?? '0.00')
              }
              creditLimit={selectedAccount.creditLimit}
              interestRate={selectedAccount.interestRate}
              goalAmount={selectedAccount.goalAmount}
              hideBalance={!isCard}
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-7">
            <Card
              className="motion-stagger p-4"
              style={{ '--stagger-index': 2 } as React.CSSProperties}
            >
              <div className="text-xs font-medium text-muted-foreground">
                {isCard ? 'Balance Owed' : 'Current Balance'}
              </div>
              <div
                className={cn(
                  'kpi-value mt-2 text-2xl',
                  isCard
                    ? owedNum > 0
                      ? 'text-outflow'
                      : 'text-foreground'
                    : balNum < 0
                      ? 'text-outflow'
                      : 'text-inflow',
                )}
              >
                {isCard ? owedNum.toFixed(2) : (selectedAccount.currentBalance ?? '0.00')}
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                {isCard && selectedAccount.availableCredit
                  ? `Available ${selectedAccount.availableCredit} ${selectedAccount.currency}`
                  : `${selectedAccount.currency} ledger balance`}
              </div>
            </Card>

            <Card
              className="motion-stagger p-4"
              style={{ '--stagger-index': 3 } as React.CSSProperties}
            >
              <div className="text-xs font-medium text-muted-foreground">
                Spent This Month
              </div>
              <div className="kpi-value mt-2 text-2xl text-foreground">
                {monthSpent.toFixed(2)}
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                {currentMonth} · Inflow {monthInflow.toFixed(2)} {selectedAccount.currency}
              </div>
            </Card>

            {isCard ? (
              <Card
                className="motion-stagger p-4 sm:col-span-2"
                style={{ '--stagger-index': 4 } as React.CSSProperties}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
                    <Sparkles className="h-3.5 w-3.5 text-inflow" strokeWidth={1.75} />
                    Cashback &amp; Rewards
                  </div>
                  <Badge variant="secondary" className="font-mono text-[10px]">
                    {cashbackCount} {cashbackCount === 1 ? 'entry' : 'entries'}
                  </Badge>
                </div>
                <div className="mt-2 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="kpi-value text-2xl text-inflow">
                      {cashbackTotal.toFixed(2)}
                    </div>
                    <div className="mt-1 text-[11px] text-muted-foreground">
                      {cashbackCount > 0
                        ? `Total cashback logged on this card (${selectedAccount.currency})`
                        : 'Tag entries with "cashback" to track card rewards automatically.'}
                    </div>
                  </div>
                  {limitNum > 0 && (
                    <div className="min-w-[180px]">
                      <div className="mb-1 flex justify-between font-mono text-[10.5px] text-muted-foreground">
                        <span>Utilization</span>
                        <span>{utilPct.toFixed(1)}%</span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-card-elevated">
                        <div
                          className={cn(
                            'progress-fill h-full rounded-full',
                            utilPct >= 75 ? 'bg-outflow' : 'bg-accent',
                          )}
                          style={{ width: `${Math.max(utilPct, owedNum > 0 ? 3 : 0)}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            ) : (
              <Card
                className="motion-stagger p-4 sm:col-span-2"
                style={{ '--stagger-index': 4 } as React.CSSProperties}
              >
                <div className="text-xs font-medium text-muted-foreground">Account Summary</div>
                <div className="mt-2 flex flex-wrap items-center gap-6 font-mono text-xs text-muted-foreground">
                  <span>
                    Transactions:{' '}
                    <strong className="text-foreground">{accountEntries.length}</strong>
                  </span>
                  {selectedAccount.interestRate && (
                    <span>
                      APY:{' '}
                      <strong className="text-inflow">{selectedAccount.interestRate}%</strong>
                    </span>
                  )}
                  {selectedAccount.goalAmount && (
                    <span>
                      Goal:{' '}
                      <strong className="text-foreground">
                        {selectedAccount.goalAmount} {selectedAccount.currency}
                      </strong>
                    </span>
                  )}
                  {selectedAccount.notes && (
                    <span className="truncate">{selectedAccount.notes}</span>
                  )}
                </div>
              </Card>
            )}
          </div>
        </div>

        {/* Statements & Reminders */}
        <Card
          className="motion-stagger p-5"
          style={{ '--stagger-index': 5 } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />
                <h2 className="text-[15px] font-medium tracking-tight">Statements &amp; Reminders</h2>
              </div>
              <p className="text-xs text-muted-foreground">
                Keep your {currentMonth} PDF statement linked to this{' '}
                {isCard ? 'credit card' : 'account'} and track upcoming billing dates.
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void handleAttachStatement(selectedAccount.account, currentMonth)}
            >
              <Upload className="h-3.5 w-3.5" /> Attach PDF Statement
            </Button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex items-center gap-3 rounded-[12px] bg-card-elevated p-3.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Bell className="h-4 w-4" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-medium">
                  {isCard ? 'Billing & Due Reminder' : 'Monthly Statement Check'}
                </div>
                <div className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                  {isCard ? (
                    stmtInfo || dueInfo ? (
                      <>
                        {stmtInfo
                          ? `Statement ${formatOrdinal(stmtInfo.day)} (${stmtInfo.daysUntil}d)`
                          : 'No statement day'}
                        {' · '}
                        {dueInfo
                          ? `Due ${formatOrdinal(dueInfo.day)} (${dueInfo.daysUntil}d)`
                          : 'No due day'}
                      </>
                    ) : (
                      'Set statement & due days in Settings → Accounts'
                    )
                  ) : (
                    `Check and reconcile your ${currentMonth} statement`
                  )}
                </div>
              </div>
            </div>

            {(() => {
              const currentStmt = accountStatements.find((s) => s.period === currentMonth);
              return currentStmt ? (
                <div className="flex items-center justify-between gap-3 rounded-[12px] border border-inflow/30 bg-inflow-subtle p-3.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground">
                      {currentStmt.originalName}
                    </div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-muted-foreground">
                      {currentMonth} · SHA-256 {currentStmt.sha256.slice(0, 8)}… ·{' '}
                      {(currentStmt.sizeBytes / 1024).toFixed(0)} KB
                    </div>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void handleOpenStatement(currentStmt.sha256)}
                  >
                    Open PDF
                  </Button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-3 rounded-[12px] border border-dashed border-border bg-muted/20 p-3.5">
                  <div className="min-w-0">
                    <div className="text-xs font-medium">{currentMonth} PDF Statement</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      No PDF statement attached for this month yet.
                    </div>
                  </div>
                  <Badge variant="secondary" className="shrink-0 font-mono text-[10px]">
                    Pending
                  </Badge>
                </div>
              );
            })()}
          </div>

          {accountStatements.length > 0 && (
            <div className="mt-3 space-y-1.5 border-t border-border/60 pt-3">
              <div className="font-mono text-[10.5px] uppercase tracking-wider text-muted-foreground">
                Stored Statements ({accountStatements.length})
              </div>
              {accountStatements.map((s) => (
                <div
                  key={`${s.period}-${s.sha256}`}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] bg-card-elevated/60 px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="font-mono text-[11px] text-muted-foreground">{s.period}</span>
                    <span className="truncate font-medium">{s.originalName}</span>
                    <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
                      {s.sha256.slice(0, 8)}…
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-[11px]"
                    onClick={() => void handleOpenStatement(s.sha256)}
                  >
                    Open
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        {/* Filtered Transactions from Ledger */}
        <Card
          float={false}
          className="motion-stagger overflow-hidden"
          style={{ '--stagger-index': 6 } as React.CSSProperties}
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <div>
              <h2 className="text-[15px] font-medium tracking-tight">Transactions</h2>
              <p className="text-xs text-muted-foreground">
                Showing ledger entries posted to {selectedAccount.label}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Input
                className="h-8 w-56"
                placeholder="Filter transactions…"
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
              />
              <Button variant="ghost" size="sm" onClick={() => onNavigate('tracking')}>
                Full Ledger →
              </Button>
            </div>
          </div>

          {entriesLoading ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              Loading account transactions…
            </div>
          ) : filteredEntries.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted-foreground">
              No transactions found for {selectedAccount.label}.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Category</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead className="text-right">Amount</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredEntries.map((entry) => {
                  const absAmt = Math.abs(Number(entry.primaryAmount)).toFixed(2);
                  const isInc = entry.entryType === 'Income';
                  const isExp = entry.entryType === 'Expenses';
                  return (
                    <TableRow key={entry.eventId}>
                      <TableCell className="whitespace-nowrap font-mono tabular-nums">
                        {entry.date}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            isInc ? 'income' : isExp ? 'expenses' : entry.entryType === 'Savings' ? 'savings' : 'secondary'
                          }
                        >
                          {entry.entryType}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono">{entry.categoryLabel}</TableCell>
                      <TableCell>
                        <div className="font-medium">{entry.payee || '—'}</div>
                        {entry.narration && (
                          <div className="text-[10.5px] text-muted-foreground">
                            {entry.narration}
                          </div>
                        )}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'whitespace-nowrap text-right font-mono font-medium tabular-nums',
                          isInc ? 'text-inflow' : isExp ? 'text-outflow' : 'text-muted-foreground',
                        )}
                      >
                        {isInc ? `+${absAmt}` : isExp ? `-${absAmt}` : absAmt}{' '}
                        {entry.primaryCurrency}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </Card>
      </div>
    );
  }

  // -------------------- WALLET OVERVIEW --------------------
  const safeCardIdx = Math.min(activeCardIdx, Math.max(0, creditCards.length - 1));
  const activeCard = creditCards[safeCardIdx] ?? null;

  return (
    <div className="space-y-5">
      <div
        className="motion-stagger flex flex-wrap items-end justify-between gap-4 border-b pb-5"
        style={{ '--stagger-index': 0 } as React.CSSProperties}
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Wallet</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Your cards, checking accounts, savings &amp; statements · {currency}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => onNavigate('settings')}>
            Manage Accounts
          </Button>
          <Button size="sm" className="group" onClick={onOpenQuickEntry}>
            <Plus className="h-3.5 w-3.5 transition-transform duration-200 group-hover:rotate-90" />
            New Entry
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 1 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">
            Liquid &amp; Asset Accounts
          </div>
          <div className="kpi-value mt-1.5 text-2xl text-inflow">{liquidAssets}</div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {currency} across checking, savings &amp; wallets
          </div>
        </Card>
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 2 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">Credit Card Debt</div>
          <div className="kpi-value mt-1.5 text-2xl text-outflow">{cardDebt}</div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            {creditCards.length} {creditCards.length === 1 ? 'card' : 'cards'} · {currency}
          </div>
        </Card>
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 3 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">Net Account Balance</div>
          <div
            className={cn(
              'kpi-value mt-1.5 text-2xl',
              Number(netBalance) >= 0 ? 'text-inflow' : 'text-outflow',
            )}
          >
            {netBalance}
          </div>
          <div className="mt-1 font-mono text-[11px] text-muted-foreground">
            assets − credit card owed
          </div>
        </Card>
      </div>

      {/* Main 2-Column Wallet: Left = Credit Cards Fan, Right = Checking / Bank / Other Column */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Credit Cards Fan Column */}
        <Card
          float={false}
          className="motion-stagger flex flex-col justify-between p-5 lg:col-span-7"
          style={{ '--stagger-index': 4 } as React.CSSProperties}
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-medium tracking-tight">Credit Cards</h2>
              <p className="text-xs text-muted-foreground">
                {cardViewMode === 'fan'
                  ? 'Scroll or hover to cycle · click the front card to open'
                  : 'All cards at a glance · click any card to open details'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex items-center rounded-[var(--radius-control)] border border-border bg-card-elevated p-0.5">
                <button
                  type="button"
                  onClick={() => setCardViewMode('fan')}
                  title="Fan view"
                  aria-label="Fan view"
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-[calc(var(--radius-control)-2px)] transition-colors cursor-pointer',
                    cardViewMode === 'fan'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Layers className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
                <button
                  type="button"
                  onClick={() => setCardViewMode('list')}
                  title="List view"
                  aria-label="List view"
                  className={cn(
                    'flex h-7 w-7 items-center justify-center rounded-[calc(var(--radius-control)-2px)] transition-colors cursor-pointer',
                    cardViewMode === 'list'
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <List className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
            </div>
          </div>

          {creditCards.length === 0 ? (
            <div className="py-16 text-center">
              <p className="text-xs text-muted-foreground">No credit cards added yet.</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => onNavigate('settings')}
              >
                Add a Credit Card
              </Button>
            </div>
          ) : cardViewMode === 'list' ? (
            <div className="mt-4 space-y-2.5">
              {creditCards.map((card) => {
                const balNum = Number(card.currentBalance ?? '0');
                const owedNum = balNum < 0 ? Math.abs(balNum) : 0;
                const limitNum = card.creditLimit ? Number(card.creditLimit) : 0;
                const utilPct = limitNum > 0 ? Math.min(100, (owedNum / limitNum) * 100) : 0;
                return (
                  <button
                    key={card.account}
                    type="button"
                    onClick={() => setSelectedAccountPath(card.account)}
                    className="float-mini group flex w-full items-center justify-between gap-4 rounded-[var(--radius)] border border-border bg-card-elevated p-3.5 text-left hover:border-border-strong cursor-pointer"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <BrandLogo
                        institution={card.institution}
                        label={card.label}
                        kind="credit_card"
                        size="md"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{card.label}</div>
                        <div className="font-mono text-[10.5px] text-muted-foreground">
                          {card.institution || 'Credit Card'}
                          {card.last4 ? ` · •••• ${card.last4}` : ''}
                          {card.dueDay ? ` · Due ${formatOrdinal(Number(card.dueDay))}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-4">
                      {limitNum > 0 && (
                        <div className="hidden w-24 sm:block">
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                utilPct >= 75 ? 'bg-outflow' : 'bg-accent',
                              )}
                              style={{ width: `${Math.max(utilPct, owedNum > 0 ? 4 : 0)}%` }}
                            />
                          </div>
                          <div className="mt-0.5 text-right font-mono text-[9.5px] text-muted-foreground">
                            {utilPct.toFixed(0)}% used
                          </div>
                        </div>
                      )}
                      <div className="text-right">
                        <div className="kpi-value text-sm text-outflow">
                          {owedNum.toFixed(2)}
                        </div>
                        <div className="font-mono text-[10px] text-muted-foreground">
                          {card.currency}
                        </div>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <>
              {(() => {
                const CARD_H = 192;
                const STEP_DEG = 9;
                const STEP_Y = 30;
                const maxSteps = Math.max(1, creditCards.length - 1);
                // Fixed height so switching active card NEVER shifts surrounding layout
                const stageHeight = CARD_H + maxSteps * 64 + 32;
                return (
                  <div
                    ref={cardDeckRef}
                    className="relative flex items-center justify-center overflow-hidden px-4 py-2 overscroll-contain"
                    style={{ height: `${stageHeight}px` }}
                  >
                    <div
                      className="relative w-full max-w-[324px] -translate-x-2"
                      style={{ height: `${CARD_H}px` }}
                    >
                      {creditCards.map((card, idx) => {
                        const isActive = idx === safeCardIdx;
                        const delta = idx - safeCardIdx;
                        const rot = delta * STEP_DEG;
                        const ty = delta * STEP_Y;
                        const tx = Math.abs(delta) * 8;
                        const scale = isActive
                          ? 1
                          : Math.max(0.86, 0.96 - Math.abs(delta) * 0.03);
                        const zIndex = isActive ? 30 : 20 - Math.abs(delta);
                        const balNum = Number(card.currentBalance ?? '0');
                        const owedStr = balNum < 0 ? Math.abs(balNum).toFixed(2) : '0.00';

                        return (
                          <button
                            key={card.account}
                            type="button"
                            onClick={() => {
                              if (isActive) {
                                setSelectedAccountPath(card.account);
                              } else {
                                setActiveCardIdx(idx);
                              }
                            }}
                            className="absolute inset-0 w-full cursor-pointer text-left focus:outline-none"
                            style={{
                              height: `${CARD_H}px`,
                              transform: `translate3d(${tx}px, ${ty}px, 0) rotate(${rot}deg) scale(${scale})`,
                              transformOrigin: '6% 50%',
                              transition:
                                'transform 300ms var(--ease-editorial), opacity 220ms ease',
                              zIndex,
                              opacity: isActive ? 1 : Math.max(0.72, 0.9 - Math.abs(delta) * 0.06),
                              willChange: 'transform, opacity',
                            }}
                            aria-label={`Open ${card.label}`}
                          >
                            <PaymentCardVisual
                              label={card.label}
                              kind="credit_card"
                              currency={card.currency}
                              institution={card.institution}
                              last4={card.last4}
                              balance={owedStr}
                              creditLimit={card.creditLimit}
                              cardStyle={card.cardStyle}
                              className={cn(
                                'h-full',
                                isActive
                                  ? 'shadow-2xl border-white/18'
                                  : 'shadow-md border-white/10',
                              )}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {creditCards.length > 1 && (
                <div className="mb-3 flex flex-wrap items-center justify-center gap-1.5">
                  {creditCards.map((card, idx) => (
                    <button
                      key={card.account}
                      type="button"
                      onClick={() => setActiveCardIdx(idx)}
                      className={cn(
                        'rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-all cursor-pointer',
                        idx === safeCardIdx
                          ? 'border-border-strong bg-card-elevated text-foreground'
                          : 'border-transparent text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {card.institution || card.label.split(' ')[0]} ··{card.last4 || '••••'}
                    </button>
                  ))}
                </div>
              )}

              {activeCard && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] bg-card-elevated p-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <BrandLogo
                      institution={activeCard.institution}
                      label={activeCard.label}
                      kind="credit_card"
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{activeCard.label}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">
                        Owed{' '}
                        <span className="text-outflow">
                          {Number(activeCard.currentBalance ?? '0') < 0
                            ? Math.abs(Number(activeCard.currentBalance ?? '0')).toFixed(2)
                            : '0.00'}{' '}
                          {activeCard.currency}
                        </span>
                        {activeCard.dueDay ? ` · Due ${formatOrdinal(Number(activeCard.dueDay))}` : ''}
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => setSelectedAccountPath(activeCard.account)}
                  >
                    Open Card <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </>
          )}
        </Card>

        {/* Checking & Other Accounts Column */}
        <div className="space-y-4 lg:col-span-5">
          <Card
            className="motion-stagger p-5"
            style={{ '--stagger-index': 5 } as React.CSSProperties}
          >
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-[15px] font-medium tracking-tight">Checking &amp; Savings</h2>
              <span className="font-mono text-[10.5px] text-muted-foreground">
                {bankAccounts.length}
              </span>
            </div>

            {bankAccounts.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                No bank accounts yet.
              </div>
            ) : (
              <div className="space-y-2">
                {bankAccounts.map((acc) => {
                  const bal = acc.currentBalance ?? '0.00';
                  const isNeg = Number(bal) < 0;
                  return (
                    <button
                      key={acc.account}
                      type="button"
                      onClick={() => setSelectedAccountPath(acc.account)}
                      className="float-mini group flex w-full items-center justify-between gap-3 rounded-[12px] border border-transparent bg-card-elevated p-3 text-left hover:border-border-strong cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <BrandLogo
                          institution={acc.institution}
                          label={acc.label}
                          kind={acc.kind}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{acc.label}</div>
                          <div className="font-mono text-[10.5px] text-muted-foreground">
                            {KIND_LABELS[acc.kind]}
                            {acc.last4 ? ` · ••${acc.last4}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <div
                            className={cn(
                              'kpi-value text-sm',
                              isNeg ? 'text-outflow' : 'text-foreground',
                            )}
                          >
                            {bal}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {acc.currency}
                          </div>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          {otherAccounts.length > 0 && (
            <Card
              className="motion-stagger p-5"
              style={{ '--stagger-index': 6 } as React.CSSProperties}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Wallets, Cash &amp; Other</h2>
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {otherAccounts.length}
                </span>
              </div>
              <div className="space-y-2">
                {otherAccounts.map((acc) => {
                  const bal = acc.currentBalance ?? '0.00';
                  const isNeg = Number(bal) < 0;
                  return (
                    <button
                      key={acc.account}
                      type="button"
                      onClick={() => setSelectedAccountPath(acc.account)}
                      className="float-mini group flex w-full items-center justify-between gap-3 rounded-[12px] border border-transparent bg-card-elevated p-3 text-left hover:border-border-strong cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <BrandLogo
                          institution={acc.institution}
                          label={acc.label}
                          kind={acc.kind}
                          size="md"
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium">{acc.label}</div>
                          <div className="font-mono text-[10.5px] text-muted-foreground">
                            {KIND_LABELS[acc.kind]}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="text-right">
                          <div
                            className={cn(
                              'kpi-value text-sm',
                              isNeg ? 'text-outflow' : 'text-foreground',
                            )}
                          >
                            {bal}
                          </div>
                          <div className="font-mono text-[10px] text-muted-foreground">
                            {acc.currency}
                          </div>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-foreground" />
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Funds & Logical Buckets */}
      <Card
        className="motion-stagger p-5"
        style={{ '--stagger-index': 7 } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <PiggyBank className="h-4 w-4 text-inflow" strokeWidth={1.75} />
              <h2 className="text-[15px] font-medium tracking-tight">Funds</h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Click any fund to see what it&apos;s for and every contribution or draw.
            </p>
          </div>
          {!addingFund ? (
            <Button variant="outline" size="sm" onClick={() => setAddingFund(true)}>
              <Plus className="h-3.5 w-3.5" /> New Fund
            </Button>
          ) : (
            <form onSubmit={handleCreateFund} className="flex items-center gap-2">
              <Input
                className="h-8 w-44"
                placeholder="e.g. Holiday, Car Service"
                value={newFundName}
                autoFocus
                onChange={(e) => setNewFundName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setAddingFund(false);
                    setNewFundName('');
                  }
                }}
              />
              <Button type="submit" size="sm">
                Create
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setAddingFund(false);
                  setNewFundName('');
                }}
              >
                Cancel
              </Button>
            </form>
          )}
        </div>

        {funds.length === 0 ? (
          <div className="mt-4 rounded-[12px] border border-dashed border-border bg-muted/20 py-8 text-center text-xs text-muted-foreground">
            No funds yet. Add a fund like <strong>Holiday</strong> or <strong>Car Service</strong>{' '}
            to separate savings from your monthly spending budget.
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {funds.map((f) => {
              const contrib = Math.max(0, Number(f.contributed));
              const bal = Number(f.balance);
              const pctRemaining =
                contrib > 0 ? Math.min(100, Math.max(0, (bal / contrib) * 100)) : bal > 0 ? 100 : 0;
              return (
                <button
                  key={`${f.fund}-${f.currency}`}
                  type="button"
                  onClick={() => setSelectedFund(f)}
                  className="float-mini group/fund flex w-full flex-col justify-between gap-3 rounded-[14px] border border-border bg-card-elevated p-4 text-left hover:border-border-strong cursor-pointer"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-sm font-medium">{f.label}</span>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-0 transition-all duration-150 group-hover/fund:translate-x-0.5 group-hover/fund:-translate-y-0.5 group-hover/fund:opacity-100" />
                      </div>
                      <div className="font-mono text-[10.5px] text-muted-foreground">
                        {f.txCount} {f.txCount === 1 ? 'entry' : 'entries'}
                        {f.lastActivity ? ` · ${f.lastActivity}` : ''}
                      </div>
                    </div>
                    <Badge variant="secondary" className="font-mono text-[10px]">
                      {f.currency}
                    </Badge>
                  </div>

                  <div>
                    <div
                      className={cn(
                        'kpi-value text-xl',
                        bal < 0 ? 'text-outflow' : bal > 0 ? 'text-inflow' : 'text-muted-foreground',
                      )}
                    >
                      {f.balance}
                    </div>
                    <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className={cn(
                          'progress-fill h-full rounded-full',
                          bal < 0 ? 'bg-outflow' : 'bg-accent',
                        )}
                        style={{ width: `${Math.max(pctRemaining, bal > 0 ? 4 : 0)}%` }}
                      />
                    </div>
                    <div className="mt-1.5 flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
                      <span>Saved {f.contributed}</span>
                      <span>Drawn {f.drawn}</span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Card>

      {/* Owed to You / Receivables */}
      {receivables.length > 0 && (
        <Card
          className="motion-stagger p-5"
          style={{ '--stagger-index': 8 } as React.CSSProperties}
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-accent" strokeWidth={1.75} />
              <h2 className="text-[15px] font-medium tracking-tight">Owed to You</h2>
            </div>
            <Badge variant="secondary" className="font-mono text-[10px]">
              {receivables.length} open
            </Badge>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {receivables.map((item) => {
              const isSettling = settling?.account === item.account;
              return (
                <div
                  key={`${item.account}-${item.currency}`}
                  className="float-mini flex flex-col justify-between gap-3 rounded-[var(--radius)] border border-border bg-card-elevated p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium">{item.label}</div>
                      <div className="font-mono text-[10.5px] text-muted-foreground">
                        {item.txCount} {item.txCount === 1 ? 'entry' : 'entries'}
                        {item.lastActivity ? ` · ${item.lastActivity}` : ''}
                      </div>
                    </div>
                    <span className="kpi-value text-lg text-inflow">
                      {item.balance}
                      <span className="ml-1 text-[10px] font-normal text-muted-foreground">
                        {item.currency}
                      </span>
                    </span>
                  </div>

                  {isSettling ? (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={settleInto}
                        onChange={(e) => setSettleInto(e.target.value)}
                        className="h-7 min-w-0 flex-1 rounded-[var(--radius-control)] border border-border bg-card px-2 text-[11px] text-foreground focus:outline-none"
                      >
                        {accounts
                          .filter((a) => a.kind !== 'credit_card')
                          .map((a) => (
                            <option key={a.account} value={a.account}>
                              {a.label}
                            </option>
                          ))}
                      </select>
                      <Button size="sm" onClick={() => void handleSettleReceivable(item)}>
                        Confirm
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setSettling(null)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() => setSettling(item)}
                    >
                      Mark Paid Back
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      <FundDetailDrawer
        fund={selectedFund}
        refreshToken={refreshToken}
        onClose={() => setSelectedFund(null)}
        onOpenQuickEntry={onOpenQuickEntry}
      />
    </div>
  );
};
