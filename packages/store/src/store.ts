import path from 'node:path';
import type Database from 'better-sqlite3';
import type { LedgerEvent, NewLedgerEvent } from '@mydas/core';
import { generateUlid } from '@mydas/core';
import { JsonlLedgerLog } from './jsonl.js';
import { SqliteIndex } from './sqlite-index.js';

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

    // If SQLite cache is empty while ledger.jsonl has events (e.g. cache was deleted), rebuild automatically.
    const row = this.index
      .getDatabase()
      .prepare('SELECT COUNT(*) as count FROM events')
      .get() as { count: number };
    if (row.count === 0) {
      const events = this.log.readAll();
      if (events.length > 0) {
        this.index.rebuild(events);
      }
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

  /** Returns the underlying better-sqlite3 Database instance for read queries. */
  getDb(): Database.Database {
    return this.index.getDatabase();
  }

  close(): void {
    this.index.close();
  }
}
