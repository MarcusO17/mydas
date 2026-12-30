import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Copy,
  LayoutDashboard,
  Minus,
  Moon,
  PiggyBank,
  Plus,
  RefreshCw,
  Settings,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { mydas } from './api';
import { QuickEntryModal } from './components/QuickEntryModal';
import { BudgetingView } from './views/BudgetingView';
import { DashboardView } from './views/DashboardView';
import type { EnabledModules } from './views/ModulesView';
import { SettingsView } from './views/SettingsView';
import { TrackingView } from './views/TrackingView';

type ActiveTab = 'dashboard' | 'tracking' | 'budgeting' | 'settings';

const DEFAULT_MODULES: EnabledModules = {
  dashboard: true,
  budget: true,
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

function loadDefaultCurrency(): string {
  try {
    return window.localStorage.getItem('mydas.defaultCurrency') || 'MYR';
  } catch {
    return 'MYR';
  }
}

function loadTheme(): 'light' | 'dark' {
  try {
    const raw = window.localStorage.getItem('mydas.theme');
    if (raw === 'light' || raw === 'dark') return raw;
    return 'dark';
  } catch {
    return 'dark';
  }
}

function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7);
}

export const App: React.FC = () => {
  const [enabledModules, setEnabledModules] = useState<EnabledModules>(loadEnabledModules);
  const [tab, setTab] = useState<ActiveTab>('dashboard');
  const [period, setPeriod] = useState(currentPeriod());
  const [currency, setCurrency] = useState(loadDefaultCurrency);
  const [theme, setTheme] = useState<'light' | 'dark'>(loadTheme);
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [rebuilding, setRebuilding] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    const win = window.mydasWindow;
    if (!win) return;
    void win.isMaximized().then(setIsMaximized);
    return win.onMaximizedChange(setIsMaximized);
  }, []);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const bumpRefresh = useCallback(() => {
    setRefreshToken((n) => n + 1);
  }, []);

  const handleChangeCurrency = useCallback((nextCurrency: string) => {
    setCurrency(nextCurrency);
    try {
      window.localStorage.setItem('mydas.defaultCurrency', nextCurrency);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem('mydas.theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const handleToggleModule = useCallback((key: keyof EnabledModules) => {
    setEnabledModules((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        window.localStorage.setItem('mydas.enabledModules', JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (tab === 'dashboard' && !enabledModules.dashboard) setTab('tracking');
    if (tab === 'budgeting' && !enabledModules.budget) setTab('tracking');
  }, [tab, enabledModules]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setQuickEntryOpen(true);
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

  const navItems: Array<{ id: ActiveTab; label: string; icon: React.ReactNode; show: boolean }> = [
    {
      id: 'dashboard',
      label: 'Overview',
      icon: <LayoutDashboard className="h-4 w-4" strokeWidth={1.75} />,
      show: enabledModules.dashboard,
    },
    {
      id: 'tracking',
      label: 'Ledger',
      icon: <BookOpen className="h-4 w-4" strokeWidth={1.75} />,
      show: true,
    },
    {
      id: 'budgeting',
      label: 'Budget',
      icon: <PiggyBank className="h-4 w-4" strokeWidth={1.75} />,
      show: enabledModules.budget,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="h-4 w-4" strokeWidth={1.75} />,
      show: true,
    },
  ];

  const visibleNav = navItems.filter((item) => item.show);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top Floating Pill Navigation Bar (custom draggable title bar) */}
      <header className="app-drag flex shrink-0 items-center justify-between gap-4 px-5 pt-3.5 pb-3 select-none">
        <div className="flex items-center gap-2.5 min-w-[140px]">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-foreground text-sm font-bold">
            m
          </div>
          <span className="text-base font-semibold tracking-tight">mydas</span>
        </div>

        {/* Centered floating pill bar */}
        <nav
          aria-label="Primary"
          className="app-no-drag inline-flex items-center gap-1 rounded-full border border-border bg-card p-1"
        >
          {visibleNav.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={cn(
                  'rounded-full px-4 py-1.5 text-[13px] font-medium transition-all cursor-pointer',
                  active
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-card-elevated hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right circular utility & custom window controls */}
        <div className="app-no-drag flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={handleToggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={handleRebuildIndex}
            disabled={rebuilding}
            title="Rebuild SQLite index from data/ledger.jsonl"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', rebuilding && 'animate-spin')} strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => setQuickEntryOpen(true)}
            title="Quick Entry (Ctrl+N)"
            className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-accent-foreground transition-opacity hover:opacity-90 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>

          <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />

          <button
            type="button"
            onClick={() => void window.mydasWindow?.minimize()}
            title="Minimize"
            aria-label="Minimize window"
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => void window.mydasWindow?.toggleMaximize().then(setIsMaximized)}
            title={isMaximized ? 'Restore' : 'Maximize'}
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-card-elevated hover:text-foreground cursor-pointer"
          >
            {isMaximized ? (
              <Copy className="h-3 w-3" strokeWidth={1.75} />
            ) : (
              <Square className="h-3 w-3" strokeWidth={1.75} />
            )}
          </button>
          <button
            type="button"
            onClick={() => void window.mydasWindow?.close()}
            title="Close"
            aria-label="Close window"
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-destructive hover:text-destructive-foreground cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Body: Slim Left Floating Icon Rail + Scrollable Bento Canvas */}
      <div className="flex min-h-0 flex-1 gap-4 px-5 pb-5">
        <aside className="flex w-14 shrink-0 flex-col items-center justify-between py-1">
          <div className="flex flex-col items-center gap-1.5 rounded-full border border-border bg-card p-1.5">
            {visibleNav.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={cn(
                    'flex h-10 w-10 items-center justify-center rounded-full transition-colors cursor-pointer',
                    active
                      ? 'bg-accent text-accent-foreground'
                      : 'text-muted-foreground hover:bg-card-elevated hover:text-foreground',
                  )}
                >
                  {item.icon}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setQuickEntryOpen(true)}
            title="Record Entry (Ctrl+N)"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground transition-colors hover:bg-accent hover:text-accent-foreground hover:border-accent cursor-pointer"
          >
            <Plus className="h-4 w-4" strokeWidth={2} />
          </button>
        </aside>

        <main className="min-w-0 flex-1 overflow-y-auto pr-1">
          <div className="mx-auto max-w-7xl">
            {tab === 'dashboard' && enabledModules.dashboard && (
              <DashboardView
                period={period}
                onChangePeriod={setPeriod}
                currency={currency}
                onChangeCurrency={handleChangeCurrency}
                refreshToken={refreshToken}
                onOpenQuickEntry={() => setQuickEntryOpen(true)}
                onNavigate={(target) => setTab(target)}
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
                defaultYear={period.slice(0, 4)}
                currency={currency}
                onChangeCurrency={handleChangeCurrency}
                refreshToken={refreshToken}
                onNotify={notify}
                onDataChanged={bumpRefresh}
              />
            )}
            {tab === 'settings' && (
              <SettingsView
                currency={currency}
                onChangeCurrency={handleChangeCurrency}
                theme={theme}
                onToggleTheme={handleToggleTheme}
                enabledModules={enabledModules}
                onToggleModule={handleToggleModule}
                refreshToken={refreshToken}
                rebuilding={rebuilding}
                onRebuildIndex={handleRebuildIndex}
                onNotify={notify}
                onDataChanged={bumpRefresh}
              />
            )}
          </div>
        </main>
      </div>

      <QuickEntryModal
        open={quickEntryOpen}
        defaultCurrency={currency}
        onOpenChange={setQuickEntryOpen}
        onSaved={(msg) => {
          notify(msg);
          bumpRefresh();
        }}
      />

      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-6 z-50 rounded-full border border-border bg-card-elevated px-4 py-2 font-mono text-xs text-foreground shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
};
