import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, ipcMain, Menu } from 'electron';
import { MydasStore } from '@mydas/store';
import { MydasSdk, type ViewName, type ViewQueryParams, type WriteCommand } from '@mydas/sdk';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow: BrowserWindow | null = null;
let store: MydasStore | null = null;
let sdk: MydasSdk | null = null;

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
  ipcMain.handle('mydas:write', async (_event, command: WriteCommand) => {
    try {
      if (!sdk) throw new Error('Ledger SDK not initialized.');
      const event = sdk.write(command);
      return { ok: true as const, event };
    } catch (err) {
      return { ok: false as const, error: (err as Error).message };
    }
  });

  ipcMain.handle(
    'mydas:queryView',
    async (_event, view: ViewName, params?: ViewQueryParams) => {
      if (!sdk) throw new Error('Ledger SDK not initialized.');
      return sdk.queryView(view, params);
    },
  );

  ipcMain.handle('mydas:rebuildIndex', async () => {
    if (!sdk) throw new Error('Ledger SDK not initialized.');
    return sdk.rebuildIndex();
  });

  ipcMain.handle('mydas:window:minimize', () => {
    mainWindow?.minimize();
  });

  ipcMain.handle('mydas:window:toggleMaximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    }
    mainWindow.maximize();
    return true;
  });

  ipcMain.handle('mydas:window:close', () => {
    mainWindow?.close();
  });

  ipcMain.handle('mydas:window:isMaximized', () => {
    return mainWindow?.isMaximized() ?? false;
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#101113',
    title: 'mydas',
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('mydas:window:maximized', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('mydas:window:maximized', false);
  });

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void mainWindow.loadURL(devServerUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  initLedger();
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    store?.close();
    app.quit();
  }
});

app.on('before-quit', () => {
  store?.close();
});
