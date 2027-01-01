import Decimal from 'decimal.js';
import {
  computePercentUsed,
  computeSavingsRate,
  generateUlid,
  isValidDecimalString,
  isZeroDecimal,
  toDecimal,
  type AccountDefinition,
  type AccountKind,
  type LedgerEvent,
  type NewLedgerEvent,
} from '@mydas/core';
import type {
  EntrySuggestion,
  MydasStore,
  PayeeCompletionOption,
  RebuildResult,
  SuggestEntryInput,
} from '@mydas/store';
import type {
  AnnualBudgetPlanResult,
  AnnualBudgetRow,
  BudgetGroupConfig,
  BudgetSection,
  BudgetVsActualRow,
  CategoryBreakdownRow,
  DashboardKpis,
  FundSummaryRow,
  LedgerEntryRow,
  MonthlyCashflowRow,
  ReceivableSummaryRow,
  SpendingTrendRow,
  StatementRecord,
  UnbudgetedSpendRow,
  ViewName,
  ViewQueryParams,
  ViewQueryResult,
  WriteCommand,
} from './types.js';

const MONTHS = ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'] as const;

const DEFAULT_ACCOUNTS: AccountDefinition[] = [
  { account: 'assets:checking', label: 'Checking Account', kind: 'checking', currency: 'MYR' },
  { account: 'liabilities:credit-card', label: 'Credit Card', kind: 'credit_card', currency: 'MYR' },
  { account: 'assets:cash', label: 'Cash', kind: 'cash', currency: 'MYR' },
  { account: 'assets:savings', label: 'Savings Account', kind: 'savings', currency: 'MYR' },
];

const DEFAULT_BUDGET_GROUP_CONFIG: BudgetGroupConfig = {
  incomeLabel: 'Income',
  savingsLabel: 'Savings',
  expenseGroups: [
    { id: 'fixed', label: 'Fixed Commitments' },
    { id: 'variable', label: 'Variable Lifestyle' },
  ],
};

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function currentPeriod(): string {
  return todayIso().slice(0, 7);
}

function classifyBudgetSection(category: string): BudgetSection {
  const lower = category.trim().toLowerCase();
  if (lower.startsWith('income:')) return 'income';
  if (lower.startsWith('savings:') || lower.startsWith('funds:') || lower.startsWith('assets:savings')) {
    return 'savings';
  }
  return 'expenses';
}

function normalizeExpenseTotal(sum: Decimal): Decimal {
  return sum.abs();
}

function normalizeIncomeTotal(sum: Decimal): Decimal {
  return sum.abs();
}

function emptyMonthMap(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of MONTHS) out[m] = '0.00';
  return out;
}

function deriveEntryType(account: string): LedgerEntryRow['entryType'] {
  const lower = account.trim().toLowerCase();
  if (lower.startsWith('income:')) return 'Income';
  if (lower.startsWith('expenses:')) return 'Expenses';
  if (lower.startsWith('savings:') || lower.startsWith('funds:')) return 'Savings';
  return 'Transfer';
}

function formatAccountSegmentLabel(accountPath: string): string {
  if (!accountPath) return '';
  const stripped = accountPath
    .trim()
    .replace(/^(income|expenses|savings|funds|assets|liabilities|equity):/i, '');
  return stripped
    .split(':')
    .filter(Boolean)
    .map((seg) =>
      seg
        .replace(/[-_]+/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase()),
    )
    .join(' › ');
}

/**
 * Universal SDK fronting MydasStore with validated write dispatch
 * and published read views powered by SQLite + exact decimal.js math.
 */
export class MydasSdk {
  public readonly store: MydasStore;

  constructor(store: MydasStore) {
    this.store = store;
  }

