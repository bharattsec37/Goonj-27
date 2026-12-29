import { conflict, forbidden, fromRpcFailure, invalid, notFound } from '../lib/errors.js';

export function createQrService({ repositories }) {
  const { events, registrations, rollMaster, branches, audit } = repositories;

  async function resolveEventId(eventId) {
    if (eventId) return eventId;
    const active = await events.getActive();
    if (!active) throw notFound('NO_ACTIVE_EVENT', 'No active event.');
    return active.id;
  }

  return {
    async listWaiting({ page, limit, event_id: eventId }) {
      const resolvedId = await resolveEventId(eventId);
      const from = (page - 1) * limit;
      const to = from + limit - 1;
      const [{ rows, total }, allBranches] = await Promise.all([
        registrations.waitingPage({ eventId: resolvedId, from, to }),
        branches.listAll(),
      ]);
      const branchMap = new Map(allBranches.map((b) => [b.id, b.name]));
      const enriched = rows.map((r) => ({
        ...r,
        branch: r.branch_id != null ? (branchMap.get(r.branch_id) ?? r.branch) : r.branch,
      }));
      return { ok: true, rows: enriched, total, page, limit };
    },

    async approve(admin, body) {
      if ('reg_ids' in body) {
        const results = await Promise.all(
          body.reg_ids.map((regId) =>
            registrations.approve({ regId, admin }).catch(() => ({ ok: false })),
          ),
        );
        const approved = results.filter((r) => r.ok).length;
        return { ok: true, approved, total: results.length };
      }
      const result = await registrations.approve({ regId: body.reg_id, admin });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async setPassLimit(admin, { event_id: eventId, pass_limit: limit }) {
      const result = await events.setPassLimit({ eventId, limit, admin });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async resetPass(admin, { roll_no: rollNo, event_id: eventId }) {
      const result = await registrations.resetPass({ eventId, rollNo, admin });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async listRollMaster({ page, limit, q, branch_id: branchId, event_id: eventId }) {
      const resolvedId = await resolveEventId(eventId);
      const from = (page - 1) * limit;
      const to = from + limit - 1;
      const [{ rows, total }, allBranches] = await Promise.all([
        rollMaster.page({ eventId: resolvedId, branchId, q, from, to }),
        branches.listAll(),
      ]);
      const branchMap = new Map(allBranches.map((b) => [b.id, b.name]));
      const enriched = rows.map((r) => ({
        ...r,
        branch_name: r.branch_id != null ? (branchMap.get(r.branch_id) ?? '—') : 'Unassigned',
      }));
      return { ok: true, rows: enriched, total, page, limit, branches: allBranches };
    },

    async addRolls(admin, body) {
      const {
        roll_no: rollNo,
        name,
        branch_id: branchId,
        year,
        section,
        event_id: eventId,
      } = body;

      if (!branchId) {
        throw invalid('Branch is required when adding a roll number.');
      }

      const allBranches = await branches.listAll();
      const branch = allBranches.find((b) => b.id === Number(branchId));
      if (!branch) {
        throw notFound('NOT_FOUND', 'Selected branch not found.');
      }

      const resolvedEventId = await resolveEventId(eventId);
      const inserted = await rollMaster.insertOne({
        event_id: resolvedEventId,
        roll_no: rollNo,
        name: name || null,
        branch_id: branch.id,
        year: year || null,
        section: section || null,
      });
      if (!inserted) {
        throw conflict('DUPLICATE', `Roll no. ${rollNo} already exists.`);
      }
      await audit.append(admin, 'ADD_ROLL_MASTER', {
        roll_no: rollNo,
        branch_id: branch.id,
        branch_name: branch.name,
        event_id: resolvedEventId,
      });
      return { ok: true, status: 201, payload: { ok: true } };
    },

    async deleteRolls(admin, body) {
      const resolvedEventId = await resolveEventId(body.event_id);

      if ('all' in body && body.all === true) {
        if (!admin.is_super) {
          throw forbidden('Only Super Admin can delete all roll master data.');
        }
        const res = await rollMaster.deleteAll(resolvedEventId);
        const deleted = typeof res === 'number' ? res : res.deleted;
        const keptRegistered = typeof res === 'number' ? 0 : (res.kept_registered ?? 0);
        await audit.append(admin, 'DELETE_ALL_ROLL_MASTER', {
          event_id: resolvedEventId,
          deleted,
          kept_registered: keptRegistered,
        });
        return { ok: true, deleted, kept_registered: keptRegistered };
      }

      const existingReg = await registrations.findByRoll(resolvedEventId, body.roll_no);
      if (existingReg) {
        return {
          ok: true,
          deleted: 0,
          kept_registered: 1,
          message: `Roll ${body.roll_no} has an active registration and was kept in roll_master so pass recovery stays available.`,
        };
      }

      const deleted = await rollMaster.deleteOne(resolvedEventId, body.roll_no, body.branch_id);
      if (deleted === 0) {
        throw notFound('NOT_FOUND', `Roll ${body.roll_no} not found.`);
      }
      await audit.append(admin, 'DELETE_ROLL_MASTER', {
        roll_no: body.roll_no,
        branch_id: body.branch_id ?? null,
        event_id: resolvedEventId,
      });
      return { ok: true, deleted, kept_registered: 0 };
    },
  };
}
