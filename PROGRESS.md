# PROGRESS

## Phase 0–4 — Monorepo Restructure, Security Hardening & Core PWA (DONE)
- Split repository into npm workspaces: `frontend/` (Vite 5 + React 18 PWA) and `backend/` (Node 22 LTS + Express 5) behind `api/index.js`.
- Applied and verified migrations `001_init.sql` through `004_table_grants.sql` on dev Supabase (RLS on all tables with 0 policies, `service_role`-only CRUD and RPC execution, pinned `search_path = public, extensions`, persistent `login_attempts`, separate Regular vs. Super Admin password hashes + `pwd_version` session invalidation).
- Fixed Windows `spawn EINVAL` (`CVE-2024-27980`) in `scripts/dev.mjs` using `process.execPath` directly (`backend/test/unit/dev-launcher.test.js` + `windows-latest` CI job).

## Phase A — Real-Event Readiness & Migrations `005`–`008` (DONE)
- Updated `SPEC.md` first with Permission Matrix, `S1`–`S8`, `A0`–`A12`, `R1`–`R16`, all 14 tables, `gallery` & `frames` storage buckets, and per-chunk size budgets.
- Removed all sample/demo content, fake schedules, country strips, and placeholder student names across frontend and docs; unconfigured sections render empty/neutral.
- Added the 8-item **Setup checklist** card on `frontend/src/admin/Dashboard.jsx`.
- Wrote `docs/GO-LIVE.md` and enforced `data/`, `*.csv`, `*.xlsx` git blocking in `.gitignore`, `.vercelignore`, and `scripts/check-git-safety.mjs`, plus per-chunk budgets in `frontend/scripts/check-bundle-size.mjs`.
- Authored non-destructive, idempotent migrations `005_branch_student_data.sql`, `006_photo_frames.sql`, `007_event_photo_drive.sql`, and `008_site_content.sql` + updated `docs/verify.sql`; user approved and applied migrations (`GATE 1` cleared).

## Phase B — Six Integrated Production Features (DONE)
- **F1 Branch-Wise Student Data:** Single-source-of-truth `public.branches`; `roll_master` (`branch_id`, `year`, `section`, private `extra` jsonb) & `registrations.branch_id`; `ROLL_BRANCH_MISMATCH`; transactional 500-row batch `import_branch_rolls` (`merge` / Super-Admin `replace` & `force_move`) and `clear_branch_rolls`; browser RFC-4180 CSV + lazy `read-excel-file/browser` `.xlsx` upload wizard with column mapping, Devanagari/BOM support, scientific-notation rejection (`1.23E+11`), and downloadable CSV result report; canonical branch + year/section on the Gate Scanner card.
- **F2 Charts in Student Data:** `GET /api/admin/stats/branches` backed by single aggregate query `get_branch_stats`; dependency-free accessible SVG grouped bar chart (**Registered** vs. **Attended** with diagonal stripe pattern, counts, and `%`), **"Show as table"** toggle, and 30 s visible-only auto-refresh.
- **F3 Pass Alignment Fix:** Reproduced `368 px` overflow at `320 px` and `360 px`, removed global `body { min-width: 360px }`, added `min-width: 0`, `overflow-wrap: anywhere`, `viewport-fit=cover` safe-area insets, and a CSS `clamp()` QR container backed by a high-DPI `devicePixelRatio` `<canvas>` across `/pass`, waiting, and `/recover`.
- **F4 Photo Booth:** Lazy `/booth` chunk (`~13.4 KB`) linked from `/pass`; camera front/back toggle with mirrored front preview & track cleanup on capture/background/unmount; EXIF-aware file picker downscaled to `<= 2048 px`; `4:5` (`1080×1350`) pan/zoom canvas; untainted CORS + same-origin fallback frame loader; Web Share / JPEG (`q = 0.92`) download with zero server upload; Workbox `frames-images` cache; Super-Admin `PhotoFrames.jsx` (`<= 12` frames, `4:5` alpha PNG/WebP `>= 1080 px` → `<= 250 KB` WebP + `<= 20 KB` 200 px thumb, replace version bump).
- **F5 Event Photo Drive:** `events.upload_drive_url` & `events.main_drive_url` with strict host allow-list (`drive.google.com`, `docs.google.com`); Admin `PhotoDrive.jsx` with Test link, Clear, Drive sharing guide, and non-destructive deprecated legacy link display; Student `Gallery.jsx` two-bar section with disabled **Coming Soon** cards (no `href`) when unset.
- **F6 Homepage Content Management:** `site_content` + 20-revision `site_content_revisions` + `publish_site_content` RPC; `GET /api/public/site` (`Cache-Control: public, s-maxage=30, stale-while-revalidate=300`) cached offline by Workbox; Admin `HomepageEditor.jsx` with live `Landing` preview, gallery homepage photo flags, active announcements on `/landing` and `/home`, and Super-Admin Revert/Reset.
- **Docs & Backup v2:** Upgraded backup/restore to `schema_version: 2` (backwards-compatible with `v1`) and updated `guide.js`, `docs/GUIDE.md`, `docs/RUNBOOK.md`, `docs/SETUP.md`, `docs/HANDOVER.md`, and `README.md`.

## Phase C — Automated Verification & Budgets (DONE)
- **Unit (`backend/test/unit/`):** Env fail-fast, CSV formula escaping, PostgREST search sanitization, Windows dev-launcher, credential provisioning, CSV/XLSX parser fixtures (BOM, Devanagari, scientific notation, numeric cells, duplicates, blank rows), Drive host allow-list, and site-content Zod schema.
- **HTTP Contract & Permission Matrix (`backend/test/http/`):** Complete Regular vs. Super Admin `403` permission matrix, CDN `Cache-Control` headers, `ROLL_BRANCH_MISMATCH`, `stats/branches == dashboard` totals invariant, frame max-12 & version bump, and 20-revision retention.
- **SQL (`backend/test/sql/` & `backend/test/supabase/`):** Migrations `001`–`008`, 14-table RLS & `service_role`-only grants, 16-function lockdown & `search_path`, `gallery` + `frames` buckets, `import_branch_rolls` conflict/replace semantics, `get_branch_stats` ground-truth equality, 20-revision cap, and 600-parallel registration concurrency (`500` confirmed / `100` waiting / `0` duplicates).
- **Playwright E2E (`e2e/`):** 8-viewport pass/waiting/recover geometry (`320–768 px`, landscape, `200%` font scale, 60-char name), synthetic `.xlsx` upload & SVG chart counts, Chromium fake-camera `1080×1350` JPEG Photo Booth export + Super-Admin frame CRUD + regular-admin `403`, Coming Soon vs. configured Drive links, Homepage live preview/publish, and offline `/landing` + `/pass` reloads.

## Exact Next Step for Project Owner
1. Run `docs/verify.sql` in your dev Supabase SQL Editor to double-check all 5 read-only security queries across all 14 tables, 16 functions, and 2 buckets (`gallery`, `frames`).
2. Run the live dev-Supabase anon-key lockdown suite from your terminal:
   `ALLOW_DESTRUCTIVE_TESTS=yes npm run test:supabase -w backend`
3. Follow `docs/GO-LIVE.md` to create `goonj-prod`, apply `001`–`008`, provision production credentials, set Vercel Production env vars, push your reviewed branch, and load real branch `.csv`/`.xlsx` files exclusively through `/admin` (never Git).
