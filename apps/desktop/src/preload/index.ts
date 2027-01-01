import { contextBridge, ipcRenderer } from 'electron';
import type {
  MydasIpcApi,
  SuggestEntryInput,
  ViewName,
  ViewQueryParams,
  ViewQueryResult,
  WriteCommand,
} from '@mydas/sdk';

const api: MydasIpcApi = {
  write: (command: WriteCommand) => ipcRenderer.invoke('mydas:write', command),
  queryView: <T = unknown>(view: ViewName, params?: ViewQueryParams) =>
    ipcRenderer.invoke('mydas:queryView', view, params) as Promise<ViewQueryResult<T>>,
  rebuildIndex: () => ipcRenderer.invoke('mydas:rebuildIndex'),
  suggestEntry: (input: SuggestEntryInput) => ipcRenderer.invoke('mydas:suggestEntry', input),
  completePayee: (query: string, limit?: number) =>
    ipcRenderer.invoke('mydas:completePayee', query, limit),
  attachStatement: (params: { account: string; period: string }) =>
    ipcRenderer.invoke('mydas:statement:attach', params),
  openStatement: (sha256: string) => ipcRenderer.invoke('mydas:statement:open', sha256),
};

const windowControls = {
  minimize: () => ipcRenderer.invoke('mydas:window:minimize') as Promise<void>,
  toggleMaximize: () => ipcRenderer.invoke('mydas:window:toggleMaximize') as Promise<boolean>,
  close: () => ipcRenderer.invoke('mydas:window:close') as Promise<void>,
  isMaximized: () => ipcRenderer.invoke('mydas:window:isMaximized') as Promise<boolean>,
  onMaximizedChange: (callback: (isMaximized: boolean) => void) => {
    const listener = (_event: unknown, isMax: boolean) => callback(isMax);
    ipcRenderer.on('mydas:window:maximized', listener);
    return () => {
      ipcRenderer.removeListener('mydas:window:maximized', listener);
    };
  },
  exportBackup: () =>
    ipcRenderer.invoke('mydas:backup:export') as Promise<
      { ok: true; path: string } | { ok: false; canceled?: boolean; error?: string }
    >,
  reportCrash: (payload: { source: string; message: string; stack?: string }) =>
    ipcRenderer.invoke('mydas:crash:report', payload) as Promise<string | null>,
  openCrashLogs: () => ipcRenderer.invoke('mydas:crash:openLogs') as Promise<string>,
};

contextBridge.exposeInMainWorld('mydas', api);
contextBridge.exposeInMainWorld('mydasWindow', windowControls);
