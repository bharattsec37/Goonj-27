import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const devScript = path.join(repoRoot, 'scripts', 'dev.mjs');

async function waitForHttp(url, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      return res;
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  throw lastErr ?? new Error(`Timed out waiting for ${url}`);
}

describe('Cross-platform dev launcher (scripts/dev.mjs — Windows CVE-2024-27980 safe)', () => {
  it(
    'starts both backend and Vite frontend via process.execPath without spawn EINVAL, prints URLs, and shuts down cleanly',
    async () => {
      const backendPort = 4412;
      const frontendPort = 5512;

      const child = spawn(process.execPath, [devScript], {
        cwd: repoRoot,
        env: {
          ...process.env,
          NO_PROXY: '127.0.0.1,localhost',
          no_proxy: '127.0.0.1,localhost',
          NODE_ENV: 'development',
          LOG_LEVEL: 'silent',
          PORT: String(backendPort),
          FRONTEND_PORT: String(frontendPort),
          SUPABASE_URL: 'https://example.supabase.co',
          SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_dev_launcher_smoke_test_0123456789',
          JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
          ADMIN_COOKIE_NAME: 'goonj_admin',
          CRON_SECRET: 'dev_launcher_cron_secret_012345',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let output = '';
      child.stdout.on('data', (chunk) => {
        output += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        output += chunk.toString('utf8');
      });

      try {
        const [apiRes, webRes] = await Promise.all([
          waitForHttp(`http://127.0.0.1:${backendPort}/api/unknown-probe`),
          waitForHttp(`http://127.0.0.1:${frontendPort}/`),
        ]);

        expect(output).toContain(`Backend: http://localhost:${backendPort}`);
        expect(output).toContain(`Frontend: http://localhost:${frontendPort}`);
        expect(apiRes.status).toBe(404);
        const apiJson = await apiRes.json();
        expect(apiJson.code).toBe('NOT_FOUND');

        expect(webRes.status).toBe(200);
        const html = await webRes.text();
        expect(html).toContain('<div id="root"></div>');
      } finally {
        child.kill('SIGTERM');
      }

      const exitCode = await new Promise((resolve) => {
        if (child.exitCode !== null) resolve(child.exitCode);
        else child.on('close', (code) => resolve(code));
      });
      expect(exitCode === 0 || exitCode === null).toBe(true);
    },
    20_000,
  );

  it(
    'exits non-zero and stops Vite automatically when the backend crashes on missing env vars',
    async () => {
      // Run in a temp cwd or override env with invalid values so backend exits 1 immediately
      const child = spawn(process.execPath, [devScript], {
        cwd: repoRoot,
        env: {
          ...process.env,
          PORT: '4413',
          FRONTEND_PORT: '5513',
          SUPABASE_URL: 'not-a-valid-url',
          SUPABASE_SERVICE_ROLE_KEY: 'short',
          JWT_SECRET: 'short',
          CRON_SECRET: 'short',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stderr = '';
      child.stderr.on('data', (chunk) => {
        stderr += chunk.toString('utf8');
      });

      const exitCode = await new Promise((resolve) => {
        child.on('close', (code) => resolve(code));
      });

      expect(exitCode).not.toBe(0);
      expect(stderr).toContain('Invalid environment');
    },
    15_000,
  );
});
