import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dir, '..', 'dist');

const FORBIDDEN_PATTERNS = [
  { label: 'Supabase publishable key', regex: /sb_publishable_[A-Za-z0-9_-]+/ },
  { label: 'Supabase secret key', regex: /sb_secret_[A-Za-z0-9_-]+/ },
  { label: 'Service-role identifier', regex: /SUPABASE_SERVICE_ROLE_KEY/ },
  { label: 'JWT secret env name', regex: /JWT_SECRET/ },
  { label: 'Cron secret env name', regex: /CRON_SECRET/ },
  {
    label: 'Embedded JWT token',
    regex: /eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/,
  },
];

const TEXT_EXT = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.txt', '.map']);

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else if (TEXT_EXT.has(path.extname(entry.name).toLowerCase())) files.push(full);
  }
  return files;
}

if (!fs.existsSync(distDir)) {
  process.stderr.write('frontend/dist not found. Run `npm run build` first.\n');
  process.exit(1);
}

const scanned = walk(distDir);
const findings = [];

for (const file of scanned) {
  const content = fs.readFileSync(file, 'utf8');
  for (const { label, regex } of FORBIDDEN_PATTERNS) {
    if (regex.test(content)) {
      findings.push(`${path.relative(distDir, file)}: matched ${label}`);
    }
  }
}

if (findings.length > 0) {
  process.stderr.write('✗ Bundle secret scan FAILED:\n');
  for (const f of findings) process.stderr.write(`  - ${f}\n`);
  process.exit(1);
}

process.stdout.write(`✓ Bundle secret scan passed (${scanned.length} files checked, 0 keys found).\n`);
