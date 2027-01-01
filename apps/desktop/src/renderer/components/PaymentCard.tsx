import React, { useEffect, useRef, useState } from 'react';
import { Banknote, CreditCard, Landmark, PiggyBank, TrendingUp, Wallet } from 'lucide-react';
import type { AccountDefinition, AccountKind } from '@mydas/sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { resolveCardNetwork, resolvePaymentBrand } from '@/lib/payment-brands';
import {
  drawProceduralTextureToCanvas,
  type ProceduralTextureId,
} from '@/lib/procedural-textures';

export interface CardSurfaceStyle {
  id: string;
  label: string;
  swatch: string;
  texture: ProceduralTextureId;
  isLight: boolean;
  /** Optional base gradient; if omitted, the procedural texture renders full-bleed. */
  useBrandGradient?: boolean;
  customGradient?: string;
  blend: 'normal' | 'overlay' | 'soft-light';
  opacity: number;
}

export const CARD_SURFACE_POOL: CardSurfaceStyle[] = [
  // Bright pastel sage/mint liquid marbling (light card, dark teal-charcoal ink)
  {
    id: 'swirl-sage-light',
    label: 'Sage Swirl',
    swatch: 'linear-gradient(135deg, #E4F1EE 0%, #9CB4B3 100%)',
    texture: 'swirl_sage',
    isLight: true,
    blend: 'normal',
    opacity: 0.96,
  },
  // Crisp matte frosted paper / glass (light card, charcoal ink)
  {
    id: 'frosted-paper-light',
    label: 'Frosted Paper',
    swatch: 'linear-gradient(135deg, #EBEBEB 0%, #D4D4D4 100%)',
    texture: 'frosted_paper',
    isLight: true,
    blend: 'normal',
    opacity: 1.0,
  },
  // Warm tarnished antique gold foil (bright metallic card, espresso ink)
  {
    id: 'antique-gold-foil',
    label: 'Antique Gold',
    swatch: 'linear-gradient(135deg, #F3E8B8 0%, #C2AC75 45%, #8E7F4B 100%)',
    texture: 'antique_gold_foil',
    isLight: true,
    blend: 'normal',
    opacity: 0.96,
  },
  // Vibrant sky-cobalt card blended with frosted paper (bright color, white ink)
  {
    id: 'cobalt-frost',
    label: 'Cobalt',
    swatch: 'linear-gradient(135deg, #2563EB 0%, #4F46E5 58%, #3730A3 100%)',
    texture: 'frosted_paper',
    isLight: false,
    customGradient: 'linear-gradient(135deg, #2563EB 0%, #4F46E5 58%, #3730A3 100%)',
    blend: 'soft-light',
    opacity: 0.36,
  },
  // Bank-matched signature gradient layered with randomized procedural texture
  {
    id: 'bank-signature-swirl',
    label: 'Bank Swirl',
    swatch: 'linear-gradient(135deg, #2B2F36 0%, #17191D 100%)',
    texture: 'swirl_sage',
    isLight: false,
    useBrandGradient: true,
    blend: 'overlay',
    opacity: 0.24,
  },
  {
    id: 'bank-signature-gold',
    label: 'Bank Gold',
    swatch: 'linear-gradient(135deg, #3A3422 0%, #17191D 100%)',
    texture: 'antique_gold_foil',
    isLight: false,
    useBrandGradient: true,
    blend: 'overlay',
    opacity: 0.22,
  },
];

