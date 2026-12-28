import { useCallback, useEffect, useState } from 'react';
import { deleteBranchStudentOne, listBranchStudents } from '../lib/api.js';

export default function BranchStudentsModal({ branch, onClose, onChanged }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [registeredCount, setRegisteredCount] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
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
      } else {
        setError(res.message || 'Could not load students.');
      }
    },
    [branch.id],
  );

  useEffect(() => {
    load(1, '');
  }, [load]);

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
      load(page, q);
    } else {
      setError(res.message || 'Failed to delete student row.');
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

        {error && (
          <div className="banner banner-error" role="alert" style={{ marginBottom: 10 }}>
            {error}
          </div>
        )}

        <form
          className="search-row"
          style={{ marginBottom: 10 }}
          onSubmit={(e) => {
            e.preventDefault();
            load(1, q);
          }}
        >
          <input
            type="search"
            className="search-input"
            placeholder="Search roll no., name, year, or section…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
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
                      <td colSpan={5} style={{ textAlign: 'center', color: 'var(--color-text-muted)' }}>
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
                  onClick={() => load(page - 1, q)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="page-btn"
                  disabled={page >= totalPages}
                  onClick={() => load(page + 1, q)}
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
