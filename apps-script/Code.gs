/* Receives rows from the report page (and any other tool) and writes them into
   the Project Tracker sheet. It also checks user IDs for the page.
   Paste this into the sheet's Apps Script and deploy it as a web app
   (see README, "Google Sheet record").

   Tabs it uses (they must exist with these names):
     "Users"           header in row 2, data from row 3   (filled by the admin in the sheet)
     "Usage Log"       header in row 2, data from row 3   (one row per use of a tool)
     "Gemba Findings"  header in row 4, data from row 5   (one row per finding; same ID = same row)

   What the web address can do (nothing else):
     - answer "is this ID allowed?" and, for an active ID, list the people of the same company;
     - list the open findings assigned to that ID (Admin: all open findings);
     - add usage rows, add/update findings, and write an owner's feedback on their own findings.
   It cannot delete anything, and it never touches the Projects / Follow-ups / other tabs.

   Any tool can add usage rows by POSTing:
     {"type":"usage","rows":[{"at":"2026-12-13T07:30:00Z","tool":"Prism","module":"Planning",
       "mode":"Telegram","uid":"SH-4821","user":"...","role":"...","area":"...","action":"...",
       "items":1,"remarks":""}]}
*/
var USERS_TAB = 'Users', USAGE_TAB = 'Usage Log', FINDINGS_TAB = 'Gemba Findings';
var USERS_FIRST_ROW = 3, FINDINGS_FIRST_ROW = 5;
var DONE = { 'Closed': 1, 'No action': 1 };

// Page asks:  <web address>?id=SH-4821              -> who am I (ID check)
//             <web address>?id=SH-4821&view=mine    -> open findings assigned to me
//             <web address>?id=SH-4821&view=all     -> all open findings (Admin only)
function doGet(e) {
  var out;
  try {
    var p = (e && e.parameter) || {}, u = findUser_(p.id || '');
    if (!u) out = { ok: false, reason: 'unknown' };
    else if (!u.active) out = { ok: false, reason: 'inactive' };
    else if (p.view === 'mine') out = { ok: true, rows: openFindings_(function (r) { return r.ownerId === u.id; }, true) };
    else if (p.view === 'all') out = u.role === 'Admin' ? { ok: true, rows: openFindings_(function () { return true; }, false) }
      : { ok: false, reason: 'not admin' };
    else if (p.view === 'photo') out = { ok: true, thumb: photo_(u, p.f) };
    else out = { ok: true, id: u.id, name: u.name, company: u.company, area: u.area, role: u.role,
      findings: u.findings, people: people_(u.company), catOwners: catOwners_(u.company) };
  } catch (err) {
    out = { ok: false, reason: 'error' };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents);
    var rows = (body.rows || []).slice(0, 100);
    if (body.type === 'usage') addUsage_(rows);
    if (body.type === 'findings') upsertFindings_(rows);
    if (body.type === 'feedback') feedback_(body.uid, rows);
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('error');
  } finally {
    lock.releaseLock();
  }
}

function room_(sh, lastRowNeeded) {
  var max = sh.getMaxRows();
  if (lastRowNeeded > max) sh.insertRowsAfter(max, Math.max(500, lastRowNeeded - max));
}
function txt_(v) { return String(v == null ? '' : v).slice(0, 500); }
function when_(v) { var d = new Date(v); return isNaN(d) ? new Date() : d; }
function yes_(v) { return String(v).trim().toLowerCase() === 'yes'; }
function key_(v) { return String(v == null ? '' : v).trim().toUpperCase(); }

