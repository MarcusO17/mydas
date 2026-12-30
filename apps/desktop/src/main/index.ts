import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell, type IpcMainInvokeEvent } from 'electron';
import {
  MydasStore,
  resolveExistingAttachmentPath,
  storePdfAttachmentFile,
} from '@mydas/store';
import { MydasSdk, type ViewName, type ViewQueryParams, type WriteCommand } from '@mydas/sdk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_WRITE_KINDS = new Set<string>([
  'record_transaction',
  'void_event',
  'correct_event',
  'set_budget',
  'set_budget_months',
  'define_account',
  'reconcile_account',
  'define_category',
  'save_budget_groups',
  'attach_statement',
]);

const ALLOWED_VIEWS = new Set<string>([
  'v_ledger_entries',
  'v_budget_vs_actual',
  'v_unbudgeted_spend',
  'v_monthly_cashflow',
  'v_category_breakdown',
  'v_spending_trend',
  'v_dashboard_kpis',
  'v_periods',
  'v_accounts',
  'v_annual_budget_plan',
  'v_funds',
  'v_receivables',
  'v_statements',
]);

let mainWindow: BrowserWindow | null = null;
let store: MydasStore | null = null;
let sdk: MydasSdk | null = null;

process.on('uncaughtException', (err) => {
  console.error('[mydas] Uncaught exception:', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[mydas] Unhandled rejection:', reason);
});

function isAllowedLocalDevUrl(rawUrl: string): boolean {
  if (app.isPackaged) return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    );
  } catch {
    return false;
  }
}

function assertValidSender(event: IpcMainInvokeEvent): void {
  const frameUrl = event.senderFrame?.url ?? '';
  if (!frameUrl.startsWith('file://') && !isAllowedLocalDevUrl(frameUrl)) {
    throw new Error('Unauthorized IPC sender origin.');
  }
}

function resolveDataDir(): string {
  if (process.env.MYDAS_DATA_DIR) {
    return path.resolve(process.env.MYDAS_DATA_DIR);
  }
  if (app.isPackaged) {
    return path.join(app.getPath('userData'), 'data');
  }
  // In monorepo dev mode: apps/desktop/dist/main -> repoRoot/data
  return path.resolve(__dirname, '../../../../data');
}

function initLedger(): void {
  const dataDir = resolveDataDir();
  store = new MydasStore({ dataDir });
  sdk = new MydasSdk(store);
}

