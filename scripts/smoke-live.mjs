/**
 * Standalone live-deployment smoke verification.
 * Checks /api/health, /api/public/config, /landing, /manifest.webmanifest, /sw.js, and security headers.
 *
 * Usage:
 *   npm run smoke -- https://goonj-27.vercel.app
 */

const baseArg = process.argv[2] || process.env.BASE_URL;
if (!baseArg) {
  process.stderr.write('Usage: npm run smoke -- https://<your-deploy>.vercel.app\n');
  process.exit(1);
}

const base = baseArg.replace(/\/+$/, '');
let failures = 0;

function report(ok, label, detail = '') {
  const mark = ok ? '✓' : '✗';
  process.stdout.write(`  ${mark} ${label}${detail ? ` — ${detail}` : ''}\n`);
  if (!ok) failures += 1;
}

async function run() {
  process.stdout.write(`\nGoonj Pass — Live Smoke Check (${base})\n\n`);

  // 1. /api/health
  try {
    const res = await fetch(`${base}/api/health`);
    const json = await res.json().catch(() => ({}));
    report(res.status === 200 && json.ok === true, 'GET /api/health', `status=${res.status}`);
    report(
      (res.headers.get('cache-control') || '').includes('no-store'),
      '/api/health Cache-Control: no-store',
    );
  } catch (err) {
    report(false, 'GET /api/health', err.message);
  }

  // 2. /api/public/config, /api/public/site, and /api/frames
  try {
    const res = await fetch(`${base}/api/public/config`);
    const json = await res.json().catch(() => ({}));
    report(
      res.status === 200 && json.ok === true && Boolean(json.event?.name),
      'GET /api/public/config',
      `status=${res.status} event=${json.event?.name ?? 'none'}`,
    );
  } catch (err) {
    report(false, 'GET /api/public/config', err.message);
  }

  try {
    const res = await fetch(`${base}/api/public/site`);
    const json = await res.json().catch(() => ({}));
    const cc = res.headers.get('cache-control') || '';
    report(
      res.status === 200 && json.ok === true && cc.includes('s-maxage=30'),
      'GET /api/public/site (CDN cached s-maxage=30)',
      `status=${res.status} cache-control=${cc}`,
    );
  } catch (err) {
    report(false, 'GET /api/public/site', err.message);
  }

  try {
    const res = await fetch(`${base}/api/frames`);
    const json = await res.json().catch(() => ({}));
    const cc = res.headers.get('cache-control') || '';
    report(
      res.status === 200 && json.ok === true && cc.includes('s-maxage=60'),
      'GET /api/frames (CDN cached s-maxage=60)',
      `status=${res.status} frames=${json.frames?.length ?? 0}`,
    );
  } catch (err) {
    report(false, 'GET /api/frames', err.message);
  }

  // 3. /landing HTML + security headers
  try {
    const res = await fetch(`${base}/landing`);
    const html = await res.text();
    report(
      res.status === 200 && html.includes('<div id="root"></div>'),
      'GET /landing SPA shell',
      `status=${res.status}`,
    );
    report(Boolean(res.headers.get('content-security-policy')), 'Content-Security-Policy header');
    report(res.headers.get('x-frame-options') === 'DENY', 'X-Frame-Options: DENY');
    report(res.headers.get('x-content-type-options') === 'nosniff', 'X-Content-Type-Options: nosniff');
  } catch (err) {
    report(false, 'GET /landing', err.message);
  }

  // 4. PWA manifest
  try {
    const res = await fetch(`${base}/manifest.webmanifest`);
    const json = await res.json().catch(() => ({}));
    report(
      res.status === 200 && json.short_name === 'Goonj',
      'GET /manifest.webmanifest',
      `status=${res.status}`,
    );
  } catch (err) {
    report(false, 'GET /manifest.webmanifest', err.message);
  }

  // 5. Service worker
  try {
    const res = await fetch(`${base}/sw.js`);
    const text = await res.text();
    const ct = res.headers.get('content-type') || '';
    report(
      res.status === 200 && ct.includes('javascript') && !text.includes('offline.html'),
      'GET /sw.js (JavaScript, no offline.html fallback)',
      `status=${res.status} content-type=${ct}`,
    );
  } catch (err) {
    report(false, 'GET /sw.js', err.message);
  }

  process.stdout.write('\n');
  if (failures > 0) {
    process.stderr.write(`Smoke check FAILED (${failures} check(s) failed).\n`);
    process.exit(1);
  }
  process.stdout.write('All live smoke checks PASSED.\n');
}

run();
