import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { EnvError, loadDbEnv } from '../src/config/env.js';
import { hashPassword, isBcryptHash, verifyPassword } from '../src/lib/passwords.js';
import { createDb } from '../src/repositories/index.js';
import {
  CredentialsSetupError,
  formatProvisionFailure,
  validatePasswordStrength,
} from './lib/credentialsProvisioner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

function promptHidden(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('Interactive TTY required so the password is not echoed.'));
      return;
    }
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    process.stdout.write(promptText);
    rl._writeToOutput = () => {};
    rl.question('', (answer) => {
      process.stdout.write('\n');
      rl.close();
      resolve(answer);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const roleIdx = args.indexOf('--role');
  const role = roleIdx >= 0 ? args[roleIdx + 1] : 'super';
  if (role !== 'admin' && role !== 'super') {
    process.stderr.write('Usage: npm run set-password -w backend -- --role <super|admin>\n');
    process.exit(1);
  }

  const envFile = path.join(backendRoot, '.env');
  if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }

  const dbEnv = loadDbEnv();
  const db = createDb(dbEnv);

  const label = role === 'super' ? 'Super Admin' : 'Common Regular Admin';
  const pw1 = await promptHidden(`Enter new ${label} password (8–16 chars): `);
  const pw2 = await promptHidden(`Confirm new ${label} password: `);
  if (pw1 !== pw2) {
    throw new CredentialsSetupError('MISMATCH', 'Passwords did not match.');
  }
  validatePasswordStrength(pw1, label);

  const otherKey = role === 'super' ? 'admin_password_hash' : 'super_password_hash';
  const targetKey = role === 'super' ? 'super_password_hash' : 'admin_password_hash';
  const versionKey = role === 'super' ? 'super_pwd_version' : 'admin_pwd_version';

  const { data: rows, error } = await db
    .from('settings')
    .select('key, value')
    .in('key', [otherKey, versionKey]);
  if (error) throw new Error(error.message);

  const map = new Map((rows ?? []).map((r) => [r.key, r.value]));
  const otherHash = map.get(otherKey);
  if (isBcryptHash(otherHash) && (await verifyPassword(pw1, otherHash))) {
    throw new CredentialsSetupError(
      'PASSWORD_ROLE_COLLISION',
      `${label} password must be different from the other role's password.`,
    );
  }

  const nextVer = (Number.parseInt(map.get(versionKey) ?? '0', 10) || 0) + 1;
  const newHash = await hashPassword(pw1);

  const { error: upErr } = await db.from('settings').upsert([
    { key: targetKey, value: newHash },
    { key: versionKey, value: String(nextVer) },
  ]);
  if (upErr) throw new Error(upErr.message);

  process.stdout.write(`✓ ${label} password updated (session version ${nextVer}).\n`);
}

main().catch((err) => {
  if (err instanceof CredentialsSetupError || err instanceof EnvError) {
    process.stderr.write(`\n✗ ${err.message}\n`);
    process.exit(1);
  }
  process.stderr.write(`\n✗ Failed: ${formatProvisionFailure(err)}\n`);
  process.exit(1);
});
