# Product Requirements Document (PRD): `mydas` — Ledger-First Personal Finance Platform

**Status:** Draft (Rev 3) · **Platform:** Electron Desktop (`apps/desktop`) · **Data Model:** Single local-first, append-only `.jsonl` + disposable SQLite index · **Architecture:** Universal ledger kernel + pluggable mental-model modules · **Design System:** See [DESIGN.md](./DESIGN.md)

## Changes in This Revision (Rev 3)

* **Shifted from a fixed 3-tab budget app to a ledger-first platform:** `mydas` is a universal, immutable double-entry ledger core onto which users and developers attach composable modules matching their own financial mental models.
* **Defined the Read-From / Apply-To module contract:** Every module is strictly a lens or command emitter layered on top of `ledger.jsonl` and `index.sqlite`—adding, swapping, or removing a module never corrupts or locks in underlying history.
* **Mapped real-world mental-model workflows:** Captured lessons from multi-tab spreadsheet systems (e.g., sinking funds, late-income date shifting, pre-month spillover, active vs. passive savings rate, cost-basis trade logs, statutory retirement rollups like EPF, FIRE/SWR waterfalls, loan amortization, and regional tax calculators) as optional, attachable modules rather than hardcoded core assumptions.

*(Rev 2 retained: single canonical ledger directory `data/` with no `books/<book-id>/`, no `bookId` fields, no book-switcher UI, and no `mydas:listBooks` IPC.)*

---

## 1. Product Vision & Principles

People do not share a single financial mental model. One person thinks in zero-based monthly envelopes; another tracks sinking funds for irregular car/home bills; another focuses on pre-month spillover cash flow, cost-basis investing, FIRE safe-withdrawal waterfalls, or regional tax reliefs (e.g., Malaysia EPF/LHDN). Hardcoding one worldview into a finance app forces everyone else back into fragile spreadsheets.

Yet underneath every worldview lies the same universally accepted primitive: **a double-entry, append-only ledger**.

* **Ledger as universal truth, modules as mental models:** Every balance, chart, KPI, and projection derives from one immutable, append-only `data/ledger.jsonl` event log using exact decimal strings, ISO-8601 dates, and ULIDs.
* **Read-from / Apply-to contract:** Modules never own isolated silos of financial truth. They only (a) **read** projections/SQL views computed from the ledger and (b) **apply** validated, append-only events through the SDK. Deleting a module or changing mental models never loses data.
* **Zero-I/O core:** Domain types, validation, ULIDs, and `decimal.js` math live in a pure TypeScript package (`packages/core`) so any host (Electron desktop, future CLI/TUI, mobile, sync) and any module reuse the exact same engine.
* **Disposable read layer:** SQLite (`data/index.sqlite`) is strictly a rebuildable cache—deleting it never loses data, and rebuilding it from `ledger.jsonl` is deterministic.
* **Calm, legible craft:** Neutral, distraction-free surfaces, crisp hairline borders, clear visual hierarchy, and `tabular-nums` monospace alignment for every monetary figure (see [DESIGN.md](./DESIGN.md)).

---

## 2. Target User & Problem

* **Primary user:** Technically inclined individuals (often managing multi-currency finances such as `MYR` and `USD`) who outgrew sprawling multi-tab spreadsheets and dislike opinionated cloud SaaS apps.
* **Secondary user:** Developers and power users who want a clean, local-first ledger foundation they can extend with custom mental-model modules, importers, reports, or tax packs without re-implementing accounting integrity.
* **Core problems solved:**
  1. Recording, backfilling, and correcting transactions cleanly with zero floating-point rounding drift.
  2. Avoiding fragile spreadsheet cross-sheet formulas by separating raw ledger facts from pluggable analytical lenses.
  3. Letting each person attach only the views, rules, and planning workflows that fit how they actually think about money.

---

## 3. Module Contract & Extensibility Model

A **module** is a self-contained package that attaches to the central `mydas` ledger through the SDK. It has no direct filesystem access and never mutates prior lines in `ledger.jsonl`.

