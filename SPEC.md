# PROJECT: Goonj Pass, QR entry-pass PWA for a college cultural fest

## Goal

Replace physical passes. Students register in an installable PWA and get a QR pass. Admins scan the QR at the gate and mark attendance. Future batches must reuse it with ZERO code changes (only data changes). Next year's maintainer may be a beginner.

## Non-negotiables

1. Simple, old-school, boring UX. Big buttons, plain English labels, no animations, no fancy UI libraries. Anyone should operate it without training.
2. 400-500 students at the same time must stay smooth. No crash, no lag. Performance targets against Mumbai (`ap-south-1`): p95 < 500 ms for admin list/stats endpoints, p95 < 300 ms for public endpoints, and <= 3 sequential DB round-trips per endpoint (dashboard checklist and branch stats use single aggregate RPCs / parallel queries; dev mode emits `Server-Timing` and DB call counts).
3. Everything must run on FREE tiers only: Vercel Hobby, Supabase Free, GitHub. No paid service. No paid API.
4. PWA budget: student app-shell precache <= 3 MB; total installed cache <= 15 MB. Per-chunk budgets enforced at build time: main student JS <= 250 KB, admin lazy chunk <= 300 KB, photo-booth lazy chunk <= 120 KB, spreadsheet parser lazy chunk <= 150 KB. No heavy UI or chart libraries (SVG/CSS charts only). System font stack only.
5. Reliability over features. Every write validated on the server, atomic, idempotent. Service-to-repository method calls are enforced at both lint time (ESLint AST rule) and unit-test time against the real `createRepositories()` instance.
6. Handover-ready & observable: README.md, backend/.env.example, pure-ASCII UTF-8 (no BOM) idempotent numbered migrations (`001`-`009`), SETUP.md, GO-LIVE.md, GUIDE.md, RUNBOOK.md, HANDOVER.md. The Vercel serverless shim (`api/index.js`) catches boot errors, logs only env var names (never values), and answers JSON `503 SERVER_MISCONFIGURED` with `requestId`. Startup env validation rejects leading/trailing whitespace or newlines (naming the variable) and ignores extra Vercel-Supabase integration variables (`POSTGRES_URL*`, `SUPABASE_SECRET_KEY`, etc.). Daily Vercel Hobby cron (`0 3 * * *` -> `GET /api/health`, `Cache-Control: no-store`, `401 INVALID_CRON_SECRET` when `Authorization` mismatches `CRON_SECRET`) keeps the Production free-tier Supabase database active. Read-only `npm run db:check` and `npm run prod:check` verify migrations, RLS, zero policies, grants, buckets, provisioned Super Admin, and counts without writing. Destructive tests require `ALLOW_DESTRUCTIVE_TESTS=yes` and strict `DEV_PROJECT_URL` origin match so Preview or Production deployments can never be damaged.
7. Zero demo/fake content and zero student PII in Git: seeds create schema + one empty closed event only; empty states render neutral placeholders; `data/` and `*.csv`/`*.xlsx` (outside `test/fixtures` and `e2e/fixtures`) are gitignored and blocked by CI. All human-readable dates format as `"8 January 2027"` (`en-IN`, `Asia/Kolkata`, noon-UTC parsing for `YYYY-MM-DD` date-only strings so no timezone ever shifts the day).

## Fixed stack (do not change)

Vite + React (JavaScript, no TypeScript), react-router, plain CSS with CSS variables, vite-plugin-pwa (Workbox), qrcode for styled QR (rounded corner eyes, rounded dots, center logo, Level H), qr-scanner (gate scan), read-excel-file (admin-only on-demand `.xlsx` reader), Express backend on Node 22 LTS deployed on Vercel (region bom1), Supabase Postgres & Storage (Mumbai) accessed ONLY via supabase-js with the service-role key in server code ONLY, zod, bcryptjs, jose (JWT), docx (generate .docx on the server).

## Users & Permission Matrix

A) Student/audience (no login).

B) Admin (login with individual ID + common Regular-Admin password).

C) Super Admin (`is_super = true`, login with individual ID + separate Super Admin password; created only via `provision-admins.js`).

