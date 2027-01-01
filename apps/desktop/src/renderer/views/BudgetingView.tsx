import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { classifyExpenseGroup, inferMonthlyBaseline } from '@mydas/module-planning';
import { COMMON_ACCOUNTS } from '@mydas/module-tracking';
import type { AnnualBudgetPlanResult, AnnualBudgetRow, BudgetGroupConfig } from '@mydas/sdk';
import { CategoryImportWizard } from '@/components/CategoryImportWizard';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  savingsLabel: 'Savings',
  expenseGroups: [
    { id: 'fixed', label: 'Fixed Commitments' },
    { id: 'variable', label: 'Variable Lifestyle' },
  ],
};

const GROUP_COLOR_PALETTE = [
  { name: 'Emerald', hex: '#10B981' },
  { name: 'Blue', hex: '#2563EB' },
  { name: 'Violet', hex: '#5F1EEC' },
  { name: 'Coral', hex: '#EF4444' },
  { name: 'Amber', hex: '#D97706' },
  { name: 'Teal', hex: '#0D9488' },
  { name: 'Rose', hex: '#E11D48' },
  { name: 'Indigo', hex: '#4F46E5' },
  { name: 'Sky', hex: '#0284C7' },
  { name: 'Slate', hex: '#64748B' },
] as const;

const NEW_GROUP_PRESETS = ['Fixed Bills', 'Variable', 'Subscriptions', '50/30/20'] as const;

