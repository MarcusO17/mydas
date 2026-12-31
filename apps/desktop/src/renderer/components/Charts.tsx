import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CategoryBreakdownRow, MonthlyCashflowRow } from '@mydas/sdk';
import { cn, formatCategoryLabel } from '@/lib/utils';

interface CashflowChartProps {
  rows: MonthlyCashflowRow[];
  currency: string;
  maxBars?: number;
}

interface ChartDatum {
  period: string;
  label: string;
  income: number;
  expenses: number;
  net: number;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
  currency: string;
}

const CashflowTooltip: React.FC<CustomTooltipProps> = ({ active, payload, currency }) => {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;
  return (
    <div className="rounded-[10px] border border-border-strong bg-popover/95 px-3 py-2 shadow-xl backdrop-blur-sm">
      <div className="font-mono text-[10.5px] font-semibold text-foreground">
        {d.period} · {currency}
      </div>
      <div className="mt-1.5 space-y-1 font-mono text-[11px] tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-inflow" />
            Income
          </span>
          <span className="font-medium text-inflow">+{d.income.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 font-sans text-muted-foreground">
            <span className="h-2 w-2 rounded-full bg-outflow" />
            Expenses
          </span>
          <span className="font-medium text-outflow">-{d.expenses.toFixed(2)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-1">
          <span className="font-sans text-muted-foreground">Net</span>
          <span
            className={cn(
              'font-semibold',
              d.net > 0 ? 'text-inflow' : d.net < 0 ? 'text-outflow' : 'text-muted-foreground',
            )}
          >
            {d.net >= 0 ? '+' : ''}
            {d.net.toFixed(2)}
          </span>
        </div>
      </div>
    </div>
  );
};

export const CashflowChart: React.FC<CashflowChartProps> = ({
  rows,
  currency,
  maxBars = 12,
}) => {
  if (rows.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground">
        No cash-flow data for {currency} yet.
      </div>
    );
  }

  const data: ChartDatum[] = rows.slice(-maxBars).map((r) => {
    const income = Math.abs(Number(r.income) || 0);
    const expenses = Math.abs(Number(r.expenses) || 0);
    return {
      period: r.period,
      label: r.period.slice(2),
      income,
      expenses,
      net: income - expenses,
    };
  });

  const avgIncome = data.reduce((acc, r) => acc + r.income, 0) / data.length;

  return (
    <div className="flex flex-col gap-2">
      {/* Compact Legend */}
      <div className="flex items-center justify-end gap-4 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-inflow" />
          Income
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-outflow" />
          Expenses
        </span>
        {avgIncome > 0 && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
            <span className="h-0 w-3 border-t border-dashed border-accent" />
            avg {avgIncome >= 1000 ? `${(avgIncome / 1000).toFixed(1)}k` : Math.round(avgIncome)}
          </span>
        )}
      </div>

      {/* Responsive Recharts Dual Line + Area Chart */}
      <div className="h-[210px] xl:h-[235px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="mydasIncomeFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--inflow)" stopOpacity={0.34} />
                <stop offset="95%" stopColor="var(--inflow)" stopOpacity={0.02} />
              </linearGradient>
              <linearGradient id="mydasExpenseFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--outflow)" stopOpacity={0.28} />
                <stop offset="95%" stopColor="var(--outflow)" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="var(--border)"
              strokeDasharray="3 4"
              vertical={false}
              strokeOpacity={0.75}
            />

            <XAxis
              dataKey="label"
              axisLine={false}
              tickLine={false}
              tickMargin={8}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
            />

            <YAxis
              axisLine={false}
              tickLine={false}
              tickCount={4}
              tickFormatter={(v: number) =>
                v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v))
              }
              tick={{ fill: 'var(--muted-foreground)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            />

            <Tooltip
              content={<CashflowTooltip currency={currency} />}
              cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1, strokeDasharray: '4 4' }}
            />

            {avgIncome > 0 && (
              <ReferenceLine
                y={avgIncome}
                stroke="var(--accent)"
                strokeDasharray="4 4"
                strokeOpacity={0.7}
              />
            )}

            <Area
              type="monotone"
              dataKey="income"
              stroke="var(--inflow)"
              strokeWidth={2.5}
              fill="url(#mydasIncomeFill)"
              dot={{ r: 3.5, fill: 'var(--card)', stroke: 'var(--inflow)', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: 'var(--inflow)', stroke: 'var(--card)', strokeWidth: 2.5 }}
              animationDuration={550}
              animationEasing="ease-out"
            />

            <Area
              type="monotone"
              dataKey="expenses"
              stroke="var(--outflow)"
              strokeWidth={2.5}
              fill="url(#mydasExpenseFill)"
              dot={{ r: 3.5, fill: 'var(--card)', stroke: 'var(--outflow)', strokeWidth: 2 }}
              activeDot={{ r: 6, fill: 'var(--outflow)', stroke: 'var(--card)', strokeWidth: 2.5 }}
              animationDuration={650}
              animationEasing="ease-out"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

const DONUT_COLORS = [
  'var(--accent)',
  'var(--inflow)',
  'var(--caution)',
  'var(--outflow)',
  '#64748B',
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
