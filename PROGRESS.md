# PROGRESS

## Phase 0 — Audit & Architecture Plan (DONE)
- Complete SPEC, backend, and security audit documented in `AUDIT.md` (`D1`–`D6`, `N1`–`N21`).

## Phase 1 — Monorepo Restructure & Fail-Fast Express Core (DONE)
- Split repository into npm workspaces: `frontend/` (Vite 5 + React 18 PWA) and `backend/` (Node 22 LTS + Express 5).
- Removed `Start.bat`, `api/_lib/local-db.js`, `frontend/public/offline.html`, and query-string Vercel routing hacks.
- Added fail-fast environment validation (`backend/src/config/env.js`), layered repositories/services/routes, 1-line Vercel shim (`api/index.js`), ESLint 9, Prettier, `.editorconfig`, bundle-secret scanner, and GitHub Actions CI.
- User executed and verified migrations `001_init.sql` and `002_security_and_storage.sql` in dev Supabase (`GATE 1` & `GATE 2` cleared).

## Phase 2 — Security Hardening, Credential Provisioning & Admin Completeness (DONE)
- Created additive migration `backend/db/migrations/003_hardening_and_features.sql`:
  - Explicit `search_path = public, extensions` on all 12 application `SECURITY DEFINER` functions with `EXECUTE` revoked from `PUBLIC`/`anon`/`authenticated` and granted strictly to `service_role`.
  - Added `branches.active`, single-active-event unique index, normalized `roll_no` CHECK constraints, persistent `login_attempts` table + RPCs, separate `super_password_hash` + `pwd_version` session invalidation, branch validation in `register_student`, advisory-locked `recover_pass`, and atomic `start_new_event` RPC.
- Implemented centralized admin credential provisioning (`backend/config/admin-credentials.example.json`, `backend/scripts/provision-admins.js`, `backend/scripts/set-admin-password.mjs`, `backend/scripts/restore-backup.mjs`, and `scripts/check-git-safety.mjs`).
- Fixed frontend defects & completed admin views:
  - `D1` / `N11`: Workbox `navigateFallback: '/index.html'`, `clientsClaim: true`, function `urlPattern` matchers, `logo-64.png` precached.
  - `D2`: 3-class error taxonomy (`offline`, `server` with code/ref/retry, `business`) via `ErrorBanner.jsx` without losing form input.
  - `N7`: Dynamic event name saved with pass; no hardcoded `"Goonj 2025"`.
  - `N12` / `N13`: Stable scanner callback refs (no camera teardown on scan processing) and joined admin names on attendance displays/exports.
  - Branded QR code upgraded with rounded 7×7 finder corner eyes + centered logo (verified scannable via `qr-scanner`).
  - Added Super Admin **Edit event details**, **Branches** manager, separate **Common vs. Super password** forms (no UI Super creation), and **Committee Guide** page (`frontend/src/content/guide.js`).

## Phase 3 — Automated Test Suites & CI (DONE)
- Unit & credential provisioning tests (`backend/test/unit/*.test.js`): env fail-fast, CSV formula neutralization, PostgREST filter sanitization, missing/invalid/placeholder/collision/overwrite credential rules, gitignore & untracked assertions.
- Express HTTP contract & role-isolation suite (`backend/test/http/api-contract.fake.test.js` backed by clearly named `createFakeRepositoriesForContractTestsOnly`).
- Real Postgres 16 migration, function-privilege, RLS & 600-concurrency SQL suite (`backend/test/sql/postgres-migrations.sql.test.js` — runs automatically in GitHub Actions `postgres:16-alpine` service container).
- Dev Supabase anon-key lockdown suite (`backend/test/supabase/anon-lockdown.supabase.test.js` — guarded by `ALLOW_DESTRUCTIVE_TESTS=yes` and `DEV_PROJECT_URL`).
- Playwright browser, Service Worker offline reload, `qr-scanner` canvas decode & Admin E2E smoke suite (`e2e/smoke.spec.js`).

## Phase 4 — Documentation & Handover Readiness (DONE)
- Rewrote `README.md`, `docs/SETUP.md`, `docs/RUNBOOK.md` (including 8-item physical phone manual test list), `docs/GUIDE.md`, `docs/HANDOVER.md`, and `docs/verify.sql`.

## Exact Next Step for Project Owner
1. Run `backend/db/migrations/003_hardening_and_features.sql` followed by `docs/verify.sql` in your dev Supabase SQL Editor.
2. Fill `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, and `CRON_SECRET` in `backend/.env`, create `backend/config/admin-credentials.json` from the example file, and run `npm run provision -w backend` (then delete the plaintext JSON file).
3. Run `ALLOW_DESTRUCTIVE_TESTS=yes npm run test:supabase -w backend` locally against your dev Supabase project to execute the live anon-key RPC lockdown test, and push to the `refactor` branch (`git checkout -b refactor && git push -u origin refactor`) to watch GitHub Actions run the `postgres:16-alpine` 600-concurrency SQL suite and Vercel build a preview deployment before merging to `main`.
