import { searchFilter } from '../lib/search.js';
import { unwrap, unwrapPage } from './support.js';

export function createAuditRepository(db) {
  return {
    async append(admin, action, detail = {}) {
      unwrap(
        await db
          .from('audit_log')
          .insert({ admin_id: admin.id, admin_name: admin.name, action, detail }),
      );
    },
    async page({ q, from, to }) {
      let query = db
        .from('audit_log')
        .select('*', { count: 'exact' })
        .order('at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, to);
      const filter = searchFilter(q, ['action', 'admin_name']);
      if (filter) query = query.or(filter);
      return unwrapPage(await query);
    },
  };
}
