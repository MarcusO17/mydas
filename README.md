# mydas

**A universal, local-first personal financial ledger. Attach the mental models you actually use.**

Everyone thinks about money differently—monthly envelopes, sinking funds, pre-month spillover cash flow, cost-basis investing, FIRE safe-withdrawal waterfalls, loan payoff schedules, or country-specific tax reliefs. Yet all of those workflows rest on the same universally accepted primitive: **an immutable, double-entry ledger**.

`mydas` separates **truth** from **interpretation**:

* One canonical, append-only `data/ledger.jsonl` log holds your exact financial history forever (ISO-8601 dates, ULIDs, exact decimal strings—never IEEE 754 floats).
* A disposable `data/index.sqlite` cache powers fast queries and published views. Delete it anytime; it rebuilds deterministically from `ledger.jsonl`.
* **Modules** attach to the central ledger through a small **read-from / apply-to** contract. Swapping, adding, or removing a module never corrupts or locks in your underlying data.

See [PRD.md](./PRD.md) for full product requirements, architecture details, and roadmap.

---

## Architecture

```text
data/ledger.jsonl  (append-only source of truth)
        │
        ▼
  @mydas/core      (zero-I/O types, decimal.js math, ULIDs, validation)
  @mydas/store     (atomic JSONL writer/reader + disposable SQLite index)
  @mydas/sdk       (write dispatcher + published view registry)
        │
        ├── Read views (v_ledger_entries, v_budget_vs_actual, ...)
        └── Append-only commands (record_transaction, void_event, set_budget, ...)
        │
        ▼
  Pluggable Modules (@mydas/module-*)
   ├── Included v1:  tracking · planning · dashboard
   └── Roadmap:      funds · portfolio · net-worth · fire · loans · tax-my · importers
        │
        ▼
  Host UI (apps/desktop — Electron, React, Vite)
```

---

## The Ledger-First Contract

Every event in `data/ledger.jsonl` shares one clean, portable shape (no `bookId` / multi-book isolation):

```ts
export interface LedgerEvent {
  id: string;              // ULID (audit/ingestion order)
  effectiveDate: string;   // ISO-8601 (YYYY-MM-DD)
  type:
    | 'transaction'
    | 'balance_assertion'
    | 'rate_snapshot'
    | 'correction'
    | 'budget_allocation';
  payee?: string;
  narration?: string;
  tags?: string[];
  postings: Array<{
    account: string;       // e.g. "expenses:food", "assets:checking"
    amount: string;        // exact decimal string, e.g. "-12.50"
    currency: string;      // e.g. "MYR", "USD"
  }>;
  meta?: Record<string, string>;
}
```

* **Prior lines are never edited in place.** Mistakes are corrected by appending a `correction` event referencing the original ULID via `meta.voids` or `meta.replaces`.
* **Modules never bypass the ledger.** They query published SQL views (`mydas:queryView`) and emit validated events (`mydas:write`)—meaning Electron's renderer has zero Node or filesystem access.

---

## Modules

### Included in v1

| Package | Mental Model |
| --- | --- |
| `@mydas/module-tracking` | Universal transaction recording, split postings, historical backfill, voids, and searchable ledger (`v_ledger_entries`). |
| `@mydas/module-planning` | Monthly category envelopes (`YYYY-MM`), inline cap updates, actual vs. remaining (`v_budget_vs_actual`), and unbudgeted spend (`v_unbudgeted_spend`). |
| `@mydas/module-dashboard` | Read-only overview KPIs (**Net Cash Flow**, **Total Spent**, **Budget Remaining**, **Savings Rate**), cash flow, category breakdown, and cumulative trend. |

### Planned Mental-Model Modules

* **`funds`** — Sinking funds & reserves (Emergency, Holiday, Car/Home upkeep) with cyclic amortization targets.
* **`portfolio`** — Multi-currency trade log, cost basis, fees, realized P/L, and FX conversion snapshots.
* **`net-worth`** — Rolling account, asset, debt, and statutory retirement balances reconciled via `balance_assertion` events.
* **`fire`** — SWR safe withdrawal projections, Coast FI, and expense-coverage waterfall.
* **`loans`** — Amortization schedules and extra-principal interest-savings simulator.
* **Regional Tax Packs** (e.g., `tax-my`) — Jurisdiction-specific brackets, capped reliefs, and annual summaries.
* **`importers`** — Migration helpers for legacy Excel workbooks (`.xlsx`) and CSV statements.

---

## Repository Structure

```text
mydas/
├── data/                  # Created automatically on launch (ledger.jsonl, index.sqlite)
├── packages/
│   ├── core/              # Zero-I/O domain types, decimal.js math, ULIDs, validation
│   ├── store/             # Append-only JSONL log + better-sqlite3 disposable index
│   ├── sdk/               # Write command dispatcher + published SQL view queries
│   └── modules/           # tracking, planning, dashboard
├── apps/
│   └── desktop/           # Electron desktop app (main, preload, renderer)
├── scripts/               # Electron-ABI test runner
└── tests/                 # Vitest unit & integration tests
```

---

## Quickstart

Prerequisites: **Node.js >= 22** and **pnpm 10**.

```powershell
# 1. Install workspace dependencies
pnpm install

# 2. Build all packages and the desktop app
pnpm run build

# 3. Run unit & integration tests (executed under Electron's Node ABI)
pnpm test

# 4. Launch the Electron desktop app
pnpm --filter @mydas/desktop start
```

Press **`Ctrl+N`** (or **`Cmd+N`**) inside the app to open Quick Entry. Use **Rebuild Index** in the sidebar at any time to regenerate `data/index.sqlite` cleanly from `data/ledger.jsonl`.

> **Note on `better-sqlite3`:** The native binary is matched to Electron 34's Node ABI (`132`). `pnpm test` runs Vitest via [scripts/run-tests.mjs](./scripts/run-tests.mjs) using Electron's embedded Node runtime so tests and the desktop app share the same binary without rebuilding.

---

## License

See [LICENSE](./LICENSE).
