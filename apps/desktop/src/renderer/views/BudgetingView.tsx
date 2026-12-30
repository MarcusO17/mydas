import React, { useEffect, useState } from 'react';
import {
  computeFiftyThirtyTwenty,
  formatPeriodLabel,
  shiftPeriod,
} from '@mydas/module-planning';
import { COMMON_ACCOUNTS, COMMON_CURRENCIES } from '@mydas/module-tracking';
import type {
  AnnualBudgetPlanResult,
  BudgetSection,
  BudgetVsActualRow,
  CategoryBreakdownRow,
  MonthlyCashflowRow,
  UnbudgetedSpendRow,
} from '@mydas/sdk';
import { mydas } from '../api';

type BudgetingMode = 'plan' | 'view' | '50-30-20';

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] as const;
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const SECTION_META: Array<{ key: BudgetSection; label: string; prefix: string; placeholder: string }> = [
  { key: 'income', label: 'Income', prefix: 'income:', placeholder: 'income:salary' },
  { key: 'expenses', label: 'Expenses', prefix: 'expenses:', placeholder: 'expenses:food' },
  { key: 'savings', label: 'Savings', prefix: 'savings:', placeholder: 'savings:emergency' },
];

function formatCompact(val: string): string {
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0) return '—';
  const rounded = Math.round(num);
  if (Math.abs(num - rounded) < 0.005) {
    return rounded.toLocaleString('en-US');
  }
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

interface BudgetingViewProps {
  period: string;
  onChangePeriod: (p: string) => void;
  currency: string;
  onChangeCurrency: (c: string) => void;
  refreshToken: number;
  showRule503020: boolean;
  onNotify: (msg: string) => void;
  onDataChanged: () => void;
}

