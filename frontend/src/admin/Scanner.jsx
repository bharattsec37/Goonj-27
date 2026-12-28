/**
 * src/admin/Scanner.jsx  — SPEC A5
 *
 * Camera QR scanner for gate entry.
 * Uses qr-scanner (rear camera, torch toggle).
 * Debounce 1.5 s so the same QR is not processed twice.
 * After approve: large success state, auto-returns to scanning in 2 s.
 * Manual "Search by roll no." fallback.
 * Camera-denied help text.
 */
import { useEffect, useRef, useState, useCallback } from 'react';

// API helpers (inline to avoid a circular import with api.js at chunk level)
async function postScan(payload) {
  try {
    const r = await fetch('/api/admin/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(payload),
    });
    return await r.json();
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', message: 'Network error. Check connection.' };
  }
}

async function scanLookup(raw) {
  return postScan({ action: 'lookup', raw });
}

async function scanAttend(token) {
  return postScan({ action: 'attend', token });
}

async function scanLookupRoll(roll_no, event_id) {
  return postScan({ action: 'lookup_roll', roll_no, event_id });
}

async function getEventId() {
  try {
    const r = await fetch('/api/admin/event', { credentials: 'same-origin' });
    const d = await r.json();
    return d.ok ? d.event.id : null;
  } catch {
    return null;
  }
}

function fmt(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour12: true });
}

// ── Student card ─────────────────────────────────────────────
function StudentCard({ student, onApprove, onReset, approving }) {
  const isWaiting   = student.status === 'waiting';
  const isAttended  = !!student.attended_at;
  const isInvalid   = student.code === 'INVALID_QR' || student.code === 'NOT_FOUND';
  const enteredBy   = student.attended_by_name || student.attended_by;

  return (
    <div style={{ maxWidth: 400, margin: '0 auto' }}>
      {/* ── Already entered banner ── */}
      {isAttended && (
        <div className="banner banner-error" role="alert" style={{ marginBottom: 12 }}>
          <strong>⛔ ALREADY ENTERED</strong><br />
          {fmt(student.attended_at)}{enteredBy ? ` · entered by ${enteredBy}` : ''}
        </div>
      )}
      {/* ── Not confirmed ── */}
      {isWaiting && !isAttended && (
        <div className="banner banner-waiting" role="alert" style={{ marginBottom: 12 }}>
          <strong>⏳ NOT CONFIRMED</strong><br />
          This student is on the waiting list and has not been approved yet.
        </div>
      )}
      {/* ── Invalid QR ── */}
      {isInvalid && (
        <div className="banner banner-error" role="alert" style={{ marginBottom: 12 }}>
          <strong>❌ INVALID QR</strong><br />
          This QR code is not recognised. Try scanning again or search by roll no.
        </div>
      )}

      {/* ── Student info ── */}
      {!isInvalid && (
        <div className="card" style={{ marginBottom: 12, textAlign: 'center' }}>
          <div style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--color-primary)' }}>
            {student.name}
          </div>
          <div style={{ color: 'var(--color-text-muted)', marginTop: 4 }}>
            {[student.branch, student.year, student.section ? `Sec ${student.section}` : null]
              .filter(Boolean)
              .join(' · ')}
          </div>
          <div style={{ fontFamily: 'monospace', fontSize: '0.9rem', marginTop: 4 }}>
            Roll: {student.roll_no}
          </div>
          <span className={`status-badge status-${student.status}`} style={{ marginTop: 8 }}>
            {student.status}
          </span>
        </div>
      )}

      {/* ── Approve button ── */}
      {!isAttended && !isWaiting && !isInvalid && (
        <button
          className="btn btn-full"
          style={{
            background: 'var(--color-success)',
            color: '#fff',
            fontSize: '1.2rem',
            fontWeight: 800,
            minHeight: 64,
            borderRadius: 'var(--radius-lg)',
            marginBottom: 12,
          }}
          onClick={onApprove}
          disabled={approving}
          aria-label="Approve entry"
        >
          {approving ? 'Marking…' : '✓ APPROVE ENTRY'}
        </button>
      )}

      {/* ── Scan again ── */}
      <button className="btn btn-secondary btn-full" onClick={onReset}>
        ← Scan another
      </button>
    </div>
  );
}

