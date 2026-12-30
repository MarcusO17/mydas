import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileText,
  LayoutGrid,
  Pin,
  Plus,
} from 'lucide-react';
import { formatPeriodLabel, shiftPeriod } from '@mydas/module-planning';
import type { AccountDefinition, LedgerEntryRow } from '@mydas/sdk';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { mydas, peekCachedView } from '../api';

/* ============================================================================
   Swipe Pill Toggle (Cards ↔ Calendar)
   Clean segmented switch that supports both click and horizontal swipe.
   ============================================================================ */

interface SwipeViewToggleProps {
  mode: 'bento' | 'calendar';
  onChange: (next: 'bento' | 'calendar') => void;
}

export const SwipeViewToggle: React.FC<SwipeViewToggleProps> = ({ mode, onChange }) => {
  const startXRef = useRef<number | null>(null);
  const movedRef = useRef(false);
  const [dragOffset, setDragOffset] = useState(0);

  const isCalendar = mode === 'calendar';

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    startXRef.current = e.clientX;
    movedRef.current = false;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null) return;
    const dx = e.clientX - startXRef.current;
    if (Math.abs(dx) > 4) movedRef.current = true;
    const clamped = isCalendar
      ? Math.max(-102, Math.min(0, dx))
      : Math.max(0, Math.min(102, dx));
    setDragOffset(clamped);
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startXRef.current === null) return;
    const dx = dragOffset;
    const wasDrag = movedRef.current;
    startXRef.current = null;
    setDragOffset(0);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (wasDrag) {
      if (!isCalendar && dx > 30) onChange('calendar');
      else if (isCalendar && dx < -30) onChange('bento');
    } else {
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = e.clientX - rect.left;
      onChange(relX < rect.width / 2 ? 'bento' : 'calendar');
    }
  };

  const isDragging = dragOffset !== 0;

  return (
    <div
      role="tablist"
      aria-label="Overview layout"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      title="Click or swipe to fold between Cards and Calendar (press C)"
      className="relative grid h-8 w-[212px] shrink-0 grid-cols-2 select-none items-center rounded-full border border-border bg-card-elevated p-0.5 cursor-grab active:cursor-grabbing touch-none"
    >
      {/* Sliding active thumb */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-0.5 top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-full bg-card shadow-sm ring-1 ring-border-strong/70"
        style={{
          transform: `translate3d(calc(${isCalendar ? '100%' : '0%'} + ${dragOffset}px), 0, 0)`,
          transition: isDragging ? 'none' : 'transform 260ms var(--ease-editorial)',
        }}
      />

      <button
        type="button"
        role="tab"
        aria-selected={!isCalendar}
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          onChange('bento');
        }}
        className={cn(
          'relative z-10 flex h-full w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11.5px] font-medium transition-colors cursor-pointer',
          !isCalendar ? 'text-foreground' : 'text-muted-foreground hover:text-foreground/80',
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        <span>Cards</span>
      </button>

      <button
        type="button"
        role="tab"
        aria-selected={isCalendar}
        tabIndex={0}
        onClick={(e) => {
          e.stopPropagation();
          onChange('calendar');
        }}
        className={cn(
          'relative z-10 flex h-full w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11.5px] font-medium transition-colors cursor-pointer',
          isCalendar ? 'text-foreground' : 'text-muted-foreground hover:text-foreground/80',
        )}
      >
        <CalendarDays className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
        <span>Calendar</span>
      </button>
    </div>
  );
};

/* ============================================================================
   Full Monthly Calendar View
   Instant hover preview on the right + credit card due/statement alerts.
   ============================================================================ */

interface DashboardCalendarViewProps {
  period: string;
  currency: string;
  accounts: AccountDefinition[];
  refreshToken: number;
  onChangePeriod: (nextPeriod: string) => void;
  onOpenQuickEntry: () => void;
  onNavigateWallet: () => void;
}

interface DayBucket {
  date: string; // YYYY-MM-DD
  inflow: number;
  outflow: number;
  net: number;
  entries: LedgerEntryRow[];
}

