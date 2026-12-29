import { useCallback, useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  addBranch,
  clearBranchStudents,
  downloadBranchTemplate,
  getBranchStats,
  listBranchesAdmin,
  reorderBranches,
  updateBranch,
} from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';
import BranchStudentsModal from './BranchStudentsModal.jsx';
import BranchUploadModal from './BranchUploadModal.jsx';

export default function Branches() {
  const me = useAdmin();
  const [branches, setBranches] = useState([]);
  const [statsByBranch, setStatsByBranch] = useState(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const [newName, setNewName] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [editingName, setEditingName] = useState('');

  const [uploadBranch, setUploadBranch] = useState(null);
  const [viewBranch, setViewBranch] = useState(null);

  const load = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setError(null);
    const [bRes, sRes] = await Promise.all([listBranchesAdmin(), getBranchStats()]);
    setLoading(false);
    if (!bRes.ok) {
      setError(bRes);
      return;
    }
    setBranches(bRes.branches);
    if (sRes.ok && Array.isArray(sRes.branches)) {
      setStatsByBranch(new Map(sRes.branches.map((item) => [item.branch_id, item])));
    } else if (!sRes.ok) {
      setActionError(sRes);
    }
  }, []);

  useEffect(() => {
    load(true);
  }, [load]);

  async function handleAdd(e) {
    e.preventDefault();
    if (!newName.trim()) return;
    setAdding(true);
    setActionError(null);
    const res = await addBranch(newName.trim());
    setAdding(false);
    if (res.ok) {
      setSuccessMsg(`Branch "${newName.trim()}" added.`);
      setNewName('');
      load(false);
    } else {
      setActionError(res);
    }
  }

  async function handleSaveRename(id) {
    if (!editingName.trim()) return;
    setActionError(null);
    const res = await updateBranch(id, { name: editingName.trim() });
    if (res.ok) {
      setEditingId(null);
      setEditingName('');
      setSuccessMsg('Branch renamed.');
      load(false);
    } else {
      setActionError(res);
    }
  }

  async function handleToggleActive(branch) {
    setActionError(null);
    const next = !branch.active;
    const res = await updateBranch(branch.id, { active: next });
    if (res.ok) {
      setSuccessMsg(`Branch "${branch.name}" ${next ? 'activated' : 'deactivated'}.`);
      load(false);
    } else {
      setActionError(res);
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
      setActionError(res);
      load(false);
    }
  }

  async function handleClearBranchData(branch) {
    const st = statsByBranch.get(branch.id);
    const inMaster = st?.in_master ?? 0;
    const regCount = st?.registered ?? 0;
    const typed = window.prompt(
      `Delete master roll rows for "${branch.name}" (${inMaster} total)?\n\n` +
        `${regCount} already-registered student(s) in this branch will keep both their active passes and their master recovery rows.\n\n` +
        `Type DELETE BRANCH DATA to confirm:`,
    );
    if (typed !== 'DELETE BRANCH DATA') return;

    setActionError(null);
    const res = await clearBranchStudents(branch.id);
    if (res.ok) {
      const kept = res.kept_registered ?? res.preserved_registrations ?? 0;
      setSuccessMsg(
        `Deleted ${res.deleted} master roll(s) from "${branch.name}" (${kept} registered master row(s) kept).`,
      );
      load(false);
    } else {
      setActionError(res);
    }
  }

  if (loading) return <p className="loading-text">Loading…</p>;
  if (error) return <ErrorBanner error={error} onRetry={() => load(true)} />;

  return (
    <div className="stack">
      {uploadBranch && (
        <BranchUploadModal
          branch={uploadBranch}
          stats={statsByBranch.get(uploadBranch.id)}
          isSuper={me.is_super}
          onClose={() => setUploadBranch(null)}
          onCompleted={({ branch: b, summary }) => {
            setSuccessMsg(
              `Student roll data updated for "${b.name}" (${summary.added} added, ${summary.updated} updated, ${summary.unchanged} unchanged).`,
            );
            load(false);
          }}
        />
      )}

      {viewBranch && (
        <BranchStudentsModal
          branch={viewBranch}
          onClose={() => setViewBranch(null)}
          onChanged={() => load(false)}
        />
      )}

      <div>
        <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Branches</h2>
        <p className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
          Upload branch-wise student roll lists (.csv or .xlsx), download templates, and manage the
          branches shown on the registration form.
        </p>
      </div>

      <ErrorBanner error={actionError} />

      {successMsg && (
        <div className="banner banner-success" role="status">
          {successMsg}
          <button
            type="button"
            className="btn-link"
            style={{ marginLeft: 8, fontSize: '0.8rem' }}
            onClick={() => setSuccessMsg(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* ── Branch-wise Student Data Cards (F1) ── */}
      {branches.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
            gap: 12,
          }}
        >
          {branches.map((b) => {
            const st = statsByBranch.get(b.id) || {
              in_master: 0,
              registered: 0,
              attended: 0,
              waiting: 0,
            };
            return (
              <div key={b.id} className="card stack-sm" aria-label={`${b.name} data card`}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 8,
                  }}
                >
                  <strong style={{ fontSize: '0.96rem', overflowWrap: 'anywhere' }}>
                    {b.name}
                  </strong>
                  <span
                    className={`status-badge ${b.active ? 'status-confirmed' : 'status-waiting'}`}
                  >
                    {b.active ? 'Active' : 'Inactive'}
                  </span>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: 6,
                    textAlign: 'center',
                    background: 'var(--color-surface)',
                    padding: '8px 6px',
                    borderRadius: 8,
                    fontSize: '0.78rem',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1rem' }}>{st.in_master}</div>
                    <div className="text-muted">In master</div>
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1rem' }}>{st.registered}</div>
                    <div className="text-muted">Registered</div>
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '1rem' }}>{st.attended}</div>
                    <div className="text-muted">Attended</div>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ flex: 1, minHeight: 36, padding: '6px 10px', fontSize: '0.82rem' }}
                    onClick={() => setUploadBranch(b)}
                  >
                    ⬆ Upload
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    style={{ flex: 1, minHeight: 36, padding: '6px 10px', fontSize: '0.82rem' }}
                    onClick={() => setViewBranch(b)}
                  >
                    View list
                  </button>
                </div>

                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <a
                    href={downloadBranchTemplate(b.id)}
                    className="btn btn-secondary"
                    style={{
                      flex: 1,
                      minHeight: 34,
                      padding: '4px 8px',
                      fontSize: '0.78rem',
                      textDecoration: 'none',
                    }}
                  >
                    ⬇ Template
                  </a>
                  {me.is_super && st.in_master > 0 && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ flex: 1, minHeight: 34, padding: '4px 8px', fontSize: '0.78rem' }}
                      onClick={() => handleClearBranchData(b)}
                    >
                      Delete data
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Branch Order & Active Status Table ── */}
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
              placeholder="Branch display name"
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
