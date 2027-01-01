import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createSeededDemoDataDir } from './seed-demo-ledger.ts';

const require = createRequire(import.meta.url);

const DEMO_DIR = path.resolve(import.meta.dirname);
const FRAMES_DIR = path.join(DEMO_DIR, '.raw', 'frames');
const OUT_MP4 = path.join(DEMO_DIR, 'mydas.mp4');
const OUT_GIF = path.join(DEMO_DIR, 'mydas.gif');

async function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hasCommand(cmd: string): boolean {
  const res = spawnSync(process.platform === 'win32' ? 'where.exe' : 'which', [cmd], {
    stdio: 'ignore',
  });
  return res.status === 0;
}

function encodeFramesWithFfmpeg(fps: number) {
  if (!hasCommand('ffmpeg')) {
    console.warn('[demo] ffmpeg not found. Raw frames saved in demo/.raw/frames');
    return;
  }

  const inputPattern = path.join(FRAMES_DIR, 'frame-%05d.jpg');

  console.log('[demo] Encoding demo/mydas.mp4 (1080p, #121212 frame)...');
  const mp4Res = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-framerate',
      String(fps),
      '-i',
      inputPattern,
      '-vf',
      'scale=1760:-2:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=#121212',
      '-c:v',
      'libx264',
      '-preset',
      'slow',
      '-crf',
      '20',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      OUT_MP4,
    ],
    { stdio: 'inherit' },
  );
  if (mp4Res.status !== 0) {
    throw new Error('ffmpeg MP4 conversion failed');
  }

  console.log('[demo] Encoding palette-optimized demo/mydas.gif (1280px, 12fps)...');
  const palettePath = path.join(DEMO_DIR, '.raw', 'palette.png');
  spawnSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      OUT_MP4,
      '-vf',
      'fps=12,scale=1280:-1:flags=lanczos,palettegen=max_colors=192:stats_mode=diff',
      palettePath,
    ],
    { stdio: 'inherit' },
  );
  spawnSync(
    'ffmpeg',
    [
      '-y',
      '-i',
      OUT_MP4,
      '-i',
      palettePath,
      '-lavfi',
      'fps=12,scale=1280:-1:flags=lanczos [x]; [x][1:v] paletteuse=dither=bayer:bayer_scale=5',
      OUT_GIF,
    ],
    { stdio: 'inherit' },
  );

  const mp4Mb = (fs.statSync(OUT_MP4).size / 1024 / 1024).toFixed(2);
  const gifMb = (fs.statSync(OUT_GIF).size / 1024 / 1024).toFixed(2);
  console.log(`\n[demo] Done!\n  MP4: ${OUT_MP4} (${mp4Mb} MB)\n  GIF: ${OUT_GIF} (${gifMb} MB)`);
}

async function smoothScroll(
  window: import('playwright').Page,
  totalDeltaY: number,
  steps = 10,
  stepDelayMs = 90,
) {
  const perStep = totalDeltaY / steps;
  for (let i = 0; i < steps; i++) {
    await window.mouse.wheel(0, perStep);
    await sleep(stepDelayMs);
  }
}

