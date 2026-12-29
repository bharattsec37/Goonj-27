import { notFound } from '../lib/errors.js';

export function createGalleryService({ repositories, publicCache }) {
  const { gallery, audit } = repositories;

  return {
    async listAll() {
      const all = await gallery.listAll();
      const items = all.filter((item) => item.kind === 'photo' && !item.deprecated);
      return { ok: true, items };
    },

    async create(admin, body) {
      const safeThumb = body.thumb_name.replace(/[^A-Za-z0-9._-]/g, '_');
      const safeFull = body.full_name.replace(/[^A-Za-z0-9._-]/g, '_');
      const ts = Date.now();
      const thumbPath = `photos/thumb_${ts}_${safeThumb}`;
      const fullPath = `photos/full_${ts}_${safeFull}`;

      const [thumbUpload, fullUpload] = await Promise.all([
        gallery.createSignedUpload(thumbPath),
        gallery.createSignedUpload(fullPath),
      ]);

      const row = await gallery.insert({
        kind: 'photo',
        title: body.title,
        thumb_path: gallery.publicUrl(thumbPath),
        full_path: gallery.publicUrl(fullPath),
        sort: body.sort,
        deprecated: false,
        show_on_homepage: false,
      });

      await audit.append(admin, 'ADD_GALLERY_PHOTO', { id: row.id, title: body.title });
      publicCache?.clear();
      return {
        ok: true,
        id: row.id,
        thumb_upload_url: thumbUpload.signedUrl,
        full_upload_url: fullUpload.signedUrl,
        thumb_path: thumbPath,
        full_path: fullPath,
      };
    },

    async updatePhoto(admin, { id, show_on_homepage: showOnHomepage }) {
      const item = await gallery.getById(id);
      if (!item || item.kind !== 'photo') {
        throw notFound('NOT_FOUND', 'Gallery photo not found.');
      }
      await gallery.update(id, { show_on_homepage: showOnHomepage });
      await audit.append(admin, 'TOGGLE_HOMEPAGE_PHOTO', {
        id,
        title: item.title,
        show_on_homepage: showOnHomepage,
      });
      publicCache?.clear();
      return { ok: true, id, show_on_homepage: showOnHomepage };
    },

    async remove(admin, { id }) {
      const item = await gallery.getById(id);
      if (!item) throw notFound('NOT_FOUND', 'Gallery item not found.');

      if (item.kind === 'photo') {
        const paths = [
          gallery.pathFromPublicUrl(item.thumb_path),
          gallery.pathFromPublicUrl(item.full_path),
        ].filter(Boolean);
        if (paths.length > 0) {
          await gallery.removeObjects(paths);
        }
      }

      await gallery.remove(id);
      await audit.append(admin, 'DELETE_GALLERY_ITEM', {
        id,
        kind: item.kind,
        title: item.title,
      });
      publicCache?.clear();
      return { ok: true };
    },
  };
}
