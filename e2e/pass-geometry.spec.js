import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { expect, test } from '@playwright/test';
import { createApp } from '../backend/src/app.js';
import { loadEnv } from '../backend/src/config/env.js';
import { createFakeRepositoriesForContractTestsOnly } from '../backend/test/fakes/fakeRepositories.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'frontend', 'dist');
const assetsDir = path.join(distDir, 'assets');
const PORT = 4181;

function findQrScannerAssetPaths() {
  const files = fs.readdirSync(assetsDir);
  const chunk = files.find((f) => /^qr-scanner\.min-.*\.js$/.test(f));
  const worker = files.find((f) => /^qr-scanner-worker\.min-.*\.js$/.test(f));
  if (!chunk) throw new Error('qr-scanner chunk not found in frontend/dist/assets');
  return {
    chunkUrl: `/assets/${chunk}`,
    workerUrl: worker ? `/assets/${worker}` : '/qr-scanner-worker.min.js',
  };
}

async function decodeCanvasQr(page) {
  const { chunkUrl, workerUrl } = findQrScannerAssetPaths();
  return page.evaluate(
    async ({ url, wUrl }) => {
      const mod = await import(url);
      const QrScanner = mod.default;
      QrScanner.WORKER_PATH = wUrl;
      const canvas = document.querySelector('.pass-qr canvas');
      const res = await QrScanner.scanImage(canvas, { returnDetailedScanResult: true });
      return res.data;
    },
    { url: chunkUrl, wUrl: workerUrl },
  );
}

const LONG_NAME_60 =
  'Alexandrina Chandrasekharan-Subramaniyam Venkataramaneshwari'; // 60 chars
const LONG_BRANCH =
  'Electronics, Telecommunication & Computer-Integrated Instrumentation Engineering';

const VIEWPORTS = [
  { label: '320px compact portrait', width: 320, height: 568, fontScale: 1 },
  { label: '360px standard Android', width: 360, height: 740, fontScale: 1 },
  { label: '390px iPhone portrait', width: 390, height: 844, fontScale: 1 },
  { label: '412px large Android', width: 412, height: 915, fontScale: 1 },
  { label: '768px tablet portrait', width: 768, height: 1024, fontScale: 1 },
  { label: 'landscape 667x375', width: 667, height: 375, fontScale: 1 },
  { label: '360px @ 200% OS font scale', width: 360, height: 740, fontScale: 2 },
  { label: '320px @ 200% OS font scale', width: 320, height: 568, fontScale: 2 },
];

let server;

test.beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: String(PORT),
    LOG_LEVEL: 'silent',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_e2e_geometry_only_0123456789',
    JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_COOKIE_NAME: 'goonj_admin',
    CRON_SECRET: 'e2e_cron_secret_0123456789',
  });

  const apiApp = createApp({
    env,
    repositories: createFakeRepositoriesForContractTestsOnly(),
  });

  const hostApp = express();
  hostApp.use((req, res, next) => {
    if (req.path.startsWith('/api/') || req.path === '/api') {
      return apiApp(req, res, next);
    }
    return next();
  });
  hostApp.use(express.static(distDir));
  hostApp.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });

  await new Promise((resolve) => {
    server = hostApp.listen(PORT, resolve);
  });
});

