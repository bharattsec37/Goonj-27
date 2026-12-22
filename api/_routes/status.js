/**
 * POST /api/status
 * Waiting-screen polling: returns current status for a pass token.
 * No per-IP rate limit (R9). Called every ~45 s with jitter from the client.
 */
import { rpc, errBody } from '../_lib/db.js';
import { statusSchema } from '../_lib/schemas.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  const body = req.body ?? {};
  const parsed = statusSchema.safeParse(body);
  if (!parsed.success) {
    return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
  }

  const { token } = parsed.data;

  try {
    const result = await rpc('lookup_pass', { p_token: token });

    if (!result.ok) {
      return res.status(404).json(result);
    }

    // No caching — status can change any time
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(result);
  } catch (err) {
    console.error('[status]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong.'));
  }
}
