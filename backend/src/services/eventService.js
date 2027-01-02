import { formatDisplayDate } from '../lib/dateFormat.js';
import { conflict, forbidden, fromRpcFailure, notFound } from '../lib/errors.js';

export function createEventService({ repositories, publicCache }) {
  const { events, branches, registrations, rollMaster, gallery, photoFrames, siteContent, audit } =
    repositories;

  return {
    async getDashboard() {
      const dash = await repositories.getAdminDashboard();
      if (!dash.ok) throw fromRpcFailure(dash);

      const { event, counters, signals, schema } = dash;

      const eventConfigured = Boolean(
        event.name &&
          event.name.trim() &&
          event.name !== 'Event Not Configured' &&
          !/^Goonj 2025/i.test(event.name) &&
          event.venue &&
          event.venue.trim() &&
          event.venue !== 'TBD' &&
          event.event_date,
      );

      const uploadDriveSet = Boolean(event.upload_drive_url);
      const mainDriveSet = Boolean(event.main_drive_url);

      return {
        ok: true,
        event: {
          id: event.id,
          name: event.name,
          event_date: event.event_date,
          venue: event.venue,
          pass_limit: event.pass_limit,
          registration_open: event.registration_open,
          upload_drive_url: event.upload_drive_url ?? null,
          main_drive_url: event.main_drive_url ?? null,
        },
        counters: {
          ...counters,
          limit: event.pass_limit,
        },
        schema: {
          schema_ok: Boolean(schema?.schema_ok ?? true),
          missing: schema?.missing ?? [],
          migrations: schema?.migrations ?? [],
        },
        checklist: {
          event_details: {
            ok: eventConfigured,
            detail: eventConfigured
              ? `${event.name} · ${formatDisplayDate(event.event_date)} · ${event.venue}`
              : 'Set real event name, date, and venue',
          },
          branches_added: {
            ok: signals.activeBranches.length > 0,
            count: signals.activeBranches.length,
          },
          roll_data_uploaded: {
            ok: signals.totalRolls > 0,
            total: signals.totalRolls,
            unassigned: signals.unassignedRolls,
            per_branch: signals.activeBranches,
          },
          pass_limit_set: {
            ok: Number(event.pass_limit) > 0,
            limit: event.pass_limit,
          },
          homepage_published: {
            ok: signals.homepagePublished,
          },
          photo_frame_added: {
            ok: signals.activeFrames > 0,
            count: signals.activeFrames,
          },
          drive_links: {
            optional: true,
            ok: uploadDriveSet || mainDriveSet,
            upload_set: uploadDriveSet,
            main_set: mainDriveSet,
          },
          registration_open: {
            ok: Boolean(event.registration_open),
          },
        },
      };
    },

    async getActiveEvent() {
      const event = await events.getActive();
      if (!event) throw notFound('NO_ACTIVE_EVENT', 'No active event found.');
      return { ok: true, event };
    },

    async getPhotoDrive() {
      const [event, allGallery] = await Promise.all([events.getActive(), gallery.listAll()]);
      if (!event) throw notFound('NO_ACTIVE_EVENT', 'No active event found.');
      const deprecatedLinks = allGallery
        .filter((item) => item.kind === 'link')
        .map((item) => ({
          id: item.id,
          title: item.title,
          url: item.url,
          deprecated: Boolean(item.deprecated ?? true),
        }));
      return {
        ok: true,
        event_id: event.id,
        upload_drive_url: event.upload_drive_url ?? null,
        main_drive_url: event.main_drive_url ?? null,
        deprecated_links: deprecatedLinks,
      };
    },

    async updatePhotoDrive(admin, { upload_drive_url: uploadUrl, main_drive_url: mainUrl }) {
      const event = await events.getActive();
      if (!event) throw notFound('NO_ACTIVE_EVENT', 'No active event found.');

      await events.update(event.id, {
        upload_drive_url: uploadUrl,
        main_drive_url: mainUrl,
      });

      await audit.append(admin, 'UPDATE_EVENT_PHOTO_DRIVE', {
        event_id: event.id,
        upload_drive_url: uploadUrl,
        main_drive_url: mainUrl,
      });

      publicCache?.clear();
      return {
        ok: true,
        event_id: event.id,
        upload_drive_url: uploadUrl,
        main_drive_url: mainUrl,
      };
    },

    async updateEvent(admin, body) {
      const { event_id: eventId, registration_open: regOpen, name, event_date: eventDate, venue } = body;
      const editingDetails = name !== undefined || eventDate !== undefined || venue !== undefined;
      if (editingDetails && !admin.is_super) {
        throw forbidden('Only Super Admin can edit event details.');
      }

      const existing = await events.getById(eventId);
      if (!existing) throw notFound('NOT_FOUND', 'Event not found.');

      const patch = {};
      if (regOpen !== undefined) patch.registration_open = regOpen;
      if (name !== undefined) patch.name = name;
      if (eventDate !== undefined) patch.event_date = eventDate;
      if (venue !== undefined) patch.venue = venue;

      await events.update(eventId, patch);

      if (regOpen !== undefined) {
        await audit.append(admin, regOpen ? 'OPEN_REGISTRATION' : 'CLOSE_REGISTRATION', {
          event_id: eventId,
        });
      }
      if (editingDetails) {
        await audit.append(admin, 'EDIT_EVENT_DETAILS', {
          event_id: eventId,
          ...(name !== undefined ? { name } : {}),
          ...(eventDate !== undefined ? { event_date: eventDate } : {}),
          ...(venue !== undefined ? { venue } : {}),
        });
      }

      const updated = await events.getById(eventId);
      publicCache?.clear();
      return {
        ok: true,
        registration_open: updated.registration_open,
        event: updated,
      };
    },

    async startNewEvent(admin, { name, event_date: eventDate, venue, pass_limit: passLimit }) {
      const result = await events.startNew({
        name,
        eventDate,
        venue,
        passLimit,
        admin,
      });
      if (!result.ok) throw fromRpcFailure(result);
      publicCache?.clear();
      return { ok: true, event_id: result.event_id };
    },

    async listBranches() {
      const items = await branches.listAll();
      return { ok: true, branches: items };
    },

    async createBranch(admin, { name }) {
      try {
        const created = await branches.create(name);
        await audit.append(admin, 'ADD_BRANCH', { id: created.id, name });
        publicCache?.clear();
        return { ok: true, id: created.id };
      } catch (err) {
        if (err.code === '23505') {
          throw conflict('DUPLICATE_BRANCH', `Branch "${name}" already exists.`);
        }
        throw err;
      }
    },

    async updateBranches(admin, body) {
      if ('order' in body) {
        await Promise.all(
          body.order.map((branchId, index) => branches.update(branchId, { sort: index + 1 })),
        );
        await audit.append(admin, 'REORDER_BRANCHES', { order: body.order });
        publicCache?.clear();
        return { ok: true };
      }

      const patch = {};
      if (body.name !== undefined) patch.name = body.name;
      if (body.active !== undefined) patch.active = body.active;

      try {
        await branches.update(body.id, patch);
      } catch (err) {
        if (err.code === '23505') {
          throw conflict('DUPLICATE_BRANCH', `Branch "${body.name}" already exists.`);
        }
        throw err;
      }
      await audit.append(admin, 'UPDATE_BRANCH', { id: body.id, ...patch });
      publicCache?.clear();
      return { ok: true };
    },

    async buildBackup(admin, { event_id: queryEventId }) {
      const event = queryEventId ? await events.getById(queryEventId) : await events.getActive();
      if (!event) throw notFound('NO_ACTIVE_EVENT', 'No active event.');

      const [regRows, rollRows, branchRows, galleryRows, frameRows, siteRow] = await Promise.all([
        registrations.backupRows(event.id),
        rollMaster.exportRows(event.id),
        branches.listAll(),
        gallery.listAll(),
        photoFrames ? photoFrames.listAll() : Promise.resolve([]),
        siteContent ? siteContent.getByEvent(event.id) : Promise.resolve(null),
      ]);

      const branchNameById = new Map(branchRows.map((b) => [b.id, b.name]));
      const enrichedRollMaster = rollRows.map((r) => ({
        ...r,
        branch_name: r.branch_id != null ? (branchNameById.get(r.branch_id) ?? null) : null,
      }));

      await audit.append(admin, 'DOWNLOAD_BACKUP', { event_id: event.id });

      const datePart = new Date().toISOString().slice(0, 10);
      return {
        filename: `goonj-backup-event${event.id}-${datePart}.json`,
        payload: {
          schema_version: 2,
          sensitive_notice:
            'CONFIDENTIAL: Contains active QR pass_token secrets. Store encrypted and never share publicly or commit to Git.',
          exported_at: new Date().toISOString(),
          event,
          branches: branchRows,
          registrations: regRows,
          roll_master: enrichedRollMaster,
          gallery_items: galleryRows,
          photo_frames: frameRows,
          site_content: siteRow,
        },
      };
    },
  };
}