  /** Universal write dispatcher for all mutations. */
  write(command: WriteCommand): LedgerEvent {
    switch (command.kind) {
      case 'record_transaction': {
        return this.store.append({
          id: generateUlid(),
          date: command.date?.trim() || command.effectiveDate,
          effectiveDate: command.effectiveDate,
          type: 'transaction',
          payee: command.payee?.trim() || undefined,
          narration: command.narration?.trim() || undefined,
          tags: command.tags?.map((t) => t.trim()).filter(Boolean),
          postings: command.postings.map((p) => ({
            account: p.account.trim(),
            amount: p.amount.trim(),
            currency: p.currency.trim().toUpperCase(),
          })),
          meta: command.meta,
        });
      }

      case 'void_event': {
        return this.store.append({
          id: generateUlid(),
          effectiveDate: command.effectiveDate || todayIso(),
          type: 'correction',
          narration: command.reason?.trim() || `Voided ${command.targetEventId}`,
          postings: [],
          meta: {
            voids: command.targetEventId,
          },
        });
      }

      case 'correct_event': {
        return this.store.append({
          id: generateUlid(),
          date: command.date?.trim() || command.effectiveDate,
          effectiveDate: command.effectiveDate,
          type: 'correction',
          payee: command.payee?.trim() || undefined,
          narration:
            command.reason?.trim() ||
            command.narration?.trim() ||
            `Correction for ${command.targetEventId}`,
          tags: command.tags?.map((t) => t.trim()).filter(Boolean),
          postings: command.postings.map((p) => ({
            account: p.account.trim(),
            amount: p.amount.trim(),
            currency: p.currency.trim().toUpperCase(),
          })),
          meta: {
            replaces: command.targetEventId,
          },
        });
      }

      case 'set_budget': {
        const category = command.category.trim().toLowerCase();
        const currency = command.currency.trim().toUpperCase();
        const amount = toDecimal(command.amount).abs().toFixed(2);
        const effectiveDate = command.effectiveDate ?? `${command.period}-01`;
        return this.store.append({
          id: generateUlid(),
          effectiveDate,
          type: 'budget_allocation',
          narration: `Budget target for ${category} (${command.period})`,
          postings: [
            {
              account: category,
              amount,
              currency,
            },
          ],
          meta: {
            period: command.period,
            category,
            currency,
            amount,
          },
        });
      }

      case 'set_budget_months': {
        const category = command.category.trim().toLowerCase();
        const currency = command.currency.trim().toUpperCase();
        const amount = toDecimal(command.amount).abs().toFixed(2);
        const batch: NewLedgerEvent[] = command.periods.map((period) => ({
          id: generateUlid(),
          effectiveDate: `${period}-01`,
          type: 'budget_allocation',
          narration: `Budget target for ${category} (${period})`,
          postings: [{ account: category, amount, currency }],
          meta: { period, category, currency, amount },
        }));
        const written = this.store.appendMany(batch);
        return written[written.length - 1];
      }

      case 'define_account': {
        const account = command.account.trim().toLowerCase();
        const label = command.label.trim();
        const kind = command.accountKind.trim().toLowerCase();
        const currency = command.currency.trim().toUpperCase();

        const meta: Record<string, string> = {
          account,
          label,
          kind,
          currency,
        };
        const optionalFields = {
          institution: command.institution,
          last4: command.last4,
          creditLimit: command.creditLimit,
          statementDay: command.statementDay,
          dueDay: command.dueDay,
          apr: command.apr,
          interestRate: command.interestRate,
          goalAmount: command.goalAmount,
          cardStyle: command.cardStyle,
          notes: command.notes,
        };
        for (const [k, v] of Object.entries(optionalFields)) {
          if (v !== undefined && v.trim().length > 0) {
            meta[k] = v.trim();
          }
        }

        const defEvent = this.store.append({
          id: generateUlid(),
          effectiveDate: todayIso(),
          type: 'account_definition',
          narration: `Account ${label} (${account})`,
          postings: [],
          meta,
        });

        if (
          command.openingBalance !== undefined &&
          command.openingBalance.trim().length > 0 &&
          isValidDecimalString(command.openingBalance) &&
          !isZeroDecimal(command.openingBalance)
        ) {
          const absAmt = toDecimal(command.openingBalance).abs().toFixed(2);
          const isLiability = kind === 'credit_card';
          const openingDate = command.openingBalanceDate?.trim() || todayIso();
          this.store.append({
            id: generateUlid(),
            date: openingDate,
            effectiveDate: openingDate,
            type: 'transaction',
            payee: 'Opening Balance',
            narration: `Opening balance for ${label}`,
            tags: ['opening-balance'],
            postings: isLiability
              ? [
                  { account, amount: `-${absAmt}`, currency },
                  { account: 'equity:opening-balances', amount: absAmt, currency },
                ]
              : [
                  { account, amount: absAmt, currency },
                  { account: 'equity:opening-balances', amount: `-${absAmt}`, currency },
                ],
          });
        }

        return defEvent;
      }

      case 'reconcile_account': {
        const account = command.account.trim().toLowerCase();
        const currency = command.currency.trim().toUpperCase();
        const effectiveDate = command.effectiveDate?.trim() || todayIso();

        const currentMap = this.getAccountBalancesMap();
        const currentDec = currentMap.get(`${account}|${currency}`) ?? new Decimal(0);
        const targetAbs = toDecimal(command.targetBalance);
        const desiredDec = command.isLiability ? targetAbs.abs().negated() : targetAbs;
        const deltaDec = desiredDec.minus(currentDec);

        if (deltaDec.isZero()) {
          return this.store.append({
            id: generateUlid(),
            date: effectiveDate,
            effectiveDate,
            type: 'balance_assertion',
            narration: `Verified balance for ${account}`,
            postings: [
              { account, amount: desiredDec.toFixed(2), currency },
            ],
          });
        }

        const deltaStr = deltaDec.toFixed(2);
        const counterStr = deltaDec.negated().toFixed(2);
        return this.store.append({
          id: generateUlid(),
          date: effectiveDate,
          effectiveDate,
          type: 'transaction',
          payee: 'Balance Adjustment',
          narration: `Reconciled ${account} to ${desiredDec.toFixed(2)} ${currency}`,
          tags: ['reconciliation'],
          postings: [
            { account, amount: deltaStr, currency },
            { account: 'equity:opening-balances', amount: counterStr, currency },
          ],
        });
      }

      case 'define_category': {
        const category = command.category.trim().toLowerCase();
        const section = classifyBudgetSection(category);
        const meta: Record<string, string> = {
          category,
          section,
          archived: command.archived ? '1' : '0',
        };
        if (command.groupId && command.groupId.trim().length > 0) {
          meta.groupId = command.groupId.trim();
        }
        return this.store.append({
          id: generateUlid(),
          effectiveDate: todayIso(),
          type: 'category_definition',
          narration: `Category ${category}`,
          postings: [],
          meta,
        });
      }

      case 'save_budget_groups': {
        const config: BudgetGroupConfig = {
          incomeLabel: command.incomeLabel.trim() || DEFAULT_BUDGET_GROUP_CONFIG.incomeLabel,
          incomeColor: command.incomeColor?.trim() || undefined,
          savingsLabel: command.savingsLabel.trim() || DEFAULT_BUDGET_GROUP_CONFIG.savingsLabel,
          savingsColor: command.savingsColor?.trim() || undefined,
          expenseGroups:
            command.expenseGroups.length > 0
              ? command.expenseGroups.map((g) => ({
                  id: g.id.trim(),
                  label: g.label.trim(),
                  ...(g.color?.trim() ? { color: g.color.trim() } : {}),
                }))
              : DEFAULT_BUDGET_GROUP_CONFIG.expenseGroups,
          ...(command.categoryLabels && Object.keys(command.categoryLabels).length > 0
            ? { categoryLabels: command.categoryLabels }
            : {}),
        };
        return this.store.append({
          id: generateUlid(),
          effectiveDate: todayIso(),
          type: 'budget_group_config',
          narration: 'Updated budget group layout',
          postings: [],
          meta: {
            configJson: JSON.stringify(config),
          },
        });
      }

      case 'attach_statement': {
        const account = command.account.trim().toLowerCase();
        const period = command.period.trim();
        const sha256 = command.attachmentSha256.trim().toLowerCase();
        return this.store.append({
          id: generateUlid(),
          effectiveDate: command.effectiveDate?.trim() || todayIso(),
          type: 'statement_attachment',
          narration: `Attached statement ${command.originalName} (${period}) for ${account}`,
          postings: [],
          meta: {
            account,
            period,
            attachmentSha256: sha256,
            originalName: command.originalName.trim(),
            sizeBytes: String(command.sizeBytes),
          },
        });
      }

      case 'raw_event': {
        return this.store.append(command.event);
      }
    }
  }

  /** Rebuilds the disposable SQLite index deterministically from ledger.jsonl. */
  rebuildIndex(): RebuildResult {
    return this.store.rebuildIndex();
  }

  /** Sub-millisecond 3-tier auto-fill suggestion lookup for Quick Entry. */
  suggestEntry(input: SuggestEntryInput): EntrySuggestion | null {
    return this.store.suggestEntry(input);
  }

  /** Returns frecency-ranked payee completions for Quick Entry autocomplete. */
  completePayee(query: string, limit = 6): PayeeCompletionOption[] {
    return this.store.completePayee(query, limit);
  }

  /** Executes a published view query with exact decimal arithmetic. */
  queryView<T = unknown>(view: ViewName, params: ViewQueryParams = {}): ViewQueryResult<T> {
    switch (view) {
      case 'v_ledger_entries':
        return this.queryLedgerEntries(params) as ViewQueryResult<T>;
      case 'v_budget_vs_actual':
        return this.queryBudgetVsActual(params) as ViewQueryResult<T>;
      case 'v_unbudgeted_spend':
        return this.queryUnbudgetedSpend(params) as ViewQueryResult<T>;
      case 'v_monthly_cashflow':
        return this.queryMonthlyCashflow(params) as ViewQueryResult<T>;
      case 'v_category_breakdown':
        return this.queryCategoryBreakdown(params) as ViewQueryResult<T>;
      case 'v_spending_trend':
        return this.querySpendingTrend(params) as ViewQueryResult<T>;
      case 'v_dashboard_kpis':
        return this.queryDashboardKpis(params) as ViewQueryResult<T>;
      case 'v_periods':
        return this.queryPeriods() as ViewQueryResult<T>;
      case 'v_accounts':
        return this.queryAccounts(params) as ViewQueryResult<T>;
      case 'v_annual_budget_plan':
        return this.queryAnnualBudgetPlan(params) as ViewQueryResult<T>;
      case 'v_funds':
        return this.queryFunds(params) as ViewQueryResult<T>;
      case 'v_receivables':
        return this.queryReceivables(params) as ViewQueryResult<T>;
      case 'v_statements':
        return this.queryStatements(params) as ViewQueryResult<T>;
      default:
        throw new Error(`Unknown published view: ${String(view)}`);
    }
  }

