import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { EnvError, loadDbEnv } from '../src/config/env.js';
import { createDb } from '../src/repositories/index.js';
import {
  CredentialsSetupError,
  formatProvisionFailure,
  provisionCredentials,
  readCredentialsFile,
} from './lib/credentialsProvisioner.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

function parseArgs(argv) {
  const opts = { file: null, envFile: path.join(backendRoot, '.env'), update: false, yes: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--file' && argv[i + 1]) {
      opts.file = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--env-file' && argv[i + 1]) {
      opts.envFile = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg === '--update') {
      opts.update = true;
    } else if (arg === '--yes') {
      opts.yes = true;
    }
  }
  return opts;
}

async function confirmOverwrite() {
  if (!process.stdin.isTTY) {
    throw new CredentialsSetupError(
      'CONFIRMATION_REQUIRED',
      'Non-interactive terminal detected with --update. Pass --update --yes to confirm explicitly.',
    );
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(
      'Existing admin credentials will be updated and active sessions invalidated.\nType UPDATE to confirm: ',
    );
    return answer.trim() === 'UPDATE';
  } finally {
    rl.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (fs.existsSync(opts.envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(opts.envFile);
  }

  const defaultCandidates = [
    path.join(backendRoot, 'config', 'admin-credentials.json'),
    path.join(backendRoot, 'config', 'admin-credentials.local.json'),
  ];

  // Validate JSON file first so offline config mistakes report immediately
  const { resolvedPath, config } = readCredentialsFile(opts.file, defaultCandidates);

  const dbEnv = loadDbEnv();
  const db = createDb(dbEnv);

  let allowOverwrite = false;
  if (opts.update) {
    const ok = opts.yes ? true : await confirmOverwrite();
    if (!ok) {
      process.stderr.write('Aborted. Existing credentials were not changed.\n');
      process.exit(1);
    }
    allowOverwrite = true;
  }

  const summary = await provisionCredentials({ config, db, allowOverwrite });

  process.stdout.write(
    `\n✓ Admin credentials ${summary.mode} from ${path.basename(resolvedPath)}.\n` +
      `  • Super Admin    : ${summary.superAdminId} (separate password hash stored)\n` +
      `  • Regular Admins : ${summary.regularAdminIds.join(', ')} (common password hash stored)\n` +
      '  • Security note  : Delete or move your local credentials JSON out of synced folders once done.\n\n',
  );
}

main().catch((err) => {
  if (err instanceof CredentialsSetupError || err instanceof EnvError) {
    process.stderr.write(`\n✗ Provisioning error [${err.code ?? 'ENV_ERROR'}]: ${err.message}\n\n`);
    process.exit(1);
  }
  process.stderr.write(`\n✗ Provisioning failed: ${formatProvisionFailure(err)}\n\n`);
  process.exit(1);
});
