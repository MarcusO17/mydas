import type { AccountDefinition, AccountKind, LedgerEvent, NewLedgerEvent, Posting } from '@mydas/core';
import type {
  EntrySuggestion,
  PayeeCompletionOption,
  RankedCategoryPrediction,
  SuggestEntryInput,
  SuggestionSource,
} from '@mydas/store';

export type BudgetSection = 'income' | 'expenses' | 'savings';

export interface BudgetGroupItem {
  id: string;
  label: string;
  color?: string;
}

export interface BudgetGroupConfig {
  incomeLabel: string;
  incomeColor?: string;
  savingsLabel: string;
  savingsColor?: string;
  expenseGroups: BudgetGroupItem[];
  categoryLabels?: Record<string, string>;
}

export type WriteCommand =
  | {
      kind: 'record_transaction';
      date?: string;
      effectiveDate: string;
      payee?: string;
      narration?: string;
      tags?: string[];
      postings: Posting[];
      meta?: Record<string, string>;
    }
  | {
      kind: 'void_event';
      targetEventId: string;
      effectiveDate: string;
      reason?: string;
    }
  | {
      kind: 'correct_event';
      targetEventId: string;
      date?: string;
      effectiveDate: string;
      payee?: string;
      narration?: string;
      tags?: string[];
      postings: Posting[];
      reason?: string;
    }
  | {
      kind: 'set_budget';
      period: string;     // YYYY-MM
      category: string;   // e.g. "expenses:food", "income:salary", "savings:emergency"
      amount: string;     // exact decimal string
      currency: string;   // e.g. "MYR"
      effectiveDate?: string;
    }
  | {
      kind: 'set_budget_months';
      periods: string[];  // e.g. ["2026-01", ..., "2026-12"]
      category: string;
      amount: string;
      currency: string;
    }
  | {
      kind: 'define_account';
      account: string;
      label: string;
      accountKind: AccountKind;
      currency: string;
      institution?: string;
      last4?: string;
      creditLimit?: string;
      statementDay?: string;
      dueDay?: string;
      apr?: string;
      interestRate?: string;
      goalAmount?: string;
      cardStyle?: string;
      notes?: string;
      /** Optional opening balance (positive = cash balance for assets, or amount owed for credit cards). */
      openingBalance?: string;
      /** ISO-8601 date (YYYY-MM-DD) when the opening balance began. Defaults to today if omitted. */
      openingBalanceDate?: string;
    }
  | {
      kind: 'reconcile_account';
      account: string;
      targetBalance: string;
      currency: string;
      isLiability?: boolean;
      effectiveDate?: string;
    }
  | {
      kind: 'define_category';
      category: string;
      groupId?: string;
      archived?: boolean;
    }
  | {
      kind: 'save_budget_groups';
      incomeLabel: string;
      incomeColor?: string;
      savingsLabel: string;
      savingsColor?: string;
      expenseGroups: BudgetGroupItem[];
      categoryLabels?: Record<string, string>;
    }
  | {
      kind: 'attach_statement';
      account: string;
      period: string;     // YYYY-MM
      attachmentSha256: string;
      originalName: string;
      sizeBytes: number;
      effectiveDate?: string;
    }
  | {
      kind: 'raw_event';
      event: NewLedgerEvent;
    };

export type ViewName =
  | 'v_ledger_entries'
  | 'v_budget_vs_actual'
  | 'v_unbudgeted_spend'
  | 'v_monthly_cashflow'
  | 'v_category_breakdown'
  | 'v_spending_trend'
  | 'v_dashboard_kpis'
  | 'v_periods'
  | 'v_accounts'
  | 'v_annual_budget_plan'
  | 'v_funds'
  | 'v_receivables'
  | 'v_statements';

export interface LedgerEntryRow {
  eventId: string;
  date: string;
  effectiveDate: string;
  period: string;
  type: LedgerEvent['type'];
  entryType: 'Income' | 'Expenses' | 'Savings' | 'Transfer';
  payee: string;
  narration: string;
  tags: string[];
  isVoided: boolean;
  replacedBy: string | null;
  postings: Posting[];
  /** Primary display posting (first expense/income/savings posting, else first posting). */
  primaryAccount: string;
  categoryLabel: string;
  primaryAmount: string;
  primaryCurrency: string;
  /** Offset / payment account path and resolved friendly label. */
  paymentAccount: string;
  paymentAccountLabel: string;
  /** Chronological running operating balance per currency (+income, -expenses, -savings). */
  runningBalance: string;
  /** Optional fund bucket drawn from (from event meta.fund). */
  fund?: string;
}

