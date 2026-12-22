import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { recover } from '../lib/api.js';
import { savePass } from '../lib/pass.js';
import { getConfig } from '../lib/api.js';
import { useEffect } from 'react';

const CODE_MESSAGES = {
  NAME_MISMATCH:   'Name does not match our records. Please check the spelling.',
  ROLL_NOT_FOUND:  'Roll no. not found. Check your ID card.',
  NOT_REGISTERED:  'No registration found for this roll number.',
  NO_MASTER_NAME:  'Contact the committee desk to reset your pass.',
  RECOVER_LOCKED:  'Too many wrong attempts. Please wait 15 minutes and try again.',
  NETWORK_ERROR:   'No network. Check your connection and try again.',
};

export default function Recover() {
  const navigate = useNavigate();

  const [eventId,    setEventId]    = useState(null);
  const [roll,       setRoll]       = useState('');
  const [name,       setName]       = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error,      setError]      = useState(null);
  const [fieldErr,   setFieldErr]   = useState({});

  // We need the active event_id
  useEffect(() => {
    getConfig().then(res => {
      if (res.ok) setEventId(res.event.id);
    });
  }, []);

  function validate() {
    const errs = {};
    const r = roll.trim().replace(/\s+/g, '').toUpperCase();
    if (!r)                              errs.roll = 'Roll number is required.';
    else if (r.length < 3 || r.length > 12) errs.roll = 'Roll number must be 3–12 characters.';
    else if (!/^[A-Z0-9]+$/.test(r))    errs.roll = 'Roll number may only contain letters and digits.';
    if (!name.trim())                    errs.name = 'Name is required.';
    return errs;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    const errs = validate();
    setFieldErr(errs);
    if (Object.keys(errs).length) return;
    if (!eventId) { setError({ message: 'Event not loaded. Please try again.' }); return; }

    setSubmitting(true);
    const res = await recover({ roll_no: roll, name, event_id: eventId });
    setSubmitting(false);

    if (res.ok) {
      savePass({
        token:  res.pass_token,
        name:   res.name,
        roll:   res.roll_no,
        branch: res.branch,
        status: res.status,
      });
      navigate('/pass', { replace: true });
      return;
    }

    const msg = CODE_MESSAGES[res.code] ?? (res.message || 'Something went wrong. Please try again.');
    setError({ code: res.code, message: msg });
  }

  return (
    <div className="page">
      {/* Top bar */}
      <header className="topbar">
        <span className="topbar-title">Get My Pass Back</span>
        <Link to="/home" className="topbar-icon" aria-label="Back to home">←</Link>
      </header>

      <main style={{ flex: 1 }}>
        <form
          className="p-6 stack"
          style={{ maxWidth: 480, margin: '0 auto' }}
          onSubmit={handleSubmit}
          noValidate
          aria-label="Recover pass form"
        >
          <p style={{ color: 'var(--color-text-muted)', fontSize: '0.95rem' }}>
            Enter your roll number and the name you used when registering.
            We will restore your pass if they match our records.
          </p>

          {/* Error banner */}
          {error && (
            <div
              className={`banner ${error.code === 'NO_MASTER_NAME' ? 'banner-info' : 'banner-error'}`}
              role="alert"
            >
              {error.message}
            </div>
          )}

          {/* Roll no. */}
          <div className="form-group">
            <label className="form-label" htmlFor="rec-roll">Roll Number</label>
            <input
              id="rec-roll"
              type="text"
              className={`form-input${fieldErr.roll ? ' error' : ''}`}
              value={roll}
              onChange={e => { setRoll(e.target.value); setFieldErr(p => ({ ...p, roll: '' })); }}
              placeholder="e.g. 123456"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={12}
              aria-required="true"
              aria-describedby={fieldErr.roll ? 'err-rec-roll' : 'roll-hint'}
            />
            <span id="roll-hint" className="roll-notice">
              Type your full roll no. as mentioned on your ID card
            </span>
            {fieldErr.roll && <span id="err-rec-roll" className="form-hint" style={{ color: 'var(--color-error)' }}>{fieldErr.roll}</span>}
          </div>

          {/* Name */}
          <div className="form-group">
            <label className="form-label" htmlFor="rec-name">Full Name</label>
            <input
              id="rec-name"
              type="text"
              className={`form-input${fieldErr.name ? ' error' : ''}`}
              value={name}
              onChange={e => { setName(e.target.value); setFieldErr(p => ({ ...p, name: '' })); }}
              placeholder="As you registered"
              autoComplete="name"
              maxLength={120}
              aria-required="true"
              aria-describedby={fieldErr.name ? 'err-rec-name' : undefined}
            />
            {fieldErr.name && <span id="err-rec-name" className="form-hint" style={{ color: 'var(--color-error)' }}>{fieldErr.name}</span>}
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-full"
            disabled={submitting || !eventId}
            aria-busy={submitting}
          >
            {submitting ? 'Checking…' : 'Restore my pass'}
          </button>

          <p className="text-muted text-center" style={{ fontSize: '0.82rem' }}>
            If your name is not in our records, please visit the committee desk.
          </p>
        </form>
      </main>
    </div>
  );
}