| Area / Action | Regular Admin | Super Admin | Audit Logged? |
|---|---|---|---|
| Dashboard counters, Setup Checklist, Students list, `.csv`/`.docx` exports, JSON backup, Logs, Guide | Yes | Yes | Backup logged |
| Toggle registration Open / Closed | Yes | Yes | Yes |
| Edit active event details (name, date, venue) / Start new event | No (403) | Yes | Yes |
| Manage branch list (add, rename, reorder, activate/deactivate) | View only | Yes | Yes |
| Branch student data: upload/merge batch, view paged list, download template, view branch charts | Yes | Yes | Writes logged |
| Branch student data: replace-all mode, delete branch data, delete single row, or force-move conflicting rolls across branches | No (403) | Yes | Yes |
| Waiting list approval (single/bulk), gate QR scan & mark attended, reset a student's pass | Yes | Yes | Yes |
| Increase confirmed pass limit | No (403) | Yes | Yes |
| Gallery photos (upload/delete, toggle "Show on homepage") | Yes | Yes | Yes |
| Event Photo Drive links (`upload_drive_url`, `main_drive_url` — add, update, replace, clear) | Yes | Yes | Yes |
| Photo Booth frames (`photo_frames` — add, replace, remove, reorder, activate/deactivate) | No (403) | Yes | Yes |
| Homepage content (`site_content` — edit sections, live preview, publish) | Yes | Yes | Yes |
| Homepage content: revert to a previous revision or reset to empty defaults | No (403) | Yes | Yes |
| Admin access: add/deactivate regular Admin IDs, rotate common Admin password, rotate Super Admin password | No (403) | Yes | Yes |

## Student features

S1 Landing page (browser, not installed): renders published `site_content` from `GET /api/public/site` (CDN-cached, offline-cached by Workbox, safe neutral fallback when unconfigured): hero, active announcements, previous-event photos (gallery photos flagged `show_on_homepage`), upcoming event timeline, about, venue/map link, contact, and a big primary CTA button ("Grab your pass"). Android/Chrome: `beforeinstallprompt`. iPhone: 3-step `Share -> Add to Home Screen`. In-app browsers (Instagram, WhatsApp, Facebook): "Open in Chrome/Safari". Install is RECOMMENDED, never mandatory.

S2 When opened as installed app (`display-mode: standalone` or `navigator.standalone`): skip landing; show Home with active announcements banner (if any) and two tabs: "Audience" and "Gallery". Small admin icon in a top corner.

S3 Audience tab: active announcements (if any), venue summary, and the registration form with exactly these fields:
   - Name (text)
   - Branch (dropdown of active rows from `branches`, the single source of truth)
   - Roll no. (text) with notice "Type full roll no. as mentioned in your ID card" and placeholder "e.g. 123456" (alphanumeric, 3 to 12 characters, normalized via R1).
   - NO PIN field.
   - Button "Generate your pass"

S4 On submit the server validates and returns a status:
   - `confirmed` -> show QR pass (event name, student name, roll no., branch, big styled QR).
   - `waiting` -> "Limit reached. Your request is sent to the committee for approval." Re-checks status on open and every ~45 s (random jitter) ONLY while visible.
   - errors -> `ROLL_NOT_FOUND`, `ROLL_BRANCH_MISMATCH` ("Roll number does not belong to the selected branch. Check your branch or contact the committee."), `ALREADY_REGISTERED` (offer "Get my pass back"), `REGISTRATION_CLOSED`, `INVALID_BRANCH`, `DATABASE_SCHEMA_OUTDATED` (503 with `missing` migration ids, also returned by `GET /api/public/config` whenever `schema_ok` is `false`), `SERVER_MISCONFIGURED` (503 on boot/env failure), validation errors. Separate offline vs. server vs. business errors; every error banner displays the friendly text plus `Code` and `Ref` (`requestId`) in small monospace text; backend logs full internal error with `reqId` and never sends internals to the client; never lose typed form data.

S5 Pass persistence & Responsive Geometry: save `{token,name,roll,branch,branch_id,status,eventName}` in `localStorage` AND render the QR client-side so the pass shows OFFLINE. Responsive layout across 320px–768px, landscape, 200% OS font scale, 60-character names, long branch names, and iOS safe-area insets (`min-width: 0`, `overflow-wrap: anywhere`, CSS `clamp()` QR sizing with high-DPI canvas, zero horizontal scroll on `/pass`, waiting, and `/recover`). "Get my pass back" restores via Roll no. + Name matched against `roll_master`.

