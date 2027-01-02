import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  adminDashboard,
  downloadBackup,
  startNewEvent,
  toggleRegistration,
  updateEventDetails,
} from '../lib/api.js';
import { formatDisplayDate } from '../lib/dateFormat.js';
import { useAdmin } from './AdminApp.jsx';

function EditEventModal({ event, onClose, onSaved }) {
  const [name, setName] = useState(event.name || '');
  const [date, setDate] = useState(event.event_date || '');
  const [venue, setVenue] = useState(event.venue || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !date || !venue.trim()) {
      setError('Name, date, and venue are required.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Date must be YYYY-MM-DD.');
      return;
    }
    setSaving(true);
    const res = await updateEventDetails(event.id, {
      name: name.trim(),
      event_date: date,
      venue: venue.trim(),
    });
    setSaving(false);
    if (res.ok) onSaved();
    else setError(res.message || 'Failed to update event details.');
  }

  return (
    <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Edit event details">
      <div className="confirm-box" style={{ maxWidth: 440 }}>
        <h3>Edit event details</h3>
        <p style={{ fontSize: '0.88rem', color: 'var(--color-text-muted)', marginBottom: 12 }}>
          Updates the active event’s name, date, and venue without archiving registrations.
        </p>

        {error && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        <form className="stack-sm" onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label className="form-label" htmlFor="ed-name">
              Event name
            </label>
            <input
              id="ed-name"
              type="text"
              className="form-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ed-date">
              Event date (YYYY-MM-DD)
            </label>
            <input
              id="ed-date"
              type="date"
              className="form-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ed-venue">
              Venue
            </label>
            <input
              id="ed-venue"
              type="text"
              className="form-input"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              maxLength={300}
            />
          </div>
          <div className="confirm-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function NewEventModal({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [venue, setVenue] = useState('');
  const [limit, setLimit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !date || !venue.trim() || !limit) {
      setError('All fields are required.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Date must be YYYY-MM-DD.');
      return;
    }
    const n = parseInt(limit, 10);
    if (!n || n < 1) {
      setError('Pass limit must be a positive number.');
      return;
    }

    if (
      !window.confirm(
        `Start a new event?\n\nName: ${name}\nDate: ${date}\nVenue: ${venue}\nLimit: ${n}\n\nThe current event will be archived. This cannot be undone.`,
      )
    ) {
      return;
    }

    setSaving(true);
    const res = await startNewEvent({
      name: name.trim(),
      event_date: date,
      venue: venue.trim(),
      pass_limit: n,
    });
    setSaving(false);
    if (res.ok) onCreated();
    else setError(res.message || 'Failed to create event.');
  }

  return (
    <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Start new event">
      <div className="confirm-box" style={{ maxWidth: 440 }}>
        <h3>Start new event</h3>
        <p style={{ fontSize: '0.88rem', color: 'var(--color-text-muted)', marginBottom: 12 }}>
          The current event will be archived. Old data stays exportable. Registration will be
          closed on the new event — open it when ready.
        </p>

        {error && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            {error}
          </div>
        )}

        <form className="stack-sm" onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-name">
              Event name
            </label>
            <input
              id="ne-name"
              type="text"
              className="form-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={200}
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-date">
              Event date (YYYY-MM-DD)
            </label>
            <input
              id="ne-date"
              type="date"
              className="form-input"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-venue">
              Venue
            </label>
            <input
              id="ne-venue"
              type="text"
              className="form-input"
              value={venue}
              onChange={(e) => setVenue(e.target.value)}
              maxLength={300}
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-limit">
              Pass limit
            </label>
            <input
              id="ne-limit"
              type="number"
              className="form-input"
              value={limit}
              onChange={(e) => setLimit(e.target.value)}
              min={1}
            />
          </div>
          <div className="confirm-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating…' : 'Create event'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function Dashboard({ onNavigate }) {
  const admin = useAdmin();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [toggling, setToggling] = useState(false);
  const [showNewEvt, setShowNewEvt] = useState(false);
  const [showEditEvt, setShowEditEvt] = useState(false);

  async function load() {
    setError(null);
    const res = await adminDashboard();
    if (res.ok) setData(res);
    else setError(res);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleToggle() {
    if (!data) return;
    setToggling(true);
    setActionError(null);
    const next = !data.event.registration_open;
    const res = await toggleRegistration(data.event.id, next);
    setToggling(false);
    if (res.ok) {
      setData((d) => ({
        ...d,
        event: { ...d.event, registration_open: next },
        checklist: d.checklist
          ? { ...d.checklist, registration_open: { ok: next } }
          : d.checklist,
      }));
    } else {
      setActionError(res);
    }
  }

  function handleBackup() {
    const url = downloadBackup();
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    a.click();
  }

  if (error) return <ErrorBanner error={error} onRetry={load} />;
  if (!data) return <p className="loading-text">Loading…</p>;

  const c = data.counters;
  const missingMigrations =
    data.schema && !data.schema.schema_ok
      ? Array.isArray(data.schema.migrations) && data.schema.migrations.length > 0
        ? data.schema.migrations.filter((m) => !m.ok)
        : (data.schema.missing || []).map((id) => ({
            id,
            file: `backend/db/migrations/${id}_*.sql`,
          }))
      : [];

  return (
    <div>
      {missingMigrations.length > 0 && (
        <div
          className="banner banner-waiting"
          role="alert"
          data-testid="schema-behind-banner"
          style={{ marginBottom: 14 }}
        >
          <strong>
            Database is behind: run migration {missingMigrations.map((m) => m.id).join(', ')}
          </strong>
          <div style={{ fontSize: '0.8rem', marginTop: 4 }}>
            Paste and execute{' '}
            {missingMigrations.map((m) => m.file).join(', ')} in the Supabase SQL Editor, or run{' '}
            <code>npm run db:check</code> for full details.
          </div>
        </div>
      )}

      <ErrorBanner error={actionError} style={{ marginBottom: 12 }} />

      {showEditEvt && (
        <EditEventModal
          event={data.event}
          onClose={() => setShowEditEvt(false)}
          onSaved={() => {
            setShowEditEvt(false);
            load();
          }}
        />
      )}

      {showNewEvt && (
        <NewEventModal
          onClose={() => setShowNewEvt(false)}
          onCreated={() => {
            setShowNewEvt(false);
            load();
          }}
        />
      )}

      <div className="section-header" style={{ alignItems: 'flex-start' }}>
        <div>
          <h2>{data.event.name}</h2>
          <p className="text-muted" style={{ fontSize: '0.84rem', marginTop: 2 }}>
            {data.event.event_date ? `📅 ${formatDisplayDate(data.event.event_date)}` : ''}
            {data.event.venue ? `  ·  📍 ${data.event.venue}` : ''}
          </p>
        </div>
        {admin.is_super && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary"
              style={{ padding: '8px 14px', fontSize: '0.85rem' }}
              onClick={() => setShowEditEvt(true)}
            >
              ✎ Edit details
            </button>
            <button
              className="btn btn-secondary"
              style={{ padding: '8px 14px', fontSize: '0.85rem' }}
              onClick={() => setShowNewEvt(true)}
            >
              + New event
            </button>
          </div>
        )}
      </div>

      <div className="counter-grid">
        {[
          { label: 'Registered', value: c.registered },
          { label: 'Passes issued', value: c.confirmed },
          { label: 'Waiting', value: c.waiting },
          { label: 'Attended', value: c.attended },
          { label: 'Limit', value: c.limit },
        ].map((item) => (
          <div className="counter-card" key={item.label}>
            <div className="counter-value">{item.value}</div>
            <div className="counter-label">{item.label}</div>
          </div>
        ))}
      </div>

      {data.checklist && (
        <div className="card" style={{ marginTop: 14 }} aria-label="Setup checklist">
          <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: 10 }}>Setup checklist</h3>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }}>
            {[
              {
                key: 'event_details',
                label: 'Event details configured',
                ok: data.checklist.event_details.ok,
                note: data.checklist.event_details.detail,
              },
              {
                key: 'branches_added',
                label: 'Branches added',
                ok: data.checklist.branches_added.ok,
                note: `${data.checklist.branches_added.count} active`,
              },
              {
                key: 'roll_data_uploaded',
                label: 'Roll data uploaded',
                ok: data.checklist.roll_data_uploaded.ok,
                note:
                  data.checklist.roll_data_uploaded.per_branch.length > 0
                    ? `${data.checklist.roll_data_uploaded.total} total (${data.checklist.roll_data_uploaded.per_branch
                        .map((b) => `${b.name}: ${b.roll_count}`)
                        .join(', ')}${
                        data.checklist.roll_data_uploaded.unassigned > 0
                          ? `, Unassigned: ${data.checklist.roll_data_uploaded.unassigned}`
                          : ''
                      })`
                    : `${data.checklist.roll_data_uploaded.total} total`,
              },
              {
                key: 'pass_limit_set',
                label: 'Pass limit set',
                ok: data.checklist.pass_limit_set.ok,
                note: `Limit: ${data.checklist.pass_limit_set.limit}`,
              },
              {
                key: 'homepage_published',
                label: 'Homepage published',
                ok: data.checklist.homepage_published.ok,
                note: data.checklist.homepage_published.ok ? 'Published' : 'Using default shell',
              },
              {
                key: 'photo_frame_added',
                label: 'At least one photo frame',
                ok: data.checklist.photo_frame_added.ok,
                note: `${data.checklist.photo_frame_added.count} active`,
              },
              {
                key: 'drive_links',
                label: 'Event Photo Drive links (optional)',
                ok: data.checklist.drive_links.ok,
                optional: true,
                note: [
                  data.checklist.drive_links.upload_set ? 'Upload set' : 'Upload unset',
                  data.checklist.drive_links.main_set ? 'Official set' : 'Official unset',
                ].join(' · '),
              },
              {
                key: 'registration_open',
                label: 'Registration open',
                ok: data.checklist.registration_open.ok,
                note: data.checklist.registration_open.ok ? 'Open' : 'Closed',
              },
            ].map((row) => {
              const badgeBg = row.ok
                ? 'var(--color-success-bg)'
                : row.optional
                  ? 'var(--color-surface)'
                  : 'var(--color-error-bg)';
              const badgeColor = row.ok
                ? 'var(--color-success)'
                : row.optional
                  ? 'var(--color-text-muted)'
                  : 'var(--color-error)';
              const badgeText = row.ok ? '✓ Ready' : row.optional ? '○ Optional' : '✗ Pending';

              return (
                <li
                  key={row.key}
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--color-border)',
                    fontSize: '0.86rem',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{row.label}</div>
                    <div
                      style={{
                        color: 'var(--color-text-muted)',
                        fontSize: '0.78rem',
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {row.note}
                    </div>
                  </div>
                  <span
                    style={{
                      flexShrink: 0,
                      padding: '2px 8px',
                      borderRadius: 999,
                      fontWeight: 700,
                      fontSize: '0.76rem',
                      background: badgeBg,
                      color: badgeColor,
                    }}
                  >
                    {badgeText}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <hr className="divider" />

      <div className="card" style={{ marginBottom: 12 }}>
        <div className="toggle-row">
          <span className="toggle-label">Registration</span>
          <span className={`toggle-status ${data.event.registration_open ? 'open' : 'closed'}`}>
            {data.event.registration_open ? '● Open' : '● Closed'}
          </span>
          <button
            className={`btn ${data.event.registration_open ? 'btn-danger' : 'btn-primary'}`}
            style={{ marginLeft: 'auto' }}
            onClick={handleToggle}
            disabled={toggling}
          >
            {toggling ? 'Updating…' : data.event.registration_open ? 'Close' : 'Open'}
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button
          className="btn btn-primary"
          onClick={() => onNavigate?.('scanner')}
          style={{ flex: 1, minWidth: 140 }}
        >
          📷 Open scanner
        </button>
        <button
          className="btn btn-secondary"
          onClick={handleBackup}
          style={{ flex: 1, minWidth: 140 }}
        >
          ⬇ Download backup
        </button>
      </div>
    </div>
  );
}
