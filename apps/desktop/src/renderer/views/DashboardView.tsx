import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Landmark,
  PiggyBank,
  Wallet,
} from 'lucide-react';
import { formatPeriodLabel, shiftPeriod } from '@mydas/module-planning';
import { COMMON_CURRENCIES } from '@mydas/module-tracking';
import type {
  AccountDefinition,
  BudgetVsActualRow,
  CategoryBreakdownRow,
  DashboardKpis,
  LedgerEntryRow,
  MonthlyCashflowRow,
} from '@mydas/sdk';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn, formatCategoryLabel } from '@/lib/utils';
import { mydas } from '../api';
import { CashflowChart, SpendingDonutChart } from '../components/Charts';

interface DashboardViewProps {
  period: string;
  onChangePeriod: (p: string) => void;
  currency: string;
  onChangeCurrency: (c: string) => void;
  refreshToken: number;
  onOpenQuickEntry: () => void;
  onNavigate: (tab: 'dashboard' | 'tracking' | 'budgeting' | 'settings') => void;
}

function accountIcon(kind: AccountDefinition['kind']) {
  switch (kind) {
    case 'credit_card':
      return <CreditCard className="h-3.5 w-3.5" strokeWidth={1.75} />;
    case 'savings':
      return <PiggyBank className="h-3.5 w-3.5" strokeWidth={1.75} />;
    case 'ewallet':
    case 'cash':
      return <Wallet className="h-3.5 w-3.5" strokeWidth={1.75} />;
    default:
      return <Landmark className="h-3.5 w-3.5" strokeWidth={1.75} />;
  }
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  period,
  onChangePeriod,
  currency,
  onChangeCurrency,
  refreshToken,
  onNavigate,
}) => {
  const [kpi, setKpi] = useState<DashboardKpis | null>(null);
  const [cashflow, setCashflow] = useState<MonthlyCashflowRow[]>([]);
  const [categories, setCategories] = useState<CategoryBreakdownRow[]>([]);
  const [budgets, setBudgets] = useState<BudgetVsActualRow[]>([]);
  const [recentEntries, setRecentEntries] = useState<LedgerEntryRow[]>([]);
  const [accounts, setAccounts] = useState<AccountDefinition[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const [kpiRes, cfRes, catRes, bRes, recentRes, accRes] = await Promise.all([
        mydas.queryView<DashboardKpis>('v_dashboard_kpis', { period, currency }),
        mydas.queryView<MonthlyCashflowRow>('v_monthly_cashflow', { currency }),
        mydas.queryView<CategoryBreakdownRow>('v_category_breakdown', { period, currency }),
        mydas.queryView<BudgetVsActualRow>('v_budget_vs_actual', { period, currency }),
        mydas.queryView<LedgerEntryRow>('v_ledger_entries', { limit: 5, offset: 0 }),
        mydas.queryView<AccountDefinition>('v_accounts'),
      ]);
      if (!active) return;
      setKpi(kpiRes.rows[0] ?? null);
      setCashflow(cfRes.rows);
      setCategories(catRes.rows);
      setBudgets(bRes.rows.filter((r) => r.section === 'expenses').slice(0, 5));
      setRecentEntries(recentRes.rows);
      setAccounts(accRes.rows.slice(0, 4));
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [period, currency, refreshToken]);

  const kpiCards = [
    {
      label: 'Net Cash Flow',
      value: kpi && Number(kpi.netCashFlow) > 0 ? `+${kpi.netCashFlow}` : (kpi?.netCashFlow ?? '0.00'),
      meta: `Income ${kpi?.income ?? '0.00'} ${currency}`,
      tone:
        kpi && Number(kpi.netCashFlow) > 0
          ? 'text-inflow'
          : kpi && Number(kpi.netCashFlow) < 0
            ? 'text-outflow'
            : 'text-muted-foreground',
      target: 'tracking' as const,
    },
    {
      label: 'Total Spent',
      value: kpi?.totalSpent ?? '0.00',
      meta: `${kpi?.transactionCount ?? 0} entries in ${period}`,
      tone: 'text-foreground',
      target: 'tracking' as const,
    },
    {
      label: 'Budget Remaining',
      value: kpi?.budgetRemaining ?? '0.00',
      meta: `of ${kpi?.totalBudgeted ?? '0.00'} ${currency} planned`,
      tone:
        kpi && Number(kpi.budgetRemaining) < 0
          ? 'text-outflow'
          : kpi && Number(kpi.budgetRemaining) > 0
            ? 'text-inflow'
            : 'text-muted-foreground',
      target: 'budgeting' as const,
    },
    {
      label: 'Savings Rate',
      value:
        kpi?.savingsRate !== null && kpi?.savingsRate !== undefined ? `${kpi.savingsRate}%` : '—',
      meta:
        kpi && kpi.unbudgetedCount > 0
          ? `${kpi.unbudgetedCount} unbudgeted categories`
          : 'All active categories tracked',
      tone: 'text-foreground',
      target: 'budgeting' as const,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatPeriodLabel(period)} · {currency}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex items-center rounded-full border border-border bg-card p-0.5">
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-full"
              onClick={() => onChangePeriod(shiftPeriod(period, -1))}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </Button>
            <span className="min-w-[82px] px-2 text-center font-mono text-xs tabular-nums">
              {period}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 rounded-full"
              onClick={() => onChangePeriod(shiftPeriod(period, 1))}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <Select value={currency} onValueChange={onChangeCurrency}>
            <SelectTrigger className="h-8 w-24 rounded-full bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COMMON_CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {loading && !kpi ? (
        <div className="py-20 text-center text-xs text-muted-foreground">Loading ledger views…</div>
      ) : (
        <>
          {/* Row 1: 4 Equal KPI Bento Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kpiCards.map((card) => (
              <Card key={card.label} className="p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-muted-foreground">
                    {card.label}
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigate(card.target)}
                    aria-label={`Open ${card.label}`}
                    className="flex h-7 w-7 items-center justify-center rounded-full bg-card-elevated text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground cursor-pointer"
                  >
                    <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
                <div className={cn('kpi-value mt-3 text-[28px] leading-8', card.tone)}>
                  {card.value}
                </div>
                <div className="mt-2 text-xs text-muted-foreground">{card.meta}</div>
              </Card>
            ))}
          </div>

          {/* Row 2: Asymmetric 7 / 5 Split — Cash Flow Gradient + Spending Donut */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-7">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-medium tracking-tight">Cash Flow</h2>
                  <p className="text-xs text-muted-foreground">
                    Inflows (lime) vs. outflows · dashed line shows average income
                  </p>
                </div>
                <span className="rounded-full bg-card-elevated px-2.5 py-1 font-mono text-[10.5px] text-muted-foreground">
                  {currency}
                </span>
              </div>
              <CashflowChart rows={cashflow} currency={currency} />
            </Card>

            <Card className="p-5 lg:col-span-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-[15px] font-medium tracking-tight">Total Spending</h2>
                  <p className="text-xs text-muted-foreground">Top categories in {period}</p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('budgeting')}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-card-elevated text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground cursor-pointer"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
              <SpendingDonutChart
                rows={categories}
                totalSpent={kpi?.totalSpent ?? '0.00'}
                currency={currency}
              />
            </Card>
          </div>

          {/* Row 3: 3-Column Utility Strip */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {/* Budget Progress */}
            <Card className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Budget Progress</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('budgeting')}
                  className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Plan →
                </button>
              </div>
              {budgets.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  No budgets planned for {period}.
                </div>
              ) : (
                <div className="space-y-3.5">
                  {budgets.map((b) => {
                    const pct = b.percentUsed !== null ? Math.min(100, Number(b.percentUsed)) : 0;
                    return (
                      <div key={b.category}>
                        <div className="mb-1.5 flex items-center justify-between text-xs">
                          <span className="truncate font-medium">
                            {formatCategoryLabel(b.category)}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                            {b.actual} / {b.budgeted}
                          </span>
                        </div>
                        <div className="h-2.5 w-full overflow-hidden rounded-full bg-card-elevated">
                          <div
                            className={cn(
                              'h-full rounded-full transition-all',
                              b.isOverBudget ? 'bg-outflow' : 'bg-accent',
                            )}
                            style={{ width: `${Math.max(pct, Number(b.actual) > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* Recent Ledger */}
            <Card className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Recent Ledger</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('tracking')}
                  className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  View all →
                </button>
              </div>
              {recentEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  No transactions yet.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recentEntries.map((entry) => {
                    const isInc = entry.entryType === 'Income';
                    const isExp = entry.entryType === 'Expenses';
                    const absAmt = Math.abs(Number(entry.primaryAmount)).toFixed(2);
                    return (
                      <div
                        key={entry.eventId}
                        className="flex items-center justify-between gap-3 rounded-md px-1.5 py-1 hover:bg-card-elevated transition-colors"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                              isInc
                                ? 'bg-inflow-subtle text-inflow'
                                : isExp
                                  ? 'bg-outflow-subtle text-outflow'
                                  : 'bg-card-elevated text-muted-foreground',
                            )}
                          >
                            {isInc ? (
                              <ArrowDownLeft className="h-3.5 w-3.5" />
                            ) : isExp ? (
                              <ArrowUpRight className="h-3.5 w-3.5" />
                            ) : (
                              <ArrowLeftRight className="h-3.5 w-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-medium">
                              {entry.payee || entry.categoryLabel}
                            </div>
                            <div className="font-mono text-[10.5px] text-muted-foreground">
                              {entry.categoryLabel} · {entry.date}
                            </div>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'ledger-amount shrink-0 text-xs',
                            isInc ? 'text-inflow' : isExp ? 'text-outflow' : 'text-muted-foreground',
                          )}
                        >
                          {isInc ? `+${absAmt}` : isExp ? `-${absAmt}` : absAmt}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* Accounts 2x2 Mini-Cards */}
            <Card className="p-5">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Accounts</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  Manage →
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {accounts.map((acc) => {
                  const bal = acc.currentBalance ?? '0.00';
                  const isNeg = Number(bal) < 0;
                  return (
                    <div
                      key={acc.account}
                      className="flex flex-col justify-between rounded-md bg-card-elevated p-3.5"
                    >
                      <div className="flex items-center justify-between text-muted-foreground">
                        {accountIcon(acc.kind)}
                        <span className="font-mono text-[10px]">
                          {acc.last4 ? `••${acc.last4}` : acc.currency}
                        </span>
                      </div>
                      <div className="mt-4">
                        <div className="truncate text-[11px] text-muted-foreground">{acc.label}</div>
                        <div
                          className={cn(
                            'kpi-value mt-0.5 text-sm',
                            isNeg ? 'text-outflow' : 'text-foreground',
                          )}
                        >
                          {bal}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
};