// Users: User ID | Name | Company | Area | Role | Default for Categories | Active | Send Findings | Added | Last Used
function users_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(USERS_TAB);
  if (!sh || sh.getLastRow() < USERS_FIRST_ROW) return [];
  return sh.getRange(USERS_FIRST_ROW, 1, sh.getLastRow() - USERS_FIRST_ROW + 1, 8).getValues()
    .map(function (r, i) {
      var role = txt_(r[4]).trim();
      return { row: USERS_FIRST_ROW + i, id: key_(r[0]), name: txt_(r[1]), company: txt_(r[2]), area: txt_(r[3]),
        role: role === 'Owner' || role === 'Admin' ? role : 'Walker',
        cats: txt_(r[5]).split(',').map(function (c) { return c.trim().toLowerCase(); }).filter(String),
        active: yes_(r[6]), findings: yes_(r[7]) };
    })
    .filter(function (u) { return u.id; });
}
function findUser_(id) {
  var k = key_(id); if (!k) return null;
  var list = users_();
  for (var i = 0; i < list.length; i++) if (list[i].id === k) return list[i];
  return null;
}
// Active people of the same company (for the Owner list and Forward)
function people_(company) {
  return users_().filter(function (u) { return u.active && u.name && u.company === company; })
    .map(function (u) { return { id: u.id, name: u.name, role: u.role }; });
}
// Category -> default owner, from the "Default for Categories" column (lower-case category names)
function catOwners_(company) {
  var m = {};
  users_().forEach(function (u) {
    if (!u.active || u.company !== company) return;
    u.cats.forEach(function (c) { if (!m[c]) m[c] = { id: u.id, name: u.name }; });
  });
  return m;
}
function touch_(u) {
  var sh = SpreadsheetApp.getActive().getSheetByName(USERS_TAB);
  if (sh && u) sh.getRange(u.row, 10).setValue(new Date());
}

// Usage Log: Date-Time | Tool | Module | Mode | User Name | Role | Area | Action | Items | Remarks | User ID | Company
// Name and company come from the Users tab when the ID is known; unknown IDs are still counted.
function addUsage_(rows) {
  var sh = SpreadsheetApp.getActive().getSheetByName(USAGE_TAB);
  if (!sh || !rows.length) return;
  var seen = {};
  var out = rows.map(function (r) {
    var u = r.uid ? findUser_(r.uid) : null;
    if (u && !seen[u.id]) { touch_(u); seen[u.id] = 1; }
    return [when_(r.at), txt_(r.tool), txt_(r.module), txt_(r.mode), txt_(u ? u.name : r.user), txt_(r.role),
      txt_(r.area), txt_(r.action), Number(r.items) || 0, txt_(r.remarks),
      u ? u.id : (r.uid ? key_(r.uid) + ' (not in Users)' : ''), u ? u.company : ''];
  });
  var start = Math.max(sh.getLastRow() + 1, 3);
  room_(sh, start + out.length - 1);
  sh.getRange(start, 1, out.length, out[0].length).setValues(out);
}

// Gemba Findings: ID | Date-Time | Area | Category | Finding | Photo / Video | Walked By | Report File |
//   Owner | Action / Feedback | Due Date | Status | Closed Date | Closure Remark | Days Open |
//   Owner ID | Forward Log | After Photo / Video
// Written only for users with Active = Yes and Send Findings = Yes.
// The page fills A:H (and I:K only while they are empty). Status and closure are filled in the sheet.
function upsertFindings_(rows) {
  var sh = SpreadsheetApp.getActive().getSheetByName(FINDINGS_TAB);
  if (!sh || !rows.length) return;
  var ok = {};
  rows = rows.filter(function (r) {
    var k = key_(r.uid);
    if (!(k in ok)) { var u = findUser_(k); ok[k] = !!(u && u.active && u.findings); }
    return ok[k];
  });
  if (!rows.length) return;
  var last = sh.getLastRow(), ids = {};
  if (last >= FINDINGS_FIRST_ROW) {
    sh.getRange(FINDINGS_FIRST_ROW, 1, last - FINDINGS_FIRST_ROW + 1, 1).getValues()
      .forEach(function (v, i) { if (v[0]) ids[v[0]] = FINDINGS_FIRST_ROW + i; });
  }
  var next = Math.max(last + 1, FINDINGS_FIRST_ROW);
  room_(sh, next + rows.length);
  rows.forEach(function (r) {
    var id = txt_(r.id); if (!id) return;
    var base = [id, when_(r.at), txt_(r.area), txt_(r.cat), txt_(r.text), txt_(r.media), txt_(r.walker), txt_(r.report)];
    var due = r.due ? new Date(r.due + 'T00:00:00') : '';
    var row = ids[id];
    if (row) {
      sh.getRange(row, 1, 1, 8).setValues([base]);
      var cur = sh.getRange(row, 9, 1, 3).getValues()[0];
      var curId = sh.getRange(row, 16).getValue();
      var keep = [cur[0] && cur[0] !== 'Unassigned' ? cur[0] : (txt_(r.owner) || cur[0]), cur[1] || txt_(r.action), cur[2] || due];
      sh.getRange(row, 9, 1, 3).setValues([keep]);
      if (!curId && r.ownerId) sh.getRange(row, 16).setValue(key_(r.ownerId));
      if (thumb_(r.thumb) && !sh.getRange(row, 19).getValue()) sh.getRange(row, 19).setValue(thumb_(r.thumb));
    } else {
      row = next++; ids[id] = row;
      sh.getRange(row, 1, 1, 12).setValues([base.concat([txt_(r.owner) || 'Unassigned', txt_(r.action), due,
        r.status === 'OK' ? 'No action' : 'Open'])]);
      if (r.ownerId) sh.getRange(row, 16).setValue(key_(r.ownerId));
      if (thumb_(r.thumb)) sh.getRange(row, 19).setValue(thumb_(r.thumb));
      sh.getRange(row, 15).setFormula('=IF(B' + row + '="","",IF(M' + row + '<>"",INT(M' + row + '),TODAY())-INT(B' + row + '))');
    }
  });
}

