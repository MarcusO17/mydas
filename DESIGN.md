
# mydas Design System (`DESIGN.md`)

`mydas` is a desktop-first personal ledger and budgeting app built around a **Dark Bento Fintech** aesthetic: matte obsidian-charcoal cards, generous rounded geometry, quiet slate chrome, and a single electric acid-lime accent (`--accent`) that draws the eye immediately to active states, primary inflows, and progress tracks.

Built with **Tailwind CSS v4**, **shadcn/ui** (fully re-themed via CSS tokens), **Recharts**, and **lucide-react**.

---

## 1. Visual Philosophy

- **Matte obsidian bento:** Organize the screen into modular, generous rounded cards (`20px` radius) sitting on a darker recessed canvas. Use tonal elevation (`#101113` canvas → `#181A1D` card → `#212428` raised pill/chip) instead of harsh wireframe borders.
- **One electric accent:** Acid lime (`--accent`) acts as the primary signature—used for the active navigation pill, active icon rail button, primary chart highlights, and progress fills. Keep secondary cards and text quiet neutral so the lime pops without visual fatigue.
- **Floating pill navigation:** Replace heavy rectangular sidebars with a centered **top floating pill bar** for primary routes and a slim **left vertical icon rail** for quick utilities.
- **Weighted, smooth motion:** Controls react instantly on press/hover (`120ms`), while cards, chart bars, and modals carry a deliberate `40ms–60ms` beat and glide smoothly into rest (`260ms–420ms`).
- **Intent over accounting jargon:** Present clean, human-readable actions (*Spent*, *Received*, *Moved*) while keeping raw double-entry postings one click or hover away.

---

## 2. Design Tokens (`apps/desktop/src/renderer/styles.css`)

**Never hardcode Tailwind palette colors (e.g., `text-lime-400` or `bg-zinc-900`) for semantic meaning.** Always reference semantic CSS tokens so light/dark mode and re-themes stay synchronized.

