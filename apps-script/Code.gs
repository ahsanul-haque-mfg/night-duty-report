/* Receives rows from the report page (and any other tool) and writes them into
   the Project Tracker sheet. It also checks user IDs for the page.
   Paste this into the sheet's Apps Script and deploy it as a web app
   (see README, "Google Sheet record").

   Tabs it uses (they must exist with these names):
     "Users"           header in row 2, data from row 3   (filled by the admin in the sheet)
     "Usage Log"       header in row 2, data from row 3   (one row per use of a tool)
     "Gemba Findings"  header in row 4, data from row 5   (one row per finding; same ID = same row)

   The web address can only add rows and answer "is this ID allowed?".
   It cannot read, change or delete anything else in the sheet.

   Any tool can add usage rows by POSTing:
     {"type":"usage","rows":[{"at":"2026-12-13T07:30:00Z","tool":"Prism","module":"Planning",
       "mode":"Telegram","uid":"SH-4821","user":"...","role":"...","area":"...","action":"...",
       "items":1,"remarks":""}]}
*/
var USERS_TAB = 'Users', USAGE_TAB = 'Usage Log', FINDINGS_TAB = 'Gemba Findings';
var USERS_FIRST_ROW = 3, FINDINGS_FIRST_ROW = 5;

// ID check for the page:  <web address>?id=SH-4821
// Answers {ok:true, name, company, area, findings, owners:[names in the same company]}
// or {ok:false, reason:"unknown"|"inactive"}
function doGet(e) {
  var out;
  try {
    var u = findUser_((e && e.parameter && e.parameter.id) || '');
    if (!u) out = { ok: false, reason: 'unknown' };
    else if (!u.active) out = { ok: false, reason: 'inactive' };
    else out = { ok: true, id: u.id, name: u.name, company: u.company, area: u.area,
      findings: u.findings, owners: owners_(u.company) };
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

// Users: User ID | Name | Company | Area / Role | Active | Send Findings | Added | Last Used
function users_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(USERS_TAB);
  if (!sh || sh.getLastRow() < USERS_FIRST_ROW) return [];
  return sh.getRange(USERS_FIRST_ROW, 1, sh.getLastRow() - USERS_FIRST_ROW + 1, 6).getValues()
    .map(function (r, i) {
      return { row: USERS_FIRST_ROW + i, id: key_(r[0]), name: txt_(r[1]), company: txt_(r[2]),
        area: txt_(r[3]), active: yes_(r[4]), findings: yes_(r[5]) };
    })
    .filter(function (u) { return u.id; });
}
function findUser_(id) {
  var k = key_(id); if (!k) return null;
  var list = users_();
  for (var i = 0; i < list.length; i++) if (list[i].id === k) return list[i];
  return null;
}
function owners_(company) {
  return users_().filter(function (u) { return u.active && u.name && u.company === company; })
    .map(function (u) { return u.name; });
}
function touch_(u) {
  var sh = SpreadsheetApp.getActive().getSheetByName(USERS_TAB);
  if (sh && u) sh.getRange(u.row, 8).setValue(new Date());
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
//   Owner | Action / Feedback | Due Date | Status | Closed Date | Closure Remark | Days Open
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
      var keep = [cur[0] || txt_(r.owner), cur[1] || txt_(r.action), cur[2] || due];
      sh.getRange(row, 9, 1, 3).setValues([keep]);
    } else {
      row = next++; ids[id] = row;
      sh.getRange(row, 1, 1, 12).setValues([base.concat([txt_(r.owner), txt_(r.action), due,
        r.status === 'OK' ? 'No action' : 'Open'])]);
      sh.getRange(row, 15).setFormula('=IF(B' + row + '="","",IF(M' + row + '<>"",M' + row + ',TODAY())-INT(B' + row + '))');
    }
  });
}
