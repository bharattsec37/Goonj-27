# GO-LIVE GUIDE — DEV (`Goonj`) & PROD (`supabase-pink-compass`)

Exact, click-by-click production deployment, migration, provisioning, operations, and troubleshooting guide for **Goonj Pass** on **zero-cost tiers only** (Vercel Hobby + Supabase Free + GitHub).

> **Golden Rules**
> 1. **Never put real student data (`.csv`, `.xlsx`, roll lists, JSON backups) in Git.** Load all real student lists exclusively through `/admin` over HTTPS.
> 2. **Never write PRODUCTION keys to `backend/.env` or commit credentials.** Keep `backend/.env` pointed at **DEV (`Goonj`)** and use ephemeral PowerShell session variables (`$env:...`) when running `db:check`, `provision`, or `prod:check` against **PROD (`supabase-pink-compass`)**.

---

## 1. Your Two Supabase Free Projects

| Environment | Supabase Project Name | Region | Plan | Used By | Current Migration Action |
|---|---|---|---|---|---|
| **DEV** | `Goonj` | South Asia (Mumbai `ap-south-1`) | Free ($0) | Local `backend/.env` & `ALLOW_DESTRUCTIVE_TESTS=yes` | Re-run **`005` -> `006` -> `007` -> `008` -> `009`** in order (upgrades older `005`-`008` copies idempotently) |
| **PROD** | `supabase-pink-compass` | South Asia (Mumbai `ap-south-1`) | Free ($0) | Vercel Production (and Preview unless overridden) | Empty project: run **`001` -> `002` -> `003` -> `004` -> `005` -> `006` -> `007` -> `008` -> `009`** in order |

### Supabase Free 7-Day Pause Risk & Keep-Alive Cron
- Supabase Free pauses any project that receives **0 database queries for 7 consecutive days**.
- **`PROD` (`supabase-pink-compass`) keep-alive:** `vercel.json` configures a Vercel Hobby daily cron job (`"schedule": "0 3 * * *"`, once per day in the `03:00-03:59 UTC` window) hitting `GET /api/health` (`Cache-Control: no-store`). `/api/health` executes `public.schema_status()` inside Postgres, keeping `supabase-pink-compass` active automatically as long as Production is deployed.
- **`DEV` (`Goonj`) pause note:** Vercel's Production cron does **not** query `Goonj`. If you do not use `Goonj` locally for 7 days, Supabase may pause it — simply open Supabase Dashboard -> `Goonj` -> **Restore project** (~2 minutes, zero data lost). If `PROD` is ever paused before go-live, restore it the same way and verify `npm run prod:check`.

---

## 2. Vercel Environment Variables & Integration Coexistence

### Managed Integration Variables (Leave Alone)
Vercel's Supabase integration automatically injects variables into **Production** and **Preview** scopes (`POSTGRES_URL`, `POSTGRES_PRISMA_URL`, `POSTGRES_URL_NON_POOLING`, `SUPABASE_SECRET_KEY`, `SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_URL`, etc.).
- **You do NOT need to delete them.** Goonj Pass ignores unknown environment variables at startup, never depends on them, and never prints them.

### Exact Required Vercel Environment Variable Names (Production Scope)
Open **Vercel Dashboard -> Project -> Settings -> Environment Variables** and ensure these **6 exact variable names** exist for **Production** (values omitted here — never share or commit values):

