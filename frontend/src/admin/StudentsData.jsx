import { useEffect, useState } from 'react';
import { exportStudents, listStudents } from '../lib/api.js';
import BranchStatsChart from './BranchStatsChart.jsx';

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

function useStudents(type) {
  const [rows,    setRows]    = useState([]);
  const [total,   setTotal]   = useState(0);
  const [page,    setPage]    = useState(1);
  const [q,       setQ]       = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState(null);
  const LIMIT = 50;

  async function load(p = 1, search = q) {
    setLoading(true);
    const params = { type, page: p, limit: LIMIT };
    if (search) params.q = search;
    const res = await listStudents(params);
    setLoading(false);
    if (res.ok) { setRows(res.rows); setTotal(res.total); setPage(p); }
    else setError(res.message);
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    listStudents({ type, page: 1, limit: LIMIT }).then(res => {
      if (!active) return;
      setLoading(false);
      if (res.ok) { setRows(res.rows); setTotal(res.total); setPage(1); }
      else setError(res.message);
    });
    return () => { active = false; };
  }, [type]);

  function handleSearch(e) {
    e.preventDefault();
    load(1, q);
  }

  return { rows, total, page, q, setQ, loading, error, load, handleSearch, LIMIT };
}

function StudentsTable({ type }) {
  const { rows, total, page, q, setQ, loading, error, load, handleSearch, LIMIT } = useStudents(type);
  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  async function handleExport(format) {
    const url = await exportStudents(type, format);
    const a = document.createElement('a');
    a.href = url; a.download = ''; a.click();
  }

  if (error) return <div className="banner banner-error">{error}</div>;

  return (
    <div className="stack">
      <div className="section-header">
        <h3 style={{ fontWeight: 700, fontSize: '1rem' }}>
          {type === 'attended' ? 'Attended' : 'Registered'} ({total})
        </h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary" style={{ padding: '8px 14px', fontSize: '0.85rem' }}
            onClick={() => handleExport('csv')}>⬇ CSV</button>
          <button className="btn btn-secondary" style={{ padding: '8px 14px', fontSize: '0.85rem' }}
            onClick={() => handleExport('docx')}>⬇ DOCX</button>
        </div>
      </div>

      <form className="search-row" onSubmit={handleSearch} role="search">
        <input type="search" className="search-input" placeholder="Search name or roll no…"
          value={q} onChange={e => setQ(e.target.value)} aria-label="Search students" />
        <button type="submit" className="btn btn-primary" style={{ padding: '0 20px' }}>Search</button>
        {q && <button type="button" className="btn btn-secondary" style={{ padding: '0 16px' }}
          onClick={() => { setQ(''); load(1, ''); }}>Clear</button>}
      </form>

      {loading ? <p className="loading-text">Loading…</p> : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th><th>Name</th><th>Roll No</th><th>Branch</th>
                  {type === 'registered' && <th>Status</th>}
                  <th>Registered</th>
                  {type === 'attended' && <><th>Attended</th><th>Entered by</th></>}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={8} style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>No results.</td></tr>
                ) : rows.map((r, i) => (
                  <tr key={r.id ?? i}>
                    <td>{(page - 1) * LIMIT + i + 1}</td>
                    <td>{r.name}</td>
                    <td style={{ fontFamily: 'monospace' }}>{r.roll_no}</td>
                    <td>{r.branch}</td>
                    {type === 'registered' && (
                      <td>
                        <span className={`status-badge status-${r.status}`}>{r.status}</span>
                      </td>
                    )}
                    <td style={{ fontSize: '0.8rem' }}>{fmt(r.created_at)}</td>
                    {type === 'attended' && (
                      <>
                        <td style={{ fontSize: '0.8rem' }}>{fmt(r.attended_at)}</td>
                        <td style={{ fontSize: '0.8rem' }}>{r.attended_by_name ?? r.attended_by ?? '—'}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pagination">
            <span className="pagination-info">
              {total === 0 ? 'No results' : `${(page-1)*LIMIT+1}–${Math.min(page*LIMIT,total)} of ${total}`}
            </span>
            <div className="pagination-controls">
              <button className="page-btn" onClick={() => load(page-1)} disabled={page <= 1}>‹</button>
              <button className="page-btn current">{page} / {totalPages}</button>
              <button className="page-btn" onClick={() => load(page+1)} disabled={page >= totalPages}>›</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default function StudentsData() {
  const [tab, setTab] = useState('registered');
  return (
    <div className="stack">
      <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Students Data</h2>
      <BranchStatsChart />
      <div className="sub-tabs">
        {['registered','attended'].map(t => (
          <button key={t} className={`sub-tab-btn${tab===t?' active':''}`}
            onClick={() => setTab(t)} aria-current={tab===t?'page':undefined}>
            {t.charAt(0).toUpperCase()+t.slice(1)}
          </button>
        ))}
      </div>
      <StudentsTable key={tab} type={tab} />
    </div>
  );
}
