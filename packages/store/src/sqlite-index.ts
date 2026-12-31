import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getCategoryPrefix, isValidDecimalString, toDecimal } from '@mydas/core';
import type { LedgerEvent } from '@mydas/core';
import {
  getPayeeCompletions,
  groupMerchant,
  suggestEntry as runSuggestEntry,
  trainMerchantClassifier,
  type ClassifierSample,
  type EntrySuggestion,
  type PayeeCompletionOption,
  type SerializedClassifierModel,
  type SuggestEntryInput,
} from './autofill/index.js';

const SCHEMA_SQL = `
CREATE TABLE events (
  id TEXT PRIMARY KEY,
  posted_date TEXT,
  effective_date TEXT NOT NULL,
  period TEXT NOT NULL,
  type TEXT NOT NULL,
  payee TEXT,
  narration TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  meta_json TEXT NOT NULL DEFAULT '{}',
  is_voided INTEGER NOT NULL DEFAULT 0,
  replaced_by TEXT
);

CREATE TABLE accounts (
  account TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  kind TEXT NOT NULL,
  currency TEXT NOT NULL,
  meta_json TEXT NOT NULL DEFAULT '{}',
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE
);

CREATE TABLE categories (
  category TEXT PRIMARY KEY,
  section TEXT NOT NULL,
  group_id TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE
);

CREATE TABLE budget_groups (
  id TEXT PRIMARY KEY,
  config_json TEXT NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE
);

CREATE TABLE documents (
  sha256 TEXT NOT NULL,
  account TEXT NOT NULL,
  period TEXT NOT NULL,
  original_name TEXT NOT NULL,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  attached_at TEXT NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  PRIMARY KEY (account, period, sha256)
);

CREATE INDEX idx_documents_account_period ON documents (account, period);

CREATE INDEX idx_events_effective_date ON events (effective_date, id);
CREATE INDEX idx_events_period ON events (period);
CREATE INDEX idx_events_type ON events (type);

CREATE TABLE postings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  effective_date TEXT NOT NULL,
  period TEXT NOT NULL,
  account TEXT NOT NULL,
  category_prefix TEXT NOT NULL,
  amount TEXT NOT NULL,
  currency TEXT NOT NULL
);

CREATE INDEX idx_postings_event_id ON postings (event_id);
CREATE INDEX idx_postings_effective_date ON postings (effective_date);
CREATE INDEX idx_postings_period_category ON postings (period, category_prefix);
CREATE INDEX idx_postings_account ON postings (account);

CREATE TABLE budget_targets (
  period TEXT NOT NULL,
  category TEXT NOT NULL,
  currency TEXT NOT NULL,
  amount TEXT NOT NULL,
  event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  PRIMARY KEY (period, category, currency)
);

CREATE INDEX idx_budget_targets_period_category ON budget_targets (period, category);

-- Disposable 3-tier auto-fill index tables (rebuilt deterministically from ledger.jsonl)

CREATE TABLE merchant_groups (
  canonical_merchant TEXT NOT NULL,
  account TEXT NOT NULL,
  most_recent_category TEXT NOT NULL,
  most_recent_tags TEXT DEFAULT '[]',
  tx_count INTEGER NOT NULL,
  avg_amount REAL NOT NULL,
  median_delta_days REAL,
  last_date TEXT NOT NULL,
  PRIMARY KEY (canonical_merchant, account)
);

CREATE VIRTUAL TABLE merchant_fts USING fts5(
  canonical_merchant,
  tokenize='trigram'
);

CREATE TABLE autofill_model (
  id TEXT PRIMARY KEY,
  model_json TEXT NOT NULL,
  trained_at TEXT NOT NULL
);

-- Published SQL Views (single canonical ledger, no book_id)

CREATE VIEW v_ledger_entries AS
SELECT
  e.id AS event_id,
  COALESCE(e.posted_date, e.effective_date) AS posted_date,
  e.effective_date,
  e.period,
  e.type,
  e.payee,
  e.narration,
  e.tags_json,
  e.meta_json,
  e.is_voided,
  e.replaced_by,
  p.id AS posting_id,
  p.account,
  p.category_prefix,
  p.amount,
  p.currency
FROM events e
LEFT JOIN postings p ON p.event_id = e.id
ORDER BY e.effective_date DESC, e.id DESC, p.id ASC;

CREATE VIEW v_budget_vs_actual AS
SELECT
  bt.period,
  bt.category,
  bt.currency,
  bt.amount AS budgeted,
  bt.event_id
FROM budget_targets bt
ORDER BY bt.period DESC, bt.category ASC;

CREATE VIEW v_unbudgeted_spend AS
SELECT
  p.period,
  p.category_prefix AS category,
  p.currency,
  p.amount,
  p.effective_date,
  p.event_id
FROM postings p
JOIN events e ON e.id = p.event_id
WHERE e.is_voided = 0
  AND e.type IN ('transaction', 'correction')
  AND lower(p.account) LIKE 'expenses:%'
  AND NOT EXISTS (
    SELECT 1 FROM budget_targets bt
    WHERE bt.period = p.period
      AND bt.category = p.category_prefix
      AND bt.currency = p.currency
  )
ORDER BY p.period DESC, p.category_prefix ASC;

CREATE VIEW v_monthly_cashflow AS
SELECT
  p.period,
  p.currency,
  p.account,
  p.category_prefix,
  p.amount,
  p.effective_date,
  p.event_id
FROM postings p
JOIN events e ON e.id = p.event_id
WHERE e.is_voided = 0
  AND e.type IN ('transaction', 'correction')
  AND (lower(p.account) LIKE 'income:%' OR lower(p.account) LIKE 'expenses:%')
ORDER BY p.period ASC, p.effective_date ASC;

CREATE VIEW v_category_breakdown AS
SELECT
  p.period,
  p.category_prefix AS category,
  p.currency,
  p.amount,
  p.effective_date,
  p.event_id
FROM postings p
JOIN events e ON e.id = p.event_id
WHERE e.is_voided = 0
  AND e.type IN ('transaction', 'correction')
  AND lower(p.account) LIKE 'expenses:%'
ORDER BY p.period DESC, p.category_prefix ASC;

CREATE VIEW v_spending_trend AS
SELECT
  p.effective_date,
  p.period,
  p.currency,
  p.amount,
  p.category_prefix AS category,
  p.event_id
FROM postings p
JOIN events e ON e.id = p.event_id
WHERE e.is_voided = 0
  AND e.type IN ('transaction', 'correction')
  AND lower(p.account) LIKE 'expenses:%'
ORDER BY p.effective_date ASC, p.event_id ASC;
`;

