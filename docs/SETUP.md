# SETUP

Complete, step-by-step guide. Everything here runs on free tiers only.
Estimated first-time setup time: 30 minutes.

---

## Prerequisites

- A GitHub account
- A Supabase account (sign up with GitHub at supabase.com)
- A Vercel account (sign up with GitHub at vercel.com)
- Node.js 20 installed on your computer

---

## 1. Push the code to GitHub

1. Create a new **private** repository on GitHub called `goonj-pass`.
2. In the project folder on your computer run:
   ```
   git init
   git add .
   git commit -m "initial structure"
   git remote add origin https://github.com/YOUR_USERNAME/goonj-pass.git
   git push -u origin main
   ```

---

## 2. Create the Supabase project (Mumbai region, free tier)

1. Open supabase.com and click **New project**.
2. Set:
   - Name: `goonj-pass`
   - Region: **Southeast Asia (Mumbai) — ap-south-1**  ← this must match Vercel region bom1
   - Database password: generate a strong one and save it
3. Click **Create new project** and wait 2-3 minutes for provisioning.
4. Open **Settings → API** and copy:
   - **Project URL** → this is your `SUPABASE_URL`
   - **service_role (secret)** key → this is your `SUPABASE_SERVICE_ROLE_KEY`
   - Keep the anon key private and do not use it anywhere in this project.

---

## 3. Run the database migration

1. In the Supabase dashboard open **SQL Editor → New query**.
2. Open `supabase/migrations/001_init.sql` from this project, copy the **entire file**, paste it, and click **Run**.
3. It should complete with no errors. If you see "already exists" errors on a re-run, that is fine.
4. Verify: open **Table Editor** and confirm these tables exist:
   `events`, `branches`, `roll_master`, `registrations`, `admins`, `settings`,
   `admin_logins`, `gallery_items`, `audit_log`, `recover_attempts`

---

## 4. Set the admin password

The migration seeds a placeholder hash. You must replace it before anyone logs in.

**Generate the bcrypt hash on your computer:**

```
node -e "
const b = require('bcryptjs');
b.hash('YOUR_STRONG_PASSWORD', 12).then(h => console.log(h));
"
```

Replace `YOUR_STRONG_PASSWORD` with the real password. Copy the printed hash (starts with `$2a$12$…`).

**Set it in the database:**

```sql
UPDATE settings
SET value = '$2a$12$YOUR_COPIED_HASH_HERE'
WHERE key = 'admin_password_hash';
```

Paste and run this in the Supabase SQL Editor.

**Verify the super admin row:**

```sql
SELECT id, name, is_super, active FROM admins;
```

You should see `SUPER01 | Super Admin | true | true`.
Rename or add more admin rows as needed (see the RUNBOOK for how to add via the panel).

---

## 5. Generate environment variable values

You need three generated secrets:

```
# JWT_SECRET — long random hex string
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"

# CRON_SECRET — same method
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Pick a simple cookie name, e.g. `goonj_admin`.

---

## 6. Create the Vercel project

1. Open vercel.com → **Add New Project** → Import your `goonj-pass` GitHub repository.
2. Framework preset: **Vite**.
3. Leave build settings as default (`vite build`, output `dist`).
4. Do NOT deploy yet — set env vars first.

---

## 7. Add environment variables in Vercel

Go to **Settings → Environment Variables** and add all five for **Production**, **Preview**, and **Development**:

| Variable | Value |
|---|---|
| `SUPABASE_URL` | The Project URL from step 2 |
| `SUPABASE_SERVICE_ROLE_KEY` | The service_role secret from step 2 |
| `JWT_SECRET` | The hex string from step 5 |
| `ADMIN_COOKIE_NAME` | e.g. `goonj_admin` |
| `CRON_SECRET` | The second hex string from step 5 |

> **Important**: `SUPABASE_SERVICE_ROLE_KEY` is a secret that grants full database access.
> Never put it in front-end code or commit it to git.

---

## 8. Deploy

1. In Vercel click **Deploy** (or push any commit to trigger an automatic deploy).
2. After deploy completes, open `https://your-deploy.vercel.app/api/health`.
   You should see: `{"ok":true,"ts":"..."}`.
3. If you see a 503 DB_ERROR, check that `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set correctly.

---

## 9. Enable the daily health cron

Vercel Hobby tier supports one cron job. The `vercel.json` already configures it:

```json
"crons": [{ "path": "/api/health", "schedule": "0 3 * * *" }]
```

This fires every day at 03:00 UTC, which keeps the free Supabase project from pausing due to inactivity.
Confirm in the Vercel dashboard under **Settings → Cron Jobs** that it appears.

---

## 10. Verify end-to-end

1. Open the site on your phone. The blank page should show "API OK ✓".
2. Open `/api/public/config` — should return the active event and branches.
3. Open `/admin` and log in with `SUPER01` and the password you set.
4. Navigate to Admin Access and change the password immediately.
5. Upload a roll master list (even one test row) and open registration.
6. Register a test roll number, check the QR pass, and confirm attendance in the scanner.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY` | Add both env vars in Vercel and redeploy |
| `No active event found` | Run the migration again; check the events table has `is_active=true` |
| Admin login says "Password not configured" | Re-run step 4 to set the bcrypt hash in settings |
| `DB_ERROR` from /api/health | Supabase project may be paused — restore it from the Supabase dashboard |
| Cron not running | Check Vercel dashboard → Settings → Cron Jobs; Hobby tier allows one cron |
