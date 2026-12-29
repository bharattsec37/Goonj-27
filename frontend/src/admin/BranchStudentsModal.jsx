import { useCallback, useEffect, useRef, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { deleteBranchStudentOne, listBranchStudents } from '../lib/api.js';

export default function BranchStudentsModal({ branch, onClose, onChanged }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [registeredCount, setRegisteredCount] = useState(0);
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const mountedRef = useRef(false);
  const LIMIT = 25;

  const load = useCallback(
    async (nextPage = 1, search = '') => {
      setLoading(true);
      setError(null);
      const params = { page: nextPage, limit: LIMIT };
      if (search.trim()) params.q = search.trim();
      const res = await listBranchStudents(branch.id, params);
      setLoading(false);
      if (res.ok) {
        setRows(res.rows);
        setTotal(res.total);
        setRegisteredCount(res.registered_count ?? 0);
        setPage(nextPage);
        setAppliedQ(search.trim());
      } else {
        setError(res);
      }
    },
    [branch.id],
  );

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
        load(1, qInput);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [qInput, appliedQ, load]);

  async function handleDeleteOne(rollNo) {
    if (
      !window.confirm(
        `Remove roll ${rollNo} from ${branch.name} master list?\n\n(If this student already registered, their pass stays active unless you reset it separately.)`,
      )
    ) {
      return;
    }
    const res = await deleteBranchStudentOne(branch.id, rollNo);
    if (res.ok) {
      onChanged();
      load(page, appliedQ);
    } else {
      setError(res);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / LIMIT));

  return (
    <div
      className="confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`${branch.name} student list`}
    >
      <div className="confirm-box" style={{ maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }}>
        <div className="section-header">
          <div>
            <h3>{branch.name} — Master Roll List</h3>
            <p className="text-muted" style={{ fontSize: '0.82rem' }}>
              {total} in master · {registeredCount} registered
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>

        <ErrorBanner error={error} onRetry={() => load(page, appliedQ)} style={{ marginBottom: 10 }} />

        <form
          className="search-row"
          style={{ marginBottom: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            load(1, qInput);
          }}
        >
          <input
            type="search"
            className="search-input"
            placeholder="Search roll no., name, year, or section…"
            value={qInput}
            onChange={(e) => setQInput(e.target.value)}
            aria-label="Search branch students"
          />
          <button type="submit" className="btn btn-primary" style={{ padding: '0 16px' }}>
            Search
          </button>
        </form>

        {loading ? (
          <p className="loading-text">Loading…</p>
        ) : (
          <>
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Roll No</th>
                    <th>Name</th>
                    <th>Year</th>
                    <th>Section</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}
                      >
                        No student rows in this branch.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.roll_no}>
                        <td style={{ fontFamily: 'monospace' }}>{r.roll_no}</td>
                        <td>{r.name || '—'}</td>
                        <td>{r.year || '—'}</td>
                        <td>{r.section || '—'}</td>
                        <td>
                          <button
                            type="button"
                            className="btn-icon"
                            onClick={() => handleDeleteOne(r.roll_no)}
                            aria-label={`Delete roll ${r.roll_no}`}
                          >
                            🗑
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <div className="pagination" style={{ marginTop: 10 }}>
              <span className="pagination-info">
                Page {page} of {totalPages}
              </span>
              <div className="pagination-controls">
                <button
                  type="button"
                  className="page-btn"
                  disabled={page <= 1}
                  onClick={() => load(page - 1, appliedQ)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="page-btn"
                  disabled={page >= totalPages}
                  onClick={() => load(page + 1, appliedQ)}
                >
                  ›
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
