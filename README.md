<div align="center">

<img src="./apps/desktop/src/renderer/assets/brand/mydas-logo.png" alt="mydas logo" width="112" />

# mydas

**The local-first personal financial ledger.**

[![License](https://img.shields.io/badge/license-Apache--2.0-8B4FA8?style=flat-square)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-37-1A1A1A?style=flat-square&logo=electron&logoColor=E6E0D2)](https://www.electronjs.org/)
[![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-1A1A1A?style=flat-square&logo=sqlite&logoColor=6FA88B)](https://nodejs.org/api/sqlite.html)
[![Local-First](https://img.shields.io/badge/100%25-local--first-6FA88B?style=flat-square)](./PRIVACY.md)
[![Windows](https://img.shields.io/badge/platform-Windows%20x64-1A1A1A?style=flat-square&logo=windows&logoColor=E6E0D2)](./apps/desktop/electron-builder.yml)

[Quickstart](#install) · [Build .exe](#build-windows-exe) · [Architecture](#architecture) · [Privacy](./PRIVACY.md) · [Terms](./TERMS.md)

<br />

<img src="./assets/readme-banner.jpg" alt="mydas dark bento dashboard preview" width="880" />

</div>

<br />

Everyone thinks about money differently—monthly envelopes, funds, cash flow, credit card cycles, cost-basis investing, loans, or tax reliefs. Yet all of those workflows rest on one universally accepted primitive: **an immutable, double-entry ledger**.

`mydas` separates **truth** from **interpretation**:

- **Append-only source of truth** — one portable `data/ledger.jsonl` file holds every event forever (ISO-8601 dates, ULIDs, exact decimal strings—never floats).
- **Disposable read index** — `data/index.sqlite` runs on Node's built-in `node:sqlite` (**zero native compilation, zero Visual Studio required**). Delete it anytime; it rebuilds deterministically.
- **100% offline & private** — strict CSP (`connect-src 'none'`), no accounts, no telemetry, no cloud servers.
- **Modular by design** — pluggable packages attach through a clean read-from / apply-to contract without mutating core data.

---

## Install

Prerequisites: **Node.js ≥ 22** and **pnpm 10**.

```powershell
# Clone and install
git clone https://github.com/YOUR_USERNAME/mydas.git
cd mydas
pnpm install
```

Run in development:

```powershell
# Build packages + desktop app
pnpm run build

# Run unit & integration tests (inside Electron's Node runtime)
pnpm test

# Launch desktop app
pnpm --filter @mydas/desktop start
```

Press **`Ctrl+N`** (`Cmd+N`) anywhere inside the app to open **Quick Entry**. Press **`C`** on the Overview page to swipe between **Cards** and **Calendar**.

---

## Build Windows `.exe`

Generates both an **NSIS setup wizard** (with license acceptance and custom install directory picker) and a **portable `.exe`** in `release/`:

```powershell
pnpm dist:win
```

| Output | Description |
| --- | --- |
| `release/mydas-1.0.0-x64-setup.exe` | Full setup wizard (custom folder, shortcuts, keeps data on uninstall) |
| `release/mydas-1.0.0-portable.exe` | Single drop-and-run portable executable |

---

## Highlights

| Feature | What it does |
| --- | --- |
| **Overview & Calendar** | KPI cards, cash flow gradient chart, spending donut, budget progress, and a swipeable **Calendar View** with instant hover preview and card due alerts. |
| **Wallet & Credit Cards** | Fanned/list credit card deck with tilt sheen, checking & savings accounts, account detail pages, and payment due reminders. |
| **Funds & Receivables** | Logical funds with a clickable **slide-over drawer** (purpose note, saved/drawn breakdown, running balance) plus **Owed to You** tracking. |
| **Transfer / Pay Card** | Dedicated double-entry transfers between banks, funds, and credit cards without double-counting as spending. |
| **Local PDF Statement Store** | Content-addressed `attachments/<sha256[:2]>/<sha256>.pdf` store with deduplication, append-only ledger links, and missing-statement reminders. |
| **Data-Driven Autofill** | Ghost-text + frecency payee autocomplete with automatic noise stripping, merchant consolidation, and staleness pruning—zero LLMs or hardcoded brand aliases. |

---

## Architecture

```text
data/ledger.jsonl  (append-only source of truth)
        │
        ▼
  @mydas/core      (zero-I/O types, decimal.js math, ULIDs, validation)
  @mydas/store     (atomic JSONL log + built-in node:sqlite disposable index + PDF store)
  @mydas/sdk       (write command dispatcher + published SQL view registry)
        │
        ├── Read views  (v_ledger_entries, v_budget_vs_actual, v_funds, v_statements, ...)
        └── Write cmds  (record_transaction, void_event, set_budget, attach_statement, ...)
        │
        ▼
  Pluggable Modules (@mydas/module-*)
   ├── Included:  tracking · planning · dashboard
   └── Planned:   statement-copilot · portfolio · net-worth · fire · loans · tax-my
        │
        ▼
  Desktop Shell (apps/desktop — Electron 37, React 18, Vite 6, Tailwind v4)
```

---

## Repository Structure

```text
mydas/
├── packages/
│   ├── core/              # Zero-I/O domain types, decimal.js math, ULIDs, validation
│   ├── store/             # Append-only JSONL log + node:sqlite index + SHA-256 PDF store
│   ├── sdk/               # Write command dispatcher + published SQL views
│   └── modules/           # tracking, planning, dashboard
├── apps/
│   └── desktop/           # Electron 37 desktop app + NSIS / portable electron-builder config
├── scripts/               # Electron-runtime test runner & demo seed script
├── tests/                 # Vitest unit & integration tests
├── assets/                # README banner & media
├── LICENSE                # Apache License 2.0
├── NOTICE                 # Third-party OSS & payment-icon trademark notices
├── TERMS.md               # Terms & Conditions
└── PRIVACY.md             # 100% local-first Privacy Policy
```

---

## Credits & Acknowledgements

- **Payment brand icons** compiled by [SnorSnor9998/Payment-Icon](https://github.com/SnorSnor9998/Payment-Icon). Individual bank, card network, and e-wallet logos remain trademarks of their respective owners (see [NOTICE](./NOTICE)).
- **SQLite** via Node.js built-in `node:sqlite` (`DatabaseSync`) — zero native addon compilation required.

---

## License & Legal

Licensed under the **Apache License, Version 2.0**.

[LICENSE](./LICENSE) · [NOTICE](./NOTICE) · [TERMS.md](./TERMS.md) · [PRIVACY.md](./PRIVACY.md) · [PRD.md](./PRD.md)
