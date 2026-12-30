import type { CategoryBreakdownRow, DashboardKpis, MonthlyCashflowRow } from '@mydas/sdk';

export interface KpiCardModel {
  key: 'netCashFlow' | 'totalSpent' | 'budgetRemaining' | 'savingsRate';
  label: string;
  value: string;
  tone: 'positive' | 'negative' | 'neutral';
  sublabel?: string;
}

export function formatKpiCards(kpi: DashboardKpis): KpiCardModel[] {
  const netNum = Number(kpi.netCashFlow);
  const remNum = Number(kpi.budgetRemaining);
  return [
    {
      key: 'netCashFlow',
      label: 'Net Cash Flow',
      value: kpi.netCashFlow,
      tone: netNum > 0 ? 'positive' : netNum < 0 ? 'negative' : 'neutral',
      sublabel: `Income ${kpi.income} ${kpi.currency}`,
    },
    {
      key: 'totalSpent',
      label: 'Total Spent',
      value: kpi.totalSpent,
      tone: 'negative',
      sublabel: `${kpi.transactionCount} entries`,
    },
    {
      key: 'budgetRemaining',
      label: 'Budget Remaining',
      value: kpi.budgetRemaining,
      tone: remNum < 0 ? 'negative' : remNum > 0 ? 'positive' : 'neutral',
      sublabel: `of ${kpi.totalBudgeted} ${kpi.currency}`,
    },
    {
      key: 'savingsRate',
      label: 'Savings Rate',
      value: kpi.savingsRate !== null ? `${kpi.savingsRate}%` : '—',
      tone:
        kpi.savingsRate === null
          ? 'neutral'
          : Number(kpi.savingsRate) >= 0
            ? 'positive'
            : 'negative',
      sublabel: kpi.unbudgetedCount > 0 ? `${kpi.unbudgetedCount} unbudgeted` : 'All tracked',
    },
  ];
}

export function topCategories(rows: CategoryBreakdownRow[], limit = 6): CategoryBreakdownRow[] {
  return rows.slice(0, limit);
}

export function recentCashflow(rows: MonthlyCashflowRow[], limit = 6): MonthlyCashflowRow[] {
  return rows.slice(-limit);
}
