/**
 * /api/admin/event
 *
 * GET   — active event details (any admin)
 * PATCH — toggle registration open/closed (any admin)
 * POST  — start a new event (super only, R10 / A7)
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';
import { appendAudit } from '../../_lib/audit.js';
import { eventSettingsSchema } from '../../_lib/schemas.js';
import { z } from 'zod';

export default requireAdmin(async function handler(req, res) {
  const db = getDb();

  // ── GET ──────────────────────────────────────────────────
  if (req.method === 'GET') {
    const { data, error } = await db
      .from('events')
      .select('*')
      .eq('is_active', true)
      .single();

    if (error || !data) {
      return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event found.'));
    }
    return res.status(200).json({ ok: true, event: data });
  }

  // ── PATCH: toggle registration open/closed ───────────────
  if (req.method === 'PATCH') {
    const schema = z.object({
      event_id:          z.coerce.number().int().positive(),
      registration_open: z.boolean(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const { event_id, registration_open } = parsed.data;
    const { error } = await db
      .from('events')
      .update({ registration_open })
      .eq('id', event_id);

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    await appendAudit(req.admin, registration_open ? 'OPEN_REGISTRATION' : 'CLOSE_REGISTRATION',
      { event_id });
    return res.status(200).json({ ok: true, registration_open });
  }

  // ── POST: start new event (super only, A7) ───────────────
  if (req.method === 'POST') {
    if (!req.admin.is_super) {
      return res.status(403).json(errBody('FORBIDDEN', 'Super Admin access required.'));
    }

    const parsed = eventSettingsSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const { name, event_date, venue, pass_limit } = parsed.data;

    // Deactivate all existing events
    await db.from('events').update({ is_active: false }).eq('is_active', true);

    // Create new active event
    const { data, error } = await db
      .from('events')
      .insert({
        name,
        event_date,
        venue,
        pass_limit,
        registration_open: false,
        is_active: true,
      })
      .select('id')
      .single();

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    await appendAudit(req.admin, 'START_NEW_EVENT', { name, event_date, venue, pass_limit, id: data.id });
    return res.status(201).json({ ok: true, event_id: data.id });
  }

  return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
});
