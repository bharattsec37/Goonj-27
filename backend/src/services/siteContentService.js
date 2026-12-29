import { AppError, forbidden, fromRpcFailure, notFound } from '../lib/errors.js';
import {
  DEFAULT_SITE_CONTENT,
  filterActiveAnnouncements,
  normalizeSiteContent,
} from '../lib/siteContentSchema.js';

export function createSiteContentService({ repositories, publicCache }) {
  const { events, siteContent, gallery } = repositories;

  async function resolveActiveEvent() {
    const event = await events.getActive();
    if (!event) {
      throw new AppError(503, 'NO_ACTIVE_EVENT', 'No active event found.');
    }
    return event;
  }

  async function loadPublicSiteUncached() {
    const [event, siteRow, homepagePhotos, activeBranches] = await Promise.all([
      resolveActiveEvent(),
      siteContent.getForActiveEvent ? siteContent.getForActiveEvent() : Promise.resolve(null),
      gallery.listHomepagePhotos ? gallery.listHomepagePhotos() : Promise.resolve([]),
      repositories.branches ? repositories.branches.listActive() : Promise.resolve([]),
    ]);
    const row =
      siteRow && siteRow.event_id === event.id
        ? siteRow
        : siteContent.getForActiveEvent
          ? null
          : await siteContent.getByEvent(event.id);

    const content = normalizeSiteContent(row?.content ?? DEFAULT_SITE_CONTENT);
    const activeAnnouncements = filterActiveAnnouncements(content.announcements);

    return {
      ok: true,
      published: Boolean(row),
      version: row?.version ?? 0,
      updated_at: row?.updated_at ?? null,
      content: {
        ...content,
        announcements: activeAnnouncements,
        photos: homepagePhotos.map((p) => ({
          id: p.id,
          caption: p.title,
          url: p.full_path || p.thumb_path,
          thumb_url: p.thumb_path,
        })),
      },
      announcements: activeAnnouncements,
      branches: activeBranches,
      event: {
        id: event.id,
        name: event.name,
        event_date: event.event_date,
        venue: event.venue,
        pass_limit: event.pass_limit,
        registration_open: event.registration_open,
      },
      drive: {
        upload_drive_url: event.upload_drive_url ?? null,
        main_drive_url: event.main_drive_url ?? null,
      },
    };
  }

  return {
    async getPublicSite() {
      if (publicCache) {
        return publicCache.getOrLoad('public:site', 30_000, loadPublicSiteUncached);
      }
      return loadPublicSiteUncached();
    },

    async getAdminSite() {
      const event = await resolveActiveEvent();
      const [row, allGallery] = await Promise.all([
        siteContent.getByEvent(event.id),
        gallery.listAll(),
      ]);

      const photos = allGallery
        .filter((item) => item.kind === 'photo' && !item.deprecated)
        .map((item) => ({
          id: item.id,
          title: item.title,
          thumb_path: item.thumb_path,
          full_path: item.full_path,
          show_on_homepage: Boolean(item.show_on_homepage),
        }));

      return {
        ok: true,
        event_id: event.id,
        published: Boolean(row),
        version: row?.version ?? 0,
        updated_by: row?.updated_by ?? null,
        updated_at: row?.updated_at ?? null,
        content: normalizeSiteContent(row?.content ?? DEFAULT_SITE_CONTENT),
        gallery_photos: photos,
      };
    },

    async publish(admin, content) {
      const event = await resolveActiveEvent();
      const result = await siteContent.publish({
        eventId: event.id,
        content,
        admin,
        action: 'PUBLISH_SITE_CONTENT',
      });
      if (!result.ok) throw fromRpcFailure(result);
      publicCache?.clear();
      return result;
    },

    async listRevisions() {
      const event = await resolveActiveEvent();
      const revisions = await siteContent.listRevisions(event.id);
      return {
        ok: true,
        event_id: event.id,
        revisions,
      };
    },

    async revert(admin, { version }) {
      if (!admin.is_super) {
        throw forbidden('Only Super Admin can revert homepage content to an earlier revision.');
      }
      const event = await resolveActiveEvent();
      const rev = await siteContent.getRevision(event.id, version);
      if (!rev) {
        throw notFound('NOT_FOUND', `Homepage revision v${version} not found.`);
      }

      const safeContent = normalizeSiteContent(rev.content);
      const result = await siteContent.publish({
        eventId: event.id,
        content: safeContent,
        admin,
        action: 'REVERT_SITE_CONTENT',
      });
      if (!result.ok) throw fromRpcFailure(result);
      publicCache?.clear();
      return {
        ...result,
        reverted_from_version: version,
      };
    },

    async resetToDefaults(admin) {
      if (!admin.is_super) {
        throw forbidden('Only Super Admin can reset homepage content to defaults.');
      }
      const event = await resolveActiveEvent();
      const result = await siteContent.publish({
        eventId: event.id,
        content: structuredClone(DEFAULT_SITE_CONTENT),
        admin,
        action: 'RESET_SITE_CONTENT',
      });
      if (!result.ok) throw fromRpcFailure(result);
      publicCache?.clear();
      return result;
    },
  };
}
