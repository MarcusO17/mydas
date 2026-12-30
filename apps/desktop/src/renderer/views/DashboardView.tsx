import React, { useEffect, useState } from 'react';
import { formatPeriodLabel, shiftPeriod } from '@mydas/module-planning';
import { COMMON_CURRENCIES } from '@mydas/module-tracking';
import type {
  BudgetVsActualRow,
  CategoryBreakdownRow,
  DashboardKpis,
  MonthlyCashflowRow,
  SpendingTrendRow,
} from '@mydas/sdk';
import { mydas } from '../api';
import { CashflowChart, CategoryBars, TrendLineChart } from '../components/Charts';

interface DashboardViewProps {
  period: string;
  onChangePeriod: (p: string) => void;
  currency: string;
  onChangeCurrency: (c: string) => void;
  refreshToken: number;
  onOpenQuickEntry: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  period,
  onChangePeriod,
  currency,
  onChangeCurrency,
  refreshToken,
  onOpenQuickEntry,
}) => {
  const [kpi, setKpi] = useState<DashboardKpis | null>(null);
  const [cashflow, setCashflow] = useState<MonthlyCashflowRow[]>([]);
  const [categories, setCategories] = useState<CategoryBreakdownRow[]>([]);
  const [trend, setTrend] = useState<SpendingTrendRow[]>([]);
  const [budgets, setBudgets] = useState<BudgetVsActualRow[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const [kpiRes, cfRes, catRes, trRes, bRes] = await Promise.all([
        mydas.queryView<DashboardKpis>('v_dashboard_kpis', { period, currency }),
        mydas.queryView<MonthlyCashflowRow>('v_monthly_cashflow', { currency }),
        mydas.queryView<CategoryBreakdownRow>('v_category_breakdown', { period, currency }),
        mydas.queryView<SpendingTrendRow>('v_spending_trend', { period, currency }),
        mydas.queryView<BudgetVsActualRow>('v_budget_vs_actual', { period, currency }),
      ]);
      if (!active) return;
      setKpi(kpiRes.rows[0] ?? null);
      setCashflow(cfRes.rows);
      setCategories(catRes.rows);
      setTrend(trRes.rows);
      setBudgets(bRes.rows.filter((r) => r.section === 'expenses'));
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [period, currency, refreshToken]);

  const netTone =
    kpi && Number(kpi.netCashFlow) > 0
      ? 'tone-positive'
      : kpi && Number(kpi.netCashFlow) < 0
        ? 'tone-negative'
        : '';
  const remTone =
    kpi && Number(kpi.budgetRemaining) < 0
      ? 'tone-negative'
      : kpi && Number(kpi.budgetRemaining) > 0
        ? 'tone-positive'
        : '';

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Overview</h1>
          <div className="page-subtitle">
            {formatPeriodLabel(period)} · {currency} · Canonical ledger
          </div>
        </div>
        <div className="header-controls">
          <div className="period-switcher">
            <button type="button" onClick={() => onChangePeriod(shiftPeriod(period, -1))}>
              ‹
            </button>
            <span className="period-label">{period}</span>
            <button type="button" onClick={() => onChangePeriod(shiftPeriod(period, 1))}>
              ›
            </button>
          </div>
          <select
            className="select"
            value={currency}
            onChange={(e) => onChangeCurrency(e.target.value)}
            aria-label="Currency"
          >
            {COMMON_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn-primary" onClick={onOpenQuickEntry}>
            + New Entry
          </button>
        </div>
      </div>

      {loading && !kpi ? (
        <div className="empty-state">
          <p>Loading ledger views…</p>
        </div>
      ) : (
        <>
          <div className="kpi-grid">
            <div className="kpi-card">
              <div className="kpi-label">Net Cash Flow</div>
              <div className={`kpi-value ${netTone}`}>{kpi?.netCashFlow ?? '0.00'}</div>
              <div className="kpi-meta">
                Income {kpi?.income ?? '0.00'} {currency}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Total Spent</div>
              <div className="kpi-value tone-negative">{kpi?.totalSpent ?? '0.00'}</div>
              <div className="kpi-meta">{kpi?.transactionCount ?? 0} entries</div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Budget Remaining</div>
              <div className={`kpi-value ${remTone}`}>{kpi?.budgetRemaining ?? '0.00'}</div>
              <div className="kpi-meta">
                of {kpi?.totalBudgeted ?? '0.00'} {currency}
              </div>
            </div>

            <div className="kpi-card">
              <div className="kpi-label">Savings Rate</div>
              <div className="kpi-value">
                {kpi?.savingsRate !== null && kpi?.savingsRate !== undefined
                  ? `${kpi.savingsRate}%`
                  : '—'}
              </div>
              <div className="kpi-meta">
                {kpi && kpi.unbudgetedCount > 0
                  ? `${kpi.unbudgetedCount} unbudgeted categories`
                  : 'All active categories tracked'}
              </div>
            </div>
          </div>

          {budgets.length > 0 && (
            <div className="card" style={{ marginBottom: 16 }}>
              <h2 className="card-title">Budget Overview — {formatPeriodLabel(period)}</h2>
              <p className="card-subtitle">
                Live Tracked vs. Budget from your annual plan · v_budget_vs_actual
              </p>
              <div className="table-wrap">
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>Expense Category</th>
                      <th className="num">Tracked</th>
                      <th className="num">Budget</th>
                      <th className="num">% Comp.</th>
                      <th className="num">Remaining</th>
                      <th className="num">Excess</th>
                    </tr>
                  </thead>
                  <tbody>
                    {budgets.map((b) => (
                      <tr key={b.category}>
                        <td>{b.category}</td>
                        <td className="num">{b.actual}</td>
                        <td className="num">{b.budgeted}</td>
                        <td className="num">
                          {b.percentUsed !== null ? `${b.percentUsed}%` : '—'}
                        </td>
                        <td className="num tone-positive">
                          {Number(b.remaining) > 0 ? b.remaining : '—'}
                        </td>
                        <td className="num tone-negative">
                          {Number(b.excess) > 0 ? b.excess : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="charts-grid">
            <div className="card">
              <h2 className="card-title">Monthly Cash Flow</h2>
              <p className="card-subtitle">
                Inflows (green) vs. outflows (oxblood) · v_monthly_cashflow
              </p>
              <CashflowChart rows={cashflow} currency={currency} />
            </div>

            <div className="card">
              <h2 className="card-title">Category Breakdown</h2>
              <p className="card-subtitle">
                Top spend categories · v_category_breakdown
              </p>
              <CategoryBars rows={categories} currency={currency} />
            </div>
          </div>

          <div className="card">
            <h2 className="card-title">Spending Trend</h2>
            <p className="card-subtitle">
              Cumulative daily outflows for {period} · v_spending_trend
            </p>
            <TrendLineChart rows={trend} currency={currency} />
          </div>
        </>
      )}
    </div>
  );
};
