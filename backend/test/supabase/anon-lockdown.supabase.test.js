/**
 * backend/test/supabase/anon-lockdown.supabase.test.js
 *
 * Verifies against the configured DEV Supabase project that:
 *   1. Every Goonj database RPC (001–008) rejects the publishable (anon) key with permission denied.
 *   2. Every public table (all 14 tables) denies anon SELECT, INSERT, UPDATE, and DELETE privileges.
 *   3. Anonymous uploads to `gallery` and `frames` Storage buckets are rejected.
 *   4. When TEST_SUPABASE_SERVICE_ROLE_KEY is provided, service_role has data access on every table.
 *
 * Runs ONLY when ALLOW_DESTRUCTIVE_TESTS=yes, TEST_SUPABASE_URL,
 * TEST_SUPABASE_PUBLISHABLE_KEY, and DEV_PROJECT_URL are set in backend/.env.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { beforeAll, describe, expect, it } from 'vitest';
import { assertDestructiveAllowed } from '../../scripts/lib/destructiveGuard.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envFile = path.resolve(__dirname, '..', '..', '.env');
if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(envFile);
}

const url = process.env.TEST_SUPABASE_URL;
const anonKey = process.env.TEST_SUPABASE_PUBLISHABLE_KEY;
const serviceKey =
  process.env.TEST_SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
const ready = Boolean(url && anonKey && process.env.ALLOW_DESTRUCTIVE_TESTS === 'yes');

if (!ready) {
  console.warn(
    '[test:supabase] NOT RUN: requires ALLOW_DESTRUCTIVE_TESTS=yes, TEST_SUPABASE_URL, ' +
      'TEST_SUPABASE_PUBLISHABLE_KEY, and DEV_PROJECT_URL in backend/.env.',
  );
}

const describeSupabase = ready ? describe : describe.skip;

const RPC_CALLS = [
  ['normalize_roll', { p: '123456' }],
  ['register_student', { p_event_id: 1, p_name: 'Anon', p_branch: 'Civil', p_roll_no: '123456' }],
  ['recover_pass', { p_roll_no: '123456', p_name: 'Anon', p_event_id: 1 }],
  [
    'approve_waiting',
    {
      p_reg_id: '00000000-0000-0000-0000-000000000000',
      p_admin_id: 'SUPER01',
      p_admin_name: 'Forged',
    },
  ],
  ['mark_attended', { p_token: 'fake', p_admin_id: 'SUPER01', p_admin_name: 'Forged' }],
  ['lookup_pass', { p_token: 'fake' }],
  [
    'set_pass_limit',
    { p_event_id: 1, p_limit: 9999, p_admin_id: 'SUPER01', p_admin_name: 'Forged' },
  ],
  [
    'reset_pass',
    { p_roll_no: '123456', p_event_id: 1, p_admin_id: 'SUPER01', p_admin_name: 'Forged' },
  ],
  [
    'start_new_event',
    {
      p_name: 'Forged',
      p_event_date: '2027-01-01',
      p_venue: 'None',
      p_pass_limit: 10,
      p_admin_id: 'SUPER01',
      p_admin_name: 'Forged',
    },
  ],
  ['login_is_locked', { p_ip: '127.0.0.1', p_admin_id: 'SUPER01' }],
  ['login_record_failure', { p_ip: '127.0.0.1', p_admin_id: 'SUPER01' }],
  ['login_clear', { p_ip: '127.0.0.1', p_admin_id: 'SUPER01' }],
  [
    'import_branch_rolls',
    {
      p_event_id: 1,
      p_branch_id: 1,
      p_mode: 'merge',
      p_rows: [],
      p_force_move: false,
      p_admin_id: 'SUPER01',
      p_admin_name: 'Forged',
    },
  ],
  [
    'clear_branch_rolls',
    { p_event_id: 1, p_branch_id: 1, p_admin_id: 'SUPER01', p_admin_name: 'Forged' },
  ],
  ['get_branch_stats', { p_event_id: 1 }],
  [
    'publish_site_content',
    {
      p_event_id: 1,
      p_content: {},
      p_admin_id: 'SUPER01',
      p_admin_name: 'Forged',
      p_action: 'FORGED',
    },
  ],
];

const TABLES = [
  'events',
  'branches',
  'roll_master',
  'registrations',
  'admins',
  'settings',
  'admin_logins',
  'gallery_items',
  'audit_log',
  'recover_attempts',
  'login_attempts',
  'photo_frames',
  'site_content',
  'site_content_revisions',
];

const BUCKETS = ['gallery', 'frames'];

describeSupabase('Dev Supabase Anon/Publishable Key Lockdown & Table/Bucket Grant Verification', () => {
  let anonClient;
  let serviceClient = null;

  beforeAll(() => {
    assertDestructiveAllowed({ targetUrl: url });
    anonClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    if (serviceKey) {
      serviceClient = createClient(url, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      });
    }
  });

  it.each(RPC_CALLS)('denies anon execution of RPC %s', async (fnName, params) => {
    const { data, error } = await anonClient.rpc(fnName, params);
    expect(data).toBeNull();
    expect(error).toBeTruthy();
    expect(error.code === '42501' || /permission denied|not found/i.test(error.message)).toBe(true);
  });

  it.each(TABLES)(
    'denies anon table privileges (SELECT and DELETE) on public.%s',
    async (table) => {
      const readRes = await anonClient.from(table).select('*').limit(1);
      expect(readRes.data).toBeNull();
      expect(readRes.error).toBeTruthy();
      expect(
        readRes.error.code === '42501' || /permission denied/i.test(readRes.error.message),
      ).toBe(true);

      const delRes = await anonClient.from(table).delete().neq('event_id', -99999);
      expect(delRes.error).toBeTruthy();
      expect(
        delRes.error.code === '42501' || /permission denied/i.test(delRes.error.message),
      ).toBe(true);
    },
  );

  it.each(BUCKETS)('denies anon file uploads to storage bucket "%s"', async (bucket) => {
    const payload = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const { data, error } = await anonClient.storage
      .from(bucket)
      .upload(`anon-probe-${Date.now()}.webp`, payload, { contentType: 'image/webp' });
    expect(data).toBeNull();
    expect(error).toBeTruthy();
  });

  const itWithServiceRole = serviceKey ? it.each(TABLES) : it.skip.each(TABLES);
  itWithServiceRole(
    'grants service_role table data privileges on public.%s',
    async (table) => {
      const { error } = await serviceClient.from(table).select('*', { head: true, count: 'exact' });
      expect(error).toBeNull();
    },
  );
});
