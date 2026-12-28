import { createClient } from '@supabase/supabase-js';
import { createAdminsRepository } from './admins.js';
import { createAuditRepository } from './audit.js';
import { createBranchesRepository } from './branches.js';
import { createEventsRepository } from './events.js';
import { createGalleryRepository } from './gallery.js';
import { createLoginAttemptsRepository } from './loginAttempts.js';
import { createRegistrationsRepository } from './registrations.js';
import { createRollMasterRepository } from './rollMaster.js';
import { createSettingsRepository } from './settings.js';
import { unwrap } from './support.js';

/** The service-role client. Server only; this is the one place a Supabase client is built. */
export function createDb(env) {
  return createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/** The only layer that talks to Supabase. Services depend on this shape, nothing else. */
export function createRepositories(db, env) {
  return {
    events: createEventsRepository(db),
    branches: createBranchesRepository(db),
    registrations: createRegistrationsRepository(db),
    rollMaster: createRollMasterRepository(db),
    admins: createAdminsRepository(db),
    settings: createSettingsRepository(db),
    audit: createAuditRepository(db),
    loginAttempts: createLoginAttemptsRepository(db),
    gallery: createGalleryRepository(db, env),
    async ping() {
      unwrap(await db.from('events').select('id').limit(1));
    },
  };
}
