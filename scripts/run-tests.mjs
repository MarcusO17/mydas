import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const desktopRequire = createRequire(path.join(rootDir, 'apps', 'desktop', 'package.json'));
const rootRequire = createRequire(path.join(rootDir, 'package.json'));

const electronPath = desktopRequire('electron');
const vitestBin = rootRequire.resolve('vitest/vitest.mjs');

const args = [vitestBin, ...process.argv.slice(2)];
const child = spawn(electronPath, args, {
  cwd: rootDir,
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
  },
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 1);
});

child.on('error', (err) => {
  console.error(err);
  process.exit(1);
});
