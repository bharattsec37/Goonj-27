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
  'data/real-students.csv',
  'students.csv',
  'students.xlsx',
];

const ALLOWED_DATA_FIXTURE_PREFIXES = ['backend/test/fixtures/', 'e2e/fixtures/'];

const errors = [];

for (const rel of MUST_BE_IGNORED) {
  try {
    execFileSync('git', ['check-ignore', '-q', rel], { cwd: root, stdio: 'ignore' });
  } catch {
    errors.push(`${rel} is NOT covered by .gitignore`);
  }
}

const allTracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split(/\r?\n/)
  .map((s) => s.trim().replace(/\\/g, '/'))
  .filter(Boolean);

for (const tracked of allTracked) {
  if (
    tracked === 'backend/config/admin-credentials.json' ||
    tracked === 'backend/config/admin-credentials.local.json' ||
    tracked === 'backend/.env'
  ) {
    errors.push(`${tracked} is tracked in Git (MUST NEVER be committed)`);
  }

  if (tracked.startsWith('data/')) {
    errors.push(`${tracked} is inside data/ and tracked in Git (real student data MUST NEVER be committed)`);
  }

  if (/\.(csv|xlsx|xls)$/i.test(tracked)) {
    const allowed = ALLOWED_DATA_FIXTURE_PREFIXES.some((prefix) => tracked.startsWith(prefix));
    if (!allowed) {
      errors.push(
        `${tracked} is a spreadsheet/CSV file outside test fixtures (real student data MUST NEVER be committed)`,
      );
    }
  }

  const fullTrackedPath = path.join(root, tracked);
  if (fs.existsSync(fullTrackedPath) && /\.sql$/i.test(tracked)) {
    const buf = fs.readFileSync(fullTrackedPath);
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      errors.push(`${tracked} contains a UTF-8 BOM (SQL files must be UTF-8 without BOM)`);
    }
    for (let i = 0; i < buf.length; i += 1) {
      const b = buf[i];
      const ok = b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e);
      if (!ok) {
        errors.push(
          `${tracked} contains non-ASCII byte 0x${b.toString(16).padStart(2, '0')} at offset ${i} (SQL files must be pure ASCII)`,
        );
        break;
      }
    }
  }
  if (fs.existsSync(fullTrackedPath) && /\.(js|jsx|mjs|ts|json|md|yml|yaml|sql)$/i.test(tracked)) {
    const text = fs.readFileSync(fullTrackedPath, 'utf8');
    if (/sb_secret_[A-Za-z0-9_-]{10,}/.test(text) || /sb_publishable_[A-Za-z0-9_-]{10,}/.test(text)) {
      errors.push(
        `${tracked} contains an sb_secret_ or sb_publishable_ token literal (blocks GitHub Push Protection; use non-prefixed fake strings in tests)`,
      );
    }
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
  process.stderr.write('✗ Git, credential & student-data safety check FAILED:\n');
  for (const e of errors) process.stderr.write(`  - ${e}\n`);
  process.exit(1);
}

process.stdout.write(
  '✓ Git, credential & student-data safety check passed (secrets & CSV/XLSX ignored, untracked, and unused at runtime).\n',
);
