import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  CreditCard,
  Database,
  Download,
  FileText,
  List,
  Moon,
  Plus,
  Puzzle,
  RefreshCw,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AccountDefinition, AccountKind } from '@mydas/sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { HexColorInput, HexColorPicker } from 'react-colorful';
import {
  BrandLogo,
  CARD_SURFACE_POOL,
  decodeCustomCardStyle,
  encodeCustomCardStyle,
  PaymentCardVisual,
} from '@/components/PaymentCard';
import type { ProceduralTextureId } from '@/lib/procedural-textures';
import { PAYMENT_BRANDS, resolvePaymentBrand } from '@/lib/payment-brands';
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
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Tabs, TabsContent } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { mydas, peekCachedView } from '../api';
import { ModulesView, type EnabledModules } from './ModulesView';

interface SettingsViewProps {
  currency: string;
  onChangeCurrency: (c: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  includeRollover: boolean;
  onToggleRollover: () => void;
  enabledModules: EnabledModules;
  onToggleModule: (key: keyof EnabledModules) => void;
  refreshToken: number;
  rebuilding: boolean;
  onRebuildIndex: () => void;
  onNotify: (msg: string) => void;
  onDataChanged: () => void;
}

const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking / Bank',
  savings: 'Savings / HYSA',
  credit_card: 'Credit Card',
  ewallet: 'E-Wallet',
  cash: 'Cash',
  investment: 'Investment',
  other: 'Other',
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildAccountPath(kind: AccountKind, label: string): string {
  const slug = slugify(label) || 'account';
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

export const SettingsView: React.FC<SettingsViewProps> = ({
  currency,
  onChangeCurrency,
  theme,
  onToggleTheme,
  includeRollover,
  onToggleRollover,
  enabledModules,
  onToggleModule,
  refreshToken,
  rebuilding,
  onRebuildIndex,
  onNotify,
  onDataChanged,
}) => {
  const [accounts, setAccounts] = useState<AccountDefinition[]>(
    () => peekCachedView<AccountDefinition>('v_accounts')?.rows ?? [],
  );
  const [editingAccountPath, setEditingAccountPath] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<
    null | 'accounts' | 'appearance' | 'modules' | 'data'
  >(null);
  const [formOpen, setFormOpen] = useState(false);
  const [label, setLabel] = useState('');
  const [kind, setKind] = useState<AccountKind>('credit_card');
  const [accCurrency, setAccCurrency] = useState(currency);
  const [institution, setInstitution] = useState('');
  const [customInstitutionMode, setCustomInstitutionMode] = useState(false);
  const [last4, setLast4] = useState('');
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingBalanceDate, setOpeningBalanceDate] = useState(todayIso);
  const [creditLimit, setCreditLimit] = useState('');
  const [statementDay, setStatementDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [apr, setApr] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [goalAmount, setGoalAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [cardStyle, setCardStyle] = useState<string>('auto');
  const [gradFrom, setGradFrom] = useState('#5F1EEC');
  const [gradTo, setGradTo] = useState('#0098E5');
  const [gradTexture, setGradTexture] = useState<ProceduralTextureId | 'none'>('frosted_paper');
  const [textureSeed, setTextureSeed] = useState(0);
  const [openColorStop, setOpenColorStop] = useState<'from' | 'to' | null>(null);
  const [saving, setSaving] = useState(false);

  const [reconciling, setReconciling] = useState<AccountDefinition | null>(null);
  const [reconcileTarget, setReconcileTarget] = useState('');
  const [reconcileDate, setReconcileDate] = useState(todayIso);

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

  const resetForm = () => {
    setEditingAccountPath(null);
    setFormOpen(false);
    setLabel('');
    setInstitution('');
    setCustomInstitutionMode(false);
    setLast4('');
    setOpeningBalance('');
    setOpeningBalanceDate(todayIso());
    setCreditLimit('');
    setStatementDay('');
    setDueDay('');
    setApr('');
    setInterestRate('');
    setGoalAmount('');
    setNotes('');
    setCardStyle('auto');
    setGradFrom('#5F1EEC');
    setGradTo('#0098E5');
    setGradTexture('frosted_paper');
    setTextureSeed(0);
    setAccCurrency(currency);
  };

  const startEdit = (acc: AccountDefinition) => {
    setEditingAccountPath(acc.account);
    setFormOpen(true);
    setLabel(acc.label);
    setKind(acc.kind);
    setAccCurrency(acc.currency);
    setInstitution(acc.institution ?? '');
    const matchedBrand = resolvePaymentBrand(acc.institution);
    setCustomInstitutionMode(Boolean(acc.institution && !matchedBrand));
    setLast4(acc.last4 ?? '');
    setOpeningBalance('');
    setCreditLimit(acc.creditLimit ?? '');
    setStatementDay(acc.statementDay ?? '');
    setDueDay(acc.dueDay ?? '');
    setApr(acc.apr ?? '');
    setInterestRate(acc.interestRate ?? '');
    setGoalAmount(acc.goalAmount ?? '');
    setNotes(acc.notes ?? '');
    const savedStyle = acc.cardStyle ?? 'auto';
    setCardStyle(savedStyle);
    const decoded = decodeCustomCardStyle(savedStyle);
    if (decoded) {
      setGradFrom(decoded.from);
      setGradTo(decoded.to);
      setGradTexture(decoded.texture);
      setTextureSeed(decoded.seed ?? 0);
    } else {
      const idx = savedStyle.lastIndexOf('~');
      setTextureSeed(idx !== -1 ? Number(savedStyle.slice(idx + 1)) || 0 : 0);
    }
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    if (!cleanLabel) return;
    const accountPath = editingAccountPath ?? buildAccountPath(kind, cleanLabel);
    if (
      !editingAccountPath &&
      accounts.some((a) => a.account.toLowerCase() === accountPath.toLowerCase())
    ) {
      onNotify(
        'An account with this name and type already exists. Edit it instead or choose a different name.',
      );
      return;
    }
    const trimmedOpening = openingBalance.trim();
    if (!editingAccountPath && trimmedOpening.length > 0 && !/^\d+(?:\.\d+)?$/.test(trimmedOpening)) {
      onNotify('Enter a valid non-negative decimal opening balance.');
      return;
    }
    const hasOpeningBalance =
      !editingAccountPath && trimmedOpening.length > 0 && Number(trimmedOpening) !== 0;
    if (hasOpeningBalance && !openingBalanceDate.trim()) {
      onNotify('Select an opening balance date.');
      return;
    }

    setSaving(true);
    try {
      const res = await mydas.write({
        kind: 'define_account',
        account: accountPath,
        label: cleanLabel,
        accountKind: kind,
        currency: accCurrency,
        institution: institution || undefined,
        last4: last4 || undefined,
        creditLimit: kind === 'credit_card' ? creditLimit || undefined : undefined,
        cardStyle: kind === 'credit_card' && cardStyle !== 'auto' ? cardStyle : undefined,
        statementDay: kind === 'credit_card' ? statementDay || undefined : undefined,
        dueDay: kind === 'credit_card' ? dueDay || undefined : undefined,
        apr: kind === 'credit_card' ? apr || undefined : undefined,
        interestRate: kind === 'savings' ? interestRate || undefined : undefined,
        goalAmount: kind === 'savings' ? goalAmount || undefined : undefined,
        notes: notes || undefined,
        openingBalance: !editingAccountPath && trimmedOpening ? trimmedOpening : undefined,
        openingBalanceDate: hasOpeningBalance ? openingBalanceDate.trim() : undefined,
      });
      if (res.ok) {
        onNotify(editingAccountPath ? `Updated ${cleanLabel}` : `Added ${cleanLabel}`);
        resetForm();
        onDataChanged();
      } else {
        onNotify(`Error: ${res.error}`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconciling) return;
    const clean = reconcileTarget.trim();
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(clean)) {
      onNotify('Enter a valid decimal balance.');
      return;
    }
    const res = await mydas.write({
      kind: 'reconcile_account',
      account: reconciling.account,
      targetBalance: clean,
      currency: reconciling.currency,
      isLiability: reconciling.kind === 'credit_card',
      effectiveDate: reconcileDate.trim() || undefined,
    });
    if (res.ok) {
      onNotify(`Adjusted ${reconciling.label} to ${clean} ${reconciling.currency}`);
      setReconciling(null);
      setReconcileTarget('');
      onDataChanged();
    } else {
      onNotify(`Error: ${res.error}`);
    }
  };

  const creditCards = accounts.filter((a) => a.kind === 'credit_card');
  const assetAccounts = accounts.filter((a) => a.kind !== 'credit_card');
  const enabledCount = Object.values(enabledModules).filter(Boolean).length;
  const totalModulesCount = Object.keys(enabledModules).length;

  const hubRows: Array<{
    id: 'accounts' | 'appearance' | 'modules' | 'data';
    icon: React.ReactNode;
    title: string;
    description: string;
    summary: string;
  }> = [
    {
      id: 'accounts',
      icon: <CreditCard className="h-4 w-4 text-accent" strokeWidth={1.75} />,
      title: 'Accounts & Cards',
      description: 'Manage banks, credit cards, e-wallets, cash, and opening balances.',
      summary: `${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'} · ${creditCards.length} ${creditCards.length === 1 ? 'card' : 'cards'}`,
    },
    {
      id: 'appearance',
      icon: <SlidersHorizontal className="h-4 w-4 text-inflow" strokeWidth={1.75} />,
      title: 'Appearance & Currency',
      description: 'Theme mode and default reporting currency for KPIs and budgets.',
      summary: `${theme === 'dark' ? 'Dark' : 'Light'} mode · ${currency}`,
    },
    {
      id: 'modules',
      icon: <Puzzle className="h-4 w-4 text-caution" strokeWidth={1.75} />,
      title: 'Modules',
      description: 'Enable or hide optional dashboard and planning modules.',
      summary: `${enabledCount} of ${totalModulesCount} enabled`,
    },
    {
      id: 'data',
      icon: <Database className="h-4 w-4 text-muted-foreground" strokeWidth={1.75} />,
      title: 'Data, Backups & Logs',
      description: 'Export ledger backups, rebuild the SQLite cache, or view crash logs.',
      summary: 'Local-first · ledger.jsonl',
    },
  ];

  // -------------------- HUB OVERVIEW --------------------
  if (activeSection === null) {
    return (
      <div className="mx-auto max-w-2xl space-y-6 py-2">
        <div
          className="motion-stagger text-center pb-2"
          style={{ '--stagger-index': 0 } as React.CSSProperties}
        >
          <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Choose a category below to view details or make changes.
          </p>
        </div>

        {/* Clean Border-Only Separated Rows (no filled container background) */}
        <div className="space-y-3">
          {hubRows.map((row) => (
            <button
              key={row.id}
              type="button"
              onClick={() => setActiveSection(row.id)}
              className="group/row flex w-full items-center justify-between gap-4 rounded-[10px] border border-border bg-transparent px-5 py-4 text-left transition-colors hover:border-border-strong cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-3.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-border bg-transparent">
                  {row.icon}
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-foreground">{row.title}</div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {row.description}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
                  {row.summary}
                </span>
                <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform duration-150 group-hover/row:translate-x-0.5 group-hover/row:text-foreground" />
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <Tabs
      value={activeSection === 'accounts' ? 'accounts' : activeSection === 'modules' ? 'modules' : 'general'}
      className={cn(
        'mx-auto space-y-5',
        activeSection === 'accounts' ? 'max-w-4xl' : 'max-w-2xl',
      )}
    >
      <div
        className="motion-stagger flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4"
        style={{ '--stagger-index': 0 } as React.CSSProperties}
      >
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setActiveSection(null);
              resetForm();
            }}
          >
            <ArrowLeft className="h-4 w-4" />
            Settings
          </Button>
          <span className="text-border">/</span>
          <h1 className="text-lg font-semibold tracking-tight">
            {activeSection === 'accounts'
              ? 'Accounts & Cards'
              : activeSection === 'appearance'
                ? 'Appearance & Currency'
                : activeSection === 'modules'
                  ? 'Modules'
                  : 'Data, Backups & Logs'}
          </h1>
        </div>
        {activeSection === 'accounts' && !formOpen && (
          <Button
            size="sm"
            onClick={() => {
              resetForm();
              setFormOpen(true);
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Account
          </Button>
        )}
      </div>

      {/* -------------------- ACCOUNTS & CARDS -------------------- */}
      <TabsContent value="accounts" className="space-y-6 mt-0">
        {formOpen && (
        <Card
          float={false}
          className="motion-stagger relative z-40"
          style={{ '--stagger-index': 0 } as React.CSSProperties}
        >
          <CardHeader className="flex-row items-center justify-between space-y-0 pb-4">
            <div className="space-y-1">
              <CardTitle>
                {editingAccountPath ? `Edit Account: ${label}` : 'Add Account or Credit Card'}
              </CardTitle>
              <CardDescription>
                Fields adapt automatically to the selected account type.
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={resetForm}>
              Close
            </Button>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-start">
              <form onSubmit={handleSaveAccount} className="space-y-4 xl:col-span-8">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Account Type</label>
                  <Select
                    value={kind}
                    disabled={Boolean(editingAccountPath)}
                    onValueChange={(v) => {
                      const nextKind = v as AccountKind;
                      setKind(nextKind);
                      setCustomInstitutionMode(false);
                      if (
                        nextKind === 'cash' ||
                        nextKind === 'investment' ||
                        nextKind === 'other'
                      ) {
                        setInstitution('');
                      } else {
                        const existingBrand = resolvePaymentBrand(institution);
                        const expectedCategory = nextKind === 'ewallet' ? 'ewallet' : 'bank';
                        if (existingBrand && existingBrand.category !== expectedCategory) {
                          setInstitution('');
                        }
                      }
                    }}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {(Object.keys(ACCOUNT_KIND_LABELS) as AccountKind[]).map((k) => (
                        <SelectItem key={k} value={k}>
                          {ACCOUNT_KIND_LABELS[k]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground" htmlFor="acc-label">
                    {kind === 'credit_card' ? 'Card Name' : 'Account Name'}
                  </label>
                  <Input
                    id="acc-label"
                    placeholder={
                      kind === 'credit_card' ? 'Maybank Visa Signature' : 'GXBank Savings'
                    }
                    value={label}
                    onChange={(e) => setLabel(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground">Currency</label>
                  <Select value={accCurrency} onValueChange={setAccCurrency}>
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

                {kind !== 'cash' && (
                  <div className="space-y-1">
                    <label
                      className="text-xs font-medium text-muted-foreground"
                      htmlFor="acc-inst"
                    >
                      {kind === 'credit_card'
                        ? 'Issuer / Bank'
                        : kind === 'ewallet'
                          ? 'Provider'
                          : kind === 'investment'
                            ? 'Brokerage'
                            : kind === 'other'
                              ? 'Institution'
                              : 'Bank'}
                    </label>
                    {kind === 'investment' || kind === 'other' || customInstitutionMode ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          id="acc-inst"
                          placeholder={
                            kind === 'investment'
                              ? 'e.g. FSMOne, Interactive Brokers'
                              : kind === 'other'
                                ? 'Optional institution'
                                : kind === 'ewallet'
                                  ? 'Custom e-wallet provider'
                                  : 'Custom bank name'
                          }
                          value={institution}
                          onChange={(e) => setInstitution(e.target.value)}
                        />
                        {kind !== 'investment' && kind !== 'other' && (
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="shrink-0"
                            title="Back to list"
                            aria-label="Back to list"
                            onClick={() => setCustomInstitutionMode(false)}
                          >
                            <List className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    ) : (
                      <Select
                        value={
                          PAYMENT_BRANDS.find(
                            (b) =>
                              b.category === (kind === 'ewallet' ? 'ewallet' : 'bank') &&
                              b.id === resolvePaymentBrand(institution)?.id,
                          )?.name ?? ''
                        }
                        onValueChange={(val) => {
                          if (val === '__custom__') {
                            setInstitution('');
                            setCustomInstitutionMode(true);
                          } else {
                            setInstitution(val);
                            if (!editingAccountPath && !label.trim()) {
                              setLabel(
                                kind === 'credit_card'
                                  ? `${val} Credit Card`
                                  : kind === 'savings'
                                    ? `${val} Savings`
                                    : val,
                              );
                            }
                          }
                        }}
                      >
                        <SelectTrigger id="acc-inst">
                          <SelectValue
                            placeholder={kind === 'ewallet' ? 'Select e-wallet' : 'Select bank'}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {PAYMENT_BRANDS.filter((b) =>
                            kind === 'ewallet' ? b.category === 'ewallet' : b.category === 'bank',
                          ).map((brand) => (
                            <SelectItem key={brand.id} value={brand.name}>
                              <span className="inline-flex items-center gap-2">
                                <img
                                  src={brand.iconUrl}
                                  alt={brand.name}
                                  draggable={false}
                                  className="h-4 w-4 shrink-0 rounded-[4px] bg-white/95 object-contain p-[1px]"
                                />
                                <span>{brand.name}</span>
                              </span>
                            </SelectItem>
                          ))}
                          <SelectItem value="__custom__">Custom / Other…</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                  </div>
                )}

                {(kind === 'credit_card' || kind === 'checking' || kind === 'savings') && (
                  <div className="space-y-1">
                    <label
                      className="text-xs font-medium text-muted-foreground"
                      htmlFor="acc-last4"
                    >
                      Last 4 Digits
                    </label>
                    <Input
                      id="acc-last4"
                      className="font-mono"
                      maxLength={4}
                      placeholder="9014"
                      value={last4}
                      onChange={(e) => setLast4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    />
                  </div>
                )}

                {!editingAccountPath && (
                  <>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-opening"
                      >
                        {kind === 'credit_card' ? 'Current Balance Owed' : 'Opening Balance'}
                      </label>
                      <Input
                        id="acc-opening"
                        className="font-mono tabular-nums"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={openingBalance}
                        onChange={(e) => setOpeningBalance(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-opening-date"
                      >
                        Opening Balance Date
                      </label>
                      <DatePicker
                        id="acc-opening-date"
                        value={openingBalanceDate}
                        onChange={setOpeningBalanceDate}
                      />
                    </div>
                  </>
                )}

                {kind === 'credit_card' && (
                  <>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-limit"
                      >
                        Credit Limit
                      </label>
                      <Input
                        id="acc-limit"
                        className="font-mono tabular-nums"
                        inputMode="decimal"
                        placeholder="12000.00"
                        value={creditLimit}
                        onChange={(e) => setCreditLimit(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-stmt"
                      >
                        Statement Day (1–31)
                      </label>
                      <Input
                        id="acc-stmt"
                        className="font-mono"
                        placeholder="15"
                        value={statementDay}
                        onChange={(e) =>
                          setStatementDay(e.target.value.replace(/\D/g, '').slice(0, 2))
                        }
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-due"
                      >
                        Payment Due Day (1–31)
                      </label>
                      <Input
                        id="acc-due"
                        className="font-mono"
                        placeholder="5"
                        value={dueDay}
                        onChange={(e) => setDueDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-apr"
                      >
                        APR (%)
                      </label>
                      <Input
                        id="acc-apr"
                        className="font-mono"
                        inputMode="decimal"
                        placeholder="18.0"
                        value={apr}
                        onChange={(e) => setApr(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {kind === 'savings' && (
                  <>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-apy"
                      >
                        Interest Rate / APY (%)
                      </label>
                      <Input
                        id="acc-apy"
                        className="font-mono"
                        inputMode="decimal"
                        placeholder="3.50"
                        value={interestRate}
                        onChange={(e) => setInterestRate(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        className="text-xs font-medium text-muted-foreground"
                        htmlFor="acc-goal"
                      >
                        Savings Goal
                      </label>
                      <Input
                        id="acc-goal"
                        className="font-mono tabular-nums"
                        inputMode="decimal"
                        placeholder="20000.00"
                        value={goalAmount}
                        onChange={(e) => setGoalAmount(e.target.value)}
                      />
                    </div>
                  </>
                )}

                {kind === 'credit_card' && (
                  <div className="space-y-2.5 sm:col-span-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-xs font-medium text-muted-foreground">
                        Card Style &amp; Texture
                      </label>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 gap-1.5 px-2.5 text-[11px]"
                        onClick={() => {
                          const nextSeed = textureSeed + 1;
                          setTextureSeed(nextSeed);
                          if (cardStyle.startsWith('grad:')) {
                            setCardStyle(
                              encodeCustomCardStyle(gradFrom, gradTo, gradTexture, nextSeed),
                            );
                          } else {
                            const base = cardStyle.split('~')[0] || 'auto';
                            setCardStyle(`${base}~${nextSeed}`);
                          }
                        }}
                      >
                        <RefreshCw className="h-3 w-3" />
                        Regenerate
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Select
                        value={
                          cardStyle.startsWith('grad:') ? 'custom' : cardStyle.split('~')[0] || 'auto'
                        }
                        onValueChange={(v) => {
                          if (v === 'custom') {
                            setCardStyle(
                              encodeCustomCardStyle(gradFrom, gradTo, gradTexture, textureSeed),
                            );
                          } else {
                            setCardStyle(textureSeed > 0 ? `${v}~${textureSeed}` : v);
                          }
                        }}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue placeholder="Choose card style" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Auto (Randomized mix)</SelectItem>
                          {CARD_SURFACE_POOL.map((style) => (
                            <SelectItem key={style.id} value={style.id}>
                              <span className="inline-flex items-center gap-2">
                                <span
                                  className="inline-block h-3 w-3 rounded-full border border-black/15"
                                  style={{ background: style.swatch }}
                                />
                                <span>{style.label}</span>
                              </span>
                            </SelectItem>
                          ))}
                          <SelectItem value="custom">Custom Gradient</SelectItem>
                        </SelectContent>
                      </Select>

                      {cardStyle.startsWith('grad:') && (
                        <Select
                          value={gradTexture}
                          onValueChange={(v) => {
                            const nextTex = v as ProceduralTextureId | 'none';
                            setGradTexture(nextTex);
                            setCardStyle(
                              encodeCustomCardStyle(gradFrom, gradTo, nextTex, textureSeed),
                            );
                          }}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue placeholder="Choose texture" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Smooth (No texture)</SelectItem>
                            <SelectItem value="frosted_paper">Frosted Glass</SelectItem>
                            <SelectItem value="swirl_sage">Liquid Swirl</SelectItem>
                            <SelectItem value="antique_gold_foil">Antique Foil</SelectItem>
                          </SelectContent>
                        </Select>
                      )}
                    </div>

                    {cardStyle.startsWith('grad:') && (
                      <div className="relative z-50 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card-elevated/60 px-3 py-2">
                        {/* From color swatch + react-colorful popover */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenColorStop((prev) => (prev === 'from' ? null : 'from'))
                            }
                            className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-mono text-foreground transition-colors hover:border-border-strong cursor-pointer"
                          >
                            <span
                              className="h-4 w-4 rounded-sm border border-black/15"
                              style={{ backgroundColor: gradFrom }}
                            />
                            <span className="uppercase">{gradFrom}</span>
                          </button>
                          {openColorStop === 'from' && (
                            <div
                              className="popover-in fixed-none absolute left-0 top-9 z-[999] space-y-2.5 rounded-xl border border-border bg-background p-3 shadow-2xl"
                              style={{ opacity: 1 }}
                              onMouseLeave={() => setOpenColorStop(null)}
                            >
                              <HexColorPicker
                                color={gradFrom}
                                onChange={(next) => {
                                  setGradFrom(next);
                                  setCardStyle(
                                    encodeCustomCardStyle(next, gradTo, gradTexture, textureSeed),
                                  );
                                }}
                              />
                              <HexColorInput
                                prefixed
                                color={gradFrom}
                                onChange={(next) => {
                                  setGradFrom(next);
                                  if (/^#[0-9a-fA-F]{6}$/.test(next)) {
                                    setCardStyle(
                                      encodeCustomCardStyle(next, gradTo, gradTexture, textureSeed),
                                    );
                                  }
                                }}
                                className="h-7 w-full rounded-md border border-input bg-card px-2 font-mono text-xs uppercase text-foreground focus:border-ring focus:outline-none"
                              />
                            </div>
                          )}
                        </div>

                        <span
                          className="h-2.5 flex-1 min-w-[60px] rounded-full border border-black/10"
                          style={{
                            background: `linear-gradient(90deg, ${gradFrom} 0%, ${gradTo} 100%)`,
                          }}
                        />

                        {/* To color swatch + react-colorful popover */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenColorStop((prev) => (prev === 'to' ? null : 'to'))
                            }
                            className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-mono text-foreground transition-colors hover:border-border-strong cursor-pointer"
                          >
                            <span
                              className="h-4 w-4 rounded-sm border border-black/15"
                              style={{ backgroundColor: gradTo }}
                            />
                            <span className="uppercase">{gradTo}</span>
                          </button>
                          {openColorStop === 'to' && (
                            <div
                              className="popover-in absolute right-0 top-9 z-[999] space-y-2.5 rounded-xl border border-border bg-background p-3 shadow-2xl"
                              style={{ opacity: 1 }}
                              onMouseLeave={() => setOpenColorStop(null)}
                            >
                              <HexColorPicker
                                color={gradTo}
                                onChange={(next) => {
                                  setGradTo(next);
                                  setCardStyle(
                                    encodeCustomCardStyle(gradFrom, next, gradTexture, textureSeed),
                                  );
                                }}
                              />
                              <HexColorInput
                                prefixed
                                color={gradTo}
                                onChange={(next) => {
                                  setGradTo(next);
                                  if (/^#[0-9a-fA-F]{6}$/.test(next)) {
                                    setCardStyle(
                                      encodeCustomCardStyle(gradFrom, next, gradTexture, textureSeed),
                                    );
                                  }
                                }}
                                className="h-7 w-full rounded-md border border-input bg-card px-2 font-mono text-xs uppercase text-foreground focus:border-ring focus:outline-none"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {(kind === 'cash' ||
                  kind === 'ewallet' ||
                  kind === 'investment' ||
                  kind === 'other') && (
                  <div className="space-y-1">
                    <label
                      className="text-xs font-medium text-muted-foreground"
                      htmlFor="acc-notes"
                    >
                      Notes
                    </label>
                    <Input
                      id="acc-notes"
                      placeholder="Optional memo"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 pt-1">
                {!editingAccountPath ? (
                  <p className="text-[11px] text-muted-foreground">
                    A non-zero opening balance is recorded as an Opening Balance entry in the
                    ledger on the selected date.
                  </p>
                ) : (
                  <span />
                )}
                <Button type="submit" disabled={saving}>
                  {saving ? 'Saving…' : editingAccountPath ? 'Save Changes' : '+ Add Account'}
                </Button>
              </div>
              </form>

              {/* Live Type-Specific Preview */}
              <div className="flex flex-col items-center justify-center gap-2 xl:col-span-4 xl:pt-2">
                <PaymentCardVisual
                  label={label}
                  kind={kind}
                  currency={accCurrency}
                  institution={institution}
                  last4={last4}
                  balance={
                    editingAccountPath
                      ? (accounts.find((a) => a.account === editingAccountPath)?.currentBalance ??
                        '0.00')
                      : openingBalance.trim() || '0.00'
                  }
                  creditLimit={kind === 'credit_card' ? creditLimit : undefined}
                  cardStyle={kind === 'credit_card' ? cardStyle : undefined}
                  interestRate={kind === 'savings' ? interestRate : undefined}
                  goalAmount={kind === 'savings' ? goalAmount : undefined}
                />
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {kind === 'credit_card'
                    ? 'Credit Card preview'
                    : kind === 'ewallet'
                      ? 'E-Wallet pass preview'
                      : kind === 'cash'
                        ? 'Cash note preview'
                        : kind === 'investment'
                          ? 'Investment portfolio preview'
                          : kind === 'other'
                            ? 'Account preview'
                            : `${ACCOUNT_KIND_LABELS[kind]} preview`}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
        )}

        {creditCards.length > 0 && (
          <div className="space-y-3">
            <h2 className="text-sm font-semibold">Credit Cards</h2>
            <Card float={false} className="overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Card</TableHead>
                    <TableHead>Institution</TableHead>
                    <TableHead>Billing Cycle</TableHead>
                    <TableHead className="text-right">Limit</TableHead>
                    <TableHead className="text-right">Owed</TableHead>
                    <TableHead className="w-32" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {creditCards.map((card) => {
                    const balNum = Number(card.currentBalance ?? '0');
                    const owedStr = balNum < 0 ? Math.abs(balNum).toFixed(2) : '0.00';
                    const cycleParts: string[] = [];
                    if (card.statementDay) cycleParts.push(`Stmt ${card.statementDay}`);
                    if (card.dueDay) cycleParts.push(`Due ${card.dueDay}`);
                    return (
                      <TableRow key={card.account}>
                        <TableCell>
                          <div className="flex items-center gap-2.5">
                            <BrandLogo
                              institution={card.institution}
                              label={card.label}
                              kind="credit_card"
                              size="sm"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-foreground">{card.label}</div>
                              {card.last4 && (
                                <div className="font-mono text-[10.5px] text-muted-foreground">
                                  •••• {card.last4}
                                </div>
                              )}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {card.institution || '—'}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-muted-foreground">
                          {cycleParts.length > 0 ? cycleParts.join(' · ') : '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                          {card.creditLimit ?? '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs font-medium tabular-nums text-outflow">
                          {owedStr} {card.currency}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setReconciling(card);
                                setReconcileTarget(owedStr);
                                setReconcileDate(todayIso());
                              }}
                            >
                              Adjust
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => startEdit(card)}>
                              Edit
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Card>
          </div>
        )}

        <div className="space-y-3">
          <h2 className="text-sm font-semibold">Bank, Savings, E-Wallet &amp; Cash Accounts</h2>
          <Card float={false} className="overflow-hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Institution</TableHead>
                  <TableHead>Details</TableHead>
                  <TableHead className="text-right">Balance</TableHead>
                  <TableHead className="w-32" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {assetAccounts.map((acc) => {
                  const detailsParts: string[] = [];
                  if (acc.last4) detailsParts.push(`•••• ${acc.last4}`);
                  if (acc.interestRate) detailsParts.push(`${acc.interestRate}% APY`);
                  if (acc.goalAmount) detailsParts.push(`Goal ${acc.goalAmount}`);
                  if (acc.notes) detailsParts.push(acc.notes);
                  const bal = acc.currentBalance ?? '0.00';
                  return (
                    <TableRow key={acc.account}>
                      <TableCell>
                        <div className="flex items-center gap-2.5">
                          <BrandLogo
                            institution={acc.institution}
                            label={acc.label}
                            kind={acc.kind}
                            size="sm"
                          />
                          <div className="font-medium">{acc.label}</div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <Badge variant="secondary">
                          {ACCOUNT_KIND_LABELS[acc.kind] ?? acc.kind}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {acc.institution || '—'}
                      </TableCell>
                      <TableCell className="font-mono text-[11px] text-muted-foreground">
                        {detailsParts.join(' · ') || '—'}
                      </TableCell>
                      <TableCell
                        className={cn(
                          'whitespace-nowrap text-right font-mono font-medium tabular-nums',
                          Number(bal) < 0 ? 'text-outflow' : 'text-inflow',
                        )}
                      >
                        {bal} {acc.currency}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right">
                        <div className="inline-flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReconciling(acc);
                              setReconcileTarget(bal);
                              setReconcileDate(todayIso());
                            }}
                          >
                            Adjust
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => startEdit(acc)}>
                            Edit
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>
        </div>

        <Dialog open={Boolean(reconciling)} onOpenChange={(o) => !o && setReconciling(null)}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>Adjust Balance</DialogTitle>
            </DialogHeader>
            {reconciling && (
              <form onSubmit={handleReconcile} className="space-y-4">
                <p className="font-mono text-xs text-muted-foreground">
                  {reconciling.label} ({reconciling.currency}) —{' '}
                  {reconciling.kind === 'credit_card'
                    ? 'enter the exact balance currently owed.'
                    : 'enter the exact current balance from your statement.'}
                </p>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground" htmlFor="rec-target">
                    {reconciling.kind === 'credit_card' ? 'Balance Owed' : 'Current Balance'}
                  </label>
                  <Input
                    id="rec-target"
                    className="font-mono tabular-nums"
                    inputMode="decimal"
                    value={reconcileTarget}
                    autoFocus
                    onChange={(e) => setReconcileTarget(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground" htmlFor="rec-date">
                    As of Date
                  </label>
                  <DatePicker
                    id="rec-date"
                    value={reconcileDate}
                    onChange={setReconcileDate}
                  />
                </div>
                <DialogFooter>
                  <span className="font-mono text-[10.5px] text-muted-foreground">
                    Recorded as a balance adjustment
                  </span>
                  <div className="flex gap-2">
                    <Button type="button" variant="outline" onClick={() => setReconciling(null)}>
                      Cancel
                    </Button>
                    <Button type="submit">Save Adjustment</Button>
                  </div>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </TabsContent>

      {/* -------------------- APPEARANCE / DATA -------------------- */}
      <TabsContent value="general" className="space-y-3 mt-0 max-w-3xl">
        {activeSection === 'appearance' ? (
          <>
            <Card float={false} className="flex items-center justify-between gap-6 p-5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Appearance</h3>
                <p className="text-xs text-muted-foreground">
                  Switch between Marble White light mode and Charcoal dark mode.
                </p>
              </div>
              <Button variant="outline" onClick={onToggleTheme}>
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                {theme === 'dark' ? 'Light mode' : 'Dark mode'}
              </Button>
            </Card>

            <Card float={false} className="flex items-center justify-between gap-6 p-5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Default Reporting Currency</h3>
                <p className="text-xs text-muted-foreground">
                  Used across Overview KPIs, Budget planning, and new account forms.
                </p>
              </div>
              <Select
                value={currency}
                onValueChange={(v) => {
                  onChangeCurrency(v);
                  onNotify(`Default currency set to ${v}`);
                }}
              >
                <SelectTrigger className="w-28">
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
            </Card>

            <Card float={false} className="flex items-center justify-between gap-6 p-5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Unspent Balance Rollover</h3>
                <p className="text-xs text-muted-foreground">
                  Show unspent balance carried over from the prior month (or kept / unspent surplus)
                  in the Overview Cash Flow Sankey diagram.
                </p>
              </div>
              <Button
                variant={includeRollover ? 'default' : 'outline'}
                onClick={() => {
                  onToggleRollover();
                  onNotify(
                    !includeRollover
                      ? 'Unspent balance rollover enabled'
                      : 'Unspent balance rollover disabled',
                  );
                }}
              >
                {includeRollover ? 'Enabled' : 'Disabled'}
              </Button>
            </Card>
          </>
        ) : (
          <>
            <Card float={false} className="flex flex-wrap items-center justify-between gap-6 p-5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Ledger &amp; Read Cache</h3>
                <p className="font-mono text-[11px] text-muted-foreground">
                  Source of truth: data/ledger.jsonl
                  <br />
                  Disposable cache: data/index.sqlite
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={async () => {
                    const res = await window.mydasWindow?.exportBackup();
                    if (!res) return;
                    if (res.ok) {
                      onNotify(`Backup exported to ${res.path}`);
                    } else if (!res.canceled) {
                      onNotify(`Backup failed: ${res.error ?? 'Unknown error'}`);
                    }
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Backup
                </Button>
                <Button onClick={onRebuildIndex} disabled={rebuilding}>
                  <RefreshCw className={cn('h-3.5 w-3.5', rebuilding && 'animate-spin')} />
                  {rebuilding ? 'Rebuilding…' : 'Rebuild Index'}
                </Button>
              </div>
            </Card>

            <Card float={false} className="flex items-center justify-between gap-6 p-5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">Crash Logs</h3>
                <p className="text-xs text-muted-foreground">
                  Unexpected errors are automatically saved to <code className="font-mono">logs/crash.log</code>.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={() => {
                  void window.mydasWindow?.openCrashLogs();
                }}
              >
                <FileText className="h-3.5 w-3.5" />
                Open Logs Folder
              </Button>
            </Card>
          </>
        )}
      </TabsContent>

      {/* -------------------- MODULES -------------------- */}
      <TabsContent value="modules" className="mt-0">
        <ModulesView enabled={enabledModules} onToggle={onToggleModule} />
      </TabsContent>
    </Tabs>
  );
};
