import { memo, useCallback, useEffect, useRef, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { exportStudents, listStudents } from '../lib/api.js';
import BranchStatsChart from './BranchStatsChart.jsx';

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

/**
 * Isolated search input with 300 ms debounce so typing does NOT re-render the 50-row table
 * on every keystroke.
 */
function DebouncedStudentSearch({ appliedQuery, onSearch }) {
  const [input, setInput] = useState(appliedQuery);
  const mountedRef = useRef(false);

  useEffect(() => {
    setInput(appliedQuery);
  }, [appliedQuery]);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return undefined;
    }
    const timer = setTimeout(() => {
      if (input.trim() !== appliedQuery) {
        onSearch(input.trim());
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [input, appliedQuery, onSearch]);

  return (
    <form
      className="search-row"
      onSubmit={(e) => {
        e.preventDefault();
        onSearch(input.trim());
      }}
      role="search"
    >
      <input
        type="search"
        className="search-input"
        placeholder="Search name or roll no…"
        value={input}
        onChange={(e) => setInput(e.target.value)}
        aria-label="Search students"
      />
      <button type="submit" className="btn btn-primary" style={{ padding: '0 20px' }}>
        Search
      </button>
      {(input || appliedQuery) && (
        <button
          type="button"
          className="btn btn-secondary"
          style={{ padding: '0 16px' }}
          onClick={() => {
            setInput('');
            onSearch('');
          }}
        >
          Clear
        </button>
      )}
    </form>
  );
}

const StudentsTableRows = memo(function StudentsTableRows({ rows, type, page, limit, query }) {
  if (rows.length === 0) {
    const emptyText = query
      ? `No ${type} students match "${query}".`
      : type === 'attended'
        ? 'No students have attended yet.'
        : 'No students registered yet.';
    return (
      <tr>
        <td colSpan={8} style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>
          {emptyText}
        </td>
      </tr>
    );
  }

  return rows.map((r, i) => (
    <tr key={r.id ?? i}>
      <td>{(page - 1) * limit + i + 1}</td>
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
  ));
});

function StudentsTable({ type }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [appliedQuery, setAppliedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const LIMIT = 50;

  const load = useCallback(
    async (p = 1, search = '') => {
      setLoading(true);
      setError(null);
      const params = { type, page: p, limit: LIMIT };
      if (search) params.q = search;
      const res = await listStudents(params);
      setLoading(false);
      if (res.ok) {
        setRows(res.rows);
        setTotal(res.total);
        setPage(p);
        setAppliedQuery(search);
      } else {
        setError(res);
      }
    },
    [type],
  );

  useEffect(() => {
    load(1, '');
  }, [load]);

  const handleSearch = useCallback(
    (nextQuery) => {
      load(1, nextQuery);
    },
    [load],
  );

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  function handleExport(format) {
    const url = exportStudents(type, format);
    const a = document.createElement('a');
    a.href = url;
    a.download = '';
    a.click();
  }

  return (
    <div className="stack">
      <div className="section-header">
        <h3 style={{ fontWeight: 700, fontSize: '1rem' }}>
          {type === 'attended' ? 'Attended' : 'Registered'} ({total})
        </h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '8px 14px', fontSize: '0.85rem' }}
            onClick={() => handleExport('csv')}
          >
            ⬇ CSV
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '8px 14px', fontSize: '0.85rem' }}
            onClick={() => handleExport('docx')}
          >
            ⬇ DOCX
          </button>
        </div>
      </div>

      <DebouncedStudentSearch appliedQuery={appliedQuery} onSearch={handleSearch} />

      {error ? (
        <ErrorBanner error={error} onRetry={() => load(page, appliedQuery)} />
      ) : loading ? (
        <p className="loading-text">Loading…</p>
      ) : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Name</th>
                  <th>Roll No</th>
                  <th>Branch</th>
                  {type === 'registered' && <th>Status</th>}
                  <th>Registered</th>
                  {type === 'attended' && (
                    <>
                      <th>Attended</th>
                      <th>Entered by</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                <StudentsTableRows
                  rows={rows}
                  type={type}
                  page={page}
                  limit={LIMIT}
                  query={appliedQuery}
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
                type="button"
                className="page-btn"
                onClick={() => load(page - 1, appliedQuery)}
                disabled={page <= 1}
              >
                ‹
              </button>
              <button type="button" className="page-btn current">
                {page} / {totalPages}
              </button>
              <button
                type="button"
                className="page-btn"
                onClick={() => load(page + 1, appliedQuery)}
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

export default function StudentsData() {
  const [tab, setTab] = useState('registered');
  return (
    <div className="stack">
      <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Students Data</h2>
      {/* Chart and table load independently: failure in one never breaks the other */}
      <BranchStatsChart />
      <div className="sub-tabs">
        {['registered', 'attended'].map((t) => (
          <button
            key={t}
            className={`sub-tab-btn${tab === t ? ' active' : ''}`}
            onClick={() => setTab(t)}
            aria-current={tab === t ? 'page' : undefined}
          >
            {t.charAt(0).toUpperCase() + t.slice(1)}
          </button>
        ))}
      </div>
      <StudentsTable key={tab} type={tab} />
    </div>
  );
}
