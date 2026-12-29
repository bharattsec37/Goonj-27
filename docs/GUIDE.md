# Committee Guide — Code vs. Admin Panel vs. Operations

Mirrors `frontend/src/content/guide.js` (rendered inside the Admin Panel under **📖 Guide**).
Rows marked **★ Super Admin** require a Super Admin login.

---

## A) Change in CODE (rebuild and redeploy)

Requires editing a file in Git, committing, and deploying to Vercel.

| What | Where | Who | Redeploy? |
|---|---|---|---|
| Fest logo, PWA home-screen icons (192/512/maskable), and QR center emblem | Replace source PNG in `frontend/public/icons/` then run `npm run gen:icons -w frontend` | Maintainer (Git) | **Yes** |
| Theme colours (primary navy, surface, status accents, borders) | `frontend/src/styles.css` (`:root` CSS custom properties) | Maintainer (Git) | **Yes** |
| Installed PWA app name, `short_name`, `theme_color`, and browser tab title | `frontend/vite.config.js` (`manifest` block) and `frontend/index.html` (`<title>`) | Maintainer (Git) | **Yes** |
| Empty in-code fallback defaults used only before Homepage content is published | `frontend/src/content/landing.js` | Maintainer (Git) | **Yes** |

---

## B) Change in ADMIN PANEL (no redeploy)

Saved directly to Supabase with zero code changes.

| What | Where | Who | Redeploy? |
|---|---|---|---|
| Pre-launch readiness verification (8-item green/red checklist) | `Admin Panel → Dashboard → Setup checklist` | Any Admin | **No** |
| Open or close student pass registration | `Admin Panel → Dashboard → Registration toggle` | Any Admin | **No** |
| Edit active event name, date, or venue shown on student registration & passes | `Admin Panel → Dashboard → Edit details` | ★ Super Admin | **No** |
| Start a brand-new event (archives current event while keeping old data exportable) | `Admin Panel → Dashboard → + New event` | ★ Super Admin | **No** |
| Add, rename, reorder, or deactivate academic branches | `Admin Panel → Branches` | ★ Super Admin | **No** |
| Upload branch-wise student lists (`.csv` / `.xlsx`, column mapper, merge mode), download CSV template, or view branch students | `Admin Panel → Branches → Branch cards` (or `QR data → Roll master`) | Any Admin | **No** |
| Replace all master roll data for a branch (session-finalized, keeps registered students' master rows), clear branch data, or move conflicting rolls across branches | `Admin Panel → Branches → Upload` (`Replace` / `Move conflicts`) or `Delete data` | ★ Super Admin | **No** |
| View live Registered vs. Attended branch chart (or table toggle) and export `.csv` / `.docx` reports | `Admin Panel → Students data` | Any Admin | **No** |
| Edit public Landing page hero, schedule timeline, venue/map, announcements (also shown on Home tab), about, contact, and footer (~60 s CDN refresh) | `Admin Panel → Homepage` (`Live preview` + `Save & Publish`) | Any Admin | **No** |
| Revert Homepage to any of the last 20 revisions or reset Homepage to neutral defaults | `Admin Panel → Homepage → Revisions` | ★ Super Admin | **No** |
| Add, replace (cache-busted version bump), reorder, hide, or remove 9:16 (`1080×1920` ±1%, ≤ 350 KB WebP + `200×356` thumb) transparent story Photo Booth frames (max 12), toggle Story safe-zone overlay, or download `1080×1920` template PNG | `Admin Panel → Photo frames` | ★ Super Admin | **No** |
| Set or clear Student Upload & Official Event Photo Google Drive links (unset shows disabled `Coming Soon`) | `Admin Panel → Photo Drive` (`https://drive.google.com` or `docs.google.com` only) | Any Admin | **No** |
| Upload gallery highlight photos (auto-compressed WebP) and toggle `"Show on homepage"` | `Admin Panel → Add` (or `Homepage → Section 6`) | Any Admin | **No** |
| Increase confirmed pass limit | `Admin Panel → QR data → Limit & waiting` | ★ Super Admin | **No** |
| Approve students from the waiting list (single or bulk) or reset a student pass | `Admin Panel → QR data` | Any Admin | **No** |
| Add/deactivate regular Admin IDs or rotate Common Regular-Admin / Super-Admin passwords | `Admin Panel → Admin access` | ★ Super Admin | **No** |

---

## C) Operations, Google Drive Permissions & Troubleshooting

| What | Where | Who | Redeploy? |
|---|---|---|---|
| **Google Drive sharing permissions** | **Official photos folder (`main_drive_url`):** Share as *Anyone with the link → Viewer* (read/download only). **Student upload folder (`upload_drive_url`):** In personal Google Accounts (*My Drive*), Google only offers *Viewer / Commenter / Editor* — granting *Editor* lets anyone with the link delete or move others' files. Prefer a Google Workspace *Shared Drive* folder with the **Contributor** role (can add files, cannot delete), or periodically move uploaded files into the Viewer-only Official folder as backup. | Any Admin | **No** |
| Initial Super Admin + regular Admin credential bootstrap | `backend/config/admin-credentials.local.json` → `npm run provision` | ★ Super Admin | **No** |
| Verify Supabase database migrations (`001`–`009`) match expected schema | `npm run db:check` (or `Admin Panel → Dashboard` schema warning banner / `GET /api/health` `schema_ok`) | Maintainer / Any Admin | **No** |
| Full JSON v2 backup before gates open and after the event ends (contains pass secrets, branch rolls, frames metadata, and homepage) | `Admin Panel → Dashboard → Download backup` (restore via `npm run restore-backup -w backend`) | Any Admin | **No** |
| Event-day gate scanning (shows Name, Branch, Year/Section, Roll) & manual roll-number fallback | `Admin Panel → Approve` (camera QR scanner + `Search by roll no.`) | Any Admin | **No** |
| Fix a paused free-tier Supabase database (if paused after 7 days of zero traffic) | `Supabase Dashboard → Restore project` (daily Vercel cron on `/api/health` prevents pausing) | ★ Super Admin | **No** |
| Post-event security rotation (rotate passwords and deactivate outgoing committee IDs) | `Admin Panel → Admin access` | ★ Super Admin | **No** |
