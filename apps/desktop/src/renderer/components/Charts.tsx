import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { CategoryBreakdownRow, MonthlyCashflowRow } from '@mydas/sdk';
import { cn, formatCategoryLabel } from '@/lib/utils';

export interface CategorySeriesData {
  category: string;
  label: string;
  color: string;
  points: Array<{ period: string; amount: number }>;
}

interface CashflowChartProps {
  rows: MonthlyCashflowRow[];
  currency: string;
  maxBars?: number;
  categorySeries?: CategorySeriesData | null;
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

const CashflowTooltip: React.FC<CustomTooltipProps & { categorySeries?: CategorySeriesData | null }> = ({
  active,
  payload,
  currency,
  categorySeries,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const d = payload[0].payload;

  if (categorySeries) {
    return (
      <div className="rounded-[10px] border border-border-strong bg-popover/95 px-3 py-2 shadow-xl backdrop-blur-sm">
        <div className="font-mono text-[10.5px] font-semibold text-foreground">
          {d.period} · {currency}
        </div>
        <div className="mt-1 flex items-center justify-between gap-4 font-mono text-[11px] tabular-nums">
          <span className="inline-flex items-center gap-1.5 font-sans text-muted-foreground">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: categorySeries.color }}
            />
            {categorySeries.label}
          </span>
          <span className="font-medium text-foreground">{d.expenses.toFixed(2)}</span>
        </div>
      </div>
    );
  }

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
            <span className="h-2 w-2 rounded-full bg-accent" />
            Expenses
          </span>
          <span className="font-medium text-foreground">-{d.expenses.toFixed(2)}</span>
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
  categorySeries = null,
}) => {
  if (!categorySeries && rows.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-muted-foreground">
        No cash-flow data for {currency} yet.
      </div>
    );
  }

  const data: ChartDatum[] = categorySeries
    ? categorySeries.points.slice(-maxBars).map((p) => ({
        period: p.period,
        label: p.period.slice(2),
        income: 0,
        expenses: p.amount,
        net: -p.amount,
      }))
    : rows.slice(-maxBars).map((r) => {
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

  const avgVal =
    categorySeries
      ? data.reduce((acc, r) => acc + r.expenses, 0) / Math.max(1, data.length)
      : data.reduce((acc, r) => acc + r.income, 0) / Math.max(1, data.length);

  return (
    <div className="flex flex-col gap-2">
      {/* Compact Legend */}
      <div className="flex items-center justify-end gap-4 text-[11px] text-muted-foreground">
        {categorySeries ? (
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: categorySeries.color }}
            />
            {categorySeries.label}
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-inflow" />
              Income
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-accent" />
              Expenses
            </span>
          </>
        )}
        {avgVal > 0 && (
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] tabular-nums">
            <span className="h-0 w-3 border-t border-dashed border-muted-foreground/70" />
            avg {avgVal >= 1000 ? `${(avgVal / 1000).toFixed(1)}k` : Math.round(avgVal)}
          </span>
        )}
      </div>

      {/* Simple Area Chart (Recharts) */}
      <div className="h-[214px] xl:h-[240px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
            <defs>
              <linearGradient id="mydasSimpleIncomeFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--inflow)" stopOpacity={0.55} />
                <stop offset="92%" stopColor="var(--inflow)" stopOpacity={0.04} />
              </linearGradient>
              <linearGradient id="mydasSimpleExpenseFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.52} />
                <stop offset="92%" stopColor="var(--accent)" stopOpacity={0.05} />
              </linearGradient>
              {categorySeries && (
                <linearGradient id="mydasSimpleCatFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={categorySeries.color} stopOpacity={0.58} />
                  <stop offset="95%" stopColor={categorySeries.color} stopOpacity={0.04} />
                </linearGradient>
              )}
            </defs>

            <CartesianGrid
              stroke="var(--border)"
              strokeDasharray="3 4"
              strokeOpacity={0.65}
            />

            <XAxis
              dataKey="label"
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={{ stroke: 'var(--border)' }}
              tickMargin={6}
              tick={{ fill: 'var(--muted-foreground)', fontSize: 10.5, fontFamily: 'var(--font-mono)' }}
            />

            <YAxis
              axisLine={{ stroke: 'var(--border)' }}
              tickLine={{ stroke: 'var(--border)' }}
              tickCount={5}
              tickFormatter={(v: number) =>
                v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(Math.round(v))
              }
              tick={{ fill: 'var(--muted-foreground)', fontSize: 10, fontFamily: 'var(--font-mono)' }}
            />

            <Tooltip
              content={<CashflowTooltip currency={currency} categorySeries={categorySeries} />}
              cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1, strokeDasharray: '3 3' }}
            />

            {!categorySeries && avgVal > 0 && (
              <ReferenceLine
                y={avgVal}
                stroke="var(--muted-foreground)"
                strokeDasharray="4 4"
                strokeOpacity={0.55}
              />
            )}

            {categorySeries ? (
              <Area
                type="monotone"
                dataKey="expenses"
                stroke={categorySeries.color}
                strokeWidth={2}
                fill="url(#mydasSimpleCatFill)"
                dot={false}
                activeDot={{
                  r: 5,
                  fill: categorySeries.color,
                  stroke: 'var(--card)',
                  strokeWidth: 2,
                }}
                animationDuration={320}
                animationEasing="ease-out"
              />
            ) : (
              <>
                <Area
                  type="monotone"
                  dataKey="income"
                  stroke="var(--inflow)"
                  strokeWidth={2}
                  fill="url(#mydasSimpleIncomeFill)"
                  dot={false}
                  activeDot={{
                    r: 5,
                    fill: 'var(--inflow)',
                    stroke: 'var(--card)',
                    strokeWidth: 2,
                  }}
                  animationDuration={420}
                  animationEasing="ease-out"
                />

                <Area
                  type="monotone"
                  dataKey="expenses"
                  stroke="var(--accent)"
                  strokeWidth={2}
                  fill="url(#mydasSimpleExpenseFill)"
                  dot={false}
                  activeDot={{
                    r: 5,
                    fill: 'var(--accent)',
                    stroke: 'var(--card)',
                    strokeWidth: 2,
                  }}
                  animationDuration={480}
                  animationEasing="ease-out"
                />
              </>
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export const DONUT_COLORS = [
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
  selectedCategory?: string | null;
  onSelectCategory?: (category: string | null) => void;
  onHoverCategory?: (category: string | null) => void;
}

export const SpendingDonutChart: React.FC<SpendingDonutProps> = ({
  rows,
  totalSpent,
  currency: _currency,
  selectedCategory = null,
  onSelectCategory,
  onHoverCategory,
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
  const segments = top.map((r, i) => ({
    row: r,
    name: formatCategoryLabel(r.category),
    value: Math.max(0, Number(r.amount)),
    color: DONUT_COLORS[i % DONUT_COLORS.length],
  }));

  const activeSeg = hoveredIndex !== null ? segments[hoveredIndex] : null;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative h-40 w-40 shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={segments}
              dataKey="value"
              nameKey="name"
              cx="50%"
              cy="50%"
              innerRadius={50}
              outerRadius={68}
              paddingAngle={top.length > 1 ? 3 : 0}
              cornerRadius={6}
              stroke="none"
              isAnimationActive
              animationDuration={450}
              onMouseEnter={(_, idx) => {
                setHoveredIndex(idx);
                onHoverCategory?.(segments[idx].row.category);
              }}
              onMouseLeave={() => {
                setHoveredIndex(null);
                onHoverCategory?.(null);
              }}
              onClick={(_, idx) => {
                const cat = segments[idx].row.category;
                onSelectCategory?.(selectedCategory === cat ? null : cat);
              }}
            >
              {segments.map((seg, idx) => {
                const isSelected = selectedCategory === seg.row.category;
                const isDimmed =
                  hoveredIndex !== null
                    ? hoveredIndex !== idx
                    : selectedCategory !== null && !isSelected;
                return (
                  <Cell
                    key={seg.row.category}
                    fill={seg.color}
                    fillOpacity={isDimmed ? 0.3 : 1}
                    className="cursor-pointer outline-none transition-opacity duration-200"
                  />
                );
              })}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div
          key={activeSeg ? activeSeg.row.category : 'total'}
          className="motion-value pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center"
        >
          <span className="max-w-[92px] truncate text-[10.5px] text-muted-foreground">
            {activeSeg ? activeSeg.name : 'Spent'}
          </span>
          <span className="kpi-value text-base">
            {activeSeg ? activeSeg.row.amount : totalSpent}
          </span>
        </div>
      </div>

      {/* Clean tabular legend: Dot | Category | Amount | % */}
      <div className="w-full min-w-0 space-y-1">
        {segments.map((seg, idx) => {
          const isSelected = selectedCategory === seg.row.category;
          const isActive = hoveredIndex === idx || (hoveredIndex === null && isSelected);
          const isDimmed =
            hoveredIndex !== null
              ? hoveredIndex !== idx
              : selectedCategory !== null && !isSelected;
          return (
            <div
              key={seg.row.category}
              onMouseEnter={() => {
                setHoveredIndex(idx);
                onHoverCategory?.(seg.row.category);
              }}
              onMouseLeave={() => {
                setHoveredIndex(null);
                onHoverCategory?.(null);
              }}
              onClick={() => {
                onSelectCategory?.(isSelected ? null : seg.row.category);
              }}
              className={cn(
                '-mx-2 grid cursor-pointer grid-cols-[auto_1fr_auto_auto] items-center gap-2.5 rounded-lg px-2 py-1.5 text-xs transition-all duration-[180ms] ease-[var(--ease-editorial)]',
                isActive && 'translate-x-1 bg-card-elevated',
                isSelected && 'ring-1 ring-border-strong',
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
