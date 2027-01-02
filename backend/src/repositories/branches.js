import { unwrap } from './support.js';

const BRANCHES_CACHE_TTL_MS = 1500;

export function createBranchesRepository(db) {
  let cachedAll = null;
  let cachedAt = 0;
  let inflightAll = null;

  function invalidate() {
    cachedAll = null;
    cachedAt = 0;
    inflightAll = null;
  }

  return {
    async listActive() {
      const all = await this.listAll();
      return all.filter((b) => b.active).map(({ id, name }) => ({ id, name }));
    },
    async listAll() {
      const useCache = process.env.NODE_ENV !== 'test';
      const now = Date.now();
      if (useCache && cachedAll && now - cachedAt < BRANCHES_CACHE_TTL_MS) {
        return cachedAll;
      }
      if (useCache && inflightAll) {
        return inflightAll;
      }
      const queryPromise = (async () => {
        const rows = unwrap(
          await db
            .from('branches')
            .select('id, name, sort, active')
            .order('sort', { ascending: true })
            .order('id', { ascending: true }),
        );
        if (useCache) {
          cachedAll = rows;
          cachedAt = Date.now();
        }
        return rows;
      })();
      if (useCache) {
        inflightAll = queryPromise.finally(() => {
          inflightAll = null;
        });
        return inflightAll;
      }
      return queryPromise;
    },
    async create(name) {
      const last = unwrap(
        await db.from('branches').select('sort').order('sort', { ascending: false }).limit(1),
      );
      const sort = (last[0]?.sort ?? 0) + 1;
      const created = unwrap(
        await db.from('branches').insert({ name, sort }).select('id').single(),
      );
      invalidate();
      return created;
    },
    async update(id, patch) {
      unwrap(await db.from('branches').update(patch).eq('id', id));
      invalidate();
    },
  };
}
