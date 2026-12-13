/* Receives rows from the report page (and any other tool) and writes them into
   the Project Tracker sheet. Paste this into the sheet's Apps Script and deploy it
   as a web app (see README, "Google Sheet record").

   Tabs it writes to (they must exist with these names):
     "Usage Log"       header in row 2, data from row 3   (one row per use of a tool)
     "Gemba Findings"  header in row 4, data from row 5   (one row per finding; same ID = same row)

   Any tool can add usage rows by POSTing:
     {"type":"usage","rows":[{"at":"2026-12-13T07:30:00Z","tool":"Prism","module":"Planning",
       "mode":"Telegram","user":"...","role":"...","area":"...","action":"...","items":1,"remarks":""}]}
*/
var USAGE_TAB = 'Usage Log', FINDINGS_TAB = 'Gemba Findings', FINDINGS_FIRST_ROW = 5;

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

// Usage Log: Date-Time | Tool | Module | Mode | User Name | Role | Area | Action | Items | Remarks
function addUsage_(rows) {
  var sh = SpreadsheetApp.getActive().getSheetByName(USAGE_TAB);
  if (!sh || !rows.length) return;
  var out = rows.map(function (r) {
    return [when_(r.at), txt_(r.tool), txt_(r.module), txt_(r.mode), txt_(r.user), txt_(r.role),
      txt_(r.area), txt_(r.action), Number(r.items) || 0, txt_(r.remarks)];
  });
  var start = Math.max(sh.getLastRow() + 1, 3);
  room_(sh, start + out.length - 1);
  sh.getRange(start, 1, out.length, out[0].length).setValues(out);
}

// Gemba Findings: ID | Date-Time | Area | Category | Finding | Photo / Video | Walked By | Report File |
//   Owner | Action / Feedback | Due Date | Status | Closed Date | Closure Remark | Days Open
// The page fills A:H (and I:K only while they are empty). Status and closure are filled in the sheet.
function upsertFindings_(rows) {
  var sh = SpreadsheetApp.getActive().getSheetByName(FINDINGS_TAB);
  if (!sh || !rows.length) return;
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
