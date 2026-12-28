# Goonj Pass

A zero-cost, offline-capable QR entry-pass PWA and gate-scanning system for the **Goonj** college cultural fest (**Around the World** theme: Mexico, Brazil, Africa, USA, Nepal, India). Built to handle 400–500 concurrent student registrations on free tiers (**Vercel Hobby + Supabase Free + GitHub**) and be reused by future batches with data changes only.

---

## Architecture

- **Monorepo (`npm` workspaces, Node 22 LTS):**
  - `frontend/` — Vite 5 + React 18 (JavaScript), `react-router-dom`, plain CSS variables, `vite-plugin-pwa` (Workbox `generateSW` with `/index.html` SPA navigation fallback), `qrcode` (client-side styled QR with rounded finder eyes, Level H error correction, centered emblem), `qr-scanner` (lazy-loaded inside `/admin`).
  - `backend/` — Express 5 (`createApp` with dependency injection), `helmet`, `pino` structured logging, `zod` input & fail-fast env validation, `jose` (`httpOnly; Secure; SameSite=Strict` 12-hour JWT cookies with per-role password-version invalidation), `bcryptjs`, `docx` server export, `@supabase/supabase-js` (service-role key confined strictly to `backend/src/repositories/`).
  - `api/index.js` — 1-line Vercel Serverless Function shim re-exporting `backend/src/app.js` on the same origin (`/api/*`, region `bom1`, daily `/api/health` cron).
- **Database Security (Supabase Postgres, Mumbai `ap-south-1`):**
  - Row Level Security (RLS) enabled on all 11 tables with **zero policies** — browser clients can never query tables directly.
  - All `SECURITY DEFINER` RPCs (`register_student`, `recover_pass`, `approve_waiting`, `mark_attended`, `lookup_pass`, `set_pass_limit`, `reset_pass`, `start_new_event`, `login_*`) pin `search_path = public, extensions`, have `EXECUTE` **revoked** from `PUBLIC`, `anon`, and `authenticated`, and granted exclusively to `service_role`.
- **Role & Credential Separation:**
  - Regular Admins share one common password (`admin_password_hash`) with individual Admin IDs and names for gate accountability.
  - Super Admins authenticate with a completely separate password (`super_password_hash`) and are created only via `backend/scripts/provision-admins.js` from a gitignored local JSON file (`backend/config/admin-credentials.json`). Rotating either password never affects the other role and immediately invalidates old sessions for the rotated role.

---

## Repository Layout

```text
api/index.js                     Vercel serverless entry shim -> backend/src/app.js
frontend/                        Vite + React PWA (student app + lazy /admin bundle)
  public/icons/                  PWA icons (192, 512, maskable) + QR center logo
  scripts/                       Bundle-size budget (<= 3 MB) & bundle-secret checks
  src/content/{landing,guide}.js Static landing schedule & in-app committee guide
  src/{pages,admin,components,lib}/
backend/                         Node 22 + Express 5 API
  .env.example                   Required server & dev-test environment variables
  config/admin-credentials.example.json
  db/migrations/                 001_init.sql, 002_security_and_storage.sql, 003_hardening_and_features.sql, 004_table_grants.sql
  scripts/                       provision-admins.js, set-admin-password.mjs, restore-backup.mjs, load/concurrency tests
  src/{config,lib,middleware,repositories,services,routes}/
  test/{unit,http,sql,supabase,fakes}/
e2e/                             Playwright browser, Service Worker offline & QR decode smoke suite
scripts/                         dev.mjs, check-git-safety.mjs, smoke-live.mjs
docs/                            SETUP.md, RUNBOOK.md, GUIDE.md, HANDOVER.md, verify.sql
```

---

## Quick Commands

```bash
npm ci                                      # Install workspace dependencies
npm run dev                                 # Run backend (:4000) + frontend (:5173, proxies /api)
npm run build                               # Build PWA + check <=3 MB budget + scan dist/ for secrets
npm run lint                                # ESLint + git-safety check (credentials & .env untracked)
npm test                                    # Unit + fake-repository HTTP contract tests (not DB proof)
npm run test:sql                            # Real Postgres 16 migration, privilege & 600-concurrency suite
npm run test:e2e                            # Playwright PWA, offline reload, QR decode & admin smoke tests
npm run provision -w backend                # Provision Admin & Super Admin hashes from gitignored JSON
npm run set-password -w backend -- --role super
npm run smoke -- https://<deploy>.vercel.app
```

---

## Documentation

- [SPEC.md](SPEC.md) — Product & security specification (`S1`–`S6`, `A0`–`A7`, `R1`–`R10`)
- [AUDIT.md](AUDIT.md) — Codebase & security audit trail
- [docs/SETUP.md](docs/SETUP.md) — Click-by-click free Supabase (`dev` + `prod`), credential provisioning & Vercel setup
- [docs/GUIDE.md](docs/GUIDE.md) — What changes in code vs. Admin Panel vs. operations
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — Event-day procedures, paused-DB recovery & physical phone manual test list
- [docs/HANDOVER.md](docs/HANDOVER.md) — Under-1-hour handover guide for next year's committee via GitHub fork + backup
- [docs/verify.sql](docs/verify.sql) — Read-only SQL verification for function privileges, RLS, and storage bucket
