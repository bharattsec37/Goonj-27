import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  finalizeBranchReplace,
  importBranchStudentsBatch,
  previewBranchConflicts,
} from '../lib/api.js';
import {
  IMPORT_BATCH_SIZE,
  MAX_FILE_ROWS,
  analyzeMappedRows,
  chunkRows,
  parseStudentSpreadsheetFile,
} from '../lib/studentFileParser.js';

function createImportSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `imp_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `imp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function buildCsvReport({ branchName, mode, summary, duplicateRows, invalidRows }) {
  const escape = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [
    ['Branch', branchName],
    ['Mode', mode],
    ['Added', summary.added],
    ['Updated', summary.updated],
    ['Unchanged', summary.unchanged],
    ['Removed (replace)', summary.removed],
    ['Kept because registered', summary.kept_registered],
    ['Conflicts (other branch)', summary.conflicts.length],
    ['Invalid rows skipped', invalidRows.length + summary.serverInvalid.length],
    ['Duplicates in file skipped', duplicateRows.length],
    [],
    ['Category', 'Roll No', 'Detail'],
  ];

  for (const c of summary.conflicts) {
    lines.push(['CONFLICT', c.roll_no, `Already assigned to ${c.existing_branch_name}`]);
  }
  for (const inv of invalidRows) {
    lines.push(['INVALID_CLIENT', inv.roll_no, `Line ${inv.line}: ${inv.reason}`]);
  }
  for (const inv of summary.serverInvalid) {
    lines.push(['INVALID_SERVER', inv.roll_no, inv.reason]);
  }
  for (const dup of duplicateRows) {
    lines.push([
      'DUPLICATE_IN_FILE',
      dup.roll_no,
      `Line ${dup.line} (first seen on line ${dup.firstLine})`,
    ]);
  }

  return lines.map((r) => r.map(escape).join(',')).join('\r\n');
}

