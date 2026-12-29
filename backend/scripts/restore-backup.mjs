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

  const oldBranchNameById = new Map();
  if (Array.isArray(backup.branches) && backup.branches.length > 0) {
    for (const b of backup.branches) {
      if (b.id != null) oldBranchNameById.set(b.id, b.name);
      const { error } = await db
        .from('branches')
        .upsert(
          { name: b.name, sort: b.sort ?? 0, active: b.active ?? true },
          { onConflict: 'name' },
        );
      if (error) throw new Error(`Branches restore failed: ${error.message}`);
    }
  }

  const { data: liveBranches, error: lbErr } = await db.from('branches').select('id, name');
  if (lbErr) throw new Error(`Could not read branches after upsert: ${lbErr.message}`);
  const branchIdByName = new Map((liveBranches ?? []).map((b) => [b.name.toLowerCase(), b.id]));

  const resolveBranchId = (oldId, branchName) => {
    const candidateName = branchName || (oldId != null ? oldBranchNameById.get(oldId) : null);
    if (!candidateName) return null;
    return branchIdByName.get(String(candidateName).trim().toLowerCase()) ?? null;
  };

  await db.from('events').update({ is_active: false }).eq('is_active', true);

  const { data: createdEvent, error: evErr } = await db
    .from('events')
    .insert({
      name: backup.event.name,
      event_date: backup.event.event_date,
      venue: backup.event.venue,
      pass_limit: backup.event.pass_limit,
      registration_open: false,
      upload_drive_url: backup.event.upload_drive_url ?? null,
      main_drive_url: backup.event.main_drive_url ?? null,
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
      branch_id: resolveBranchId(r.branch_id, r.branch_name),
      year: r.year ?? null,
      section: r.section ?? null,
      extra: r.extra && typeof r.extra === 'object' ? r.extra : {},
    }));
    for (let i = 0; i < rolls.length; i += 500) {
      const { error } = await db.from('roll_master').insert(rolls.slice(i, i + 500));
      if (error) throw new Error(`Roll master restore failed: ${error.message}`);
    }
  }

  if (backup.registrations.length > 0) {
    const regs = backup.registrations.map((r) => ({
      event_id: eventId,
      name: r.name,
      branch: r.branch,
      branch_id: resolveBranchId(r.branch_id, r.branch),
      roll_no: r.roll_no,
      pass_token: r.pass_token,
      status: r.status,
      created_at: r.created_at,
      approved_by: r.approved_by ?? null,
      approved_at: r.approved_at ?? null,
      attended_at: r.attended_at ?? null,
      attended_by: r.attended_by ?? null,
    }));
    for (let i = 0; i < regs.length; i += 500) {
      const { error } = await db.from('registrations').insert(regs.slice(i, i + 500));
      if (error) throw new Error(`Registrations restore failed: ${error.message}`);
    }
  }

  if (backup.site_content?.content && typeof backup.site_content.content === 'object') {
    const { error: scErr } = await db.from('site_content').upsert({
      event_id: eventId,
      content: backup.site_content.content,
      version: backup.site_content.version ?? 1,
      updated_by: backup.site_content.updated_by ?? 'restore-backup',
      updated_at: new Date().toISOString(),
    });
    if (scErr) throw new Error(`Site content restore failed: ${scErr.message}`);
  }

  process.stdout.write(
    `✓ Restored event "${backup.event.name}" (new event_id=${eventId}) with ` +
      `${backup.roll_master.length} master rolls, ${backup.registrations.length} registrations, ` +
      `and ${backup.site_content ? 'published homepage content' : 'default homepage'}.\n` +
      `  Note: If restoring into a brand-new Supabase project, re-upload gallery images and Photo Booth frames via the Admin Panel so Storage bucket objects match.\n`,
  );
}

main().catch((err) => {
  process.stderr.write(`✗ Restore failed: ${err.message}\n`);
  process.exit(1);
});
