import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { MydasStore } from '../packages/store/src/index.js';
import { MydasSdk } from '../packages/sdk/src/index.js';
import type {
  AnnualBudgetPlanResult,
  DashboardKpis,
  FundSummaryRow,
  MonthlyCashflowRow,
} from '../packages/sdk/src/index.js';

const tempEnvs: Array<{ dataDir: string; store: MydasStore }> = [];

function createTempEnv() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mydas-uat-'));
  const store = new MydasStore({ dataDir });
  tempEnvs.push({ dataDir, store });
  const sdk = new MydasSdk(store);
  return { dataDir, store, sdk };
}

afterEach(() => {
  while (tempEnvs.length > 0) {
    const { dataDir, store } = tempEnvs.pop()!;
    store.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

describe('Budget / Categories Hard UAT', () => {
  it('handles a completely blank ledger gracefully with Savings default', () => {
    const { sdk } = createTempEnv();

    const plan = sdk.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
      year: '2027',
      currency: 'MYR',
    }).rows[0];

    expect(plan.groupConfig.incomeLabel).toBe('Income');
    expect(plan.groupConfig.savingsLabel).toBe('Savings');
    expect(plan.groupConfig.expenseGroups.length).toBeGreaterThanOrEqual(2);
    expect(plan.rows).toEqual([]);
    expect(plan.yearTotals).toEqual({
      income: '0.00',
      expenses: '0.00',
      savings: '0.00',
      unassigned: '0.00',
    });

    const kpis = sdk.queryView<DashboardKpis>('v_dashboard_kpis', {
      period: '2027-01',
      currency: 'MYR',
    }).rows[0];

    expect(kpis.income).toBe('0.00');
    expect(kpis.totalSpent).toBe('0.00');
    expect(kpis.netCashFlow).toBe('0.00');
    expect(kpis.savingsRate).toBeNull();
    expect(kpis.transactionCount).toBe(0);

    const cashflow = sdk.queryView<MonthlyCashflowRow>('v_monthly_cashflow', {
      currency: 'MYR',
    });
    expect(cashflow.rows).toEqual([]);

    const funds = sdk.queryView<FundSummaryRow>('v_funds', {
      currency: 'MYR',
    });
    expect(funds.rows).toEqual([]);
  });

  it('does not break when a user skips income completely (expenses + savings only)', () => {
    const { sdk } = createTempEnv();

    sdk.write({ kind: 'define_category', category: 'expenses:rent', groupId: 'fixed' });
    sdk.write({ kind: 'define_category', category: 'expenses:coffee', groupId: 'variable' });
    sdk.write({ kind: 'define_category', category: 'savings:emergency' });

    sdk.write({
      kind: 'set_budget_months',
      periods: ['2027-01', '2027-02', '2027-03'],
      category: 'expenses:rent',
      amount: '1200',
      currency: 'MYR',
    });

    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-05',
      payee: 'Landlord',
      postings: [
        { account: 'expenses:rent', amount: '1200.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-1200.00', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-10',
      payee: 'Cafe',
      postings: [
        { account: 'expenses:coffee', amount: '18.50', currency: 'MYR' },
        { account: 'assets:checking', amount: '-18.50', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-15',
      payee: 'Emergency Vault',
      postings: [
        { account: 'savings:emergency', amount: '300.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-300.00', currency: 'MYR' },
      ],
    });

    const kpis = sdk.queryView<DashboardKpis>('v_dashboard_kpis', {
      period: '2027-01',
      currency: 'MYR',
    }).rows[0];
    expect(kpis.income).toBe('0.00');
    expect(kpis.totalSpent).toBe('1218.50');
    expect(kpis.netCashFlow).toBe('-1218.50');
    expect(kpis.savingsRate).toBeNull();
    expect(Number.isNaN(Number(kpis.totalSpent))).toBe(false);

    const plan = sdk.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
      year: '2027',
      currency: 'MYR',
    }).rows[0];
    expect(plan.yearTotals.income).toBe('0.00');
    expect(plan.yearTotals.expenses).toBe('3600.00');
    expect(plan.monthlyUnassigned['01']).toBe('-1200.00');

    const funds = sdk.queryView<FundSummaryRow>('v_funds', {
      currency: 'MYR',
    }).rows;
    expect(funds.some((f) => f.fund === 'savings:emergency')).toBe(true);
  });

  it('persists custom colors, group names, and category display renames across SQLite rebuild without altering history', () => {
    const { store, sdk } = createTempEnv();

    sdk.write({ kind: 'define_category', category: 'expenses:food', groupId: 'variable' });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-03',
      payee: 'Lunch',
      postings: [
        { account: 'expenses:food', amount: '24.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-24.00', currency: 'MYR' },
      ],
    });

    sdk.write({
      kind: 'save_budget_groups',
      incomeLabel: 'Money In',
      incomeColor: '#0D9488',
      savingsLabel: 'Future Me',
      savingsColor: '#2563EB',
      expenseGroups: [
        { id: 'bills', label: 'Fixed Bills', color: '#EF4444' },
        { id: 'fun', label: 'Fun & Food', color: '#5F1EEC' },
      ],
      categoryLabels: {
        'expenses:food': 'Eating Out',
      },
    });
    sdk.write({ kind: 'define_category', category: 'expenses:food', groupId: 'fun' });

    // Rebuild disposable SQLite index purely from append-only ledger.jsonl
    store.rebuildIndex();

    const plan = sdk.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
      year: '2027',
      currency: 'MYR',
    }).rows[0];

    expect(plan.groupConfig.incomeLabel).toBe('Money In');
    expect(plan.groupConfig.incomeColor).toBe('#0D9488');
    expect(plan.groupConfig.savingsLabel).toBe('Future Me');
    expect(plan.groupConfig.savingsColor).toBe('#2563EB');
    expect(plan.groupConfig.expenseGroups).toEqual([
      { id: 'bills', label: 'Fixed Bills', color: '#EF4444' },
      { id: 'fun', label: 'Fun & Food', color: '#5F1EEC' },
    ]);
    expect(plan.groupConfig.categoryLabels?.['expenses:food']).toBe('Eating Out');

    const foodRow = plan.rows.find((r) => r.category === 'expenses:food');
    expect(foodRow?.groupId).toBe('fun');

    // Historical spending totals stay exact under the original path
    const kpis = sdk.queryView<DashboardKpis>('v_dashboard_kpis', {
      period: '2027-01',
      currency: 'MYR',
    }).rows[0];
    expect(kpis.totalSpent).toBe('24.00');
  });

  it('keeps unbudgeted categories across years and handles group deletion without orphans', () => {
    const { sdk } = createTempEnv();

    sdk.write({
      kind: 'save_budget_groups',
      incomeLabel: 'Income',
      savingsLabel: 'Savings',
      expenseGroups: [
        { id: 'fixed', label: 'Fixed' },
        { id: 'subs', label: 'Subscriptions' },
      ],
    });
    sdk.write({ kind: 'define_category', category: 'expenses:gym', groupId: 'subs' });

    // Delete "subs" by moving affected categories to fallback "fixed" and saving remaining group
    sdk.write({ kind: 'define_category', category: 'expenses:gym', groupId: 'fixed' });
    sdk.write({
      kind: 'save_budget_groups',
      incomeLabel: 'Income',
      savingsLabel: 'Savings',
      expenseGroups: [{ id: 'fixed', label: 'Fixed' }],
    });

    const plan2030 = sdk.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
      year: '2030',
      currency: 'MYR',
    }).rows[0];
    const gym = plan2030.rows.find((r) => r.category === 'expenses:gym');
    expect(gym).toBeDefined();
    expect(gym?.groupId).toBe('fixed');
    expect(gym?.total).toBe('0.00');
  });

  it('falls back safely when empty labels or empty expenseGroups are submitted', () => {
    const { sdk } = createTempEnv();

    sdk.write({
      kind: 'save_budget_groups',
      incomeLabel: '   ',
      savingsLabel: '',
      expenseGroups: [],
    });

    const plan = sdk.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
      year: '2027',
      currency: 'MYR',
    }).rows[0];
    expect(plan.groupConfig.incomeLabel).toBe('Income');
    expect(plan.groupConfig.savingsLabel).toBe('Savings');
    expect(plan.groupConfig.expenseGroups.length).toBeGreaterThanOrEqual(2);
  });

  it('enforces ledger prefix isolation so cashflow ignores transfers and savings', () => {
    const { sdk } = createTempEnv();

    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-01',
      payee: 'Employer',
      postings: [
        { account: 'income:salary', amount: '-5000.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '5000.00', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-02',
      payee: 'Groceries',
      postings: [
        { account: 'expenses:groceries', amount: '400.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-400.00', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-03',
      payee: 'Self Transfer',
      postings: [
        { account: 'assets:savings', amount: '1000.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-1000.00', currency: 'MYR' },
      ],
    });
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2027-01-04',
      payee: 'Sinking Fund',
      postings: [
        { account: 'funds:holiday', amount: '500.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-500.00', currency: 'MYR' },
      ],
    });

    const cashflow = sdk.queryView<MonthlyCashflowRow>('v_monthly_cashflow', {
      currency: 'MYR',
    }).rows;
    expect(cashflow).toHaveLength(1);
    expect(cashflow[0].income).toBe('5000.00');
    expect(cashflow[0].expenses).toBe('400.00');
    expect(cashflow[0].net).toBe('4600.00');

    const funds = sdk.queryView<FundSummaryRow>('v_funds', {
      currency: 'MYR',
    }).rows;
    expect(funds.map((f) => f.fund)).toEqual(['funds:holiday']);
  });
});
