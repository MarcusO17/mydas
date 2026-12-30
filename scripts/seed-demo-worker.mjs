import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MydasStore } from '../packages/store/dist/index.js';
import { MydasSdk } from '../packages/sdk/dist/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const dataDir = path.join(rootDir, 'data');

// Reset existing data files so seeding is deterministic and idempotent.
// If the desktop app holds a lock on index.sqlite, truncate ledger.jsonl and rebuild in place.
if (fs.existsSync(dataDir)) {
  const ledgerFile = path.join(dataDir, 'ledger.jsonl');
  if (fs.existsSync(ledgerFile)) {
    fs.writeFileSync(ledgerFile, '', 'utf8');
  }
  for (const file of ['index.sqlite', 'index.sqlite-wal', 'index.sqlite-shm']) {
    const target = path.join(dataDir, file);
    if (fs.existsSync(target)) {
      try {
        fs.unlinkSync(target);
      } catch (err) {
        if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
          continue;
        }
        throw err;
      }
    }
  }
}

const store = new MydasStore({ dataDir });
const sdk = new MydasSdk(store);

// --- Starter Accounts / Payment Methods (with type-specific fields & opening balances) ---
sdk.write({
  kind: 'define_account',
  account: 'assets:checking:maybank',
  label: 'Checking Account',
  accountKind: 'checking',
  currency: 'MYR',
  institution: 'Maybank',
  last4: '4821',
  openingBalance: '6500.00',
  openingBalanceDate: '2026-10-01',
});
sdk.write({
  kind: 'define_account',
  account: 'liabilities:credit-card:maybank-visa',
  label: 'Maybank Credit Card',
  accountKind: 'credit_card',
  currency: 'MYR',
  institution: 'Maybank',
  last4: '9014',
  creditLimit: '12000.00',
  statementDay: '15',
  dueDay: '5',
  apr: '18.0',
  openingBalance: '250.00',
  openingBalanceDate: '2026-10-01',
});
sdk.write({
  kind: 'define_account',
  account: 'assets:ewallet:tng',
  label: "Touch 'n Go eWallet",
  accountKind: 'ewallet',
  currency: 'MYR',
  institution: 'TNG Digital',
  openingBalance: '350.00',
  openingBalanceDate: '2026-10-01',
  notes: 'Daily transit & kopi',
});
sdk.write({
  kind: 'define_account',
  account: 'assets:savings:hysa',
  label: 'High-Yield Savings',
  accountKind: 'savings',
  currency: 'MYR',
  institution: 'GXBank',
  last4: '7712',
  interestRate: '3.50',
  goalAmount: '20000.00',
  openingBalance: '14500.00',
  openingBalanceDate: '2026-10-01',
});

const tx = (effectiveDate, payee, category, amount, extra = {}) => {
  const isIncome = category.startsWith('income:');
  const offset = extra.offset ?? 'assets:checking:maybank';
  return sdk.write({
    kind: 'record_transaction',
    date: extra.date ?? effectiveDate,
    effectiveDate,
    payee,
    narration: extra.narration,
    tags: extra.tags,
    postings: isIncome
      ? [
          { account: category, amount: `-${amount}`, currency: 'MYR' },
          { account: offset, amount, currency: 'MYR' },
        ]
      : [
          { account: category, amount, currency: 'MYR' },
          { account: offset, amount: `-${amount}`, currency: 'MYR' },
        ],
  });
};

const YEAR_2026 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);

const planYear = (category, amount) =>
  sdk.write({
    kind: 'set_budget_months',
    periods: YEAR_2026,
    category,
    amount,
    currency: 'MYR',
  });

