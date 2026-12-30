import React, { useEffect, useState } from 'react';
import type { LedgerEntryRow } from '@mydas/sdk';
import { mydas } from '../api';

interface TrackingViewProps {
  refreshToken: number;
  onOpenQuickEntry: () => void;
  onNotify: (msg: string) => void;
  onDataChanged: () => void;
}

const PAGE_SIZE = 25;

export const TrackingView: React.FC<TrackingViewProps> = ({
  refreshToken,
  onOpenQuickEntry,
  onNotify,
  onDataChanged,
}) => {
  const [rows, setRows] = useState<LedgerEntryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [includeVoided, setIncludeVoided] = useState(false);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      const res = await mydas.queryView<LedgerEntryRow>('v_ledger_entries', {
        search: search || undefined,
        account: accountFilter || undefined,
        includeVoided,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      });
      if (!active) return;
      setRows(res.rows);
      setTotal(res.total);
      setLoading(false);
    };
    void load();
    return () => {
      active = false;
    };
  }, [search, accountFilter, includeVoided, page, refreshToken]);

  const handleVoid = async (entry: LedgerEntryRow) => {
    const res = await mydas.write({
      kind: 'void_event',
      targetEventId: entry.eventId,
      effectiveDate: new Date().toISOString().slice(0, 10),
      reason: `Voided ${entry.payee || entry.primaryAccount}`,
    });
    if (res.ok) {
      onNotify(`Appended void for ${entry.eventId.slice(0, 10)}…`);
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Ledger</h1>
          <div className="page-subtitle">
            {total} {total === 1 ? 'entry' : 'entries'} · Append-only history · v_ledger_entries
          </div>
        </div>
        <div className="header-controls">
          <button type="button" className="btn btn-primary" onClick={onOpenQuickEntry}>
            + New Entry
          </button>
        </div>
      </div>

      <div className="filter-bar">
        <input
          type="text"
          className="input search-input"
          placeholder="Search payee, narration, tag, date…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        <input
          type="text"
          className="input"
          placeholder="Filter account (e.g. expenses:food)"
          value={accountFilter}
          onChange={(e) => {
            setAccountFilter(e.target.value);
            setPage(0);
          }}
        />
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={includeVoided}
            onChange={(e) => {
              setIncludeVoided(e.target.checked);
              setPage(0);
            }}
          />
          Show voided
        </label>
      </div>

      <div className="table-wrap">
        {loading && rows.length === 0 ? (
          <div className="empty-state">
            <p>Reading ledger…</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="empty-state">
            <h3>No entries yet</h3>
            <p>Press Ctrl+N (or Cmd+N) to record your first transaction.</p>
            <button type="button" className="btn btn-primary" onClick={onOpenQuickEntry}>
              + Record Entry
            </button>
          </div>
        ) : (
          <>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Payee</th>
                  <th>Account</th>
                  <th>Tags</th>
                  <th className="num">Amount</th>
                  <th style={{ width: 64 }} />
                </tr>
              </thead>
              <tbody>
                {rows.map((entry) => {
                  const isIncome = entry.primaryAccount.toLowerCase().startsWith('income:');
                  const isExpense = entry.primaryAccount.toLowerCase().startsWith('expenses:');
                  const displayAmt = isIncome
                    ? Math.abs(Number(entry.primaryAmount)).toFixed(2)
                    : isExpense
                      ? `-${Math.abs(Number(entry.primaryAmount)).toFixed(2)}`
                      : entry.primaryAmount;
                  const amtClass = isIncome
                    ? 'tone-positive'
                    : isExpense
                      ? 'tone-negative'
                      : '';
                  return (
                    <tr key={entry.eventId} className={entry.isVoided ? 'is-voided' : ''}>
                      <td>
                        {entry.effectiveDate}
                        {entry.date && entry.date !== entry.effectiveDate && (
                          <span className="narration-sub">tx {entry.date}</span>
                        )}
                      </td>
                      <td className="payee-cell">
                        {entry.payee || '—'}
                        {entry.narration && (
                          <span className="narration-sub">{entry.narration}</span>
                        )}
                      </td>
                      <td title={entry.postings.map((p) => `${p.account} ${p.amount} ${p.currency}`).join('\n')}>
                        {entry.primaryAccount}
                        {entry.postings.length > 2 && (
                          <span className="narration-sub">
                            split · {entry.postings.length} postings
                          </span>
                        )}
                      </td>
                      <td>
                        <div className="tag-list">
                          {entry.tags.map((t) => (
                            <span key={t} className="tag-pill">
                              {t}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className={`num ${amtClass}`}>
                        {displayAmt} {entry.primaryCurrency}
                      </td>
                      <td className="num">
                        {!entry.isVoided && entry.type === 'transaction' && (
                          <button
                            type="button"
                            className="btn btn-danger-ghost"
                            onClick={() => handleVoid(entry)}
                            title="Append void correction referencing this ULID"
                          >
                            Void
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>

            <div className="pagination-bar">
              <span>
                Page {page + 1} of {totalPages} · {total} total
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn"
                  disabled={page === 0}
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={page + 1 >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
