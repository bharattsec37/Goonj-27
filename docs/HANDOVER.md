# HANDOVER — Next Year's Committee Takeover Guide (< 60 Minutes, ₹0 / $0 Cost)

Vercel Hobby (free tier) does not allow shared team members. Instead, each incoming committee lead runs Goonj Pass under **their own free GitHub, Supabase, and Vercel accounts** by forking the repository and (optionally) restoring the outgoing batch's backup JSON.

---

## What Outgoing Committee Hands Over

1. Access to (or URL of) the GitHub repository so the incoming lead can fork it.
2. *(Optional)* The post-event encrypted backup file (`goonj-backup-event<N>-YYYY-MM-DD.json`) downloaded from **Admin Panel → Dashboard → Download backup** — only needed if historical pass records must be imported into the new Supabase project. Outgoing Word (`.docx`) and `.csv` attendance sheets should already be archived with college records.

> **Never hand over personal Supabase service-role keys, Vercel tokens, or old passwords.** The incoming team generates completely fresh keys and credentials.

---

## Step-by-Step Takeover Checklist (45–60 Minutes)

### 1. Fork & Clone (5 min)

1. Sign into GitHub and fork the Goonj repository into your account.
2. Clone your fork locally (Node.js 22 LTS required):
   ```bash
   git clone https://github.com/<YOUR_GITHUB_USER>/Goonj-27.git
   cd Goonj-27
   npm ci
   ```

### 2. Create Free Supabase Projects — Dev & Prod (10 min)

Supabase Free allows **2 active projects**, which fits `goonj-dev` + `goonj-prod` at zero cost.

1. Open `https://supabase.com/dashboard` → **New project**.
2. Create `goonj-prod` (and optionally `goonj-dev` for testing) in region **South Asia (Mumbai) — `ap-south-1`**.
3. In **SQL Editor → New query**, paste and run all nine migrations **in exact order**:
   1. `backend/db/migrations/001_init.sql`
   2. `backend/db/migrations/002_security_and_storage.sql`
   3. `backend/db/migrations/003_hardening_and_features.sql`
   4. `backend/db/migrations/004_table_grants.sql`
   5. `backend/db/migrations/005_branch_student_data.sql`
   6. `backend/db/migrations/006_photo_frames.sql`
   7. `backend/db/migrations/007_event_photo_drive.sql`
   8. `backend/db/migrations/008_site_content.sql`
   9. `backend/db/migrations/009_schema_status_and_import_sessions.sql`
4. Run `npm run db:check` (all migrations `001`–`009` must report `OK`), then paste and run `docs/verify.sql` (read-only). Confirm:
   - Every application function row has `anon_can_execute = false`, `authenticated_can_execute = false`, `service_role_can_execute = true`.
   - All 14 table rows have `rls_enabled = true`, `policy_count = 0`, `service_role_has_crud = true`, and `anon_has_any_privilege = false` / `authenticated_has_any_privilege = false`.
   - Buckets `gallery` (`262144` bytes) and `frames` (`524288` bytes) exist with `public = true` and 0 write policies.

### 3. Configure `backend/.env` Locally (5 min)

1. Copy `backend/.env.example` to `backend/.env`.
2. In Supabase Dashboard → **Project Settings → API Keys** (and **Data API** for the Project URL), fill in:
   - `SUPABASE_URL` — Project URL (`https://<project-ref>.supabase.co`)
   - `SUPABASE_SERVICE_ROLE_KEY` — Secret key (`sb_secret_...` or `service_role`)
3. Generate fresh secrets:
   ```bash
   node -e "console.log('JWT_SECRET=' + require('crypto').randomBytes(48).toString('hex'))"
   node -e "console.log('CRON_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
   ```
   Paste both into `backend/.env`.

### 4. Provision Your Committee's Admin & Super Admin Credentials (10 min)

1. Copy `backend/config/admin-credentials.example.json` to `backend/config/admin-credentials.json` (gitignored automatically).
2. Edit `backend/config/admin-credentials.json`:
   - Give every regular admin in `"admins"` their own `"id"` and `"name"`, and the **same strong common `"password"`** (8–16 chars).
   - Give `"superAdmin"` a **separate strong `"password"`** (must differ from the regular admin password).
3. Run the provisioning script:
   ```bash
   npm run provision -w backend
   ```
4. **Delete `backend/config/admin-credentials.json` from disk** (or move it to an encrypted password manager) once provisioning succeeds so plaintext passwords never sit in a cloud-synced folder.

### 5. Optional: Restore Previous Backup OR Configure New Year's Event (5 min)

- **Starting a new year fresh (recommended):** After deploying (Step 6), log into `/admin` with your Super Admin ID and Super Admin password → follow the **Setup checklist** card on **Dashboard** (**Edit details**, **Branches** + `.csv`/`.xlsx` branch uploads, **QR data** pass limit, **Homepage** live editor, **Photo frames**, and **Photo Drive**). Real student data never touches Git.
- **Restoring a backup JSON into a new database:**
  ```bash
  npm run restore-backup -w backend -- --file path/to/goonj-backup.json --confirm-restore
  ```

### 6. Deploy on Free Vercel Hobby (10 min)

1. Open `https://vercel.com/new` → Import your forked GitHub repository.
2. Keep root directory as `.` (`vercel.json` automatically runs `npm run build`, serves `frontend/dist`, routes `/api/*` to `api/index.js` in Mumbai `bom1`, and schedules the daily `/api/health` cron).
3. Under **Environment Variables**, add (for Production and Preview):
   - `NODE_ENV` = `production`
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `JWT_SECRET`
   - `ADMIN_COOKIE_NAME` = `goonj_admin`
   - `CRON_SECRET`
4. Click **Deploy**.
5. Run the smoke check from your computer:
   ```bash
   npm run smoke -- https://<your-project>.vercel.app
   ```
   Every check must print `✓`.
