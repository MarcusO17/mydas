import type { MydasIpcApi } from '@mydas/sdk';

declare global {
  interface Window {
    mydas: MydasIpcApi;
  }
}

export {};