### 3.1 Core Ledger Primitives

All modules build on the same canonical event log (`LedgerEvent`):

```ts
export interface Posting {
  account: string;   // e.g. "expenses:food", "assets:checking", "income:salary"
  amount: string;    // exact decimal string, e.g. "-12.50" (never IEEE 754 float)
  currency: string;  // uppercase code, e.g. "MYR", "USD"
}

export interface LedgerEvent {
  id: string;              // ULID (preserves ingestion/audit order)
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
  postings: Posting[];
  meta?: Record<string, string>;
}
```

Future extensions (e.g., for `portfolio` lots) remain strictly additive via optional fields or structured `meta` keys (such as `unit`, `quantity`, `price`, `fees`, `fxRate`, `fund`, `period`, `category`, `voids`, `replaces`), keeping the core log backward-compatible and universally readable.

### 3.2 What a Module Provides

| Capability | Purpose |
| --- | --- |
| **Manifest** | Identity metadata (`id`, `name`, `version`, optional dependencies and required capabilities). |
| **Views / Projections** | Named read-only SQLite views or `decimal.js`-backed query handlers registered on top of `events`, `postings`, and `budget_targets`. |
| **Write Commands** | Typed domain actions that validate user intent and emit append-only `LedgerEvent` records via `sdk.write()`. |
| **Interpretation Lenses** *(optional)* | Configurable mental-model rules applied at read/projection time—without rewriting history—such as late-income date shifting (e.g., payday on/after day 20 counted toward next month), pre-month spillover rollover, active vs. passive savings rate definitions, or excluding fund-tagged draws from operating expenses. |
| **UI Surfaces** *(optional)* | Navigation views, dashboard KPI/chart widgets, or quick-entry form extensions rendered by a host such as `apps/desktop`. |

---

## 4. Scope & Module Ecosystem

### 4.1 v1 Core Bundle (Implemented Now)

These three starter modules prove the ledger-first contract end-to-end:

1. **Tracking (`@mydas/module-tracking`):** Universal ledger entry, split postings, historical backfill by `effectiveDate`, append-only void/correction events referencing original ULIDs, and searchable/paginated ledger view (`v_ledger_entries`).
2. **Budgeting (`@mydas/module-planning`):** Monthly category envelopes (`YYYY-MM`), inline cap editing (`budget_allocation` events), actual vs. remaining calculations (`v_budget_vs_actual`), and unbudgeted spend alerts (`v_unbudgeted_spend`).
3. **Dashboard (`@mydas/module-dashboard`):** Read-only overview aggregating four KPI cards (**Net Cash Flow**, **Total Spent**, **Budget Remaining**, **Savings Rate**), monthly cash flow (`v_monthly_cashflow`), category breakdown (`v_category_breakdown`), and daily cumulative spending trend (`v_spending_trend`).

### 4.2 Reference Mental-Model Modules (Roadmap)

Informed by real-world multi-tab personal finance spreadsheets, these workflows belong as **optional attachable modules**, never baked into the core kernel:

| Module | Mental Model & Key Capabilities | Ledger Integration |
| --- | --- | --- |
| **`funds`** | Sinking funds & dedicated reserves (Emergency, Holiday, Sinking Fund) with cyclic amortization targets (e.g., car maintenance every 12 mo, municipal levies every 6 mo). | Reads fund-tagged contributions and draws; keeps fund-drawn expenses separate from operating budget when the lens is enabled. |
| **`portfolio`** | Cost-basis & trade log tracking across multi-currency markets (`MYR`, `USD`, LSE/US/KLSE) with average cost, fees, realized P/L, and FX conversion without manual price maintenance. | Emits trade/fee/cash events and reads `rate_snapshot` events for reporting currency conversion. |
| **`net-worth`** | Rolling balance sheet combining liquid accounts, investments, physical assets, debts, and statutory retirement accounts (e.g., Malaysia EPF employee + employer match). | Reconciles computed ledger balances with `balance_assertion` snapshot events. |
| **`fire`** | Financial Independence & Safe Withdrawal Rate (SWR) planning: Lean/Base/Fat FI targets, Coast FI, and expense-coverage waterfall by category. | Read-only lens over annual operating spend, savings contributions, and invested net worth. |
| **`loans`** | Amortization schedules and extra-principal payment simulation showing interest saved over time. | Read-only calculator optionally linked to liability accounts and emitting payment events. |
| **Regional Tax Packs** *(e.g. `tax-my`)* | Jurisdiction-specific progressive tax brackets, capped reliefs, and chargeable income estimates (e.g., LHDN YA 2026). | Read-only lens pulling annual income, statutory contributions, and relief-eligible expense tags. |
| **`importers`** | One-way migration and backfill from legacy Excel workbooks (`.xlsx`) or CSV statements. | Maps historical rows into validated, append-only `LedgerEvent` entries with deterministic deduplication metadata. |