export default function BranchUploadModal({
  branch = null,
  branches = [],
  stats = null,
  statsByBranch = null,
  isSuper = false,
  eventId = null,
  initialFile = null,
  onClose,
  onCompleted,
}) {
  const [selectedBranchId, setSelectedBranchId] = useState(
    branch ? String(branch.id) : branches[0] ? String(branches[0].id) : '',
  );
  const activeBranch =
    branch || branches.find((b) => String(b.id) === String(selectedBranchId)) || null;
  const activeStats =
    stats || (activeBranch && statsByBranch ? statsByBranch.get(activeBranch.id) : null);

  const [step, setStep] = useState('pick'); // 'pick' | 'map' | 'preview' | 'uploading' | 'done'
  const [mode, setMode] = useState('merge');
  const [forceMove, setForceMove] = useState(false); // ALWAYS unchecked by default (Bug 4)
  const [error, setError] = useState(null);

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState([]);
  const [dataRows, setDataRows] = useState([]);
  const [mapping, setMapping] = useState({ rollCol: -1, nameCol: -1, yearCol: -1, sectionCol: -1 });

  const [analysis, setAnalysis] = useState(null);
  const [conflictPreview, setConflictPreview] = useState(null);
  const [checkingConflicts, setCheckingConflicts] = useState(false);

  const [progress, setProgress] = useState({ current: 0, total: 1, finalizing: false });
  const [failedSession, setFailedSession] = useState(null);
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    if (!initialFile || !activeBranch) return;
    let cancelled = false;
    parseStudentSpreadsheetFile(initialFile)
      .then((parsed) => {
        if (cancelled) return;
        setFileName(initialFile.name);
        setHeaders(parsed.headers);
        setDataRows(parsed.dataRows);
        setMapping(parsed.suggestedMapping);
        setForceMove(false);
        setFailedSession(null);
        setStep('map');
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || 'Could not read spreadsheet.');
      });
    return () => {
      cancelled = true;
    };
    // Run only once on initial mount if initialFile was provided
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    if (!activeBranch) {
      setError('Please select a target branch first.');
      e.target.value = '';
      return;
    }
    try {
      const parsed = await parseStudentSpreadsheetFile(file);
      setFileName(file.name);
      setHeaders(parsed.headers);
      setDataRows(parsed.dataRows);
      setMapping(parsed.suggestedMapping);
      setForceMove(false);
      setFailedSession(null);
      setStep('map');
    } catch (err) {
      setError(err.message || 'Could not read spreadsheet.');
    }
  }

  async function handleProceedToPreview(e) {
    e.preventDefault();
    setError(null);
    if (!activeBranch) {
      setError('Please select a target branch.');
      return;
    }
    if (mapping.rollCol < 0 || mapping.nameCol < 0) {
      setError('Please select both Roll Number and Student Name columns.');
      return;
    }
    if (mapping.rollCol === mapping.nameCol) {
      setError('Roll Number and Student Name must be mapped to different columns.');
      return;
    }
    try {
      const res = analyzeMappedRows(headers, dataRows, mapping);
      setAnalysis(res);
      setForceMove(false);
      setConflictPreview(null);
      setFailedSession(null);
      setStep('preview');

      if (res.validRows.length > 0) {
        setCheckingConflicts(true);
        const previewRes = await previewBranchConflicts(
          activeBranch.id,
          res.validRows.map((r) => r.roll_no),
          eventId,
        );
        setCheckingConflicts(false);
        if (previewRes.ok) {
          setConflictPreview(previewRes);
        }
      }
    } catch (err) {
      setCheckingConflicts(false);
      setError(err.message || 'Failed to validate mapped columns.');
    }
  }

  async function executeSession(session) {
    if (!activeBranch) return;
    setError(null);
    setFailedSession(null);
    setStep('uploading');

    const { importId, expectedRows, batches, startIndex, agg, forceMoveVal } = session;
    setProgress({ current: startIndex, total: batches.length, finalizing: false });

    for (let i = startIndex; i < batches.length; i += 1) {
      const payload = {
        mode,
        force_move: Boolean(forceMoveVal),
        rows: batches[i],
        ...(importId ? { import_id: importId, expected_rows: expectedRows } : {}),
        ...(eventId ? { event_id: eventId } : {}),
      };
      const res = await importBranchStudentsBatch(activeBranch.id, payload);

      if (!res.ok) {
        setError(res);
        setFailedSession({
          importId,
          expectedRows,
          batches,
          startIndex: i,
          agg,
          forceMoveVal,
          finalizeOnly: false,
        });
        return;
      }

      agg.added += res.added ?? 0;
      agg.updated += res.updated ?? 0;
      agg.unchanged += res.unchanged ?? 0;
      agg.removed += res.removed ?? 0;
      agg.kept_registered = Math.max(agg.kept_registered, res.kept_registered ?? 0);
      agg.affectedRegistrations = Math.max(
        agg.affectedRegistrations,
        res.affected_registrations ?? 0,
      );
      if (Array.isArray(res.conflicts)) agg.conflicts.push(...res.conflicts);
      if (Array.isArray(res.invalid)) agg.serverInvalid.push(...res.invalid);

      setProgress({ current: i + 1, total: batches.length, finalizing: false });
    }

    if (mode === 'replace' && importId) {
      setProgress({ current: batches.length, total: batches.length, finalizing: true });
      const finRes = await finalizeBranchReplace(activeBranch.id, importId, eventId);
      if (!finRes.ok) {
        if (finRes.reason === 'IMPORT_SESSION_INCOMPLETE') {
          const totalInvalid = (analysis?.invalidRows.length ?? 0) + agg.serverInvalid.length;
          const totalConflicts = agg.conflicts.length;
          const taggedCount = finRes.rows_tagged ?? agg.added + agg.updated + agg.unchanged;
          const expCount = finRes.expected_rows ?? expectedRows;
          const reasons = [];
          if (totalInvalid > 0) reasons.push(`${totalInvalid} invalid row(s)`);
          if (totalConflicts > 0) {
            reasons.push(
              `${totalConflicts} cross-branch conflict(s) ("Move conflicting rolls" was unchecked)`,
            );
          }
          const reasonText = reasons.length > 0 ? ` due to ${reasons.join(' and ')}` : '';
          setError({
            ...finRes,
            message:
              `Replace finalization refused — NO existing rows in ${activeBranch.name} were deleted ` +
              `(${taggedCount} of ${expCount} expected rows tagged${reasonText}). ` +
              `Fix invalid rows or enable "Move conflicting rolls" (or use Merge mode) and upload again.`,
          });
          setSummary({ ...agg });
          setStep('refused');
          onCompleted?.({ branch: activeBranch, summary: agg });
          return;
        }
        setError(finRes);
        setFailedSession({
          importId,
          expectedRows,
          batches,
          startIndex: batches.length,
          agg,
          forceMoveVal,
          finalizeOnly: true,
        });
        return;
      }
      agg.removed = finRes.removed ?? 0;
      agg.kept_registered = finRes.kept_registered ?? 0;
      agg.affectedRegistrations = finRes.kept_registered ?? 0;
    }

    setSummary({ ...agg });
    setStep('done');
    onCompleted?.({ branch: activeBranch, summary: agg });
  }

  function handleStartFreshImport() {
    if (!analysis || analysis.validRows.length === 0 || !activeBranch) return;
    const effectiveForceMove = isSuper ? forceMove : false;
    let expectedRows;
    if (mode === 'replace') {
      expectedRows = analysis.validRows.length + analysis.invalidRows.length;
    }
    const batches = chunkRows(analysis.validRows, IMPORT_BATCH_SIZE);
    const importId = mode === 'replace' ? createImportSessionId() : undefined;
    const agg = {
      added: 0,
      updated: 0,
      unchanged: 0,
      removed: 0,
      kept_registered: 0,
      affectedRegistrations: 0,
      conflicts: [],
      serverInvalid: [],
    };
    executeSession({
      importId,
      expectedRows,
      batches,
      startIndex: 0,
      agg,
      forceMoveVal: effectiveForceMove,
    });
  }

  async function handleRetryFailedSession() {
    if (!failedSession || !activeBranch) return;
    if (failedSession.finalizeOnly) {
      setError(null);
      const { importId, batches, agg } = failedSession;
      setFailedSession(null);
      setProgress({ current: batches.length, total: batches.length, finalizing: true });
      const finRes = await finalizeBranchReplace(activeBranch.id, importId, eventId);
      if (!finRes.ok) {
        setError(finRes);
        setFailedSession(failedSession);
        return;
      }
      agg.removed = finRes.removed ?? 0;
      agg.kept_registered = finRes.kept_registered ?? 0;
      agg.affectedRegistrations = finRes.kept_registered ?? 0;
      setSummary({ ...agg });
      setStep('done');
      onCompleted?.({ branch: activeBranch, summary: agg });
      return;
    }
    executeSession(failedSession);
  }

  function handleDownloadReport() {
    if (!summary || !analysis || !activeBranch) return;
    const csv = buildCsvReport({
      branchName: activeBranch.name,
      mode,
      summary,
      duplicateRows: analysis.duplicateRows,
      invalidRows: analysis.invalidRows,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `goonj-import-report-${activeBranch.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const branchLabel = activeBranch?.name || 'Select branch';
  const conflictCount = conflictPreview?.conflict_rolls ?? 0;
  const regConflictCount = conflictPreview?.conflict_registrations ?? 0;

  return (
    <div
      className="confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Upload students for ${branchLabel}`}
    >
      <div className="confirm-box" style={{ maxWidth: 580, maxHeight: '90vh', overflowY: 'auto' }}>
        <h3>Upload Student Data — {branchLabel}</h3>

        <ErrorBanner error={error} style={{ marginTop: 10 }} />

        {step === 'pick' && (
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <p className="text-muted" style={{ fontSize: '0.86rem' }}>
              Choose a <strong>.csv</strong> or <strong>.xlsx</strong> file (up to {MAX_FILE_ROWS}{' '}
              rows). Format roll number columns as <strong>Text</strong> in Excel so leading zeros
              are preserved and scientific notation (e.g. <code>1.23E+11</code>) does not occur.
            </p>

            {!branch && (
              <div className="form-group">
                <label className="form-label" htmlFor="upload-target-branch">
                  Target branch (required)
                </label>
                <select
                  id="upload-target-branch"
                  className="form-select"
                  value={selectedBranchId}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                >
                  <option value="">— Select branch —</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="branch-import-mode">
                Import mode
              </label>
              <select
                id="branch-import-mode"
                className="form-select"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="merge">Merge (add new & update existing in {branchLabel})</option>
                {isSuper && (
                  <option value="replace">
                    Replace all {branchLabel} master data (Super Admin)
                  </option>
                )}
              </select>
            </div>

            {mode === 'replace' && activeBranch && (
              <div className="banner banner-waiting" style={{ fontSize: '0.84rem' }}>
                <strong>Replace warning:</strong> {activeStats?.in_master ?? 0} existing master rows
                in <strong>{activeBranch.name}</strong> will be replaced once all batches finish (an
                interrupted upload destroys nothing). Already-registered students keep both their
                active QR passes and their master recovery rows.
              </div>
            )}

            <div className="form-group">
              <label className="form-label" htmlFor="branch-file-input">
                Spreadsheet file (.csv or .xlsx)
              </label>
              <input
                id="branch-file-input"
                type="file"
                accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                className="form-input"
                disabled={!activeBranch}
                onChange={handleFileSelect}
              />
            </div>

            <div className="confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {step === 'map' && (
          <form className="stack-sm" style={{ marginTop: 12 }} onSubmit={handleProceedToPreview}>
            <p className="text-muted" style={{ fontSize: '0.85rem' }}>
              File: <strong>{fileName}</strong> ({dataRows.length} rows) →{' '}
              <strong>{branchLabel}</strong>. Map columns below; extra columns are stored as
              internal metadata (never exposed publicly).
            </p>

            {[
              { key: 'rollCol', label: 'Roll Number (required)', required: true },
              { key: 'nameCol', label: 'Student Name (required)', required: true },
              { key: 'yearCol', label: 'Year / Class (optional)', required: false },
              { key: 'sectionCol', label: 'Section / Division (optional)', required: false },
            ].map((field) => (
              <div className="form-group" key={field.key}>
                <label className="form-label" htmlFor={`map-${field.key}`}>
                  {field.label}
                </label>
                <select
                  id={`map-${field.key}`}
                  className="form-select"
                  value={mapping[field.key]}
                  onChange={(e) =>
                    setMapping((m) => ({ ...m, [field.key]: Number(e.target.value) }))
                  }
                >
                  <option value={-1}>{field.required ? '— Select column —' : '— None —'}</option>
                  {headers.map((h, idx) => (
                    <option key={idx} value={idx}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}

            <div className="confirm-actions">
              <button type="submit" className="btn btn-primary">
                Preview rows →
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setStep('pick')}>
                Back
              </button>
            </div>
          </form>
        )}

        {step === 'preview' && analysis && (
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <div className="bulk-stats" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <span className="status-badge status-confirmed">
                ✓ {analysis.validRows.length} valid
              </span>
              <span className="status-badge status-waiting">
                ⚠ {analysis.duplicateRows.length} duplicates in file
              </span>
              <span
                className="status-badge"
                style={{ background: 'var(--color-error-bg)', color: 'var(--color-error)' }}
              >
                ✗ {analysis.invalidRows.length} invalid
              </span>
              {conflictPreview && (
                <span className="status-badge status-waiting">
                  ⇄ {conflictCount} cross-branch conflict(s)
                </span>
              )}
            </div>

            {checkingConflicts && (
              <p className="text-muted" style={{ fontSize: '0.8rem' }}>
                Checking cross-branch roll conflicts…
              </p>
            )}

            {mode === 'replace' && activeBranch && (
              <div className="banner banner-waiting" style={{ fontSize: '0.84rem' }}>
                Confirming will replace master roll data for <strong>{activeBranch.name}</strong>{' '}
                only if every row in this file is valid and tagged. Registered students’ master rows
                and QR passes are never deleted.
              </div>
            )}

            {mode === 'replace' &&
              (analysis.invalidRows.length > 0 || (conflictCount > 0 && !forceMove)) && (
                <div className="banner banner-error" style={{ fontSize: '0.83rem' }}>
                  <strong>Replace safety guard:</strong> Because this file contains{' '}
                  {analysis.invalidRows.length > 0
                    ? `${analysis.invalidRows.length} invalid row(s)`
                    : ''}
                  {analysis.invalidRows.length > 0 && conflictCount > 0 && !forceMove ? ' and ' : ''}
                  {conflictCount > 0 && !forceMove
                    ? `${conflictCount} unmoved cross-branch conflict(s)`
                    : ''}
                  , Replace finalization will refuse to delete any existing rows in{' '}
                  <strong>{branchLabel}</strong>. Fix the file or enable &ldquo;Move conflicting
                  rolls&rdquo; (or switch to Merge mode).
                </div>
              )}

            {conflictCount > 0 && (
              <div className="banner banner-waiting" style={{ fontSize: '0.83rem' }}>
                <strong>Cross-branch conflict warning:</strong> {conflictCount} roll(s) in this file
                are currently assigned to another branch (affecting{' '}
                <strong>{regConflictCount}</strong> already-registered student(s)). By default,
                conflicting rolls are skipped safely.
              </div>
            )}

            {isSuper && (
              <div className="card" style={{ padding: '10px 12px', fontSize: '0.84rem' }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={forceMove}
                    onChange={(e) => setForceMove(e.target.checked)}
                    style={{ marginTop: 3 }}
                  />
                  <span>
                    Move conflicting rolls from other branches into{' '}
                    <strong>{branchLabel}</strong> (Super Admin)
                  </span>
                </label>
                <div
                  className="text-muted"
                  style={{ fontSize: '0.78rem', marginTop: 4, paddingLeft: 22 }}
                >
                  {conflictPreview
                    ? `Affects ${conflictCount} conflicting roll(s) and ${regConflictCount} already-registered student(s).`
                    : 'Moves any rolls currently belonging to another branch and updates matching registrations.'}
                </div>
              </div>
            )}

            {analysis.invalidRows.length > 0 && (
              <div
                className="card"
                style={{
                  background: 'var(--color-error-bg)',
                  fontSize: '0.8rem',
                  maxHeight: 130,
                  overflowY: 'auto',
                }}
              >
                <strong>Invalid rows (skipped):</strong>
                <ul style={{ paddingLeft: 18, marginTop: 4 }}>
                  {analysis.invalidRows.slice(0, 10).map((r, i) => (
                    <li key={i}>
                      Line {r.line} ({r.roll_no}): {r.reason}
                    </li>
                  ))}
                  {analysis.invalidRows.length > 10 && (
                    <li>…and {analysis.invalidRows.length - 10} more (included in report)</li>
                  )}
                </ul>
              </div>
            )}

            {analysis.validRows.length > 0 && (
              <div className="admin-table-wrap" style={{ maxHeight: 180, overflowY: 'auto' }}>
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Roll No</th>
                      <th>Name</th>
                      <th>Year</th>
                      <th>Section</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.validRows.slice(0, 5).map((r) => (
                      <tr key={r.roll_no}>
                        <td style={{ fontFamily: 'monospace' }}>{r.roll_no}</td>
                        <td>{r.name}</td>
                        <td>{r.year || '—'}</td>
                        <td>{r.section || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="confirm-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={analysis.validRows.length === 0}
                onClick={handleStartFreshImport}
              >
                Confirm & Import {analysis.validRows.length} rows
                {analysis.validRows.length > IMPORT_BATCH_SIZE
                  ? ` (${Math.ceil(analysis.validRows.length / IMPORT_BATCH_SIZE)} batches)`
                  : ''}
              </button>
              <button type="button" className="btn btn-secondary" onClick={() => setStep('map')}>
                Back
              </button>
            </div>
          </div>
        )}

        {step === 'uploading' && (
          <div className="stack-sm" style={{ marginTop: 16 }}>
            <p style={{ fontWeight: 600 }}>
              {progress.finalizing
                ? `Finalizing replace session for ${branchLabel}…`
                : failedSession?.finalizeOnly
                  ? `Paused before finalizing replace session (${progress.total} of ${progress.total} batches uploaded — 0 rows deleted)`
                  : failedSession
                    ? `Paused at batch ${failedSession.startIndex + 1} of ${progress.total} (${progress.current} of ${progress.total} completed)`
                    : `Importing batch ${Math.min(progress.current + 1, progress.total)} of ${progress.total}…`}
            </p>
            <div
              className="upload-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.total}
              aria-valuenow={progress.current}
            >
              <div
                className="upload-progress-bar"
                style={{
                  width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                }}
              />
            </div>

            {failedSession && (
              <div className="confirm-actions" style={{ marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleRetryFailedSession}
                >
                  {failedSession.finalizeOnly
                    ? '↻ Retry finalize'
                    : `↻ Retry batch ${failedSession.startIndex + 1} of ${progress.total}`}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    setFailedSession(null);
                    setError(null);
                    setStep('preview');
                  }}
                >
                  Back to preview
                </button>
              </div>
            )}
          </div>
        )}

        {step === 'refused' && summary && (
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <div className="banner banner-waiting" role="status" style={{ fontSize: '0.84rem' }}>
              <strong>0 existing rows deleted in {branchLabel}.</strong> Valid non-conflicting rows
              from your file were merged safely ({summary.added} added · {summary.updated} updated ·{' '}
              {summary.unchanged} unchanged · {summary.conflicts.length} conflict(s) ·{' '}
              {(analysis?.invalidRows.length ?? 0) + summary.serverInvalid.length} invalid).
            </div>

            <div className="confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={handleDownloadReport}>
                ⬇ Download result report (.csv)
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setError(null);
                  setStep('preview');
                }}
              >
                Back to preview
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Close
              </button>
            </div>
          </div>
        )}

        {step === 'done' && summary && (
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <div className="banner banner-success" role="status">
              <strong>Import finished for {branchLabel}:</strong> {summary.added} added ·{' '}
              {summary.updated} updated · {summary.unchanged} unchanged ·{' '}
              {summary.conflicts.length} conflict(s) ·{' '}
              {(analysis?.invalidRows.length ?? 0) + summary.serverInvalid.length} invalid
              {mode === 'replace'
                ? ` · ${summary.removed} old rows removed · ${summary.kept_registered} kept (registered)`
                : ''}
            </div>

            {summary.kept_registered > 0 && (
              <div className="banner banner-info" style={{ fontSize: '0.83rem' }}>
                <strong>{summary.kept_registered}</strong> master roll row(s) not present in the new
                file were kept so already-registered students can still recover their passes.
              </div>
            )}

            {summary.conflicts.length > 0 && (
              <div className="banner banner-waiting" role="alert" style={{ fontSize: '0.84rem' }}>
                <strong>
                  {summary.conflicts.length} conflict(s) skipped (roll already belongs to another
                  branch):
                </strong>
                <ul style={{ paddingLeft: 18, marginTop: 4 }}>
                  {summary.conflicts.slice(0, 8).map((c) => (
                    <li key={c.roll_no}>
                      <code>{c.roll_no}</code> → {c.existing_branch_name}
                    </li>
                  ))}
                  {summary.conflicts.length > 8 && (
                    <li>
                      …and {summary.conflicts.length - 8} more (download report for full list)
                    </li>
                  )}
                </ul>
              </div>
            )}

            <div className="confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={handleDownloadReport}>
                ⬇ Download result report (.csv)
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
