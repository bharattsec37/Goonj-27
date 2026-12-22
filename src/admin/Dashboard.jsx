import { useEffect, useState } from 'react';
import { adminDashboard, toggleRegistration, startNewEvent, downloadBackup } from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';

// ── New event modal (super only, A7) ─────────────────────────
function NewEventModal({ onClose, onCreated }) {
  const [name,      setName]      = useState('');
  const [date,      setDate]      = useState('');
  const [venue,     setVenue]     = useState('');
  const [limit,     setLimit]     = useState('');
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !date || !venue.trim() || !limit) {
      setError('All fields are required.'); return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Date must be YYYY-MM-DD.'); return;
    }
    const n = parseInt(limit, 10);
    if (!n || n < 1) { setError('Pass limit must be a positive number.'); return; }

    if (!window.confirm(
      `Start a new event?\n\nName: ${name}\nDate: ${date}\nVenue: ${venue}\nLimit: ${n}\n\nThe current event will be archived. This cannot be undone.`
    )) return;

    setSaving(true);
    const res = await startNewEvent({ name: name.trim(), event_date: date, venue: venue.trim(), pass_limit: n });
    setSaving(false);
    if (res.ok) onCreated();
    else setError(res.message || 'Failed to create event.');
  }

  return (
    <div className="confirm-overlay" role="dialog" aria-modal="true" aria-label="Start new event">
      <div className="confirm-box" style={{ maxWidth: 440 }}>
        <h3>Start new event</h3>
        <p style={{ fontSize: '0.88rem', color: 'var(--color-text-muted)', marginBottom: 12 }}>
          The current event will be archived. Old data stays exportable.
          Registration will be closed on the new event — open it when ready.
        </p>

        {error && <div className="banner banner-error" style={{ marginBottom: 12 }}>{error}</div>}

        <form className="stack-sm" onSubmit={handleSubmit} noValidate>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-name">Event name</label>
            <input id="ne-name" type="text" className="form-input" value={name}
              onChange={e => setName(e.target.value)} maxLength={200} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-date">Event date (YYYY-MM-DD)</label>
            <input id="ne-date" type="date" className="form-input" value={date}
              onChange={e => setDate(e.target.value)} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-venue">Venue</label>
            <input id="ne-venue" type="text" className="form-input" value={venue}
              onChange={e => setVenue(e.target.value)} maxLength={300} />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="ne-limit">Pass limit</label>
            <input id="ne-limit" type="number" className="form-input" value={limit}
              onChange={e => setLimit(e.target.value)} min={1} />
          </div>
          <div className="confirm-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Creating…' : 'Create event'}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Dashboard ────────────────────────────────────────────────
export default function Dashboard({ onNavigate }) {
  const admin = useAdmin();
  const [data,       setData]       = useState(null);
  const [error,      setError]      = useState(null);
  const [toggling,   setToggling]   = useState(false);
  const [showNewEvt, setShowNewEvt] = useState(false);

  async function load() {
    const res = await adminDashboard();
    if (res.ok) setData(res);
    else setError(res.message || 'Failed to load dashboard.');
  }

  useEffect(() => { load(); }, []);

  async function handleToggle() {
    if (!data) return;
    setToggling(true);
    const next = !data.event.registration_open;
    const res = await toggleRegistration(data.event.id, next);
    setToggling(false);
    if (res.ok) setData(d => ({ ...d, event: { ...d.event, registration_open: next } }));
    else alert(res.message || 'Failed to update.');
  }

  function handleBackup() {
    const url = downloadBackup();
    const a = document.createElement('a'); a.href = url; a.download = ''; a.click();
  }

  if (error) return <div className="banner banner-error" role="alert">{error}</div>;
  if (!data)  return <p className="loading-text">Loading…</p>;

  const c = data.counters;

  return (
    <div>
      {showNewEvt && (
        <NewEventModal
          onClose={() => setShowNewEvt(false)}
          onCreated={() => { setShowNewEvt(false); load(); }}
        />
      )}

      <div className="section-header">
        <h2>{data.event.name}</h2>
        {admin.is_super && (
          <button className="btn btn-secondary" style={{ padding: '8px 14px', fontSize: '0.85rem' }}
            onClick={() => setShowNewEvt(true)}>
            + New event
          </button>
        )}
      </div>

      {/* Counters */}
      <div className="counter-grid">
        {[
          { label: 'Registered',    value: c.registered },
          { label: 'Passes issued', value: c.confirmed  },
          { label: 'Waiting',       value: c.waiting    },
          { label: 'Attended',      value: c.attended   },
          { label: 'Limit',         value: c.limit      },
        ].map(item => (
          <div className="counter-card" key={item.label}>
            <div className="counter-value">{item.value}</div>
            <div className="counter-label">{item.label}</div>
          </div>
        ))}
      </div>

      <hr className="divider" />

      {/* Registration toggle */}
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

      {/* Quick actions */}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" onClick={() => onNavigate?.('scanner')}
          style={{ flex: 1, minWidth: 140 }}>
          📷 Open scanner
        </button>
        <button className="btn btn-secondary" onClick={handleBackup}
          style={{ flex: 1, minWidth: 140 }}>
          ⬇ Download backup
        </button>
      </div>
    </div>
  );
}
