import {
  addDecimal,
  compareDecimal,
  computePercentUsed,
  mulDecimal,
  subDecimal,
} from '@mydas/core';
import type { BudgetVsActualRow, CategoryBreakdownRow } from '@mydas/sdk';

export interface PeriodSummary {
  totalBudgeted: string;
  totalActual: string;
  totalRemaining: string;
  percentUsed: string | null;
}

export function summarizeBudgetRows(rows: BudgetVsActualRow[]): PeriodSummary {
  let totalBudgeted = '0.00';
  let totalActual = '0.00';
  let totalRemaining = '0.00';

  for (const r of rows) {
    totalBudgeted = addDecimal(totalBudgeted, r.budgeted, 2);
    totalActual = addDecimal(totalActual, r.actual, 2);
    totalRemaining = addDecimal(totalRemaining, r.remaining, 2);
  }

  return {
    totalBudgeted,
    totalActual,
    totalRemaining,
    percentUsed: computePercentUsed(totalActual, totalBudgeted),
  };
}

export function shiftPeriod(period: string, deltaMonths: number): string {
  const [yearStr, monthStr] = period.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const date = new Date(Date.UTC(year, month - 1 + deltaMonths, 1));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatPeriodLabel(period: string): string {
  const [yearStr, monthStr] = period.split('-');
  const date = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 1));
  return date.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/* -------------------------------------------------------------------------- */
/*  50 / 30 / 20 Budgeting Lens (pure read-only projection over ledger rows)  */
/* -------------------------------------------------------------------------- */

export type BudgetBucketKey = 'needs' | 'wants' | 'savings';

export type BucketMappingRule = Record<string, Exclude<BudgetBucketKey, 'savings'>>;

export interface FiftyThirtyTwentyBucket {
  key: BudgetBucketKey;
  label: string;
  targetPercent: number;
  targetAmount: string;
  actualAmount: string;
  /** Actual share of income (0–100+), or null when income <= 0. */
  actualPercent: string | null;
  /**
   * Positive when healthy:
   * - needs / wants: targetAmount - actualAmount (under cap)
   * - savings:       actualAmount - targetAmount (ahead of goal)
   */
  variance: string;
  /** Ratio of actualAmount vs targetAmount (for progress bars), or null when target <= 0. */
  percentOfTarget: string | null;
  isHealthy: boolean;
  categories: CategoryBreakdownRow[];
}

export interface FiftyThirtyTwentyReport {
  period: string;
  currency: string;
  income: string;
  totalExpenses: string;
  buckets: [
    FiftyThirtyTwentyBucket,
    FiftyThirtyTwentyBucket,
    FiftyThirtyTwentyBucket,
  ];
}

export const DEFAULT_BUCKET_MAP: BucketMappingRule = {
  'expenses:housing': 'needs',
  'expenses:utilities': 'needs',
  'expenses:groceries': 'needs',
  'expenses:transport': 'needs',
  'expenses:health': 'needs',
  'expenses:insurance': 'needs',
  'expenses:family': 'needs',
  'expenses:debt': 'needs',

  'expenses:food': 'wants',
  'expenses:dining': 'wants',
  'expenses:leisure': 'wants',
  'expenses:shopping': 'wants',
  'expenses:subscriptions': 'wants',
  'expenses:travel': 'wants',
  'expenses:social': 'wants',
  'expenses:fitness': 'wants',
  'expenses:education': 'wants',
};

/**
 * Classifies an expense account/prefix into "needs" or "wants".
 * Unmapped expenses:* categories default to "wants" so Needs + Wants + Savings
 * always reconciles exactly to Income.
 */
export function classifyExpenseCategory(
  category: string,
  customMap?: BucketMappingRule,
): Exclude<BudgetBucketKey, 'savings'> {
  const normalized = category.trim().toLowerCase();
  if (customMap && customMap[normalized]) {
    return customMap[normalized];
  }
  if (DEFAULT_BUCKET_MAP[normalized]) {
    return DEFAULT_BUCKET_MAP[normalized];
  }
  // Prefix fallback (e.g. "expenses:housing:rent" -> "expenses:housing")
  const parts = normalized.split(':');
  if (parts.length > 2) {
    const prefix = `${parts[0]}:${parts[1]}`;
    if (customMap && customMap[prefix]) return customMap[prefix];
    if (DEFAULT_BUCKET_MAP[prefix]) return DEFAULT_BUCKET_MAP[prefix];
  }
  return 'wants';
}

export interface ComputeFiftyThirtyTwentyInput {
  period: string;
  currency: string;
  income: string;
  categories: CategoryBreakdownRow[];
  customMap?: BucketMappingRule;
}

export function computeFiftyThirtyTwenty(
  input: ComputeFiftyThirtyTwentyInput,
): FiftyThirtyTwentyReport {
  const income = addDecimal(input.income, '0', 2);
  const hasPositiveIncome = compareDecimal(income, '0') > 0;

  const needsCategories: CategoryBreakdownRow[] = [];
  const wantsCategories: CategoryBreakdownRow[] = [];

  let needsActual = '0.00';
  let wantsActual = '0.00';

  for (const row of input.categories) {
    const bucket = classifyExpenseCategory(row.category, input.customMap);
    if (bucket === 'needs') {
      needsCategories.push(row);
      needsActual = addDecimal(needsActual, row.amount, 2);
    } else {
      wantsCategories.push(row);
      wantsActual = addDecimal(wantsActual, row.amount, 2);
    }
  }

  const totalExpenses = addDecimal(needsActual, wantsActual, 2);
  const savingsActual = subDecimal(income, totalExpenses, 2);

  const needsTarget = hasPositiveIncome ? mulDecimal(income, '0.50', 2) : '0.00';
  const wantsTarget = hasPositiveIncome ? mulDecimal(income, '0.30', 2) : '0.00';
  const savingsTarget = hasPositiveIncome ? mulDecimal(income, '0.20', 2) : '0.00';

  const makeExpenseBucket = (
    key: 'needs' | 'wants',
    label: string,
    targetPercent: number,
    targetAmount: string,
    actualAmount: string,
    categories: CategoryBreakdownRow[],
  ): FiftyThirtyTwentyBucket => {
    const variance = subDecimal(targetAmount, actualAmount, 2);
    return {
      key,
      label,
      targetPercent,
      targetAmount,
      actualAmount,
      actualPercent: hasPositiveIncome ? computePercentUsed(actualAmount, income) : null,
      variance,
      percentOfTarget: computePercentUsed(actualAmount, targetAmount),
      isHealthy: compareDecimal(variance, '0') >= 0,
      categories,
    };
  };

  const savingsVariance = subDecimal(savingsActual, savingsTarget, 2);
  const savingsBucket: FiftyThirtyTwentyBucket = {
    key: 'savings',
    label: 'Savings',
    targetPercent: 20,
    targetAmount: savingsTarget,
    actualAmount: savingsActual,
    actualPercent: hasPositiveIncome ? computePercentUsed(savingsActual, income) : null,
    variance: savingsVariance,
    percentOfTarget:
      compareDecimal(savingsActual, '0') < 0
        ? '0.0'
        : computePercentUsed(savingsActual, savingsTarget),
    isHealthy: compareDecimal(savingsVariance, '0') >= 0,
    categories: [],
  };

  return {
    period: input.period,
    currency: input.currency,
    income,
    totalExpenses,
    buckets: [
      makeExpenseBucket('needs', 'Needs', 50, needsTarget, needsActual, needsCategories),
      makeExpenseBucket('wants', 'Wants', 30, wantsTarget, wantsActual, wantsCategories),
      savingsBucket,
    ],
  };
}