### 4.3 Out of Scope for v1

* Multi-book isolation / book switching (`books/<book-id>/`, `bookId`)
* `pi` terminal/TUI host
* Formal third-party plugin marketplace / dynamic untrusted code loading
* Mobile apps and cloud sync (enabled later by `.jsonl` + ULID mergeability)

---

## 5. Functional Requirements (v1 Core)

### 5.1 Ledger Management

* On launch, the app opens `data/ledger.jsonl` and `data/index.sqlite` automatically (creating them if absent).
* If `data/index.sqlite` is missing or empty while `data/ledger.jsonl` has events, the store automatically rebuilds it.
* One-click **Rebuild Index** action regenerates `index.sqlite` deterministically from `ledger.jsonl`.

### 5.2 Tracking (`tracking`)

* **Quick Entry:** Keyboard-accessible modal (`Cmd/Ctrl + N`) accepting effective date, payee, narration, tags, and one or more postings (`account`, exact `amount`, `currency`), in simple balanced-pair or multi-line split mode.
* **Historical Backfill:** Users can enter any past ISO-8601 `effectiveDate`; reports order by `effectiveDate`, while `ulid` preserves audit/ingestion order.
* **Corrections & Voids:** Existing `.jsonl` lines are never edited in place. Mistakes are corrected via append-only `correction` events referencing the original `id` via `meta.voids` or `meta.replaces`.
* **Ledger Table:** Paginated, filterable view (`Date | Payee | Account | Tags | Amount`) powered by `v_ledger_entries`, with search, account filter, and show-voided toggle.

### 5.3 Budgeting (`planning`)

* **Period Switcher:** Navigate by month (`YYYY-MM`).
* **Envelope Table:** Lists category prefix (e.g., `expenses:food`), `Budgeted`, `Actual`, `Remaining`, and `% Used` via `v_budget_vs_actual`.
* **Inline Editing:** Updating a category cap appends a `budget_allocation` event through `mydas:write`.
* **Unbudgeted Spend:** Separate compact list highlighting active expense categories with no target set for the current period (`v_unbudgeted_spend`) with one-click cap creation.

### 5.4 Dashboard (`dashboard`)

* **KPI Strip:** Four primary cards—**Net Cash Flow**, **Total Spent**, **Budget Remaining**, and **Savings Rate**—displayed in `Commit Mono` figures under `Newsreader` labels.
* **Cash-Flow Chart:** Monthly income vs. expense bar visualization (`v_monthly_cashflow`).
* **Category Breakdown:** Ranked horizontal bar chart of top spend categories (`v_category_breakdown`).
* **Spending Trend:** Daily cumulative spend line/area chart (`v_spending_trend`).

---

## 6. Technical Architecture

