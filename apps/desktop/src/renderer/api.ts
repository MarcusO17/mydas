import type { MydasIpcApi, ViewName, ViewQueryParams, ViewQueryResult } from '@mydas/sdk';

const viewCache = new Map<string, ViewQueryResult<unknown>>();

function cacheKey(view: ViewName, params?: ViewQueryParams): string {
  if (!params) return view;
  const record = params as Record<string, unknown>;
  const sorted = Object.keys(record)
    .sort()
    .reduce<Record<string, unknown>>((acc, key) => {
      if (record[key] !== undefined) acc[key] = record[key];
      return acc;
    }, {});
  return `${view}:${JSON.stringify(sorted)}`;
}

/**
 * Peek a previously fetched view result synchronously so page swaps
 * render populated cards immediately instead of flashing empty/loading states.
 */
export function peekCachedView<T>(
  view: ViewName,
  params?: ViewQueryParams,
): ViewQueryResult<T> | null {
  const hit = viewCache.get(cacheKey(view, params));
  return hit ? (hit as ViewQueryResult<T>) : null;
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
  async queryView<T = unknown>(view: ViewName, params?: ViewQueryParams) {
    if (!window.mydas) {
      return { view, rows: [] as T[], total: 0 };
    }
    const res = await window.mydas.queryView<T>(view, params);
    viewCache.set(cacheKey(view, params), res as ViewQueryResult<unknown>);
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
  async suggestEntry(input) {
    if (!window.mydas?.suggestEntry) {
      return null;
    }
    return window.mydas.suggestEntry(input);
  },
  async completePayee(query, limit) {
    if (!window.mydas?.completePayee) {
      return [];
    }
    return window.mydas.completePayee(query, limit);
  },
  async attachStatement(params) {
    if (!window.mydas?.attachStatement) {
      return { ok: false, error: 'Statement IPC bridge is unavailable' };
    }
    const res = await window.mydas.attachStatement(params);
    if (res.ok) {
      viewCache.clear();
    }
    return res;
  },
  async openStatement(sha256) {
    if (!window.mydas?.openStatement) {
      return { ok: false, error: 'Statement IPC bridge is unavailable' };
    }
    return window.mydas.openStatement(sha256);
  },
};
