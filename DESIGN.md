# mydas Design System (`DESIGN.md`)

`mydas` is a desktop-first personal ledger and budgeting app built around a **Warm Tactile & Grounded** aesthetic: a matte **Charcoal (`#121212`)** / **Cream (`#E6E0D2`)** palette with a restrained **Violet** signature accent, a subtle real-paper texture overlay (`Texturelabs_Paper_380XL.jpg`), and a plump, legible font pairing (**Onest** + **Maple Mono**) that keeps dense financial data calm and distinctive without drifting into generic fintech templates.

Built with **Tailwind CSS v4**, **shadcn/ui** (fully re-themed via CSS tokens), **Recharts**, and **lucide-react**.

---

## 1. Visual Philosophy

- **Charcoal, Cream & Violet:** Use Charcoal (`#121212`) as the dark-mode canvas and light-mode ink, Cream (`#E6E0D2`) as the light-mode canvas and dark-mode ink, and a muted **Violet** as a restrained thread (active navigation indicator, focus rings, savings/wealth series, and exception markers). Let Charcoal and Cream carry ~90% of every screen so dense ledger tables stay calm.
- **Tactile paper texture:** Layer a desaturated, softly blended scan of `Texturelabs_Paper_380XL.jpg` over the canvas (`multiply` at `0.055` on Cream; `soft-light` at `0.08` on Charcoal) to remove flatness without introducing harsh digital grain or muddy contrast. Crop out the left-edge fold via `background-size: 118% auto` (or permanently when exporting to WebP).
- **Warm, chunky typography:** Pair **Onest** (`400`–`700`) for rounded, sturdy titles, UI chrome, and hero KPIs with **Maple Mono** (`500`–`600`) for aligned `tabular-nums` ledger columns, ISO dates, account paths, and ULIDs.
- **Weighted, smooth motion:** Controls react instantly on press/hover (`120ms`), while cards, chart bars, and page swaps carry a deliberate, damped glide (`200ms–420ms`) with zero bounce.
- **Intent over accounting jargon:** Present clean, human-readable actions (*Spent*, *Received*, *Moved*) while keeping raw double-entry postings one click or hover away.

---

## 2. Design Tokens (`apps/desktop/src/renderer/styles.css`)

**Never hardcode Tailwind palette colors (e.g., `text-violet-500` or `bg-zinc-900`) for semantic meaning.** Always reference semantic CSS tokens so light/dark mode and re-themes stay synchronized.

```css
@import "tailwindcss";

:root {
  /* Light Mode: Cream Canvas, Charcoal Ink & Violet Accent */
  --background: #E6E0D2;         /* Warm cream canvas */
  --card: #F2EDE2;               /* Slightly lighter vellum surface */
  --card-elevated: #DBD3C2;      /* Hover wash / raised controls */
  --muted: #DDD6C6;
  --border: #C9C0AD;
  --border-strong: #ABA089;
  --ring: #6D3D8C;

  --foreground: #121212;         /* Deep charcoal ink */
  --muted-foreground: #5C564C;

  --primary: #121212;
  --primary-foreground: #E6E0D2;
  --accent: #6D3D8C;             /* Rich muted violet */
  --accent-foreground: #F2EDE2;
  --accent-subtle: #6D3D8C1A;

  /* Semantic Financial Accents (tuned for legibility on Cream) */
  --inflow: #255E42;
  --inflow-subtle: #255E4218;
  --outflow: #9B3636;
  --outflow-subtle: #9B363618;
  --savings: #6D3D8C;            /* Violet doubles naturally for Savings / Wealth */
  --savings-subtle: #6D3D8C1A;
  --caution: #946214;
  --caution-subtle: #9462141A;
  --destructive: #A62C2B;

  /* Clean Desktop Geometry */
  --radius: 0.5rem;              /* 8px — cards and panels */
  --radius-control: 0.375rem;    /* 6px — inputs, buttons, inner tiles */
  --radius-pill: 9999px;         /* Status badges and compact chips */

  /* Typography — Onest (Google Fonts) + Maple Mono (Open-source) */
  --font-sans: "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  --font-mono: "Maple Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;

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

  /* Quiet Elevation Tokens */
  --shadow-float: 0 8px 20px -10px rgba(18, 18, 18, 0.12), 0 2px 6px -3px rgba(18, 18, 18, 0.06);
  --shadow-mini: 0 4px 12px -6px rgba(18, 18, 18, 0.10);
}

.dark {
  /* Dark Mode: Charcoal Canvas, Cream Ink & Violet Accent */
  --background: #121212;         /* Charcoal canvas */
  --card: #1A1A1A;               /* Matte raised card */
  --card-elevated: #232323;      /* Pills, dropdowns, hover tiles */
  --muted: #1E1E1E;
  --border: #2C2C2C;
  --border-strong: #3F3F3F;
  --ring: #A36CC7;               /* Lighter violet for dark-mode contrast */

  --foreground: #E6E0D2;         /* Cream ink — warm, zero halation */
  --muted-foreground: #938E84;

  --primary: #E6E0D2;
  --primary-foreground: #121212;
  --accent: #8B4FA8;             /* Signature violet (restrained) */
  --accent-foreground: #F5F1E8;
  --accent-subtle: #8B4FA824;

  /* Semantic Financial Accents */
  --inflow: #6FA88B;
  --inflow-subtle: #6FA88B1C;
  --outflow: #D47B7B;
  --outflow-subtle: #D47B7B1C;
  --savings: #A36CC7;
  --savings-subtle: #A36CC722;
  --caution: #D1A964;
  --caution-subtle: #D1A9641C;
  --destructive: #DF6E6E;

  /* Subtle Dark Elevation */
  --shadow-float: 0 12px 26px -12px rgba(0, 0, 0, 0.50), 0 3px 8px -4px rgba(0, 0, 0, 0.34);
  --shadow-mini: 0 6px 14px -8px rgba(0, 0, 0, 0.42);
}

@theme inline {
  --color-background: var(--background);
  --color-card: var(--card);
  --color-card-elevated: var(--card-elevated);
  --color-muted: var(--muted);
  --color-border: var(--border);
  --color-border-strong: var(--border-strong);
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

  --radius-sm: calc(var(--radius-control) - 2px);
  --radius-md: var(--radius-control);
  --radius-lg: var(--radius);
  --radius-full: var(--radius-pill);
}

/* Paper Texture Overlay (place file at apps/desktop/src/renderer/public/textures/paper-380.jpg) */
body::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: 9999;
  pointer-events: none;

  background-image: url("/textures/paper-380.jpg");
  background-repeat: no-repeat;
  background-size: 118% auto;      /* Gently crops out the left-edge crease */
  background-position: right center;

  /* Strip the original blue tint; let only creases & paper grain show */
  filter: grayscale(1) contrast(1.15);
  mix-blend-mode: multiply;
  opacity: 0.055;                  /* Light mode (Cream #E6E0D2) */
}

.dark body::before {
  mix-blend-mode: soft-light;      /* Keeps Charcoal (#121212) deep, no muddy grey wash */
  opacity: 0.08;
  filter: grayscale(1) contrast(1.2) brightness(1.1);
}

h1, h2 {
  font-family: var(--font-sans);
  font-weight: 700;
  letter-spacing: -0.025em;
}

.kpi-value {
  font-family: var(--font-sans);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.03em;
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