S6 Gallery tab & Event Photo Drive:
   - "Event Photo Drive" section at the top with two distinct action bars: **"Upload your event photos"** (`upload_drive_url`) and **"Official event photos (download only)"** (`main_drive_url`), opening in a new tab with `rel="noopener noreferrer"`. Any unset link renders as a disabled **"Coming Soon"** card with no `href`. (Replaces the old generic Drive-links list.)
   - Below: grid of admin-uploaded gallery photos (lazy-loaded thumbnails, tap for full-size lightbox).

S7 Photo Booth (lazy route `/booth`, linked from a "Photo Booth" card on `/pass`):
   - Capture with device camera (front/back switch, mirrored preview on front camera, permission-denied help, stops camera tracks immediately on route leave or page background) OR pick an image from device storage (handles EXIF orientation, downscales inputs > 2048 px, revokes object URLs).
   - Choose an active frame overlay (`GET /api/frames`, `200×356` thumbnails shown first, full `1080×1920` transparent WebP/PNG fetched only on selection with `crossOrigin="anonymous"`, plus **"No frame"** option; works even when zero frames are configured, and works offline once frames are cached).
   - Touch/mouse pan and zoom on a fixed **9:16** story composition canvas (`1080×1920`) whose preview uses CSS `aspect-ratio: 9 / 16` and `max-height: ~70dvh` (so Save is reachable without scrolling), **"Save photo"** exports JPEG (`quality = 0.92`, `1080×1920`) via Web Share API (`navigator.share({ files })`) where supported, else `<a download>` + iOS save-to-Photos tip. Student photos are **never** uploaded to or stored on any server.

S8 Announcements: active announcements whose optional `[startsAt, endsAt]` window includes the current time (pinned items first) render as clean plain-text banners on `/landing` and `/home`.

## QR style

Rounded dots, rounded 7×7 corner finder eyes, dark navy (`#1b2a4a`) on white, 4-module quiet zone, centered Goonj logo (~18% width with white halo, bounded load timeout so missing/corrupt logos never block), error correction level H. Content = `"GOONJ:" + pass_token`. Statically bundled `qrcode` encoder (no network chunk dependency), resilient to zero-size initial containers (`ResizeObserver` re-render), browser zoom, and fractional/high `devicePixelRatio`, with automatic fallback to plain square-module QR (and `toDataURL` `<img>` fallback if 2D canvas fails) so a scannable QR always renders. Scaled fluidly via CSS `clamp(180px, 68vw, 280px)` so it never overflows narrow (320 px) screens.

## Admin features (route `/admin`, lazy chunk)

A0 Login, Schema Banner & Dashboard: Admin ID + role Password -> 12h signed `httpOnly` cookie. Header shows `"Logged in as <Name>"`. When `schema_status()` reports missing migrations, Dashboard displays an alert banner `"Database is behind: run migration 00X"` (`GET /api/health` exposes `schema_ok` and `missing` migration ids with zero secrets; `npm run db:check` prints `OK` / `MISSING` + per-migration details; `npm run prod:check` runs a read-only production security and readiness audit). Dashboard shows:
   - **Setup Checklist card** (green/red per item): (1) Event details configured, (2) Active branches added, (3) Roll data uploaded (total + per-branch count summary), (4) Pass limit set, (5) Homepage published, (6) At least one active photo frame, (7) Event Photo Drive links (marked Optional), (8) Registration open.
   - Counters: Registered, Passes issued, Waiting, Attended, Limit; Registration Open/Close toggle; Edit event details (Super); Start new event (Super); Download backup.

A1 "Admin access": list admins (ID, Name, Role, Active, Online-now, Last login); Super Admin adds/deactivates regular admins and rotates common Admin password or Super Admin password independently.

A2 "Students data" & Branch Charts:
   - Chart and student table load independently so an error in one never blocks the other; zero-data states show a clear empty message.
   - Dependency-free accessible **SVG/CSS grouped bar chart** (Registered vs. Attended per branch, sorted by registered descending, exact counts + attendance % labels, colour-blind-safe palette + pattern/labels, `aria-label`s, **"Show as table"** toggle, responsive down to 360 px, auto-refreshes every 30 s ONLY while tab is visible and pauses polling on error + manual Refresh button + "Last updated" timestamp, backed by `GET /api/admin/stats/branches`).
   - Searchable (300 ms debounced) paged Registered & Attended tables + `.csv` and `.docx` exports (showing branch name from `branches`).

