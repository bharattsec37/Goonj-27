/**
 * GET /api/public/config
 * Returns the active event summary and branches list for the Audience tab.
 * No secrets. CDN-safe (60 s public cache).
 */
import { getDb, errBody } from '../../_lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  try {
    const db = getDb();

    const [evtResult, branchResult] = await Promise.all([
      db
        .from('events')
        .select('id, name, event_date, venue, pass_limit, registration_open')
        .eq('is_active', true)
        .single(),
      db
        .from('branches')
        .select('id, name')
        .order('sort', { ascending: true }),
    ]);

    if (evtResult.error || !evtResult.data) {
      return res.status(503).json(errBody('NO_ACTIVE_EVENT', 'No active event found.'));
    }

    res.setHeader('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
    return res.status(200).json({
      ok:       true,
      event:    evtResult.data,
      branches: branchResult.data ?? [],
    });
  } catch (err) {
    console.error('[config]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong.'));
  }
}
