import { isValidDecimalString, negateDecimal, toDecimal, type Posting } from '@mydas/core';
import type { WriteCommand } from '@mydas/sdk';

export interface QuickEntryDraft {
  effectiveDate: string;
  payee: string;
  narration?: string;
  tags?: string[];
  postings: Posting[];
}

export const COMMON_ACCOUNTS = [
  'expenses:food',
  'expenses:groceries',
  'expenses:transport',
  'expenses:housing',
  'expenses:utilities',
  'expenses:health',
  'expenses:dining',
  'expenses:shopping',
  'expenses:subscriptions',
  'expenses:travel',
  'income:salary',
  'income:freelance',
  'income:interest',
  'assets:checking',
  'assets:savings',
  'assets:cash',
  'liabilities:credit-card',
] as const;

export const COMMON_CURRENCIES = ['MYR', 'USD', 'SGD', 'EUR', 'GBP'] as const;

/**
 * Builds a balanced double-entry posting pair for a simple expense or income entry.
 */
export function buildBalancedPair(
  categoryAccount: string,
  offsetAccount: string,
  amount: string,
  currency: string,
): Posting[] {
  const cleanAmount = toDecimal(amount).abs().toFixed(2);
  const cleanCurrency = currency.toUpperCase();
  if (categoryAccount.toLowerCase().startsWith('income:')) {
    return [
      { account: categoryAccount, amount: negateDecimal(cleanAmount, 2), currency: cleanCurrency },
      { account: offsetAccount, amount: cleanAmount, currency: cleanCurrency },
    ];
  }
  return [
    { account: categoryAccount, amount: cleanAmount, currency: cleanCurrency },
    { account: offsetAccount, amount: negateDecimal(cleanAmount, 2), currency: cleanCurrency },
  ];
}

export function buildRecordTransactionCommand(draft: QuickEntryDraft): WriteCommand {
  const validPostings = draft.postings.filter(
    (p) => p.account.trim().length > 0 && isValidDecimalString(p.amount),
  );
  return {
    kind: 'record_transaction',
    effectiveDate: draft.effectiveDate,
    payee: draft.payee,
    narration: draft.narration,
    tags: draft.tags,
    postings: validPostings,
  };
}
