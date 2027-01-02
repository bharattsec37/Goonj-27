/**
 * frontend/src/lib/pass.js
 * localStorage helpers and multi-tier resilient QR renderer (Task C.b).
 */
import QRCode from 'qrcode';

const LS_KEY = 'goonj_pass';
const DARK = '#1b2a4a';
const LIGHT = '#ffffff';
const LOGO_TIMEOUT_MS = 1500;

export function savePass(data) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch {
    // Storage full or private mode
  }
}

export function loadPass() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d.token !== 'string') return null;
    return d;
  } catch {
    return null;
  }
}

export function clearPass() {
  try {
    localStorage.removeItem(LS_KEY);
  } catch {}
}

/** True when (row, col) falls inside one of the three 7x7 finder pattern eyes. */
function isInFinderEye(row, col, count) {
  const topLeft = row < 7 && col < 7;
  const topRight = row < 7 && col >= count - 7;
  const bottomLeft = row >= count - 7 && col < 7;
  return topLeft || topRight || bottomLeft;
}

function measureLogicalQrSize(canvas) {
  const parentWidth =
    canvas?.parentElement?.getBoundingClientRect?.().width ||
    canvas?.parentElement?.clientWidth ||
    0;
  const selfWidth = canvas?.getBoundingClientRect?.().width || canvas?.clientWidth || 0;
  const raw = parentWidth > 40 ? parentWidth - 20 : selfWidth > 40 ? selfWidth : 260;
  if (!Number.isFinite(raw) || raw <= 40) return 260;
  return Math.max(200, Math.min(320, Math.round(raw)));
}

function resolveSafeDpr() {
  const raw = typeof window !== 'undefined' ? Number(window.devicePixelRatio) : 2;
  if (!Number.isFinite(raw) || raw <= 0) return 2;
  return Math.min(3, Math.max(2, Math.ceil(raw)));
}

function drawFinderEye(ctx, startRow, startCol, quietZone, cell, darkColor) {
  const x = (quietZone + startCol) * cell;
  const y = (quietZone + startRow) * cell;

  ctx.fillStyle = darkColor;
  fillRoundRect(ctx, x, y, 7 * cell, 7 * cell, cell * 0.9);

  ctx.fillStyle = LIGHT;
  fillRoundRect(ctx, x + cell, y + cell, 5 * cell, 5 * cell, cell * 0.6);

  ctx.fillStyle = darkColor;
  fillRoundRect(ctx, x + 2 * cell, y + 2 * cell, 3 * cell, 3 * cell, cell * 0.45);
}

/** Plain square-module canvas fallback (uses fillRect only — zero arcTo, zero external image). */
function drawPlainSquareQr(ctx, qr, size) {
  const modules = qr.modules;
  const count = modules.size;
  const quietZone = 4;
  const totalMod = count + quietZone * 2;
  const cell = size / totalMod;

  ctx.fillStyle = LIGHT;
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = DARK;
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (!modules.get(row, col)) continue;
      const x = Math.floor((quietZone + col) * cell);
      const y = Math.floor((quietZone + row) * cell);
      const nextX = Math.floor((quietZone + col + 1) * cell);
      const nextY = Math.floor((quietZone + row + 1) * cell);
      ctx.fillRect(x, y, Math.max(1, nextX - x), Math.max(1, nextY - y));
    }
  }
}

/**
 * Render a QR code for `"GOONJ:" + token` that NEVER fails to render:
 *   - Tier 1: Styled rounded QR (Level H) with centered logo (bounded timeout; missing/corrupt logo tolerated).
 *   - Tier 2: Plain square-module canvas QR (fillRect-only) if styled drawing fails.
 *   - Tier 3: Data-URL PNG fallback (`{ mode: 'data-url', dataUrl }`) if 2D canvas context is unavailable.
 */
