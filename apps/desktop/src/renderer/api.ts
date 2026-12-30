import type { MydasIpcApi } from '@mydas/sdk';

/**
 * Safe bridge accessor for renderer.
 * Renderer has zero Node or fs access; all operations go through contextBridge IPC.
 */
export const mydas: MydasIpcApi = window.mydas;
