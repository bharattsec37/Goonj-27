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

export const FULL_W = 1080;
export const FULL_H = 1920;
export const THUMB_W = 200;
export const THUMB_H = 356;
export const FULL_MAX_BYTES = 350 * 1024;
export const THUMB_MAX_BYTES = 20 * 1024;
export const TARGET_ASPECT = 9 / 16; // 0.5625
export const ASPECT_TOLERANCE_PCT = 0.01; // ±1% relative tolerance (e.g. 1080x1918 passes)

// Instagram Stories & WhatsApp Status UI overlay danger zones on a 1080x1920 canvas:
// Top 250 px (account bar, timestamp, close button), Bottom 250 px (reply/caption bar),
// and 50 px left/right side margins (curved phone edges), leaving a 980x1420 safe middle.
const SAFE_TOP_PX = 250;
const SAFE_BOTTOM_PX = 250;
const SAFE_SIDE_PX = 50;

function encodeCanvasWebP(canvas, maxBytes, startQ = 0.92) {
  return new Promise((resolve, reject) => {
    let q = startQ;
    function step() {
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Browser could not encode WebP image.'));
            return;
          }
          if (blob.size <= maxBytes || q <= 0.16) {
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
            q = Math.round((q - 0.07) * 100) / 100;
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

export async function validateAndProcessFrameFile(file) {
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
    const relDiff = Math.abs(ratio - TARGET_ASPECT) / TARGET_ASPECT;
    if (relDiff > ASPECT_TOLERANCE_PCT) {
      throw new Error(
        `Frame must have a 9:16 aspect ratio (±1%) such as 1080×1920 (received ${w}×${h}).`,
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
      encodeCanvasWebP(fullCanvas, FULL_MAX_BYTES, 0.92),
      encodeCanvasWebP(thumbCanvas, THUMB_MAX_BYTES, 0.82),
    ]);

    return { fullBlob, thumbBlob, sourceWidth: w, sourceHeight: h };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function downloadSafeZoneTemplatePng() {
  const canvas = document.createElement('canvas');
  canvas.width = FULL_W;
  canvas.height = FULL_H;
  const ctx = canvas.getContext('2d');

  ctx.clearRect(0, 0, FULL_W, FULL_H);

  // Top & bottom story UI danger zones (250 px each)
  ctx.fillStyle = 'rgba(217, 45, 32, 0.24)';
  ctx.fillRect(0, 0, FULL_W, SAFE_TOP_PX);
  ctx.fillRect(0, FULL_H - SAFE_BOTTOM_PX, FULL_W, SAFE_BOTTOM_PX);

  // Left & right side margins (50 px each in the middle band)
  ctx.fillStyle = 'rgba(245, 158, 11, 0.18)';
  ctx.fillRect(0, SAFE_TOP_PX, SAFE_SIDE_PX, FULL_H - SAFE_TOP_PX - SAFE_BOTTOM_PX);
  ctx.fillRect(
    FULL_W - SAFE_SIDE_PX,
    SAFE_TOP_PX,
    SAFE_SIDE_PX,
    FULL_H - SAFE_TOP_PX - SAFE_BOTTOM_PX,
  );

  // Safe zone border (980x1420)
  ctx.strokeStyle = '#0f766e';
  ctx.lineWidth = 4;
  ctx.setLineDash([18, 12]);
  ctx.strokeRect(
    SAFE_SIDE_PX,
    SAFE_TOP_PX,
    FULL_W - SAFE_SIDE_PX * 2,
    FULL_H - SAFE_TOP_PX - SAFE_BOTTOM_PX,
  );
  ctx.setLineDash([]);

  ctx.fillStyle = '#991b1b';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('TOP STORY UI OVERLAY (0–250 px) — AVOID LOGOS & TEXT', FULL_W / 2, 138);
  ctx.fillText(
    'BOTTOM STORY UI OVERLAY (1670–1920 px) — AVOID LOGOS & TEXT',
    FULL_W / 2,
    FULL_H - 115,
  );

  ctx.fillStyle = '#0f766e';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText('SAFE ZONE: 980 × 1420 px (9:16 · 1080 × 1920)', FULL_W / 2, FULL_H / 2 - 20);
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText('Keep center transparent for student photo; hide this guide layer before export.', FULL_W / 2, FULL_H / 2 + 28);

  canvas.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'goonj-story-frame-template-1080x1920.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, 'image/png');
}

function SafeZoneOverlay() {
  const topPct = `${(SAFE_TOP_PX / FULL_H) * 100}%`;
  const bottomPct = `${(SAFE_BOTTOM_PX / FULL_H) * 100}%`;
  const sidePct = `${(SAFE_SIDE_PX / FULL_W) * 100}%`;
  return (
    <div
      data-testid="safe-zone-overlay"
      aria-label="Story safe zone overlay"
      style={{
        position: 'absolute',
        inset: 0,
        pointerEvents: 'none',
        fontSize: '0.62rem',
        fontWeight: 700,
      }}
    >
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: topPct,
          background: 'rgba(217, 45, 32, 0.28)',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textShadow: '0 1px 2px rgba(0,0,0,0.7)',
        }}
      >
        Top UI (250 px)
      </div>
      <div
        style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: bottomPct,
          background: 'rgba(217, 45, 32, 0.28)',
          color: '#fff',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textShadow: '0 1px 2px rgba(0,0,0,0.7)',
        }}
      >
        Bottom UI (250 px)
      </div>
      <div
        style={{
          position: 'absolute',
          top: topPct,
          bottom: bottomPct,
          left: sidePct,
          right: sidePct,
          border: '2px dashed #0f766e',
        }}
      />
    </div>
  );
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
  const [actionError, setActionError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [showSafeZone, setShowSafeZone] = useState(false);

  const [newName, setNewName] = useState('');
  const [newFile, setNewFile] = useState(null);
  const [draftPreviewUrl, setDraftPreviewUrl] = useState(null);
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

  useEffect(() => {
    if (!newFile) {
      setDraftPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(newFile);
    setDraftPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [newFile]);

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
    setActionError(null);
    setSuccessMsg(null);

    try {
      const { fullBlob, thumbBlob } = await validateAndProcessFrameFile(newFile);
      const created = await createPhotoFrame({
        name: newName.trim(),
        mime_type: 'image/webp',
      });
      if (!created.ok) {
        setActionError(created);
        return;
      }

      await Promise.all([
        putSignedBlob(created.frame_upload_url, fullBlob),
        putSignedBlob(created.thumb_upload_url, thumbBlob),
      ]);

      setNewName('');
      setNewFile(null);
      setSuccessMsg(
        `Frame "${created.frame.name}" uploaded at 1080×1920 (${Math.round(fullBlob.size / 1024)} KB full · ${Math.round(thumbBlob.size / 1024)} KB thumb).`,
      );
      load();
    } catch (err) {
      setActionError(err.message || 'Frame upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleReplaceFile(frame, file) {
    if (!file) return;
    setReplacingId(frame.id);
    setActionError(null);
    setSuccessMsg(null);
    try {
      const { fullBlob, thumbBlob } = await validateAndProcessFrameFile(file);
      const replaced = await replacePhotoFrame(frame.id, { mime_type: 'image/webp' });
      if (!replaced.ok) {
        setActionError(replaced);
        return;
      }

      await Promise.all([
        putSignedBlob(replaced.frame_upload_url, fullBlob),
        putSignedBlob(replaced.thumb_upload_url, thumbBlob),
      ]);

      setSuccessMsg(`Replaced "${frame.name}" → v${replaced.frame.version} (1080×1920, cache-busted).`);
      load();
    } catch (err) {
      setActionError(err.message || 'Replace failed.');
    } finally {
      setReplacingId(null);
    }
  }

  async function handleToggleActive(frame) {
    setActionError(null);
    const res = await updatePhotoFrame(frame.id, { active: !frame.active });
    if (res.ok) load();
    else setActionError(res);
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
      setActionError(res);
      load();
    }
  }

  async function handleRemove(frame) {
    const typed = window.prompt(
      `Remove photo frame "${frame.name}" permanently?\n\nType DELETE FRAME to confirm:`,
    );
    if (typed !== 'DELETE FRAME') return;
    setActionError(null);
    const res = await deletePhotoFrame(frame.id);
    if (res.ok) {
      setSuccessMsg(`Frame "${frame.name}" removed.`);
      load();
    } else {
      setActionError(res);
    }
  }

  if (loading) return <p className="loading-text">Loading photo frames…</p>;
  if (error) return <ErrorBanner error={error} onRetry={load} />;

  return (
    <div className="stack">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 10,
        }}
      >
        <div style={{ flex: '1 1 260px' }}>
          <h2 style={{ fontWeight: 700, color: 'var(--color-primary)' }}>
            Photo Frames ({frames.length} / {maxFrames})
          </h2>
          <p className="text-muted" style={{ fontSize: '0.86rem', marginTop: 4 }}>
            Upload 9:16 (<code>1080×1920</code> ±1%, ≥ 1080 px wide) transparent PNG/WebP overlays
            for WhatsApp Status & Instagram Stories. Resized to exact <code>1080×1920</code> WebP ≤
            350 KB + <code>200×356</code> thumbnail ≤ 20 KB.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: '0.84rem',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={showSafeZone}
              onChange={(e) => setShowSafeZone(e.target.checked)}
            />
            Show safe zone
          </label>

          <button
            type="button"
            className="btn btn-secondary"
            style={{ minHeight: 36, padding: '6px 12px', fontSize: '0.82rem' }}
            onClick={downloadSafeZoneTemplatePng}
          >
            ⬇ Download 1080×1920 template PNG
          </button>
        </div>
      </div>

      <div className="card" style={{ padding: '10px 12px', fontSize: '0.82rem' }}>
        <strong>Story safe-zone guidance (Instagram Stories & WhatsApp Status):</strong> Story apps
        cover the top <code>250 px</code> (profile header & close button) and bottom{' '}
        <code>250 px</code> (reply & reaction bar), plus ~<code>50 px</code> along curved side
        edges. Keep fest logos, dates, and decorative text inside the central{' '}
        <code>980×1420</code> safe zone (<code>Y: 250–1670 px</code>).
      </div>

      <ErrorBanner error={actionError} />

      {successMsg && (
        <div className="banner banner-success" role="status">
          {successMsg}
          <button
            type="button"
            className="btn-link"
            style={{ marginLeft: 8, fontSize: '0.8rem' }}
            onClick={() => setSuccessMsg(null)}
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
                Overlay image (PNG or WebP with alpha · 9:16 ±1% · ≥ 1080 px wide)
              </label>
              <input
                id="frame-file-input"
                type="file"
                accept="image/png,image/webp,.png,.webp"
                className="form-input"
                onChange={(e) => setNewFile(e.target.files?.[0] ?? null)}
              />
            </div>

            {draftPreviewUrl && (
              <div
                style={{
                  position: 'relative',
                  aspectRatio: '9 / 16',
                  maxHeight: 'min(52dvh, 300px)',
                  width: 'auto',
                  margin: '4px auto',
                  borderRadius: 6,
                  overflow: 'hidden',
                  border: '1px solid var(--color-border)',
                  background:
                    'repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 14px 14px',
                }}
              >
                <img
                  src={draftPreviewUrl}
                  alt="Selected frame preview"
                  style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                />
                {showSafeZone && <SafeZoneOverlay />}
              </div>
            )}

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
            gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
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

              <div
                style={{
                  position: 'relative',
                  aspectRatio: '9 / 16',
                  maxHeight: 'min(50dvh, 250px)',
                  width: 'auto',
                  margin: '0 auto',
                  borderRadius: 6,
                  overflow: 'hidden',
                  border: '1px solid var(--color-border)',
                  background:
                    'repeating-conic-gradient(#eee 0% 25%, #fff 0% 50%) 50% / 14px 14px',
                }}
              >
                <img
                  src={frame.thumb_url}
                  alt={frame.name}
                  loading="lazy"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'contain',
                    display: 'block',
                  }}
                />
                {showSafeZone && <SafeZoneOverlay />}
              </div>

              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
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
