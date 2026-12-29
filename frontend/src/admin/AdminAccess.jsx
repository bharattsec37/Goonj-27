import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  addAdmin,
  changePassword,
  changeSuperPassword,
  listAdmins,
  setAdminActive,
} from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

export default function AdminAccess() {
  const me = useAdmin();
  const [admins, setAdmins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  // Add regular admin form (Super Admins are created only via provision-admins.js)
  const [addId, setAddId] = useState('');
  const [addName, setAddName] = useState('');
  const [adding, setAdding] = useState(false);

  // Separate role password forms
  const [newAdminPw, setNewAdminPw] = useState('');
  const [changingAdminPw, setChangingAdminPw] = useState(false);

  const [newSuperPw, setNewSuperPw] = useState('');
  const [changingSuperPw, setChangingSuperPw] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    const res = await listAdmins();
    setLoading(false);
    if (res.ok) setAdmins(res.admins);
    else setError(res);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    if (!addId.trim() || !addName.trim()) return;
    setAdding(true);
    const res = await addAdmin({ id: addId.trim(), name: addName.trim() });
    setAdding(false);
    if (res.ok) {
      setBanner({ type: 'success', msg: `Regular Admin "${addId.trim()}" added.` });
      setAddId('');
      setAddName('');
      load();
    } else {
      setBanner({ type: 'error', err: res, msg: res.message });
    }
  }

  async function handleDeactivate(id, active) {
    if (!window.confirm(`${active ? 'Deactivate' : 'Reactivate'} admin "${id}"?`)) return;
    const res = await setAdminActive(id, !active);
    if (res.ok) load();
    else setBanner({ type: 'error', err: res, msg: res.message });
  }

  async function handleChangeCommonPw(e) {
    e.preventDefault();
    if (newAdminPw.length < 8) {
      setBanner({ type: 'error', msg: 'Common password must be at least 8 characters.' });
      return;
    }
    if (
      !window.confirm(
        'Change the common Regular-Admin password? All regular admins will be signed out and must use the new password. Super Admin password will NOT change.',
      )
    ) {
      return;
    }
    setChangingAdminPw(true);
    const res = await changePassword(newAdminPw);
    setChangingAdminPw(false);
    if (res.ok) {
      setBanner({
        type: 'success',
        msg: 'Common Regular-Admin password updated. Super Admin password unchanged.',
      });
      setNewAdminPw('');
    } else {
      setBanner({ type: 'error', err: res, msg: res.message });
    }
  }

  async function handleChangeSuperPw(e) {
    e.preventDefault();
    if (newSuperPw.length < 8) {
      setBanner({ type: 'error', msg: 'Super Admin password must be at least 8 characters.' });
      return;
    }
    if (
      !window.confirm(
        'Change the Super Admin password? Regular-Admin common password will NOT change.',
      )
    ) {
      return;
    }
    setChangingSuperPw(true);
    const res = await changeSuperPassword(newSuperPw);
    setChangingSuperPw(false);
    if (res.ok) {
      setBanner({
        type: 'success',
        msg: 'Super Admin password updated. Common Regular-Admin password unchanged.',
      });
      setNewSuperPw('');
    } else {
      setBanner({ type: 'error', err: res, msg: res.message });
    }
  }

  if (loading) return <p className="loading-text">Loading…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;

  return (
    <div className="stack">
      <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Admin Access</h2>

      {banner &&
        (banner.type === 'error' ? (
          <ErrorBanner error={banner.err || banner.msg} />
        ) : (
          <div className={`banner banner-${banner.type}`} role="status">
            {banner.msg}
            <button
              className="btn-link"
              style={{ marginLeft: 8, fontSize: '0.8rem' }}
              onClick={() => setBanner(null)}
            >
              ✕
            </button>
          </div>
        ))}

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Name</th>
              <th>Role</th>
              <th>Active</th>
              <th>Online now</th>
              <th>Last login</th>
              {me.is_super && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {admins.map((a) => (
              <tr key={a.id}>
                <td style={{ fontFamily: 'monospace' }}>{a.id}</td>
                <td>{a.name}</td>
                <td>{a.is_super ? '★ Super' : 'Admin'}</td>
                <td>
                  {a.active ? '✓' : <span style={{ color: 'var(--color-error)' }}>✗</span>}
                </td>
                <td>
                  <span
                    className={`online-dot ${a.online_now ? 'on' : 'off'}`}
                    aria-hidden="true"
                  />
                  {a.online_now ? 'Yes' : 'No'}
                </td>
                <td style={{ fontSize: '0.8rem' }}>{fmt(a.last_login)}</td>
                {me.is_super && (
                  <td>
                    {a.id !== me.id && !a.is_super && (
                      <button
                        className={`btn ${a.active ? 'btn-danger' : 'btn-secondary'}`}
                        style={{ padding: '4px 12px', fontSize: '0.8rem', minHeight: 36 }}
                        onClick={() => handleDeactivate(a.id, a.active)}
                      >
                        {a.active ? 'Remove' : 'Restore'}
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {me.is_super && (
        <div className="card">
          <h3 style={{ fontWeight: 700, marginBottom: 6 }}>Add Regular Admin ID</h3>
          <p className="text-muted" style={{ fontSize: '0.84rem', marginBottom: 12 }}>
            Regular admins sign in with their own ID and the shared Regular-Admin password. Super
            Admin accounts can only be provisioned via <code>provision-admins.js</code>.
          </p>
          <form className="stack-sm" onSubmit={handleAdd} noValidate>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: 1, minWidth: 120 }}>
                <label className="form-label" htmlFor="new-admin-id">
                  Admin ID
                </label>
                <input
                  id="new-admin-id"
                  type="text"
                  className="form-input"
                  value={addId}
                  onChange={(e) => setAddId(e.target.value)}
                  maxLength={60}
                  autoCapitalize="none"
                />
              </div>
              <div className="form-group" style={{ flex: 2, minWidth: 160 }}>
                <label className="form-label" htmlFor="new-admin-name">
                  Name
                </label>
                <input
                  id="new-admin-name"
                  type="text"
                  className="form-input"
                  value={addName}
                  onChange={(e) => setAddName(e.target.value)}
                  maxLength={120}
                />
              </div>
            </div>
            <button type="submit" className="btn btn-primary" disabled={adding}>
              {adding ? 'Adding…' : 'Add regular admin'}
            </button>
          </form>
        </div>
      )}

      {me.is_super && (
        <div className="card">
          <h3 style={{ fontWeight: 700, marginBottom: 6 }}>Change Common Regular-Admin Password</h3>
          <p className="text-muted" style={{ fontSize: '0.84rem', marginBottom: 12 }}>
            Shared by all committee gate scanners. Does not change the Super Admin password.
          </p>
          <form className="stack-sm" onSubmit={handleChangeCommonPw} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="new-admin-pw">
                New common password (min 8 chars)
              </label>
              <input
                id="new-admin-pw"
                type="password"
                className="form-input"
                value={newAdminPw}
                onChange={(e) => setNewAdminPw(e.target.value)}
                maxLength={200}
                autoComplete="new-password"
              />
            </div>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={changingAdminPw || newAdminPw.length < 8}
            >
              {changingAdminPw ? 'Changing…' : 'Change common password'}
            </button>
          </form>
        </div>
      )}

      {me.is_super && (
        <div className="card">
          <h3 style={{ fontWeight: 700, marginBottom: 6 }}>Change Super Admin Password</h3>
          <p className="text-muted" style={{ fontSize: '0.84rem', marginBottom: 12 }}>
            Used exclusively by Super Admin accounts. Does not change the common Regular-Admin
            password.
          </p>
          <form className="stack-sm" onSubmit={handleChangeSuperPw} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="new-super-pw">
                New Super Admin password (min 8 chars)
              </label>
              <input
                id="new-super-pw"
                type="password"
                className="form-input"
                value={newSuperPw}
                onChange={(e) => setNewSuperPw(e.target.value)}
                maxLength={200}
                autoComplete="new-password"
              />
            </div>
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={changingSuperPw || newSuperPw.length < 8}
            >
              {changingSuperPw ? 'Changing…' : 'Change Super Admin password'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
