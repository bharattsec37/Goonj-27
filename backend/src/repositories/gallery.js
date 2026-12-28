import { unwrap } from './support.js';

const BUCKET = 'gallery';

export function createGalleryRepository(db, env) {
  const publicBase = `${env.SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;
  const storage = () => db.storage.from(BUCKET);

  return {
    publicUrl: (path) => publicBase + path,
    pathFromPublicUrl: (url) => (url?.startsWith(publicBase) ? url.slice(publicBase.length) : null),

    async listPublic() {
      return unwrap(
        await db
          .from('gallery_items')
          .select('id, kind, title, thumb_path, full_path, sort, show_on_homepage')
          .eq('kind', 'photo')
          .eq('deprecated', false)
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
    async listHomepagePhotos() {
      return unwrap(
        await db
          .from('gallery_items')
          .select('id, title, thumb_path, full_path, sort')
          .eq('kind', 'photo')
          .eq('deprecated', false)
          .eq('show_on_homepage', true)
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
    async listAll() {
      return unwrap(
        await db
          .from('gallery_items')
          .select('*')
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
    async getById(id) {
      return unwrap(await db.from('gallery_items').select('*').eq('id', id).maybeSingle());
    },
    async insert(row) {
      return unwrap(await db.from('gallery_items').insert(row).select('id').single());
    },
    async update(id, patch) {
      unwrap(await db.from('gallery_items').update(patch).eq('id', id));
    },
    async remove(id) {
      unwrap(await db.from('gallery_items').delete().eq('id', id));
    },
    async createSignedUpload(path) {
      return unwrap(await storage().createSignedUploadUrl(path));
    },
    async removeObjects(paths) {
      unwrap(await storage().remove(paths));
    },
  };
}
