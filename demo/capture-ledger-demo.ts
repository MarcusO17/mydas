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
const TMP_FRAMES = path.resolve(import.meta.dirname, '.raw', 'ledger-demo-frames');
const FPS = 14;

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function recordClip(
  win: Page,
  clipName: string,
  action: () => Promise<void>,
): Promise<void> {
  fs.rmSync(TMP_FRAMES, { recursive: true, force: true });
  fs.mkdirSync(TMP_FRAMES, { recursive: true });

  let idx = 0;
  let running = true;
  const interval = 1000 / FPS;

  const loop = (async () => {
    while (running) {
      const t0 = Date.now();
      try {
        const buf = await win.screenshot({ type: 'jpeg', quality: 92, animations: 'allow' });
        fs.writeFileSync(path.join(TMP_FRAMES, `f-${String(idx++).padStart(4, '0')}.jpg`), buf);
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
      path.join(TMP_FRAMES, 'f-%04d.jpg'),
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
  console.log(`[ledger-demo] Encoded clips/${clipName}.mp4 (${idx} frames)`);
}

async function main() {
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

    // Force deterministic LIGHT MODE to match the studio theme
    await win.evaluate(() => {
      window.localStorage.setItem('mydas.theme', 'light');
      document.documentElement.classList.remove('dark');
    });
    await win.reload({ waitUntil: 'domcontentloaded' });
    await win.waitForSelector('h1', { timeout: 15000 });
    await sleep(900);
    await win.evaluate(() => document.documentElement.classList.remove('dark'));

    // Navigate to Ledger view
    await win.getByRole('button', { name: /Ledger/i }).first().click();
    await sleep(1000);

    // Save a crisp light-mode static screenshot too
    await win.screenshot({ path: path.join(PUBLIC_DIR, 'ledger-light.png') });
    console.log('[ledger-demo] Saved ledger-light.png');

    // Record interactive Ledger walkthrough: browse -> search ZUS -> clear -> hover rows
    await recordClip(win, 'ledger-demo', async () => {
      // Show full ledger table cleanly
      await sleep(1100);

      // Gentle scroll down to reveal more entries
      await win.mouse.move(760, 520, { steps: 10 });
      for (let i = 0; i < 5; i++) {
        await win.mouse.wheel(0, 60);
        await sleep(90);
      }
      await sleep(600);

      // Scroll back up
      for (let i = 0; i < 5; i++) {
        await win.mouse.wheel(0, -60);
        await sleep(80);
      }
      await sleep(400);

      // Filter using search bar
      const search = win.locator('input[placeholder*="Search" i]').first();
      if (await search.isVisible().catch(() => false)) {
        await search.click();
        await sleep(250);
        await search.type('ZUS', { delay: 130 });
        await sleep(1100);
      }

      // Toggle "Show voided" checkbox if present? Skip to keep clean if none voided.
      // Clear search to return to full list
      const clearBtn = win.locator('button[aria-label*="Clear" i], input[placeholder*="Search" i] + button').first();
      if (await clearBtn.isVisible().catch(() => false)) {
        await clearBtn.click();
      } else if (await search.isVisible().catch(() => false)) {
        await search.fill('');
      }
      await sleep(900);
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
  console.error('[ledger-demo] Failed:', err);
  process.exit(1);
});
