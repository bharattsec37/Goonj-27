/**
 * /api/admin/qr
 *
 * GET    — waiting list (paginated)
 * POST   — approve one or many waiting registrations
 * PATCH  — set/increase pass limit (super only)
 * DELETE — reset a student's pass (admin)
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, rpc, errBody } from '../../_lib/db.js';
import { appendAudit } from '../../_lib/audit.js';
import { approveSchema, approveManySchema, passLimitSchema, resetPassSchema } from '../../_lib/schemas.js';
import { z } from 'zod';

const waitingQuerySchema = z.object({
  page:     z.coerce.number().int().min(1).default(1),
  limit:    z.coerce.number().int().min(1).max(200).default(50),
  event_id: z.coerce.number().int().positive().optional(),
});

export default requireAdmin(async function handler(req, res) {
  const db = getDb();

  // ── GET: waiting list ────────────────────────────────────
  if (req.method === 'GET') {
    const parsed = waitingQuerySchema.safeParse(req.query ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }
    const { page, limit, event_id: qEventId } = parsed.data;

    let eventId = qEventId;
    if (!eventId) {
      const { data: ev } = await db.from('events').select('id, pass_limit').eq('is_active', true).single();
      if (!ev) return res.status(404).json(errBody('NO_ACTIVE_EVENT', 'No active event.'));
      eventId = ev.id;
    }

    const from = (page - 1) * limit;
    const to   = from + limit - 1;

    const { data, count, error } = await db
      .from('registrations')
      .select('id, name, roll_no, branch, created_at', { count: 'exact' })
      .eq('event_id', eventId)
      .eq('status', 'waiting')
      .order('created_at', { ascending: true })
      .range(from, to);

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    return res.status(200).json({ ok: true, rows: data ?? [], total: count ?? 0, page, limit });
  }

  // ── POST: approve one or many ────────────────────────────
  if (req.method === 'POST') {
    const body = req.body ?? {};

    // Approve many
    if (Array.isArray(body.reg_ids)) {
      const parsed = approveManySchema.safeParse(body);
      if (!parsed.success) {
        return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
      }

      const results = await Promise.all(
        parsed.data.reg_ids.map(id =>
          rpc('approve_waiting', {
            p_reg_id:     id,
            p_admin_id:   req.admin.id,
            p_admin_name: req.admin.name,
          }).catch(e => ({ ok: false, code: 'RPC_ERROR', message: e.message }))
        )
      );

      const succeeded = results.filter(r => r.ok).length;
      return res.status(200).json({ ok: true, approved: succeeded, total: results.length });
    }

    // Approve one
    const parsed = approveSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const result = await rpc('approve_waiting', {
      p_reg_id:     parsed.data.reg_id,
      p_admin_id:   req.admin.id,
      p_admin_name: req.admin.name,
    });

    return res.status(result.ok ? 200 : 400).json(result);
  }

  // ── PATCH: set pass limit (super only) ──────────────────
  if (req.method === 'PATCH') {
    if (!req.admin.is_super) {
      return res.status(403).json(errBody('FORBIDDEN', 'Super Admin access required.'));
    }

    const parsed = passLimitSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const result = await rpc('set_pass_limit', {
      p_event_id:   parsed.data.event_id,
      p_limit:      parsed.data.pass_limit,
      p_admin_id:   req.admin.id,
      p_admin_name: req.admin.name,
    });

    return res.status(result.ok ? 200 : 400).json(result);
  }

  // ── DELETE: reset a student's pass ──────────────────────
  if (req.method === 'DELETE') {
    const parsed = resetPassSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const result = await rpc('reset_pass', {
      p_roll_no:    parsed.data.roll_no,
      p_event_id:   parsed.data.event_id,
      p_admin_id:   req.admin.id,
      p_admin_name: req.admin.name,
    });

    return res.status(result.ok ? 200 : 400).json(result);
  }

  return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
});
