import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { getConfig, getPublicSite, register } from '../lib/api.js';
import { formatDisplayDate } from '../lib/dateFormat.js';
import { loadPass, savePass } from '../lib/pass.js';

const ERROR_MESSAGES = {
  ROLL_NOT_FOUND: 'Roll no. not found. Check your ID card or contact the committee.',
  ROLL_BRANCH_MISMATCH:
    'Roll number does not belong to the selected branch. Check your branch or contact the committee.',
  ALREADY_REGISTERED: 'This roll number is already registered.',
  REGISTRATION_CLOSED: 'Registration is currently closed. Please check back later.',
  INVALID_BRANCH: 'Selected branch is no longer active. Reload and pick another branch.',
};

export default function Audience() {
  const navigate = useNavigate();

  const [config, setConfig] = useState(null);
  const [configErr, setConfigErr] = useState(null);
  const [announcements, setAnnouncements] = useState([]);

  const [name, setName] = useState('');
  const [branch, setBranch] = useState('');
  const [roll, setRoll] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [fieldErr, setFieldErr] = useState({});

  useEffect(() => {
    const saved = loadPass();
    if (saved) navigate('/pass', { replace: true });
  }, [navigate]);

  const loadEventConfig = useCallback(async () => {
    setConfigErr(null);
    const siteRes = await getPublicSite();
    if (siteRes.ok && siteRes.event && Array.isArray(siteRes.branches)) {
      setConfig({ ok: true, event: siteRes.event, branches: siteRes.branches });
      setBranch((prev) =>
        prev || (siteRes.branches.length > 0 ? String(siteRes.branches[0].id) : ''),
      );
      if (Array.isArray(siteRes.announcements)) {
        setAnnouncements(siteRes.announcements);
      }
      return;
    }

    if (siteRes.ok && Array.isArray(siteRes.announcements)) {
      setAnnouncements(siteRes.announcements);
    }

    const cfgRes = await getConfig();
    if (cfgRes.ok) {
      setConfig(cfgRes);
      setBranch((prev) =>
        prev || (cfgRes.branches.length > 0 ? String(cfgRes.branches[0].id) : ''),
      );
    } else {
      setConfigErr(cfgRes);
    }
  }, []);

  useEffect(() => {
    loadEventConfig();
  }, [loadEventConfig]);

  function validate() {
    const errs = {};
    if (!name.trim()) errs.name = 'Name is required.';
    if (!branch) errs.branch = 'Please select your branch.';
    const r = roll.trim().replace(/\s+/g, '').toUpperCase();
    if (!r) errs.roll = 'Roll number is required.';
    else if (r.length < 3 || r.length > 12) errs.roll = 'Roll number must be 3–12 characters.';
    else if (!/^[A-Z0-9]+$/.test(r)) errs.roll = 'Roll number may only contain letters and digits.';
    return errs;
  }

  async function submitRegistration() {
    setError(null);
    const errs = validate();
    setFieldErr(errs);
    if (Object.keys(errs).length) return;

    const branchName = config.branches.find((b) => String(b.id) === branch)?.name || branch;
    setSubmitting(true);
    const res = await register({
      event_id: config.event.id,
      name: name.trim(),
      branch: branchName,
      roll_no: roll,
    });
    setSubmitting(false);

    if (res.ok) {
      savePass({
        token: res.pass_token,
        name: name.trim(),
        roll: roll.trim().replace(/\s+/g, '').toUpperCase(),
        branch: branchName,
        status: res.status,
        eventName: config.event.name,
      });
      navigate('/pass');
      return;
    }

    const message = ERROR_MESSAGES[res.code] ?? res.message ?? 'Something went wrong. Please try again.';
    setError({ ...res, message });
  }

  function handleSubmit(e) {
    e.preventDefault();
    submitRegistration();
  }

  if (configErr) {
    return (
      <div className="p-6">
        <ErrorBanner error={configErr} onRetry={loadEventConfig} />
      </div>
    );
  }

  if (!config) {
    return <p className="loading-text">Loading…</p>;
  }

  return (
    <div>
      {announcements.length > 0 && (
        <div className="p-4 stack-sm" style={{ paddingBottom: 0 }}>
          {announcements.map((item, idx) => (
            <div key={idx} className="banner banner-waiting" role="status">
              {item.pinned ? <strong>📌 </strong> : null}
              {item.text}
            </div>
          ))}
        </div>
      )}
      {((config.event.venue && config.event.venue !== 'TBD') || config.event.event_date) && (
        <div className="venue-mini">
          <strong>
            {[
              config.event.venue && config.event.venue !== 'TBD'
                ? `📍 ${config.event.venue}`
                : '',
              config.event.event_date ? `📅 ${formatDisplayDate(config.event.event_date)}` : '',
            ]
              .filter(Boolean)
              .join('  ·  ')}
          </strong>
        </div>
      )}

      <form
        className="p-4 stack"
        onSubmit={handleSubmit}
        noValidate
        aria-label="Registration form"
      >
        <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--color-primary)' }}>
          Register for {config.event.name}
        </h2>

        <ErrorBanner error={error} onRetry={submitRegistration}>
          {error?.code === 'ALREADY_REGISTERED' && (
            <>
              {' '}
              <Link to="/recover" style={{ color: 'var(--color-error)', fontWeight: 700 }}>
                Get my pass back →
              </Link>
            </>
          )}
        </ErrorBanner>

        <div className="form-group">
          <label className="form-label" htmlFor="reg-name">
            Full Name
          </label>
          <input
            id="reg-name"
            type="text"
            className={`form-input${fieldErr.name ? ' error' : ''}`}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setFieldErr((p) => ({ ...p, name: '' }));
            }}
            placeholder="Full name as on your ID card"
            autoComplete="name"
            maxLength={120}
            aria-describedby={fieldErr.name ? 'err-name' : undefined}
            aria-required="true"
          />
          {fieldErr.name && (
            <span id="err-name" className="form-hint" style={{ color: 'var(--color-error)' }}>
              {fieldErr.name}
            </span>
          )}
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="reg-branch">
            Branch
          </label>
          <select
            id="reg-branch"
            className={`form-select${fieldErr.branch ? ' error' : ''}`}
            value={branch}
            onChange={(e) => {
              setBranch(e.target.value);
              setFieldErr((p) => ({ ...p, branch: '' }));
            }}
            aria-required="true"
            aria-describedby={fieldErr.branch ? 'err-branch' : undefined}
          >
            {config.branches.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.name}
              </option>
            ))}
          </select>
          {fieldErr.branch && (
            <span id="err-branch" className="form-hint" style={{ color: 'var(--color-error)' }}>
              {fieldErr.branch}
            </span>
          )}
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="reg-roll">
            Roll Number
          </label>
          <div className="roll-field">
            <input
              id="reg-roll"
              type="text"
              className={`form-input${fieldErr.roll ? ' error' : ''}`}
              value={roll}
              onChange={(e) => {
                setRoll(e.target.value);
                setFieldErr((p) => ({ ...p, roll: '' }));
              }}
              placeholder="Enter roll number"
              autoComplete="off"
              autoCapitalize="characters"
              maxLength={12}
              aria-required="true"
              aria-describedby="roll-notice err-roll"
            />
            <span id="roll-notice" className="roll-notice">
              Type your full roll no. as mentioned on your ID card
            </span>
            {fieldErr.roll && (
              <span id="err-roll" className="form-hint" style={{ color: 'var(--color-error)' }}>
                {fieldErr.roll}
              </span>
            )}
          </div>
        </div>

        <button
          type="submit"
          className="btn btn-primary btn-full"
          disabled={submitting}
          aria-busy={submitting}
        >
          {submitting ? 'Please wait…' : 'Generate your pass'}
        </button>

        <p className="text-muted text-center" style={{ fontSize: '0.82rem' }}>
          Already registered? <Link to="/recover">Get my pass back</Link>
        </p>
      </form>
    </div>
  );
}
