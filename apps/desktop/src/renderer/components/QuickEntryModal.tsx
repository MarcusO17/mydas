import React, { useEffect, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { findCurrencyImbalances, isValidDecimalString, type Posting } from '@mydas/core';
import { COMMON_ACCOUNTS, COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AccountDefinition } from '@mydas/sdk';
import { Button } from '@/components/ui/button';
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

interface QuickEntryModalProps {
  open: boolean;
  defaultCurrency: string;
  onOpenChange: (open: boolean) => void;
  onSaved: (message: string) => void;
}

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
  const [entryType, setEntryType] = useState<'expenses' | 'income' | 'savings'>('expenses');
  const [categoryName, setCategoryName] = useState('Food');
  const [offsetAccount, setOffsetAccount] = useState('assets:checking');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);

  const [postings, setPostings] = useState<Posting[]>([
    { account: 'expenses:food', amount: '', currency: defaultCurrency },
    { account: 'assets:checking', amount: '', currency: defaultCurrency },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const today = todayIso();
    setError(null);
    setDate(today);
    setEffectiveDate(today);
    setEffectiveTouched(false);
    setSplitMode(false);
    setCurrency(defaultCurrency);
    setPostings([
      { account: 'expenses:food', amount: '', currency: defaultCurrency },
      { account: 'assets:checking', amount: '', currency: defaultCurrency },
    ]);
    const load = async () => {
      const res = await mydas.queryView<AccountDefinition>('v_accounts');
      if (!active || res.rows.length === 0) return;
      setAccounts(res.rows);
      setOffsetAccount(res.rows[0].account);
      setCurrency(res.rows[0].currency);
      setPostings((prev) =>
        prev.map((p, i) =>
          i === 1 ? { ...p, account: res.rows[0].account, currency: res.rows[0].currency } : p,
        ),
      );
    };
    void load();
    return () => {
      active = false;
    };
  }, [open, defaultCurrency]);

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
              <Input
                id="qe-date"
                type="date"
                className="font-mono"
                value={date}
                onChange={(e) => handleDateChange(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1">
              <label
                className="text-xs font-medium text-muted-foreground"
                htmlFor="qe-effective-date"
              >
                Effective Date (budget month)
              </label>
              <Input
                id="qe-effective-date"
                type="date"
                className="font-mono"
                value={effectiveDate}
                onChange={(e) => {
                  setEffectiveTouched(true);
                  setEffectiveDate(e.target.value);
                }}
                required
              />
            </div>

            <div className="col-span-2 space-y-1">
              <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-payee">
                Payee / Details
              </label>
              <Input
                id="qe-payee"
                placeholder="Merchant or counterparty"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                autoFocus
              />
            </div>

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
                onChange={(e) => setTagsText(e.target.value)}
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

          <datalist id="mydas-friendly-categories">
            <option value="Food" />
            <option value="Groceries" />
            <option value="Dining" />
            <option value="Housing" />
            <option value="Utilities" />
            <option value="Transport" />
            <option value="Insurance" />
            <option value="Subscriptions" />
            <option value="Leisure" />
            <option value="Shopping" />
            <option value="Health" />
            <option value="Travel" />
            <option value="Salary" />
            <option value="Freelance" />
            <option value="Emergency" />
            <option value="Investments" />
          </datalist>

          {!splitMode ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Type</label>
                <Select
                  value={entryType}
                  onValueChange={(v) => setEntryType(v as 'expenses' | 'income' | 'savings')}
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
                <label className="text-xs font-medium text-muted-foreground" htmlFor="qe-cat">
                  Category
                </label>
                <Input
                  id="qe-cat"
                  list="mydas-friendly-categories"
                  placeholder="e.g. Food, Groceries, Salary"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  required
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">
                  Account / Payment Method
                </label>
                <Select
                  value={offsetAccount}
                  onValueChange={(val) => {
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
                  onChange={(e) => setAmount(e.target.value)}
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
