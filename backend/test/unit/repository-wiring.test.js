/**
 * backend/test/unit/repository-wiring.test.js
 *
 * PERMANENT GUARDRAIL (Step 0.3):
 * Imports the REAL `createDb` + `createRepositories` (NO fake repositories!) and `createServices`:
 *   1. Proves every `repositories.<repo>.<method>` (and destructured `<repo>.<method>`) referenced
 *      anywhere in `backend/src/services/*.js` exists as a function on REAL `createRepositories()`.
 *   2. Proves every `services.<svc>.<method>` (and destructured `<svc>.<method>`) referenced
 *      anywhere in `backend/src/routes/*.js` exists on REAL `createServices()`.
 *   3. Proves 1-to-1 method parity between `fakeRepositories` and REAL `createRepositories()`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';
import { describe, expect, it } from 'vitest';
import { goonjWiringPlugin } from '../../../eslint.config.js';
import { loadEnv } from '../../src/config/env.js';
import { createDb, createRepositories } from '../../src/repositories/index.js';
import { createServices } from '../../src/services/index.js';
import { createFakeRepositoriesForContractTestsOnly } from '../fakes/fakeRepositories.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const servicesDir = path.resolve(__dirname, '..', '..', 'src', 'services');
const routesDir = path.resolve(__dirname, '..', '..', 'src', 'routes');

const TEST_ENV = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  LOG_LEVEL: 'silent',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'fake_srv_key_wiring_check_only_0123456789',
  JWT_SECRET: '0123456789abcdef0123456789abcdef0123456789abcdef',
  ADMIN_COOKIE_NAME: 'goonj_admin',
  CRON_SECRET: 'wiring_cron_secret_0123456789',
});

function collectSourceFiles(dir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(dir, f));
}

describe('Real Repository & Service Wiring Guardrail (NO fakes)', () => {
  const realDb = createDb(TEST_ENV);
  const realRepos = createRepositories(realDb, TEST_ENV);
  const realServices = createServices({ env: TEST_ENV, repositories: realRepos });
  const fakeRepos = createFakeRepositoriesForContractTestsOnly();

  const repoObjectNames = Object.keys(realRepos).filter(
    (k) => realRepos[k] && typeof realRepos[k] === 'object' && !Array.isArray(realRepos[k]),
  );
  const serviceObjectNames = Object.keys(realServices).filter(
    (k) => realServices[k] && typeof realServices[k] === 'object',
  );

  it('constructs real services over real repositories without missing dependencies', () => {
    expect(realServices).toBeTruthy();
    for (const [svcName, svc] of Object.entries(realServices)) {
      expect(svc, `service ${svcName}`).toBeTruthy();
      const fnEntries = Object.entries(svc).filter(([, v]) => typeof v === 'function');
      expect(fnEntries.length, `service ${svcName} has callable methods`).toBeGreaterThan(0);
    }
  });

  it('exports every repository method referenced anywhere in backend/src/services/*.js', () => {
    const files = collectSourceFiles(servicesDir);
    const referencedCalls = [];

    for (const filePath of files) {
      const code = fs.readFileSync(filePath, 'utf8');
      const relFile = path.relative(path.resolve(__dirname, '..', '..'), filePath);

      const reposTopRegex = /\b(?:repositories|repos)\.([A-Za-z0-9_]+)\s*\(/g;
      let m;
      while ((m = reposTopRegex.exec(code)) !== null) {
        referencedCalls.push({
          file: relFile,
          target: `repositories.${m[1]}`,
          repo: null,
          method: m[1],
        });
      }

      const reposNestedRegex = /\b(?:repositories|repos)\.([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\s*\(/g;
      while ((m = reposNestedRegex.exec(code)) !== null) {
        referencedCalls.push({
          file: relFile,
          target: `repositories.${m[1]}.${m[2]}`,
          repo: m[1],
          method: m[2],
        });
      }

      for (const repoName of repoObjectNames) {
        const memberRegex = new RegExp(`\\b${repoName}\\.([A-Za-z0-9_]+)\\s*\\(`, 'g');
        while ((m = memberRegex.exec(code)) !== null) {
          referencedCalls.push({
            file: relFile,
            target: `${repoName}.${m[1]}`,
            repo: repoName,
            method: m[1],
          });
        }
      }
    }

    expect(referencedCalls.length).toBeGreaterThan(40);

    const missing = [];
    for (const ref of referencedCalls) {
      if (ref.repo === null) {
        if (typeof realRepos[ref.method] !== 'function') {
          missing.push(`${ref.target} (referenced in ${ref.file})`);
        }
      } else {
        const repoObj = realRepos[ref.repo];
        if (!repoObj || typeof repoObj[ref.method] !== 'function') {
          missing.push(`${ref.target} (referenced in ${ref.file})`);
        }
      }
    }

    expect(missing, `Missing methods on REAL createRepositories():\n${missing.join('\n')}`).toEqual(
      [],
    );
  });

  it('exports every service method referenced anywhere in backend/src/routes/*.js', () => {
    const files = collectSourceFiles(routesDir);
    const referencedCalls = [];

    for (const filePath of files) {
      const code = fs.readFileSync(filePath, 'utf8');
      const relFile = path.relative(path.resolve(__dirname, '..', '..'), filePath);

      const svcNestedRegex = /\bservices\.([A-Za-z0-9_]+)\.([A-Za-z0-9_]+)\s*\(/g;
      let m;
      while ((m = svcNestedRegex.exec(code)) !== null) {
        referencedCalls.push({
          file: relFile,
          target: `services.${m[1]}.${m[2]}`,
          svc: m[1],
          method: m[2],
        });
      }

      for (const svcName of serviceObjectNames) {
        const memberRegex = new RegExp(`\\b${svcName}\\.([A-Za-z0-9_]+)\\s*\\(`, 'g');
        while ((m = memberRegex.exec(code)) !== null) {
          referencedCalls.push({
            file: relFile,
            target: `${svcName}.${m[1]}`,
            svc: svcName,
            method: m[1],
          });
        }
      }
    }

    expect(referencedCalls.length).toBeGreaterThan(25);

    const missing = [];
    for (const ref of referencedCalls) {
      const svcObj = realServices[ref.svc];
      if (!svcObj || typeof svcObj[ref.method] !== 'function') {
        missing.push(`${ref.target} (referenced in ${ref.file})`);
      }
    }

    expect(missing, `Missing methods on REAL createServices():\n${missing.join('\n')}`).toEqual([]);
  });

  it('maintains 1-to-1 method parity between fakeRepositories and real createRepositories()', () => {
    const fakeOnly = [];
    const realOnly = [];

    for (const key of Object.keys(fakeRepos)) {
      if (key.startsWith('__')) continue;
      if (typeof fakeRepos[key] === 'function') {
        if (typeof realRepos[key] !== 'function') {
          fakeOnly.push(`repositories.${key}`);
        }
        continue;
      }
      if (fakeRepos[key] && typeof fakeRepos[key] === 'object') {
        const realSub = realRepos[key];
        if (!realSub || typeof realSub !== 'object') {
          fakeOnly.push(`repositories.${key}`);
          continue;
        }
        for (const fn of Object.keys(fakeRepos[key])) {
          if (['putTestBlob', 'seedDeprecatedLink'].includes(fn)) continue;
          if (typeof fakeRepos[key][fn] === 'function' && typeof realSub[fn] !== 'function') {
            fakeOnly.push(`${key}.${fn}`);
          }
        }
      }
    }

    for (const repoName of repoObjectNames) {
      const realSub = realRepos[repoName];
      const fakeSub = fakeRepos[repoName];
      if (!fakeSub) {
        realOnly.push(`repositories.${repoName}`);
        continue;
      }
      for (const fn of Object.keys(realSub)) {
        if (typeof realSub[fn] === 'function' && typeof fakeSub[fn] !== 'function') {
          realOnly.push(`${repoName}.${fn}`);
        }
      }
    }

    expect(
      fakeOnly,
      `Methods present on fakeRepositories but MISSING on real createRepositories(): ${fakeOnly.join(', ')}`,
    ).toEqual([]);
    expect(
      realOnly,
      `Methods present on real createRepositories() but MISSING on fakeRepositories: ${realOnly.join(', ')}`,
    ).toEqual([]);
  });

  it('enforces valid repository method calls via the ESLint goonj-wiring/no-unknown-repository-method rule', () => {
    const linter = new Linter({ configType: 'flat' });
    const flatCfg = [
      {
        files: ['**/*.js'],
        languageOptions: { ecmaVersion: 2024, sourceType: 'module' },
        plugins: { 'goonj-wiring': goonjWiringPlugin },
        rules: { 'goonj-wiring/no-unknown-repository-method': 'error' },
      },
    ];

    const badCode = `
      export function createBrokenService({ repositories }) {
        const { rollMaster } = repositories;
        return {
          async stats() {
            await rollMaster.nonExistentStatsFn();
            await repositories.nonExistentTopFn();
          },
        };
      }
    `;
    const errors = linter.verify(badCode, flatCfg, { filename: 'brokenService.js' });
    expect(errors).toHaveLength(2);
    expect(errors[0].message).toContain('rollMaster.nonExistentStatsFn');
    expect(errors[1].message).toContain('repositories.nonExistentTopFn');

    const goodCode = `
      export function createGoodService({ repositories }) {
        const { rollMaster } = repositories;
        return {
          async stats(eventId) {
            await rollMaster.getBranchStats(eventId);
            await repositories.getSchemaStatus();
          },
        };
      }
    `;
    expect(linter.verify(goodCode, flatCfg, { filename: 'goodService.js' })).toEqual([]);
  });
});
