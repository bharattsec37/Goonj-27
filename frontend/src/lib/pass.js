/**
 * frontend/src/lib/pass.js
 * localStorage helpers and branded QR canvas renderer.
 */

const LS_KEY = 'goonj_pass';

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

/** True when (row, col) falls inside one of the three 7×7 finder pattern eyes. */
function isInFinderEye(row, col, count) {
  const topLeft = row < 7 && col < 7;
  const topRight = row < 7 && col >= count - 7;
  const bottomLeft = row >= count - 7 && col < 7;
  return topLeft || topRight || bottomLeft;
}

/** Draw one 7×7 rounded finder eye at module origin (startRow, startCol). */
function drawFinderEye(ctx, startRow, startCol, quietZone, cell, darkColor) {
  const x = (quietZone + startCol) * cell;
  const y = (quietZone + startRow) * cell;

  // Outer 7×7 dark rounded square
  ctx.fillStyle = darkColor;
  fillRoundRect(ctx, x, y, 7 * cell, 7 * cell, cell * 1.4);

  // Middle 5×5 white cutout
  ctx.fillStyle = '#ffffff';
  fillRoundRect(ctx, x + cell, y + cell, 5 * cell, 5 * cell, cell * 0.95);

  // Inner 3×3 dark rounded pupil
  ctx.fillStyle = darkColor;
  fillRoundRect(ctx, x + 2 * cell, y + 2 * cell, 3 * cell, 3 * cell, cell * 0.7);
}

/**
 * Render a styled QR code onto a <canvas> element:
 *   - Content: "GOONJ:" + token (R3)
 *   - Error correction: H (30% recovery budget)
 *   - Rounded finder corner eyes + rounded navy data dots on white
 *   - 4-module quiet zone
 *   - Centered Goonj logo (18% width) with white halo
 */
export async function renderQR(canvas, token) {
  const QRCode = (await import('qrcode')).default;

  const content = `GOONJ:${token}`;
  const measuredCss =
    (canvas.parentElement ? canvas.parentElement.clientWidth - 20 : 0) ||
    canvas.clientWidth ||
    260;
  const logicalSize = Math.max(200, Math.min(320, Math.round(measuredCss)));
  const dpr = Math.min(
    3,
    Math.max(2, Math.ceil((typeof window !== 'undefined' && window.devicePixelRatio) || 2)),
  );
  const SIZE = logicalSize * dpr;
  const DARK = '#1b2a4a';

  const qr = QRCode.create(content, { errorCorrectionLevel: 'H' });
  const modules = qr.modules;
  const count = modules.size;
  const quietZone = 4;
  const totalMod = count + quietZone * 2;
  const cell = SIZE / totalMod;
  const dotRadius = cell * 0.42;

  canvas.width = SIZE;
  canvas.height = SIZE;

  const ctx = canvas.getContext('2d');

  // 1. High-contrast white background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, SIZE, SIZE);

  // 2. Three rounded corner finder eyes
  drawFinderEye(ctx, 0, 0, quietZone, cell, DARK);
  drawFinderEye(ctx, 0, count - 7, quietZone, cell, DARK);
  drawFinderEye(ctx, count - 7, 0, quietZone, cell, DARK);

  // 3. Rounded data modules
  ctx.fillStyle = DARK;
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (isInFinderEye(row, col, count)) continue;
      if (!modules.get(row, col)) continue;
      const x = (quietZone + col) * cell;
      const y = (quietZone + row) * cell;
      fillRoundRect(ctx, x, y, cell, cell, dotRadius);
    }
  }

  // 4. Centered logo (~18% of canvas width, safe within Level H recovery)
  try {
    const img = await loadImage('/icons/logo-64.png');
    const logoSize = Math.round(SIZE * 0.18);
    const haloPad = Math.round(4 * dpr);
    const haloSize = logoSize + haloPad * 2;
    const cx = (SIZE - haloSize) / 2;
    const cy = (SIZE - haloSize) / 2;

    ctx.fillStyle = '#ffffff';
    fillRoundRect(ctx, cx, cy, haloSize, haloSize, 6 * dpr);
    ctx.drawImage(img, cx + haloPad, cy + haloPad, logoSize, logoSize);
  } catch {
    // Logo optional if offline before icon cached; QR remains valid
  }
}

function fillRoundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
  ctx.fill();
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}
