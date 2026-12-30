/**
 * Tier 2 early-exit nearest neighbor lookup (exact -> FTS5 trigram + Dice)
 * with Tier 3 feature-hashed logistic regression fallback.
 */
import type Database from 'better-sqlite3';
import {
  predictMerchantClassifier,
  type RankedCategoryPrediction,
  type SerializedClassifierModel,
} from './classifier.js';
import { groupMerchant } from './normalize.js';

export type SuggestionSource = 'exact' | 'trigram' | 'classifier';

export interface SuggestEntryInput {
  payee: string;
  account?: string | null;
  amount?: number | string | null;
  date?: string | null;
}

export interface EntrySuggestion {
  category: string;
  account?: string;
  tags: string[];
  suggestedAmount?: string;
  medianDeltaDays?: number | null;
  confidence: number;
  source: SuggestionSource;
  matchedMerchant?: string;
  alternatives: RankedCategoryPrediction[];
}

interface MerchantGroupRow {
  canonical_merchant: string;
  account: string;
  most_recent_category: string;
  most_recent_tags: string;
  tx_count: number;
  avg_amount: number;
  median_delta_days: number | null;
  last_date: string;
}

function parseTags(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((t) => String(t)).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function toBigrams(s: string): Map<string, number> {
  const counts = new Map<string, number>();
  if (s.length < 2) return counts;
  for (let i = 0; i < s.length - 1; i++) {
    const bg = s.slice(i, i + 2);
    counts.set(bg, (counts.get(bg) ?? 0) + 1);
  }
  return counts;
}

/** Sørensen–Dice coefficient over character bigrams (0..1). */
export function diceSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bgA = toBigrams(a);
  const bgB = toBigrams(b);
  let overlap = 0;
  let totalA = 0;
  let totalB = 0;
  for (const count of bgA.values()) totalA += count;
  for (const count of bgB.values()) totalB += count;
  for (const [bg, countA] of bgA.entries()) {
    const countB = bgB.get(bg);
    if (countB !== undefined) {
      overlap += Math.min(countA, countB);
    }
  }
  return (2 * overlap) / (totalA + totalB);
}

function escapeFtsPhrase(term: string): string {
  return `"${term.replace(/"/g, '""')}"`;
}

function buildRowSuggestion(
  row: MerchantGroupRow,
  confidence: number,
  source: 'exact' | 'trigram',
  alternatives: RankedCategoryPrediction[] = [],
): EntrySuggestion {
  const primaryAlt: RankedCategoryPrediction = {
    category: row.most_recent_category,
    confidence,
  };
  const dedupedAlts: RankedCategoryPrediction[] = [primaryAlt];
  for (const alt of alternatives) {
    if (!dedupedAlts.some((d) => d.category === alt.category)) {
      dedupedAlts.push(alt);
    }
    if (dedupedAlts.length >= 3) break;
  }

  return {
    category: row.most_recent_category,
    account: row.account,
    tags: parseTags(row.most_recent_tags),
    suggestedAmount:
      Number.isFinite(row.avg_amount) && row.avg_amount > 0
        ? row.avg_amount.toFixed(2)
        : undefined,
    medianDeltaDays: row.median_delta_days,
    confidence: Math.round(confidence * 10000) / 10000,
    source,
    matchedMerchant: row.canonical_merchant,
    alternatives: dedupedAlts,
  };
}

function loadModelFromDb(db: Database.Database): SerializedClassifierModel | null {
  try {
    const row = db
      .prepare("SELECT model_json FROM autofill_model WHERE id = 'default'")
      .get() as { model_json: string } | undefined;
    if (!row?.model_json) return null;
    return JSON.parse(row.model_json) as SerializedClassifierModel;
  } catch {
    return null;
  }
}

function queryTrigramCandidates(db: Database.Database, canonical: string): string[] {
  if (canonical.length < 3) return [];

  const stmt = db.prepare(
    'SELECT DISTINCT canonical_merchant FROM merchant_fts WHERE merchant_fts MATCH ? LIMIT 15',
  );
  try {
    const phraseRows = stmt.all(escapeFtsPhrase(canonical)) as Array<{
      canonical_merchant: string;
    }>;
    if (phraseRows.length > 0) {
      return phraseRows.map((r) => r.canonical_merchant);
    }
  } catch {
    // Ignore malformed FTS match edge cases and fall through to token OR / classifier.
  }

  const tokens = canonical.split(/\s+/).filter((t) => t.length >= 3);
  if (tokens.length === 0) return [];
  const orQuery = tokens.map(escapeFtsPhrase).join(' OR ');
  try {
    const rows = stmt.all(orQuery) as Array<{ canonical_merchant: string }>;
    return rows.map((r) => r.canonical_merchant);
  } catch {
    return [];
  }
}

/**
 * Runs the 3-tier auto-fill pipeline:
 * 1. Exact hit on `merchant_groups` (canonical_merchant, account)
 * 2. FTS5 trigram + Dice similarity (>= 0.72) when canonical length >= 3
 * 3. Feature-hashed logistic regression fallback
 */
