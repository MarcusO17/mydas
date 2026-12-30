/**
 * Zero-I/O core domain types for mydas.
 * Single canonical ledger: no bookId fields anywhere.
 */

export type LedgerEventType =
  | 'transaction'
  | 'balance_assertion'
  | 'rate_snapshot'
  | 'correction'
  | 'budget_allocation'
  | 'account_definition';

export type AccountKind =
  | 'checking'
  | 'savings'
  | 'credit_card'
  | 'ewallet'
  | 'cash'
  | 'investment'
  | 'other';

export interface AccountDefinition {
  /** Canonical ledger path, e.g. "assets:checking", "liabilities:credit-card:maybank". */
  account: string;
  /** Human-readable display label, e.g. "Maybank Visa". */
  label: string;
  /** Account classification / payment type. */
  kind: AccountKind;
  /** Default currency code, e.g. "MYR". */
  currency: string;
}

export interface Posting {
  /** Hierarchical account path, e.g. "expenses:food", "assets:checking", "income:salary". */
  account: string;
  /** Exact decimal string, e.g. "-12.50" or "1200.00". Never an IEEE 754 float. */
  amount: string;
  /** ISO-4217-style uppercase currency code, e.g. "MYR", "USD". */
  currency: string;
}

export interface LedgerEvent {
  /** 26-character Crockford Base32 ULID preserving audit/ingestion order. */
  id: string;
  /** Optional transaction / bank-posted date (ISO-8601 YYYY-MM-DD). Defaults to effectiveDate. */
  date?: string;
  /** ISO-8601 effective/budget date (YYYY-MM-DD). */
  effectiveDate: string;
  /** Event classification. */
  type: LedgerEventType;
  /** Optional counterparty / merchant. */
  payee?: string;
  /** Optional human-readable description or memo. */
  narration?: string;
  /** Optional classification tags. */
  tags?: string[];
  /** Zero or more exact decimal postings. */
  postings: Posting[];
  /** Extensible string metadata (e.g. voids, replaces, period, category, account, label, kind). */
  meta?: Record<string, string>;
}

/** Input shape for creating a new event when id is auto-assigned. */
export type NewLedgerEvent = Omit<LedgerEvent, 'id'> & { id?: string };

export type ValidationIssue = {
  field: string;
  message: string;
};

export type ValidationResult =
  | { ok: true; issues: [] }
  | { ok: false; issues: ValidationIssue[] };

export interface BudgetAllocationMeta {
  period: string;   // YYYY-MM
  category: string; // e.g. "expenses:food", "income:salary", "savings:emergency"
  currency: string; // e.g. "MYR"
  amount: string;   // exact non-negative decimal string
}

export interface AccountBalance {
  account: string;
  currency: string;
  balance: string;
}
