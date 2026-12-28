import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDbEnv } from '../src/config/env.js';
import { createDb } from '../src/repositories/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

async function main() {
  const args = process.argv.slice(2);
  const fileIdx = args.indexOf('--file');
  const confirm = args.includes('--confirm-restore');

  if (fileIdx < 0 || !args[fileIdx + 1] || !confirm) {
    process.stderr.write(
      'Usage: npm run restore-backup -w backend -- --file <backup.json> --confirm-restore\n',
    );
    process.exit(1);
  }

  const envFile = path.join(backendRoot, '.env');
  if (fs.existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile);
  }

  const backupPath = path.resolve(args[fileIdx + 1]);
  const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
  if (!backup.event || !Array.isArray(backup.registrations) || !Array.isArray(backup.roll_master)) {
    throw new Error('Invalid Goonj backup JSON structure.');
  }

  const db = createDb(loadDbEnv());

  if (Array.isArray(backup.branches) && backup.branches.length > 0) {
    for (const b of backup.branches) {
      const { error } = await db
        .from('branches')
        .upsert({ name: b.name, sort: b.sort ?? 0, active: b.active ?? true }, { onConflict: 'name' });
      if (error) throw new Error(`Branches restore failed: ${error.message}`);
    }
  }

  await db.from('events').update({ is_active: false }).eq('is_active', true);

  const { data: createdEvent, error: evErr } = await db
    .from('events')
    .insert({
      name: backup.event.name,
      event_date: backup.event.event_date,
      venue: backup.event.venue,
      pass_limit: backup.event.pass_limit,
      registration_open: false,
      is_active: true,
    })
    .select('id')
    .single();
  if (evErr) throw new Error(`Event restore failed: ${evErr.message}`);

  const eventId = createdEvent.id;

  if (backup.roll_master.length > 0) {
    const rolls = backup.roll_master.map((r) => ({
      event_id: eventId,
      roll_no: r.roll_no,
      name: r.name ?? null,
    }));
    const { error } = await db.from('roll_master').insert(rolls);
    if (error) throw new Error(`Roll master restore failed: ${error.message}`);
  }

  if (backup.registrations.length > 0) {
    const regs = backup.registrations.map((r) => ({
      event_id: eventId,
      name: r.name,
      branch: r.branch,
      roll_no: r.roll_no,
      pass_token: r.pass_token,
      status: r.status,
      created_at: r.created_at,
      approved_by: r.approved_by ?? null,
      approved_at: r.approved_at ?? null,
      attended_at: r.attended_at ?? null,
      attended_by: r.attended_by ?? null,
    }));
    const { error } = await db.from('registrations').insert(regs);
    if (error) throw new Error(`Registrations restore failed: ${error.message}`);
  }

  process.stdout.write(
    `✓ Restored event "${backup.event.name}" (new event_id=${eventId}) with ` +
      `${backup.roll_master.length} master rolls and ${backup.registrations.length} registrations.\n`,
  );
}

main().catch((err) => {
  process.stderr.write(`✗ Restore failed: ${err.message}\n`);
  process.exit(1);
});