interface AccountDateMarker {
  account: string;
  label: string;
  accountKind: AccountDefinition['kind'];
  kind: 'statement' | 'due';
  day: number;
  dateStr: string;
  balanceOwed: number;
  currency: string;
  daysUntil: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function buildMonthGrid(period: string): Array<{ date: string; day: number; inMonth: boolean }> {
  const year = Number(period.slice(0, 4));
  const month = Number(period.slice(5, 7)); // 1..12
  const firstDay = new Date(year, month - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7; // Mon=0..Sun=6
  const daysInMonth = new Date(year, month, 0).getDate();
  const daysInPrevMonth = new Date(year, month - 1, 0).getDate();

  const cells: Array<{ date: string; day: number; inMonth: boolean }> = [];
  const fmt = (y: number, m: number, d: number) =>
    `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  for (let i = startOffset - 1; i >= 0; i--) {
    const d = daysInPrevMonth - i;
    cells.push({ date: fmt(prevYear, prevMonth, d), day: d, inMonth: false });
  }

  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: fmt(year, month, d), day: d, inMonth: true });
  }

  const targetLen = cells.length <= 35 ? 35 : 42;
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  for (let d = 1; cells.length < targetLen; d++) {
    cells.push({ date: fmt(nextYear, nextMonth, d), day: d, inMonth: false });
  }

  return cells;
}

function formatShortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function compactMoney(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) return `${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
  return abs.toFixed(abs % 1 === 0 ? 0 : 2);
}

function diffDaysFromToday(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return 0;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetMidnight = new Date(y, m - 1, d).getTime();
  return Math.round((targetMidnight - todayMidnight) / 86_400_000);
}

export const DashboardCalendarView: React.FC<DashboardCalendarViewProps> = ({
  period,
  currency,
  accounts,
  refreshToken,
  onChangePeriod,
  onOpenQuickEntry,
  onNavigateWallet,
}) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const todayPeriod = todayIso.slice(0, 7);

  const [entries, setEntries] = useState<LedgerEntryRow[]>(
    () =>
      peekCachedView<LedgerEntryRow>('v_ledger_entries', {
        period,
        limit: 1000,
        offset: 0,
      })?.rows ?? [],
  );
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);
  const [hoveredDate, setHoveredDate] = useState<string | null>(null);
  const [slideDir, setSlideDir] = useState<'none' | 'prev' | 'next'>('none');

  const fallbackDate = period === todayPeriod ? todayIso : `${period}-01`;
  // When a date is pinned, hover does NOT override the right panel until unpinned.
  const activeDate = pinnedDate ?? hoveredDate ?? fallbackDate;

  useEffect(() => {
    if (pinnedDate && !pinnedDate.startsWith(period)) {
      setPinnedDate(null);
    }
    setHoveredDate(null);
  }, [period, pinnedDate]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const res = await mydas.queryView<LedgerEntryRow>('v_ledger_entries', {
        period,
        limit: 1000,
        offset: 0,
      });
      if (!active) return;
      setEntries(res.rows);
    };
    void load();
    return () => {
      active = false;
    };
  }, [period, refreshToken]);

  const { dayMap, maxOutflow, activeDays } = useMemo(() => {
    const map = new Map<string, DayBucket>();
    let maxOut = 0;

    for (const entry of entries) {
      if (entry.primaryCurrency && entry.primaryCurrency !== currency) continue;
      const d = entry.date;
      if (!d) continue;
      let bucket = map.get(d);
      if (!bucket) {
        bucket = { date: d, inflow: 0, outflow: 0, net: 0, entries: [] };
        map.set(d, bucket);
      }
      const amt = Math.abs(Number(entry.primaryAmount) || 0);
      if (entry.entryType === 'Income') {
        bucket.inflow += amt;
        bucket.net += amt;
      } else if (entry.entryType === 'Expenses') {
        bucket.outflow += amt;
        bucket.net -= amt;
      }
      bucket.entries.push(entry);
    }

    for (const b of map.values()) {
      if (b.outflow > maxOut) maxOut = b.outflow;
    }

    return {
      dayMap: map,
      maxOutflow: maxOut,
      activeDays: map.size,
    };
  }, [entries, currency]);

  const { accountMarkersByDay, monthAlerts } = useMemo(() => {
    const map = new Map<number, AccountDateMarker[]>();
    const alerts: AccountDateMarker[] = [];
    const year = Number(period.slice(0, 4));
    const month = Number(period.slice(5, 7));
    const daysInMonth = new Date(year, month, 0).getDate();

    const push = (rawDay: number, acc: AccountDefinition, kind: 'statement' | 'due') => {
      if (!Number.isFinite(rawDay) || rawDay < 1 || rawDay > 31) return;
      const day = Math.min(rawDay, daysInMonth);
      const dateStr = `${period}-${String(day).padStart(2, '0')}`;
      const balNum = Number(acc.currentBalance ?? 0);
      const owed = acc.kind === 'credit_card' ? Math.abs(balNum < 0 ? balNum : 0) : 0;
      const marker: AccountDateMarker = {
        account: acc.account,
        label: acc.label,
        accountKind: acc.kind,
        kind,
        day,
        dateStr,
        balanceOwed: owed,
        currency: acc.currency,
        daysUntil: diffDaysFromToday(dateStr),
      };
      const list = map.get(day) ?? [];
      list.push(marker);
      map.set(day, list);
      alerts.push(marker);
    };

    for (const acc of accounts) {
      const stmt = acc.statementDay ? Number(acc.statementDay) : NaN;
      const due = acc.dueDay ? Number(acc.dueDay) : NaN;
      if (Number.isFinite(due)) push(due, acc, 'due');
      if (Number.isFinite(stmt)) push(stmt, acc, 'statement');
    }

    alerts.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'due' ? -1 : 1;
      return a.day - b.day;
    });

    return { accountMarkersByDay: map, monthAlerts: alerts };
  }, [accounts, period]);

  const cells = useMemo(() => buildMonthGrid(period), [period]);
  const activeBucket = dayMap.get(activeDate) ?? null;
  const activeDayNum = Number(activeDate.slice(8, 10));
  const activeMarkers = activeDate.startsWith(period)
    ? accountMarkersByDay.get(activeDayNum) ?? []
    : [];

  const goMonth = (delta: number) => {
    setSlideDir(delta < 0 ? 'prev' : 'next');
    onChangePeriod(shiftPeriod(period, delta));
  };

  const togglePin = (date: string) => {
    setPinnedDate((prev) => (prev === date ? null : date));
  };

  const formatDueBadge = (marker: AccountDateMarker) => {
    if (marker.daysUntil === 0) return 'Today';
    if (marker.daysUntil > 0 && marker.daysUntil <= 31) return `In ${marker.daysUntil}d`;
    if (marker.daysUntil < 0 && marker.daysUntil >= -31) return `${Math.abs(marker.daysUntil)}d ago`;
    return `Day ${marker.day}`;
  };

  return (
    <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-12 2xl:gap-4">
      {/* Main Interactive Calendar Grid */}
      <Card float={false} className="p-4 xl:p-5 lg:col-span-8">
        {/* Calendar Toolbar */}
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1 rounded-full border border-border bg-card-elevated p-0.5">
              <button
                type="button"
                onClick={() => goMonth(-1)}
                aria-label="Previous month"
                className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[118px] px-2 text-center text-xs font-semibold tracking-tight text-foreground">
                {formatPeriodLabel(period)}
              </span>
              <button
                type="button"
                onClick={() => goMonth(1)}
                aria-label="Next month"
                className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card hover:text-foreground cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {period !== todayPeriod && (
              <button
                type="button"
                onClick={() => {
                  setSlideDir('none');
                  onChangePeriod(todayPeriod);
                  setPinnedDate(null);
                  setHoveredDate(null);
                }}
                className="rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-border-strong hover:text-foreground cursor-pointer"
              >
                Today
              </button>
            )}
          </div>

          <span className="font-mono text-[10.5px] text-muted-foreground tabular-nums">
            {activeDays} active {activeDays === 1 ? 'day' : 'days'}
          </span>
        </div>

        {/* Weekday Headers */}
        <div className="mb-1.5 grid grid-cols-7 gap-1.5">
          {WEEKDAYS.map((wd) => (
            <div
              key={wd}
              className="px-1.5 text-center font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground"
            >
              {wd}
            </div>
          ))}
        </div>

        {/* Day Grid */}
        <div
          key={period}
          onMouseLeave={() => setHoveredDate(null)}
          className={cn(
            'grid grid-cols-7 gap-1.5',
            slideDir === 'next'
              ? 'calendar-slide-next'
              : slideDir === 'prev'
                ? 'calendar-slide-prev'
                : 'motion-value',
          )}
        >
          {cells.map((cell) => {
            const bucket = dayMap.get(cell.date);
            const markers = cell.inMonth ? accountMarkersByDay.get(cell.day) ?? [] : [];
            const isToday = cell.date === todayIso;
            const isPinned = cell.date === pinnedDate;
            const isHovered = cell.date === hoveredDate;
            const hasDue = markers.some((m) => m.kind === 'due');
            const heatRatio =
              bucket && maxOutflow > 0 && bucket.outflow > 0
                ? Math.min(1, bucket.outflow / maxOutflow)
                : 0;

            return (
              <button
                key={cell.date}
                type="button"
                onMouseEnter={() => {
                  if (cell.inMonth && !pinnedDate) setHoveredDate(cell.date);
                }}
                onFocus={() => {
                  if (cell.inMonth && !pinnedDate) setHoveredDate(cell.date);
                }}
                onClick={() => {
                  if (!cell.inMonth) {
                    const targetPeriod = cell.date.slice(0, 7);
                    setSlideDir(targetPeriod > period ? 'next' : 'prev');
                    setPinnedDate(cell.date);
                    setHoveredDate(null);
                    onChangePeriod(targetPeriod);
                    return;
                  }
                  togglePin(cell.date);
                }}
                className={cn(
                  'group/day relative flex min-h-[78px] xl:min-h-[88px] flex-col justify-between overflow-hidden rounded-[8px] border p-1.5 xl:p-2 text-left transition-colors duration-150 cursor-pointer',
                  cell.inMonth
                    ? 'bg-card-elevated/40 hover:bg-card-elevated'
                    : 'border-transparent bg-muted/20 opacity-35 hover:opacity-75',
                  isHovered && !pinnedDate
                    ? 'border-accent/80 ring-1 ring-accent/35 bg-card-elevated'
                    : isPinned
                      ? 'border-accent ring-1 ring-accent/50 bg-card-elevated'
                      : hasDue && cell.inMonth
                        ? 'border-caution/45'
                        : isToday
                          ? 'border-accent/45'
                          : 'border-border/70',
                )}
              >
                {/* Spending intensity heat wash */}
                {cell.inMonth && heatRatio > 0 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-outflow transition-opacity duration-200"
                    style={{ opacity: 0.04 + heatRatio * 0.14 }}
                  />
                )}

                {/* Day number + alert dots */}
                <div className="relative z-10 flex items-center justify-between gap-1">
                  <span
                    className={cn(
                      'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono text-[11px] tabular-nums transition-colors duration-150',
                      isToday
                        ? 'bg-accent font-semibold text-accent-foreground'
                        : isPinned
                          ? 'bg-foreground font-semibold text-background'
                          : 'text-foreground/85',
                    )}
                  >
                    {cell.day}
                  </span>

                  {markers.length > 0 && (
                    <div className="flex items-center gap-0.5">
                      {markers.slice(0, 2).map((m) => (
                        <span
                          key={`${m.account}-${m.kind}`}
                          title={`${m.label} · ${m.kind === 'statement' ? 'Statement day' : 'Payment due'}`}
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            m.kind === 'due' ? 'bg-caution' : 'bg-accent',
                          )}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* Daily totals + due/stmt hint */}
                <div className="relative z-10 mt-1 flex flex-col gap-0.5 font-mono text-[9.5px] xl:text-[10px] leading-tight tabular-nums">
                  {bucket && bucket.inflow > 0 && (
                    <span className="truncate text-inflow">+{compactMoney(bucket.inflow)}</span>
                  )}
                  {bucket && bucket.outflow > 0 && (
                    <span className="truncate text-outflow">-{compactMoney(bucket.outflow)}</span>
                  )}
                  {markers.length > 0 && (
                    <span
                      className={cn(
                        'truncate rounded px-1 py-[1px] font-sans text-[8.5px] font-medium leading-none w-fit',
                        hasDue
                          ? 'bg-caution-subtle text-caution'
                          : 'bg-accent-subtle text-accent',
                      )}
                    >
                      {hasDue ? 'Card due' : 'Stmt'}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Legend */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5 text-[10.5px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-sm bg-outflow/35" />
              Spend intensity
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-caution" />
              Card payment due
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-accent" />
              Statement close
            </span>
          </div>
          <span className="font-mono text-[10px] opacity-80">
            {pinnedDate
              ? 'Click pinned day to unpin · Press C'
              : 'Hover to preview · Click to pin · Press C'}
          </span>
        </div>
      </Card>

      {/* Right Column: Instant Day Snapshot + Monthly Card & Payment Alerts */}
      <div className="flex flex-col gap-3.5 lg:col-span-4 2xl:gap-4">
        <Card float={false} className="flex flex-col p-4 xl:p-5">
          <div className="flex items-start justify-between gap-2 border-b border-border/70 pb-3">
            <div>
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                {pinnedDate ? (
                  <button
                    type="button"
                    onClick={() => setPinnedDate(null)}
                    className="inline-flex items-center gap-1 text-accent transition-colors hover:text-foreground cursor-pointer"
                    title="Click to unpin and resume hover preview"
                  >
                    <Pin className="h-2.5 w-2.5" />
                    <span>Pinned · Unpin</span>
                  </button>
                ) : (
                  <span>{hoveredDate ? 'Previewing' : 'Day Snapshot'}</span>
                )}
              </div>
              <h2 className="mt-0.5 text-[15px] font-semibold tracking-tight text-foreground">
                {formatShortDate(activeDate)}
              </h2>
            </div>
            <button
              type="button"
              onClick={onOpenQuickEntry}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-accent px-2.5 text-[11px] font-medium text-accent-foreground transition-colors hover:opacity-90 active:scale-95 cursor-pointer"
            >
              <Plus className="h-3 w-3" />
              <span>Log</span>
            </button>
          </div>

          <div className="flex flex-col">
            {/* Daily Summary Pills */}
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[8px] bg-card-elevated px-2.5 py-2">
                <div className="font-mono text-[9.5px] uppercase text-muted-foreground">In</div>
                <div className="ledger-amount mt-0.5 text-xs text-inflow">
                  {activeBucket ? `+${activeBucket.inflow.toFixed(2)}` : '0.00'}
                </div>
              </div>
              <div className="rounded-[8px] bg-card-elevated px-2.5 py-2">
                <div className="font-mono text-[9.5px] uppercase text-muted-foreground">Out</div>
                <div className="ledger-amount mt-0.5 text-xs text-outflow">
                  {activeBucket ? `-${activeBucket.outflow.toFixed(2)}` : '0.00'}
                </div>
              </div>
              <div className="rounded-[8px] bg-card-elevated px-2.5 py-2">
                <div className="font-mono text-[9.5px] uppercase text-muted-foreground">Net</div>
                <div
                  className={cn(
                    'ledger-amount mt-0.5 text-xs',
                    activeBucket && activeBucket.net > 0
                      ? 'text-inflow'
                      : activeBucket && activeBucket.net < 0
                        ? 'text-outflow'
                        : 'text-muted-foreground',
                  )}
                >
                  {activeBucket
                    ? `${activeBucket.net >= 0 ? '+' : ''}${activeBucket.net.toFixed(2)}`
                    : '0.00'}
                </div>
              </div>
            </div>

            {/* Fixed-height preview body (4 rows visible, scrollable) so alerts below never shift */}
            <div className="mt-3 h-[220px] space-y-1.5 overflow-y-auto pr-0.5">
              {/* Alerts landing specifically on this date */}
              {activeMarkers.length > 0 && (
                <div className="space-y-1.5 pb-1">
                  {activeMarkers.map((m) => (
                    <button
                      key={`${m.account}-${m.kind}`}
                      type="button"
                      onClick={onNavigateWallet}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2 text-left text-xs transition-colors hover:bg-card-elevated cursor-pointer',
                        m.kind === 'due'
                          ? 'border-caution/40 bg-caution-subtle'
                          : 'border-accent/35 bg-accent-subtle',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {m.kind === 'due' ? (
                          <CreditCard className="h-3.5 w-3.5 shrink-0 text-caution" />
                        ) : (
                          <FileText className="h-3.5 w-3.5 shrink-0 text-accent" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate font-medium text-foreground">{m.label}</div>
                          <div className="text-[10.5px] text-muted-foreground">
                            {m.kind === 'due'
                              ? m.balanceOwed > 0
                                ? `Pay ${m.currency} ${m.balanceOwed.toFixed(2)} due`
                                : 'Payment due date'
                              : 'Statement closes today'}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10px] uppercase text-muted-foreground">
                        {formatDueBadge(m)}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {/* Day Transactions */}
              {!activeBucket || activeBucket.entries.length === 0 ? (
                activeMarkers.length === 0 && (
                  <div className="flex h-full flex-col items-center justify-center rounded-[8px] border border-dashed border-border/80 text-center">
                    <div className="text-xs font-medium text-muted-foreground">
                      No {currency} entries on this day
                    </div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground/75">
                      Hover any date to inspect immediately.
                    </div>
                  </div>
                )
              ) : (
                activeBucket.entries.map((entry) => {
                  const isInc = entry.entryType === 'Income';
                  const isExp = entry.entryType === 'Expenses';
                  const absAmt = Math.abs(Number(entry.primaryAmount)).toFixed(2);
                  return (
                    <div
                      key={entry.eventId}
                      className="group/row flex items-center justify-between gap-2.5 rounded-[8px] px-2 py-1.5 transition-colors duration-150 hover:bg-card-elevated"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                            isInc
                              ? 'bg-inflow-subtle text-inflow'
                              : isExp
                                ? 'bg-outflow-subtle text-outflow'
                                : 'bg-card-elevated text-muted-foreground',
                          )}
                        >
                          {isInc ? (
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          ) : isExp ? (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowLeftRight className="h-3.5 w-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-medium text-foreground">
                            {entry.payee || entry.categoryLabel}
                          </div>
                          <div className="truncate font-mono text-[10px] text-muted-foreground">
                            {entry.categoryLabel}
                          </div>
                        </div>
                      </div>
                      <span
                        className={cn(
                          'ledger-amount shrink-0 text-xs',
                          isInc ? 'text-inflow' : isExp ? 'text-outflow' : 'text-muted-foreground',
                        )}
                      >
                        {isInc ? `+${absAmt}` : isExp ? `-${absAmt}` : absAmt}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </Card>

        {/* Monthly Credit Card & Billing Alerts */}
        <Card float={false} className="p-4">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Bell className="h-3.5 w-3.5 text-caution" strokeWidth={1.75} />
              <h3 className="text-[13px] font-semibold tracking-tight text-foreground">
                Card &amp; Bill Alerts
              </h3>
            </div>
            <button
              type="button"
              onClick={onNavigateWallet}
              className="text-[11px] text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
            >
              Wallet →
            </button>
          </div>

          {monthAlerts.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Add statement or due days to your accounts in Wallet to track payment reminders here.
            </p>
          ) : (
            <div
              className="space-y-1.5"
              onMouseLeave={() => {
                if (!pinnedDate) setHoveredDate(null);
              }}
            >
              {monthAlerts.map((m) => (
                <button
                  key={`${m.account}-${m.kind}-list`}
                  type="button"
                  onMouseEnter={() => {
                    if (!pinnedDate) setHoveredDate(m.dateStr);
                  }}
                  onClick={() => togglePin(m.dateStr)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 text-left transition-colors hover:bg-card-elevated cursor-pointer',
                    pinnedDate === m.dateStr && 'bg-card-elevated ring-1 ring-accent/40',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        m.kind === 'due' ? 'bg-caution' : 'bg-accent',
                      )}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-foreground">
                        {m.kind === 'due' ? `Pay ${m.label}` : `${m.label} stmt`}
                      </div>
                      <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                        {m.dateStr}
                        {m.kind === 'due' && m.balanceOwed > 0
                          ? ` · ${m.currency} ${m.balanceOwed.toFixed(2)}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 font-mono text-[9.5px] font-medium tabular-nums',
                      m.kind === 'due'
                        ? 'bg-caution-subtle text-caution'
                        : 'bg-accent-subtle text-accent',
                    )}
                  >
                    {formatDueBadge(m)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
};
