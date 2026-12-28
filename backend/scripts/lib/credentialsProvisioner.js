import fs from 'node:fs';
import { z } from 'zod';
import { hashPassword, isBcryptHash, verifyPassword } from '../../src/lib/passwords.js';

export function formatProvisionFailure(err) {
  const msg = String(err?.message ?? err ?? '');
  if (/permission denied/i.test(msg) || err?.code === '42501') {
    return (
      `${msg}\n` +
      '  Hint: Check two things:\n' +
      '    1) SUPABASE_SERVICE_ROLE_KEY in backend/.env is your Secret / service_role key (sb_secret_...), NOT the publishable/anon key (sb_publishable_...).\n' +
      '    2) Migration backend/db/migrations/004_table_grants.sql has been run in the Supabase SQL Editor (grants SELECT/INSERT/UPDATE/DELETE on public tables to service_role).'
    );
  }
  return msg;
}

export class CredentialsSetupError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CredentialsSetupError';
    this.code = code;
  }
}

const PLACEHOLDER_RE =
  /change_this|replace_|placeholder|your_.*password|^password\d*$|^admin\d*$|123456|qwerty|^<.*>$/i;

const adminIdSchema = z
  .string({ required_error: 'Admin ID is required' })
  .trim()
  .min(3, 'Admin ID must be at least 3 characters')
  .max(60, 'Admin ID must be at most 60 characters')
  .regex(/^[A-Za-z0-9_-]+$/, 'Admin ID may only contain letters, digits, _ and -');

const adminNameSchema = z
  .string({ required_error: 'Admin name is required' })
  .trim()
  .min(2, 'Admin name must be at least 2 characters')
  .max(120, 'Admin name must be at most 120 characters');

const rawEntrySchema = z
  .object({
    id: adminIdSchema,
    name: adminNameSchema,
    password: z.string({ required_error: 'Password is required' }),
  })
  .strict();

const rawFileSchema = z
  .object({
    admins: z.array(rawEntrySchema).min(1, 'At least one regular admin is required in "admins"'),
    superAdmin: rawEntrySchema,
  })
  .strict();

export function validatePasswordStrength(password, label, accountId = '') {
  if (typeof password !== 'string' || password.length === 0) {
    throw new CredentialsSetupError('WEAK_PASSWORD', `${label}: password is missing.`);
  }
  if (PLACEHOLDER_RE.test(password.trim())) {
    throw new CredentialsSetupError(
      'PLACEHOLDER_PASSWORD',
      `${label}: placeholder or dummy password rejected. Choose a real strong password.`,
    );
  }
  if (password.length < 8 || password.length > 16) {
    throw new CredentialsSetupError(
      'WEAK_PASSWORD',
      `${label}: password must be between 8 and 16 characters.`,
    );
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new CredentialsSetupError(
      'WEAK_PASSWORD',
      `${label}: password must include uppercase letters, lowercase letters, and digits.`,
    );
  }
  if (accountId && password.toLowerCase().includes(accountId.toLowerCase())) {
    throw new CredentialsSetupError(
      'WEAK_PASSWORD',
      `${label}: password must not contain the Admin ID (${accountId}).`,
    );
  }
}