// ── Success state ─────────────────────────────────────────────
function SuccessState({ student, onReset }) {
  useEffect(() => {
    const t = setTimeout(onReset, 2000);
    return () => clearTimeout(t);
  }, [onReset]);

  return (
    <div style={{ textAlign: 'center', padding: '48px 24px', maxWidth: 400, margin: '0 auto' }}>
      <div style={{ fontSize: '5rem', lineHeight: 1 }}>✅</div>
      <div style={{ fontSize: '1.5rem', fontWeight: 800, color: 'var(--color-success)', marginTop: 16 }}>
        ENTRY APPROVED
      </div>
      <div style={{ fontSize: '1.1rem', fontWeight: 600, marginTop: 8 }}>{student.name}</div>
      <div style={{ color: 'var(--color-text-muted)', marginTop: 4 }}>{student.roll_no}</div>
      <p style={{ marginTop: 16, color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>
        Returning to scanner…
      </p>
    </div>
  );
}

// ── Main Scanner component ────────────────────────────────────
export default function Scanner() {
  const videoRef      = useRef(null);
  const scannerRef    = useRef(null);
  const lastScanRef   = useRef(0);   // timestamp of last accepted scan
  const processingRef = useRef(false);
  const DEBOUNCE_MS   = 1500;

  const [eventId,    setEventId]    = useState(null);
  const [scanning,   setScanning]   = useState(true);
  const [student,    setStudent]    = useState(null);  // looked-up student
  const [approving,  setApproving]  = useState(false);
  const [success,    setSuccess]    = useState(null);  // approved student
  const [camError,   setCamError]   = useState(null);  // permission denied etc.
  const [torchOn,    setTorchOn]    = useState(false);
  const [hasTorch,   setHasTorch]   = useState(false);
  const [processing, setProcessing] = useState(false);

  // Manual search
  const [manualRoll,  setManualRoll]  = useState('');
  const [manualLoading, setManualLoading] = useState(false);
  const [showManual,  setShowManual]  = useState(false);

  // Load event id once
  useEffect(() => {
    getEventId().then(id => setEventId(id));
  }, []);

  // ── QR scan handler (stable ref so camera never restarts on processing toggle — N12) ──
  const handleScanResult = useCallback(async (raw) => {
    const now = Date.now();
    if (now - lastScanRef.current < DEBOUNCE_MS) return;
    if (processingRef.current) return;
    lastScanRef.current = now;
    processingRef.current = true;
    setProcessing(true);

    scannerRef.current?.pause();
    setScanning(false);

    const res = await scanLookup(raw);
    if (!res.ok) {
      setStudent({ ...res, code: res.code });
    } else {
      setStudent(res);
    }
    processingRef.current = false;
    setProcessing(false);
  }, []);

  // ── Mount / unmount camera ───────────────────────────────
  useEffect(() => {
    if (!scanning || !videoRef.current) return;

    let qs = null;

    async function startScanner() {
      try {
        const { default: QrScanner } = await import('qr-scanner');
        // Tell qr-scanner where to find its worker
        QrScanner.WORKER_PATH = '/qr-scanner-worker.min.js';

        qs = new QrScanner(
          videoRef.current,
          result => handleScanResult(result.data),
          {
            preferredCamera:        'environment',
            highlightScanRegion:    true,
            highlightCodeOutline:   true,
            maxScansPerSecond:      5,
          }
        );
        await qs.start();
        scannerRef.current = qs;

        // Torch support
        const flash = await QrScanner.hasFlash(qs._videoTrack ?? undefined)
          .catch(() => false);
        setHasTorch(flash);
      } catch (err) {
        const msg = err?.message ?? String(err);
        if (msg.includes('Permission') || msg.includes('NotAllowed') || msg.includes('denied')) {
          setCamError('camera_denied');
        } else {
          setCamError(msg);
        }
      }
    }

    startScanner();

    return () => {
      qs?.stop();
      qs?.destroy();
      scannerRef.current = null;
    };
  }, [scanning, handleScanResult]);

  // ── Approve ──────────────────────────────────────────────
  async function handleApprove() {
    const token = student?.token || student?.pass_token;
    if (!token) return;
    setApproving(true);
    const res = await scanAttend(token);
    setApproving(false);
    if (res.ok) {
      setSuccess(student);
      setStudent(null);
    } else {
      // Could have been concurrently approved; refresh the card
      setStudent({ ...student, ...res });
    }
  }

  // ── Reset to scanning ────────────────────────────────────
  function handleReset() {
    setStudent(null);
    setSuccess(null);
    processingRef.current = false;
    setProcessing(false);
    setScanning(true);
  }

  // ── Torch toggle ─────────────────────────────────────────
  async function toggleTorch() {
    if (!scannerRef.current) return;
    const next = !torchOn;
    await scannerRef.current.setFlashState(next).catch(() => {});
    setTorchOn(next);
  }

  // ── Manual roll search ───────────────────────────────────
  async function handleManualSearch(e) {
    e.preventDefault();
    if (!manualRoll.trim() || !eventId) return;
    setManualLoading(true);
    const res = await scanLookupRoll(manualRoll.trim(), eventId);
    setManualLoading(false);
    if (res.ok) {
      setStudent(res);
      setScanning(false);
      scannerRef.current?.pause();
    } else {
      setStudent({ ...res, code: res.code });
      setScanning(false);
      scannerRef.current?.pause();
    }
    setShowManual(false);
  }

  // ── Success screen ───────────────────────────────────────
  if (success) {
    return (
      <div className="admin-page">
        <ScannerTopBar />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center' }}>
          <SuccessState student={success} onReset={handleReset} />
        </div>
      </div>
    );
  }

  // ── Student card screen ──────────────────────────────────
  if (student) {
    return (
      <div className="admin-page">
        <ScannerTopBar />
        <div style={{ flex: 1, padding: '16px' }}>
          <StudentCard
            student={student}
            onApprove={handleApprove}
            onReset={handleReset}
            approving={approving}
          />
        </div>
      </div>
    );
  }

  // ── Camera denied ────────────────────────────────────────
  if (camError === 'camera_denied') {
    return (
      <div className="admin-page">
        <ScannerTopBar />
        <div style={{ flex: 1, padding: 24 }}>
          <div className="banner banner-error" role="alert" style={{ marginBottom: 16 }}>
            <strong>Camera access denied.</strong>
          </div>
          <div className="card stack">
            <p style={{ fontWeight: 600 }}>To allow camera access:</p>
            <ul style={{ paddingLeft: 20, lineHeight: 2, fontSize: '0.95rem' }}>
              <li><strong>Android Chrome:</strong> tap the lock icon in the address bar → Site settings → Camera → Allow.</li>
              <li><strong>iOS Safari:</strong> Settings → Safari → Camera → Allow.</li>
              <li><strong>iOS PWA:</strong> Settings → Goonj Pass → Camera → Allow.</li>
            </ul>
            <p style={{ fontSize: '0.9rem', color: 'var(--color-text-muted)' }}>
              After allowing, reload this page.
            </p>
            <button className="btn btn-primary" onClick={() => window.location.reload()}>
              Reload page
            </button>
          </div>
          <ManualSearch
            roll={manualRoll} setRoll={setManualRoll}
            loading={manualLoading} onSearch={handleManualSearch}
          />
        </div>
      </div>
    );
  }

  if (camError) {
    return (
      <div className="admin-page">
        <ScannerTopBar />
        <div style={{ flex: 1, padding: 24 }}>
          <div className="banner banner-error" role="alert" style={{ marginBottom: 16 }}>
            Camera error: {camError}
          </div>
          <button className="btn btn-secondary" onClick={() => { setCamError(null); setScanning(true); }}>
            Try again
          </button>
          <ManualSearch roll={manualRoll} setRoll={setManualRoll}
            loading={manualLoading} onSearch={handleManualSearch} />
        </div>
      </div>
    );
  }

  // ── Camera scanning screen ───────────────────────────────
  return (
    <div className="admin-page">
      <ScannerTopBar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>

        {/* Video viewport */}
        <div style={{ position: 'relative', background: '#000', maxHeight: '55vh', overflow: 'hidden' }}>
          <video
            ref={videoRef}
            style={{ width: '100%', display: 'block', maxHeight: '55vh', objectFit: 'cover' }}
            aria-label="Camera viewfinder"
            muted
            playsInline
          />
          {/* Overlay frame */}
          <div style={{
            position: 'absolute', inset: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            pointerEvents: 'none',
          }}>
            <div style={{
              width: 220, height: 220,
              border: '3px solid rgba(255,255,255,0.8)',
              borderRadius: 12,
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)',
            }} aria-hidden="true" />
          </div>
        </div>

        {/* Controls */}
        <div style={{ padding: '12px 16px', background: 'var(--color-primary)', display: 'flex', gap: 12, alignItems: 'center' }}>
          <span style={{ color: '#fff', fontSize: '0.85rem', flex: 1 }}>
            {processing ? 'Processing…' : 'Point camera at student\'s QR code'}
          </span>
          {hasTorch && (
            <button
              className="btn"
              style={{ background: torchOn ? '#fff' : 'transparent', color: torchOn ? 'var(--color-primary)' : '#fff',
                border: '2px solid #fff', padding: '8px 16px', fontSize: '0.85rem' }}
              onClick={toggleTorch}
              aria-label={torchOn ? 'Torch off' : 'Torch on'}
            >
              {torchOn ? '🔦 Off' : '🔦 On'}
            </button>
          )}
        </div>

        {/* Manual search */}
        <div style={{ padding: '12px 16px' }}>
          {showManual ? (
            <ManualSearch roll={manualRoll} setRoll={setManualRoll}
              loading={manualLoading} onSearch={handleManualSearch}
              onCancel={() => setShowManual(false)} />
          ) : (
            <button className="btn btn-secondary btn-full" onClick={() => setShowManual(true)}>
              🔍 Search by roll no. (manual)
            </button>
          )}
        </div>

      </div>
    </div>
  );
}

// ── Small helpers ─────────────────────────────────────────────
function ScannerTopBar() {
  return (
    <header className="topbar">
      <span className="topbar-title">📷 Approve (Scanner)</span>
    </header>
  );
}

function ManualSearch({ roll, setRoll, loading, onSearch, onCancel }) {
  return (
    <form onSubmit={onSearch} style={{ marginTop: 12 }} noValidate>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          type="text"
          className="form-input"
          style={{ flex: 1, minWidth: 140 }}
          value={roll}
          onChange={e => setRoll(e.target.value)}
          placeholder="Roll number"
          autoCapitalize="characters"
          maxLength={12}
          aria-label="Roll number for manual lookup"
        />
        <button type="submit" className="btn btn-primary" disabled={loading || !roll.trim()}>
          {loading ? 'Searching…' : 'Look up'}
        </button>
        {onCancel && (
          <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        )}
      </div>
    </form>
  );
}