function registerIpcHandlers(): void {
  ipcMain.handle('mydas:write', async (event, command: WriteCommand) => {
    try {
      assertValidSender(event);
      if (!sdk) throw new Error('Ledger SDK not initialized.');
      if (!command || typeof command !== 'object' || !ALLOWED_WRITE_KINDS.has(command.kind)) {
        throw new Error(`Disallowed or invalid write command: "${String((command as { kind?: unknown })?.kind)}"`);
      }
      const written = sdk.write(command);
      return { ok: true as const, event: written };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  });

  ipcMain.handle(
    'mydas:queryView',
    async (event, view: ViewName, params?: ViewQueryParams) => {
      assertValidSender(event);
      if (!sdk) throw new Error('Ledger SDK not initialized.');
      if (typeof view !== 'string' || !ALLOWED_VIEWS.has(view)) {
        throw new Error(`Disallowed or unknown view: "${String(view)}"`);
      }
      return sdk.queryView(view, params);
    },
  );

  ipcMain.handle('mydas:rebuildIndex', async (event) => {
    assertValidSender(event);
    if (!sdk) throw new Error('Ledger SDK not initialized.');
    return sdk.rebuildIndex();
  });

  ipcMain.handle(
    'mydas:suggestEntry',
    async (
      event,
      input: { payee?: unknown; account?: unknown; amount?: unknown; date?: unknown },
    ) => {
      assertValidSender(event);
      if (!sdk) return null;
      if (!input || typeof input !== 'object' || typeof input.payee !== 'string') {
        return null;
      }
      return sdk.suggestEntry({
        payee: input.payee,
        account: typeof input.account === 'string' ? input.account : undefined,
        amount:
          typeof input.amount === 'string' || typeof input.amount === 'number'
            ? input.amount
            : undefined,
        date: typeof input.date === 'string' ? input.date : undefined,
      });
    },
  );

  ipcMain.handle(
    'mydas:completePayee',
    async (event, query: unknown, limit?: unknown) => {
      assertValidSender(event);
      if (!sdk || typeof query !== 'string') return [];
      const safeLimit =
        typeof limit === 'number' && Number.isFinite(limit)
          ? Math.max(1, Math.min(20, Math.floor(limit)))
          : 6;
      return sdk.completePayee(query, safeLimit);
    },
  );

  ipcMain.handle('mydas:backup:export', async (event) => {
    try {
      assertValidSender(event);
      if (!store) throw new Error('Ledger store not initialized.');
      const defaultName = `mydas-ledger-${new Date().toISOString().slice(0, 10)}.jsonl`;
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, {
            title: 'Export Ledger Backup',
            defaultPath: defaultName,
            filters: [{ name: 'JSONL Ledger', extensions: ['jsonl'] }],
          })
        : await dialog.showSaveDialog({
            title: 'Export Ledger Backup',
            defaultPath: defaultName,
            filters: [{ name: 'JSONL Ledger', extensions: ['jsonl'] }],
          });
      if (result.canceled || !result.filePath) {
        return { ok: false as const, canceled: true };
      }
      fs.copyFileSync(store.ledgerPath, result.filePath);
      return { ok: true as const, path: result.filePath };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  });

  ipcMain.handle(
    'mydas:statement:attach',
    async (event, params: { account?: unknown; period?: unknown }) => {
      try {
        assertValidSender(event);
        if (!store || !sdk) throw new Error('Ledger not initialized.');
        if (
          !params ||
          typeof params.account !== 'string' ||
          typeof params.period !== 'string' ||
          !/^\d{4}-(0[1-9]|1[0-2])$/.test(params.period.trim())
        ) {
          return { ok: false as const, error: 'Invalid account or statement period.' };
        }
        const options = {
          title: `Attach PDF Statement (${params.period.trim()})`,
          properties: ['openFile' as const],
          filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
        };
        const picked = mainWindow
          ? await dialog.showOpenDialog(mainWindow, options)
          : await dialog.showOpenDialog(options);
        if (picked.canceled || picked.filePaths.length === 0) {
          return { ok: false as const, canceled: true };
        }
        const srcPath = picked.filePaths[0];
        const stored = storePdfAttachmentFile(store.dataDir, srcPath);
        const originalName = path.basename(srcPath);
        const ev = sdk.write({
          kind: 'attach_statement',
          account: params.account,
          period: params.period.trim(),
          attachmentSha256: stored.sha256,
          originalName,
          sizeBytes: stored.sizeBytes,
        });
        return {
          ok: true as const,
          deduplicated: stored.deduplicated,
          record: {
            sha256: stored.sha256,
            account: params.account.trim().toLowerCase(),
            period: params.period.trim(),
            originalName,
            sizeBytes: stored.sizeBytes,
            attachedAt: ev.effectiveDate,
            eventId: ev.id,
          },
        };
      } catch (err) {
        return { ok: false as const, error: (err as Error).message };
      }
    },
  );

  ipcMain.handle('mydas:statement:open', async (event, sha256: unknown) => {
    try {
      assertValidSender(event);
      if (!store) throw new Error('Ledger not initialized.');
      if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(sha256.trim())) {
        return { ok: false as const, error: 'Invalid statement hash.' };
      }
      const absPath = resolveExistingAttachmentPath(store.dataDir, sha256.trim());
      if (!absPath) {
        return { ok: false as const, error: 'Statement PDF file not found on disk.' };
      }
      const errMsg = await shell.openPath(absPath);
      if (errMsg) {
        return { ok: false as const, error: errMsg };
      }
      return { ok: true as const };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  });

  ipcMain.handle('mydas:window:minimize', (event) => {
    assertValidSender(event);
    mainWindow?.minimize();
  });

  ipcMain.handle('mydas:window:toggleMaximize', (event) => {
    assertValidSender(event);
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle('mydas:window:close', (event) => {
    assertValidSender(event);
    mainWindow?.close();
  });

  ipcMain.handle('mydas:window:isMaximized', (event) => {
    assertValidSender(event);
    return mainWindow?.isMaximized() ?? false;
  });
}

function resolveAppIconPath(): string | undefined {
  const candidates = [
    path.join(__dirname, '../../src/renderer/assets/brand/mydas-logo.png'),
    path.join(__dirname, '../renderer/assets/brand/mydas-logo.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createWindow(): void {
  const iconPath = resolveAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#121212',
    title: 'mydas',
    ...(iconPath ? { icon: iconPath } : {}),
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (ev, url) => {
    if (!url.startsWith('file://') && !isAllowedLocalDevUrl(url)) {
      ev.preventDefault();
    }
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('mydas:window:maximized', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('mydas:window:maximized', false);
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl && isAllowedLocalDevUrl(devServerUrl)) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);

    try {
      initLedger();
    } catch (err) {
      dialog.showErrorBox('mydas — Ledger Startup Error', (err as Error).message);
      app.quit();
      return;
    }

    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    store?.close();
    app.quit();
  }
});

app.on('before-quit', () => {
  store?.close();
});
