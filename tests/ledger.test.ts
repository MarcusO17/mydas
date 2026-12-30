import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, afterEach } from 'vitest';
import {
  addDecimal,
  computePercentUsed,
  computeSavingsRate,
  findCurrencyImbalances,
  generateUlid,
  isValidUlid,
  validateEvent,
} from '../packages/core/src/index.js';
import { MydasStore } from '../packages/store/src/index.js';
import { MydasSdk } from '../packages/sdk/src/index.js';
import {
  classifyExpenseCategory,
  computeFiftyThirtyTwenty,
} from '../packages/modules/planning/src/index.js';

const tempDirs: string[] = [];

function createTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mydas-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('@mydas/core', () => {
  it('performs exact decimal arithmetic without IEEE 754 drift', () => {
    expect(addDecimal('0.1', '0.2', 2)).toBe('0.30');
    expect(computePercentUsed('125.00', '500.00')).toBe('25.0');
    expect(computeSavingsRate('5000.00', '3250.00')).toBe('35.0');
    expect(computeSavingsRate('0.00', '100.00')).toBeNull();
  });

  it('generates monotonic valid ULIDs', () => {
    const a = generateUlid(1700000000000);
    const b = generateUlid(1700000000000);
    expect(isValidUlid(a)).toBe(true);
    expect(isValidUlid(b)).toBe(true);
    expect(a < b).toBe(true);
  });

  it('validates transactions, corrections, and currency balance', () => {
    const id = generateUlid();
    const ok = validateEvent(
      {
        id,
        effectiveDate: '2026-12-01',
        type: 'transaction',
        payee: 'Artisan Coffee',
        postings: [
          { account: 'expenses:food', amount: '12.50', currency: 'MYR' },
          { account: 'assets:checking', amount: '-12.50', currency: 'MYR' },
        ],
      },
      { requireBalanced: true },
    );
    expect(ok.ok).toBe(true);

    const imbalances = findCurrencyImbalances([
      { account: 'expenses:food', amount: '12.50', currency: 'MYR' },
      { account: 'assets:checking', amount: '-12.00', currency: 'MYR' },
    ]);
    expect(imbalances).toEqual([{ currency: 'MYR', residual: '0.50' }]);

    const badDate = validateEvent({
      id: generateUlid(),
      effectiveDate: '2026-02-30',
      type: 'transaction',
      postings: [{ account: 'expenses:food', amount: '10.00', currency: 'MYR' }],
    });
    expect(badDate.ok).toBe(false);
  });
});

describe('@mydas/store & @mydas/sdk', () => {
  it('appends to ledger.jsonl, supports backfill, voids, budgets, and disposable SQLite rebuild', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    // Record income & expenses (including an out-of-order historical backfill)
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-12-15',
      payee: 'Employer Sdn Bhd',
      postings: [
        { account: 'income:salary', amount: '-6000.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '6000.00', currency: 'MYR' },
      ],
    });

    const lunchEvent = sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-12-10',
      payee: 'Village Park',
      tags: ['lunch'],
      postings: [
        { account: 'expenses:food', amount: '24.50', currency: 'MYR' },
        { account: 'assets:checking', amount: '-24.50', currency: 'MYR' },
      ],
    });

    // Historical backfill earlier than lunch
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-12-03',
      payee: 'Grab',
      postings: [
        { account: 'expenses:transport', amount: '18.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-18.00', currency: 'MYR' },
      ],
    });

    // Mistake entry to be voided
    const mistake = sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-12-11',
      payee: 'Duplicate Charge',
      postings: [
        { account: 'expenses:food', amount: '99.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-99.00', currency: 'MYR' },
      ],
    });

    sdk.write({
      kind: 'void_event',
      targetEventId: mistake.id,
      effectiveDate: '2026-12-11',
      reason: 'Duplicate bank entry',
    });

    // Set budget for expenses:food (expenses:transport remains unbudgeted)
    sdk.write({
      kind: 'set_budget',
      period: '2026-12',
      category: 'expenses:food',
      amount: '500.00',
      currency: 'MYR',
    });

    // Verify ledger ordering by effectiveDate descending and void excluded
    const entries = sdk.queryView<any>('v_ledger_entries', { period: '2026-12' });
    expect(entries.total).toBe(3);
    expect(entries.rows.map((r) => r.effectiveDate)).toEqual([
      '2026-12-15',
      '2026-12-10',
      '2026-12-03',
    ]);
    expect(entries.rows.some((r) => r.eventId === lunchEvent.id)).toBe(true);

    // Verify budget vs actual (voided 99.00 MUST be excluded)
    const bva = sdk.queryView<any>('v_budget_vs_actual', { period: '2026-12', currency: 'MYR' });
    expect(bva.rows).toHaveLength(1);
    expect(bva.rows[0].budgeted).toBe('500.00');
    expect(bva.rows[0].actual).toBe('24.50');
    expect(bva.rows[0].remaining).toBe('475.50');

    // Verify unbudgeted spend
    const unb = sdk.queryView<any>('v_unbudgeted_spend', { period: '2026-12', currency: 'MYR' });
    expect(unb.rows).toHaveLength(1);
    expect(unb.rows[0].category).toBe('expenses:transport');
    expect(unb.rows[0].actual).toBe('18.00');

    // Verify KPIs
    const kpis = sdk.queryView<any>('v_dashboard_kpis', { period: '2026-12', currency: 'MYR' });
    expect(kpis.rows[0].income).toBe('6000.00');
    expect(kpis.rows[0].totalSpent).toBe('42.50');
    expect(kpis.rows[0].netCashFlow).toBe('5957.50');

    // Verify disposable SQLite index: close, delete index.sqlite, reopen -> auto-rebuilds!
    store.close();
    fs.unlinkSync(path.join(dataDir, 'index.sqlite'));

    const reopenedStore = new MydasStore({ dataDir });
    const reopenedSdk = new MydasSdk(reopenedStore);
    const rebuiltKpis = reopenedSdk.queryView<any>('v_dashboard_kpis', {
      period: '2026-12',
      currency: 'MYR',
    });
    expect(rebuiltKpis.rows[0].netCashFlow).toBe('5957.50');
    reopenedStore.close();
  });
});

