import { useCallback, useEffect, useId, useRef, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { getBranchStats } from '../lib/api.js';

const POLL_INTERVAL_MS = 30_000;

function formatTime(iso) {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  } catch {
    return '—';
  }
}

function attendancePct(registered, attended) {
  if (!registered || registered <= 0) return 0;
  return Math.round((attended / registered) * 100);
}

export default function BranchStatsChart() {
  const patternId = useId().replace(/:/g, '_');
  const [stats, setStats] = useState(null);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [showTable, setShowTable] = useState(false);
  const timerRef = useRef(null);
  const pausedOnErrorRef = useRef(false);

  const fetchStats = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    const res = await getBranchStats();
    setRefreshing(false);
    if (res.ok) {
      pausedOnErrorRef.current = false;
      setError(null);
      setStats(res);
    } else {
      pausedOnErrorRef.current = true;
      setError(res);
    }
  }, []);

  useEffect(() => {
    fetchStats(false);

    function scheduleTick() {
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(async () => {
        // Poll ONLY while tab is visible AND not paused due to an error (prevents retry storms)
        if (document.visibilityState === 'visible' && !pausedOnErrorRef.current) {
          await fetchStats(true);
        }
        scheduleTick();
      }, POLL_INTERVAL_MS);
    }

    function handleVisibility() {
      if (document.visibilityState === 'visible' && !pausedOnErrorRef.current) {
        fetchStats(true);
      }
    }

    scheduleTick();
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      clearTimeout(timerRef.current);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchStats]);

  if (error && !stats) {
    return <ErrorBanner error={error} onRetry={() => fetchStats(false)} />;
  }

  if (!stats) {
    return <p className="loading-text">Loading branch chart…</p>;
  }

  const rows = [...(stats.branches || [])].sort(
    (a, b) => b.registered - a.registered || (a.sort ?? 0) - (b.sort ?? 0),
  );
  const maxVal = Math.max(1, ...rows.map((r) => Math.max(r.registered, r.attended)));
  const totals = stats.totals || {
    in_master: 0,
    registered: 0,
    attended: 0,
    waiting: 0,
  };
  const totalPct = attendancePct(totals.registered, totals.attended);
  const isAllZero =
    totals.in_master === 0 &&
    totals.registered === 0 &&
    totals.attended === 0 &&
    totals.waiting === 0;

  return (
    <section
      className="card stack-sm"
      aria-label="Branch registration and attendance chart"
      style={{ minWidth: 0 }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>
            Branch Breakdown — Registered vs Attended
          </h3>
          <p className="text-muted" style={{ fontSize: '0.78rem', marginTop: 2 }}>
            Total: {totals.registered} registered · {totals.attended} attended ({totalPct}%) ·{' '}
            {totals.waiting} waiting · Last updated: {formatTime(stats.updated_at)}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 36, padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => setShowTable((v) => !v)}
          >
            {showTable ? 'Show as chart' : 'Show as table'}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 36, padding: '6px 12px', fontSize: '0.8rem' }}
            onClick={() => fetchStats(false)}
            disabled={refreshing}
          >
            {refreshing ? 'Refreshing…' : '↻ Refresh'}
          </button>
        </div>
      </div>

      {error && <ErrorBanner error={error} onRetry={() => fetchStats(false)} />}

      {/* Legend (colour-blind-safe: distinct hue + luminance + diagonal stripe pattern + text labels) */}
      {!showTable && rows.length > 0 && (
        <div
          style={{
            display: 'flex',
            gap: 16,
            flexWrap: 'wrap',
            fontSize: '0.8rem',
            paddingTop: 2,
          }}
          aria-hidden="true"
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: 3,
                background: '#1b2a4a',
                display: 'inline-block',
              }}
            />
            <strong>Registered</strong> (solid navy)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: 3,
                background:
                  'repeating-linear-gradient(45deg, #0f766e, #0f766e 3px, #139a8e 3px, #139a8e 6px)',
                border: '1px solid #0f766e',
                display: 'inline-block',
              }}
            />
            <strong>Attended</strong> (striped teal + %)
          </span>
        </div>
      )}

      {rows.length === 0 ? (
        <p className="text-muted" style={{ fontSize: '0.86rem' }}>
          No branches configured yet. Add branches in the Branches tab to view registration and
          attendance graphs.
        </p>
      ) : (
        <>
          {isAllZero && (
            <p className="text-muted" style={{ fontSize: '0.83rem' }}>
              No students registered yet across {rows.length} branch(es). Bars will fill
              automatically as students register and check in at the gate.
            </p>
          )}

          {showTable ? (
            <div className="admin-table-wrap">
              <table className="admin-table" aria-label="Branch registration and attendance table">
                <thead>
                  <tr>
                    <th>Branch</th>
                    <th>In Master</th>
                    <th>Registered</th>
                    <th>Attended</th>
                    <th>Attendance %</th>
                    <th>Waiting</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const pct = attendancePct(r.registered, r.attended);
                    return (
                      <tr key={r.branch_id ?? 'unassigned'}>
                        <td>{r.name}</td>
                        <td>{r.in_master}</td>
                        <td>{r.registered}</td>
                        <td>{r.attended}</td>
                        <td>{pct}%</td>
                        <td>{r.waiting}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total</td>
                    <td>{totals.in_master}</td>
                    <td>{totals.registered}</td>
                    <td>{totals.attended}</td>
                    <td>{totalPct}%</td>
                    <td>{totals.waiting}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {/* Shared SVG pattern definition */}
              <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
                <defs>
                  <pattern
                    id={patternId}
                    width="8"
                    height="8"
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <rect width="8" height="8" fill="#0f766e" />
                    <line x1="0" y1="0" x2="0" y2="8" stroke="#5eead4" strokeWidth="3" />
                  </pattern>
                </defs>
              </svg>

              {rows.map((r) => {
                const pct = attendancePct(r.registered, r.attended);
                const regWidthPct = Math.max(0, (r.registered / maxVal) * 100);
                const attWidthPct = Math.max(0, (r.attended / maxVal) * 100);

                return (
                  <div
                    key={r.branch_id ?? 'unassigned'}
                    role="group"
                    aria-label={`${r.name}: ${r.registered} registered, ${r.attended} attended (${pct}%), ${r.waiting} waiting, ${r.in_master} in master`}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      border: '1px solid var(--color-border)',
                      background: 'var(--color-surface)',
                      minWidth: 0,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 4,
                        fontSize: '0.84rem',
                        marginBottom: 6,
                      }}
                    >
                      <strong style={{ overflowWrap: 'anywhere' }}>{r.name}</strong>
                      <span className="text-muted" style={{ fontSize: '0.78rem' }}>
                        Master: {r.in_master} · Waiting: {r.waiting}
                      </span>
                    </div>

                    <svg
                      viewBox="0 0 320 42"
                      width="100%"
                      height="42"
                      role="img"
                      aria-label={`${r.name} bars: Registered ${r.registered}, Attended ${r.attended} (${pct}%)`}
                      style={{ display: 'block', overflow: 'visible' }}
                    >
                      <rect x="0" y="2" width="210" height="16" rx="3" fill="#e5e7eb" />
                      {regWidthPct > 0 && (
                        <rect
                          x="0"
                          y="2"
                          width={Math.max(3, (regWidthPct / 100) * 210)}
                          height="16"
                          rx="3"
                          fill="#1b2a4a"
                        />
                      )}
                      <text
                        x="216"
                        y="14"
                        fontSize="11"
                        fontWeight="700"
                        fill="#1a1a1a"
                        fontFamily="system-ui, sans-serif"
                      >
                        Reg: {r.registered}
                      </text>

                      <rect x="0" y="23" width="210" height="16" rx="3" fill="#e5e7eb" />
                      {attWidthPct > 0 && (
                        <rect
                          x="0"
                          y="23"
                          width={Math.max(3, (attWidthPct / 100) * 210)}
                          height="16"
                          rx="3"
                          fill={`url(#${patternId})`}
                        />
                      )}
                      <text
                        x="216"
                        y="35"
                        fontSize="11"
                        fontWeight="700"
                        fill="#0f766e"
                        fontFamily="system-ui, sans-serif"
                      >
                        Att: {r.attended} ({pct}%)
                      </text>
                    </svg>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
