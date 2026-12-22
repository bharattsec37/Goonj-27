/**
 * POST /api/recover
 * "Get my pass back". No per-IP rate limiting (R9).
 * Brute-force guard is per-roll in the DB (R6).
 */
import { rpc, errBody } from '../_lib/db.js';
import { recoverSchema } from '../_lib/schemas.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const body = req.body ?? {};
  const parsed = recoverSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.errors[0];
    return res.status(422).json(errBody('VALIDATION_ERROR', first.message));
  }

  const { roll_no, name, event_id } = parsed.data;

  try {
    const result = await rpc('recover_pass', {
      p_roll_no:  roll_no,
      p_name:     name,
      p_event_id: event_id,
    });

    const statusCode = result.ok ? 200
      : result.code === 'RECOVER_LOCKED'  ? 429
      : result.code === 'ROLL_NOT_FOUND'  ? 404
      : result.code === 'NO_MASTER_NAME'  ? 403
      : result.code === 'NOT_REGISTERED'  ? 404
      : 400;

    return res.status(statusCode).json(result);
  } catch (err) {
    console.error('[recover]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong. Please try again.'));
  }
}
