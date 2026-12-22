/**
 * /api/admin/scan
 *
 * POST {action:'lookup', raw}        — lookup by QR token
 * POST {action:'attend', token}      — mark attended (R5)
 * POST {action:'lookup_roll', roll_no, event_id} — manual roll no lookup
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, rpc, errBody, normalizeRoll } from '../../_lib/db.js';
import { z } from 'zod';

const lookupSchema = z.object({
  action: z.literal('lookup'),
  raw:    z.string().trim().min(1), // "GOONJ:<token>" or plain token
});

const attendSchema = z.object({
  action: z.literal('attend'),
  token:  z.string().trim().min(1),
});

const lookupRollSchema = z.object({
  action:   z.literal('lookup_roll'),
  roll_no:  z.string().trim().min(1),
  event_id: z.coerce.number().int().positive(),
});

export default requireAdmin(async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const body = req.body ?? {};
  const db = getDb();

  // ── Lookup by QR token ───────────────────────────────────
  if (body.action === 'lookup') {
    const parsed = lookupSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    // Strip the "GOONJ:" prefix if present
    const raw = parsed.data.raw;
    const token = raw.startsWith('GOONJ:') ? raw.slice(6) : raw;

    const { data, error } = await db
      .from('registrations')
      .select('pass_token, name, roll_no, branch, status, attended_at, attended_by')
      .eq('pass_token', token)
      .single();

    if (error || !data) {
      return res.status(404).json(errBody('INVALID_QR', 'QR code not recognised.'));
    }

    return res.status(200).json({
      ok:    true,
      token: data.pass_token,
      ...data,
    });
  }

  // ── Mark attended ────────────────────────────────────────
  if (body.action === 'attend') {
    const parsed = attendSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const result = await rpc('mark_attended', {
      p_token:      parsed.data.token,
      p_admin_id:   req.admin.id,
      p_admin_name: req.admin.name,
    });

    const statusCode = result.ok ? 200
      : result.code === 'ALREADY_ENTERED' ? 409
      : result.code === 'NOT_CONFIRMED'   ? 403
      : result.code === 'INVALID_QR'      ? 404
      : 400;

    return res.status(statusCode).json(result);
  }

  // ── Manual lookup by roll no. ────────────────────────────
  if (body.action === 'lookup_roll') {
    const parsed = lookupRollSchema.safeParse(body);
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const roll = normalizeRoll(parsed.data.roll_no);
    const { data, error } = await db
      .from('registrations')
      .select('pass_token, name, roll_no, branch, status, attended_at, attended_by')
      .eq('event_id', parsed.data.event_id)
      .eq('roll_no', roll)
      .single();

    if (error || !data) {
      return res.status(404).json(errBody('NOT_FOUND', 'No registration found for this roll number.'));
    }

    return res.status(200).json({
      ok:    true,
      token: data.pass_token,
      ...data,
    });
  }

  return res.status(422).json(errBody('VALIDATION_ERROR', 'action must be lookup, attend, or lookup_roll.'));
});
