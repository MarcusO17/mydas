import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Formats a canonical lowercase ledger path (e.g. "expenses:dining-out")
 * into a clean Title Case display label (e.g. "Dining Out").
 */
export function formatCategoryLabel(accountPath: string): string {
  if (!accountPath) return '';
  const stripped = accountPath
    .trim()
    .replace(/^(income|expenses|savings|funds|assets|liabilities|equity):/i, '');
  return stripped
    .split(':')
    .filter(Boolean)
    .map((seg) =>
      seg
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase()),
    )
    .join(' › ');
}