export function suggestEntry(
  db: Database.Database,
  input: SuggestEntryInput,
  cachedModel?: SerializedClassifierModel | null,
): EntrySuggestion | null {
  const canonical = groupMerchant(input.payee);
  if (canonical.length < 2) return null;

  const account = input.account?.trim().toLowerCase() || null;

  // Tier 1/2a: Exact match on (canonical_merchant, account)
  if (account) {
    const exactWithAccount = db
      .prepare(
        `SELECT canonical_merchant, account, most_recent_category, most_recent_tags,
                tx_count, avg_amount, median_delta_days, last_date
         FROM merchant_groups
         WHERE canonical_merchant = ? AND account = ?`,
      )
      .get(canonical, account) as MerchantGroupRow | undefined;

    if (exactWithAccount) {
      return buildRowSuggestion(exactWithAccount, 0.99, 'exact');
    }
  }

  // Exact merchant hit on any account
  const exactAny = db
    .prepare(
      `SELECT canonical_merchant, account, most_recent_category, most_recent_tags,
              tx_count, avg_amount, median_delta_days, last_date
       FROM merchant_groups
       WHERE canonical_merchant = ?
       ORDER BY tx_count DESC, last_date DESC
       LIMIT 1`,
    )
    .get(canonical) as MerchantGroupRow | undefined;

  if (exactAny) {
    return buildRowSuggestion(exactAny, account ? 0.95 : 0.99, 'exact');
  }

  // Tier 2b: Fuzzy FTS5 trigram match (strictly guarded for length >= 3)
  if (canonical.length >= 3) {
    const candidates = queryTrigramCandidates(db, canonical);
    if (candidates.length > 0) {
      const queryTokens = canonical.split(/\s+/).filter(Boolean);
      const isPrefixOrTokenMatch = (candidate: string): boolean => {
        if (candidate.startsWith(`${canonical} `)) return true;
        const candTokens = new Set(candidate.split(/\s+/).filter(Boolean));
        return queryTokens.length > 0 && queryTokens.every((qt) => candTokens.has(qt));
      };

      const lookupCategoryForCandidate = (candidate: string): string | null => {
        if (account) {
          const rAcc = db
            .prepare(
              `SELECT most_recent_category FROM merchant_groups
               WHERE canonical_merchant = ? AND account = ?`,
            )
            .get(candidate, account) as { most_recent_category: string } | undefined;
          if (rAcc) return rAcc.most_recent_category;
        }
        const rAny = db
          .prepare(
            `SELECT most_recent_category FROM merchant_groups
             WHERE canonical_merchant = ?
             ORDER BY tx_count DESC, last_date DESC LIMIT 1`,
          )
          .get(candidate) as { most_recent_category: string } | undefined;
        return rAny?.most_recent_category ?? null;
      };

      const tokenMatched = candidates.filter(isPrefixOrTokenMatch);
      const matchedCategories = new Set<string>();
      for (const cand of tokenMatched) {
        const cat = lookupCategoryForCandidate(cand);
        if (cat) matchedCategories.add(cat);
      }
      const unanimousBoost = matchedCategories.size === 1 ? 0.88 : 0.78;

      const scored = candidates
        .map((candidate) => {
          const dice = diceSimilarity(canonical, candidate);
          const boosted = isPrefixOrTokenMatch(candidate) ? Math.max(dice, unanimousBoost) : dice;
          return { candidate, score: boosted };
        })
        .sort((a, b) => b.score - a.score);

      const top = scored[0];
      if (top && top.score >= 0.72) {
        let bestRow: MerchantGroupRow | undefined;
        if (account) {
          bestRow = db
            .prepare(
              `SELECT canonical_merchant, account, most_recent_category, most_recent_tags,
                      tx_count, avg_amount, median_delta_days, last_date
               FROM merchant_groups
               WHERE canonical_merchant = ? AND account = ?`,
            )
            .get(top.candidate, account) as MerchantGroupRow | undefined;
        }
        if (!bestRow) {
          bestRow = db
            .prepare(
              `SELECT canonical_merchant, account, most_recent_category, most_recent_tags,
                      tx_count, avg_amount, median_delta_days, last_date
               FROM merchant_groups
               WHERE canonical_merchant = ?
               ORDER BY tx_count DESC, last_date DESC
               LIMIT 1`,
            )
            .get(top.candidate) as MerchantGroupRow | undefined;
        }

        if (bestRow) {
          const alts: RankedCategoryPrediction[] = [];
          for (const item of scored.slice(1, 5)) {
            const r = db
              .prepare(
                `SELECT most_recent_category FROM merchant_groups
                 WHERE canonical_merchant = ?
                 ORDER BY tx_count DESC, last_date DESC LIMIT 1`,
              )
              .get(item.candidate) as { most_recent_category: string } | undefined;
            if (r) {
              alts.push({
                category: r.most_recent_category,
                confidence: Math.round(item.score * 10000) / 10000,
              });
            }
          }
          return buildRowSuggestion(bestRow, top.score, 'trigram', alts);
        }
      }
    }
  }

  // Tier 3: Feature-hashed logistic regression fallback
  const model = cachedModel !== undefined ? cachedModel : loadModelFromDb(db);
  if (!model) return null;

  const preds = predictMerchantClassifier(model, {
    payee: input.payee,
    amount: input.amount,
    date: input.date,
    account,
  });
  if (preds.length === 0) return null;

  return {
    category: preds[0].category,
    tags: [],
    confidence: preds[0].confidence,
    source: 'classifier',
    alternatives: preds,
  };
}
