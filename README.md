# Goonj Pass

A zero-cost, offline-capable QR entry-pass PWA, client-side 4:5 Photo Booth, and gate-scanning system for a college cultural fest. Built to handle 400–500 concurrent student registrations on free tiers (**Vercel Hobby + Supabase Free + GitHub**) and be reused by future committee batches through the Admin Panel without touching code or committing student data.

---

## Architecture

- **Monorepo (`npm` workspaces, Node 22 LTS):**
  - `frontend/` — Vite 5 + React 18 (JavaScript), `react-router-dom`, plain CSS variables, `vite-plugin-pwa` (Workbox `generateSW` with `/index.html` SPA navigation fallback and offline public-site/frame caches), `qrcode` (high-DPI `clamp()` styled QR with rounded finder eyes, Level H error correction, centered emblem), lazy `/booth` chunk (`PhotoBooth.jsx`, 4:5 `1080×1350` client-side camera/file frame composer), lazy `/admin` chunk (`AdminApp.jsx`), and on-click lazy `.xlsx` parser (`read-excel-file/browser`).
  - `backend/` — Express 5 (`createApp` with dependency injection), `helmet`, `pino` structured logging, `zod` input & fail-fast env validation, `jose` (`httpOnly; Secure; SameSite=Strict` 12-hour JWT cookies with per-role password-version invalidation), `bcryptjs`, `docx` server export, `@supabase/supabase-js` (service-role key confined strictly to `backend/src/repositories/`).
  - `api/index.js` — 1-line Vercel Serverless Function shim re-exporting `backend/src/app.js` on the same origin (`/api/*`, region `bom1`, daily `/api/health` cron).
- **Database & Storage Security (Supabase Postgres, Mumbai `ap-south-1`):**
  - Row Level Security (RLS) enabled on all **14 public tables** with **zero policies** and `service_role`-only CRUD grants (`004`–`008`).
  - All `SECURITY DEFINER` RPCs (`register_student`, `recover_pass`, `approve_waiting`, `mark_attended`, `lookup_pass`, `set_pass_limit`, `reset_pass`, `start_new_event`, `login_*`, `import_branch_rolls`, `clear_branch_rolls`, `get_branch_stats`, `publish_site_content`) pin `search_path = public, extensions`, have `EXECUTE` **revoked** from `PUBLIC`, `anon`, and `authenticated`, and granted exclusively to `service_role`.
  - Storage buckets `gallery` (`256 KB`) and `frames` (`512 KB`, WebP/PNG) are public-read with **zero** anonymous/authenticated write policies; uploads use `service_role` signed upload URLs only.
- **Role, Permission & Data Discipline:**
  - Regular Admins share one common password (`admin_password_hash`) with individual Admin IDs and names for gate and audit accountability.
  - Super Admins authenticate with a separate password (`super_password_hash`), provisioned via `backend/scripts/provision-admins.js` from gitignored local JSON.
  - Real student spreadsheets (`data/`, `*.csv`, `*.xlsx`) and credentials are gitignored and enforced by `scripts/check-git-safety.mjs` in `npm run lint` and CI.

---

## Repository Layout

```text
api/index.js                     Vercel serverless entry shim -> backend/src/app.js
frontend/                        Vite + React PWA (student shell <= 3 MB + lazy /booth, /admin, excel chunks)
  public/icons/                  PWA icons (192, 512, maskable) + QR center logo
  scripts/                       Per-chunk & precache budget checker + bundle-secret scanner
  src/content/{landing,guide}.js Neutral empty fallback defaults & in-app committee guide
  src/{pages,admin,components,lib}/
backend/                         Node 22 + Express 5 API
  .env.example                   Required server & dev-test environment variables
  config/admin-credentials.example.json
  db/migrations/                 001_init.sql through 008_site_content.sql
  scripts/                       provision-admins.js, set-admin-password.mjs, restore-backup.mjs, load/concurrency tests
  src/{config,lib,middleware,repositories,services,routes}/
  test/{unit,http,sql,supabase,fakes}/
e2e/                             Playwright PWA, pass geometry, XLSX upload, SVG chart, Photo Booth, Drive & CMS suites
scripts/                         dev.mjs, check-git-safety.mjs, smoke-live.mjs
docs/                            GO-LIVE.md, SETUP.md, RUNBOOK.md, GUIDE.md, HANDOVER.md, verify.sql
```

---

## Quick Commands

```bash
npm ci                                      # Install workspace dependencies
npm run dev                                 # Cross-platform launcher: backend (:4000) + frontend (:5173)
npm run build                               # Build PWA + enforce per-chunk & <=3 MB budgets + scan dist/ for secrets
npm run lint                                # ESLint + git/credential/student-data safety check
npm test                                    # Unit + fake-repository HTTP contract tests (not DB proof)
npm run test:sql                            # Real Postgres 16 migrations 001-008, grants, RPC & 600-concurrency suite
npm run test:e2e                            # Playwright geometry, XLSX upload, chart, fake-camera booth, Drive & CMS tests
npm run provision                           # Provision Admin & Super Admin hashes from gitignored JSON
npm run smoke -- https://<deploy>.vercel.app
```

---

## Documentation

- [SPEC.md](SPEC.md) — Product, permission matrix & security specification (`S1`–`S8`, `A0`–`A12`, `R1`–`R16`)
- [docs/GO-LIVE.md](docs/GO-LIVE.md) — Production `goonj-prod` launch checklist (loading real data via `/admin`, never Git)
- [docs/SETUP.md](docs/SETUP.md) — Click-by-click free Supabase (`dev` + `prod`), migrations `001`–`008`, provisioning & Vercel setup
- [docs/GUIDE.md](docs/GUIDE.md) — What changes in code vs. Admin Panel vs. operations & Google Drive sharing
- [docs/RUNBOOK.md](docs/RUNBOOK.md) — Event-day procedures, Photo Booth bandwidth notes, paused-DB recovery & 12-item phone checklist
- [docs/HANDOVER.md](docs/HANDOVER.md) — Under-1-hour handover guide for next year's committee via GitHub fork + backup
- [docs/verify.sql](docs/verify.sql) — Read-only SQL verification for function privileges, RLS, table grants, and storage buckets
