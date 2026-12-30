import React, { useEffect, useState } from 'react';
import { COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AccountDefinition, AccountKind } from '@mydas/sdk';
import { mydas } from '../api';

interface AccountsViewProps {
  refreshToken: number;
  onNotify: (msg: string) => void;
  onDataChanged: () => void;
}

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking / Bank',
  savings: 'Savings',
  credit_card: 'Credit Card',
  ewallet: 'E-Wallet',
  cash: 'Cash',
  investment: 'Investment',
  other: 'Other',
};

function slugifyAccountName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildAccountPath(kind: AccountKind, label: string): string {
  const slug = slugifyAccountName(label) || 'account';
  switch (kind) {
    case 'credit_card':
      return `liabilities:credit-card:${slug}`;
    case 'ewallet':
      return `assets:ewallet:${slug}`;
    case 'savings':
      return `assets:savings:${slug}`;
    case 'cash':
      return `assets:cash:${slug}`;
    case 'investment':
      return `assets:investment:${slug}`;
    case 'checking':
      return `assets:checking:${slug}`;
    default:
      return `assets:other:${slug}`;
  }
}

export const AccountsView: React.FC<AccountsViewProps> = ({
  refreshToken,
  onNotify,
  onDataChanged,
}) => {
  const [accounts, setAccounts] = useState<AccountDefinition[]>([]);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<AccountKind>('credit_card');
  const [currency, setCurrency] = useState('MYR');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      const res = await mydas.queryView<AccountDefinition>('v_accounts');
      if (active) setAccounts(res.rows);
    };
    void load();
    return () => {
      active = false;
    };
  }, [refreshToken]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    const accountPath = buildAccountPath(kind, cleanLabel);
    setSaving(true);
    try {
      const res = await mydas.write({
        kind: 'define_account',
        account: accountPath,
        label: cleanLabel,
        accountKind: kind,
        currency,
      });
      if (res.ok) {
        onNotify(`Added account: ${cleanLabel} (${accountPath})`);
        setLabel('');
        onDataChanged();
      } else {
        onNotify(`Error: ${res.error}`);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Accounts</h1>
          <div className="page-subtitle">
            Payment methods &amp; accounts · stored as append-only account_definition events ·
            v_accounts
          </div>
        </div>
      </div>

      <form onSubmit={handleAddAccount} className="card" style={{ marginBottom: 20 }}>
        <h2 className="card-title">Add Account / Payment Method</h2>
        <p className="card-subtitle">
          Define bank accounts, credit cards, e-wallets, or cash wallets to pick quickly in Quick
          Entry.
        </p>
        <div className="filter-bar" style={{ marginBottom: 0 }}>
          <input
            type="text"
            className="input"
            placeholder="e.g. Maybank Visa, Touch 'n Go"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            style={{ minWidth: 240 }}
            required
          />
          <select
            className="select"
            value={kind}
            onChange={(e) => setKind(e.target.value as AccountKind)}
            aria-label="Account type"
          >
            {(Object.keys(ACCOUNT_KIND_LABELS) as AccountKind[]).map((k) => (
              <option key={k} value={k}>
                {ACCOUNT_KIND_LABELS[k]}
              </option>
            ))}
          </select>
          <select
            className="select"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            aria-label="Currency"
          >
            {COMMON_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Adding…' : '+ Add Account'}
          </button>
        </div>
        {label.trim() && (
          <div className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 10 }}>
            Ledger path: {buildAccountPath(kind, label)}
          </div>
        )}
      </form>

      <div className="table-wrap">
        <table className="ledger-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Ledger Path</th>
              <th className="num">Currency</th>
            </tr>
          </thead>
          <tbody>
            {accounts.map((acc) => (
              <tr key={acc.account}>
                <td className="payee-cell">{acc.label}</td>
                <td>
                  <span className="tag-pill">{ACCOUNT_KIND_LABELS[acc.kind] ?? acc.kind}</span>
                </td>
                <td>{acc.account}</td>
                <td className="num">{acc.currency}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
