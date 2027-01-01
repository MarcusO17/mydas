import React, { useMemo, useRef, useState } from 'react';
import { Check, FileSpreadsheet, Upload } from 'lucide-react';
import type { BudgetGroupConfig } from '@mydas/sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  parseCategoriesFromCsv,
  type ParsedCategoryItem,
} from '@/lib/category-csv-parser';
import { cn } from '@/lib/utils';
import { mydas } from '../api';

interface CategoryImportWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingConfig: BudgetGroupConfig;
  existingCategories: string[];
  onImported: (message: string) => void;
}

const EXPENSE_GROUP_COLORS = ['#5F1EEC', '#D97706', '#EF4444', '#0D9488', '#4F46E5', '#E11D48', '#0284C7', '#64748B'];

function slugifyId(label: string): string {
  return (
    label
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `group-${Date.now()}`
  );
}

export const CategoryImportWizard: React.FC<CategoryImportWizardProps> = ({
  open,
  onOpenChange,
  existingConfig,
  existingCategories,
  onImported,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const [rawCsv, setRawCsv] = useState('');
  const [fileName, setFileName] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [importing, setImporting] = useState(false);

  const parsed = useMemo(() => parseCategoriesFromCsv(rawCsv), [rawCsv]);

  const reset = () => {
    setStep(1);
    setRawCsv('');
    setFileName(null);
    setSelectedKeys(new Set());
    setMode('merge');
    setImporting(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setRawCsv(text);
    };
    reader.readAsText(file);
  };

  const goToReview = () => {
    if (parsed.categories.length === 0) return;
    setSelectedKeys(new Set(parsed.categories.map((c) => c.key)));
    setStep(2);
  };

  const toggleKey = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroup = (items: ParsedCategoryItem[]) => {
    const allSelected = items.every((i) => selectedKeys.has(i.key));
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      for (const i of items) {
        if (allSelected) next.delete(i.key);
        else next.add(i.key);
      }
      return next;
    });
  };

  const groupedReview = useMemo(() => {
    const buckets = new Map<string, { section: string; items: ParsedCategoryItem[] }>();
    for (const item of parsed.categories) {
      const bucketName = item.groupLabel;
      const existing = buckets.get(bucketName);
      if (existing) {
        existing.items.push(item);
      } else {
        buckets.set(bucketName, { section: item.section, items: [item] });
      }
    }
    return Array.from(buckets.entries());
  }, [parsed.categories]);

  const handleImport = async () => {
    const chosen = parsed.categories.filter((c) => selectedKeys.has(c.key));
    if (chosen.length === 0) return;
    setImporting(true);
    try {
      // 1. If replacing, archive all existing categories first
      if (mode === 'replace') {
        for (const cat of existingCategories) {
          await mydas.write({ kind: 'define_category', category: cat, archived: true });
        }
      }

      // 2. Build merged or fresh expense groups
      const baseGroups =
        mode === 'replace' ? [] : existingConfig.expenseGroups.map((g) => ({ ...g }));
      const groupIdByLabel = new Map<string, string>();
      for (const g of baseGroups) {
        groupIdByLabel.set(g.label.toLowerCase(), g.id);
      }

      const nextLabels: Record<string, string> =
        mode === 'replace' ? {} : { ...(existingConfig.categoryLabels ?? {}) };

      for (const item of chosen) {
        if (item.section !== 'expense') continue;
        const lower = item.groupLabel.toLowerCase();
        if (!groupIdByLabel.has(lower)) {
          let id = slugifyId(item.groupLabel);
          while (baseGroups.some((g) => g.id === id)) {
            id = `${id}-${baseGroups.length + 1}`;
          }
          baseGroups.push({
            id,
            label: item.groupLabel,
            color: EXPENSE_GROUP_COLORS[baseGroups.length % EXPENSE_GROUP_COLORS.length],
          });
          groupIdByLabel.set(lower, id);
        }
      }

      const finalGroups =
        baseGroups.length > 0
          ? baseGroups
          : [{ id: 'general', label: 'General', color: EXPENSE_GROUP_COLORS[0] }];

      // 3. Persist group config + display labels
      for (const item of chosen) {
        nextLabels[item.key] = item.label;
      }

      await mydas.write({
        kind: 'save_budget_groups',
        incomeLabel: existingConfig.incomeLabel,
        incomeColor: existingConfig.incomeColor,
        savingsLabel: existingConfig.savingsLabel,
        savingsColor: existingConfig.savingsColor,
        expenseGroups: finalGroups,
        categoryLabels: nextLabels,
      });

      // 4. Define (or unarchive) each selected category
      for (const item of chosen) {
        const groupId =
          item.section === 'expense'
            ? (groupIdByLabel.get(item.groupLabel.toLowerCase()) ?? finalGroups[0].id)
            : undefined;
        await mydas.write({
          kind: 'define_category',
          category: item.key,
          groupId,
          archived: false,
        });
      }

      onImported(
        `Imported ${chosen.length} categories from ${parsed.formatLabel}${
          mode === 'replace' ? ' (replaced existing)' : ''
        }`,
      );
      handleOpenChange(false);
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-4 w-4 text-accent" />
            Import Categories from CSV
          </DialogTitle>
        </DialogHeader>

        {step === 1 ? (
          <div className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Auto-detects exports from{' '}
              <span className="font-medium text-foreground">Monarch Money</span>,{' '}
              <span className="font-medium text-foreground">YNAB</span>,{' '}
              <span className="font-medium text-foreground">Actual Budget</span>,{' '}
              <span className="font-medium text-foreground">Money Manager</span>, and{' '}
              <span className="font-medium text-foreground">Copilot Money</span>. Transfer rows are
              skipped automatically.
            </p>

            <input
              ref={fileRef}
              type="file"
              accept=".csv,.tsv,.txt"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0])}
            />

            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-card-elevated px-4 py-5 text-xs font-medium text-muted-foreground transition-colors hover:border-accent hover:text-foreground cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              {fileName ? `Loaded: ${fileName}` : 'Choose a CSV file or paste below'}
            </button>

            <textarea
              value={rawCsv}
              onChange={(e) => setRawCsv(e.target.value)}
              placeholder="Paste CSV rows here (including the header row)…"
              rows={7}
              className="w-full rounded-lg border border-border bg-background p-3 font-mono text-[11px] text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
            />

            {rawCsv.trim().length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card-elevated px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="font-mono text-[10.5px]">
                    {parsed.formatLabel}
                  </Badge>
                  <span className="text-muted-foreground">
                    {parsed.categories.length} categories across {parsed.groups.length} expense
                    groups ({parsed.rowCount} rows)
                  </span>
                </div>
                {parsed.skippedTransfers > 0 && (
                  <span className="font-mono text-[10.5px] text-muted-foreground">
                    {parsed.skippedTransfers} transfers skipped
                  </span>
                )}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={parsed.categories.length === 0}
                onClick={goToReview}
              >
                Next: Review ({parsed.categories.length})
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <Badge variant="secondary" className="font-mono text-[10.5px]">
                  {parsed.formatLabel}
                </Badge>
                <span className="text-muted-foreground">
                  {selectedKeys.size} of {parsed.categories.length} selected
                </span>
              </div>

              <div className="inline-flex rounded-full border border-border bg-card-elevated p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMode('merge')}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 font-medium cursor-pointer',
                    mode === 'merge' ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground',
                  )}
                >
                  Merge
                </button>
                <button
                  type="button"
                  onClick={() => setMode('replace')}
                  className={cn(
                    'rounded-full px-2.5 py-0.5 font-medium cursor-pointer',
                    mode === 'replace'
                      ? 'bg-destructive/15 text-destructive shadow-xs'
                      : 'text-muted-foreground',
                  )}
                >
                  Replace all
                </button>
              </div>
            </div>

            <div className="max-h-[340px] space-y-3 overflow-y-auto pr-1">
              {groupedReview.map(([groupName, { section, items }]) => {
                const allChecked = items.every((i) => selectedKeys.has(i.key));
                return (
                  <div key={groupName} className="rounded-xl border border-border bg-card p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => toggleGroup(items)}
                        className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer"
                      >
                        <span
                          className={cn(
                            'flex h-4 w-4 items-center justify-center rounded border',
                            allChecked
                              ? 'border-accent bg-accent text-accent-foreground'
                              : 'border-border bg-background',
                          )}
                        >
                          {allChecked && <Check className="h-3 w-3" />}
                        </span>
                        {groupName}
                      </button>
                      <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                        {section}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pl-6">
                      {items.map((item) => {
                        const checked = selectedKeys.has(item.key);
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => toggleKey(item.key)}
                            className={cn(
                              'rounded-full border px-2.5 py-1 text-[11.5px] transition-colors cursor-pointer',
                              checked
                                ? 'border-accent/40 bg-accent/10 text-foreground font-medium'
                                : 'border-border bg-background text-muted-foreground line-through opacity-60',
                            )}
                          >
                            {item.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                Back
              </Button>
              <Button
                type="button"
                disabled={selectedKeys.size === 0 || importing}
                onClick={() => void handleImport()}
              >
                {importing
                  ? 'Importing…'
                  : mode === 'replace'
                    ? `Replace with ${selectedKeys.size} categories`
                    : `Import ${selectedKeys.size} categories`}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
