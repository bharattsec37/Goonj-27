/**
 * frontend/scripts/check-bundle-size.mjs
 *
 * Enforces PWA precache budget and per-chunk size budgets (SPEC non-neg #4 & Rule #6):
 *   1. Student PWA precache shell <= 3.00 MB (3,145,728 bytes)
 *   2. Main student shell JS (index-*.js) <= 250 KB
 *   3. Lazy Admin chunk (admin-*.js) <= 300 KB and excluded from student precache
 *   4. Lazy Photo Booth chunk (booth-*.js, when present) <= 120 KB and excluded from precache
 *   5. Lazy Excel parser chunk (excel-*.js / read-excel-file*, when present) <= 150 KB and excluded from precache
 *   6. Any other individual JS chunk <= 350 KB
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(__dir, '..');
const dist = join(root, 'dist');
const assets = join(dist, 'assets');
const swPath = join(dist, 'sw.js');

const PRECACHE_LIMIT_BYTES = 3 * 1024 * 1024; // 3 MB

const CHUNK_BUDGETS = [
  { label: 'student main shell', match: (f) => /^index-.*\.js$/.test(f), maxBytes: 250 * 1024 },
  { label: 'lazy admin chunk', match: (f) => /^admin-.*\.js$/.test(f), maxBytes: 300 * 1024 },
  { label: 'lazy photo-booth chunk', match: (f) => /^booth-.*\.js$/.test(f), maxBytes: 120 * 1024 },
  {
    label: 'lazy spreadsheet parser',
    match: (f) => /^(excel|read-excel-file).*\.js$/i.test(f),
    maxBytes: 150 * 1024,
  },
];
const DEFAULT_CHUNK_LIMIT_BYTES = 350 * 1024;

function kb(bytes) {
  return (bytes / 1024).toFixed(1) + ' KB';
}
function mb(bytes) {
  return (bytes / 1024 / 1024).toFixed(2) + ' MB';
}

function budgetFor(filename) {
  for (const rule of CHUNK_BUDGETS) {
    if (rule.match(filename)) return rule;
  }
  return { label: 'js chunk', maxBytes: DEFAULT_CHUNK_LIMIT_BYTES };
}

let files;
try {
  files = readdirSync(assets);
} catch {
  console.error('dist/assets not found. Run `npm run build` first.');
  process.exit(1);
}

const jsFiles = files.filter((f) => f.endsWith('.js')).sort();
const cssFiles = files.filter((f) => f.endsWith('.css')).sort();

console.log('\nGoonj Pass — Bundle & Per-Chunk Budget Report');
console.log('─'.repeat(66));

let failed = false;
let hasAdmin = false;

console.log('\nJS chunks (with per-chunk budgets):');
for (const f of jsFiles) {
  const bytes = statSync(join(assets, f)).size;
  const { label, maxBytes } = budgetFor(f);
  const over = bytes > maxBytes;
  if (over) failed = true;
  if (f.startsWith('admin-')) hasAdmin = true;
  const status = over ? `✗ OVER ${kb(maxBytes)} (${label})` : `✓ <= ${kb(maxBytes)} (${label})`;
  console.log(`  ${f.padEnd(36)} ${kb(bytes).padStart(10)}   ${status}`);
}

console.log('\nCSS chunks:');
for (const f of cssFiles) {
  const bytes = statSync(join(assets, f)).size;
  console.log(`  ${f.padEnd(36)} ${kb(bytes).padStart(10)}`);
}

// Parse actual precache entries from dist/sw.js so lazy chunks excluded via globIgnores are verified
let precacheBytes = 0;
let precachedUrls = [];
if (existsSync(swPath)) {
  const swSource = readFileSync(swPath, 'utf8');
  const urlMatches = [...swSource.matchAll(/url:\s*"([^"]+)"/g)].map((m) => m[1]);
  precachedUrls = [...new Set(urlMatches)];
  for (const relUrl of precachedUrls) {
    const cleanRel = relUrl.replace(/^\//, '');
    const full = join(dist, cleanRel);
    if (existsSync(full) && statSync(full).isFile()) {
      precacheBytes += statSync(full).size;
    }
  }
} else {
  console.error('✗ FAIL: dist/sw.js not found — PWA service worker was not generated.');
  failed = true;
}

const forbiddenInPrecache = precachedUrls.filter((u) =>
  /\/(admin|booth|excel|read-excel-file|qr-scanner)-/i.test(u),
);

console.log('\n' + '─'.repeat(66));
console.log(`  Precached files count                  ${String(precachedUrls.length).padStart(8)}`);
console.log(`  Student shell precache payload         ${mb(precacheBytes).padStart(8)} (budget <= 3.00 MB)`);
console.log('─'.repeat(66));

if (precacheBytes > PRECACHE_LIMIT_BYTES) {
  console.error(`\n✗ FAIL: Student precache ${mb(precacheBytes)} exceeds 3.00 MB limit.`);
  failed = true;
} else {
  console.log(`\n✓ Student precache ${mb(precacheBytes)} is within 3.00 MB budget.`);
}

if (!hasAdmin) {
  console.error('✗ FAIL: Lazy admin chunk (admin-*.js) not split out from main bundle.');
  failed = true;
} else {
  console.log('✓ Lazy admin chunk (admin-*.js) is split out.');
}

if (forbiddenInPrecache.length > 0) {
  console.error(
    `✗ FAIL: Lazy chunks leaked into student precache manifest: ${forbiddenInPrecache.join(', ')}`,
  );
  failed = true;
} else {
  console.log('✓ Lazy admin / scanner / booth / parser chunks are excluded from student precache.');
}

if (failed) {
  process.exit(1);
}
console.log('\nAll bundle & per-chunk budget checks passed.\n');
