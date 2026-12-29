# SETUP — Zero-Cost Development & Production Guide

Everything runs on free tiers only: **Vercel Hobby**, **Supabase Free** (up to 2 active projects: `dev` and `prod`), and **GitHub**.

---

## 1. Prerequisites

- Node.js **22 LTS** (`node --version` → `v22.x`)
- A GitHub account
- A free Supabase account (`https://supabase.com`)
- A free Vercel Hobby account (`https://vercel.com`)

Install dependencies from the repository root:

```bash
npm ci
```

---

## 2. Create Two Free Supabase Projects (`dev` and `prod`)

Supabase Free permits 2 active projects simultaneously. Never run automated or load tests against `prod`.

1. In Supabase Dashboard, click **New project** twice (or start with `dev`):
   - `goonj-dev` — Region: **South Asia (Mumbai) `ap-south-1`**
   - `goonj-prod` — Region: **South Asia (Mumbai) `ap-south-1`** (matches Vercel function region `bom1`)
2. In **each** project, open **SQL Editor → New query** and execute the nine migrations **in exact numerical order**:
   1. `backend/db/migrations/001_init.sql` (core 10 tables, indexes, RLS enabled with zero policies, core RPCs)
   2. `backend/db/migrations/002_security_and_storage.sql` (revokes `PUBLIC`/`anon`/`authenticated` execution on all functions, grants `service_role`, sets default privileges, fixes `pgcrypto` `search_path`, creates public `gallery` bucket with 256 KiB & image MIME limits)
   3. `backend/db/migrations/003_hardening_and_features.sql` (explicit `search_path` on all functions, `branches.active`, single-active-event index, normalized roll CHECK constraints, persistent `login_attempts` limiter, separate `super_password_hash` + `pwd_version` session invalidation, atomic `start_new_event` RPC)
   4. `backend/db/migrations/004_table_grants.sql` (**required before running `provision` or starting the backend** — grants `SELECT/INSERT/UPDATE/DELETE` on tables and `USAGE/SELECT` on sequences strictly to `service_role`, revokes `TRUNCATE` and all other privileges from `PUBLIC`/`anon`/`authenticated`, and sets matching `ALTER DEFAULT PRIVILEGES`)
   5. `backend/db/migrations/005_branch_student_data.sql` (neutralizes untouched demo seeds, adds `branch_id`/`year`/`section`/`extra` to `roll_master` and `branch_id` to `registrations`, enforces `ROLL_BRANCH_MISMATCH`, adds `import_branch_rolls`, `clear_branch_rolls`, `get_branch_stats`)
   6. `backend/db/migrations/006_photo_frames.sql` (`photo_frames` table + public-read `frames` bucket with 512 KiB WebP/PNG limit and `service_role`-only writes)
   7. `backend/db/migrations/007_event_photo_drive.sql` (`events.upload_drive_url` & `events.main_drive_url` HTTPS Drive CHECK constraints + non-destructive deprecation of legacy gallery link rows + `show_on_homepage`)
   8. `backend/db/migrations/008_site_content.sql` (`site_content` + `site_content_revisions` keeping latest 20 revisions + `publish_site_content` RPC)
   9. `backend/db/migrations/009_schema_status_and_import_sessions.sql` (`roll_master.import_id`, composite indexes, session-finalized `replace` imports preserving registered students' master rows, `21E045`-safe Excel scientific-notation filter, `preview_branch_conflicts`, `get_admin_dashboard` single-RPC aggregation, and `schema_status()` verification RPC)
3. Verify schema readiness with `npm run db:check` (every migration `001`–`009` must print `OK`), and paste `docs/verify.sql` (read-only) in the SQL Editor. Confirm:
   - Query 1: every application function (excluding Supabase-managed `rls_auto_enable`) has `anon_can_execute = false`, `authenticated_can_execute = false`, `service_role_can_execute = true`, and pinned `search_path`.
   - Query 2: all 14 tables have `rls_enabled = true` and `policy_count = 0`.
   - Query 3: all 14 tables have `service_role_has_crud = true`, `anon_has_any_privilege = false`, and `authenticated_has_any_privilege = false`.
   - Query 4 & 5: `gallery` (`262144` bytes) and `frames` (`524288` bytes) buckets exist with `public = true` and 0 write policies on `storage.objects`.

---

## 3. Environment Variables (`backend/.env`)

Secrets live **only** in `backend/.env` (gitignored). Never create a `.env` in `frontend/` and never prefix secrets with `VITE_`.
If `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, or `CRON_SECRET` is missing, the backend refuses to start with a clear validation error.

Copy `backend/.env.example` to `backend/.env` and populate:

| Variable | Required For | Where to Find / How to Generate |
|---|---|---|
| `NODE_ENV` | Runtime | `development` locally, `production` on Vercel |
| `PORT` | Local server | `4000` (matches Vite `/api` dev proxy) |
| `LOG_LEVEL` | Runtime | `info` |
| `SUPABASE_URL` | Runtime & Scripts | Supabase Dashboard → **Project Settings → Data API** → **Project URL** (`https://<ref>.supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Runtime & Scripts | Supabase Dashboard → **Project Settings → API Keys** → **Secret keys** (`sb_secret_...`) or legacy `service_role` secret. **Server-only — never share or commit.** |
| `JWT_SECRET` | Runtime | Run `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` (≥ 32 chars) |
| `ADMIN_COOKIE_NAME` | Runtime | `goonj_admin` |
| `CRON_SECRET` | Runtime | Run `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` (≥ 16 chars) |
| `TEST_SUPABASE_URL` | `test:supabase` only | Your **DEV** project URL (Project Settings → Data API → Project URL) |
| `TEST_SUPABASE_PUBLISHABLE_KEY` | `test:supabase` only | Your **DEV** project publishable/anon key (Project Settings → API Keys → **Publishable key** `sb_publishable_...`). Used **only** by `anon-lockdown.supabase.test.js` to prove every RPC rejects anon calls. |
| `TEST_SUPABASE_SERVICE_ROLE_KEY` | Optional dev DB tests | Your **DEV** project secret key (`sb_secret_...`) |
| `DEV_PROJECT_URL` | Safety guard | Exact origin matching `TEST_SUPABASE_URL` (or local dev server) so destructive test scripts refuse to touch any other URL |

---

## 4. Provisioning Admin & Super Admin Credentials

Authentication uses **two strictly separated password hashes** in Supabase `settings`:
- **Regular Admins**: individual `id` and `name`, sharing **one common Regular-Admin password** (`admin_password_hash`). Cannot access Super Admin endpoints.
- **Super Admin**: individual `id` and `name`, authenticating against a **separate Super Admin password** (`super_password_hash`). Created only via the provisioning script.

### Option A — Provision from JSON (recommended initial setup & batch rotation)

1. Copy `backend/config/admin-credentials.example.json` to `backend/config/admin-credentials.json` (gitignored; CI fails if ever tracked).
2. Edit `backend/config/admin-credentials.json`:
   ```json
   {
     "admins": [
       {
         "id": "ADMIN01",
         "name": "Cultural Committee Admin",
         "password": "ReplaceWithStrongCommonPass1"
       },
       {
         "id": "ADMIN02",
         "name": "Registration Admin",
         "password": "ReplaceWithStrongCommonPass1"
       }
     ],
     "superAdmin": {
       "id": "SUPER01",
       "name": "System Super Admin",
       "password": "ReplaceWithDifferentSuperPass9"
     }
   }
   ```
   Rules enforced by the script:
   - Passwords must be 8–16 characters, must not be placeholders, and must not contain the Admin ID.
   - All regular admins in `"admins"` **must carry the exact same common password**.
   - `"superAdmin"` **must have a different password** from the regular admins.
3. Run provisioning:
   ```bash
   # Initial bootstrap (fails safely if credentials already exist):
   npm run provision -w backend

   # Explicit rotation of existing credentials (prompts you to type UPDATE):
   npm run provision -w backend -- --update
   ```
4. Delete `backend/config/admin-credentials.json` from disk after provisioning (especially if your project folder is inside OneDrive/Dropbox/iCloud/Downloads). Runtime login never reads this file.

### Option B — Interactive single-role password change

```bash
npm run set-password -w backend -- --role super
npm run set-password -w backend -- --role admin
```

---

## 5. Run Locally

```bash
npm run dev
```

- Backend Express API listens on `http://localhost:4000`
- Frontend Vite dev server listens on `http://localhost:5173` and proxies `/api` to `http://localhost:4000`

---

## 6. Deploy to Vercel (Single Free Hobby Project)

1. Push your branch / repo to GitHub and import the repository into Vercel.
2. Leave root directory at `.` (`vercel.json` builds `frontend/dist`, bundles `backend/src/**` behind `api/index.js` in region `bom1`, sets CSP & security headers, and registers the daily `0 3 * * *` `/api/health` cron).
3. Add the 6 runtime variables (`NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `ADMIN_COOKIE_NAME`, `CRON_SECRET`) in **Vercel → Settings → Environment Variables**.
4. Deploy, then verify from your terminal:
   ```bash
   npm run smoke -- https://<your-deploy>.vercel.app
   ```
