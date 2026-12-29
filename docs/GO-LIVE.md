# Production Go-Live Checklist (`goonj-prod`)

This guide takes Goonj Pass from local/dev testing to a live college event on **zero-cost tiers only** (Supabase Free + Vercel Hobby + GitHub).

> **Golden Rule:** Real student data (`.csv`, `.xlsx`, roll lists, backup JSONs) and admin credentials **never** enter Git. All real event data is uploaded exclusively through the `/admin` panel over HTTPS.

---

## 1. Create the Production Supabase Project (`goonj-prod`)

Keep `goonj-dev` (testing) and `goonj-prod` (real students) completely separate.

1. Log in to [https://supabase.com/dashboard](https://supabase.com/dashboard) → **New project**.
2. **Name:** `goonj-prod`
3. **Region:** **South Asia (Mumbai — `ap-south-1`)** (matches Vercel `bom1` for lowest gate-scan latency).
4. **Pricing Plan:** **Free ($0/month)**.
5. Save the generated database password in your password manager. Wait ~90 seconds for provisioning.

---

## 2. Run Migrations `001` → `009` in Exact Order

Open `goonj-prod` → **SQL Editor** → **New query**, and run each file from `backend/db/migrations/` **one by one in order**:

1. `001_init.sql` — core 10 tables & baseline RPCs
2. `002_security_and_storage.sql` — function `REVOKE`/`GRANT`, default privileges, `gallery` bucket (`256 KB`)
3. `003_hardening_and_features.sql` — pinned `search_path`, `login_attempts`, single-active-event index, separate Super Admin hash keys
4. `004_table_grants.sql` — explicit `service_role`-only CRUD grants on all tables & sequences
5. `005_branch_student_data.sql` — neutralizes untouched seed placeholders (`registration_open = false`), adds `roll_master` & `registrations` `branch_id`/`year`/`section`/`extra`, `ROLL_BRANCH_MISMATCH`, `import_branch_rolls`, `clear_branch_rolls`, `get_branch_stats`
6. `006_photo_frames.sql` — `photo_frames` table + public-read `frames` bucket (`512 KB`, `image/webp` & `image/png`)
7. `007_event_photo_drive.sql` — `events.upload_drive_url` & `events.main_drive_url` + non-destructive deprecation of legacy gallery links + `show_on_homepage`
8. `008_site_content.sql` — `site_content` + `site_content_revisions` (20-revision retention) + `publish_site_content`
9. `009_schema_status_and_import_sessions.sql` — `roll_master.import_id`, composite performance indexes, session-finalized `replace` mode preserving registered students' master rows, `21E045`-safe Excel scientific-notation rule, `preview_branch_conflicts`, `get_admin_dashboard` single-RPC aggregation, and `schema_status()`

Run `npm run db:check` locally (pointing at `goonj-prod`) to verify `001`–`009` all print `OK`.

### Verify Security Lockdown Immediately

Paste the entire contents of `docs/verify.sql` into the SQL Editor and click **Run**:

- **Query 1 (Functions):** Every function (excluding Supabase-managed `rls_auto_enable`) must show `anon_can_execute = false`, `authenticated_can_execute = false`, `service_role_can_execute = true`, and an explicit `search_path`.
- **Query 2 (RLS):** All **14** public tables must show `rls_enabled = true` and `policy_count = 0`.
- **Query 3 (Table Grants):** All **14** tables must show `service_role_has_crud = true`, `anon_has_any_privilege = false`, and `authenticated_has_any_privilege = false`.
- **Query 4 (Buckets):** `gallery` (`262144` bytes) and `frames` (`524288` bytes) both exist with `public = true`.
- **Query 5 (Storage Policies):** Returns **0 rows** (no anonymous/authenticated upload/delete policies).

---

## 3. Provision Production Admin & Super Admin Credentials

1. Locally, edit `backend/config/admin-credentials.local.json` (gitignored):
   - Set one strong **Super Admin** password (`8–16` characters).
   - Set **one common password** shared across all regular gate/committee admins (`8–16` characters, different from the Super Admin password).
2. Temporarily point a local terminal at `goonj-prod` **without saving prod keys in files** (or put them in `backend/.env` temporarily while provisioning, then revert `backend/.env` back to `goonj-dev`):
   ```powershell
   npm run provision -- --confirm-update
   ```
3. Confirm terminal output reports `Provisioning completed` without errors.

---

## 4. Configure Vercel Production Environment Variables

In Vercel Dashboard → Project **Settings → Environment Variables** (scope: **Production** only):

| Variable | Value |
|---|---|
| `NODE_ENV` | `production` |
| `SUPABASE_URL` | `https://<goonj-prod-ref>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | `sb_secret_...` from `goonj-prod` → **Project Settings → API Keys** |
| `JWT_SECRET` | Fresh 64-hex secret: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ADMIN_COOKIE_NAME` | `goonj_admin` |
| `CRON_SECRET` | Fresh 48-hex secret: `node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"` |

> **Never** add `VITE_SUPABASE_*` or `SUPABASE_SERVICE_ROLE_KEY` with a `VITE_` prefix. The browser never talks directly to Supabase tables or RPCs.

Deploy to Vercel Production (merge your reviewed branch into `main` only when ready to deploy).

---

## 5. Load Real Event Data Through `/admin` (Never Git)

Open `https://<your-vercel-domain>/admin` and log in as **Super Admin** (`SUPER01`). Work down the **Setup checklist** card on the **Dashboard** until every required item turns green (`✓ Ready`):

1. **Event details:** Click **✎ Edit details** on Dashboard → set the real Event Name, Date (`YYYY-MM-DD`), and Venue. Keep Registration **Closed** while loading data.
2. **Branches:** Open **Branches** → add/rename your college's real branches in display order, and deactivate any unused ones.
3. **Branch-wise student roll data:** On **Branches**, click **Upload** on each branch card → select that branch's real `.csv` or `.xlsx` file (keep local files outside the repo or in gitignored `data/`) → map columns (`Roll No`, `Name`, optional `Year`, `Section`) → review conflicts/invalid rows → confirm import and save the result report.
4. **Pass limit:** Open **QR Data → Waiting List & Pass Limit** → set your real venue capacity `N`.
5. **Homepage:** Open **Homepage** → fill hero title/subtitle, schedule timeline, venue/map link, announcements, and select any gallery highlights → preview live → **Save & Publish**.
6. **Photo frames:** Open **Photo Frames** → upload at least one `1080×1920` (`9:16` ±1%) transparent PNG/WebP story event frame (use **Show safe zone** and the downloadable `1080×1920` template PNG) so students can take branded WhatsApp Status / Instagram Story photos after registering.
7. **Event Photo Drive (optional before event, recommended on event day):** Open **Photo Drive** → paste your Google Drive student-upload folder URL and official Viewer-only photos folder URL → click **Test link** on each.
8. **Download Pre-Event Backup:** On **Dashboard**, click **⬇ Download backup** and store the JSON encrypted offline.
9. **Open Registration:** Toggle **Registration → Open** on Dashboard when ready to announce the link to students.

---

## 6. Final Pre-Announcement Smoke Checks

Run the read-only live smoke check against your production URL:

```powershell
$env:SMOKE_BASE_URL="https://goonj-27.vercel.app"; node backend/scripts/live-smoke.mjs
```

Verify manually on one Android phone and one iPhone:
1. Open `/landing` → schedule, venue, and announcements match what you published.
2. Register one test committee roll → styled QR renders on `/pass` → switch phone to Airplane Mode → close & reopen PWA → QR pass still renders offline.
3. Open `/booth` from `/pass` → take camera photo with event frame → save/share `1080×1920` (`9:16`) JPEG.
4. Scan that QR from `/admin` → **Approve (Gate Scanner)** → green **ENTRY APPROVED** on scan 1, red **ALREADY ENTERED** on scan 2 → reset the test pass afterwards via **Student Data → Reset Pass**.
