/**
 * GET /api/admin/students
 * Paginated list of registered or attended students for the active event.
 *
 * Query params:
 *   type=registered|attended  (default: registered)
 *   page=1
 *   limit=50
 *   q=search term (name or roll_no)
 *   event_id (optional, defaults to active event)
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';
import { paginationSchema } from '../../_lib/schemas.js';
import { z } from 'zod';

const querySchema = paginationSchema.extend({
  type:     z.enum(['registered', 'attended']).default('registered'),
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

  const { type, page, limit, q, event_id: qEventId } = parsed.data;

  try {
    const db = getDb();

    // Resolve event_id
    let eventId = qEventId;
    if (!eventId) {
      const { data: ev } = await db
        .from('events')
        .select('id')
        .eq('is_active', true)
        .single();
      if (!ev) return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event.'));
      eventId = ev.id;
    }

    const from = (page - 1) * limit;
    const to   = from + limit - 1;

    let query = db
      .from('registrations')
      .select('id, name, roll_no, branch, status, created_at, attended_at, attended_by', { count: 'exact' })
      .eq('event_id', eventId)
      .order('created_at', { ascending: true })
      .range(from, to);

    if (type === 'attended') {
      query = query.not('attended_at', 'is', null);
    }

    if (q) {
      query = query.or(`name.ilike.%${q}%,roll_no.ilike.%${q}%`);
    }

    const { data, count, error } = await query;
    if (error) throw error;

    return res.status(200).json({
      ok:    true,
      rows:  data ?? [],
      total: count ?? 0,
      page,
      limit,
    });
  } catch (err) {
    console.error('[students]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong.'));
  }
});
