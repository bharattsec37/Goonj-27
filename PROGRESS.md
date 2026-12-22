# PROGRESS

## Part 3 — Admin Panel (DONE, scanner excluded → Part 4)

### What is done

**API endpoints — all behind `requireAdmin` (re-checks active flag on every request)**

| Endpoint | Method(s) | Auth | Purpose |
|---|---|---|---|
| `/api/admin/dashboard` | GET | admin | Counters: registered, confirmed, waiting, attended, limit; event name + registration_open |
| `/api/admin/admins` | GET | admin | List admins with online-now (last_seen < 10 min) |
| `/api/admin/admins` | POST | **super** | Add admin OR change common password (by body shape) |
| `/api/admin/admins` | PATCH | **super** | Deactivate / reactivate admin |
| `/api/admin/students` | GET | admin | Paginated registered or attended list; search name/roll; 50/page |
| `/api/admin/export` | GET | admin | Download `.docx` or `.csv` for registered/attended; `docx` library; 2000-row limit safe within Vercel 10 s |
| `/api/admin/qr` | GET | admin | Waiting list paginated |
| `/api/admin/qr` | POST | admin | Approve one (`{reg_id}`) or many (`{reg_ids:[]}`) waiting |
| `/api/admin/qr` | PATCH | **super** | Set/increase pass limit (calls `set_pass_limit` RPC) |
| `/api/admin/qr` | DELETE | admin | Reset a student's pass (calls `reset_pass` RPC) |
| `/api/admin/roll-master` | GET | admin | Search roll master, paginated |
| `/api/admin/roll-master` | POST | admin | Add one row OR bulk array; returns {added, duplicates} |
| `/api/admin/roll-master` | DELETE | admin/super | Delete one; delete ALL (super, requires `confirm:"DELETE ALL"`) |
| `/api/admin/gallery` | GET | admin | List all gallery items |
| `/api/admin/gallery` | POST | admin | Add Drive link OR request signed upload URL for photo (kind field) |
| `/api/admin/gallery` | DELETE | admin | Delete item + removes storage objects for photos |
| `/api/admin/logs` | GET | admin | Paginated audit log, search by action/admin name |
| `/api/admin/event` | GET | admin | Active event details |
| `/api/admin/event` | PATCH | admin | Toggle `registration_open` |
| `/api/admin/event` | POST | **super** | Start new event (deactivates old, creates new) |
| `/api/admin/backup` | GET | admin | JSON export of registrations + roll master |
| `/api/admin/scan` | POST | admin | lookup by QR token; mark attended; manual roll lookup |

All endpoints: zod validation, `errBody({ok,code,message})` error format, audit log on every write (R8).

---

**Admin UI — inside the lazy `admin-*.js` chunk**

| File | SPEC | What it does |
|---|---|---|
| `AdminApp.jsx` | shell | Auth check on mount via `GET /api/admin/me`; session context (`AdminCtx`); top nav with logout; horizontal tab bar; side-drawer menu icon |
| `Login.jsx` | A0 | ID + password form; friendly error messages; calls `adminLogin` |
| `Dashboard.jsx` | A0 | 5 counter cards (Registered, Passes issued, Waiting, Attended, Limit); Registration open/close toggle |
| `AdminAccess.jsx` | A1 | Admin table (ID, Name, Super, Active, Online-now dot, Last login); Add admin form (super only); Change password form (super only) |
| `StudentsData.jsx` | A2 | Two sub-tabs (Registered / Attended); search + 50/page pagination; ⬇ CSV and ⬇ DOCX download buttons (direct URL trigger) |
| `QrData.jsx` | A3 | Two sub-tabs — Limit & Waiting (increase limit, waiting list with per-row Approve + multi-select Approve selected) + Roll master (search/add one/bulk upload with parse preview showing valid/invalid counts/delete one/delete all with typed confirm/reset pass) |
| `AddGallery.jsx` | A4 | Two sub-tabs — Photos (drop-zone upload, client-side WebP compression to thumb 400px + full 1280px target ≤200KB, progress bar, delete) + Drive Links (add/delete, URL allow-list enforced server-side) |
| `Logs.jsx` | A6 | Paginated audit log table (time, admin, action, detail); search |