  private getAccountBalancesMap(): Map<string, Decimal> {
    const db = this.store.getDb();
    const rows = db
      .prepare(`
        SELECT lower(p.account) AS account, p.currency, p.amount
        FROM postings p
        JOIN events e ON e.id = p.event_id
        WHERE e.is_voided = 0
          AND e.type IN ('transaction', 'correction')
      `)
      .all() as Array<{ account: string; currency: string; amount: string }>;

    const balances = new Map<string, Decimal>();
    for (const r of rows) {
      const key = `${r.account}|${r.currency.toUpperCase()}`;
      balances.set(key, (balances.get(key) ?? new Decimal(0)).plus(toDecimal(r.amount)));
    }
    return balances;
  }

  private queryAccounts(params: ViewQueryParams): ViewQueryResult<AccountDefinition> {
    const db = this.store.getDb();
    const args: unknown[] = [];
    let curClause = '';
    if (params.currency) {
      curClause = 'WHERE currency = ?';
      args.push(params.currency.toUpperCase());
    }

    const rawRows = db
      .prepare(
        `SELECT account, label, kind, currency, meta_json FROM accounts ${curClause} ORDER BY kind ASC, label ASC`,
      )
      .all(...args) as Array<{
      account: string;
      label: string;
      kind: AccountKind;
      currency: string;
      meta_json: string;
    }>;

    const balances = this.getAccountBalancesMap();

    const enrich = (base: AccountDefinition, meta: Record<string, string> = {}): AccountDefinition => {
      const balDec = balances.get(`${base.account.toLowerCase()}|${base.currency.toUpperCase()}`) ?? new Decimal(0);
      const currentBalance = balDec.toFixed(2);
      const creditLimit = meta.creditLimit;
      let availableCredit: string | null = null;
      if (base.kind === 'credit_card' && creditLimit && isValidDecimalString(creditLimit)) {
        const owed = balDec.isNegative() ? balDec.abs() : new Decimal(0);
        availableCredit = toDecimal(creditLimit).minus(owed).toFixed(2);
      }

      return {
        ...base,
        institution: meta.institution,
        last4: meta.last4,
        creditLimit: meta.creditLimit,
        statementDay: meta.statementDay,
        dueDay: meta.dueDay,
        apr: meta.apr,
        interestRate: meta.interestRate,
        goalAmount: meta.goalAmount,
        cardStyle: meta.cardStyle,
        notes: meta.notes,
        currentBalance,
        availableCredit,
      };
    };

    if (rawRows.length === 0) {
      const defaults = params.currency
        ? DEFAULT_ACCOUNTS.filter((a) => a.currency === params.currency!.toUpperCase())
        : DEFAULT_ACCOUNTS;
      const fallback = (defaults.length > 0 ? defaults : DEFAULT_ACCOUNTS).map((a) => enrich(a));
      return { view: 'v_accounts', rows: fallback, total: fallback.length };
    }

    const rows = rawRows.map((r) => {
      let meta: Record<string, string> = {};
      try {
        meta = JSON.parse(r.meta_json || '{}') as Record<string, string>;
      } catch {
        meta = {};
      }
      return enrich(
        {
          account: r.account,
          label: r.label,
          kind: r.kind,
          currency: r.currency,
        },
        meta,
      );
    });

    return { view: 'v_accounts', rows, total: rows.length };
  }

  private queryPeriods(): ViewQueryResult<string> {
    const db = this.store.getDb();
    const rows = db
      .prepare('SELECT DISTINCT period FROM events ORDER BY period DESC')
      .all() as Array<{ period: string }>;
    const set = new Set(rows.map((r) => r.period));
    set.add(currentPeriod());
    const periods = Array.from(set).sort((a, b) => b.localeCompare(a));
    return { view: 'v_periods', rows: periods, total: periods.length };
  }

