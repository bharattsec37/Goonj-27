import { useEffect, useState } from 'react';
import ErrorBanner from '../components/ErrorBanner.jsx';
import {
  createPhotoFrame,
  deletePhotoFrame,
  listFramesAdmin,
  reorderPhotoFrames,
  replacePhotoFrame,
  updatePhotoFrame,
} from '../lib/api.js';
import { useAdmin } from './AdminApp.jsx';

const FULL_W = 1080;
const FULL_H = 1350;
const THUMB_W = 200;
const THUMB_H = 250;
const FULL_MAX_BYTES = 250 * 1024;
const THUMB_MAX_BYTES = 20 * 1024;

function encodeCanvasWebP(canvas, maxBytes, startQ = 0.9) {
  return new Promise((resolve, reject) => {
    let q = startQ;
    function step() {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Browser could not encode WebP image.'));
            return;
          }
          if (blob.size <= maxBytes || q <= 0.25) {
            if (blob.size > maxBytes) {
              reject(
                new Error(
                  `Compressed image (${Math.round(blob.size / 1024)} KB) still exceeds ${Math.round(maxBytes / 1024)} KB budget. Simplify gradients/textures in the frame.`,
                ),
              );
              return;
            }
            resolve(blob);
          } else {
            q = Math.round((q - 0.08) * 100) / 100;
            step();
          }
        },
        'image/webp',
        q,
      );
    }
    step();
  });
}

async function validateAndProcessFrameFile(file) {
  const lower = (file.name || '').toLowerCase();
  const isAllowed =
    file.type === 'image/png' ||
    file.type === 'image/webp' ||
    lower.endsWith('.png') ||
    lower.endsWith('.webp');
  if (!isAllowed) {
    throw new Error('Only PNG or WebP files with transparency are accepted.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file.'));
      el.src = objectUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (w < FULL_W) {
      throw new Error(`Frame must be at least ${FULL_W} px wide (received ${w}×${h}).`);
    }
    const ratio = w / h;
    if (Math.abs(ratio - 0.8) > 0.015) {
      throw new Error(
        `Frame must have a 4:5 aspect ratio such as 1080×1350 (received ${w}×${h}).`,
      );
    }

    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = FULL_W;
    fullCanvas.height = FULL_H;
    const fullCtx = fullCanvas.getContext('2d');
    fullCtx.clearRect(0, 0, FULL_W, FULL_H);
    fullCtx.drawImage(img, 0, 0, FULL_W, FULL_H);

    // Verify alpha channel has transparent region so student photo shows underneath
    const pixels = fullCtx.getImageData(0, 0, FULL_W, FULL_H).data;
    let hasTransparency = false;
    for (let i = 3; i < pixels.length; i += 64) {
      if (pixels[i] < 250) {
        hasTransparency = true;
        break;
      }
    }
    if (!hasTransparency) {
      throw new Error(
        'Frame has no transparent area (alpha channel is opaque everywhere). Export a PNG or WebP with a transparent cutout.',
      );
    }

    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = THUMB_W;
    thumbCanvas.height = THUMB_H;
    const thumbCtx = thumbCanvas.getContext('2d');
    thumbCtx.clearRect(0, 0, THUMB_W, THUMB_H);
    thumbCtx.drawImage(fullCanvas, 0, 0, THUMB_W, THUMB_H);

    const [fullBlob, thumbBlob] = await Promise.all([
      encodeCanvasWebP(fullCanvas, FULL_MAX_BYTES, 0.9),
      encodeCanvasWebP(thumbCanvas, THUMB_MAX_BYTES, 0.82),
    ]);

    return { fullBlob, thumbBlob };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

async function putSignedBlob(signedUrl, blob) {
  const res = await fetch(signedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/webp' },
    body: blob,
  });
  if (!res.ok) {
    throw new Error(`Storage upload failed (HTTP ${res.status}).`);
  }
}

