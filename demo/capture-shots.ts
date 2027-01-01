import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { _electron } from 'playwright';
import { createSeededDemoDataDir } from './seed-demo-ledger.ts';

const require = createRequire(import.meta.url);
const OUT_DIR = path.resolve(import.meta.dirname, 'remotion', 'public');

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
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
    await win.setViewportSize({ width: 1280, height: 720 });
    await win.waitForSelector('h1', { timeout: 15000 });
    await sleep(1200);

    // 1. Dashboard Overview
    await win.screenshot({ path: path.join(OUT_DIR, 'dashboard.png') });
    console.log('[shots] Saved dashboard.png');

    // 2. Sankey Cash Flow
    await win.mouse.wheel(0, 220);
    await sleep(700);
    await win.screenshot({ path: path.join(OUT_DIR, 'sankey.png') });
    console.log('[shots] Saved sankey.png');
    await win.mouse.wheel(0, -220);
    await sleep(400);

    // 3. Smart Autofill / Ghost Match
    await win.getByRole('button', { name: /New Entry|Record Entry/i }).first().click();
    await sleep(700);
    const payee = win.locator('input[placeholder*="Merchant" i]').first();
    await payee.click();
    await payee.type('ZUS', { delay: 90 });
    await sleep(900);
    await win.screenshot({ path: path.join(OUT_DIR, 'autofill.png') });
    console.log('[shots] Saved autofill.png');
    await win.keyboard.press('Escape');
    await sleep(400);

    // 4. Unified Categories Canvas
    await win.getByRole('button', { name: /Categories/i }).first().click();
    await sleep(900);
    await win.screenshot({ path: path.join(OUT_DIR, 'categories.png') });
    console.log('[shots] Saved categories.png');

    // 5. Wallet & Procedural Card Deck
    await win.getByRole('button', { name: /Wallet/i }).first().click();
    await sleep(900);
    await win.screenshot({ path: path.join(OUT_DIR, 'wallet.png') });
    console.log('[shots] Saved wallet.png');

    // 6. Ledger Filtered by ZUS
    await win.getByRole('button', { name: /Ledger/i }).first().click();
    await sleep(900);
    const search = win.locator('input[placeholder*="Search" i]').first();
    if (await search.isVisible().catch(() => false)) {
      await search.click();
      await search.type('ZUS', { delay: 75 });
      await sleep(700);
    }
    await win.screenshot({ path: path.join(OUT_DIR, 'ledger.png') });
    console.log('[shots] Saved ledger.png');
  } finally {
    await app.close();
    try {
      fs.rmSync(dataDir, { recursive: true, force: true });
    } catch {
      // ignore temp lock
    }
  }
}

main().catch((err) => {
  console.error('[shots] Failed:', err);
  process.exit(1);
});
