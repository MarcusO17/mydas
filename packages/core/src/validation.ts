import { isValidDecimalString, sumPostingsByCurrency, isZeroDecimal } from './decimal.js';
import type {
  LedgerEvent,
  LedgerEventType,
  Posting,
  ValidationIssue,
  ValidationResult,
} from './types.js';
import { isValidUlid } from './ulid.js';

export const ALLOWED_EVENT_TYPES: readonly LedgerEventType[] = [
  'transaction',
  'balance_assertion',
  'rate_snapshot',
  'correction',
  'budget_allocation',
  'account_definition',
  'category_definition',
  'budget_group_config',
  'statement_attachment',
] as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const CURRENCY_RE = /^[A-Z]{3,5}$/;

export function isValidIsoDate(value: string): boolean {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

export function isValidPeriod(value: string): boolean {
  return typeof value === 'string' && PERIOD_RE.test(value);
}

export function isValidCurrency(value: string): boolean {
  return typeof value === 'string' && CURRENCY_RE.test(value.toUpperCase());
}

export function validatePosting(posting: Posting, index: number): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const prefix = `postings[${index}]`;

  if (!posting || typeof posting !== 'object') {
    return [{ field: prefix, message: 'Posting must be an object.' }];
  }
  if (typeof posting.account !== 'string' || posting.account.trim().length === 0) {
    issues.push({ field: `${prefix}.account`, message: 'Account path is required.' });
  }
  if (!isValidDecimalString(posting.amount)) {
    issues.push({
      field: `${prefix}.amount`,
      message: `Amount must be an exact decimal string (got "${posting.amount}").`,
    });
  }
  if (!isValidCurrency(posting.currency)) {
    issues.push({
      field: `${prefix}.currency`,
      message: `Currency must be a 3-5 letter code (got "${posting.currency}").`,
    });
  }
  return issues;
}

/**
 * Checks whether a set of postings sums to zero per currency.
 * Returns the list of imbalanced currency codes with their residual sums.
 */
export function findCurrencyImbalances(
  postings: Posting[],
): Array<{ currency: string; residual: string }> {
  const totals = sumPostingsByCurrency(postings);
  const imbalanced: Array<{ currency: string; residual: string }> = [];
  for (const [currency, total] of Object.entries(totals)) {
    if (!isZeroDecimal(total)) {
      imbalanced.push({ currency, residual: total });
    }
  }
  return imbalanced;
}

export interface ValidateEventOptions {
  /** When true, multi-posting transactions must sum to 0 per currency. Default: false. */
  requireBalanced?: boolean;
}

