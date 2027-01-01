export type DetectedCsvFormat =
  | 'monarch'
  | 'ynab'
  | 'actual'
  | 'money_manager'
  | 'copilot'
  | 'generic';

export const FORMAT_LABELS: Record<DetectedCsvFormat, string> = {
  monarch: 'Monarch Money',
  ynab: 'YNAB',
  actual: 'Actual Budget',
  money_manager: 'Money Manager',
  copilot: 'Copilot Money',
  generic: 'Generic CSV',
};

export type ImportedSection = 'income' | 'savings' | 'expense';

export interface ParsedCategoryItem {
  key: string; // e.g. 'expenses:groceries' or 'income:salary'
  label: string; // e.g. 'Groceries'
  groupLabel: string; // e.g. 'Everyday'
  section: ImportedSection;
  rowCount: number;
}

export interface ParsedCsvResult {
  format: DetectedCsvFormat;
  formatLabel: string;
  rowCount: number;
  categories: ParsedCategoryItem[];
  groups: string[]; // unique expense group labels
  skippedTransfers: number;
}

/** RFC-4180 compliant CSV line parser (handles quotes, escaped quotes, embedded commas). */
export function parseCsvRows(raw: string): string[][] {
  const text = raw.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else if (ch === '\n') {
      row.push(field.trim());
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function normHeader(h: string): string {
  return h.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function slugifyCategoryKey(section: ImportedSection, label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const prefix =
    section === 'income' ? 'income' : section === 'savings' ? 'savings' : 'expenses';
  return `${prefix}:${slug || 'uncategorized'}`;
}

export function detectCsvFormat(headers: string[]): DetectedCsvFormat {
  const set = new Set(headers.map(normHeader));

  if (set.has('categorygroupcategory') && set.has('outflow') && set.has('inflow')) {
    return 'ynab';
  }
  if (set.has('parentcategory') && set.has('excluded') && set.has('accountmask')) {
    return 'copilot';
  }
  if (set.has('categorygroup') && set.has('splitamount')) {
    return 'actual';
  }
  if (set.has('originalstatement') && set.has('merchant') && set.has('owner')) {
    return 'monarch';
  }
  if (set.has('subcategory') && (set.has('incomeexpense') || set.has('income'))) {
    return 'money_manager';
  }
  return 'generic';
}

function isTransferLike(text: string): boolean {
  const v = text.trim().toLowerCase();
  return (
    v === 'transfer' ||
    v === 'internal transfer' ||
    v === 'transfer-out' ||
    v === 'transfer-in' ||
    v.startsWith('transfer :') ||
    v.startsWith('transfer:')
  );
}

function isSavingsLike(group: string, label: string): boolean {
  const g = group.toLowerCase();
  const l = label.toLowerCase();
  return (
    g.includes('saving') ||
    l.includes('emergency fund') ||
    l === 'savings' ||
    l.includes('tabung haji')
  );
}

function isIncomeLike(group: string, label: string): boolean {
  const g = group.toLowerCase();
  const l = label.toLowerCase();
  return (
    g.includes('inflow') ||
    g.includes('income') ||
    l.includes('paycheck') ||
    l.includes('salary') ||
    l.includes('ready to assign') ||
    l.includes('starting balances/income')
  );
}

export function parseCategoriesFromCsv(raw: string): ParsedCsvResult {
  const rows = parseCsvRows(raw);
  if (rows.length < 2) {
    return {
      format: 'generic',
      formatLabel: FORMAT_LABELS.generic,
      rowCount: 0,
      categories: [],
      groups: [],
      skippedTransfers: 0,
    };
  }

  const headers = rows[0];
  const norm = headers.map(normHeader);
  const idx = (...candidates: string[]): number => {
    for (const c of candidates) {
      const found = norm.indexOf(normHeader(c));
      if (found !== -1) return found;
    }
    return -1;
  };

  const format = detectCsvFormat(headers);
  const dataRows = rows.slice(1);
  const map = new Map<string, ParsedCategoryItem>();
  let skippedTransfers = 0;

  const addItem = (section: ImportedSection, groupLabel: string, label: string) => {
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    const cleanGroup =
      section === 'income'
        ? 'Income'
        : section === 'savings'
          ? 'Savings'
          : groupLabel.trim() || 'General';
    const key = slugifyCategoryKey(section, cleanLabel);
    const existing = map.get(key);
    if (existing) {
      existing.rowCount += 1;
      if (existing.groupLabel === 'General' && cleanGroup !== 'General') {
        existing.groupLabel = cleanGroup;
      }
    } else {
      map.set(key, {
        key,
        label: cleanLabel,
        groupLabel: cleanGroup,
        section,
        rowCount: 1,
      });
    }
  };

  for (const r of dataRows) {
    const col = (i: number) => (i >= 0 && i < r.length ? (r[i] ?? '').trim() : '');

    if (format === 'monarch') {
      const cat = col(idx('Category'));
      const tags = col(idx('Tags')).toLowerCase();
      const amt = Number(col(idx('Amount')).replace(/[^0-9.-]/g, ''));
      if (!cat || isTransferLike(cat)) {
        if (isTransferLike(cat)) skippedTransfers++;
        continue;
      }
      const section: ImportedSection =
        tags.includes('income') || (Number.isFinite(amt) && amt > 0 && isIncomeLike('', cat))
          ? 'income'
          : isSavingsLike('', cat)
            ? 'savings'
            : 'expense';
      const group = tags.includes('fixed')
        ? 'Fixed Bills'
        : tags.includes('essential')
          ? 'Essentials'
          : 'General';
      addItem(section, group, cat);
    } else if (format === 'ynab') {
      const payee = col(idx('Payee'));
      const grp = col(idx('Category Group'));
      const cat = col(idx('Category'));
      const inflow = Number(col(idx('Inflow')).replace(/[^0-9.-]/g, ''));
      if (isTransferLike(payee) || (!grp && !cat)) {
        if (isTransferLike(payee)) skippedTransfers++;
        continue;
      }
      const label = cat || grp;
      const section: ImportedSection =
        isIncomeLike(grp, label) || (Number.isFinite(inflow) && inflow > 0 && grp.toLowerCase().includes('inflow'))
          ? 'income'
          : isSavingsLike(grp, label)
            ? 'savings'
            : 'expense';
      addItem(section, grp || 'General', label);
    } else if (format === 'actual') {
      const grp = col(idx('Category_Group', 'Category Group'));
      const cat = col(idx('Category'));
      const amt = Number(col(idx('Amount')).replace(/[^0-9.-]/g, ''));
      if (!cat && !grp) {
        skippedTransfers++;
        continue;
      }
      const label = cat || grp;
      const section: ImportedSection =
        isIncomeLike(grp, label) || (Number.isFinite(amt) && amt > 0 && grp.toLowerCase().includes('income'))
          ? 'income'
          : isSavingsLike(grp, label)
            ? 'savings'
            : 'expense';
      addItem(section, grp || 'General', label);
    } else if (format === 'money_manager') {
      const cat = col(idx('Category'));
      const sub = col(idx('Subcategory'));
      const kind = col(idx('Income/Expense')).toLowerCase();
      if (kind.includes('transfer') || isTransferLike(cat)) {
        skippedTransfers++;
        continue;
      }
      const label = sub || cat;
      if (!label) continue;
      const section: ImportedSection =
        kind.includes('income') || isIncomeLike(cat, label)
          ? 'income'
          : isSavingsLike(cat, label)
            ? 'savings'
            : 'expense';
      addItem(section, cat || 'General', label);
    } else if (format === 'copilot') {
      const cat = col(idx('category'));
      const parent = col(idx('parent category'));
      const type = col(idx('type')).toLowerCase();
      const excluded = col(idx('excluded')).toLowerCase() === 'true';
      if (type.includes('transfer') || isTransferLike(cat) || (excluded && !cat)) {
        skippedTransfers++;
        continue;
      }
      if (!cat) continue;
      const section: ImportedSection =
        type === 'income' || isIncomeLike(parent, cat)
          ? 'income'
          : isSavingsLike(parent, cat)
            ? 'savings'
            : 'expense';
      addItem(section, parent || 'General', cat);
    } else {
      const grp = col(idx('category_group', 'category group', 'parent category', 'group'));
      const cat = col(idx('category', 'subcategory'));
      const type = col(idx('type', 'income/expense')).toLowerCase();
      if (!cat || isTransferLike(cat) || type.includes('transfer')) {
        if (cat && (isTransferLike(cat) || type.includes('transfer'))) skippedTransfers++;
        continue;
      }
      const section: ImportedSection =
        type.includes('income') || isIncomeLike(grp, cat)
          ? 'income'
          : isSavingsLike(grp, cat)
            ? 'savings'
            : 'expense';
      addItem(section, grp || 'General', cat);
    }
  }

  const categories = Array.from(map.values()).sort((a, b) => {
    const order = { income: 0, savings: 1, expense: 2 };
    if (order[a.section] !== order[b.section]) return order[a.section] - order[b.section];
    if (a.groupLabel !== b.groupLabel) return a.groupLabel.localeCompare(b.groupLabel);
    return a.label.localeCompare(b.label);
  });

  const groups = Array.from(
    new Set(categories.filter((c) => c.section === 'expense').map((c) => c.groupLabel)),
  );

  return {
    format,
    formatLabel: FORMAT_LABELS[format],
    rowCount: dataRows.length,
    categories,
    groups,
    skippedTransfers,
  };
}