describe('@mydas/module-planning (50 / 30 / 20 lens)', () => {
  it('computes exact 50/30/20 buckets, falls back unmapped categories to wants, and reconciles to income', () => {
    expect(classifyExpenseCategory('expenses:housing')).toBe('needs');
    expect(classifyExpenseCategory('expenses:housing:rent')).toBe('needs');
    expect(classifyExpenseCategory('expenses:dining')).toBe('wants');
    expect(classifyExpenseCategory('expenses:mystery-hobby')).toBe('wants');

    const report = computeFiftyThirtyTwenty({
      period: '2026-12',
      currency: 'MYR',
      income: '5000.00',
      categories: [
        {
          period: '2026-12',
          category: 'expenses:housing',
          currency: 'MYR',
          amount: '1500.00',
          sharePercent: '50.0',
        },
        {
          period: '2026-12',
          category: 'expenses:groceries',
          currency: 'MYR',
          amount: '600.25',
          sharePercent: '20.0',
        },
        {
          period: '2026-12',
          category: 'expenses:dining',
          currency: 'MYR',
          amount: '750.50',
          sharePercent: '25.0',
        },
        {
          period: '2026-12',
          category: 'expenses:custom-fun',
          currency: 'MYR',
          amount: '149.25',
          sharePercent: '5.0',
        },
      ],
    });

    const [needs, wants, savings] = report.buckets;
    expect(needs.targetAmount).toBe('2500.00');
    expect(needs.actualAmount).toBe('2100.25');
    expect(needs.variance).toBe('399.75');
    expect(needs.isHealthy).toBe(true);

    expect(wants.targetAmount).toBe('1500.00');
    expect(wants.actualAmount).toBe('899.75');
    expect(wants.variance).toBe('600.25');
    expect(wants.isHealthy).toBe(true);

    expect(savings.targetAmount).toBe('1000.00');
    expect(savings.actualAmount).toBe('2000.00');
    expect(savings.variance).toBe('1000.00');
    expect(savings.isHealthy).toBe(true);
    expect(savings.actualPercent).toBe('40.0');

    // Exact reconciliation: Needs + Wants + Savings === Income
    const sum = addDecimal(
      addDecimal(needs.actualAmount, wants.actualAmount, 2),
      savings.actualAmount,
      2,
    );
    expect(sum).toBe(report.income);
  });
});

describe('accounts, dual dates, and annual budget plan', () => {
  it('supports custom account definitions, dual date/effectiveDate, and zero-based annual plan', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    sdk.write({
      kind: 'define_account',
      account: 'liabilities:credit-card:visa',
      label: 'Maybank Visa',
      accountKind: 'credit_card',
      currency: 'MYR',
    });

    const accounts = sdk.queryView<any>('v_accounts');
    expect(accounts.rows).toHaveLength(1);
    expect(accounts.rows[0].label).toBe('Maybank Visa');
    expect(accounts.rows[0].kind).toBe('credit_card');

    // Dual date: paid Nov 28, effective Dec 1
    sdk.write({
      kind: 'record_transaction',
      date: '2026-11-28',
      effectiveDate: '2026-12-01',
      payee: 'Employer',
      postings: [
        { account: 'income:salary', amount: '-5000.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '5000.00', currency: 'MYR' },
      ],
    });

    const entries = sdk.queryView<any>('v_ledger_entries', { period: '2026-12' });
    expect(entries.rows).toHaveLength(1);
    expect(entries.rows[0].date).toBe('2026-11-28');
    expect(entries.rows[0].effectiveDate).toBe('2026-12-01');

    // Zero-based full-year plan: Income 5000 = Expenses 3000 + Savings 2000
    const months = ['2026-01', '2026-02', '2026-03'];
    sdk.write({
      kind: 'set_budget_months',
      periods: months,
      category: 'income:salary',
      amount: '5000.00',
      currency: 'MYR',
    });
    sdk.write({
      kind: 'set_budget_months',
      periods: months,
      category: 'expenses:housing',
      amount: '3000.00',
      currency: 'MYR',
    });
    sdk.write({
      kind: 'set_budget_months',
      periods: months,
      category: 'savings:investments',
      amount: '2000.00',
      currency: 'MYR',
    });

    const plan = sdk.queryView<any>('v_annual_budget_plan', { year: '2026', currency: 'MYR' }).rows[0];
    expect(plan.monthlyIncome['01']).toBe('5000.00');
    expect(plan.monthlyExpenses['01']).toBe('3000.00');
    expect(plan.monthlySavings['01']).toBe('2000.00');
    expect(plan.monthlyUnassigned['01']).toBe('0.00');
    expect(plan.yearTotals.income).toBe('15000.00');
    expect(plan.yearTotals.unassigned).toBe('0.00');

    // Ensure v_budget_vs_actual returns income section & excess/remaining fields
    const bva = sdk.queryView<any>('v_budget_vs_actual', { period: '2026-01', currency: 'MYR' }).rows;
    expect(bva.map((r: any) => r.section)).toEqual(['income', 'expenses', 'savings']);
    expect(bva[1].remaining).toBe('3000.00');
    expect(bva[1].excess).toBe('0.00');

    store.close();
  });
});
