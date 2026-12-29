/**
 * backend/src/lib/ttlCache.js
 *
 * Lightweight per-app-instance TTL + in-flight deduplication cache for public read endpoints
 * (`/api/public/site`, `/api/public/config`, `/api/gallery`, `/api/frames`), matching their
 * CDN `s-maxage` windows on localhost and warm serverless instances while invalidating
 * immediately on same-instance admin mutations.
 */
export function createTtlCache() {
  const store = new Map();
  const inflight = new Map();

  return {
    async getOrLoad(key, ttlMs, loader) {
      const now = Date.now();
      const entry = store.get(key);
      if (entry && entry.expiresAt > now) {
        return entry.value;
      }

      if (inflight.has(key)) {
        return inflight.get(key);
      }

      const promise = Promise.resolve()
        .then(loader)
        .then((val) => {
          store.set(key, { value: val, expiresAt: Date.now() + ttlMs });
          inflight.delete(key);
          return val;
        })
        .catch((err) => {
          inflight.delete(key);
          throw err;
        });

      inflight.set(key, promise);
      return promise;
    },

    clear() {
      store.clear();
      inflight.clear();
    },
  };
}
