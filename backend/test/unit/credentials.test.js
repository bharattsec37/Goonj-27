import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CredentialsSetupError,
  formatProvisionFailure,
  provisionCredentials,
  readCredentialsFile,
  validateCredentialsConfig,
} from '../../scripts/lib/credentialsProvisioner.js';
import { isBcryptHash, verifyPassword } from '../../src/lib/passwords.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..', '..', '..');

function makeInMemoryProvisionDb({ preSeeded = false } = {}) {
  const settings = new Map([
    [
      'admin_password_hash',
      preSeeded ? '$2a$12$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVWXYZ01234' : '$REPLACE_WITH_BCRYPT_HASH',
    ],
    ['super_password_hash', '$UNCONFIGURED'],
    ['admin_pwd_version', '1'],
    ['super_pwd_version', '1'],
  ]);
  const admins = new Map([
    ['SUPER01', { id: 'SUPER01', name: 'Super Admin', is_super: true, active: true }],
  ]);
  const audit = [];

  return {
    settings,
    admins,
    audit,
    from(table) {
      if (table === 'settings') {
        return {
          select() {
            return {
              async in(_col, keys) {
                const data = keys
                  .filter((k) => settings.has(k))
                  .map((k) => ({ key: k, value: settings.get(k) }));
                return { data, error: null };
              },
            };
          },
          async upsert(rows) {
            for (const r of rows) settings.set(r.key, r.value);
            return { error: null };
          },
        };
      }
      if (table === 'admins') {
        return {
          async select() {
            return { data: [...admins.values()], error: null };
          },
          async upsert(rows) {
            for (const r of rows) admins.set(r.id, { ...r });
            return { error: null };
          },
        };
      }
      if (table === 'audit_log') {
        return {
          async insert(row) {
            audit.push(row);
            return { error: null };
          },
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };
}

const validSample = () => ({
  admins: [
    { id: 'ADMIN01', name: 'Gate Scanner One', password: 'GatePass#2026' },
    { id: 'ADMIN02', name: 'Gate Scanner Two', password: 'GatePass#2026' },
  ],
  superAdmin: {
    id: 'SUPER01',
    name: 'System Super Admin',
    password: 'SuperVault#2026',
  },
});

describe('Centralized Admin Credential Configuration (Section 7.8)', () => {
  const tempDirs = [];

  afterEach(() => {
    for (const d of tempDirs.splice(0)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('produces a clear setup error when the JSON credentials file is missing', () => {
    const missing = path.join(os.tmpdir(), `goonj-nonexistent-${Date.now()}.json`);
    expect(() => readCredentialsFile(missing)).toThrowError(CredentialsSetupError);
    try {
      readCredentialsFile(missing);
    } catch (err) {
      expect(err.code).toBe('MISSING_CREDENTIALS_FILE');
    }
  });

  it('produces a clear validation error when the JSON file is malformed', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goonj-cred-'));
    tempDirs.push(dir);
    const badFile = path.join(dir, 'bad.json');
    fs.writeFileSync(badFile, '{ "admins": [ broken json ', 'utf8');

    expect(() => readCredentialsFile(badFile)).toThrowError(CredentialsSetupError);
    try {
      readCredentialsFile(badFile);
    } catch (err) {
      expect(err.code).toBe('INVALID_JSON');
    }
  });

  it('rejects placeholder passwords including the committed example file verbatim', () => {
    const examplePath = path.join(repoRoot, 'backend', 'config', 'admin-credentials.example.json');
    expect(() => readCredentialsFile(examplePath)).toThrowError(CredentialsSetupError);
    try {
      readCredentialsFile(examplePath);
    } catch (err) {
      expect(err.code).toBe('PLACEHOLDER_PASSWORD');
    }
  });

  it('rejects files where regular admins have different passwords (single common password rule)', () => {
    const cfg = validSample();
    cfg.admins[1].password = 'OtherPass#2026';
    expect(() => validateCredentialsConfig(cfg)).toThrowError(
      /exact same common password/i,
    );
  });

  it('rejects files where Super Admin shares the regular Admin common password', () => {
    const cfg = validSample();
    cfg.superAdmin.password = cfg.admins[0].password;
    expect(() => validateCredentialsConfig(cfg)).toThrowError(
      /Super Admin password must be different/i,
    );
  });

  it('hashes passwords cleanly on initial bootstrap and refuses silent overwrite on subsequent runs', async () => {
    const parsed = validateCredentialsConfig(validSample());
    const db = makeInMemoryProvisionDb({ preSeeded: false });

    const first = await provisionCredentials({ config: parsed, db, allowOverwrite: false });
    expect(first.mode).toBe('created');
    expect(isBcryptHash(db.settings.get('admin_password_hash'))).toBe(true);
    expect(isBcryptHash(db.settings.get('super_password_hash'))).toBe(true);
    expect(db.settings.get('admin_password_hash')).not.toBe(parsed.commonAdminPassword);
    expect(db.settings.get('super_password_hash')).not.toBe(parsed.superAdminPassword);
    expect(await verifyPassword('GatePass#2026', db.settings.get('admin_password_hash'))).toBe(
      true,
    );
    expect(
      await verifyPassword('SuperVault#2026', db.settings.get('super_password_hash')),
    ).toBe(true);

    // Audit entry must not contain passwords or hashes
    const auditJson = JSON.stringify(db.audit);
    expect(auditJson).not.toContain('GatePass#2026');
    expect(auditJson).not.toContain('SuperVault#2026');
    expect(auditJson).not.toContain('$2a$');
    expect(auditJson).not.toContain('$2b$');

    // Second run without allowOverwrite MUST fail
    await expect(
      provisionCredentials({ config: parsed, db, allowOverwrite: false }),
    ).rejects.toMatchObject({ code: 'CREDENTIALS_ALREADY_EXIST' });

    // Explicit update mode succeeds and bumps password versions
    const updated = await provisionCredentials({ config: parsed, db, allowOverwrite: true });
    expect(updated.mode).toBe('updated');
    expect(db.settings.get('admin_pwd_version')).toBe('3');
    expect(db.settings.get('super_pwd_version')).toBe('3');
  }, 20_000);

  it('prints an actionable hint mentioning SUPABASE_SERVICE_ROLE_KEY and migration 004 on permission denied', () => {
    const hint = formatProvisionFailure(new Error('Failed reading settings: permission denied for table settings'));
    expect(hint).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(hint).toContain('004_table_grants.sql');
  });

  it('confirms real admin credential JSON files and backend/.env are gitignored and untracked', () => {
    for (const rel of [
      'backend/config/admin-credentials.json',
      'backend/config/admin-credentials.local.json',
      'backend/.env',
    ]) {
      expect(() =>
        execFileSync('git', ['check-ignore', '-q', rel], { cwd: repoRoot }),
      ).not.toThrow();

      const tracked = execFileSync('git', ['ls-files', rel], {
        cwd: repoRoot,
        encoding: 'utf8',
      }).trim();
      expect(tracked).toBe('');
    }
  });
});
