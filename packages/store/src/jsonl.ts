import fs from 'node:fs';
import path from 'node:path';
import type { LedgerEvent } from '@mydas/core';
import { validateEvent } from '@mydas/core';

/**
 * Append-only JSONL ledger log.
 * Each line is one complete serialized LedgerEvent followed by '\n'.
 * Prior lines are never modified in place.
 */
export class JsonlLedgerLog {
  public readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = path.resolve(filePath);
  }

  /** Ensures parent directory and ledger.jsonl file exist. */
  ensureExists(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    if (!fs.existsSync(this.filePath)) {
      fs.writeFileSync(this.filePath, '', { encoding: 'utf8', mode: 0o600 });
    }
  }

  /**
   * Atomically appends one validated LedgerEvent as a single line.
   * Uses O_APPEND + fsync so a crash mid-write cannot corrupt prior lines.
   */
  append(event: LedgerEvent): void {
    const validation = validateEvent(event, { requireBalanced: true });
    if (!validation.ok) {
      const details = validation.issues.map((i) => `${i.field}: ${i.message}`).join('; ');
      throw new Error(`Cannot append invalid event: ${details}`);
    }

    this.ensureExists();
    const line = JSON.stringify(event) + '\n';
    const fd = fs.openSync(this.filePath, 'a');
    try {
      const buf = Buffer.from(line, 'utf8');
      let written = 0;
      while (written < buf.length) {
        written += fs.writeSync(fd, buf, written, buf.length - written);
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  /** Appends multiple validated events in one atomic write + fsync. */
  appendMany(events: LedgerEvent[]): void {
    if (events.length === 0) return;
    for (const event of events) {
      const validation = validateEvent(event, { requireBalanced: true });
      if (!validation.ok) {
        const details = validation.issues.map((i) => `${i.field}: ${i.message}`).join('; ');
        throw new Error(`Cannot append invalid event: ${details}`);
      }
    }

    this.ensureExists();
    const payload = events.map((e) => JSON.stringify(e)).join('\n') + '\n';
    const fd = fs.openSync(this.filePath, 'a');
    try {
      const buf = Buffer.from(payload, 'utf8');
      let written = 0;
      while (written < buf.length) {
        written += fs.writeSync(fd, buf, written, buf.length - written);
      }
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  }

  /**
   * Reads all events in ingestion order.
   * Skips empty/whitespace lines. Throws with line number if a non-empty line is corrupted JSON.
   */
  readAll(): LedgerEvent[] {
    this.ensureExists();
    const raw = fs.readFileSync(this.filePath, 'utf8');
    if (!raw.trim()) return [];

    const events: LedgerEvent[] = [];
    const lines = raw.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      let parsed: LedgerEvent;
      try {
        parsed = JSON.parse(line) as LedgerEvent;
      } catch (err) {
        throw new Error(
          `Corrupt JSONL at line ${i + 1} in ${this.filePath}: ${(err as Error).message}`,
        );
      }
      events.push(parsed);
    }
    return events;
  }
}
