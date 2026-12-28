import { unwrap } from './support.js';

const BUCKET = 'frames';

export function createPhotoFramesRepository(db, env) {
  const publicBase = `${env.SUPABASE_URL}/storage/v1/object/public/${BUCKET}/`;
  const storage = () => db.storage.from(BUCKET);

  return {
    publicUrl: (path, version = 1) => `${publicBase}${path}?v=${version}`,

    async listActive() {
      return unwrap(
        await db
          .from('photo_frames')
          .select('id, name, frame_path, thumb_path, version, sort')
          .eq('active', true)
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },

    async listAll() {
      return unwrap(
        await db
          .from('photo_frames')
          .select('*')
          .order('sort', { ascending: true })
          .order('id', { ascending: true }),
      );
    },

    async countAll() {
      const { count, error } = await db
        .from('photo_frames')
        .select('*', { count: 'exact', head: true });
      if (error) throw new Error(error.message);
      return count ?? 0;
    },

    async getById(id) {
      return unwrap(await db.from('photo_frames').select('*').eq('id', id).maybeSingle());
    },

    async insert(row) {
      return unwrap(await db.from('photo_frames').insert(row).select('*').single());
    },

    async update(id, patch) {
      return unwrap(
        await db
          .from('photo_frames')
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq('id', id)
          .select('*')
          .single(),
      );
    },

    async remove(id) {
      unwrap(await db.from('photo_frames').delete().eq('id', id));
    },

    async createSignedUpload(path) {
      return unwrap(await storage().createSignedUploadUrl(path, { upsert: true }));
    },

    async downloadObject(path) {
      const { data, error } = await storage().download(path);
      if (error || !data) return null;
      const ab = await data.arrayBuffer();
      return {
        buffer: Buffer.from(ab),
        contentType: data.type || 'image/webp',
      };
    },

    async removeObjects(paths) {
      const clean = paths.filter(Boolean);
      if (clean.length === 0) return;
      await storage().remove(clean);
    },
  };
}
