/**
 * /api/admin/gallery
 *
 * GET    — list all gallery items
 * POST   — add Drive link OR request a signed upload URL for a photo
 * DELETE — delete a gallery item (and its storage objects if photo)
 */
import { requireAdmin } from '../../_lib/auth.js';
import { getDb, errBody } from '../../_lib/db.js';
import { appendAudit } from '../../_lib/audit.js';
import { galleryLinkSchema } from '../../_lib/schemas.js';
import { z } from 'zod';

const uploadRequestSchema = z.object({
  kind:          z.literal('photo'),
  thumb_name:    z.string().min(1).max(200), // filename client will upload
  full_name:     z.string().min(1).max(200),
  title:         z.string().trim().min(1).max(200),
  sort:          z.coerce.number().int().default(0),
});

const deleteLinkSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export default requireAdmin(async function handler(req, res) {
  const db = getDb();
  const BUCKET = 'gallery';

  // ── GET ──────────────────────────────────────────────────
  if (req.method === 'GET') {
    const { data, error } = await db
      .from('gallery_items')
      .select('*')
      .order('sort', { ascending: true });

    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));
    return res.status(200).json({ ok: true, items: data ?? [] });
  }

  // ── POST ─────────────────────────────────────────────────
  if (req.method === 'POST') {
    const body = req.body ?? {};

    // Drive link
    if (body.kind === 'link') {
      const parsed = galleryLinkSchema.extend({ sort: z.coerce.number().int().default(0) }).safeParse(body);
      if (!parsed.success) {
        return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
      }

      const { title, url, sort } = parsed.data;
      const { data, error } = await db
        .from('gallery_items')
        .insert({ kind: 'link', title, url, sort })
        .select('id')
        .single();

      if (error) return res.status(500).json(errBody('DB_ERROR', error.message));
      await appendAudit(req.admin, 'ADD_GALLERY_LINK', { title, url });
      return res.status(201).json({ ok: true, id: data.id });
    }

    // Photo: return signed upload URLs for thumb + full
    if (body.kind === 'photo') {
      const parsed = uploadRequestSchema.safeParse(body);
      if (!parsed.success) {
        return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
      }

      const { thumb_name, full_name, title, sort } = parsed.data;
      const ts = Date.now();
      const thumbPath = `photos/thumb_${ts}_${thumb_name}`;
      const fullPath  = `photos/full_${ts}_${full_name}`;

      // Create signed upload URLs (60 s expiry)
      const [thumbUrl, fullUrl] = await Promise.all([
        db.storage.from(BUCKET).createSignedUploadUrl(thumbPath),
        db.storage.from(BUCKET).createSignedUploadUrl(fullPath),
      ]);

      if (thumbUrl.error || fullUrl.error) {
        return res.status(500).json(errBody('STORAGE_ERROR', 'Could not create upload URLs.'));
      }

      // Insert the gallery_item row now (thumb_path/full_path stored; public URL set after upload)
      const pubBase = process.env.SUPABASE_URL
        ? `${process.env.SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`
        : '/local-uploads/';
      const { data: row, error: insErr } = await db
        .from('gallery_items')
        .insert({
          kind:       'photo',
          title,
          thumb_path: pubBase + thumbPath,
          full_path:  pubBase + fullPath,
          sort,
        })
        .select('id')
        .single();

      if (insErr) return res.status(500).json(errBody('DB_ERROR', insErr.message));

      await appendAudit(req.admin, 'ADD_GALLERY_PHOTO', { id: row.id, title });

      return res.status(201).json({
        ok: true,
        id: row.id,
        thumb_upload_url: thumbUrl.data.signedUrl,
        full_upload_url:  fullUrl.data.signedUrl,
        thumb_path:       thumbPath,
        full_path:        fullPath,
      });
    }

    return res.status(422).json(errBody('VALIDATION_ERROR', 'kind must be "photo" or "link".'));
  }

  // ── DELETE ───────────────────────────────────────────────
  if (req.method === 'DELETE') {
    const parsed = deleteLinkSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(422).json(errBody('VALIDATION_ERROR', parsed.error.errors[0].message));
    }

    const { id } = parsed.data;
    const { data: item } = await db.from('gallery_items').select('*').eq('id', id).single();
    if (!item) return res.status(404).json(errBody('NOT_FOUND', 'Gallery item not found.'));

    // Remove storage objects if photo
    if (item.kind === 'photo') {
      const pubBase = process.env.SUPABASE_URL
        ? `${process.env.SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`
        : '/local-uploads/';
      const toRemove = [];
      if (item.thumb_path?.startsWith(pubBase)) toRemove.push(item.thumb_path.slice(pubBase.length));
      if (item.full_path?.startsWith(pubBase))  toRemove.push(item.full_path.slice(pubBase.length));
      if (toRemove.length) {
        await db.storage.from(BUCKET).remove(toRemove);
      }
    }

    const { error } = await db.from('gallery_items').delete().eq('id', id);
    if (error) return res.status(500).json(errBody('DB_ERROR', error.message));

    await appendAudit(req.admin, 'DELETE_GALLERY_ITEM', { id, kind: item.kind, title: item.title });
    return res.status(200).json({ ok: true });
  }

  return res.status(405).json(errBody('METHOD_NOT_ALLOWED', 'Method not allowed.'));
});