  private queryLedgerEntries(params: ViewQueryParams): ViewQueryResult<LedgerEntryRow> {
    const db = this.store.getDb();
    const conditions: string[] = ["e.type IN ('transaction', 'correction')"];
    const args: unknown[] = [];

    if (!params.includeVoided) {
      conditions.push('e.is_voided = 0');
    }
    if (params.startPeriod || params.endPeriod) {
      if (params.startPeriod) {
        conditions.push('e.period >= ?');
        args.push(params.startPeriod);
      }
      if (params.endPeriod) {
        conditions.push('e.period <= ?');
        args.push(params.endPeriod);
      }
    } else if (params.period) {
      conditions.push('e.period = ?');
      args.push(params.period);
    }

    const sql = `
      SELECT
        e.id AS event_id,
        COALESCE(e.posted_date, e.effective_date) AS posted_date,
        e.effective_date,
        e.period,
        e.type,
        e.payee,
        e.narration,
        e.tags_json,
        e.meta_json,
        e.is_voided,
        e.replaced_by,
        p.account,
        p.amount,
        p.currency
      FROM events e
      LEFT JOIN postings p ON p.event_id = e.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY e.effective_date DESC, e.id DESC, p.id ASC
    `;

    const rawRows = db.prepare(sql).all(...args) as Array<{
      event_id: string;
      posted_date: string;
      effective_date: string;
      period: string;
      type: LedgerEvent['type'];
      payee: string | null;
      narration: string | null;
      tags_json: string;
      meta_json: string | null;
      is_voided: number;
      replaced_by: string | null;
      account: string | null;
      amount: string | null;
      currency: string | null;
    }>;

    // Load friendly labels for payment accounts
    const accountRows = db
      .prepare('SELECT account, label FROM accounts')
      .all() as Array<{ account: string; label: string }>;
    const accountLabels = new Map<string, string>();
    for (const a of DEFAULT_ACCOUNTS) {
      accountLabels.set(a.account.toLowerCase(), a.label);
    }
    for (const a of accountRows) {
      accountLabels.set(a.account.toLowerCase(), a.label);
    }

    const map = new Map<string, LedgerEntryRow>();
    for (const r of rawRows) {
      let entry = map.get(r.event_id);
      if (!entry) {
        let tags: string[] = [];
        try {
          tags = JSON.parse(r.tags_json) as string[];
        } catch {
          tags = [];
        }
        let fund: string | undefined;
        if (r.meta_json) {
          try {
            const meta = JSON.parse(r.meta_json) as Record<string, unknown>;
            if (typeof meta.fund === 'string' && meta.fund.trim()) {
              fund = meta.fund.trim().toLowerCase();
            }
          } catch {
            fund = undefined;
          }
        }
        entry = {
          eventId: r.event_id,
          date: r.posted_date,
          effectiveDate: r.effective_date,
          period: r.period,
          type: r.type,
          entryType: 'Transfer',
          payee: r.payee ?? '',
          narration: r.narration ?? '',
          tags,
          isVoided: r.is_voided === 1,
          replacedBy: r.replaced_by,
          postings: [],
          primaryAccount: '',
          categoryLabel: '',
          primaryAmount: '0.00',
          primaryCurrency: 'MYR',
          paymentAccount: '',
          paymentAccountLabel: '',
          runningBalance: '0.00',
          fund,
        };
        map.set(r.event_id, entry);
      }
      if (r.account && r.amount && r.currency) {
        entry.postings.push({
          account: r.account,
          amount: r.amount,
          currency: r.currency,
        });
      }
    }

    let entries = Array.from(map.values()).map((entry) => {
      const isExplicitTransfer = entry.tags.includes('transfer');
      const allFundOrSavings =
        entry.postings.length >= 2 &&
        entry.postings.every((p) => {
          const l = p.account.toLowerCase();
          return l.startsWith('funds:') || l.startsWith('savings:');
        });
      const primary =
        (isExplicitTransfer || allFundOrSavings
          ? entry.postings[0]
          : entry.postings.find((p) => p.account.toLowerCase().startsWith('expenses:')) ??
            entry.postings.find((p) => p.account.toLowerCase().startsWith('income:')) ??
            entry.postings.find((p) => p.account.toLowerCase().startsWith('savings:')) ??
            entry.postings.find((p) => p.account.toLowerCase().startsWith('funds:')) ??
            entry.postings[0]);
      if (primary) {
        entry.primaryAccount = primary.account;
        entry.entryType =
          isExplicitTransfer || allFundOrSavings ? 'Transfer' : deriveEntryType(primary.account);
        entry.categoryLabel =
          isExplicitTransfer || allFundOrSavings
            ? accountLabels.get(primary.account.toLowerCase()) ??
              formatAccountSegmentLabel(primary.account)
            : formatAccountSegmentLabel(primary.account);
        entry.primaryAmount = toDecimal(primary.amount).toFixed(2);
        entry.primaryCurrency = primary.currency;
      }
      const offset =
        entry.postings.find((p) => {
          const l = p.account.toLowerCase();
          return l.startsWith('assets:') || l.startsWith('liabilities:') || l.startsWith('equity:');
        }) ?? entry.postings.find((p) => p.account !== entry.primaryAccount);
      if (offset) {
        entry.paymentAccount = offset.account;
        entry.paymentAccountLabel =
          accountLabels.get(offset.account.toLowerCase()) ??
          formatAccountSegmentLabel(offset.account);
        if (entry.postings.length > 2) {
          entry.primaryAmount = toDecimal(offset.amount).abs().toFixed(2);
        }
      }
      return entry;
    });

    // Compute chronological running operating balance per currency BEFORE search/pagination filters
    const ascending = [...entries].sort(
      (a, b) =>
        a.effectiveDate.localeCompare(b.effectiveDate) || a.eventId.localeCompare(b.eventId),
    );
    const balanceByCurrency = new Map<string, Decimal>();
    for (const entry of ascending) {
      const cur = entry.primaryCurrency.toUpperCase();
      let bal = balanceByCurrency.get(cur) ?? new Decimal(0);
      if (!entry.isVoided && entry.postings.length > 0) {
        // For multi-line split entries involving an offset account, sum all postings in primary category root
        if (entry.postings.length > 2 && entry.paymentAccount) {
          let splitImpact = new Decimal(0);
          for (const p of entry.postings) {
            const pType = deriveEntryType(p.account);
            if (pType === 'Income') splitImpact = splitImpact.plus(toDecimal(p.amount).abs());
            else if (pType === 'Expenses' || pType === 'Savings') {
              splitImpact = splitImpact.minus(toDecimal(p.amount).abs());
            }
          }
          bal = bal.plus(splitImpact);
        } else {
          const amt = toDecimal(entry.primaryAmount).abs();
          if (entry.entryType === 'Income') bal = bal.plus(amt);
          else if (entry.entryType === 'Expenses' || entry.entryType === 'Savings') {
            bal = bal.minus(amt);
          }
        }
      }
      balanceByCurrency.set(cur, bal);
      entry.runningBalance = bal.toFixed(2);
    }

    if (!params.includeVoided) {
      entries = entries.filter((e) => e.postings.length > 0);
    }

    if (params.account) {
      const acc = params.account.trim().toLowerCase();
      entries = entries.filter((e) =>
        e.postings.some((p) => p.account.toLowerCase().includes(acc)),
      );
    }

    if (params.search) {
      const q = params.search.trim().toLowerCase();
      entries = entries.filter(
        (e) =>
          e.payee.toLowerCase().includes(q) ||
          e.narration.toLowerCase().includes(q) ||
          e.tags.some((t) => t.toLowerCase().includes(q)) ||
          e.postings.some((p) => p.account.toLowerCase().includes(q)) ||
          e.effectiveDate.includes(q) ||
          e.date.includes(q),
      );
    }

    const total = entries.length;
    const offset = params.offset ?? 0;
    const limit = params.limit ?? 100;
    const page = entries.slice(offset, offset + limit);

    return { view: 'v_ledger_entries', rows: page, total };
  }

