import { contextBridge, ipcRenderer } from 'electron';
import type { MydasIpcApi, ViewName, ViewQueryParams, ViewQueryResult, WriteCommand } from '@mydas/sdk';

const api: MydasIpcApi = {
  write: (command: WriteCommand) => ipcRenderer.invoke('mydas:write', command),
  queryView: <T = unknown>(view: ViewName, params?: ViewQueryParams) =>
    ipcRenderer.invoke('mydas:queryView', view, params) as Promise<ViewQueryResult<T>>,
  rebuildIndex: () => ipcRenderer.invoke('mydas:rebuildIndex'),
};

contextBridge.exposeInMainWorld('mydas', api);
