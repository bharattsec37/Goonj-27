import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { expect, test } from '@playwright/test';
import { createApp } from '../backend/src/app.js';
import { loadEnv } from '../backend/src/config/env.js';
import { createFakeRepositoriesForContractTestsOnly } from '../backend/test/fakes/fakeRepositories.js';
import { buildSyntheticXlsxBuffer } from './helpers/buildSyntheticXlsx.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '..', 'frontend', 'dist');
const PORT = 4182;

const COMMON_PW = 'CommonGate#2026Password';
const SUPER_PW = 'SuperAdmin#2026Password';

let server;
let repos;

test.beforeAll(async () => {
  const env = loadEnv({
    NODE_ENV: 'test',
    PORT: String(PORT),
    LOG_LEVEL: 'silent',
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_e2e_features_only_0123456789',
    JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
    ADMIN_COOKIE_NAME: 'goonj_admin',
    CRON_SECRET: 'e2e_cron_secret_0123456789',
  });

  repos = createFakeRepositoriesForContractTestsOnly({
    commonAdminPassword: COMMON_PW,
    superAdminPassword: SUPER_PW,
    passLimit: 500,
    registrationOpen: true,
  });
  repos.gallery.seedDeprecatedLink({
    title: 'Legacy Fest Album',
    url: 'https://drive.google.com/drive/folders/legacy-album',
    sort: 1,
  });

  const apiApp = createApp({ env, repositories: repos });
  const hostApp = express();

  // Test-only signed storage upload/download endpoint on hostApp (keeps backend/src 100% pure)
  hostApp.put(
    '/api/test-storage/frames/{*objectPath}',
    express.raw({ type: '*/*', limit: '2mb' }),
    (req, res) => {
      const p = Array.isArray(req.params.objectPath)
        ? req.params.objectPath.join('/')
        : req.params.objectPath;
      repos.photoFrames.putTestBlob(p, req.body, req.headers['content-type'] || 'image/webp');
      res.status(200).end();
    },
  );
  hostApp.get('/api/test-storage/frames/{*objectPath}', async (req, res) => {
    const p = Array.isArray(req.params.objectPath)
      ? req.params.objectPath.join('/')
      : req.params.objectPath;
    const obj = await repos.photoFrames.downloadObject(p);
    if (!obj) return res.status(404).end();
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Access-Control-Allow-Origin', '*');
    return res.status(200).send(obj.buffer);
  });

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

test('F1 + F2 E2E: Synthetic .xlsx branch upload -> column mapper -> scientific-notation flagged -> chart & table show exact counts', async ({
  page,
}) => {
  const xlsxBuffer = buildSyntheticXlsxBuffer([
    ['Roll Number', 'Student Full Name', 'Academic Year', 'Division', 'Advisor'],
    ['CS8801', 'आरव देशमुख', 'TE', 'A', 'Dr. Joshi'],
    ['CS8802', 'Synthetic Student Beta', 'BE', 'B', 'Dr. Kulkarni'],
    [{ rawNumericXml: '1.23E+11' }, 'Scientific Notation Row', 'FE', 'A', 'Dr. Rao'],
  ]);

  await page.goto(`http://localhost:${PORT}/admin`);
  await page.getByLabel('Admin ID').fill('ADMIN01');
  await page.getByLabel('Password').fill(COMMON_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();

  await page.getByRole('button', { name: /Branches/i }).first().click();
  const csCard = page.getByLabel('Computer Science data card');
  await expect(csCard).toBeVisible();
  await csCard.getByRole('button', { name: /Upload/i }).click();

  await page.locator('#branch-file-input').setInputFiles({
    name: 'synthetic-cs.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsxBuffer,
  });

  // Column mapping step auto-detects Roll Number, Student Full Name, Academic Year, Division
  await page.getByRole('button', { name: /Preview rows/i }).click();
  await expect(page.getByText('✓ 2 valid')).toBeVisible();
  await expect(page.getByText('✗ 1 invalid')).toBeVisible();
  await expect(page.getByText(/Scientific notation detected/i)).toBeVisible();

  await page.getByRole('button', { name: /Confirm & Import 2 rows/i }).click();
  await expect(page.getByText(/2 added/i)).toBeVisible();
  await page.getByRole('button', { name: /^Done$/i }).click();

  // Register CS8801 and mark attended so the chart has exact non-zero Registered & Attended counts
  await page.evaluate(async () => {
    const r = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: 1,
        name: 'आरव देशमुख',
        branch: 'Computer Science',
        roll_no: 'CS8801',
      }),
    });
    const d = await r.json();
    await fetch('/api/admin/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ action: 'attend', token: d.pass_token }),
    });
  });

  // Navigate to Students data -> verify SVG chart & "Show as table" toggle show exact counts
  await page.getByRole('button', { name: /Students data/i }).first().click();
  const chartSection = page.getByLabel('Branch registration and attendance chart');
  await expect(chartSection).toBeVisible();
  await expect(chartSection.getByText(/Total: 1 registered · 1 attended \(100%\)/i)).toBeVisible();

  await chartSection.getByRole('button', { name: /Show as table/i }).click();
  const statsTable = page.getByLabel('Branch registration and attendance table');
  await expect(statsTable).toBeVisible();
  const csRow = statsTable.locator('tr', { hasText: 'Computer Science' });
  await expect(csRow).toContainText('4'); // 2 initial fake rolls + 2 imported = 4 in master
  await expect(csRow).toContainText('100%');
});

