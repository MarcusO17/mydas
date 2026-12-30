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
  classifyExpenseGroup,
  inferMonthlyBaseline,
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

describe('@mydas/module-planning', () => {
  it('classifies fixed vs variable expenses and infers recurring vs lumpy monthly baselines', () => {
    expect(classifyExpenseGroup('expenses:housing')).toBe('fixed');
    expect(classifyExpenseGroup('expenses:insurance')).toBe('fixed');
    expect(classifyExpenseGroup('expenses:housing:rent')).toBe('fixed');
    expect(classifyExpenseGroup('expenses:dining')).toBe('variable');
    expect(classifyExpenseGroup('expenses:travel')).toBe('variable');

    const recurring = {
      '01': '250.00',
      '02': '250.00',
      '03': '250.00',
      '04': '250.00',
      '05': '250.00',
      '06': '250.00',
      '07': '250.00',
      '08': '250.00',
      '09': '250.00',
      '10': '250.00',
      '11': '250.00',
      '12': '400.00',
    };
    expect(inferMonthlyBaseline(recurring)).toBe('250.00');

    const lumpy = {
      '01': '0.00',
      '02': '0.00',
      '03': '0.00',
      '04': '0.00',
      '05': '0.00',
      '06': '0.00',
      '07': '0.00',
      '08': '1200.00',
      '09': '0.00',
      '10': '0.00',
      '11': '0.00',
      '12': '0.00',
    };
    expect(inferMonthlyBaseline(lumpy)).toBeNull();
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
    expect(entries.rows[0].entryType).toBe('Income');
    expect(entries.rows[0].categoryLabel).toBe('Salary');
    expect(entries.rows[0].paymentAccountLabel).toBe('Checking Account');
    expect(entries.rows[0].runningBalance).toBe('5000.00');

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

  it('tracks credit card metadata, opening balances, available credit, and balance reconciliation', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    sdk.write({
      kind: 'define_account',
      account: 'liabilities:credit-card:maybank-visa',
      label: 'Maybank Visa',
      accountKind: 'credit_card',
      currency: 'MYR',
      institution: 'Maybank',
      last4: '9014',
      creditLimit: '10000.00',
      statementDay: '15',
      dueDay: '5',
      apr: '18.0',
      openingBalance: '400.00',
    });

    // Charge 150.00 on the card
    sdk.write({
      kind: 'record_transaction',
      date: '2026-12-10',
      effectiveDate: '2026-12-10',
      payee: 'Jaya Grocer',
      postings: [
        { account: 'expenses:groceries', amount: '150.00', currency: 'MYR' },
        { account: 'liabilities:credit-card:maybank-visa', amount: '-150.00', currency: 'MYR' },
      ],
    });

    let card = sdk.queryView<any>('v_accounts').rows[0];
    expect(card.institution).toBe('Maybank');
    expect(card.last4).toBe('9014');
    expect(card.creditLimit).toBe('10000.00');
    expect(card.currentBalance).toBe('-550.00');
    expect(card.availableCredit).toBe('9450.00');

    // Reconcile balance owed down to 300.00
    sdk.write({
      kind: 'reconcile_account',
      account: 'liabilities:credit-card:maybank-visa',
      targetBalance: '300.00',
      currency: 'MYR',
      isLiability: true,
    });

    card = sdk.queryView<any>('v_accounts').rows[0];
    expect(card.currentBalance).toBe('-300.00');
    expect(card.availableCredit).toBe('9700.00');

    // Opening balance and reconciliation must NOT pollute cash-flow expenses/income
    const cf = sdk.queryView<any>('v_monthly_cashflow', { currency: 'MYR' }).rows;
    expect(cf).toHaveLength(1);
    expect(cf[0].expenses).toBe('150.00');
    expect(cf[0].income).toBe('0.00');

    store.close();
  });

  it('carries categories and custom budget groups across years via ledger.jsonl and survives index rebuild', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    // Define custom budget groups in the ledger
    sdk.write({
      kind: 'save_budget_groups',
      incomeLabel: 'Earnings',
      savingsLabel: 'Wealth',
      expenseGroups: [
        { id: 'essentials', label: 'Essentials' },
        { id: 'fun', label: 'Fun & Travel' },
      ],
    });

    // Register a timeless category with no budget amount yet + assign to custom group
    sdk.write({
      kind: 'define_category',
      category: 'expenses:concerts',
      groupId: 'fun',
    });

    // Budget a 2026 category and assign it to essentials
    sdk.write({
      kind: 'define_category',
      category: 'expenses:rent',
      groupId: 'essentials',
    });
    sdk.write({
      kind: 'set_budget_months',
      periods: ['2026-01', '2026-02'],
      category: 'expenses:rent',
      amount: '1500.00',
      currency: 'MYR',
    });

    // Verify 2027 carries over BOTH categories & custom groupConfig, but with 0.00 values
    const plan2027 = sdk.queryView<any>('v_annual_budget_plan', { year: '2027', currency: 'MYR' }).rows[0];
    expect(plan2027.groupConfig.incomeLabel).toBe('Earnings');
    expect(plan2027.groupConfig.expenseGroups.map((g: any) => g.label)).toEqual([
      'Essentials',
      'Fun & Travel',
    ]);
    const rent2027 = plan2027.rows.find((r: any) => r.category === 'expenses:rent');
    const concerts2027 = plan2027.rows.find((r: any) => r.category === 'expenses:concerts');
    expect(rent2027).toBeDefined();
    expect(rent2027.groupId).toBe('essentials');
    expect(rent2027.total).toBe('0.00');
    expect(concerts2027).toBeDefined();
    expect(concerts2027.groupId).toBe('fun');
    expect(concerts2027.total).toBe('0.00');

    // Delete index.sqlite and reopen -> everything rebuilds deterministically from ledger.jsonl
    store.close();
    fs.unlinkSync(path.join(dataDir, 'index.sqlite'));

    const reopenedStore = new MydasStore({ dataDir });
    const reopenedSdk = new MydasSdk(reopenedStore);
    const rebuilt2027 = reopenedSdk.queryView<any>('v_annual_budget_plan', {
      year: '2027',
      currency: 'MYR',
    }).rows[0];
    expect(rebuilt2027.groupConfig.incomeLabel).toBe('Earnings');
    expect(rebuilt2027.rows.find((r: any) => r.category === 'expenses:rent')?.groupId).toBe('essentials');
    expect(rebuilt2027.rows.find((r: any) => r.category === 'expenses:concerts')?.groupId).toBe('fun');
    reopenedStore.close();
  });

  it('stores opening balances on the explicit openingBalanceDate for assets and credit cards', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    sdk.write({
      kind: 'define_account',
      account: 'assets:checking:cimb',
      label: 'CIMB Checking',
      accountKind: 'checking',
      currency: 'MYR',
      openingBalance: '1500.00',
      openingBalanceDate: '2026-01-01',
    });

    sdk.write({
      kind: 'define_account',
      account: 'liabilities:credit-card:hsbc',
      label: 'HSBC Card',
      accountKind: 'credit_card',
      currency: 'MYR',
      openingBalance: '320.00',
      openingBalanceDate: '2026-02-15',
    });

    const entries = sdk.queryView<any>('v_ledger_entries').rows;
    const checkingOpening = entries.find((e: any) =>
      e.postings.some((p: any) => p.account === 'assets:checking:cimb'),
    );
    const cardOpening = entries.find((e: any) =>
      e.postings.some((p: any) => p.account === 'liabilities:credit-card:hsbc'),
    );

    expect(checkingOpening).toBeDefined();
    expect(checkingOpening.date).toBe('2026-01-01');
    expect(checkingOpening.effectiveDate).toBe('2026-01-01');

    expect(cardOpening).toBeDefined();
    expect(cardOpening.date).toBe('2026-02-15');
    expect(cardOpening.effectiveDate).toBe('2026-02-15');

    const accounts = sdk.queryView<any>('v_accounts').rows;
    expect(accounts.find((a: any) => a.account === 'assets:checking:cimb')?.currentBalance).toBe('1500.00');
    expect(accounts.find((a: any) => a.account === 'liabilities:credit-card:hsbc')?.currentBalance).toBe('-320.00');

    store.close();
  });

  it('rejects imbalanced multi-posting transactions at the JSONL store boundary', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });

    expect(() =>
      store.append({
        effectiveDate: '2026-12-01',
        type: 'transaction',
        payee: 'Bad Split',
        postings: [
          { account: 'expenses:food', amount: '20.00', currency: 'MYR' },
          { account: 'assets:checking', amount: '-19.50', currency: 'MYR' },
        ],
      }),
    ).toThrow(/imbalanced/i);

    expect(store.readAllEvents()).toHaveLength(0);
    store.close();
  });

  it('detects SQLite cache drift on startup and rebuilds automatically from ledger.jsonl', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-12-01',
      payee: 'First',
      postings: [
        { account: 'expenses:food', amount: '10.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-10.00', currency: 'MYR' },
      ],
    });
    store.close();

    // Simulate crash or backup restore: append directly to ledger.jsonl without updating index.sqlite
    const extraEvent = {
      id: generateUlid(),
      effectiveDate: '2026-12-02',
      type: 'transaction',
      payee: 'Recovered',
      postings: [
        { account: 'expenses:food', amount: '15.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-15.00', currency: 'MYR' },
      ],
    };
    fs.appendFileSync(path.join(dataDir, 'ledger.jsonl'), JSON.stringify(extraEvent) + '\n', 'utf8');

    const reopened = new MydasStore({ dataDir });
    const reopenedSdk = new MydasSdk(reopened);
    const cf = reopenedSdk.queryView<any>('v_monthly_cashflow', { currency: 'MYR' }).rows;
    expect(cf).toHaveLength(1);
    expect(cf[0].expenses).toBe('25.00');
    reopened.close();
  });

  it('includes correction replacement postings across cashflow, unbudgeted, breakdown, and trend views', () => {
    const dataDir = createTempDir();
    const store = new MydasStore({ dataDir });
    const sdk = new MydasSdk(store);

    const original = sdk.write({
      kind: 'record_transaction',
      effectiveDate: '2026-12-05',
      payee: 'Cafe',
      postings: [
        { account: 'expenses:dining', amount: '50.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-50.00', currency: 'MYR' },
      ],
    });

    sdk.write({
      kind: 'correct_event',
      targetEventId: original.id,
      effectiveDate: '2026-12-05',
      payee: 'Cafe',
      reason: 'Fixed tip amount',
      postings: [
        { account: 'expenses:dining', amount: '40.00', currency: 'MYR' },
        { account: 'assets:checking', amount: '-40.00', currency: 'MYR' },
      ],
    });

    const cf = sdk.queryView<any>('v_monthly_cashflow', { currency: 'MYR' }).rows;
    expect(cf).toHaveLength(1);
    expect(cf[0].expenses).toBe('40.00');

    const unb = sdk.queryView<any>('v_unbudgeted_spend', { period: '2026-12', currency: 'MYR' }).rows;
    expect(unb).toHaveLength(1);
    expect(unb[0].actual).toBe('40.00');

    const breakdown = sdk.queryView<any>('v_category_breakdown', { period: '2026-12', currency: 'MYR' }).rows;
    expect(breakdown).toHaveLength(1);
    expect(breakdown[0].amount).toBe('40.00');

    const trend = sdk.queryView<any>('v_spending_trend', { period: '2026-12', currency: 'MYR' }).rows;
    expect(trend).toHaveLength(1);
    expect(trend[0].dailySpend).toBe('40.00');

    store.close();
  });
});
