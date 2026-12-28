import { conflict, fromRpcFailure, notFound } from '../lib/errors.js';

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

    async listRollMaster({ page, limit, q, event_id: eventId }) {
      const resolvedId = await resolveEventId(eventId);
      const from = (page - 1) * limit;
      const to = from + limit - 1;
      const { rows, total } = await rollMaster.page({ eventId: resolvedId, q, from, to });
      return { ok: true, rows, total, page, limit };
    },

    async addRolls(admin, body) {
      if ('rows' in body) {
        const { rows, event_id: eventId } = body;
        const existing = await rollMaster.existingRolls(eventId);
        const toInsert = [];
        let duplicates = 0;

        for (const row of rows) {
          if (existing.has(row.roll_no)) {
            duplicates += 1;
            continue;
          }
          existing.add(row.roll_no);
          toInsert.push({ event_id: eventId, roll_no: row.roll_no, name: row.name || null });
        }

        if (toInsert.length > 0) {
          await rollMaster.insertMany(toInsert);
        }
        await audit.append(admin, 'BULK_ADD_ROLL_MASTER', {
          added: toInsert.length,
          duplicates,
          event_id: eventId,
        });
        return { ok: true, status: 200, payload: { ok: true, added: toInsert.length, duplicates } };
      }

      const { roll_no: rollNo, name, event_id: eventId } = body;
      const inserted = await rollMaster.insertOne({
        event_id: eventId,
        roll_no: rollNo,
        name: name || null,
      });
      if (!inserted) {
        throw conflict('DUPLICATE', `Roll no. ${rollNo} already exists.`);
      }
      await audit.append(admin, 'ADD_ROLL_MASTER', { roll_no: rollNo, event_id: eventId });
      return { ok: true, status: 201, payload: { ok: true } };
    },

    async deleteRolls(admin, body) {
      if ('all' in body && body.all === true) {
        const deleted = await rollMaster.deleteAll(body.event_id);
        await audit.append(admin, 'DELETE_ALL_ROLL_MASTER', {
          event_id: body.event_id,
          deleted,
        });
        return { ok: true, deleted };
      }
      await rollMaster.deleteOne(body.event_id, body.roll_no);
      await audit.append(admin, 'DELETE_ROLL_MASTER', {
        roll_no: body.roll_no,
        event_id: body.event_id,
      });
      return { ok: true };
    },
  };
}
