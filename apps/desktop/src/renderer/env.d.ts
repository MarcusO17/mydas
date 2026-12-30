/// <reference types="vite/client" />
import type { MydasIpcApi } from '@mydas/sdk';

export interface MydasWindowControls {
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  onMaximizedChange: (callback: (isMaximized: boolean) => void) => () => void;
  exportBackup: () => Promise<
    { ok: true; path: string } | { ok: false; canceled?: boolean; error?: string }
  >;
}

declare global {
  interface Window {
    mydas: MydasIpcApi;
    mydasWindow?: MydasWindowControls;
  }
}

export {};
