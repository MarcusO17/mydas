import { addDecimal, computePercentUsed } from '@mydas/core';
import type { BudgetVsActualRow } from '@mydas/sdk';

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
/*  Annual Plan Helpers (Baseline + Exceptions & Fixed vs Variable grouping)  */
/* -------------------------------------------------------------------------- */

export type ExpenseGroup = 'fixed' | 'variable';

export const FIXED_EXPENSE_CATEGORIES = new Set<string>([
  'expenses:housing',
  'expenses:insurance',
  'expenses:utilities',
  'expenses:subscriptions',
  'expenses:debt',
  'expenses:family',
  'expenses:telecommunications',
]);

export function classifyExpenseGroup(category: string): ExpenseGroup {
  const normalized = category.trim().toLowerCase();
  if (FIXED_EXPENSE_CATEGORIES.has(normalized)) return 'fixed';
  const parts = normalized.split(':');
  if (parts.length > 2 && FIXED_EXPENSE_CATEGORIES.has(`${parts[0]}:${parts[1]}`)) {
    return 'fixed';
  }
  return 'variable';
}

const PLAN_MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] as const;

/**
 * Infers a row's monthly baseline ("Default / Mo") from its 12 month values.
 * If the most frequent non-zero amount appears in at least 6 months, it is
 * returned as the recurring baseline; otherwise null (scheduled / lumpy row).
 */
export function inferMonthlyBaseline(months: Record<string, string>): string | null {
  const counts = new Map<string, number>();
  for (const m of PLAN_MONTHS) {
    const raw = months[m] ?? '0.00';
    const num = Number(raw);
    if (!Number.isFinite(num) || num === 0) continue;
    const key = num.toFixed(2);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let bestVal: string | null = null;
  let bestCount = 0;
  for (const [val, count] of counts.entries()) {
    if (count > bestCount) {
      bestCount = count;
      bestVal = val;
    }
  }
  return bestCount >= 6 ? bestVal : null;
}
