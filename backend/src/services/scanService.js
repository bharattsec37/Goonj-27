import { fromRpcFailure, notFound } from '../lib/errors.js';

export function createScanService({ repositories }) {
  const { registrations, admins } = repositories;

  async function resolveAttendedByName(adminId) {
    if (!adminId) return null;
    const found = await admins.findById(adminId);
    return found?.name ?? adminId;
  }

  return {
    async handle(admin, body) {
      if (body.action === 'lookup') {
        const token = body.raw.startsWith('GOONJ:') ? body.raw.slice(6) : body.raw;
        const row = await registrations.findByToken(token);
        if (!row) throw notFound('INVALID_QR', 'QR code not recognised.');
        const attendedByName = await resolveAttendedByName(row.attended_by);
        return {
          ok: true,
          token: row.pass_token,
          ...row,
          attended_by_name: attendedByName,
        };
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
      const attendedByName = await resolveAttendedByName(row.attended_by);
      return {
        ok: true,
        token: row.pass_token,
        ...row,
        attended_by_name: attendedByName,
      };
    },
  };
}