```css
@import "tailwindcss";

:root {
  /* Light Mode (Clean Matte Porcelain + Deep Lime Accent) */
  --background: #F2F3F0;
  --card: #FFFFFF;
  --card-elevated: #F7F8F5;
  --muted: #EAECE6;
  --border: #E0E3DC;
  --ring: #7DA81F;

  --foreground: #141614;
  --muted-foreground: #686E65;

  --primary: #C3F550;
  --primary-foreground: #111310;
  --accent: #C3F550;
  --accent-foreground: #111310;
  --accent-subtle: #EDF7D4;

  /* Semantic Financial Accents */
  --inflow: #53800A;             /* Deep lime-green for light bg contrast */
  --inflow-subtle: #E9F5D0;
  --outflow: #C93A4A;
  --outflow-subtle: #FCEBEE;
  --savings: #2874A6;
  --savings-subtle: #E8F2F8;
  --caution: #B87B0E;
  --caution-subtle: #FBF2E1;
  --destructive: #D93848;

  /* Rounded Bento Geometry */
  --radius: 1.25rem;             /* 20px — signature bento card radius */
  --radius-control: 0.75rem;     /* 12px — inputs, inner mini-cards */
  --radius-pill: 9999px;         /* Top nav pills, icon rail, chips */

  /* Typography — Clean Neo-Fintech */
  --font-sans: "Plus Jakarta Sans", "Inter", ui-sans-serif, system-ui, sans-serif;
  --font-mono: "Commit Mono", ui-monospace, SFMono-Regular, monospace;

  /* Deliberate, Smooth Weighted Motion */
  --ease-editorial: cubic-bezier(0.22, 1, 0.36, 1);
  --ease-settle: cubic-bezier(0.16, 1, 0.3, 1);
  --duration-press: 120ms;
  --duration-hover: 200ms;
  --duration-state: 240ms;
  --duration-page-out: 110ms;
  --duration-page-in: 320ms;
  --duration-reveal: 380ms;
  --duration-panel: 420ms;
  --delay-beat: 45ms;

  /* Elevation & Glow Tokens */
  --shadow-float: 0 10px 26px -10px rgba(20, 22, 20, 0.10), 0 3px 10px -4px rgba(20, 22, 20, 0.06);
  --shadow-mini: 0 6px 16px -8px rgba(20, 22, 20, 0.12);
  --shadow-accent-glow: 0 8px 22px -6px rgba(135, 185, 25, 0.38);
}

.dark {
  /* Primary Aesthetic: Dark Obsidian & Electric Lime */
  --background: #101113;         /* Deep matte canvas */
  --card: #181A1D;               /* Bento card surface */
  --card-elevated: #212428;      /* Icon buttons, dropdown pills, sub-cards */
  --muted: #1E2024;
  --border: #26292E;             /* Subtle hairline rule */
  --ring: #C3F550;               /* Acid lime focus ring */

  --foreground: #F4F5F6;         /* Crisp off-white text */
  --muted-foreground: #8C929B;   /* Cool slate metadata */

  --primary: #C3F550;            /* Electric acid lime */
  --primary-foreground: #101113;
  --accent: #C3F550;
  --accent-foreground: #101113;
  --accent-subtle: #C3F5501F;

  /* Semantic Financial Accents */
  --inflow: #C3F550;             /* Lime for inflows / positive trends */
  --inflow-subtle: #C3F5501A;
  --outflow: #F06C78;            /* Soft coral-rose */
  --outflow-subtle: #F06C781A;
  --savings: #68B5E8;            /* Crisp sky */
  --savings-subtle: #68B5E81A;
  --caution: #F2B84B;            /* Warm amber */
  --caution-subtle: #F2B84B1A;
  --destructive: #F05252;

  /* Dark-Mode Elevation & Acid-Lime Glow */
  --shadow-float: 0 14px 32px -12px rgba(0, 0, 0, 0.58), 0 4px 12px -4px rgba(0, 0, 0, 0.40);
  --shadow-mini: 0 8px 18px -8px rgba(0, 0, 0, 0.48);
  --shadow-accent-glow: 0 8px 24px -6px rgba(195, 245, 80, 0.30);
}

@theme inline {
  --color-background: var(--background);
  --color-card: var(--card);
  --color-card-elevated: var(--card-elevated);
  --color-muted: var(--muted);
  --color-border: var(--border);
  --color-foreground: var(--foreground);
  --color-muted-foreground: var(--muted-foreground);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-accent-subtle: var(--accent-subtle);
  --color-inflow: var(--inflow);
  --color-inflow-subtle: var(--inflow-subtle);
  --color-outflow: var(--outflow);
  --color-outflow-subtle: var(--outflow-subtle);
  --color-savings: var(--savings);
  --color-savings-subtle: var(--savings-subtle);
  --color-caution: var(--caution);
  --color-caution-subtle: var(--caution-subtle);
  --color-destructive: var(--destructive);

  --font-sans: var(--font-sans);
  --font-mono: var(--font-mono);

  --radius-sm: calc(var(--radius-control) - 4px);
  --radius-md: var(--radius-control);
  --radius-lg: var(--radius);
  --radius-full: var(--radius-pill);
}

.kpi-value {
  font-family: var(--font-sans);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.025em;
}

.ledger-amount {
  font-family: var(--font-mono);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

@media (prefers-reduced-motion: reduce) {
  :root {
    --duration-press: 0ms;
    --duration-hover: 0ms;
    --duration-state: 0ms;
    --duration-page-out: 0ms;
    --duration-page-in: 0ms;
    --duration-reveal: 0ms;
    --duration-panel: 0ms;
    --delay-beat: 0ms;
  }
}

```

---

## 3. Typography & Numeric Rules

