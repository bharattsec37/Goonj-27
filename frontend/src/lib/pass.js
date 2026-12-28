/**
 * src/lib/pass.js
 * localStorage helpers and QR canvas renderer.
 */

const LS_KEY = 'goonj_pass';

// ── localStorage ─────────────────────────────────────────────

/**
 * Save pass data to localStorage.
 * @param {{ token: string, name: string, roll: string, branch: string, status: string }} data
 */
export function savePass(data) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(data));
  } catch {
    // Storage full or private mode — silently ignore
  }
}

/**
 * Load saved pass data from localStorage.
 * @returns {{ token, name, roll, branch, status } | null}
 */
export function loadPass() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    // Basic shape check
    if (!d || typeof d.token !== 'string') return null;
    return d;
  } catch {
    return null;
  }
}

/** Remove the saved pass (used after reset). */
export function clearPass() {
  try { localStorage.removeItem(LS_KEY); } catch {}
}

// ── QR renderer ──────────────────────────────────────────────

/**
 * Render a styled QR code onto a <canvas> element.
 *
 * Style (SPEC):
 *   - Content: "GOONJ:" + token
 *   - Error correction: H
 *   - Dark color: #1b2a4a (navy)
 *   - Background: white
 *   - Quiet zone: 4 modules
 *   - Goonj logo-64.png composited in the center
 *
 * The `qrcode` npm package generates a plain canvas; we then draw
 * rounded modules and overlay the logo ourselves using the Canvas 2D API.
 *
 * @param {HTMLCanvasElement} canvas
 * @param {string} token  — raw pass_token (without the "GOONJ:" prefix)
 * @returns {Promise<void>}
 */
export async function renderQR(canvas, token) {
  const QRCode = (await import('qrcode')).default;

  const content = 'GOONJ:' + token;
  const SIZE    = 300;   // canvas pixels
  const DARK    = '#1b2a4a';

  // 1. Generate QR matrix via qrcode's create() method
  const qr = QRCode.create(content, { errorCorrectionLevel: 'H' });
  const modules  = qr.modules;
  const count    = modules.size;        // number of modules per side
  const quietZone = 4;
  const totalMod = count + quietZone * 2;
  const cell     = SIZE / totalMod;
  const r        = cell * 0.45;         // rounded corner radius ≈ 45 % of cell

  canvas.width  = SIZE;
  canvas.height = SIZE;

  const ctx = canvas.getContext('2d');

  // 2. White background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SIZE, SIZE);

  // 3. Draw rounded dark modules
  ctx.fillStyle = DARK;

  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!modules.get(row, col)) continue;

      const x = (quietZone + col) * cell;
      const y = (quietZone + row) * cell;

      // Rounded rectangle
      roundRect(ctx, x, y, cell, cell, r);
    }
  }

  // 4. Overlay logo in center
  try {
    const img = await loadImage('/icons/logo-64.png');
    // Logo area: ~20 % of QR size, centered, with a white padding halo
    const logoSize = Math.round(SIZE * 0.20);
    const haloPad  = 4;
    const haloSize = logoSize + haloPad * 2;
    const cx = (SIZE - haloSize) / 2;
    const cy = (SIZE - haloSize) / 2;

    // White halo behind logo so QR dots don't bleed into it
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, cx, cy, haloSize, haloSize, 6);

    ctx.drawImage(img, cx + haloPad, cy + haloPad, logoSize, logoSize);
  } catch {
    // Logo failed to load — QR still works without it
  }
}

// ── Helpers ───────────────────────────────────────────────────

function roundRect(ctx, x, y, w, h, r) {
  if (w < 2 * r) r = w / 2;
  if (h < 2 * r) r = h / 2;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y,     x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x,     y + h, r);
  ctx.arcTo(x,     y + h, x,     y,     r);
  ctx.arcTo(x,     y,     x + w, y,     r);
  ctx.closePath();
  ctx.fill();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload  = () => resolve(img);
    img.onerror = reject;
    img.src     = src;
  });
}
