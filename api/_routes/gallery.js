/**
 * GET /api/gallery
 * Returns ordered gallery items (photos + Drive links) for the student Gallery tab.
 * Public. CDN-safe (120 s).
 */
import { getDb, errBody } from '../_lib/db.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
  }

  try {
    const db = getDb();
    const { data, error } = await db
      .from('gallery_items')
      .select('id, kind, title, thumb_path, full_path, url, sort')
      .order('sort', { ascending: true });

    if (error) throw error;

    res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=300');
    return res.status(200).json({ ok: true, items: data ?? [] });
  } catch (err) {
    console.error('[gallery]', err.message);
    return res.status(500).json(errBody('SERVER_ERROR', 'Something went wrong.'));
  }
}
