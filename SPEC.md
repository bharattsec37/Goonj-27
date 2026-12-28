# PROJECT: Goonj Pass, QR entry-pass PWA for a college cultural fest

## Goal

Replace physical passes. Students register in an installable PWA and get a QR pass. Admins scan the QR at the gate and mark attendance. Future batches must reuse it with ZERO code changes (only data changes). Next year's maintainer may be a beginner.

## Non-negotiables

1. Simple, old-school, boring UX. Big buttons, plain English labels, no animations, no fancy UI libraries. Anyone should operate it without training.
2. 400-500 students at the same time must stay smooth. No crash, no lag.
3. Everything must run on FREE tiers only: Vercel Hobby, Supabase Free, GitHub. No paid service. No paid API.
4. PWA budget: app-shell precache <= 3 MB; total installed cache <= 15 MB. No heavy deps (no moment, lodash, MUI, bootstrap). Admin code lazy-loaded as a separate chunk. System font stack only.
5. Reliability over features. Every write validated on the server, atomic, idempotent.
6. Handover-ready: README.md, .env.example, supabase migrations, RUNBOOK.md.

## Fixed stack (do not change)

Vite + React (JavaScript, no TypeScript), react-router, plain CSS with CSS variables, vite-plugin-pwa (Workbox), qr-code-styling OR qrcode for styled QR (pick the smaller one that supports rounded dots and a center logo), qr-scanner (scan), Express backend on Node 22 LTS deployed on Vercel (region bom1), Supabase Postgres (Mumbai) accessed ONLY via supabase-js with the service-role key in server code ONLY, zod, bcryptjs, jose (JWT), docx (generate .docx on the server).

## Users

A) Student/audience (no login).

B) Admin (login). Super Admin = admin with is_super=true.

## Student features

S1 Landing page (browser, not installed): hero, previous event photos (static from /public/photos), upcoming event timeline (src/content/landing.js), a big "Grab your pass" button. Android/Chrome: use beforeinstallprompt. iPhone: show 3-step Share -> Add to Home Screen instructions. In-app browsers (Instagram, WhatsApp, Facebook): show "Open in Chrome/Safari". Install is RECOMMENDED, never mandatory: the form must also work in a normal browser.

S2 When opened as installed app (display-mode standalone or navigator.standalone): skip landing; show Home with two tabs: "Audience" and "Gallery". Small admin icon in a top corner.

S3 Audience tab: a few photos, venue address, and the registration form with exactly these fields:

   - Name (text)

   - Branch (dropdown from DB table branches)

   - Roll no. (text) with a notice right beside it: "Type full roll no. as mentioned in your ID card" and a light placeholder "e.g. 123456". Roll numbers are 6 or 7 characters, so DO NOT hardcode a length. Accept letters and digits, 3 to 12 characters.

   - NO PIN field.

   - Button "Generate your pass"

S4 On submit the server validates and returns a status:

   confirmed -> show QR pass (name, roll no., branch, big styled QR).

   waiting -> "Limit reached. Your request is sent to the committee for approval." The app re-checks status when opened and every ~45 seconds (random jitter) ONLY while this screen is visible.

   errors -> ROLL_NOT_FOUND ("Roll no. not found. Check your ID card or contact the committee."), ALREADY_REGISTERED (offer "Get my pass back"), REGISTRATION_CLOSED, validation errors. Never show raw errors.

S5 Pass persistence: save {token,name,roll,branch,status} in localStorage AND render the QR client-side from the token so the pass shows OFFLINE. If local data is lost (reinstall or cleared data), "Get my pass back" asks Roll no. + Name and restores the pass from the server ONLY if both match the roll master record (name compare ignores case and extra spaces). If the master list has no names, show "Contact the committee desk to reset your pass" and let an admin do a reset from the admin panel.

S6 Gallery tab: grid of photos (thumbnails, lazy loaded, tap to enlarge) and a list of Google Drive links (open in new tab). Content comes from DB, managed by admins.

## QR style

QR must look unique and branded, NOT the plain black-and-white default: rounded dots, rounded corner eyes, dark navy or dark maroon dots on a WHITE background, small Goonj logo in the center, error correction level H so the logo does not break scanning. Keep a quiet zone (white margin). QR content = "GOONJ:" + pass_token. Must scan reliably from a cracked or low-brightness phone screen; test with the scanner in Part 4.

## Admin features (route /admin, lazy chunk)

A0 Login: Admin ID + common Password. On success a signed httpOnly cookie (12h). Panel top shows "Logged in as <Name>". Dashboard counters: Registered, Passes issued, Waiting, Attended, Limit.

A1 "Admin access": table of admin IDs with Name, Active, Last login, Online-now (last seen under 10 min). Super Admin can add regular admin IDs (ID + Name), remove (deactivate) IDs, change the common regular-admin password, and change the separate Super Admin password. All regular admins share the common admin password; Super Admins authenticate with a separate Super Admin password and are created only through the provisioning script.

