import { unwrap } from './support.js';

export function createSettingsRepository(db) {
  return {
    async get(key) {
      const row = unwrap(await db.from('settings').select('value').eq('key', key).maybeSingle());
      return row?.value ?? null;
    },
    async set(key, value) {
      unwrap(await db.from('settings').upsert({ key, value }));
    },
  };
}
