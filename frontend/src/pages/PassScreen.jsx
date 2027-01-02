import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DEFAULT_SITE_CONTENT } from '../content/landing.js';
import { pollStatus } from '../lib/api.js';
import { loadPass, renderQR, savePass } from '../lib/pass.js';

// Jitter: poll every 35-55 seconds
function jitterMs() {
  return (35 + Math.random() * 20) * 1000;
}

export default function PassScreen() {
  const navigate = useNavigate();
  const qrBoxRef = useRef(null);
  const canvasRef = useRef(null);
  const timerRef = useRef(null);
  const lastSizeRef = useRef({ width: 0, dpr: 0 });

  const [pass, setPass] = useState(() => loadPass());
  const [qrReady, setQrReady] = useState(false);
  const [qrMode, setQrMode] = useState('styled');
  const [qrFallbackUrl, setQrFallbackUrl] = useState(null);
  const [qrError, setQrError] = useState(null);
  const [polling, setPolling] = useState(false);

  useEffect(() => {
    if (!pass) navigate('/home', { replace: true });
  }, [pass, navigate]);

  const drawPassQr = useCallback(async () => {
    if (!pass || pass.status !== 'confirmed') return;
    setQrError(null);
    try {
      const result = await renderQR(canvasRef.current, pass.token);
      if (result.mode === 'superseded') return;
      setQrMode(result.mode);
      if (result.mode === 'data-url' && result.dataUrl) {
        setQrFallbackUrl(result.dataUrl);
      } else {
        setQrFallbackUrl(null);
      }
      lastSizeRef.current = { width: result.logicalSize, dpr: result.dpr };
      setQrReady(true);
    } catch {
      setQrError('QR could not be rendered. Please reload.');
    }
  }, [pass]);

  useEffect(() => {
    if (!pass || pass.status !== 'confirmed') return undefined;
    setQrReady(false);
    drawPassQr();

    const box = qrBoxRef.current;
    let ro = null;
    if (typeof ResizeObserver !== 'undefined' && box) {
      ro = new ResizeObserver((entries) => {
        const w = Math.round(entries[0]?.contentRect?.width || 0);
        const currentDpr = Math.ceil(window.devicePixelRatio || 2);
        if (
          w > 40 &&
          (Math.abs(w - 20 - lastSizeRef.current.width) >= 12 ||
            currentDpr !== lastSizeRef.current.dpr)
        ) {
          drawPassQr();
        }
      });
      ro.observe(box);
    }

    const onResize = () => {
      const currentDpr = Math.ceil(window.devicePixelRatio || 2);
      if (currentDpr !== lastSizeRef.current.dpr) {
        drawPassQr();
      }
    };
    window.addEventListener('resize', onResize);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', onResize);
    };
  }, [pass, drawPassQr]);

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
    if (!pass || pass.status !== 'waiting') return undefined;

    function scheduleNext() {
      timerRef.current = setTimeout(async () => {
        if (document.visibilityState === 'visible') {
          await checkStatus();
        }
        scheduleNext();
      }, jitterMs());
    }

    function onVisible() {
      if (document.visibilityState === 'visible') checkStatus();
    }
    document.addEventListener('visibilitychange', onVisible);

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
      <header className="topbar">
        <span className="topbar-title">Your Pass</span>
        <Link to="/home" className="topbar-icon" aria-label="Back to home" title="Back to home">
          ←
        </Link>
      </header>

      <main className="pass-main">
        {pass.status === 'confirmed' && (
          <div className="pass-card">
            <div className="pass-event-name">
              {pass.eventName || DEFAULT_SITE_CONTENT.hero.title}
            </div>

            <div className="pass-name">{pass.name}</div>
            <div className="pass-meta">{pass.branch}</div>
            <div className="pass-meta" style={{ fontFamily: 'monospace', fontSize: '0.82rem' }}>
              Roll: {pass.roll}
            </div>

            <span className="status-badge status-confirmed">✓ Confirmed</span>

            <div
              className="pass-qr"
              ref={qrBoxRef}
              aria-label="QR code for entry"
              data-qr-mode={qrReady ? qrMode : 'pending'}
            >
              {qrError ? (
                <div className="banner banner-error" style={{ margin: 0, lineHeight: 1.4 }}>
                  {qrError}
                </div>
              ) : qrFallbackUrl ? (
                <img
                  src={qrFallbackUrl}
                  alt="Entry QR pass"
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
              ) : (
                <canvas
                  ref={canvasRef}
                  style={{
                    display: 'block',
                    visibility: qrReady ? 'visible' : 'hidden',
                  }}
                />
              )}
              {!qrReady && !qrError && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--color-text-muted)',
                    fontSize: '0.85rem',
                    lineHeight: 1.3,
                  }}
                >
                  Generating QR…
                </div>
              )}
            </div>

            <p className="pass-token-hint">
              Show this QR at the gate. Tap does nothing — only the scanner reads it.
            </p>
          </div>
        )}

        {pass.status === 'waiting' && (
          <div className="pass-card">
            <div className="pass-event-name">
              {pass.eventName || DEFAULT_SITE_CONTENT.hero.title}
            </div>
            <div className="pass-name">{pass.name}</div>
            <div className="pass-meta">
              {pass.branch} · {pass.roll}
            </div>

            <span className="status-badge status-waiting" style={{ marginTop: 14 }}>
              On Waiting List
            </span>

            <div className="banner banner-waiting" style={{ marginTop: 14, textAlign: 'left' }}>
              <strong>Limit reached.</strong> Your request has been sent to the committee for
              approval. You will get a QR pass once approved. This page checks automatically every
              minute.
            </div>

            <p
              style={{
                fontSize: '0.8rem',
                color: 'var(--color-text-muted)',
                marginTop: 12,
                overflowWrap: 'anywhere',
              }}
            >
              {polling ? 'Checking…' : 'Auto-checking for updates.'}
            </p>
          </div>
        )}

        {/* Photo Booth card (F4 / S7) */}
        <div
          className="card stack-sm"
          style={{ width: '100%', maxWidth: 360, padding: '14px 16px', textAlign: 'center' }}
        >
          <strong style={{ fontSize: '0.96rem', color: 'var(--color-primary)' }}>
            📸 Event Photo Booth
          </strong>
          <p className="text-muted" style={{ fontSize: '0.82rem' }}>
            Snap a 9:16 story photo with official event frames — saved directly on your phone.
          </p>
          <Link to="/booth" className="btn btn-secondary btn-full">
            Open Photo Booth →
          </Link>
        </div>

        <div style={{ marginTop: 16, textAlign: 'center', width: '100%', maxWidth: 360 }}>
          <Link to="/recover" className="btn-link" style={{ overflowWrap: 'anywhere' }}>
            Lost your pass data? Get it back →
          </Link>
        </div>

        <p
          className="text-muted text-center mt-4"
          style={{ fontSize: '0.8rem', maxWidth: 360, overflowWrap: 'anywhere' }}
        >
          Your pass is saved on this device and works offline.
        </p>
      </main>
    </div>
  );
}
