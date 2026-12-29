import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import ErrorBanner from '../components/ErrorBanner.jsx';
import { getFrames } from '../lib/api.js';

const CANVAS_W = 1080;
const CANVAS_H = 1920;
const MAX_SOURCE_DIM = 2048;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function loadOverlayImage(frame) {
  return new Promise((resolve, reject) => {
    const primary = new Image();
    primary.crossOrigin = 'anonymous';
    primary.onload = () => resolve(primary);
    primary.onerror = () => {
      // Fallback to same-origin asset endpoint if storage CORS was blocked by a proxy
      const fallback = new Image();
      fallback.onload = () => resolve(fallback);
      fallback.onerror = () => reject(new Error('Could not load frame overlay.'));
      fallback.src = `/api/frames/asset/${encodeURIComponent(frame.id)}?kind=full&v=${encodeURIComponent(frame.version || 1)}`;
    };
    primary.src = frame.frame_url;
  });
}

async function decodeAndDownscaleFile(file) {
  let source = null;
  let objectUrl = null;
  let closeBitmap = null;

  try {
    if (typeof createImageBitmap === 'function') {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
        source = bmp;
        closeBitmap = () => bmp.close();
      } catch {
        source = null;
      }
    }

    if (!source) {
      objectUrl = URL.createObjectURL(file);
      source = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Could not read selected image file.'));
        img.src = objectUrl;
      });
    }

    const srcW = source.width || source.naturalWidth;
    const srcH = source.height || source.naturalHeight;
    if (!srcW || !srcH) throw new Error('Invalid image dimensions.');

    const ratio = Math.min(1, MAX_SOURCE_DIM / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * ratio));
    const targetH = Math.max(1, Math.round(srcH * ratio));

    const offscreen = document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    const ctx = offscreen.getContext('2d');
    ctx.drawImage(source, 0, 0, targetW, targetH);
    return offscreen;
  } finally {
    if (closeBitmap) closeBitmap();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

export default function PhotoBooth() {
  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);
  const pointersRef = useRef(new Map());
  const pinchStartRef = useRef(null);
  const dragLastRef = useRef(null);

  const [frames, setFrames] = useState([]);
  const [selectedFrameId, setSelectedFrameId] = useState(null);
  const [overlayImg, setOverlayImg] = useState(null);
  const [overlayLoading, setOverlayLoading] = useState(false);

  const [cameraOpen, setCameraOpen] = useState(false);
  const [facingMode, setFacingMode] = useState('user');
  const [cameraError, setCameraError] = useState(null);

  const [photoCanvas, setPhotoCanvas] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [savedUrl, setSavedUrl] = useState(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraOpen(false);
  }, []);

  // Load active frames list (non-blocking; works offline or with zero frames)
  useEffect(() => {
    let active = true;
    getFrames().then((res) => {
      if (active && res.ok && Array.isArray(res.frames)) {
        setFrames(res.frames);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  // Stop camera tracks on leave / background tab
  useEffect(() => {
    function onVis() {
      if (document.visibilityState === 'hidden') {
        stopCamera();
      }
    }
    document.addEventListener('visibilitychange', onVis);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      stopCamera();
    };
  }, [stopCamera]);

  // Revoke saved preview object URL on change/unmount
  useEffect(() => {
    return () => {
      if (savedUrl) URL.revokeObjectURL(savedUrl);
    };
  }, [savedUrl]);

  // Fetch full 1080x1920 frame ONLY when selected
  useEffect(() => {
    if (selectedFrameId === null) {
      setOverlayImg(null);
      setOverlayLoading(false);
      return undefined;
    }
    const chosen = frames.find((f) => f.id === selectedFrameId);
    if (!chosen) {
      setOverlayImg(null);
      return undefined;
    }
    let cancelled = false;
    setOverlayLoading(true);
    loadOverlayImage(chosen)
      .then((img) => {
        if (!cancelled) {
          setOverlayImg(img);
          setOverlayLoading(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setOverlayLoading(false);
          setError(err.message || 'Could not load frame.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFrameId, frames]);

  const startCamera = useCallback(
    async (nextFacing = facingMode) => {
      setError(null);
      setCameraError(null);
      stopCamera();

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraError('unsupported');
        return;
      }

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: nextFacing },
              width: { ideal: 1920 },
              height: { ideal: 1920 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        streamRef.current = stream;
        setFacingMode(nextFacing);
        setCameraOpen(true);

        requestAnimationFrame(() => {
          if (videoRef.current && streamRef.current) {
            videoRef.current.srcObject = streamRef.current;
            videoRef.current.play().catch(() => {});
          }
        });
      } catch (err) {
        const msg = err?.message || String(err);
        if (
          err?.name === 'NotAllowedError' ||
          err?.name === 'PermissionDeniedError' ||
          /denied|permission/i.test(msg)
        ) {
          setCameraError('denied');
        } else {
          setCameraError(msg);
        }
      }
    },
    [facingMode, stopCamera],
  );

  function handleCaptureFromVideo() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('Camera is still starting — wait a second and tap Capture again.');
      return;
    }

    const rawW = video.videoWidth;
    const rawH = video.videoHeight;
    const ratio = Math.min(1, MAX_SOURCE_DIM / Math.max(rawW, rawH));
    const targetW = Math.max(1, Math.round(rawW * ratio));
    const targetH = Math.max(1, Math.round(rawH * ratio));

    const offscreen = document.createElement('canvas');
    offscreen.width = targetW;
    offscreen.height = targetH;
    const ctx = offscreen.getContext('2d');

    if (facingMode === 'user') {
      ctx.translate(targetW, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, targetW, targetH);

    stopCamera();
    setPhotoCanvas(offscreen);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    if (savedUrl) {
      URL.revokeObjectURL(savedUrl);
      setSavedUrl(null);
    }
  }

  async function handleFilePicked(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    stopCamera();

    try {
      const offscreen = await decodeAndDownscaleFile(file);
      setPhotoCanvas(offscreen);
      setZoom(1);
      setPan({ x: 0, y: 0 });
      if (savedUrl) {
        URL.revokeObjectURL(savedUrl);
        setSavedUrl(null);
      }
    } catch (err) {
      setError(err.message || 'Could not load image.');
    }
  }

  const clampPan = useCallback(
    (candidatePan, candidateZoom) => {
      if (!photoCanvas) return { x: 0, y: 0 };
      const baseScale = Math.max(CANVAS_W / photoCanvas.width, CANVAS_H / photoCanvas.height);
      const drawW = photoCanvas.width * baseScale * candidateZoom;
      const drawH = photoCanvas.height * baseScale * candidateZoom;
      const maxX = Math.max(0, (drawW - CANVAS_W) / 2);
      const maxY = Math.max(0, (drawH - CANVAS_H) / 2);
      return {
        x: clamp(candidatePan.x, -maxX, maxX),
        y: clamp(candidatePan.y, -maxY, maxY),
      };
    },
    [photoCanvas],
  );

  // Render live 1080x1920 preview canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !photoCanvas) return;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#111c33';
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

    const baseScale = Math.max(CANVAS_W / photoCanvas.width, CANVAS_H / photoCanvas.height);
    const drawW = photoCanvas.width * baseScale * zoom;
    const drawH = photoCanvas.height * baseScale * zoom;
    const clamped = clampPan(pan, zoom);
    const drawX = (CANVAS_W - drawW) / 2 + clamped.x;
    const drawY = (CANVAS_H - drawH) / 2 + clamped.y;

    ctx.drawImage(photoCanvas, drawX, drawY, drawW, drawH);

    if (overlayImg) {
      ctx.drawImage(overlayImg, 0, 0, CANVAS_W, CANVAS_H);
    }
  }, [photoCanvas, zoom, pan, overlayImg, clampPan]);

  function handlePointerDown(e) {
    if (!photoCanvas) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragLastRef.current = { x: e.clientX, y: e.clientY };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = [...pointersRef.current.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      pinchStartRef.current = { dist: Math.max(10, dist), zoom };
    }
  }

  function handlePointerMove(e) {
    if (!photoCanvas || !pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleFactor = rect.width > 0 ? CANVAS_W / rect.width : 1;

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [p1, p2] = [...pointersRef.current.values()];
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const nextZoom = clamp(
        pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist),
        1,
        3,
      );
      setZoom(nextZoom);
      setPan((prev) => clampPan(prev, nextZoom));
    } else if (pointersRef.current.size === 1 && dragLastRef.current) {
      const dx = (e.clientX - dragLastRef.current.x) * scaleFactor;
      const dy = (e.clientY - dragLastRef.current.y) * scaleFactor;
      dragLastRef.current = { x: e.clientX, y: e.clientY };
      setPan((prev) => clampPan({ x: prev.x + dx, y: prev.y + dy }, zoom));
    }
  }

  function handlePointerUp(e) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 1) {
      const [remaining] = [...pointersRef.current.values()];
      dragLastRef.current = { x: remaining.x, y: remaining.y };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 0) {
      dragLastRef.current = null;
      pinchStartRef.current = null;
    }
  }

  async function handleSavePhoto() {
    const canvas = canvasRef.current;
    if (!canvas || !photoCanvas) return;
    setSaving(true);
    setError(null);

    try {
      const blob = await new Promise((resolve, reject) => {
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Could not export JPEG image.'))),
          'image/jpeg',
          0.92,
        );
      });

      const fileName = 'goonj-photo.jpg';
      const file = new File([blob], fileName, { type: 'image/jpeg' });

      const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
      let shared = false;
      if (
        isMobile &&
        typeof navigator.canShare === 'function' &&
        typeof navigator.share === 'function' &&
        navigator.canShare({ files: [file] })
      ) {
        try {
          await navigator.share({ files: [file], title: 'Goonj Photo Booth' });
          shared = true;
        } catch (shareErr) {
          if (shareErr?.name === 'AbortError') {
            setSaving(false);
            return;
          }
        }
      }

      const nextUrl = URL.createObjectURL(blob);
      setSavedUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });

      if (!shared) {
        const a = document.createElement('a');
        a.href = nextUrl;
        a.download = fileName;
        a.click();
      }
    } catch (err) {
      setError(err.message || 'Could not save photo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page" style={{ background: 'var(--color-surface)' }}>
      <header className="topbar">
        <span className="topbar-title">Photo Booth</span>
        <Link to="/pass" className="topbar-icon" aria-label="Back to pass" title="Back to pass">
          ←
        </Link>
      </header>

      <main
        className="pass-main"
        style={{ maxWidth: 460, margin: '0 auto', padding: '10px 12px 16px', gap: 8 }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFilePicked}
          aria-label="Choose photo file"
        />

        <ErrorBanner error={error} style={{ width: '100%' }} />

        {/* Camera permission denied help */}
        {cameraError === 'denied' && (
          <div className="card stack-sm" style={{ width: '100%' }} role="alert">
            <strong style={{ color: 'var(--color-error)' }}>Camera permission denied</strong>
            <ul style={{ paddingLeft: 18, fontSize: '0.85rem', lineHeight: 1.6 }}>
              <li>
                <strong>Android Chrome:</strong> tap the address-bar lock/tune icon → Permissions →
                Camera → Allow.
              </li>
              <li>
                <strong>iOS Safari / PWA:</strong> Settings → Safari (or Goonj Pass) → Camera →
                Allow, then reload.
              </li>
            </ul>
            <button
              type="button"
              className="btn btn-secondary btn-full"
              onClick={() => fileInputRef.current?.click()}
            >
              🖼 Pick a photo from device instead
            </button>
          </div>
        )}

        {cameraError && cameraError !== 'denied' && (
          <div className="banner banner-waiting" role="alert" style={{ width: '100%' }}>
            Camera unavailable ({cameraError}). You can pick a photo from your device below.
          </div>
        )}

        {/* Stage 1: Initial chooser */}
        {!cameraOpen && !photoCanvas && (
          <div
            className="card stack"
            style={{ width: '100%', textAlign: 'center', marginTop: 8 }}
          >
            <h2 style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--color-primary)' }}>
              Take a 9:16 Story Photo
            </h2>
            <p className="text-muted" style={{ fontSize: '0.88rem' }}>
              Photos stay 100% on your phone — nothing is uploaded or stored on any server.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-full"
              onClick={() => startCamera('user')}
            >
              📷 Open Camera
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-full"
              onClick={() => fileInputRef.current?.click()}
            >
              🖼 Pick Photo from Device
            </button>
          </div>
        )}

        {/* Stage 2: Live 9:16 camera viewfinder (fits screen height without scrolling) */}
        {cameraOpen && (
          <div className="card stack-sm" style={{ width: '100%', padding: 10 }}>
            <div
              style={{
                aspectRatio: '9 / 16',
                height: 'min(52dvh, 420px)',
                maxHeight: '56dvh',
                width: 'auto',
                maxWidth: '100%',
                margin: '0 auto',
                background: '#000',
                borderRadius: 8,
                overflow: 'hidden',
                position: 'relative',
              }}
            >
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                aria-label="Photo Booth camera preview"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  transform: facingMode === 'user' ? 'scaleX(-1)' : 'none',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 2, minHeight: 40 }}
                onClick={handleCaptureFromVideo}
              >
                📸 Capture
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minHeight: 40 }}
                onClick={() => startCamera(facingMode === 'user' ? 'environment' : 'user')}
                aria-label="Switch front or back camera"
              >
                🔄 Flip
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minHeight: 36, fontSize: '0.82rem' }}
                onClick={() => fileInputRef.current?.click()}
              >
                🖼 Pick file
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minHeight: 36, fontSize: '0.82rem' }}
                onClick={stopCamera}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Stage 3: 9:16 (1080x1920) Pan/Zoom & Frame Composer — sized to fit viewport without scrolling to Save */}
        {photoCanvas && !cameraOpen && (
          <div className="stack-sm" style={{ width: '100%', gap: 8 }}>
            <div
              className="card"
              style={{
                padding: '8px 10px',
                width: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <canvas
                ref={canvasRef}
                width={CANVAS_W}
                height={CANVAS_H}
                aria-label="Photo Booth 1080x1920 preview canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                style={{
                  aspectRatio: '9 / 16',
                  height: 'min(45dvh, 390px)',
                  maxHeight: '68dvh',
                  width: 'auto',
                  maxWidth: '100%',
                  borderRadius: 8,
                  touchAction: 'none',
                  cursor: 'grab',
                  background: '#111c33',
                }}
              />

              <div style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8 }}>
                <label htmlFor="booth-zoom" style={{ fontSize: '0.78rem', fontWeight: 600 }}>
                  Zoom
                </label>
                <input
                  id="booth-zoom"
                  type="range"
                  min="1"
                  max="3"
                  step="0.02"
                  value={zoom}
                  aria-label="Zoom photo"
                  style={{ flex: 1 }}
                  onChange={(e) => {
                    const nextZ = Number(e.target.value);
                    setZoom(nextZ);
                    setPan((p) => clampPan(p, nextZ));
                  }}
                />
                <button
                  type="button"
                  className="page-btn"
                  style={{ minHeight: 28, padding: '2px 8px', fontSize: '0.75rem' }}
                  onClick={() => {
                    setZoom(1);
                    setPan({ x: 0, y: 0 });
                  }}
                >
                  Reset
                </button>
              </div>
              <p className="text-muted" style={{ fontSize: '0.73rem', margin: 0 }}>
                Drag to position · Pinch or slide to zoom (9:16 · 1080×1920)
              </p>
            </div>

            {/* Frame selector strip (thumbnails first, full frame fetched on selection) */}
            <div className="card" style={{ padding: '8px 10px', width: '100%' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 6,
                }}
              >
                <strong style={{ fontSize: '0.82rem' }}>Choose frame</strong>
                {overlayLoading && (
                  <span className="text-muted" style={{ fontSize: '0.74rem' }}>
                    Loading frame…
                  </span>
                )}
              </div>

              <div
                role="radiogroup"
                aria-label="Photo frames"
                style={{
                  display: 'flex',
                  gap: 6,
                  overflowX: 'auto',
                  paddingBottom: 2,
                }}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedFrameId === null}
                  onClick={() => setSelectedFrameId(null)}
                  style={{
                    flexShrink: 0,
                    width: 60,
                    padding: 4,
                    borderRadius: 8,
                    border:
                      selectedFrameId === null
                        ? '2px solid var(--color-primary)'
                        : '1px solid var(--color-border)',
                    background:
                      selectedFrameId === null ? 'var(--color-info-bg)' : 'var(--color-bg)',
                    cursor: 'pointer',
                    textAlign: 'center',
                    fontSize: '0.7rem',
                    fontWeight: 600,
                  }}
                >
                  <div
                    style={{
                      width: 36,
                      aspectRatio: '9 / 16',
                      margin: '0 auto 3px',
                      borderRadius: 4,
                      background: 'var(--color-surface)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    ∅
                  </div>
                  No frame
                </button>

                {frames.map((frame) => {
                  const selected = selectedFrameId === frame.id;
                  return (
                    <button
                      key={`${frame.id}-${frame.version}`}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setSelectedFrameId(frame.id)}
                      style={{
                        flexShrink: 0,
                        width: 60,
                        padding: 4,
                        borderRadius: 8,
                        border: selected
                          ? '2px solid var(--color-primary)'
                          : '1px solid var(--color-border)',
                        background: selected ? 'var(--color-info-bg)' : 'var(--color-bg)',
                        cursor: 'pointer',
                        textAlign: 'center',
                        fontSize: '0.7rem',
                        fontWeight: 600,
                      }}
                    >
                      <img
                        src={frame.thumb_url}
                        alt={frame.name}
                        loading="lazy"
                        crossOrigin="anonymous"
                        style={{
                          width: 36,
                          aspectRatio: '9 / 16',
                          objectFit: 'contain',
                          borderRadius: 4,
                          background: 'var(--color-surface)',
                          margin: '0 auto 3px',
                          display: 'block',
                        }}
                      />
                      <span
                        style={{
                          display: 'block',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {frame.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-full"
              style={{ minHeight: 42 }}
              disabled={saving || overlayLoading}
              onClick={handleSavePhoto}
            >
              {saving ? 'Saving JPEG…' : '⬇ Save photo'}
            </button>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minHeight: 36, fontSize: '0.82rem' }}
                onClick={() => startCamera(facingMode)}
              >
                📷 Retake
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ flex: 1, minHeight: 36, fontSize: '0.82rem' }}
                onClick={() => fileInputRef.current?.click()}
              >
                🖼 Pick another
              </button>
            </div>

            {savedUrl && (
              <div className="card stack-sm" style={{ padding: 10, textAlign: 'center' }}>
                <strong style={{ color: 'var(--color-success)', fontSize: '0.86rem' }}>
                  ✓ Photo ready (1080×1920 JPEG)
                </strong>
                <p className="text-muted" style={{ fontSize: '0.76rem' }}>
                  iPhone / iPad tip: if the file opened in Downloads, press & hold the image below
                  and tap <strong>Save to Photos</strong>.
                </p>
                <img
                  src={savedUrl}
                  alt="Saved Photo Booth result"
                  style={{
                    maxWidth: 140,
                    aspectRatio: '9 / 16',
                    margin: '0 auto',
                    borderRadius: 6,
                    border: '1px solid var(--color-border)',
                  }}
                />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
