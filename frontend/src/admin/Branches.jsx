import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  addBranch,
  listBranchesAdmin,
  reorderBranches,
  updateBranch,
} from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';

export default function Branches() {
  const me = useAdmin();
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  async function load() {
    setLoading(true);
    setError(null);
    const res = await listBranchesAdmin();
    setLoading(false);
    if (res.ok) setBranches(res.branches);
    else setError(res);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleAdd(e) {
    e.preventDefault();
    if (!newName.trim()) return;
    setAdding(true);
    const res = await addBranch(newName.trim());
    setAdding(false);
    if (res.ok) {
      setBanner({ type: 'success', msg: `Branch "${newName.trim()}" added.` });
      setNewName('');
      load();
    } else {
      setBanner({ type: 'error', msg: res.message });
    }
  }

  async function handleSaveRename(id) {
    if (!editingName.trim()) return;
    const res = await updateBranch(id, { name: editingName.trim() });
    if (res.ok) {
      setEditingId(null);
      setEditingName('');
      setBanner({ type: 'success', msg: 'Branch renamed.' });
      load();
    } else {
      setBanner({ type: 'error', msg: res.message });
    }
  }

  async function handleToggleActive(branch) {
    const next = !branch.active;
    const res = await updateBranch(branch.id, { active: next });
    if (res.ok) {
      setBanner({
        type: 'success',
        msg: `Branch "${branch.name}" ${next ? 'activated' : 'deactivated'}.`,
      });
      load();
    } else {
      setBanner({ type: 'error', msg: res.message });
    }
  }

  async function handleMove(index, direction) {
    const target = index + direction;
    if (target < 0 || target >= branches.length) return;
    const next = [...branches];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setBranches(next);
    const res = await reorderBranches(next.map((b) => b.id));
    if (!res.ok) {
      setBanner({ type: 'error', msg: res.message || 'Could not reorder branches.' });
      load();
    }
  }

  if (loading) return <p className="loading-text">Loading…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;

  return (
    <div className="stack">
      <div>
        <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Branches</h2>
        <p className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
          Active branches appear in order on the student registration dropdown. Deactivating a
          branch hides it from new registrations while keeping existing student passes intact.
        </p>
      </div>

      {banner && (
        <div className={`banner banner-${banner.type}`} role="alert">
          {banner.msg}
          <button
            className="btn-link"
            style={{ marginLeft: 8, fontSize: '0.8rem' }}
            onClick={() => setBanner(null)}
          >
            ✕
          </button>
        </div>
      )}

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Branch Name</th>
              <th>Status</th>
              {me.is_super && <th>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {branches.length === 0 ? (
              <tr>
                <td colSpan={4} style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>
                  No branches configured.
                </td>
              </tr>
            ) : (
              branches.map((b, idx) => (
                <tr key={b.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {idx + 1}
                    {me.is_super && (
                      <span style={{ marginLeft: 8 }}>
                        <button
                          type="button"
                          className="page-btn"
                          style={{ minHeight: 28, padding: '2px 8px', marginRight: 4 }}
                          onClick={() => handleMove(idx, -1)}
                          disabled={idx === 0}
                          aria-label={`Move ${b.name} up`}
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="page-btn"
                          style={{ minHeight: 28, padding: '2px 8px' }}
                          onClick={() => handleMove(idx, 1)}
                          disabled={idx === branches.length - 1}
                          aria-label={`Move ${b.name} down`}
                        >
                          ↓
                        </button>
                      </span>
                    )}
                  </td>
                  <td>
                    {editingId === b.id ? (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="form-input"
                          style={{ minHeight: 34, padding: '4px 8px', maxWidth: 240 }}
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          maxLength={100}
                          aria-label="Edit branch name"
                        />
                        <button
                          type="button"
                          className="btn btn-primary"
                          style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                          onClick={() => handleSaveRename(b.id)}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
                          onClick={() => setEditingId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      b.name
                    )}
                  </td>
                  <td>
                    {b.active ? (
                      <span className="status-badge status-confirmed">Active</span>
                    ) : (
                      <span className="status-badge status-waiting">Inactive</span>
                    )}
                  </td>
                  {me.is_super && (
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {editingId !== b.id && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{
                            padding: '4px 10px',
                            fontSize: '0.8rem',
                            minHeight: 34,
                            marginRight: 6,
                          }}
                          onClick={() => {
                            setEditingId(b.id);
                            setEditingName(b.name);
                          }}
                        >
                          Rename
                        </button>
                      )}
                      <button
                        type="button"
                        className={`btn ${b.active ? 'btn-danger' : 'btn-secondary'}`}
                        style={{ padding: '4px 10px', fontSize: '0.8rem', minHeight: 34 }}
                        onClick={() => handleToggleActive(b)}
                      >
                        {b.active ? 'Deactivate' : 'Activate'}
                      </button>
                    </td>
                  )}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {me.is_super && (
        <div className="card">
          <h3 style={{ fontWeight: 700, marginBottom: 10 }}>Add Branch</h3>
          <form
            onSubmit={handleAdd}
            style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
            noValidate
          >
            <input
              type="text"
              className="form-input"
              style={{ flex: 1, minWidth: 180 }}
              placeholder="e.g. Artificial Intelligence & Data Science"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              maxLength={100}
              aria-label="New branch name"
            />
            <button type="submit" className="btn btn-primary" disabled={adding || !newName.trim()}>
              {adding ? 'Adding…' : 'Add branch'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