// ---------------- Owner feedback ----------------
function findingRows_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(FINDINGS_TAB);
  var last = sh ? sh.getLastRow() : 0;
  if (last < FINDINGS_FIRST_ROW) return { sh: sh, rows: [] };
  var vals = sh.getRange(FINDINGS_FIRST_ROW, 1, last - FINDINGS_FIRST_ROW + 1, 19).getValues();
  return { sh: sh, rows: vals.map(function (v, i) {
    return { row: FINDINGS_FIRST_ROW + i, id: txt_(v[0]), at: v[1], area: txt_(v[2]), cat: txt_(v[3]), text: txt_(v[4]),
      media: txt_(v[5]), walker: txt_(v[6]), report: txt_(v[7]), owner: txt_(v[8]), action: txt_(v[9]), due: v[10],
      status: txt_(v[11]) || 'Open', ownerId: key_(v[15]), forwards: txt_(v[16]), thumb: String(v[18] || '') };
  }).filter(function (r) { return r.id; }) };
}
function iso_(d) { return d instanceof Date ? d.toISOString() : ''; }
function openFindings_(keep, withPhoto) {
  return findingRows_().rows.filter(function (r) { return !DONE[r.status] && keep(r); }).slice(-300)
    .map(function (r) {
      return { thumb: withPhoto ? r.thumb : '', hasPhoto: !!r.thumb, id: r.id, at: iso_(r.at), area: r.area, cat: r.cat, text: r.text, media: r.media, walker: r.walker,
        report: r.report, owner: r.owner, ownerId: r.ownerId, action: r.action, due: iso_(r.due), status: r.status, forwards: r.forwards };
    });
}
// Small before photo (about 20 KB, made on the phone). Only a JPEG data address under the cell limit is kept.
function thumb_(t) { t = String(t || ''); return /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(t) && t.length < 45000 ? t : ''; }
function photo_(u, id) {
  var r = findingRows_().rows.filter(function (x) { return x.id === txt_(id); })[0];
  return r && (r.ownerId === u.id || u.role === 'Admin') ? r.thumb : '';
}
function stamp_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'd-MMM HH:mm'); }
// rows: [{id, action, status: "In progress"|"Closed", after, to}]  (to = forward / assign to this User ID)
// Only the finding's current owner (or an Admin) can write; only feedback columns are touched.
function feedback_(uid, rows) {
  var u = findUser_(uid); if (!u || !u.active) return;
  var all = findingRows_(), sh = all.sh, byId = {};
  all.rows.forEach(function (r) { byId[r.id] = r; });
  rows.forEach(function (f) {
    var r = byId[txt_(f.id)]; if (!r) return;
    if (r.ownerId !== u.id && u.role !== 'Admin') return;
    if (f.to) {
      var t = findUser_(f.to); if (!t || !t.active) return;
      var log = (r.forwards ? r.forwards + '\n' : '') + stamp_() + ' ' + (u.name || u.id) + ' > ' + (t.name || t.id) +
        (f.action ? ': ' + txt_(f.action) : '');
      sh.getRange(r.row, 9).setValue(t.name || t.id);
      sh.getRange(r.row, 16, 1, 2).setValues([[t.id, log.slice(-2000)]]);
      return;
    }
    if (f.action) sh.getRange(r.row, 10).setValue(txt_(f.action));
    if (f.after) sh.getRange(r.row, 18).setValue(txt_(f.after));
    if (f.status === 'Closed') {
      sh.getRange(r.row, 12, 1, 2).setValues([['Closed', new Date()]]);
    } else if (f.status === 'In progress') {
      sh.getRange(r.row, 12).setValue('In progress');
    }
  });
}