export async function renderQR(canvas, token, { logoSrc = '/icons/logo-64.png' } = {}) {
  if (!token || typeof token !== 'string') {
    throw new Error('Missing pass token');
  }

  const content = `GOONJ:${token}`;
  const qr = QRCode.create(content, { errorCorrectionLevel: 'H' });
  const logicalSize = measureLogicalQrSize(canvas);
  const dpr = resolveSafeDpr();
  const SIZE = logicalSize * dpr;

  const ctx = canvas ? canvas.getContext('2d') : null;
  if (!canvas || !ctx) {
    const dataUrl = await QRCode.toDataURL(content, {
      errorCorrectionLevel: 'H',
      margin: 4,
      width: SIZE,
      color: { dark: DARK, light: LIGHT },
    });
    return { mode: 'data-url', dataUrl, logicalSize, dpr };
  }

  canvas.getContext?.('2d');
  const seq = (canvas ? canvas.__goonjRenderSeq || 0 : 0) + 1;
  if (canvas) {
    canvas.__goonjRenderSeq = seq;
  }

  // Draw offscreen first so async logo loading or ResizeObserver re-renders never blank or interleave on the visible canvas
  const workCanvas =
    typeof document !== 'undefined' && typeof document.createElement === 'function'
      ? document.createElement('canvas')
      : canvas;
  const workCtx = workCanvas ? workCanvas.getContext('2d') : ctx;
  workCanvas.width = SIZE;
  workCanvas.height = SIZE;

  // Tier 1: Styled rounded QR + optional centered logo
  try {
    if (typeof window !== 'undefined' && window.__GOONJ_FORCE_STYLED_QR_FAIL__ === true) {
      throw new Error('Simulated styled QR drawing failure');
    }

    const modules = qr.modules;
    const count = modules.size;
    const quietZone = 4;
    const totalMod = count + quietZone * 2;
    const cell = SIZE / totalMod;
    const dotRadius = cell * 0.24;

    workCtx.fillStyle = LIGHT;
    workCtx.fillRect(0, 0, SIZE, SIZE);

    drawFinderEye(workCtx, 0, 0, quietZone, cell, DARK);
    drawFinderEye(workCtx, 0, count - 7, quietZone, cell, DARK);
    drawFinderEye(workCtx, count - 7, 0, quietZone, cell, DARK);

    workCtx.fillStyle = DARK;
    for (let row = 0; row < count; row += 1) {
      for (let col = 0; col < count; col += 1) {
        if (isInFinderEye(row, col, count)) continue;
        if (!modules.get(row, col)) continue;
        const x = (quietZone + col) * cell;
        const y = (quietZone + row) * cell;
        fillRoundRect(workCtx, x, y, cell, cell, dotRadius);
      }
    }

    let logoApplied = false;
    if (logoSrc) {
      try {
        const img = await loadImageBounded(logoSrc, LOGO_TIMEOUT_MS);
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          const logoSize = Math.round(SIZE * 0.14);
          const haloPad = Math.round(3 * dpr);
          const haloSize = logoSize + haloPad * 2;
          const cx = (SIZE - haloSize) / 2;
          const cy = (SIZE - haloSize) / 2;

          workCtx.fillStyle = LIGHT;
          fillRoundRect(workCtx, cx, cy, haloSize, haloSize, 5 * dpr);
          workCtx.drawImage(img, cx + haloPad, cy + haloPad, logoSize, logoSize);
          logoApplied = true;
        }
      } catch {
        // Logo failed, timed out, or corrupt -> styled QR modules underneath remain 100% valid
      }
    }

    if (canvas.__goonjRenderSeq !== seq) {
      return { mode: 'superseded', logoApplied, logicalSize, dpr, pixelSize: SIZE };
    }
    if (workCanvas !== canvas) {
      canvas.width = SIZE;
      canvas.height = SIZE;
      ctx.drawImage(workCanvas, 0, 0);
    }

    return { mode: 'styled', logoApplied, logicalSize, dpr, pixelSize: SIZE };
  } catch {
    // Tier 2: Plain square-module QR on canvas
    try {
      if (canvas.__goonjRenderSeq !== seq) {
        return { mode: 'superseded', logoApplied: false, logicalSize, dpr, pixelSize: SIZE };
      }
      canvas.width = SIZE;
      canvas.height = SIZE;
      drawPlainSquareQr(ctx, qr, SIZE);
      return { mode: 'plain-canvas', logoApplied: false, logicalSize, dpr, pixelSize: SIZE };
    } catch {
      // Tier 3: Data-URL fallback
      const dataUrl = await QRCode.toDataURL(content, {
        errorCorrectionLevel: 'H',
        margin: 4,
        width: SIZE,
        color: { dark: DARK, light: LIGHT },
      });
      return { mode: 'data-url', dataUrl, logicalSize, dpr, pixelSize: SIZE };
    }
  }
}

function fillRoundRect(ctx, x, y, w, h, r) {
  if (w <= 0 || h <= 0) return;
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

function loadImageBounded(src, timeoutMs) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error('Logo load timeout'));
    }, timeoutMs);

    img.onload = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err || new Error('Logo load error'));
    };
    img.src = src;
  });
}