test('F4 E2E: Regular admin gets 403 on frames; Super Admin adds/replaces/removes frame; Student Photo Booth with Chromium fake camera exports exact 1080x1350 JPEG', async ({
  page,
}) => {
  // 1. Regular admin gets 403 on /api/admin/frames
  await page.goto(`http://localhost:${PORT}/admin`);
  await page.getByLabel('Admin ID').fill('ADMIN01');
  await page.getByLabel('Password').fill(COMMON_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();
  await expect(page.getByText(/Logged in as Gate Member One/i)).toBeVisible();

  const regForbiddenStatus = await page.evaluate(async () => {
    const r = await fetch('/api/admin/frames', { credentials: 'same-origin' });
    return r.status;
  });
  expect(regForbiddenStatus).toBe(403);
  await page.getByRole('button', { name: 'Log out' }).click();

  // 2. Super Admin logs in and creates, replaces, and removes Photo Frames
  await page.getByLabel('Admin ID').fill('SUPER01');
  await page.getByLabel('Password').fill(SUPER_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();
  await page.getByRole('button', { name: /Photo frames/i }).first().click();

  // Generate two valid 1080x1350 transparent PNG buffers inside browser canvas
  const { pngV1, pngV2 } = await page.evaluate(async () => {
    async function makeFramePng(borderColor) {
      const c = document.createElement('canvas');
      c.width = 1080;
      c.height = 1350;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 1080, 1350); // transparent center
      ctx.fillStyle = borderColor;
      ctx.fillRect(0, 0, 1080, 90);
      ctx.fillRect(0, 1260, 1080, 90);
      ctx.fillRect(0, 0, 70, 1350);
      ctx.fillRect(1010, 0, 70, 1350);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      const ab = await blob.arrayBuffer();
      return Array.from(new Uint8Array(ab));
    }
    return {
      pngV1: await makeFramePng('#1b2a4a'),
      pngV2: await makeFramePng('#0f766e'),
    };
  });

  // Upload primary frame (v1)
  await page.getByLabel('Frame display name').fill('Main Stage Frame');
  await page.locator('#frame-file-input').setInputFiles({
    name: 'frame-v1.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngV1),
  });
  await page.getByRole('button', { name: /Upload frame/i }).click();
  const mainFrameCard = page.getByLabel('Frame Main Stage Frame');
  await expect(mainFrameCard).toBeVisible();
  await expect(mainFrameCard).toContainText('v1');

  // Replace primary frame -> bumps to v2
  await mainFrameCard.getByLabel('Replace file for Main Stage Frame').setInputFiles({
    name: 'frame-v2.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngV2),
  });
  await expect(mainFrameCard).toContainText('v2');

  // Add a temporary second frame and remove it with typed confirmation
  await page.getByLabel('Frame display name').fill('Temporary Frame');
  await page.locator('#frame-file-input').setInputFiles({
    name: 'temp-frame.png',
    mimeType: 'image/png',
    buffer: Buffer.from(pngV1),
  });
  await page.getByRole('button', { name: /Upload frame/i }).click();
  await expect(page.getByLabel('Frame Temporary Frame')).toBeVisible();

  page.once('dialog', (dialog) => dialog.accept('DELETE FRAME'));
  await page.getByRole('button', { name: 'Remove Temporary Frame' }).click();
  await expect(page.getByLabel('Frame Temporary Frame')).toHaveCount(0);

  // 3. Student registers, opens /booth from /pass, captures from Chromium fake camera, applies Main Stage Frame (v2), and downloads a 1080x1350 JPEG
  await page.goto(`http://localhost:${PORT}/home`);
  await page.getByLabel('Full Name').fill('Test Student Three');
  await page.getByLabel('Branch').selectOption({ label: 'Mechanical' });
  await page.getByLabel('Roll Number').fill('345678');
  await page.getByRole('button', { name: /Generate your pass/i }).click();
  await expect(page).toHaveURL(/\/pass$/);

  await page.getByRole('link', { name: /Open Photo Booth/i }).click();
  await expect(page).toHaveURL(/\/booth$/);

  await page.getByRole('button', { name: /Open Camera/i }).click();
  const video = page.getByLabel('Photo Booth camera preview');
  await expect(video).toBeVisible();

  // Wait until Chromium's fake camera reports non-zero videoWidth
  await expect
    .poll(async () => video.evaluate((v) => v.videoWidth), { timeout: 5000 })
    .toBeGreaterThan(0);

  await page.getByRole('button', { name: /Capture/i }).click();
  await expect(page.getByLabel('Photo Booth 1080x1350 preview canvas')).toBeVisible();

  // Select the Super Admin's frame
  const frameRadio = page.getByRole('radio', { name: /Main Stage Frame/i });
  await expect(frameRadio).toBeVisible();
  await frameRadio.click();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Save photo/i }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('goonj-photo.jpg');

  const dlPath = await download.path();
  const jpegBytes = fs.readFileSync(dlPath);
  expect(jpegBytes[0]).toBe(0xff);
  expect(jpegBytes[1]).toBe(0xd8); // valid JPEG SOI marker

  const dims = await page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = `data:image/jpeg;base64,${b64}`;
    });
    return { width: img.naturalWidth, height: img.naturalHeight };
  }, jpegBytes.toString('base64'));

  expect(dims).toEqual({ width: 1080, height: 1350 });
});

