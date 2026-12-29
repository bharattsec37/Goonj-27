# AUDIT â€” Goonj Pass (Phase 0, no code changed)

Audited commit: `c669948` (main). Date: 2026-12-28.
Method: read SPEC.md, PROGRESS.md, README.md, docs/*, every file in `api/`, `src/`, `scripts/`, `supabase/migrations/001_init.sql`, `vite.config.js`, `vercel.json`; ran build + size check + dry-run load test; scanned git for committed secrets; checked current Vercel / Supabase / Workbox docs.

Legend. **PASS** = correct. **PARTIAL** = works but violates SPEC in some respect or is unproven. **FAIL** = missing or broken.
Proof column: `build` = ran by me, `code` = read the code only, `none` = nothing proves it yet.

---

## 0. Honest status of earlier work (read first)

| # | Fact |
|---|---|
| H1 | In the previous session I added `api/_lib/local-db.js` (a mock database used whenever Supabase env vars are missing) and a `?__route=` query rewrite in `vercel.json`. These are exactly D3 and D6 below. They are my regressions and will be removed. |
| H2 | The "all tests passed" output I showed earlier (`admin-auth-test`, `concurrency-test`) ran against that mock. **It is not evidence** that the SQL functions, RLS or real concurrency work. Treat the system as never having been tested against a real database. |
| H3 | The claim that the Vercel deployment is fixed was verified only locally. Nothing was verified on Vercel itself. |
| H4 | The live site `https://goonj-27.vercel.app` could not be probed: the sandbox proxy returned `403 Request to GET /api/health on goonj-27.vercel.app not allowed by policy`. I did not try to get around that. Live behaviour is therefore **unverified**; I need you to run a smoke script and paste the output (see Risks). |

## 1. Commands actually run in this phase

| Command | Result |
|---|---|
| `npm run build` | OK, 136 modules, PWA precache 11 entries / 77.47 KiB |
| `node scripts/check-bundle-size.mjs` | OK, precache 0.34 MB (limit 3 MB), admin chunk split |
| `DRY_RUN=1 node scripts/load-test.js` | "passes" but is **simulated latency (`setTimeout`), no HTTP**. Proves nothing. Reported as NOT RUN. |
| `npm audit --omit=dev` | NOT RUN: `403 ... not allowed by policy` from the registry audit endpoint. Dependency CVE status unknown. |
| `git grep` for JWT / `sb_secret_` / service-role patterns, `git log -- .env` | No matches, `.env` never committed. PASS. |
| `scripts/concurrency-test.mjs`, `admin-auth-test.mjs` against a real DB | NOT RUN: no Supabase project / credentials available in this environment. |
| Lighthouse, Playwright | NOT RUN (not installed yet). |

---

## 2. SPEC.md checklist

### Non-negotiables

| Item | Status | Proof | Evidence / gap |
|---|---|---|---|
| 1 Simple boring UX | PASS | code | Plain CSS, big buttons (`src/styles.css`, pages) |
| 2 400-500 concurrent | PARTIAL | none | Design is sound (single RPC, row lock) but never run against a real DB. Login rate limit is per-instance memory (N2). |
| 3 Free tiers only | PASS | code | Vercel Hobby, Supabase, GitHub. Note: Node 20 is end-of-life on Vercel (see Decisions, Q4). |
| 4 PWA budget, lazy admin, no heavy deps | PASS | build | 0.34 MB precache, `admin-*.js` separate chunk |
| 5 Reliability: server validation, atomic, idempotent | PARTIAL | code | RPCs atomic; `start new event` is not (N8); branch not validated (N9) |
| 6 Handover-ready | PARTIAL | code | README/.env.example/migrations/RUNBOOK exist but are stale (N16), no password bootstrap (D4), no restore script (N21) |

### Student features

| Item | Status | Proof | Evidence / gap |
|---|---|---|---|
| S1 Landing | PARTIAL | code | `src/pages/Landing.jsx` complete (install prompt, iOS steps, in-app warning). `landing.photos` is empty, text "Your College Cultural Fest" and "Goonj 2025" hardcoded (N7). |
| S2 Standalone skips landing, Home tabs, admin icon | PARTIAL | code | `App.jsx` RootRedirect + `Home.jsx` âš™ link OK. Broken in practice by D1. |
| S3 Audience form (fields, notice, placeholder) | PASS | code | `Audience.jsx`. Branch not re-validated server-side (N9). |
| S4 Statuses / errors / polling 35-55 s only when visible | PASS | code | `PassScreen.jsx`, `Audience.jsx` ERROR_MESSAGES. Generic network text wrongly shown for server errors (D2). |
| S5 Pass persistence, offline QR, recover | PARTIAL | code | localStorage + client QR OK. Offline reload of `/pass` fails because of D1. Recovery enumerates rolls (N6). |
| S6 Gallery tab | PARTIAL | code | `Gallery.jsx` OK; storage bucket not created by any migration (N10). |
| QR style (rounded, logo, level H, quiet zone, navy on white) | PARTIAL | code | `src/lib/pass.js`: rounded dots, level H, logo 20 %. Finder "eyes" are not drawn as distinct rounded eyes. **Scannability never tested.** |

### Admin features

| Item | Status | Proof | Evidence / gap |
|---|---|---|---|
| A0 Login, cookie 12 h, header name, counters | PARTIAL | code | Works by reading; first login impossible (D4); not exercised on a real DB (D5) |
| A1 Admin access table, add/remove, change password | PARTIAL | code | `AdminAccess.jsx`, `api/_routes/admin/admins.js`. Can deactivate the last Super Admin (N19). "Remove" never really removes (deactivate only, matches SPEC). |
| A2 Students data + docx/csv, attended "entered by" name | PARTIAL | code | `attended_by` stores admin **id**, not name (N13). CSV escaping bug (N5). 2000-row silent cap. |
| A3 Limit, waiting, roll master, reset pass | PARTIAL | code | All present. Limit increase restricted to super (SPEC silent). `reset_pass` OK. |
| A4 Gallery manager | PARTIAL | code | Client WebP compression present; bucket missing (N10); DB row inserted before upload succeeds. |
| A5 Scanner | PARTIAL | code | Camera restart bug (N12), manual fallback present. Never run in a browser/real camera. |
| A6 Logs | PASS | code | `Logs.jsx`, `audit.js`. Search has filter-injection issue (N4). |
| A7 Start new event | PARTIAL | code | UI + API exist; not atomic, no single-active constraint (N8). No "edit event details" and no branches manager (required by you). |

### Business rules

| Rule | Status | Proof | Evidence / gap |
|---|---|---|---|
| R1 roll normalization everywhere | PARTIAL | code | zod + `normalize_roll()` match. No DB CHECK that stored `roll_no` is normalized. |
| R2 `register_student` atomic, exactly limit | PARTIAL | code | Locks event row, counts, inserts, handles `unique_violation`. Correct by reading; **never run concurrently**. |
| R3 QR = `GOONJ:`+token, never roll | PASS | code | `pass.js`, token = 16 random bytes hex |
| R4 Approve overrides limit, logged | PASS | code | `approve_waiting` writes audit_log |
| R5 `mark_attended` atomic with reasons | PASS | code | Conditional UPDATE + row_count check. (My last-session `scan.js` lookup bypasses `lookup_pass` and reads the table directly; will move to repository.) |
| R6 recover: 5 wrong / 15 min, no-name refusal | PARTIAL | code | Implemented. Unknown rolls are not counted and return a distinct code (N6). Lock check not under row lock when no row exists yet. |
| R7 admin login rate limit 5 / 15 min per IP+ID | PARTIAL | code | In-memory `Map` (`api/_lib/auth.js`); resets on every cold start and is per instance, so not enforceable on serverless (N2). |
| R8 every admin write audited | PASS | code | Verified per endpoint: admins, event, gallery, roll-master, qr (via RPC), login/logout |
| R9 no per-IP limit on public endpoints | PASS | code | No limiter on register/recover/status |
| R10 only Super: add/remove admins, password, new event | PASS | code | Checked inline in handlers. You are adding a separate Super password (see Q2). |

### Security / Performance / PWA / Done

| Item | Status | Proof | Evidence / gap |
|---|---|---|---|
| Service-role key server only | PASS | code | `api/_lib/db.js`; no `VITE_` secret. `VITE_SUPABASE_URL` is host only. |
| Cookie httpOnly Secure SameSite=Strict | PASS | code | `auth.js` (Secure omitted on plain HTTP, only for the local-dev path I added) |
| Zod on every endpoint | PARTIAL | code | Missing/loose: `PATCH admins` body, `roll-master` DELETE `roll_no`, `gallery` `kind` branch, `scan` dispatch by hand |
| Security headers + CSP | PASS | code | `vercel.json`. Needs retest after restructure. |
| Admin JWT + active flag every request | PASS | code | `requireAdmin` re-queries `admins` each call |
| Signed upload URLs | PASS | code | `createSignedUploadUrl` |
| No secrets in git | PASS | build | scan above |
| Perf: region bom1, paginate, no realtime | PASS | code | |
| Daily cron `/api/health` | PARTIAL | code | In `vercel.json`. Hobby = once per day (docs confirm). `CRON_SECRET` is documented but never checked (N14). |
| PWA manifest, update flow, no admin API caching | PARTIAL | code | Update bar OK. Offline fallback broken (D1); runtime caching rule never matches (N11). |
| Definition of done: README/manual tests | PARTIAL | code | PROGRESS.md and SETUP.md stale (N16) |

---

## 3. Backend checklist

| Item | Status | Proof | Notes |
|---|---|---|---|
| Tables (10) | PASS | code | All present in `001_init.sql` |
| Indexes | PARTIAL | code | Spec indexes present. Missing: partial unique index "one active event", index for login-attempt lookups. |
| Constraints | PARTIAL | code | Missing CHECK for normalized roll, name/branch length, `settings` value non-placeholder, `pass_limit` lower bound OK. |
| RLS on all tables, no policies | PASS | code | 10 `enable row level security` |
| **Function EXECUTE privileges** | **FAIL** | code | No `REVOKE`/`GRANT` anywhere. See N1. |
| Atomic functions (7) exist | PASS | code | `register_student, recover_pass, approve_waiting, mark_attended, lookup_pass, set_pass_limit, reset_pass` |
| Missing function | FAIL | code | `start_new_event` (deactivate + insert) must be one transaction |
| Zod + consistent errors + HTTP codes | PARTIAL | code | `errBody` shape consistent; codes mostly right. Unexpected errors can leak `error.message` (`admins.js`, `qr.js`, `roll-master.js`, `gallery.js` return raw `error.message`, `health.js` too). |
| Auth / authorization middleware | PASS | code | `requireAdmin`, `requireSuper` (the latter unused; super checks are inline and duplicated) |
| Audit logging | PASS | code | see R8 |
| Admin auth: ID + name + common password + Super + cookie + expiry + active check | PARTIAL | code | All present; rate limit weak (N2); sessions outlive password change (N3); no separate Super password (new requirement) |

## 4. Security review

| Area | Finding | Severity |
|---|---|---|
| Privilege escalation via RPC | **N1.** All `SECURITY DEFINER` functions keep Postgres' default `EXECUTE` for `PUBLIC`. Supabase exposes `public` functions at `/rest/v1/rpc/*` to the `anon` role (confirmed in Supabase docs). Anyone holding the project's anon key could call `mark_attended`, `approve_waiting`, `reset_pass`, `set_pass_limit` with a forged `p_admin_id`, bypassing every backend check. RLS does not help (definer functions bypass it). Fix: `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated; GRANT ... TO service_role` plus `ALTER DEFAULT PRIVILEGES`. | **High** |
| SQL injection | No string-built SQL. Parameterised via supabase-js/RPC. PASS. | - |
| PostgREST filter injection | **N4.** `q` is interpolated into `.or("name.ilike.%q%,...")` in `students.js` and `audit.js`. A `,` or `)` in `q` changes the filter. Admin-only, so low impact. Fix: escape or use separate `.ilike` calls. | Low |
| Auth bypass | `requireAdmin` correct. Super checks inline: easy to forget on new routes â†’ centralise as `requireSuper`. | Low |
| Brute force | **N2** in-memory limiter, **N6** recovery oracle. | Medium |
| Session invalidation | **N3.** JWT has no password-version claim; changing the password does not kill existing 12 h sessions. | Medium |
| Credential exposure | No secrets in git. `health.js` returns raw DB error text to the public. Backup JSON contains every `pass_token` (entry secrets) â†’ must be labelled sensitive (N21). | Medium |
| CSV / DOCX export | **N5.** Quotes not escaped, cells beginning `= + - @` are executable in Excel (formula injection). | Medium |
| Recovery abuse | Anyone who knows a classmate's roll no. and name can take their pass (SPEC S5 accepts this). Mitigations: uniform error responses, count unknown-roll attempts, admin reset audit. Document as accepted risk. | Medium (spec) |
| QR token security | 128-bit random from `gen_random_bytes`, unique index, never contains roll. PASS. `lookup_pass` returns name/roll/branch to a token holder only. | - |
| Uploads | Signed URL allows any content type to the bucket; only client enforces WebP/size. Set bucket `allowed_mime_types` and `file_size_limit`. | Low |
| Login timing | Unknown ID returns before bcrypt (user enumeration by timing). | Low |
| Dependencies | `npm audit` could not run (policy). Unknown. | ? |

---

## 5. Defects

### Confirmed from your list

| ID | Verified? | Evidence | Fix |
|---|---|---|---|
| D1 | Yes (code). Browser reproduction deferred to Playwright, written first so it fails before the fix. | `vite.config.js`: `navigateFallback: '/offline.html'`; `offline.html` is precached, so every navigation not already precached gets it while online. | `navigateFallback: '/index.html'`, `/api/` denylisted, shell works offline alone, `offline.html` deleted. |
| D2 | Yes | `src/lib/api.js`: `catch` returns `NETWORK_ERROR` for any throw; non-JSON responses collapse. (I made it slightly worse last session by mapping bad bodies to `INVALID_RESPONSE` without distinguishing.) | Three classes: offline (`navigator.onLine === false` or fetch `TypeError`), server (HTTP 5xx / non-JSON: friendly text + code + retry), business (existing). Forms keep typed values. |
| D3 | Yes | `api/_lib/db.js` `isLocalMockMode()`, `api/_lib/local-db.js` (mine). | Delete both. `backend/src/config/env.js` validates env with zod at boot and exits. Test double only in `backend/test/` via dependency injection (`createApp({ repositories })`). |
| D4 | Yes | Migration seeds `'$REPLACE_WITH_BCRYPT_HASH'`; nothing replaces it. | `backend/scripts/provision-admins.js` (+ interactive `set-admin-password.mjs`). |
| D5 | Not yet exercised | Code reads fine but nothing was run against a real DB. The admin icon exists only on `Home` and D1 hides it. | Playwright admin flow + manual list. |
| D6 | Yes | `api/index.js` + `vercel.json` `?__route=$1`. | Root `api/index.js` becomes a one-line shim re-exporting the Express app. Query-route only if the preview test proves needed. |

### New defects found

| ID | Sev | Finding | Fix |
|---|---|---|---|
| N1 | High | RPC EXECUTE grants (section 4) | migration `002_hardening.sql` |
| N2 | Med | Login limiter in memory | Persist failures in DB (`login_attempts`), check in a function |
| N3 | Med | Sessions survive password change | Store `pwd_version` per role in `settings`; put in JWT; compare on every request |
| N4 | Low | Filter injection in `q` | Sanitise / separate filters |
| N5 | Med | CSV escaping + formula injection; 2000-row silent cap | RFC4180 writer, prefix `'` on risky cells, paginate or fail loudly |
| N6 | Med | Roll enumeration in recovery | Same response for unknown roll and wrong name; count both |
| N7 | Med | "Goonj 2025 Â· Around the World", "Your College Cultural Fest" hardcoded â†’ breaks "zero code changes" | Read from `/api/public/config` event name + `landing.js` |
| N8 | Med | New-event is two statements, no single-active constraint | `start_new_event` RPC + partial unique index |
| N9 | Med | Branch not validated; no `active`, no manager; no edit-event | Add `branches.active`, validate in `register_student`, new admin endpoints (see plan) |
| N10 | Med | `gallery` bucket never created; DB row inserted before upload; no MIME/size enforcement | Create bucket in migration (public read, mime + size limits); insert row after confirmed upload via second call |
| N11 | Low | Workbox `urlPattern` RegExp anchored with `^\/` never matches `url.href` (Workbox docs), so API/photo/gallery runtime caching is dead | Function matchers (`sameOrigin && url.pathname...`) |
| N12 | Med | `Scanner.jsx`: scanning effect depends on `handleScanResult`, which depends on `processing`; the camera is torn down and restarted whenever `processing` flips | Refs for volatile state; stable callback. Verify in browser. |
| N13 | Low | `attended_by` = admin id; UI/exports say "entered by" and SPEC wants name | Store id, join name in query |
| N14 | Low | `health.js` leaks DB error text; `CRON_SECRET` unused | Generic body; verify `Authorization: Bearer $CRON_SECRET` only when the header is present, keep `GET /api/health` public-safe |
| N15 | Med | `concurrency-test`, `load-test`, `admin-auth-test` write real rows to any `BASE_URL` with no guard | `ALLOW_DESTRUCTIVE_TESTS=yes` + target must match `DEV_PROJECT_URL` |
| N16 | Low | PROGRESS.md (says scanner not done), SETUP.md ("API OK page"), RUNBOOK mention a "Backup" menu that does not exist | Rewrite in Phase 4 |
| N17 | Low | No lint, no tests, no CI, no `.editorconfig` | Phase 1/3 |
| N18 | Low | Raw `error.message` returned to clients in several handlers | Central error handler: log with request id, return generic text |
| N19 | Med | `PATCH admins` deactivates when `active` omitted (`active ?? false`); last active Super Admin can be removed â†’ lockout | Require boolean `active`, refuse to deactivate the last Super |
| N20 | Low | Login unknown-ID timing | Always run a dummy bcrypt compare |
| N21 | Med | Backup has pass tokens, lacks branches/gallery/settings; no restore tool, yet HANDOVER needs one | Add `backend/scripts/restore-backup.mjs` (new, small) + mark backup sensitive |

---

## 6. Plan (nothing below has been done)

### 6.1 Target layout

```
/
â”œâ”€ package.json            workspaces: frontend, backend; scripts: dev build lint test format
â”œâ”€ vercel.json             build frontend, output frontend/dist, bom1, rewrites, headers/CSP, cron, includeFiles backend
â”œâ”€ api/index.js            ONE line: export { default } from '../backend/src/app.js' (shim)
â”œâ”€ .vercelignore           backend/config/*.local.json, backend/test, docs
â”œâ”€ .github/workflows/ci.yml
â”œâ”€ .editorconfig, eslint.config.js, .prettierrc
â”œâ”€ SPEC.md README.md PROGRESS.md AUDIT.md docs/{SETUP,RUNBOOK,GUIDE,HANDOVER}.md
â”œâ”€ frontend/               src/ public/ index.html vite.config.js scripts/gen-icons.mjs
â”‚   â””â”€ src/{pages,admin,components,lib,content/{landing.js,guide.js}}
â””â”€ backend/
   â”œâ”€ config/{admin-credentials.example.json, admin-credentials.local.json (gitignored)}
   â”œâ”€ db/migrations/{001_init.sql, 002_hardening.sql, 003_branches_events.sql}
   â”œâ”€ scripts/{provision-admins.js, set-admin-password.mjs, restore-backup.mjs, concurrency-test.mjs, load-test.mjs, admin-auth-test.mjs, lib/}
   â”œâ”€ src/{config/env.js, app.js, server.js, routes/, services/, repositories/, middleware/, lib/}
   â””â”€ test/{unit, integration, fakes/}
```

File moves (history kept with `git mv`): `src/ public/ index.html vite.config.js` â†’ `frontend/`; `supabase/migrations` â†’ `backend/db/migrations`; `scripts/*` â†’ `backend/scripts` (`gen-icons` and bundle check â†’ frontend); `api/_routes/**` handlers split into `routes/` (thin) + `services/` + `repositories/`; `api/_lib/*` â†’ `backend/src/{lib,middleware}`. Deleted: `Start.bat`, `api/_lib/local-db.js`, `offline.html`, `api/_routes`, `.local-dev-db.json` handling.

Contract preserved: every existing `/api/*` URL, method, zod schema, RPC name/arguments and JSON response shape.

### 6.2 Additions to the API contract (additions only, need your OK)

| New | Why |
|---|---|
| `PATCH /api/admin/event` body gains `name, event_date, venue` (super only) | Edit event details |
| `GET/POST/PATCH /api/admin/branches` (super only for writes) | Branches manager |
| `POST /api/admin/admins` accepts `{ new_super_password }` (super only) | Separate Super password (your 7.6) |
| `GET /api/public/config` returns only active branches, in order | Branch deactivation |

### 6.3 Database (migrations, run in order)

1. `001_init.sql` unchanged except bootstrap placeholder removed.
2. `002_hardening.sql`: revoke/grant on all functions + default privileges; CHECK constraints (normalized roll, lengths); partial unique index on active event; `login_attempts` table + RLS; bucket `gallery` (public read, 200 KB image/webp,jpeg limit); `settings` keys `admin_password_hash`, `super_password_hash`, `admin_pwd_version`, `super_pwd_version`.
3. `003_branches_events.sql`: `branches.active`; `register_student` validates branch; `start_new_event` RPC; `record_login_failure` / `is_login_locked` functions.

Every function: `SECURITY DEFINER`, `set search_path = public`, EXECUTE only for `service_role`.

### 6.4 Backend design

Express 5. `createApp({ repositories, env })` (dependency injection, no globals) so tests pass in-memory fakes and production passes Supabase repositories. Middleware: helmet, request id, JSON limit 100 kb, manual cookie parse (existing 10 lines), `validate(schema)`, `requireAdmin`, `requireSuper`, central error handler (pino log with request id, generic body, typed `AppError`). Only `repositories/` imports supabase-js. `env.js` validates `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET (>=32)`, `ADMIN_COOKIE_NAME`, `CRON_SECRET`, `NODE_ENV` and exits with a readable list on failure.

### 6.5 Admin credentials (your section 7)

- `backend/config/admin-credentials.example.json` (dummy placeholders) committed; `*.local.json` in `.gitignore` and `.vercelignore`; never imported by `src/`; `git check-ignore` tested in CI.
- `provision-admins.js`: read JSON â†’ zod-validate (ID `^[A-Za-z0-9_-]{3,60}$`, name 2-120, password â‰¥ 12 chars, mixed classes, not a placeholder/`CHANGE_THIS*`, not equal to ID, super password â‰  common password) â†’ bcrypt cost 12 â†’ upsert `admins` rows and the two hash settings. Never prints passwords or hashes. Default mode is **create-only**: existing admins and existing hashes are left untouched and reported as "skipped"; `--update-passwords` requires typing `UPDATE` interactively. Reads the service-role key from an env file passed with `--env-file` (never a CLI argument, never CI). Missing file â†’ "Copy backend/config/admin-credentials.example.json to ...local.json"; invalid JSON â†’ line/field errors.
- Login: ID decides role. Super ID verifies against `super_password_hash`, regular ID against `admin_password_hash`; the other role's password is rejected. Rotating one never touches the other and bumps only that role's `pwd_version` (kills that role's sessions, N3).
- Production login never reads JSON.

### 6.6 Frontend

Move + dev proxy `/api â†’ localhost:4000`; fix D1/D2/N7/N11/N12; error taxonomy component; admin pages added: Event details, Branches, Guide; Admin entry also on the landing footer so it is reachable when not installed.

### 6.7 Vercel

Single project, same origin. Docs say rewrites to a function preserve the client URL and Express exposes `req.originalUrl`; I will keep Express routing on `req.originalUrl`-independent mounting (`app.use('/api', router)`) and **prove it on a preview deployment**. Fallback only if proven needed. `engines.node` pinned (see Q4). Cron unchanged (daily, Hobby allows once per day).

### 6.8 Tests

Vitest unit + integration (fake repositories via DI) in CI. `npm run test:db` (real **dev** Supabase, guarded by `ALLOW_DESTRUCTIVE_TESTS=yes` and URL match): registration, duplicate, invalid roll, closed, limit, waiting, recovery + lockout, auth, permissions, removed admin, credential-JSON cases (missing file, bad JSON, placeholders, no silent overwrite, git-ignored), common vs super password isolation, concurrency 600/500. Playwright smoke: landingâ†’registerâ†’passâ†’offline reload; admin loginâ†’dashboard; `/home` and `/admin` never offline page; QR decode via the in-app scanner library against the rendered canvas.

---

## 7. Risks and blockers

1. **I cannot reach `*.vercel.app` from this sandbox** (policy 403, not bypassed). Preview/production verification needs you: I will add `npm run smoke -- https://<url>` and you paste its output.
2. **Real-database tests need a dev Supabase project and outbound access to `*.supabase.co`.** Not available now. You create the free dev project and put keys in `backend/.env.development` (gitignored); I will ask permission before any network call outside the sandbox.
3. `npm install` of new dev tools (eslint, prettier, vitest, playwright + browser download) needs network; same permission.
4. Vercel Hobby is non-commercial use; fine for a free college fest, no team members (hence HANDOVER via fork + backup).
5. Supabase Free: 2 projects (dev + prod fits exactly), 500 MB DB, 1 GB storage, 5 GB egress / month, pauses after 7 idle days. Daily cron keeps it awake; DB traffic from `/api/health` counts.
6. Credential JSON holds plaintext passwords on disk. Your project sits in `Downloads`, which may be cloud-synced. The setup doc will tell you to keep the file outside synced folders and delete it after provisioning.
7. Node 20 is end-of-life on Vercel per current docs (Q4).

## 8. Decisions I need before Phase 1 (reply with answers or "go with your recommendations")

| # | Question | Recommendation |
|---|---|---|
| Q1 | Your example JSON gives each regular admin their own `password`, but the product has **one common** password. | Keep your shape; script rejects the file unless all regular admins carry the identical password. Alternative: single `commonAdminPassword` field. |
| Q2 | Separate Super password changes SPEC wording A1/R10 ("one common password") and adds `{ new_super_password }` to `POST /api/admin/admins`. OK? | Yes, additive. Update SPEC text. |
| Q3 | UI today can create more Super Admins. Your 7.7 says Super adds *regular* admins. | Remove the Super checkbox; Super accounts only via provisioning script. |
| Q4 | SPEC says Node 20, which Vercel no longer supports. | Node 22 LTS, pinned in `engines` and CI. SPEC text updated. |
| Q5 | CI "no secrets" vs real-DB tests. | CI = lint, build, unit + DI integration + Playwright against fake-backed server. Real-DB suite is manual (`test:db`), optional `workflow_dispatch` job with dev-only secrets. |
| Q6 | Dependency list: spec requires compression and cookies but they are not on your allowed list. | Skip `compression` (Vercel compresses at the edge), keep manual cookie parsing, dev runner as a 20-line node script, no supertest (built-in `fetch`). Only extra: eslint plugins (`@eslint/js`, `eslint-plugin-react`, `eslint-plugin-react-hooks`, `globals`). |
| Q7 | Limit increase is super-only today; SPEC A3 does not say. | Keep super-only. |
| Q8 | New API endpoints (6.2). | Approve. |

---

## 9. Resolution Ledger (Updated after Phases 1–4)

| ID | Status After Fix | Verification / File Evidence |
|---|---|---|
| D1 | **FIXED** | `frontend/vite.config.js` (`navigateFallback: '/index.html'`, `clientsClaim: true`, `offline.html` deleted). Verified in Playwright `e2e/smoke.spec.js` (online + offline reload). |
| D2 | **FIXED** | `frontend/src/lib/api.js` + `frontend/src/components/ErrorBanner.jsx` (`offline` / `server` / `business` separation, non-destructive retry). |
| D3 | **FIXED** | `local-db.js` deleted; `backend/src/config/env.js` fail-fast zod check (`backend/test/unit/env.test.js`). Fake double isolated to `backend/test/fakes/fakeRepositories.js`. |
| D4 | **FIXED** | `backend/scripts/provision-admins.js` + `backend/scripts/set-admin-password.mjs` (`backend/test/unit/credentials.test.js`). |
| D5 | **FIXED & VERIFIED ON REAL DEV DB** | All admin pages, 9:16 Photo Frames, Branches 65-row & 1,200-row imports, Roll Master, Students Data chart/exports, Photo Drive, Homepage CMS, Backup/Restore, and Scanner verified against real dev Supabase (`real-routes.supabase.test.js` + Playwright `e2e/`). |
| D6 | **FIXED** | `api/index.js` is a 1-line re-export of `backend/src/app.js`; `vercel.json` uses standard `/api/(.*) -> /api/index.js`. |
| N1 | **FIXED** | `002_security_and_storage.sql` (confirmed applied on dev Supabase by owner) + `003_hardening_and_features.sql` + `anon-lockdown.supabase.test.js` + `postgres-migrations.sql.test.js`. |
| N2 | **FIXED** | `login_attempts` table + `login_is_locked` / `login_record_failure` / `login_clear` RPCs in `003_hardening_and_features.sql` & `backend/src/repositories/loginAttempts.js`. |
| N3 | **FIXED** | `admin_pwd_version` & `super_pwd_version` stored in `settings`, embedded in JWT (`pv`), checked on every request (`api-contract.fake.test.js`). |
| N4 | **FIXED** | `backend/src/lib/search.js` (`backend/test/unit/csv-search.test.js`). |
| N5 | **FIXED** | `backend/src/lib/csv.js` + `fetchAll` pagination in `backend/src/repositories/support.js` (`backend/test/unit/csv-search.test.js`). |
| N6 | **FIXED** | `recover_pass` in `003_hardening_and_features.sql` uses `pg_advisory_xact_lock` and counts unknown-roll probes against the 5-attempt window. |
| N7 | **FIXED** | Dynamic `eventName` stored in pass payload (`Audience.jsx`, `Recover.jsx`, `PassScreen.jsx`); static copy centralized in `frontend/src/content/landing.js`. |
| N8 | **FIXED** | `idx_events_single_active` partial unique index + atomic `start_new_event` RPC in `003_hardening_and_features.sql`. |
| N9 | **FIXED** | `branches.active` + branch validation in `register_student` (`003`) + `Branches.jsx` & `EditEventModal` in `Dashboard.jsx`. |
| N10 | **FIXED** | `gallery` bucket created with `262144` byte & image MIME limits in `002_security_and_storage.sql` (verified on dev Supabase by owner). |
| N11 | **FIXED** | Same-origin function `urlPattern` callbacks in `frontend/vite.config.js`. |
| N12 | **FIXED** | `processingRef` & stable `handleScanResult` in `frontend/src/admin/Scanner.jsx`. |
| N13 | **FIXED** | Admin names joined onto `attended_by_name` in `studentsService.js` and `scanService.js` (verified in `api-contract.fake.test.js` & `e2e/smoke.spec.js`). |
| N14 | **FIXED** | Generic DB error response + optional `Bearer CRON_SECRET` verification in `backend/src/services/publicService.js`. |
| N15 | **FIXED** | `backend/scripts/lib/destructiveGuard.js` (`ALLOW_DESTRUCTIVE_TESTS=yes` + `DEV_PROJECT_URL` match) wired into concurrency/load/auth/supabase tests. |
| N16 | **FIXED** | Rewrote `README.md`, `PROGRESS.md`, `docs/SETUP.md`, `docs/RUNBOOK.md`, `docs/GUIDE.md`, `docs/HANDOVER.md`. |
| N17 | **FIXED** | ESLint 9, Prettier, `.editorconfig`, Vitest, Playwright, and `.github/workflows/ci.yml` added. |
| N18 | **FIXED** | Central `errorHandler` in `backend/src/middleware/http.js` logs via `pino` with `X-Request-Id` and hides raw `DbError` messages. |
| N19 | **FIXED** | Strict `z.boolean()` on `setActiveBody` + last-Super-Admin guard in `authService.js` + regular-only toggle in `AdminAccess.jsx`. |
| N20 | **FIXED** | Dummy bcrypt comparison in `backend/src/lib/passwords.js` when account is missing or inactive. |
| N21 | **FIXED & VERIFIED ON REAL DEV DB** | Confidential warning added to backup JSON v2 (`eventService.js`) + `backend/scripts/restore-backup.mjs` (500-row batched restore, verified end-to-end against dev Supabase in `real-routes.supabase.test.js`). |
| B1–B4 & Perf | **FIXED & VERIFIED ON REAL DEV DB** | Fixed missing `rollMaster.js` exports + added real-repository wiring guardrail (`repository-wiring.test.js`) & `eslint-plugin-import-x`; upgraded Photo Booth/Frames to `9:16` (`1080×1920` ±1%, safe zone & template PNG); unified Roll Master `.csv`/`.xlsx` branch import; added Migration `009` (`schema_status`, `finalize_branch_import` keeping registered master rows, `21E045`-safe regex, `get_admin_dashboard` cutting Dashboard from 13 DB calls / `1.27 s` to 3 DB calls / `~100–170 ms`); verified 50/50 anon-lockdown tests, 3/3 real-route integration tests, 14/14 Playwright tests, and 600-parallel registration concurrency (`500` confirmed / `100` waiting / `0` duplicates). |

