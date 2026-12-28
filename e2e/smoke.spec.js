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
const PORT = 4180;

function findQrScannerChunkPath() {
  const files = fs.readdirSync(assetsDir);
  const chunk = files.find((f) => /^qr-scanner\.min-.*\.js$/.test(f));
  if (!chunk) throw new Error('qr-scanner chunk not found in frontend/dist/assets');
  return `/assets/${chunk}`;
}

let server;

test.beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: String(PORT),
    LOG_LEVEL: 'silent',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_e2e_fake_repo_only_0123456789',
    JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_COOKIE_NAME: 'goonj_admin',
    CRON_SECRET: 'e2e_cron_secret_0123456789',
  });

  const apiApp = createApp({
    env,
    repositories: createFakeRepositoriesForContractTestsOnly({
      commonAdminPassword: 'CommonGate#2026Password',
      superAdminPassword: 'SuperAdmin#2026Password',
      passLimit: 500,
      registrationOpen: true,
    }),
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

async function waitForServiceWorkerControl(page) {
  const controlled = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return false;
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await new Promise((resolve) => {
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true });
      });
    }
    return Boolean(navigator.serviceWorker.controller);
  });
  expect(controlled).toBe(true);
}

test('D1 regression: /home and /admin never render an offline fallback page while online (including after SW activation)', async ({
  page,
}) => {
  await page.goto('/home');
  await expect(page.getByRole('heading', { name: /Register for/i })).toBeVisible();
  await waitForServiceWorkerControl(page);

  await page.reload();
  await expect(page.getByRole('heading', { name: /Register for/i })).toBeVisible();
  await expect(page.locator('body')).not.toContainText(/you are offline/i);

  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: /Goonj — Admin Panel/i })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: /Goonj — Admin Panel/i })).toBeVisible();
});

test('Student flow: landing -> register -> styled QR decodes with qr-scanner -> offline reload still renders pass', async ({
  page,
  context,
}) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/landing$/);
  await waitForServiceWorkerControl(page);

  await page.getByRole('button', { name: /Grab your pass/i }).click();
  await expect(page).toHaveURL(/\/home/);

  await page.getByLabel('Full Name').fill('Test Student One');
  await page.getByLabel('Branch').selectOption({ label: 'Computer Science' });
  await page.getByLabel('Roll Number').fill('123456');
  await page.getByRole('button', { name: /Generate your pass/i }).click();

  await expect(page).toHaveURL(/\/pass$/);
  await expect(page.getByText('Test Student One')).toBeVisible();
  await expect(page.getByText('✓ Confirmed')).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByText('Generating QR…')).toHaveCount(0);

  // Decode rendered styled QR (rounded finder eyes + centered logo) using in-app qr-scanner library
  const scannerChunkUrl = findQrScannerChunkPath();
  const decoded = await page.evaluate(async (chunkUrl) => {
    const mod = await import(chunkUrl);
    const QrScanner = mod.default;
    QrScanner.WORKER_PATH = '/qr-scanner-worker.min.js';
    const canvas = document.querySelector('canvas');
    const res = await QrScanner.scanImage(canvas, { returnDetailedScanResult: true });
    const saved = JSON.parse(localStorage.getItem('goonj_pass'));
    return { scanned: res.data, expected: `GOONJ:${saved.token}` };
  }, scannerChunkUrl);

  expect(decoded.scanned).toBe(decoded.expected);

  // Switch browser offline and navigate/reload /pass — Service Worker precached shell + localStorage must render offline
  await context.setOffline(true);
  await page.goto('/pass');
  await expect(page.getByText('Test Student One')).toBeVisible();
  await expect(page.getByText('Roll: 123456')).toBeVisible();
  await expect(page.locator('canvas')).toBeVisible();
  await expect(page.getByText('Generating QR…')).toHaveCount(0);
  await context.setOffline(false);
});

test('Admin flow: Super Admin login -> Dashboard, Branches, Guide, and Gate Scanner manual approve + repeat ALREADY ENTERED', async ({
  page,
}) => {
  await page.goto('/admin');

  // Ensure roll 234567 is registered independent of previous test execution order
  await page.evaluate(async () => {
    await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: 1,
        name: 'Test Student Two',
        branch: 'Information Technology',
        roll_no: '234567',
      }),
    });
  });

  await page.getByLabel('Admin ID').fill('SUPER01');
  await page.getByLabel('Password').fill('SuperAdmin#2026Password');
  await page.getByRole('button', { name: /^Log in$/i }).click();

  await expect(page.getByText(/Logged in as ★ Super Admin/i)).toBeVisible();
  await expect(page.getByText('Passes issued')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Setup checklist' })).toBeVisible();

  // Navigate to Branches manager and add a branch
  await page.getByRole('button', { name: /Branches/i }).click();
  await expect(page.getByRole('heading', { name: 'Branches' })).toBeVisible();
  await page.getByLabel('New branch name').fill('Data Science');
  await page.getByRole('button', { name: /^Add branch$/i }).click();
  await expect(page.getByRole('cell', { name: 'Data Science', exact: true })).toBeVisible();

  // Navigate to Guide and verify all 3 required sections exist
  await page.getByRole('button', { name: /Guide/i }).click();
  await expect(page.getByText(/A\) Change in CODE/i)).toBeVisible();
  await expect(page.getByText(/B\) Change in ADMIN PANEL/i)).toBeVisible();
  await expect(page.getByText(/C\) Operations/i)).toBeVisible();

  // Navigate to Approve (Scanner) -> manual lookup roll 234567 -> approve -> repeat lookup shows ALREADY ENTERED with admin name
  await page.getByRole('button', { name: /Approve/i }).click();
  const manualToggle = page.getByRole('button', { name: /Search by roll no/i });
  if (await manualToggle.isVisible()) {
    await manualToggle.click();
  }
  await page.getByLabel('Roll number for manual lookup').fill('234567');
  await page.getByRole('button', { name: /^Look up$/i }).click();

  await expect(page.getByText('Test Student Two')).toBeVisible();
  await page.getByRole('button', { name: /APPROVE ENTRY/i }).click();
  await expect(page.getByText('ENTRY APPROVED')).toBeVisible();

  await expect(page.getByText('ENTRY APPROVED')).toHaveCount(0, { timeout: 5000 });
  const manualToggleAgain = page.getByRole('button', { name: /Search by roll no/i });
  if (await manualToggleAgain.isVisible()) {
    await manualToggleAgain.click();
  }
  await page.getByLabel('Roll number for manual lookup').fill('234567');
  await page.getByRole('button', { name: /^Look up$/i }).click();
  await expect(page.getByText(/ALREADY ENTERED/i)).toBeVisible();
  await expect(page.getByText(/entered by Super Admin/i)).toBeVisible();
});
