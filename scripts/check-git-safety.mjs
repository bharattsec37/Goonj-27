import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const MUST_BE_IGNORED = [
  'backend/config/admin-credentials.json',
  'backend/config/admin-credentials.local.json',
  'backend/.env',
];

const errors = [];

for (const rel of MUST_BE_IGNORED) {
  try {
    execFileSync('git', ['check-ignore', '-q', rel], { cwd: root, stdio: 'ignore' });
  } catch {
    errors.push(`${rel} is NOT covered by .gitignore`);
  }

  const tracked = execFileSync('git', ['ls-files', rel], { cwd: root, encoding: 'utf8' }).trim();
  if (tracked) {
    errors.push(`${rel} is tracked in Git (MUST NEVER be committed)`);
  }
}

function walkJs(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

for (const file of walkJs(path.join(root, 'backend', 'src'))) {
  const content = fs.readFileSync(file, 'utf8');
  if (/admin-credentials/i.test(content)) {
    errors.push(`${path.relative(root, file)} references admin-credentials in backend runtime code`);
  }
}

for (const file of walkJs(path.join(root, 'frontend', 'src'))) {
  const rel = path.relative(root, file).replace(/\\/g, '/');
  const content = fs.readFileSync(file, 'utf8');
  if (rel === 'frontend/src/content/guide.js') {
    if (/(?:import|require|fetch)\s*\(?.*admin-credentials/i.test(content)) {
      errors.push(`${rel} attempts to load admin-credentials JSON`);
    }
  } else if (/admin-credentials/i.test(content)) {
    errors.push(`${rel} references admin-credentials in frontend runtime code`);
  }
}

if (errors.length > 0) {
  process.stderr.write('✗ Git & credential safety check FAILED:\n');
  for (const e of errors) process.stderr.write(`  - ${e}\n`);
  process.exit(1);
}

process.stdout.write('✓ Git & credential safety check passed (credential files ignored, untracked, and unused at runtime).\n');