  private getActualsByCategoryPrefix(
    range: { period?: string; startPeriod?: string; endPeriod?: string },
    currencyFilter?: string,
  ): Map<string, { category: string; currency: string; sum: Decimal; txIds: Set<string> }> {
    const db = this.store.getDb();
    const conditions: string[] = [
      'e.is_voided = 0',
      "e.type IN ('transaction', 'correction')",
    ];
    const args: unknown[] = [];

    if (range.startPeriod || range.endPeriod) {
      if (range.startPeriod) {
        conditions.push('p.period >= ?');
        args.push(range.startPeriod);
      }
      if (range.endPeriod) {
        conditions.push('p.period <= ?');
        args.push(range.endPeriod);
      }
    } else {
      conditions.push('p.period = ?');
      args.push(range.period ?? currentPeriod());
    }

    if (currencyFilter) {
      conditions.push('p.currency = ?');
      args.push(currencyFilter.toUpperCase());
    }

    const rows = db
      .prepare(`
        SELECT p.category_prefix AS category, p.currency, p.amount, p.event_id
        FROM postings p
        JOIN events e ON e.id = p.event_id
        WHERE ${conditions.join(' AND ')}
      `)
      .all(...args) as Array<{
      category: string;
      currency: string;
      amount: string;
      event_id: string;
    }>;

    const map = new Map<
      string,
      { category: string; currency: string; sum: Decimal; txIds: Set<string> }
    >();
    for (const r of rows) {
      const key = `${r.category}|${r.currency}`;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          category: r.category,
          currency: r.currency,
          sum: new Decimal(0),
          txIds: new Set(),
        };
        map.set(key, bucket);
      }
      bucket.sum = bucket.sum.plus(toDecimal(r.amount));
      bucket.txIds.add(r.event_id);
    }
    return map;
  }

  private getExpenseActualsByCategory(
    range: { period?: string; startPeriod?: string; endPeriod?: string },
    currencyFilter?: string,
  ): Map<string, { category: string; currency: string; sum: Decimal; txIds: Set<string> }> {
    const all = this.getActualsByCategoryPrefix(range, currencyFilter);
    const out = new Map<
      string,
      { category: string; currency: string; sum: Decimal; txIds: Set<string> }
    >();
    for (const [k, v] of all.entries()) {
      if (v.category.toLowerCase().startsWith('expenses:')) {
        out.set(k, v);
      }
    }
    return out;
  }

  private queryBudgetVsActual(params: ViewQueryParams): ViewQueryResult<BudgetVsActualRow> {
    const db = this.store.getDb();
    const hasRange = Boolean(params.startPeriod || params.endPeriod);
    const periodLabel = hasRange
      ? `${params.startPeriod ?? '…'}..${params.endPeriod ?? '…'}`
      : (params.period ?? currentPeriod());

    const conditions: string[] = [];
    const args: unknown[] = [];
    if (hasRange) {
      if (params.startPeriod) {
        conditions.push('period >= ?');
        args.push(params.startPeriod);
      }
      if (params.endPeriod) {
        conditions.push('period <= ?');
        args.push(params.endPeriod);
      }
    } else {
      conditions.push('period = ?');
      args.push(params.period ?? currentPeriod());
    }
    if (params.currency) {
      conditions.push('currency = ?');
      args.push(params.currency.toUpperCase());
    }

    const targetsRaw = db
      .prepare(`
        SELECT period, category, currency, budgeted
        FROM v_budget_vs_actual
        ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}
        ORDER BY category ASC, currency ASC
      `)
      .all(...args) as Array<{
      period: string;
      category: string;
      currency: string;
      budgeted: string;
    }>;

    // Sum budget targets per (category, currency) across the selected range
    const targetMap = new Map<
      string,
      { category: string; currency: string; budgetedDec: Decimal }
    >();
    for (const t of targetsRaw) {
      const key = `${t.category}|${t.currency}`;
      const existing = targetMap.get(key);
      if (existing) {
        existing.budgetedDec = existing.budgetedDec.plus(toDecimal(t.budgeted));
      } else {
        targetMap.set(key, {
          category: t.category,
          currency: t.currency,
          budgetedDec: toDecimal(t.budgeted),
        });
      }
    }

    const actuals = this.getActualsByCategoryPrefix(params, params.currency);

    const sectionOrder: Record<BudgetSection, number> = {
      income: 0,
      expenses: 1,
      savings: 2,
    };

    const rows: BudgetVsActualRow[] = Array.from(targetMap.values())
      .map((t) => {
        const section = classifyBudgetSection(t.category);
        const key = `${t.category}|${t.currency}`;
        const bucket = actuals.get(key);
        const actualDec = bucket ? bucket.sum.abs() : new Decimal(0);
        const budgetedDec = t.budgetedDec;
        const diff = budgetedDec.minus(actualDec);
        const remainingDec = diff.gt(0) ? diff : new Decimal(0);
        const excessDec = actualDec.gt(budgetedDec)
          ? actualDec.minus(budgetedDec)
          : new Decimal(0);
        const percentUsed = computePercentUsed(actualDec.toFixed(2), budgetedDec.toFixed(2));
        return {
          section,
          period: periodLabel,
          category: t.category,
          currency: t.currency,
          budgeted: budgetedDec.toFixed(2),
          actual: actualDec.toFixed(2),
          remaining: remainingDec.toFixed(2),
          excess: excessDec.toFixed(2),
          percentUsed,
          isOverBudget: actualDec.gt(budgetedDec),
        };
      })
      .sort(
        (a, b) =>
          sectionOrder[a.section] - sectionOrder[b.section] ||
          a.category.localeCompare(b.category),
      );

    return { view: 'v_budget_vs_actual', rows, total: rows.length };
  }

  private queryAnnualBudgetPlan(
    params: ViewQueryParams,
  ): ViewQueryResult<AnnualBudgetPlanResult> {
    const db = this.store.getDb();
    const year = params.year ?? (params.period ? params.period.slice(0, 4) : todayIso().slice(0, 4));
    const currency = (params.currency ?? 'MYR').toUpperCase();

    // 1. Load ledger-backed budget group config (sole source of truth)
    const cfgRow = db
      .prepare("SELECT config_json FROM budget_groups WHERE id = 'default'")
      .get() as { config_json: string } | undefined;
    let groupConfig: BudgetGroupConfig = DEFAULT_BUDGET_GROUP_CONFIG;
    if (cfgRow?.config_json) {
      try {
        const parsed = JSON.parse(cfgRow.config_json) as Partial<BudgetGroupConfig>;
        if (Array.isArray(parsed.expenseGroups) && parsed.expenseGroups.length > 0) {
          groupConfig = {
            incomeLabel: parsed.incomeLabel?.trim() || DEFAULT_BUDGET_GROUP_CONFIG.incomeLabel,
            incomeColor: parsed.incomeColor?.trim() || undefined,
            savingsLabel: parsed.savingsLabel?.trim() || DEFAULT_BUDGET_GROUP_CONFIG.savingsLabel,
            savingsColor: parsed.savingsColor?.trim() || undefined,
            expenseGroups: parsed.expenseGroups,
            categoryLabels: parsed.categoryLabels ?? {},
          };
        }
      } catch {
        groupConfig = DEFAULT_BUDGET_GROUP_CONFIG;
      }
    }

    // 2. Build timeless active category registry across ALL years:
    //    category_definition ∪ budget_targets (all years) ∪ non-voided transaction postings
    const rowMap = new Map<string, AnnualBudgetRow>();
    const archivedSet = new Set<string>();

    const catDefs = db
      .prepare('SELECT category, section, group_id, archived FROM categories')
      .all() as Array<{
      category: string;
      section: BudgetSection;
      group_id: string | null;
      archived: number;
    }>;

    for (const def of catDefs) {
      if (def.archived === 1) {
        archivedSet.add(def.category);
        continue;
      }
      rowMap.set(def.category, {
        section: def.section || classifyBudgetSection(def.category),
        category: def.category,
        groupId: def.group_id,
        currency,
        months: emptyMonthMap(),
        total: '0.00',
      });
    }

    const ensureCategory = (rawCat: string) => {
      const cat = rawCat.trim().toLowerCase();
      if (!cat || archivedSet.has(cat)) return;
      if (
        !cat.startsWith('income:') &&
        !cat.startsWith('expenses:') &&
        !cat.startsWith('savings:') &&
        !cat.startsWith('funds:')
      ) {
        return;
      }
      if (!rowMap.has(cat)) {
        rowMap.set(cat, {
          section: classifyBudgetSection(cat),
          category: cat,
          groupId: null,
          currency,
          months: emptyMonthMap(),
          total: '0.00',
        });
      }
    };

    const allBudgetCats = db
      .prepare('SELECT DISTINCT category FROM budget_targets')
      .all() as Array<{ category: string }>;
    for (const c of allBudgetCats) {
      ensureCategory(c.category);
    }

    const allTxCats = db
      .prepare(`
        SELECT DISTINCT p.category_prefix AS category
        FROM postings p
        JOIN events e ON e.id = p.event_id
        WHERE e.is_voided = 0
          AND e.type IN ('transaction', 'correction')
      `)
      .all() as Array<{ category: string }>;
    for (const c of allTxCats) {
      ensureCategory(c.category);
    }

    // 3. Overlay ONLY the selected year's budgeted amounts (timeless structure + scoped values)
    const raw = db
      .prepare(`
        SELECT period, category, currency, amount
        FROM budget_targets
        WHERE period LIKE ? AND currency = ?
        ORDER BY category ASC, period ASC
      `)
      .all(`${year}-%`, currency) as Array<{
      period: string;
      category: string;
      currency: string;
      amount: string;
    }>;

    for (const r of raw) {
      const month = r.period.slice(5, 7);
      if (!(MONTHS as readonly string[]).includes(month)) continue;
      if (archivedSet.has(r.category)) continue;
      ensureCategory(r.category);
      const entry = rowMap.get(r.category);
      if (entry) {
        entry.months[month] = toDecimal(r.amount).toFixed(2);
      }
    }

    const sectionOrder: Record<BudgetSection, number> = {
      income: 0,
      expenses: 1,
      savings: 2,
    };

    const rows = Array.from(rowMap.values())
      .map((row) => {
        let rowTotal = new Decimal(0);
        for (const m of MONTHS) {
          rowTotal = rowTotal.plus(toDecimal(row.months[m]));
        }
        return { ...row, total: rowTotal.toFixed(2) };
      })
      .sort(
        (a, b) =>
          sectionOrder[a.section] - sectionOrder[b.section] ||
          a.category.localeCompare(b.category),
      );

    const monthlyIncome = emptyMonthMap();
    const monthlyExpenses = emptyMonthMap();
    const monthlySavings = emptyMonthMap();
    const monthlyUnassigned = emptyMonthMap();

    let yearInc = new Decimal(0);
    let yearExp = new Decimal(0);
    let yearSav = new Decimal(0);

    for (const m of MONTHS) {
      let inc = new Decimal(0);
      let exp = new Decimal(0);
      let sav = new Decimal(0);
      for (const row of rows) {
        const val = toDecimal(row.months[m]);
        if (row.section === 'income') inc = inc.plus(val);
        else if (row.section === 'expenses') exp = exp.plus(val);
        else sav = sav.plus(val);
      }
      const un = inc.minus(exp).minus(sav);
      monthlyIncome[m] = inc.toFixed(2);
      monthlyExpenses[m] = exp.toFixed(2);
      monthlySavings[m] = sav.toFixed(2);
      monthlyUnassigned[m] = un.toFixed(2);
      yearInc = yearInc.plus(inc);
      yearExp = yearExp.plus(exp);
      yearSav = yearSav.plus(sav);
    }

    const result: AnnualBudgetPlanResult = {
      year,
      currency,
      groupConfig,
      rows,
      monthlyIncome,
      monthlyExpenses,
      monthlySavings,
      monthlyUnassigned,
      yearTotals: {
        income: yearInc.toFixed(2),
        expenses: yearExp.toFixed(2),
        savings: yearSav.toFixed(2),
        unassigned: yearInc.minus(yearExp).minus(yearSav).toFixed(2),
      },
    };

    return { view: 'v_annual_budget_plan', rows: [result], total: 1 };
  }

  private queryUnbudgetedSpend(params: ViewQueryParams): ViewQueryResult<UnbudgetedSpendRow> {
    const db = this.store.getDb();
    const hasRange = Boolean(params.startPeriod || params.endPeriod);
    const periodLabel = hasRange
      ? `${params.startPeriod ?? '…'}..${params.endPeriod ?? '…'}`
      : (params.period ?? currentPeriod());

    const conditions: string[] = [];
    const args: unknown[] = [];
    if (hasRange) {
      if (params.startPeriod) {
        conditions.push('period >= ?');
        args.push(params.startPeriod);
      }
      if (params.endPeriod) {
        conditions.push('period <= ?');
        args.push(params.endPeriod);
      }
    } else {
      conditions.push('period = ?');
      args.push(params.period ?? currentPeriod());
    }
    if (params.currency) {
      conditions.push('currency = ?');
      args.push(params.currency.toUpperCase());
    }

    const raw = db
      .prepare(`
        SELECT period, category, currency, amount, event_id
        FROM v_unbudgeted_spend
        ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}
      `)
      .all(...args) as Array<{
      period: string;
      category: string;
      currency: string;
      amount: string;
      event_id: string;
    }>;

    const map = new Map<
      string,
      { category: string; currency: string; sum: Decimal; txIds: Set<string> }
    >();
    for (const r of raw) {
      const key = `${r.category}|${r.currency}`;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          category: r.category,
          currency: r.currency,
          sum: new Decimal(0),
          txIds: new Set(),
        };
        map.set(key, bucket);
      }
      bucket.sum = bucket.sum.plus(toDecimal(r.amount));
      bucket.txIds.add(r.event_id);
    }

    const rows: UnbudgetedSpendRow[] = Array.from(map.values())
      .map((b) => ({
        period: periodLabel,
        category: b.category,
        currency: b.currency,
        actual: normalizeExpenseTotal(b.sum).toFixed(2),
        txCount: b.txIds.size,
      }))
      .sort((a, b) => toDecimal(b.actual).comparedTo(toDecimal(a.actual)));

    return { view: 'v_unbudgeted_spend', rows, total: rows.length };
  }

  private queryMonthlyCashflow(params: ViewQueryParams): ViewQueryResult<MonthlyCashflowRow> {
    const db = this.store.getDb();
    const conditions: string[] = [];
    const args: unknown[] = [];
    if (params.currency) {
      conditions.push('currency = ?');
      args.push(params.currency.toUpperCase());
    }
    if (params.startPeriod) {
      conditions.push('period >= ?');
      args.push(params.startPeriod);
    }
    if (params.endPeriod) {
      conditions.push('period <= ?');
      args.push(params.endPeriod);
    }

    const raw = db
      .prepare(`
        SELECT period, currency, account, amount
        FROM v_monthly_cashflow
        ${conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : ''}
        ORDER BY period ASC
      `)
      .all(...args) as Array<{
      period: string;
      currency: string;
      account: string;
      amount: string;
    }>;

    const map = new Map<
      string,
      { period: string; currency: string; income: Decimal; expenses: Decimal }
    >();
    for (const r of raw) {
      const key = `${r.period}|${r.currency}`;
      let bucket = map.get(key);
      if (!bucket) {
        bucket = {
          period: r.period,
          currency: r.currency,
          income: new Decimal(0),
          expenses: new Decimal(0),
        };
        map.set(key, bucket);
      }
      const lower = r.account.toLowerCase();
      if (lower.startsWith('income:')) {
        bucket.income = bucket.income.plus(toDecimal(r.amount));
      } else if (lower.startsWith('expenses:')) {
        bucket.expenses = bucket.expenses.plus(toDecimal(r.amount));
      }
    }

    const rows: MonthlyCashflowRow[] = Array.from(map.values())
      .map((b) => {
        const inc = normalizeIncomeTotal(b.income);
        const exp = normalizeExpenseTotal(b.expenses);
        const net = inc.minus(exp);
        return {
          period: b.period,
          currency: b.currency,
          income: inc.toFixed(2),
          expenses: exp.toFixed(2),
          net: net.toFixed(2),
        };
      })
      .sort((a, b) => a.period.localeCompare(b.period) || a.currency.localeCompare(b.currency));

    return { view: 'v_monthly_cashflow', rows, total: rows.length };
  }

  private queryCategoryBreakdown(
    params: ViewQueryParams,
  ): ViewQueryResult<CategoryBreakdownRow> {
    const hasRange = Boolean(params.startPeriod || params.endPeriod);
    const periodLabel = hasRange
      ? `${params.startPeriod ?? '…'}..${params.endPeriod ?? '…'}`
      : (params.period ?? currentPeriod());
    const actuals = this.getExpenseActualsByCategory(params, params.currency);

    const items = Array.from(actuals.values()).map((b) => ({
      category: b.category,
      currency: b.currency,
      amountDec: normalizeExpenseTotal(b.sum),
    }));

    let totalSpend = new Decimal(0);
    for (const item of items) {
      totalSpend = totalSpend.plus(item.amountDec);
    }

    const rows: CategoryBreakdownRow[] = items
      .sort((a, b) => b.amountDec.comparedTo(a.amountDec))
      .map((item) => ({
        period: periodLabel,
        category: item.category,
        currency: item.currency,
        amount: item.amountDec.toFixed(2),
        sharePercent: totalSpend.gt(0)
          ? item.amountDec.dividedBy(totalSpend).times(100).toFixed(1)
          : '0.0',
      }));

    return { view: 'v_category_breakdown', rows, total: rows.length };
  }

  private querySpendingTrend(params: ViewQueryParams): ViewQueryResult<SpendingTrendRow> {
    const db = this.store.getDb();
    const period = params.period ?? currentPeriod();
    const currency = params.currency?.toUpperCase() ?? 'MYR';

    const raw = db
      .prepare(`
        SELECT effective_date, period, currency, amount
        FROM v_spending_trend
        WHERE period = ? AND currency = ?
        ORDER BY effective_date ASC
      `)
      .all(period, currency) as Array<{
      effective_date: string;
      period: string;
      currency: string;
      amount: string;
    }>;

    const byDate = new Map<string, Decimal>();
    for (const r of raw) {
      byDate.set(
        r.effective_date,
        (byDate.get(r.effective_date) ?? new Decimal(0)).plus(toDecimal(r.amount)),
      );
    }

    const sortedDates = Array.from(byDate.keys()).sort((a, b) => a.localeCompare(b));
    let cumulative = new Decimal(0);
    const rows: SpendingTrendRow[] = sortedDates.map((date) => {
      const daily = normalizeExpenseTotal(byDate.get(date)!);
      cumulative = cumulative.plus(daily);
      return {
        effectiveDate: date,
        period,
        currency,
        dailySpend: daily.toFixed(2),
        cumulativeSpend: cumulative.toFixed(2),
      };
    });

    return { view: 'v_spending_trend', rows, total: rows.length };
  }

  private queryDashboardKpis(params: ViewQueryParams): ViewQueryResult<DashboardKpis> {
    const hasRange = Boolean(params.startPeriod || params.endPeriod);
    const period = hasRange
      ? `${params.startPeriod ?? '…'}..${params.endPeriod ?? '…'}`
      : (params.period ?? currentPeriod());
    const currency = params.currency?.toUpperCase() ?? 'MYR';

    const matchingCashflow = hasRange
      ? this.queryMonthlyCashflow({
          currency,
          startPeriod: params.startPeriod,
          endPeriod: params.endPeriod,
        }).rows
      : this.queryMonthlyCashflow({ currency }).rows.filter(
          (r) => r.period === period && r.currency === currency,
        );

    let incomeDec = new Decimal(0);
    let spentDec = new Decimal(0);
    for (const r of matchingCashflow) {
      incomeDec = incomeDec.plus(toDecimal(r.income));
      spentDec = spentDec.plus(toDecimal(r.expenses));
    }
    const income = incomeDec.toFixed(2);
    const totalSpent = spentDec.toFixed(2);
    const netCashFlow = incomeDec.minus(spentDec).toFixed(2);

    const budgets = this.queryBudgetVsActual({
      period: hasRange ? undefined : period,
      startPeriod: params.startPeriod,
      endPeriod: params.endPeriod,
      currency,
    }).rows.filter((b) => b.section === 'expenses');
    let totalBudgeted = new Decimal(0);
    let budgetRemaining = new Decimal(0);
    for (const b of budgets) {
      totalBudgeted = totalBudgeted.plus(toDecimal(b.budgeted));
      budgetRemaining = budgetRemaining.plus(toDecimal(b.budgeted).minus(toDecimal(b.actual)));
    }

    const unbudgeted = this.queryUnbudgetedSpend({
      period: hasRange ? undefined : period,
      startPeriod: params.startPeriod,
      endPeriod: params.endPeriod,
      currency,
    }).rows;
    const txCount = this.queryLedgerEntries({
      period: hasRange ? undefined : period,
      startPeriod: params.startPeriod,
      endPeriod: params.endPeriod,
      limit: 1,
    }).total;

    const kpi: DashboardKpis = {
      period,
      currency,
      income,
      totalSpent,
      netCashFlow,
      totalBudgeted: totalBudgeted.toFixed(2),
      budgetRemaining: budgetRemaining.toFixed(2),
      savingsRate: computeSavingsRate(income, totalSpent),
      unbudgetedCount: unbudgeted.length,
      transactionCount: txCount,
    };

    return { view: 'v_dashboard_kpis', rows: [kpi], total: 1 };
  }

  private queryFunds(params: ViewQueryParams): ViewQueryResult<FundSummaryRow> {
    const db = this.store.getDb();
    const curFilter = params.currency?.toUpperCase();

    interface FundAccum {
      fund: string;
      currency: string;
      contributed: Decimal;
      drawn: Decimal;
      txIds: Set<string>;
      lastActivity: string | null;
    }

    const map = new Map<string, FundAccum>();
    const ensure = (fundPath: string, currency: string): FundAccum => {
      const normFund = fundPath.trim().toLowerCase();
      const normCur = currency.trim().toUpperCase();
      const key = `${normFund}|${normCur}`;
      let acc = map.get(key);
      if (!acc) {
        acc = {
          fund: normFund,
          currency: normCur,
          contributed: new Decimal(0),
          drawn: new Decimal(0),
          txIds: new Set(),
          lastActivity: null,
        };
        map.set(key, acc);
      }
      return acc;
    };

    // 1. Seed any explicitly defined savings/funds categories (even with 0 balance)
    const definedCats = db
      .prepare(
        "SELECT category FROM categories WHERE archived = 0 AND (lower(category) LIKE 'funds:%' OR lower(category) LIKE 'savings:%')",
      )
      .all() as Array<{ category: string }>;
    const defaultCur = curFilter ?? 'MYR';
    for (const row of definedCats) {
      ensure(row.category, defaultCur);
    }

    // 2. Contributions: non-voided postings to savings:* or funds:*
    const contribArgs: unknown[] = [];
    let contribCurSql = '';
    if (curFilter) {
      contribCurSql = 'AND p.currency = ?';
      contribArgs.push(curFilter);
    }
    const contribRows = db
      .prepare(`
        SELECT p.account, p.amount, p.currency, p.event_id, e.effective_date
        FROM postings p
        JOIN events e ON e.id = p.event_id
        WHERE e.is_voided = 0
          AND e.type IN ('transaction', 'correction')
          AND (lower(p.account) LIKE 'savings:%' OR lower(p.account) LIKE 'funds:%')
          ${contribCurSql}
      `)
      .all(...contribArgs) as Array<{
      account: string;
      amount: string;
      currency: string;
      event_id: string;
      effective_date: string;
    }>;

    for (const r of contribRows) {
      const acc = ensure(r.account, r.currency);
      acc.contributed = acc.contributed.plus(toDecimal(r.amount));
      acc.txIds.add(r.event_id);
      if (!acc.lastActivity || r.effective_date > acc.lastActivity) {
        acc.lastActivity = r.effective_date;
      }
    }

    // 3. Draws: non-voided transactions referencing meta.fund
    const drawEvents = db
      .prepare(`
        SELECT e.id, e.effective_date, e.meta_json
        FROM events e
        WHERE e.is_voided = 0
          AND e.type IN ('transaction', 'correction')
          AND e.meta_json LIKE '%"fund"%'
      `)
      .all() as Array<{ id: string; effective_date: string; meta_json: string }>;

    const postingStmt = db.prepare(
      'SELECT account, amount, currency FROM postings WHERE event_id = ?',
    );

    for (const ev of drawEvents) {
      let fundPath: string | undefined;
      try {
        const meta = JSON.parse(ev.meta_json) as Record<string, unknown>;
        if (typeof meta.fund === 'string' && meta.fund.trim()) {
          fundPath = meta.fund.trim().toLowerCase();
        }
      } catch {
        continue;
      }
      if (!fundPath) continue;

      const postings = postingStmt.all(ev.id) as Array<{
        account: string;
        amount: string;
        currency: string;
      }>;
      const expensePosting =
        postings.find((p) => p.account.toLowerCase().startsWith('expenses:')) ?? postings[0];
      if (!expensePosting) continue;
      const cur = expensePosting.currency.toUpperCase();
      if (curFilter && cur !== curFilter) continue;

      const acc = ensure(fundPath, cur);
      acc.drawn = acc.drawn.plus(toDecimal(expensePosting.amount).abs());
      acc.txIds.add(ev.id);
      if (!acc.lastActivity || ev.effective_date > acc.lastActivity) {
        acc.lastActivity = ev.effective_date;
      }
    }

    const rows: FundSummaryRow[] = Array.from(map.values())
      .map((a) => ({
        fund: a.fund,
        label: formatAccountSegmentLabel(a.fund),
        currency: a.currency,
        contributed: a.contributed.toFixed(2),
        drawn: a.drawn.toFixed(2),
        balance: a.contributed.minus(a.drawn).toFixed(2),
        txCount: a.txIds.size,
        lastActivity: a.lastActivity,
      }))
      .sort(
        (a, b) =>
          toDecimal(b.balance).comparedTo(toDecimal(a.balance)) ||
          a.label.localeCompare(b.label),
      );

    return { view: 'v_funds', rows, total: rows.length };
  }

  private queryReceivables(params: ViewQueryParams): ViewQueryResult<ReceivableSummaryRow> {
    const db = this.store.getDb();
    const curFilter = params.currency?.toUpperCase();
    const args: unknown[] = [];
    let curSql = '';
    if (curFilter) {
      curSql = 'AND p.currency = ?';
      args.push(curFilter);
    }

    const rowsRaw = db
      .prepare(`
        SELECT p.account, p.amount, p.currency, p.event_id, e.effective_date
        FROM postings p
        JOIN events e ON e.id = p.event_id
        WHERE e.is_voided = 0
          AND e.type IN ('transaction', 'correction')
          AND lower(p.account) LIKE 'assets:receivable:%'
          ${curSql}
      `)
      .all(...args) as Array<{
      account: string;
      amount: string;
      currency: string;
      event_id: string;
      effective_date: string;
    }>;

    const map = new Map<
      string,
      {
        account: string;
        currency: string;
        balance: Decimal;
        txIds: Set<string>;
        lastActivity: string | null;
      }
    >();

    for (const r of rowsRaw) {
      const normAcc = r.account.trim().toLowerCase();
      const normCur = r.currency.trim().toUpperCase();
      const key = `${normAcc}|${normCur}`;
      let acc = map.get(key);
      if (!acc) {
        acc = {
          account: normAcc,
          currency: normCur,
          balance: new Decimal(0),
          txIds: new Set(),
          lastActivity: null,
        };
        map.set(key, acc);
      }
      acc.balance = acc.balance.plus(toDecimal(r.amount));
      acc.txIds.add(r.event_id);
      if (!acc.lastActivity || r.effective_date > acc.lastActivity) {
        acc.lastActivity = r.effective_date;
      }
    }

    const rows: ReceivableSummaryRow[] = Array.from(map.values())
      .filter((a) => !a.balance.isZero())
      .map((a) => ({
        account: a.account,
        label: formatAccountSegmentLabel(a.account.replace(/^assets:receivable:/i, '')) || 'Others',
        currency: a.currency,
        balance: a.balance.toFixed(2),
        txCount: a.txIds.size,
        lastActivity: a.lastActivity,
      }))
      .sort(
        (a, b) =>
          toDecimal(b.balance).comparedTo(toDecimal(a.balance)) ||
          a.label.localeCompare(b.label),
      );

    return { view: 'v_receivables', rows, total: rows.length };
  }

  private queryStatements(params: ViewQueryParams): ViewQueryResult<StatementRecord> {
    const db = this.store.getDb();
    const conditions: string[] = [];
    const args: unknown[] = [];

    if (params.account) {
      conditions.push('lower(account) = ?');
      args.push(params.account.trim().toLowerCase());
    }
    if (params.period) {
      conditions.push('period = ?');
      args.push(params.period.trim());
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const raw = db
      .prepare(`
        SELECT sha256, account, period, original_name, size_bytes, attached_at, event_id
        FROM documents
        ${whereClause}
        ORDER BY period DESC, attached_at DESC, event_id DESC
      `)
      .all(...args) as Array<{
      sha256: string;
      account: string;
      period: string;
      original_name: string;
      size_bytes: number;
      attached_at: string;
      event_id: string;
    }>;

    const rows: StatementRecord[] = raw.map((r) => ({
      sha256: r.sha256,
      account: r.account,
      period: r.period,
      originalName: r.original_name,
      sizeBytes: r.size_bytes,
      attachedAt: r.attached_at,
      eventId: r.event_id,
    }));

    return { view: 'v_statements', rows, total: rows.length };
  }
}
