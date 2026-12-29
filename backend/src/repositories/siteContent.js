import { rpc, unwrap } from './support.js';

export function createSiteContentRepository(db) {
  return {
    async getByEvent(eventId) {
      return unwrap(
        await db
          .from('site_content')
          .select('event_id, content, version, updated_by, updated_at')
          .eq('event_id', eventId)
          .maybeSingle(),
      );
    },

    async getForActiveEvent() {
      return unwrap(
        await db
          .from('site_content')
          .select('event_id, content, version, updated_by, updated_at, events!inner(is_active)')
          .eq('events.is_active', true)
          .maybeSingle(),
      );
    },

    async listRevisions(eventId) {
      return unwrap(
        await db
          .from('site_content_revisions')
          .select('id, event_id, version, content, saved_by, saved_at')
          .eq('event_id', eventId)
          .order('version', { ascending: false })
          .limit(20),
      );
    },

    async getRevision(eventId, version) {
      return unwrap(
        await db
          .from('site_content_revisions')
          .select('id, event_id, version, content, saved_by, saved_at')
          .eq('event_id', eventId)
          .eq('version', version)
          .maybeSingle(),
      );
    },

    publish({ eventId, content, admin, action = 'PUBLISH_SITE_CONTENT' }) {
      return rpc(db, 'publish_site_content', {
        p_event_id: eventId,
        p_content: content,
        p_admin_id: admin.id,
        p_admin_name: admin.name,
        p_action: action,
      });
    },
  };
}