| Variable Name | Expected Format / Requirement |
|---|---|
| `NODE_ENV` | `production` |
| `SUPABASE_URL` | `https://<supabase-pink-compass-ref>.supabase.co` (from Supabase -> Project Settings -> Data API -> Project URL) |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret / `service_role` key (`sb_secret_...`) from `supabase-pink-compass` -> Project Settings -> API Keys. **Never** use the publishable/anon key, and **never** add a `VITE_` prefix. |
| `JWT_SECRET` | Random secret `>= 32` chars (`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`) |
| `ADMIN_COOKIE_NAME` | `goonj_admin` |
| `CRON_SECRET` | Random secret `>= 16` chars (`node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"`) — Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` to `/api/health` |

> **Critical Copy-Paste Rule (No Trailing Spaces or Newlines):**
> Startup validation rejects any variable that has leading/trailing spaces or a newline (`\r` / `\n`) and answers JSON `503 SERVER_MISCONFIGURED` (logging **only** the offending variable name, never its value). Paste clean single-line values into Vercel.

### Preview Deployments Warning
- Unless you explicitly override `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` for the **Preview** environment in Vercel Settings -> Environment Variables (pointing Preview at `Goonj`), **Vercel Preview deployments connect to `supabase-pink-compass` (PROD)** because the Vercel-Supabase integration scopes variables to both Production and Preview.
- Never run destructive or load tests against a `.vercel.app` Preview or Production URL. All destructive test scripts (`test:supabase`, `load-test.mjs`, `concurrency-test.mjs`) enforce `ALLOW_DESTRUCTIVE_TESTS=yes` **and** require the target/Supabase origin to match `DEV_PROJECT_URL` (`Goonj`).

---

## 3. Run Database Migrations in Supabase SQL Editor (Click-by-Click)

All 9 SQL files in `backend/db/migrations/` are **pure ASCII**, **UTF-8 without BOM**, **non-destructive**, and **idempotent** (safe to re-run).

> **IMPORTANT — Use SQL Editor Private Snippets, NEVER Logs Explorer!**
> - In the left sidebar of Supabase Dashboard, click **SQL Editor** (the `>_` terminal icon), **NOT** *Logs* / *Analytics*. Running multi-statement migrations inside Logs Explorer fails with `Only singular query allowed`.
> - Inside **SQL Editor**, click **`+ New query`** (creates a **Private** snippet by default — keep it **Private**, not Shared).
> - Run **one migration file per query tab/run**, copying directly from **VS Code** (`Ctrl+A`, `Ctrl+C`, then `Ctrl+V` into SQL Editor -> click **Run** or `Ctrl+Enter`). Wait for `Success. No rows returned` before moving to the next file.

### Step 3A — Upgrade DEV (`Goonj`)
1. Open Supabase Dashboard -> select **`Goonj`** -> **SQL Editor** -> **`+ New query` (Private)**.
2. Copy from VS Code and click **Run** on each file **one by one in this exact order**:
   1. `backend/db/migrations/005_branch_student_data.sql`
   2. `backend/db/migrations/006_photo_frames.sql`
   3. `backend/db/migrations/007_event_photo_drive.sql`
   4. `backend/db/migrations/008_site_content.sql`
   5. `backend/db/migrations/009_schema_status_and_import_sessions.sql`
   *(Note: `001`-`004` are also idempotent if you ever choose to re-run them, while `005`-`009` bring DEV's older `005`-`008` copies to the exact final schema.)*
3. Open a new Private snippet in `Goonj` SQL Editor, paste `docs/verify.sql`, and click **Run** (see Section 4 below).
4. In VS Code PowerShell (where `backend/.env` points to `Goonj`), verify:
   ```powershell
   npm run db:check
   ```
   All nine rows `001` through `009` must print `[OK     ]`.

### Step 3B — Initialize PROD (`supabase-pink-compass`)
1. Open Supabase Dashboard -> select **`supabase-pink-compass`** -> **SQL Editor** -> **`+ New query` (Private)**.
2. Copy from VS Code and click **Run** on all **9** files **one by one in exact numerical order**:
   1. `backend/db/migrations/001_init.sql`
   2. `backend/db/migrations/002_security_and_storage.sql`
   3. `backend/db/migrations/003_hardening_and_features.sql`
   4. `backend/db/migrations/004_table_grants.sql`
   5. `backend/db/migrations/005_branch_student_data.sql`
   6. `backend/db/migrations/006_photo_frames.sql`
   7. `backend/db/migrations/007_event_photo_drive.sql`
   8. `backend/db/migrations/008_site_content.sql`
   9. `backend/db/migrations/009_schema_status_and_import_sessions.sql`

---

## 4. Verify Database Lockdown (`docs/verify.sql`)

In **`supabase-pink-compass` -> SQL Editor -> `+ New query` (Private)**, paste the full contents of `docs/verify.sql` from VS Code and click **Run** (100% read-only `SELECT` queries):

| Query in `docs/verify.sql` | Exact Expected Result |
|---|---|
| **1. Public Functions (`21` rows)** | Every row (excluding Supabase-managed `rls_auto_enable`) shows `security_definer = true`, `anon_can_execute = false`, `authenticated_can_execute = false`, `service_role_can_execute = true`, and `function_settings` containing `search_path=public, extensions` (or `search_path=public`). |
| **2. Public Tables RLS (`15` rows)** | All **15** tables (`admin_logins`, `admins`, `audit_log`, `branches`, `events`, `gallery_items`, `import_sessions`, `login_attempts`, `photo_frames`, `recover_attempts`, `registrations`, `roll_master`, `settings`, `site_content`, `site_content_revisions`) show `rls_enabled = true` and `policy_count = 0`. |
| **3. Table Privileges (`15` rows)** | All **15** tables show `service_role_has_crud = true`, `anon_has_any_privilege = false`, and `authenticated_has_any_privilege = false` (checked one privilege at a time). |
| **4. Storage Buckets (`2` rows)** | `frames` (`public = true`, `file_size_limit = 524288`, `{image/webp,image/png}`) and `gallery` (`public = true`, `file_size_limit = 262144`, `{image/webp,image/jpeg,image/png}`). |
| **5. Storage Write Policies** | **0 rows returned** (no `anon` or `authenticated` write policies on `storage.objects`). |
| **6. `schema_status()` & `prod_readiness_audit()`** | `schema_ok: true`, `missing: []`, all 9 migrations `ok: true`. |

---

## 5. Provision PROD Admins Using In-Memory PowerShell Env Vars Only (Never Written to Disk)

Our CLI scripts (`db:check`, `prod:check`, `provision`, `set-password`) automatically skip loading `backend/.env` whenever `SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` is set in the active PowerShell session, so your local `backend/.env` stays untouched on DEV (`Goonj`) and PROD secrets never touch your hard drive.

### Step 5.1 — Set PROD Connection Variables in Current PowerShell Session Only
Open a fresh PowerShell window at `C:\Users\BHARAT\Downloads\CC  Web\Goonj`:

```powershell
# Paste your supabase-pink-compass URL and sb_secret_... key (in memory only for this window):
$env:SUPABASE_URL = "https://<supabase-pink-compass-ref>.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "<paste-prod-sb_secret-key>"