A2 "Students data": (a) Registered students: searchable paged table + Download .docx (also CSV). (b) Attended students: same, with attended time and "entered by" admin name.

A3 "QR data": (a) Limit setting (e.g. 1000) with "Increase limit" any time. Only the first N passes get QR; the rest become waiting. (b) Waiting list in registration order; per row "Approve" button, plus select multiple and "Approve selected". (c) Roll master list (allowed roll numbers, optional names): search, add one, bulk upload via CSV or paste, delete one, delete all (typed confirmation). Registration works only if roll no. exists here. (d) "Reset pass" for a student (admin only) so a student who lost their pass can register the device again.

A4 "Add": gallery manager. Upload photos (compress client-side to WebP: thumb 400px and full 1280px, target <= 200 KB) and delete; add/remove Drive links (title + https URL; only https://drive.google.com or https://docs.google.com allowed).

A5 "Approve" (scanner): opens camera, scans QR, shows student card (name, roll, branch, status). Big green "APPROVE ENTRY" button marks attended. Red banners: ALREADY ENTERED (with time + admin name), NOT CONFIRMED (waiting), INVALID QR. Manual "Search by roll no." fallback.

A6 "Logs": audit log (time, admin name, action, detail) readable by all admins.

A7 Super Admin only: "Start new event" (name, date, venue, limit) which makes a fresh active event; old data stays archived and exportable.

## Data model (Postgres; RLS ENABLED on every table with NO policies, so the browser never reaches the DB directly)

events(id, name, event_date, venue, pass_limit int, registration_open bool, is_active bool, created_at)

branches(id, name, sort)

roll_master(event_id, roll_no, name null, UNIQUE(event_id, roll_no))

registrations(id uuid, event_id, name, branch, roll_no, pass_token UNIQUE, status ('confirmed'|'waiting'), created_at, approved_by null, approved_at null, attended_at null, attended_by null, UNIQUE(event_id, roll_no))

admins(id text PK, name, is_super bool, active bool, created_at, last_login, last_seen)

settings(key PK, value)  -- bcrypt hash of common admin password

admin_logins(id, admin_id, ip, user_agent, at)

gallery_items(id, kind ('photo'|'link'), title, thumb_path, full_path, url, sort, created_at)

audit_log(id, at, admin_id, admin_name, action, detail jsonb)

recover_attempts(roll_no, event_id, fails, window_start)

Indexes on registrations(pass_token), (event_id, status, created_at), (event_id, attended_at).

## Business rules

R1 roll_no normalized everywhere: trim, remove inner spaces, UPPERCASE.

R2 register_student is ONE Postgres function (RPC) in a transaction: check registration_open -> roll exists in roll_master else ROLL_NOT_FOUND -> not already registered else ALREADY_REGISTERED -> lock the event row (FOR UPDATE) -> count confirmed -> status = confirmed if count < pass_limit else waiting -> insert with random 128-bit pass_token. Exactly the limit under 600 parallel requests. No duplicates ever.

R3 QR content = "GOONJ:" + pass_token. NEVER the roll number.

R4 Admin approve of waiting student = status confirmed (override limit), logged.

R5 mark_attended is atomic: UPDATE ... WHERE token matches AND status='confirmed' AND attended_at IS NULL. If 0 rows, return the reason (already entered / waiting / invalid).

R6 recover_pass(roll, name): compare normalized name with roll_master name. Max 5 wrong attempts per roll per 15 minutes, then lock with a clear message. If the master has no name for that roll, refuse and tell the student to contact the desk.

R7 Admin login: ID must exist and be active, password bcrypt-checked against settings; rate-limit 5 failures / 15 min per (IP + ID). Update last_login, insert admin_logins.

R8 Every admin write is recorded in audit_log.

R9 Public endpoints must NOT rate-limit per IP (college WiFi shares one IP).

R10 Only Super Admin can add/remove regular admins, change the common admin password or the separate Super Admin password, increase the pass limit, edit event details, manage branches, or start a new event.

## Security

Service-role key only in Vercel env. httpOnly + Secure + SameSite=Strict cookies. zod on every endpoint. Security headers + CSP in vercel.json. Admin API checks the JWT and the admin's active flag on EVERY request. Photo upload via short-lived signed upload URLs. No secrets in git; .env.example only.

## Performance

Vercel functions region bom1, Supabase region Mumbai. Static assets CDN-cacheable. Paginate every admin list (50/page). No realtime subscriptions. Indexed queries only. Waiting-status polling jittered and only while visible. A daily cron pings /api/health so the free Supabase project never pauses.

## PWA

manifest (name, short_name, icons 192/512/maskable, display standalone, theme color), Workbox precache for the shell only, runtime cache for gallery images (maxEntries 60, 30 days), network-first for API, NO caching of admin API. Update flow: small "New version available, tap to update" bar; never auto-reload while a pass is on screen.

## Definition of done (every part)

Build passes with no warnings, no console errors, mobile-first (360px), tap friendly, works on slow 3G, README updated, short manual test steps written.
