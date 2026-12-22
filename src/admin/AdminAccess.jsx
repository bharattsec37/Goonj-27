import { useEffect, useState } from 'react';
import { listAdmins, addAdmin, setAdminActive, changePassword } from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

export default function AdminAccess() {
  const me = useAdmin();
  const [admins,  setAdmins]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState(null);
  const [banner,  setBanner]  = useState(null);

  // Add form
  const [addId,    setAddId]    = useState('');
  const [addName,  setAddName]  = useState('');
  const [addSuper, setAddSuper] = useState(false);
  const [adding,   setAdding]   = useState(false);

  // Password form
  const [newPw,    setNewPw]    = useState('');
  const [changingPw, setChangingPw] = useState(false);

  async function load() {
    setLoading(true);
    const res = await listAdmins();
    if (res.ok) setAdmins(res.admins);
    else setError(res.message);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function handleAdd(e) {
    e.preventDefault();
    if (!addId.trim() || !addName.trim()) return;
    setAdding(true);
    const res = await addAdmin({ id: addId.trim(), name: addName.trim(), is_super: addSuper });
    setAdding(false);
    if (res.ok) {
      setBanner({ type: 'success', msg: `Admin "${addId}" added.` });
      setAddId(''); setAddName(''); setAddSuper(false);
      load();
    } else {
      setBanner({ type: 'error', msg: res.message });
    }
  }

  async function handleDeactivate(id, active) {
    if (!window.confirm(`${active ? 'Deactivate' : 'Reactivate'} admin "${id}"?`)) return;
    const res = await setAdminActive(id, !active);
    if (res.ok) load();
    else alert(res.message);
  }

  async function handleChangePw(e) {
    e.preventDefault();
    if (newPw.length < 8) { setBanner({ type: 'error', msg: 'Password must be at least 8 characters.' }); return; }
    if (!window.confirm('Change the common admin password? All admins will need to use the new password.')) return;
    setChangingPw(true);
    const res = await changePassword(newPw);
    setChangingPw(false);
    if (res.ok) {
      setBanner({ type: 'success', msg: 'Password changed.' });
      setNewPw('');
    } else {
      setBanner({ type: 'error', msg: res.message });
    }
  }

  if (loading) return <p className="loading-text">Loading…</p>;
  if (error)   return <div className="banner banner-error">{error}</div>;

  return (
    <div className="stack">
      <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Admin Access</h2>

      {banner && (
        <div className={`banner banner-${banner.type}`} role="alert">
          {banner.msg}
          <button className="btn-link" style={{ marginLeft: 8, fontSize: '0.8rem' }} onClick={() => setBanner(null)}>✕</button>
        </div>
      )}

      {/* Admin table */}
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>ID</th><th>Name</th><th>Super</th>
              <th>Active</th><th>Online now</th>
              <th>Last login</th>
              {me.is_super && <th>Action</th>}
            </tr>
          </thead>
          <tbody>
            {admins.map(a => (
              <tr key={a.id}>
                <td style={{ fontFamily: 'monospace' }}>{a.id}</td>
                <td>{a.name}</td>
                <td>{a.is_super ? '★' : ''}</td>
                <td>{a.active ? '✓' : <span style={{ color: 'var(--color-error)' }}>✗</span>}</td>
                <td>
                  <span className={`online-dot ${a.online_now ? 'on' : 'off'}`} aria-hidden="true" />
                  {a.online_now ? 'Yes' : 'No'}
                </td>
                <td style={{ fontSize: '0.8rem' }}>{fmt(a.last_login)}</td>
                {me.is_super && (
                  <td>
                    {a.id !== me.id && (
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

      {/* Add admin (super only) */}
      {me.is_super && (
        <div className="card">
          <h3 style={{ fontWeight: 700, marginBottom: 12 }}>Add Admin ID</h3>
          <form className="stack-sm" onSubmit={handleAdd} noValidate>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <div className="form-group" style={{ flex: 1, minWidth: 120 }}>
                <label className="form-label" htmlFor="new-admin-id">Admin ID</label>
                <input id="new-admin-id" type="text" className="form-input" value={addId}
                  onChange={e => setAddId(e.target.value)} maxLength={60} autoCapitalize="none" />
              </div>
              <div className="form-group" style={{ flex: 2, minWidth: 160 }}>
                <label className="form-label" htmlFor="new-admin-name">Name</label>
                <input id="new-admin-name" type="text" className="form-input" value={addName}
                  onChange={e => setAddName(e.target.value)} maxLength={120} />
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, minHeight: 44 }}>
              <input type="checkbox" checked={addSuper} onChange={e => setAddSuper(e.target.checked)}
                style={{ width: 18, height: 18 }} />
              Super Admin
            </label>
            <button type="submit" className="btn btn-primary" disabled={adding}>
              {adding ? 'Adding…' : 'Add admin'}
            </button>
          </form>
        </div>
      )}

      {/* Change password (super only) */}
      {me.is_super && (
        <div className="card">
          <h3 style={{ fontWeight: 700, marginBottom: 12 }}>Change Common Password</h3>
          <form className="stack-sm" onSubmit={handleChangePw} noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="new-pw">New password (min 8 chars)</label>
              <input id="new-pw" type="password" className="form-input" value={newPw}
                onChange={e => setNewPw(e.target.value)} maxLength={200} autoComplete="new-password" />
            </div>
            <button type="submit" className="btn btn-primary" disabled={changingPw || newPw.length < 8}>
              {changingPw ? 'Changing…' : 'Change password'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
