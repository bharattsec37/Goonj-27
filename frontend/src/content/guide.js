/**
 * frontend/src/content/guide.js
 *
 * Single source of truth for the Admin Panel "Guide" page, mirrored in docs/GUIDE.md.
 * Every row states: what, where (exact file path or admin menu), who, redeploy ('Yes' | 'No').
 */

export const guideSections = [
  {
    id: 'code',
    title: 'A) Change in CODE (rebuild and redeploy)',
    subtitle: 'Requires editing a repository file in Git, committing, and deploying to Vercel.',
    rows: [
      {
        what: 'Fest logo, PWA home-screen icons (192/512/maskable), and QR center emblem',
        where: 'Replace source PNG in frontend/public/icons/ then run npm run gen:icons -w frontend',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
      {
        what: 'Theme colours (primary navy, surface, status accents, borders)',
        where: 'frontend/src/styles.css (:root CSS custom properties)',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
      {
        what: 'Installed PWA app name, short_name, theme_color, and browser tab title',
        where: 'frontend/vite.config.js (manifest block) and frontend/index.html (<title>)',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
      {
        what: 'Empty in-code fallback defaults used only before Homepage content is published',
        where: 'frontend/src/content/landing.js',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
    ],
  },
  {
    id: 'admin',
    title: 'B) Change in ADMIN PANEL (no redeploy)',
    subtitle: 'Saved directly to Supabase with zero code edits.',
    rows: [
      {
        what: 'Pre-launch readiness verification (8-item green/red checklist)',
        where: 'Admin Panel → Dashboard → Setup checklist card',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Open or close student pass registration',
        where: 'Admin Panel → Dashboard → Registration toggle',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Edit active event name, date, or venue shown on student registration & passes',
        where: 'Admin Panel → Dashboard → Edit details',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Start a brand-new event (archives current event while keeping old data exportable)',
        where: 'Admin Panel → Dashboard → + New event',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Add, rename, reorder, or deactivate academic branches',
        where: 'Admin Panel → Branches',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Upload branch-wise student lists (.csv / .xlsx, column mapper, merge mode), download CSV template, or view branch students',
        where: 'Admin Panel → Branches → Branch cards (or QR data → Roll master)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Replace all master roll data for a branch (session-finalized, keeps registered students’ master rows), clear branch data, or move conflicting rolls across branches',
        where: 'Admin Panel → Branches → Upload (Replace mode / Move conflicts) or Delete data',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'View live Registered vs. Attended branch chart (or table toggle) and export .csv / .docx reports',
        where: 'Admin Panel → Students data',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Edit public Landing page hero, schedule timeline, venue/map, announcements (also shown on Home tab), about, contact, and footer (~60 s CDN refresh)',
        where: 'Admin Panel → Homepage (Live preview + Save & Publish)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Revert Homepage to any of the last 20 revisions or reset Homepage to neutral defaults',
        where: 'Admin Panel → Homepage → Revisions',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Add, replace (cache-busted version bump), reorder, hide, or remove 9:16 (1080×1920 ±1%, ≤ 350 KB WebP + 200×356 thumb) transparent story Photo Booth frames (max 12), toggle Story safe-zone overlay, or download 1080×1920 template PNG',
        where: 'Admin Panel → Photo frames',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Set or clear Student Upload & Official Event Photo Google Drive links (unset shows disabled Coming Soon)',
        where: 'Admin Panel → Photo Drive (https://drive.google.com or docs.google.com only)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Upload gallery highlight photos (auto-compressed WebP) and toggle "Show on homepage"',
        where: 'Admin Panel → Add (or Homepage → Section 6)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Increase confirmed pass limit',
        where: 'Admin Panel → QR data → Limit & waiting',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Approve students from the waiting list (single or bulk) or reset a student pass',
        where: 'Admin Panel → QR data',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Add/deactivate regular Admin IDs or rotate Common Regular-Admin / Super-Admin passwords',
        where: 'Admin Panel → Admin access',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
    ],
  },
  {
    id: 'ops',
    title: 'C) Operations, Drive Sharing & Troubleshooting',
    subtitle: 'Runbook actions before, during, and after the fest.',
    rows: [
      {
        what: 'Google Drive permissions: Official folder vs. Student Upload folder',
        where: 'Official folder: "Anyone with the link → Viewer". Upload folder: personal My Drive "Editor" allows anyone with the link to delete/move others’ files — prefer a Google Workspace Shared Drive "Contributor" folder (adds files, blocks delete) or move uploads periodically into the Viewer-only folder as backup.',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Initial Super Admin + regular Admin credential bootstrap (never commit real data or passwords)',
        where: 'backend/config/admin-credentials.local.json → npm run provision',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Verify Supabase database migrations (001–009) match expected schema',
        where: 'npm run db:check (or Admin Panel → Dashboard schema warning banner / GET /api/health schema_ok)',
        who: 'Maintainer / Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Full JSON v2 backup before gates open and after event ends (includes pass secrets, branch rolls, frames metadata, and homepage)',
        where: 'Admin Panel → Dashboard → Download backup (restore via npm run restore-backup -w backend)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Event-day gate scanning (shows Name, Branch, Year/Section, Roll) & manual roll-number fallback',
        where: 'Admin Panel → Approve (camera QR scanner + Search by roll no.)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Fix a paused free-tier Supabase database (if paused after 7 days of zero traffic)',
        where: 'Supabase Dashboard → Restore project (daily Vercel cron on /api/health prevents pausing)',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Post-event security rotation (rotate passwords and deactivate outgoing committee IDs)',
        where: 'Admin Panel → Admin access',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
    ],
  },
];
