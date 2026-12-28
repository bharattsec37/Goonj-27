import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { expect, test } from '@playwright/test';
import { createApp } from '../backend/src/app.js';
import { loadEnv } from '../backend/src/config/env.js';
import { createFakeRepositoriesForContractTestsOnly } from '../backend/test/fakes/fakeRepositories.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'frontend', 'dist');
const PORT = 4181;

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
