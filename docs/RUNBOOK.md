# RUNBOOK — Event Operations & Manual Device Checklist

Plain-English operating procedures for the committee before, during, and after Goonj.

---

## 1. Before the Event (2–3 Days Out)

1. Verify database health: run `npm run smoke -- https://<your-deploy>.vercel.app` (all checks must show `✓`).
2. Open `/admin` and sign in with `SUPER01` and the **Super Admin password**.
3. Check the active event header on **Dashboard**:
   - Use **✎ Edit details** to update event name, date, or venue, OR **+ New event** if archiving last year's event.
   - Check **Branches** (`🌿 Branches`) — add, rename, reorder, or deactivate departments as needed.
4. Open **QR data → Limit & waiting** and confirm the confirmed **Pass limit** (e.g., `500` or `1000`).
5. Open **QR data → Roll master** and bulk-upload allowed student roll numbers (`ROLLNO,Full Name` per line). Including names enables self-service **Get my pass back** recovery.
6. Open **Add** (Gallery Manager) to upload compressed WebP event photos and Google Drive album links.
7. Open **Admin access**:
   - Add an individual Regular Admin ID + Name for each gate committee member.
   - Set a fresh **Common Regular-Admin Password** (≥ 12 chars) and share it **only** with gate members (never share the Super Admin password).
8. On **Dashboard**, click **Open** on the Registration toggle, then download a pre-event backup (**⬇ Download backup**).
9. On every gate phone: open `/admin` in Chrome/Safari, sign in with that member's Admin ID + common password, grant Camera permission once, and charge the phone to 100%.

---

## 2. Event Day (At the Gate)

1. Gate members open `/admin` → **📷 Approve**.
2. Point the rear camera at the student's QR pass:
   - **Valid confirmed pass:** Student card appears → tap the large green **✓ APPROVE ENTRY** button → green `✅ ENTRY APPROVED` screen auto-returns to camera after 2 seconds.
   - **⛔ ALREADY ENTERED (red banner):** Shows exact entry timestamp and the name of the admin who scanned them in. Refuse duplicate entry.
   - **⏳ NOT CONFIRMED (amber banner):** Student is still on the waiting list. Direct them to the help desk (or approve them in **QR data → Limit & waiting** if capacity allows).
   - **❌ INVALID QR (red banner):** Unrecognized QR code.
3. **Cracked screen / camera failure fallback:** Tap **🔍 Search by roll no. (manual)** under the viewfinder, enter the student's ID-card roll number, verify their physical college ID card against the name on screen, and tap **✓ APPROVE ENTRY**.
4. **Student lost pass / cleared browser data:**
   - Tell them to tap **Get my pass back** on their phone (matches Roll No. + Name against Roll Master; locks for 15 minutes after 5 wrong guesses).
   - If Roll Master had no name for their roll, help-desk admin uses **QR data → Roll master → Reset a student's pass** after checking their college ID card so they can register again.
5. **Waiting list filling up:** Super Admin can raise the limit in **QR data → Limit & waiting**, or any admin can approve selected waiting students directly.

---

## 3. After the Event

1. On **Dashboard**, click **Close** on the Registration toggle.
2. Open **Students data**:
   - Export **Registered** (`.csv` and `.docx`).
   - Switch to **Attended** and export **Attended** (`.csv` and `.docx`).
3. On **Dashboard**, click **⬇ Download backup** and store the JSON encrypted (it contains pass tokens).
4. Open **Admin access** (as Super Admin):
   - Remove (deactivate) outgoing gate Admin IDs (their active sessions terminate on the very next request).
   - Rotate both the **Common Regular-Admin Password** and the **Super Admin Password**.
5. Do **not** delete the event or registrations — next year's Super Admin clicks **+ New event** and historical data stays archived.

---

## 4. Fix: "Supabase Project Is Paused"

Free Supabase projects pause after 7 consecutive days of database inactivity if the daily cron has not run.

1. Log into `https://supabase.com/dashboard`, select the project, and click **Restore project** (takes 2–3 minutes; zero data is lost).
2. Confirm in **Vercel Dashboard → Settings → Cron Jobs** that `/api/health` (`0 3 * * *`) is enabled.
3. Re-run `npm run smoke -- https://<your-deploy>.vercel.app` to confirm `/api/health` returns `200`.

---

## 5. Numbered Manual Phone Test List (Requires Physical Devices)

Automated Playwright tests cover desktop/headless Chrome, Service Worker offline reload, and `qr-scanner` canvas decoding. Run these 8 physical-device checks once before opening registration:

1. **Android Chrome PWA install:** Open `https://<deploy>.vercel.app` on Android Chrome → tap **Add Goonj Pass to Home Screen** → launch from home screen → confirm it opens directly to `/home` (Audience/Gallery tabs) in standalone mode without browser URL bar.
2. **iOS Safari Add-to-Home-Screen:** Open on iPhone Safari → confirm 3-step `Share → Add to Home Screen` instructions appear → add to home screen → launch icon → confirm standalone `/home` launch.
3. **In-app browser warning:** Send the link inside WhatsApp or Instagram DM → tap it → confirm the amber **"You are using an in-app browser. Open this page in Chrome or Safari"** alert appears at the top.
4. **Offline pass survival on real phone:** Register a test roll number on a phone → view the QR pass → turn on **Airplane Mode** → force-close and reopen the installed PWA → confirm the student's name, roll number, and styled QR code render cleanly with zero network.
5. **Physical rear-camera QR scan:** Open `/admin` → **Approve** on Phone A (gate scanner) and display the student QR pass on Phone B at ~25% screen brightness → confirm rear camera locks onto and decodes the QR in under 1 second.
6. **Torch toggle:** Inside **Approve** on an Android gate phone in a dim room, tap **🔦 On / Off** and confirm the rear flashlight toggles.
7. **Repeat scan red banner:** Scan the exact same QR on Phone B a second time (or from a second gate phone logged in as another Admin ID) → confirm `⛔ ALREADY ENTERED` displays immediately with timestamp and the first admin's name.
8. **Camera permission denied recovery:** Deny camera permission in browser settings → open **Approve** → confirm the platform-specific camera instructions and **Search by roll no.** fallback appear and can approve entry manually.
