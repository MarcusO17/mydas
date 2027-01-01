import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MydasStore } from '../packages/store/dist/index.js';
import { MydasSdk } from '../packages/sdk/dist/index.js';

/**
 * Seeds a completely isolated, fictional MYR ledger inside a temp directory
 * so recording the README demo never touches personal data.
 */
export function createSeededDemoDataDir(): string {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mydas-demo-'));
  const store = new MydasStore({ dataDir });
  const sdk = new MydasSdk(store);

  const now = new Date();
  const ym = now.toISOString().slice(0, 7);
  const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYm = prevDate.toISOString().slice(0, 7);

  // Accounts & Cards
  sdk.write({
    kind: 'define_account',
    account: 'assets:maybank',
    label: 'Maybank2u Checking',
    accountKind: 'checking',
    currency: 'MYR',
    institution: 'Maybank',
    openingBalance: '8450.00',
    openingBalanceDate: `${prevYm}-01`,
  });
  sdk.write({
    kind: 'define_account',
    account: 'assets:tng',
    label: 'TNG eWallet',
    accountKind: 'ewallet',
    currency: 'MYR',
    institution: "Touch 'n Go",
    openingBalance: '320.00',
    openingBalanceDate: `${prevYm}-01`,
  });
  sdk.write({
    kind: 'define_account',
    account: 'liabilities:wise-visa',
    label: 'Hong Leong Wise Visa',
    accountKind: 'credit_card',
    currency: 'MYR',
    institution: 'Hong Leong',
    last4: '6172',
    creditLimit: '8000.00',
    statementDay: '10',
    dueDay: '28',
    cardStyle: 'swirl-sage-light',
  });

  // Categories & Groups
  sdk.write({
    kind: 'save_budget_groups',
    incomeLabel: 'Income',
    savingsLabel: 'Savings',
    expenseGroups: [
      { id: 'fixed', label: 'Fixed Bills', color: '#5F1EEC' },
      { id: 'lifestyle', label: 'Lifestyle', color: '#D97706' },
    ],
  });
  sdk.write({ kind: 'define_category', category: 'expenses:rent', groupId: 'fixed' });
  sdk.write({ kind: 'define_category', category: 'expenses:utilities', groupId: 'fixed' });
  sdk.write({ kind: 'define_category', category: 'expenses:groceries', groupId: 'lifestyle' });
  sdk.write({ kind: 'define_category', category: 'expenses:dining', groupId: 'lifestyle' });
  sdk.write({ kind: 'define_category', category: 'expenses:transport', groupId: 'lifestyle' });
  sdk.write({ kind: 'define_category', category: 'savings:emergency' });
  sdk.write({ kind: 'define_category', category: 'income:salary' });
  sdk.write({ kind: 'define_category', category: 'income:cashback' });

  // Realistic monthly entries (previous month + current month)
  const tx = (
    date: string,
    payee: string,
    category: string,
    account: string,
    amount: string,
    isIncome = false,
  ) => {
    sdk.write({
      kind: 'record_transaction',
      effectiveDate: date,
      payee,
      postings: isIncome
        ? [
            { account: category, amount: `-${amount}`, currency: 'MYR' },
            { account, amount, currency: 'MYR' },
          ]
        : [
            { account: category, amount, currency: 'MYR' },
            { account, amount: `-${amount}`, currency: 'MYR' },
          ],
    });
  };

  for (const m of [prevYm, ym]) {
    tx(`${m}-01`, 'Acme Tech Sdn Bhd', 'income:salary', 'assets:maybank', '6800.00', true);
    tx(`${m}-02`, 'Cashback Reward', 'income:cashback', 'assets:maybank', '85.00', true);
    tx(`${m}-03`, 'Horizon Residences', 'expenses:rent', 'assets:maybank', '1650.00');
    tx(`${m}-04`, 'TNB & Unifi Fibre', 'expenses:utilities', 'assets:maybank', '245.00');
    tx(`${m}-06`, 'Jaya Grocer', 'expenses:groceries', 'liabilities:wise-visa', '382.40');
    tx(`${m}-08`, 'Village Park Nasi Lemak', 'expenses:dining', 'assets:tng', '46.50');
    tx(`${m}-10`, 'Emergency Vault', 'savings:emergency', 'assets:maybank', '1200.00');
    tx(`${m}-12`, 'Petronas Setel', 'expenses:transport', 'liabilities:wise-visa', '95.00');
    tx(`${m}-14`, 'Sushi Zanmai', 'expenses:dining', 'liabilities:wise-visa', '128.00');
    tx(`${m}-15`, 'Village Grocer', 'expenses:groceries', 'liabilities:wise-visa', '214.80');
    tx(`${m}-16`, 'ZUS Coffee', 'expenses:dining', 'assets:tng', '15.90');
  }

  store.close();
  return dataDir;
}
