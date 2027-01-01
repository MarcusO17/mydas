import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from 'playwright';
import { _electron } from 'playwright';
import { createSeededDemoDataDir } from './seed-demo-ledger.ts';

const require = createRequire(import.meta.url);
const PUBLIC_DIR = path.resolve(import.meta.dirname, 'remotion', 'public');
const COMP_DIR = path.join(PUBLIC_DIR, 'components');
const CLIPS_DIR = path.join(PUBLIC_DIR, 'clips');
const TMP_FRAMES = path.resolve(import.meta.dirname, '.raw', 'lm-frames');
const FPS = 14;

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function recordClip(
  win: Page,
  clipName: string,
  action: () => Promise<void>,
): Promise<void> {
  const dir = path.join(TMP_FRAMES, clipName);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });

  let idx = 0;
  let running = true;
  const interval = 1000 / FPS;

  const loop = (async () => {
    while (running) {
      const t0 = Date.now();
      try {
        const buf = await win.screenshot({ type: 'jpeg', quality: 92, animations: 'allow' });
        fs.writeFileSync(path.join(dir, `f-${String(idx++).padStart(4, '0')}.jpg`), buf);
      } catch {
        break;
      }
      const elapsed = Date.now() - t0;
      if (elapsed < interval) await sleep(interval - elapsed);
    }
  })();

  await action();
  running = false;
  await loop;

  const outMp4 = path.join(CLIPS_DIR, `${clipName}.mp4`);
  const res = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-framerate',
      String(FPS),
      '-i',
      path.join(dir, 'f-%04d.jpg'),
      '-vf',
      'scale=1440:900:flags=lanczos',
      '-c:v',
      'libx264',
      '-preset',
      'fast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      outMp4,
    ],
    { stdio: 'ignore' },
  );
  if (res.status !== 0) {
    throw new Error(`ffmpeg failed encoding ${clipName}.mp4`);
  }
  console.log(`[phase1] Encoded clips/${clipName}.mp4 (${idx} frames)`);
}

