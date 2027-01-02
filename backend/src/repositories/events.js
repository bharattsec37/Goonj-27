import { rpc, unwrap } from './support.js';

const ACTIVE_EVENT_TTL_MS = 1500;

export function createEventsRepository(db) {
  let cachedActive = null;
  let cachedAt = 0;
  let inflightActive = null;

  function invalidateActiveCache() {
    cachedActive = null;
    cachedAt = 0;
    inflightActive = null;
  }

  return {
    async getActive() {
      const useCache = process.env.NODE_ENV !== 'test';
      const now = Date.now();
      if (useCache && cachedActive && now - cachedAt < ACTIVE_EVENT_TTL_MS) {
        return cachedActive;
      }
      if (useCache && inflightActive) {
        return inflightActive;
      }
      const queryPromise = (async () => {
        const row = unwrap(await db.from('events').select('*').eq('is_active', true).maybeSingle());
        if (useCache && row) {
          cachedActive = row;
          cachedAt = Date.now();
        }
        return row;
      })();
      if (useCache) {
        inflightActive = queryPromise.finally(() => {
          inflightActive = null;
        });
        return inflightActive;
      }
      return queryPromise;
    },
    async getById(id) {
      return unwrap(await db.from('events').select('*').eq('id', id).maybeSingle());
    },
    async update(id, patch) {
      unwrap(await db.from('events').update(patch).eq('id', id));
      invalidateActiveCache();
    },
    async startNew({ name, eventDate, venue, passLimit, admin }) {
      const res = await rpc(db, 'start_new_event', {
        p_name: name,
        p_event_date: eventDate,
        p_venue: venue,
        p_pass_limit: passLimit,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
      invalidateActiveCache();
      return res;
    },
    async setPassLimit({ eventId, limit, admin }) {
      const res = await rpc(db, 'set_pass_limit', {
        p_event_id: eventId,
        p_limit: limit,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
      invalidateActiveCache();
      return res;
    },
  };
}