# Read-only check confirming all 9 migrations are OK on supabase-pink-compass:
npm run db:check
```

### Step 5.2 — Provision Super Admin & Regular Gate Admins on PROD
1. Create a temporary gitignored file `backend/config/admin-credentials.local.json` (copied from `backend/config/admin-credentials.example.json`) with:
   - `"superAdmin"`: your Super Admin ID (e.g. `SUPER01`), name, and a strong **Super Admin** password (`8-16` chars, upper + lower + digit).
   - `"admins"`: each committee member's individual ID (`ADMIN01`, `ADMIN02`, ...) and name, all sharing **one strong common Regular-Admin password** (`8-16` chars, different from the Super Admin password).
2. Run provisioning in the **same PowerShell window**:
   ```powershell
   npm run provision -w backend
   ```
   *(If rotating existing credentials later, run `npm run provision -w backend -- --update`, or change a single role password interactively with zero password file on disk via `npm run set-password -w backend -- --role super` and `--role admin`.)*
3. **Immediately delete the temporary local JSON file from disk:**
   ```powershell
   Remove-Item -Force "backend\config\admin-credentials.local.json"
   ```

### Step 5.3 — Run Read-Only `npm run prod:check` Against PROD & Clear Session Secrets
Still in that PowerShell window:

```powershell
npm run prod:check
```
Confirm every line prints `[PASS]` (`schema_ok`, RLS on all 15 tables, 0 policies, 21 function grants, 15 table grants, `gallery` & `frames` buckets, active Super Admin + distinct bcrypt hashes, and active event state) and ends with:
`PASS: All production security, schema, bucket, and admin checks passed.`

Now wipe the PROD variables from PowerShell memory (or close the PowerShell window):
```powershell
Remove-Item Env:SUPABASE_URL, Env:SUPABASE_SERVICE_ROLE_KEY -ErrorAction SilentlyContinue
```

---

## 6. Deploy & Load Real Event Data via `/admin` (Never Git)

1. Once your reviewed branch is merged/deployed on Vercel Production, run the live HTTP smoke check:
   ```powershell
   npm run smoke -- https://<your-production-domain>.vercel.app
   ```
    Also verify `https://<your-production-domain>.vercel.app/api/health` returns `{"ok":true,"schema_ok":true,"missing":[],...}`.
