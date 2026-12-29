import { AppError, fromRpcFailure, unauthorized } from '../lib/errors.js';

export function createPublicService({ repositories, env, publicCache }) {
  const { events, branches, registrations, gallery } = repositories;

  async function loadConfigUncached() {
    const [event, activeBranches] = await Promise.all([
      events.getActive(),
      branches.listActive(),
    ]);
    if (!event) {
      throw new AppError(503, 'NO_ACTIVE_EVENT', 'No active event found.');
    }
    return {
      ok: true,
      event: {
        id: event.id,
        name: event.name,
        event_date: event.event_date,
        venue: event.venue,
        pass_limit: event.pass_limit,
        registration_open: event.registration_open,
      },
      branches: activeBranches,
    };
  }

  async function loadGalleryUncached() {
    const [items, event] = await Promise.all([gallery.listPublic(), events.getActive()]);
    return {
      ok: true,
      items,
      drive: {
        upload_drive_url: event?.upload_drive_url ?? null,
        main_drive_url: event?.main_drive_url ?? null,
      },
    };
  }

  return {
    async health(authHeader) {
      if (authHeader !== undefined) {
        const expected = `Bearer ${env.CRON_SECRET}`;
        if (authHeader !== expected) {
          throw unauthorized('Invalid cron authorization header.');
        }
      }
      try {
        const schema = await repositories.getSchemaStatus();
        return {
          ok: true,
          schema_ok: Boolean(schema.schema_ok),
          ts: new Date().toISOString(),
        };
      } catch {
        throw new AppError(503, 'DB_ERROR', 'Database is temporarily unavailable.');
      }
    },

    async getConfig() {
      if (publicCache) {
        return publicCache.getOrLoad('public:config', 30_000, loadConfigUncached);
      }
      return loadConfigUncached();
    },

    async register({ event_id: eventId, name, branch, roll_no: rollNo }) {
      const result = await registrations.register({ eventId, name, branch, rollNo });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async recover({ event_id: eventId, name, roll_no: rollNo }) {
      const result = await registrations.recover({ eventId, name, rollNo });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async pollStatus({ token }) {
      const result = await registrations.lookupPass(token);
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async listGallery() {
      if (publicCache) {
        return publicCache.getOrLoad('public:gallery', 30_000, loadGalleryUncached);
      }
      return loadGalleryUncached();
    },
  };
}