async function main() {
  fs.rmSync(COMP_DIR, { recursive: true, force: true });
  fs.rmSync(CLIPS_DIR, { recursive: true, force: true });
  fs.mkdirSync(COMP_DIR, { recursive: true });
  fs.mkdirSync(CLIPS_DIR, { recursive: true });

  const dataDir = createSeededDemoDataDir();
  const exe = require(
    path.resolve(import.meta.dirname, '../apps/desktop/node_modules/electron'),
  ) as string;
  const appMain = path.resolve(import.meta.dirname, '../apps/desktop/dist/main/index.js');

  const app = await _electron.launch({
    executablePath: exe,
    args: [appMain, '--no-sandbox', '--disable-gpu-sandbox'],
    env: { ...process.env, MYDAS_DATA_DIR: dataDir },
    timeout: 20000,
  });

  try {
    const win = await app.firstWindow({ timeout: 15000 });
    await win.setViewportSize({ width: 1440, height: 900 });
    await win.waitForSelector('h1', { timeout: 15000 });

    // Force deterministic LIGHT MODE
    await win.evaluate(() => {
      window.localStorage.setItem('mydas.theme', 'light');
      document.documentElement.classList.remove('dark');
    });
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('h1', { timeout: 15000 });
    await sleep(1100);

    // Ensure Light Mode class stays off
    await win.evaluate(() => document.documentElement.classList.remove('dark'));
    await sleep(300);

    // --- 1. Isolated KPI cards via real locators ---
    const captureKpi = async (headingRegex: RegExp, fileName: string) => {
      const card = win
        .locator('div')
        .filter({ hasText: headingRegex })
        .filter({ has: win.locator('.kpi-value, .font-mono') })
        .last();
      await card.screenshot({ path: path.join(COMP_DIR, fileName), animations: 'disabled' });
      console.log(`[phase1] Saved components/${fileName}`);
    };

    const kpiCards = win.locator('.card-bite-mask');
    const kpiCount = await kpiCards.count();
    console.log(`[phase1] Found ${kpiCount} .card-bite-mask cards on Overview`);
    if (kpiCount >= 4) {
      await kpiCards.nth(0).screenshot({ path: path.join(COMP_DIR, 'kpi-net-cashflow.png'), animations: 'disabled' });
      await kpiCards.nth(1).screenshot({ path: path.join(COMP_DIR, 'kpi-total-spent.png'), animations: 'disabled' });
      await kpiCards.nth(2).screenshot({ path: path.join(COMP_DIR, 'kpi-savings-rate.png'), animations: 'disabled' });
      console.log('[phase1] Saved KPI cards (net-cashflow, total-spent, savings-rate)');
    } else {
      await captureKpi(/Net Cash Flow/i, 'kpi-net-cashflow.png');
      await captureKpi(/Total Spent/i, 'kpi-total-spent.png');
      await captureKpi(/Savings Rate/i, 'kpi-savings-rate.png');
    }

    // --- 2. Isolated Sankey Flow card ---
    const sankeyHeading = win.getByRole('heading', { name: /Money Flow/i }).first();
    const sankeyCard = sankeyHeading.locator('xpath=ancestor::div[contains(@class,"rounded-")][1]');
    await sankeyCard.scrollIntoViewIfNeeded();
    await sleep(400);
    await sankeyCard.screenshot({
      path: path.join(COMP_DIR, 'widget-sankey.png'),
      animations: 'disabled',
    });
    console.log('[phase1] Saved components/widget-sankey.png');

    // --- 3. Isolated Total Spending Donut card ---
    const donutHeading = win.getByRole('heading', { name: /Total Spending/i }).first();
    const donutCard = donutHeading.locator('xpath=ancestor::div[contains(@class,"card-bite-mask")][1]');
    await donutCard.scrollIntoViewIfNeeded();
    await sleep(300);
    await donutCard.screenshot({
      path: path.join(COMP_DIR, 'widget-spending-donut.png'),
      animations: 'disabled',
    });
    console.log('[phase1] Saved components/widget-spending-donut.png');

    // --- 4. Live clip: sankey-flow.mp4 ---
    await recordClip(win, 'sankey-flow', async () => {
      const svg = sankeyCard.locator('svg').first();
      const box = await svg.boundingBox({ timeout: 5000 }).catch(() => null);
      if (box) {
        await win.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.25, { steps: 14 });
        await sleep(950);
        await win.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.58, { steps: 14 });
        await sleep(950);
        await win.mouse.move(box.x + box.width * 0.15, box.y + box.height * 0.1, { steps: 10 });
      } else {
        await sleep(1800);
      }
    });

    // --- 5. Live clip: mental-models.mp4 (Items -> Groups -> Items toggle) ---
    await recordClip(win, 'mental-models', async () => {
      await sleep(500);
      const groupsBtn = win.getByRole('button', { name: /^Groups$/i }).first();
      if (await groupsBtn.isVisible().catch(() => false)) {
        await groupsBtn.click();
        await sleep(1300);
      }
      const itemsBtn = win.getByRole('button', { name: /^Items$/i }).first();
      if (await itemsBtn.isVisible().catch(() => false)) {
        await itemsBtn.click();
        await sleep(1100);
      }
    });

    // --- 6. Live clip: ledger-entry.mp4 (Quick Entry ZUS autofill) ---
    await recordClip(win, 'ledger-entry', async () => {
      await win.getByRole('button', { name: /New Entry|Record Entry/i }).first().click();
      await sleep(450);
      const payee = win.locator('input[placeholder*="Merchant" i]').first();
      await payee.click();
      await payee.type('ZUS', { delay: 130 });
      await sleep(750);
      await win.keyboard.press('Tab');
      await sleep(650);
      const amt = win.locator('input[inputmode="decimal"]').first();
      if (await amt.isVisible().catch(() => false)) {
        await amt.click();
        await amt.type('18.90', { delay: 75 });
      }
      await sleep(700);
      await win.keyboard.press('Enter');
      await sleep(600);
      await win.keyboard.press('Escape');
      await sleep(250);
    });

    // --- 7. Wallet procedural Hong Leong Visa card PNG ---
    await win.getByRole('button', { name: /Wallet/i }).first().click();
    await sleep(900);
    const hlCard = win.getByRole('button', { name: /Hong Leong/i }).first();
    if (await hlCard.isVisible().catch(() => false)) {
      await hlCard.screenshot({
        path: path.join(COMP_DIR, 'widget-wallet-card.png'),
        animations: 'disabled',
      });
    } else {
      await win.screenshot({
        path: path.join(COMP_DIR, 'widget-wallet-card.png'),
        clip: { x: 420, y: 150, width: 420, height: 270 },
      });
    }
    console.log('[phase1] Saved components/widget-wallet-card.png');

    // --- 8. Ledger rows slice PNG ---
    await win.getByRole('button', { name: /Ledger/i }).first().click();
    await sleep(900);
    const table = win.locator('table').first();
    const tBox = await table.boundingBox({ timeout: 5000 }).catch(() => null);
    if (tBox) {
      await win.screenshot({
        path: path.join(COMP_DIR, 'ledger-rows.png'),
        clip: {
          x: Math.max(0, tBox.x),
          y: Math.max(0, tBox.y),
          width: Math.min(1440 - tBox.x, tBox.width),
          height: Math.min(310, tBox.height),
        },
        animations: 'disabled',
      });
    }
    console.log('[phase1] Saved components/ledger-rows.png');
  } finally {
    await app.close();
    try {
      fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // ignore temp lock
    }
  }
}

main().catch((err) => {
  console.error('[phase1] Failed:', err);
  process.exit(1);
});
