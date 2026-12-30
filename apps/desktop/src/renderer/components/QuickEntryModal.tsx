import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, List } from 'lucide-react';
import { subDecimal, toDecimal, type Posting } from '@mydas/core';
import { COMMON_ACCOUNTS, COMMON_CURRENCIES } from '@mydas/module-tracking';
import type {
  AccountDefinition,
  AnnualBudgetPlanResult,
  EntrySuggestion,
  FundSummaryRow,
} from '@mydas/sdk';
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
  savings: ['Emergency', 'Investments', 'General Fund'],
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

  const [accounts, setAccounts] = useState<AccountDefinition[]>([]);
  const [funds, setFunds] = useState<FundSummaryRow[]>([]);
  const [expenseSource, setExpenseSource] = useState<'budget' | 'fund'>('budget');
  const [selectedFund, setSelectedFund] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [owedEnabled, setOwedEnabled] = useState(false);
  const [myShare, setMyShare] = useState('');
  const [owedBy, setOwedBy] = useState('');
  const [ledgerCategories, setLedgerCategories] = useState<
    Record<'expenses' | 'income' | 'savings', string[]>
  >({ expenses: [], income: [], savings: [] });
  const [entryType, setEntryType] = useState<'expenses' | 'income' | 'savings' | 'transfer'>(
    'expenses',
  );
  const [categoryName, setCategoryName] = useState('');
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [offsetAccount, setOffsetAccount] = useState('assets:checking');
  const [transferToAccount, setTransferToAccount] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);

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
    if (entryType === 'transfer') return [];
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
    setExpenseSource('budget');
    setMoreOpen(false);
    setOwedEnabled(false);
    setMyShare('');
    setOwedBy('');
    setCurrency(defaultCurrency);
    const load = async () => {
      const [accRes, planRes, fundsRes] = await Promise.all([
        mydas.queryView<AccountDefinition>('v_accounts'),
        mydas.queryView<AnnualBudgetPlanResult>('v_annual_budget_plan', {
          year: today.slice(0, 4),
          currency: defaultCurrency,
        }),
        mydas.queryView<FundSummaryRow>('v_funds'),
      ]);
      if (!active) return;

      setFunds(fundsRes.rows);
      if (fundsRes.rows.length > 0) {
        setSelectedFund((prev) =>
          prev && fundsRes.rows.some((f) => f.fund === prev) ? prev : fundsRes.rows[0].fund,
        );
      }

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
    if (!open) {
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
    suggestion !== null &&
    suggestion.confidence < 0.85 &&
    (suggestion.source === 'classifier'
      ? suggestion.confidence >= 0.15
      : suggestion.confidence >= 0.45);

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!effectiveTouched) setEffectiveDate(nextDate);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    let finalPostings: Posting[];
    {
      const cleanAmt = amount.trim();
      if (!/^\d+(?:\.\d+)?$/.test(cleanAmt) || Number(cleanAmt) <= 0) {
        setError('Enter a valid positive decimal amount (e.g. 24.50).');
        return;
      }

      if (entryType === 'transfer') {
        const fromAcc = offsetAccount.trim();
        const toAcc = transferToAccount.trim();
        if (!fromAcc || !toAcc) {
          setError('Select both From and To accounts for a transfer.');
          return;
        }
        if (fromAcc === toAcc) {
          setError('From and To accounts must be different.');
          return;
        }
        finalPostings = [
          { account: toAcc, amount: cleanAmt, currency },
          { account: fromAcc, amount: `-${cleanAmt}`, currency },
        ];
      } else {
        if (!categoryName.trim()) {
          setError('Select or enter a category.');
          return;
        }
        const rawCat = categoryName.trim().toLowerCase().replace(/\s+/g, '-');
        const fullCategory = rawCat.includes(':') ? rawCat : `${entryType}:${rawCat}`;
        const isIncome = entryType === 'income' || fullCategory.startsWith('income:');

        if (!isIncome && entryType === 'expenses' && owedEnabled) {
          const cleanShare = myShare.trim() || '0';
          if (!/^\d+(?:\.\d+)?$/.test(cleanShare)) {
            setError('Enter a valid non-negative decimal for My Share (e.g. 50.00).');
            return;
          }
          const totalDec = toDecimal(cleanAmt);
          const shareDec = toDecimal(cleanShare);
          if (shareDec.gt(totalDec)) {
            setError('My Share cannot exceed the total amount paid.');
            return;
          }
          const owedAmt = subDecimal(cleanAmt, cleanShare, 2);
          if (Number(owedAmt) <= 0) {
            setError('Leave Owed to me off when you paid 100% of your own share.');
            return;
          }
          const owedSlug =
            owedBy
              .trim()
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, '-')
              .replace(/^-+|-+$/g, '') || 'others';

          finalPostings = [];
          if (shareDec.gt(0)) {
            finalPostings.push({ account: fullCategory, amount: shareDec.toFixed(2), currency });
          }
          finalPostings.push({
            account: `assets:receivable:${owedSlug}`,
            amount: owedAmt,
            currency,
          });
          finalPostings.push({
            account: offsetAccount.trim(),
            amount: `-${totalDec.toFixed(2)}`,
            currency,
          });
        } else {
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
      }
    }

    setSaving(true);
    try {
      const isFundDraw =
        entryType === 'expenses' && expenseSource === 'fund' && Boolean(selectedFund);
      const nextTags = [...tags];
      if (isFundDraw && !nextTags.includes('fund-draw')) nextTags.push('fund-draw');
      if (entryType === 'expenses' && owedEnabled && !nextTags.includes('receivable')) {
        nextTags.push('receivable');
      }
      if (entryType === 'transfer') {
        if (!nextTags.includes('transfer')) nextTags.push('transfer');
        const toLower = transferToAccount.trim().toLowerCase();
        const targetAcc = accounts.find((a) => a.account.toLowerCase() === toLower);
        if (
          (targetAcc?.kind === 'credit_card' || toLower.startsWith('liabilities:')) &&
          !nextTags.includes('card-payment')
        ) {
          nextTags.push('card-payment');
        }
      }
      const result = await mydas.write({
        kind: 'record_transaction',
        date,
        effectiveDate,
        payee: payee.trim() || undefined,
        narration: narration.trim() || undefined,
        tags: nextTags,
        postings: finalPostings,
        meta: isFundDraw ? { fund: selectedFund } : undefined,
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

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">Type</label>
                <Select
                  value={entryType}
                  onValueChange={(v) => {
                    const nextType = v as 'expenses' | 'income' | 'savings' | 'transfer';
                    setEntryType(nextType);
                    if (nextType === 'transfer') {
                      if (!transferToAccount) {
                        const fallback =
                          accounts.find((a) => a.account !== offsetAccount)?.account ??
                          funds[0]?.fund ??
                          '';
                        setTransferToAccount(fallback);
                      }
                      return;
                    }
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
                    <SelectItem value="transfer">Transfer / Pay Card</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {entryType === 'transfer' ? (
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">
                    To Account / Fund
                  </label>
                  <Select value={transferToAccount} onValueChange={setTransferToAccount}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select destination" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts
                        .filter((a) => a.account !== offsetAccount)
                        .map((acc) => (
                          <SelectItem key={acc.account} value={acc.account}>
                            {acc.label} · {acc.currency}
                          </SelectItem>
                        ))}
                      {funds.length > 0 && (
                        <>
                          <div className="my-1 border-t border-border px-2 pt-1.5 pb-0.5 font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                            Funds
                          </div>
                          {funds
                            .filter((f) => f.fund !== offsetAccount)
                            .map((f) => (
                              <SelectItem key={f.fund} value={f.fund}>
                                {formatCategoryLabel(f.fund)} · {f.currency}
                              </SelectItem>
                            ))}
                        </>
                      )}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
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
              )}

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  {entryType === 'transfer' ? 'From Account' : 'Account / Payment Method'}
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

          {/* Collapsible More Options (Fund, Owed to me, Narration, Tags) */}
          <div className="border-t border-border/60 pt-2.5">
            <button
              type="button"
              onClick={() => setMoreOpen((o) => !o)}
              className="flex w-full items-center justify-between rounded-[var(--radius-control)] px-1 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5">
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-editorial)] ${
                    moreOpen ? 'rotate-90' : ''
                  }`}
                />
                More options
                <span className="font-normal text-muted-foreground/70">
                  (Fund, Owed to me, Notes)
                </span>
              </span>
              {(expenseSource === 'fund' || owedEnabled || narration.trim() || tagsText.trim()) && (
                <span className="rounded-full bg-accent-subtle px-2 py-0.5 font-mono text-[10px] text-accent">
                  {[
                    expenseSource === 'fund' ? 'Fund' : null,
                    owedEnabled ? 'Owed' : null,
                    narration.trim() || tagsText.trim() ? 'Notes' : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              )}
            </button>

            {moreOpen && (
              <div className="mt-2.5 space-y-3 rounded-[var(--radius)] border border-border/70 bg-card-elevated/50 p-3">
                {entryType === 'expenses' && funds.length > 0 && (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground">
                        Paid From
                      </label>
                      <div className="inline-flex h-8 w-full items-center rounded-[var(--radius-control)] border border-border bg-card p-0.5">
                        <button
                          type="button"
                          onClick={() => setExpenseSource('budget')}
                          className={`flex-1 rounded-[calc(var(--radius-control)-2px)] py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            expenseSource === 'budget'
                              ? 'bg-accent text-accent-foreground'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Budget
                        </button>
                        <button
                          type="button"
                          onClick={() => setExpenseSource('fund')}
                          className={`flex-1 rounded-[calc(var(--radius-control)-2px)] py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            expenseSource === 'fund'
                              ? 'bg-accent text-accent-foreground'
                              : 'text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Fund
                        </button>
                      </div>
                    </div>

                    {expenseSource === 'fund' && (
                      <div className="space-y-1">
                        <label className="text-xs font-medium text-muted-foreground">
                          Draw From Fund
                        </label>
                        <Select value={selectedFund} onValueChange={setSelectedFund}>
                          <SelectTrigger className="bg-card">
                            <SelectValue placeholder="Choose fund" />
                          </SelectTrigger>
                          <SelectContent>
                            {funds.map((f) => (
                              <SelectItem key={`${f.fund}-${f.currency}`} value={f.fund}>
                                {f.label} · {f.balance} {f.currency}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                  </div>
                )}

                {entryType === 'expenses' && (
                  <div className="space-y-2 border-t border-border/50 pt-2.5">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
                      <input
                        type="checkbox"
                        checked={owedEnabled}
                        onChange={(e) => setOwedEnabled(e.target.checked)}
                      />
                      Someone owes me part of this
                    </label>

                    {owedEnabled && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div className="space-y-1">
                          <label
                            className="text-xs font-medium text-muted-foreground"
                            htmlFor="qe-my-share"
                          >
                            My Share ({currency})
                          </label>
                          <Input
                            id="qe-my-share"
                            inputMode="decimal"
                            className="bg-card font-mono tabular-nums"
                            placeholder="50.00"
                            value={myShare}
                            onChange={(e) => setMyShare(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <label
                            className="text-xs font-medium text-muted-foreground"
                            htmlFor="qe-owed-by"
                          >
                            Owed By (optional)
                          </label>
                          <Input
                            id="qe-owed-by"
                            className="bg-card"
                            placeholder="e.g. Alex, Friends"
                            value={owedBy}
                            onChange={(e) => setOwedBy(e.target.value)}
                          />
                        </div>
                        {amount.trim() &&
                          /^\d+(?:\.\d+)?$/.test(amount.trim()) &&
                          /^\d+(?:\.\d+)?$/.test(myShare.trim() || '0') &&
                          Number(myShare.trim() || '0') <= Number(amount.trim()) && (
                            <div className="col-span-2 font-mono text-[11px] text-muted-foreground">
                              Will record{' '}
                              <span className="font-medium text-foreground">
                                {subDecimal(amount.trim(), myShare.trim() || '0', 2)} {currency}
                              </span>{' '}
                              owed by {owedBy.trim() || 'Others'} (only{' '}
                              {(myShare.trim() || '0.00')} hits your budget).
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 border-t border-border/50 pt-2.5">
                  <div className="col-span-2 space-y-1">
                    <label
                      className="text-xs font-medium text-muted-foreground"
                      htmlFor="qe-narration"
                    >
                      Narration
                    </label>
                    <Input
                      id="qe-narration"
                      className="bg-card"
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
                      className="bg-card font-mono"
                      placeholder="coffee, work, recurring"
                      value={tagsText}
                      onChange={(e) => {
                        setTagsTouched(true);
                        setTagsText(e.target.value);
                      }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <div className="flex w-full justify-end gap-2">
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
