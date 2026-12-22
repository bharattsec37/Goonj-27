/**
 * GET /api/admin/dashboard
 * Returns counters for the active event dashboard.
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';

export default requireAdmin(async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  try {
    const db = getDb();

    // Active event
    const { data: event, error: evErr } = await db
      .from('events')
      .select('id, name, pass_limit, registration_open')
      .eq('is_active', true)
      .single();

    if (evErr || !event) {
      return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event found.'));
    }

    // Counts via a single aggregated query using Supabase count
    const [regRes, confRes, waitRes, attRes] = await Promise.all([
      db.from('registrations').select('*', { count: 'exact', head: true }).eq('event_id', event.id),
      db.from('registrations').select('*', { count: 'exact', head: true }).eq('event_id', event.id).eq('status', 'confirmed'),
      db.from('registrations').select('*', { count: 'exact', head: true }).eq('event_id', event.id).eq('status', 'waiting'),
      db.from('registrations').select('*', { count: 'exact', head: true }).eq('event_id', event.id).not('attended_at', 'is', null),
    ]);

    return res.status(200).json({
      ok: true,
      event: {
        id:                event.id,
        name:              event.name,
        pass_limit:        event.pass_limit,
        registration_open: event.registration_open,
      },
      counters: {
        registered: regRes.count  ?? 0,
        confirmed:  confRes.count ?? 0,
        waiting:    waitRes.count ?? 0,
        attended:   attRes.count  ?? 0,
        limit:      event.pass_limit,
      },
    });
  } catch (err) {
    console.error('[dashboard]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong.'));
  }
});
