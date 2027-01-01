import React, { useEffect, useMemo, useState } from 'react';
import { classifyExpenseGroup } from '@mydas/module-planning';
import type { AnnualBudgetPlanResult, LedgerEntryRow } from '@mydas/sdk';
import { formatCategoryLabel } from '@/lib/utils';

export interface MoneySankeyChartProps {
  entries: LedgerEntryRow[];
  currency: string;
  /** Optional YYYY-MM prefix to filter entries to a specific month. */
  periodFilter?: string;
  /** Include synthetic balancing node (Existing Balance or Kept / Unspent). */
  includeRollover?: boolean;
  /** Roll right-side expenses into custom budget groups instead of individual categories. */
  groupMode?: 'categories' | 'groups';
  /** Optional budget plan supplying custom group labels and colors. */
  budgetPlan?: AnnualBudgetPlanResult | null;
}

interface SankeyNode {
  id: string;
  label: string;
  value: number;
  color: string;
  col: 0 | 1 | 2;
  x: number;
  y: number;
  w: number;
  h: number;
  isBalancing?: boolean;
}

interface SankeyLink {
  id: string;
  source: SankeyNode;
  target: SankeyNode;
  value: number;
  sy0: number;
  sy1: number;
  ty0: number;
  ty1: number;
}

const INCOME_PALETTE_DARK = ['#10B981', '#059669', '#34D399', '#14B8A6'];
// Crisp, high-chroma jewel tones for white marble so ribbons pop cleanly
const INCOME_PALETTE_LIGHT = ['#16A34A', '#059669', '#0D9488', '#22C55E'];

const EXPENSE_PALETTE_DARK = [
  '#5F1EEC', // Brand violet
  '#EF4444', // Coral red
  '#D97706', // Warm amber
  '#0D9488', // Teal
  '#E11D48', // Rose
  '#4F46E5', // Indigo
];

const EXPENSE_PALETTE_LIGHT = [
  '#5F1EEC', // Electric violet
  '#E11D48', // Vibrant rose-red
  '#EA580C', // Warm tangerine
  '#0284C7', // Clear sky blue
  '#0D9488', // Vivid teal
  '#9333EA', // Rich purple
];

