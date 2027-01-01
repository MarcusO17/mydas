/**
 * Deterministic pure-TypeScript procedural texture generator (zero external deps).
 * Renders once per texture onto an offscreen HTML5 Canvas and caches the data URL
 * so credit/payment cards stay crisp, reproducible, and 100% license-clean.
 */

export type ProceduralTextureId = 'swirl_sage' | 'frosted_paper' | 'antique_gold_foil';

export const DEFAULT_TEXTURE_SEED = 20270101;
const DEFAULT_CANVAS_W = 512;
const DEFAULT_CANVAS_H = 324;

// ---------------------------------------------------------------------------
// Tunable Palettes & Parameters
// ---------------------------------------------------------------------------

export const TEXTURE_CONFIG = {
  swirl_sage: {
    baseHex: '#E4F1EE', // Light mint base
    bandHex: '#9CB4B3', // Muted sage-teal bands
    scale: 2.8,
    octaves: 4,
    warpStrength: 1.45,
    freq: 14.0,
    aaWidth: 0.11,
  },
  frosted_paper: {
    lightHex: '#F0F0F0',
    shadowHex: '#CFCFCF',
    bumpStrength: 0.98,
    stippleStrength: 0.165,
    gradientStrength: 0.2,
  },
  antique_gold_foil: {
    stops: [
      { pos: 0.0, hex: '#524A28' }, // Deep tarnished olive-bronze
      { pos: 0.36, hex: '#8E7F4B' }, // Muted antique gold
      { pos: 0.72, hex: '#C2AC75' }, // Warm brushed brass
      { pos: 1.0, hex: '#F3E8B8' }, // Bright soft champagne highlight
    ],
    scale: 2.9,
    octaves: 5,
    warpStrength: 1.1,
    patinaStrength: 0.14,
  },
} as const;

// ---------------------------------------------------------------------------
// Seeded PRNG & Math Helpers
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

class Perlin2D {
  private readonly perm = new Uint8Array(512);
  private readonly gx = new Float32Array(256);
  private readonly gy = new Float32Array(256);

  constructor(seed: number) {
    const rand = mulberry32(seed);
    const p = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      p[i] = i;
      const angle = rand() * Math.PI * 2;
      this.gx[i] = Math.cos(angle);
      this.gy[i] = Math.sin(angle);
    }
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = p[i];
      p[i] = p[j];
      p[j] = tmp;
    }
    for (let i = 0; i < 512; i++) {
      this.perm[i] = p[i & 255];
    }
  }

  sample(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;

    const xi0 = xi & 255;
    const yi0 = yi & 255;
    const xi1 = (xi0 + 1) & 255;
    const yi1 = (yi0 + 1) & 255;

    const u = fade(xf);
    const v = fade(yf);

    const h00 = this.perm[this.perm[xi0] + yi0];
    const h10 = this.perm[this.perm[xi1] + yi0];
    const h01 = this.perm[this.perm[xi0] + yi1];
    const h11 = this.perm[this.perm[xi1] + yi1];

    const n00 = this.gx[h00] * xf + this.gy[h00] * yf;
    const n10 = this.gx[h10] * (xf - 1) + this.gy[h10] * yf;
    const n01 = this.gx[h01] * xf + this.gy[h01] * (yf - 1);
    const n11 = this.gx[h11] * (xf - 1) + this.gy[h11] * (yf - 1);

    const nx0 = lerp(n00, n10, u);
    const nx1 = lerp(n01, n11, u);
    return lerp(nx0, nx1, v);
  }
}