/**
 * Disposable SQLite read cache rebuilt deterministically from ledger.jsonl.
 * Deleting this file never loses data.
 */
export class SqliteIndex {
  public readonly dbPath: string;
  private db: DatabaseSync;
  private cachedModel: SerializedClassifierModel | null | undefined = undefined;

  constructor(dbPath: string) {
    this.dbPath = path.resolve(dbPath);
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.ensureSchema();
  }

  private ensureSchema(): void {
    const exists = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='events'")
      .get();
    if (!exists) {
      this.db.exec(SCHEMA_SQL);
      return;
    }
    // Lightweight additive migration for existing disposable SQLite caches.
    const accountsTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='accounts'")
      .get();
    const cols = this.db.prepare('PRAGMA table_info(events)').all() as Array<{ name: string }>;
    const hasPostedDate = cols.some((c) => c.name === 'posted_date');
    if (!hasPostedDate) {
      this.db.exec('ALTER TABLE events ADD COLUMN posted_date TEXT;');
    }
    if (!accountsTable) {
      this.db.exec(`
        CREATE TABLE accounts (
          account TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          kind TEXT NOT NULL,
          currency TEXT NOT NULL,
          meta_json TEXT NOT NULL DEFAULT '{}',
          event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE
        );
      `);
    } else {
      const accCols = this.db.prepare('PRAGMA table_info(accounts)').all() as Array<{ name: string }>;
      if (!accCols.some((c) => c.name === 'meta_json')) {
        this.db.exec("ALTER TABLE accounts ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}';");
      }
    }
    const categoriesTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='categories'")
      .get();
    if (!categoriesTable) {
      this.db.exec(`
        CREATE TABLE categories (
          category TEXT PRIMARY KEY,
          section TEXT NOT NULL,
          group_id TEXT,
          archived INTEGER NOT NULL DEFAULT 0,
          event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE
        );
      `);
    }
    const budgetGroupsTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='budget_groups'")
      .get();
    if (!budgetGroupsTable) {
      this.db.exec(`
        CREATE TABLE budget_groups (
          id TEXT PRIMARY KEY,
          config_json TEXT NOT NULL,
          event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE
        );
      `);
    }

    const documentsTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='documents'")
      .get();
    if (!documentsTable) {
      this.db.exec(`
        CREATE TABLE documents (
          sha256 TEXT NOT NULL,
          account TEXT NOT NULL,
          period TEXT NOT NULL,
          original_name TEXT NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          attached_at TEXT NOT NULL,
          event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
          PRIMARY KEY (account, period, sha256)
        );
        CREATE INDEX idx_documents_account_period ON documents (account, period);
      `);
    }

    const merchantGroupsTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='merchant_groups'")
      .get();
    const merchantFtsTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='merchant_fts'")
      .get();
    const autofillModelTable = this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='autofill_model'")
      .get();

    let needsAutofillRebuild = false;
    if (!merchantGroupsTable) {
      this.db.exec(`
        CREATE TABLE merchant_groups (
          canonical_merchant TEXT NOT NULL,
          account TEXT NOT NULL,
          most_recent_category TEXT NOT NULL,
          most_recent_tags TEXT DEFAULT '[]',
          tx_count INTEGER NOT NULL,
          avg_amount REAL NOT NULL,
          median_delta_days REAL,
          last_date TEXT NOT NULL,
          PRIMARY KEY (canonical_merchant, account)
        );
      `);
      needsAutofillRebuild = true;
    }
    if (!merchantFtsTable) {
      this.db.exec(`
        CREATE VIRTUAL TABLE merchant_fts USING fts5(
          canonical_merchant,
          tokenize='trigram'
        );
      `);
      needsAutofillRebuild = true;
    }
    if (!autofillModelTable) {
      this.db.exec(`
        CREATE TABLE autofill_model (
          id TEXT PRIMARY KEY,
          model_json TEXT NOT NULL,
          trained_at TEXT NOT NULL
        );
      `);
      needsAutofillRebuild = true;
    }
    if (needsAutofillRebuild) {
      const eventCount = (
        this.db.prepare('SELECT COUNT(*) as count FROM events').get() as { count: number }
      ).count;
      if (eventCount > 0) {
        this.rebuildAutofillIndex();
      }
    }
  }

