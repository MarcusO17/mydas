import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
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
  Wallet,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { mydas } from './api';
import mydasLogoUrl from './assets/brand/mydas-logo.png';
import { QuickEntryModal } from './components/QuickEntryModal';
import { BudgetingView } from './views/BudgetingView';
import { DashboardView } from './views/DashboardView';
import type { EnabledModules } from './views/ModulesView';
import { SettingsView } from './views/SettingsView';
import { TrackingView } from './views/TrackingView';
import { WalletView } from './views/WalletView';

type ActiveTab = 'dashboard' | 'tracking' | 'budgeting' | 'wallet' | 'settings';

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

function loadIncludeRollover(): boolean {
  try {
    return window.localStorage.getItem('mydas.sankeyIncludeRollover') === '1';
  } catch {
    return false;
  }
}

function currentPeriod(): string {
  return new Date().toISOString().slice(0, 7);
}

const PAGE_OUT_MS = 110;
const PAGE_IN_SETTLE_MS = 340;
const TOAST_VISIBLE_MS = 3000;
const TOAST_EXIT_MS = 180;

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export const App: React.FC = () => {
  const [enabledModules, setEnabledModules] = useState<EnabledModules>(loadEnabledModules);
  const [tab, setTab] = useState<ActiveTab>('dashboard');
  const [renderedTab, setRenderedTab] = useState<ActiveTab>('dashboard');
  const [pagePhase, setPagePhase] = useState<'idle' | 'exiting' | 'entering'>('entering');
  const [period, setPeriod] = useState(currentPeriod());
  const [currency, setCurrency] = useState(loadDefaultCurrency);
  const [theme, setTheme] = useState<'light' | 'dark'>(loadTheme);
  const [includeRollover, setIncludeRollover] = useState<boolean>(loadIncludeRollover);
  const [quickEntryOpen, setQuickEntryOpen] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const [rebuilding, setRebuilding] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [toast, setToast] = useState<{ message: string; closing: boolean } | null>(null);

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const swapTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const toastHideTimerRef = useRef<number | null>(null);
  const toastClearTimerRef = useRef<number | null>(null);

  const topNavRef = useRef<HTMLElement | null>(null);
  const topNavItemRefs = useRef<Partial<Record<ActiveTab, HTMLButtonElement | null>>>({});
  const [topPill, setTopPill] = useState<{ x: number; w: number; ready: boolean }>({
    x: 0,
    w: 0,
    ready: false,
  });
  const topPillMountedRef = useRef(false);

  const railNavRef = useRef<HTMLDivElement | null>(null);
  const railNavItemRefs = useRef<Partial<Record<ActiveTab, HTMLButtonElement | null>>>({});
  const [railPill, setRailPill] = useState<{ y: number; h: number; ready: boolean }>({
    y: 0,
    h: 0,
    ready: false,
  });
  const railPillMountedRef = useRef(false);

  const navigateTab = useCallback(
    (nextTab: ActiveTab) => {
      if (nextTab === tab) return;
      setTab(nextTab);

      if (swapTimerRef.current !== null) {
        window.clearTimeout(swapTimerRef.current);
        swapTimerRef.current = null;
      }
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }

      if (prefersReducedMotion()) {
        setRenderedTab(nextTab);
        if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
        setPagePhase('idle');
        return;
      }

      setPagePhase('exiting');
      swapTimerRef.current = window.setTimeout(() => {
        swapTimerRef.current = null;
        setRenderedTab(nextTab);
        if (mainScrollRef.current) mainScrollRef.current.scrollTop = 0;
        setPagePhase('entering');
        settleTimerRef.current = window.setTimeout(() => {
          settleTimerRef.current = null;
          setPagePhase('idle');
        }, PAGE_IN_SETTLE_MS);
      }, PAGE_OUT_MS);
    },
    [tab],
  );

  useEffect(() => {
    const initialSettle = window.setTimeout(() => {
      setPagePhase((p) => (p === 'entering' ? 'idle' : p));
    }, PAGE_IN_SETTLE_MS);
    return () => {
      window.clearTimeout(initialSettle);
      if (swapTimerRef.current !== null) window.clearTimeout(swapTimerRef.current);
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      if (toastHideTimerRef.current !== null) window.clearTimeout(toastHideTimerRef.current);
      if (toastClearTimerRef.current !== null) window.clearTimeout(toastClearTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const win = window.mydasWindow;
    if (!win) return;
    void win.isMaximized().then(setIsMaximized);
    return win.onMaximizedChange(setIsMaximized);
  }, []);

  const notify = useCallback((message: string) => {
    if (toastHideTimerRef.current !== null) window.clearTimeout(toastHideTimerRef.current);
    if (toastClearTimerRef.current !== null) window.clearTimeout(toastClearTimerRef.current);
    setToast({ message, closing: false });
    toastHideTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev && prev.message === message ? { ...prev, closing: true } : prev));
      toastClearTimerRef.current = window.setTimeout(() => {
        setToast((prev) => (prev && prev.message === message ? null : prev));
      }, TOAST_EXIT_MS);
    }, TOAST_VISIBLE_MS);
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

  const handleToggleRollover = useCallback(() => {
    setIncludeRollover((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mydas.sankeyIncludeRollover', next ? '1' : '0');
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
    if (tab === 'dashboard' && !enabledModules.dashboard) navigateTab('tracking');
    if (tab === 'budgeting' && !enabledModules.budget) navigateTab('tracking');
  }, [tab, enabledModules, navigateTab]);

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
      label: 'Categories',
      icon: <PiggyBank className="h-4 w-4" strokeWidth={1.75} />,
      show: enabledModules.budget,
    },
    {
      id: 'wallet',
      label: 'Wallet',
      icon: <Wallet className="h-4 w-4" strokeWidth={1.75} />,
      show: true,
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: <Settings className="h-4 w-4" strokeWidth={1.75} />,
      show: true,
    },
  ];

  const visibleNav = navItems.filter((item) => item.show);
  const visibleNavKey = visibleNav.map((i) => i.id).join(',');

  useLayoutEffect(() => {
    const measureTop = () => {
      const btn = topNavItemRefs.current[tab];
      if (!btn) return;
      const animate = topPillMountedRef.current;
      topPillMountedRef.current = true;
      setTopPill({ x: btn.offsetLeft, w: btn.offsetWidth, ready: animate });
    };
    const measureRail = () => {
      const btn = railNavItemRefs.current[tab];
      if (!btn) return;
      const animate = railPillMountedRef.current;
      railPillMountedRef.current = true;
      setRailPill({ y: btn.offsetTop, h: btn.offsetHeight, ready: animate });
    };

    measureTop();
    measureRail();

    const observer = new ResizeObserver(() => {
      measureTop();
      measureRail();
    });
    if (topNavRef.current) observer.observe(topNavRef.current);
    if (railNavRef.current) observer.observe(railNavRef.current);
    return () => observer.disconnect();
  }, [tab, visibleNavKey]);

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Top Floating Pill Navigation Bar (custom draggable title bar) */}
      <header className="app-drag grid shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 pt-3.5 pb-3 select-none">
        <div className="flex items-center gap-2.5 justify-self-start">
          <div className="-my-1.5 flex h-12 w-12 items-center justify-center overflow-visible">
            <img
              src={mydasLogoUrl}
              alt="mydas logo"
              draggable={false}
              className="h-12 w-12 origin-center scale-[1.35] object-contain -translate-y-1 drop-shadow-[0_2px_10px_rgba(218,165,32,0.34)] transition-transform duration-200 ease-[var(--ease-editorial)] hover:scale-[1.45]"
            />
          </div>
          <span className="text-lg font-semibold tracking-tight">mydas</span>
        </div>

        {/* Centered floating pill bar with sliding active indicator */}
        <nav
          ref={topNavRef}
          aria-label="Primary"
          className="app-no-drag relative inline-flex items-center gap-1 justify-self-center rounded-full border border-border bg-card p-1"
        >
          {topPill.w > 0 && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-full bg-accent shadow-[var(--shadow-accent-glow)]"
              style={{
                width: `${topPill.w}px`,
                transform: `translate3d(${topPill.x}px, 0, 0)`,
                transition: topPill.ready
                  ? 'transform var(--duration-state) var(--ease-editorial), width var(--duration-state) var(--ease-editorial)'
                  : 'none',
              }}
            />
          )}
          {visibleNav.map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  topNavItemRefs.current[item.id] = el;
                }}
                type="button"
                onClick={() => navigateTab(item.id)}
                className={cn(
                  'relative z-10 rounded-full px-4 py-1.5 text-[13px] font-medium transition-[color,transform] duration-200 ease-[var(--ease-editorial)] active:scale-[0.96] cursor-pointer',
                  active
                    ? 'text-accent-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Right circular utility & custom window controls */}
        <div className="app-no-drag flex items-center justify-end gap-1.5 justify-self-end">
          <button
            type="button"
            onClick={handleToggleTheme}
            title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            className="group flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-all duration-200 ease-[var(--ease-editorial)] hover:-translate-y-0.5 hover:scale-105 hover:border-border-strong hover:bg-card-elevated hover:text-foreground active:translate-y-0 active:scale-95 cursor-pointer"
          >
            {theme === 'dark' ? (
              <Sun
                className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-editorial)] group-hover:rotate-12"
                strokeWidth={1.75}
              />
            ) : (
              <Moon
                className="h-3.5 w-3.5 transition-transform duration-200 ease-[var(--ease-editorial)] group-hover:-rotate-12"
                strokeWidth={1.75}
              />
            )}
          </button>
          <button
            type="button"
            onClick={handleRebuildIndex}
            disabled={rebuilding}
            title="Rebuild SQLite index from data/ledger.jsonl"
            className="group flex h-8 w-8 items-center justify-center rounded-full border border-border bg-card text-muted-foreground transition-all duration-200 ease-[var(--ease-editorial)] hover:-translate-y-0.5 hover:scale-105 hover:border-border-strong hover:bg-card-elevated hover:text-foreground active:translate-y-0 active:scale-95 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw
              className={cn(
                'h-3.5 w-3.5 transition-transform duration-300 ease-[var(--ease-editorial)]',
                rebuilding ? 'animate-spin' : 'group-hover:rotate-45',
              )}
              strokeWidth={1.75}
            />
          </button>
          <button
            type="button"
            onClick={() => setQuickEntryOpen(true)}
            title="Quick Entry (Ctrl+N)"
            className="group inline-flex h-8 items-center rounded-full bg-accent px-2.5 text-accent-foreground transition-all duration-[240ms] ease-[var(--ease-editorial)] hover:-translate-y-0.5 hover:px-3.5 hover:shadow-[var(--shadow-accent-glow)] active:translate-y-0 active:scale-95 cursor-pointer"
          >
            <Plus
              className="h-3.5 w-3.5 shrink-0 transition-transform duration-[240ms] ease-[var(--ease-editorial)] group-hover:rotate-90"
              strokeWidth={2.2}
            />
            <span className="grid grid-cols-[0fr] overflow-hidden transition-[grid-template-columns,margin] duration-[240ms] ease-[var(--ease-editorial)] group-hover:ml-1.5 group-hover:grid-cols-[1fr]">
              <span className="min-w-0 whitespace-nowrap text-[12px] font-semibold">
                New Entry
              </span>
            </span>
          </button>

          <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />

          <button
            type="button"
            onClick={() => void window.mydasWindow?.minimize()}
            title="Minimize"
            aria-label="Minimize window"
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-card-elevated hover:text-foreground active:scale-90 cursor-pointer"
          >
            <Minus className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
          <button
            type="button"
            onClick={() => void window.mydasWindow?.toggleMaximize().then(setIsMaximized)}
            title={isMaximized ? 'Restore' : 'Maximize'}
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-card-elevated hover:text-foreground active:scale-90 cursor-pointer"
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
            className="flex h-8 w-8 items-center justify-center rounded-full text-muted-foreground transition-all duration-150 hover:bg-destructive hover:text-destructive-foreground active:scale-90 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </header>

      {/* Body: Slim Left Floating Icon Rail + Scrollable Bento Canvas */}
      <div className="flex min-h-0 flex-1 gap-4 px-5 pb-5">
        <aside className="flex w-14 shrink-0 flex-col items-center justify-between py-1">
          <div
            ref={railNavRef}
            className="relative flex flex-col items-center gap-1.5 rounded-full border border-border bg-card p-1.5"
          >
            {railPill.h > 0 && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-1.5 h-10 w-10 rounded-full bg-accent shadow-[var(--shadow-accent-glow)]"
                style={{
                  transform: `translate3d(0, ${railPill.y}px, 0)`,
                  transition: railPill.ready
                    ? 'transform var(--duration-state) var(--ease-editorial)'
                    : 'none',
                }}
              />
            )}
            {visibleNav.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    railNavItemRefs.current[item.id] = el;
                  }}
                  type="button"
                  onClick={() => navigateTab(item.id)}
                  title={item.label}
                  aria-label={item.label}
                  className={cn(
                    'relative z-10 flex h-10 w-10 items-center justify-center rounded-full transition-[color,transform] duration-200 ease-[var(--ease-editorial)] active:scale-95 cursor-pointer',
                    active
                      ? 'text-accent-foreground'
                      : 'text-muted-foreground hover:scale-105 hover:text-foreground',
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
            className="group flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground transition-all duration-[220ms] ease-[var(--ease-editorial)] hover:-translate-y-0.5 hover:scale-105 hover:border-accent hover:bg-accent hover:text-accent-foreground hover:shadow-[var(--shadow-accent-glow)] active:translate-y-0 active:scale-95 cursor-pointer"
          >
            <Plus
              className="h-4 w-4 transition-transform duration-[220ms] ease-[var(--ease-editorial)] group-hover:rotate-90"
              strokeWidth={2}
            />
          </button>
        </aside>

        <main ref={mainScrollRef} className="min-w-0 flex-1 overflow-y-auto pt-1 pr-1 pb-2">
          <div key={renderedTab} data-phase={pagePhase} className="page-stage mx-auto w-full max-w-[1680px]">
            {renderedTab === 'dashboard' && enabledModules.dashboard && (
              <DashboardView
                period={period}
                onChangePeriod={setPeriod}
                currency={currency}
                onChangeCurrency={handleChangeCurrency}
                includeRollover={includeRollover}
                refreshToken={refreshToken}
                onOpenQuickEntry={() => setQuickEntryOpen(true)}
                onNavigate={navigateTab}
              />
            )}
            {renderedTab === 'tracking' && (
              <TrackingView
                refreshToken={refreshToken}
                onOpenQuickEntry={() => setQuickEntryOpen(true)}
                onNotify={notify}
                onDataChanged={bumpRefresh}
              />
            )}
            {renderedTab === 'budgeting' && enabledModules.budget && (
              <BudgetingView
                defaultYear={period.slice(0, 4)}
                currency={currency}
                onChangeCurrency={handleChangeCurrency}
                refreshToken={refreshToken}
                onNotify={notify}
                onDataChanged={bumpRefresh}
              />
            )}
            {renderedTab === 'wallet' && (
              <WalletView
                currency={currency}
                refreshToken={refreshToken}
                onOpenQuickEntry={() => setQuickEntryOpen(true)}
                onNavigate={navigateTab}
                onNotify={notify}
              />
            )}
            {renderedTab === 'settings' && (
              <SettingsView
                currency={currency}
                onChangeCurrency={handleChangeCurrency}
                theme={theme}
                onToggleTheme={handleToggleTheme}
                includeRollover={includeRollover}
                onToggleRollover={handleToggleRollover}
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
          data-closing={toast.closing ? 'true' : 'false'}
          className="mydas-toast fixed bottom-5 right-6 z-50 rounded-full border border-border-strong bg-card-elevated px-4 py-2 font-mono text-xs text-foreground shadow-lg"
        >
          {toast.message}
        </div>
      )}
    </div>
  );
};
