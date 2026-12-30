import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { getCategoryPrefix, isValidDecimalString, toDecimal } from '@mydas/core';
import type { LedgerEvent } from '@mydas/core';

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
  private db: Database.Database;

  constructor(dbPath: string) {
    this.dbPath = path.resolve(dbPath);
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new Database(this.dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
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
  }

  /** Returns the raw Database instance for read queries. */
  getDatabase(): Database.Database {
    return this.db;
  }

  /**
   * Rebuilds the entire SQLite index from scratch using the provided events
   * (in ingestion order from ledger.jsonl).
   */
  rebuild(events: LedgerEvent[]): { eventCount: number; postingCount: number } {
    const rebuildTx = this.db.transaction((allEvents: LedgerEvent[]) => {
      this.db.exec(`
        DROP VIEW IF EXISTS v_spending_trend;
        DROP VIEW IF EXISTS v_category_breakdown;
        DROP VIEW IF EXISTS v_monthly_cashflow;
        DROP VIEW IF EXISTS v_unbudgeted_spend;
        DROP VIEW IF EXISTS v_budget_vs_actual;
        DROP VIEW IF EXISTS v_ledger_entries;
        DROP TABLE IF EXISTS budget_groups;
        DROP TABLE IF EXISTS categories;
        DROP TABLE IF EXISTS accounts;
        DROP TABLE IF EXISTS budget_targets;
        DROP TABLE IF EXISTS postings;
        DROP TABLE IF EXISTS events;
      `);
      this.db.exec(SCHEMA_SQL);

      let postingCount = 0;
      for (const event of allEvents) {
        postingCount += this.insertEventInternal(event);
      }
      return { eventCount: allEvents.length, postingCount };
    });

    return rebuildTx(events);
  }

  /** Incrementally indexes a newly appended event inside a transaction. */
  indexEvent(event: LedgerEvent): void {
    const tx = this.db.transaction((ev: LedgerEvent) => {
      this.insertEventInternal(ev);
    });
    tx(event);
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

    return postingCount;
  }

  close(): void {
    if (this.db.open) {
      this.db.close();
    }
  }
}
