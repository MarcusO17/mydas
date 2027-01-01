import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  CalendarRange,
  X,
} from 'lucide-react';
import { formatPeriodLabel, shiftPeriod } from '@mydas/module-planning';
import { classifyExpenseGroup } from '@mydas/module-planning';
import type {
  AccountDefinition,
  AnnualBudgetPlanResult,
  BudgetVsActualRow,
  CategoryBreakdownRow,
  DashboardKpis,
  LedgerEntryRow,
  MonthlyCashflowRow,
  StatementRecord,
} from '@mydas/sdk';
import { Card } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { cn, formatCategoryLabel } from '@/lib/utils';
import { mydas, peekCachedView } from '../api';
import {
  CashflowChart,
  DONUT_COLORS,
  SpendingDonutChart,
  type CategorySeriesData,
} from '../components/Charts';
import { MoneySankeyChart } from '../components/MoneySankeyChart';
import {
  DashboardCalendarView,
  SwipeViewToggle,
} from '../components/DashboardCalendarView';
import { BrandLogo } from '../components/PaymentCard';
import { resolveCardNetwork, resolvePaymentBrand } from '@/lib/payment-brands';

interface DashboardViewProps {
  period: string;
  onChangePeriod: (p: string) => void;
  currency: string;
  onChangeCurrency: (c: string) => void;
  includeRollover?: boolean;
  refreshToken: number;
  onOpenQuickEntry: () => void;
  onNavigate: (tab: 'dashboard' | 'tracking' | 'budgeting' | 'wallet' | 'settings') => void;
}

type TimeframePreset =
  | 'this_month'
  | 'last_month'
  | 'last_3m'
  | 'last_6m'
  | 'ytd'
  | 'this_year'
  | 'last_year'
  | 'all_time';

const TIMEFRAME_PRESETS: Array<{ value: TimeframePreset; label: string }> = [
  { value: 'this_month', label: 'This Month' },
  { value: 'last_month', label: 'Last Month' },
  { value: 'last_3m', label: 'Last 3 Months' },
  { value: 'last_6m', label: 'Last 6 Months' },
  { value: 'ytd', label: 'Year to Date' },
  { value: 'this_year', label: 'This Year' },
  { value: 'last_year', label: 'Last Year' },
  { value: 'all_time', label: 'All Time' },
];

interface ResolvedTimeframe {
  queryParams: { period?: string; startPeriod?: string; endPeriod?: string };
  label: string;
  shortLabel: string;
  cashflowParams: { startPeriod?: string; endPeriod?: string };
}

