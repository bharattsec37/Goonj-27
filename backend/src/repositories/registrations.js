import { searchFilter } from '../lib/search.js';
import { fetchAll, rpc, unwrap, unwrapPage } from './support.js';

const LIST_COLUMNS =
  'id, name, roll_no, branch, branch_id, status, created_at, attended_at, attended_by';
const PASS_COLUMNS =
  'event_id, pass_token, name, roll_no, branch, branch_id, status, attended_at, attended_by';

export function createRegistrationsRepository(db) {
  const countWhere = async (eventId, apply) => {
    const base = db
      .from('registrations')
      .select('*', { count: 'exact', head: true })
      .eq('event_id', eventId);
    const { count, error } = await apply(base);
    if (error) throw new Error(error.message);
    return count ?? 0;
  };

  return {
    register: ({ eventId, name, branch, rollNo }) =>
      rpc(db, 'register_student', {
        p_event_id: eventId,
        p_name: name,
        p_branch: branch,
        p_roll_no: rollNo,
      }),
    recover: ({ eventId, name, rollNo }) =>
      rpc(db, 'recover_pass', { p_event_id: eventId, p_name: name, p_roll_no: rollNo }),
    lookupPass: (token) => rpc(db, 'lookup_pass', { p_token: token }),
    approve: ({ regId, admin }) =>
      rpc(db, 'approve_waiting', {
        p_reg_id: regId,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      }),
    markAttended: ({ token, admin }) =>
      rpc(db, 'mark_attended', {
        p_token: token,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      }),
    resetPass: ({ eventId, rollNo, admin }) =>
      rpc(db, 'reset_pass', {
        p_roll_no: rollNo,
        p_event_id: eventId,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
      }),

    async findByToken(token) {
      return unwrap(
        await db.from('registrations').select(PASS_COLUMNS).eq('pass_token', token).maybeSingle(),
      );
    },
    async findByRoll(eventId, rollNo) {
      return unwrap(
        await db
          .from('registrations')
          .select(PASS_COLUMNS)
          .eq('event_id', eventId)
          .eq('roll_no', rollNo)
          .maybeSingle(),
      );
    },

    async page({ eventId, type, q, from, to }) {
      let query = db
        .from('registrations')
        .select(LIST_COLUMNS, { count: 'exact' })
        .eq('event_id', eventId)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
        .range(from, to);
      if (type === 'attended') query = query.not('attended_at', 'is', null);
      const filter = searchFilter(q, ['name', 'roll_no']);
      if (filter) query = query.or(filter);
      return unwrapPage(await query);
    },
    async waitingPage({ eventId, from, to }) {
      return unwrapPage(
        await db
          .from('registrations')
          .select('id, name, roll_no, branch, branch_id, created_at', { count: 'exact' })
          .eq('event_id', eventId)
          .eq('status', 'waiting')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
      );
    },
    async counts(eventId) {
      const [registered, confirmed, waiting, attended] = await Promise.all([
        countWhere(eventId, (q) => q),
        countWhere(eventId, (q) => q.eq('status', 'confirmed')),
        countWhere(eventId, (q) => q.eq('status', 'waiting')),
        countWhere(eventId, (q) => q.not('attended_at', 'is', null)),
      ]);
      return { registered, confirmed, waiting, attended };
    },
    async countByBranch(eventId, branchId) {
      return countWhere(eventId, (q) => q.eq('branch_id', branchId));
    },
    exportRows({ eventId, type }) {
      return fetchAll(() => {
        const query = db
          .from('registrations')
          .select('name, roll_no, branch, branch_id, status, created_at, attended_at, attended_by')
          .eq('event_id', eventId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true });
        return type === 'attended' ? query.not('attended_at', 'is', null) : query;
      });
    },
    backupRows(eventId) {
      return fetchAll(() =>
        db
          .from('registrations')
          .select('*')
          .eq('event_id', eventId)
          .order('created_at', { ascending: true })
          .order('id', { ascending: true }),
      );
    },
  };
}