function createFbm(seed: number, octaves: number, lacunarity = 2.02, gain = 0.5) {
  const layers = Array.from({ length: octaves }, (_, i) => new Perlin2D(seed + i * 7919));
  return (x: number, y: number): number => {
    let sum = 0;
    let amp = 1;
    let freq = 1;
    let norm = 0;
    for (let i = 0; i < layers.length; i++) {
      sum += amp * layers[i].sample(x * freq, y * freq);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  };
}

function normalizeField(field: Float32Array): void {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < field.length; i++) {
    const v = field[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = Math.max(hi - lo, 1e-6);
  for (let i = 0; i < field.length; i++) {
    field[i] = (field[i] - lo) / span;
  }
}

// ---------------------------------------------------------------------------
// Texture Renderers (returns ImageData RGBA buffer)
// ---------------------------------------------------------------------------

function renderSwirlSage(w: number, h: number, seed: number): Uint8ClampedArray {
  const cfg = TEXTURE_CONFIG.swirl_sage;
  const fbmA = createFbm(seed, cfg.octaves);
  const fbmB = createFbm(seed + 1337, cfg.octaves);
  const fbmC = createFbm(seed + 4242, cfg.octaves);
  const base = hexToRgb(cfg.baseHex);
  const band = hexToRgb(cfg.bandHex);
  const out = new Uint8ClampedArray(w * h * 4);
  const aspect = w / h;

  for (let py = 0; py < h; py++) {
    const y = (py / (h - 1)) * cfg.scale;
    for (let px = 0; px < w; px++) {
      const x = (px / (w - 1)) * cfg.scale * aspect;
      const wx = fbmA(x + 1.3, y + 4.7);
      const wy = fbmB(x + 7.9, y + 2.1);
      const warped = fbmC(x + cfg.warpStrength * wx, y + cfg.warpStrength * wy);
      const wave = Math.sin(warped * cfg.freq + (x * 0.45 - y * 0.35));
      const mask = smoothstep(-cfg.aaWidth, cfg.aaWidth, wave);

      const idx = (py * w + px) * 4;
      out[idx] = Math.round(lerp(base[0], band[0], mask));
      out[idx + 1] = Math.round(lerp(base[1], band[1], mask));
      out[idx + 2] = Math.round(lerp(base[2], band[2], mask));
      out[idx + 3] = 255;
    }
  }
  return out;
}

function renderFrostedPaper(w: number, h: number, seed: number): Uint8ClampedArray {
  const cfg = TEXTURE_CONFIG.frosted_paper;
  const fbm = createFbm(seed + 101, 3);
  const rand = mulberry32(seed + 909);
  const lightRgb = hexToRgb(cfg.lightHex);
  const shadowRgb = hexToRgb(cfg.shadowHex);
  const aspect = w / h;

  const height = new Float32Array(w * h);
  const stipple = new Float32Array(w * h);

  for (let py = 0; py < h; py++) {
    const y = (py / (h - 1)) * 14.0;
    for (let px = 0; px < w; px++) {
      const x = (px / (w - 1)) * 14.0 * aspect;
      const i = py * w + px;
      // Box-Muller-lite soft Gaussian approximation centered at 0
      const g = ((rand() + rand() + rand()) / 3 - 0.5) * 2.0;
      stipple[i] = g;
      height[i] = fbm(x, y) * 0.36 + g * 0.64;
    }
  }

  const out = new Uint8ClampedArray(w * h * 4);
  const lx = 0.55;
  const ly = -0.5;
  const lz = 0.67;
  const lLen = Math.hypot(lx, ly, lz);
  const nlx = lx / lLen;
  const nly = ly / lLen;
  const nlz = lz / lLen;

  for (let py = 0; py < h; py++) {
    const ny = py / (h - 1);
    const y0 = Math.max(0, py - 1);
    const y1 = Math.min(h - 1, py + 1);
    for (let px = 0; px < w; px++) {
      const nx = px / (w - 1);
      const x0 = Math.max(0, px - 1);
      const x1 = Math.min(w - 1, px + 1);
      const i = py * w + px;

      const gx = (height[py * w + x1] - height[py * w + x0]) * 0.5;
      const gy = (height[y1 * w + px] - height[y0 * w + px]) * 0.5;

      const normX = -gx * cfg.bumpStrength * 4.0;
      const normY = -gy * cfg.bumpStrength * 4.0;
      const normZ = 1.0;
      const inv = 1.0 / Math.hypot(normX, normY, normZ);
      const diffuse = (normX * nlx + normY * nly + normZ * nlz) * inv;
      const bumpShade = (diffuse - nlz) * 1.4;

      // Diagonal lighting gradient: brighter top-right -> shadowed bottom-left
      const diag = nx * 0.65 + (1 - ny) * 0.35;
      const tone = clamp01(
        0.54 + (diag - 0.5) * cfg.gradientStrength * 2.2 + bumpShade + stipple[i] * cfg.stippleStrength,
      );

      const idx = i * 4;
      out[idx] = Math.round(lerp(shadowRgb[0], lightRgb[0], tone));
      out[idx + 1] = Math.round(lerp(shadowRgb[1], lightRgb[1], tone));
      out[idx + 2] = Math.round(lerp(shadowRgb[2], lightRgb[2], tone));
      out[idx + 3] = 255;
    }
  }
  return out;
}

function renderAntiqueGoldFoil(w: number, h: number, seed: number): Uint8ClampedArray {
  const cfg = TEXTURE_CONFIG.antique_gold_foil;
  const fbmWx = createFbm(seed + 202, 4);
  const fbmWy = createFbm(seed + 505, 4);
  const fbmBase = createFbm(seed + 808, cfg.octaves, 2.05, 0.52);
  const fbmStreak = createFbm(seed + 1111, 2);
  const fbmPatina = createFbm(seed + 1616, 3);
  const rand = mulberry32(seed + 2121);
  const stops = cfg.stops.map((s) => ({ pos: s.pos, rgb: hexToRgb(s.hex) }));
  const aspect = w / h;

  const base = new Float32Array(w * h);
  for (let py = 0; py < h; py++) {
    const y = (py / (h - 1)) * cfg.scale;
    for (let px = 0; px < w; px++) {
      const x = (px / (w - 1)) * cfg.scale * aspect;
      const wx = fbmWx(x + 3.1, y + 8.4);
      const wy = fbmWy(x + 9.2, y + 1.6);
      const v = fbmBase(x + cfg.warpStrength * wx, y + cfg.warpStrength * wy);
      base[py * w + px] = v + fbmStreak(x * 0.65, y * 14.0) * 0.05;
    }
  }
  normalizeField(base);

  const combined = new Float32Array(w * h);
  for (let py = 0; py < h; py++) {
    const y = (py / (h - 1)) * cfg.scale * 9.0;
    for (let px = 0; px < w; px++) {
      const x = (px / (w - 1)) * cfg.scale * aspect * 9.0;
      const i = py * w + px;
      const n = base[i];
      const edgeBand = Math.exp(-(((n - 0.5) / 0.24) ** 2));
      const grain = ((rand() + rand()) / 2 - 0.5) * 2.0;
      const patina = (fbmPatina(x, y) * 0.65 + grain * 0.35) * edgeBand * cfg.patinaStrength;
      combined[i] = n + patina;
    }
  }
  normalizeField(combined);

  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < combined.length; i++) {
    const t = clamp01(0.65 * combined[i] + 0.35 * smoothstep(0.08, 0.92, combined[i]));
    let r = stops[stops.length - 1].rgb[0];
    let g = stops[stops.length - 1].rgb[1];
    let b = stops[stops.length - 1].rgb[2];

    for (let s = 0; s < stops.length - 1; s++) {
      const a = stops[s];
      const c = stops[s + 1];
      if (t >= a.pos && t <= c.pos) {
        const local = (t - a.pos) / Math.max(c.pos - a.pos, 1e-6);
        r = lerp(a.rgb[0], c.rgb[0], local);
        g = lerp(a.rgb[1], c.rgb[1], local);
        b = lerp(a.rgb[2], c.rgb[2], local);
        break;
      }
    }

    const idx = i * 4;
    out[idx] = Math.round(r);
    out[idx + 1] = Math.round(g);
    out[idx + 2] = Math.round(b);
    out[idx + 3] = 255;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Cached Pixel-Buffer Canvas API (CSP-safe: never uses blocked data: URLs)
// ---------------------------------------------------------------------------

const pixelCache = new Map<string, Uint8ClampedArray>();

export function getProceduralTexturePixels(
  id: ProceduralTextureId,
  options?: { width?: number; height?: number; seed?: number },
): { width: number; height: number; data: Uint8ClampedArray } {
  const width = options?.width ?? DEFAULT_CANVAS_W;
  const height = options?.height ?? DEFAULT_CANVAS_H;
  const seed = options?.seed ?? DEFAULT_TEXTURE_SEED;
  const key = `${id}:${width}x${height}:${seed}`;
  let data = pixelCache.get(key);
  if (!data) {
    data =
      id === 'swirl_sage'
        ? renderSwirlSage(width, height, seed)
        : id === 'frosted_paper'
          ? renderFrostedPaper(width, height, seed)
          : renderAntiqueGoldFoil(width, height, seed);
    pixelCache.set(key, data);
  }
  return { width, height, data };
}

export function drawProceduralTextureToCanvas(
  canvas: HTMLCanvasElement,
  id: ProceduralTextureId,
  options?: { width?: number; height?: number; seed?: number },
): void {
  const { width, height, data } = getProceduralTexturePixels(id, options);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imageData = ctx.createImageData(width, height);
  imageData.data.set(data);
  ctx.putImageData(imageData, 0, 0);
}
