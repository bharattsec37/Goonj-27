/**
 * api/_lib/db.js
 * Server-only Supabase client using the service-role key.
 * Never import this file from any browser/frontend code.
 *
 * On localhost (never on Vercel), if SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY
 * are not configured yet, transparently falls back to the local dev DB so the
 * entire app works out of the box.
 */
import { createClient } from '@supabase/supabase-js';
import { getLocalDb } from './local-db.js';

let _client = null;

/** True only during local development when Supabase env vars are not set. */
export function isLocalMockMode() {
  return !process.env.VERCEL && (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY);
}

/** Returns a singleton supabase admin client (or local mock DB in local dev). */
export function getDb() {
  if (isLocalMockMode()) {
    return getLocalDb();
  }

  if (_client) return _client;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY env vars');
  }

  _client = createClient(url, key, {
    auth: {
      // Service role — no session management needed
      persistSession:     false,
      autoRefreshToken:   false,
      detectSessionInUrl: false,
    },
  });

  return _client;
}

/**
 * Normalize a roll number: trim, remove all inner whitespace, uppercase.
 * Must match the normalize_roll() SQL function exactly (R1).
 * @param {string} raw
 * @returns {string}
 */
export function normalizeRoll(raw) {
  return raw.trim().replace(/\s+/g, '').toUpperCase();
}

/**
 * Call a Postgres RPC function and throw a structured error on failure.
 * @param {string} fnName
 * @param {object} params
 * @returns {Promise<object>} the data payload
 */
export async function rpc(fnName, params = {}) {
  const db = getDb();
  const { data, error } = await db.rpc(fnName, params);
  if (error) {
    const e = new Error(error.message || 'Database error');
    e.dbError = error;
    throw e;
  }
  return data;
}

/**
 * Standard error response body.
 * @param {string} code   Machine-readable code (ROLL_NOT_FOUND, etc.)
 * @param {string} message Human-readable message safe to show in the UI
 * @returns {{ ok: false, code: string, message: string }}
 */
export function errBody(code, message) {
  return { ok: false, code, message };
}