* **Primary UI & KPIs:** `Plus Jakarta Sans` (`500`–`700`) — clean, geometric neo-fintech warmth for page greetings, card labels, pills, and bold tabular KPI figures.
* **Ledger & Technical Data:** `Commit Mono` (`500`–`600`) with `font-variant-numeric: tabular-nums` — used for aligned ledger/budget columns, ISO-8601 dates (`YYYY-MM-DD`, `YYYY-MM`), account paths, and ULIDs.

| Role | Font & Weight | Size / Line-Height | Notes |
| --- | --- | --- | --- |
| Page Title (`H1`) | `Plus Jakarta Sans` `600` | `1.5rem` / `1.875rem` | Tight tracking (`-0.02em`) |
| KPI Hero Figure | `Plus Jakarta Sans` `600` | `1.75rem` / `2rem` | `tabular-nums`, `-0.025em` |
| Card Title | `Plus Jakarta Sans` `500` | `0.9375rem` / `1.25rem` | Crisp, left-aligned |
| Nav Pill / Button | `Plus Jakarta Sans` `500` | `0.8125rem` / `1rem` | Active pill uses `--accent` + dark ink |
| Ledger / Table Cell | `Commit Mono` `500` | `0.8125rem` / `1.25rem` | Right-aligned for all amounts |
| Meta / Trend / Helper | `Plus Jakarta Sans` `400`–`500` | `0.75rem` / `1rem` | `--muted-foreground` or `--inflow` |

**Numeric Formatting:**

* Right-align **every** numeric column and its corresponding header.
* Render zero values (`0.00`) in `--muted-foreground` so real activity pops.
* Always show explicit signs (`+` / `-`) on deltas and net-change figures.

---

## 4. Motion & Pacing (Weighted Smooth)

* **Easing curves:** `--ease-editorial` (`cubic-bezier(0.22, 1, 0.36, 1)`) for sliding indicators, hover lifts, and buttons; `--ease-settle` (`cubic-bezier(0.16, 1, 0.3, 1)`) for page entrances, staggered bento reveals, and overlays. No bouncy springs.
* **Immediate touch, graceful page beat:** Hover, press, and active-pill slides react immediately (`0ms` delay). Page swaps run an interruptible `110ms` exit fade/drift followed by a `320ms` upward settle with `45ms` bento stagger (total perceived swap `~430ms`), backed by a stale-while-revalidate renderer view cache so revisiting tabs never flashes blank loading states.

| Interaction | Duration | Delay | Behavior |
| --- | --- | --- | --- |
| Hover float (Bento cards) | `200ms` | `0ms` | Lift `-2.5px`, `--shadow-float`, `--border-strong` brighten |
| Hover float (Mini-cards / chips) | `200ms` | `0ms` | Lift `-1.5px`, `--shadow-mini` |
| Button press / micro-motion | `120–180ms` | `0ms` | Subtle `-1px` / `scale(1.015)` hover, `scale(0.97)` press, lime glow on primary CTAs |
| Header Quick Entry `+` CTA | `240ms` | `0ms` | Smooth horizontal expansion to `"New Entry"` pill while rotating `+` `90°` |
| Active nav pill / rail / tab switch | `240ms` | `0ms` | Sliding GPU-composited pill indicator |
| Page swap | `110ms` out / `320ms` in | `0ms` | Fade + drift out, then upward settle into the new view |
| Bento cards entrance | `380ms` | `45ms` stagger | Fade in + `8px` upward settle |
| Chart bars / Donut / Progress fill | `420ms` | `35–45ms` stagger | Smooth grow/sweep from baseline with synced hover highlighting |
| Quick Entry (`^N`) modal & Select | `260ms` / `180ms` | `0ms` | Backdrop fade; dialog/popover settles smoothly into rest |

**Hover Float & Micro-Motion Guardrails:**

