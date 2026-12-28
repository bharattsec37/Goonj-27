import { useCallback, useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { getGallery } from '../lib/api.js';

function DriveBar({ label, sublabel, icon, url }) {
  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="card"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '14px 16px',
          textDecoration: 'none',
          color: 'var(--color-primary)',
          borderColor: 'var(--color-primary)',
        }}
      >
        <span style={{ fontSize: '1.4rem', flexShrink: 0 }} aria-hidden="true">
          {icon}
        </span>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: '0.96rem', overflowWrap: 'anywhere' }}>
            {label}
          </div>
          <div className="text-muted" style={{ fontSize: '0.8rem' }}>
            {sublabel}
          </div>
        </div>
        <span style={{ fontWeight: 700, flexShrink: 0 }} aria-hidden="true">
          ↗
        </span>
      </a>
    );
  }

  return (
    <div
      className="card"
      aria-disabled="true"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: '14px 16px',
        background: 'var(--color-surface)',
        color: 'var(--color-disabled)',
        opacity: 0.85,
      }}
    >
      <span style={{ fontSize: '1.4rem', flexShrink: 0 }} aria-hidden="true">
        {icon}
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: '0.96rem', overflowWrap: 'anywhere' }}>
          {label}
        </div>
        <div style={{ fontSize: '0.8rem' }}>Coming Soon</div>
      </div>
      <span
        className="status-badge status-waiting"
        style={{ marginTop: 0, flexShrink: 0, fontSize: '0.72rem' }}
      >
        Coming Soon
      </span>
    </div>
  );
}

export default function Gallery() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [lightbox, setLightbox] = useState(null);

  const loadGallery = useCallback(() => {
    setError(null);
    getGallery().then((res) => {
      if (res.ok) setData(res);
      else setError(res);
    });
  }, []);

  useEffect(() => {
    loadGallery();
  }, [loadGallery]);

  if (error) {
    return (
      <div className="p-6">
        <ErrorBanner error={error} onRetry={loadGallery} />
      </div>
    );
  }

  if (!data) return <p className="loading-text">Loading gallery…</p>;

  const photos = (data.items || []).filter((i) => i.kind === 'photo' && !i.deprecated);
  const drive = data.drive || { upload_drive_url: null, main_drive_url: null };

  return (
    <div>
      {/* ── Event Photo Drive section (F5 / S8) ── */}
      <section className="p-4 stack-sm" aria-label="Event Photo Drive">
        <h2 className="section-title" style={{ marginBottom: 4 }}>
          Event Photo Drive
        </h2>
        <DriveBar
          icon="📤"
          label="Upload your event photos"
          sublabel="Share your photos with the cultural committee"
          url={drive.upload_drive_url}
        />
        <DriveBar
          icon="📸"
          label="Official event photos (download only)"
          sublabel="Browse and download official high-resolution event albums"
          url={drive.main_drive_url}
        />
      </section>

      {/* ── Curated Gallery Photos grid ── */}
      <section aria-label="Event highlight photos">
        <div style={{ padding: '0 16px' }}>
          <h2 className="section-title" style={{ marginBottom: 0 }}>
            Gallery Highlights
          </h2>
        </div>

        {photos.length > 0 ? (
          <div className="gallery-grid" role="list" aria-label="Gallery photos">
            {photos.map((photo) => (
              <div
                key={photo.id}
                className="gallery-thumb"
                role="listitem"
                onClick={() => setLightbox(photo.full_path || photo.thumb_path)}
                onKeyDown={(e) =>
                  e.key === 'Enter' && setLightbox(photo.full_path || photo.thumb_path)
                }
                tabIndex={0}
                aria-label={`View photo: ${photo.title}`}
              >
                <img
                  src={photo.thumb_path}
                  alt={photo.title || 'Gallery photo'}
                  loading="lazy"
                  width={200}
                  height={150}
                />
              </div>
            ))}
          </div>
        ) : (
          <p className="loading-text">No highlight photos posted yet.</p>
        )}
      </section>

      {lightbox && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Photo preview"
          onClick={() => setLightbox(null)}
        >
          <button
            className="lightbox-close"
            onClick={() => setLightbox(null)}
            aria-label="Close photo preview"
          >
            ✕
          </button>
          <img src={lightbox} alt="Full size preview" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </div>
  );
}