// --- October 2026 ---
tx('2026-10-01', 'Acme Tech Sdn Bhd', 'income:salary', '5200.00', { narration: 'October salary' });
tx('2026-10-02', 'Maple Residences', 'expenses:housing', '1350.00', { tags: ['rent', 'fixed'] });
tx('2026-10-04', 'TNB & Water', 'expenses:utilities', '185.40', { tags: ['bills'] });
tx('2026-10-05', 'Lotus Grocer', 'expenses:groceries', '264.80', {
  tags: ['weekly'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-10-07', 'Great Eastern', 'expenses:insurance', '180.00', { tags: ['fixed'] });
tx('2026-10-09', 'Petronas', 'expenses:transport', '92.00', {
  tags: ['fuel'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-10-12', 'Kopitiam Corner', 'expenses:dining', '48.50', {
  tags: ['lunch'],
  offset: 'assets:ewallet:tng',
});
tx('2026-10-14', 'Cloud Media Pack', 'expenses:subscriptions', '64.90', {
  tags: ['recurring'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-10-17', 'Jaya Grocer', 'expenses:groceries', '198.25', {
  tags: ['weekly'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-10-20', 'Klinik Sentosa', 'expenses:health', '115.00', { tags: ['medical'] });
tx('2026-10-22', 'Bistro Nord', 'expenses:dining', '142.00', {
  tags: ['dinner'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-10-26', 'Kinokuniya', 'expenses:leisure', '128.00', { tags: ['books'] });

// --- November 2026 ---
tx('2026-11-01', 'Acme Tech Sdn Bhd', 'income:salary', '5200.00', { narration: 'November salary' });
tx('2026-11-02', 'Maple Residences', 'expenses:housing', '1350.00', { tags: ['rent', 'fixed'] });
tx('2026-11-04', 'TNB & Water', 'expenses:utilities', '202.15', { tags: ['bills'] });
tx('2026-11-06', 'Village Grocer', 'expenses:groceries', '289.60', {
  tags: ['weekly'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-11-07', 'Great Eastern', 'expenses:insurance', '180.00', { tags: ['fixed'] });
tx('2026-11-11', 'Shell', 'expenses:transport', '104.50', {
  tags: ['fuel'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-11-14', 'Cloud Media Pack', 'expenses:subscriptions', '64.90', { tags: ['recurring'] });
tx('2026-11-16', 'Nasi Kandar Line', 'expenses:food', '36.80', {
  tags: ['lunch'],
  offset: 'assets:ewallet:tng',
});
tx('2026-11-19', 'Mercato', 'expenses:groceries', '212.40', { tags: ['weekly'] });
tx('2026-11-21', 'Osteria Uno', 'expenses:dining', '168.50', {
  tags: ['weekend'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-11-25', 'Running Lab', 'expenses:shopping', '389.00', {
  tags: ['shoes'],
  offset: 'liabilities:credit-card:maybank-visa',
});

// --- December 2026 ---
// Dual-date example: salary hit bank on 28 Nov, effective for December budget.
tx('2026-12-01', 'Acme Tech Sdn Bhd', 'income:salary', '5200.00', {
  date: '2026-11-28',
  narration: 'December salary (paid late Nov)',
  tags: ['salary'],
});
tx('2026-12-02', 'Maple Residences', 'expenses:housing', '1350.00', { tags: ['rent', 'fixed'] });
tx('2026-12-03', 'TNB & Water', 'expenses:utilities', '218.75', { tags: ['bills'] });
tx('2026-12-05', 'Jaya Grocer', 'expenses:groceries', '312.40', {
  tags: ['weekly'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-12-07', 'Great Eastern', 'expenses:insurance', '180.00', { tags: ['fixed'] });
tx('2026-12-09', 'Petronas', 'expenses:transport', '98.00', {
  tags: ['fuel'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-12-11', 'Artisan Roasters', 'expenses:food', '42.00', {
  tags: ['coffee'],
  offset: 'assets:ewallet:tng',
});

// Multi-posting split transaction example
sdk.write({
  kind: 'record_transaction',
  date: '2026-12-14',
  effectiveDate: '2026-12-14',
  payee: 'Mid Valley Weekend',
  narration: 'Split groceries + dining + cinema',
  tags: ['split', 'weekend'],
  postings: [
    { account: 'expenses:groceries', amount: '165.30', currency: 'MYR' },
    { account: 'expenses:dining', amount: '134.70', currency: 'MYR' },
    { account: 'expenses:leisure', amount: '62.00', currency: 'MYR' },
    { account: 'liabilities:credit-card:maybank-visa', amount: '-362.00', currency: 'MYR' },
  ],
});

// Intentionally voided duplicate entry to showcase append-only audit trail
const duplicate = tx('2026-12-15', 'Duplicate Coffee Charge', 'expenses:food', '42.00', {
  narration: 'Charged twice by terminal',
  tags: ['coffee'],
  offset: 'assets:ewallet:tng',
});
sdk.write({
  kind: 'void_event',
  targetEventId: duplicate.id,
  effectiveDate: '2026-12-15',
  reason: 'Voided duplicate card charge',
});

tx('2026-12-18', 'Cloud Media Pack', 'expenses:subscriptions', '64.90', {
  tags: ['recurring'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-12-20', 'Klinik Keluarga', 'expenses:health', '145.00', { tags: ['dental'] });
tx('2026-12-22', 'Year-End Dinner', 'expenses:dining', '285.00', {
  tags: ['celebration'],
  offset: 'liabilities:credit-card:maybank-visa',
});
tx('2026-12-26', 'Uniqlo', 'expenses:shopping', '298.00', {
  tags: ['gifts'],
  offset: 'liabilities:credit-card:maybank-visa',
});

// Monthly savings allocation actual
tx('2026-12-03', 'Emergency Reserve Transfer', 'savings:emergency', '600.00', {
  offset: 'assets:checking:maybank',
  tags: ['savings'],
});

// --- Full-Year 2026 Zero-Based Budget Plan (Income 5,200 = Expenses 2,960 + Savings 2,240) ---
planYear('income:salary', '5200.00');

planYear('expenses:housing', '1350.00');
planYear('expenses:utilities', '220.00');
planYear('expenses:groceries', '500.00');
planYear('expenses:transport', '120.00');
planYear('expenses:insurance', '180.00');
planYear('expenses:dining', '250.00');
planYear('expenses:food', '120.00');
planYear('expenses:subscriptions', '70.00');
planYear('expenses:leisure', '150.00');
// Note: expenses:health and expenses:shopping remain intentionally unbudgeted in 2026-12

planYear('savings:emergency', '600.00');
planYear('savings:investments', '1640.00');

// Exception example: higher dining target in December (vs 250 baseline)
sdk.write({
  kind: 'set_budget',
  period: '2026-12',
  category: 'expenses:dining',
  amount: '400.00',
  currency: 'MYR',
});

// Lumpy / scheduled annual event example: August trip only
sdk.write({
  kind: 'set_budget',
  period: '2026-08',
  category: 'expenses:travel',
  amount: '1200.00',
  currency: 'MYR',
});

const rebuild = sdk.rebuildIndex();
store.close();

console.log(
  `Seeded synthetic demo ledger at ${dataDir}\n` +
    `  events:   ${rebuild.eventCount}\n` +
    `  postings: ${rebuild.postingCount}\n` +
    `  duration: ${rebuild.durationMs}ms`,
);
