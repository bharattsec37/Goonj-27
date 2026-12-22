/**
 * GET /api/health
 * Liveness + Supabase ping.
 * Called by the daily Vercel cron to keep the free Supabase project awake.
 * Also accepts the CRON_SECRET header so the cron endpoint can be verified.
 */
import { getDb } from '../_lib/db.js';

export default async function handler(req, res) {
  // Allow GET only (cron fires GET; also useful for manual checks)
  if (req.method !== 'GET') {
    return res.status(405).json({ ok: false, code: 'METHOD_NOT_ALLOWED' });
  }

  try {
    const db = getDb();
    // Cheap single-row query — just confirms the DB connection is alive
    const { error } = await db.from('events').select('id').limit(1);
    if (error) throw error;

    return res.status(200).json({ ok: true, ts: new Date().toISOString() });
  } catch (err) {
    console.error('[health]', err.message);
    return res.status(503).json({ ok: false, code: 'DB_ERROR', message: err.message });
  }
}
