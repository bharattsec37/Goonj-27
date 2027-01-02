import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DEFAULT_SITE_CONTENT } from '../content/landing.js';
import { getPublicSite } from '../lib/api.js';
import { formatDisplayDate } from '../lib/dateFormat.js';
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

export default function Landing({ draftContent = null, previewMode = false }) {
  const navigate = useNavigate();
  const [installReady, setInstallReady] = useState(false);
  const [liveSite, setLiveSite] = useState(null);
  const [liveEvent, setLiveEvent] = useState(null);
  const deferredPrompt = useRef(null);

  const site = draftContent || liveSite || DEFAULT_SITE_CONTENT;
  const hero = site.hero || DEFAULT_SITE_CONTENT.hero;
  const eventMeta = site.event || DEFAULT_SITE_CONTENT.event;
  const timeline = Array.isArray(site.timeline) ? site.timeline : [];
  const announcements = Array.isArray(site.announcements)
    ? site.announcements.filter((a) => a && a.active !== false && a.text)
    : [];
  const photos = Array.isArray(site.photos) ? site.photos : [];
  const contact = site.contact || DEFAULT_SITE_CONTENT.contact;

  // If already installed (and not rendering live admin preview), skip to home
  useEffect(() => {
    if (!previewMode && isStandalone()) navigate('/home', { replace: true });
  }, [navigate, previewMode]);

  useEffect(() => {
    if (previewMode) return undefined;
    let active = true;
    getPublicSite().then((res) => {
      if (!active || !res.ok) return;
      if (res.content) setLiveSite(res.content);
      if (res.event) setLiveEvent(res.event);
    });
    return () => {
      active = false;
    };
  }, [previewMode]);

  // Android: capture beforeinstallprompt
  useEffect(() => {
    if (previewMode) return undefined;
    function onPrompt(e) {
      e.preventDefault();
      deferredPrompt.current = e;
      setInstallReady(true);
    }
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, [previewMode]);

  function handleInstallClick() {
    if (!deferredPrompt.current) return;
    deferredPrompt.current.prompt();
    deferredPrompt.current.userChoice.then(() => {
      deferredPrompt.current = null;
      setInstallReady(false);
    });
  }

  const inApp = !previewMode && isInAppBrowser();
  const isIos = !previewMode && !inApp && isIosSafari();
  const isAndroid = !previewMode && !inApp && isAndroidChrome();

  const configuredName =
    eventMeta.name ||
    (liveEvent?.name && liveEvent.name !== 'Event Not Configured' ? liveEvent.name : '');
  const titleText = hero.title || configuredName || 'Goonj';
  const venueName =
    eventMeta.venue || (liveEvent?.venue && liveEvent.venue !== 'TBD' ? liveEvent.venue : '');
  const dateText = formatDisplayDate(eventMeta.date || liveEvent?.event_date || '');
  const ctaLabel = hero.buttonLabel || 'Grab your pass';

  return (
    <div className="page">
      {/* ── Hero ── */}
      <div className="hero">
        <div className="container">
          <h1 className="hero-title">{titleText}</h1>
          {hero.subtitle && <p className="hero-tagline">{hero.subtitle}</p>}
          {(dateText || eventMeta.time) && (
            <p className="hero-sub">
              {[dateText, eventMeta.time].filter(Boolean).join(' · ')}
            </p>
          )}
        </div>
      </div>

      {/* ── Active announcements ── */}
      {announcements.length > 0 && (
        <div className="section" style={{ paddingBottom: 0 }}>
          <div className="container stack-sm">
            {announcements.map((item, idx) => (
              <div key={idx} className="banner banner-waiting" role="status">
                {item.pinned ? <strong>📌 </strong> : null}
                {item.text}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── In-app browser warning ── */}
      {inApp && (
        <div className="in-app-warning" role="alert">
          ⚠️ You are using an in-app browser.
          <br />
          <strong>Open this page in Chrome or Safari</strong> to register and get your pass.
        </div>
      )}

      {/* ── About ── */}
      {site.about && (
        <div className="section">
          <div className="container">
            <h2 className="section-title">About</h2>
            <p style={{ whiteSpace: 'pre-line' }}>{site.about}</p>
          </div>
        </div>
      )}

      {/* ── Event Photos (only shown when published) ── */}
      {photos.length > 0 && (
        <div className="section">
          <div className="container">
            <h2 className="section-title">Event Highlights</h2>
            <div className="photo-grid">
              {photos.map((photo) => (
                <img
                  key={photo.id || photo.url}
                  src={photo.url}
                  alt={photo.caption || 'Event highlight'}
                  loading="lazy"
                  width={320}
                  height={240}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Timeline ── */}
      {timeline.length > 0 && (
        <div className="section" style={{ background: 'var(--color-surface)' }}>
          <div className="container">
            <h2 className="section-title">Event Schedule</h2>
            <ul className="timeline" aria-label="Event schedule">
              {timeline.map((item, i) => (
                <li key={i}>
                  <span className="tl-time">{item.time}</span>
                  <span>
                    <strong>{item.title || item.label}</strong>
                    {item.description ? ` — ${item.description}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {/* ── Venue ── */}
      {(venueName || eventMeta.address) && (
        <div className="section">
          <div className="container">
            <h2 className="section-title">Venue</h2>
            <div className="venue-box">
              {venueName && <div className="venue-name">{venueName}</div>}
              {eventMeta.address && <div>{eventMeta.address}</div>}
              {eventMeta.mapUrl && (
                <div style={{ marginTop: 8 }}>
                  <a href={eventMeta.mapUrl} target="_blank" rel="noopener noreferrer">
                    Open in Maps ↗
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Contact ── */}
      {(contact.phone || contact.email || contact.instagramUrl) && (
        <div className="section">
          <div className="container">
            <h2 className="section-title">Contact</h2>
            <div className="stack-sm" style={{ fontSize: '0.92rem' }}>
              {contact.phone && <div>Phone: {contact.phone}</div>}
              {contact.email && <div>Email: {contact.email}</div>}
              {contact.instagramUrl && (
                <div>
                  <a href={contact.instagramUrl} target="_blank" rel="noopener noreferrer">
                    Instagram ↗
                  </a>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Install / CTA section ── */}
      <div className="install-section">
        <div className="container">
          {!inApp && (
            <>
              <p className="install-title">Get your entry pass</p>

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

              {isIos && (
                <div style={{ marginBottom: 16 }}>
                  <p style={{ fontSize: '0.9rem', marginBottom: 8 }}>
                    Install the app for the best experience — your pass works offline.
                  </p>
                  <ol className="install-steps">
                    <li>
                      <span className="install-step-num">1</span>
                      <span>
                        Tap the <strong>Share</strong> button at the bottom of Safari (the box with
                        an arrow)
                      </span>
                    </li>
                    <li>
                      <span className="install-step-num">2</span>
                      <span>
                        Scroll down and tap <strong>Add to Home Screen</strong>
                      </span>
                    </li>
                    <li>
                      <span className="install-step-num">3</span>
                      <span>
                        Tap <strong>Add</strong> in the top right, then open the app from your home
                        screen
                      </span>
                    </li>
                  </ol>
                </div>
              )}

              {!isAndroid && !isIos && (
                <p style={{ fontSize: '0.9rem', marginBottom: 16 }}>
                  Open this page on your phone to install the app, or continue in the browser below.
                </p>
              )}
            </>
          )}

          <button
            className="btn btn-primary btn-full"
            onClick={() => !previewMode && navigate('/home')}
            style={{ fontSize: '1.05rem' }}
          >
            {ctaLabel} →
          </button>
          {!previewMode && (
            <p className="continue-link">
              <Link to="/home">Continue in browser without installing</Link>
              {' · '}
              <Link to="/admin">Committee login</Link>
            </p>
          )}
          {site.footerText && (
            <p className="text-muted text-center mt-4" style={{ fontSize: '0.8rem' }}>
              {site.footerText}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
