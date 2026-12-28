import { unwrap } from './support.js';

export function createBranchesRepository(db) {
  return {
    async listActive() {
      return unwrap(
        await db
          .from('branches')
          .select('id, name')
          .eq('active', true)
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
    async listAll() {
      return unwrap(
        await db
          .from('branches')
          .select('id, name, sort, active')
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
    async create(name) {
      const last = unwrap(
        await db.from('branches').select('sort').order('sort', { ascending: false }).limit(1),
      );
      const sort = (last[0]?.sort ?? 0) + 1;
      return unwrap(await db.from('branches').insert({ name, sort }).select('id').single());
    },
    async update(id, patch) {
      unwrap(await db.from('branches').update(patch).eq('id', id));
    },
  };
}