export function isHexColorLight(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

export function encodeCustomCardStyle(
  fromHex: string,
  toHex: string,
  texture: ProceduralTextureId | 'none',
  seed?: number,
): string {
  const base = `grad:${fromHex}:${toHex}|${texture}`;
  return seed !== undefined && seed > 0 ? `${base}~${seed}` : base;
}

export function decodeCustomCardStyle(
  raw?: string,
): { from: string; to: string; texture: ProceduralTextureId | 'none'; seed?: number } | null {
  if (!raw || !raw.startsWith('grad:')) return null;
  const m =
    /^grad:(#[0-9a-fA-F]{6}):(#[0-9a-fA-F]{6})(?:\|(swirl_sage|frosted_paper|antique_gold_foil|none))?(?:~(\d+))?$/.exec(
      raw,
    );
  if (!m) return null;
  return {
    from: m[1],
    to: m[2],
    texture: (m[3] as ProceduralTextureId | 'none') ?? 'frosted_paper',
    seed: m[4] ? Number(m[4]) : undefined,
  };
}

function splitStyleSeed(raw?: string): { base?: string; seed?: number } {
  if (!raw) return {};
  const idx = raw.lastIndexOf('~');
  if (idx === -1) return { base: raw };
  const seedNum = Number(raw.slice(idx + 1));
  if (!Number.isFinite(seedNum) || seedNum <= 0) return { base: raw };
  return { base: raw.slice(0, idx), seed: seedNum };
}

/**
 * Resolves a card's visual style: honors an explicit preset or custom gradient
 * when set, otherwise picks deterministically per card across bright & bank-matched looks.
 */
function pickCardSurface(
  seedStr: string,
  preferredStyle?: string,
): CardSurfaceStyle & { seedOffset?: number } {
  const custom = decodeCustomCardStyle(preferredStyle);
  if (custom) {
    const bothLight = isHexColorLight(custom.from) && isHexColorLight(custom.to);
    return {
      id: preferredStyle!,
      label: 'Custom Gradient',
      swatch: `linear-gradient(135deg, ${custom.from} 0%, ${custom.to} 100%)`,
      texture: custom.texture === 'none' ? 'frosted_paper' : custom.texture,
      isLight: bothLight,
      customGradient: `linear-gradient(135deg, ${custom.from} 0%, ${custom.to} 100%)`,
      blend: custom.texture === 'frosted_paper' ? 'soft-light' : 'overlay',
      opacity: custom.texture === 'none' ? 0 : custom.texture === 'frosted_paper' ? 0.62 : 0.4,
      seedOffset: custom.seed,
    };
  }
  const { base, seed: customSeed } = splitStyleSeed(preferredStyle);
  if (base && base !== 'auto') {
    const match = CARD_SURFACE_POOL.find((s) => s.id === base);
    if (match) return { ...match, seedOffset: customSeed };
  }
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return {
    ...CARD_SURFACE_POOL[Math.abs(hash) % CARD_SURFACE_POOL.length],
    seedOffset: customSeed,
  };
}

const ProceduralCardCanvas: React.FC<{
  texture: ProceduralTextureId;
  blend: 'normal' | 'overlay' | 'soft-light';
  opacity: number;
  seedOffset?: number;
}> = ({ texture, blend, opacity, seedOffset }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || opacity <= 0) return;
    drawProceduralTextureToCanvas(
      el,
      texture,
      seedOffset ? { seed: 20270101 + seedOffset * 97 } : undefined,
    );
  }, [texture, opacity, seedOffset]);

  if (opacity <= 0) return null;
  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 h-full w-full rounded-[15px] object-cover"
      style={{
        mixBlendMode: blend,
        opacity,
      }}
    />
  );
};

interface BrandLogoProps {
  institution?: string;
  label?: string;
  kind?: AccountKind;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-5 w-5 rounded-[6px]',
  md: 'h-7 w-7 rounded-[8px]',
  lg: 'h-9 w-9 rounded-[10px]',
};

const FALLBACK_ICON_SIZE: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-3 w-3',
  md: 'h-3.5 w-3.5',
  lg: 'h-4.5 w-4.5',
};

export const BrandLogo: React.FC<BrandLogoProps> = ({
  institution,
  label,
  kind = 'checking',
  size = 'md',
  className,
}) => {
  // Cash never displays a bank/e-wallet logo.
  const brand =
    kind === 'cash' || kind === 'investment' || kind === 'other'
      ? null
      : resolvePaymentBrand(institution, label);

  if (brand?.iconUrl) {
    return (
      <img
        src={brand.iconUrl}
        alt={brand.name}
        draggable={false}
        className={cn(
          'shrink-0 bg-white/95 object-contain p-[2px] ring-1 ring-black/10 dark:ring-white/15',
          SIZE_CLASSES[size],
          className,
        )}
      />
    );
  }

  const Icon =
    kind === 'credit_card'
      ? CreditCard
      : kind === 'savings'
        ? PiggyBank
        : kind === 'cash'
          ? Banknote
          : kind === 'ewallet'
            ? Wallet
            : kind === 'investment'
              ? TrendingUp
              : Landmark;

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center bg-card-elevated text-muted-foreground ring-1 ring-border',
        SIZE_CLASSES[size],
        className,
      )}
    >
      <Icon className={FALLBACK_ICON_SIZE[size]} strokeWidth={1.75} />
    </span>
  );
};

