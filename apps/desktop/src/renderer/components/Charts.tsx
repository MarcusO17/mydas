import React, { useState } from 'react';
import type { CategoryBreakdownRow, MonthlyCashflowRow } from '@mydas/sdk';
import { cn, formatCategoryLabel } from '@/lib/utils';

interface CashflowChartProps {
  rows: MonthlyCashflowRow[];
  currency: string;
  maxBars?: number;
}

export const CashflowChart: React.FC<CashflowChartProps> = ({
  rows,
  currency,
  maxBars = 12,
}) => {
  const [hoveredPeriod, setHoveredPeriod] = useState<string | null>(null);

  if (rows.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground">
        No cash-flow data for {currency} yet.
      </div>
    );
  }

  const recent = rows.slice(-maxBars);
  const maxVal = Math.max(
    1,
    ...recent.flatMap((r) => [Math.abs(Number(r.income)), Math.abs(Number(r.expenses))]),
  );
  const avgIncome =
    recent.reduce((acc, r) => acc + Math.abs(Number(r.income)), 0) / recent.length;

  const width = 560;
  const height = 228;
  const padLeft = 48;
  const padBottom = 30;
  const padTop = 18;
  const plotW = width - padLeft - 14;
  const plotH = height - padTop - padBottom;
  const groupW = plotW / recent.length;
  const barW = Math.min(34, Math.max(16, groupW * 0.34));
  const refY = padTop + plotH - (avgIncome / maxVal) * plotH;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="block h-auto max-h-[220px] xl:max-h-[245px] w-full"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Cash Flow Gradient Bar Chart"
    >
      <defs>
        <linearGradient id="cashFlowLime" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.95" />
          <stop offset="55%" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--card)" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id="cashFlowOutflow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--muted-foreground)" stopOpacity="0.55" />
          <stop offset="100%" stopColor="var(--card)" stopOpacity="0.08" />
        </linearGradient>
      </defs>

      {[0, 0.5, 1].map((t) => {
        const y = padTop + plotH * (1 - t);
        const val = Math.round(maxVal * t);
        return (
          <g key={t}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - 10}
              y2={y}
              stroke="var(--border)"
              strokeWidth="1"
              strokeOpacity="0.7"
            />
            <text
              x={padLeft - 8}
              y={y + 3.5}
              textAnchor="end"
              fill="var(--muted-foreground)"
              fontSize="10"
              fontFamily="ui-monospace, monospace"
            >
              {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
            </text>
          </g>
        );
      })}

      {/* Dashed reference line for average monthly income */}
      {avgIncome > 0 && (
        <line
          x1={padLeft}
          y1={refY}
          x2={width - 10}
          y2={refY}
          stroke="var(--accent)"
          strokeDasharray="4 4"
          strokeOpacity="0.55"
          strokeWidth="1"
        />
      )}

      {recent.map((r, i) => {
        const cx = padLeft + i * groupW + groupW / 2;
        const incH = Math.max(4, (Math.abs(Number(r.income)) / maxVal) * plotH);
        const expH = Math.max(4, (Math.abs(Number(r.expenses)) / maxVal) * plotH);
        const isHovered = hoveredPeriod === r.period;
        const isDimmed = hoveredPeriod !== null && !isHovered;
        const barStyle: React.CSSProperties = {
          animationDelay: `${i * 35}ms`,
          opacity: isDimmed ? 0.55 : 1,
          filter: isHovered ? 'brightness(1.12)' : undefined,
        };
        return (
          <g
            key={r.period}
            className="cursor-pointer"
            onMouseEnter={() => setHoveredPeriod(r.period)}
            onMouseLeave={() => setHoveredPeriod(null)}
          >
            <rect
              x={padLeft + i * groupW}
              y={padTop}
              width={groupW}
              height={plotH + padBottom}
              fill="transparent"
            />
            <rect
              className="chart-bar"
              x={cx - barW - 3}
              y={padTop + plotH - incH}
              width={barW}
              height={incH}
              fill="url(#cashFlowLime)"
              rx="8"
              style={barStyle}
            >
              <title>{`${r.period} Income: ${r.income} ${currency}`}</title>
            </rect>
            <rect
              className="chart-bar"
              x={cx + 3}
              y={padTop + plotH - expH}
              width={barW}
              height={expH}
              fill="url(#cashFlowOutflow)"
              rx="8"
              style={{
                ...barStyle,
                animationDelay: `${i * 35 + 25}ms`,
              }}
            >
              <title>{`${r.period} Expenses: ${r.expenses} ${currency}`}</title>
            </rect>
            <text
              x={cx}
              y={height - 10}
              textAnchor="middle"
              fill={isHovered ? 'var(--foreground)' : 'var(--muted-foreground)'}
              fontSize="10.5"
              fontWeight={isHovered ? 600 : 400}
              fontFamily="ui-monospace, monospace"
              style={{ transition: 'fill 160ms ease' }}
            >
              {r.period.slice(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

const DONUT_COLORS = [
  'var(--accent)',
  'var(--savings)',
  'var(--caution)',
  'var(--outflow)',
  'var(--muted-foreground)',
];

interface SpendingDonutProps {
  rows: CategoryBreakdownRow[];
  totalSpent: string;
  currency: string;
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return {
    x: cx + r * Math.cos(angleRad),
    y: cy + r * Math.sin(angleRad),
  };
}

function describeDonutSlice(
  cx: number,
  cy: number,
  rOuter: number,
  rInner: number,
  startAngle: number,
  endAngle: number,
): string {
  const sweep = endAngle - startAngle;
  if (sweep >= Math.PI * 2 - 0.001) {
    // Full ring (single category = 100%)
    return [
      `M ${cx} ${cy - rOuter}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${cx} ${cy + rOuter}`,
      `A ${rOuter} ${rOuter} 0 1 1 ${cx} ${cy - rOuter}`,
      `M ${cx} ${cy - rInner}`,
      `A ${rInner} ${rInner} 0 1 0 ${cx} ${cy + rInner}`,
      `A ${rInner} ${rInner} 0 1 0 ${cx} ${cy - rInner}`,
      'Z',
    ].join(' ');
  }

  const p1 = polarToCartesian(cx, cy, rOuter, startAngle);
  const p2 = polarToCartesian(cx, cy, rOuter, endAngle);
  const p3 = polarToCartesian(cx, cy, rInner, endAngle);
  const p4 = polarToCartesian(cx, cy, rInner, startAngle);
  const largeArc = sweep > Math.PI ? 1 : 0;

  return [
    `M ${p1.x.toFixed(3)} ${p1.y.toFixed(3)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${p2.x.toFixed(3)} ${p2.y.toFixed(3)}`,
    `L ${p3.x.toFixed(3)} ${p3.y.toFixed(3)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${p4.x.toFixed(3)} ${p4.y.toFixed(3)}`,
    'Z',
  ].join(' ');
}

export const SpendingDonutChart: React.FC<SpendingDonutProps> = ({
  rows,
  totalSpent,
  currency,
}) => {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (rows.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground">
        No categorized expenses in this period.
      </div>
    );
  }

  const top = rows.slice(0, 5);
  const sum = top.reduce((acc, r) => acc + Math.max(0, Number(r.amount)), 0) || 1;
  const cx = 80;
  const cy = 80;
  const rOuter = 66;
  const rInner = 50;
  const padAngle = top.length > 1 ? 0.035 : 0;
  const detachDistance = 5;

  let currentAngle = -Math.PI / 2;
  const segments = top.map((r, i) => {
    const frac = Math.max(0, Number(r.amount)) / sum;
    const rawSweep = frac * Math.PI * 2;
    const gap = Math.min(padAngle, rawSweep * 0.35);
    const startAngle = currentAngle + gap / 2;
    const endAngle = currentAngle + rawSweep - gap / 2;
    const midAngle = currentAngle + rawSweep / 2;
    currentAngle += rawSweep;

    return {
      row: r,
      color: DONUT_COLORS[i % DONUT_COLORS.length],
      path: describeDonutSlice(cx, cy, rOuter, rInner, startAngle, endAngle),
      hitPath: describeDonutSlice(cx, cy, rOuter + 6, rInner - 4, startAngle - gap / 2, endAngle + gap / 2),
      dx: Math.cos(midAngle) * detachDistance,
      dy: Math.sin(midAngle) * detachDistance,
    };
  });

  const activeSeg = hoveredIndex !== null ? segments[hoveredIndex] : null;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 160 160" className="h-full w-full overflow-visible">
          {segments.map((seg, idx) => {
            const isActive = hoveredIndex === idx;
            const isDimmed = hoveredIndex !== null && !isActive;
            const segStyle: React.CSSProperties = {
              transform: isActive
                ? `translate3d(${seg.dx.toFixed(2)}px, ${seg.dy.toFixed(2)}px, 0)`
                : 'translate3d(0px, 0px, 0)',
            };
            return (
              <g
                key={seg.row.category}
                className="chart-donut-enter cursor-pointer"
                style={{ animationDelay: `${idx * 40}ms` }}
                onMouseEnter={() => setHoveredIndex(idx)}
                onMouseLeave={() => setHoveredIndex(null)}
              >
                <path d={seg.hitPath} fill="transparent" fillRule="evenodd">
                  <title>{`${formatCategoryLabel(seg.row.category)}: ${seg.row.amount} ${currency} (${seg.row.sharePercent}%)`}</title>
                </path>
                <path
                  className="chart-donut-seg pointer-events-none"
                  d={seg.path}
                  fill={seg.color}
                  fillRule="evenodd"
                  opacity={isDimmed ? 0.35 : 1}
                  style={segStyle}
                />
              </g>
            );
          })}
        </svg>
        <div
          key={activeSeg ? activeSeg.row.category : 'total'}
          className="motion-value pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center"
        >
          <span className="max-w-[92px] truncate text-[10.5px] text-muted-foreground">
            {activeSeg ? formatCategoryLabel(activeSeg.row.category) : 'Spent'}
          </span>
          <span className="kpi-value text-base">
            {activeSeg ? activeSeg.row.amount : totalSpent}
          </span>
        </div>
      </div>

      {/* Clean tabular legend: Dot | Category | Amount | % */}
      <div className="w-full min-w-0 space-y-1">
        {segments.map((seg, idx) => {
          const isActive = hoveredIndex === idx;
          const isDimmed = hoveredIndex !== null && !isActive;
          return (
            <div
              key={seg.row.category}
              onMouseEnter={() => setHoveredIndex(idx)}
              onMouseLeave={() => setHoveredIndex(null)}
              className={cn(
                '-mx-2 grid cursor-pointer grid-cols-[auto_1fr_auto_auto] items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs transition-all duration-[180ms] ease-[var(--ease-editorial)]',
                isActive && 'translate-x-1 bg-card-elevated',
                isDimmed && 'opacity-55',
              )}
            >
              <span
                className={cn(
                  'h-2.5 w-2.5 shrink-0 rounded-full transition-transform duration-[180ms] ease-[var(--ease-editorial)]',
                  isActive && 'scale-115',
                )}
                style={{ backgroundColor: seg.color }}
              />
              <span className="truncate text-foreground">
                {formatCategoryLabel(seg.row.category)}
              </span>
              <span className="ledger-amount text-right text-foreground">{seg.row.amount}</span>
              <span className="w-11 text-right font-mono text-[11px] text-muted-foreground tabular-nums">
                {seg.row.sharePercent}%
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};
