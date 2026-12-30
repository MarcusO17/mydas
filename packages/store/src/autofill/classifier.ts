/**
 * Tier 3 pure TypeScript feature-hashed multinomial logistic regression.
 * Zero external dependencies. Fixed 4,096-bucket sparse vector via 32-bit FNV-1a.
 */
import { cleanMerchant } from './normalize.js';

export const NUM_BUCKETS = 4096;

export interface ClassifierInput {
  payee: string;
  amount?: number | string | null;
  date?: string | null;
  account?: string | null;
}

export interface ClassifierSample extends ClassifierInput {
  category: string;
}

export interface RankedCategoryPrediction {
  category: string;
  confidence: number;
}

export interface SerializedClassifierModel {
  version: 1;
  buckets: number;
  classes: string[];
  biases: number[];
  /** Per-class sparse weights: array of [bucketIndex, weight] pairs. */
  weights: Array<Array<[number, number]>>;
  trainedAt: string;
  sampleCount: number;
}

/** 32-bit FNV-1a hash mapped into [0, NUM_BUCKETS). */
export function fnv1aBucket(token: string, buckets = NUM_BUCKETS): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < token.length; i++) {
    hash ^= token.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash % buckets;
}

export function getAmountBucket(amount?: number | string | null): string | null {
  if (amount === undefined || amount === null || amount === '') return null;
  const num = typeof amount === 'number' ? Math.abs(amount) : Math.abs(Number(amount));
  if (!Number.isFinite(num) || num <= 0) return null;
  if (num < 15) return 'amt:tiny';
  if (num < 50) return 'amt:small';
  if (num < 150) return 'amt:med';
  if (num < 500) return 'amt:large';
  return 'amt:huge';
}

export function getDayBucket(date?: string | null): string | null {
  if (!date || typeof date !== 'string') return null;
  const m = /^\d{4}-\d{2}-(\d{2})/.exec(date.trim());
  if (!m) return null;
  const day = Number(m[1]);
  if (!Number.isFinite(day) || day < 1 || day > 31) return null;
  if (day <= 5) return 'day:start';
  if (day <= 24) return 'day:mid';
  return 'day:end';
}

function addToken(vec: Map<number, number>, token: string, weight = 1): void {
  const b = fnv1aBucket(token);
  vec.set(b, (vec.get(b) ?? 0) + weight);
}

/**
 * Extracts an L2-normalized sparse feature vector hashed into 4,096 buckets:
 * - character 3-grams and 4-grams of cleanMerchant(payee)
 * - amount bucket (tiny/small/med/large/huge)
 * - day-of-month bucket (start/mid/end)
 * - account name
 */
export function extractFeatures(input: ClassifierInput): Map<number, number> {
  const vec = new Map<number, number>();
  const cleaned = cleanMerchant(input.payee);
  if (cleaned.length > 0) {
    const padded = `^${cleaned}$`;
    for (let i = 0; i <= padded.length - 3; i++) {
      addToken(vec, `g3:${padded.slice(i, i + 3)}`, 1);
    }
    for (let i = 0; i <= padded.length - 4; i++) {
      addToken(vec, `g4:${padded.slice(i, i + 4)}`, 1);
    }
  }

  const amtBucket = getAmountBucket(input.amount);
  if (amtBucket) addToken(vec, amtBucket, 1.5);

  const dayBucket = getDayBucket(input.date);
  if (dayBucket) addToken(vec, dayBucket, 1.0);

  const account = input.account?.trim().toLowerCase();
  if (account) addToken(vec, `acc:${account}`, 1.25);

  // L2-normalize so longer merchant names do not dominate context features.
  let normSq = 0;
  for (const v of vec.values()) {
    normSq += v * v;
  }
  if (normSq > 0) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (const [k, v] of vec.entries()) {
      vec.set(k, v * invNorm);
    }
  }
  return vec;
}

function softmax(logits: number[]): number[] {
  let max = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > max) max = logits[i];
  }
  const exps = new Array<number>(logits.length);
  let sum = 0;
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp(logits[i] - max);
    exps[i] = e;
    sum += e;
  }
  if (sum <= 0) return exps.map(() => 0);
  for (let i = 0; i < exps.length; i++) {
    exps[i] /= sum;
  }
  return exps;
}

