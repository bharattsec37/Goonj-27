import { useEffect, useMemo, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { DEFAULT_SITE_CONTENT } from '../content/landing.js';
import {
  getAdminSite,
  listSiteRevisions,
  publishAdminSite,
  resetAdminSite,
  revertAdminSite,
  toggleGalleryHomepagePhoto,
} from '../lib/api.js';
import Landing from '../pages/Landing.jsx';
import { useAdmin } from './AdminApp.jsx';

function moveItem(arr, index, dir) {
  const target = index + dir;
  if (target < 0 || target >= arr.length) return arr;
  const copy = [...arr];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved);
  return copy;
}

function fmtIst(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

export default function HomepageEditor() {
  const admin = useAdmin();
  const [draft, setDraft] = useState(() => structuredClone(DEFAULT_SITE_CONTENT));
  const [galleryPhotos, setGalleryPhotos] = useState([]);
  const [meta, setMeta] = useState({ published: false, version: 0, updated_by: null, updated_at: null });
  const [revisions, setRevisions] = useState([]);
  const [showRevisions, setShowRevisions] = useState(false);
  const [viewMode, setViewMode] = useState('edit'); // 'edit' | 'preview'

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  async function load() {
    setLoading(true);
    setError(null);
    const res = await getAdminSite();
    setLoading(false);
    if (res.ok) {
      setDraft(res.content || structuredClone(DEFAULT_SITE_CONTENT));
      setGalleryPhotos(res.gallery_photos || []);
      setMeta({
        published: res.published,
        version: res.version,
        updated_by: res.updated_by,
        updated_at: res.updated_at,
      });
    } else {
      setError(res);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function handleOpenRevisions() {
    const next = !showRevisions;
    setShowRevisions(next);
    if (next) {
      const res = await listSiteRevisions();
      if (res.ok) setRevisions(res.revisions || []);
    }
  }

  async function handleSave(e) {
    e?.preventDefault();
    setSaving(true);
    setBanner(null);
    const res = await publishAdminSite(draft);
    setSaving(false);
    if (res.ok) {
      setBanner({
        type: 'success',
        msg: `Published Homepage v${res.version}. Public visitors will see updates within ~60 seconds.`,
      });
      if (showRevisions) {
        const revRes = await listSiteRevisions();
        if (revRes.ok) setRevisions(revRes.revisions || []);
      }
      load();
    } else {
      setBanner({ type: 'error', err: res, msg: res.message || 'Could not publish homepage.' });
    }
  }

  async function handleRevert(version) {
    if (!window.confirm(`Revert homepage content to revision v${version}?`)) return;
    setSaving(true);
    const res = await revertAdminSite(version);
    setSaving(false);
    if (res.ok) {
      setBanner({
        type: 'success',
        msg: `Reverted to v${version} (published as v${res.version}).`,
      });
      const revRes = await listSiteRevisions();
      if (revRes.ok) setRevisions(revRes.revisions || []);
      load();
    } else {
      setBanner({ type: 'error', err: res, msg: res.message || 'Revert failed.' });
    }
  }

  async function handleResetDefaults() {
    const typed = window.prompt(
      'Reset homepage to empty neutral defaults? (A revision snapshot of current content is kept.)\n\nType RESET HOMEPAGE to confirm:',
    );
    if (typed !== 'RESET HOMEPAGE') return;

    setSaving(true);
    const res = await resetAdminSite();
    setSaving(false);
    if (res.ok) {
      setBanner({
        type: 'success',
        msg: `Homepage reset to neutral defaults (v${res.version}).`,
      });
      load();
    } else {
      setBanner({ type: 'error', err: res, msg: res.message || 'Reset failed.' });
    }
  }

  async function handleTogglePhoto(photo) {
    const next = !photo.show_on_homepage;
    const res = await toggleGalleryHomepagePhoto(photo.id, next);
    if (res.ok) {
      setGalleryPhotos((prev) =>
        prev.map((p) => (p.id === photo.id ? { ...p, show_on_homepage: next } : p)),
      );
    } else {
      setBanner({ type: 'error', err: res, msg: res.message || 'Failed to update photo flag.' });
    }
  }

  const previewDraft = useMemo(() => {
    const selectedPhotos = galleryPhotos
      .filter((p) => p.show_on_homepage)
      .map((p) => ({
        id: p.id,
        caption: p.title,
        url: p.full_path || p.thumb_path,
      }));
    return {
      ...draft,
      photos: selectedPhotos,
    };
  }, [draft, galleryPhotos]);

  if (loading) return <p className="loading-text">Loading homepage editor…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;

  return (
    <div className="stack">
      <div className="section-header" style={{ alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
        <div>
          <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Homepage Content</h2>
          <p className="text-muted" style={{ fontSize: '0.84rem', marginTop: 2 }}>
            {meta.published
              ? `Published v${meta.version} · Updated by ${meta.updated_by || 'admin'} (${fmtIst(meta.updated_at)})`
              : 'Not published yet — public visitors see neutral defaults until you Save & Publish.'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 38, padding: '6px 12px', fontSize: '0.84rem' }}
            onClick={() => setViewMode((m) => (m === 'edit' ? 'preview' : 'edit'))}
          >
            {viewMode === 'edit' ? '👁 Live preview' : '✎ Back to editor'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 38, padding: '6px 12px', fontSize: '0.84rem' }}
            onClick={handleOpenRevisions}
          >
            🕓 Revisions
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{ minHeight: 38, padding: '6px 16px', fontSize: '0.84rem' }}
            disabled={saving}
            onClick={handleSave}
          >
            {saving ? 'Publishing…' : 'Save & Publish'}
          </button>
        </div>
      </div>

      {banner &&
        (banner.type === 'error' ? (
          <ErrorBanner error={banner.err || banner.msg} />
        ) : (
          <div className={`banner banner-${banner.type}`} role="status">
            {banner.msg}
            <button
              type="button"
              className="btn-link"
              style={{ marginLeft: 8, fontSize: '0.8rem' }}
              onClick={() => setBanner(null)}
            >
              ✕
            </button>
          </div>
        ))}

      {/* Revisions drawer */}
      {showRevisions && (
        <div className="card stack-sm" aria-label="Homepage revision history">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '0.96rem', fontWeight: 700 }}>
              Recent Revisions (latest 20 kept)
            </h3>
            {admin.is_super && (
              <button
                type="button"
                className="btn btn-danger"
                style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }}
                disabled={saving}
                onClick={handleResetDefaults}
              >
                Reset to defaults
              </button>
            )}
          </div>

          {revisions.length === 0 ? (
            <p className="text-muted" style={{ fontSize: '0.84rem' }}>
              No published revisions yet.
            </p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Saved By</th>
                    <th>Saved At</th>
                    {admin.is_super && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {revisions.map((rev) => (
                    <tr key={rev.version}>
                      <td style={{ fontWeight: 700 }}>v{rev.version}</td>
                      <td>{rev.saved_by}</td>
                      <td style={{ fontSize: '0.8rem' }}>{fmtIst(rev.saved_at)}</td>
                      {admin.is_super && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ minHeight: 30, padding: '2px 10px', fontSize: '0.78rem' }}
                            disabled={saving || rev.version === meta.version}
                            onClick={() => handleRevert(rev.version)}
                          >
                            {rev.version === meta.version ? 'Current' : 'Revert'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {viewMode === 'preview' ? (
        <div
          className="card"
          style={{
            padding: 0,
            overflow: 'hidden',
            border: '2px solid var(--color-primary)',
          }}
          aria-label="Homepage live preview"
        >
          <div
            style={{
              background: 'var(--color-info-bg)',
              color: 'var(--color-info)',
              padding: '6px 12px',
              fontSize: '0.8rem',
              fontWeight: 700,
              borderBottom: '1px solid var(--color-border)',
            }}
          >
            LIVE PREVIEW (Draft — click “Save & Publish” to make public)
          </div>
          <Landing draftContent={previewDraft} previewMode={true} />
        </div>
      ) : (
        <form className="stack" onSubmit={handleSave} noValidate>
          {/* 1. Hero */}
          <div className="card stack-sm">
            <h3 style={{ fontWeight: 700 }}>1. Hero Banner</h3>
            <div className="form-group">
              <label className="form-label" htmlFor="hp-hero-title">
                Hero Title
              </label>
              <input
                id="hp-hero-title"
                type="text"
                className="form-input"
                maxLength={120}
                value={draft.hero.title}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, hero: { ...d.hero, title: e.target.value } }))
                }
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hp-hero-sub">
                Subtitle / Theme Tagline
              </label>
              <input
                id="hp-hero-sub"
                type="text"
                className="form-input"
                maxLength={240}
                value={draft.hero.subtitle}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, hero: { ...d.hero, subtitle: e.target.value } }))
                }
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hp-hero-btn">
                CTA Button Label
              </label>
              <input
                id="hp-hero-btn"
                type="text"
                className="form-input"
                maxLength={60}
                value={draft.hero.buttonLabel}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, hero: { ...d.hero, buttonLabel: e.target.value } }))
                }
              />
            </div>
          </div>

          {/* 2. Event & Venue */}
          <div className="card stack-sm">
            <h3 style={{ fontWeight: 700 }}>2. Event Details & Venue</h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <div className="form-group">
                <label className="form-label" htmlFor="hp-ev-name">
                  Display Event Name
                </label>
                <input
                  id="hp-ev-name"
                  type="text"
                  className="form-input"
                  maxLength={200}
                  value={draft.event.name}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, event: { ...d.event, name: e.target.value } }))
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="hp-ev-date">
                  Display Date
                </label>
                <input
                  id="hp-ev-date"
                  type="text"
                  className="form-input"
                  maxLength={40}
                  placeholder="YYYY-MM-DD or display date"
                  value={draft.event.date}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, event: { ...d.event, date: e.target.value } }))
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="hp-ev-time">
                  Time / Gate Hours
                </label>
                <input
                  id="hp-ev-time"
                  type="text"
                  className="form-input"
                  maxLength={80}
                  value={draft.event.time}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, event: { ...d.event, time: e.target.value } }))
                  }
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="hp-ev-venue">
                Venue Name
              </label>
              <input
                id="hp-ev-venue"
                type="text"
                className="form-input"
                maxLength={300}
                value={draft.event.venue}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, event: { ...d.event, venue: e.target.value } }))
                }
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hp-ev-addr">
                Address / Entry Instructions
              </label>
              <input
                id="hp-ev-addr"
                type="text"
                className="form-input"
                maxLength={400}
                value={draft.event.address}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, event: { ...d.event, address: e.target.value } }))
                }
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hp-ev-map">
                Maps URL (https:// only, optional)
              </label>
              <input
                id="hp-ev-map"
                type="url"
                className="form-input"
                maxLength={500}
                placeholder="https://maps.google.com/…"
                value={draft.event.mapUrl}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, event: { ...d.event, mapUrl: e.target.value } }))
                }
              />
            </div>
          </div>

          {/* 3. Announcements */}
          <div className="card stack-sm">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontWeight: 700 }}>
                3. Announcements ({draft.announcements.length} / 10)
              </h3>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                disabled={draft.announcements.length >= 10}
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    announcements: [
                      ...d.announcements,
                      { text: '', pinned: false, active: true, startsAt: '', endsAt: '' },
                    ],
                  }))
                }
              >
                + Add announcement
              </button>
            </div>
            <p className="text-muted" style={{ fontSize: '0.82rem' }}>
              Active announcements appear on both the public Landing page and the installed Home
              tab. Plain text only.
            </p>

            {draft.announcements.map((ann, idx) => (
              <div
                key={idx}
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 8,
                  padding: 10,
                  background: 'var(--color-surface)',
                }}
                className="stack-sm"
              >
                <input
                  type="text"
                  className="form-input"
                  maxLength={280}
                  placeholder="Announcement text"
                  aria-label={`Announcement ${idx + 1} text`}
                  value={ann.text}
                  onChange={(e) =>
                    setDraft((d) => {
                      const next = [...d.announcements];
                      next[idx] = { ...next[idx], text: e.target.value };
                      return { ...d, announcements: next };
                    })
                  }
                />
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', fontSize: '0.82rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(ann.active)}
                      onChange={(e) =>
                        setDraft((d) => {
                          const next = [...d.announcements];
                          next[idx] = { ...next[idx], active: e.target.checked };
                          return { ...d, announcements: next };
                        })
                      }
                    />
                    Active
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(ann.pinned)}
                      onChange={(e) =>
                        setDraft((d) => {
                          const next = [...d.announcements];
                          next[idx] = { ...next[idx], pinned: e.target.checked };
                          return { ...d, announcements: next };
                        })
                      }
                    />
                    Pinned
                  </label>

                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                    <button
                      type="button"
                      className="page-btn"
                      style={{ minHeight: 28, padding: '2px 8px' }}
                      disabled={idx === 0}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          announcements: moveItem(d.announcements, idx, -1),
                        }))
                      }
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="page-btn"
                      style={{ minHeight: 28, padding: '2px 8px' }}
                      disabled={idx === draft.announcements.length - 1}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          announcements: moveItem(d.announcements, idx, 1),
                        }))
                      }
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.76rem' }}
                      onClick={() =>
                        setDraft((d) => ({
                          ...d,
                          announcements: d.announcements.filter((_, i) => i !== idx),
                        }))
                      }
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* 4. Schedule Timeline */}
          <div className="card stack-sm">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontWeight: 700 }}>
                4. Schedule Timeline ({draft.timeline.length} / 20)
              </h3>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                disabled={draft.timeline.length >= 20}
                onClick={() =>
                  setDraft((d) => ({
                    ...d,
                    timeline: [...d.timeline, { time: '', title: '', description: '' }],
                  }))
                }
              >
                + Add schedule item
              </button>
            </div>

            {draft.timeline.map((item, idx) => (
              <div
                key={idx}
                style={{
                  border: '1px solid var(--color-border)',
                  borderRadius: 8,
                  padding: 10,
                  background: 'var(--color-surface)',
                }}
                className="stack-sm"
              >
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="form-input"
                    style={{ flex: '1 1 110px' }}
                    maxLength={40}
                    placeholder="Time"
                    aria-label={`Schedule item ${idx + 1} time`}
                    value={item.time}
                    onChange={(e) =>
                      setDraft((d) => {
                        const next = [...d.timeline];
                        next[idx] = { ...next[idx], time: e.target.value };
                        return { ...d, timeline: next };
                      })
                    }
                  />
                  <input
                    type="text"
                    className="form-input"
                    style={{ flex: '2 1 180px' }}
                    maxLength={140}
                    placeholder="Activity title"
                    aria-label={`Schedule item ${idx + 1} title`}
                    value={item.title}
                    onChange={(e) =>
                      setDraft((d) => {
                        const next = [...d.timeline];
                        next[idx] = { ...next[idx], title: e.target.value };
                        return { ...d, timeline: next };
                      })
                    }
                  />
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="text"
                    className="form-input"
                    style={{ flex: 1 }}
                    maxLength={300}
                    placeholder="Short description (optional)"
                    aria-label={`Schedule item ${idx + 1} description`}
                    value={item.description || ''}
                    onChange={(e) =>
                      setDraft((d) => {
                        const next = [...d.timeline];
                        next[idx] = { ...next[idx], description: e.target.value };
                        return { ...d, timeline: next };
                      })
                    }
                  />
                  <button
                    type="button"
                    className="page-btn"
                    style={{ minHeight: 32, padding: '2px 8px' }}
                    disabled={idx === 0}
                    onClick={() =>
                      setDraft((d) => ({ ...d, timeline: moveItem(d.timeline, idx, -1) }))
                    }
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="page-btn"
                    style={{ minHeight: 32, padding: '2px 8px' }}
                    disabled={idx === draft.timeline.length - 1}
                    onClick={() =>
                      setDraft((d) => ({ ...d, timeline: moveItem(d.timeline, idx, 1) }))
                    }
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    style={{ minHeight: 32, padding: '2px 8px', fontSize: '0.76rem' }}
                    onClick={() =>
                      setDraft((d) => ({
                        ...d,
                        timeline: d.timeline.filter((_, i) => i !== idx),
                      }))
                    }
                  >
                    ✕
                  </button>
                </div>
              </div>
            ))}
          </div>

          {/* 5. About & Contact */}
          <div className="card stack-sm">
            <h3 style={{ fontWeight: 700 }}>5. About, Contact & Footer</h3>
            <div className="form-group">
              <label className="form-label" htmlFor="hp-about">
                About Section (plain text)
              </label>
              <textarea
                id="hp-about"
                rows={4}
                className="form-input"
                maxLength={2000}
                value={draft.about}
                onChange={(e) => setDraft((d) => ({ ...d, about: e.target.value }))}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <div className="form-group">
                <label className="form-label" htmlFor="hp-phone">
                  Contact Phone
                </label>
                <input
                  id="hp-phone"
                  type="text"
                  className="form-input"
                  maxLength={40}
                  value={draft.contact.phone}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, contact: { ...d.contact, phone: e.target.value } }))
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="hp-email">
                  Contact Email
                </label>
                <input
                  id="hp-email"
                  type="email"
                  className="form-input"
                  maxLength={120}
                  value={draft.contact.email}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, contact: { ...d.contact, email: e.target.value } }))
                  }
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="hp-ig">
                  Instagram URL (https://)
                </label>
                <input
                  id="hp-ig"
                  type="url"
                  className="form-input"
                  maxLength={300}
                  placeholder="https://instagram.com/…"
                  value={draft.contact.instagramUrl}
                  onChange={(e) =>
                    setDraft((d) => ({
                      ...d,
                      contact: { ...d.contact, instagramUrl: e.target.value },
                    }))
                  }
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="hp-footer">
                Footer Note
              </label>
              <input
                id="hp-footer"
                type="text"
                className="form-input"
                maxLength={240}
                value={draft.footerText}
                onChange={(e) => setDraft((d) => ({ ...d, footerText: e.target.value }))}
              />
            </div>
          </div>

          {/* 6. Homepage Highlight Photos */}
          <div className="card stack-sm">
            <h3 style={{ fontWeight: 700 }}>6. Homepage Highlight Photos</h3>
            <p className="text-muted" style={{ fontSize: '0.82rem' }}>
              Select uploaded Gallery photos to feature on the public Landing page (saves
              immediately when toggled).
            </p>
            {galleryPhotos.length === 0 ? (
              <p className="text-muted" style={{ fontSize: '0.84rem' }}>
                No photos uploaded yet (upload photos under <strong>Add</strong>).
              </p>
            ) : (
              <div className="gallery-admin-grid">
                {galleryPhotos.map((p) => (
                  <label
                    key={p.id}
                    className="gallery-admin-item"
                    style={{ cursor: 'pointer', paddingBottom: 6 }}
                  >
                    <img src={p.thumb_path} alt={p.title} loading="lazy" />
                    <div style={{ padding: '6px 8px', fontSize: '0.8rem', display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        type="checkbox"
                        checked={Boolean(p.show_on_homepage)}
                        onChange={() => handleTogglePhoto(p)}
                      />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.title}
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>

          <button type="submit" className="btn btn-primary btn-full" disabled={saving}>
            {saving ? 'Publishing…' : 'Save & Publish Homepage'}
          </button>
        </form>
      )}
    </div>
  );
}