  /** Returns the raw DatabaseSync instance for read queries. */
  getDatabase(): DatabaseSync {
    return this.db;
  }

  private runInTransaction<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.db.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error if transaction already closed
      }
      throw err;
    }
  }

  /**
   * Rebuilds the entire SQLite index from scratch using the provided events
   * (in ingestion order from ledger.jsonl).
   */
  rebuild(events: LedgerEvent[]): { eventCount: number; postingCount: number } {
    return this.runInTransaction(() => {
      this.db.exec(`
        DROP VIEW IF EXISTS v_spending_trend;
        DROP VIEW IF EXISTS v_category_breakdown;
        DROP VIEW IF EXISTS v_monthly_cashflow;
        DROP VIEW IF EXISTS v_unbudgeted_spend;
        DROP VIEW IF EXISTS v_budget_vs_actual;
        DROP VIEW IF EXISTS v_ledger_entries;
        DROP TABLE IF EXISTS autofill_model;
        DROP TABLE IF EXISTS merchant_fts;
        DROP TABLE IF EXISTS merchant_groups;
        DROP TABLE IF EXISTS documents;
        DROP TABLE IF EXISTS budget_groups;
        DROP TABLE IF EXISTS categories;
        DROP TABLE IF EXISTS accounts;
        DROP TABLE IF EXISTS budget_targets;
        DROP TABLE IF EXISTS postings;
        DROP TABLE IF EXISTS events;
      `);
      this.db.exec(SCHEMA_SQL);

      let postingCount = 0;
      for (const event of events) {
        postingCount += this.insertEventInternal(event);
      }
      this.rebuildAutofillIndex();
      return { eventCount: events.length, postingCount };
    });
  }

  /** Incrementally indexes a newly appended event inside a transaction. */
  indexEvent(event: LedgerEvent): void {
    this.runInTransaction(() => {
      this.insertEventInternal(event);
      if (event.type === 'transaction' || event.type === 'correction') {
        this.rebuildAutofillIndex();
      }
    });
  }

  /**
   * Rebuilds `merchant_groups`, `merchant_fts`, and the Tier 3 logistic
   * regression classifier strictly from indexed ledger events.
   */
  rebuildAutofillIndex(): void {
    const rawRows = this.db
      .prepare(`
        SELECT
          e.id AS event_id,
          e.effective_date,
          e.payee,
          e.tags_json,
          p.account,
          p.amount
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

    // Group postings per event in chronological order.
    const eventMap = new Map<
      string,
      {
        eventId: string;
        effectiveDate: string;
        payee: string;
        tags: string[];
        postings: Array<{ account: string; amount: string }>;
      }
    >();
    for (const r of rawRows) {
      let ev = eventMap.get(r.event_id);
      if (!ev) {
        let tags: string[] = [];
        try {
          const parsed = JSON.parse(r.tags_json);
          tags = Array.isArray(parsed) ? parsed.map((t) => String(t)).filter(Boolean) : [];
        } catch {
          tags = [];
        }
        ev = {
          eventId: r.event_id,
          effectiveDate: r.effective_date,
          payee: r.payee,
          tags,
          postings: [],
        };
        eventMap.set(r.event_id, ev);
      }
      ev.postings.push({ account: r.account, amount: r.amount });
    }

    interface GroupAccum {
      canonical: string;
      account: string;
      mostRecentCategory: string;
      mostRecentTags: string[];
      txCount: number;
      amountSum: number;
      dates: string[];
      lastDate: string;
    }

    const groups = new Map<string, GroupAccum>();
    const samples: ClassifierSample[] = [];

    for (const ev of eventMap.values()) {
      const lowerPayee = ev.payee.trim().toLowerCase();
      if (lowerPayee === 'opening balance' || lowerPayee === 'balance adjustment') {
        continue;
      }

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

      const canonical = groupMerchant(ev.payee);
      const category = categoryPosting.account.trim().toLowerCase();
      const offsetAccount = offsetPosting ? offsetPosting.account.trim().toLowerCase() : '';
      const amtNum = Math.abs(Number(categoryPosting.amount));
      const validAmt = Number.isFinite(amtNum) ? amtNum : 0;

      samples.push({
        payee: ev.payee,
        category,
        amount: validAmt > 0 ? validAmt : undefined,
        date: ev.effectiveDate,
        account: offsetAccount || undefined,
      });

      if (canonical.length < 2) continue;

      const key = `${canonical}\u0000${offsetAccount}`;
      let acc = groups.get(key);
      if (!acc) {
        acc = {
          canonical,
          account: offsetAccount,
          mostRecentCategory: category,
          mostRecentTags: ev.tags,
          txCount: 0,
          amountSum: 0,
          dates: [],
          lastDate: ev.effectiveDate,
        };
        groups.set(key, acc);
      }
      acc.mostRecentCategory = category;
      acc.mostRecentTags = ev.tags;
      acc.txCount += 1;
      acc.amountSum += validAmt;
      acc.dates.push(ev.effectiveDate);
      acc.lastDate = ev.effectiveDate;
    }

    const computeMedianDeltaDays = (dates: string[]): number | null => {
      if (dates.length < 2) return null;
      const msList = dates
        .map((d) => Date.parse(`${d}T00:00:00Z`))
        .filter((ms) => Number.isFinite(ms))
        .sort((a, b) => a - b);
      if (msList.length < 2) return null;
      const deltas: number[] = [];
      for (let i = 1; i < msList.length; i++) {
        const diffDays = (msList[i] - msList[i - 1]) / 86400000;
        if (diffDays >= 0) deltas.push(diffDays);
      }
      if (deltas.length === 0) return null;
      deltas.sort((a, b) => a - b);
      const mid = Math.floor(deltas.length / 2);
      const median =
        deltas.length % 2 === 1 ? deltas[mid] : (deltas[mid - 1] + deltas[mid]) / 2;
      return Math.round(median * 100) / 100;
    };

    this.db.exec('DELETE FROM merchant_groups;');
    this.db.exec('DELETE FROM merchant_fts;');
    this.db.exec('DELETE FROM autofill_model;');

    const insertGroup = this.db.prepare(`
      INSERT INTO merchant_groups
        (canonical_merchant, account, most_recent_category, most_recent_tags, tx_count, avg_amount, median_delta_days, last_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFts = this.db.prepare(
      'INSERT INTO merchant_fts (canonical_merchant) VALUES (?)',
    );
    const seenCanonical = new Set<string>();

    for (const acc of groups.values()) {
      const avgAmount = acc.txCount > 0 ? Math.round((acc.amountSum / acc.txCount) * 100) / 100 : 0;
      const medianDeltaDays = computeMedianDeltaDays(acc.dates);
      insertGroup.run(
        acc.canonical,
        acc.account,
        acc.mostRecentCategory,
        JSON.stringify(acc.mostRecentTags),
        acc.txCount,
        avgAmount,
        medianDeltaDays,
        acc.lastDate,
      );
      if (!seenCanonical.has(acc.canonical)) {
        seenCanonical.add(acc.canonical);
        insertFts.run(acc.canonical);
      }
    }

    const model = trainMerchantClassifier(samples);
    this.cachedModel = model;
    if (model) {
      this.db
        .prepare(
          `INSERT INTO autofill_model (id, model_json, trained_at)
           VALUES ('default', ?, ?)`,
        )
        .run(JSON.stringify(model), model.trainedAt);
    }
  }

  /** Sub-millisecond 3-tier auto-fill suggestion lookup. */
  suggestEntry(input: SuggestEntryInput): EntrySuggestion | null {
    if (this.cachedModel === undefined) {
      try {
        const row = this.db
          .prepare("SELECT model_json FROM autofill_model WHERE id = 'default'")
          .get() as { model_json: string } | undefined;
        this.cachedModel = row?.model_json
          ? (JSON.parse(row.model_json) as SerializedClassifierModel)
          : null;
      } catch {
        this.cachedModel = null;
      }
    }
    return runSuggestEntry(this.db, input, this.cachedModel);
  }

  /** Returns frecency-ranked payee completions for inline ghost text & dropdown autocomplete. */
  completePayee(query: string, limit = 6): PayeeCompletionOption[] {
    return getPayeeCompletions(this.db, query, { limit });
  }

  private insertEventInternal(event: LedgerEvent): number {
    const period = event.effectiveDate.slice(0, 7);
    const insertEvent = this.db.prepare(`
      INSERT OR REPLACE INTO events
        (id, posted_date, effective_date, period, type, payee, narration, tags_json, meta_json, is_voided, replaced_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)
    `);

    insertEvent.run(
      event.id,
      event.date ?? event.effectiveDate,
      event.effectiveDate,
      period,
      event.type,
      event.payee ?? null,
      event.narration ?? null,
      JSON.stringify(event.tags ?? []),
      JSON.stringify(event.meta ?? {}),
    );

    const insertPosting = this.db.prepare(`
      INSERT INTO postings
        (event_id, effective_date, period, account, category_prefix, amount, currency)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    let postingCount = 0;
    for (const p of event.postings) {
      const normalizedAccount = p.account.trim();
      const prefix = getCategoryPrefix(normalizedAccount);
      const currency = p.currency.toUpperCase();
      insertPosting.run(
        event.id,
        event.effectiveDate,
        period,
        normalizedAccount,
        prefix,
        p.amount.trim(),
        currency,
      );
      postingCount += 1;
    }

    // Handle append-only corrections / voids referencing an original ULID
    if (event.type === 'correction') {
      const voidTarget = event.meta?.voids ?? event.meta?.replaces;
      if (voidTarget) {
        this.db
          .prepare('UPDATE events SET is_voided = 1, replaced_by = ? WHERE id = ?')
          .run(event.id, voidTarget);
      }
    }

    // Handle budget_allocation upsert (last event in ingestion order wins)
    if (event.type === 'budget_allocation') {
      const targetPeriod = event.meta?.period ?? period;
      const category = (event.meta?.category ?? event.postings[0]?.account ?? '')
        .trim()
        .toLowerCase();
      const currency = (event.meta?.currency ?? event.postings[0]?.currency ?? 'MYR').toUpperCase();
      const rawAmount = event.meta?.amount ?? event.postings[0]?.amount ?? '0.00';

      if (category && isValidDecimalString(rawAmount)) {
        const normalizedAmount = toDecimal(rawAmount).abs().toFixed(2);
        this.db
          .prepare(`
            INSERT INTO budget_targets (period, category, currency, amount, event_id)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(period, category, currency) DO UPDATE SET
              amount = excluded.amount,
              event_id = excluded.event_id
          `)
          .run(targetPeriod, category, currency, normalizedAmount, event.id);
      }
    }

    // Handle account_definition upsert (last event in ingestion order wins)
    if (event.type === 'account_definition') {
      const account = (event.meta?.account ?? '').trim().toLowerCase();
      const label = (event.meta?.label ?? '').trim();
      const kind = (event.meta?.kind ?? 'checking').trim().toLowerCase();
      const currency = (event.meta?.currency ?? 'MYR').trim().toUpperCase();
      if (account && label) {
        this.db
          .prepare(`
            INSERT INTO accounts (account, label, kind, currency, meta_json, event_id)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(account) DO UPDATE SET
              label = excluded.label,
              kind = excluded.kind,
              currency = excluded.currency,
              meta_json = excluded.meta_json,
              event_id = excluded.event_id
          `)
          .run(account, label, kind, currency, JSON.stringify(event.meta ?? {}), event.id);
      }
    }

    // Handle category_definition upsert (timeless chart of accounts & group assignment)
    if (event.type === 'category_definition') {
      const category = (event.meta?.category ?? '').trim().toLowerCase();
      const section =
        event.meta?.section?.trim().toLowerCase() ||
        (category.startsWith('income:')
          ? 'income'
          : category.startsWith('savings:') || category.startsWith('funds:')
            ? 'savings'
            : 'expenses');
      const groupId = event.meta?.groupId?.trim() || null;
      const archived = event.meta?.archived === '1' || event.meta?.archived === 'true' ? 1 : 0;
      if (category) {
        this.db
          .prepare(`
            INSERT INTO categories (category, section, group_id, archived, event_id)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(category) DO UPDATE SET
              section = excluded.section,
              group_id = excluded.group_id,
              archived = excluded.archived,
              event_id = excluded.event_id
          `)
          .run(category, section, groupId, archived, event.id);
      }
    }

    // Handle budget_group_config upsert (sole source of truth for custom budget groups)
    if (event.type === 'budget_group_config') {
      const configJson = event.meta?.configJson?.trim();
      if (configJson) {
        this.db
          .prepare(`
            INSERT INTO budget_groups (id, config_json, event_id)
            VALUES ('default', ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              config_json = excluded.config_json,
              event_id = excluded.event_id
          `)
          .run(configJson, event.id);
      }
    }

    // Handle statement_attachment projection into disposable documents table
    if (event.type === 'statement_attachment') {
      const sha256 = (event.meta?.attachmentSha256 ?? '').trim().toLowerCase();
      const account = (event.meta?.account ?? '').trim().toLowerCase();
      const targetPeriod = (event.meta?.period ?? period).trim();
      const originalName = (event.meta?.originalName ?? `${sha256.slice(0, 12)}.pdf`).trim();
      const sizeBytes = Number(event.meta?.sizeBytes ?? '0') || 0;
      if (sha256 && account && targetPeriod) {
        this.db
          .prepare(`
            INSERT INTO documents (sha256, account, period, original_name, size_bytes, attached_at, event_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(account, period, sha256) DO UPDATE SET
              original_name = excluded.original_name,
              size_bytes = excluded.size_bytes,
              attached_at = excluded.attached_at,
              event_id = excluded.event_id
          `)
          .run(sha256, account, targetPeriod, originalName, sizeBytes, event.effectiveDate, event.id);
      }
    }

    return postingCount;
  }

  close(): void {
    if (this.db.isOpen) {
      this.db.close();
    }
  }
}