function fmtMoney(n: number): string {
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 1 : 2)}k`;
  return n.toFixed(n < 10 ? 2 : 0);
}

/** Estimate pixel width for sans-serif 11px label so nothing ever truncates or clips. */
function estimateTextWidth(text: string): number {
  return Math.ceil(text.length * 6.5) + 18;
}

export const MoneySankeyChart: React.FC<MoneySankeyChartProps> = ({
  entries,
  currency,
  periodFilter,
  includeRollover = false,
  groupMode = 'categories',
  budgetPlan = null,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [isDark, setIsDark] = useState<boolean>(() =>
    typeof document !== 'undefined'
      ? document.documentElement.classList.contains('dark')
      : true,
  );

  useEffect(() => {
    const el = document.documentElement;
    const sync = () => setIsDark(el.classList.contains('dark'));
    const obs = new MutationObserver(sync);
    obs.observe(el, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const INCOME_PALETTE = isDark ? INCOME_PALETTE_DARK : INCOME_PALETTE_LIGHT;
  const EXPENSE_PALETTE = isDark ? EXPENSE_PALETTE_DARK : EXPENSE_PALETTE_LIGHT;
  const savingsColor = isDark ? '#2563EB' : '#2563EB';
  const unallocatedColor = isDark ? '#10B981' : '#16A34A';
  const rolloverColor = isDark ? '#64748B' : '#64748B';
  const restLinkOpacity = isDark ? 0.3 : 0.62;
  const activeLinkOpacity = isDark ? 0.76 : 0.92;
  const dimmedLinkOpacity = isDark ? 0.08 : 0.14;

  const layout = useMemo(() => {
    const incomeMap = new Map<string, number>();
    const expenseMap = new Map<string, number>();
    let savingsTotal = 0;

    for (const e of entries) {
      if (e.isVoided) continue;
      if (periodFilter && !(e.effectiveDate || e.date || '').startsWith(periodFilter)) continue;

      for (const p of e.postings) {
        if (p.currency.toUpperCase() !== currency.toUpperCase()) continue;
        const acc = p.account.toLowerCase();
        const amt = Number(p.amount);
        if (!Number.isFinite(amt) || amt === 0) continue;

        if (acc.startsWith('income:')) {
          incomeMap.set(acc, (incomeMap.get(acc) ?? 0) + Math.abs(amt));
        } else if (acc.startsWith('expenses:')) {
          expenseMap.set(acc, (expenseMap.get(acc) ?? 0) + Math.abs(amt));
        } else if (acc.startsWith('savings:') || acc.startsWith('funds:')) {
          savingsTotal += amt;
        }
      }
    }

    const totalIn = Array.from(incomeMap.values()).reduce((a, b) => a + b, 0);
    const totalExp = Array.from(expenseMap.values()).reduce((a, b) => a + b, 0);
    const cleanSavings = Math.max(0, savingsTotal);
    const totalOut = totalExp + cleanSavings;

    if (totalIn <= 0 && totalOut <= 0) return null;

    // Build Left Column (Income Sources)
    const sortedInc = Array.from(incomeMap.entries()).sort((a, b) => b[1] - a[1]);
    const leftItems: Array<{
      id: string;
      label: string;
      value: number;
      color: string;
      isBalancing?: boolean;
    }> = [];
    sortedInc.slice(0, 5).forEach(([acc, val], i) => {
      leftItems.push({
        id: acc,
        label: formatCategoryLabel(acc),
        value: val,
        color: INCOME_PALETTE[i % INCOME_PALETTE.length],
      });
    });
    if (sortedInc.length > 5) {
      const rest = sortedInc.slice(5).reduce((a, [, v]) => a + v, 0);
      if (rest > 0) {
        leftItems.push({
          id: 'income:other',
          label: 'Other Income',
          value: rest,
          color: '#64748B',
        });
      }
    }

    // Build Right Column (Expenses + Savings)
    const rightItems: Array<{
      id: string;
      label: string;
      value: number;
      color: string;
      isBalancing?: boolean;
    }> = [];

    if (groupMode === 'groups') {
      const groups = budgetPlan?.groupConfig.expenseGroups ?? [
        { id: 'fixed', label: 'Fixed Commitments' },
        { id: 'variable', label: 'Variable Lifestyle' },
      ];
      const validIds = new Set(groups.map((g) => g.id));
      const catGroupMap = new Map<string, string>();
      for (const r of budgetPlan?.rows ?? []) {
        if (r.groupId && validIds.has(r.groupId)) {
          catGroupMap.set(r.category.toLowerCase(), r.groupId);
        }
      }
      const groupTotals = new Map<string, number>();
      for (const [acc, val] of expenseMap.entries()) {
        let gid = catGroupMap.get(acc);
        if (!gid) {
          const fallback = classifyExpenseGroup(acc);
          gid = validIds.has(fallback) ? fallback : groups[0].id;
        }
        groupTotals.set(gid, (groupTotals.get(gid) ?? 0) + val);
      }
      groups.forEach((g, idx) => {
        const val = groupTotals.get(g.id) ?? 0;
        if (val <= 0) return;
        rightItems.push({
          id: `group:${g.id}`,
          label: g.label,
          value: val,
          color: g.color || EXPENSE_PALETTE[idx % EXPENSE_PALETTE.length],
        });
      });
    } else {
      const sortedExp = Array.from(expenseMap.entries()).sort((a, b) => b[1] - a[1]);
      sortedExp.slice(0, 5).forEach(([acc, val], i) => {
        rightItems.push({
          id: acc,
          label: formatCategoryLabel(acc),
          value: val,
          color: EXPENSE_PALETTE[i % EXPENSE_PALETTE.length],
        });
      });
      if (sortedExp.length > 5) {
        const rest = sortedExp.slice(5).reduce((a, [, v]) => a + v, 0);
        if (rest > 0) {
          rightItems.push({
            id: 'expenses:other-all',
            label: 'Other Expenses',
            value: rest,
            color: '#64748B',
          });
        }
      }
    }
    if (cleanSavings > 0) {
      rightItems.push({
        id: 'savings:total',
        label: 'Savings & Funds',
        value: cleanSavings,
        color: savingsColor,
      });
    }

    // Data-balancing: equalize left and right sides using cumulative unspent balance from prior months
    const diff = totalOut - totalIn;
    if (includeRollover) {
      if (diff > 0.01 && periodFilter && /^\d{4}-\d{2}$/.test(periodFilter)) {
        let prevIn = 0;
        let prevExp = 0;
        let prevSavings = 0;
        for (const e of entries) {
          if (e.isVoided) continue;
          const entryYm = (e.effectiveDate || e.date || '').slice(0, 7);
          if (!/^\d{4}-\d{2}$/.test(entryYm) || entryYm >= periodFilter) continue;
          for (const p of e.postings) {
            if (p.currency.toUpperCase() !== currency.toUpperCase()) continue;
            const acc = p.account.toLowerCase();
            const amt = Number(p.amount);
            if (!Number.isFinite(amt) || amt === 0) continue;
            if (acc.startsWith('income:')) prevIn += Math.abs(amt);
            else if (acc.startsWith('expenses:')) prevExp += Math.abs(amt);
            else if (acc.startsWith('savings:') || acc.startsWith('funds:')) prevSavings += amt;
          }
        }
        const prevUnspent = Math.max(0, prevIn - (prevExp + Math.max(0, prevSavings)));
        const rolloverAmt = Math.min(diff, prevUnspent);
        if (rolloverAmt > 0.01) {
          leftItems.push({
            id: 'balance:rollover',
            label: 'Existing Balance',
            value: rolloverAmt,
            color: rolloverColor,
            isBalancing: true,
          });
        }
      } else if (diff < -0.01) {
        rightItems.push({
          id: 'balance:unallocated',
          label: 'Kept / Unspent',
          value: Math.abs(diff),
          color: unallocatedColor,
          isBalancing: true,
        });
      }
    }

    const leftTotal = leftItems.reduce((a, i) => a + i.value, 0);
    const rightTotal = rightItems.reduce((a, i) => a + i.value, 0);
    const poolValue = Math.max(leftTotal, rightTotal, 1);

    // Dynamic padding so full label text NEVER truncates
    const maxLeftW = Math.min(
      210,
      Math.max(132, ...leftItems.map((i) => estimateTextWidth(i.label))),
    );
    const maxRightW = Math.min(
      230,
      Math.max(150, ...rightItems.map((i) => estimateTextWidth(i.label))),
    );

    const W = 820;
    const nodeW = 12;
    const hubW = 14;
    const xLeft = maxLeftW;
    const xRight = W - maxRightW - nodeW;
    const xHub = Math.round((xLeft + nodeW + xRight) / 2 - hubW / 2);

    const rowCount = Math.max(leftItems.length, rightItems.length, 1);
    const gap = 10;
    const minNodeH = 26; // ensures 2-line label + tiny categories remain legible
    const padTop = 32;
    const padBottom = 14;
    const availH = Math.max(240, rowCount * (minNodeH + gap));
    const H = padTop + availH + padBottom;

    // Helper: lay out nodes proportionally with a clean minimum visual height
    const stackColumn = (
      items: typeof leftItems,
      x: number,
      col: 0 | 2,
    ): SankeyNode[] => {
      if (items.length === 0) return [];
      const totalGap = (items.length - 1) * gap;
      const sum = items.reduce((a, i) => a + i.value, 0) || 1;
      const usableH = Math.max(1, availH - totalGap);
      const rawHeights = items.map((i) => Math.max(minNodeH, (i.value / sum) * usableH));
      const rawSum = rawHeights.reduce((a, b) => a + b, 0);
      const factor = rawSum > usableH ? usableH / rawSum : 1;
      const totalPlaced = rawSum * factor + totalGap;
      let cursor = padTop + Math.max(0, (availH - totalPlaced) / 2);

      return items.map((item, idx) => {
        const h = Math.max(12, rawHeights[idx] * factor);
        const node: SankeyNode = {
          id: item.id,
          label: item.label,
          value: item.value,
          color: item.color,
          col,
          x,
          y: cursor,
          w: nodeW,
          h,
          isBalancing: item.isBalancing,
        };
        cursor += h + gap;
        return node;
      });
    };

    const leftNodes = stackColumn(leftItems, xLeft, 0);
    const rightNodes = stackColumn(rightItems, xRight, 2);

    // Center Total Pool bar spans evenly across full content height
    const allPlaced = [...leftNodes, ...rightNodes];
    const minY = allPlaced.length ? Math.min(...allPlaced.map((n) => n.y)) : padTop;
    const maxY = allPlaced.length
      ? Math.max(...allPlaced.map((n) => n.y + n.h))
      : padTop + availH;
    const hubH = Math.max(64, maxY - minY);
    const hubNode: SankeyNode = {
      id: 'hub:total-pool',
      label: 'Total Pool',
      value: poolValue,
      color: '#5F1EEC',
      col: 1,
      x: xHub,
      y: minY,
      w: hubW,
      h: hubH,
    };

    // Build flush left -> hub links (always proportional to poolValue so imbalances stay visually honest)
    const links: SankeyLink[] = [];
    let hubLeftY = hubNode.y;
    for (const src of leftNodes) {
      const bandH = (src.value / poolValue) * hubNode.h;
      links.push({
        id: `${src.id}->${hubNode.id}`,
        source: src,
        target: hubNode,
        value: src.value,
        sy0: src.y,
        sy1: src.y + src.h,
        ty0: hubLeftY,
        ty1: hubLeftY + bandH,
      });
      hubLeftY += bandH;
    }

    // Build flush hub -> right links (always proportional to poolValue so imbalances stay visually honest)
    let hubRightY = hubNode.y;
    for (const dst of rightNodes) {
      const bandH = (dst.value / poolValue) * hubNode.h;
      links.push({
        id: `${hubNode.id}->${dst.id}`,
        source: hubNode,
        target: dst,
        value: dst.value,
        sy0: hubRightY,
        sy1: hubRightY + bandH,
        ty0: dst.y,
        ty1: dst.y + dst.h,
      });
      hubRightY += bandH;
    }

    return { W, H, leftNodes, hubNode, rightNodes, links, poolValue };
  }, [entries, currency, periodFilter, includeRollover, isDark, groupMode, budgetPlan]);

  if (!layout) {
    return (
      <div className="flex h-[288px] items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
        No cash flow entries for this time frame yet.
      </div>
    );
  }

  const { W, H, leftNodes, hubNode, rightNodes, links, poolValue } = layout;

  const isLinkActive = (link: SankeyLink) => {
    if (!hoveredId) return true;
    return hoveredId === link.id || hoveredId === link.source.id || hoveredId === link.target.id;
  };

  const hoveredLink = links.find((l) => l.id === hoveredId) ?? null;
  const hoveredNode =
    [...leftNodes, hubNode, ...rightNodes].find((n) => n.id === hoveredId) ?? null;

  return (
    <div className="relative flex w-full flex-col select-none">
      {/* Crisp fixed-height hover readout above SVG */}
      <div className="mb-1 flex h-6 items-center justify-center">
        {hoveredLink || hoveredNode ? (
          <div className="popover-in inline-flex items-center gap-1.5 rounded-full border border-border bg-card-elevated px-3 py-0.5 text-[11px] shadow-xs">
            {hoveredLink ? (
              <>
                <span className="font-medium text-foreground">{hoveredLink.source.label}</span>
                <span className="text-muted-foreground">→</span>
                <span className="font-medium text-foreground">{hoveredLink.target.label}</span>
                <span className="font-mono font-semibold tabular-nums text-accent">
                  {fmtMoney(hoveredLink.value)} {currency}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                  ({((hoveredLink.value / poolValue) * 100).toFixed(1)}%)
                </span>
              </>
            ) : (
              <>
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: hoveredNode!.color }}
                />
                <span className="font-medium text-foreground">{hoveredNode!.label}</span>
                <span className="font-mono font-semibold tabular-nums text-accent">
                  {fmtMoney(hoveredNode!.value)} {currency}
                </span>
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                  ({((hoveredNode!.value / poolValue) * 100).toFixed(1)}%)
                </span>
              </>
            )}
          </div>
        ) : (
          <span className="text-[10.5px] text-muted-foreground/70">
            Hover any flow or category to inspect
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto max-h-[320px]"
        preserveAspectRatio="xMidYMid meet"
        onMouseLeave={() => setHoveredId(null)}
      >
        <defs>
          {links.map((l, i) => (
            <linearGradient
              key={`grad-${i}`}
              id={`mydas-sankey-link-${i}`}
              x1="0%"
              y1="0%"
              x2="100%"
              y2="0%"
            >
              <stop offset="0%" stopColor={l.source.color} />
              <stop offset="100%" stopColor={l.target.color} />
            </linearGradient>
          ))}
        </defs>

        {/* 1. Render ALL links BEFORE nodes so ends tuck seamlessly underneath */}
        <g>
          {links.map((l, i) => {
            // Tuck 2px under both vertical node edges to eliminate hairline anti-aliasing gaps
            const x0 = l.source.x + l.source.w - 2;
            const x1 = l.target.x + 2;
            const midX = (x0 + x1) * 0.5;
            const d = [
              `M ${x0},${l.sy0}`,
              `C ${midX},${l.sy0} ${midX},${l.ty0} ${x1},${l.ty0}`,
              `L ${x1},${l.ty1}`,
              `C ${midX},${l.ty1} ${midX},${l.sy1} ${x0},${l.sy1}`,
              'Z',
            ].join(' ');
            const active = isLinkActive(l);
            return (
              <path
                key={l.id}
                d={d}
                fill={`url(#mydas-sankey-link-${i})`}
                onMouseEnter={() => setHoveredId(l.id)}
                className="cursor-pointer"
                style={{
                  opacity: hoveredId
                    ? active
                      ? activeLinkOpacity
                      : dimmedLinkOpacity
                    : restLinkOpacity,
                  transition: 'opacity 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            );
          })}
        </g>

        {/* 2. Render ALL subtle rounded-rect nodes & full untruncated labels on top */}
        <g>
          {[...leftNodes, hubNode, ...rightNodes].map((node) => {
            const isActive =
              !hoveredId ||
              hoveredId === node.id ||
              links.some(
                (l) => isLinkActive(l) && (l.source.id === node.id || l.target.id === node.id),
              );
            const pct = ((node.value / poolValue) * 100).toFixed(1);
            return (
              <g
                key={node.id}
                onMouseEnter={() => setHoveredId(node.id)}
                className="cursor-pointer"
                style={{
                  opacity: isActive ? 1 : 0.32,
                  transition: 'opacity 180ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              >
                {/* Generous invisible hit area spanning label + bar */}
                {node.col === 0 && (
                  <rect
                    x={0}
                    y={node.y - 3}
                    width={node.x + node.w + 4}
                    height={node.h + 6}
                    fill="transparent"
                  />
                )}
                {node.col === 2 && (
                  <rect
                    x={node.x - 4}
                    y={node.y - 3}
                    width={W - node.x + 4}
                    height={node.h + 6}
                    fill="transparent"
                  />
                )}

                <rect
                  x={node.x}
                  y={node.y}
                  width={node.w}
                  height={node.h}
                  rx={3}
                  ry={3}
                  fill={node.color}
                  stroke={isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)'}
                  strokeWidth={0.75}
                />

                {node.col === 0 && (
                  <>
                    <text
                      x={node.x - 10}
                      y={node.y + node.h / 2 - 2}
                      textAnchor="end"
                      className="fill-foreground text-[11px] font-medium"
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.x - 10}
                      y={node.y + node.h / 2 + 11}
                      textAnchor="end"
                      className="fill-muted-foreground font-mono text-[9.5px] tabular-nums"
                    >
                      {fmtCompact(node.value)} · {pct}%
                    </text>
                  </>
                )}

                {node.col === 1 && (
                  <text
                    x={node.x + node.w / 2}
                    y={node.y - 10}
                    textAnchor="middle"
                    className="fill-foreground font-mono text-[11px] font-semibold tabular-nums"
                  >
                    {fmtCompact(node.value)} {currency}
                  </text>
                )}

                {node.col === 2 && (
                  <>
                    <text
                      x={node.x + node.w + 10}
                      y={node.y + node.h / 2 - 2}
                      textAnchor="start"
                      className="fill-foreground text-[11px] font-medium"
                    >
                      {node.label}
                    </text>
                    <text
                      x={node.x + node.w + 10}
                      y={node.y + node.h / 2 + 11}
                      textAnchor="start"
                      className="fill-muted-foreground font-mono text-[9.5px] tabular-nums"
                    >
                      {fmtCompact(node.value)} · {pct}%
                    </text>
                  </>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};
