import { DbError } from '../lib/errors.js';
import { fetchAll, unwrap, unwrapPage } from './support.js';

export function createRollMasterRepository(db) {
  return {
    async page({ eventId, q, from, to }) {
      let query = db
        .from('roll_master')
        .select('roll_no, name', { count: 'exact' })
        .eq('event_id', eventId)
        .order('roll_no', { ascending: true })
        .range(from, to);
      const text = (q ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (text) query = query.ilike('roll_no', `%${text}%`);
      return unwrapPage(await query);
    },
    async existingRolls(eventId) {
      const rows = await fetchAll(() =>
        db
          .from('roll_master')
          .select('roll_no')
          .eq('event_id', eventId)
          .order('roll_no', { ascending: true }),
      );
      return new Set(rows.map((r) => r.roll_no));
    },
    async insertMany(rows) {
      unwrap(await db.from('roll_master').insert(rows));
    },
    /** @returns {Promise<boolean>} false when the roll already exists */
    async insertOne(row) {
      const { error } = await db.from('roll_master').insert(row);
      if (!error) return true;
      if (error.code === '23505') return false;
      throw new DbError(error);
    },
    async deleteOne(eventId, rollNo) {
      unwrap(await db.from('roll_master').delete().eq('event_id', eventId).eq('roll_no', rollNo));
    },
    async deleteAll(eventId) {
      const { count, error } = await db
        .from('roll_master')
        .delete({ count: 'exact' })
        .eq('event_id', eventId);
      if (error) throw new DbError(error);
      return count ?? 0;
    },
    exportRows(eventId) {
      return fetchAll(() =>
        db
          .from('roll_master')
          .select('roll_no, name')
          .eq('event_id', eventId)
          .order('roll_no', { ascending: true }),
      );
    },
  };
}
