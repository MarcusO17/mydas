import React from 'react';
import type { CategoryBreakdownRow, MonthlyCashflowRow, SpendingTrendRow } from '@mydas/sdk';

interface CashflowChartProps {
  rows: MonthlyCashflowRow[];
  currency: string;
}

export const CashflowChart: React.FC<CashflowChartProps> = ({ rows, currency }) => {
  if (rows.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '32px 12px' }}>
        <p style={{ margin: 0 }}>No cash-flow data for {currency} yet.</p>
      </div>
    );
  }

  const recent = rows.slice(-6);
  const maxVal = Math.max(
    1,
    ...recent.flatMap((r) => [Math.abs(Number(r.income)), Math.abs(Number(r.expenses))]),
  );

  const width = 520;
  const height = 210;
  const padLeft = 52;
  const padBottom = 30;
  const padTop = 14;
  const plotW = width - padLeft - 14;
  const plotH = height - padTop - padBottom;
  const groupW = plotW / recent.length;
  const barW = Math.min(24, Math.max(10, groupW * 0.28));

  const gridTicks = [0, 0.5, 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height: 'auto', display: 'block' }}
      role="img"
      aria-label="Monthly Cash Flow"
    >
      {gridTicks.map((t) => {
        const y = padTop + plotH * (1 - t);
        const val = Math.round(maxVal * t);
        return (
          <g key={t}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - 10}
              y2={y}
              stroke="#E6E3DC"
              strokeWidth="1"
            />
            <text
              x={padLeft - 8}
              y={y + 3.5}
              textAnchor="end"
              fill="#8A857B"
              fontSize="10"
              fontFamily="Commit Mono, ui-monospace, monospace"
            >
              {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
            </text>
          </g>
        );
      })}

      {recent.map((r, i) => {
        const cx = padLeft + i * groupW + groupW / 2;
        const incH = (Math.abs(Number(r.income)) / maxVal) * plotH;
        const expH = (Math.abs(Number(r.expenses)) / maxVal) * plotH;

        return (
          <g key={r.period}>
            <rect
              x={cx - barW - 2}
              y={padTop + plotH - incH}
              width={barW}
              height={Math.max(incH, 1)}
              fill="#1F5F4B"
              rx="1"
            >
              <title>{`${r.period} Income: ${r.income} ${currency}`}</title>
            </rect>
            <rect
              x={cx + 2}
              y={padTop + plotH - expH}
              width={barW}
              height={Math.max(expH, 1)}
              fill="#8C2D2D"
              rx="1"
            >
              <title>{`${r.period} Expenses: ${r.expenses} ${currency}`}</title>
            </rect>
            <text
              x={cx}
              y={height - 10}
              textAnchor="middle"
              fill="#5C5952"
              fontSize="10"
              fontFamily="Commit Mono, ui-monospace, monospace"
            >
              {r.period.slice(2)}
            </text>
          </g>
        );
      })}
    </svg>
  );
};

interface CategoryBarsProps {
  rows: CategoryBreakdownRow[];
  currency: string;
}

export const CategoryBars: React.FC<CategoryBarsProps> = ({ rows, currency }) => {
  if (rows.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '32px 12px' }}>
        <p style={{ margin: 0 }}>No categorized expenses in this period.</p>
      </div>
    );
  }

  const top = rows.slice(0, 6);
  const maxVal = Math.max(1, ...top.map((r) => Number(r.amount)));

  return (
    <div className="category-list">
      {top.map((r) => {
        const pct = Math.min(100, (Number(r.amount) / maxVal) * 100);
        return (
          <div key={`${r.category}-${r.currency}`}>
            <div className="category-row-head">
              <span>{r.category}</span>
              <span>
                {r.amount} {currency}{' '}
                <span style={{ color: '#8A857B' }}>({r.sharePercent}%)</span>
              </span>
            </div>
            <div className="bar-track">
              <div
                className="bar-fill over"
                style={{ width: `${Math.max(pct, 2)}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
};

interface TrendLineChartProps {
  rows: SpendingTrendRow[];
  currency: string;
}

export const TrendLineChart: React.FC<TrendLineChartProps> = ({ rows, currency }) => {
  if (rows.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '24px 12px' }}>
        <p style={{ margin: 0 }}>No daily spending recorded for this period.</p>
      </div>
    );
  }

  const width = 920;
  const height = 170;
  const padLeft = 56;
  const padRight = 20;
  const padTop = 14;
  const padBottom = 28;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxVal = Math.max(1, ...rows.map((r) => Number(r.cumulativeSpend)));
  const points = rows.map((r, i) => {
    const x =
      rows.length === 1
        ? padLeft + plotW / 2
        : padLeft + (i / (rows.length - 1)) * plotW;
    const y = padTop + plotH - (Number(r.cumulativeSpend) / maxVal) * plotH;
    return { x, y, row: r };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      style={{ width: '100%', height: 'auto', display: 'block' }}
      role="img"
      aria-label="Cumulative Spending Trend"
    >
      {[0, 0.5, 1].map((t) => {
        const y = padTop + plotH * (1 - t);
        const val = Math.round(maxVal * t);
        return (
          <g key={t}>
            <line
              x1={padLeft}
              y1={y}
              x2={width - padRight}
              y2={y}
              stroke="#E6E3DC"
              strokeWidth="1"
            />
            <text
              x={padLeft - 8}
              y={y + 3.5}
              textAnchor="end"
              fill="#8A857B"
              fontSize="10"
              fontFamily="Commit Mono, ui-monospace, monospace"
            >
              {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : val}
            </text>
          </g>
        );
      })}

      <path d={areaPath} fill="#8C2D2D" fillOpacity="0.08" />
      <path d={linePath} fill="none" stroke="#8C2D2D" strokeWidth="1.75" />

      {points.map((p) => (
        <circle key={p.row.effectiveDate} cx={p.x} cy={p.y} r="3" fill="#8C2D2D">
          <title>
            {`${p.row.effectiveDate}: Daily ${p.row.dailySpend} ${currency} · Cumulative ${p.row.cumulativeSpend} ${currency}`}
          </title>
        </circle>
      ))}

      {points.length > 0 && (
        <>
          <text
            x={points[0].x}
            y={height - 8}
            textAnchor="start"
            fill="#5C5952"
            fontSize="10"
            fontFamily="Commit Mono, ui-monospace, monospace"
          >
            {points[0].row.effectiveDate}
          </text>
          {points.length > 1 && (
            <text
              x={points[points.length - 1].x}
              y={height - 8}
              textAnchor="end"
              fill="#5C5952"
              fontSize="10"
              fontFamily="Commit Mono, ui-monospace, monospace"
            >
              {points[points.length - 1].row.effectiveDate}
            </text>
          )}
        </>
      )}
    </svg>
  );
};
