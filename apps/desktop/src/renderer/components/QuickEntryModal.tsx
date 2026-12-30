import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { List, Plus, X } from 'lucide-react';
import { findCurrencyImbalances, isValidDecimalString, type Posting } from '@mydas/core';
import { COMMON_ACCOUNTS, COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AccountDefinition, AnnualBudgetPlanResult, EntrySuggestion } from '@mydas/sdk';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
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
import { formatCategoryLabel } from '@/lib/utils';
import { mydas } from '../api';
import { PayeeAutocomplete, type AutocompleteOption } from './PayeeAutocomplete';

interface QuickEntryModalProps {
  open: boolean;
  defaultCurrency: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}

const DEFAULT_CATEGORIES: Record<'expenses' | 'income' | 'savings', string[]> = {
  expenses: [
    'Dining',
    'Food',
    'Groceries',
    'Health',
    'Housing',
    'Insurance',
    'Leisure',
    'Shopping',
    'Subscriptions',
    'Transport',
    'Travel',
    'Utilities',
  ],
  income: ['Bonus', 'Freelance', 'Salary'],
  savings: ['Emergency', 'Investments', 'Sinking Fund'],
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const QuickEntryModal: React.FC<QuickEntryModalProps> = ({
  open,
  defaultCurrency,
  onOpenChange,
  onSaved,
}) => {
  const [date, setDate] = useState(todayIso());
  const [effectiveDate, setEffectiveDate] = useState(todayIso());
  const [effectiveTouched, setEffectiveTouched] = useState(false);

  const [payee, setPayee] = useState('');
  const [narration, setNarration] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [splitMode, setSplitMode] = useState(false);

  const [accounts, setAccounts] = useState<AccountDefinition[]>([]);
  const [ledgerCategories, setLedgerCategories] = useState<
    Record<'expenses' | 'income' | 'savings', string[]>
  >({ expenses: [], income: [], savings: [] });
  const [entryType, setEntryType] = useState<'expenses' | 'income' | 'savings'>('expenses');
  const [categoryName, setCategoryName] = useState('');
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [offsetAccount, setOffsetAccount] = useState('assets:checking');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);

  const [postings, setPostings] = useState<Posting[]>([
    { account: 'expenses:food', amount: '', currency: defaultCurrency },
    { account: 'assets:checking', amount: '', currency: defaultCurrency },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [categoryTouched, setCategoryTouched] = useState(false);
  const [amountTouched, setAmountTouched] = useState(false);
  const [amountAutoFilled, setAmountAutoFilled] = useState(false);
  const [tagsTouched, setTagsTouched] = useState(false);
  const [accountTouched, setAccountTouched] = useState(false);
  const [suggestion, setSuggestion] = useState<EntrySuggestion | null>(null);
  const [payeeOptions, setPayeeOptions] = useState<AutocompleteOption[]>([]);
  const suggestSeqRef = useRef(0);
  const completeSeqRef = useRef(0);

  const categoryOptions = useMemo(() => {
    const merged = new Set<string>([
      ...DEFAULT_CATEGORIES[entryType],
      ...ledgerCategories[entryType],
    ]);
    if (categoryName.trim()) merged.add(categoryName.trim());
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  }, [entryType, ledgerCategories, categoryName]);

  const applyCategoryChoice = useCallback(
    (rawCategory: string, sug?: EntrySuggestion | null) => {
      const lower = rawCategory.trim().toLowerCase();
      if (lower.startsWith('income:')) {
        setEntryType('income');
      } else if (lower.startsWith('savings:') || lower.startsWith('funds:')) {
        setEntryType('savings');
      } else {
        setEntryType('expenses');
      }
      setCustomCategoryMode(false);
      setCategoryName(formatCategoryLabel(rawCategory));

      if (sug) {
        if (!amountTouched && (!amount.trim() || amountAutoFilled) && sug.suggestedAmount) {
          setAmount(sug.suggestedAmount);
          setAmountAutoFilled(true);
        }
        if (!tagsTouched && !tagsText.trim() && sug.tags.length > 0) {
          setTagsText(sug.tags.join(', '));
        }
        if (
          !accountTouched &&
          sug.account &&
          accounts.some((a) => a.account.toLowerCase() === sug.account!.toLowerCase())
        ) {
          const matched = accounts.find(
            (a) => a.account.toLowerCase() === sug.account!.toLowerCase(),
          );
          if (matched) {
            setOffsetAccount(matched.account);
            setCurrency(matched.currency);
          }
        }
      }
    },
    [accounts, accountTouched, amount, amountAutoFilled, amountTouched, tagsText, tagsTouched],
  );

  useEffect(() => {
    if (!open) return;
    let active = true;
    const today = todayIso();
    setError(null);
    setDate(today);
    setEffectiveDate(today);
    setEffectiveTouched(false);
    setSplitMode(false);
    setEntryType('expenses');
    setCategoryName('');
    setCustomCategoryMode(false);
    setCategoryTouched(false);
    setAmountTouched(false);
    setAmountAutoFilled(false);
    setTagsTouched(false);
    setAccountTouched(false);
    setSuggestion(null);
    setPayeeOptions([]);
    setCurrency(defaultCurrency);
    setPostings([
      { account: 'expenses:food', amount: '', currency: defaultCurrency },
      { account: 'assets:checking', amount: '', currency: defaultCurrency },
    ]);
    const load = async () => {
      const [accRes, planRes] = await Promise.all([
        mydas.queryView<AccountDefinition>('v_accounts'),
        mydas.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
          year: today.slice(0, 4),
          currency: defaultCurrency,
        }),
      ]);
      if (!active) return;

      const plan = planRes.rows[0];
      if (plan) {
        const next: Record<'expenses' | 'income' | 'savings', string[]> = {
          expenses: [],
          income: [],
          savings: [],
        };
        for (const row of plan.rows) {
          const label = formatCategoryLabel(row.category);
          if (label && !next[row.section].includes(label)) {
            next[row.section].push(label);
          }
        }
        setLedgerCategories(next);
      }

      if (accRes.rows.length > 0) {
        setAccounts(accRes.rows);
        setOffsetAccount(accRes.rows[0].account);
        setCurrency(accRes.rows[0].currency);
        setPostings((prev) =>
          prev.map((p, i) =>
            i === 1 ? { ...p, account: accRes.rows[0].account, currency: accRes.rows[0].currency } : p,
          ),
        );
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [open, defaultCurrency]);

  useEffect(() => {
    if (!open) {
      setPayeeOptions([]);
      return;
    }
    const seq = ++completeSeqRef.current;
    void mydas
      .completePayee(payee, 6)
      .then((rows) => {
        if (seq === completeSeqRef.current) setPayeeOptions(rows);
      })
      .catch(() => {
        if (seq === completeSeqRef.current) setPayeeOptions([]);
      });
  }, [open, payee]);

  useEffect(() => {
    if (!open || splitMode) {
      setSuggestion(null);
      return;
    }
    const cleanPayee = payee.trim();
    if (cleanPayee.length < 2) {
      setSuggestion(null);
      if (!categoryTouched) setCategoryName('');
      if (amountAutoFilled && !amountTouched) {
        setAmount('');
        setAmountAutoFilled(false);
      }
      return;
    }
    const seq = ++suggestSeqRef.current;
    const timer = window.setTimeout(() => {
      void mydas
        .suggestEntry({
          payee: cleanPayee,
          account: offsetAccount || undefined,
          amount: amount.trim() || undefined,
          date: effectiveDate || undefined,
        })
        .then((res) => {
          if (seq !== suggestSeqRef.current) return;
          if (!res) {
            setSuggestion(null);
            return;
          }
          const minDisplayConfidence = res.source === 'classifier' ? 0.15 : 0.45;
          if (res.confidence < minDisplayConfidence) {
            setSuggestion(null);
            return;
          }
          setSuggestion(res);
          // High confidence (>= 0.85): silently pre-fill untouched fields.
          if (res.confidence >= 0.85) {
            if (!categoryTouched || !categoryName.trim()) {
              const lower = res.category.trim().toLowerCase();
              if (lower.startsWith('income:')) setEntryType('income');
              else if (lower.startsWith('savings:') || lower.startsWith('funds:')) {
                setEntryType('savings');
              } else {
                setEntryType('expenses');
              }
              setCustomCategoryMode(false);
              setCategoryName(formatCategoryLabel(res.category));
            }
            if (!amountTouched && (!amount.trim() || amountAutoFilled) && res.suggestedAmount) {
              setAmount(res.suggestedAmount);
              setAmountAutoFilled(true);
            }
            if (!tagsTouched && !tagsText.trim() && res.tags.length > 0) {
              setTagsText(res.tags.join(', '));
            }
            if (!accountTouched && res.account) {
              const matched = accounts.find(
                (a) => a.account.toLowerCase() === res.account!.toLowerCase(),
              );
              if (matched) {
                setOffsetAccount(matched.account);
                setCurrency(matched.currency);
              }
            }
          }
        })
        .catch(() => {
          if (seq === suggestSeqRef.current) setSuggestion(null);
        });
    }, 120);

    return () => window.clearTimeout(timer);
  }, [
    open,
    splitMode,
    payee,
    amount,
    offsetAccount,
    effectiveDate,
    categoryName,
    categoryTouched,
    amountTouched,
    amountAutoFilled,
    tagsTouched,
    accountTouched,
    accounts,
    tagsText,
  ]);

  const showRankedPills =
    !splitMode &&
    suggestion !== null &&
    suggestion.confidence < 0.85 &&
    (suggestion.source === 'classifier'
      ? suggestion.confidence >= 0.15
      : suggestion.confidence >= 0.45);

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!effectiveTouched) setEffectiveDate(nextDate);
  };

  const handlePostingChange = (idx: number, field: keyof Posting, value: string) => {
    setPostings((prev) => prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    let finalPostings: Posting[];
    if (splitMode) {
      finalPostings = postings
        .map((p) => ({
          account: p.account.trim(),
          amount: p.amount.trim(),
          currency: p.currency.trim().toUpperCase(),
        }))
        .filter((p) => p.account.length > 0 && p.amount.length > 0);
      if (finalPostings.length === 0) {
        setError('Add at least one posting with an account and exact amount.');
        return;
      }
      if (
        finalPostings.length >= 2 &&
        finalPostings.every((p) => isValidDecimalString(p.amount))
      ) {
        const imbalances = findCurrencyImbalances(finalPostings);
        if (imbalances.length > 0) {
          setError(
            `Split postings must balance to 0.00 per currency (${imbalances
              .map((i) => `${i.currency}: ${i.residual}`)
              .join(', ')}).`,
          );
          return;
        }
      }
    } else {
      const cleanAmt = amount.trim();
      if (!/^\d+(?:\.\d+)?$/.test(cleanAmt) || Number(cleanAmt) <= 0) {
        setError('Enter a valid positive decimal amount (e.g. 24.50).');
        return;
      }
      if (!categoryName.trim()) {
        setError('Select or enter a category.');
        return;
      }
      const rawCat = categoryName.trim().toLowerCase().replace(/\s+/g, '-');
      const fullCategory = rawCat.includes(':') ? rawCat : `${entryType}:${rawCat}`;
      const isIncome = entryType === 'income' || fullCategory.startsWith('income:');
      finalPostings = isIncome
        ? [
            { account: fullCategory, amount: `-${cleanAmt}`, currency },
            { account: offsetAccount.trim(), amount: cleanAmt, currency },
          ]
        : [
            { account: fullCategory, amount: cleanAmt, currency },
            { account: offsetAccount.trim(), amount: `-${cleanAmt}`, currency },
          ];
    }

    setSaving(true);
    try {
      const result = await mydas.write({
        kind: 'record_transaction',
        date,
        effectiveDate,
        payee: payee.trim() || undefined,
        narration: narration.trim() || undefined,
        tags,
        postings: finalPostings,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const label = payee.trim() || formatCategoryLabel(finalPostings[0]?.account ?? categoryName);
      setPayee('');
      setNarration('');
      setTagsText('');
      setAmount('');
      onSaved(`Recorded ${result.event.effectiveDate} · ${label}`);
      onOpenChange(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Record Entry</DialogTitle>
        </DialogHeader>

        {error && (
          <div className="rounded-md border border-destructive/30 bg-outflow-subtle px-3 py-2 font-mono text-xs text-destructive">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-date">
                Transaction Date
              </label>
              <DatePicker id="qe-date" value={date} onChange={handleDateChange} />
            </div>

            <div className="space-y-1">
              <label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="qe-effective-date"
              >
                Effective Date (budget month)
              </label>
              <DatePicker
                id="qe-effective-date"
                value={effectiveDate}
                onChange={(next) => {
                  setEffectiveTouched(true);
                  setEffectiveDate(next);
                }}
              />
            </div>

            <div className="col-span-2 space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-payee">
                Payee / Details
              </label>
              <PayeeAutocomplete
                id="qe-payee"
                autoFocus
                value={payee}
                onChange={setPayee}
                options={payeeOptions}
                currency={currency}
                placeholder="Merchant or counterparty (Tab accepts ghost match)"
                onAcceptOption={(opt) => {
                  if (!splitMode) {
                    setCategoryTouched(true);
                    const lower = opt.category.trim().toLowerCase();
                    if (lower.startsWith('income:')) setEntryType('income');
                    else if (lower.startsWith('savings:') || lower.startsWith('funds:')) {
                      setEntryType('savings');
                    } else setEntryType('expenses');
                    setCustomCategoryMode(false);
                    setCategoryName(formatCategoryLabel(opt.category));
                    if (
                      !amountTouched &&
                      (!amount.trim() || amountAutoFilled) &&
                      opt.avgAmount > 0
                    ) {
                      setAmount(opt.avgAmount.toFixed(2));
                      setAmountAutoFilled(true);
                    }
                    if (!accountTouched && opt.account) {
                      const matched = accounts.find(
                        (a) => a.account.toLowerCase() === opt.account!.toLowerCase(),
                      );
                      if (matched) {
                        setOffsetAccount(matched.account);
                        setCurrency(matched.currency);
                      }
                    }
                    if (!tagsTouched && !tagsText.trim() && opt.tags && opt.tags.length > 0) {
                      setTagsText(opt.tags.join(', '));
                    }
                  } else {
                    const fmtAmt = opt.avgAmount > 0 ? opt.avgAmount.toFixed(2) : '';
                    const isIncome = opt.category.trim().toLowerCase().startsWith('income:');
                    setPostings((prev) =>
                      prev.map((p, i) => {
                        if (i === 0) {
                          const nextAmt =
                            !p.amount.trim() && fmtAmt
                              ? isIncome
                                ? `-${fmtAmt}`
                                : fmtAmt
                              : p.amount;
                          return { ...p, account: opt.category, amount: nextAmt };
                        }
                        if (i === 1 && !p.amount.trim() && fmtAmt) {
                          return {
                            ...p,
                            account: opt.account || p.account,
                            amount: isIncome ? fmtAmt : `-${fmtAmt}`,
                          };
                        }
                        return p;
                      }),
                    );
                  }
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Tab' &&
                    !e.shiftKey &&
                    showRankedPills &&
                    suggestion &&
                    suggestion.alternatives.length > 0
                  ) {
                    e.preventDefault();
                    setCategoryTouched(true);
                    applyCategoryChoice(suggestion.alternatives[0].category, suggestion);
                  } else if (e.altKey && showRankedPills && suggestion) {
                    const idx = Number(e.key) - 1;
                    if (idx >= 0 && idx < Math.min(3, suggestion.alternatives.length)) {
                      e.preventDefault();
                      setCategoryTouched(true);
                      applyCategoryChoice(suggestion.alternatives[idx].category, suggestion);
                    }
                  }
                }}
              />
            </div>
          </div>

          <datalist id="mydas-accounts">
            {COMMON_ACCOUNTS.map((acc) => (
              <option key={acc} value={acc} />
            ))}
            <option value="savings:emergency" />
            <option value="savings:investments" />
            <option value="funds:sinking" />
          </datalist>

          {!splitMode ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Type</label>
                <Select
                  value={entryType}
                  onValueChange={(v) => {
                    const nextType = v as 'expenses' | 'income' | 'savings';
                    setEntryType(nextType);
                    if (!customCategoryMode) {
                      const nextSet = new Set([
                        ...DEFAULT_CATEGORIES[nextType],
                        ...ledgerCategories[nextType],
                      ]);
                      if (!nextSet.has(categoryName)) {
                        setCategoryName('');
                      }
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="expenses">Expense</SelectItem>
                    <SelectItem value="income">Income</SelectItem>
                    <SelectItem value="savings">Savings</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-cat">
                    Category
                  </label>
                  {suggestion &&
                    suggestion.confidence >= 0.85 &&
                    (() => {
                      const suggestedLabel = formatCategoryLabel(suggestion.category);
                      const pct = Math.round(suggestion.confidence * 100);
                      const differs =
                        categoryName.trim().toLowerCase() !== suggestedLabel.toLowerCase();
                      return differs ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCategoryTouched(true);
                            applyCategoryChoice(suggestion.category, suggestion);
                          }}
                          className="rounded-full border border-accent/40 bg-accent-subtle px-2 py-0.5 font-mono text-[10px] text-inflow hover:border-accent cursor-pointer"
                        >
                          Apply: {suggestedLabel} · {pct}%
                        </button>
                      ) : (
                        <span className="rounded-full bg-accent-subtle px-2 py-0.5 font-mono text-[10px] text-inflow">
                          auto · {pct}%
                        </span>
                      );
                    })()}
                </div>
                {customCategoryMode ? (
                  <div className="flex items-center gap-1.5">
                    <Input
                      id="qe-cat"
                      placeholder="Custom category name"
                      value={categoryName}
                      autoFocus
                      onChange={(e) => {
                        setCategoryTouched(true);
                        setCategoryName(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.altKey && showRankedPills && suggestion) {
                          const idx = Number(e.key) - 1;
                          if (idx >= 0 && idx < Math.min(3, suggestion.alternatives.length)) {
                            e.preventDefault();
                            setCategoryTouched(true);
                            applyCategoryChoice(suggestion.alternatives[idx].category, suggestion);
                          }
                        }
                      }}
                      required
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="shrink-0"
                      title="Back to category list"
                      aria-label="Back to category list"
                      onClick={() => setCustomCategoryMode(false)}
                    >
                      <List className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : (
                  <Select
                    value={categoryName}
                    onValueChange={(val) => {
                      setCategoryTouched(true);
                      if (val === '__custom__') {
                        setCategoryName('');
                        setCustomCategoryMode(true);
                      } else {
                        setCategoryName(val);
                      }
                    }}
                  >
                    <SelectTrigger
                      id="qe-cat"
                      onKeyDown={(e) => {
                        if (e.altKey && showRankedPills && suggestion) {
                          const idx = Number(e.key) - 1;
                          if (idx >= 0 && idx < Math.min(3, suggestion.alternatives.length)) {
                            e.preventDefault();
                            setCategoryTouched(true);
                            applyCategoryChoice(suggestion.alternatives[idx].category, suggestion);
                          }
                        }
                      }}
                    >
                      <SelectValue placeholder="Select category" />
                    </SelectTrigger>
                    <SelectContent>
                      {categoryOptions.map((cat) => (
                        <SelectItem key={cat} value={cat}>
                          {cat}
                        </SelectItem>
                      ))}
                      <SelectItem value="__custom__">+ Custom category…</SelectItem>
                    </SelectContent>
                  </Select>
                )}
                {showRankedPills && suggestion && suggestion.alternatives.length > 0 && (
                  <div
                    className="flex flex-wrap gap-1.5 pt-1"
                    role="group"
                    aria-label="Suggested categories"
                  >
                    {suggestion.alternatives.slice(0, 3).map((alt, idx) => (
                      <button
                        key={alt.category}
                        type="button"
                        onClick={() => {
                          setCategoryTouched(true);
                          applyCategoryChoice(alt.category, suggestion);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card-elevated px-2.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:border-accent hover:bg-accent-subtle cursor-pointer"
                        title={`Press Alt+${idx + 1}${idx === 0 ? ' or Tab' : ''} to apply`}
                      >
                        <span className="font-mono text-[9.5px] text-muted-foreground">
                          {idx + 1}
                        </span>
                        <span>{formatCategoryLabel(alt.category)}</span>
                        <span className="font-mono text-[9.5px] text-muted-foreground">
                          {Math.round(alt.confidence * 100)}%
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Account / Payment Method
                </label>
                <Select
                  value={offsetAccount}
                  onValueChange={(val) => {
                    setAccountTouched(true);
                    setOffsetAccount(val);
                    const matched = accounts.find((a) => a.account === val);
                    if (matched) setCurrency(matched.currency);
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select account" />
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.length > 0 ? (
                      accounts.map((acc) => (
                        <SelectItem key={acc.account} value={acc.account}>
                          {acc.label} · {acc.currency}
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="assets:checking">Checking Account · MYR</SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-amount">
                  Amount (exact decimal)
                </label>
                <Input
                  id="qe-amount"
                  inputMode="decimal"
                  className="font-mono tabular-nums"
                  placeholder="24.50"
                  value={amount}
                  onChange={(e) => {
                    setAmountTouched(true);
                    setAmountAutoFilled(false);
                    setAmount(e.target.value);
                  }}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Currency</label>
                <Select value={currency} onValueChange={setCurrency}>
                  <SelectTrigger>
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
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-muted-foreground">
                  Postings (exact decimal strings)
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setPostings((prev) => [
                      ...prev,
                      { account: 'expenses:', amount: '', currency: defaultCurrency },
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add line
                </Button>
              </div>
              {postings.map((p, idx) => (
                <div key={idx} className="grid grid-cols-[1.5fr_0.9fr_0.65fr_auto] gap-2">
                  <Input
                    list="mydas-accounts"
                    className="font-mono"
                    placeholder="expenses:food"
                    value={p.account}
                    onChange={(e) => handlePostingChange(idx, 'account', e.target.value)}
                  />
                  <Input
                    className="font-mono tabular-nums"
                    placeholder="-12.50"
                    value={p.amount}
                    onChange={(e) => handlePostingChange(idx, 'amount', e.target.value)}
                  />
                  <Select
                    value={p.currency}
                    onValueChange={(v) => handlePostingChange(idx, 'currency', v)}
                  >
                    <SelectTrigger>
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
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={postings.length <= 1}
                    onClick={() => setPostings((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <X className="h-3.5 w-3.5 text-outflow" />
                  </Button>
                </div>
              ))}
              {(() => {
                const validSplit = postings.filter(
                  (p) => p.account.trim().length > 0 && isValidDecimalString(p.amount.trim()),
                );
                const splitImbalances =
                  validSplit.length >= 2
                    ? findCurrencyImbalances(
                        validSplit.map((p) => ({
                          account: p.account.trim(),
                          amount: p.amount.trim(),
                          currency: p.currency.trim().toUpperCase(),
                        })),
                      )
                    : [];
                if (splitImbalances.length === 0) return null;
                return (
                  <div className="rounded-md border border-caution/30 bg-caution-subtle px-3 py-1.5 font-mono text-[11px] text-caution">
                    Out of balance:{' '}
                    {splitImbalances.map((i) => `${i.currency} ${i.residual}`).join(' · ')}
                  </div>
                );
              })()}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3 border-t border-border/60 pt-3">
            <div className="col-span-2 space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-narration">
                Narration
              </label>
              <Input
                id="qe-narration"
                placeholder="Optional memo"
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
              />
            </div>

            <div className="col-span-2 space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-tags">
                Tags (comma-separated)
              </label>
              <Input
                id="qe-tags"
                className="font-mono"
                placeholder="coffee, work, recurring"
                value={tagsText}
                onChange={(e) => {
                  setTagsTouched(true);
                  setTagsText(e.target.value);
                }}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setSplitMode((s) => !s)}
            >
              {splitMode ? 'Use simple entry' : 'Split postings'}
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Appending…' : 'Append to Ledger'}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};
