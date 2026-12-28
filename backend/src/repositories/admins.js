import { unwrap } from './support.js';

export function createAdminsRepository(db) {
  return {
    async findById(id) {
      return unwrap(
        await db.from('admins').select('id, name, is_super, active').eq('id', id).maybeSingle(),
      );
    },
    async list() {
      return unwrap(
        await db
          .from('admins')
          .select('id, name, is_super, active, created_at, last_login, last_seen')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
    async create({ id, name }) {
      unwrap(await db.from('admins').insert({ id, name, is_super: false, active: true }));
    },
    async setActive(id, active) {
      unwrap(await db.from('admins').update({ active }).eq('id', id));
    },
    async markSeen(id) {
      unwrap(await db.from('admins').update({ last_seen: new Date().toISOString() }).eq('id', id));
    },
    async recordLogin({ id, ip, userAgent }) {
      const now = new Date().toISOString();
      unwrap(await db.from('admins').update({ last_login: now, last_seen: now }).eq('id', id));
      unwrap(await db.from('admin_logins').insert({ admin_id: id, ip, user_agent: userAgent }));
    },
  };
}