const FALLBACK_EXPENSE_COLORS = ['#5F1EEC', '#D97706', '#EF4444', '#0D9488', '#4F46E5', '#E11D48'];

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
  onChangeCurrency: _onChangeCurrency,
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
  const [viewMode, setViewMode] = useState<'groups' | 'table'>(() => {
    try {
      const saved = window.localStorage.getItem('mydas.budgetViewMode');
      return saved === 'table' ? 'table' : 'groups';
    } catch {
      return 'groups';
    }
  });
  const [draggingCat, setDraggingCat] = useState<string | null>(null);
  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);
  const [recentlyDroppedCat, setRecentlyDroppedCat] = useState<string | null>(null);

  const changeViewMode = (next: 'groups' | 'table') => {
    setViewMode(next);
    try {
      window.localStorage.setItem('mydas.budgetViewMode', next);
    } catch {
      // ignore storage errors
    }
  };

  const groupConfig: BudgetGroupConfig = plan?.groupConfig ?? DEFAULT_GROUP_CONFIG;
  const [renamingKey, setRenamingKey] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');

  const [addingInSection, setAddingInSection] = useState<string | null>(null);
  const [inlineCatName, setInlineCatName] = useState('');
  const [inlineCatAmount, setInlineCatAmount] = useState('');
  const [addingGroup, setAddingGroup] = useState(false);
  const [newGroupLabel, setNewGroupLabel] = useState('');
  const [newGroupColor, setNewGroupColor] = useState<string>(GROUP_COLOR_PALETTE[2].hex);
  const [colorPickerFor, setColorPickerFor] = useState<string | null>(null);
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);
  const [renamingCategoryValue, setRenamingCategoryValue] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const displayCategoryLabel = (category: string): string => {
    const custom = groupConfig.categoryLabels?.[category];
    return custom && custom.trim().length > 0 ? custom.trim() : formatCategoryLabel(category);
  };

  const getGroupColor = (sectionKey: string, idx = 0): string => {
    if (sectionKey === 'income') return groupConfig.incomeColor || '#10B981';
    if (sectionKey === 'savings') return groupConfig.savingsColor || '#2563EB';
    const found = groupConfig.expenseGroups.find((g) => g.id === sectionKey);
    return found?.color || FALLBACK_EXPENSE_COLORS[idx % FALLBACK_EXPENSE_COLORS.length];
  };

  const [editing, setEditing] = useState<EditingState | null>(null);
  const [editingValue, setEditingValue] = useState('');

  const persistGroupConfig = async (next: BudgetGroupConfig) => {
    const res = await mydas.write({
      kind: 'save_budget_groups',
      incomeLabel: next.incomeLabel,
      incomeColor: next.incomeColor,
      savingsLabel: next.savingsLabel,
      savingsColor: next.savingsColor,
      expenseGroups: next.expenseGroups,
      categoryLabels: next.categoryLabels,
    });
    if (!res.ok) {
      onNotify(`Error: ${res.error}`);
      return;
    }
    onDataChanged();
  };

  const handleSetGroupColor = async (sectionKey: string, color: string) => {
    setColorPickerFor(null);
    const next: BudgetGroupConfig =
      sectionKey === 'income'
        ? { ...groupConfig, incomeColor: color }
        : sectionKey === 'savings'
          ? { ...groupConfig, savingsColor: color }
          : {
              ...groupConfig,
              expenseGroups: groupConfig.expenseGroups.map((g) =>
                g.id === sectionKey ? { ...g, color } : g,
              ),
            };
    await persistGroupConfig(next);
  };

  const commitRenameCategory = async (category: string) => {
    const clean = renamingCategoryValue.trim();
    setRenamingCategory(null);
    const prevLabels = { ...(groupConfig.categoryLabels ?? {}) };
    if (!clean) {
      if (prevLabels[category]) {
        delete prevLabels[category];
        await persistGroupConfig({ ...groupConfig, categoryLabels: prevLabels });
      }
      return;
    }
    if (prevLabels[category] === clean) return;
    prevLabels[category] = clean;
    await persistGroupConfig({ ...groupConfig, categoryLabels: prevLabels });
    onNotify(`Renamed category → ${clean}`);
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
      expenseGroups: [...groupConfig.expenseGroups, { id, label: clean, color: newGroupColor }],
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

  const handleDeleteCategory = async (category: string) => {
    await mydas.write({ kind: 'define_category', category, archived: true });
    onNotify(`Removed ${displayCategoryLabel(category)}`);
    onDataChanged();
  };

  const handleClearSection = async (section: 'income' | 'savings') => {
    const targets = section === 'income' ? incomeRows : savingsRows;
    if (targets.length === 0) return;
    for (const row of targets) {
      await mydas.write({ kind: 'define_category', category: row.category, archived: true });
    }
    const label = section === 'income' ? groupConfig.incomeLabel : groupConfig.savingsLabel;
    onNotify(`Cleared ${targets.length} categories from ${label}`);
    onDataChanged();
  };

  const handleClearAllCategories = async () => {
    const activeCats = (plan?.rows ?? []).map((r) => r.category);
    setClearingAll(true);
    try {
      for (const cat of activeCats) {
        await mydas.write({ kind: 'define_category', category: cat, archived: true });
      }
      await persistGroupConfig({
        ...groupConfig,
        categoryLabels: {},
      });
      setClearAllOpen(false);
      onNotify(
        activeCats.length > 0
          ? `Removed ${activeCats.length} categories. Past ledger entries were kept.`
          : 'No active categories to remove.',
      );
      onDataChanged();
    } finally {
      setClearingAll(false);
    }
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
  const expenseRowsByGroup = new Map<string, AnnualBudgetRow[]>();
  for (const g of groupConfig.expenseGroups) {
    expenseRowsByGroup.set(g.id, []);
  }
  for (const row of allExpenseRows) {
    const gid = resolveExpenseGroupId(row);
    const list = expenseRowsByGroup.get(gid) ?? [];
    list.push(row);
    expenseRowsByGroup.set(gid, list);
  }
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
          title="Double-click to rename category"
        >
          <div className="flex items-center justify-between gap-2">
            {renamingCategory === row.category ? (
              <Input
                className="h-6 w-40 text-xs font-medium"
                value={renamingCategoryValue}
                autoFocus
                onChange={(e) => setRenamingCategoryValue(e.target.value)}
                onBlur={() => void commitRenameCategory(row.category)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void commitRenameCategory(row.category);
                  else if (e.key === 'Escape') setRenamingCategory(null);
                }}
              />
            ) : (
              <span
                className="cursor-text font-sans text-[13px] font-medium"
                onDoubleClick={() => {
                  setRenamingCategory(row.category);
                  setRenamingCategoryValue(displayCategoryLabel(row.category));
                }}
              >
                {displayCategoryLabel(row.category)}
                {baseline === null && Number(row.total) > 0 && (
                  <span className="ml-1.5 font-mono text-[10px] font-normal text-muted-foreground">
                    scheduled
                  </span>
                )}
              </span>
            )}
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

  const handleDropCategoryOnGroup = async (targetGroupId: string) => {
    setDragOverGroupId(null);
    if (!draggingCat) return;
    const cat = draggingCat;
    setDraggingCat(null);
    const currentRow = allExpenseRows.find((r) => r.category === cat);
    const currentGroup = currentRow ? resolveExpenseGroupId(currentRow) : null;
    if (currentGroup === targetGroupId) return;
    setRecentlyDroppedCat(cat);
    window.setTimeout(() => {
      setRecentlyDroppedCat((prev) => (prev === cat ? null : prev));
    }, 460);
    await handleMoveCategoryGroup(cat, targetGroupId);
  };

  const renderColorSwatchPicker = (sectionKey: string, currentColor: string) => (
    <div className="relative">
      <button
        type="button"
        onClick={() => setColorPickerFor((prev) => (prev === sectionKey ? null : sectionKey))}
        title="Pick group color"
        aria-label="Pick group color"
        className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border transition-transform hover:scale-110 cursor-pointer"
        style={{ backgroundColor: currentColor }}
      />
      {colorPickerFor === sectionKey && (
        <div
          className="popover-in absolute left-0 top-6 z-30 flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-1.5 shadow-lg"
          onMouseLeave={() => setColorPickerFor(null)}
        >
          {GROUP_COLOR_PALETTE.map((c, idx) => (
            <button
              key={c.hex}
              type="button"
              title={c.name}
              onClick={() => void handleSetGroupColor(sectionKey, c.hex)}
              className={cn(
                'swatch-in h-4 w-4 rounded-full transition-transform duration-150 hover:scale-120 cursor-pointer',
                currentColor.toLowerCase() === c.hex.toLowerCase() &&
                  'ring-2 ring-foreground ring-offset-1 ring-offset-card',
              )}
              style={{
                backgroundColor: c.hex,
                animationDelay: `${idx * 18}ms`,
              }}
            />
          ))}
        </div>
      )}
    </div>
  );

  const renderGroupTitle = (sectionKey: string, label: string, color: string) => (
    <div className="flex min-w-0 items-center gap-2">
      {renderColorSwatchPicker(sectionKey, color)}
      {renamingKey === sectionKey ? (
        <Input
          className="h-7 w-40 text-xs font-semibold"
          value={renamingValue}
          autoFocus
          onChange={(e) => setRenamingValue(e.target.value)}
          onBlur={() => void commitRenameSection(sectionKey)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void commitRenameSection(sectionKey);
            else if (e.key === 'Escape') setRenamingKey(null);
          }}
        />
      ) : (
        <button
          type="button"
          onClick={() => {
            setRenamingKey(sectionKey);
            setRenamingValue(label);
          }}
          title="Click to rename"
          className="group/title inline-flex min-w-0 items-center gap-1.5 text-left text-sm font-semibold cursor-pointer"
          style={{ color }}
        >
          <span className="truncate">{label}</span>
          <Pencil className="h-3 w-3 shrink-0 opacity-0 transition-opacity group-hover/title:opacity-60" />
        </button>
      )}
    </div>
  );

  const renderLollipopAddGroup = () => (
    <div className="flex items-center justify-center gap-3 py-1.5">
      <span className="h-px flex-1 bg-border" />
      {addingGroup ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void commitAddGroup();
          }}
          className="popover-in inline-flex flex-wrap items-center gap-2 rounded-full border border-accent bg-card py-1 pl-1 pr-2 shadow-sm"
        >
          <button
            type="button"
            onClick={() => setAddingGroup(false)}
            aria-label="Cancel new group"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
          <input
            className="w-44 bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            placeholder="New group (e.g. Fixed Bills)"
            value={newGroupLabel}
            autoFocus
            onChange={(e) => setNewGroupLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setAddingGroup(false);
            }}
          />
          <div className="flex items-center gap-1 border-l border-border pl-2">
            {GROUP_COLOR_PALETTE.slice(0, 8).map((c) => (
              <button
                key={c.hex}
                type="button"
                title={c.name}
                onClick={() => setNewGroupColor(c.hex)}
                className={cn(
                  'h-3.5 w-3.5 rounded-full transition-transform hover:scale-125 cursor-pointer',
                  newGroupColor === c.hex &&
                    'ring-2 ring-foreground ring-offset-1 ring-offset-card',
                )}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1 border-l border-border pl-2">
            {NEW_GROUP_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setNewGroupLabel(preset)}
                className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground transition-colors hover:border-accent hover:text-foreground cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
          <button
            type="submit"
            className="rounded-full bg-accent px-3 py-0.5 text-[11px] font-medium text-accent-foreground transition-opacity hover:opacity-90 cursor-pointer"
          >
            Add
          </button>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => setAddingGroup(true)}
          title="New group"
          aria-label="New group"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-all duration-150 hover:scale-110 hover:border-accent hover:text-accent cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
      <span className="h-px flex-1 bg-border" />
    </div>
  );

  return (
    <div className="space-y-5">
      <div
        className="motion-stagger flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4"
        style={{ '--stagger-index': 0 } as React.CSSProperties}
      >
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Categories</h1>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {viewMode === 'groups'
              ? 'Organize categories into groups · switch to Table for optional monthly caps'
              : `Annual ${planYear} baseline & exceptions · double-click to rename`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => setImportOpen(true)}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Import CSV
          </Button>
          {(plan?.rows ?? []).length > 0 && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs text-muted-foreground hover:text-destructive"
              onClick={() => setClearAllOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete all
            </Button>
          )}

          {/* Calm mode toggle: Groups (simple) vs Table (monthly budgets) */}
          <div className="inline-flex rounded-full border border-border bg-card-elevated p-0.5 text-[11.5px]">
            <button
              type="button"
              onClick={() => changeViewMode('groups')}
              className={cn(
                'rounded-full px-3 py-1 font-medium transition-colors cursor-pointer',
                viewMode === 'groups'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Groups
            </button>
            <button
              type="button"
              onClick={() => changeViewMode('table')}
              className={cn(
                'rounded-full px-3 py-1 font-medium transition-colors cursor-pointer',
                viewMode === 'table'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Table
            </button>
          </div>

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

      {viewMode === 'groups' ? (
        <div className="space-y-4">
          {/* Unified Categories Canvas — all groups side by side */}
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
            {groupConfig.expenseGroups.map((g, gIdx) => {
              const gRows = expenseRowsByGroup.get(g.id) ?? [];
              const gColor = getGroupColor(g.id, gIdx);
              const isDropTarget = dragOverGroupId === g.id;
              return (
                <Card
                  key={g.id}
                  float={false}
                  onDragOver={(e) => {
                    if (!draggingCat) return;
                    e.preventDefault();
                    if (dragOverGroupId !== g.id) setDragOverGroupId(g.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                      setDragOverGroupId((prev) => (prev === g.id ? null : prev));
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    void handleDropCategoryOnGroup(g.id);
                  }}
                  className={cn(
                    'dnd-drop-zone group/card space-y-3 p-4',
                    isDropTarget && 'dnd-drop-active',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    {renderGroupTitle(g.id, g.label, gColor)}
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAddingInSection(g.id);
                          setInlineCatName('');
                          setInlineCatAmount('');
                        }}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground cursor-pointer"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Category</span>
                      </button>
                      {groupConfig.expenseGroups.length > 1 && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteGroup(g.id)}
                          title="Remove group (categories move to first group)"
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-card-elevated hover:text-destructive group-hover/card:opacity-100 cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex min-h-[42px] flex-wrap items-center gap-2">
                    {gRows.length === 0 ? (
                      <span className="text-xs text-muted-foreground/70">
                        {isDropTarget ? 'Drop category here' : 'Drag a category here or click + Category'}
                      </span>
                    ) : (
                      gRows.map((row) =>
                        renamingCategory === row.category ? (
                          <Input
                            key={row.category}
                            className="h-7 w-36 rounded-full px-3 text-xs font-medium"
                            value={renamingCategoryValue}
                            autoFocus
                            onChange={(e) => setRenamingCategoryValue(e.target.value)}
                            onBlur={() => void commitRenameCategory(row.category)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void commitRenameCategory(row.category);
                              else if (e.key === 'Escape') setRenamingCategory(null);
                            }}
                          />
                        ) : (
                          <div
                            key={row.category}
                            draggable
                            onDragStart={(e) => {
                              setDraggingCat(row.category);
                              e.dataTransfer.effectAllowed = 'move';
                              e.dataTransfer.setData('text/plain', row.category);
                            }}
                            onDragEnd={() => {
                              setDraggingCat(null);
                              setDragOverGroupId(null);
                            }}
                            onDoubleClick={() => {
                              setRenamingCategory(row.category);
                              setRenamingCategoryValue(displayCategoryLabel(row.category));
                            }}
                            title="Drag to move · double-click to rename"
                            style={{ borderColor: `${gColor}40` }}
                            className={cn(
                              'group/chip dnd-chip inline-flex cursor-grab items-center gap-1.5 rounded-full border bg-card-elevated px-3 py-1.5 text-xs font-medium text-foreground active:cursor-grabbing select-none',
                              draggingCat === row.category && 'opacity-45',
                              recentlyDroppedCat === row.category && 'dnd-chip-land border-accent',
                            )}
                          >
                            <GripVertical className="h-3 w-3 text-muted-foreground/60" />
                            <span>{displayCategoryLabel(row.category)}</span>
                            <button
                              type="button"
                              aria-label="Rename category"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenamingCategory(row.category);
                                setRenamingCategoryValue(displayCategoryLabel(row.category));
                              }}
                              className="opacity-0 transition-opacity group-hover/chip:opacity-60 hover:!opacity-100 cursor-pointer"
                            >
                              <Pencil className="h-2.5 w-2.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Remove category"
                              title="Remove category"
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteCategory(row.category);
                              }}
                              className="opacity-0 transition-opacity group-hover/chip:opacity-60 hover:!opacity-100 hover:text-destructive cursor-pointer"
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        ),
                      )
                    )}
                  </div>

                  {addingInSection === g.id && (
                    <div className="flex items-center gap-2 pt-1">
                      <Input
                        className="h-8 flex-1 text-xs"
                        placeholder="Category name (e.g. Rent, Coffee, Bills)"
                        value={inlineCatName}
                        autoFocus
                        onChange={(e) => setInlineCatName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void commitInlineCategory(g.id);
                          else if (e.key === 'Escape') setAddingInSection(null);
                        }}
                      />
                      <Button size="sm" onClick={() => void commitInlineCategory(g.id)}>
                        Add
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setAddingInSection(null)}>
                        Cancel
                      </Button>
                    </div>
                  )}
                </Card>
              );
            })}

            {/* Income & Savings live in the same unified canvas (prefixes stay quiet under the hood) */}
            {(() => {
              const incColor = getGroupColor('income');
              const savColor = getGroupColor('savings');
              return (
                <>
                  <Card float={false} className="group/card space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      {renderGroupTitle('income', groupConfig.incomeLabel, incColor)}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAddingInSection('income');
                            setInlineCatName('');
                            setInlineCatAmount('');
                          }}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Category</span>
                        </button>
                        {incomeRows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleClearSection('income')}
                            title={`Clear all categories in ${groupConfig.incomeLabel}`}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-card-elevated hover:text-destructive group-hover/card:opacity-100 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {incomeRows.length === 0 ? (
                        <span className="text-xs text-muted-foreground/70">
                          No income categories yet — click + Category to add Salary, Freelance, etc.
                        </span>
                      ) : (
                        incomeRows.map((row) =>
                          renamingCategory === row.category ? (
                            <Input
                              key={row.category}
                              className="h-7 w-36 rounded-full px-3 text-xs font-medium"
                              value={renamingCategoryValue}
                              autoFocus
                              onChange={(e) => setRenamingCategoryValue(e.target.value)}
                              onBlur={() => void commitRenameCategory(row.category)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitRenameCategory(row.category);
                                else if (e.key === 'Escape') setRenamingCategory(null);
                              }}
                            />
                          ) : (
                            <span
                              key={row.category}
                              onDoubleClick={() => {
                                setRenamingCategory(row.category);
                                setRenamingCategoryValue(displayCategoryLabel(row.category));
                              }}
                              title="Double-click to rename"
                              style={{
                                color: incColor,
                                borderColor: `${incColor}45`,
                                backgroundColor: `${incColor}14`,
                              }}
                              className="group/chip inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                            >
                              <span>{displayCategoryLabel(row.category)}</span>
                              <Pencil
                                className="h-2.5 w-2.5 opacity-0 transition-opacity group-hover/chip:opacity-70"
                                onClick={() => {
                                  setRenamingCategory(row.category);
                                  setRenamingCategoryValue(displayCategoryLabel(row.category));
                                }}
                              />
                              <X
                                className="h-2.5 w-2.5 opacity-0 transition-opacity hover:text-destructive group-hover/chip:opacity-70"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteCategory(row.category);
                                }}
                              />
                            </span>
                          ),
                        )
                      )}
                    </div>
                    {addingInSection === 'income' && (
                      <div className="flex items-center gap-2 pt-1">
                        <Input
                          className="h-8 flex-1 text-xs"
                          placeholder="Income category (e.g. Salary, Bonus)"
                          value={inlineCatName}
                          autoFocus
                          onChange={(e) => setInlineCatName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitInlineCategory('income');
                            else if (e.key === 'Escape') setAddingInSection(null);
                          }}
                        />
                        <Button size="sm" onClick={() => void commitInlineCategory('income')}>
                          Add
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setAddingInSection(null)}>
                          Cancel
                        </Button>
                      </div>
                    )}
                  </Card>

                  <Card float={false} className="group/card space-y-3 p-4">
                    <div className="flex items-center justify-between gap-2">
                      {renderGroupTitle('savings', groupConfig.savingsLabel, savColor)}
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAddingInSection('savings');
                            setInlineCatName('');
                            setInlineCatAmount('');
                          }}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground cursor-pointer"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Category</span>
                        </button>
                        {savingsRows.length > 0 && (
                          <button
                            type="button"
                            onClick={() => void handleClearSection('savings')}
                            title={`Clear all categories in ${groupConfig.savingsLabel}`}
                            className="inline-flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground opacity-0 transition-opacity hover:bg-card-elevated hover:text-destructive group-hover/card:opacity-100 cursor-pointer"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {savingsRows.length === 0 ? (
                        <span className="text-xs text-muted-foreground/70">
                          No savings categories yet — click + Category to add Emergency Fund, etc.
                        </span>
                      ) : (
                        savingsRows.map((row) =>
                          renamingCategory === row.category ? (
                            <Input
                              key={row.category}
                              className="h-7 w-36 rounded-full px-3 text-xs font-medium"
                              value={renamingCategoryValue}
                              autoFocus
                              onChange={(e) => setRenamingCategoryValue(e.target.value)}
                              onBlur={() => void commitRenameCategory(row.category)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') void commitRenameCategory(row.category);
                                else if (e.key === 'Escape') setRenamingCategory(null);
                              }}
                            />
                          ) : (
                            <span
                              key={row.category}
                              onDoubleClick={() => {
                                setRenamingCategory(row.category);
                                setRenamingCategoryValue(displayCategoryLabel(row.category));
                              }}
                              title="Double-click to rename"
                              style={{
                                color: savColor,
                                borderColor: `${savColor}45`,
                                backgroundColor: `${savColor}14`,
                              }}
                              className="group/chip inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium"
                            >
                              <span>{displayCategoryLabel(row.category)}</span>
                              <Pencil
                                className="h-2.5 w-2.5 opacity-0 transition-opacity group-hover/chip:opacity-70"
                                onClick={() => {
                                  setRenamingCategory(row.category);
                                  setRenamingCategoryValue(displayCategoryLabel(row.category));
                                }}
                              />
                              <X
                                className="h-2.5 w-2.5 opacity-0 transition-opacity hover:text-destructive group-hover/chip:opacity-70"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleDeleteCategory(row.category);
                                }}
                              />
                            </span>
                          ),
                        )
                      )}
                    </div>
                    {addingInSection === 'savings' && (
                      <div className="flex items-center gap-2 pt-1">
                        <Input
                          className="h-8 flex-1 text-xs"
                          placeholder="Savings category (e.g. Emergency Fund)"
                          value={inlineCatName}
                          autoFocus
                          onChange={(e) => setInlineCatName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void commitInlineCategory('savings');
                            else if (e.key === 'Escape') setAddingInSection(null);
                          }}
                        />
                        <Button size="sm" onClick={() => void commitInlineCategory('savings')}>
                          Add
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setAddingInSection(null)}>
                          Cancel
                        </Button>
                      </div>
                    )}
                  </Card>
                </>
              );
            })()}
          </div>

          {renderLollipopAddGroup()}
        </div>
      ) : (
      <>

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
                <TableHead>
                  <div className="inline-flex items-center gap-2">
                    <span>Exceptions (Jan–Dec)</span>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMonths(true);
                        setEditing(null);
                      }}
                      title="Expand Jan–Dec"
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-accent hover:text-accent cursor-pointer font-mono text-xs leading-none"
                    >
                      +
                    </button>
                  </div>
                </TableHead>
              ) : (
                MONTH_LABELS.map((lbl, idx) => (
                  <TableHead
                    key={lbl}
                    className={cn(
                      'text-right',
                      QUARTER_END_MONTHS.has(MONTHS[idx]) && 'border-r',
                    )}
                  >
                    {idx === 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowMonths(false);
                          setEditing(null);
                        }}
                        title="Collapse Jan–Dec"
                        className="mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:border-accent hover:text-accent cursor-pointer font-mono text-[10px] leading-none"
                      >
                        −
                      </button>
                    )}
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

            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={colCount} className="px-3 py-1">
                {renderLollipopAddGroup()}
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
      </>
      )}

      <CategoryImportWizard
        open={importOpen}
        onOpenChange={setImportOpen}
        existingConfig={groupConfig}
        existingCategories={(plan?.rows ?? []).map((r) => r.category)}
        onImported={(msg) => {
          onNotify(msg);
          onDataChanged();
        }}
      />

      <Dialog open={clearAllOpen} onOpenChange={setClearAllOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Delete all categories?</DialogTitle>
          </DialogHeader>
          <p className="text-xs leading-relaxed text-muted-foreground">
            This archives all{' '}
            <span className="font-mono font-semibold text-foreground">
              {(plan?.rows ?? []).length}
            </span>{' '}
            active categories so you can start completely blank or import from a CSV. Your past
            transactions in the ledger remain untouched.
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setClearAllOpen(false)}
              disabled={clearingAll}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleClearAllCategories()}
              disabled={clearingAll}
            >
              {clearingAll ? 'Deleting…' : 'Delete all'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