A3 "QR data": Pass limit increase (Super Admin), Waiting list single/bulk approval, Roll Master table with `Branch` column + branch filter + search, single-roll add/delete with required branch dropdown, unified `.csv`/`.xlsx` Roll Master bulk upload (reusing the exact `Branches` parser, column mapper, preview, and batched import wizard with a branch selector — nothing creates `roll_master` rows without a `branch_id`), and single-pass reset.

A4 "Add" (Gallery photos): client-side WebP compression (400 px thumb + 1280 px full, <= 200 KB), toggle **"Show on homepage"** per photo, delete photo. Generic Drive link creation removed (superseded by A10 Photo Drive); any pre-existing legacy `kind='link'` rows are displayed once in a read-only "Deprecated legacy links" box so admins can copy them into Photo Drive without silent data loss.

A5 "Approve" (gate scanner): rear camera QR scan + torch toggle + manual roll search. Student card displays name, roll no., canonical branch name (and `year`/`section` from `roll_master` when available), and status. Big green `APPROVE ENTRY` button; red `ALREADY ENTERED` (with time + admin name), `NOT CONFIRMED`, `INVALID QR` banners.

A6 "Logs": paginated searchable audit log of every admin write.

A7 Event lifecycle (Super Admin): Edit active event details (`name, event_date, venue`) and atomic Start new event.