interface PaymentCardVisualProps {
  label: string;
  kind: AccountKind;
  currency: string;
  institution?: string;
  last4?: string;
  balance: string;
  creditLimit?: string;
  cardStyle?: string;
  interestRate?: string;
  goalAmount?: string;
  hideBalance?: boolean;
  className?: string;
}

const DEFAULT_CARD_GRADIENT = 'linear-gradient(135deg, #21242B 0%, #17191D 55%, #111316 100%)';

export const PaymentCardVisual: React.FC<PaymentCardVisualProps> = ({
  label,
  kind,
  currency,
  institution,
  last4,
  balance,
  creditLimit,
  cardStyle,
  interestRate,
  goalAmount,
  hideBalance = false,
  className,
}) => {
  const numBal = Number(balance);
  const displayBal = Number.isFinite(numBal)
    ? kind === 'credit_card'
      ? Math.abs(numBal).toFixed(2)
      : numBal.toFixed(2)
    : '0.00';

  // 1. CASH — Tactile banknote / bill silhouette (never shows a bank logo)
  if (kind === 'cash') {
    return (
      <div
        className={cn(
          'relative flex aspect-[2.05/1] w-full flex-col justify-between overflow-hidden rounded-[12px] border border-[#3F7A5B]/35 bg-gradient-to-br from-[#ECF4EE] via-[#E1ECE5] to-[#D4E3D9] p-3.5 text-[#1B3A2A] shadow-md select-none dark:border-[#6FA88B]/40 dark:from-[#1D2D22] dark:via-[#181C16] dark:to-[#10160F] dark:text-white dark:shadow-lg',
          className,
        )}
      >
        <div className="pointer-events-none absolute inset-2 rounded-[8px] border border-dashed border-[#3F7A5B]/30 dark:border-[#6FA88B]/35" />
        <div className="relative flex items-center justify-between px-1.5 pt-0.5">
          <span className="font-mono text-[10px] font-semibold tracking-widest text-[#2D6347] dark:text-[#8BC9A8]">
            {currency}
          </span>
          <Banknote className="h-4 w-4 text-[#2D6347]/80 dark:text-[#8BC9A8]/85" strokeWidth={1.6} />
          <span className="font-mono text-[10px] font-semibold uppercase tracking-widest text-[#2D6347]/80 dark:text-[#8BC9A8]/85">
            CASH
          </span>
        </div>
        <div className="relative flex flex-col items-center justify-center">
          {!hideBalance && (
            <div className="font-mono text-2xl font-semibold leading-none tracking-tight text-[#12291D] tabular-nums dark:text-white">
              {displayBal}
            </div>
          )}
          <div className={cn('truncate font-medium text-[#2D4F3C]/80 dark:text-white/65', hideBalance ? 'text-sm' : 'mt-1 text-[10.5px]')}>
            {label || 'Cash on Hand'}
          </div>
        </div>
        <div className="relative flex items-center justify-between px-1.5 pb-0.5">
          <span className="font-mono text-[9px] uppercase tracking-wider text-[#2D4F3C]/60 dark:text-white/45">
            Physical Notes
          </span>
          <span className="font-mono text-[10px] font-semibold tracking-widest text-[#2D6347]/80 dark:text-[#8BC9A8]/80">
            {currency}
          </span>
        </div>
      </div>
    );
  }

  // 2. E-WALLET — Digital wallet / phone pass silhouette (light & dark mode aware)
  if (kind === 'ewallet') {
    const brand = resolvePaymentBrand(institution, label);
    return (
      <div
        className={cn(
          'relative mx-auto flex w-full max-w-[248px] flex-col overflow-hidden rounded-[26px] border border-border bg-card px-4 pt-3.5 pb-4 text-card-foreground shadow-md select-none dark:shadow-xl',
          hideBalance ? 'min-h-[152px] justify-center gap-3' : 'min-h-[208px] justify-between',
          className,
        )}
      >
        {/* Top brand accent bar */}
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
          style={{
            background: brand?.gradient ?? 'linear-gradient(90deg, var(--accent), var(--savings))',
          }}
        />

        {/* Subtle notch indicator */}
        <div className="mx-auto mt-1 h-1 w-10 rounded-full bg-border" />

        <div className="flex flex-col items-center gap-2 py-3 text-center">
          <BrandLogo institution={institution} label={label} kind="ewallet" size="lg" />
          <div className="min-w-0 max-w-full">
            <div className="truncate text-[13.5px] font-semibold leading-tight text-foreground">
              {label || 'New E-Wallet'}
            </div>
            <div className="truncate font-mono text-[10.5px] text-muted-foreground">
              {institution || brand?.name || 'Digital Wallet'}
            </div>
          </div>
        </div>

        {!hideBalance && (
          <div className="rounded-[14px] bg-card-elevated px-3 py-2.5">
            <div className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">
              Wallet Balance
            </div>
            <div className="font-mono text-base font-semibold leading-tight text-foreground tabular-nums">
              {displayBal}
              <span className="ml-1 text-[10px] font-normal text-muted-foreground">{currency}</span>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. CHECKING / SAVINGS — Bank account statement tile (no EMV chip)
  if (kind === 'checking' || kind === 'savings') {
    const brand = resolvePaymentBrand(institution, label);
    const goalNum = goalAmount ? Number(goalAmount) : 0;
    const goalPct =
      kind === 'savings' && goalNum > 0 && Number.isFinite(numBal)
        ? Math.min(100, Math.max(0, (numBal / goalNum) * 100))
        : 0;

    return (
      <div
        className={cn(
          'relative flex w-full flex-col justify-between gap-4 overflow-hidden rounded-[16px] border border-border bg-card p-4 shadow-md select-none',
          className,
        )}
      >
        <div
          className="pointer-events-none absolute inset-x-0 top-0 h-1.5"
          style={{
            background: brand?.gradient ?? 'linear-gradient(90deg, var(--accent), var(--savings))',
          }}
        />
        <div className="flex items-start justify-between gap-2 pt-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo institution={institution} label={label} kind={kind} size="lg" />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold leading-tight">
                {label || (kind === 'savings' ? 'Savings Account' : 'Checking Account')}
              </div>
              <div className="truncate font-mono text-[10.5px] text-muted-foreground">
                {institution || brand?.name || 'Bank Account'}
                {last4 ? ` · •••• ${last4}` : ''}
              </div>
            </div>
          </div>
          <Badge variant="secondary" className="font-mono text-[9.5px] uppercase tracking-wider">
            {kind === 'savings' ? 'Savings' : 'Checking'}
          </Badge>
        </div>

        {!hideBalance && (
          <div className="space-y-2 rounded-[12px] bg-card-elevated p-3">
            <div className="flex items-end justify-between gap-2">
              <div>
                <div className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
                  Available Balance
                </div>
                <div className="font-mono text-xl font-semibold leading-tight tracking-tight tabular-nums">
                  {displayBal}
                  <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                    {currency}
                  </span>
                </div>
              </div>
              {kind === 'savings' && interestRate && (
                <span className="rounded-full bg-inflow-subtle px-2 py-0.5 font-mono text-[10px] font-medium text-inflow">
                  {interestRate}% APY
                </span>
              )}
            </div>
            {kind === 'savings' && goalNum > 0 && (
              <div className="space-y-1 pt-0.5">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-accent transition-all"
                    style={{ width: `${Math.max(goalPct, numBal > 0 ? 3 : 0)}%` }}
                  />
                </div>
                <div className="flex justify-between font-mono text-[10px] text-muted-foreground">
                  <span>Goal {goalAmount}</span>
                  <span>{goalPct.toFixed(0)}%</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  // 4. INVESTMENT / OTHER — Portfolio / minimal account tile
  if (kind === 'investment' || kind === 'other') {
    const isInv = kind === 'investment';
    return (
      <div
        className={cn(
          'relative flex w-full flex-col justify-between gap-4 overflow-hidden rounded-[16px] border border-border bg-card p-4 shadow-md select-none',
          className,
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo kind={kind} size="lg" />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold leading-tight">
                {label || (isInv ? 'Investment Portfolio' : 'Custom Account')}
              </div>
              <div className="truncate font-mono text-[10.5px] text-muted-foreground">
                {institution || (isInv ? 'Brokerage' : 'Account')}
              </div>
            </div>
          </div>
          <Badge variant="secondary" className="font-mono text-[9.5px] uppercase tracking-wider">
            {isInv ? 'Invest' : 'Other'}
          </Badge>
        </div>

        <div className="flex items-end justify-between gap-3 rounded-[12px] bg-card-elevated p-3">
          <div>
            <div className="font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground">
              {isInv ? 'Portfolio Value' : 'Balance'}
            </div>
            <div className="font-mono text-xl font-semibold leading-tight tracking-tight tabular-nums">
              {displayBal}
              <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
                {currency}
              </span>
            </div>
          </div>
          {isInv && (
            <svg viewBox="0 0 64 26" className="h-7 w-16 shrink-0 text-inflow" aria-hidden="true">
              <path
                d="M2 22 L14 17 L24 19 L36 10 L48 12 L62 3"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>
      </div>
    );
  }

  // 5. CREDIT CARD — Oblong physical card silhouette with EMV chip, network mark & flashlight tilt
  const brand = resolvePaymentBrand(institution, label);
  const network = resolveCardNetwork(label, institution);
  const limitNum = creditLimit ? Number(creditLimit) : 0;
  const owedNum = Number.isFinite(numBal) ? Math.abs(numBal) : 0;
  const utilPct = limitNum > 0 ? Math.min(100, (owedNum / limitNum) * 100) : 0;

  const [glow, setGlow] = useState<{ x: number; y: number; rx: number; ry: number; active: boolean }>({
    x: 50,
    y: 50,
    rx: 0,
    ry: 0,
    active: false,
  });

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const ry = ((px - 50) / 50) * 6;   // max ±6deg horizontal tilt
    const rx = -((py - 50) / 50) * 6;  // max ±6deg vertical tilt
    setGlow({ x: px, y: py, rx, ry, active: true });
  };

  const handleMouseLeave = () => {
    setGlow((prev) => ({ ...prev, rx: 0, ry: 0, active: false }));
  };

  const surface = pickCardSurface(`${institution ?? ''}|${label}|${last4 ?? ''}`, cardStyle);
  const isLightFace = surface.isLight;
  const baseBackground = surface.useBrandGradient
    ? brand?.gradient ?? DEFAULT_CARD_GRADIENT
    : surface.customGradient ?? (isLightFace ? '#EBEBEB' : brand?.gradient ?? DEFAULT_CARD_GRADIENT);

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className={cn(
        'relative flex aspect-[1.586/1] w-full flex-col justify-between overflow-hidden rounded-[16px] border p-4 shadow-xl select-none isolate',
        isLightFace ? 'border-black/12 text-[#18181B]' : 'border-white/14 text-white',
        className,
      )}
      style={{
        background: baseBackground,
        clipPath: 'inset(0 round 16px)',
        WebkitClipPath: 'inset(0 round 16px)',
        transform: `perspective(850px) rotateX(${glow.rx.toFixed(2)}deg) rotateY(${glow.ry.toFixed(2)}deg)`,
        transition: glow.active
          ? 'transform 90ms ease-out'
          : 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      }}
    >
      {/* Clipped inner surface stack so Chromium 3D tilt never leaks square corners */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[15px]"
      >
        <ProceduralCardCanvas
          texture={surface.texture}
          blend={surface.blend}
          opacity={surface.opacity}
          seedOffset={surface.seedOffset}
        />
        {(surface.texture === 'frosted_paper' || surface.texture === 'swirl_sage') &&
          surface.opacity > 0 && (
            <div
              className="absolute inset-0 rounded-[15px]"
              style={{
                background: isLightFace
                  ? 'linear-gradient(135deg, rgba(255,255,255,0.22) 0%, rgba(255,255,255,0.06) 55%, rgba(210,218,220,0.14) 100%)'
                  : 'linear-gradient(135deg, rgba(255,255,255,0.18) 0%, rgba(255,255,255,0.04) 55%, rgba(255,255,255,0.08) 100%)',
              }}
            />
          )}
      </div>
      {/* Soft top-right ambient sheen */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background: isLightFace
            ? 'radial-gradient(circle at 85% 15%, rgba(255,255,255,0.36) 0%, rgba(255,255,255,0) 54%)'
            : 'radial-gradient(circle at 85% 15%, rgba(255,255,255,0.12) 0%, rgba(255,255,255,0) 52%)',
        }}
      />
      {/* Cursor-tracking flashlight sheen */}
      <div
        className="pointer-events-none absolute inset-0 transition-opacity duration-200"
        style={{
          opacity: glow.active ? 1 : 0,
          background: isLightFace
            ? `radial-gradient(220px circle at ${glow.x}% ${glow.y}%, rgba(255,255,255,0.45), transparent 65%)`
            : `radial-gradient(220px circle at ${glow.x}% ${glow.y}%, rgba(255,255,255,0.18), transparent 65%)`,
        }}
      />

      <div className="relative flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <BrandLogo institution={institution} label={label} kind="credit_card" size="lg" />
          <div className="min-w-0">
            <div
              className={cn(
                'truncate text-[13px] font-semibold leading-tight',
                isLightFace ? 'text-[#18181B]' : 'text-white',
              )}
            >
              {label || 'New Credit Card'}
            </div>
            <div
              className={cn(
                'truncate font-mono text-[10.5px]',
                isLightFace ? 'text-black/60' : 'text-white/65',
              )}
            >
              {institution || brand?.name || 'Credit Card'}
            </div>
          </div>
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-medium backdrop-blur-sm',
            isLightFace ? 'bg-black/8 text-[#18181B]/80' : 'bg-white/12 text-white/90',
          )}
        >
          {currency}
        </span>
      </div>

      <div className="relative flex items-center gap-3">
        <svg viewBox="0 0 36 26" className="h-6 w-8 shrink-0 opacity-85" aria-hidden="true">
          <rect
            x="1"
            y="1"
            width="34"
            height="24"
            rx="5"
            fill="url(#emvChipGrad)"
            stroke="rgba(255,255,255,0.35)"
            strokeWidth="1"
          />
          <path
            d="M1 9H12M1 17H12M24 9H35M24 17H35M12 1V25M24 1V25M12 13H24"
            stroke="rgba(40,35,20,0.45)"
            strokeWidth="0.9"
          />
          <defs>
            <linearGradient id="emvChipGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#E6D29A" />
              <stop offset="50%" stopColor="#C8B06E" />
              <stop offset="100%" stopColor="#9A8247" />
            </linearGradient>
          </defs>
        </svg>
        <div
          className={cn(
            'font-mono text-xs tracking-[0.18em] tabular-nums',
            isLightFace ? 'text-[#18181B]/80' : 'text-white/85',
          )}
        >
          •••• •••• •••• {last4 || '••••'}
        </div>
      </div>

      <div className="relative flex items-end justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div
            className={cn(
              'font-mono text-[9.5px] uppercase tracking-wider',
              isLightFace ? 'text-black/55' : 'text-white/60',
            )}
          >
            Balance Owed
          </div>
          <div
            className={cn(
              'font-mono text-lg font-semibold leading-tight tracking-tight tabular-nums',
              isLightFace ? 'text-[#18181B]' : 'text-white',
            )}
          >
            {displayBal}
          </div>
          {limitNum > 0 && (
            <div
              className={cn(
                'mt-1.5 h-1 w-28 overflow-hidden rounded-full',
                isLightFace ? 'bg-black/15' : 'bg-white/20',
              )}
            >
              <div
                className={cn(
                  'h-full rounded-full transition-all',
                  utilPct >= 75 ? 'bg-[#E57373]' : 'bg-[#8452F2]',
                )}
                style={{ width: `${Math.max(utilPct, owedNum > 0 ? 4 : 0)}%` }}
              />
            </div>
          )}
        </div>

        {network?.iconUrl && (
          <img
            src={network.iconUrl}
            alt={network.name}
            draggable={false}
            className="h-6 w-auto max-w-[52px] shrink-0 object-contain drop-shadow"
          />
        )}
      </div>
    </div>
  );
};

interface CreditCardFanProps {
  cards: AccountDefinition[];
  onAdjust: (card: AccountDefinition, owed: string) => void;
  onEdit: (card: AccountDefinition) => void;
}

export const CreditCardFan: React.FC<CreditCardFanProps> = ({ cards, onAdjust, onEdit }) => {
  const [activeIdx, setActiveIdx] = useState(0);
  const safeIdx = Math.min(activeIdx, Math.max(0, cards.length - 1));
  const activeCard = cards[safeIdx];

  if (!activeCard) return null;

  const balNum = Number(activeCard.currentBalance ?? '0');
  const owedNum = balNum < 0 ? Math.abs(balNum) : 0;
  const limitNum = activeCard.creditLimit ? Number(activeCard.creditLimit) : 0;
  const utilPct = limitNum > 0 ? Math.min(100, (owedNum / limitNum) * 100) : 0;
  const mid = (cards.length - 1) / 2;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
      {/* Fanned Card Deck */}
      <div className="relative flex min-h-[250px] items-center justify-center overflow-visible py-6 lg:col-span-7">
        <div className="relative h-[200px] w-[320px]">
          {cards.map((card, idx) => {
            const isActive = idx === safeIdx;
            const offset = idx - mid;
            const rotation = isActive ? 0 : offset * 7;
            const shiftX = isActive ? 0 : offset * (cards.length > 3 ? 34 : 46);
            const shiftY = isActive ? -14 : Math.abs(offset) * 12;
            const scale = isActive ? 1 : 0.91;
            const zIndex = isActive ? 30 : 10 + (cards.length - Math.abs(idx - safeIdx));

            return (
              <button
                key={card.account}
                type="button"
                onClick={() => setActiveIdx(idx)}
                onMouseEnter={() => setActiveIdx(idx)}
                className="absolute inset-0 w-full cursor-pointer text-left transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none"
                style={{
                  transform: `translate3d(${shiftX}px, ${shiftY}px, 0) rotate(${rotation}deg) scale(${scale})`,
                  zIndex,
                  opacity: isActive ? 1 : 0.82,
                }}
                aria-label={`Select ${card.label}`}
              >
                <PaymentCardVisual
                  label={card.label}
                  kind="credit_card"
                  currency={card.currency}
                  institution={card.institution}
                  last4={card.last4}
                  balance={String(
                    Number(card.currentBalance ?? '0') < 0
                      ? Math.abs(Number(card.currentBalance ?? '0')).toFixed(2)
                      : '0.00',
                  )}
                  creditLimit={card.creditLimit}
                  cardStyle={card.cardStyle}
                  className={cn(isActive ? 'border-white/18 shadow-2xl' : 'border-white/10 shadow-md')}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Card Details Panel */}
      <Card className="space-y-4 p-5 lg:col-span-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandLogo
              institution={activeCard.institution}
              label={activeCard.label}
              kind="credit_card"
              size="lg"
            />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{activeCard.label}</div>
              <div className="truncate font-mono text-[11px] text-muted-foreground">
                {activeCard.institution || 'Credit Card'}
                {activeCard.last4 ? ` · •••• ${activeCard.last4}` : ''}
              </div>
            </div>
          </div>
          <Badge variant="secondary">{activeCard.currency}</Badge>
        </div>

        <div className="grid grid-cols-2 gap-3 rounded-[12px] bg-card-elevated p-3.5">
          <div>
            <div className="text-[11px] text-muted-foreground">Balance Owed</div>
            <div className="font-mono text-lg font-semibold tabular-nums text-outflow">
              {owedNum.toFixed(2)}
            </div>
          </div>
          {activeCard.creditLimit && (
            <div className="text-right">
              <div className="text-[11px] text-muted-foreground">Available</div>
              <div className="font-mono text-lg font-semibold tabular-nums text-inflow">
                {activeCard.availableCredit ?? activeCard.creditLimit}
              </div>
            </div>
          )}
        </div>

        {limitNum > 0 && (
          <div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-300',
                  utilPct >= 75 ? 'bg-outflow' : 'bg-accent',
                )}
                style={{ width: `${Math.max(utilPct, owedNum > 0 ? 3 : 0)}%` }}
              />
            </div>
            <div className="mt-1.5 flex items-center justify-between font-mono text-[10.5px] text-muted-foreground">
              <span>Limit {activeCard.creditLimit}</span>
              <span>{utilPct.toFixed(1)}% utilized</span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className="font-mono text-[10.5px] text-muted-foreground">
            {activeCard.statementDay ? `Stmt day ${activeCard.statementDay}` : 'No stmt day'}
            {activeCard.dueDay ? ` · Due day ${activeCard.dueDay}` : ''}
            {activeCard.apr ? ` · ${activeCard.apr}% APR` : ''}
          </span>
          <div className="flex gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onAdjust(activeCard, owedNum.toFixed(2))}
            >
              Adjust
            </Button>
            <Button size="sm" onClick={() => onEdit(activeCard)}>
              Edit
            </Button>
          </div>
        </div>

        {cards.length > 1 && (
          <div className="flex items-center justify-center gap-1.5 pt-1">
            {cards.map((c, idx) => (
              <button
                key={c.account}
                type="button"
                aria-label={`View ${c.label}`}
                onClick={() => setActiveIdx(idx)}
                className={cn(
                  'h-1.5 rounded-full transition-all cursor-pointer',
                  idx === safeIdx
                    ? 'w-5 bg-accent'
                    : 'w-1.5 bg-muted-foreground/30 hover:bg-muted-foreground/60',
                )}
              />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
