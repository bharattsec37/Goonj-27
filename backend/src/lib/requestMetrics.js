import { AsyncLocalStorage } from 'node:async_hooks';

const metricsStorage = new AsyncLocalStorage();

export function runWithRequestMetrics(fn) {
  const store = { dbCalls: 0, dbMs: 0 };
  return metricsStorage.run(store, () => fn(store));
}

export function getRequestMetrics() {
  return metricsStorage.getStore() ?? null;
}

/**
 * Wraps global fetch for the Supabase service-role client so per-request DB round-trips
 * and cumulative DB wait time are recorded accurately via AsyncLocalStorage.
 */
export function createInstrumentedFetch(baseFetch = globalThis.fetch) {
  return async function instrumentedSupabaseFetch(input, init) {
    const store = metricsStorage.getStore();
    if (!store) {
      return baseFetch(input, init);
    }
    store.dbCalls += 1;
    const t0 = performance.now();
    try {
      return await baseFetch(input, init);
    } finally {
      store.dbMs += performance.now() - t0;
    }
  };
}
