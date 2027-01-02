import { unwrap } from './support.js';

const SETTINGS_CACHE_TTL_MS = 2000;

export function createSettingsRepository(db) {
  const cache = new Map();

  return {
    async get(key) {
      const useCache = process.env.NODE_ENV !== 'test';
      if (useCache) {
        const hit = cache.get(key);
        if (hit && Date.now() - hit.at < SETTINGS_CACHE_TTL_MS) {
          return hit.value;
        }
      }
      const row = unwrap(await db.from('settings').select('value').eq('key', key).maybeSingle());
      const val = row?.value ?? null;
      if (useCache) {
        cache.set(key, { value: val, at: Date.now() });
      }
      return val;
    },
    async set(key, value) {
      unwrap(await db.from('settings').upsert({ key, value }));
      cache.delete(key);
    },
  };
}
