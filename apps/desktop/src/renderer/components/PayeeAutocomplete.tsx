import React, { useMemo, useRef, useState } from 'react';
import { cn, formatCategoryLabel } from '../lib/utils';

export interface AutocompleteOption {
  value: string;       // e.g. "ZUS Coffee"
  category: string;    // e.g. "expenses:dining-out"
  avgAmount: number;   // e.g. 12.5
  score: number;
  account?: string;
  tags?: string[];
}

interface PayeeAutocompleteProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onAcceptOption?: (option: AutocompleteOption) => void;
  options: AutocompleteOption[];
  placeholder?: string;
  currency?: string;
  autoFocus?: boolean;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
  className?: string;
}

export function PayeeAutocomplete({
  id,
  value,
  onChange,
  onAcceptOption,
  options,
  placeholder = 'Payee or merchant…',
  currency = 'RM',
  autoFocus,
  onKeyDown,
  className,
}: PayeeAutocompleteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isScrolled, setIsScrolled] = useState(false);

  const safeActiveIndex = options.length > 0 ? Math.min(activeIndex, options.length - 1) : 0;

  // Only show inline ghost text when the active/top hit starts with what the user typed
  const ghostSuggestion = useMemo(() => {
    const trimmed = value;
    if (!trimmed || isScrolled) return '';
    const top = options[safeActiveIndex] ?? options[0];
    if (!top) return '';
    if (
      top.value.toLowerCase().startsWith(trimmed.toLowerCase()) &&
      top.value.length > trimmed.length
    ) {
      // Preserve the user's exact casing for the typed prefix, append the remainder
      return trimmed + top.value.slice(trimmed.length);
    }
    return '';
  }, [value, options, safeActiveIndex, isScrolled]);

  const accept = (option: AutocompleteOption) => {
    onChange(option.value);
    onAcceptOption?.(option);
    setOpen(false);
    setActiveIndex(0);
    setIsScrolled(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const caretAtEnd = input.selectionStart === value.length && input.selectionEnd === value.length;

    // Tab or Right Arrow (at end of text) accepts inline ghost text
    if (((e.key === 'Tab' && !e.shiftKey) || (e.key === 'ArrowRight' && caretAtEnd)) && ghostSuggestion) {
      e.preventDefault();
      const target = options[safeActiveIndex] ?? options[0];
      if (target) accept(target);
      return;
    }

    if (!open || options.length === 0) {
      if (e.key === 'ArrowDown' && options.length > 0) {
        e.preventDefault();
        setOpen(true);
        setActiveIndex(0);
        return;
      }
      onKeyDown?.(e);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + options.length) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = options[safeActiveIndex];
      if (target) accept(target);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else {
      onKeyDown?.(e);
    }
  };

  return (
    <div className={cn('relative w-full', className)}>
      {/* Solid surface backing so the transparent input cleanly reveals the ghost text layer */}
      <div className="relative flex items-center rounded-[var(--radius-control)] bg-background">
        {/* Background ghost layer (identical font, size, padding, and tracking) */}
        <div
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute inset-0 z-[1] flex items-center overflow-hidden whitespace-pre rounded-[var(--radius-control)] border border-transparent pl-3 text-sm font-sans',
            ghostSuggestion ? 'pr-12' : 'pr-3',
          )}
        >
          <span className="invisible">{value}</span>
          {ghostSuggestion && (
            <span className="text-muted-foreground/55">
              {ghostSuggestion.slice(value.length)}
            </span>
          )}
        </div>

        {/* Real editable input */}
        <input
          ref={inputRef}
          id={id}
          type="text"
          value={value}
          placeholder={placeholder}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={open && options.length > 0}
          aria-autocomplete="both"
          onChange={(e) => {
            onChange(e.target.value);
            setIsScrolled(e.currentTarget.scrollLeft > 0);
            setOpen(true);
            setActiveIndex(0);
          }}
          onScroll={(e) => {
            setIsScrolled(e.currentTarget.scrollLeft > 0);
          }}
          onFocus={() => {
            if (value.trim().length > 0) setOpen(true);
          }}
          onMouseDown={() => {
            if (options.length > 0) setOpen(true);
          }}
          onBlur={() => {
            // Delay slightly so dropdown click fires before unmount
            window.setTimeout(() => setOpen(false), 120);
          }}
          onKeyDown={handleKeyDown}
          className={cn(
            'relative z-10 h-10 w-full rounded-[var(--radius-control)] border border-border bg-transparent pl-3 text-sm font-sans text-foreground placeholder:text-muted-foreground/60',
            ghostSuggestion ? 'pr-12' : 'pr-3',
            'transition-colors duration-[var(--duration-press)]',
            'focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring',
          )}
        />

        {/* Subtle Tab hint when ghost text is active */}
        {ghostSuggestion && (
          <span className="pointer-events-none absolute right-2.5 z-10 rounded-[6px] bg-card-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            Tab
          </span>
        )}
      </div>

      {/* Dropdown List */}
      {open && options.length > 0 && (
        <ul
          role="listbox"
          className={cn(
            'absolute left-0 right-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-[var(--radius-control)] border border-border bg-card p-1 shadow-xl',
            'animate-[mydas-popover-in_180ms_var(--ease-settle)_both]',
          )}
        >
          {options.map((opt, idx) => {
            const isActive = idx === safeActiveIndex;
            const catLabel = formatCategoryLabel(opt.category) || opt.category.split(':').pop();
            return (
              <li
                key={`${opt.value}-${opt.category}`}
                role="option"
                aria-selected={isActive}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  accept(opt);
                }}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-3 rounded-[8px] px-2.5 py-2 text-sm',
                  'transition-colors duration-[var(--duration-press)]',
                  isActive
                    ? 'bg-card-elevated text-foreground'
                    : 'text-muted-foreground hover:bg-card-elevated/60',
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full transition-colors',
                      isActive ? 'bg-accent' : 'bg-border',
                    )}
                  />
                  <span className="truncate font-medium text-foreground">{opt.value}</span>
                </div>

                <div className="flex shrink-0 items-center gap-2.5 font-mono text-xs tabular-nums">
                  {catLabel && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                      {catLabel}
                    </span>
                  )}
                  <span className="text-muted-foreground">
                    {currency} {opt.avgAmount.toFixed(2)}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}