import React, { useMemo } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { LedgerEntryRow } from '@mydas/sdk';
import { formatCategoryLabel } from '@/lib/utils';

interface AccountNetworkChartProps {
  entries: LedgerEntryRow[];
  currency: string;
  periodFilter?: string;
  /** When true, only plot transfers between accounts, wallets, cards, and funds. */
  accountsOnly?: boolean;
}

interface AccountNodeData extends Record<string, unknown> {
  label: string;
  role: string;
  volume: string;
  color: string;
  currency: string;
}

function nodeMeta(acc: string): { role: string; color: string } {
  const lower = acc.toLowerCase();
  if (lower.startsWith('income:')) return { role: 'Income', color: '#10B981' };
  if (lower.startsWith('savings:') || lower.startsWith('funds:')) {
    return { role: 'Fund', color: '#2563EB' };
  }
  if (lower.startsWith('expenses:')) return { role: 'Expense', color: '#EF4444' };
  if (lower.startsWith('liabilities:')) return { role: 'Card', color: '#D97706' };
  return { role: 'Account', color: '#5F1EEC' };
}

function fmtCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 1 : 2)}k`;
  return n.toFixed(0);
}

const AccountNodeCard: React.FC<NodeProps<Node<AccountNodeData>>> = ({ data }) => (
  <div className="min-w-[132px] rounded-xl border border-border bg-card px-3 py-2 shadow-sm transition-shadow hover:shadow-md">
    <Handle
      type="target"
      position={Position.Left}
      className="!h-2 !w-2 !border-0 !bg-accent/70"
    />
    <div className="flex items-center gap-2">
      <span
        className="h-2.5 w-2.5 shrink-0 rounded-full"
        style={{ backgroundColor: data.color }}
      />
      <div className="min-w-0">
        <div className="truncate text-[11.5px] font-semibold leading-tight text-foreground">
          {data.label}
        </div>
        <div className="font-mono text-[10px] text-muted-foreground">
          {data.volume} {data.currency}
        </div>
      </div>
    </div>
    <Handle
      type="source"
      position={Position.Right}
      className="!h-2 !w-2 !border-0 !bg-accent/70"
    />
  </div>
);

const nodeTypes = { account: AccountNodeCard };

export const AccountNetworkChart: React.FC<AccountNetworkChartProps> = ({
  entries,
  currency,
  periodFilter,
  accountsOnly = false,
}) => {
  const { nodes, edges } = useMemo(() => {
    const nodeVolumes = new Map<string, number>();
    const edgeTotals = new Map<
      string,
      { source: string; target: string; amount: number; count: number }
    >();

    for (const e of entries) {
      if (e.isVoided) continue;
      if (periodFilter && !(e.effectiveDate || e.date || '').startsWith(periodFilter)) continue;

      const relevant = e.postings.filter((p) => {
        if (p.currency.toUpperCase() !== currency.toUpperCase() || Number(p.amount) === 0) {
          return false;
        }
        if (accountsOnly) {
          const lower = p.account.toLowerCase();
          return (
            lower.startsWith('assets:') ||
            lower.startsWith('liabilities:') ||
            lower.startsWith('funds:') ||
            lower.startsWith('savings:')
          );
        }
        return true;
      });
      if (relevant.length < 2) continue;

      const sources = relevant.filter((p) => Number(p.amount) < 0);
      const targets = relevant.filter((p) => Number(p.amount) > 0);

      for (const s of sources) {
        const sAcc = s.account.toLowerCase();
        const sAbs = Math.abs(Number(s.amount));
        nodeVolumes.set(sAcc, (nodeVolumes.get(sAcc) ?? 0) + sAbs);

        for (const t of targets) {
          const tAcc = t.account.toLowerCase();
          if (sAcc === tAcc) continue;
          const tAbs = Math.abs(Number(t.amount));
          const flow = Math.min(sAbs, tAbs);
          if (flow <= 0) continue;
          nodeVolumes.set(tAcc, (nodeVolumes.get(tAcc) ?? 0) + flow);

          const key = `${sAcc}->${tAcc}`;
          const prev = edgeTotals.get(key) ?? { source: sAcc, target: tAcc, amount: 0, count: 0 };
          prev.amount += flow;
          prev.count += 1;
          edgeTotals.set(key, prev);
        }
      }
    }

    if (edgeTotals.size === 0) {
      return { nodes: [] as Node<AccountNodeData>[], edges: [] as Edge[] };
    }

    const topEdges = Array.from(edgeTotals.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 14);

    const activeIds = Array.from(
      new Set(topEdges.flatMap((e) => [e.source, e.target])),
    );

    // Arrange cleanly in columns by role (Accounts -> Funds/Cards -> Expenses)
    const leftCol = activeIds.filter(
      (id) => id.startsWith('income:') || id.startsWith('assets:'),
    );
    const rightCol = activeIds.filter((id) => !leftCol.includes(id));

    const maxEdge = Math.max(...topEdges.map((e) => e.amount), 1);

    const buildNodes = (ids: string[], x: number): Node<AccountNodeData>[] =>
      ids.map((id, idx) => {
        const meta = nodeMeta(id);
        const vol = nodeVolumes.get(id) ?? 0;
        return {
          id,
          type: 'account',
          position: { x, y: idx * 82 + 24 },
          data: {
            label: formatCategoryLabel(id),
            role: meta.role,
            volume: fmtCompact(vol),
            color: meta.color,
            currency,
          },
        };
      });

    const rfNodes: Node<AccountNodeData>[] = [
      ...buildNodes(leftCol, 28),
      ...buildNodes(rightCol, 340),
    ];

    const rfEdges: Edge[] = topEdges.map((edge) => {
      const strokeW = 1.5 + (edge.amount / maxEdge) * 3.5;
      return {
        id: `${edge.source}->${edge.target}`,
        source: edge.source,
        target: edge.target,
        animated: true,
        label: fmtCompact(edge.amount),
        labelStyle: {
          fontSize: 10,
          fontWeight: 600,
          fill: 'var(--foreground)',
        },
        labelBgStyle: {
          fill: 'var(--card)',
          fillOpacity: 0.9,
        },
        labelBgPadding: [5, 2],
        labelBgBorderRadius: 99,
        style: {
          stroke: '#5F1EEC',
          strokeWidth: strokeW,
          opacity: 0.85,
        },
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: '#5F1EEC',
          width: 14,
          height: 14,
        },
      };
    });

    return { nodes: rfNodes, edges: rfEdges };
  }, [entries, currency, periodFilter, accountsOnly]);

  if (edges.length === 0) {
    return (
      <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted-foreground">
        No account-to-account transfers yet for this time frame.
      </div>
    );
  }

  return (
    <div className="relative h-[300px] w-full overflow-hidden rounded-xl border border-border/70 bg-card-elevated/35">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        proOptions={{ hideAttribution: true }}
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
        zoomOnScroll
        panOnDrag
      >
        <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--border)" />
        <Controls showInteractive={false} className="!border-border !bg-card !shadow-xs" />
      </ReactFlow>
      <div className="pointer-events-none absolute bottom-2 right-2.5 flex flex-wrap items-center gap-2 rounded-full bg-card/90 px-2.5 py-1 text-[10px] text-muted-foreground backdrop-blur-sm">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#5F1EEC]" /> Accounts
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#2563EB]" /> Funds
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-[#D97706]" /> Cards
        </span>
      </div>
    </div>
  );
};
