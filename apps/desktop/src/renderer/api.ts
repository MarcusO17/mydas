import type { MydasIpcApi, QueryViewResult } from '@mydas/sdk';

const viewCache = new Map<string, QueryViewResult<unknown>>();

function cacheKey(viewName: string, params?: Record<string, unknown>): string {
  if (!params) return viewName;
  const sorted = Object.keys(params)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      if (params[key] !== undefined) acc[key] = params[key];
      return acc;
    }, {});
  return `${viewName}:${JSON.stringify(sorted)}`;
}

/**
 * Peek a previously fetched view result synchronously so page swaps
 * render populated cards immediately instead of flashing empty/loading states.
 */
export function peekCachedView<T>(
  viewName: string,
  params?: Record<string, unknown>,
): QueryViewResult<T> | null {
  const hit = viewCache.get(cacheKey(viewName, params));
  return hit ? (hit as QueryViewResult<T>) : null;
}

/**
 * Safe bridge accessor for renderer with a stale-while-revalidate view cache.
 * Renderer has zero Node or fs access; all operations go through contextBridge IPC.
 */
export const mydas: MydasIpcApi = {
  async write(command) {
    if (!window.mydas) {
      throw new Error('mydas IPC bridge is unavailable');
    }
    const res = await window.mydas.write(command);
    if (res.ok) {
      viewCache.clear();
    }
    return res;
  },
  async queryView<T>(viewName: string, params?: Record<string, unknown>) {
    if (!window.mydas) {
      return { viewName, rows: [], total: 0 } as QueryViewResult<T>;
    }
    const res = await window.mydas.queryView<T>(viewName, params);
    viewCache.set(cacheKey(viewName, params), res as QueryViewResult<unknown>);
    return res;
  },
  async rebuildIndex() {
    if (!window.mydas) {
      throw new Error('mydas IPC bridge is unavailable');
    }
    const res = await window.mydas.rebuildIndex();
    viewCache.clear();
    return res;
  },
};
