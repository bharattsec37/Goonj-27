import { toCsv } from '../lib/csv.js';
import { forbidden, fromRpcFailure, invalid, notFound } from '../lib/errors.js';

export function createBranchRollService({ repositories }) {
  const { events, branches, rollMaster, registrations, audit } = repositories;

  async function resolveEvent(eventId) {
    const ev = eventId ? await events.getById(eventId) : await events.getActive();
    if (!ev) throw notFound('NO_ACTIVE_EVENT', 'No active event.');
    return ev;
  }

  async function resolveBranch(branchId) {
    const all = await branches.listAll();
    const found = all.find((b) => b.id === Number(branchId));
    if (!found) throw notFound('NOT_FOUND', 'Branch not found.');
    return found;
  }

  return {
    async getBranchStats({ event_id: eventId } = {}) {
      const event = await resolveEvent(eventId);
      const result = await rollMaster.getBranchStats(event.id);
      if (!result.ok) throw fromRpcFailure(result);
      return {
        ok: true,
        event_id: event.id,
        updated_at: new Date().toISOString(),
        branches: result.branches,
        totals: result.totals,
      };
    },

    async listBranchStudents({ branchId, page, limit, q, event_id: eventId }) {
      const [event, branch] = await Promise.all([
        resolveEvent(eventId),
        resolveBranch(branchId),
      ]);
      const from = (page - 1) * limit;
      const to = from + limit - 1;
      const [{ rows, total }, registeredCount] = await Promise.all([
        rollMaster.pageByBranch({ eventId: event.id, branchId: branch.id, q, from, to }),
        registrations.countByBranch(event.id, branch.id),
      ]);

      return {
        ok: true,
        branch,
        event_id: event.id,
        registered_count: registeredCount,
        rows,
        total,
        page,
        limit,
      };
    },

    async downloadTemplate(branchId) {
      const branch = await resolveBranch(branchId);
      const slug =
        branch.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || `branch-${branch.id}`;
      const headers = ['roll_no', 'name', 'year', 'section'];
      return {
        filename: `goonj-roll-template-${slug}.csv`,
        contentType: 'text/csv; charset=utf-8',
        body: toCsv(headers, []),
      };
    },

    async previewConflicts(branchId, { event_id: eventId, rolls }) {
      const [event] = await Promise.all([resolveEvent(eventId), resolveBranch(branchId)]);
      const result = await rollMaster.previewBranchConflicts({
        eventId: event.id,
        branchId: Number(branchId),
        rolls,
      });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async importBatch(admin, branchId, body) {
      const {
        event_id: eventId,
        mode,
        import_id: importId,
        expected_rows: expectedRows,
        force_move: forceMove,
        rows,
      } = body;
      const isReplace = mode === 'replace' || Boolean(importId);
      if ((isReplace || forceMove) && !admin.is_super) {
        throw forbidden(
          'Only Super Admin can replace branch data or move conflicting roll numbers.',
        );
      }

      if (isReplace) {
        if (!importId || !expectedRows || expectedRows < 1) {
          throw invalid(
            'Replace mode requires a tracked session (import_id and expected_rows > 0). Legacy single-call replace mode has been removed.',
          );
        }
      }

      const [event] = await Promise.all([resolveEvent(eventId), resolveBranch(branchId)]);

      const rpcMode = isReplace ? `replace_batch:${importId}:${expectedRows}` : 'merge';
      const result = await rollMaster.importBranchRolls({
        eventId: event.id,
        branchId: Number(branchId),
        mode: rpcMode,
        rows,
        forceMove: Boolean(forceMove),
        admin,
      });

      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async finalizeReplace(admin, branchId, { event_id: eventId, import_id: importId }) {
      if (!admin.is_super) {
        throw forbidden('Only Super Admin can finalize a branch data replacement.');
      }
      const [event] = await Promise.all([resolveEvent(eventId), resolveBranch(branchId)]);
      const result = await rollMaster.finalizeBranchImport({
        eventId: event.id,
        branchId: Number(branchId),
        importId,
        admin,
      });
      if (!result.ok) throw fromRpcFailure(result);
      return result;
    },

    async deleteStudents(admin, branchId, body) {
      if (!admin.is_super) {
        throw forbidden('Only Super Admin can delete branch roll data.');
      }
      const [event, branch] = await Promise.all([
        resolveEvent(body.event_id),
        resolveBranch(branchId),
      ]);

      if ('all' in body && body.all === true) {
        const result = await rollMaster.clearBranchRolls({
          eventId: event.id,
          branchId: branch.id,
          admin,
        });
        if (!result.ok) throw fromRpcFailure(result);
        return result;
      }

      const existingReg = await registrations.findByRoll(event.id, body.roll_no);
      if (existingReg) {
        return {
          ok: true,
          deleted: 0,
          kept_registered: 1,
          preserved_registration: true,
          message: `Roll ${body.roll_no} has an active registration and was kept in roll_master so pass recovery stays available.`,
        };
      }

      const deleted = await rollMaster.deleteOneInBranch(event.id, branch.id, body.roll_no);
      if (deleted === 0) {
        throw notFound('NOT_FOUND', `Roll ${body.roll_no} not found in ${branch.name}.`);
      }

      await audit.append(admin, 'DELETE_BRANCH_ROLL', {
        event_id: event.id,
        branch_id: branch.id,
        branch_name: branch.name,
        roll_no: body.roll_no,
      });

      return {
        ok: true,
        deleted,
        kept_registered: 0,
        preserved_registration: false,
      };
    },
  };
}
