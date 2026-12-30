import React, { useEffect, useState } from 'react';
import type { Posting } from '@mydas/core';
import { COMMON_ACCOUNTS, COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AccountDefinition } from '@mydas/sdk';
import { mydas } from '../api';

interface QuickEntryModalProps {
  defaultCurrency: string;
  onClose: () => void;
  onSaved: (message: string) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export const QuickEntryModal: React.FC<QuickEntryModalProps> = ({
  defaultCurrency,
  onClose,
  onSaved,
}) => {
  const [date, setDate] = useState(todayIso());
  const [effectiveDate, setEffectiveDate] = useState(todayIso());
  const [effectiveTouched, setEffectiveTouched] = useState(false);

  const [payee, setPayee] = useState('');
  const [narration, setNarration] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [splitMode, setSplitMode] = useState(false);

  // Payment accounts loaded from v_accounts
  const [accounts, setAccounts] = useState<AccountDefinition[]>([]);

  // Simple mode fields
  const [categoryAccount, setCategoryAccount] = useState('expenses:food');
  const [offsetAccount, setOffsetAccount] = useState('assets:checking');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState(defaultCurrency);

  // Split mode postings
  const [postings, setPostings] = useState<Posting[]>([
    { account: 'expenses:food', amount: '', currency: defaultCurrency },
    { account: 'assets:checking', amount: '', currency: defaultCurrency },
  ]);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const res = await mydas.queryView<AccountDefinition>('v_accounts');
      if (!active || res.rows.length === 0) return;
      setAccounts(res.rows);
      setOffsetAccount(res.rows[0].account);
      setPostings((prev) =>
        prev.map((p, i) => (i === 1 ? { ...p, account: res.rows[0].account } : p)),
      );
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const handleDateChange = (nextDate: string) => {
    setDate(nextDate);
    if (!effectiveTouched) {
      setEffectiveDate(nextDate);
    }
  };

  const handlePostingChange = (idx: number, field: keyof Posting, value: string) => {
    setPostings((prev) => prev.map((p, i) => (i === idx ? { ...p, [field]: value } : p)));
  };

  const handleAddPosting = () => {
    setPostings((prev) => [
      ...prev,
      { account: 'expenses:', amount: '', currency: defaultCurrency },
    ]);
  };

  const handleRemovePosting = (idx: number) => {
    if (postings.length <= 1) return;
    setPostings((prev) => prev.filter((_, i) => i !== idx));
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
    } else {
      const cleanAmt = amount.trim();
      if (!/^\d+(?:\.\d+)?$/.test(cleanAmt) || Number(cleanAmt) <= 0) {
        setError('Enter a valid positive decimal amount (e.g. 24.50).');
        return;
      }
      const isIncome = categoryAccount.toLowerCase().startsWith('income:');
      finalPostings = isIncome
        ? [
            { account: categoryAccount.trim(), amount: `-${cleanAmt}`, currency },
            { account: offsetAccount.trim(), amount: cleanAmt, currency },
          ]
        : [
            { account: categoryAccount.trim(), amount: cleanAmt, currency },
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
      onSaved(`Recorded ${result.event.effectiveDate} · ${payee || categoryAccount}`);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="Quick Entry">
        <div className="modal-header">
          <h2 className="modal-title">Record Entry</h2>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Esc
          </button>
        </div>

        {error && <div className="error-banner">{error}</div>}

        <form onSubmit={handleSubmit}>
          <div className="form-grid">
            <div className="form-field">
              <label className="form-label" htmlFor="qe-date">
                Transaction Date
              </label>
              <input
                id="qe-date"
                type="date"
                className="input"
                value={date}
                onChange={(e) => handleDateChange(e.target.value)}
                required
              />
            </div>

            <div className="form-field">
              <label className="form-label" htmlFor="qe-effective-date">
                Effective Date (budget month)
              </label>
              <input
                id="qe-effective-date"
                type="date"
                className="input"
                value={effectiveDate}
                onChange={(e) => {
                  setEffectiveTouched(true);
                  setEffectiveDate(e.target.value);
                }}
                required
              />
            </div>

            <div className="form-field full">
              <label className="form-label" htmlFor="qe-payee">
                Payee
              </label>
              <input
                id="qe-payee"
                type="text"
                className="input"
                placeholder="Merchant or counterparty"
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                autoFocus
              />
            </div>

            <div className="form-field full">
              <label className="form-label" htmlFor="qe-narration">
                Narration
              </label>
              <input
                id="qe-narration"
                type="text"
                className="input"
                placeholder="Optional memo"
                value={narration}
                onChange={(e) => setNarration(e.target.value)}
              />
            </div>

            <div className="form-field full">
              <label className="form-label" htmlFor="qe-tags">
                Tags (comma-separated)
              </label>
              <input
                id="qe-tags"
                type="text"
                className="input"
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

          {!splitMode ? (
            <div className="form-grid">
              <div className="form-field">
                <label className="form-label" htmlFor="qe-cat">
                  Category
                </label>
                <input
                  id="qe-cat"
                  list="mydas-accounts"
                  className="input"
                  value={categoryAccount}
                  onChange={(e) => setCategoryAccount(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="qe-offset">
                  Account / Payment Method
                </label>
                <select
                  id="qe-offset"
                  className="select"
                  value={offsetAccount}
                  onChange={(e) => setOffsetAccount(e.target.value)}
                  required
                >
                  {accounts.length > 0 ? (
                    accounts.map((acc) => (
                      <option key={acc.account} value={acc.account}>
                        {acc.label} · {acc.currency}
                      </option>
                    ))
                  ) : (
                    <option value="assets:checking">Checking Account · MYR</option>
                  )}
                </select>
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="qe-amount">
                  Amount (exact decimal)
                </label>
                <input
                  id="qe-amount"
                  type="text"
                  inputMode="decimal"
                  className="input"
                  placeholder="24.50"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  required
                />
              </div>

              <div className="form-field">
                <label className="form-label" htmlFor="qe-cur">
                  Currency
                </label>
                <select
                  id="qe-cur"
                  className="select"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                >
                  {COMMON_CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : (
            <div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <span className="form-label">Postings (exact decimal strings)</span>
                <button type="button" className="btn btn-ghost" onClick={handleAddPosting}>
                  + Add line
                </button>
              </div>
              {postings.map((p, idx) => (
                <div key={idx} className="posting-row">
                  <input
                    list="mydas-accounts"
                    className="input"
                    placeholder="expenses:food"
                    value={p.account}
                    onChange={(e) => handlePostingChange(idx, 'account', e.target.value)}
                  />
                  <input
                    type="text"
                    className="input"
                    placeholder="-12.50"
                    value={p.amount}
                    onChange={(e) => handlePostingChange(idx, 'amount', e.target.value)}
                  />
                  <select
                    className="select"
                    value={p.currency}
                    onChange={(e) => handlePostingChange(idx, 'currency', e.target.value)}
                  >
                    {COMMON_CURRENCIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn btn-danger-ghost"
                    onClick={() => handleRemovePosting(idx)}
                    disabled={postings.length <= 1}
                    title="Remove posting"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="modal-footer">
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setSplitMode((s) => !s)}
            >
              {splitMode ? 'Use simple entry' : 'Split postings'}
            </button>
            <div style={{ display: 'flex', gap: 10 }}>
              <button type="button" className="btn" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Appending…' : 'Append to Ledger'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
