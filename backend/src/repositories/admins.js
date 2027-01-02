import { unwrap } from './support.js';

const ADMINS_CACHE_TTL_MS = 2000;

export function createAdminsRepository(db) {
  let cachedList = null;
  let cachedAt = 0;
  let inflightList = null;
  const byIdCache = new Map();

  function invalidate() {
    cachedList = null;
    cachedAt = 0;
    inflightList = null;
    byIdCache.clear();
  }

  return {
    async findById(id) {
      const useCache = process.env.NODE_ENV !== 'test';
      if (useCache) {
        if (cachedList && Date.now() - cachedAt < ADMINS_CACHE_TTL_MS) {
          const hit = cachedList.find((a) => a.id === id);
          if (hit) {
            return { id: hit.id, name: hit.name, is_super: hit.is_super, active: hit.active };
          }
        }
        const idHit = byIdCache.get(id);
        if (idHit && Date.now() - idHit.at < ADMINS_CACHE_TTL_MS) {
          return idHit.row;
        }
      }
      const row = unwrap(
        await db.from('admins').select('id, name, is_super, active').eq('id', id).maybeSingle(),
      );
      if (useCache && row) {
        byIdCache.set(id, { row, at: Date.now() });
      }
      return row;
    },
    async list() {
      const useCache = process.env.NODE_ENV !== 'test';
      const now = Date.now();
      if (useCache && cachedList && now - cachedAt < ADMINS_CACHE_TTL_MS) {
        return cachedList;
      }
      if (useCache && inflightList) {
        return inflightList;
      }
      const queryPromise = (async () => {
        const rows = unwrap(
          await db
            .from('admins')
            .select('id, name, is_super, active, created_at, last_login, last_seen')
            .order('created_at', { ascending: true })
            .order('id', { ascending: true }),
        );
        if (useCache) {
          cachedList = rows;
          cachedAt = Date.now();
        }
        return rows;
      })();
      if (useCache) {
        inflightList = queryPromise.finally(() => {
          inflightList = null;
        });
        return inflightList;
      }
      return queryPromise;
    },
    async create({ id, name }) {
      unwrap(await db.from('admins').insert({ id, name, is_super: false, active: true }));
      invalidate();
    },
    async setActive(id, active) {
      unwrap(await db.from('admins').update({ active }).eq('id', id));
      invalidate();
    },
    async markSeen(id) {
      unwrap(await db.from('admins').update({ last_seen: new Date().toISOString() }).eq('id', id));
      invalidate();
    },
    async recordLogin({ id, ip, userAgent }) {
      const now = new Date().toISOString();
      unwrap(await db.from('admins').update({ last_login: now, last_seen: now }).eq('id', id));
      unwrap(await db.from('admin_logins').insert({ admin_id: id, ip, user_agent: userAgent }));
      invalidate();
    },
  };
}
