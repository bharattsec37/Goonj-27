import { createClient } from '@supabase/supabase-js';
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
import { fetchAll, unwrap } from './support.js';

function isMissingSchemaObject(error) {
  if (!error) return false;
  return (
    error.code === '42P01' ||
    error.code === '42703' ||
    error.code === 'PGRST204' ||
    error.code === 'PGRST205' ||
    /does not exist|schema cache/i.test(error.message ?? '')
  );
}

/** The service-role client. Server only; this is the one place a Supabase client is built. */
export function createDb(env) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** The only layer that talks to Supabase. Services depend on this shape, nothing else. */
export function createRepositories(db, env) {
  const branchesRepo = createBranchesRepository(db);

  return {
    events: createEventsRepository(db),
    branches: branchesRepo,
    registrations: createRegistrationsRepository(db),
    rollMaster: createRollMasterRepository(db),
    admins: createAdminsRepository(db),
    settings: createSettingsRepository(db),
    audit: createAuditRepository(db),
    loginAttempts: createLoginAttemptsRepository(db),
    gallery: createGalleryRepository(db, env),
    photoFrames: createPhotoFramesRepository(db, env),
    siteContent: createSiteContentRepository(db),

    async getSetupSignals(eventId) {
      const allBranches = await branchesRepo.listAll();
      const activeBranches = allBranches.filter((b) => b.active);

      // 1. Roll counts per branch (falls back gracefully if migration 005 is not yet applied)
      let totalRolls = 0;
      const byBranch = new Map(activeBranches.map((b) => [b.id, 0]));
      let unassignedRolls = 0;

      const probe = await db
        .from('roll_master')
        .select('branch_id')
        .eq('event_id', eventId)
        .limit(1);

      if (probe.error && isMissingSchemaObject(probe.error)) {
        const { count, error } = await db
          .from('roll_master')
          .select('*', { count: 'exact', head: true })
          .eq('event_id', eventId);
        if (!error) {
          totalRolls = count ?? 0;
          unassignedRolls = totalRolls;
        }
      } else {
        const rows = await fetchAll(() =>
          db
            .from('roll_master')
            .select('branch_id')
            .eq('event_id', eventId)
            .order('roll_no', { ascending: true }),
        );
        totalRolls = rows.length;
        for (const row of rows) {
          if (row.branch_id != null && byBranch.has(row.branch_id)) {
            byBranch.set(row.branch_id, (byBranch.get(row.branch_id) ?? 0) + 1);
          } else {
            unassignedRolls += 1;
          }
        }
      }

      // 2. Homepage published check (falls back to false before migration 008)
      let homepagePublished = false;
      const siteRes = await db
        .from('site_content')
        .select('version')
        .eq('event_id', eventId)
        .maybeSingle();
      if (!siteRes.error && siteRes.data) {
        homepagePublished = true;
      }

      // 3. Active photo frames count (falls back to 0 before migration 006)
      let activeFrames = 0;
      const framesRes = await db
        .from('photo_frames')
        .select('*', { count: 'exact', head: true })
        .eq('active', true);
      if (!framesRes.error) {
        activeFrames = framesRes.count ?? 0;
      }

      return {
        activeBranches: activeBranches.map((b) => ({
          id: b.id,
          name: b.name,
          roll_count: byBranch.get(b.id) ?? 0,
        })),
        totalRolls,
        unassignedRolls,
        homepagePublished,
        activeFrames,
      };
    },

    async ping() {
      unwrap(await db.from('events').select('id').limit(1));
    },
  };
}
