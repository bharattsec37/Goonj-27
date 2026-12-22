/**
 * scripts/check-bundle-size.mjs
 *
 * Reads the Workbox precache manifest from dist/ and fails the build if:
 *   1. Total precache payload > 3 MB (SPEC non-neg 4)
 *   2. Any single JS chunk > 500 KB
 *   3. Admin chunk is not split out from the main chunk
 *
 * Run after `npm run build`:
 *   node scripts/check-bundle-size.mjs
 */

import { readFileSync, readdirSync, statSync } from 'fs';
import { resolve, join } from 'path';
import { fileURLToPath } from 'url';

const __dir  = fileURLToPath(new URL('.', import.meta.url));
const root   = resolve(__dir, '..');
const dist   = join(root, 'dist');
const assets = join(dist, 'assets');

const PRECACHE_LIMIT_BYTES = 3 * 1024 * 1024;   // 3 MB
const CHUNK_LIMIT_BYTES    = 500 * 1024;          // 500 KB

function kb(bytes) { return (bytes / 1024).toFixed(1) + ' KB'; }
function mb(bytes) { return (bytes / 1024 / 1024).toFixed(2) + ' MB'; }

function colorize(msg, code) {
  const c = { green: '\x1b[32m', red: '\x1b[31m', yellow: '\x1b[33m', reset: '\x1b[0m', bold: '\x1b[1m' };
  return `${c[code] || ''}${msg}${c.reset}`;
}

// ── 1. Find all JS / CSS files in dist/assets ─────────────────
let files;
try {
  files = readdirSync(assets);
} catch {
  console.error('dist/assets not found. Run `npm run build` first.');
  process.exit(1);
}

const jsFiles  = files.filter(f => f.endsWith('.js'));
const cssFiles = files.filter(f => f.endsWith('.css'));

console.log(colorize('\nGoonj Pass — Bundle Size Report', 'bold'));
console.log('─'.repeat(52));

// ── 2. Chunk size check ───────────────────────────────────────
let bigChunks  = 0;
let totalJs    = 0;
let totalCss   = 0;
let hasAdmin   = false;
let hasMain    = false;

console.log('\nJS chunks:');
for (const f of jsFiles.sort()) {
  const bytes = statSync(join(assets, f)).size;
  totalJs += bytes;
  const over = bytes > CHUNK_LIMIT_BYTES;
  if (over) bigChunks++;
  const marker = over ? colorize(' ← OVER LIMIT', 'red') : '';
  console.log(`  ${f.padEnd(40)} ${kb(bytes).padStart(10)}${marker}`);
  if (f.startsWith('admin'))  hasAdmin = true;
  if (f.startsWith('index'))  hasMain  = true;
}

console.log('\nCSS chunks:');
for (const f of cssFiles.sort()) {
  const bytes = statSync(join(assets, f)).size;
  totalCss += bytes;
  console.log(`  ${f.padEnd(40)} ${kb(bytes).padStart(10)}`);
}

// ── 3. Precache total (sum of all precached assets) ───────────
// Workbox embeds the manifest inside the SW file; we approximate by
// summing HTML + hashed JS + hashed CSS (what globPatterns captures).
const htmlBytes = statSync(join(dist, 'index.html')).size;
const precacheTotal = htmlBytes + totalJs + totalCss;

console.log('\n' + '─'.repeat(52));
console.log(`  HTML                                       ${kb(htmlBytes).padStart(10)}`);
console.log(`  JS total                                   ${kb(totalJs).padStart(10)}`);
console.log(`  CSS total                                  ${kb(totalCss).padStart(10)}`);
console.log(`  Precache total                             ${mb(precacheTotal).padStart(10)}`);
console.log('─'.repeat(52));

// ── 4. Assertions ─────────────────────────────────────────────
let failed = false;

if (precacheTotal > PRECACHE_LIMIT_BYTES) {
  console.log(colorize(`\n✗ FAIL: Precache total ${mb(precacheTotal)} exceeds 3 MB limit.`, 'red'));
  failed = true;
} else {
  console.log(colorize(`\n✓ Precache total ${mb(precacheTotal)} is within 3 MB limit.`, 'green'));
}

if (bigChunks > 0) {
  console.log(colorize(`✗ FAIL: ${bigChunks} JS chunk(s) exceed 500 KB.`, 'red'));
  failed = true;
} else {
  console.log(colorize(`✓ All JS chunks are under 500 KB.`, 'green'));
}

if (!hasAdmin) {
  console.log(colorize(`✗ FAIL: No admin chunk found (expected a file starting with "admin").`, 'red'));
  console.log('  Check vite.config.js manualChunks — the lazy /admin split may not be working.');
  failed = true;
} else {
  console.log(colorize(`✓ Admin chunk is split out from the main bundle.`, 'green'));
}

console.log('');
if (failed) {
  process.exit(1);
} else {
  console.log(colorize('All bundle size checks passed.\n', 'green'));
  process.exit(0);
}