export function readCredentialsFile(filePath, fallbackPaths = []) {
  const candidates = filePath ? [filePath] : fallbackPaths;
  const resolved = candidates.find((p) => fs.existsSync(p));

  if (!resolved) {
    throw new CredentialsSetupError(
      'MISSING_CREDENTIALS_FILE',
      'Admin credentials JSON file not found.\n' +
      'Copy backend/config/admin-credentials.example.json to backend/config/admin-credentials.json ' +
      '(or backend/config/admin-credentials.local.json) and fill in real passwords.',
    );
  }

  let text;
  try {
    text = fs.readFileSync(resolved, 'utf8');
  } catch {
    throw new CredentialsSetupError(
      'UNREADABLE_CREDENTIALS_FILE',
      `Could not read credentials file at ${resolved}.`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new CredentialsSetupError(
      'INVALID_JSON',
      `Credentials file contains invalid JSON (${err.message}).`,
    );
  }

  return { resolvedPath: resolved, config: validateCredentialsConfig(parsed) };
}

export function validateCredentialsConfig(raw) {
  const struct = rawFileSchema.safeParse(raw);
  if (!struct.success) {
    const issue = struct.error.issues[0];
    const where = issue.path.length ? `${issue.path.join('.')}: ` : '';
    throw new CredentialsSetupError('INVALID_STRUCTURE', `Invalid credentials schema — ${where}${issue.message}`);
  }

  const { admins, superAdmin } = struct.data;

  // Check duplicate IDs across all accounts (case-insensitive)
  const seen = new Set();
  for (const entry of [...admins, superAdmin]) {
    const key = entry.id.toLowerCase();
    if (seen.has(key)) {
      throw new CredentialsSetupError(
        'DUPLICATE_ADMIN_ID',
        `Duplicate Admin ID "${entry.id}" in credentials configuration.`,
      );
    }
    seen.add(key);
  }

  // Validate password strength & placeholder rules on every account (never log password)
  for (const entry of admins) {
    validatePasswordStrength(entry.password, `Regular Admin (${entry.id})`, entry.id);
  }
  validatePasswordStrength(superAdmin.password, `Super Admin (${superAdmin.id})`, superAdmin.id);

  // Enforce single common password across all regular admins
  const uniqueRegularPasswords = new Set(admins.map((a) => a.password));
  if (uniqueRegularPasswords.size > 1) {
    throw new CredentialsSetupError(
      'INCONSISTENT_ADMIN_PASSWORDS',
      'All regular admins in "admins" must have the exact same common password.',
    );
  }

  const commonAdminPassword = admins[0].password;

  // Enforce strict role password separation
  if (superAdmin.password === commonAdminPassword) {
    throw new CredentialsSetupError(
      'PASSWORD_ROLE_COLLISION',
      'Super Admin password must be different from the regular Admin common password.',
    );
  }

  return {
    admins: admins.map(({ id, name }) => ({ id, name })),
    superAdmin: { id: superAdmin.id, name: superAdmin.name },
    commonAdminPassword,
    superAdminPassword: superAdmin.password,
  };
}

/**
 * Provisions admin accounts & bcrypt hashes into the database via an injected client
 * supporting settings + admins + audit_log operations.
 */
export async function provisionCredentials({ config, db, allowOverwrite = false }) {
  const [{ data: settingRows, error: setErr }, { data: existingAdmins, error: admErr }] =
    await Promise.all([
      db
        .from('settings')
        .select('key, value')
        .in('key', [
          'admin_password_hash',
          'super_password_hash',
          'admin_pwd_version',
          'super_pwd_version',
        ]),
      db.from('admins').select('id, name, is_super, active'),
    ]);

  if (setErr) throw new Error(`Failed reading settings: ${setErr.message}`);
  if (admErr) throw new Error(`Failed reading admins: ${admErr.message}`);

  const settingsMap = new Map((settingRows ?? []).map((r) => [r.key, r.value]));
  const existingMap = new Map((existingAdmins ?? []).map((a) => [a.id, a]));

  const hasExistingAdminHash = isBcryptHash(settingsMap.get('admin_password_hash'));
  const hasExistingSuperHash = isBcryptHash(settingsMap.get('super_password_hash'));

  // Any existing non-seed admin or already-configured bcrypt hash counts as already provisioned
  const nonSeedConflicts = [
    ...config.admins.filter((a) => existingMap.has(a.id)),
    ...(existingMap.has(config.superAdmin.id) && hasExistingSuperHash ? [config.superAdmin] : []),
  ];

  const alreadyProvisioned =
    hasExistingAdminHash || hasExistingSuperHash || nonSeedConflicts.length > 0;

  if (alreadyProvisioned && !allowOverwrite) {
    throw new CredentialsSetupError(
      'CREDENTIALS_ALREADY_EXIST',
      'Existing admin credentials are already present in the database.\n' +
      'Refusing to overwrite silently. Re-run with --update to confirm credential updates.',
    );
  }

  // Double-check against existing opposite-role hash just in case
  if (hasExistingSuperHash && (await verifyPassword(config.commonAdminPassword, settingsMap.get('super_password_hash')))) {
    // Only relevant if somehow unchanged, still superseded below because both hashes are written
  }

  const [adminHash, superHash] = await Promise.all([
    hashPassword(config.commonAdminPassword),
    hashPassword(config.superAdminPassword),
  ]);

  const nextAdminVer = (Number.parseInt(settingsMap.get('admin_pwd_version') ?? '0', 10) || 0) + 1;
  const nextSuperVer = (Number.parseInt(settingsMap.get('super_pwd_version') ?? '0', 10) || 0) + 1;

  const { error: upsertSettingsErr } = await db.from('settings').upsert([
    { key: 'admin_password_hash', value: adminHash },
    { key: 'super_password_hash', value: superHash },
    { key: 'admin_pwd_version', value: String(nextAdminVer) },
    { key: 'super_pwd_version', value: String(nextSuperVer) },
  ]);
  if (upsertSettingsErr) {
    throw new Error(`Failed storing password hashes: ${upsertSettingsErr.message}`);
  }

  const accountRows = [
    {
      id: config.superAdmin.id,
      name: config.superAdmin.name,
      is_super: true,
      active: true,
    },
    ...config.admins.map((a) => ({
      id: a.id,
      name: a.name,
      is_super: false,
      active: true,
    })),
  ];

  const { error: upsertAdminsErr } = await db.from('admins').upsert(accountRows);
  if (upsertAdminsErr) {
    throw new Error(`Failed storing admin accounts: ${upsertAdminsErr.message}`);
  }

  await db.from('audit_log').insert({
    admin_id: config.superAdmin.id,
    admin_name: config.superAdmin.name,
    action: alreadyProvisioned ? 'PROVISION_ADMINS_UPDATE' : 'PROVISION_ADMINS_BOOTSTRAP',
    detail: {
      super_admin_id: config.superAdmin.id,
      regular_admin_ids: config.admins.map((a) => a.id),
    },
  });

  return {
    mode: alreadyProvisioned ? 'updated' : 'created',
    superAdminId: config.superAdmin.id,
    regularAdminIds: config.admins.map((a) => a.id),
  };
}