export const BudgetingView: React.FC<BudgetingViewProps> = ({
  period,
  onChangePeriod,
  currency,
  onChangeCurrency,
  refreshToken,
  showRule503020,
  onNotify,
  onDataChanged,
}) => {
  const [mode, setMode] = useState<BudgetingMode>('plan');
  const [planYear, setPlanYear] = useState(period.slice(0, 4));
  const [plan, setPlan] = useState<AnnualBudgetPlanResult | null>(null);

  const [rows, setRows] = useState<BudgetVsActualRow[]>([]);
  const [unbudgeted, setUnbudgeted] = useState<UnbudgetedSpendRow[]>([]);
  const [income, setIncome] = useState('0.00');
  const [categories, setCategories] = useState<CategoryBreakdownRow[]>([]);

  const [editingCell, setEditingCell] = useState<{ category: string; month: string } | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const [newSection, setNewSection] = useState<BudgetSection>('expenses');
  const [newCategory, setNewCategory] = useState('expenses:travel');
  const [newAmount, setNewAmount] = useState('');

  useEffect(() => {
    if (!showRule503020 && mode === '50-30-20') {
      setMode('plan');
    }
  }, [showRule503020, mode]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const [planRes, bRes, uRes, cfRes, catRes] = await Promise.all([
        mydas.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
          year: planYear,
          currency,
        }),
        mydas.queryView<BudgetVsActualRow>('v_budget_vs_actual', { period, currency }),
        mydas.queryView<UnbudgetedSpendRow>('v_unbudgeted_spend', { period, currency }),
        mydas.queryView<MonthlyCashflowRow>('v_monthly_cashflow', { currency }),
        mydas.queryView<CategoryBreakdownRow>('v_category_breakdown', { period, currency }),
      ]);
      if (!active) return;
      setPlan(planRes.rows[0] ?? null);
      setRows(bRes.rows);
      setUnbudgeted(uRes.rows);
      const cf = cfRes.rows.find((r) => r.period === period && r.currency === currency);
      setIncome(cf?.income ?? '0.00');
      setCategories(catRes.rows);
    };
    void load();
    return () => {
      active = false;
    };
  }, [planYear, period, currency, refreshToken]);

  const report503020 = computeFiftyThirtyTwenty({
    period,
    currency,
    income,
    categories,
  });

  const saveCell = async (category: string, targetPeriod: string, amountStr: string) => {
    const clean = amountStr.trim() || '0';
    if (!/^\d+(?:\.\d+)?$/.test(clean)) {
      onNotify('Enter a valid non-negative decimal amount (e.g. 500 or 500.00).');
      return;
    }
    const res = await mydas.write({
      kind: 'set_budget',
      period: targetPeriod,
      category: category.trim().toLowerCase(),
      amount: clean,
      currency,
    });
    if (res.ok) {
      setEditingCell(null);
      onNotify(`Saved ${category} · ${targetPeriod} → ${clean} ${currency}`);
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const fillAcrossYear = async (category: string, monthsMap: Record<string, string>) => {
    // Pick the most recent non-zero month value to repeat across the year.
    let seed = '0.00';
    for (let i = MONTHS.length - 1; i >= 0; i--) {
      const val = monthsMap[MONTHS[i]];
      if (Number(val) > 0) {
        seed = val;
        break;
      }
    }
    if (Number(seed) === 0) {
      onNotify(`Enter at least one non-zero month in ${category} first.`);
      return;
    }
    const periods = MONTHS.map((m) => `${planYear}-${m}`);
    const res = await mydas.write({
      kind: 'set_budget_months',
      periods,
      category,
      amount: seed,
      currency,
    });
    if (res.ok) {
      onNotify(`Filled ${category} with ${seed} ${currency} across ${planYear}`);
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const rawCat = newCategory.trim().toLowerCase();
    const cleanAmt = newAmount.trim();
    if (!rawCat || !/^\d+(?:\.\d+)?$/.test(cleanAmt)) {
      onNotify('Enter a valid category and amount.');
      return;
    }
    const sectionPrefix = SECTION_META.find((s) => s.key === newSection)!.prefix;
    const category = rawCat.includes(':') ? rawCat : `${sectionPrefix}${rawCat}`;
    const periods = MONTHS.map((m) => `${planYear}-${m}`);
    const res = await mydas.write({
      kind: 'set_budget_months',
      periods,
      category,
      amount: cleanAmt,
      currency,
    });
    if (res.ok) {
      onNotify(`Added ${category} (${cleanAmt} ${currency}/mo for ${planYear})`);
      setNewAmount('');
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const subtitle =
    mode === 'plan'
      ? `Full-year ${planYear} · ${currency} · Zero-based plan (v_annual_budget_plan)`
      : mode === 'view'
        ? `${formatPeriodLabel(period)} · ${currency} · Tracked vs. Budget (v_budget_vs_actual)`
        : `${formatPeriodLabel(period)} · ${currency} · 50 / 30 / 20 lens`;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Budget</h1>
          <div className="page-subtitle">{subtitle}</div>
        </div>
        <div className="header-controls">
          <div className="mode-switcher" role="tablist" aria-label="Budget view mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'plan'}
              className={mode === 'plan' ? 'active' : ''}
              onClick={() => setMode('plan')}
            >
              Plan (Year)
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'view'}
              className={mode === 'view' ? 'active' : ''}
              onClick={() => setMode('view')}
            >
              View (Actuals)
            </button>
            {showRule503020 && (
              <button
                type="button"
                role="tab"
                aria-selected={mode === '50-30-20'}
                className={mode === '50-30-20' ? 'active' : ''}
                onClick={() => setMode('50-30-20')}
              >
                50 / 30 / 20
              </button>
            )}
          </div>

          {mode === 'plan' ? (
            <div className="period-switcher">
              <button type="button" onClick={() => setPlanYear(String(Number(planYear) - 1))}>
                ‹
              </button>
              <span className="period-label">{planYear}</span>
              <button type="button" onClick={() => setPlanYear(String(Number(planYear) + 1))}>
                ›
              </button>
            </div>
          ) : (
            <div className="period-switcher">
              <button type="button" onClick={() => onChangePeriod(shiftPeriod(period, -1))}>
                ‹
              </button>
              <span className="period-label">{period}</span>
              <button type="button" onClick={() => onChangePeriod(shiftPeriod(period, 1))}>
                ›
              </button>
            </div>
          )}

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
        </div>
      </div>

      {/* -------------------- PLAN (12-MONTH GRID) -------------------- */}
      {mode === 'plan' && (
        <div>
          <form onSubmit={handleAddCategory} className="filter-bar" style={{ marginBottom: 16 }}>
            <select
              className="select"
              value={newSection}
              onChange={(e) => {
                const next = e.target.value as BudgetSection;
                setNewSection(next);
                setNewCategory(SECTION_META.find((s) => s.key === next)!.placeholder);
              }}
              aria-label="Budget section"
            >
              <option value="income">Income</option>
              <option value="expenses">Expenses</option>
              <option value="savings">Savings</option>
            </select>
            <datalist id="plan-categories">
              {COMMON_ACCOUNTS.map((acc) => (
                <option key={acc} value={acc} />
              ))}
              <option value="savings:emergency" />
              <option value="savings:investments" />
              <option value="funds:sinking" />
            </datalist>
            <input
              list="plan-categories"
              className="input"
              placeholder="expenses:food"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              style={{ minWidth: 210 }}
            />
            <input
              type="text"
              className="input"
              placeholder="Monthly target (e.g. 500)"
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value)}
              style={{ width: 170 }}
            />
            <button type="submit" className="btn btn-primary">
              + Add to {planYear}
            </button>
          </form>

          <div className="plan-scroll">
            <table className="plan-table">
              <thead>
                <tr>
                  <th className="sticky-col">Category</th>
                  {MONTH_LABELS.map((lbl, idx) => {
                    const unassigned = plan ? Number(plan.monthlyUnassigned[MONTHS[idx]]) : 0;
                    const isBalanced = plan && plan.rows.length > 0 && Math.abs(unassigned) < 0.01;
                    return (
                      <th key={lbl} className="num">
                        {lbl}
                        {isBalanced && <span className="plan-check"> ✓</span>}
                      </th>
                    );
                  })}
                  <th className="num total-col">{planYear}</th>
                  <th className="fill-col" title="Copy latest value across year" />
                </tr>
              </thead>
              <tbody>
                {/* Zero-Based Status row */}
                {plan && (
                  <tr className="plan-status-row">
                    <td className="sticky-col">Surplus / Unassigned</td>
                    {MONTHS.map((m) => {
                      const val = Number(plan.monthlyUnassigned[m]);
                      const cls =
                        Math.abs(val) < 0.01
                          ? ''
                          : val > 0
                            ? 'tone-positive'
                            : 'tone-negative';
                      return (
                        <td key={m} className={`num ${cls}`}>
                          {Math.abs(val) < 0.01 ? '0' : formatCompact(plan.monthlyUnassigned[m])}
                        </td>
                      );
                    })}
                    <td
                      className={`num total-col ${
                        Math.abs(Number(plan.yearTotals.unassigned)) < 0.01
                          ? ''
                          : Number(plan.yearTotals.unassigned) > 0
                            ? 'tone-positive'
                            : 'tone-negative'
                      }`}
                    >
                      {Math.abs(Number(plan.yearTotals.unassigned)) < 0.01
                        ? '0'
                        : formatCompact(plan.yearTotals.unassigned)}
                    </td>
                    <td />
                  </tr>
                )}

                {SECTION_META.map((sec) => {
                  const sectionRows = (plan?.rows ?? []).filter((r) => r.section === sec.key);
                  const totalsMap =
                    sec.key === 'income'
                      ? plan?.monthlyIncome
                      : sec.key === 'expenses'
                        ? plan?.monthlyExpenses
                        : plan?.monthlySavings;
                  const yearTotal =
                    sec.key === 'income'
                      ? plan?.yearTotals.income
                      : sec.key === 'expenses'
                        ? plan?.yearTotals.expenses
                        : plan?.yearTotals.savings;

                  return (
                    <React.Fragment key={sec.key}>
                      <tr className={`plan-section-head sec-${sec.key}`}>
                        <td className="sticky-col" colSpan={15}>
                          {sec.label}
                        </td>
                      </tr>
                      {sectionRows.length === 0 ? (
                        <tr>
                          <td
                            className="sticky-col"
                            colSpan={15}
                            style={{ color: 'var(--text-muted)', fontSize: 11.5 }}
                          >
                            No {sec.label.toLowerCase()} planned for {planYear}.
                          </td>
                        </tr>
                      ) : (
                        sectionRows.map((row) => (
                          <tr key={row.category}>
                            <td className="sticky-col plan-cat-cell" title={row.category}>
                              {row.category.replace(/^(income|expenses|savings|funds):/, '')}
                            </td>
                            {MONTHS.map((m) => {
                              const isEditing =
                                editingCell?.category === row.category &&
                                editingCell?.month === m;
                              return (
                                <td key={m} className="num plan-cell">
                                  {isEditing ? (
                                    <input
                                      type="text"
                                      className="plan-cell-input"
                                      value={editingValue}
                                      autoFocus
                                      onChange={(e) => setEditingValue(e.target.value)}
                                      onBlur={() => setEditingCell(null)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          void saveCell(row.category, `${planYear}-${m}`, editingValue);
                                        } else if (e.key === 'Escape') {
                                          setEditingCell(null);
                                        }
                                      }}
                                    />
                                  ) : (
                                    <button
                                      type="button"
                                      className="plan-cell-btn"
                                      onClick={() => {
                                        setEditingCell({ category: row.category, month: m });
                                        setEditingValue(
                                          Number(row.months[m]) === 0 ? '' : row.months[m],
                                        );
                                      }}
                                    >
                                      {formatCompact(row.months[m])}
                                    </button>
                                  )}
                                </td>
                              );
                            })}
                            <td className="num total-col">{formatCompact(row.total)}</td>
                            <td className="fill-col">
                              <button
                                type="button"
                                className="plan-fill-btn"
                                title="Fill latest non-zero value across all 12 months"
                                onClick={() => void fillAcrossYear(row.category, row.months)}
                              >
                                →
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                      {totalsMap && (
                        <tr className="plan-subtotal-row">
                          <td className="sticky-col">Total {sec.label}</td>
                          {MONTHS.map((m) => (
                            <td key={m} className="num">
                              {formatCompact(totalsMap[m])}
                            </td>
                          ))}
                          <td className="num total-col">{formatCompact(yearTotal ?? '0.00')}</td>
                          <td />
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="lens-note">
            <strong>Full-year planning:</strong> Click any month cell to edit and press{' '}
            <code>Enter</code> to append a <code>budget_allocation</code> event. Use{' '}
            <code>→</code> on any row to repeat its value across all 12 months. Switch to{' '}
            <strong>View (Actuals)</strong> or the <strong>Dashboard</strong> to track live spend
            against this plan.
          </div>
        </div>
      )}

      {/* -------------------- VIEW (TRACKED VS BUDGET) -------------------- */}
      {mode === 'view' && (
        <div>
          {SECTION_META.map((sec) => {
            const secRows = rows.filter((r) => r.section === sec.key);
            if (secRows.length === 0) return null;
            return (
              <div key={sec.key} className="table-wrap" style={{ marginBottom: 20 }}>
                <table className="ledger-table">
                  <thead>
                    <tr>
                      <th>{sec.label}</th>
                      <th className="num">Tracked</th>
                      <th className="num">Budget</th>
                      <th className="num">% Comp.</th>
                      <th className="num">Remaining</th>
                      <th className="num">Excess</th>
                    </tr>
                  </thead>
                  <tbody>
                    {secRows.map((r) => (
                      <tr key={`${r.category}-${r.currency}`}>
                        <td>{r.category}</td>
                        <td className="num">{r.actual}</td>
                        <td className="num">{r.budgeted}</td>
                        <td className="num">
                          {r.percentUsed !== null ? `${r.percentUsed}%` : '—'}
                        </td>
                        <td className="num tone-positive">
                          {Number(r.remaining) > 0 ? r.remaining : '—'}
                        </td>
                        <td className="num tone-negative">
                          {Number(r.excess) > 0 ? r.excess : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}

          {rows.length === 0 && (
            <div className="table-wrap" style={{ marginBottom: 20 }}>
              <div className="empty-state">
                <h3>No budget targets for {period}</h3>
                <p>Switch to Plan (Year) to fill out your monthly targets.</p>
              </div>
            </div>
          )}

          {unbudgeted.length > 0 && (
            <div className="card">
              <h2 className="card-title">Unbudgeted Spend</h2>
              <p className="card-subtitle" style={{ marginBottom: 0 }}>
                Active expense categories with no target for {period} · v_unbudgeted_spend
              </p>
              <div className="unbudgeted-list">
                {unbudgeted.map((u) => (
                  <div key={`${u.category}-${u.currency}`} className="unbudgeted-item">
                    <div>
                      <div className="mono" style={{ fontSize: 12 }}>
                        {u.category}
                      </div>
                      <div className="mono" style={{ fontSize: 11, color: '#8C2D2D', marginTop: 2 }}>
                        {u.actual} {u.currency} · {u.txCount} tx
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => void saveCell(u.category, period, u.actual)}
                    >
                      Add to Plan
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* -------------------- 50 / 30 / 20 LENS -------------------- */}
      {mode === '50-30-20' && (
        <div>
          <div className="bucket-grid">
            {report503020.buckets.map((bucket) => {
              const barPct =
                bucket.percentOfTarget !== null
                  ? Math.min(100, Math.max(0, Number(bucket.percentOfTarget)))
                  : 0;
              const varianceNum = Number(bucket.variance);
              const varianceLabel =
                bucket.key === 'savings'
                  ? varianceNum >= 0
                    ? `+${bucket.variance} ahead`
                    : `${bucket.variance} behind`
                  : varianceNum >= 0
                    ? `${bucket.variance} left`
                    : `${Math.abs(varianceNum).toFixed(2)} over`;

              return (
                <div key={bucket.key} className="bucket-card">
                  <div className="bucket-head">
                    <h2 className="bucket-title">{bucket.label}</h2>
                    <span className="bucket-share">Target {bucket.targetPercent}%</span>
                  </div>
                  <div
                    className={`bucket-figure ${bucket.isHealthy ? 'tone-positive' : 'tone-negative'}`}
                  >
                    {bucket.actualAmount}
                  </div>
                  <div className="bucket-sub">
                    of {bucket.targetAmount} {currency} target
                  </div>
                  <div className="bar-track">
                    <div
                      className={`bar-fill ${bucket.isHealthy ? '' : 'over'}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                  <div className="bucket-foot">
                    <span>
                      {bucket.actualPercent !== null ? `${bucket.actualPercent}% of income` : '—'}
                    </span>
                    <span className={bucket.isHealthy ? 'tone-positive' : 'tone-negative'}>
                      {varianceLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="table-wrap">
            {categories.length === 0 ? (
              <div className="empty-state">
                <h3>No expenses in {period}</h3>
                <p>
                  Record transactions in {currency} to see how they roll into Needs, Wants, and
                  Savings.
                </p>
              </div>
            ) : (
              <table className="ledger-table">
                <thead>
                  <tr>
                    <th>Bucket</th>
                    <th>Category</th>
                    <th className="num">Actual ({currency})</th>
                    <th className="num">Share of Expenses</th>
                  </tr>
                </thead>
                <tbody>
                  {report503020.buckets
                    .filter((b) => b.key !== 'savings')
                    .flatMap((bucket) =>
                      bucket.categories.map((cat) => (
                        <tr key={`${bucket.key}-${cat.category}`}>
                          <td>
                            <span className="tag-pill">{bucket.label}</span>
                          </td>
                          <td>{cat.category}</td>
                          <td className="num">{cat.amount}</td>
                          <td className="num">{cat.sharePercent}%</td>
                        </tr>
                      )),
                    )}
                  <tr>
                    <td>
                      <span className="tag-pill">Savings</span>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>
                      Income ({report503020.income}) − Expenses ({report503020.totalExpenses})
                    </td>
                    <td
                      className={`num ${report503020.buckets[2].isHealthy ? 'tone-positive' : 'tone-negative'}`}
                    >
                      {report503020.buckets[2].actualAmount}
                    </td>
                    <td className="num">
                      {report503020.buckets[2].actualPercent !== null
                        ? `${report503020.buckets[2].actualPercent}% of income`
                        : '—'}
                    </td>
                  </tr>
                </tbody>
              </table>
            )}
          </div>

          <div className="lens-note">
            <strong>Toggleable module:</strong> Enable or disable the 50 / 30 / 20 Rule anytime from{' '}
            <strong>Modules</strong>. It reads the exact same events in{' '}
            <code>data/ledger.jsonl</code> without modifying or duplicating data.
          </div>
        </div>
      )}
    </div>
  );
};
