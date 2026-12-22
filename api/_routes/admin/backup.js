/**
 * GET /api/admin/backup
 * JSON export of registrations + roll master for the active (or specified) event.
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';
import { z } from 'zod';

const querySchema = z.object({
  event_id: z.coerce.number().int().positive().optional(),
});

export default requireAdmin(async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const parsed = querySchema.safeParse(req.query ?? {});
  if (!parsed.success) {
    return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
  }

  try {
    const db = getDb();
    let eventId = parsed.data.event_id;

    if (!eventId) {
      const { data: ev } = await db.from('events').select('id').eq('is_active', true).single();
      if (!ev) return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event.'));
      eventId = ev.id;
    }

    const [regRes, rollRes, evRes] = await Promise.all([
      db.from('registrations')
        .select('*')
        .eq('event_id', eventId)
        .order('created_at', { ascending: true })
        .limit(5000),
      db.from('roll_master')
        .select('roll_no, name')
        .eq('event_id', eventId)
        .order('roll_no', { ascending: true })
        .limit(5000),
      db.from('events').select('*').eq('id', eventId).single(),
    ]);

    const filename = `goonj-backup-event${eventId}-${new Date().toISOString().slice(0, 10)}.json`;
    const payload = {
      exported_at:   new Date().toISOString(),
      event:         evRes.data,
      registrations: regRes.data ?? [],
      roll_master:   rollRes.data ?? [],
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(JSON.stringify(payload, null, 2));
  } catch (err) {
    console.error('[backup]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Backup failed.'));
  }
});
