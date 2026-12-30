/**
 * Tier 1 deterministic merchant name normalizer.
 * Pure TypeScript, zero dependencies.
 */

const ID_PREFIX_RE =
  /\b(?:inv|invoice|ref|reference|txn|tx|order|ord|receipt|rcpt|id|no)[\s:#._-]*[a-z0-9-]*\d+[a-z0-9-]*\b/g;
const POS_ID_RE = /\bpos[\s:#._-]*\d+[a-z0-9-]*\b/g;
const HASH_ID_RE = /#\s*[a-z0-9-]*\d+[a-z0-9-]*\b/g;
const DELIMITERS_RE = /[*#@/\\_|:-]+/g;
const PUNCTUATION_RE = /[.,()[\]{}"'!?`~+=<>^&]+/g;
const LONG_NUMBERS_RE = /\b\d{4,}\b/g;
const STANDALONE_NUMBERS_RE = /\b\d+\b/g;
const CORP_NOISE_RE =
  /\b(?:sdn\s+bhd|pte\s+ltd|sdn|bhd|plt|enterprise|ent|malaysia|my|penang)\b/g;

const ABBREVIATION_MAP: Record<string, string> = {
  pymt: 'payment',
  pmt: 'payment',
  trf: 'transfer',
  tfr: 'transfer',
  atm: 'cash',
  pos: 'card',
};

/**
 * Cleans a raw payee/merchant string while preserving meaningful tokens
 * for character n-gram feature extraction.
 */
export function cleanMerchant(raw: string): string {
  if (!raw) return '';
  let s = raw.toLowerCase().trim();
  // Strip structured invoice/ref/txn/order/pos/hash IDs before replacing delimiters.
  s = s.replace(ID_PREFIX_RE, ' ');
  s = s.replace(POS_ID_RE, ' ');
  s = s.replace(HASH_ID_RE, ' ');
  // Replace delimiters and punctuation with spaces.
  s = s.replace(DELIMITERS_RE, ' ');
  s = s.replace(PUNCTUATION_RE, ' ');
  // Strip 4+ digit numbers (terminal IDs, zip codes, dates).
  s = s.replace(LONG_NUMBERS_RE, ' ');
  // Expand common banking/card abbreviations as whole words.
  s = s
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) => ABBREVIATION_MAP[tok] ?? tok)
    .join(' ');
  return s.replace(/\s+/g, ' ').trim();
}

/**
 * Produces the canonical grouping key for exact/trigram lookup and
 * `merchant_groups` aggregation.
 */
export function groupMerchant(raw: string): string {
  let s = cleanMerchant(raw);
  if (!s) return '';
  s = s.replace(CORP_NOISE_RE, ' ');
  s = s.replace(STANDALONE_NUMBERS_RE, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

const SYSTEM_PAYEES = new Set(['opening balance', 'balance adjustment']);
const PAREN_NOTE_RE = /\([^)]*\)/g;
const INSTALLMENT_RE = /\b\d+\s*\/\s*\d+\b/g;
const TRAILING_MONTH_RE =
  /\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)$/i;
const TRAILING_DASH_NOTE_RE = /\s+[-–—]\s+.*$/;
const TRAILING_PREP_NOTE_RE = /\s+(?:with|for)\s+.*$/i;
const PURE_NUMBER_RE = /^[\d\s.,-]+$/;

/**
 * Excludes one-off noisy memos, pure numbers, multi-item dumps, and system rows
 * from autocomplete without modifying underlying ledger history.
 */
export function shouldExcludeFromAutocomplete(raw: string): boolean {
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) return true;
  if (SYSTEM_PAYEES.has(trimmed.toLowerCase())) return true;
  if (PURE_NUMBER_RE.test(trimmed)) return true;
  if (trimmed.length > 42) return true;
  const plusCount = (trimmed.match(/\+/g) ?? []).length;
  const commaCount = (trimmed.match(/,/g) ?? []).length;
  if (plusCount >= 2 || commaCount >= 2) return true;
  return false;
}

/**
 * Strips universal, domain-agnostic receipt/memo noise (parentheticals,
 * installment fractions, trailing month names, and " - ..." / " with ..." notes).
 * Contains zero hardcoded brand names.
 */
export function stripAutocompleteNoise(raw: string): string {
  let s = raw.trim().replace(/\s+/g, ' ');
  if (!s) return '';
  s = s.replace(PAREN_NOTE_RE, ' ');
  s = s.replace(INSTALLMENT_RE, ' ');
  s = s.replace(TRAILING_DASH_NOTE_RE, '');
  s = s.replace(TRAILING_PREP_NOTE_RE, '');
  s = s.replace(TRAILING_MONTH_RE, '');
  s = s.replace(/^[-–—,.:;\s]+|[-–—,.:;\s]+$/g, '');
  return s.replace(/\s+/g, ' ').trim();
}
