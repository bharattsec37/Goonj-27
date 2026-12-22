import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { getConfig, register } from '../lib/api.js';
import { savePass, loadPass } from '../lib/pass.js';
import { landing } from '../content/landing.js';

// Human-readable messages for every error code the server returns
const ERROR_MESSAGES = {
  ROLL_NOT_FOUND:      'Roll no. not found. Check your ID card or contact the committee.',
  ALREADY_REGISTERED:  'This roll number is already registered.',
  REGISTRATION_CLOSED: 'Registration is currently closed. Please check back later.',
  VALIDATION_ERROR:    null, // shown as-is from the server
  NETWORK_ERROR:       'No network. Check your connection and try again.',
};

export default function Audience() {
  const navigate = useNavigate();

  const [config,     setConfig]     = useState(null);
  const [configErr,  setConfigErr]  = useState(null);

  const [name,       setName]       = useState('');
  const [branch,     setBranch]     = useState('');
  const [roll,       setRoll]       = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error,      setError]      = useState(null);  // { code, message }
  const [fieldErr,   setFieldErr]   = useState({});    // per-field errors

  // If a pass already exists in localStorage, go straight to the pass screen
  useEffect(() => {
    const saved = loadPass();
    if (saved) navigate('/pass', { replace: true });
  }, [navigate]);

  // Load active event config (branches, venue)
  useEffect(() => {
    getConfig().then(res => {
      if (res.ok) {
        setConfig(res);
        if (res.branches.length > 0) setBranch(String(res.branches[0].id));
      } else {
        setConfigErr(res.message || 'Could not load event information.');
      }
    });
  }, []);

  function validate() {
    const errs = {};
    if (!name.trim())   errs.name   = 'Name is required.';
    if (!branch)        errs.branch = 'Please select your branch.';
    const r = roll.trim().replace(/\s+/g, '').toUpperCase();
    if (!r)             errs.roll = 'Roll number is required.';
    else if (r.length < 3 || r.length > 12) errs.roll = 'Roll number must be 3–12 characters.';
    else if (!/^[A-Z0-9]+$/.test(r))        errs.roll = 'Roll number may only contain letters and digits.';
    return errs;
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    const errs = validate();
    setFieldErr(errs);
    if (Object.keys(errs).length) return;

    setSubmitting(true);
    const res = await register({
      event_id: config.event.id,
      name:     name.trim(),
      branch:   config.branches.find(b => String(b.id) === branch)?.name || branch,
      roll_no:  roll,
    });
    setSubmitting(false);

    if (res.ok) {
      savePass({
        token:  res.pass_token,
        name:   name.trim(),
        roll:   roll.trim().replace(/\s+/g, '').toUpperCase(),
        branch: config.branches.find(b => String(b.id) === branch)?.name || branch,
        status: res.status,
      });
      navigate('/pass');
      return;
    }

    // Show friendly errors — keep typed values
    const msg = ERROR_MESSAGES[res.code] ?? (res.message || 'Something went wrong. Please try again.');
    setError({ code: res.code, message: msg });
  }

  if (configErr) {
    return (
      <div className="p-6">
        <div className="banner banner-error" role="alert">{configErr}</div>
        <button className="btn btn-secondary mt-4" onClick={() => window.location.reload()}>
          Retry
        </button>
      </div>
    );
  }

  if (!config) {
    return <p className="loading-text">Loading…</p>;
  }

  return (
    <div>
      {/* Previous event photos (horizontal scroll) */}
      {landing.photos.length > 0 && (
        <div className="audience-photos" aria-hidden="true">
          {landing.photos.slice(0, 5).map(f => (
            <img key={f} src={`/photos/${f}`} alt="" loading="lazy" width={140} height={100} />
          ))}
        </div>
      )}

      {/* Venue mini card */}
      <div className="venue-mini">
        <strong>📍 {config.event.venue}</strong>
        {landing.venue.note && <span style={{ display: 'block', marginTop: 2 }}>{landing.venue.note}</span>}
      </div>

      {/* Registration form */}
      <form
        className="p-4 stack"
        onSubmit={handleSubmit}
        noValidate
        aria-label="Registration form"
      >
        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-primary)' }}>
          Register for {config.event.name}
        </h2>

        {/* Global error banner */}
        {error && (
          <div className="banner banner-error" role="alert">
            {error.message}
            {error.code === 'ALREADY_REGISTERED' && (
              <> {' '}
                <a href="/recover" style={{ color: 'var(--color-error)', fontWeight: 700 }}>
                  Get my pass back →
                </a>
              </>
            )}
          </div>
        )}

        {/* Name */}
        <div className="form-group">
          <label className="form-label" htmlFor="reg-name">Full Name</label>
          <input
            id="reg-name"
            type="text"
            className={`form-input${fieldErr.name ? ' error' : ''}`}
            value={name}
            onChange={e => { setName(e.target.value); setFieldErr(p => ({ ...p, name: '' })); }}
            placeholder="e.g. Priya Sharma"
            autoComplete="name"
            maxLength={120}
            aria-describedby={fieldErr.name ? 'err-name' : undefined}
            aria-required="true"
          />
          {fieldErr.name && <span id="err-name" className="form-hint" style={{ color: 'var(--color-error)' }}>{fieldErr.name}</span>}
        </div>

        {/* Branch */}
        <div className="form-group">
          <label className="form-label" htmlFor="reg-branch">Branch</label>
          <select
            id="reg-branch"
            className={`form-select${fieldErr.branch ? ' error' : ''}`}
            value={branch}
            onChange={e => { setBranch(e.target.value); setFieldErr(p => ({ ...p, branch: '' })); }}
            aria-required="true"
            aria-describedby={fieldErr.branch ? 'err-branch' : undefined}
          >
            {config.branches.map(b => (
              <option key={b.id} value={String(b.id)}>{b.name}</option>
            ))}
          </select>
          {fieldErr.branch && <span id="err-branch" className="form-hint" style={{ color: 'var(--color-error)' }}>{fieldErr.branch}</span>}
        </div>

        {/* Roll no. */}
        <div className="form-group">
          <label className="form-label" htmlFor="reg-roll">Roll Number</label>
          <div className="roll-field">
            <input
              id="reg-roll"
              type="text"
              className={`form-input${fieldErr.roll ? ' error' : ''}`}
              value={roll}
              onChange={e => { setRoll(e.target.value); setFieldErr(p => ({ ...p, roll: '' })); }}
              placeholder="e.g. 123456"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={12}
              aria-required="true"
              aria-describedby="roll-notice err-roll"
            />
            <span id="roll-notice" className="roll-notice">
              Type your full roll no. as mentioned on your ID card
            </span>
            {fieldErr.roll && <span id="err-roll" className="form-hint" style={{ color: 'var(--color-error)' }}>{fieldErr.roll}</span>}
          </div>
        </div>

        {/* Submit */}
        <button
          type="submit"
          className="btn btn-primary btn-full"
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? 'Please wait…' : 'Generate your pass'}
        </button>

        <p className="text-muted text-center" style={{ fontSize: '0.82rem' }}>
          Already registered?{' '}
          <a href="/recover">Get my pass back</a>
        </p>
      </form>
    </div>
  );
}