* **Keep editing targets steady:** Bento KPI, chart, utility, credit-card, general, and module cards float gently (`float={true}`), while multi-row editable tables and large multi-field forms stay vertically stationary (`float={false}`) so clicking cells or typing never shifts under the cursor.
* **Directional cues:** Circular `↗` card buttons glide diagonally (`+1.5px, -1.5px`); `"Plan →"` / `"View all →"` / `"Manage →"` links nudge their arrow right; period/year stepper chevrons nudge horizontally; Budget `"Show Jan–Dec"` chevron rotates `90°`.
* **Cap perceived transition time at ~`450ms`** so daily ledger entry never feels sluggish.
* **Never delay keyboard commits:** Pressing `Enter` in Quick Entry saves immediately; the animated toast pill and row fade-in carry the smooth motion.
* **Honor `prefers-reduced-motion`:** Tokens zero out durations and disable transforms/animations automatically.

---

## 5. Layout & Bento Architecture

* **Top Navigation Bar:** Centered floating pill container (`bg-card`, `rounded-full`, `p-1`) holding primary routes (`Overview`, `Ledger`, `Budget`, `Settings`). Right side holds circular icon buttons (`Search`, `Notifications`, `Quick Entry ^N`).
* **Slim Left Icon Rail (`w-14`):** Minimal floating vertical rail of circular icon buttons (`rounded-full`). The active item uses solid `--accent` (`#C3F550`) with dark ink.
* **Dashboard Bento Grid:**
* **Row 1 (4 KPI Cards):** Equal-width rounded cards with a subtle label, circular top-right `↗` action button (`bg-card-elevated`), large `tabular-nums` value, and a single trend/status line below.
* **Row 2 (Asymmetric 7 / 5 Split):** Wide **Cash Flow** bar chart (gradient vertical bars fading from `--accent` to dark transparent + dashed reference line) paired with a **Total Spending** donut chart + clean tabular legend (`Dot | Category | Amount | %`).
* **Row 3 (3-Column Utility Strip):** Goal progress bars (thick rounded pill tracks with `--accent` fill), **Recent Ledger** compact list (icon badge, title/category, date, right-aligned signed amount), and a `2×2` **Accounts** mini-card grid (`bg-card-elevated`, account icon, masked digits, balance).


* **Ledger & Budget Tables:**
* Compact `h-10` rows, subtle row hover, single `border-border` hairlines.
* On the **Budget Plan** grid, collapse `Jan–Dec` by default to `Category | Default / Mo | Exceptions | YYYY Total`; clicking expands smoothly. Mark overridden/lumpy months with a `6px` `--caution` dot.
* Expose double-entry internals on demand via a **Split postings** toggle or hover tooltip.


* **Quick Entry (`^N`) & States:** Auto-focus the primary input (amount or payee); `Enter` submits, `Esc` closes. Empty states display a crisp icon, one-line explanation, and one primary action. Validation errors pair inline text with `--destructive` borders—never color alone.
* **Icons:** `lucide-react` at `16px` (`strokeWidth={1.75}`) in nav/buttons and `14px` inside table rows and mini-cards.

---

## 6. Chart Recipe: Cash Flow Gradient Bar (Recharts)

Use this `<defs>` block inside `<BarChart>` to replicate the signature acid-lime-to-obsidian fade against `--card`:

```tsx
<defs>
  <linearGradient id="cashFlowLime" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.95} />
    <stop offset="55%" stopColor="var(--accent)" stopOpacity={0.35} />
    <stop offset="100%" stopColor="var(--card)" stopOpacity={0.05} />
  </linearGradient>
</defs>

<ReferenceLine stroke="var(--accent)" strokeDasharray="4 4" strokeOpacity="{0.55}" y="{targetMonthlyIncome}"/>

<Bar 0, 0]} 8, animationDuration="{420}" animationEasing="ease-out" dataKey="amount" fill="url(#cashFlowLime)" radius="{[8,"/>

```

---

## 7. Component Primitives

Primitives live in `apps/desktop/src/renderer/components/ui/` following standard shadcn/ui conventions (`button`, `card`, `input`, `badge`, `table`, `tabs`, `dialog`, `switch`, `select`). Keep all visual theming inside `styles.css` tokens rather than overriding colors page-by-page.

