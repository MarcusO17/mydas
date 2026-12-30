import React, { useEffect, useMemo, useState } from 'react';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from './button';
import { Input } from './input';
import { Popover, PopoverContent, PopoverTrigger } from './popover';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatIso(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad2(monthIdx + 1)}-${pad2(day)}`;
}

function parseIsoParts(iso: string): { year: number; monthIdx: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const day = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return null;
  const check = new Date(year, monthIdx, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== monthIdx ||
    check.getDate() !== day
  ) {
    return null;
  }
  return { year, monthIdx, day };
}

function todayParts(): { year: number; monthIdx: number; day: number; iso: string } {
  const now = new Date();
  const year = now.getFullYear();
  const monthIdx = now.getMonth();
  const day = now.getDate();
  return { year, monthIdx, day, iso: formatIso(year, monthIdx, day) };
}

function formatDisplayDate(iso: string): string {
  const parts = parseIsoParts(iso);
  if (!parts) return iso;
  return `${SHORT_MONTHS[parts.monthIdx]} ${parts.day}, ${parts.year}`;
}

export interface DatePickerProps {
  id?: string;
  value: string;
  onChange: (isoDate: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
}

export const DatePicker: React.FC<DatePickerProps> = ({
  id,
  value,
  onChange,
  placeholder = 'Pick a date',
  className,
  disabled,
}) => {
  const [open, setOpen] = useState(false);
  const today = useMemo(() => todayParts(), [open]);
  const selectedParts = parseIsoParts(value);

  const [viewYear, setViewYear] = useState(selectedParts?.year ?? today.year);
  const [viewMonth, setViewMonth] = useState(selectedParts?.monthIdx ?? today.monthIdx);
  const [draftIso, setDraftIso] = useState(value);

  useEffect(() => {
    if (open) {
      const p = parseIsoParts(value) ?? todayParts();
      setViewYear(p.year);
      setViewMonth(p.monthIdx);
      setDraftIso(value);
    }
  }, [open, value]);

  const cells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

    const list: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const d = daysInPrevMonth - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      list.push({ iso: formatIso(py, pm, d), day: d, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      list.push({ iso: formatIso(viewYear, viewMonth, d), day: d, inMonth: true });
    }
    let nextDay = 1;
    while (list.length < 42) {
      const nm = viewMonth === 11 ? 0 : viewMonth + 1;
      const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
      list.push({ iso: formatIso(ny, nm, nextDay), day: nextDay, inMonth: false });
      nextDay += 1;
    }
    return list;
  }, [viewYear, viewMonth]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(dt.getFullYear());
    setViewMonth(dt.getMonth());
  };

  const selectDate = (iso: string) => {
    onChange(iso);
    setOpen(false);
  };

  const years = useMemo(() => {
    const base = today.year;
    const arr: number[] = [];
    for (let y = base - 10; y <= base + 10; y++) arr.push(y);
    if (!arr.includes(viewYear)) arr.push(viewYear);
    return arr.sort((a, b) => a - b);
  }, [today.year, viewYear]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          disabled={disabled}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 rounded-[12px] border border-border bg-card-elevated px-3 py-1.5 text-left font-mono text-xs tabular-nums transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer',
            !value && 'text-muted-foreground',
            className,
          )}
        >
          <span className="truncate">{value ? formatDisplayDate(value) : placeholder}</span>
          <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-[272px] space-y-2.5 p-3">
        {/* Month / Year Navigation */}
        <div className="flex items-center justify-between gap-1.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-full"
            aria-label="Previous month"
            onClick={() => shiftMonth(-1)}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>

          <div className="flex items-center gap-1">
            <select
              aria-label="Month"
              value={viewMonth}
              onChange={(e) => setViewMonth(Number(e.target.value))}
              className="rounded-md border border-transparent bg-transparent px-1.5 py-1 text-xs font-semibold text-foreground hover:bg-card-elevated focus:border-ring focus:outline-none cursor-pointer"
            >
              {MONTH_NAMES.map((name, idx) => (
                <option key={name} value={idx} className="bg-popover text-popover-foreground">
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="Year"
              value={viewYear}
              onChange={(e) => setViewYear(Number(e.target.value))}
              className="rounded-md border border-transparent bg-transparent px-1 py-1 font-mono text-xs font-semibold tabular-nums text-foreground hover:bg-card-elevated focus:border-ring focus:outline-none cursor-pointer"
            >
              {years.map((y) => (
                <option key={y} value={y} className="bg-popover text-popover-foreground">
                  {y}
                </option>
              ))}
            </select>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7 rounded-full"
            aria-label="Next month"
            onClick={() => shiftMonth(1)}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {WEEKDAYS.map((wd) => (
            <div
              key={wd}
              className="py-1 font-mono text-[10px] font-medium text-muted-foreground"
            >
              {wd}
            </div>
          ))}
        </div>

        {/* 42-cell Calendar Grid */}
        <div className="grid grid-cols-7 gap-0.5 text-center">
          {cells.map((cell) => {
            const isSelected = cell.iso === value;
            const isToday = cell.iso === today.iso;
            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => selectDate(cell.iso)}
                className={cn(
                  'flex h-8 w-full items-center justify-center rounded-[9px] font-mono text-[11.5px] tabular-nums transition-colors cursor-pointer',
                  isSelected
                    ? 'bg-accent font-semibold text-accent-foreground hover:bg-accent'
                    : cell.inMonth
                      ? 'text-foreground hover:bg-card-elevated'
                      : 'text-muted-foreground/40 hover:bg-card-elevated hover:text-muted-foreground',
                  isToday && !isSelected && 'ring-1 ring-accent/60',
                )}
              >
                {cell.day}
              </button>
            );
          })}
        </div>

        {/* Footer: Today shortcut + direct ISO input */}
        <div className="flex items-center justify-between gap-2 border-t border-border pt-2.5">
          <Input
            aria-label="ISO date"
            className="h-7 w-32 px-2 font-mono text-[11px] tabular-nums"
            placeholder="YYYY-MM-DD"
            value={draftIso}
            onChange={(e) => {
              const next = e.target.value;
              setDraftIso(next);
              const p = parseIsoParts(next);
              if (p) {
                setViewYear(p.year);
                setViewMonth(p.monthIdx);
                onChange(next.trim());
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (parseIsoParts(draftIso)) {
                  selectDate(draftIso.trim());
                }
              }
            }}
          />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2.5 text-[11px] font-medium"
            onClick={() => selectDate(today.iso)}
          >
            Today
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
};
