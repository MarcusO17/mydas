import type { MydasIpcApi } from '@mydas/sdk';

export interface MydasWindowControls {
  minimize: () => Promise<void>;
  toggleMaximize: () => Promise<boolean>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
  onMaximizedChange: (callback: (isMaximized: boolean) => void) => () => void;
}

declare global {
  interface Window {
    mydas: MydasIpcApi;
    mydasWindow?: MydasWindowControls;
  }
}

export {};
