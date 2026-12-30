import React, { useCallback, useEffect, useState } from 'react';
import { mydas } from './api';
import { QuickEntryModal } from './components/QuickEntryModal';
import { AccountsView } from './views/AccountsView';
import { BudgetingView } from './views/BudgetingView';
import { DashboardView } from './views/DashboardView';
import { ModulesView, type EnabledModules } from './views/ModulesView';
import { TrackingView } from './views/TrackingView';

type ActiveTab = 'dashboard' | 'tracking' | 'budgeting' | 'accounts' | 'modules';

const DEFAULT_MODULES: EnabledModules = {
  dashboard: true,
  budget: true,
  rule503020: true,
};

function loadEnabledModules(): EnabledModules {
  try {
    const raw = window.localStorage.getItem('mydas.enabledModules');
    if (!raw) return DEFAULT_MODULES;
    return { ...DEFAULT_MODULES, ...(JSON.parse(raw) as Partial<EnabledModules>) };
  } catch {
    return DEFAULT_MODULES;
  }
}

function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7);
}

export const App: React.FC = () => {
  const [enabledModules, setEnabledModules] = useState<EnabledModules>(loadEnabledModules);
  const [tab, setTab] = useState<ActiveTab>('dashboard');
  const [period, setPeriod] = useState(currentPeriod());
  const [currency, setCurrency] = useState('MYR');
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [rebuilding, setRebuilding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const bumpRefresh = useCallback(() => {
    setRefreshToken((n) => n + 1);
  }, []);

  const handleToggleModule = useCallback(
    (key: keyof EnabledModules) => {
      setEnabledModules((prev) => {
        const next = { ...prev, [key]: !prev[key] };
        try {
          window.localStorage.setItem('mydas.enabledModules', JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    },
    [],
  );

  // If the user disables the currently open module tab, fall back to Ledger (always on).
  useEffect(() => {
    if (tab === 'dashboard' && !enabledModules.dashboard) setTab('tracking');
    if (tab === 'budgeting' && !enabledModules.budget) setTab('tracking');
  }, [tab, enabledModules]);

  // Global keyboard shortcuts: Cmd/Ctrl + N opens Quick Entry, Escape closes modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickEntryOpen(true);
      } else if (e.key === 'Escape') {
        setQuickEntryOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleRebuildIndex = async () => {
    setRebuilding(true);
    try {
      const res = await mydas.rebuildIndex();
      notify(
        `Index rebuilt: ${res.eventCount} events, ${res.postingCount} postings (${res.durationMs}ms)`,
      );
      bumpRefresh();
    } catch (err) {
      notify(`Rebuild failed: ${(err as Error).message}`);
    } finally {
      setRebuilding(false);
    }
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="brand">
            <h1 className="brand-mark">mydas</h1>
            <div className="brand-sub">Personal Ledger</div>
          </div>

          <nav className="nav-list" aria-label="Primary">
            {enabledModules.dashboard && (
              <button
                type="button"
                className={`nav-item ${tab === 'dashboard' ? 'active' : ''}`}
                onClick={() => setTab('dashboard')}
              >
                <span>Dashboard</span>
              </button>
            )}
            <button
              type="button"
              className={`nav-item ${tab === 'tracking' ? 'active' : ''}`}
              onClick={() => setTab('tracking')}
            >
              <span>Ledger</span>
            </button>
            {enabledModules.budget && (
              <button
                type="button"
                className={`nav-item ${tab === 'budgeting' ? 'active' : ''}`}
                onClick={() => setTab('budgeting')}
              >
                <span>Budget</span>
              </button>
            )}
            <button
              type="button"
              className={`nav-item ${tab === 'accounts' ? 'active' : ''}`}
              onClick={() => setTab('accounts')}
            >
              <span>Accounts</span>
            </button>
            <button
              type="button"
              className={`nav-item ${tab === 'modules' ? 'active' : ''}`}
              onClick={() => setTab('modules')}
            >
              <span>Modules</span>
            </button>
          </nav>

          <div style={{ marginTop: 20 }}>
            <button
              type="button"
              className="btn btn-primary"
              style={{ width: '100%' }}
              onClick={() => setQuickEntryOpen(true)}
            >
              + Quick Entry <span style={{ opacity: 0.7 }}>^N</span>
            </button>
          </div>
        </div>

        <div className="sidebar-footer">
          <div className="ledger-status">
            data/ledger.jsonl
            <br />
            data/index.sqlite
          </div>
          <button
            type="button"
            className="btn"
            style={{ width: '100%' }}
            onClick={handleRebuildIndex}
            disabled={rebuilding}
          >
            {rebuilding ? 'Rebuilding…' : 'Rebuild Index'}
          </button>
        </div>
      </aside>

      <main className="main-area">
        {tab === 'dashboard' && enabledModules.dashboard && (
          <DashboardView
            period={period}
            onChangePeriod={setPeriod}
            currency={currency}
            onChangeCurrency={setCurrency}
            refreshToken={refreshToken}
            onOpenQuickEntry={() => setQuickEntryOpen(true)}
          />
        )}
        {tab === 'tracking' && (
          <TrackingView
            refreshToken={refreshToken}
            onOpenQuickEntry={() => setQuickEntryOpen(true)}
            onNotify={notify}
            onDataChanged={bumpRefresh}
          />
        )}
        {tab === 'budgeting' && enabledModules.budget && (
          <BudgetingView
            period={period}
            onChangePeriod={setPeriod}
            currency={currency}
            onChangeCurrency={setCurrency}
            refreshToken={refreshToken}
            showRule503020={enabledModules.rule503020}
            onNotify={notify}
            onDataChanged={bumpRefresh}
          />
        )}
        {tab === 'accounts' && (
          <AccountsView
            refreshToken={refreshToken}
            onNotify={notify}
            onDataChanged={bumpRefresh}
          />
        )}
        {tab === 'modules' && (
          <ModulesView enabled={enabledModules} onToggle={handleToggleModule} />
        )}
      </main>

      {quickEntryOpen && (
        <QuickEntryModal
          defaultCurrency={currency}
          onClose={() => setQuickEntryOpen(false)}
          onSaved={(msg) => {
            notify(msg);
            bumpRefresh();
          }}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
};
