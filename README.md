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

### Sign-in, units and Admin screen
With `logUrl` set, each person signs in on the page with their **User ID and PIN** (4 to 8 digits).
People are added by typing rows in the **Users** tab (User ID = staff ID, Name, Business Unit, tick boxes
Walker / Owner / Admin / Active) or in the Admin screen. The User ID can be a staff ID, a Gmail address or a phone number (case does not matter; a phone number matches with or without its leading 0). Anyone with no PIN yet signs in with the common
**starting PIN** written in cell C1 of the Users tab and must choose their own PIN right then (the starting
PIN is refused as their own). They can change it any time (tap their name chip). 5 wrong PINs lock the ID
for 15 minutes; Admin "Reset PIN" puts a person back on the starting PIN. Only rows with Active ticked can
sign in. PINs are kept only scrambled (salted) in hidden column Q. An older Users tab (Email in B, Roles
text in G) is moved to this layout by the script itself on its first run. The phone stays
signed in for 30 days. Switching a person off, or resetting their PIN, signs out all their phones.
Email is optional.

- **Roles** can be more than one (e.g. Walker, Owner, Admin). Walker sends findings, Owner gets findings
  to close, Admin manages people and settings and sees all units.
- **Business Unit**: people see and assign only to people of their own unit. The script checks this, not only
  the page. Admin sees and assigns across all units.
- **Photo**: a coloured circle with initials; the Admin can paste a photo link for a person (More, in People).
- **Admin screen** (Admin tab on the page): People (add with staff ID, name, unit, roles, on/off, Reset PIN; "Not yet signed in" mark), Units, Areas
  (shared for a unit or all units), Categories (shared, and the default owner of each category in each unit).
  It writes the **Users** and **Gemba Settings** tabs; nothing is deleted, "off" only hides.
- Very first start: while no Admin has a PIN yet, an Admin row signs in with its User ID and chooses its PIN
  then. After that only an Admin sets or resets PINs.

Update the script: Extensions > Apps Script, replace the code with `apps-script/Code.gs`, then
Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy (the web address stays the
same) (no new permission is needed).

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

সহজ কথায়: সবাই নিজের User ID আর PIN দিয়ে মাসে একবার ঢোকে। Admin গুগল শিটের Users ট্যাবে স্টাফ আইডি আর নাম লিখে টিক দিয়ে দেয় (বা পেজ থেকেই যোগ করে); সবাই প্রথমবার কমন শুরুর PIN দিয়ে ঢুকে নিজের PIN বানায়, কে কোন ইউনিটে আর কী কাজ (Walker/Owner/Admin, একসাথে একাধিকও) ঠিক করে দেয়। যে ঘুরে দেখে সে সমস্যা লেখে আর নিজের ইউনিটের কাকে কাজটা দেবে ছবি দেখে বেছে দেয়। যার কাজ সে শুধু নিজেরগুলো দেখে, কী করল লেখে, ছবি তোলে, Closed চাপে, গ্রুপে শেয়ার করে। অন্য ইউনিটের কাউকে কাজ দেওয়া যায় না, শুধু Admin পারে। শিটে সব হিসাব জমা থাকে।