```text
mydas/
├── data/
│   ├── ledger.jsonl       # Single source of truth (append-only)
│   └── index.sqlite       # Disposable read cache
├── packages/
│   ├── core/              # Zero-I/O TS types, decimal.js math, ULIDs, validation
│   ├── store/             # Append-only .jsonl writer/reader + better-sqlite3 index
│   ├── sdk/               # Universal write dispatcher + published view registry
│   └── modules/           # Attachable mental-model modules
│       ├── tracking/      # v1: entry helpers & ledger views
│       ├── planning/      # v1: monthly envelopes & period math
│       └── dashboard/     # v1: KPI & chart view models
├── apps/
│   └── desktop/           # Electron shell (main, preload, renderer)
├── scripts/               # Runtime helpers (e.g. Electron-ABI test runner)
└── tests/                 # Vitest unit & integration tests
```

* **IPC Surface:** Electron's **Main process** owns `core`, `store`, and `sdk`. The **Preload script** exposes only `mydas:write`, `mydas:queryView`, and `mydas:rebuildIndex` via `contextBridge` with `contextIsolation: true` and `sandbox: true`. The **Renderer** has zero Node or `fs` access.
* **SQLite Tables:** `events`, `postings`, and `budget_targets` (no `book_id`), indexed on `effective_date` and `(period, category)`.
* **Numeric Integrity:** Amounts are stored and serialized exclusively as exact decimal strings (e.g., `"-12.50"`), never IEEE 754 floats; aggregations use `decimal.js`.

---

## 7. Design System & Typography

The UI design system is decoupled from the product requirements and documented in [DESIGN.md](./DESIGN.md). `apps/desktop` uses **Tailwind CSS v4** and **shadcn/ui** (standard Neutral theme) with `lucide-react` icons so themes can be swapped via CSS variables without touching any ledger or module logic.

---

## 8. Non-Functional Requirements

* **Performance:** Cold launch to usable Dashboard in under ~1.5 seconds on typical desktop hardware for ledgers with up to ~10,000 events.
* **Reliability:** Atomic `.jsonl` appends (`fsync`) so a crash mid-write cannot corrupt prior lines; `index.sqlite` rebuilds deterministically from scratch.
* **Privacy:** Fully offline operation—no telemetry, external API calls, or cloud accounts required.
* **Longevity:** Plain-text `.jsonl` + ISO-8601 + exact decimal strings ensure user data stays readable for decades, even outside `mydas`.

---

## 9. Milestones

1. **M1 — Foundation *(Done)*:** Monorepo setup, `packages/core` types/`decimal.js`/ULID/validation, `packages/store` `.jsonl` appender + disposable SQLite index, `packages/sdk` dispatcher & published views.
2. **M2 — Electron Shell & IPC *(Done)*:** `apps/desktop` scaffold, sandboxed `main`/`preload` bridge, Electron ABI native driver & test runner, Swiss Private Bank theme tokens, sidebar navigation.
3. **M3 — Core Modules (Tracking, Budgeting, Dashboard) *(Done)*:** Quick-entry modal (`Cmd/Ctrl + N`), backfill & void support, `v_ledger_entries`, monthly envelope editor (`v_budget_vs_actual`, `v_unbudgeted_spend`), KPI cards, inline SVG charts, Rebuild Index utility.
4. **M4 — Formal Module Registry & Interpretation Lenses:** Codify the `MydasModule` interface (views, commands, lenses, UI slots) and move interpretation settings (late-income date shift, spillover, active vs. passive savings rate) into configurable lenses.
5. **M5 — Mental-Model Modules & Importers:** Build reference modules (`funds`, `portfolio`, `net-worth`, `fire`, `loans`, regional tax packs) plus `.xlsx`/CSV import tooling to migrate existing spreadsheets cleanly into `data/ledger.jsonl`.

---

## 10. Autocomplete, Consolidation & Confidence (Deterministic — No LLM / External ML)

`mydas` keeps Quick Entry (`^N`) fast and 100% offline using pure deterministic rules and lightweight in-process statistics over `data/ledger.jsonl` (**zero LLM calls, zero external ML models, zero hardcoded brand alias lists**):

