import { useCallback, useEffect, useRef, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { listLogs } from '../lib/api.js';

function fmt(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

export default function Logs() {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const mountedRef = useRef(false);
  const LIMIT = 50;

  const load = useCallback(async (p = 1, search = '') => {
    setLoading(true);
    setError(null);
    const params = { page: p, limit: LIMIT };
    if (search) params.q = search;
    const res = await listLogs(params);
    setLoading(false);
    if (res.ok) {
      setRows(res.rows);
      setTotal(res.total);
      setPage(p);
      setAppliedQ(search);
    } else {
      setError(res);
    }
  }, []);

  useEffect(() => {
    load(1, '');
  }, [load]);

  // 300ms debounced search
  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return undefined;
    }
    const timer = setTimeout(() => {
      if (qInput.trim() !== appliedQ) {
        load(1, qInput.trim());
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [qInput, appliedQ, load]);

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div className="stack">
      <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Audit Logs</h2>

      <form
        className="search-row"
        onSubmit={(e) => {
          e.preventDefault();
          load(1, qInput.trim());
        }}
        role="search"
      >
        <input
          type="search"
          className="search-input"
          placeholder="Search action or admin name…"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          aria-label="Search logs"
        />
        <button type="submit" className="btn btn-primary" style={{ padding: '0 20px' }}>
          Search
        </button>
        {(qInput || appliedQ) && (
          <button
            type="button"
            className="btn btn-secondary"
            style={{ padding: '0 16px' }}
            onClick={() => {
              setQInput('');
              load(1, '');
            }}
          >
            Clear
          </button>
        )}
      </form>

      {error ? (
        <ErrorBanner error={error} onRetry={() => load(page, appliedQ)} />
      ) : loading ? (
        <p className="loading-text">Loading…</p>
      ) : (
        <>
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Admin</th>
                  <th>Action</th>
                  <th>Detail</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}
                    >
                      No log entries.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id}>
                      <td style={{ fontSize: '0.78rem', whiteSpace: 'nowrap' }}>{fmt(r.at)}</td>
                      <td style={{ fontWeight: 600 }}>{r.admin_name}</td>
                      <td>
                        <code
                          style={{
                            fontSize: '0.78rem',
                            background: 'var(--color-surface)',
                            padding: '1px 5px',
                            borderRadius: 3,
                          }}
                        >
                          {r.action}
                        </code>
                      </td>
                      <td
                        style={{
                          fontSize: '0.78rem',
                          color: 'var(--color-text-muted)',
                          maxWidth: 240,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {JSON.stringify(r.detail)}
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
                type="button"
                className="page-btn"
                onClick={() => load(page - 1, appliedQ)}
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
                onClick={() => load(page + 1, appliedQ)}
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
