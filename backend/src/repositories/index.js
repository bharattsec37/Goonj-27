import { createClient } from '@supabase/supabase-js';
import { createInstrumentedFetch } from '../lib/requestMetrics.js';
import { createAdminsRepository } from './admins.js';
import { createAuditRepository } from './audit.js';
import { createBranchesRepository } from './branches.js';
import { createEventsRepository } from './events.js';
import { createGalleryRepository } from './gallery.js';
import { createLoginAttemptsRepository } from './loginAttempts.js';
import { createPhotoFramesRepository } from './photoFrames.js';
import { createRegistrationsRepository } from './registrations.js';
import { createRollMasterRepository } from './rollMaster.js';
import { createSettingsRepository } from './settings.js';
import { createSiteContentRepository } from './siteContent.js';
import { unwrap } from './support.js';

export const EXPECTED_MIGRATIONS = Object.freeze([
  { id: '001', file: '001_init.sql' },
  { id: '002', file: '002_security_and_storage.sql' },
  { id: '003', file: '003_hardening_and_features.sql' },
  { id: '004', file: '004_table_grants.sql' },
  { id: '005', file: '005_branch_student_data.sql' },
  { id: '006', file: '006_photo_frames.sql' },
  { id: '007', file: '007_event_photo_drive.sql' },
  { id: '008', file: '008_site_content.sql' },
  { id: '009', file: '009_schema_status_and_import_sessions.sql' },
]);

function isMissingObjectError(error) {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === '42703' ||
    error.code === '42883' ||
    error.code === 'PGRST202' ||
    error.code === 'PGRST204' ||
    error.code === 'PGRST205' ||
    /does not exist|could not find/i.test(error.message ?? '')
  );
}

/** The service-role client. Server only; this is the one place a Supabase client is built. */
export function createDb(env) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: createInstrumentedFetch() },
  });
}

/** The only layer that talks to Supabase. Services depend on this shape, nothing else. */
export function createRepositories(db, env) {
  const eventsRepo = createEventsRepository(db);
  const branchesRepo = createBranchesRepository(db);
  const registrationsRepo = createRegistrationsRepository(db);
  const rollMasterRepo = createRollMasterRepository(db);

  async function fallbackSchemaProbe() {
    const [r001, r003, r005, r006, r007, r008, r009] = await Promise.all([
      db.from('events').select('id').limit(1),
      db.from('login_attempts').select('ip').limit(1),
      db.from('roll_master').select('branch_id').limit(1),
      db.from('photo_frames').select('id').limit(1),
      db.from('events').select('upload_drive_url').limit(1),
      db.from('site_content').select('event_id').limit(1),
      db.from('import_sessions').select('import_id').limit(1),
    ]);

    const statusById = {
      '001': !r001.error,
      '002': !r001.error,
      '003': !r003.error,
      '004': !r001.error,
      '005': !r005.error,
      '006': !r006.error,
      '007': !r007.error,
      '008': !r008.error,
      '009': false,
    };

    const migrations = EXPECTED_MIGRATIONS.map((m) => {
      const ok = Boolean(statusById[m.id]);
      return {
        ...m,
        ok,
        missing: ok
          ? []
          : m.id === '009' && !r009.error
            ? ['fn:public.schema_status()']
            : [`migration:${m.file}`],
      };
    });
    const missing = migrations.filter((m) => !m.ok).map((m) => m.id);
    return {
      ok: true,
      schema_ok: missing.length === 0,
      missing,
      migrations,
    };
  }

  async function getSchemaStatus() {
    const { data, error } = await db.rpc('schema_status');
    if (!error && data && typeof data.schema_ok === 'boolean') {
      return data;
    }
    if (error && isMissingObjectError(error)) {
      return fallbackSchemaProbe();
    }
    if (error) {
      throw new Error(error.message);
    }
    return fallbackSchemaProbe();
  }

  return {
    events: eventsRepo,
    branches: branchesRepo,
    registrations: registrationsRepo,
    rollMaster: rollMasterRepo,
    admins: createAdminsRepository(db),
    settings: createSettingsRepository(db),
    audit: createAuditRepository(db),
    loginAttempts: createLoginAttemptsRepository(db),
    gallery: createGalleryRepository(db, env),
    photoFrames: createPhotoFramesRepository(db, env),
    siteContent: createSiteContentRepository(db),

    getSchemaStatus,

    async getProdReadinessAudit() {
      return unwrap(await db.rpc('prod_readiness_audit'));
    },

    async getAdminDashboard() {
      const { data, error } = await db.rpc('get_admin_dashboard');
      if (!error && data) {
        return data;
      }
      if (error && !isMissingObjectError(error)) {
        unwrap({ data, error });
      }

      // Parallel pre-009 fallback (<= 2 sequential round-trips, zero full-table row downloads)
      const [event, allBranches, framesRes, schema] = await Promise.all([
        eventsRepo.getActive(),
        branchesRepo.listAll(),
        db.from('photo_frames').select('*', { count: 'exact', head: true }).eq('active', true),
        fallbackSchemaProbe(),
      ]);

      if (!event) {
        return { ok: false, code: 'NO_ACTIVE_EVENT', message: 'No active event found.' };
      }

      const [statsRes, siteRes] = await Promise.all([
        db.rpc('get_branch_stats', { p_event_id: event.id }),
        db.from('site_content').select('version').eq('event_id', event.id).maybeSingle(),
      ]);

      const statsData = !statsRes.error && statsRes.data?.ok ? statsRes.data : null;
      const statsMap = new Map(
        (statsData?.branches ?? []).map((b) => [b.branch_id, b.in_master ?? 0]),
      );
      const activeBranches = allBranches
        .filter((b) => b.active)
        .map((b) => ({
          id: b.id,
          name: b.name,
          roll_count: statsMap.get(b.id) ?? 0,
        }));

      const counters = statsData?.totals
        ? {
            registered: statsData.totals.registered,
            confirmed: statsData.totals.confirmed,
            waiting: statsData.totals.waiting,
            attended: statsData.totals.attended,
            limit: event.pass_limit,
          }
        : {
            ...(await registrationsRepo.counts(event.id)),
            limit: event.pass_limit,
          };

      const totalRolls = statsData?.totals?.in_master ?? 0;
      const activeAssigned = activeBranches.reduce((sum, b) => sum + b.roll_count, 0);

      return {
        ok: true,
        event: {
          id: event.id,
          name: event.name,
          event_date: event.event_date,
          venue: event.venue,
          pass_limit: event.pass_limit,
          registration_open: event.registration_open,
          upload_drive_url: event.upload_drive_url ?? null,
          main_drive_url: event.main_drive_url ?? null,
        },
        counters,
        signals: {
          activeBranches,
          totalRolls,
          unassignedRolls: Math.max(0, totalRolls - activeAssigned),
          homepagePublished: Boolean(!siteRes.error && siteRes.data),
          activeFrames: !framesRes.error ? (framesRes.count ?? 0) : 0,
        },
        schema,
      };
    },

    async ping() {
      unwrap(await db.from('events').select('id').limit(1));
    },
  };
}
