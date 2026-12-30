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
import {
  groupMerchant,
  shouldExcludeFromAutocomplete,
  stripAutocompleteNoise,
} from './normalize.js';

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

export interface PayeeCompletionOption {
  value: string;       // Display payee preserving latest user casing, e.g. "ZUS Coffee", "FSM VWRA"
  category: string;    // Canonical category path, e.g. "expenses:dining-out"
  avgAmount: number;   // Rounded 2-decimal mean positive amount, e.g. 12.5
  score: number;       // Frecency + match-tier score
  confidence: number;  // Deterministic 0..1 confidence from match strength, frecency & category agreement
  account?: string;    // Most recent offset account path, e.g. "assets:checking:main"
  tags?: string[];     // Most recent tags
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

/**
 * Returns frecency-ranked payee completions for inline ghost text and dropdown autocomplete.
 * Uses zero hardcoded brand aliases: applies generic structural noise stripping,
 * whitespace-collapsed grouping (e.g. "Aunty Q" == "AuntyQ"), and data-driven
 * prefix consolidation derived purely from the user's ledger history.
 */
export function getPayeeCompletions(
  db: Database.Database,
  query: string,
  opts?: { limit?: number; referenceDate?: string; maxAgeDays?: number },
): PayeeCompletionOption[] {
  const limit = Math.max(1, Math.min(20, opts?.limit ?? 6));
  const maxAgeDays = opts?.maxAgeDays ?? 180;
  const rawRows = db
    .prepare(`
      SELECT e.id AS event_id, e.effective_date, e.payee, e.tags_json, p.account, p.amount
      FROM events e
      JOIN postings p ON p.event_id = e.id
      WHERE e.is_voided = 0
        AND e.type IN ('transaction', 'correction')
        AND e.payee IS NOT NULL
        AND trim(e.payee) != ''
      ORDER BY e.effective_date ASC, e.id ASC, p.id ASC
    `)
    .all() as Array<{
    event_id: string;
    effective_date: string;
    payee: string;
    tags_json: string;
    account: string;
    amount: string;
  }>;

  const eventMap = new Map<
    string,
    {
      effectiveDate: string;
      payee: string;
      tags: string[];
      postings: Array<{ account: string; amount: string }>;
    }
  >();

  for (const r of rawRows) {
    let ev = eventMap.get(r.event_id);
    if (!ev) {
      ev = {
        effectiveDate: r.effective_date,
        payee: r.payee,
        tags: parseTags(r.tags_json),
        postings: [],
      };
      eventMap.set(r.event_id, ev);
    }
    ev.postings.push({ account: r.account, amount: r.amount });
  }

  interface PayeeAccum {
    key: string;             // whitespace-collapsed lowercase key
    value: string;           // display label
    lowerValue: string;
    firstWord: string;       // lowercase first token (for auto prefix consolidation)
    categoryCounts: Map<string, number>;
    category: string;
    account: string;
    tags: string[];
    lastDate: string;
    txCount: number;
    amountSum: number;
  }

  // Pass 1: clean structurally & aggregate by whitespace-collapsed key
  const stageOne = new Map<string, PayeeAccum>();
  let maxDateMs = 0;

  for (const ev of eventMap.values()) {
    if (shouldExcludeFromAutocomplete(ev.payee)) continue;

    const cleanedDisplay = stripAutocompleteNoise(ev.payee);
    if (!cleanedDisplay || shouldExcludeFromAutocomplete(cleanedDisplay)) continue;

    const categoryPosting =
      ev.postings.find((p) => p.account.toLowerCase().startsWith('expenses:')) ??
      ev.postings.find((p) => p.account.toLowerCase().startsWith('income:')) ??
      ev.postings.find((p) => p.account.toLowerCase().startsWith('savings:')) ??
      ev.postings.find((p) => p.account.toLowerCase().startsWith('funds:'));
    if (!categoryPosting) continue;

    const offsetPosting = ev.postings.find((p) => {
      const l = p.account.toLowerCase();
      return l.startsWith('assets:') || l.startsWith('liabilities:');
    });

    const lowerValue = cleanedDisplay.toLowerCase();
    const compactKey = lowerValue.replace(/\s+/g, '');
    const firstWord = lowerValue.split(/\s+/)[0] ?? '';
    const category = categoryPosting.account.trim().toLowerCase();
    const account = offsetPosting ? offsetPosting.account.trim().toLowerCase() : '';
    const amtNum = Math.abs(Number(categoryPosting.amount));
    const validAmt = Number.isFinite(amtNum) ? amtNum : 0;

    const dateMs = Date.parse(`${ev.effectiveDate}T00:00:00Z`);
    if (Number.isFinite(dateMs) && dateMs > maxDateMs) {
      maxDateMs = dateMs;
    }

    let acc = stageOne.get(compactKey);
    if (!acc) {
      acc = {
        key: compactKey,
        value: cleanedDisplay,
        lowerValue,
        firstWord,
        categoryCounts: new Map(),
        category,
        account,
        tags: ev.tags,
        lastDate: ev.effectiveDate,
        txCount: 0,
        amountSum: 0,
      };
      stageOne.set(compactKey, acc);
    }
    acc.value = cleanedDisplay;
    acc.lowerValue = lowerValue;
    acc.category = category;
    acc.categoryCounts.set(category, (acc.categoryCounts.get(category) ?? 0) + 1);
    acc.account = account;
    acc.tags = ev.tags;
    acc.lastDate = ev.effectiveDate;
    acc.txCount += 1;
    acc.amountSum += validAmt;
  }

  if (stageOne.size === 0) return [];

  // Pass 2: data-driven prefix consolidation (learns directly from ledger entries).
  // Fold longer variants into a single head payee when:
  //   (a) that first word already exists as its own standalone payee (len >= 3), OR
  //   (b) that first word (len >= 4) appears across >= 2 distinct payees sharing a dominant category.
  const standaloneHeads = new Set<string>();
  const prefixVariants = new Map<string, PayeeAccum[]>();

  for (const acc of stageOne.values()) {
    if (!acc.lowerValue.includes(' ') && acc.firstWord.length >= 3) {
      standaloneHeads.add(acc.firstWord);
    }
    if (acc.firstWord.length >= 3) {
      const list = prefixVariants.get(acc.firstWord) ?? [];
      list.push(acc);
      prefixVariants.set(acc.firstWord, list);
    }
  }

  const foldablePrefixes = new Map<string, string>(); // prefix -> preferred display label
  for (const [prefix, group] of prefixVariants.entries()) {
    if (group.length < 2) continue;

    const standalone = group.find((g) => !g.lowerValue.includes(' '));
    const dominantCatCounts = new Map<string, number>();
    let totalGroupTx = 0;
    for (const g of group) {
      for (const [cat, cnt] of g.categoryCounts.entries()) {
        dominantCatCounts.set(cat, (dominantCatCounts.get(cat) ?? 0) + cnt);
        totalGroupTx += cnt;
      }
    }
    let topCatCount = 0;
    for (const cnt of dominantCatCounts.values()) {
      if (cnt > topCatCount) topCatCount = cnt;
    }
    const agreement = totalGroupTx > 0 ? topCatCount / totalGroupTx : 0;

    if (standaloneHeads.has(prefix) && standalone) {
      foldablePrefixes.set(prefix, standalone.value);
    } else if (prefix.length >= 4 && agreement >= 0.6) {
      // Title-case/preserve the most frequent casing of the prefix head
      const label = prefix.charAt(0).toUpperCase() + prefix.slice(1);
      foldablePrefixes.set(prefix, label);
    }
  }

  const byKey = new Map<string, PayeeAccum>();
  for (const acc of stageOne.values()) {
    const foldLabel = foldablePrefixes.get(acc.firstWord);
    const targetKey = foldLabel ? `prefix:${acc.firstWord}` : acc.key;
    let merged = byKey.get(targetKey);
    if (!merged) {
      merged = {
        key: targetKey,
        value: foldLabel ?? acc.value,
        lowerValue: (foldLabel ?? acc.value).toLowerCase(),
        firstWord: acc.firstWord,
        categoryCounts: new Map(acc.categoryCounts),
        category: acc.category,
        account: acc.account,
        tags: acc.tags,
        lastDate: acc.lastDate,
        txCount: acc.txCount,
        amountSum: acc.amountSum,
      };
      byKey.set(targetKey, merged);
    } else {
      merged.txCount += acc.txCount;
      merged.amountSum += acc.amountSum;
      for (const [cat, cnt] of acc.categoryCounts.entries()) {
        merged.categoryCounts.set(cat, (merged.categoryCounts.get(cat) ?? 0) + cnt);
      }
      if (acc.lastDate >= merged.lastDate) {
        merged.lastDate = acc.lastDate;
        merged.category = acc.category;
        merged.account = acc.account;
        merged.tags = acc.tags;
      }
    }
  }

  const parsedRefMs = opts?.referenceDate
    ? Date.parse(`${opts.referenceDate}T00:00:00Z`)
    : Date.now();
  const baseRefMs = Number.isFinite(parsedRefMs) ? parsedRefMs : Date.now();
  const refMs = Math.max(baseRefMs, maxDateMs || baseRefMs);

  const q = query.trim().replace(/\s+/g, ' ').toLowerCase();
  const groupedQ = q.length >= 2 ? groupMerchant(q) : '';

  const scored: Array<{ acc: PayeeAccum; rawScore: number; confidence: number }> = [];

  for (const acc of byKey.values()) {
    const lastDateMs = Date.parse(`${acc.lastDate}T00:00:00Z`);
    const daysSince = Number.isFinite(lastDateMs)
      ? Math.max(0, (refMs - lastDateMs) / 86400000)
      : 0;
    if (daysSince > maxAgeDays) continue;
    const recencyWeight = 1 / (1 + daysSince / 30);
    const freqNorm = Math.min(1, Math.log1p(acc.txCount) / Math.log1p(8));
    const frecency = Math.pow(acc.txCount, 0.75) * (0.35 + 0.65 * recencyWeight);

    // Deterministic category agreement (0..1)
    let topCat = acc.category;
    let topCatCount = 0;
    for (const [cat, cnt] of acc.categoryCounts.entries()) {
      if (cnt > topCatCount) {
        topCatCount = cnt;
        topCat = cat;
      }
    }
    const categoryAgreement = acc.txCount > 0 ? topCatCount / acc.txCount : 1;
    acc.category = topCat;

    let rawScore: number | null = null;
    let matchStrength = 0.5;
    if (q.length === 0) {
      rawScore = frecency;
      matchStrength = 0.5 + 0.35 * freqNorm;
    } else if (acc.lowerValue.startsWith(q)) {
      rawScore = 1000 + frecency;
      matchStrength = 1.0;
    } else if (acc.lowerValue.split(/[\s\-_/(),.]+/).some((w) => w.startsWith(q))) {
      rawScore = 500 + frecency;
      matchStrength = 0.72;
    } else if (
      acc.lowerValue.includes(q) ||
      (groupedQ.length >= 2 && groupMerchant(acc.value).includes(groupedQ))
    ) {
      rawScore = 100 + frecency;
      matchStrength = 0.45;
    }

    if (rawScore !== null) {
      const confidence = Math.max(
        0,
        Math.min(1, matchStrength * (0.55 + 0.25 * categoryAgreement + 0.2 * recencyWeight)),
      );
      scored.push({ acc, rawScore, confidence });
    }
  }

  scored.sort(
    (a, b) =>
      b.rawScore - a.rawScore ||
      b.acc.lastDate.localeCompare(a.acc.lastDate) ||
      a.acc.value.localeCompare(b.acc.value),
  );

  return scored.slice(0, limit).map(({ acc, rawScore, confidence }) => ({
    value: acc.value,
    category: acc.category,
    avgAmount:
      acc.txCount > 0 ? Math.round((acc.amountSum / acc.txCount) * 100) / 100 : 0,
    score: Math.round(rawScore * 10000) / 10000,
    confidence: Math.round(confidence * 10000) / 10000,
    account: acc.account || undefined,
    tags: acc.tags,
  }));
}
