# RUNBOOK — Event Operations, Bandwidth Notes & Manual Device Checklist

Plain-English operating procedures for the committee before, during, and after the event.

---

## 1. Before the Event (2–3 Days Out)

1. Verify live deployment health: run `npm run smoke -- https://<your-deploy>.vercel.app` (all checks must print `✓`).
2. Open `/admin` and sign in with `SUPER01` and the **Super Admin password**.
3. Follow the **Setup checklist** card on **Dashboard** until every required item is `✓ Ready`:
   - **Event details:** Click **✎ Edit details** → set real Event Name, Date (`YYYY-MM-DD`), and Venue (or **+ New event** to archive last year's event).
   - **Branches & Student Roll Data:** Open **🌿 Branches** → add/rename/reorder active branches → click **⬆ Upload** on each branch card to import that branch's `.csv` or `.xlsx` list (never commit real student files to Git). Format Excel roll columns as **Text** so leading zeros stay intact and scientific notation (`1.23E+11`) does not occur.
   - **Pass limit:** Open **🔑 QR data → Limit & waiting** → set your confirmed venue capacity `N`.
   - **Homepage:** Open **🏠 Homepage** → enter hero title/subtitle, schedule timeline, venue/map URL, announcements, and highlight photos → check **👁 Live preview** → click **Save & Publish** (CDN cache updates public visitors within ~60 seconds).
   - **Photo Booth frames:** Open **🎞 Photo frames** → download the `1080×1920` safe-zone template PNG (keeps logos/text out of the top/bottom `250 px` Instagram/WhatsApp Story UI bars and `50 px` side margins) → upload 1–12 transparent `9:16` (`1080×1920` ±1%) PNG/WebP overlays and verify with **Show safe zone**.
   - **Event Photo Drive (optional pre-event):** Open **📁 Photo Drive** → set the Student Upload folder URL and Official Photos (Viewer-only) folder URL → click **Test link ↗** on each. Unset links safely render a disabled **Coming Soon** card.
4. Open **👥 Admin access**:
   - Add an individual Regular Admin ID + Name for each gate committee member.
   - Set a fresh **Common Regular-Admin Password** and share it **only** with gate members (never share the Super Admin password).
5. On **Dashboard**, click **⬇ Download backup** (pre-event baseline), then click **Open** on the Registration toggle.
6. On every gate phone: open `/admin` in Chrome/Safari, sign in with that member's Admin ID + common password, grant Camera permission once, and charge the phone to 100%.

---

## 2. Event Day (At the Gate & In Venue)

1. Gate members open `/admin` → **📷 Approve**.
2. Point the rear camera at the student's QR pass:
   - **Valid confirmed pass:** Student card displays **Name, Branch, Year / Section, and Roll No.** → tap **✓ APPROVE ENTRY** → green `✅ ENTRY APPROVED` screen auto-returns to scanning in 2 seconds.
   - **⛔ ALREADY ENTERED (red banner):** Shows exact entry timestamp and the name of the admin who scanned them in. Refuse duplicate entry.
   - **⏳ NOT CONFIRMED (amber banner):** Student is on the waiting list. Direct them to the help desk.
   - **❌ INVALID QR (red banner):** Unrecognized QR code.
3. **Cracked screen / camera failure fallback:** Tap **🔍 Search by roll no. (manual)**, type the roll number from their physical ID card, verify name & branch/year, and tap **✓ APPROVE ENTRY**.
4. **Live branch attendance monitoring:** Open **📋 Students data** to view the live **Registered vs. Attended** grouped bar chart (or toggle **Show as table**). It auto-refreshes every 30 seconds while the tab is visible.
5. **Live announcements:** Post gate/stage updates under **🏠 Homepage → Announcements**; active announcements appear within ~60 seconds on both `/landing` and the installed `/home` tab.

---

## 3. Free-Tier Bandwidth Impact Note (Photo Booth & Homepage CDN)

- **Student photos use 0 bytes of server bandwidth and 0 bytes of database/storage:** Photo Booth camera capture, EXIF file decoding, pan/zoom, frame compositing (`1080×1920`, `9:16`), and JPEG export (`q = 0.92`) run **100% client-side on the student's phone**.
- **Photo Booth frame overlays (500 students):** Thumbnails (`200×356`, `≤ 20 KB` WebP) load first in the frame strip; a full `1080×1920` frame (`≤ 350 KB` WebP; bucket hard-capped at `512 KB`) is fetched **only when selected**, then cached locally by Workbox (`frames-images` `CacheFirst`, `maxEntries: 30`). Even if all 500 students browse 12 thumbnails (`12 × 20 KB = 240 KB`) and select 2 different full frames (`2 × 350 KB = 700 KB`), total egress is `500 × 0.94 MB ≈ 470 MB` (`~295 MB` if selecting 1 frame) — under **5%** of the Supabase Free monthly egress quota (`5 GB` cached + `5 GB` uncached).
- **Homepage & Frames APIs:** `GET /api/public/site` (`s-maxage=30, stale-while-revalidate=300`) and `GET /api/frames` (`s-maxage=60, stale-while-revalidate=300`) are absorbed by Vercel's edge CDN so 500 simultaneous visitors do not hit Postgres directly.

---

## 4. After the Event

1. On **Dashboard**, click **Close** on the Registration toggle.
2. Open **Students data** → export **Registered** and **Attended** in both `.csv` and `.docx`.
3. On **Photo Drive**, add or verify the **Official event photos (download only)** Google Drive link (*Anyone with the link → Viewer*) so students can download official albums.
4. On **Dashboard**, click **⬇ Download backup** (`schema_version: 2`) and store the JSON encrypted offline.
5. Open **Admin access** (as Super Admin): deactivate outgoing gate Admin IDs and rotate both the **Common Regular-Admin Password** and the **Super Admin Password**.

---

## 5. Fix: "Supabase Project Is Paused"

Free Supabase projects pause after 7 consecutive days of database inactivity if the daily cron has not run.

1. Log into `https://supabase.com/dashboard`, select the project, and click **Restore project** (takes 2–3 minutes; zero data is lost).
2. Confirm in **Vercel Dashboard → Settings → Cron Jobs** that `/api/health` (`0 3 * * *`) is enabled.
3. Re-run `npm run smoke -- https://<your-deploy>.vercel.app` to confirm `/api/health` returns `200`.

---

## 6. Numbered Manual Phone Test List (Requires Physical Devices)

Automated unit, SQL, HTTP, and Playwright suites cover desktop/mobile viewports (`320–768 px`, landscape, `200%` font scale), fake-camera `1080×1920` (`9:16`) Photo Booth export, `.xlsx` branch uploads, and offline Service Worker reloads. Run these 12 physical-device checks once before opening registration:

1. **Android Chrome PWA install:** Open `https://<deploy>.vercel.app` on Android Chrome → tap **Add Goonj Pass to Home Screen** → launch from home screen → confirm standalone `/home` launch.
2. **iOS Safari Add-to-Home-Screen:** Open on iPhone Safari → follow 3-step `Share → Add to Home Screen` instructions → launch home-screen icon → confirm standalone `/home` launch and safe-area notch padding.
3. **In-app browser warning:** Open the link inside WhatsApp or Instagram → confirm the amber **"Open this page in Chrome or Safari"** warning appears.
4. **Offline pass & Landing survival:** View `/landing` and `/pass` on a phone → enable **Airplane Mode** → close and reopen the app → confirm both `/landing` (cached `/api/public/site`) and `/pass` (QR code) render offline.
5. **iPhone installed PWA Photo Booth camera:** From `/pass` in the installed iOS PWA, tap **Open Photo Booth** → tap **Open Camera** → confirm front camera is mirrored, tap **Flip** to test rear camera, capture, pan/zoom with two fingers, and confirm camera indicator dot turns off immediately after capture or leaving `/booth`.
6. **Web Share API save to Photos:** In `/booth` on iPhone Safari/PWA and Android Chrome, tap **Save photo** → confirm native Share sheet opens allowing **Save Image** to Photos (`1080×1920` `9:16` JPEG), and confirm iOS tap-and-hold preview works as fallback.
7. **Low-end Android memory check:** On a budget Android phone (≤ 4 GB RAM), pick a full-resolution 12–48 MP camera photo from the device gallery in `/booth` → confirm downscaling (`≤ 2048 px`) keeps pan/zoom smooth without tab crash.
8. **Offline Photo Booth with cached frame:** Load `/booth` online and select an event frame once → enable **Airplane Mode** → capture/pick a new photo and apply that cached frame → confirm `Save photo` exports an untainted `1080×1920` JPEG offline.
9. **Real Google Drive links:** On a student phone not signed into the committee Google account, open the **Gallery** tab → tap **Official event photos** (confirm view/download only, no delete option) and **Upload your event photos** (confirm upload access matches your Workspace Contributor / Drive setup).
10. **Physical rear-camera QR scan:** Open `/admin` → **Approve** on Phone A and display a student's `/pass` QR on Phone B at ~25% brightness → confirm decode in `< 1 s` and verify Name, Branch, Year/Section, and Roll appear on the card.
11. **Torch toggle:** Inside **Approve** on an Android gate phone, tap **🔦 On / Off** and confirm the rear flashlight toggles.
12. **Repeat scan red banner:** Scan the same pass a second time → confirm `⛔ ALREADY ENTERED` displays immediately with timestamp and the first admin's name.
