import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { LedgerEvent, NewLedgerEvent } from '@mydas/core';
import { generateUlid } from '@mydas/core';
import { JsonlLedgerLog } from './jsonl.js';
import { SqliteIndex } from './sqlite-index.js';
import type { EntrySuggestion, PayeeCompletionOption, SuggestEntryInput } from './autofill/index.js';

export interface MydasStoreOptions {
  /** Directory containing ledger.jsonl and index.sqlite (defaults to ./data). */
  dataDir: string;
}

export interface RebuildResult {
  eventCount: number;
  postingCount: number;
  durationMs: number;
}

/**
 * Unified local-first store managing the single canonical ledger.jsonl
 * and its disposable SQLite read cache (index.sqlite).
 */
export class MydasStore {
  public readonly dataDir: string;
  public readonly ledgerPath: string;
  public readonly indexPath: string;
  public readonly log: JsonlLedgerLog;
  public readonly index: SqliteIndex;

  constructor(options: MydasStoreOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.ledgerPath = path.join(this.dataDir, 'ledger.jsonl');
    this.indexPath = path.join(this.dataDir, 'index.sqlite');

    this.log = new JsonlLedgerLog(this.ledgerPath);
    this.log.ensureExists();
    this.index = new SqliteIndex(this.indexPath);

    // Detect missing cache or drift between ledger.jsonl and index.sqlite on startup.
    const events = this.log.readAll();
    const db = this.index.getDatabase();
    const row = db
      .prepare('SELECT COUNT(*) as count FROM events')
      .get() as { count: number };
    const latestRow = db
      .prepare('SELECT id FROM events ORDER BY id DESC LIMIT 1')
      .get() as { id: string } | undefined;
    const expectedLatestId = events.length > 0 ? events[events.length - 1].id : undefined;
    if (row.count !== events.length || latestRow?.id !== expectedLatestId) {
      this.index.rebuild(events);
    }
  }

  /** Appends a single event to ledger.jsonl and indexes it in SQLite. */
  append(input: NewLedgerEvent): LedgerEvent {
    const event: LedgerEvent = {
      ...input,
      id: input.id ?? generateUlid(),
    };
    this.log.append(event);
    this.index.indexEvent(event);
    return event;
  }

  /** Appends multiple events atomically to ledger.jsonl and indexes them. */
  appendMany(inputs: NewLedgerEvent[]): LedgerEvent[] {
    const events: LedgerEvent[] = inputs.map((input) => ({
      ...input,
      id: input.id ?? generateUlid(),
    }));
    this.log.appendMany(events);
    for (const event of events) {
      this.index.indexEvent(event);
    }
    return events;
  }

  /** Reads all events directly from ledger.jsonl in ingestion order. */
  readAllEvents(): LedgerEvent[] {
    return this.log.readAll();
  }

  /** Deterministically rebuilds index.sqlite from ledger.jsonl. */
  rebuildIndex(): RebuildResult {
    const start = Date.now();
    const events = this.log.readAll();
    const counts = this.index.rebuild(events);
    return {
      ...counts,
      durationMs: Date.now() - start,
    };
  }

  /** Returns the underlying node:sqlite DatabaseSync instance for read queries. */
  getDb(): DatabaseSync {
    return this.index.getDatabase();
  }

  /** Predicts category, account, tags, and suggestedAmount via the 3-tier autofill index. */
  suggestEntry(input: SuggestEntryInput): EntrySuggestion | null {
    return this.index.suggestEntry(input);
  }

  /** Returns frecency-ranked payee completions for Quick Entry autocomplete. */
  completePayee(query: string, limit = 6): PayeeCompletionOption[] {
    return this.index.completePayee(query, limit);
  }

  close(): void {
    this.index.close();
  }
}