export function validateEvent(
  event: LedgerEvent,
  options: ValidateEventOptions = {},
): ValidationResult {
  const issues: ValidationIssue[] = [];

  if (!event || typeof event !== 'object') {
    return { ok: false, issues: [{ field: 'event', message: 'Event must be an object.' }] };
  }

  if (!isValidUlid(event.id)) {
    issues.push({ field: 'id', message: `Invalid ULID: "${event.id}".` });
  }

  if (event.date !== undefined && !isValidIsoDate(event.date)) {
    issues.push({
      field: 'date',
      message: `date must be a valid ISO-8601 YYYY-MM-DD date (got "${event.date}").`,
    });
  }

  if (!isValidIsoDate(event.effectiveDate)) {
    issues.push({
      field: 'effectiveDate',
      message: `effectiveDate must be a valid ISO-8601 YYYY-MM-DD date (got "${event.effectiveDate}").`,
    });
  }

  if (!ALLOWED_EVENT_TYPES.includes(event.type)) {
    issues.push({
      field: 'type',
      message: `Unsupported event type: "${String(event.type)}".`,
    });
  }

  if (!Array.isArray(event.postings)) {
    issues.push({ field: 'postings', message: 'postings must be an array.' });
  } else {
    event.postings.forEach((p, idx) => {
      issues.push(...validatePosting(p, idx));
    });

    if (event.type === 'transaction' && event.postings.length === 0) {
      issues.push({
        field: 'postings',
        message: 'A transaction must contain at least one posting.',
      });
    }

    if (
      options.requireBalanced &&
      event.type === 'transaction' &&
      event.postings.length >= 2 &&
      issues.length === 0
    ) {
      const imbalances = findCurrencyImbalances(event.postings);
      for (const imb of imbalances) {
        issues.push({
          field: 'postings',
          message: `Transaction is imbalanced in ${imb.currency} by ${imb.residual}.`,
        });
      }
    }
  }

  if (event.type === 'budget_allocation') {
    const period = event.meta?.period ?? event.effectiveDate.slice(0, 7);
    const category = event.meta?.category ?? event.postings[0]?.account;
    if (!isValidPeriod(period)) {
      issues.push({
        field: 'meta.period',
        message: `Budget allocation period must be YYYY-MM (got "${period}").`,
      });
    }
    if (!category || category.trim().length === 0) {
      issues.push({
        field: 'meta.category',
        message: 'Budget allocation requires a category path (meta.category or postings[0].account).',
      });
    }
    if (event.postings.length === 0 && !isValidDecimalString(event.meta?.amount ?? '')) {
      issues.push({
        field: 'meta.amount',
        message: 'Budget allocation requires an exact decimal amount in postings or meta.amount.',
      });
    }
  }

  if (event.type === 'correction') {
    const targetId = event.meta?.voids ?? event.meta?.replaces;
    if (!targetId || !isValidUlid(targetId)) {
      issues.push({
        field: 'meta.voids',
        message: 'Correction events must reference an original event ULID via meta.voids or meta.replaces.',
      });
    }
  }

  if (event.type === 'account_definition') {
    if (!event.meta?.account || event.meta.account.trim().length === 0) {
      issues.push({
        field: 'meta.account',
        message: 'Account definition requires meta.account.',
      });
    }
    if (!event.meta?.label || event.meta.label.trim().length === 0) {
      issues.push({
        field: 'meta.label',
        message: 'Account definition requires meta.label.',
      });
    }
  }

  if (event.type === 'category_definition') {
    if (!event.meta?.category || event.meta.category.trim().length === 0) {
      issues.push({
        field: 'meta.category',
        message: 'Category definition requires meta.category.',
      });
    }
  }

  if (event.type === 'budget_group_config') {
    if (!event.meta?.configJson || event.meta.configJson.trim().length === 0) {
      issues.push({
        field: 'meta.configJson',
        message: 'Budget group config requires meta.configJson.',
      });
    }
  }

  if (event.type === 'statement_attachment') {
    const sha = event.meta?.attachmentSha256 ?? '';
    if (!/^[a-f0-9]{64}$/i.test(sha)) {
      issues.push({
        field: 'meta.attachmentSha256',
        message: 'Statement attachment requires a 64-character hex SHA-256 hash.',
      });
    }
    if (!event.meta?.account || event.meta.account.trim().length === 0) {
      issues.push({
        field: 'meta.account',
        message: 'Statement attachment requires meta.account.',
      });
    }
    if (!isValidPeriod(event.meta?.period ?? '')) {
      issues.push({
        field: 'meta.period',
        message: 'Statement attachment requires meta.period in YYYY-MM format.',
      });
    }
  }

  if (event.tags !== undefined && !Array.isArray(event.tags)) {
    issues.push({ field: 'tags', message: 'tags must be an array of strings.' });
  }

  return issues.length === 0 ? { ok: true, issues: [] } : { ok: false, issues };
}

/** Extracts normalized account category prefix, e.g. "expenses:food:coffee" -> "expenses:food". */
export function getCategoryPrefix(account: string, depth = 2): string {
  const parts = account.trim().toLowerCase().split(':').filter(Boolean);
  if (parts.length <= depth) return parts.join(':');
  return parts.slice(0, depth).join(':');
}

/** Returns YYYY-MM period for an ISO-8601 date. */
export function dateToPeriod(effectiveDate: string): string {
  return effectiveDate.slice(0, 7);
}
