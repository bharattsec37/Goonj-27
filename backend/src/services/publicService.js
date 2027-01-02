import { AppError, fromRpcFailure } from '../lib/errors.js';

export function createPublicService({ repositories, env, publicCache }) {
  const { events, branches, registrations, gallery } = repositories;

  async function loadConfigUncached() {
    const [schemaSettled, eventSettled, branchesSettled] = await Promise.allSettled([
      repositories.getSchemaStatus(),
      events.getActive(),
      branches.listActive(),
    ]);

    if (schemaSettled.status === 'fulfilled') {
      const schema = schemaSettled.value;
      if (!schema?.schema_ok) {
        const missing = Array.isArray(schema?.missing) ? schema.missing : [];
        throw new AppError(
          503,
          'DATABASE_SCHEMA_OUTDATED',
          `Database is behind: missing migration(s) ${missing.join(', ') || 'unknown'}.`,
          { missing },
        );
      }
    } else {
      throw schemaSettled.reason;
    }

    if (eventSettled.status === 'rejected') throw eventSettled.reason;
    if (branchesSettled.status === 'rejected') throw branchesSettled.reason;

    const event = eventSettled.value;
    const activeBranches = branchesSettled.value;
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
          throw new AppError(401, 'INVALID_CRON_SECRET', 'Invalid cron authorization header.');
        }
      }
      try {
        const schema = await repositories.getSchemaStatus();
        return {
          ok: true,
          schema_ok: Boolean(schema.schema_ok),
          missing: Array.isArray(schema.missing) ? schema.missing : [],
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
