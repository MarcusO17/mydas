import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SHA256_RE = /^[a-f0-9]{64}$/;

export interface StoredAttachment {
  sha256: string;
  relativePath: string;
  absolutePath: string;
  sizeBytes: number;
  deduplicated: boolean;
}

export function isValidSha256(hash: string): boolean {
  return typeof hash === 'string' && SHA256_RE.test(hash.toLowerCase());
}

/**
 * Returns the canonical content-addressed path:
 * `<dataDir>/attachments/<sha256[:2]>/<sha256>.pdf`
 */
export function getAttachmentAbsolutePath(dataDir: string, sha256: string): string {
  const norm = sha256.trim().toLowerCase();
  if (!isValidSha256(norm)) {
    throw new Error(`Invalid attachment SHA-256 hash: "${sha256}"`);
  }
  return path.join(path.resolve(dataDir), 'attachments', norm.slice(0, 2), `${norm}.pdf`);
}

/**
 * Content-addresses a PDF buffer into `<dataDir>/attachments/<sha256[:2]>/<sha256>.pdf`.
 * Automatically deduplicates re-downloaded statements.
 */
export function storePdfAttachmentBuffer(dataDir: string, bytes: Buffer): StoredAttachment {
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex').toLowerCase();
  const relativePath = `attachments/${sha256.slice(0, 2)}/${sha256}.pdf`;
  const absolutePath = getAttachmentAbsolutePath(dataDir, sha256);

  if (fs.existsSync(absolutePath)) {
    const stat = fs.statSync(absolutePath);
    return {
      sha256,
      relativePath,
      absolutePath,
      sizeBytes: stat.size,
      deduplicated: true,
    };
  }

  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  const tmpPath = `${absolutePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, bytes);
  fs.renameSync(tmpPath, absolutePath);

  return {
    sha256,
    relativePath,
    absolutePath,
    sizeBytes: bytes.byteLength,
    deduplicated: false,
  };
}

/** Reads a file from disk and stores it in the content-addressed attachment store. */
export function storePdfAttachmentFile(dataDir: string, sourceFilePath: string): StoredAttachment {
  const bytes = fs.readFileSync(sourceFilePath);
  return storePdfAttachmentBuffer(dataDir, bytes);
}

/** Resolves an existing PDF attachment path safely (null if missing). */
export function resolveExistingAttachmentPath(dataDir: string, sha256: string): string | null {
  const abs = getAttachmentAbsolutePath(dataDir, sha256);
  return fs.existsSync(abs) ? abs : null;
}
