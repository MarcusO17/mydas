import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Page } from 'playwright';
import { _electron } from 'playwright';
import { createSeededDemoDataDir } from './seed-demo-ledger.ts';

const require = createRequire(import.meta.url);
const PUBLIC_DIR = path.resolve(import.meta.dirname, 'remotion', 'public');
const CLIPS_DIR = path.join(PUBLIC_DIR, 'clips');
const CARDS_DIR = path.join(PUBLIC_DIR, 'cards');
const TMP_FRAMES = path.resolve(import.meta.dirname, '.raw', 'clip-frames');
const FPS = 12;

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
      'scale=1280:720:flags=lanczos',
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
  console.log(`[clips] Encoded ${clipName}.mp4 (${idx} frames)`);
}

async function main() {
  fs.mkdirSync(CLIPS_DIR, { recursive: true });
  fs.mkdirSync(CARDS_DIR, { recursive: true });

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
    await sleep(1100);

    // 1. Live clip: Overview with subtle scroll
    await recordClip(win, 'dashboard', async () => {
      await sleep(1200);
      for (let i = 0; i < 6; i++) {
        await win.mouse.wheel(0, 45);
        await sleep(95);
      }
      await sleep(800);
      for (let i = 0; i < 6; i++) {
        await win.mouse.wheel(0, -45);
        await sleep(95);
      }
      await sleep(600);
    });

    // Cropped widget card 1: KPI area
    await win.screenshot({
      path: path.join(CARDS_DIR, 'kpi-card.png'),
      clip: { x: 248, y: 120, width: 990, height: 185 },
    });
    console.log('[clips] Saved kpi-card.png');

    // 2. Live clip: Smart Autofill (type ZUS -> ghost match -> Tab -> amount)
    await recordClip(win, 'autofill', async () => {
      await win.getByRole('button', { name: /New Entry|Record Entry/i }).first().click();
      await sleep(500);
      const payee = win.locator('input[placeholder*="Merchant" i]').first();
      await payee.click();
      await payee.type('ZUS', { delay: 140 });
      await sleep(900);
      await win.keyboard.press('Tab');
      await sleep(750);
      const amt = win.locator('input[inputmode="decimal"]').first();
      if (await amt.isVisible().catch(() => false)) {
        await amt.click();
        await amt.type('16.90', { delay: 80 });
      }
      await sleep(800);
      await win.keyboard.press('Escape');
      await sleep(300);
    });

    // 3. Live clip: Sankey Flow hover & Groups toggle
    await win.mouse.wheel(0, 220);
    await sleep(450);
    // Cropped widget card 2: Sankey card
    await win.screenshot({
      path: path.join(CARDS_DIR, 'sankey-card.png'),
      clip: { x: 248, y: 110, width: 690, height: 410 },
    });
    console.log('[clips] Saved sankey-card.png');

    await recordClip(win, 'sankey', async () => {
      const sankeySvg = win
        .locator('svg')
        .filter({ has: win.locator('linearGradient') })
        .first();
      const box = await sankeySvg.boundingBox({ timeout: 4000 }).catch(() => null);
      if (box) {
        await win.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.25, { steps: 14 });
        await sleep(900);
        await win.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.58, { steps: 14 });
        await sleep(900);
      } else {
        await sleep(1400);
      }
      const grpBtn = win.getByRole('button', { name: /^Groups$/i }).first();
      if (await grpBtn.isVisible().catch(() => false)) {
        await grpBtn.click();
        await sleep(1100);
      }
    });

    // 4. Live clip: Wallet procedural card deck
    await win.getByRole('button', { name: /Wallet/i }).first().click();
    await sleep(850);
    // Cropped widget card 3: Wallet card area
    await win.screenshot({
      path: path.join(CARDS_DIR, 'wallet-card.png'),
      clip: { x: 248, y: 110, width: 990, height: 390 },
    });
    console.log('[clips] Saved wallet-card.png');

    await recordClip(win, 'wallet', async () => {
      await sleep(700);
      await win.mouse.move(540, 290, { steps: 12 });
      await sleep(600);
      await win.mouse.move(710, 320, { steps: 14 });
      await sleep(900);
      await win.mouse.move(620, 260, { steps: 12 });
      await sleep(700);
    });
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
  console.error('[clips] Failed:', err);
  process.exit(1);
});
