import Decimal from 'decimal.js';
import type { Posting } from './types.js';

// Configure high precision decimal arithmetic suitable for financial ledgers.
Decimal.set({
  precision: 40,
  rounding: Decimal.ROUND_HALF_UP,
});

const DECIMAL_STRING_RE = /^[+-]?\d+(?:\.\d+)?$/;

export function isValidDecimalString(value: string): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!DECIMAL_STRING_RE.test(trimmed)) return false;
  try {
    const d = new Decimal(trimmed);
    return d.isFinite();
  } catch {
    return false;
  }
}

export function toDecimal(value: string | Decimal): Decimal {
  if (value instanceof Decimal) return value;
  if (!isValidDecimalString(value)) {
    throw new Error(`Invalid decimal string: "${value}"`);
  }
  return new Decimal(value.trim());
}

/** Normalizes a decimal string with optional fixed fraction digits. */
export function normalizeDecimal(value: string | Decimal, decimals = 2): string {
  return toDecimal(value).toFixed(decimals);
}

/** Exact addition of two decimal strings. */
export function addDecimal(a: string, b: string, decimals?: number): string {
  const result = toDecimal(a).plus(toDecimal(b));
  return decimals !== undefined ? result.toFixed(decimals) : result.toString();
}

/** Exact subtraction (a - b) of two decimal strings. */
export function subDecimal(a: string, b: string, decimals?: number): string {
  const result = toDecimal(a).minus(toDecimal(b));
  return decimals !== undefined ? result.toFixed(decimals) : result.toString();
}

/** Exact multiplication of two decimal strings. */
export function mulDecimal(a: string, b: string, decimals?: number): string {
  const result = toDecimal(a).times(toDecimal(b));
  return decimals !== undefined ? result.toFixed(decimals) : result.toString();
}

/** Exact division (a / b) returning null on division by zero. */
export function divDecimal(a: string, b: string, decimals = 4): string | null {
  const divisor = toDecimal(b);
  if (divisor.isZero()) return null;
  return toDecimal(a).dividedBy(divisor).toFixed(decimals);
}

/** Exact sum of an iterable of decimal strings. */
export function sumDecimals(values: Iterable<string>, decimals?: number): string {
  let acc = new Decimal(0);
  for (const v of values) {
    acc = acc.plus(toDecimal(v));
  }
  return decimals !== undefined ? acc.toFixed(decimals) : acc.toString();
}

/** Returns negative if a < b, 0 if equal, positive if a > b. */
export function compareDecimal(a: string, b: string): number {
  return toDecimal(a).comparedTo(toDecimal(b));
}

export function isZeroDecimal(a: string): boolean {
  return toDecimal(a).isZero();
}

export function negateDecimal(a: string, decimals?: number): string {
  const result = toDecimal(a).negated();
  return decimals !== undefined ? result.toFixed(decimals) : result.toString();
}

export function absDecimal(a: string, decimals?: number): string {
  const result = toDecimal(a).abs();
  return decimals !== undefined ? result.toFixed(decimals) : result.toString();
}

/** Computes exact percentage used: (actual / budgeted) * 100. Returns null when budgeted <= 0. */
export function computePercentUsed(actual: string, budgeted: string): string | null {
  const budgetDec = toDecimal(budgeted);
  if (budgetDec.lte(0)) return null;
  return toDecimal(actual).abs().dividedBy(budgetDec).times(100).toFixed(1);
}

/** Computes savings rate percentage: ((income - expenses) / income) * 100. */
export function computeSavingsRate(income: string, expenses: string): string | null {
  const inc = toDecimal(income);
  if (inc.lte(0)) return null;
  const exp = toDecimal(expenses).abs();
  return inc.minus(exp).dividedBy(inc).times(100).toFixed(1);
}

/** Sums postings grouped by currency code. */
export function sumPostingsByCurrency(postings: Posting[]): Record<string, string> {
  const totals = new Map<string, Decimal>();
  for (const p of postings) {
    const cur = p.currency.toUpperCase();
    const prev = totals.get(cur) ?? new Decimal(0);
    totals.set(cur, prev.plus(toDecimal(p.amount)));
  }
  const out: Record<string, string> = {};
  for (const [currency, amount] of totals.entries()) {
    out[currency] = amount.toFixed(2);
  }
  return out;
}

/** Formats an exact decimal string with thousands separators and fixed decimals. */
export function formatMoney(amount: string, currency?: string, decimals = 2): string {
  const d = toDecimal(amount);
  const negative = d.isNegative();
  const fixed = d.abs().toFixed(decimals);
  const [intPart, fracPart] = fixed.split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const num = fracPart !== undefined ? `${grouped}.${fracPart}` : grouped;
  const signed = negative && !d.isZero() ? `-${num}` : num;
  return currency ? `${signed} ${currency}` : signed;
}

/** Computes account prefix balances from postings, keyed by "account|currency". */
export function accumulateBalances(
  postings: Posting[],
): Array<{ account: string; currency: string; balance: string }> {
  const map = new Map<string, Decimal>();
  for (const p of postings) {
    const key = `${p.account}|${p.currency.toUpperCase()}`;
    map.set(key, (map.get(key) ?? new Decimal(0)).plus(toDecimal(p.amount)));
  }
  return Array.from(map.entries())
    .map(([key, dec]) => {
      const [account, currency] = key.split('|');
      return { account, currency, balance: dec.toFixed(2) };
    })
    .sort((a, b) => a.account.localeCompare(b.account) || a.currency.localeCompare(b.currency));
}
