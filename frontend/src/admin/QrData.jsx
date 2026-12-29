import { memo, useCallback, useEffect, useRef, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  addRollOne,
  approveMany,
  approveOne,
  deleteRollAll,
  deleteRollOne,
  getActiveEvent,
  listBranchesAdmin,
  listRollMaster,
  listWaiting,
  resetPass,
  setPassLimit,
} from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';
import BranchUploadModal from './BranchUploadModal.jsx';

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

// ── Sub-section: Limit ────────────────────────────────────────
function LimitSection({ eventId, currentLimit, onUpdate }) {
  const [newLimit, setNewLimit] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSave(e) {
    e.preventDefault();
    const n = parseInt(newLimit, 10);
    if (!n || n <= currentLimit) {
      setError(`New limit must be greater than current limit (${currentLimit}).`);
      return;
    }
    setSaving(true);
    const res = await setPassLimit(eventId, n);
    setSaving(false);
    if (res.ok) {
      onUpdate(n);
      setNewLimit('');
      setError(null);
    } else {
      setError(res);
    }
  }

  return (
    <div className="card stack-sm" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 700 }}>Pass limit:</span>
        <span style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-primary)' }}>
          {currentLimit}
        </span>
      </div>
      <ErrorBanner error={error} />
      <form onSubmit={handleSave} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} noValidate>
        <input
          type="number"
          className="form-input"
          style={{ maxWidth: 140 }}
          value={newLimit}
          onChange={(e) => setNewLimit(e.target.value)}
          placeholder="New limit"
          min={currentLimit + 1}
        />
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Increase limit'}
        </button>
      </form>
    </div>
  );
}