function resolveTimeframe(timeframe: string, basePeriod: string): ResolvedTimeframe {
  const year = basePeriod.slice(0, 4);
  const prevYear = String(Number(year) - 1);

  switch (timeframe) {
    case 'this_month':
      return {
        queryParams: { period: basePeriod },
        label: `This Month · ${formatPeriodLabel(basePeriod)}`,
        shortLabel: formatPeriodLabel(basePeriod),
        cashflowParams: { startPeriod: shiftPeriod(basePeriod, -5), endPeriod: basePeriod },
      };
    case 'last_month': {
      const m = shiftPeriod(basePeriod, -1);
      return {
        queryParams: { period: m },
        label: `Last Month · ${formatPeriodLabel(m)}`,
        shortLabel: formatPeriodLabel(m),
        cashflowParams: { startPeriod: shiftPeriod(m, -5), endPeriod: m },
      };
    }
    case 'last_3m': {
      const start = shiftPeriod(basePeriod, -2);
      return {
        queryParams: { startPeriod: start, endPeriod: basePeriod },
        label: `Last 3 Months · ${start} – ${basePeriod}`,
        shortLabel: 'Last 3 Months',
        cashflowParams: { startPeriod: shiftPeriod(basePeriod, -5), endPeriod: basePeriod },
      };
    }
    case 'last_6m': {
      const start = shiftPeriod(basePeriod, -5);
      return {
        queryParams: { startPeriod: start, endPeriod: basePeriod },
        label: `Last 6 Months · ${start} – ${basePeriod}`,
        shortLabel: 'Last 6 Months',
        cashflowParams: { startPeriod: start, endPeriod: basePeriod },
      };
    }
    case 'ytd': {
      const start = `${year}-01`;
      return {
        queryParams: { startPeriod: start, endPeriod: basePeriod },
        label: `Year to Date · ${start} – ${basePeriod}`,
        shortLabel: 'Year to Date',
        cashflowParams: { startPeriod: start, endPeriod: basePeriod },
      };
    }
    case 'this_year': {
      const start = `${year}-01`;
      const end = `${year}-12`;
      return {
        queryParams: { startPeriod: start, endPeriod: end },
        label: `This Year · ${year}`,
        shortLabel: year,
        cashflowParams: { startPeriod: start, endPeriod: end },
      };
    }
    case 'last_year': {
      const start = `${prevYear}-01`;
      const end = `${prevYear}-12`;
      return {
        queryParams: { startPeriod: start, endPeriod: end },
        label: `Last Year · ${prevYear}`,
        shortLabel: prevYear,
        cashflowParams: { startPeriod: start, endPeriod: end },
      };
    }
    case 'all_time':
      return {
        queryParams: { startPeriod: '0000-01', endPeriod: '9999-12' },
        label: 'All Time',
        shortLabel: 'All Time',
        cashflowParams: {},
      };
    default: {
      // Specific month YYYY-MM
      const target = timeframe.startsWith('month:') ? timeframe.slice(6) : basePeriod;
      return {
        queryParams: { period: target },
        label: formatPeriodLabel(target),
        shortLabel: formatPeriodLabel(target),
        cashflowParams: { startPeriod: shiftPeriod(target, -5), endPeriod: target },
      };
    }
  }
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  period,
  onChangePeriod,
  currency,
  onChangeCurrency: _onChangeCurrency,
  includeRollover = false,
  refreshToken,
  onOpenQuickEntry,
  onNavigate,
}) => {
  const [timeframe, setTimeframe] = useState<string>('this_month');
  const [viewMode, setViewMode] = useState<'bento' | 'calendar'>('bento');
  const [displayedMode, setDisplayedMode] = useState<'bento' | 'calendar'>('bento');
  const [swapPhase, setSwapPhase] = useState<'idle' | 'out' | 'in'>('idle');
  const [swapDir, setSwapDir] = useState<'forward' | 'back'>('forward');
  const [availablePeriods, setAvailablePeriods] = useState<string[]>(
    () => peekCachedView<string>('v_periods')?.rows ?? [],
  );

  // Smooth directional flip/fade transition matching the swipe toggle
  const switchViewMode = (next: 'bento' | 'calendar') => {
    if (next === viewMode) return;
    setSwapDir(next === 'calendar' ? 'forward' : 'back');
    setViewMode(next);
    setSwapPhase('out');
  };

  useEffect(() => {
    if (swapPhase !== 'out') return;
    const t = window.setTimeout(() => {
      setDisplayedMode(viewMode);
      setSwapPhase('in');
    }, 185);
    return () => window.clearTimeout(t);
  }, [swapPhase, viewMode]);

  useEffect(() => {
    if (swapPhase !== 'in') return;
    const t = window.setTimeout(() => {
      setSwapPhase('idle');
    }, 330);
    return () => window.clearTimeout(t);
  }, [swapPhase]);

  // Flip between Bento Overview and Calendar View with the `C` key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        switchViewMode(viewMode === 'bento' ? 'calendar' : 'bento');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewMode]);

  const resolved = useMemo(() => resolveTimeframe(timeframe, period), [timeframe, period]);

  const [kpi, setKpi] = useState<DashboardKpis | null>(
    () =>
      peekCachedView<DashboardKpis>('v_dashboard_kpis', {
        ...resolved.queryParams,
        currency,
      })?.rows[0] ?? null,
  );
  const [cashflow, setCashflow] = useState<MonthlyCashflowRow[]>(
    () =>
      peekCachedView<MonthlyCashflowRow>('v_monthly_cashflow', {
        ...resolved.cashflowParams,
        currency,
      })?.rows ?? [],
  );
  const [categories, setCategories] = useState<CategoryBreakdownRow[]>(
    () =>
      peekCachedView<CategoryBreakdownRow>('v_category_breakdown', {
        ...resolved.queryParams,
        currency,
      })?.rows ?? [],
  );
  const [budgets, setBudgets] = useState<BudgetVsActualRow[]>(
    () =>
      peekCachedView<BudgetVsActualRow>('v_budget_vs_actual', {
        ...resolved.queryParams,
        currency,
      })
        ?.rows.filter((r) => r.section === 'expenses')
        .slice(0, 5) ?? [],
  );
  const [recentEntries, setRecentEntries] = useState<LedgerEntryRow[]>(
    () =>
      peekCachedView<LedgerEntryRow>('v_ledger_entries', { limit: 5, offset: 0 })?.rows ?? [],
  );
  const [cashflowEntries, setCashflowEntries] = useState<LedgerEntryRow[]>(
    () =>
      peekCachedView<LedgerEntryRow>('v_ledger_entries', {
        ...resolved.cashflowParams,
        limit: 2000,
        offset: 0,
      })?.rows ?? [],
  );
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [hoveredCategory, setHoveredCategory] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'sankey' | 'trend'>('sankey');
  const [donutMode, setDonutMode] = useState<'categories' | 'groups'>('categories');
  const [budgetPlan, setBudgetPlan] = useState<AnnualBudgetPlanResult | null>(null);
  const [accounts, setAccounts] = useState<AccountDefinition[]>(
    () => peekCachedView<AccountDefinition>('v_accounts')?.rows.slice(0, 4) ?? [],
  );
  const [allAccounts, setAllAccounts] = useState<AccountDefinition[]>(
    () => peekCachedView<AccountDefinition>('v_accounts')?.rows ?? [],
  );
  const currentMonth = useMemo(() => new Date().toISOString().slice(0, 7), []);
  const [attachedAccounts, setAttachedAccounts] = useState<Set<string>>(() => {
    const cached = peekCachedView<StatementRecord>('v_statements', { period: new Date().toISOString().slice(0, 7) });
    return new Set(cached?.rows.map((r) => r.account.toLowerCase()) ?? []);
  });
  const [statementAlertDismissed, setStatementAlertDismissed] = useState<boolean>(() => {
    try {
      return (
        window.localStorage.getItem(`mydas.dismissedStatementAlert.${new Date().toISOString().slice(0, 7)}`) === '1'
      );
    } catch {
      return false;
    }
  });
  const [showColdLoader, setShowColdLoader] = useState(false);

  useEffect(() => {
    let active = true;
    const loaderTimer = window.setTimeout(() => {
      if (active) setShowColdLoader(true);
    }, 160);
    const load = async () => {
      const [kpiRes, cfRes, catRes, bRes, recentRes, cfEntriesRes, accRes, periodsRes, stmtsRes, planRes] =
        await Promise.all([
          mydas.queryView<DashboardKpis>('v_dashboard_kpis', {
            ...resolved.queryParams,
            currency,
          }),
          mydas.queryView<MonthlyCashflowRow>('v_monthly_cashflow', {
            ...resolved.cashflowParams,
            currency,
          }),
          mydas.queryView<CategoryBreakdownRow>('v_category_breakdown', {
            ...resolved.queryParams,
            currency,
          }),
          mydas.queryView<BudgetVsActualRow>('v_budget_vs_actual', {
            ...resolved.queryParams,
            currency,
          }),
          mydas.queryView<LedgerEntryRow>('v_ledger_entries', { limit: 5, offset: 0 }),
          mydas.queryView<LedgerEntryRow>('v_ledger_entries', {
            ...resolved.cashflowParams,
            limit: 2000,
            offset: 0,
          }),
          mydas.queryView<AccountDefinition>('v_accounts'),
          mydas.queryView<string>('v_periods'),
          mydas.queryView<StatementRecord>('v_statements', { period: currentMonth }),
          mydas.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
            year: currentMonth.slice(0, 4),
            currency,
          }),
        ]);
      if (!active) return;
      window.clearTimeout(loaderTimer);
      setKpi(kpiRes.rows[0] ?? null);
      setCashflow(cfRes.rows);
      setCategories(catRes.rows);
      setBudgets(bRes.rows.filter((r) => r.section === 'expenses').slice(0, 5));
      setRecentEntries(recentRes.rows);
      setCashflowEntries(cfEntriesRes.rows);
      setAccounts(accRes.rows.slice(0, 4));
      setAllAccounts(accRes.rows);
      setAvailablePeriods(periodsRes.rows);
      setAttachedAccounts(new Set(stmtsRes.rows.map((r) => r.account.toLowerCase())));
      setBudgetPlan(planRes.rows[0] ?? null);
      setShowColdLoader(false);
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(loaderTimer);
    };
  }, [resolved, currency, refreshToken]);

  const handleTimeframeChange = (next: string) => {
    setTimeframe(next);
    if (next.startsWith('month:')) {
      onChangePeriod(next.slice(6));
    } else if (next === 'this_month') {
      onChangePeriod(new Date().toISOString().slice(0, 7));
    }
  };

  const activeCategoryKey = hoveredCategory ?? selectedCategory;
  const activeCategorySeries = useMemo<CategorySeriesData | null>(() => {
    if (!activeCategoryKey) return null;
    const catIdx = categories.findIndex((c) => c.category === activeCategoryKey);
    const color = DONUT_COLORS[(catIdx >= 0 ? catIdx : 0) % DONUT_COLORS.length];
    const targetLower = activeCategoryKey.trim().toLowerCase();

    const periods = cashflow.map((r) => r.period);
    const totalsByPeriod = new Map<string, number>(periods.map((p) => [p, 0]));
    for (const entry of cashflowEntries) {
      if (entry.isVoided) continue;
      if (entry.primaryCurrency && entry.primaryCurrency !== currency) continue;
      if (entry.primaryAccount.toLowerCase() !== targetLower) continue;
      const amt = Math.abs(Number(entry.primaryAmount) || 0);
      totalsByPeriod.set(entry.period, (totalsByPeriod.get(entry.period) ?? 0) + amt);
    }

    const sortedPeriods = Array.from(totalsByPeriod.keys()).sort();
    return {
      category: activeCategoryKey,
      label: formatCategoryLabel(activeCategoryKey),
      color,
      points: sortedPeriods.map((p) => ({ period: p, amount: totalsByPeriod.get(p) ?? 0 })),
    };
  }, [activeCategoryKey, categories, cashflow, cashflowEntries, currency]);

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
      meta: `${kpi?.transactionCount ?? 0} entries · ${resolved.shortLabel}`,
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

  const statementAccounts = useMemo(
    () =>
      allAccounts.filter(
        (a) =>
          (a.kind === 'credit_card' ||
            a.kind === 'checking' ||
            a.kind === 'savings' ||
            a.kind === 'ewallet') &&
          !attachedAccounts.has(a.account.toLowerCase()),
      ),
    [allAccounts, attachedAccounts],
  );

  const dismissStatementAlert = () => {
    setStatementAlertDismissed(true);
    try {
      window.localStorage.setItem(`mydas.dismissedStatementAlert.${currentMonth}`, '1');
    } catch {
      // ignore storage errors
    }
  };

  return (
    <div className="space-y-3.5 2xl:space-y-4">
      {/* Header Row */}
      <div
        className="motion-stagger flex flex-wrap items-end justify-between gap-3 pb-0.5"
        style={{ '--stagger-index': 0 } as React.CSSProperties}
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {resolved.label} · {currency}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Select value={timeframe} onValueChange={handleTimeframeChange}>
            <SelectTrigger className="h-8 min-w-[168px] rounded-full bg-card px-3">
              <div className="flex items-center gap-2">
                <CalendarRange className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
                <SelectValue />
              </div>
            </SelectTrigger>
            <SelectContent className="max-h-80">
              {TIMEFRAME_PRESETS.map((preset) => (
                <SelectItem key={preset.value} value={preset.value}>
                  {preset.label}
                </SelectItem>
              ))}
              {availablePeriods.length > 0 && (
                <>
                  <div className="my-1 border-t border-border px-2 pt-1.5 pb-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                    Months
                  </div>
                  {availablePeriods.map((p) => (
                    <SelectItem key={p} value={`month:${p}`}>
                      <span className="font-mono tabular-nums">{p}</span>
                      <span className="ml-2 text-muted-foreground">
                        {formatPeriodLabel(p)}
                      </span>
                    </SelectItem>
                  ))}
                </>
              )}
            </SelectContent>
          </Select>

          <SwipeViewToggle mode={viewMode} onChange={switchViewMode} />
        </div>
      </div>

      {/* Dismissible Monthly Statement Upload Reminder */}
      {!statementAlertDismissed && statementAccounts.length > 0 && (
        <div
          role="status"
          className="motion-stagger flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius)] border border-caution/30 bg-caution-subtle px-4 py-2.5 text-xs"
          style={{ '--stagger-index': 1 } as React.CSSProperties}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Bell className="h-3.5 w-3.5 shrink-0 text-caution" strokeWidth={1.75} />
            <span className="truncate text-foreground">
              <strong className="font-semibold">Statements due ({currentMonth}):</strong>{' '}
              <span className="text-muted-foreground">
                {statementAccounts
                  .slice(0, 3)
                  .map((a) => a.label)
                  .join(', ')}
                {statementAccounts.length > 3
                  ? ` +${statementAccounts.length - 3} more`
                  : ''}
              </span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => onNavigate('wallet')}
              className="group/link inline-flex items-center gap-1 rounded-full bg-card/80 px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-card cursor-pointer"
            >
              <span>Open Wallet</span>
              <span className="transition-transform duration-150 group-hover/link:translate-x-0.5">
                →
              </span>
            </button>
            <button
              type="button"
              onClick={dismissStatementAlert}
              aria-label="Dismiss statement reminder"
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card/80 hover:text-foreground cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {!kpi && showColdLoader ? (
        <div className="py-20 text-center text-xs text-muted-foreground">Loading ledger views…</div>
      ) : (
        <>
          {/* Row 1: 4 Equal KPI Bento Cards */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4 2xl:gap-4">
            {kpiCards.map((card, idx) => (
              <div
                key={card.label}
                className="motion-stagger relative"
                style={{ '--stagger-index': idx + 1 } as React.CSSProperties}
              >
                <Card className="card-bite-mask h-full p-4 pr-12 xl:p-5 xl:pr-14">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-muted-foreground">
                      {card.label}
                    </span>
                  </div>
                  <div
                    key={`${timeframe}-${currency}-${card.value}`}
                    className={cn('motion-value kpi-value mt-3 text-[28px] leading-8', card.tone)}
                  >
                    {card.value}
                  </div>
                  <div className="mt-2 text-xs text-muted-foreground">{card.meta}</div>
                </Card>
                <button
                  type="button"
                  onClick={() => onNavigate(card.target)}
                  aria-label={`Open ${card.label}`}
                  className="gold-arrow-btn group/arrow flex items-center justify-center cursor-pointer"
                >
                  <ArrowUpRight
                    className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-editorial)] group-hover/arrow:translate-x-[1px] group-hover/arrow:-translate-y-[1px]"
                    strokeWidth={2.25}
                  />
                </button>
              </div>
            ))}
          </div>

          {/* Swap Region: Bento Overview ↔ Full Monthly Calendar */}
          <div
            className={cn(
              'swap-stage',
              swapPhase === 'out'
                ? swapDir === 'forward'
                  ? 'swap-out-left'
                  : 'swap-out-right'
                : swapPhase === 'in'
                  ? swapDir === 'forward'
                    ? 'swap-in-right'
                    : 'swap-in-left'
                  : '',
            )}
          >
            {displayedMode === 'calendar' ? (
              <DashboardCalendarView
                period={period}
                currency={currency}
                accounts={allAccounts}
                refreshToken={refreshToken}
                onChangePeriod={onChangePeriod}
                onOpenQuickEntry={onOpenQuickEntry}
                onNavigateWallet={() => onNavigate('wallet')}
              />
            ) : (
              <div className="space-y-3.5 2xl:space-y-4">
                {/* Row 2: Responsive Asymmetric Split — Cash Flow Gradient + Spending Donut */}
                <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 2xl:gap-4">
            <Card
              className="motion-stagger p-4 xl:p-5 lg:col-span-7 2xl:col-span-8"
              style={{ '--stagger-index': 5 } as React.CSSProperties}
            >
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[15px] font-medium tracking-tight">
                    {chartMode === 'sankey'
                      ? 'Money Flow'
                      : activeCategorySeries
                        ? activeCategorySeries.label
                        : 'Cash Flow'}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {chartMode === 'sankey'
                      ? `Where money comes in & goes out · ${resolved.shortLabel}`
                      : activeCategorySeries
                        ? `Monthly spending trend · ${currency}`
                        : 'Income vs. expenses · hover or click a category to inspect'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {chartMode === 'trend' && selectedCategory && (
                    <button
                      type="button"
                      onClick={() => setSelectedCategory(null)}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-card-elevated px-2.5 py-1 text-[10.5px] font-medium text-foreground transition-colors hover:border-border-strong cursor-pointer"
                    >
                      <span>Show all</span>
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  <div className="inline-flex rounded-full border border-border bg-card-elevated p-0.5 text-[10.5px]">
                    {(
                      [
                        { id: 'sankey', label: 'Flow' },
                        { id: 'trend', label: 'Trend' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setChartMode(tab.id)}
                        className={cn(
                          'rounded-full px-2.5 py-0.5 font-medium transition-colors cursor-pointer',
                          chartMode === tab.id
                            ? 'bg-card text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground',
                        )}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {chartMode === 'sankey' ? (
                <MoneySankeyChart
                  entries={cashflowEntries}
                  currency={currency}
                  periodFilter={resolved.queryParams.period}
                  groupMode={donutMode}
                  budgetPlan={budgetPlan}
                  includeRollover={includeRollover}
                />
              ) : (
                <CashflowChart
                  rows={cashflow}
                  currency={currency}
                  categorySeries={activeCategorySeries}
                />
              )}
            </Card>

            <div
              className="motion-stagger relative lg:col-span-5 2xl:col-span-4"
              style={{ '--stagger-index': 6 } as React.CSSProperties}
            >
              <Card className="card-bite-mask h-full p-4 xl:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 pr-10">
                  <div>
                    <h2 className="text-[15px] font-medium tracking-tight">Total Spending</h2>
                    <p className="text-xs text-muted-foreground">
                      {donutMode === 'groups' ? 'By group' : 'Top categories'} · {resolved.shortLabel}
                    </p>
                  </div>
                  <div className="inline-flex rounded-full border border-border bg-card-elevated p-0.5 text-[10px]">
                    <button
                      type="button"
                      onClick={() => setDonutMode('categories')}
                      className={cn(
                        'rounded-full px-2 py-0.5 font-medium transition-colors cursor-pointer',
                        donutMode === 'categories'
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Items
                    </button>
                    <button
                      type="button"
                      onClick={() => setDonutMode('groups')}
                      className={cn(
                        'rounded-full px-2 py-0.5 font-medium transition-colors cursor-pointer',
                        donutMode === 'groups'
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      Groups
                    </button>
                  </div>
                </div>
                <SpendingDonutChart
                  rows={
                    donutMode === 'groups'
                      ? (() => {
                          const catGroupMap = new Map<string, string>();
                          const groupLabelMap = new Map<string, string>();
                          const groups = budgetPlan?.groupConfig.expenseGroups ?? [
                            { id: 'fixed', label: 'Fixed Commitments' },
                            { id: 'variable', label: 'Variable Lifestyle' },
                          ];
                          const validIds = new Set(groups.map((g) => g.id));
                          for (const g of groups) groupLabelMap.set(g.id, g.label);
                          for (const r of budgetPlan?.rows ?? []) {
                            if (r.groupId && validIds.has(r.groupId)) {
                              catGroupMap.set(r.category.toLowerCase(), r.groupId);
                            }
                          }
                          const totals = new Map<string, number>();
                          let grand = 0;
                          for (const c of categories) {
                            const lower = c.category.toLowerCase();
                            let gid = catGroupMap.get(lower);
                            if (!gid) {
                              const fallback = classifyExpenseGroup(lower);
                              gid = validIds.has(fallback) ? fallback : groups[0].id;
                            }
                            const amt = Math.abs(Number(c.amount) || 0);
                            totals.set(gid, (totals.get(gid) ?? 0) + amt);
                            grand += amt;
                          }
                          return Array.from(totals.entries())
                            .sort((a, b) => b[1] - a[1])
                            .map(([gid, amt]) => ({
                              period: resolved.queryParams.period ?? currentMonth,
                              category: `expenses:${groupLabelMap.get(gid) ?? gid}`,
                              currency,
                              amount: amt.toFixed(2),
                              sharePercent: grand > 0 ? ((amt / grand) * 100).toFixed(1) : '0.0',
                            }));
                        })()
                      : categories
                  }
                  totalSpent={kpi?.totalSpent ?? '0.00'}
                  currency={currency}
                  selectedCategory={donutMode === 'categories' ? selectedCategory : null}
                  onSelectCategory={donutMode === 'categories' ? setSelectedCategory : undefined}
                  onHoverCategory={donutMode === 'categories' ? setHoveredCategory : undefined}
                />
              </Card>
              <button
                type="button"
                onClick={() => onNavigate('budgeting')}
                aria-label="Open Total Spending"
                className="gold-arrow-btn group/arrow flex items-center justify-center cursor-pointer"
              >
                <ArrowUpRight
                  className="h-4 w-4 transition-transform duration-200 ease-[var(--ease-editorial)] group-hover/arrow:translate-x-[1px] group-hover/arrow:-translate-y-[1px]"
                  strokeWidth={2.25}
                />
              </button>
            </div>
          </div>

          {/* Row 3: 3-Column Utility Strip */}
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3 2xl:gap-4">
            {/* Budget Progress */}
            <Card
              className="motion-stagger p-4 xl:p-5"
              style={{ '--stagger-index': 7 } as React.CSSProperties}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Budget Progress</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('budgeting')}
                  className="group/link inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  <span>Plan</span>
                  <span className="transition-transform duration-200 ease-[var(--ease-editorial)] group-hover/link:translate-x-1">
                    →
                  </span>
                </button>
              </div>
              {budgets.length === 0 ? (
                categories.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    No category spending for {resolved.shortLabel}.
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {categories.slice(0, 5).map((cat, idx) => {
                      const topAmt = Math.max(1, Number(categories[0]?.amount) || 1);
                      const amt = Math.max(0, Number(cat.amount) || 0);
                      const pct = Math.min(100, (amt / topAmt) * 100);
                      const isSelected = selectedCategory === cat.category;
                      return (
                        <button
                          key={cat.category}
                          type="button"
                          onMouseEnter={() => setHoveredCategory(cat.category)}
                          onMouseLeave={() => setHoveredCategory(null)}
                          onClick={() =>
                            setSelectedCategory(isSelected ? null : cat.category)
                          }
                          className={cn(
                            'block w-full rounded-md px-1.5 py-0.5 -mx-1.5 text-left transition-colors hover:bg-card-elevated cursor-pointer',
                            isSelected && 'bg-card-elevated ring-1 ring-border-strong',
                          )}
                        >
                          <div className="mb-1.5 flex items-center justify-between text-xs">
                            <span className="truncate font-medium">
                              {formatCategoryLabel(cat.category)}
                            </span>
                            <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                              {cat.amount} · {cat.sharePercent}%
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-card-elevated">
                            <div
                              className="progress-fill h-full rounded-full"
                              style={{
                                width: `${Math.max(pct, amt > 0 ? 4 : 0)}%`,
                                backgroundColor: DONUT_COLORS[idx % DONUT_COLORS.length],
                                animationDelay: `${idx * 45}ms`,
                              }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )
              ) : (
                <div className="space-y-3.5">
                  {budgets.map((b, idx) => {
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
                              'progress-fill h-full rounded-full',
                              b.isOverBudget ? 'bg-outflow' : 'bg-accent',
                            )}
                            style={{
                              width: `${Math.max(pct, Number(b.actual) > 0 ? 4 : 0)}%`,
                              animationDelay: `${idx * 45}ms`,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>

            {/* Recent Ledger */}
            <Card
              className="motion-stagger p-4 xl:p-5"
              style={{ '--stagger-index': 8 } as React.CSSProperties}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Recent Ledger</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('tracking')}
                  className="group/link inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  <span>View all</span>
                  <span className="transition-transform duration-200 ease-[var(--ease-editorial)] group-hover/link:translate-x-1">
                    →
                  </span>
                </button>
              </div>
              {recentEntries.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  No transactions yet.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {recentEntries.map((entry) => {
                    const isInc = entry.entryType === 'Income';
                    const isExp = entry.entryType === 'Expenses';
                    const absAmt = Math.abs(Number(entry.primaryAmount)).toFixed(2);
                    return (
                      <div
                        key={entry.eventId}
                        className="group/row flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 transition-all duration-[180ms] ease-[var(--ease-editorial)] hover:translate-x-1 hover:bg-card-elevated"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-transform duration-[180ms] ease-[var(--ease-editorial)] group-hover/row:scale-105',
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
            <Card
              className="motion-stagger p-4 xl:p-5"
              style={{ '--stagger-index': 9 } as React.CSSProperties}
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-[15px] font-medium tracking-tight">Accounts</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('wallet')}
                  className="group/link inline-flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
                >
                  <span>Open wallet</span>
                  <span className="transition-transform duration-200 ease-[var(--ease-editorial)] group-hover/link:translate-x-1">
                    →
                  </span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {accounts.map((acc) => {
                  const bal = acc.currentBalance ?? '0.00';
                  const isNeg = Number(bal) < 0;
                  const isCard = acc.kind === 'credit_card';
                  const isCash = acc.kind === 'cash';
                  const isWallet = acc.kind === 'ewallet';
                  const isBank = acc.kind === 'checking' || acc.kind === 'savings';
                  const brand =
                    isCash || acc.kind === 'investment' || acc.kind === 'other'
                      ? null
                      : resolvePaymentBrand(acc.institution, acc.label);
                  const network = isCard ? resolveCardNetwork(acc.label, acc.institution) : null;
                  return (
                    <button
                      key={acc.account}
                      type="button"
                      onClick={() => onNavigate('wallet')}
                      className={cn(
                        'float-mini relative flex flex-col justify-between overflow-hidden border p-3.5 text-left hover:border-border-strong cursor-pointer',
                        isCard
                          ? 'rounded-[14px] border-black/15 dark:border-white/10 text-white shadow-sm'
                          : isCash
                            ? 'rounded-[10px] border-dashed border-inflow/35 bg-card-elevated'
                            : isWallet
                              ? 'rounded-[20px] border-border bg-card-elevated'
                              : 'rounded-[14px] border-transparent bg-card-elevated',
                      )}
                      style={
                        isCard
                          ? {
                              background:
                                brand?.gradient ??
                                'linear-gradient(135deg, #21242B 0%, #16181C 100%)',
                            }
                          : undefined
                      }
                    >
                      {isBank && (
                        <div
                          className="pointer-events-none absolute inset-x-0 top-0 h-1"
                          style={{
                            background:
                              brand?.gradient ??
                              'linear-gradient(90deg, var(--accent), var(--savings))',
                          }}
                        />
                      )}
                      <div className="flex items-center justify-between gap-1.5">
                        <BrandLogo
                          institution={acc.institution}
                          label={acc.label}
                          kind={acc.kind}
                          size="sm"
                        />
                        <div className="flex items-center gap-1.5">
                          {network?.iconUrl && (
                            <img
                              src={network.iconUrl}
                              alt={network.name}
                              draggable={false}
                              className="h-3.5 w-auto object-contain opacity-90"
                            />
                          )}
                          <span
                            className={cn(
                              'font-mono text-[10px]',
                              isCard ? 'text-white/65' : 'text-muted-foreground',
                            )}
                          >
                            {acc.last4 ? `••${acc.last4}` : acc.currency}
                          </span>
                        </div>
                      </div>
                      <div className="mt-4">
                        <div
                          className={cn(
                            'truncate text-[11px]',
                            isCard ? 'text-white/65' : 'text-muted-foreground',
                          )}
                        >
                          {acc.label}
                        </div>
                        <div
                          className={cn(
                            'kpi-value mt-0.5 text-sm',
                            isCard
                              ? isNeg
                                ? 'text-[#F68B96]'
                                : 'text-white'
                              : isNeg
                                ? 'text-outflow'
                                : 'text-foreground',
                          )}
                        >
                          {bal}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </Card>
          </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
