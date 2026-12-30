/**
 * Zero-dependency monotonic Crockford Base32 ULID generator.
 * Produces 26-character lexicographically sortable IDs compatible with the ULID spec.
 */

const ENCODING = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const ENCODING_LEN = ENCODING.length; // 32
const TIME_LEN = 10;
const RANDOM_LEN = 16;

export const ULID_REGEX = /^[0-7][0-9A-HJKMNP-TV-Z]{25}$/;

let lastTime = 0;
let lastRandom = new Uint8Array(RANDOM_LEN);

function encodeTime(time: number): string {
  let mod: number;
  let str = '';
  let t = Math.floor(time);
  for (let i = TIME_LEN; i > 0; i--) {
    mod = t % ENCODING_LEN;
    str = ENCODING.charAt(mod) + str;
    t = (t - mod) / ENCODING_LEN;
  }
  return str;
}

function fillRandomBytes(target: Uint8Array): void {
  const cryptoObj = (globalThis as { crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const buf = new Uint8Array(target.length);
    cryptoObj.getRandomValues(buf);
    for (let i = 0; i < target.length; i++) {
      target[i] = buf[i] % ENCODING_LEN;
    }
    return;
  }
  for (let i = 0; i < target.length; i++) {
    target[i] = Math.floor(Math.random() * ENCODING_LEN);
  }
}

function incrementRandom(bytes: Uint8Array): boolean {
  for (let i = bytes.length - 1; i >= 0; i--) {
    if (bytes[i] < ENCODING_LEN - 1) {
      bytes[i] += 1;
      return true;
    }
    bytes[i] = 0;
  }
  return false;
}

function encodeRandom(bytes: Uint8Array): string {
  let str = '';
  for (let i = 0; i < bytes.length; i++) {
    str += ENCODING.charAt(bytes[i]);
  }
  return str;
}

export function generateUlid(seedTime = Date.now()): string {
  const now = Math.floor(seedTime);
  if (now === lastTime) {
    const incremented = incrementRandom(lastRandom);
    if (!incremented) {
      fillRandomBytes(lastRandom);
    }
  } else {
    lastTime = now;
    lastRandom = new Uint8Array(RANDOM_LEN);
    fillRandomBytes(lastRandom);
  }
  return encodeTime(now) + encodeRandom(lastRandom);
}

export function isValidUlid(value: string): boolean {
  return typeof value === 'string' && ULID_REGEX.test(value);
}