2. Open `https://<your-production-domain>.vercel.app/admin` and log in as **Super Admin** (`SUPER01`).
3. Complete the 8-item **Setup checklist** card on **Dashboard** while keeping **Registration Closed**:
   1. **Event details configured:** Click **Edit details** -> set real Event Name, Date (`YYYY-MM-DD`, displayed everywhere as `"8 January 2027"` in IST), and Venue.
   2. **Branches added:** Open **Branches** -> add/rename/reorder your college's real branches; deactivate unused seed branches.
   3. **Roll data uploaded:** On **Branches** (or **QR data -> Roll master**), click **Upload** for each branch -> select that branch's `.csv` or `.xlsx` file (format roll columns as **Text** in Excel so leading zeros stay intact and `1.23E+11` scientific notation does not occur) -> map `Roll Number`, `Student Name`, optional `Year`, `Section` -> verify preview & cross-branch conflicts (*Move conflicting rolls* is unchecked by default and Super-Admin-only) -> click **Confirm & Import** -> click **Download result report (.csv)**.
   4. **Pass limit set:** Open **QR data** -> set confirmed venue capacity `N`.
   5. **Homepage published:** Open **Homepage** -> fill hero, schedule timeline, venue/map link, announcements, contact, and optional homepage gallery photos -> check **Live preview** -> click **Save & Publish**.
   6. **At least one photo frame:** Open **Photo frames** -> click **Download 1080x1920 template PNG** -> upload 1 to 12 transparent `9:16` (`1080x1920` +-1%, e.g. `1080x1918` accepted) PNG/WebP frames and inspect with **Show safe zone**.
   7. **Event Photo Drive links (optional pre-event):** Open **Photo Drive** -> paste `https://drive.google.com/...` student-upload and official viewer-only folder links -> click **Test link** (unset links safely display a disabled **Coming Soon** card).
   8. **Pre-open backup & Registration open:** On **Dashboard**, click **Download backup** (save encrypted offline), then toggle **Registration -> Open** when ready to share the link with students.

---

## 7. Day-Before, Event-Day, After-Event & Handover Runbook

### Day Before the Event
1. Run `npm run prod:check` (using session env vars) and `npm run smoke -- https://<your-production-domain>.vercel.app`.
2. Download a fresh **Dashboard -> Download backup** JSON after all branch roll lists are finalized.
3. Have every gate volunteer log into `/admin` on their phone with their individual Regular Admin ID + common password, open **Approve**, grant Camera permission once, and charge their phone + power bank to 100%.
4. Register 1 synthetic/committee test roll on an Android phone and an iPhone -> verify QR pass offline in Airplane Mode, test `/booth` 9:16 photo save, test 1st gate scan (`ENTRY APPROVED`) + 2nd scan (`ALREADY ENTERED`), then delete/reset the test pass under **QR data -> Reset pass**.

### Event Day (At the Gate)
1. Gate admins keep `/admin` -> **Approve** open:
   - **Confirmed pass:** Verify Name, Branch, Year/Section, and Roll No. -> tap **APPROVE ENTRY** -> green `ENTRY APPROVED` banner.
   - **Red `ALREADY ENTERED`:** Shows exact first-entry IST time and the admin name who approved entry. Refuse duplicate entry.
   - **Amber `NOT CONFIRMED`:** Student is on the waiting list; direct to help desk.
   - **Camera / cracked-screen fallback:** Tap **Search by roll no.**, enter roll from physical college ID card, verify details, and tap **APPROVE ENTRY**.
2. Monitor live attendance under **Students data** (Registered vs. Attended chart auto-refreshes every 30 s while visible; toggle **Show as table** anytime).
3. Post live stage/gate updates via **Homepage -> Announcements -> Save & Publish** (propagates via Vercel CDN within ~30-60 s).

### After the Event
1. Toggle **Dashboard -> Registration -> Close**.
2. Under **Students data**, export **Registered** and **Attended** in both **CSV** and **DOCX** for college records.
3. Under **Photo Drive**, publish the official Viewer-only Google Drive album link.
4. Click **Dashboard -> Download backup** (`schema_version: 2`) and archive encrypted offline.
5. Under **Admin access** (as Super Admin), deactivate outgoing gate Admin IDs and rotate both the Regular Admin common password and the Super Admin password.

### Next Year's Handover (< 60 Minutes, Zero Code Changes)
- Either click **Dashboard -> + New event** (archives current event cleanly while keeping historical exports available) and upload next year's branch `.csv`/`.xlsx` lists, **or** hand the GitHub repository URL to the incoming lead so they fork into their own free GitHub + Vercel Hobby + Supabase Free accounts following Sections 2-6 above (see `docs/HANDOVER.md`). Never hand over personal keys or passwords.

---

## 8. Troubleshooting Table (Every Known Error & Exact Fix)

