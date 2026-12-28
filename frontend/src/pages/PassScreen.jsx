import { useEffect, useRef, useState, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { landing } from '../content/landing.js';
import { loadPass, savePass, renderQR } from '../lib/pass.js';
import { pollStatus } from '../lib/api.js';

// Jitter: poll every 35–55 seconds
function jitterMs() {
  return (35 + Math.random() * 20) * 1000;
}

export default function PassScreen() {
  const navigate  = useNavigate();
  const canvasRef = useRef(null);
  const timerRef  = useRef(null);

  const [pass,     setPass]     = useState(() => loadPass());
  const [qrReady,  setQrReady]  = useState(false);
  const [qrError,  setQrError]  = useState(null);
  const [polling,  setPolling]  = useState(false);

  // Redirect if no pass is saved in localStorage
  useEffect(() => {
    if (!pass) navigate('/home', { replace: true });
  }, [pass, navigate]);

  // Render QR whenever pass is confirmed
  useEffect(() => {
    if (!pass || pass.status !== 'confirmed' || !canvasRef.current) return;
    setQrReady(false);
    setQrError(null);
    renderQR(canvasRef.current, pass.token)
      .then(() => setQrReady(true))
      .catch(err => {
        console.error('QR render failed:', err);
        setQrError('QR could not be rendered. Please reload.');
      });
  }, [pass]);

  // Poll for status change while waiting, only while page is visible (SPEC S4)
  const checkStatus = useCallback(async () => {
    if (!pass || pass.status !== 'waiting') return;
    setPolling(true);
    const res = await pollStatus(pass.token);
    setPolling(false);
    if (res.ok && res.status === 'confirmed') {
      const updated = { ...pass, status: 'confirmed' };
      savePass(updated);
      setPass(updated);
    }
  }, [pass]);

  useEffect(() => {
    if (!pass || pass.status !== 'waiting') return;

    function scheduleNext() {
      timerRef.current = setTimeout(async () => {
        if (document.visibilityState === 'visible') {
          await checkStatus();
        }
        scheduleNext();
      }, jitterMs());
    }

    // Also poll on visibility change (user comes back to tab/app)
    function onVisible() {
      if (document.visibilityState === 'visible') checkStatus();
    }
    document.addEventListener('visibilitychange', onVisible);

    // Initial check after a short delay
    timerRef.current = setTimeout(checkStatus, 3000);
    scheduleNext();

    return () => {
      clearTimeout(timerRef.current);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [pass, checkStatus]);

  if (!pass) return null;

  return (
    <div className="page" style={{ background: 'var(--color-surface)' }}>
      {/* Top bar */}
      <header className="topbar">
        <span className="topbar-title">Your Pass</span>
        <Link to="/home" className="topbar-icon" aria-label="Back to home" title="Back to home">
          ←
        </Link>
      </header>

      <main style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '8px 16px 32px' }}>

        {/* ── Confirmed: show QR card ── */}
        {pass.status === 'confirmed' && (
          <div className="pass-card">
            <div className="pass-event-name">
              {pass.eventName || `${landing.eventName} · ${landing.tagline}`}
            </div>

            <div className="pass-name">{pass.name}</div>
            <div className="pass-meta">{pass.branch}</div>
            <div className="pass-meta" style={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>
              Roll: {pass.roll}
            </div>

            <span className="status-badge status-confirmed">✓ Confirmed</span>

            <div className="pass-qr" aria-label="QR code for entry">
              {qrError
                ? <div className="banner banner-error" style={{ margin: 0 }}>{qrError}</div>
                : <canvas ref={canvasRef} width={300} height={300} />
              }
              {!qrReady && !qrError && (
                <div style={{ width: 300, height: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--color-text-muted)', fontSize: '0.85rem' }}>
                  Generating QR…
                </div>
              )}
            </div>

            <p className="pass-token-hint">
              Show this QR at the gate. Tap does nothing — only the scanner reads it.
            </p>
          </div>
        )}

        {/* ── Waiting: show status card ── */}
        {pass.status === 'waiting' && (
          <div className="pass-card" style={{ maxWidth: 360, marginTop: 24 }}>
            <div className="pass-event-name">
              {pass.eventName || `${landing.eventName} · ${landing.tagline}`}
            </div>
            <div className="pass-name">{pass.name}</div>
            <div className="pass-meta">{pass.branch} · {pass.roll}</div>

            <span className="status-badge status-waiting" style={{ marginTop: 16 }}>
              On Waiting List
            </span>

            <div className="banner banner-waiting" style={{ marginTop: 16, textAlign: 'left' }}>
              <strong>Limit reached.</strong> Your request has been sent to the committee for approval.
              You will get a QR pass once approved. This page checks automatically every minute.
            </div>

            <p style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)', marginTop: 12 }}>
              {polling ? 'Checking…' : 'Auto-checking for updates.'}
            </p>
          </div>
        )}

        {/* ── Pass lost / recover link ── */}
        <div style={{ marginTop: 24, textAlign: 'center' }}>
          <Link to="/recover" className="btn-link">
            Lost your pass data? Get it back →
          </Link>
        </div>

        {/* Offline notice */}
        <p className="text-muted text-center mt-4" style={{ fontSize: '0.8rem' }}>
          Your pass is saved on this device and works offline.
        </p>
      </main>
    </div>
  );
}
