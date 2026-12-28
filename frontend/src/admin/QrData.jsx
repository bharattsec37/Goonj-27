import { useEffect, useState, useCallback } from 'react';
import {
  adminDashboard, listWaiting, approveOne, approveMany,
  setPassLimit, listRollMaster, addRollOne, addRollBulk,
  deleteRollOne, deleteRollAll, resetPass,
} from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';

// ── Helpers ───────────────────────────────────────────────────
function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

function parseRollCsv(text) {
  // Accepts CSV or newline-separated list: roll_no[,name]
  // Returns { valid: [{roll_no, name}], invalid: [] }
  const valid = [], invalid = [];
  const lines = text.split(/[\n\r]+/).map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (line.startsWith('#')) continue; // skip comment lines
    const parts = line.split(',');
    const roll = parts[0]?.trim().replace(/\s+/g,'').toUpperCase();
    const name = parts[1]?.trim() || null;
    if (!roll || !/^[A-Z0-9]{3,12}$/.test(roll)) { invalid.push(line); continue; }
    valid.push({ roll_no: roll, name });
  }
  return { valid, invalid };
}

// ── Sub-section: Limit ────────────────────────────────────────
function LimitSection({ eventId, currentLimit, onUpdate }) {
  const [newLimit,  setNewLimit]  = useState('');
  const [saving,    setSaving]    = useState(false);
  const [error,     setError]     = useState(null);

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
    if (res.ok) { onUpdate(n); setNewLimit(''); setError(null); }
    else setError(res.message);
  }

  return (
    <div className="card stack-sm" style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 700 }}>Pass limit:</span>
        <span style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-primary)' }}>{currentLimit}</span>
      </div>
      {error && <div className="banner banner-error">{error}</div>}
      <form onSubmit={handleSave} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} noValidate>
        <input type="number" className="form-input" style={{ maxWidth: 140 }} value={newLimit}
          onChange={e => setNewLimit(e.target.value)} placeholder="New limit" min={currentLimit + 1} />
        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving…' : 'Increase limit'}
        </button>
      </form>
    </div>
  );
}