| Error / Symptom | Where Seen | Root Cause | Exact Fix |
|---|---|---|---|
| `HTTP_500` (`The server returned an unexpected response`) | Browser `ErrorBanner` or `curl /api/...` | Pre-fix serverless crash during module boot before Express mounted (typically missing or newline-corrupted Vercel env var), or unhandled runtime exception. | 1) With the hardened `api/index.js` shim deployed, boot errors now return `503 SERVER_MISCONFIGURED` + `Ref` (`requestId`) instead of raw `HTTP_500`. 2) Check Vercel -> **Logs** filtered by `Ref` (`requestId`) to see `invalidEnvVars` / `missingRequiredVars` names. |
| `SERVER_MISCONFIGURED` (HTTP 503) | Any `/api/*` endpoint on Vercel | One of `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, `ADMIN_COOKIE_NAME`, or `CRON_SECRET` is missing, too short, or has leading/trailing spaces or a newline (`\n`) in Vercel Environment Variables. | Open Vercel -> **Settings -> Environment Variables** (Production), inspect the variable names logged in Vercel Function Logs (`invalidEnvVars` / `missingRequiredVars`), re-paste clean single-line values with no trailing spaces/newlines, and redeploy. |
| `DATABASE_SCHEMA_OUTDATED` (HTTP 503, with `missing: [...]`) | `/api/public/config`, `/admin` Dashboard banner, or any route hitting an unmigrated table/RPC | Target Supabase project (`supabase-pink-compass` or `Goonj`) is empty or missing one or more migrations `001`-`009`. | Check `missing` IDs in `/api/health` or run `npm run db:check`. Open that Supabase project -> **SQL Editor -> `+ New query` (Private)** and run the missing `backend/db/migrations/00X_*.sql` files in numerical order. |
| `INVALID_CRON_SECRET` (HTTP 401) | `GET /api/health` when called with an `Authorization` header (Vercel Cron) | `Authorization: Bearer <token>` sent to `/api/health` does not match `CRON_SECRET` (e.g. trailing space/newline or mismatch). Plain `GET /api/health` *without* an `Authorization` header remains public `200`. | Ensure `CRON_SECRET` (`>= 16` chars, no whitespace/newlines) is set identically in Vercel Production Environment Variables and redeploy so Vercel's cron runner sends the matching Bearer token. |
| `permission denied for table settings` (or `events` / `photo_frames` / `site_content` / `import_sessions`, Postgres `42501`) | `npm run provision`, `/api/admin/login`, or `npm run prod:check` | Either (a) `SUPABASE_SERVICE_ROLE_KEY` was accidentally set to the publishable/anon key (`sb_publishable_...`), or (b) table-grant migration `004_table_grants.sql` (or `006`/`008`/`009`) has not been executed yet. | 1) Verify `SUPABASE_SERVICE_ROLE_KEY` is the **Secret** key (`sb_secret_...`), never publishable/anon. 2) Run `004_table_grants.sql` (and `006`-`009`) in Supabase **SQL Editor (Private snippet)**, then confirm with `npm run prod:check`. |
| `Only singular query allowed` | Supabase Dashboard when pasting a migration `.sql` file | The migration was pasted into **Logs & Analytics -> Logs Explorer** (read-only single-`SELECT` log query box) instead of **SQL Editor**. | In the left sidebar click **SQL Editor** (`>_` icon) -> **`+ New query` (Private)** -> paste one migration file from VS Code -> click **Run**. |
| Offline page / `"You are offline"` shown while online | Student `/home`, `/landing`, or `/admin` in browser | Stale Service Worker from an old build intercepting navigation or `/api/*`, or browser extension blocking `fetch`. | Workbox now uses `/index.html` SPA navigation fallback (denylisting `/api/*`, zero `offline.html`) and allows `GET` through SW cache cleanly. If an older SW was installed on a test phone: Chrome/Safari site settings -> **Clear site data** (or DevTools -> Application -> Service Workers -> **Unregister**) and reload once. |
| `QR could not be rendered. Please reload.` | Student `/pass` screen | Previously caused by lazy `import('qrcode')` chunk fetch failure on flaky mobile data/deploy rollover, zero-size container on mount, or canvas `arcTo` error without fallback. | `qrcode` is now bundled statically in the precached student shell with zero-size container measurement, bounded 1.5 s logo timeout, plain square-module canvas fallback, and Data-URL `<img>` fallback. Reload once to pick up the new app shell; if `localStorage` pass token was corrupted, tap **Lost your pass data? Get it back ->** (`/recover`). |