A8 "Branches" & Branch-wise Student Data:
   - Single source of truth for branches (Super Admin: add, rename, reorder, activate/deactivate).
   - One card per branch showing `{ in_master, registered, attended }` counts and actions: **Upload CSV/XLSX**, **Download CSV template**, **View students** (paged/searchable list of `roll_no, name, year, section`), and **Delete branch data** (Super Admin, warns with count of already-registered students whose passes remain untouched).
   - Browser upload wizard (on-demand `read-excel-file` chunk for `.xlsx` + built-in RFC-4180 parser for `.csv`): file select (<= 5,000 rows/file) -> header auto-detect & column mapping (`roll_no` and `name` required; `year` and `section` optional; remaining columns stored in server-only `extra` jsonb) -> client validation & preview (`valid`, `invalid` matching Excel's scientific-notation format `^\d+(\.\d+)?[eE]\+\d+$` such as `1.23E+11` while accepting valid rolls like `21E045`, `duplicate-in-file`) -> batched server import (`<= 500` rows/request with multi-batch progress bar and per-batch retry without duplicating earlier batches) -> session-finalized `replace` mode (`import_id` tagging + finalize step that removes untagged rows except registered rolls, reporting `kept_registered`) -> conflict report (`conflicts[]` for rolls belonging to another branch, never moved unless Super Admin checks the unchecked-by-default force-move option with affected-student warning) -> downloadable CSV result report, immediately refreshing branch cards, Dashboard, and chart counters.

A9 "Photo frames" (Super Admin): manage up to 12 Photo Booth overlays: add, replace in-place (same `id`, increments `version`, cache-busted public URL), remove (typed confirmation), reorder, active/inactive toggle, **"Show safe zone"** preview toggle (highlighting 250 px top & 250 px bottom Story/Status UI bars + 50 px side margins), and a **downloadable `1080×1920` template PNG**. Client validates PNG/WebP with alpha channel, **9:16** aspect ratio (tolerance ±1%, e.g. `1080×1918` passes and is resized to exact `1080×1920`), width >= 1080 px, converts in browser to `1080×1920` WebP (<= 350 KB, within 512 KB bucket limit) + `200×356` WebP thumbnail (<= 20 KB), uploads via signed URLs to `frames` bucket.

A10 "Photo Drive" (all admins): configure `upload_drive_url` and `main_drive_url` on the active event (add, update, replace, clear), HTTPS-only allow-listed to `drive.google.com` and `docs.google.com`, with a **"Test link"** button and read-only view of any deprecated legacy Drive links from `gallery_items`.

A11 "Homepage" (all admins edit/publish; Super Admin revert/reset): structured form per section (`hero`, `event`, `announcements` max 10, `timeline` max 20, `about`, `contact`, `footer`, plus shortcut/preview of gallery photos flagged `show_on_homepage`), **live preview** rendering the real `Landing` component with draft state, **Save & Publish**, revision history list (last 20 revisions) with **Revert** (Super Admin), and **Reset to defaults** (Super Admin, typed confirmation).

A12 "Guide": in-app reference (`frontend/src/content/guide.js`, mirrored in `docs/GUIDE.md`) listing every code, admin-panel, and operational setting (`WHAT`, `WHERE`, `WHO`, `REDEPLOY?`).

## Data model (Postgres; RLS ENABLED on every table with NO policies, service_role grants only)

events(id, name, event_date, venue, pass_limit int, registration_open bool, is_active bool, upload_drive_url text null, main_drive_url text null, created_at)

branches(id, name UNIQUE, sort int, active bool)

roll_master(event_id FK, roll_no, name null, branch_id FK branches(id) not-null-for-new-rows, year text null, section text null, extra jsonb default '{}', import_id text null, PK(event_id, roll_no)) -- indexes (event_id, branch_id), (event_id, branch_id, roll_no)

registrations(id uuid PK, event_id FK, name, branch text, branch_id FK branches(id) null, roll_no, pass_token UNIQUE, status ('confirmed'|'waiting'), created_at, approved_by null, approved_at null, attended_at null, attended_by null, UNIQUE(event_id, roll_no)) -- indexes (pass_token), (event_id, status, created_at), (event_id, attended_at), (event_id, branch_id)

admins(id text PK, name, is_super bool, active bool, created_at, last_login, last_seen)

settings(key PK, value) -- `admin_password_hash`, `super_password_hash`, `admin_pwd_version`, `super_pwd_version`

admin_logins(id, admin_id, ip, user_agent, at)

login_attempts(ip, admin_id, fails, window_start, PK(ip, admin_id))

gallery_items(id, kind ('photo'|'link'), title, thumb_path, full_path, url, sort, show_on_homepage bool default false, deprecated bool default false, created_at)

photo_frames(id, name, frame_path, thumb_path, version int default 1, sort int default 0, active bool default true, updated_by text null, created_at, updated_at)

site_content(event_id PK FK events(id), content jsonb, version int default 1, updated_by text, updated_at)

site_content_revisions(id PK, event_id FK events(id), version int, content jsonb, saved_by text, saved_at, UNIQUE(event_id, version))

audit_log(id, at, admin_id, admin_name, action, detail jsonb)

recover_attempts(roll_no, event_id, fails, window_start, PK(roll_no, event_id))

import_sessions(import_id PK, event_id FK events(id), branch_id FK branches(id), expected_rows int check > 0, batches_received int default 0, rows_tagged int default 0, status ('open'|'finalized'), created_at, finalized_at null) -- index (event_id, branch_id, created_at desc)

Storage buckets:
- `gallery`: public read, no anon write, 256 KiB max, `image/webp, image/jpeg, image/png`.
- `frames`: public read, no anon write, 512 KiB max, `image/webp, image/png`.

## Business rules

R1–R10 unchanged in spirit, with R2 & R10 extended by R11–R16 below:

R1 `roll_no` normalized everywhere: trim, remove inner spaces, UPPERCASE (`^[A-Z0-9]{3,12}$`). Excel scientific-notation strings (`^\d+(\.\d+)?[eE]\+\d+$`, e.g. `1.23E+11`) are rejected at import time in both browser and SQL while valid alphanumeric rolls like `21E045` are accepted.

R2 `register_student` is ONE atomic Postgres RPC: check `registration_open` -> validate branch is active in `branches` -> check roll exists in `roll_master` else `ROLL_NOT_FOUND` -> check `roll_master.branch_id` matches chosen branch (when `roll_master.branch_id` is set) else `ROLL_BRANCH_MISMATCH` -> check not already registered else `ALREADY_REGISTERED` -> lock event row (`FOR UPDATE`) -> count confirmed -> `'confirmed'` if `< pass_limit` else `'waiting'` -> insert copying `branch_id` and canonical branch name with 128-bit random `pass_token`.

R3 QR content = `"GOONJ:" + pass_token`. NEVER the roll number.

R4 Admin approve of waiting student = status `confirmed` (override limit), logged.

R5 `mark_attended` is atomic (`UPDATE ... WHERE pass_token = p_token AND status = 'confirmed' AND attended_at IS NULL`) and writes **exactly one** `MARK_ATTENDED` audit row (in the RPC only, never duplicated in Express).

R6 `recover_pass(roll, name)`: case/whitespace-insensitive name match against `roll_master`, max 5 wrong attempts per roll per 15 min.

R7 Admin login: persistent DB rate-limit 5 failures / 15 min per `(IP + ID)`; regular vs. Super passwords strictly separated and session-versioned.

R8 Every admin write is recorded in `audit_log`.

R9 Public endpoints must NOT rate-limit per IP.

R10 Role permissions follow the Permission Matrix above.

R11 Single source of truth for branches: `branches` is the authoritative table. `roll_master.branch_id` and `registrations.branch_id` reference `branches(id)`. `roll_master.extra` JSONB is strictly server/admin-only and must NEVER be returned by any public endpoint.

R12 Branch batch import (`import_branch_rolls` + `finalize_branch_import` RPCs, <= 500 rows/call): transactional per batch, requiring a valid `branch_id`. Conflicting rolls under another branch are reported in `conflicts[]` and NEVER moved silently (only a Super Admin passing explicit `force_move = true` may reassign them, updating matching registrations). Legacy single-call `'replace'` mode is removed; all replacements operate as tracked `import_sessions` (`replace_batch:<import_id>:<expected_rows>`): `expected_rows` equals the total non-duplicate candidate rows in the file (never subtracting invalid rows or unmoved cross-branch conflicts), and each batch merges, tags valid non-conflicting rows with `import_id`, and updates `import_sessions(batches_received, rows_tagged)`. `finalize_branch_import` locks the session row and REFUSES (`422 VALIDATION_ERROR`, `reason: 'IMPORT_SESSION_INCOMPLETE'`) unless the session exists, is `'open'`, `expected_rows > 0`, and rows tagged with `import_id` in `roll_master` equal `expected_rows` (so any invalid row or unmoved conflicting row causes `finalize_branch_import` to refuse and delete zero existing rows, with a clear UI refusal message); when valid, it marks the session `'finalized'`, removes untagged rows of that branch **except** rows with a matching registration in `registrations` (preserving `roll_master.name` for `recover_pass` and returning `kept_registered`), and logs `FINALIZE_BRANCH_REPLACE`. A second call on an already-finalized session is an idempotent no-op (`already_finalized: true`, zero deletes, zero duplicate audit rows); an abandoned or incomplete session destroys nothing. `clear_branch_rolls` likewise preserves registered `roll_master` rows and reports `kept_registered`.

R13 Branch statistics (`get_branch_stats` RPC): computed in one aggregate query; sums across branches (plus any legacy unassigned bucket) must equal Dashboard event counters (`registered`, `confirmed`, `waiting`, `attended`).

R14 Photo Booth privacy & frame limits: student photos stay 100% client-side (never uploaded or logged). Maximum 12 rows in `photo_frames`. Replacing a frame bumps `version` and appends `?v=<version>` (or versioned object path) so CDN and Workbox serve the new asset cleanly.

R15 Event Photo Drive allow-list: `upload_drive_url` and `main_drive_url` accept only `https://` URLs whose hostname is `drive.google.com` or `docs.google.com` (or `null` to clear). Legacy `gallery_items` rows with `kind = 'link'` are marked `deprecated = true` (never silently deleted).

R16 Homepage CMS (`site_content`): plain text only (no raw HTML, no `dangerouslySetInnerHTML`), strict zod length limits, `https://` URLs only, max 10 announcements, max 20 timeline entries. `publish_site_content` locks the `events` row (`FOR UPDATE`) before computing `version + 1` so concurrent publishes serialize cleanly without version collisions, records a snapshot in `site_content_revisions`, and prunes revisions beyond the latest 20 per event. `GET /api/public/site` sends `Cache-Control: public, s-maxage=30, stale-while-revalidate=300`.

R17 Schema & Security Audit RPCs (`schema_status` + `prod_readiness_audit`): `schema_status()` checks every table privilege one privilege at a time (`has_table_privilege` per privilege, never a comma list), verifies all 15 public tables, both storage buckets, and all application function signatures against `001`-`009`, and returns both top-level `missing` migration IDs and per-migration `missing` object/privilege lists. `prod_readiness_audit()` performs a strictly read-only catalog inspection of RLS, policy counts, function grants, table grants, and storage buckets for `npm run prod:check`.