test('F5 + F6 E2E: Gallery Coming Soon vs configured Drive links; Homepage edit live preview, publish, Home-tab announcement, and offline /landing reload', async ({
  page,
  context,
}) => {
  // 1. Before configuring Drive links: Gallery shows two disabled Coming Soon cards with NO href
  await page.goto(`http://localhost:${PORT}/home`);
  await page.evaluate(() => localStorage.removeItem('goonj_pass'));
  await page.goto(`http://localhost:${PORT}/home`);
  await page.getByRole('tab', { name: /Gallery/i }).click();

  const driveSection = page.getByLabel('Event Photo Drive');
  await expect(driveSection).toBeVisible();
  await expect(driveSection.locator('a')).toHaveCount(0);
  await expect(driveSection.getByText('Coming Soon')).toHaveCount(4); // sublabel + badge × 2 bars

  // 2. Admin configures Photo Drive links and publishes Homepage content
  await page.goto(`http://localhost:${PORT}/admin`);
  await page.getByLabel('Admin ID').fill('ADMIN01');
  await page.getByLabel('Password').fill(COMMON_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();

  await page.getByRole('button', { name: /Photo Drive/i }).first().click();
  await expect(page.getByText('Legacy Fest Album')).toBeVisible(); // deprecated link preserved!
  await page
    .getByLabel(/Upload your event photos/i)
    .fill('https://drive.google.com/drive/folders/student-uploads');
  await page
    .getByLabel(/Official event photos/i)
    .fill('https://drive.google.com/drive/folders/official-downloads');
  await page.getByRole('button', { name: /Save Photo Drive links/i }).click();
  await expect(page.getByText('Event Photo Drive links updated.')).toBeVisible();

  // Edit Homepage content + Live Preview + Save & Publish
  await page.getByRole('button', { name: /Homepage/i }).first().click();
  await page.getByLabel('Hero Title').fill('Cultural Odyssey Fest');
  await page.getByLabel('Venue Name').fill('Central Amphitheatre');
  await page.getByRole('button', { name: /\+ Add announcement/i }).click();
  await page.getByLabel('Announcement 1 text').fill('Entry gates open at 4:00 PM sharp');
  await page.getByRole('button', { name: /\+ Add schedule item/i }).click();
  await page.getByLabel('Schedule item 1 time').fill('04:30 PM');
  await page.getByLabel('Schedule item 1 title').fill('Opening Symphony');

  await page.getByRole('button', { name: /Live preview/i }).click();
  const previewCard = page.getByLabel('Homepage live preview');
  await expect(previewCard.getByRole('heading', { name: 'Cultural Odyssey Fest' })).toBeVisible();
  await page.getByRole('button', { name: /Save & Publish/i }).first().click();
  await expect(page.getByText(/Published Homepage v1/i)).toBeVisible();

  // Expire the 30s HTTP cache window via CDP (keeps Service Worker & CacheStorage intact)
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');

  // 3. After cache window: Student reloads /home -> active announcement & configured Drive links appear
  await page.goto(`http://localhost:${PORT}/home`);
  await expect(page.getByText('Entry gates open at 4:00 PM sharp')).toBeVisible(); // active announcement on Home tab!
  await page.getByRole('tab', { name: /Gallery/i }).click();
  const uploadLink = page.getByRole('link', { name: /Upload your event photos/i });
  const officialLink = page.getByRole('link', { name: /Official event photos/i });
  await expect(uploadLink).toHaveAttribute(
    'href',
    'https://drive.google.com/drive/folders/student-uploads',
  );
  await expect(uploadLink).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(officialLink).toHaveAttribute(
    'href',
    'https://drive.google.com/drive/folders/official-downloads',
  );

  // 4. Student visits /landing online -> SW caches /api/public/site -> switch offline -> /landing still renders published content!
  await page.goto(`http://localhost:${PORT}/landing`);
  await waitForServiceWorkerControl(page);
  await page.reload(); // ensures request goes through active SW controller into runtime cache
  await expect(page.getByRole('heading', { name: 'Cultural Odyssey Fest' })).toBeVisible();
  await expect(page.getByText('Opening Symphony')).toBeVisible();
  await expect(page.getByText('Central Amphitheatre')).toBeVisible();

  await context.setOffline(true);
  await page.goto(`http://localhost:${PORT}/landing`);
  await expect(page.getByRole('heading', { name: 'Cultural Odyssey Fest' })).toBeVisible();
  await expect(page.getByText('Entry gates open at 4:00 PM sharp')).toBeVisible();
  await expect(page.getByText('Opening Symphony')).toBeVisible();
  await context.setOffline(false);
});