### 10.1 Generic Exclusion & Structural Noise Stripping
Applied strictly at read time inside `packages/store/src/autofill/normalize.ts` (stored ledger rows are never modified):
* **Excluded from autocomplete:** system payees (`Opening Balance`, `Balance Adjustment`), pure numbers (`"45"`), strings `< 2` chars, long sentence memos (`> 42` chars), multi-item dumps (`2+` `+` or `,` separators), and **stale payees** not seen for more than `180` days (configurable via `maxAgeDays`; they reappear automatically if recorded again).
* **Universal noise stripped:** parenthetical notes (`(June)`, `(PAID!)`, `(OW: name)`), installment fractions (`1/6`, `2/6`), trailing `" - ..."` descriptors, trailing `" with ..."` / `" for ..."` suffixes, and trailing standalone month names.

### 10.2 Self-Updating, Data-Driven Consolidation
As you record transactions, `getPayeeCompletions` consolidates variants automatically from your actual ledger history:
1. **Whitespace-collapsed grouping:** collapses case and spaces (e.g., `"Aunty Q"` and `"AuntyQ"`, `"Brew House"` and `"Brewhouse"` automatically merge).
2. **Automatic prefix folding:** if a first-word token (length `>= 3`) already exists as its own standalone payee (e.g., `"Shopee"` alongside `"Shopee Mall"`), or if a first-word token (length `>= 4`) appears across `>= 2` distinct payees with `>= 60%` dominant-category agreement, longer variants fold into that single head label automatically. No brand names are hardcoded.

### 10.3 Confidence Scoring (`0.00–1.00`)
* **Dropdown autocomplete (`getPayeeCompletions`):** deterministic score combining:
  * **Match strength:** prefix (`1.00`), word-boundary prefix (`0.72`), substring (`0.45`).
  * **Recency weight:** `1 / (1 + daysSince / 30)`.
  * **Category agreement:** fraction of transactions in the consolidated group sharing its dominant category (`0.00–1.00`).
  * Formula: `confidence = clamp01(matchStrength * (0.55 + 0.25 * categoryAgreement + 0.20 * recencyWeight))`.
* **3-tier category suggestion (`suggestEntry`):**
  1. **Tier 1 (`exact`):** exact normalized merchant + account hit (`0.99`, or `0.95` cross-account).
  2. **Tier 2 (`trigram`):** SQLite FTS5 trigram lookup + Sørensen–Dice bigram similarity (`>= 0.72`, guarded for length `>= 3`).
  3. **Tier 3 (`classifier`):** lightweight, locally trained feature-hashed logistic regression trained from your own ledger events inside `index.sqlite` (rebuilt deterministically from `ledger.jsonl`; zero external models or network calls).

---

## 11. PDF Statement Store & Local `statement-copilot` Architecture

### 11.1 Content-Addressed Attachment Store *(Implemented)*
* Raw PDFs are **never** stored inside SQLite or `ledger.jsonl`.
* Imported PDFs are hashed with SHA-256 and stored at `data/attachments/<sha256[:2]>/<sha256>.pdf` (automatic deduplication & integrity verification).
* `ledger.jsonl` records only an append-only `statement_attachment` event (`attachmentSha256`, `account`, `period`, `originalName`, `sizeBytes`).
* `index.sqlite` projects a disposable `documents` table exposed via `v_statements`, powering the **Wallet → Statements & Reminders** list and live **Overview** missing-statement alerts.

### 11.2 Planned Reconciliation Copilot (`modules/statement-copilot`)
* **Deterministic extraction first:** `pdfjs-dist` `(x, y)` bounding-box row/column parser (plus local vision OCR fallback only when no selectable text layer exists) emitting a normalized statement IR verified with `decimal.js` checksums (`opening + inflows - outflows === closing`).
* **Bounded local 2B–4B runtime (optional):** `node-llama-cpp` or managed local `llama-server` with strict GBNF / `zod` JSON Schema decoding and 4 read-only tools (`query_ledger_window`, `find_fuzzy_matches`, `check_recurring_expectations`, `emit_reconciliation_report`).
* **Propose-only contract:** never mutates `ledger.jsonl` silently; presents exceptions, transfer/fee pairings, and missing entries for explicit user approval.
