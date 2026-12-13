# Control Duty Report (PWA)

Phone app for control duty officers to log building-wise night surveillance findings (housekeeping, safety, security, working environment) with photos
and generate a one-sheet Excel report (photos embedded) to share on WhatsApp.

- Everything runs on the phone: no server, no database, no login.
- Works offline after the first open. Drafts auto-save on the phone (IndexedDB).
- First open: one-time profile (name, designation), pre-fills every report. No login or server.
- Each user can add or remove buildings and floors; changes stay on that phone only. Removed items can be restored.
- Settings backup file (profile + building list) to move to a new phone.
- Visible creator credit at the bottom of the app; tap for contact (call, WhatsApp).
- Review screen before every send: check details, edit any finding, then confirm.
- Second tab: Gemba Walk Report for any area (photo + category + short finding, time stamped, optional OK/Not OK), Excel grouped by category.
- Video clips (record or pick, up to 60 s / 25 MB each) on any finding; the report shows the first frame marked V1, V2 and the clips are sent with the report.
- WhatsApp/Email: report and clips go through the phone share menu. Android Chrome cannot share Excel files, so there the same report is sent as a PDF; Excel stays available via the Excel button.
- Photos are compressed to ~100 KB each so the Excel stays WhatsApp-friendly.

## Change buildings / floors
Edit `config.js` only. Then bump `CACHE_VERSION` in `sw.js` and the `?v=` numbers in `index.html` so phones pick up the change.

## Excel layout
SL | Building | Floor / Area | Finding | Photos (2 per row; more photos continue on extra rows).
Building cell is merged across all its findings. A4 portrait, fit to width.

## Google Sheet record (usage + Gemba follow-up)
When `logUrl` in `config.js` is set, each report sent or saved adds one row to the **Usage Log** tab,
and each Gemba finding adds (or updates, by its Finding ID) one row in the **Gemba Findings** tab of
the Project Tracker sheet. Owner, feedback, status and closure are then filled in the sheet.
Rows wait on the phone when offline and go later; the page never waits for the sheet.
Only names typed on the page, area, counts and finding text are sent (no photos, phones or emails).

One-time setup (sheet owner): open the sheet on a computer, Extensions > Apps Script, paste
`apps-script/Code.gs`, Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone,
then put the web-app address in `logUrl`. Other tools (e.g. Prism on Telegram/Web) can post usage
rows to the same address with the format at the top of `Code.gs`.

### User IDs
With `logUrl` set, each phone is asked once for a User ID. The admin keeps the list in the **Users**
tab (User ID, Name, Company, Area / Role, Active, Send Findings). Active = No stops that phone the
next time it opens with internet. Send Findings = No: that user's reports are counted in the Usage
Log, but their findings do not go to Gemba Findings. The Owner box on a finding suggests active
names from the same company (typing any name still works).
Give IDs a few random digits (e.g. SH-4821, not SH-001) so they cannot be guessed.
Limit: this is a public web page. The ID screen is a gate, not a vault: it stops casual use and shows
who uses the page, but a skilled person can copy the code. Nothing secret is kept in the page.

## Gemba finding IDs and categories
Each finding gets a fixed ID such as `GW-261213-0931-01` (walk date, start time, number), shown in
the report and used in the sheet. Users can add their own categories with **+ Category**
(basic categories stay locked; custom ones are saved on the phone and can be deleted with ⚙).

## Install on phone
Open the link in Chrome (Android) or Safari (iPhone) > menu > "Add to Home Screen".

## License
© 2026 Ahsanul Haque. All rights reserved. Free to use through the official link only.
Copying, modifying, rebranding or selling the code is not permitted without written permission. See [LICENSE](LICENSE).

### Owner follow-up (My Findings)

Roles in the Users tab: **Walker** sends findings, **Owner** closes the ones sent to them, **Admin** sees all open findings and assigns.

- The walker picks an owner for each finding. "Default for Categories" in Users pre-picks one (e.g. Safety → Jamal); one tap changes it, or "Unassigned".
- An owner opens the same link with their ID → **My Findings** tab → writes what was done → adds an after photo/video → **✓ Closed** → shares a "Closed" card to the WhatsApp group.
- "Not mine" sends it to another person; the sheet keeps a Forward Log (who sent it to whom, when).
- The sheet keeps text plus one small copy (about 20 KB) of each finding's first photo, so the owner sees the problem. Full photos, videos and after photos stay on the phone and go into WhatsApp.
- The ID is a door, not a lock: anyone who knows a valid ID can open the page as that person. Use random IDs, switch off people who leave (Active = No).

সহজ কথায়: যে ঘুরে দেখে সে সমস্যা লেখে আর কার কাজ সেটা বেছে দেয়। যার কাজ সে নিজের ID দিয়ে ঢুকে শুধু নিজের সমস্যাগুলো দেখে, কী করল লেখে, ছবি তোলে, Closed চাপে, গ্রুপে শেয়ার করে। শিটে সব খোলা/বন্ধ হিসাব জমা থাকে।
