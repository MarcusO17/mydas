import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { classifyExpenseGroup, inferMonthlyBaseline } from '@mydas/module-planning';
import { COMMON_ACCOUNTS, COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AnnualBudgetPlanResult, AnnualBudgetRow, BudgetGroupConfig } from '@mydas/sdk';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { cn, formatCategoryLabel } from '@/lib/utils';
import { mydas, peekCachedView } from '../api';

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] as const;
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const QUARTER_END_MONTHS = new Set<string>(['03', '06', '09']);

const DEFAULT_GROUP_CONFIG: BudgetGroupConfig = {
  incomeLabel: 'Income',
  savingsLabel: 'Savings & Wealth',
  expenseGroups: [
    { id: 'fixed', label: 'Fixed Commitments' },
    { id: 'variable', label: 'Variable Lifestyle' },
  ],
};

function slugifyGroupId(label: string): string {
  const base = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || `group-${Date.now()}`;
}

function formatCompact(val: string | null | undefined): string {
  if (val === null || val === undefined) return '—';
  const num = Number(val);
  if (!Number.isFinite(num) || num === 0) return '—';
  const rounded = Math.round(num);
  if (Math.abs(num - rounded) < 0.005) {
    return rounded.toLocaleString('en-US');
  }
  return num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pctOfIncome(amount: string, income: string): string {
  const inc = Number(income);
  if (!Number.isFinite(inc) || inc <= 0) return '—';
  return `${((Number(amount) / inc) * 100).toFixed(1)}%`;
}

interface EditingState {
  category: string;
  month: 'default' | (typeof MONTHS)[number];
}

interface BudgetingViewProps {
  defaultYear: string;
  currency: string;
  onChangeCurrency: (c: string) => void;
  refreshToken: number;
  onNotify: (msg: string) => void;
  onDataChanged: () => void;
}

export const BudgetingView: React.FC<BudgetingViewProps> = ({
  defaultYear,
  currency,
  onChangeCurrency,
  refreshToken,
  onNotify,
  onDataChanged,
}) => {
  const [planYear, setPlanYear] = useState(defaultYear);
  const [plan, setPlan] = useState<AnnualBudgetPlanResult | null>(
    () =>
      peekCachedView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
        year: defaultYear,
        currency,
      })?.rows[0] ?? null,
  );
  const [showMonths, setShowMonths] = useState(false);

  const groupConfig: BudgetGroupConfig = plan?.groupConfig ?? DEFAULT_GROUP_CONFIG;
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');

  const [addingInSection, setAddingInSection] = useState<string | null>(null);
  const [inlineCatName, setInlineCatName] = useState('');
  const [inlineCatAmount, setInlineCatAmount] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupLabel, setNewGroupLabel] = useState('');

  const [editing, setEditing] = useState<EditingState | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const persistGroupConfig = async (next: BudgetGroupConfig) => {
    const res = await mydas.write({
      kind: 'save_budget_groups',
      incomeLabel: next.incomeLabel,
      savingsLabel: next.savingsLabel,
      expenseGroups: next.expenseGroups,
    });
    if (!res.ok) {
      onNotify(`Error: ${res.error}`);
      return;
    }
    onDataChanged();
  };

  useEffect(() => {
    let active = true;
    const load = async () => {
      const planRes = await mydas.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
        year: planYear,
        currency,
      });
      if (!active) return;
      setPlan(planRes.rows[0] ?? null);
    };
    void load();
    return () => {
      active = false;
    };
  }, [planYear, currency, refreshToken]);

  const resolveExpenseGroupId = (row: AnnualBudgetRow): string => {
    const validIds = new Set(groupConfig.expenseGroups.map((g) => g.id));
    if (row.groupId && validIds.has(row.groupId)) return row.groupId;
    const fallback = classifyExpenseGroup(row.category);
    if (validIds.has(fallback)) return fallback;
    return groupConfig.expenseGroups[0].id;
  };

  const handleMoveCategoryGroup = async (category: string, targetGroupId: string) => {
    const res = await mydas.write({
      kind: 'define_category',
      category,
      groupId: targetGroupId,
    });
    if (!res.ok) {
      onNotify(`Error: ${res.error}`);
      return;
    }
    onDataChanged();
  };

  const commitRenameSection = async (sectionKey: string) => {
    const clean = renamingValue.trim();
    setRenamingKey(null);
    if (!clean) return;
    const next: BudgetGroupConfig =
      sectionKey === 'income'
        ? { ...groupConfig, incomeLabel: clean }
        : sectionKey === 'savings'
          ? { ...groupConfig, savingsLabel: clean }
          : {
              ...groupConfig,
              expenseGroups: groupConfig.expenseGroups.map((g) =>
                g.id === sectionKey ? { ...g, label: clean } : g,
              ),
            };
    await persistGroupConfig(next);
  };

  const commitAddGroup = async () => {
    const clean = newGroupLabel.trim();
    if (!clean) {
      setAddingGroup(false);
      return;
    }
    let id = slugifyGroupId(clean);
    const existing = new Set(groupConfig.expenseGroups.map((g) => g.id));
    let n = 2;
    while (existing.has(id)) {
      id = `${slugifyGroupId(clean)}-${n++}`;
    }
    setNewGroupLabel('');
    setAddingGroup(false);
    await persistGroupConfig({
      ...groupConfig,
      expenseGroups: [...groupConfig.expenseGroups, { id, label: clean }],
    });
    onNotify(`Added group: ${clean}`);
  };

  const handleDeleteGroup = async (groupId: string) => {
    if (groupConfig.expenseGroups.length <= 1) return;
    const fallbackId = groupConfig.expenseGroups.find((g) => g.id !== groupId)!.id;
    const affected = (plan?.rows ?? []).filter(
      (r) => r.section === 'expenses' && r.groupId === groupId,
    );
    for (const row of affected) {
      await mydas.write({
        kind: 'define_category',
        category: row.category,
        groupId: fallbackId,
      });
    }
    await persistGroupConfig({
      ...groupConfig,
      expenseGroups: groupConfig.expenseGroups.filter((g) => g.id !== groupId),
    });
    if (addingInSection === groupId) setAddingInSection(null);
  };

  const saveCell = async (category: string, targetPeriod: string, amountStr: string) => {
    const clean = amountStr.trim() || '0';
    if (!/^\d+(?:\.\d+)?$/.test(clean)) {
      onNotify('Enter a valid non-negative decimal amount (e.g. 500 or 500.00).');
      return;
    }
    const res = await mydas.write({
      kind: 'set_budget',
      period: targetPeriod,
      category: category.trim().toLowerCase(),
      amount: clean,
      currency,
    });
    if (res.ok) {
      setEditing(null);
      onNotify(`Saved ${formatCategoryLabel(category)} · ${targetPeriod} → ${clean} ${currency}`);
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const saveRange = async (category: string, startMonthIdx: number, amountStr: string) => {
    const clean = amountStr.trim() || '0';
    if (!/^\d+(?:\.\d+)?$/.test(clean)) {
      onNotify('Enter a valid non-negative decimal amount (e.g. 500 or 500.00).');
      return;
    }
    const periods = MONTHS.slice(startMonthIdx).map((m) => `${planYear}-${m}`);
    const res = await mydas.write({
      kind: 'set_budget_months',
      periods,
      category: category.trim().toLowerCase(),
      amount: clean,
      currency,
    });
    if (res.ok) {
      setEditing(null);
      onNotify(
        startMonthIdx === 0
          ? `Updated ${formatCategoryLabel(category)} baseline → ${clean} ${currency}/mo (${planYear})`
          : `Filled ${formatCategoryLabel(category)} forward (${MONTH_LABELS[startMonthIdx]}–Dec) → ${clean} ${currency}`,
      );
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const commitInlineCategory = async (sectionKey: string) => {
    const rawCat = inlineCatName.trim().toLowerCase();
    const cleanAmt = inlineCatAmount.trim() || '0';
    if (!rawCat) {
      setAddingInSection(null);
      return;
    }
    if (!/^\d+(?:\.\d+)?$/.test(cleanAmt)) {
      onNotify('Enter a valid non-negative amount (e.g. 300 or 0 for lumpy).');
      return;
    }
    const prefix =
      sectionKey === 'income' ? 'income:' : sectionKey === 'savings' ? 'savings:' : 'expenses:';
    const category = rawCat.includes(':') ? rawCat : `${prefix}${rawCat}`;

    // 1. Always register the timeless category definition (carries across all years)
    const defRes = await mydas.write({
      kind: 'define_category',
      category,
      groupId: sectionKey !== 'income' && sectionKey !== 'savings' ? sectionKey : undefined,
    });
    if (!defRes.ok) {
      onNotify(`Error: ${defRes.error}`);
      return;
    }

    // 2. Only write 12 budget_allocation events when a non-zero baseline was supplied
    if (Number(cleanAmt) > 0) {
      const periods = MONTHS.map((m) => `${planYear}-${m}`);
      const res = await mydas.write({
        kind: 'set_budget_months',
        periods,
        category,
        amount: cleanAmt,
        currency,
      });
      if (!res.ok) {
        onNotify(`Error: ${res.error}`);
        return;
      }
    }

    setInlineCatName('');
    setInlineCatAmount('');
    setAddingInSection(null);
    onNotify(
      Number(cleanAmt) > 0
        ? `Added ${formatCategoryLabel(category)} (${cleanAmt} ${currency}/mo)`
        : `Added ${formatCategoryLabel(category)} (carries across all years)`,
    );
    onDataChanged();
  };

  const incomeRows = (plan?.rows ?? []).filter((r) => r.section === 'income');
  const allExpenseRows = (plan?.rows ?? []).filter((r) => r.section === 'expenses');
  const savingsRows = (plan?.rows ?? []).filter((r) => r.section === 'savings');
  const balancedMonthsCount = plan
    ? MONTHS.filter((m) => Math.abs(Number(plan.monthlyUnassigned[m])) < 0.01).length
    : 0;
  const colCount = showMonths ? 15 : 4;

  const offMonths = plan
    ? MONTHS.map((m, idx) => ({
        m,
        label: MONTH_LABELS[idx],
        val: plan.monthlyUnassigned[m],
      })).filter((x) => Math.abs(Number(x.val)) >= 0.01)
    : [];

  const renderSectionHeader = (
    sectionKey: string,
    label: string,
    toneClass: string,
    canDelete = false,
  ) => {
    const isRenaming = renamingKey === sectionKey;
    return (
      <TableRow className={cn('hover:bg-transparent', toneClass)}>
        <TableCell colSpan={colCount} className="sticky left-0 py-2 px-3">
          <div className="flex items-center justify-between gap-2">
            {isRenaming ? (
              <Input
                className="h-6 w-52 bg-background px-2 text-xs font-semibold"
                value={renamingValue}
                autoFocus
                onChange={(e) => setRenamingValue(e.target.value)}
                onBlur={() => commitRenameSection(sectionKey)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRenameSection(sectionKey);
                  else if (e.key === 'Escape') setRenamingKey(null);
                }}
              />
            ) : (
              <button
                type="button"
                className="group inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
                title="Click to rename group"
                onClick={() => {
                  setRenamingKey(sectionKey);
                  setRenamingValue(label);
                }}
              >
                <span>{label}</span>
                <span className="font-mono text-[9.5px] font-normal opacity-0 transition-opacity group-hover:opacity-60">
                  rename
                </span>
              </button>
            )}

            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[10.5px] opacity-75 hover:opacity-100"
                onClick={() => {
                  setAddingInSection(sectionKey);
                  setInlineCatName('');
                  setInlineCatAmount('');
                }}
              >
                <Plus className="h-3 w-3" /> Add category
              </Button>
              {canDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6 opacity-60 hover:opacity-100"
                  title="Remove group (categories move to first group)"
                  onClick={() => handleDeleteGroup(sectionKey)}
                >
                  <X className="h-3 w-3" />
                </Button>
              )}
            </div>
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const renderInlineAddRow = (sectionKey: string) => {
    if (addingInSection !== sectionKey) return null;
    const placeholder =
      sectionKey === 'income'
        ? 'e.g. bonus'
        : sectionKey === 'savings'
          ? 'e.g. holiday'
          : 'e.g. travel';
    return (
      <TableRow className="bg-muted/30">
        <TableCell className="sticky left-0 py-1.5">
          <Input
            list="plan-categories"
            className="h-7 font-mono"
            placeholder={placeholder}
            value={inlineCatName}
            autoFocus
            onChange={(e) => setInlineCatName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commitInlineCategory(sectionKey);
              else if (e.key === 'Escape') setAddingInSection(null);
            }}
          />
        </TableCell>
        <TableCell className="py-1.5">
          <Input
            inputMode="decimal"
            className="h-7 text-right font-mono tabular-nums"
            placeholder="0 / mo"
            value={inlineCatAmount}
            onChange={(e) => setInlineCatAmount(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void commitInlineCategory(sectionKey);
              else if (e.key === 'Escape') setAddingInSection(null);
            }}
          />
        </TableCell>
        <TableCell colSpan={colCount - 2} className="py-1.5">
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => void commitInlineCategory(sectionKey)}>
              Add
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAddingInSection(null)}>
              Cancel
            </Button>
            <span className="font-mono text-[10.5px] text-muted-foreground">
              Enter 0 for scheduled / lumpy
            </span>
          </div>
        </TableCell>
      </TableRow>
    );
  };

  const renderPlanRow = (row: AnnualBudgetRow, isExpense = false) => {
    const baseline = inferMonthlyBaseline(row.months);
    const baselineNum = baseline !== null ? Number(baseline) : null;
    const isEditingDefault = editing?.category === row.category && editing?.month === 'default';
    const exceptions = MONTHS.map((m, idx) => ({
      m,
      label: MONTH_LABELS[idx],
      val: row.months[m],
      valNum: Number(row.months[m]),
    })).filter(
      (x) => x.valNum > 0 && (baselineNum === null || Math.abs(x.valNum - baselineNum) >= 0.005),
    );
    const currentGroupId = isExpense ? resolveExpenseGroupId(row) : null;

    return (
      <TableRow key={row.category}>
        <TableCell
          className="sticky left-0 min-w-[220px] bg-card py-1.5 border-r"
          title={formatCategoryLabel(row.category)}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-sans text-[13px] font-medium">
              {formatCategoryLabel(row.category)}
              {baseline === null && Number(row.total) > 0 && (
                <span className="ml-1.5 font-mono text-[10px] font-normal text-muted-foreground">
                  scheduled
                </span>
              )}
            </span>
            {isExpense && groupConfig.expenseGroups.length > 1 && (
              <Select
                value={currentGroupId ?? ''}
                onValueChange={(v) => handleMoveCategoryGroup(row.category, v)}
              >
                <SelectTrigger className="h-6 w-auto border-transparent bg-transparent px-1.5 text-[10px] text-muted-foreground hover:border-border hover:bg-muted">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {groupConfig.expenseGroups.map((g) => (
                    <SelectItem key={g.id} value={g.id}>
                      {g.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        </TableCell>

        <TableCell className="min-w-[112px] border-r bg-muted/30 py-1 text-right font-mono tabular-nums">
          {isEditingDefault ? (
            <Input
              className="ml-auto h-7 w-24 text-right font-mono tabular-nums"
              value={editingValue}
              autoFocus
              onChange={(e) => setEditingValue(e.target.value)}
              onBlur={() => setEditing(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void saveRange(row.category, 0, editingValue);
                else if (e.key === 'Escape') setEditing(null);
              }}
            />
          ) : (
            <button
              type="button"
              className="w-full rounded-sm px-2 py-1 text-right text-xs font-medium hover:bg-muted cursor-pointer"
              title="Edit baseline across all 12 months"
              onClick={() => {
                setEditing({ category: row.category, month: 'default' });
                setEditingValue(baseline ?? '');
              }}
            >
              {formatCompact(baseline)}
            </button>
          )}
        </TableCell>

        {!showMonths ? (
          <TableCell className="py-1.5">
            {exceptions.length === 0 ? (
              <span className="font-mono text-[11px] text-muted-foreground/60">All 12 match</span>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {exceptions.map((ex, idx) => (
                  <button
                    key={ex.m}
                    type="button"
                    className={cn(
                      'group/ex inline-flex items-baseline gap-1 font-mono text-[11px] tabular-nums transition-colors cursor-pointer',
                      idx > 0 && 'border-l border-border pl-3',
                    )}
                    onClick={() => {
                      setShowMonths(true);
                      setEditing({ category: row.category, month: ex.m });
                      setEditingValue(ex.val);
                    }}
                  >
                    <span className="font-sans text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground transition-colors group-hover/ex:text-accent">
                      {ex.label}
                    </span>
                    <span className="border-b border-border-strong pb-[1px] font-medium text-foreground transition-colors group-hover/ex:border-accent group-hover/ex:text-accent">
                      {formatCompact(ex.val)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </TableCell>
        ) : (
          MONTHS.map((m, idx) => {
            const val = row.months[m];
            const valNum = Number(val);
            const isEditingCell = editing?.category === row.category && editing?.month === m;
            const isInherited = baselineNum !== null && Math.abs(valNum - baselineNum) < 0.005;
            const isException =
              valNum > 0 && (baselineNum === null || Math.abs(valNum - baselineNum) >= 0.005);

            return (
              <TableCell
                key={m}
                className={cn(
                  'py-1 px-1.5 text-right font-mono tabular-nums',
                  QUARTER_END_MONTHS.has(m) && 'border-r',
                )}
              >
                {isEditingCell ? (
                  <div className="inline-flex items-center gap-0.5">
                    <Input
                      className="h-6 w-16 px-1 text-right font-mono text-[11px] tabular-nums"
                      value={editingValue}
                      autoFocus
                      onChange={(e) => setEditingValue(e.target.value)}
                      onBlur={(e) => {
                        if (
                          !e.relatedTarget ||
                          !(e.relatedTarget as HTMLElement).dataset.fillForward
                        ) {
                          setEditing(null);
                        }
                      }}
                      onKeyDown={(e) => {
                        if ((e.key === 'Enter' || e.key === 'ArrowRight') && e.shiftKey) {
                          e.preventDefault();
                          void saveRange(row.category, idx, editingValue);
                        } else if (e.key === 'Enter') {
                          void saveCell(row.category, `${planYear}-${m}`, editingValue);
                        } else if (e.key === 'Escape') {
                          setEditing(null);
                        }
                      }}
                    />
                    <button
                      type="button"
                      data-fill-forward="true"
                      className="rounded border bg-muted px-1 py-0.5 font-mono text-[10px] hover:bg-primary hover:text-primary-foreground cursor-pointer"
                      title={`Fill forward (${MONTH_LABELS[idx]}–Dec)`}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => void saveRange(row.category, idx, editingValue)}
                    >
                      →
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className={cn(
                      'inline-flex w-full items-center justify-end gap-1 rounded-sm px-1.5 py-1 text-[11.5px] hover:bg-muted cursor-pointer',
                      isInherited && 'opacity-35',
                      isException && 'font-semibold text-foreground',
                    )}
                    onClick={() => {
                      setEditing({ category: row.category, month: m });
                      setEditingValue(valNum === 0 ? '' : val);
                    }}
                  >
                    <span
                      className={cn(
                        isException && 'border-b border-accent/60 pb-[1px] text-foreground',
                      )}
                    >
                      {formatCompact(val)}
                    </span>
                  </button>
                )}
              </TableCell>
            );
          })
        )}

        <TableCell className="min-w-[100px] border-l bg-muted/30 py-1.5 text-right font-mono font-medium tabular-nums">
          {formatCompact(row.total)}
        </TableCell>
      </TableRow>
    );
  };

  const renderSubtotalRow = (
    label: string,
    sectionRows: AnnualBudgetRow[],
    totalsMap: Record<string, string>,
    yearTotal: string,
    toneClass: string,
  ) => {
    const baselineSum = sectionRows.reduce((acc, r) => {
      const b = inferMonthlyBaseline(r.months);
      return acc + (b !== null ? Number(b) : 0);
    }, 0);
    return (
      <TableRow
        className={cn(
          'border-t border-border-strong bg-subtotal font-semibold hover:bg-subtotal',
          toneClass,
        )}
      >
        <TableCell className={cn('sticky left-0 border-r bg-subtotal py-2 text-xs', toneClass)}>
          {label}
        </TableCell>
        <TableCell className="border-r py-2 text-right font-mono tabular-nums">
          {baselineSum > 0 ? formatCompact(baselineSum.toFixed(2)) : '—'}
        </TableCell>
        {!showMonths ? (
          <TableCell className="py-2" />
        ) : (
          MONTHS.map((m) => (
            <TableCell
              key={m}
              className={cn(
                'py-2 text-right font-mono tabular-nums',
                QUARTER_END_MONTHS.has(m) && 'border-r',
              )}
            >
              {formatCompact(totalsMap[m])}
            </TableCell>
          ))
        )}
        <TableCell className="border-l py-2 text-right font-mono tabular-nums">
          {formatCompact(yearTotal)}
        </TableCell>
      </TableRow>
    );
  };

  return (
    <div className="space-y-5">
      <div
        className="motion-stagger flex flex-wrap items-end justify-between gap-4 border-b pb-5"
        style={{ '--stagger-index': 0 } as React.CSSProperties}
      >
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Budget</h1>
          <p className="mt-1 font-mono text-[11.5px] text-muted-foreground">
            Annual {planYear} baseline &amp; exceptions · {currency}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setShowMonths((s) => !s);
              setEditing(null);
            }}
          >
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-editorial)]',
                showMonths && 'rotate-90',
              )}
            />
            {showMonths ? 'Hide Jan–Dec' : 'Show Jan–Dec'}
          </Button>
          <div className="inline-flex items-center rounded-md border bg-card transition-colors duration-200 hover:border-border-strong">
            <Button
              variant="ghost"
              size="icon"
              className="group/chev h-8 w-8 rounded-none border-r"
              onClick={() => setPlanYear(String(Number(planYear) - 1))}
            >
              <ChevronLeft className="h-3.5 w-3.5 transition-transform duration-150 group-hover/chev:-translate-x-0.5" />
            </Button>
            <span
              key={planYear}
              className="motion-value min-w-[60px] px-2 text-center font-mono text-xs tabular-nums"
            >
              {planYear}
            </span>
            <Button
              variant="ghost"
              size="icon"
              className="group/chev h-8 w-8 rounded-none border-l"
              onClick={() => setPlanYear(String(Number(planYear) + 1))}
            >
              <ChevronRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover/chev:translate-x-0.5" />
            </Button>
          </div>
          <Select value={currency} onValueChange={onChangeCurrency}>
            <SelectTrigger className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COMMON_CURRENCIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <datalist id="plan-categories">
        {COMMON_ACCOUNTS.map((acc) => (
          <option key={acc} value={acc} />
        ))}
        <option value="savings:emergency" />
        <option value="savings:investments" />
        <option value="funds:sinking" />
      </datalist>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 1 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">Annual Income</div>
          <div className="mt-1.5 font-mono text-[28px] leading-8 font-semibold tracking-tight tabular-nums text-inflow">
            {formatCompact(plan?.yearTotals.income)}
          </div>
          <div className="mt-1 font-mono text-xs text-muted-foreground">
            {currency} planned in {planYear}
          </div>
        </Card>
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 2 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">Planned Spend</div>
          <div className="mt-1.5 font-mono text-[28px] leading-8 font-semibold tracking-tight tabular-nums text-outflow">
            {formatCompact(plan?.yearTotals.expenses)}
          </div>
          <div className="mt-1 font-mono text-xs text-muted-foreground">
            {plan ? pctOfIncome(plan.yearTotals.expenses, plan.yearTotals.income) : '—'} of income
          </div>
        </Card>
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 3 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">Planned Savings</div>
          <div className="mt-1.5 font-mono text-[28px] leading-8 font-semibold tracking-tight tabular-nums text-savings">
            {formatCompact(plan?.yearTotals.savings)}
          </div>
          <div className="mt-1 font-mono text-xs text-muted-foreground">
            {plan ? pctOfIncome(plan.yearTotals.savings, plan.yearTotals.income) : '—'} of income
          </div>
        </Card>
        <Card
          className="motion-stagger p-4"
          style={{ '--stagger-index': 4 } as React.CSSProperties}
        >
          <div className="text-xs font-medium text-muted-foreground">Months Balanced</div>
          <div
            className={cn(
              'mt-1.5 font-mono text-[28px] leading-8 font-semibold tracking-tight tabular-nums',
              balancedMonthsCount === 12 ? 'text-inflow' : 'text-outflow',
            )}
          >
            {balancedMonthsCount} / 12
          </div>
          <div className="mt-1 font-mono text-xs text-muted-foreground">zero-based status</div>
        </Card>
      </div>

      <Card
        float={false}
        className="motion-stagger overflow-hidden"
        style={{ '--stagger-index': 5 } as React.CSSProperties}
      >
        <Table className={showMonths ? 'min-w-[1100px]' : 'w-full'}>
          <TableHeader>
            <TableRow>
              <TableHead className="sticky left-0 min-w-[220px] border-r bg-muted/60">
                Category
              </TableHead>
              <TableHead className="min-w-[112px] border-r bg-muted/60 text-right">
                Default / Mo
              </TableHead>
              {!showMonths ? (
                <TableHead>Exceptions (Jan–Dec)</TableHead>
              ) : (
                MONTH_LABELS.map((lbl, idx) => (
                  <TableHead
                    key={lbl}
                    className={cn(
                      'text-right',
                      QUARTER_END_MONTHS.has(MONTHS[idx]) && 'border-r',
                    )}
                  >
                    {lbl}
                  </TableHead>
                ))
              )}
              <TableHead className="min-w-[100px] border-l bg-muted/60 text-right">
                {planYear} Total
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {renderSectionHeader('income', groupConfig.incomeLabel, 'bg-inflow-subtle text-inflow')}
            {incomeRows.length === 0 && addingInSection !== 'income' ? (
              <TableRow>
                <TableCell colSpan={colCount} className="text-muted-foreground">
                  No income planned for {planYear}.
                </TableCell>
              </TableRow>
            ) : (
              incomeRows.map((r) => renderPlanRow(r, false))
            )}
            {renderInlineAddRow('income')}
            {plan &&
              renderSubtotalRow(
                `Total ${groupConfig.incomeLabel}`,
                incomeRows,
                plan.monthlyIncome,
                plan.yearTotals.income,
                'text-inflow',
              )}

            {groupConfig.expenseGroups.map((group) => {
              const groupRows = allExpenseRows.filter(
                (r) => resolveExpenseGroupId(r) === group.id,
              );
              return (
                <React.Fragment key={group.id}>
                  {renderSectionHeader(
                    group.id,
                    group.label,
                    'bg-outflow-subtle text-outflow',
                    groupConfig.expenseGroups.length > 1,
                  )}
                  {groupRows.length === 0 && addingInSection !== group.id ? (
                    <TableRow>
                      <TableCell colSpan={colCount} className="text-muted-foreground">
                        No categories yet — click <strong>+ Add category</strong> above or move one
                        here.
                      </TableCell>
                    </TableRow>
                  ) : (
                    groupRows.map((r) => renderPlanRow(r, true))
                  )}
                  {renderInlineAddRow(group.id)}
                </React.Fragment>
              );
            })}

            <TableRow className="bg-muted/20 hover:bg-muted/40">
              <TableCell colSpan={colCount} className="py-1.5">
                {addingGroup ? (
                  <div className="flex items-center gap-2">
                    <Input
                      className="h-7 w-56"
                      placeholder="New group name (e.g. Giving)"
                      value={newGroupLabel}
                      autoFocus
                      onChange={(e) => setNewGroupLabel(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitAddGroup();
                        else if (e.key === 'Escape') setAddingGroup(false);
                      }}
                    />
                    <Button size="sm" onClick={commitAddGroup}>
                      Add Group
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setAddingGroup(false)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 px-1.5 text-muted-foreground"
                    onClick={() => setAddingGroup(true)}
                  >
                    <Plus className="h-3 w-3" /> Add expense group
                  </Button>
                )}
              </TableCell>
            </TableRow>

            {plan &&
              renderSubtotalRow(
                'Total Expenses',
                allExpenseRows,
                plan.monthlyExpenses,
                plan.yearTotals.expenses,
                'text-outflow',
              )}

            {renderSectionHeader('savings', groupConfig.savingsLabel, 'bg-savings-subtle text-savings')}
            {savingsRows.length === 0 && addingInSection !== 'savings' ? (
              <TableRow>
                <TableCell colSpan={colCount} className="text-muted-foreground">
                  No savings goals planned.
                </TableCell>
              </TableRow>
            ) : (
              savingsRows.map((r) => renderPlanRow(r, false))
            )}
            {renderInlineAddRow('savings')}
            {plan &&
              renderSubtotalRow(
                `Total ${groupConfig.savingsLabel}`,
                savingsRows,
                plan.monthlySavings,
                plan.yearTotals.savings,
                'text-savings',
              )}
          </TableBody>

          {plan && (
            <TableFooter className="border-t-2 border-border-strong bg-card-elevated">
              <TableRow className="bg-card-elevated hover:bg-card-elevated">
                <TableCell className="sticky left-0 border-r bg-card-elevated py-3 font-semibold text-foreground">
                  Unassigned / Surplus
                </TableCell>
                <TableCell className="border-r py-3 text-right font-mono text-[11px] text-muted-foreground">
                  {balancedMonthsCount === 12 ? 'Balanced ✓' : `${12 - balancedMonthsCount} off`}
                </TableCell>
                {!showMonths ? (
                  <TableCell className="py-3">
                    {offMonths.length === 0 ? (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        All 12 months balanced
                      </span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {offMonths.map((om) => (
                          <button
                            key={om.m}
                            type="button"
                            onClick={() => setShowMonths(true)}
                            className={cn(
                              'float-mini inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[11px] active:scale-95 cursor-pointer',
                              Number(om.val) < 0
                                ? 'border-outflow/25 bg-outflow-subtle text-outflow'
                                : 'border-inflow/25 bg-inflow-subtle text-inflow',
                            )}
                          >
                            {om.label}: {formatCompact(om.val)}
                          </button>
                        ))}
                      </div>
                    )}
                  </TableCell>
                ) : (
                  MONTHS.map((m) => {
                    const val = Number(plan.monthlyUnassigned[m]);
                    const isZero = Math.abs(val) < 0.01;
                    return (
                      <TableCell
                        key={m}
                        className={cn(
                          'py-3 text-right font-mono tabular-nums',
                          QUARTER_END_MONTHS.has(m) && 'border-r',
                          isZero
                            ? 'font-normal text-muted-foreground'
                            : val > 0
                              ? 'text-inflow'
                              : 'text-outflow',
                        )}
                      >
                        {isZero ? '0' : formatCompact(plan.monthlyUnassigned[m])}
                      </TableCell>
                    );
                  })
                )}
                <TableCell
                  className={cn(
                    'border-l py-3 text-right font-mono tabular-nums',
                    Math.abs(Number(plan.yearTotals.unassigned)) < 0.01
                      ? 'text-muted-foreground'
                      : Number(plan.yearTotals.unassigned) > 0
                        ? 'text-inflow'
                        : 'text-outflow',
                  )}
                >
                  {Math.abs(Number(plan.yearTotals.unassigned)) < 0.01
                    ? '0'
                    : formatCompact(plan.yearTotals.unassigned)}
                </TableCell>
              </TableRow>
            </TableFooter>
          )}
        </Table>
      </Card>
    </div>
  );
};