// ── Sub-section: Waiting list ─────────────────────────────────
function WaitingSection({ eventId }) {
  const [rows,    setRows]    = useState([]);
  const [total,   setTotal]   = useState(0);
  const [page,    setPage]    = useState(1);
  const [selected,setSelected]= useState(new Set());
  const [loading, setLoading] = useState(false);
  const [banner,  setBanner]  = useState(null);
  const LIMIT = 50;

  const load = useCallback(async (p = 1) => {
    setLoading(true);
    const res = await listWaiting({ page: p, limit: LIMIT, event_id: eventId });
    setLoading(false);
    if (res.ok) { setRows(res.rows); setTotal(res.total); setPage(p); setSelected(new Set()); }
  }, [eventId]);

  useEffect(() => { load(1); }, [load]);

  async function handleApproveOne(reg_id) {
    const res = await approveOne(reg_id);
    if (res.ok) { setBanner({ type:'success', msg: 'Approved.' }); load(page); }
    else setBanner({ type:'error', msg: res.message });
  }

  async function handleApproveSelected() {
    if (selected.size === 0) return;
    const res = await approveMany([...selected]);
    if (res.ok) { setBanner({ type:'success', msg: `Approved ${res.approved} student(s).` }); load(page); }
    else setBanner({ type:'error', msg: res.message });
  }

  function toggleSelect(id) {
    setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function toggleAll() {
    setSelected(s => s.size === rows.length ? new Set() : new Set(rows.map(r => r.id)));
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="stack-sm" style={{ marginBottom: 24 }}>
      <div className="section-header">
        <h3 style={{ fontWeight: 700 }}>Waiting list ({total})</h3>
        {selected.size > 0 && (
          <button className="btn btn-primary" style={{ padding: '8px 16px' }} onClick={handleApproveSelected}>
            ✓ Approve selected ({selected.size})
          </button>
        )}
      </div>

      {banner && (
        <div className={`banner banner-${banner.type}`} role="alert">
          {banner.msg}
          <button className="btn-link" style={{ marginLeft: 8, fontSize: '0.8rem' }} onClick={() => setBanner(null)}>✕</button>
        </div>
      )}

      {loading ? <p className="loading-text">Loading…</p> : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th><input type="checkbox" onChange={toggleAll}
                    checked={selected.size === rows.length && rows.length > 0} /></th>
                  <th>#</th><th>Name</th><th>Roll No</th><th>Branch</th><th>Registered</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={7} style={{ textAlign:'center', color:'var(--color-text-muted)' }}>No students waiting.</td></tr>
                ) : rows.map((r, i) => (
                  <tr key={r.id}>
                    <td><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggleSelect(r.id)} /></td>
                    <td>{(page-1)*LIMIT+i+1}</td>
                    <td>{r.name}</td>
                    <td style={{ fontFamily:'monospace' }}>{r.roll_no}</td>
                    <td>{r.branch}</td>
                    <td style={{ fontSize:'0.8rem' }}>{fmt(r.created_at)}</td>
                    <td>
                      <button className="btn btn-primary" style={{ padding:'4px 12px', fontSize:'0.8rem', minHeight:36 }}
                        onClick={() => handleApproveOne(r.id)}>Approve</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span className="pagination-info">{total === 0 ? 'No results' : `${(page-1)*LIMIT+1}–${Math.min(page*LIMIT,total)} of ${total}`}</span>
            <div className="pagination-controls">
              <button className="page-btn" onClick={() => load(page-1)} disabled={page<=1}>‹</button>
              <button className="page-btn current">{page}/{totalPages}</button>
              <button className="page-btn" onClick={() => load(page+1)} disabled={page>=totalPages}>›</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// ── Sub-section: Roll master ──────────────────────────────────
function RollMasterSection({ eventId }) {
  const me = useAdmin();
  const [rows,    setRows]    = useState([]);
  const [total,   setTotal]   = useState(0);
  const [page,    setPage]    = useState(1);
  const [q,       setQ]       = useState('');
  const [loading, setLoading] = useState(false);
  const [banner,  setBanner]  = useState(null);
  const LIMIT = 50;

  // Add one
  const [oneRoll, setOneRoll] = useState('');
  const [oneName, setOneName] = useState('');
  const [addingOne, setAddingOne] = useState(false);

  // Bulk
  const [bulkText,    setBulkText]    = useState('');
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkLoading, setBulkLoading] = useState(false);

  // Reset pass
  const [resetRoll,   setResetRoll]   = useState('');
  const [resetting,   setResetting]   = useState(false);

  // Delete all
  const [delAllConfirm, setDelAllConfirm] = useState('');
  const [deletingAll,   setDeletingAll]   = useState(false);

  async function load(p = 1, search = q) {
    setLoading(true);
    const params = { event_id: eventId, page: p, limit: LIMIT };
    if (search) params.q = search;
    const res = await listRollMaster(params);
    setLoading(false);
    if (res.ok) { setRows(res.rows); setTotal(res.total); setPage(p); }
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    listRollMaster({ event_id: eventId, page: 1, limit: LIMIT }).then(res => {
      if (!active) return;
      setLoading(false);
      if (res.ok) { setRows(res.rows); setTotal(res.total); setPage(1); }
    });
    return () => { active = false; };
  }, [eventId]);

  async function handleAddOne(e) {
    e.preventDefault();
    if (!oneRoll.trim()) return;
    setAddingOne(true);
    const res = await addRollOne({ roll_no: oneRoll.trim(), name: oneName.trim() || null, event_id: eventId });
    setAddingOne(false);
    if (res.ok) { setBanner({ type:'success', msg: `Roll ${oneRoll.trim().toUpperCase()} added.` }); setOneRoll(''); setOneName(''); load(1,''); }
    else setBanner({ type:'error', msg: res.message });
  }

  function handleBulkParse() {
    const { valid, invalid } = parseRollCsv(bulkText);
    setBulkPreview({ valid, invalid });
  }

  async function handleBulkUpload() {
    if (!bulkPreview || bulkPreview.valid.length === 0) return;
    setBulkLoading(true);
    const res = await addRollBulk(bulkPreview.valid, eventId);
    setBulkLoading(false);
    if (res.ok) {
      setBanner({ type:'success', msg: `Added ${res.added} rolls. ${res.duplicates} duplicates skipped.` });
      setBulkText(''); setBulkPreview(null); load(1,'');
    } else {
      setBanner({ type:'error', msg: res.message });
    }
  }

  async function handleDeleteOne(roll_no) {
    if (!window.confirm(`Delete roll ${roll_no}?`)) return;
    const res = await deleteRollOne(roll_no, eventId);
    if (res.ok) { setBanner({ type:'success', msg: `Deleted ${roll_no}.` }); load(page, q); }
    else setBanner({ type:'error', msg: res.message });
  }

  async function handleDeleteAll(e) {
    e.preventDefault();
    if (delAllConfirm !== 'DELETE ALL') return;
    setDeletingAll(true);
    const res = await deleteRollAll(eventId);
    setDeletingAll(false);
    if (res.ok) { setBanner({ type:'success', msg: `Deleted ${res.deleted} rolls.` }); setDelAllConfirm(''); load(1,''); }
    else setBanner({ type:'error', msg: res.message });
  }

  async function handleResetPass(e) {
    e.preventDefault();
    if (!resetRoll.trim()) return;
    if (!window.confirm(`Reset pass for roll ${resetRoll.trim().toUpperCase()}? They can register again.`)) return;
    setResetting(true);
    const res = await resetPass(resetRoll.trim(), eventId);
    setResetting(false);
    if (res.ok) { setBanner({ type:'success', msg: 'Pass reset. Student can register again.' }); setResetRoll(''); }
    else setBanner({ type:'error', msg: res.message });
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="stack">
      <h3 style={{ fontWeight: 700, fontSize: '1rem' }}>Roll Master ({total})</h3>

      {banner && (
        <div className={`banner banner-${banner.type}`} role="alert">
          {banner.msg}
          <button className="btn-link" style={{ marginLeft:8, fontSize:'0.8rem' }} onClick={() => setBanner(null)}>✕</button>
        </div>
      )}

      {/* Search */}
      <form className="search-row" onSubmit={e => { e.preventDefault(); load(1, q); }} role="search">
        <input type="search" className="search-input" placeholder="Search roll no…"
          value={q} onChange={e => setQ(e.target.value)} />
        <button type="submit" className="btn btn-primary" style={{ padding:'0 20px' }}>Search</button>
        {q && <button type="button" className="btn btn-secondary" style={{ padding:'0 16px' }}
          onClick={() => { setQ(''); load(1,''); }}>Clear</button>}
      </form>

      {/* Table */}
      {loading ? <p className="loading-text">Loading…</p> : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead><tr><th>#</th><th>Roll No</th><th>Name</th><th>Action</th></tr></thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={4} style={{ textAlign:'center', color:'var(--color-text-muted)' }}>No rolls yet.</td></tr>
                ) : rows.map((r, i) => (
                  <tr key={r.roll_no}>
                    <td>{(page-1)*LIMIT+i+1}</td>
                    <td style={{ fontFamily:'monospace' }}>{r.roll_no}</td>
                    <td>{r.name ?? '—'}</td>
                    <td>
                      <button className="btn btn-danger" style={{ padding:'4px 10px', fontSize:'0.8rem', minHeight:32 }}
                        onClick={() => handleDeleteOne(r.roll_no)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pagination">
            <span className="pagination-info">{total===0?'No results':`${(page-1)*LIMIT+1}–${Math.min(page*LIMIT,total)} of ${total}`}</span>
            <div className="pagination-controls">
              <button className="page-btn" onClick={() => load(page-1)} disabled={page<=1}>‹</button>
              <button className="page-btn current">{page}/{totalPages}</button>
              <button className="page-btn" onClick={() => load(page+1)} disabled={page>=totalPages}>›</button>
            </div>
          </div>
        </>
      )}

      {/* Add one */}
      <div className="card">
        <h4 style={{ fontWeight:700, marginBottom:8 }}>Add one roll</h4>
        <form onSubmit={handleAddOne} style={{ display:'flex', gap:8, flexWrap:'wrap' }} noValidate>
          <input type="text" className="form-input" style={{ flex:1, minWidth:100 }} value={oneRoll}
            onChange={e => setOneRoll(e.target.value)} placeholder="Roll no." maxLength={12} autoCapitalize="characters" />
          <input type="text" className="form-input" style={{ flex:2, minWidth:140 }} value={oneName}
            onChange={e => setOneName(e.target.value)} placeholder="Name (optional)" maxLength={120} />
          <button type="submit" className="btn btn-primary" disabled={addingOne}>Add</button>
        </form>
      </div>

      {/* Bulk upload */}
      <div className="card stack-sm">
        <h4 style={{ fontWeight:700 }}>Bulk upload</h4>
        <p className="text-muted" style={{ fontSize:'0.85rem' }}>Paste roll numbers or upload a CSV. One roll per line. Optional name after a comma: <code>ROLL_NO,Full Name</code></p>
        <textarea
          className="form-input"
          rows={6}
          value={bulkText}
          onChange={e => { setBulkText(e.target.value); setBulkPreview(null); }}
          placeholder={'ROLL001,Full Name\nROLL002,Full Name'}
          style={{ fontFamily:'monospace', fontSize:'0.85rem' }}
        />
        <button className="btn btn-secondary" onClick={handleBulkParse} disabled={!bulkText.trim()}>
          Preview
        </button>
        {bulkPreview && (
          <div className="bulk-preview">
            <div className="bulk-stats">
              <span className="bulk-stat added">✓ {bulkPreview.valid.length} valid</span>
              <span className="bulk-stat invalid">✗ {bulkPreview.invalid.length} invalid</span>
            </div>
            {bulkPreview.invalid.length > 0 && (
              <p style={{ fontSize:'0.82rem', color:'var(--color-error)', marginBottom:8 }}>
                Invalid rows (skipped): {bulkPreview.invalid.slice(0,5).join(', ')}{bulkPreview.invalid.length > 5 ? '…' : ''}
              </p>
            )}
            <button className="btn btn-primary" onClick={handleBulkUpload}
              disabled={bulkLoading || bulkPreview.valid.length === 0}>
              {bulkLoading ? 'Uploading…' : `Upload ${bulkPreview.valid.length} rolls`}
            </button>
          </div>
        )}
      </div>

      {/* Reset pass */}
      <div className="card">
        <h4 style={{ fontWeight:700, marginBottom:8 }}>Reset a student's pass</h4>
        <p className="text-muted" style={{ fontSize:'0.85rem', marginBottom:8 }}>Deletes their registration so they can register again on their device.</p>
        <form onSubmit={handleResetPass} style={{ display:'flex', gap:8, flexWrap:'wrap' }} noValidate>
          <input type="text" className="form-input" style={{ flex:1, minWidth:120 }} value={resetRoll}
            onChange={e => setResetRoll(e.target.value)} placeholder="Roll no." maxLength={12} autoCapitalize="characters" />
          <button type="submit" className="btn btn-danger" disabled={resetting || !resetRoll.trim()}>
            {resetting ? 'Resetting…' : 'Reset pass'}
          </button>
        </form>
      </div>

      {/* Delete all (super only) */}
      {me.is_super && (
        <div className="card" style={{ borderColor:'var(--color-error)' }}>
          <h4 style={{ fontWeight:700, color:'var(--color-error)', marginBottom:8 }}>Delete all rolls</h4>
          <p className="text-muted" style={{ fontSize:'0.85rem', marginBottom:8 }}>Removes every roll from the master list. No registrations are deleted. Type <strong>DELETE ALL</strong> to confirm.</p>
          <form onSubmit={handleDeleteAll} style={{ display:'flex', gap:8, flexWrap:'wrap' }} noValidate>
            <input type="text" className="form-input" style={{ flex:1, minWidth:140 }} value={delAllConfirm}
              onChange={e => setDelAllConfirm(e.target.value)} placeholder='Type "DELETE ALL"' />
            <button type="submit" className="btn btn-danger"
              disabled={deletingAll || delAllConfirm !== 'DELETE ALL'}>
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
  const [loading,   setLoading]   = useState(true);

  useEffect(() => {
    adminDashboard().then(res => {
      if (res.ok) setEventInfo(res.event);
      setLoading(false);
    });
  }, []);

  const [tab, setTab] = useState('limit');

  if (loading) return <p className="loading-text">Loading…</p>;
  if (!eventInfo) return <div className="banner banner-error">Could not load event info.</div>;

  return (
    <div className="stack">
      <h2 style={{ fontWeight:700, color:'var(--color-primary)' }}>QR Data</h2>

      <div className="sub-tabs">
        {[
          { id:'limit',   label:'Limit & waiting' },
          { id:'master',  label:'Roll master' },
        ].map(t => (
          <button key={t.id} className={`sub-tab-btn${tab===t.id?' active':''}`}
            onClick={() => setTab(t.id)}>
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
              onUpdate={n => setEventInfo(e => ({ ...e, pass_limit: n }))}
            />
          )}
          <WaitingSection eventId={eventInfo.id} />
        </>
      )}
      {tab === 'master' && <RollMasterSection eventId={eventInfo.id} />}
    </div>
  );
}
