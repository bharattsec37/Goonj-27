import { useState } from 'react';
import { importBranchStudentsBatch } from '../lib/api.js';
import {
  IMPORT_BATCH_SIZE,
  MAX_FILE_ROWS,
  analyzeMappedRows,
  chunkRows,
  parseStudentSpreadsheetFile,
} from '../lib/studentFileParser.js';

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
    lines.push(['DUPLICATE_IN_FILE', dup.roll_no, `Line ${dup.line} (first seen on line ${dup.firstLine})`]);
  }

  return lines.map((r) => r.map(escape).join(',')).join('\r\n');
}

export default function BranchUploadModal({ branch, stats, isSuper, onClose, onCompleted }) {
  const [step, setStep] = useState('pick'); // 'pick' | 'map' | 'preview' | 'uploading' | 'done'
  const [mode, setMode] = useState('merge');
  const [forceMove, setForceMove] = useState(false);
  const [error, setError] = useState(null);

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState([]);
  const [dataRows, setDataRows] = useState([]);
  const [mapping, setMapping] = useState({ rollCol: -1, nameCol: -1, yearCol: -1, sectionCol: -1 });

  const [analysis, setAnalysis] = useState(null);
  const [progress, setProgress] = useState({ current: 0, total: 1 });
  const [summary, setSummary] = useState(null);

  async function handleFileSelect(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      const parsed = await parseStudentSpreadsheetFile(file);
      setFileName(file.name);
      setHeaders(parsed.headers);
      setDataRows(parsed.dataRows);
      setMapping(parsed.suggestedMapping);
      setStep('map');
    } catch (err) {
      setError(err.message || 'Could not read spreadsheet.');
    }
  }

  function handleProceedToPreview(e) {
    e.preventDefault();
    setError(null);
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
      setStep('preview');
    } catch (err) {
      setError(err.message || 'Failed to validate mapped columns.');
    }
  }

  async function runImport(overrideForceMove = forceMove) {
    if (!analysis || analysis.validRows.length === 0) return;
    setError(null);
    setStep('uploading');

    const batches = chunkRows(analysis.validRows, IMPORT_BATCH_SIZE);
    setProgress({ current: 0, total: batches.length });

    const agg = {
      added: 0,
      updated: 0,
      unchanged: 0,
      removed: 0,
      affectedRegistrations: 0,
      conflicts: [],
      serverInvalid: [],
    };

    for (let i = 0; i < batches.length; i += 1) {
      // First batch applies 'replace' if selected; subsequent batches merge into the replaced set
      const batchMode = i === 0 ? mode : 'merge';
      const res = await importBranchStudentsBatch(branch.id, {
        mode: batchMode,
        force_move: Boolean(overrideForceMove),
        rows: batches[i],
      });

      if (!res.ok) {
        setError(res.message || 'Batch import failed.');
        setStep('preview');
        return;
      }

      agg.added += res.added ?? 0;
      agg.updated += res.updated ?? 0;
      agg.unchanged += res.unchanged ?? 0;
      agg.removed += res.removed ?? 0;
      agg.affectedRegistrations = Math.max(
        agg.affectedRegistrations,
        res.affected_registrations ?? 0,
      );
      if (Array.isArray(res.conflicts)) agg.conflicts.push(...res.conflicts);
      if (Array.isArray(res.invalid)) agg.serverInvalid.push(...res.invalid);

      setProgress({ current: i + 1, total: batches.length });
    }

    setSummary(agg);
    setStep('done');
  }

  function handleDownloadReport() {
    if (!summary || !analysis) return;
    const csv = buildCsvReport({
      branchName: branch.name,
      mode,
      summary,
      duplicateRows: analysis.duplicateRows,
      invalidRows: analysis.invalidRows,
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `goonj-import-report-${branch.id}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <div
      className="confirm-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`Upload students for ${branch.name}`}
    >
      <div className="confirm-box" style={{ maxWidth: 560, maxHeight: '90vh', overflowY: 'auto' }}>
        <h3>Upload Student Data — {branch.name}</h3>

        {error && (
          <div className="banner banner-error" role="alert" style={{ marginTop: 10 }}>
            {error}
          </div>
        )}

        {step === 'pick' && (
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <p className="text-muted" style={{ fontSize: '0.86rem' }}>
              Choose a <strong>.csv</strong> or <strong>.xlsx</strong> file (up to {MAX_FILE_ROWS}{' '}
              rows). Format roll number columns as <strong>Text</strong> in Excel so leading zeros
              are preserved and scientific notation (e.g. <code>1.23E+11</code>) does not occur.
            </p>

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
                <option value="merge">Merge (add new & update existing in {branch.name})</option>
                {isSuper && (
                  <option value="replace">
                    Replace all {branch.name} master data (Super Admin)
                  </option>
                )}
              </select>
            </div>

            {mode === 'replace' && (
              <div className="banner banner-waiting" style={{ fontSize: '0.84rem' }}>
                <strong>Replace warning:</strong> {stats?.in_master ?? 0} existing master rows in{' '}
                <strong>{branch.name}</strong> will be replaced.{' '}
                <strong>{stats?.registered ?? 0}</strong> already-registered students in this branch
                will keep their active QR passes.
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
              File: <strong>{fileName}</strong> ({dataRows.length} rows). Map columns below; any
              extra columns are saved safely as internal metadata (never exposed publicly).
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
            </div>

            {mode === 'replace' && (
              <div className="banner banner-waiting" style={{ fontSize: '0.84rem' }}>
                Confirming will replace master roll data for <strong>{branch.name}</strong>.{' '}
                <strong>{stats?.registered ?? 0}</strong> registered student pass(es) will remain
                valid.
              </div>
            )}

            {isSuper && (
              <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: '0.86rem' }}>
                <input
                  type="checkbox"
                  checked={forceMove}
                  onChange={(e) => setForceMove(e.target.checked)}
                />
                <span>
                  Move conflicting rolls from other branches into <strong>{branch.name}</strong>{' '}
                  (Super Admin)
                </span>
              </label>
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
                onClick={() => runImport(forceMove)}
              >
                Confirm & Import {analysis.validRows.length} rows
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
              Importing batch {progress.current} of {progress.total}…
            </p>
            <div className="upload-progress">
              <div
                className="upload-progress-bar"
                style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {step === 'done' && summary && (
          <div className="stack-sm" style={{ marginTop: 12 }}>
            <div className="banner banner-success" role="status">
              <strong>Import finished for {branch.name}:</strong> {summary.added} added ·{' '}
              {summary.updated} updated · {summary.unchanged} unchanged
              {mode === 'replace' ? ` · ${summary.removed} old rows removed` : ''}
            </div>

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
                    <li>…and {summary.conflicts.length - 8} more (download report for full list)</li>
                  )}
                </ul>
              </div>
            )}

            <div className="confirm-actions">
              <button type="button" className="btn btn-secondary" onClick={handleDownloadReport}>
                ⬇ Download result report (.csv)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onCompleted();
                  onClose();
                }}
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
