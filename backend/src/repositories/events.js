import { rpc, unwrap } from './support.js';

export function createEventsRepository(db) {
  return {
    async getActive() {
      return unwrap(await db.from('events').select('*').eq('is_active', true).maybeSingle());
    },
    async getById(id) {
      return unwrap(await db.from('events').select('*').eq('id', id).maybeSingle());
    },
    async update(id, patch) {
      unwrap(await db.from('events').update(patch).eq('id', id));
    },
    startNew({ name, eventDate, venue, passLimit, admin }) {
      return rpc(db, 'start_new_event', {
        p_name: name,
        p_event_date: eventDate,
        p_venue: venue,
        p_pass_limit: passLimit,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
    },
    setPassLimit({ eventId, limit, admin }) {
      return rpc(db, 'set_pass_limit', {
        p_event_id: eventId,
        p_limit: limit,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
    },
  };
}
