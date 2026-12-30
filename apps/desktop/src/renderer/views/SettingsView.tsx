import React, { useEffect, useState } from 'react';
import { Download, List, Moon, RefreshCw, Sun } from 'lucide-react';
import { addDecimal, subDecimal } from '@mydas/core';
import { COMMON_CURRENCIES } from '@mydas/module-tracking';
import type { AccountDefinition, AccountKind } from '@mydas/sdk';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { BrandLogo, CreditCardFan, PaymentCardVisual } from '@/components/PaymentCard';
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { mydas, peekCachedView } from '../api';
import { ModulesView, type EnabledModules } from './ModulesView';

interface SettingsViewProps {
  currency: string;
  onChangeCurrency: (c: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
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
    setAccCurrency(currency);
  };

  const startEdit = (acc: AccountDefinition) => {
    setEditingAccountPath(acc.account);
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

  const sameCurAccounts = accounts.filter((a) => a.currency === currency);
  const creditCards = accounts.filter((a) => a.kind === 'credit_card');
  const assetAccounts = accounts.filter((a) => a.kind !== 'credit_card');

  let liquidAssets = '0.00';
  let cardDebt = '0.00';
  for (const acc of sameCurAccounts) {
    const bal = acc.currentBalance ?? '0.00';
    if (acc.kind === 'credit_card') {
      const owed = Number(bal) < 0 ? Math.abs(Number(bal)).toFixed(2) : '0.00';
      cardDebt = addDecimal(cardDebt, owed, 2);
    } else {
      liquidAssets = addDecimal(liquidAssets, bal, 2);
    }
  }
  const netBalance = subDecimal(liquidAssets, cardDebt, 2);

  return (
    <Tabs defaultValue="accounts" className="space-y-5">
      <div
        className="motion-stagger flex flex-wrap items-end justify-between gap-4 border-b pb-5"
        style={{ '--stagger-index': 0 } as React.CSSProperties}
      >
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
          <p className="mt-1 font-mono text-[11.5px] text-muted-foreground">
            Accounts, credit cards, preferences &amp; modules · Canonical ledger
          </p>
        </div>
        <TabsList>
          <TabsTrigger value="accounts">Accounts &amp; Cards</TabsTrigger>
          <TabsTrigger value="general">General</TabsTrigger>
          <TabsTrigger value="modules">Modules</TabsTrigger>
        </TabsList>
      </div>

      {/* -------------------- ACCOUNTS & CARDS -------------------- */}
      <TabsContent value="accounts" className="space-y-6 mt-0">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card
            className="motion-stagger p-4"
            style={{ '--stagger-index': 1 } as React.CSSProperties}
          >
            <div className="text-xs font-medium text-muted-foreground">
              Liquid &amp; Asset Accounts
            </div>
            <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-inflow">
              {liquidAssets}
            </div>
            <div className="mt-1 font-mono text-[11px] text-muted-foreground">
              {currency} across cash, bank &amp; savings
            </div>
          </Card>
          <Card
            className="motion-stagger p-4"
            style={{ '--stagger-index': 2 } as React.CSSProperties}
          >
            <div className="text-xs font-medium text-muted-foreground">Credit Card Debt</div>
            <div className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-outflow">
              {cardDebt}
            </div>
            <div className="mt-1 font-mono text-[11px] text-muted-foreground">
              {creditCards.length} {creditCards.length === 1 ? 'card' : 'cards'} · {currency}
            </div>
          </Card>
          <Card
            className="motion-stagger p-4"
            style={{ '--stagger-index': 3 } as React.CSSProperties}
          >
            <div className="text-xs font-medium text-muted-foreground">Net Account Balance</div>
            <div
              className={cn(
                'mt-1.5 font-mono text-xl font-semibold tabular-nums',
                Number(netBalance) >= 0 ? 'text-inflow' : 'text-outflow',
              )}
            >
              {netBalance}
            </div>
            <div className="mt-1 font-mono text-[11px] text-muted-foreground">
              assets − credit card owed
            </div>
          </Card>
        </div>

        <Card
          float={false}
          className="motion-stagger"
          style={{ '--stagger-index': 4 } as React.CSSProperties}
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
            {editingAccountPath && (
              <Button variant="outline" size="sm" onClick={resetForm}>
                Cancel Edit
              </Button>
            )}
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

        {creditCards.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Credit Cards</h2>
              <span className="font-mono text-[11px] text-muted-foreground">
                Hover or click a card to fan &amp; inspect
              </span>
            </div>
            <CreditCardFan
              cards={creditCards}
              onAdjust={(card, owed) => {
                setReconciling(card);
                setReconcileTarget(owed);
                setReconcileDate(todayIso());
              }}
              onEdit={startEdit}
            />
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

      {/* -------------------- GENERAL -------------------- */}
      <TabsContent value="general" className="space-y-3 mt-0">
        <Card
          className="motion-stagger flex items-center justify-between gap-6 p-5"
          style={{ '--stagger-index': 0 } as React.CSSProperties}
        >
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">Appearance</h3>
            <p className="text-xs text-muted-foreground">
              Switch between light and dark semantic token palettes defined in DESIGN.md.
            </p>
          </div>
          <Button variant="outline" onClick={onToggleTheme}>
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </Button>
        </Card>

        <Card
          className="motion-stagger flex items-center justify-between gap-6 p-5"
          style={{ '--stagger-index': 1 } as React.CSSProperties}
        >
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">Default Reporting Currency</h3>
            <p className="text-xs text-muted-foreground">
              Used across Dashboard KPIs, Budget planning, and new account forms.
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

        <Card
          className="motion-stagger flex items-center justify-between gap-6 p-5"
          style={{ '--stagger-index': 2 } as React.CSSProperties}
        >
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">Canonical Ledger &amp; Read Cache</h3>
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
      </TabsContent>

      {/* -------------------- MODULES -------------------- */}
      <TabsContent value="modules" className="mt-0">
        <ModulesView enabled={enabledModules} onToggle={onToggleModule} />
      </TabsContent>
    </Tabs>
  );
};
