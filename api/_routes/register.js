/**
 * POST /api/register
 * Student registration. No per-IP rate limiting (R9 — college WiFi).
 * Calls the atomic register_student SQL RPC (R2).
 */
import { rpc, errBody } from '../_lib/db.js';
import { registerSchema } from '../_lib/schemas.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  // Parse body (Vercel passes body as object when Content-Type is application/json)
  const body = req.body ?? {};

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.errors[0];
    return res.status(422).json(errBody('VALIDATION_ERROR', first.message));
  }

  const { event_id, name, branch, roll_no } = parsed.data;

  try {
    const result = await rpc('register_student', {
      p_event_id: event_id,
      p_name:     name,
      p_branch:   branch,
      p_roll_no:  roll_no,
    });

    if (!result.ok) {
      // Map DB error codes to HTTP status + user-friendly messages
      const statusCode = result.code === 'ALREADY_REGISTERED' ? 409
        : result.code === 'ROLL_NOT_FOUND'      ? 404
        : result.code === 'REGISTRATION_CLOSED' ? 403
        : 400;
      return res.status(statusCode).json(result);
    }

    return res.status(200).json(result);
  } catch (err) {
    console.error('[register]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong. Please try again.'));
  }
}