// ── Sub-section: Waiting list ─────────────────────────────────
function WaitingSection({ eventId }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(new Set());
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const LIMIT = 50;

  const load = useCallback(
    async (p = 1) => {
      setLoading(true);
      const res = await listWaiting({ page: p, limit: LIMIT, event_id: eventId });
      setLoading(false);
      if (res.ok) {
        setRows(res.rows);
        setTotal(res.total);
        setPage(p);
        setSelected(new Set());
      } else {
        setActionError(res);
      }
    },
    [eventId],
  );

  useEffect(() => {
    load(1);
  }, [load]);

  async function handleApproveOne(reg_id) {
    setActionError(null);
    const res = await approveOne(reg_id);
    if (res.ok) {
      setSuccessMsg('Approved.');
      load(page);
    } else {
      setActionError(res);
    }
  }

  async function handleApproveSelected() {
    if (selected.size === 0) return;
    setActionError(null);
    const res = await approveMany([...selected]);
    if (res.ok) {
      setSuccessMsg(`Approved ${res.approved} student(s).`);
      load(page);
    } else {
      setActionError(res);
    }
  }

  function toggleSelect(id) {
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }
  function toggleAll() {
    setSelected((s) => (s.size === rows.length ? new Set() : new Set(rows.map((r) => r.id))));
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="stack-sm" style={{ marginBottom: 24 }}>
      <div className="section-header">
        <h3 style={{ fontWeight: 700 }}>Waiting list ({total})</h3>
        {selected.size > 0 && (
          <button
            className="btn btn-primary"
            style={{ padding: '8px 16px' }}
            onClick={handleApproveSelected}
          >
            ✓ Approve selected ({selected.size})
          </button>
        )}
      </div>

      <ErrorBanner error={actionError} />

      {successMsg && (
        <div className="banner banner-success" role="status">
          {successMsg}
          <button
            className="btn-link"
            style={{ marginLeft: 8, fontSize: '0.8rem' }}
            onClick={() => setSuccessMsg(null)}
          >
            ✕
          </button>
        </div>
      )}

      {loading ? (
        <p className="loading-text">Loading…</p>
      ) : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      onChange={toggleAll}
                      checked={selected.size === rows.length && rows.length > 0}
                    />
                  </th>
                  <th>#</th>
                  <th>Name</th>
                  <th>Roll No</th>
                  <th>Branch</th>
                  <th>Registered</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}
                    >
                      No students waiting.
                    </td>
                  </tr>
                ) : (
                  rows.map((r, i) => (
                    <tr key={r.id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(r.id)}
                          onChange={() => toggleSelect(r.id)}
                        />
                      </td>
                      <td>{(page - 1) * LIMIT + i + 1}</td>
                      <td>{r.name}</td>
                      <td style={{ fontFamily: 'monospace' }}>{r.roll_no}</td>
                      <td>{r.branch}</td>
                      <td style={{ fontSize: '0.8rem' }}>{fmt(r.created_at)}</td>
                      <td>
                        <button
                          className="btn btn-primary"
                          style={{ padding: '4px 12px', fontSize: '0.8rem', minHeight: 36 }}
                          onClick={() => handleApproveOne(r.id)}
                        >
                          Approve
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span className="pagination-info">
              {total === 0
                ? 'No results'
                : `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, total)} of ${total}`}
            </span>
            <div className="pagination-controls">
              <button
                className="page-btn"
                onClick={() => load(page - 1)}
                disabled={page <= 1}
              >
                ‹
              </button>
              <button className="page-btn current">
                {page}/{totalPages}
              </button>
              <button
                className="page-btn"
                onClick={() => load(page + 1)}
                disabled={page >= totalPages}
              >
                ›
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const RollMasterRows = memo(function RollMasterRows({ rows, page, limit, onDeleteOne }) {
  if (rows.length === 0) {
    return (
      <tr>
        <td colSpan={5} style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>
          No rolls found.
        </td>
      </tr>
    );
  }
  return rows.map((r, i) => (
    <tr key={r.roll_no}>
      <td>{(page - 1) * limit + i + 1}</td>
      <td style={{ fontFamily: 'monospace' }}>{r.roll_no}</td>
      <td>{r.name ?? '—'}</td>
      <td>{r.branch_name ?? '—'}</td>
      <td>
        <button
          type="button"
          className="btn btn-danger"
          style={{ padding: '4px 10px', fontSize: '0.8rem', minHeight: 32 }}
          onClick={() => onDeleteOne(r.roll_no, r.branch_id)}
        >
          Delete
        </button>
      </td>
    </tr>
  ));
});

// ── Sub-section: Roll master (Bug 3 — unified branch-required import & CRUD) ──
function RollMasterSection({ eventId, branches }) {
  const me = useAdmin();
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [filterBranchId, setFilterBranchId] = useState('');
  const [loading, setLoading] = useState(false);
  const [actionError, setActionError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const mountedRef = useRef(false);
  const LIMIT = 50;

  const defaultBranchId = branches[0] ? String(branches[0].id) : '';

  // Add one (branch required)
  const [oneRoll, setOneRoll] = useState('');
  const [oneName, setOneName] = useState('');
  const [oneBranchId, setOneBranchId] = useState(defaultBranchId);
  const [addingOne, setAddingOne] = useState(false);

  // Delete one (branch dropdown)
  const [delOneRoll, setDelOneRoll] = useState('');
  const [delOneBranchId, setDelOneBranchId] = useState(defaultBranchId);
  const [deletingOne, setDeletingOne] = useState(false);

  // Unified CSV / XLSX upload wizard (single code path shared with Branches)
  const [bulkBranchId, setBulkBranchId] = useState(defaultBranchId);
  const [uploadWizardState, setUploadWizardState] = useState(null); // { branch, initialFile }

  // Reset pass
  const [resetRoll, setResetRoll] = useState('');
  const [resetting, setResetting] = useState(false);

  // Delete all
  const [delAllConfirm, setDelAllConfirm] = useState('');
  const [deletingAll, setDeletingAll] = useState(false);

  useEffect(() => {
    if (!oneBranchId && defaultBranchId) setOneBranchId(defaultBranchId);
    if (!delOneBranchId && defaultBranchId) setDelOneBranchId(defaultBranchId);
    if (!bulkBranchId && defaultBranchId) setBulkBranchId(defaultBranchId);
  }, [defaultBranchId, oneBranchId, delOneBranchId, bulkBranchId]);

  const load = useCallback(
    async (p = 1, search = '', branchFilter = filterBranchId) => {
      setLoading(true);
      const params = { event_id: eventId, page: p, limit: LIMIT };
      if (search.trim()) params.q = search.trim();
      if (branchFilter) params.branch_id = branchFilter;
      const res = await listRollMaster(params);
      setLoading(false);
      if (res.ok) {
        setRows(res.rows);
        setTotal(res.total);
        setPage(p);
        setAppliedQ(search.trim());
      } else {
        setActionError(res);
      }
    },
    [eventId, filterBranchId],
  );

  useEffect(() => {
    load(1, appliedQ, filterBranchId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, filterBranchId]);

  // 300ms debounced search
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return undefined;
    }
    const timer = setTimeout(() => {
      if (qInput.trim() !== appliedQ) {
        load(1, qInput, filterBranchId);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [qInput, appliedQ, filterBranchId, load]);

  async function handleAddOne(e) {
    e.preventDefault();
    if (!oneRoll.trim()) return;
    if (!oneBranchId) {
      setActionError('Please select a branch for this roll number.');
      return;
    }
    setAddingOne(true);
    setActionError(null);
    const res = await addRollOne({
      roll_no: oneRoll.trim(),
      name: oneName.trim() || null,
      branch_id: Number(oneBranchId),
      event_id: eventId,
    });
    setAddingOne(false);
    if (res.ok) {
      setSuccessMsg(`Roll ${oneRoll.trim().toUpperCase()} added.`);
      setOneRoll('');
      setOneName('');
      load(1, appliedQ, filterBranchId);
    } else {
      setActionError(res);
    }
  }

  const handleDeleteRow = useCallback(
    async (roll_no, rowBranchId) => {
      if (!window.confirm(`Delete roll ${roll_no}?`)) return;
      setActionError(null);
      const res = await deleteRollOne(roll_no, eventId, rowBranchId || undefined);
      if (res.ok) {
        setSuccessMsg(`Deleted ${roll_no}.`);
        load(page, appliedQ, filterBranchId);
      } else {
        setActionError(res);
      }
    },
    [eventId, page, appliedQ, filterBranchId, load],
  );

  async function handleDeleteOneForm(e) {
    e.preventDefault();
    if (!delOneRoll.trim()) return;
    const norm = delOneRoll.trim().toUpperCase();
    if (!window.confirm(`Delete roll ${norm}?`)) return;
    setDeletingOne(true);
    setActionError(null);
    const res = await deleteRollOne(
      norm,
      eventId,
      delOneBranchId ? Number(delOneBranchId) : undefined,
    );
    setDeletingOne(false);
    if (res.ok) {
      setSuccessMsg(`Deleted ${norm}.`);
      setDelOneRoll('');
      load(page, appliedQ, filterBranchId);
    } else {
      setActionError(res);
    }
  }

  function handleBulkFilePicked(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const targetBranch = branches.find((b) => String(b.id) === String(bulkBranchId)) || null;
    if (!targetBranch) {
      setActionError('Add or select a branch before uploading student roll files.');
      return;
    }
    setActionError(null);
    setUploadWizardState({ branch: targetBranch, initialFile: file });
  }

  function handleOpenWizard() {
    const targetBranch = branches.find((b) => String(b.id) === String(bulkBranchId)) || null;
    setActionError(null);
    setUploadWizardState({ branch: targetBranch, initialFile: null });
  }

  async function handleDeleteAll(e) {
    e.preventDefault();
    if (delAllConfirm !== 'DELETE ALL') return;
    setDeletingAll(true);
    setActionError(null);
    const res = await deleteRollAll(eventId);
    setDeletingAll(false);
    if (res.ok) {
      const kept = res.kept_registered ?? 0;
      setSuccessMsg(
        `Deleted ${res.deleted} roll(s)${kept > 0 ? ` (${kept} registered master row(s) kept)` : ''}.`,
      );
      setDelAllConfirm('');
      load(1, '', filterBranchId);
    } else {
      setActionError(res);
    }
  }

  async function handleResetPass(e) {
    e.preventDefault();
    if (!resetRoll.trim()) return;
    if (
      !window.confirm(
        `Reset pass for roll ${resetRoll.trim().toUpperCase()}? They can register again.`,
      )
    ) {
      return;
    }
    setResetting(true);
    setActionError(null);
    const res = await resetPass(resetRoll.trim(), eventId);
    setResetting(false);
    if (res.ok) {
      setSuccessMsg('Pass reset. Student can register again.');
      setResetRoll('');
    } else {
      setActionError(res);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="stack">
      {uploadWizardState && (
        <BranchUploadModal
          branch={uploadWizardState.branch}
          branches={branches}
          isSuper={me.is_super}
          eventId={eventId}
          initialFile={uploadWizardState.initialFile}
          onClose={() => setUploadWizardState(null)}
          onCompleted={({ branch: b, summary }) => {
            setSuccessMsg(
              `Uploaded roll data for "${b.name}" (${summary.added} added, ${summary.updated} updated, ${summary.unchanged} unchanged).`,
            );
            load(1, appliedQ, filterBranchId);
          }}
        />
      )}

      <h3 style={{ fontWeight: 700, fontSize: '1rem' }}>Roll Master ({total})</h3>

      <ErrorBanner error={actionError} />

      {successMsg && (
        <div className="banner banner-success" role="status">
          {successMsg}
          <button
            className="btn-link"
            style={{ marginLeft: 8, fontSize: '0.8rem' }}
            onClick={() => setSuccessMsg(null)}
          >
            ✕
          </button>
        </div>
      )}

      {/* Search + Branch filter */}
      <form
        className="search-row"
        style={{ flexWrap: 'wrap' }}
        onSubmit={(e) => {
          e.preventDefault();
          load(1, qInput, filterBranchId);
        }}
        role="search"
      >
        <select
          className="form-select"
          aria-label="Filter roll master by branch"
          style={{ maxWidth: 210, minHeight: 40 }}
          value={filterBranchId}
          onChange={(e) => setFilterBranchId(e.target.value)}
        >
          <option value="">All branches</option>
          {branches.map((b) => (
            <option key={b.id} value={String(b.id)}>
              {b.name}
            </option>
          ))}
        </select>

        <input
          type="search"
          className="search-input"
          placeholder="Search roll no. or name…"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          aria-label="Search roll master"
        />
        <button type="submit" className="btn btn-primary" style={{ padding: '0 20px' }}>
          Search
        </button>
        {(qInput || filterBranchId) && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0 16px' }}
            onClick={() => {
              setQInput('');
              setFilterBranchId('');
              load(1, '', '');
            }}
          >
            Clear
          </button>
        )}
      </form>

      {/* Table with Branch column */}
      {loading ? (
        <p className="loading-text">Loading…</p>
      ) : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Roll No</th>
                  <th>Name</th>
                  <th>Branch</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                <RollMasterRows
                  rows={rows}
                  page={page}
                  limit={LIMIT}
                  onDeleteOne={handleDeleteRow}
                />
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span className="pagination-info">
              {total === 0
                ? 'No results'
                : `${(page - 1) * LIMIT + 1}–${Math.min(page * LIMIT, total)} of ${total}`}
            </span>
            <div className="pagination-controls">
              <button
                className="page-btn"
                onClick={() => load(page - 1, appliedQ, filterBranchId)}
                disabled={page <= 1}
              >
                ‹
              </button>
              <button className="page-btn current">
                {page}/{totalPages}
              </button>
              <button
                className="page-btn"
                onClick={() => load(page + 1, appliedQ, filterBranchId)}
                disabled={page >= totalPages}
              >
                ›
              </button>
            </div>
          </div>
        </>
      )}

      {/* Bulk upload (.csv / .xlsx — reuses BranchUploadModal single code path) */}
      <div className="card stack-sm">
        <h4 style={{ fontWeight: 700 }}>Bulk upload (.csv or .xlsx)</h4>
        <p className="text-muted" style={{ fontSize: '0.85rem' }}>
          Select a branch and choose a <strong>.csv</strong> or <strong>.xlsx</strong> student list
          to map columns, preview conflicts, and import in batches. Every roll must belong to a
          branch.
        </p>

        {branches.length === 0 ? (
          <p className="text-muted" style={{ fontSize: '0.85rem' }}>
            No branches configured yet. Create branches in the <strong>Branches</strong> tab first.
          </p>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="form-group" style={{ flex: '1 1 180px', marginBottom: 0 }}>
              <label className="form-label" htmlFor="rm-bulk-branch">
                Branch
              </label>
              <select
                id="rm-bulk-branch"
                className="form-select"
                value={bulkBranchId}
                onChange={(e) => setBulkBranchId(e.target.value)}
              >
                {branches.map((b) => (
                  <option key={b.id} value={String(b.id)}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group" style={{ flex: '2 1 220px', marginBottom: 0 }}>
              <label className="form-label" htmlFor="rm-bulk-file">
                Choose .csv or .xlsx file
              </label>
              <input
                id="rm-bulk-file"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="form-input"
                onChange={handleBulkFilePicked}
              />
            </div>

            <button
              type="button"
              className="btn btn-primary"
              onClick={handleOpenWizard}
              disabled={!bulkBranchId}
            >
              ⬆ Upload wizard
            </button>
          </div>
        )}
      </div>

      {/* Add one (branch required) */}
      <div className="card">
        <h4 style={{ fontWeight: 700, marginBottom: 8 }}>Add one roll</h4>
        <form onSubmit={handleAddOne} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} noValidate>
          <select
            className="form-select"
            aria-label="Branch for new roll"
            style={{ flex: '1 1 160px' }}
            value={oneBranchId}
            onChange={(e) => setOneBranchId(e.target.value)}
          >
            <option value="">— Select branch —</option>
            {branches.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="form-input"
            style={{ flex: '1 1 110px' }}
            value={oneRoll}
            onChange={(e) => setOneRoll(e.target.value)}
            placeholder="Roll no."
            maxLength={12}
            autoCapitalize="characters"
          />
          <input
            type="text"
            className="form-input"
            style={{ flex: '2 1 160px' }}
            value={oneName}
            onChange={(e) => setOneName(e.target.value)}
            placeholder="Full name"
            maxLength={120}
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={addingOne || !oneBranchId || !oneRoll.trim()}
          >
            {addingOne ? 'Adding…' : 'Add'}
          </button>
        </form>
      </div>

      {/* Delete one (with branch dropdown) */}
      <div className="card">
        <h4 style={{ fontWeight: 700, marginBottom: 8 }}>Delete one roll</h4>
        <form
          onSubmit={handleDeleteOneForm}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
          noValidate
        >
          <select
            className="form-select"
            aria-label="Branch for roll deletion"
            style={{ flex: '1 1 160px' }}
            value={delOneBranchId}
            onChange={(e) => setDelOneBranchId(e.target.value)}
          >
            <option value="">Any branch</option>
            {branches.map((b) => (
              <option key={b.id} value={String(b.id)}>
                {b.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="form-input"
            style={{ flex: '1 1 140px' }}
            value={delOneRoll}
            onChange={(e) => setDelOneRoll(e.target.value)}
            placeholder="Roll no. to delete"
            maxLength={12}
            autoCapitalize="characters"
          />
          <button
            type="submit"
            className="btn btn-danger"
            disabled={deletingOne || !delOneRoll.trim()}
          >
            {deletingOne ? 'Deleting…' : 'Delete roll'}
          </button>
        </form>
      </div>

      {/* Reset pass */}
      <div className="card">
        <h4 style={{ fontWeight: 700, marginBottom: 8 }}>Reset a student&apos;s pass</h4>
        <p className="text-muted" style={{ fontSize: '0.85rem', marginBottom: 8 }}>
          Deletes their registration so they can register again on their device.
        </p>
        <form
          onSubmit={handleResetPass}
          style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
          noValidate
        >
          <input
            type="text"
            className="form-input"
            style={{ flex: 1, minWidth: 120 }}
            value={resetRoll}
            onChange={(e) => setResetRoll(e.target.value)}
            placeholder="Roll no."
            maxLength={12}
            autoCapitalize="characters"
          />
          <button
            type="submit"
            className="btn btn-danger"
            disabled={resetting || !resetRoll.trim()}
          >
            {resetting ? 'Resetting…' : 'Reset pass'}
          </button>
        </form>
      </div>

      {/* Delete all (super only) */}
      {me.is_super && (
        <div className="card" style={{ borderColor: 'var(--color-error)' }}>
          <h4 style={{ fontWeight: 700, color: 'var(--color-error)', marginBottom: 8 }}>
            Delete all unregistered rolls
          </h4>
          <p className="text-muted" style={{ fontSize: '0.85rem', marginBottom: 8 }}>
            Removes unregistered rolls from the master list. Registered students keep both their
            active passes and their master recovery rows. Type <strong>DELETE ALL</strong> to
            confirm.
          </p>
          <form
            onSubmit={handleDeleteAll}
            style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}
            noValidate
          >
            <input
              type="text"
              className="form-input"
              style={{ flex: 1, minWidth: 140 }}
              value={delAllConfirm}
              onChange={(e) => setDelAllConfirm(e.target.value)}
              placeholder='Type "DELETE ALL"'
            />
            <button
              type="submit"
              className="btn btn-danger"
              disabled={deletingAll || delAllConfirm !== 'DELETE ALL'}
            >
              {deletingAll ? 'Deleting…' : 'Delete all'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

// ── Main QrData page ──────────────────────────────────────────
export default function QrData() {
  const me = useAdmin();
  const [eventInfo, setEventInfo] = useState(null);
  const [branches, setBranches] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('limit');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [evtRes, brRes] = await Promise.all([getActiveEvent(), listBranchesAdmin()]);
    setLoading(false);
    if (!evtRes.ok) {
      setError(evtRes);
      return;
    }
    setEventInfo(evtRes.event);
    if (brRes.ok) {
      setBranches(brRes.branches || []);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) return <p className="loading-text">Loading…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;
  if (!eventInfo) return <ErrorBanner error="Could not load event info." onRetry={load} />;

  return (
    <div className="stack">
      <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>QR Data</h2>

      <div className="sub-tabs">
        {[
          { id: 'limit', label: 'Limit & waiting' },
          { id: 'master', label: 'Roll master' },
        ].map((t) => (
          <button
            key={t.id}
            className={`sub-tab-btn${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'limit' && (
        <>
          {me.is_super && (
            <LimitSection
              eventId={eventInfo.id}
              currentLimit={eventInfo.pass_limit}
              onUpdate={(n) => setEventInfo((e) => ({ ...e, pass_limit: n }))}
            />
          )}
          <WaitingSection eventId={eventInfo.id} />
        </>
      )}
      {tab === 'master' && <RollMasterSection eventId={eventInfo.id} branches={branches} />}
    </div>
  );
}
