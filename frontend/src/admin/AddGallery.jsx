import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  deleteGalleryItem,
  listGalleryAdmin,
  requestPhotoUpload,
  toggleGalleryHomepagePhoto,
} from '../lib/api.js';

// Client-side WebP compression (canvas)
async function compressToWebP(file, maxDim, maxKb) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        const ratio = maxDim / Math.max(w, h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);

      let q = 0.85;
      function tryQ() {
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Canvas toBlob failed'));
              return;
            }
            if (blob.size <= maxKb * 1024 || q <= 0.3) resolve(blob);
            else {
              q -= 0.1;
              tryQ();
            }
          },
          'image/webp',
          q,
        );
      }
      tryQ();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not decode selected image.'));
    };
    img.src = url;
  });
}

async function uploadBlob(signedUrl, blob) {
  const res = await fetch(signedUrl, {
    method: 'PUT',
    body: blob,
    headers: { 'Content-Type': 'image/webp' },
  });
  if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
}

export default function AddGallery() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState(null);

  const [uploadFile, setUploadFile] = useState(null);
  const [photoTitle, setPhotoTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);

  async function load() {
    const res = await listGalleryAdmin();
    if (res.ok) setItems(res.items);
    setLoading(false);
  }
  useEffect(() => {
    load();
  }, []);

  async function handlePhotoUpload(e) {
    e.preventDefault();
    if (!uploadFile || !photoTitle.trim()) return;
    setUploading(true);
    setProgress(10);

    try {
      const [thumbBlob, fullBlob] = await Promise.all([
        compressToWebP(uploadFile, 400, 200),
        compressToWebP(uploadFile, 1280, 200),
      ]);
      setProgress(30);

      const baseName = uploadFile.name.replace(/\.[^.]+$/, '') + '.webp';
      const res = await requestPhotoUpload({
        thumb_name: `thumb_${baseName}`,
        full_name: `full_${baseName}`,
        title: photoTitle.trim(),
        sort: 0,
      });
      setProgress(50);

      if (!res.ok) {
        setBanner({ type: 'error', err: res, msg: res.message || 'Upload URL request failed' });
        return;
      }

      await Promise.all([
        uploadBlob(res.thumb_upload_url, thumbBlob),
        uploadBlob(res.full_upload_url, fullBlob),
      ]);
      setProgress(100);

      setBanner({ type: 'success', msg: `"${photoTitle}" uploaded.` });
      setUploadFile(null);
      setPhotoTitle('');
      setProgress(0);
      load();
    } catch (err) {
      setBanner({ type: 'error', msg: err.message });
    } finally {
      setUploading(false);
    }
  }

  async function handleToggleHomepage(photo) {
    const next = !photo.show_on_homepage;
    const res = await toggleGalleryHomepagePhoto(photo.id, next);
    if (res.ok) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === photo.id ? { ...item, show_on_homepage: next } : item,
        ),
      );
    } else {
      setBanner({ type: 'error', err: res, msg: res.message || 'Could not update homepage flag.' });
    }
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this gallery photo?')) return;
    const res = await deleteGalleryItem(id);
    if (res.ok) {
      setBanner({ type: 'success', msg: 'Deleted.' });
      load();
    } else {
      setBanner({ type: 'error', err: res, msg: res.message });
    }
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f && f.type.startsWith('image/')) setUploadFile(f);
  }

  if (loading) return <p className="loading-text">Loading…</p>;

  return (
    <div className="stack">
      <div>
        <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>Gallery Photos</h2>
        <p className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
          Upload highlight photos for the Gallery tab and optionally flag them to appear on the
          public Landing page. Google Drive folders are managed under <strong>Photo Drive</strong>.
        </p>
      </div>

      {banner &&
        (banner.type === 'error' ? (
          <ErrorBanner error={banner.err || banner.msg} />
        ) : (
          <div className={`banner banner-${banner.type}`} role="status">
            {banner.msg}
            <button
              type="button"
              className="btn-link"
              style={{ marginLeft: 8, fontSize: '0.8rem' }}
              onClick={() => setBanner(null)}
            >
              ✕
            </button>
          </div>
        ))}

      <div className="card stack-sm">
        <h3 style={{ fontWeight: 700 }}>Upload photo</h3>
        <p className="text-muted" style={{ fontSize: '0.85rem' }}>
          Compressed client-side to WebP: thumb 400 px · full 1280 px · target ≤ 200 KB each.
        </p>
        <form onSubmit={handlePhotoUpload} className="stack-sm" noValidate>
          <div
            className={`drop-zone${dragging ? ' dragging' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            onClick={() => document.getElementById('photo-file-input').click()}
            role="button"
            tabIndex={0}
            aria-label="Drop or tap to select a photo"
            onKeyDown={(e) =>
              e.key === 'Enter' && document.getElementById('photo-file-input').click()
            }
          >
            {uploadFile ? `✓ ${uploadFile.name}` : '📷 Tap or drop an image here'}
          </div>
          <input
            id="photo-file-input"
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => setUploadFile(e.target.files[0] ?? null)}
          />
          <div className="form-group">
            <label className="form-label" htmlFor="photo-title">
              Title
            </label>
            <input
              id="photo-title"
              type="text"
              className="form-input"
              value={photoTitle}
              onChange={(e) => setPhotoTitle(e.target.value)}
              maxLength={200}
              placeholder="Caption for this photo"
            />
          </div>
          {progress > 0 && progress < 100 && (
            <div className="upload-progress">
              <div className="upload-progress-bar" style={{ width: progress + '%' }} />
            </div>
          )}
          <button
            type="submit"
            className="btn btn-primary"
            disabled={uploading || !uploadFile || !photoTitle.trim()}
          >
            {uploading ? `Uploading… ${progress}%` : 'Upload'}
          </button>
        </form>
      </div>

      {items.length === 0 ? (
        <p className="text-muted">No photos uploaded yet.</p>
      ) : (
        <div className="gallery-admin-grid">
          {items.map((p) => (
            <div key={p.id} className="gallery-admin-item">
              <img src={p.thumb_path} alt={p.title} loading="lazy" />
              <div style={{ padding: '6px 8px', fontSize: '0.78rem' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(p.show_on_homepage)}
                    onChange={() => handleToggleHomepage(p)}
                  />
                  <span>Show on homepage</span>
                </label>
              </div>
              <div className="gallery-admin-caption">
                <span
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {p.title}
                </span>
                <button
                  type="button"
                  className="btn-icon"
                  onClick={() => handleDelete(p.id)}
                  aria-label={`Delete ${p.title}`}
                >
                  🗑
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