export interface BudgetVsActualRow {
  section: BudgetSection;
  period: string;
  category: string;
  currency: string;
  budgeted: string;
  actual: string;
  /** max(0, budgeted - actual) */
  remaining: string;
  /** max(0, actual - budgeted) */
  excess: string;
  percentUsed: string | null;
  isOverBudget: boolean;
}

export interface AnnualBudgetRow {
  section: BudgetSection;
  category: string;
  groupId?: string | null;
  currency: string;
  /** Map of '01'..'12' -> exact decimal string. */
  months: Record<string, string>;
  total: string;
}

export interface AnnualBudgetPlanResult {
  year: string;
  currency: string;
  groupConfig: BudgetGroupConfig;
  rows: AnnualBudgetRow[];
  monthlyIncome: Record<string, string>;
  monthlyExpenses: Record<string, string>;
  monthlySavings: Record<string, string>;
  monthlyUnassigned: Record<string, string>;
  yearTotals: {
    income: string;
    expenses: string;
    savings: string;
    unassigned: string;
  };
}

export interface UnbudgetedSpendRow {
  period: string;
  category: string;
  currency: string;
  actual: string;
  txCount: number;
}

export interface MonthlyCashflowRow {
  period: string;
  currency: string;
  income: string;
  expenses: string;
  net: string;
}

export interface CategoryBreakdownRow {
  period: string;
  category: string;
  currency: string;
  amount: string;
  sharePercent: string;
}

export interface SpendingTrendRow {
  effectiveDate: string;
  period: string;
  currency: string;
  dailySpend: string;
  cumulativeSpend: string;
}

export interface DashboardKpis {
  period: string;
  currency: string;
  income: string;
  totalSpent: string;
  netCashFlow: string;
  totalBudgeted: string;
  budgetRemaining: string;
  savingsRate: string | null;
  unbudgetedCount: number;
  transactionCount: number;
}

export interface FundSummaryRow {
  fund: string;          // e.g. "savings:sinking-fund", "funds:holiday"
  label: string;         // e.g. "Sinking Fund", "Holiday"
  currency: string;      // e.g. "MYR"
  contributed: string;   // total contributed (exact decimal)
  drawn: string;         // total drawn via meta.fund (exact decimal)
  balance: string;       // contributed - drawn
  txCount: number;       // contributions + draws count
  lastActivity: string | null;
}

export interface ReceivableSummaryRow {
  account: string;       // e.g. "assets:receivable:alex"
  label: string;         // e.g. "Alex"
  currency: string;      // e.g. "MYR"
  balance: string;       // net amount owed to you (positive = still owed)
  txCount: number;
  lastActivity: string | null;
}

export interface StatementRecord {
  sha256: string;
  account: string;
  period: string;
  originalName: string;
  sizeBytes: number;
  attachedAt: string;
  eventId: string;
}

export interface ViewQueryParams {
  period?: string;
  startPeriod?: string;
  endPeriod?: string;
  year?: string;
  currency?: string;
  search?: string;
  account?: string;
  includeVoided?: boolean;
  limit?: number;
  offset?: number;
}

export interface ViewQueryResult<T = unknown> {
  view: ViewName;
  rows: T[];
  total: number;
}

export interface MydasIpcApi {
  write: (command: WriteCommand) => Promise<{ ok: true; event: LedgerEvent } | { ok: false; error: string }>;
  queryView: <T = unknown>(
    view: ViewName,
    params?: ViewQueryParams,
  ) => Promise<ViewQueryResult<T>>;
  rebuildIndex: () => Promise<{ eventCount: number; postingCount: number; durationMs: number }>;
  suggestEntry: (input: SuggestEntryInput) => Promise<EntrySuggestion | null>;
  completePayee: (query: string, limit?: number) => Promise<PayeeCompletionOption[]>;
  attachStatement: (params: {
    account: string;
    period: string;
  }) => Promise<
    | { ok: true; record: StatementRecord; deduplicated: boolean }
    | { ok: false; canceled?: boolean; error?: string }
  >;
  openStatement: (sha256: string) => Promise<{ ok: true } | { ok: false; error: string }>;
}

export type {
  AccountDefinition,
  AccountKind,
  EntrySuggestion,
  PayeeCompletionOption,
  RankedCategoryPrediction,
  SuggestEntryInput,
  SuggestionSource,
};
