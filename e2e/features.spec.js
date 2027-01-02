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

test('F1 + F2 + Bugs 2/3/4 E2E: 65-row .xlsx upload (21E045 accepted, 1.23E+11 rejected), immediate card/chart refresh, independent chart vs table error handling with Code+Ref, Roll Master unified .xlsx upload, and 1,200-row 3-batch retry + session replace', async ({
  page,
}) => {
  // Build a 65-row valid synthetic XLSX + 1 Excel scientific-notation row (66 rows total)
  const rows65 = [
    ['Roll Number', 'Student Full Name', 'Academic Year', 'Division', 'Advisor'],
    ['21E045', 'आरव देशमुख', 'BE', 'A', 'Dr. Joshi'],
    ...Array.from({ length: 64 }, (_, idx) => [
      `CS88${String(idx + 1).padStart(2, '0')}`,
      `Synthetic Student ${idx + 1}`,
      'TE',
      'B',
      'Dr. Kulkarni',
    ]),
    [{ rawNumericXml: '1.23E+11' }, 'Scientific Notation Row', 'FE', 'A', 'Dr. Rao'],
  ];
  const xlsxBuffer65 = buildSyntheticXlsxBuffer(rows65);

  // 1. Regular admin logs in -> verifies "Move conflicting rolls" is NOT visible to regular admins
  await page.goto(`http://localhost:${PORT}/admin`);
  await page.getByLabel('Admin ID').fill('ADMIN01');
  await page.getByLabel('Password').fill(COMMON_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();

  await page.getByRole('button', { name: /Branches/i }).first().click();
  const csCard = page.getByLabel('Computer Science data card');
  await expect(csCard).toBeVisible();
  await csCard.getByRole('button', { name: /Upload/i }).click();

  await page.locator('#branch-file-input').setInputFiles({
    name: 'synthetic-cs-65.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: xlsxBuffer65,
  });

  await page.getByRole('button', { name: /Preview rows/i }).click();
  await expect(page.getByText('✓ 65 valid')).toBeVisible();
  await expect(page.getByText('✗ 1 invalid')).toBeVisible();
  await expect(page.getByText(/Scientific notation detected/i)).toBeVisible();
  await expect(page.getByText(/Move conflicting rolls from other branches/i)).toHaveCount(0);

  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: /Confirm & Import 65 rows/i }).click();
  await expect(dialog.getByText(/65 added/i)).toBeVisible();
  await dialog.getByRole('button', { name: /^Done$/i }).click();

  // Branch card count updates immediately (2 initial fake CS rolls + 65 imported = 67)
  await expect(csCard).toContainText('67');

  // Register 21E045 and mark attended
  await page.evaluate(async () => {
    const r = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_id: 1,
        name: 'आरव देशमुख',
        branch: 'Computer Science',
        roll_no: '21E045',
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

  // 2. Bug 2 + Step 0.5: Simulate a 500 failure on /api/admin/stats/branches ONLY ->
  //    ErrorBanner shows Code + Ref on the chart, while the Students Data table STILL loads independently!
  let failChartOnce = true;
  await page.route('**/api/admin/stats/branches*', async (route) => {
    if (failChartOnce) {
      failChartOnce = false;
      await route.fulfill({
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-Id': 'req-bug2-diag-999',
        },
        body: JSON.stringify({
          ok: false,
          code: 'SERVER_ERROR',
          message: 'Simulated chart backend error.',
          requestId: 'req-bug2-diag-999',
        }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByRole('button', { name: /Students data/i }).first().click();
  await expect(page.getByText('Simulated chart backend error.')).toBeVisible();
  await expect(page.getByTestId('error-meta')).toContainText(
    'Code: SERVER_ERROR · Ref: req-bug2-diag-999',
  );
  // Meanwhile, the Registered students table underneath loaded independently!
  await expect(page.getByRole('cell', { name: '21E045' })).toBeVisible();

  // Click Retry on the chart -> chart recovers and shows exact counts
  await page.getByRole('button', { name: 'Retry' }).click();
  const chartSection = page.getByLabel('Branch registration and attendance chart');
  await expect(chartSection).toBeVisible();
  await expect(chartSection.getByText(/Total: 1 registered · 1 attended \(100%\)/i)).toBeVisible();

  await chartSection.getByRole('button', { name: /Show as table/i }).click();
  const statsTable = page.getByLabel('Branch registration and attendance table');
  await expect(statsTable.locator('tr', { hasText: 'Computer Science' })).toContainText('67');

  // 3. Bug 3: QR Data > Roll Master unified .xlsx file chooser + branch selector + branch column/filter
  await page.getByRole('button', { name: /QR data/i }).first().click();
  await page.getByRole('button', { name: /Roll master/i }).click();
  await page.locator('#rm-bulk-branch').selectOption({ label: 'Mechanical' });

  const rmXlsx = buildSyntheticXlsxBuffer([
    ['Roll No', 'Name', 'Year'],
    ['ME21E77', 'Mechanical Upload Student', 'SE'],
  ]);
  await page.locator('#rm-bulk-file').setInputFiles({
    name: 'mech-rolls.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: rmXlsx,
  });

  // Immediately opens the shared BranchUploadModal at the column-mapping step
  await dialog.getByRole('button', { name: /Preview rows/i }).click();
  await expect(dialog.getByText('✓ 1 valid')).toBeVisible();
  await dialog.getByRole('button', { name: /Confirm & Import 1 rows/i }).click();
  await expect(dialog.getByText(/1 added/i)).toBeVisible();
  await dialog.getByRole('button', { name: /^Done$/i }).click();

  await page.getByLabel('Filter roll master by branch').selectOption({ label: 'Mechanical' });
  await expect(page.getByRole('cell', { name: 'ME21E77' })).toBeVisible();

  // 4. Bug 4 Super Admin: unchecked-by-default Move Conflicts + 1,200-row 3-batch session replace with Batch 2 retry
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByLabel('Admin ID').fill('SUPER01');
  await page.getByLabel('Password').fill(SUPER_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();

  await page.getByRole('button', { name: /Branches/i }).first().click();
  await page
    .getByLabel('Computer Science data card')
    .getByRole('button', { name: /Upload/i })
    .click();
  await page.locator('#branch-import-mode').selectOption('replace');

  const csv1200 = [
    'roll_no,name,year,section',
    ...Array.from(
      { length: 1200 },
      (_, i) => `CSR${String(i + 1).padStart(4, '0')},Batch Student ${i + 1},SE,A`,
    ),
  ].join('\r\n');

  await page.locator('#branch-file-input').setInputFiles({
    name: 'cs-1200.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csv1200, 'utf8'),
  });

  await page.getByRole('button', { name: /Preview rows/i }).click();
  const moveCheckbox = page.getByRole('checkbox', {
    name: /Move conflicting rolls from other branches/i,
  });
  await expect(moveCheckbox).toBeVisible();
  await expect(moveCheckbox).not.toBeChecked(); // UNCHECKED by default!

  // Inject a one-time failure on the 2nd batch request to prove per-batch retry resumes cleanly without duplicating batch 1
  let importCallCount = 0;
  await page.route('**/api/admin/branches/1/import', async (route) => {
    importCallCount += 1;
    if (importCallCount === 2) {
      await route.fulfill({
        status: 503,
        headers: {
          'Content-Type': 'application/json',
          'X-Request-Id': 'req-batch2-transient',
        },
        body: JSON.stringify({
          ok: false,
          code: 'TRANSIENT_FAIL',
          message: 'Simulated transient network drop on batch 2.',
          requestId: 'req-batch2-transient',
        }),
      });
      return;
    }
    await route.continue();
  });

  await dialog.getByRole('button', { name: /Confirm & Import 1200 rows \(3 batches\)/i }).click();
  await expect(dialog.getByText('Simulated transient network drop on batch 2.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Retry batch 2 of 3/i })).toBeVisible();

  await dialog.getByRole('button', { name: /Retry batch 2 of 3/i }).click();
  await expect(dialog.getByText(/1200 added/i)).toBeVisible();
  await expect(dialog.getByText(/1 kept \(registered\)/i)).toBeVisible(); // 21E045 kept!
  await dialog.getByRole('button', { name: /^Done$/i }).click();

  // 1200 replaced + 1 kept_registered (21E045) = 1201 in master! (Proves batch 1 was NOT duplicated!)
  await expect(page.getByLabel('Computer Science data card')).toContainText('1201');

  // 5. Task 4 UI proof: Replace file with an invalid row (1.23E+11) + cross-branch conflict (ME21E77 in Mechanical, Move conflicts unchecked) REFUSES finalize with clear message and deletes 0 rows
  await page.unroute('**/api/admin/branches/1/import');
  await page
    .getByLabel('Computer Science data card')
    .getByRole('button', { name: /Upload/i })
    .click();
  await page.locator('#branch-import-mode').selectOption('replace');

  const csvReplaceRefused = [
    'roll_no,name,year,section',
    'CSR9999,Safe Merged Candidate,BE,A',
    '1.23E+11,Scientific Notation Invalid,FE,A',
    'ME21E77,Belongs To Mechanical Conflict,SE,A',
  ].join('\r\n');

  await page.locator('#branch-file-input').setInputFiles({
    name: 'cs-replace-refused.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(csvReplaceRefused, 'utf8'),
  });

  await dialog.getByRole('button', { name: /Preview rows/i }).click();
  await expect(dialog.getByText(/Replace safety guard:/i)).toBeVisible();
  await dialog.getByRole('button', { name: /Confirm & Import 2 rows/i }).click();

  await expect(
    dialog.getByText(
      /Replace finalization refused — NO existing rows in Computer Science were deleted/i,
    ),
  ).toBeVisible();
  await expect(dialog.getByTestId('error-meta')).toContainText('Code: VALIDATION_ERROR');
  await expect(dialog.getByText(/0 existing rows deleted in Computer Science/i)).toBeVisible();
  await dialog.getByRole('button', { name: /^Close$/i }).click();

  // Zero old rows deleted: 1201 existing + 1 valid non-conflicting row (CSR9999) = 1202!
  await expect(page.getByLabel('Computer Science data card')).toContainText('1202');
});

test('Bug 1 (F4) E2E: Regular admin gets 403 on frames; Super Admin uploads 1080x1918 (±1% 9:16), toggles safe zone, downloads 1080x1920 template PNG; Student Photo Booth fits screen without scrolling and exports exact 1080x1920 JPEG', async ({
  page,
}) => {
  // 1. Regular admin gets 403 on /api/admin/frames
  await page.goto(`http://localhost:${PORT}/admin`);
  await page.getByLabel('Admin ID').fill('ADMIN01');
  await page.getByLabel('Password').fill(COMMON_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();

  const regForbiddenStatus = await page.evaluate(async () => {
    const r = await fetch('/api/admin/frames', { credentials: 'same-origin' });
    return r.status;
  });
  expect(regForbiddenStatus).toBe(403);
  await page.getByRole('button', { name: 'Log out' }).click();

  // 2. Super Admin logs in -> Photo frames (9:16 1080x1920)
  await page.getByLabel('Admin ID').fill('SUPER01');
  await page.getByLabel('Password').fill(SUPER_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();
  await page.getByRole('button', { name: /Photo frames/i }).first().click();

  // Test downloadable 1080x1920 template PNG
  const tplDownloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download 1080×1920 template PNG/i }).click();
  const tplDownload = await tplDownloadPromise;
  expect(tplDownload.suggestedFilename()).toBe('goonj-story-frame-template-1080x1920.png');
  const tplBytes = fs.readFileSync(await tplDownload.path());
  const tplDims = await page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = `data:image/png;base64,${b64}`;
    });
    return { width: img.naturalWidth, height: img.naturalHeight };
  }, tplBytes.toString('base64'));
  expect(tplDims).toEqual({ width: 1080, height: 1920 });

  // Generate a 1080x1918 transparent PNG (±1% of 9:16, matching user's real file!) and a 1080x1920 v2 PNG
  const { png1918, png1920 } = await page.evaluate(async () => {
    async function makeFramePng(w, h, borderColor) {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = borderColor;
      ctx.fillRect(0, 0, w, 120);
      ctx.fillRect(0, h - 120, w, 120);
      ctx.fillRect(0, 0, 70, h);
      ctx.fillRect(w - 70, 0, 70, h);
      const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
      const ab = await blob.arrayBuffer();
      return Array.from(new Uint8Array(ab));
    }
    return {
      png1918: await makeFramePng(1080, 1918, '#1b2a4a'),
      png1920: await makeFramePng(1080, 1920, '#0f766e'),
    };
  });

  // Upload 1080x1918 frame -> accepted and resized to exact 1080x1920!
  await page.getByLabel('Frame display name').fill('Main Story Frame');
  await page.locator('#frame-file-input').setInputFiles({
    name: 'story-1080x1918.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png1918),
  });

  // Toggle "Show safe zone" and verify overlay appears
  await page.getByRole('checkbox', { name: /Show safe zone/i }).check();
  await expect(page.getByTestId('safe-zone-overlay').first()).toBeVisible();

  await page.getByRole('button', { name: /Upload frame/i }).click();
  const mainFrameCard = page.getByLabel('Frame Main Story Frame');
  await expect(mainFrameCard).toBeVisible({ timeout: 15_000 });
  await expect(mainFrameCard).toContainText('v1');

  // Replace primary frame -> bumps to v2
  await mainFrameCard.getByLabel('Replace file for Main Story Frame').setInputFiles({
    name: 'story-v2.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png1920),
  });
  await expect(mainFrameCard).toContainText('v2', { timeout: 15_000 });

  // Add a temporary second frame and remove it with typed confirmation
  await page.getByLabel('Frame display name').fill('Temporary Frame');
  await page.locator('#frame-file-input').setInputFiles({
    name: 'temp-frame.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png1918),
  });
  await page.getByRole('button', { name: /Upload frame/i }).click();
  await expect(page.getByLabel('Frame Temporary Frame')).toBeVisible({ timeout: 15_000 });

  page.once('dialog', (dialog) => dialog.accept('DELETE FRAME'));
  await page.getByRole('button', { name: 'Remove Temporary Frame' }).click();
  await expect(page.getByLabel('Frame Temporary Frame')).toHaveCount(0);

  // 3. Student registers, opens /booth, captures from fake camera, verifies Save button fits viewport without scrolling, and downloads exact 1080x1920 JPEG
  await page.setViewportSize({ width: 390, height: 844 }); // phone viewport check!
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
  await expect
    .poll(async () => video.evaluate((v) => v.videoWidth), { timeout: 5000 })
    .toBeGreaterThan(0);

  await page.getByRole('button', { name: /Capture/i }).click();
  await expect(page.getByLabel('Photo Booth 1080x1920 preview canvas')).toBeVisible();

  // Verify Save photo button is within the 390x844 mobile viewport WITHOUT scrolling!
  const saveBtn = page.getByRole('button', { name: /Save photo/i });
  const saveBox = await saveBtn.boundingBox();
  expect(saveBox).toBeTruthy();
  expect(saveBox.y + saveBox.height).toBeLessThanOrEqual(844);

  const frameRadio = page.getByRole('radio', { name: /Main Story Frame/i });
  await expect(frameRadio).toBeVisible();
  await frameRadio.click();

  const downloadPromise = page.waitForEvent('download');
  await saveBtn.click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('goonj-photo.jpg');

  const dlPath = await download.path();
  const jpegBytes = fs.readFileSync(dlPath);
  expect(jpegBytes[0]).toBe(0xff);
  expect(jpegBytes[1]).toBe(0xd8);

  const dims = await page.evaluate(async (b64) => {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = `data:image/jpeg;base64,${b64}`;
    });
    return { width: img.naturalWidth, height: img.naturalHeight };
  }, jpegBytes.toString('base64'));

  expect(dims).toEqual({ width: 1080, height: 1920 });
});

test('F5 + F6 E2E: Gallery Coming Soon vs configured Drive links; Homepage edit live preview, publish, Home-tab announcement, and offline /landing reload', async ({
  page,
  context,
}) => {
  await page.goto(`http://localhost:${PORT}/home`);
  await page.evaluate(() => localStorage.removeItem('goonj_pass'));
  await page.goto(`http://localhost:${PORT}/home`);
  await page.getByRole('tab', { name: /Gallery/i }).click();

  const driveSection = page.getByLabel('Event Photo Drive');
  await expect(driveSection).toBeVisible();
  await expect(driveSection.locator('a')).toHaveCount(0);
  await expect(driveSection.getByText('Coming Soon')).toHaveCount(4);

  await page.goto(`http://localhost:${PORT}/admin`);
  await page.getByLabel('Admin ID').fill('ADMIN01');
  await page.getByLabel('Password').fill(COMMON_PW);
  await page.getByRole('button', { name: /^Log in$/i }).click();

  await page.getByRole('button', { name: /Photo Drive/i }).first().click();
  await expect(page.getByText('Legacy Fest Album')).toBeVisible();
  await page
    .getByLabel(/Upload your event photos/i)
    .fill('https://drive.google.com/drive/folders/student-uploads');
  await page
    .getByLabel(/Official event photos/i)
    .fill('https://drive.google.com/drive/folders/official-downloads');
  await page.getByRole('button', { name: /Save Photo Drive links/i }).click();
  await expect(page.getByText('Event Photo Drive links updated.')).toBeVisible();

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

  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.clearBrowserCache');

  await page.goto(`http://localhost:${PORT}/home`);
  await expect(page.getByText('Entry gates open at 4:00 PM sharp')).toBeVisible();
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

  await page.goto(`http://localhost:${PORT}/landing`);
  await waitForServiceWorkerControl(page);
  await page.reload();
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

test('Task B.2 + C.f E2E: Dashboard displays schema-behind banner when migrations are missing, and formats YYYY-MM-DD dates as "8 January 2027" across Dashboard, Audience, and Landing', async ({
  page,
}) => {
  repos.__setSchemaBehindIds(['009']);
  try {
    await page.goto(`http://localhost:${PORT}/admin`);
    await page.getByLabel('Admin ID').fill('SUPER01');
    await page.getByLabel('Password').fill(SUPER_PW);
    await page.getByRole('button', { name: /^Log in$/i }).click();

    const schemaBanner = page.getByTestId('schema-behind-banner');
    await expect(schemaBanner).toBeVisible();
    await expect(schemaBanner).toContainText('Database is behind: run migration 009');
    await expect(schemaBanner).toContainText('009_schema_status_and_import_sessions.sql');
  } finally {
    repos.__setSchemaBehindIds([]);
  }

  // Edit event date to 2027-01-08 -> verify "8 January 2027" appears on Dashboard, Audience, and Landing
  await page.reload();
  await expect(page.getByTestId('schema-behind-banner')).toHaveCount(0);
  await page.getByRole('button', { name: /Edit details/i }).click();
  await page.getByLabel('Event name').fill('Goonj 2027 Finale');
  await page.getByLabel(/Event date/i).fill('2027-01-08');
  await page.getByLabel('Venue').fill('College Main Grounds');
  await page.getByRole('button', { name: /Save changes/i }).click();

  await expect(page.getByText(/8 January 2027/).first()).toBeVisible();

  // Clear local pass & check Audience registration page and public Landing page
  await page.goto(`http://localhost:${PORT}/home`);
  await page.evaluate(() => localStorage.removeItem('goonj_pass'));
  await page.goto(`http://localhost:${PORT}/home`);
  await expect(page.getByText(/8 January 2027/)).toBeVisible();

  await page.goto(`http://localhost:${PORT}/landing`);
  await expect(page.getByText(/8 January 2027/)).toBeVisible();
});
