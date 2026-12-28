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
    subtitle: 'Requires editing a repository file, committing, and deploying to Vercel.',
    rows: [
      {
        what: 'Landing page event title, tagline, country pills, timeline schedule, and static venue card',
        where: 'frontend/src/content/landing.js',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
      {
        what: 'Previous-year landing page photos',
        where: 'frontend/public/photos/ + list filenames in frontend/src/content/landing.js (photos array)',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
      {
        what: 'Fest logo, PWA home-screen icons (192/512/maskable), and QR center emblem',
        where: 'Replace source PNG in frontend/public/icons/ then run npm run gen:icons -w frontend',
        who: 'Maintainer (Git)',
        redeploy: 'Yes',
      },
      {
        what: 'Theme colours (primary navy, accent gold/maroon, surface, borders)',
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
    ],
  },
  {
    id: 'admin',
    title: 'B) Change in ADMIN PANEL (no redeploy)',
    subtitle: 'Takes effect immediately in Supabase with zero code edits.',
    rows: [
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
        what: 'Increase confirmed pass limit',
        where: 'Admin Panel → QR data → Limit & waiting',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Approve students from the waiting list (single or bulk)',
        where: 'Admin Panel → QR data → Limit & waiting',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Upload, search, or remove allowed roll numbers (Roll Master) and reset a student pass',
        where: 'Admin Panel → QR data → Roll master (Delete ALL requires Super Admin)',
        who: 'Any Admin / Super Admin',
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
        what: 'Upload gallery photos (auto-compressed to WebP) or add/remove Google Drive album links',
        where: 'Admin Panel → Add',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Add or deactivate regular Admin IDs',
        where: 'Admin Panel → Admin access',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Rotate the common Regular-Admin password or the separate Super Admin password',
        where: 'Admin Panel → Admin access (invalidates active sessions for that role immediately)',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
    ],
  },
  {
    id: 'ops',
    title: 'C) Operations & Troubleshooting',
    subtitle: 'Runbook actions before, during, and after the fest.',
    rows: [
      {
        what: 'Initial Super Admin + regular Admin credential bootstrap',
        where: 'backend/config/admin-credentials.json → npm run provision -w backend',
        who: 'Super Admin',
        superOnly: true,
        redeploy: 'No',
      },
      {
        what: 'Full JSON backup before gates open and after the event ends (contains pass secrets)',
        where: 'Admin Panel → Dashboard → Download backup (restore via npm run restore-backup -w backend)',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Export registered or attended student lists for college records (.csv and .docx)',
        where: 'Admin Panel → Students data → CSV / DOCX buttons',
        who: 'Any Admin',
        redeploy: 'No',
      },
      {
        what: 'Event-day gate scanning & manual roll-number fallback when a screen is cracked',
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
