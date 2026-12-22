/**
 * gen-icons.mjs
 * Run once: node scripts/gen-icons.mjs
 * Generates all PWA icon sizes from public/icons/Goonj Around-the-World Travel Logo.png
 * Output: public/icons/{icon-192.png, icon-512.png, icon-maskable-192.png, icon-maskable-512.png, logo-64.png}
 *
 * icon-192 / icon-512          -> normal icons, tight crop, transparent background
 * icon-maskable-192/512        -> safe-zone padded (20 % padding) on white fill,
 *                                 required by Android adaptive icons
 * logo-64                      -> small square for the QR center, white background
 */

import sharp from 'sharp';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dir = dirname(fileURLToPath(import.meta.url));
const root  = resolve(__dir, '..');
const src   = resolve(root, 'public', 'icons', 'Goonj Around-the-World Travel Logo.png');
const out   = resolve(root, 'public', 'icons');

async function generate() {
  console.log('Source:', src);

  // 1. Standard icons (no extra padding, transparent BG kept)
  for (const size of [192, 512]) {
    const dest = resolve(out, `icon-${size}.png`);
    await sharp(src)
      .resize(size, size, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .png()
      .toFile(dest);
    console.log(`icon-${size}.png`);
  }

  // 2. Maskable icons: 20 % safe-zone padding, white background
  //    Visible area = 80 % of icon, centered.
  for (const size of [192, 512]) {
    const inner = Math.round(size * 0.8);
    const dest  = resolve(out, `icon-maskable-${size}.png`);
    const resized = await sharp(src)
      .resize(inner, inner, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
      .png()
      .toBuffer();

    const pad = Math.round((size - inner) / 2);
    await sharp({
      create: { width: size, height: size, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
    })
      .composite([{ input: resized, top: pad, left: pad }])
      .png()
      .toFile(dest);
    console.log(`icon-maskable-${size}.png`);
  }

  // 3. Small logo for QR center (64×64, white BG)
  const qrDest = resolve(out, 'logo-64.png');
  await sharp(src)
    .resize(64, 64, { fit: 'contain', background: { r: 255, g: 255, b: 255, alpha: 1 } })
    .png()
    .toFile(qrDest);
  console.log('logo-64.png');

  console.log('\nAll icons generated in public/icons/');
}

generate().catch(err => { console.error(err); process.exit(1); });
