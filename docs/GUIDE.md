# Committee Guide — Code vs. Admin Panel vs. Operations

Mirrors `frontend/src/content/guide.js` (rendered inside the Admin Panel under **📖 Guide**).
Rows marked **★ Super Admin** require a Super Admin login.

---

## A) Change in CODE (rebuild and redeploy)

Requires editing a file in Git, committing, and deploying to Vercel.

| What | Where | Who | Redeploy? |
|---|---|---|---|
| Landing page event title, tagline, country pills, timeline schedule, and static venue card | `frontend/src/content/landing.js` | Maintainer (Git) | **Yes** |
| Previous-year landing page photos | `frontend/public/photos/` + list filenames in `frontend/src/content/landing.js` (`photos` array) | Maintainer (Git) | **Yes** |
| Fest logo, PWA home-screen icons (192/512/maskable), and QR center emblem | Replace source PNG in `frontend/public/icons/` then run `npm run gen:icons -w frontend` | Maintainer (Git) | **Yes** |
| Theme colours (primary navy, accent gold/maroon, surface, borders) | `frontend/src/styles.css` (`:root` CSS custom properties) | Maintainer (Git) | **Yes** |
| Installed PWA app name, `short_name`, `theme_color`, and browser tab title | `frontend/vite.config.js` (`manifest` block) and `frontend/index.html` (`<title>`) | Maintainer (Git) | **Yes** |

---

## B) Change in ADMIN PANEL (no redeploy)

Takes effect immediately in Supabase with zero code changes.

| What | Where | Who | Redeploy? |
|---|---|---|---|
| Open or close student pass registration | `Admin Panel → Dashboard → Registration toggle` | Any Admin | **No** |
| Edit active event name, date, or venue shown on student registration & passes | `Admin Panel → Dashboard → Edit details` | ★ Super Admin | **No** |
| Start a brand-new event (archives current event while keeping old data exportable) | `Admin Panel → Dashboard → + New event` | ★ Super Admin | **No** |
| Increase confirmed pass limit | `Admin Panel → QR data → Limit & waiting` | ★ Super Admin | **No** |
| Approve students from the waiting list (single or bulk) | `Admin Panel → QR data → Limit & waiting` | Any Admin | **No** |
| Upload, search, or remove allowed roll numbers (Roll Master) and reset a student pass | `Admin Panel → QR data → Roll master` (`Delete ALL` requires Super Admin) | Any Admin / ★ Super Admin | **No** |
| Add, rename, reorder, or deactivate academic branches | `Admin Panel → Branches` | ★ Super Admin | **No** |
| Upload gallery photos (auto-compressed to WebP) or add/remove Google Drive album links | `Admin Panel → Add` | Any Admin | **No** |
| Add or deactivate regular Admin IDs | `Admin Panel → Admin access` | ★ Super Admin | **No** |
| Rotate the common Regular-Admin password or the separate Super Admin password | `Admin Panel → Admin access` (invalidates active sessions for that role immediately) | ★ Super Admin | **No** |

---

## C) Operations & Troubleshooting

| What | Where | Who | Redeploy? |
|---|---|---|---|
| Initial Super Admin + regular Admin credential bootstrap | `backend/config/admin-credentials.json` → `npm run provision -w backend` | ★ Super Admin | **No** |
| Full JSON backup before gates open and after the event ends (contains pass secrets) | `Admin Panel → Dashboard → Download backup` (restore via `npm run restore-backup -w backend`) | Any Admin | **No** |
| Export registered or attended student lists for college records (`.csv` and `.docx`) | `Admin Panel → Students data → CSV / DOCX buttons` | Any Admin | **No** |
| Event-day gate scanning & manual roll-number fallback when a screen is cracked | `Admin Panel → Approve` (camera QR scanner + `Search by roll no.`) | Any Admin | **No** |
| Fix a paused free-tier Supabase database (if paused after 7 days of zero traffic) | `Supabase Dashboard → Restore project` (daily Vercel cron on `/api/health` prevents pausing) | ★ Super Admin | **No** |
| Post-event security rotation (rotate passwords and deactivate outgoing committee IDs) | `Admin Panel → Admin access` | ★ Super Admin | **No** |
