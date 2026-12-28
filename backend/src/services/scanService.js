import { fromRpcFailure, notFound } from '../lib/errors.js';

export function createScanService({ repositories }) {
  const { registrations, admins, branches, rollMaster } = repositories;

  async function resolveAttendedByName(adminId) {
    if (!adminId) return null;
    const found = await admins.findById(adminId);
    return found?.name ?? adminId;
  }

  async function enrichStudentRow(row) {
    const [attendedByName, allBranches, master] = await Promise.all([
      resolveAttendedByName(row.attended_by),
      branches.listAll(),
      rollMaster.findOne ? rollMaster.findOne(row.event_id, row.roll_no) : Promise.resolve(null),
    ]);
    const canonicalBranch =
      row.branch_id != null
        ? (allBranches.find((b) => b.id === row.branch_id)?.name ?? row.branch)
        : row.branch;
    return {
      ok: true,
      token: row.pass_token,
      ...row,
      branch: canonicalBranch,
      year: master?.year ?? null,
      section: master?.section ?? null,
      attended_by_name: attendedByName,
    };
  }

  return {
    async handle(admin, body) {
      if (body.action === 'lookup') {
        const token = body.raw.startsWith('GOONJ:') ? body.raw.slice(6) : body.raw;
        const row = await registrations.findByToken(token);
        if (!row) throw notFound('INVALID_QR', 'QR code not recognised.');
        return enrichStudentRow(row);
      }

      if (body.action === 'attend') {
        const result = await registrations.markAttended({ token: body.token, admin });
        if (!result.ok) {
          if (result.attended_by) {
            result.attended_by_name = await resolveAttendedByName(result.attended_by);
          }
          throw fromRpcFailure(result);
        }
        return result;
      }

      const row = await registrations.findByRoll(body.event_id, body.roll_no);
      if (!row) throw notFound('NOT_FOUND', 'No registration found for this roll number.');
      return enrichStudentRow(row);
    },
  };
}