**Super Admin controls present:**
- Add/deactivate admins, change common password (A1 / R10)
- Increase pass limit (A3 / R10)
- Delete all roll master rows with typed confirmation (A3)
- Start new event — not wired into UI yet (API done, UI placeholder pending — see below)

---

**src/lib/api.js** — extended with all admin fetch wrappers (dashboard, admins, students, export URL builder, qr approve/limit/reset, roll-master CRUD, gallery, logs, event toggle, backup URL builder).

**src/styles.css** — admin block appended: admin-page layout, nav items, counter cards, tables, pagination, search bar, online-now dot, confirm overlay, file drop-zone, bulk upload preview, sub-tabs, gallery admin grid, upload progress bar, toggle row, btn-icon.

**scripts/admin-auth-test.mjs** — two automated tests:
1. Non-super admin gets 403 on super-only routes (change password, start new event, set limit)
2. Deactivated admin loses access immediately (401 on me + dashboard with their still-valid cookie)

---

### Build results (clean, no warnings, no errors)

```
dist/assets/admin-Dqd7_Gpr.js      202.76 KB  gzip 62 KB  (lazy admin chunk)
dist/assets/index-CPankCEG.js       27.24 KB  gzip  9 KB  (main student app)
dist/assets/browser-D6eOinvE.js     25.04 KB  gzip 10 KB  (react-router)
dist/assets/workbox-window…          5.74 KB  gzip  2 KB
dist/assets/index-CsfnmkY5.css      18.25 KB  gzip  4 KB

PWA precache: 10 entries, 75.32 KiB total (limit 3 MB)
Bundle size check: ALL PASS ✓
```

---

### Endpoint auth table (complete reference)

| Endpoint | Auth required |
|---|---|
| `GET  /api/health` | None (cron) |
| `GET  /api/public/config` | None |
| `POST /api/register` | None (no per-IP limit) |
| `POST /api/recover` | None (per-roll brute-force in DB) |
| `POST /api/status` | None |
| `GET  /api/gallery` | None |
| `POST /api/admin/login` | None (rate-limited per IP+ID) |
| `POST /api/admin/logout` | Cookie (best-effort) |
| `GET  /api/admin/me` | `requireAdmin` |
| `GET  /api/admin/dashboard` | `requireAdmin` |
| `GET  /api/admin/admins` | `requireAdmin` |
| `POST /api/admin/admins` | `requireAdmin` + super check inline |
| `PATCH /api/admin/admins` | `requireAdmin` + super check inline |
| `GET  /api/admin/students` | `requireAdmin` |
| `GET  /api/admin/export` | `requireAdmin` |
| `GET  /api/admin/qr` | `requireAdmin` |
| `POST /api/admin/qr` | `requireAdmin` |
| `PATCH /api/admin/qr` | `requireAdmin` + super check inline |
| `DELETE /api/admin/qr` | `requireAdmin` |
| `GET  /api/admin/roll-master` | `requireAdmin` |
| `POST /api/admin/roll-master` | `requireAdmin` |
| `DELETE /api/admin/roll-master` | `requireAdmin` (delete all: super) |
| `GET  /api/admin/gallery` | `requireAdmin` |
| `POST /api/admin/gallery` | `requireAdmin` |
| `DELETE /api/admin/gallery` | `requireAdmin` |
| `GET  /api/admin/logs` | `requireAdmin` |
| `GET  /api/admin/event` | `requireAdmin` |
| `PATCH /api/admin/event` | `requireAdmin` |
| `POST /api/admin/event` | `requireAdmin` + super check inline |
| `GET  /api/admin/backup` | `requireAdmin` |
| `POST /api/admin/scan` | `requireAdmin` |