test.afterAll(async () => {
  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

async function assertNoHorizontalOverflow(page, selectorList) {
  const metrics = await page.evaluate((selectors) => {
    const innerWidth = window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;
    const bodyScrollWidth = document.body.scrollWidth;

    const boxes = selectors.map((sel) => {
      const el = document.querySelector(sel);
      if (!el) return { sel, missing: true };
      const r = el.getBoundingClientRect();
      return {
        sel,
        left: Math.round(r.left * 100) / 100,
        right: Math.round(r.right * 100) / 100,
        width: Math.round(r.width * 100) / 100,
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      };
    });

    return { innerWidth, scrollWidth, bodyScrollWidth, boxes };
  }, selectorList);

  expect(metrics.scrollWidth, 'documentElement.scrollWidth <= innerWidth').toBeLessThanOrEqual(
    metrics.innerWidth,
  );
  expect(metrics.bodyScrollWidth, 'body.scrollWidth <= innerWidth').toBeLessThanOrEqual(
    metrics.innerWidth,
  );

  for (const box of metrics.boxes) {
    expect(box.missing, `Selector ${box.sel} exists`).not.toBe(true);
    expect(box.left, `${box.sel} left >= 0`).toBeGreaterThanOrEqual(0);
    expect(box.right, `${box.sel} right <= innerWidth (${metrics.innerWidth})`).toBeLessThanOrEqual(
      metrics.innerWidth + 0.5,
    );
  }
  return metrics;
}

for (const vp of VIEWPORTS) {
  test(`F3 Geometry [${vp.label}]: confirmed pass, waiting card, and recover screen stay strictly inside viewport`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: vp.width, height: vp.height });

    // 1. Confirmed Pass with 60-char name & long branch name
    await page.goto(`http://localhost:${PORT}/landing`);
    await page.evaluate(
      ({ passData }) => {
        localStorage.setItem('goonj_pass', JSON.stringify(passData));
      },
      {
        passData: {
          token: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
          name: LONG_NAME_60,
          roll: 'CS2026LONG01',
          branch: LONG_BRANCH,
          status: 'confirmed',
          eventName: 'Annual Cultural Extravaganza Symposium',
        },
      },
    );

    await page.goto(`http://localhost:${PORT}/pass`);
    if (vp.fontScale !== 1) {
      await page.addStyleTag({
        content: `html { font-size: ${16 * vp.fontScale}px !important; }`,
      });
    }
    await expect(page.locator('.pass-qr canvas')).toBeVisible();
    await expect(page.getByText('Generating QR…')).toHaveCount(0);

    const confirmedMetrics = await assertNoHorizontalOverflow(page, [
      '.pass-card',
      '.pass-name',
      '.pass-qr',
      '.pass-qr canvas',
    ]);

    // Ensure QR box stays strictly inside .pass-card bounds
    const cardBox = confirmedMetrics.boxes.find((b) => b.sel === '.pass-card');
    const qrBox = confirmedMetrics.boxes.find((b) => b.sel === '.pass-qr');
    expect(qrBox.left).toBeGreaterThanOrEqual(cardBox.left);
    expect(qrBox.right).toBeLessThanOrEqual(cardBox.right + 0.5);

    // 2. Waiting Pass with 60-char name & long branch name
    await page.evaluate(
      ({ passData }) => {
        localStorage.setItem('goonj_pass', JSON.stringify(passData));
      },
      {
        passData: {
          token: 'f0e1d2c3b4a5968778695a4b3c2d1e0f',
          name: LONG_NAME_60,
          roll: 'CS2026LONG02',
          branch: LONG_BRANCH,
          status: 'waiting',
          eventName: 'Annual Cultural Extravaganza Symposium',
        },
      },
    );
    await page.goto(`http://localhost:${PORT}/pass`);
    if (vp.fontScale !== 1) {
      await page.addStyleTag({
        content: `html { font-size: ${16 * vp.fontScale}px !important; }`,
      });
    }
    await expect(page.getByText('On Waiting List')).toBeVisible();
    await assertNoHorizontalOverflow(page, ['.pass-card', '.pass-name', '.banner-waiting']);

    // 3. Recover screen
    await page.goto(`http://localhost:${PORT}/recover`);
    if (vp.fontScale !== 1) {
      await page.addStyleTag({
        content: `html { font-size: ${16 * vp.fontScale}px !important; }`,
      });
    }
    await expect(page.getByRole('button', { name: /Restore my pass/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, ['form[aria-label="Recover pass form"]', '#rec-roll', '#rec-name']);
  });
}

test('Task C.b QR Resilience (1/4): Logo 404 and corrupt image bytes still render a scannable QR decoding to GOONJ:<token>', async ({
  page,
}) => {
  const token = '11223344556677889900aabbccddeeff';

  // Case A: Logo 404 Not Found
  await page.route('**/icons/logo-64.png*', (route) =>
    route.fulfill({ status: 404, body: 'Not found' }),
  );

  await page.goto(`http://localhost:${PORT}/landing`);
  await page.evaluate((t) => {
    localStorage.setItem(
      'goonj_pass',
      JSON.stringify({
        token: t,
        name: 'Logo Missing Student',
        roll: 'CS1001',
        branch: 'Computer Science',
        status: 'confirmed',
        eventName: 'Goonj Fest',
      }),
    );
  }, token);

  await page.goto(`http://localhost:${PORT}/pass`);
  await expect(page.locator('.pass-qr canvas')).toBeVisible();
  await expect(page.getByText(/QR could not be rendered/i)).toHaveCount(0);
  expect(await decodeCanvasQr(page)).toBe(`GOONJ:${token}`);

  // Case B: Corrupt 200 OK non-image bytes for logo
  await page.unroute('**/icons/logo-64.png*');
  await page.route('**/icons/logo-64.png*', (route) =>
    route.fulfill({
      status: 200,
      headers: { 'Content-Type': 'image/png' },
      body: Buffer.from('not-a-valid-png-payload'),
    }),
  );

  await page.reload();
  await expect(page.locator('.pass-qr canvas')).toBeVisible();
  await expect(page.getByText(/QR could not be rendered/i)).toHaveCount(0);
  expect(await decodeCanvasQr(page)).toBe(`GOONJ:${token}`);
});

test('Task C.b QR Resilience (2/4): Zero-size initial container renders valid QR and re-measures when revealed, decoding to GOONJ:<token>', async ({
  page,
}) => {
  const token = 'abcdef0123456789abcdef0123456789';

  // Force .pass-qr to 0x0 on initial mount via early stylesheet
  await page.addInitScript((t) => {
    localStorage.setItem(
      'goonj_pass',
      JSON.stringify({
        token: t,
        name: 'Zero Size Container Student',
        roll: 'CS1002',
        branch: 'Computer Science',
        status: 'confirmed',
        eventName: 'Goonj Fest',
      }),
    );
    const style = document.createElement('style');
    style.id = 'test-zero-qr-box';
    style.textContent = '.pass-qr { width: 0px !important; height: 0px !important; padding: 0 !important; overflow: hidden !important; }';
    document.addEventListener('DOMContentLoaded', () => document.head.appendChild(style));
  }, token);

  await page.goto(`http://localhost:${PORT}/pass`);
  await expect(page.locator('.pass-qr')).toHaveAttribute('data-qr-mode', /styled|plain-canvas/);

  // Even while parent box was 0x0, canvas backing store has valid non-zero fallback pixel dimensions (>= 400px)
  const initialDims = await page.evaluate(() => {
    const c = document.querySelector('.pass-qr canvas');
    return { w: c.width, h: c.height };
  });
  expect(initialDims.w).toBeGreaterThanOrEqual(400);
  expect(initialDims.h).toBeGreaterThanOrEqual(400);

  // Remove zero-size override -> ResizeObserver reveals & re-renders QR cleanly
  await page.evaluate(() => {
    document.getElementById('test-zero-qr-box')?.remove();
  });
  await expect(page.locator('.pass-qr canvas')).toBeVisible();
  expect(await decodeCanvasQr(page)).toBe(`GOONJ:${token}`);
});

test('Task C.b QR Resilience (3/4): Varied DPR (1, 1.25, 2, 3) and browser zoom decode cleanly to GOONJ:<token>', async ({
  browser,
}) => {
  const token = 'fedcba9876543210fedcba9876543210';

  for (const dpr of [1, 1.25, 2, 3]) {
    const ctx = await browser.newContext({
      viewport: { width: 375, height: 812 },
      deviceScaleFactor: dpr,
    });
    const page = await ctx.newPage();
    await page.goto(`http://localhost:${PORT}/landing`);
    await page.evaluate((t) => {
      localStorage.setItem(
        'goonj_pass',
        JSON.stringify({
          token: t,
          name: 'DPR Zoom Student',
          roll: 'CS1003',
          branch: 'Computer Science',
          status: 'confirmed',
          eventName: 'Goonj Fest',
        }),
      );
    }, token);

    await page.goto(`http://localhost:${PORT}/pass`);
    await page.evaluate(() => {
      document.body.style.zoom = '1.15';
    });
    await expect(page.locator('.pass-qr canvas')).toBeVisible();
    await expect(page.getByText(/QR could not be rendered/i)).toHaveCount(0);
    expect(await decodeCanvasQr(page)).toBe(`GOONJ:${token}`);
    await ctx.close();
  }
});

test('Task C.b QR Resilience (4/4): Styled renderer failure automatically falls back to plain QR and decodes to GOONJ:<token>', async ({
  page,
}) => {
  const token = '99887766554433221100ffeeddccbbaa';

  await page.addInitScript((t) => {
    window.__GOONJ_FORCE_STYLED_QR_FAIL__ = true;
    localStorage.setItem(
      'goonj_pass',
      JSON.stringify({
        token: t,
        name: 'Plain Fallback Student',
        roll: 'CS1004',
        branch: 'Computer Science',
        status: 'confirmed',
        eventName: 'Goonj Fest',
      }),
    );
  }, token);

  await page.goto(`http://localhost:${PORT}/pass`);
  await expect(page.locator('.pass-qr')).toHaveAttribute('data-qr-mode', 'plain-canvas');
  await expect(page.locator('.pass-qr canvas')).toBeVisible();
  await expect(page.getByText(/QR could not be rendered/i)).toHaveCount(0);
  expect(await decodeCanvasQr(page)).toBe(`GOONJ:${token}`);
});
