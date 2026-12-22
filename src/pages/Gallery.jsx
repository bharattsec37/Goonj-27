import { useEffect, useState } from 'react';
import { getGallery } from '../lib/api.js';

export default function Gallery() {
  const [items,    setItems]    = useState(null);
  const [error,    setError]    = useState(null);
  const [lightbox, setLightbox] = useState(null); // full_path of opened photo

  useEffect(() => {
    getGallery().then(res => {
      if (res.ok) setItems(res.items);
      else setError(res.message || 'Could not load gallery.');
    });
  }, []);

  const photos = items ? items.filter(i => i.kind === 'photo') : [];
  const links  = items ? items.filter(i => i.kind === 'link')  : [];

  if (error) {
    return (
      <div className="p-6">
        <div className="banner banner-error" role="alert">{error}</div>
        <button className="btn btn-secondary mt-4" onClick={() => window.location.reload()}>
          Retry
        </button>
      </div>
    );
  }

  if (!items) return <p className="loading-text">Loading gallery…</p>;

  return (
    <div>
      {/* ── Photos grid ── */}
      {photos.length > 0 ? (
        <>
          <div className="gallery-grid" role="list" aria-label="Gallery photos">
            {photos.map(photo => (
              <div
                key={photo.id}
                className="gallery-thumb"
                role="listitem"
                onClick={() => setLightbox(photo.full_path || photo.thumb_path)}
                onKeyDown={e => e.key === 'Enter' && setLightbox(photo.full_path || photo.thumb_path)}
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
        </>
      ) : (
        <p className="loading-text">No photos yet.</p>
      )}

      {/* ── Drive links ── */}
      {links.length > 0 && (
        <div className="drive-links">
          <h2 className="section-title" style={{ padding: '16px 0 8px' }}>Drive Albums</h2>
          {links.map(link => (
            <a
              key={link.id}
              href={link.url}
              className="drive-link-item"
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open ${link.title} in Google Drive`}
            >
              <span style={{ fontSize: '1.2rem' }} aria-hidden="true">📁</span>
              <span>{link.title}</span>
              <span style={{ marginLeft: 'auto', fontSize: '0.8rem', color: 'var(--color-text-muted)' }} aria-hidden="true">↗</span>
            </a>
          ))}
        </div>
      )}

      {photos.length === 0 && links.length === 0 && (
        <p className="loading-text">Gallery is empty. Check back after the event.</p>
      )}

      {/* ── Lightbox ── */}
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
          <img
            src={lightbox}
            alt="Full size preview"
            onClick={e => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
}