async function main() {
  let playwright: typeof import('playwright');
  try {
    playwright = await import('playwright');
  } catch {
    console.error('[demo] Playwright missing. Run: pnpm add -Dw playwright');
    process.exit(1);
  }

  fs.rmSync(FRAMES_DIR, { recursive: true, force: true });
  fs.mkdirSync(FRAMES_DIR, { recursive: true });

  const tempDataDir = createSeededDemoDataDir();
  console.log(`[demo] Seeded isolated dummy ledger: ${tempDataDir}`);

  const appMain = path.resolve(DEMO_DIR, '../apps/desktop/dist/main/index.js');
  const electronExecutable = require(
    path.resolve(DEMO_DIR, '../apps/desktop/node_modules/electron'),
  ) as string;

  console.log(`[demo] Launching Electron: ${electronExecutable}`);
  const electronApp = await playwright._electron.launch({
    executablePath: electronExecutable,
    args: [appMain, '--no-sandbox', '--disable-gpu-sandbox'],
    env: {
      ...process.env,
      MYDAS_DATA_DIR: tempDataDir,
    },
    timeout: 20000,
  });

  const FPS = 10;
  const FRAME_INTERVAL_MS = 1000 / FPS;
  let frameIdx = 0;
  let capturing = true;
  let captureLoop: Promise<void> | null = null;

  try {
    const window = await electronApp.firstWindow({ timeout: 15000 });
    window.on('pageerror', (err) => console.error('[renderer pageerror]', err.message));
    window.on('console', (msg) => {
      if (msg.type() === 'error') console.error('[renderer console.error]', msg.text());
    });

    await window.setViewportSize({ width: 1280, height: 720 });
    await window.waitForLoadState('domcontentloaded');
    await window.waitForSelector('h1', { timeout: 15000 });

    captureLoop = (async () => {
      while (capturing) {
        const started = Date.now();
        try {
          const buf = await window.screenshot({ type: 'jpeg', quality: 88, animations: 'allow' });
          const fileName = `frame-${String(frameIdx++).padStart(5, '0')}.jpg`;
          fs.writeFileSync(path.join(FRAMES_DIR, fileName), buf);
        } catch {
          break;
        }
        const elapsed = Date.now() - started;
        if (elapsed < FRAME_INTERVAL_MS) {
          await sleep(FRAME_INTERVAL_MS - elapsed);
        }
      }
    })();

    // 1. Overview with gentle auto-scroll (~4.5s)
    console.log('[demo] Chapter 1/6: Overview + auto-scroll (~4.5s)');
    await sleep(1600);
    await smoothScroll(window, 420, 10, 95);
    await sleep(1100);
    await smoothScroll(window, -420, 8, 90);
    await sleep(500);

    // 2. Smart Autofill Quick Entry (~4.5s)
    console.log('[demo] Chapter 2/6: Smart Autofill Quick Entry (~4.5s)');
    const newEntryBtn = window.getByRole('button', { name: /New Entry|Record Entry/i }).first();
    if (await newEntryBtn.isVisible().catch(() => false)) {
      await newEntryBtn.click({ timeout: 5000 });
    } else {
      await window.keyboard.press(process.platform === 'darwin' ? 'Meta+N' : 'Control+N');
    }
    await sleep(550);

    const payeeInput = window.locator('input[placeholder*="Merchant" i]').first();
    if (await payeeInput.isVisible().catch(() => false)) {
      await payeeInput.click({ timeout: 5000 });
      // Type "ZUS" so ghost-match + category/account auto-recommend fires!
      await payeeInput.type('ZUS', { delay: 120 });
      await sleep(900);
      await window.keyboard.press('Tab'); // Accept ghost match & auto-fill Dining + TNG eWallet
      await sleep(750);
    }
    const amountInput = window.locator('input[inputmode="decimal"]').first();
    if (await amountInput.isVisible().catch(() => false)) {
      await amountInput.click({ timeout: 5000 });
      await amountInput.fill('');
      await amountInput.type('16.90', { delay: 75 });
    }
    await sleep(600);
    await window.keyboard.press('Enter');
    await sleep(900);
    await window.keyboard.press('Escape');
    await sleep(250);

    // 3. Sankey Flow hover + Items -> Groups sync (~4.5s)
    console.log('[demo] Chapter 3/6: Sankey hover + Groups toggle (~4.5s)');
    const sankeySvg = window.locator('svg').filter({ has: window.locator('linearGradient') }).first();
    const box = await sankeySvg.boundingBox({ timeout: 5000 }).catch(() => null);
    if (box) {
      await window.mouse.move(box.x + box.width * 0.58, box.y + box.height * 0.28, { steps: 14 });
      await sleep(1100);
      await window.mouse.move(box.x + box.width * 0.65, box.y + box.height * 0.62, { steps: 14 });
      await sleep(1000);
    }
    const groupsToggle = window.getByRole('button', { name: /^Groups$/i }).first();
    if (await groupsToggle.isVisible().catch(() => false)) {
      await groupsToggle.click({ timeout: 5000 });
      await sleep(1500);
    }

    // 4. Categories: create new group via lollipop + drag chip (~4.5s)
    console.log('[demo] Chapter 4/6: Categories create group & drag chip (~4.5s)');
    const catNavBtn = window.getByRole('button', { name: /Categories/i }).first();
    if (await catNavBtn.isVisible().catch(() => false)) {
      await catNavBtn.click({ timeout: 5000 });
      await sleep(900);
      const newGroupBtn = window.getByRole('button', { name: /New group/i }).first();
      if (await newGroupBtn.isVisible().catch(() => false)) {
        await newGroupBtn.click({ timeout: 5000 });
        await sleep(350);
        const groupInput = window.locator('input[placeholder*="New group" i]').first();
        if (await groupInput.isVisible().catch(() => false)) {
          await groupInput.type('Side Quests', { delay: 55 });
          await sleep(350);
          await window.keyboard.press('Enter');
          await sleep(900);
        }
      }
      // Subtle scroll to showcase unified groups canvas
      await smoothScroll(window, 180, 6, 75);
      await sleep(600);
      await smoothScroll(window, -180, 6, 75);
      await sleep(400);
    }

    // 5. Ledger: search newly added ZUS entry + scroll (~4.0s)
    console.log('[demo] Chapter 5/6: Ledger search & audit scroll (~4.0s)');
    const ledgerBtn = window.getByRole('button', { name: /Ledger/i }).first();
    if (await ledgerBtn.isVisible().catch(() => false)) {
      await ledgerBtn.click({ timeout: 5000 });
      await sleep(900);
      const searchBox = window.locator('input[placeholder*="Search" i]').first();
      if (await searchBox.isVisible().catch(() => false)) {
        await searchBox.click({ timeout: 5000 });
        await searchBox.type('ZUS', { delay: 110 });
        await sleep(1100);
        await window.locator('button[aria-label="Clear search"]').click().catch(() => {});
        await sleep(500);
      }
      await smoothScroll(window, 260, 6, 80);
      await sleep(700);
    }

    // 6. Return to Overview for smooth loop outro (~2.0s)
    console.log('[demo] Chapter 6/6: Outro Overview (~2.0s)');
    const overviewBtn = window.getByRole('button', { name: /Overview/i }).first();
    if (await overviewBtn.isVisible().catch(() => false)) {
      await overviewBtn.click({ timeout: 5000 });
      await sleep(1800);
    }

    capturing = false;
    await captureLoop;
    await electronApp.close();
    console.log(`[demo] Captured ${frameIdx} crisp frames.`);

    if (frameIdx > 0) {
      encodeFramesWithFfmpeg(FPS);
    }
  } finally {
    capturing = false;
    try {
      await electronApp.close();
    } catch {
      // already closed
    }
    try {
      fs.rmSync(tempDataDir, { recursive: true, force: true });
    } catch {
      // ignore Windows temp lock cleanup error
    }
  }
}

main().catch((err) => {
  console.error('[demo] Failed:', err);
  process.exit(1);
});
