import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { landing } from '../content/landing.js';
import { isStandalone } from '../App.jsx';

/** Detect in-app browsers (Instagram, WhatsApp, Facebook, Snapchat). */
function isInAppBrowser() {
  const ua = navigator.userAgent || '';
  return /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Snapchat|Line\//.test(ua);
}

/** Detect iPhone / iPad Safari (not Chrome on iOS). */
function isIosSafari() {
  const ua = navigator.userAgent || '';
  return /iP(hone|ad|od)/.test(ua) && /Safari/.test(ua) && !/CriOS|FxiOS|OPiOS/.test(ua);
}

/** Detect Android Chrome. */
function isAndroidChrome() {
  const ua = navigator.userAgent || '';
  return /Android/.test(ua) && /Chrome\//.test(ua) && !/OPR|Samsung/.test(ua);
}

export default function Landing() {
  const navigate = useNavigate();
  const [installReady, setInstallReady]   = useState(false);
  const deferredPrompt = useRef(null);

  // If already installed, skip to home
  useEffect(() => {
    if (isStandalone()) navigate('/home', { replace: true });
  }, [navigate]);

  // Android: capture beforeinstallprompt
  useEffect(() => {
    function onPrompt(e) {
      e.preventDefault();
      deferredPrompt.current = e;
      setInstallReady(true);
    }
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  function handleInstallClick() {
    if (!deferredPrompt.current) return;
    deferredPrompt.current.prompt();
    deferredPrompt.current.userChoice.then(() => {
      deferredPrompt.current = null;
      setInstallReady(false);
    });
  }

  const inApp   = isInAppBrowser();
  const isIos   = !inApp && isIosSafari();
  const isAndroid = !inApp && isAndroidChrome();

  return (
    <div className="page">

      {/* ── Hero ── */}
      <div className="hero">
        <div className="container">
          <div style={{ marginBottom: 8, fontSize: '0.8rem', fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.7 }}>
            {landing.eyebrow}
          </div>
          <h1 className="hero-title">{landing.eventName}</h1>
          <p className="hero-tagline">{landing.tagline}</p>
          <p className="hero-sub">{landing.subTagline}</p>
        </div>
      </div>

      {/* ── Country strip ── */}
      <div className="country-strip" aria-hidden="true">
        {landing.countries.map(c => (
          <span
            key={c.name}
            className="country-pill"
            style={{ background: c.color }}
          >
            {c.flag} {c.name}
          </span>
        ))}
      </div>

      {/* ── In-app browser warning (shown first if detected) ── */}
      {inApp && (
        <div className="in-app-warning" role="alert">
          ⚠️ You are using an in-app browser.<br />
          <strong>Open this page in Chrome or Safari</strong> to register and get your pass.
        </div>
      )}

      {/* ── Previous photos ── */}
      {landing.photos.length > 0 && (
        <div className="section">
          <div className="container">
            <h2 className="section-title">Previous Event Photos</h2>
            <div className="photo-grid">
              {landing.photos.map(filename => (
                <img
                  key={filename}
                  src={`/photos/${filename}`}
                  alt="Previous Goonj event"
                  loading="lazy"
                  width={320}
                  height={240}
                />
              ))}
            </div>
          </div>
        </div>
      )}
      {landing.photos.length === 0 && (
        <div className="section">
          <div className="container">
            <h2 className="section-title">Previous Event Photos</h2>
            <p className="text-muted">Photos coming soon.</p>
          </div>
        </div>
      )}

      {/* ── Timeline ── */}
      <div className="section" style={{ background: 'var(--color-surface)' }}>
        <div className="container">
          <h2 className="section-title">Event Schedule</h2>
          <ul className="timeline" aria-label="Event schedule">
            {landing.timeline.map((item, i) => (
              <li key={i}>
                <span className="tl-time">{item.time}</span>
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* ── Venue ── */}
      <div className="section">
        <div className="container">
          <h2 className="section-title">Venue</h2>
          <div className="venue-box">
            <div className="venue-name">{landing.venue.name}</div>
            <div>{landing.venue.address}</div>
            <div>{landing.venue.city}</div>
            {landing.venue.note && (
              <div style={{ marginTop: 8, fontWeight: 600, color: 'var(--color-secondary)' }}>
                {landing.venue.note}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ── Install / CTA section ── */}
      <div className="install-section">
        <div className="container">
          {!inApp && (
            <>
              <p className="install-title">Get your entry pass</p>

              {/* Android Chrome: show install button */}
              {isAndroid && installReady && (
                <div className="stack-sm" style={{ marginBottom: 16 }}>
                  <p style={{ fontSize: '0.9rem' }}>
                    Install the app for the best experience — your pass works offline.
                  </p>
                  <button className="btn btn-primary btn-full" onClick={handleInstallClick}>
                    📲 Add Goonj Pass to Home Screen
                  </button>
                </div>
              )}

              {/* iPhone Safari: 3-step instructions */}
              {isIos && (
                <div style={{ marginBottom: 16 }}>
                  <p style={{ fontSize: '0.9rem', marginBottom: 8 }}>
                    Install the app for the best experience — your pass works offline.
                  </p>
                  <ol className="install-steps">
                    <li>
                      <span className="install-step-num">1</span>
                      <span>Tap the <strong>Share</strong> button at the bottom of Safari (the box with an arrow)</span>
                    </li>
                    <li>
                      <span className="install-step-num">2</span>
                      <span>Scroll down and tap <strong>Add to Home Screen</strong></span>
                    </li>
                    <li>
                      <span className="install-step-num">3</span>
                      <span>Tap <strong>Add</strong> in the top right, then open the app from your home screen</span>
                    </li>
                  </ol>
                </div>
              )}

              {/* Desktop / other: just a note */}
              {!isAndroid && !isIos && (
                <p style={{ fontSize: '0.9rem', marginBottom: 16 }}>
                  Open this page on your phone to install the app, or continue in the browser below.
                </p>
              )}
            </>
          )}

          {/* Always-visible "Continue in browser" */}
          <button
            className="btn btn-primary btn-full"
            onClick={() => navigate('/home')}
            style={{ fontSize: '1.05rem' }}
          >
            Grab your pass →
          </button>
          <p className="continue-link">
            <Link to="/home">Continue in browser without installing</Link>
            {' · '}
            <Link to="/admin">Committee login</Link>
          </p>
        </div>
      </div>

    </div>
  );
}
