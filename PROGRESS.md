# PROGRESS

## Phase 0 — Audit & Architecture Plan (DONE)
- Full SPEC & backend security audit recorded in `AUDIT.md`.
- Identified high-severity RPC privilege exposure (`N1`), Workbox `offline.html` navigation bug (`D1`), mock-DB runtime fallback (`D3`), query-string Vercel router hack (`D6`), and 21 additional hardening items (`N1`–`N21`).

## Phase 1 — Monorepo Restructure & Hardened Backend Core (DONE — Paused at GATE 1 & GATE 2)
- Split into npm workspaces: `frontend/` (Vite + React PWA) and `backend/` (Node 22 LTS + Express 5).
- Removed `Start.bat`, `api/_lib/local-db.js`, `frontend/public/offline.html`, and all query-string route hacks.
- Added fail-fast environment validation (`backend/src/config/env.js`); server refuses to start when `SUPABASE_SERVICE_ROLE_KEY`, `JWT_SECRET`, or `CRON_SECRET` is unset.
- Built layered backend (`config/`, `lib/`, `middleware/`, `repositories/`, `services/`, `routes/`, `app.js`, `server.js`) and thin Vercel shim (`api/index.js`) with single-origin `vercel.json`.
- Prepared `backend/db/migrations/002_security_and_storage.sql` and read-only `docs/verify.sql`.
- Added ESLint 9, Prettier, `.editorconfig`, bundle secret scanner (`frontend/scripts/check-dist-secrets.mjs`), live smoke checker (`scripts/smoke-live.mjs`), and GitHub Actions CI (`.github/workflows/ci.yml`).

## Next — Pending User Gates
1. **GATE 1**: User runs `001_init.sql` + `002_security_and_storage.sql` + `docs/verify.sql` in Supabase SQL Editor and replies `MIGRATIONS DONE`.
2. **GATE 2**: User reviews Phase 1 tree, moved files, and build output and replies `CONTINUE` to proceed uninterrupted through Phases 2–4.
