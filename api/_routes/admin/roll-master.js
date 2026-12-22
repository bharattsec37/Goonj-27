/**
 * /api/admin/roll-master
 *
 * GET    — search roll master rows (paginated)
 * POST   — add one row OR bulk upload array of rows
 * DELETE — delete one row (body: {roll_no, event_id})
 *          delete ALL rows (body: {all: true, event_id, confirm: "DELETE ALL"})
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, normalizeRoll, errBody } from '../../_lib/db.js';
import { appendAudit } from '../../_lib/audit.js';
import { rollMasterRowSchema, rollMasterBulkSchema, paginationSchema } from '../../_lib/schemas.js';
import { z } from 'zod';

const getSchema = paginationSchema.extend({
  event_id: z.coerce.number().int().positive().optional(),
});

export default requireAdmin(async function handler(req, res) {
  const db = getDb();

  // Resolve event_id helper
  async function resolveEvent(eid) {
    if (eid) return eid;
    const { data } = await db.from('events').select('id').eq('is_active', true).single();
    return data?.id ?? null;
  }

  // ── GET ──────────────────────────────────────────────────
  if (req.method === 'GET') {
    const parsed = getSchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }
    const { page, limit, q, event_id: qEid } = parsed.data;
    const eventId = await resolveEvent(qEid);
    if (!eventId) return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event.'));

    const from = (page - 1) * limit;
    const to   = from + limit - 1;

    let query = db
      .from('roll_master')
      .select('roll_no, name', { count: 'exact' })
      .eq('event_id', eventId)
      .order('roll_no', { ascending: true })
      .range(from, to);

    if (q) query = query.ilike('roll_no', `%${q.toUpperCase()}%`);

    const { data, count, error } = await query;
    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    return res.status(200).json({ ok: true, rows: data ?? [], total: count ?? 0, page, limit });
  }

  // ── POST: add one or bulk ────────────────────────────────
  if (req.method === 'POST') {
    const body = req.body ?? {};

    // Bulk
    if (Array.isArray(body.rows)) {
      const parsed = rollMasterBulkSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
      }
      const { rows, event_id } = parsed.data;

      // Fetch existing rolls for dedup check
      const { data: existing } = await db
        .from('roll_master')
        .select('roll_no')
        .eq('event_id', event_id);
      const existingSet = new Set((existing ?? []).map(r => r.roll_no));

      const toInsert = [];
      let duplicates = 0;

      for (const row of rows) {
        if (existingSet.has(row.roll_no)) { duplicates++; continue; }
        toInsert.push({ event_id, roll_no: row.roll_no, name: row.name ?? null });
        existingSet.add(row.roll_no); // prevent dups within the batch itself
      }

      if (toInsert.length > 0) {
        const { error } = await db.from('roll_master').insert(toInsert);
        if (error) return res.status(500).json(errBody('DB_ERROR', error.message));
      }

      await appendAudit(req.admin, 'BULK_ADD_ROLL_MASTER',
        { added: toInsert.length, duplicates, event_id });

      return res.status(200).json({ ok: true, added: toInsert.length, duplicates });
    }

    // Single row
    const singleSchema = rollMasterRowSchema.extend({
      event_id: z.coerce.number().int().positive(),
    });
    const parsed = singleSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const { roll_no, name, event_id } = parsed.data;
    const { error } = await db.from('roll_master').insert({ event_id, roll_no, name: name ?? null });

    if (error) {
      if (error.code === '23505') {
        return res.status(409).json(errBody('DUPLICATE', `Roll no. ${roll_no} already exists.`));
      }
      return res.status(500).json(errBody('DB_ERROR', error.message));
    }

    await appendAudit(req.admin, 'ADD_ROLL_MASTER', { roll_no, event_id });
    return res.status(201).json({ ok: true });
  }

  // ── DELETE ───────────────────────────────────────────────
  if (req.method === 'DELETE') {
    const body = req.body ?? {};

    // Delete ALL (super only)
    if (body.all === true) {
      if (!req.admin.is_super) {
        return res.status(403).json(errBody('FORBIDDEN', 'Super Admin access required.'));
      }
      if (body.confirm !== 'DELETE ALL') {
        return res.status(422).json(errBody('CONFIRM_REQUIRED', 'Type "DELETE ALL" to confirm.'));
      }
      const eventId = await resolveEvent(body.event_id);
      if (!eventId) return res.status(422).json(errBody('VALIDATION_ERROR', 'event_id required.'));

      const { count } = await db
        .from('roll_master')
        .delete({ count: 'exact' })
        .eq('event_id', eventId);

      await appendAudit(req.admin, 'DELETE_ALL_ROLL_MASTER', { event_id: eventId, deleted: count });
      return res.status(200).json({ ok: true, deleted: count });
    }

    // Delete one
    const schema = z.object({
      roll_no:  z.string().min(1),
      event_id: z.coerce.number().int().positive(),
    });
    const parsed = schema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const roll = normalizeRoll(parsed.data.roll_no);
    const { error } = await db
      .from('roll_master')
      .delete()
      .eq('event_id', parsed.data.event_id)
      .eq('roll_no', roll);

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    await appendAudit(req.admin, 'DELETE_ROLL_MASTER', { roll_no: roll, event_id: parsed.data.event_id });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
});
