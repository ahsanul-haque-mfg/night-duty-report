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

### Google sign-in, units and Admin screen
With `logUrl` and `googleClientId` set, each person signs in once per phone with **Sign in with Google**.
The sheet's script asks Google to confirm the Gmail, then looks it up in the **Users** tab. No passwords,
no IDs to type; the phone keeps a session for 60 days. Switching a person off signs out all their phones.

- **Roles** can be more than one (e.g. Walker, Owner, Admin). Walker sends findings, Owner gets findings
  to close, Admin manages people and settings and sees all units.
- **Business Unit**: people see and assign only to people of their own unit. The script checks this, not only
  the page. Admin sees and assigns across all units.
- **Photo**: the Google profile photo is saved on first sign-in; until then a coloured circle with initials.
- **Admin screen** (Admin tab on the page): People (add by Gmail, unit, roles, on/off), Units, Areas
  (shared for a unit or all units), Categories (shared, and the default owner of each category in each unit).
  It writes the **Users** and **Gemba Settings** tabs; nothing is deleted, "off" only hides.
- The sheet owner's first sign-in fills their Gmail into the first Admin row that has none, so the owner
  cannot be locked out.

One-time Google setup: Google Cloud console > new project > Google Auth Platform (External, app name,
support email) > Clients > Create client > Web application > Authorized JavaScript origins
`https://ahsanul-haque-mfg.github.io` > copy the Client ID. Paste it at the top of `Code.gs`
(`CLIENT_ID`) and in `config.js` (`googleClientId`). It is not a secret.
Then Deploy > Manage deployments > Edit > Version: New version > Deploy (the web address stays the same)
and allow the new permission (the script now asks Google to check sign-ins).

Note: Google sign-in does not work inside some in-app browsers. Open the link in Chrome (WhatsApp on
Android opens Chrome by itself).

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

- The walker picks an owner for each finding (name with photo). The Admin's default owner for the category
  in that unit is pre-picked; one tap changes it, or "Unassigned".
- An owner signs in → **My Findings** tab → writes what was done → adds an after photo/video → **✓ Closed**
  → shares a "Closed" card to the WhatsApp group.
- "Not mine" sends it to another owner of the same unit; the sheet keeps a Forward Log (who, to whom, when).
- The sheet keeps text plus one small copy (about 20 KB) of each finding's first photo, so the owner sees
  the problem. Full photos, videos and after photos stay on the phone and go into WhatsApp.

সহজ কথায়: সবাই নিজের Gmail দিয়ে একবার ঢোকে। Admin পেজ থেকেই লোক যোগ করে, কে কোন ইউনিটে আর কী কাজ (Walker/Owner/Admin, একসাথে একাধিকও) ঠিক করে দেয়। যে ঘুরে দেখে সে সমস্যা লেখে আর নিজের ইউনিটের কাকে কাজটা দেবে ছবি দেখে বেছে দেয়। যার কাজ সে শুধু নিজেরগুলো দেখে, কী করল লেখে, ছবি তোলে, Closed চাপে, গ্রুপে শেয়ার করে। অন্য ইউনিটের কাউকে কাজ দেওয়া যায় না, শুধু Admin পারে। শিটে সব হিসাব জমা থাকে।