/**
 * Trains a multinomial logistic regression model via SGD + L2 regularization.
 * Returns null if fewer than 2 samples exist.
 */
export function trainMerchantClassifier(
  samples: ClassifierSample[],
): SerializedClassifierModel | null {
  if (samples.length === 0) return null;

  const classSet = new Set<string>();
  for (const s of samples) {
    const c = s.category.trim().toLowerCase();
    if (c) classSet.add(c);
  }
  const classes = Array.from(classSet).sort();
  if (classes.length === 0) return null;

  const classIndex = new Map<string, number>();
  classes.forEach((c, idx) => classIndex.set(c, idx));

  const encoded = samples
    .map((s) => {
      const y = classIndex.get(s.category.trim().toLowerCase());
      if (y === undefined) return null;
      const x = extractFeatures(s);
      if (x.size === 0) return null;
      return { y, entries: Array.from(x.entries()) };
    })
    .filter((item): item is { y: number; entries: Array<[number, number]> } => item !== null);

  if (encoded.length === 0) return null;

  const numClasses = classes.length;
  // Dense training matrices kept flat per class for fast tight loops.
  const weights: Float32Array[] = Array.from(
    { length: numClasses },
    () => new Float32Array(NUM_BUCKETS),
  );
  const biases = new Float32Array(numClasses);

  if (numClasses >= 2) {
    const epochs = 25;
    const baseLr = 0.45;
    const lambda = 1e-4;
    const logits = new Array<number>(numClasses);

    for (let epoch = 0; epoch < epochs; epoch++) {
      const lr = baseLr / (1 + epoch * 0.08);
      for (let i = 0; i < encoded.length; i++) {
        const sample = encoded[i];
        const entries = sample.entries;

        for (let c = 0; c < numClasses; c++) {
          let z = biases[c];
          const wc = weights[c];
          for (let j = 0; j < entries.length; j++) {
            z += wc[entries[j][0]] * entries[j][1];
          }
          logits[c] = z;
        }

        const probs = softmax(logits);
        for (let c = 0; c < numClasses; c++) {
          const target = c === sample.y ? 1 : 0;
          const err = probs[c] - target;
          biases[c] -= lr * err;
          const wc = weights[c];
          for (let j = 0; j < entries.length; j++) {
            const b = entries[j][0];
            const val = entries[j][1];
            wc[b] -= lr * (err * val + lambda * wc[b]);
          }
        }
      }
    }
  }

  // Serialize compactly by keeping only non-trivial weights.
  const sparseWeights: Array<Array<[number, number]>> = weights.map((wc) => {
    const out: Array<[number, number]> = [];
    for (let b = 0; b < NUM_BUCKETS; b++) {
      const w = wc[b];
      if (Math.abs(w) > 1e-4) {
        out.push([b, Math.round(w * 10000) / 10000]);
      }
    }
    return out;
  });

  return {
    version: 1,
    buckets: NUM_BUCKETS,
    classes,
    biases: Array.from(biases).map((b) => Math.round(b * 10000) / 10000),
    weights: sparseWeights,
    trainedAt: new Date().toISOString(),
    sampleCount: encoded.length,
  };
}

/**
 * Predicts top 3 categories with softmax probabilities for a candidate entry.
 */
export function predictMerchantClassifier(
  model: SerializedClassifierModel | null | undefined,
  input: ClassifierInput,
  topK = 3,
): RankedCategoryPrediction[] {
  if (!model || model.classes.length === 0) return [];
  const x = extractFeatures(input);
  if (x.size === 0) return [];

  const numClasses = model.classes.length;
  const logits = new Array<number>(numClasses);
  for (let c = 0; c < numClasses; c++) {
    let z = model.biases[c] ?? 0;
    const sparse = model.weights[c];
    if (sparse) {
      for (let i = 0; i < sparse.length; i++) {
        const val = x.get(sparse[i][0]);
        if (val !== undefined) {
          z += sparse[i][1] * val;
        }
      }
    }
    logits[c] = z;
  }

  const probs = softmax(logits);
  const ranked: RankedCategoryPrediction[] = model.classes.map((category, idx) => ({
    category,
    confidence: Math.round(probs[idx] * 10000) / 10000,
  }));
  ranked.sort((a, b) => b.confidence - a.confidence);
  return ranked.slice(0, topK);
}