---

### Manual test steps — Part 3

**A1 — Login and logout**
1. Open `/admin`. Confirm Login page shows (not dashboard).
2. Enter wrong password → friendly error message shown.
3. Enter correct Admin ID + password → Dashboard counters appear, "Logged in as Name" in header.
4. Click logout icon → Login page shown again.

**A2 — Admin access (super account)**
1. Log in as Super Admin. Navigate to Admin access.
2. Confirm table lists all admins with Active, Online-now, Last login.
3. Add a new admin ID + name. Confirm it appears in the table.
4. Deactivate the new admin. Confirm Active column shows ✗.
5. Log in as the new admin in another browser tab → succeeds.
6. Super deactivates that account → immediately try a protected route in that tab → 401.
7. Change common password. All other admins must use new password.

**A3 — Students data**
1. Navigate to Students data. Confirm Registered tab loads with pagination.
2. Search by name or roll → results filter.
3. Click ⬇ CSV → file downloads with correct columns.
4. Click ⬇ DOCX → Word file downloads with table.
5. Switch to Attended tab → shows only attended students with time and admin name.

**A4 — QR data: limit and waiting**
1. Navigate to QR data → Limit & Waiting.
2. If super: enter a higher limit → "Increase limit" → counter updates.
3. Register a student when limit is full → they appear in Waiting list.
4. Click Approve on one row → they disappear from waiting.
5. Select multiple → Approve selected → all approved.

**A5 — QR data: roll master**
1. Navigate to QR data → Roll master.
2. Add one roll number → appears in table.
3. Bulk upload: paste 5 roll numbers (one invalid like "AB") → Preview shows 4 valid + 1 invalid.
4. Confirm upload → "Added 4" banner.
5. Delete one roll → disappears.
6. Reset pass for a registered student → they can register again on their device.
7. Super: type "DELETE ALL" → all rolls deleted.

**A6 — Gallery: photos and links**
1. Navigate to Add (Gallery Manager).
2. Drop a JPEG/PNG → title field shows, Upload button enabled.
3. Upload → progress bar fills → "uploaded" banner. Photo appears in grid.
4. Delete photo → disappears.
5. Add Drive link with a valid `https://drive.google.com/…` URL → appears in links table.
6. Try a non-Drive URL → server returns 422 (URL allow-list).
7. Delete link → disappears.

**A7 — Logs**
1. Perform several admin actions (approve, add admin, change password).
2. Navigate to Logs → all actions appear in newest-first order.
3. Search "APPROVE" → only approval entries shown.

**A8 — Auth tests (automated)**
```
BASE_URL=https://your-deploy.vercel.app \
SUPER_ID=SUPER01 ADMIN_PW=yourpassword \
node scripts/admin-auth-test.mjs
```
Expected: all ✓, exit 0.

---

### What is NOT done yet (Part 4)

- **Scanner UI** (`src/admin/Scanner.jsx`): camera QR scan, student card display, big green APPROVE ENTRY button, red banners (ALREADY ENTERED / NOT CONFIRMED / INVALID QR), manual roll no. fallback. The `/api/admin/scan` backend is complete.
- **"Start new event" UI** in AdminApp/Dashboard (super-only modal form → `POST /api/admin/event`). Backend done.
- **Concurrency test** run against live deploy (requires DB + `.env` populated).
- **docs/RUNBOOK.md** final operational content.
- `scripts/load-test.js`.

---

### Exact next step — Part 4

> **QR Scanner UI + Start-new-event UI + concurrency test run**
>
> 1. `src/admin/Scanner.jsx` — camera via `qr-scanner`, student card, approve button, all 3 red banners, manual search fallback.
> 2. "Start new event" modal in Dashboard (super only).
> 3. Run concurrency test after deploy; report exact numbers.
> 4. Final RUNBOOK.md.

---

## Parts 1 & 2 — Foundation + Student UI (DONE)
All previous work complete and unchanged.