export default function PhotoFrames() {
  const admin = useAdmin();
  const [frames, setFrames] = useState([]);
  const [maxFrames, setMaxFrames] = useState(12);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [banner, setBanner] = useState(null);

  const [newName, setNewName] = useState('');
  const [newFile, setNewFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [replacingId, setReplacingId] = useState(null);

  async function load() {
    setLoading(true);
    setError(null);
    const res = await listFramesAdmin();
    setLoading(false);
    if (res.ok) {
      setFrames(res.frames);
      setMaxFrames(res.max_frames ?? 12);
    } else {
      setError(res);
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (!admin?.is_super) {
    return (
      <div className="banner banner-error" role="alert">
        Super Admin access is required to manage Photo Booth frames.
      </div>
    );
  }

  async function handleAddFrame(e) {
    e.preventDefault();
    if (!newName.trim() || !newFile) return;
    setUploading(true);
    setBanner(null);

    try {
      const { fullBlob, thumbBlob } = await validateAndProcessFrameFile(newFile);
      const created = await createPhotoFrame({
        name: newName.trim(),
        mime_type: 'image/webp',
      });
      if (!created.ok) throw new Error(created.message || 'Could not create frame record.');

      await Promise.all([
        putSignedBlob(created.frame_upload_url, fullBlob),
        putSignedBlob(created.thumb_upload_url, thumbBlob),
      ]);

      setNewName('');
      setNewFile(null);
      setBanner({
        type: 'success',
        msg: `Frame "${created.frame.name}" uploaded (${Math.round(fullBlob.size / 1024)} KB full · ${Math.round(thumbBlob.size / 1024)} KB thumb).`,
      });
      load();
    } catch (err) {
      setBanner({ type: 'error', msg: err.message || 'Frame upload failed.' });
    } finally {
      setUploading(false);
    }
  }

  async function handleReplaceFile(frame, file) {
    if (!file) return;
    setReplacingId(frame.id);
    setBanner(null);
    try {
      const { fullBlob, thumbBlob } = await validateAndProcessFrameFile(file);
      const replaced = await replacePhotoFrame(frame.id, { mime_type: 'image/webp' });
      if (!replaced.ok) throw new Error(replaced.message || 'Could not replace frame.');

      await Promise.all([
        putSignedBlob(replaced.frame_upload_url, fullBlob),
        putSignedBlob(replaced.thumb_upload_url, thumbBlob),
      ]);

      setBanner({
        type: 'success',
        msg: `Replaced "${frame.name}" → v${replaced.frame.version} (cache-busted).`,
      });
      load();
    } catch (err) {
      setBanner({ type: 'error', msg: err.message || 'Replace failed.' });
    } finally {
      setReplacingId(null);
    }
  }

  async function handleToggleActive(frame) {
    const res = await updatePhotoFrame(frame.id, { active: !frame.active });
    if (res.ok) load();
    else setBanner({ type: 'error', msg: res.message || 'Update failed.' });
  }

  async function handleMove(index, dir) {
    const target = index + dir;
    if (target < 0 || target >= frames.length) return;
    const next = [...frames];
    const [moved] = next.splice(index, 1);
    next.splice(target, 0, moved);
    setFrames(next);
    const res = await reorderPhotoFrames(next.map((f) => f.id));
    if (!res.ok) {
      setBanner({ type: 'error', msg: res.message || 'Reorder failed.' });
      load();
    }
  }

  async function handleRemove(frame) {
    const typed = window.prompt(
      `Remove photo frame "${frame.name}" permanently?\n\nType DELETE FRAME to confirm:`,
    );
    if (typed !== 'DELETE FRAME') return;
    const res = await deletePhotoFrame(frame.id);
    if (res.ok) {
      setBanner({ type: 'success', msg: `Frame "${frame.name}" removed.` });
      load();
    } else {
      setBanner({ type: 'error', msg: res.message || 'Delete failed.' });
    }
  }

  if (loading) return <p className="loading-text">Loading photo frames…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;

  return (
    <div className="stack">
      <div>
        <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
          Photo Frames ({frames.length} / {maxFrames})
        </h2>
        <p className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
          Upload 4:5 (<code>1080×1350</code> or larger) transparent PNG/WebP overlays for the
          student Photo Booth. Processed automatically to WebP ≤ 250 KB + 200 px thumbnail ≤ 20 KB.
        </p>
      </div>

      {banner && (
        <div className={`banner banner-${banner.type}`} role="alert">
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
      )}

      {/* Add new frame card */}
      <div className="card stack-sm">
        <h3 style={{ fontWeight: 700 }}>Add Photo Frame</h3>
        {frames.length >= maxFrames ? (
          <p className="text-muted" style={{ fontSize: '0.86rem' }}>
            Maximum of {maxFrames} frames reached. Remove or replace an existing frame below.
          </p>
        ) : (
          <form onSubmit={handleAddFrame} className="stack-sm" noValidate>
            <div className="form-group">
              <label className="form-label" htmlFor="frame-name-input">
                Frame display name
              </label>
              <input
                id="frame-name-input"
                type="text"
                className="form-input"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                maxLength={120}
                placeholder="Frame label shown to students"
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="frame-file-input">
                Overlay image (PNG or WebP with alpha · 4:5 · ≥ 1080 px wide)
              </label>
              <input
                id="frame-file-input"
                type="file"
                accept="image/png,image/webp,.png,.webp"
                className="form-input"
                onChange={(e) => setNewFile(e.target.files?.[0] ?? null)}
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary"
              disabled={uploading || !newName.trim() || !newFile}
            >
              {uploading ? 'Processing & uploading…' : 'Upload frame'}
            </button>
          </form>
        )}
      </div>

      {/* Existing frames */}
      {frames.length === 0 ? (
        <p className="text-muted">
          No photo frames uploaded yet. Students can still use the Photo Booth with “No frame”.
        </p>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
            gap: 12,
          }}
        >
          {frames.map((frame, idx) => (
            <div key={frame.id} className="card stack-sm" aria-label={`Frame ${frame.name}`}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <strong style={{ overflowWrap: 'anywhere' }}>{frame.name}</strong>
                <span className="text-muted" style={{ fontSize: '0.78rem', flexShrink: 0 }}>
                  v{frame.version}
                </span>
              </div>

              <img
                src={frame.thumb_url}
                alt={frame.name}
                loading="lazy"
                style={{
                  width: '100%',
                  maxWidth: 150,
                  aspectRatio: '4 / 5',
                  objectFit: 'contain',
                  margin: '0 auto',
                  background:
                    'repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 14px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--color-border)',
                }}
              />

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span
                  className={`status-badge ${frame.active ? 'status-confirmed' : 'status-waiting'}`}
                  style={{ marginTop: 0 }}
                >
                  {frame.active ? 'Active' : 'Hidden'}
                </span>
                <div>
                  <button
                    type="button"
                    className="page-btn"
                    style={{ minHeight: 28, padding: '2px 8px', marginRight: 4 }}
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    aria-label={`Move ${frame.name} earlier`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="page-btn"
                    style={{ minHeight: 28, padding: '2px 8px' }}
                    disabled={idx === frames.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    aria-label={`Move ${frame.name} later`}
                  >
                    ↓
                  </button>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <label
                  className="btn btn-secondary"
                  style={{
                    flex: 1,
                    minHeight: 34,
                    padding: '4px 8px',
                    fontSize: '0.78rem',
                    cursor: replacingId === frame.id ? 'wait' : 'pointer',
                  }}
                >
                  {replacingId === frame.id ? 'Replacing…' : 'Replace'}
                  <input
                    type="file"
                    accept="image/png,image/webp,.png,.webp"
                    style={{ display: 'none' }}
                    disabled={replacingId === frame.id}
                    aria-label={`Replace file for ${frame.name}`}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      handleReplaceFile(frame, f);
                    }}
                  />
                </label>

                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ flex: 1, minHeight: 34, padding: '4px 8px', fontSize: '0.78rem' }}
                  onClick={() => handleToggleActive(frame)}
                >
                  {frame.active ? 'Hide' : 'Activate'}
                </button>

                <button
                  type="button"
                  className="btn btn-danger"
                  style={{ minHeight: 34, padding: '4px 10px', fontSize: '0.78rem' }}
                  onClick={() => handleRemove(frame)}
                  aria-label={`Remove ${frame.name}`}
                >
                  Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
