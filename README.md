# Goonj Pass

A QR entry-pass PWA for the Goonj college cultural fest. Students register in the browser or the installed app and receive a QR pass. Committee members scan the QR at the gate and mark attendance. Next year's team reuses it with zero code changes: they only edit data (event details, roll master list, gallery, admins).

Event theme: **Around the World** (Mexico, Brazil, Africa, USA, Nepal, India). All visible copy and colors follow this theme.

## How it works (plain text)

1. A student opens the site in a phone browser and sees the landing page: previous event photos, upcoming event timeline, and a big "Grab your pass" button. Installing the app is recommended, never required.
2. When opened as an installed app, the landing page is skipped and Home shows two tabs: Audience and Gallery.
3. On the Audience tab the student fills Name, Branch and Roll no. and taps "Generate your pass".
4. The server validates the roll no. against the roll master list for the active event. If confirmed, the student gets a styled QR pass saved on the phone (works offline). If the pass limit is reached, the request goes to a waiting list that a committee member can approve.
5. If the student reinstalls or clears data, "Get my pass back" restores the pass using Roll no. + Name, matched against the roll master record.
6. At the gate, a committee member opens the admin panel (route /admin), logs in with an Admin ID and the common password, and uses the Approve scanner: camera scans the QR, the student card appears, one big button marks attendance.
7. Every admin write is recorded in the audit log. A Super Admin manages admin IDs, the common password, the pass limit, the roll master list, and can start a new event. Old event data stays archived and exportable.

## Architecture (plain text)

- Frontend: Vite + React in plain JavaScript, react-router, plain CSS with CSS variables, system font stack. No UI library.
- PWA: vite-plugin-pwa (Workbox). Precache the app shell only (<= 3 MB), runtime cache for gallery images, network-first for API calls, no caching of admin API. The admin area is lazy-loaded as a separate chunk.
- Backend: Vercel serverless functions in /api (Node 20, region bom1). Every endpoint validates input with zod. Public endpoints never rate-limit per IP because college WiFi shares one IP.
- Database: Supabase Postgres (region Mumbai) reached only from server code via supabase-js with the service-role key. RLS is enabled on every table with no policies, so the browser can never touch the database directly. Registration, approval and attendance are atomic Postgres functions (RPC).
- Auth: admins log in with an ID plus one common password (bcrypt hash stored in settings). A signed httpOnly JWT cookie (12h) is checked on every admin request.
- QR: content is "GOONJ:" + pass_token (never the roll number). Rendered client-side with rounded dots, rounded corner eyes, navy or maroon dots on white, Goonj logo in the center, error correction level H.
- A daily Vercel cron pings /api/health so the free Supabase project never gets paused.

## Folder map

```
/docs                  setup and runbook guides for the next team
/scripts               concurrency, load and bundle-size checks
/supabase/migrations   database schema and RPC functions
/public/icons          PWA icons (192 / 512 / maskable)
/public/photos         previous event photos shown on the landing page
/src                   student app (landing, home tabs, pass, recover)
/src/admin             admin panel, lazy loaded (login, scanner, data pages)
/api                   Vercel serverless functions (public + /api/admin/*)
/api/_lib              shared server helpers (db, auth, schemas, audit)
```

See SPEC.md for the full specification and docs/SETUP.md to run and deploy the project.
