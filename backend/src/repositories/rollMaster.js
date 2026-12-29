import { DbError } from '../lib/errors.js';
import { searchFilter } from '../lib/search.js';
import { fetchAll, rpc, unwrap, unwrapPage } from './support.js';

export function createRollMasterRepository(db) {
  return {
    async page({ eventId, branchId, q, from, to }) {
      let query = db
        .from('roll_master')
        .select('roll_no, name, branch_id, year, section', { count: 'exact' })
        .eq('event_id', eventId)
        .order('roll_no', { ascending: true })
        .range(from, to);
      if (branchId !== undefined && branchId !== null) {
        query = query.eq('branch_id', branchId);
      }
      const filter = searchFilter(q, ['roll_no', 'name']);
      if (filter) query = query.or(filter);
      return unwrapPage(await query);
    },

    async pageByBranch({ eventId, branchId, q, from, to }) {
      let query = db
        .from('roll_master')
        .select('roll_no, name, branch_id, year, section, extra', { count: 'exact' })
        .eq('event_id', eventId)
        .eq('branch_id', branchId)
        .order('roll_no', { ascending: true })
        .range(from, to);
      const filter = searchFilter(q, ['roll_no', 'name', 'section', 'year']);
      if (filter) query = query.or(filter);
      return unwrapPage(await query);
    },

    async findOne(eventId, rollNo) {
      return unwrap(
        await db
          .from('roll_master')
          .select('roll_no, name, branch_id, year, section')
          .eq('event_id', eventId)
          .eq('roll_no', rollNo)
          .maybeSingle(),
      );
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

    async deleteOne(eventId, rollNo, branchId) {
      let query = db.from('roll_master').delete({ count: 'exact' }).eq('event_id', eventId).eq('roll_no', rollNo);
      if (branchId !== undefined && branchId !== null) {
        query = query.eq('branch_id', branchId);
      }
      const { count, error } = await query;
      if (error) throw new DbError(error);
      return count ?? 0;
    },

    async deleteOneInBranch(eventId, branchId, rollNo) {
      const { count, error } = await db
        .from('roll_master')
        .delete({ count: 'exact' })
        .eq('event_id', eventId)
        .eq('branch_id', branchId)
        .eq('roll_no', rollNo);
      if (error) throw new DbError(error);
      return count ?? 0;
    },

    async deleteAll(eventId) {
      // Never delete roll_master rows that already have a registration (recover_pass requires master name)
      const registeredRows = await fetchAll(() =>
        db
          .from('registrations')
          .select('roll_no')
          .eq('event_id', eventId)
          .order('roll_no', { ascending: true }),
      );
      const registeredRolls = registeredRows.map((r) => r.roll_no);

      let delQuery = db.from('roll_master').delete({ count: 'exact' }).eq('event_id', eventId);
      if (registeredRolls.length > 0) {
        delQuery = delQuery.not('roll_no', 'in', `(${registeredRolls.join(',')})`);
      }
      const { count, error } = await delQuery;
      if (error) throw new DbError(error);
      return {
        deleted: count ?? 0,
        kept_registered: registeredRolls.length,
      };
    },

    async previewBranchConflicts({ eventId, branchId, rolls }) {
      const { data, error } = await db.rpc('preview_branch_conflicts', {
        p_event_id: eventId,
        p_branch_id: branchId,
        p_rolls: rolls,
      });
      if (!error && data) return data;

      // Fallback if migration 009 is not yet applied
      if (error && (error.code === 'PGRST202' || error.code === '42883')) {
        const [{ count: inMaster }, { count: inRegs }, conflictsRes] = await Promise.all([
          db
            .from('roll_master')
            .select('*', { count: 'exact', head: true })
            .eq('event_id', eventId)
            .eq('branch_id', branchId),
          db
            .from('registrations')
            .select('*', { count: 'exact', head: true })
            .eq('event_id', eventId)
            .eq('branch_id', branchId),
          rolls.length > 0
            ? db
                .from('roll_master')
                .select('roll_no')
                .eq('event_id', eventId)
                .not('branch_id', 'is', null)
                .neq('branch_id', branchId)
                .in('roll_no', rolls.slice(0, 500))
            : Promise.resolve({ data: [] }),
        ]);
        const conflictRolls = (conflictsRes.data ?? []).map((r) => r.roll_no);
        let conflictRegs = 0;
        if (conflictRolls.length > 0) {
          const { count } = await db
            .from('registrations')
            .select('*', { count: 'exact', head: true })
            .eq('event_id', eventId)
            .in('roll_no', conflictRolls);
          conflictRegs = count ?? 0;
        }
        return {
          ok: true,
          conflict_rolls: conflictRolls.length,
          conflict_registrations: conflictRegs,
          branch_in_master: inMaster ?? 0,
          branch_registered: inRegs ?? 0,
        };
      }
      throw new DbError(error);
    },

    importBranchRolls({ eventId, branchId, mode, rows, forceMove, admin }) {
      return rpc(db, 'import_branch_rolls', {
        p_event_id: eventId,
        p_branch_id: branchId,
        p_mode: mode,
        p_rows: rows,
        p_force_move: Boolean(forceMove),
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
    },

    finalizeBranchImport({ eventId, branchId, importId, admin }) {
      return rpc(db, 'finalize_branch_import', {
        p_event_id: eventId,
        p_branch_id: branchId,
        p_import_id: importId,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
    },

    clearBranchRolls({ eventId, branchId, admin }) {
      return rpc(db, 'clear_branch_rolls', {
        p_event_id: eventId,
        p_branch_id: branchId,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      });
    },

    getBranchStats(eventId) {
      return rpc(db, 'get_branch_stats', { p_event_id: eventId });
    },

    exportRows(eventId) {
      return fetchAll(() =>
        db
          .from('roll_master')
          .select('roll_no, name, branch_id, year, section, extra')
          .eq('event_id', eventId)
          .order('roll_no', { ascending: true }),
      );
    },
  };
}
