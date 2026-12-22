# RUNBOOK

What to do, in plain English. If something breaks, read the section that matches the situation.

## Before the event (2-3 days out)

1. Log in at `/admin` as a Super Admin.
2. "Start new event" if not already done: event name, date, venue, pass limit.
3. Upload the roll master list (allowed roll numbers, with names where possible). Registration only works for rolls on this list.
4. Add branches if the list changed this year.
5. Add gallery photos and Drive links for the student Gallery tab.
6. Create admin IDs for every committee member who will hold a scanner phone.
7. Change the common admin password and share it only with the committee.
8. On each scanner phone: install the app or open `/admin` in Chrome, log in, and keep the phone charged.
9. Post the pass link and QR everywhere students register.

## Event day

1. One committee member opens `/admin` -> Approve (scanner) at each gate.
2. Point the camera at the student's QR and tap the big green button.
3. Green means entered. Red banners mean: already entered (time and admin name shown), not confirmed (waiting list), or invalid QR.
4. If a phone camera fails, use "Search by roll no." in the scanner and approve from the card.
5. If many students are stuck on "waiting", an admin raises the limit in "QR data" or approves students from the waiting list.
6. If a student lost their pass, an admin uses "Reset pass" so they can register again on their phone.

## After the event

1. Export registered and attended students (.docx/CSV) from "Students data".
2. Download the backup from "Backup".
3. Keep the event archived. Do not delete anything; next year starts a fresh event and old data stays exportable.
4. Change the common admin password and remove the accounts of members who have left the committee.

## Fix: "Supabase project is paused"

Free Supabase projects pause after a week of inactivity.

1. Open the Supabase dashboard and click **Restore**. Wait a few minutes.
2. The daily Vercel cron to `/api/health` keeps it awake from then on. Confirm the cron exists in `vercel.json`.

## Change the admin password

1. Log in as Super Admin -> Admin access.
2. Use the change-password control, confirm, and share the new password with committee members only.
3. Everyone logs in again with their own Admin ID and the new password.

## Start a new event (next year's team)

1. Log in as Super Admin -> Start new event: name, date, venue, limit.
2. Upload the new roll master list and branch list.
3. Update gallery photos and Drive links.
4. Students of the new batch register exactly as before. Nothing in the code changes.
