import { conflict, forbidden, notFound } from '../lib/errors.js';

export const MAX_PHOTO_FRAMES = 12;

export function createFrameService({ repositories, publicCache }) {
  const { photoFrames, audit } = repositories;

  function toPublicDto(row) {
    return {
      id: row.id,
      name: row.name,
      version: row.version,
      sort: row.sort,
      thumb_url: photoFrames.publicUrl(row.thumb_path, row.version),
      frame_url: photoFrames.publicUrl(row.frame_path, row.version),
    };
  }

  function toAdminDto(row) {
    return {
      ...toPublicDto(row),
      active: row.active,
      updated_by: row.updated_by,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  function assertSuper(admin) {
    if (!admin?.is_super) {
      throw forbidden('Only Super Admin can manage photo frames.');
    }
  }

  return {
    async listPublic() {
      const load = async () => {
        const rows = await photoFrames.listActive();
        return {
          ok: true,
          frames: rows.map(toPublicDto),
        };
      };
      if (publicCache) {
        return publicCache.getOrLoad('public:frames', 60_000, load);
      }
      return load();
    },

    async getAsset(id, kind = 'full') {
      const row = await photoFrames.getById(id);
      if (!row || !row.active) throw notFound('NOT_FOUND', 'Frame not found.');
      const objectPath = kind === 'thumb' ? row.thumb_path : row.frame_path;
      const file = await photoFrames.downloadObject(objectPath);
      if (!file) throw notFound('NOT_FOUND', 'Frame asset not found.');
      return file;
    },

    async listAdmin() {
      const rows = await photoFrames.listAll();
      return {
        ok: true,
        max_frames: MAX_PHOTO_FRAMES,
        frames: rows.map(toAdminDto),
      };
    },

    async create(admin, { name, mime_type: mimeType = 'image/webp' }) {
      assertSuper(admin);
      const count = await photoFrames.countAll();
      if (count >= MAX_PHOTO_FRAMES) {
        throw conflict(
          'MAX_FRAMES_REACHED',
          `Maximum of ${MAX_PHOTO_FRAMES} photo frames reached. Remove an existing frame first.`,
        );
      }

      const ext = mimeType === 'image/png' ? 'png' : 'webp';
      const ts = Date.now();
      const framePath = `overlays/frame_${ts}_v1.${ext}`;
      const thumbPath = `overlays/thumb_${ts}_v1.webp`;

      const [frameUpload, thumbUpload, existing] = await Promise.all([
        photoFrames.createSignedUpload(framePath),
        photoFrames.createSignedUpload(thumbPath),
        photoFrames.listAll(),
      ]);

      const nextSort = (existing.reduce((m, r) => Math.max(m, r.sort ?? 0), 0) || 0) + 1;
      const created = await photoFrames.insert({
        name: name.trim(),
        frame_path: framePath,
        thumb_path: thumbPath,
        version: 1,
        sort: nextSort,
        active: true,
        updated_by: admin.name,
      });

      await audit.append(admin, 'ADD_PHOTO_FRAME', {
        id: created.id,
        name: created.name,
        version: 1,
      });

      publicCache?.clear();
      return {
        ok: true,
        frame: toAdminDto(created),
        frame_upload_url: frameUpload.signedUrl,
        thumb_upload_url: thumbUpload.signedUrl,
      };
    },

    async replace(admin, id, { name, mime_type: mimeType = 'image/webp' }) {
      assertSuper(admin);
      const existing = await photoFrames.getById(id);
      if (!existing) throw notFound('NOT_FOUND', 'Photo frame not found.');

      const nextVersion = (existing.version ?? 1) + 1;
      const ext = mimeType === 'image/png' ? 'png' : 'webp';
      const ts = Date.now();
      const framePath = `overlays/frame_${existing.id}_${ts}_v${nextVersion}.${ext}`;
      const thumbPath = `overlays/thumb_${existing.id}_${ts}_v${nextVersion}.webp`;

      const [frameUpload, thumbUpload] = await Promise.all([
        photoFrames.createSignedUpload(framePath),
        photoFrames.createSignedUpload(thumbPath),
      ]);

      const updated = await photoFrames.update(existing.id, {
        ...(name ? { name: name.trim() } : {}),
        frame_path: framePath,
        thumb_path: thumbPath,
        version: nextVersion,
        updated_by: admin.name,
      });

      await photoFrames.removeObjects([existing.frame_path, existing.thumb_path]).catch(() => {});

      await audit.append(admin, 'REPLACE_PHOTO_FRAME', {
        id: existing.id,
        name: updated.name,
        version: nextVersion,
      });

      publicCache?.clear();
      return {
        ok: true,
        frame: toAdminDto(updated),
        frame_upload_url: frameUpload.signedUrl,
        thumb_upload_url: thumbUpload.signedUrl,
      };
    },

    async updateMeta(admin, body) {
      assertSuper(admin);

      if ('order' in body) {
        await Promise.all(
          body.order.map((frameId, idx) =>
            photoFrames.update(frameId, { sort: idx + 1, updated_by: admin.name }),
          ),
        );
        await audit.append(admin, 'REORDER_PHOTO_FRAMES', { order: body.order });
        publicCache?.clear();
        return { ok: true };
      }

      const existing = await photoFrames.getById(body.id);
      if (!existing) throw notFound('NOT_FOUND', 'Photo frame not found.');

      const patch = { updated_by: admin.name };
      if (body.name !== undefined) patch.name = body.name.trim();
      if (body.active !== undefined) patch.active = body.active;

      const updated = await photoFrames.update(existing.id, patch);
      await audit.append(admin, 'UPDATE_PHOTO_FRAME', {
        id: existing.id,
        ...(body.name !== undefined ? { name: updated.name } : {}),
        ...(body.active !== undefined ? { active: updated.active } : {}),
      });

      publicCache?.clear();
      return { ok: true, frame: toAdminDto(updated) };
    },

    async remove(admin, { id }) {
      assertSuper(admin);
      const existing = await photoFrames.getById(id);
      if (!existing) throw notFound('NOT_FOUND', 'Photo frame not found.');

      await photoFrames.removeObjects([existing.frame_path, existing.thumb_path]).catch(() => {});
      await photoFrames.remove(existing.id);

      await audit.append(admin, 'DELETE_PHOTO_FRAME', {
        id: existing.id,
        name: existing.name,
      });
      publicCache?.clear();
      return { ok: true };
    },
  };
}
