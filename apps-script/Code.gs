/* Receives rows from the report page (and any other tool) and writes them into
   the Project Tracker sheet. It also signs people in with their User ID and PIN and lets the
   Admin manage users. Paste this into the sheet's Apps Script and deploy it as a web app
   (see README, "Sign-in, units and Admin screen"). Nothing to fill in.
*/

/* Tabs it uses (they must exist with these names):
     "Users"           header in row 2, data from row 3   (Admin adds people from the page, or in the sheet)
     "Usage Log"       header in row 2, data from row 3   (one row per use of a tool)
     "Gemba Findings"  header in row 4, data from row 5   (one row per finding; same ID = same row)
     "Gemba Settings"  header in row 2, data from row 3   (Units, shared Areas and Categories, default owners)

   Users tab, made for typing by hand: A User ID (your own staff ID) | B Name | C Business Unit (list) |
     D Walker | E Owner | F Admin | G Active (tick boxes) | then Area, Company, Email and the hidden columns.
   Roles: tick any mix of Walker / Owner / Admin. No tick = Walker. Only rows with Active ticked can sign in.
     Walker = sends findings; Owner = gets findings to close; Admin = manages people and settings, sees all.

   How sign-in works: the person types their User ID and PIN (4 to 8 digits). Someone with no PIN yet signs in
   with the common starting PIN written in cell C1 of the Users tab, and must choose their own PIN right then
   (the starting PIN is refused as their own). Admin "Reset PIN" puts a person back on the starting PIN. 5 wrong PINs lock
   that ID for 15 minutes. The right PIN gives the phone a session key (valid 30 days). PINs and keys are kept
   only as scrambled (salted) copies in hidden columns N and O, never as plain text.
   Very first start: while no Admin has a PIN yet, an Admin row with an empty PIN may choose its PIN at its
   first sign-in. After that, only an Admin can set or reset PINs.
   First sign-in of the sheet's owner: if no row has their Gmail yet, it is filled into the first Admin row
   that has no Gmail, so the owner can never lock themselves out.

   Business Unit: a person sees and assigns only people of their own Business Unit (checked here, not only
   on the page). Admin sees everyone in the company and can assign across units.

   What the web address can do (nothing else):
     - sign in / sign out; tell the page who you are and list the people you can assign to;
     - list open findings assigned to you (Admin: all open findings);
     - add usage rows, add/update findings, write an owner's feedback on their own findings;
     - Admin only: list users and add / change a user; add / change Units, Areas, Categories and the
       default owner of a category in a unit (never delete: switching off only hides).
     Everything an Admin does in the page lands in the Users and Gemba Settings tabs.
   It cannot delete rows, and it never touches the Projects / Follow-ups / other tabs.
*/
var USERS_TAB = 'Users', USAGE_TAB = 'Usage Log', FINDINGS_TAB = 'Gemba Findings', SETTINGS_TAB = 'Gemba Settings';
var USERS_FIRST_ROW = 3, FINDINGS_FIRST_ROW = 5, SESSION_DAYS = 30, PIN_TRIES = 5, LOCK_MIN = 15;
var DONE = { 'Closed': 1, 'No action': 1 };
var ROLE_LIST = ['Walker', 'Owner', 'Admin'];
var SET_TYPES = { 'Unit': 1, 'Area': 1, 'Category': 1 };
// Users columns (1 = A). The first seven are the ones typed by hand. An older sheet (Email in B, Roles text in G)
// is moved to this layout by itself the first time this script runs (see layout_).
var U = { id: 1, name: 2, bu: 3, walker: 4, owner: 5, admin: 6, active: 7, area: 8, company: 9, email: 10, cats: 11,
  send: 12, photo: 13, added: 14, used: 15, sess: 16, pin: 17 };
var U_HEAD = ['User ID', 'Name', 'Business Unit', 'Walker', 'Owner', 'Admin', 'Active', 'Area', 'Company', 'Email (optional)',
  'Default for Categories', 'Send Findings', 'Photo', 'Added', 'Last Used', 'Session (do not edit)', 'PIN (scrambled, do not edit)'];
var U_NOTE = 'Add people here: User ID (staff ID, Gmail or phone number), Name, Business Unit, tick roles (Walker / Owner / Admin, any mix) and Active. ' +
  'New people sign in with the starting PIN in C1 and must choose their own PIN. Only Active rows can sign in. Do not edit the last two columns.';
// Gemba Findings: column T (20) keeps the walker's Business Unit
var F_BU = 20;

function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Page asks (GET):  ?act=login&id=..&pin=..[&newpin=..] -> sign in (newpin: choose own PIN)
//                   ?tok=...&act=pin&pin=..&newpin=..      -> change own PIN
//                   ?tok=...                      -> who am I + people I can assign to
//                   ?tok=...&view=mine|all|photo  -> findings
//                   ?tok=...&view=users           -> user list (Admin)
//                   ?tok=...&act=saveUser&d={...} -> add / change a user (Admin)
//                   ?tok=...&view=settings        -> Units / Areas / Categories rows (Admin)
//                   ?tok=...&act=saveSetting&d={...} -> add / change one of them (Admin)
//                   ?tok=...&act=logout           -> sign out this phone
// Each tab is read once per request and kept here (a sheet read is the slow part). Cleared after a write.
var MEMO = {};

function doGet(e) {
  var p = (e && e.parameter) || {}, lock = null; MEMO = {};
  try {
    if (p.act === 'login') { lock = LockService.getScriptLock(); lock.waitLock(20000); return json_(login_(p.id, p.pin, p.newpin)); }
    var sid = p.tok || p.sid; // 'tok': Google's own servers swallow a long ?sid=... (Page Not Found)
    var u = sessionUser_(sid);
    if (!u) return json_({ ok: false, reason: 'signin' });
    if (!u.active) return json_({ ok: false, reason: 'inactive' });
    if (p.act === 'pin') { lock = LockService.getScriptLock(); lock.waitLock(20000); return json_(changePin_(u, p.pin, p.newpin)); }
    if (p.act === 'logout') { lock = LockService.getScriptLock(); lock.waitLock(20000); dropSession_(u, sid); return json_({ ok: true }); }
    if (p.act === 'saveUser' || p.act === 'saveSetting') {
      if (!u.admin) return json_({ ok: false, reason: 'not admin' });
      lock = LockService.getScriptLock(); lock.waitLock(20000);
      var d = JSON.parse(p.d || '{}');
      return json_(p.act === 'saveUser' ? saveUser_(u, d) : saveSetting_(u, d));
    }
    if (p.view === 'users') return json_(u.admin ? { ok: true, users: userList_(u) } : { ok: false, reason: 'not admin' });
    if (p.view === 'admin') return json_(u.admin ? { ok: true, users: userList_(u), rows: settings_() } : { ok: false, reason: 'not admin' });
    if (p.view === 'settings') return json_(u.admin ? { ok: true, rows: settings_() } : { ok: false, reason: 'not admin' });
    if (p.view === 'mine') return json_({ ok: true, rows: openFindings_(function (r) { return r.ownerId === u.id; }, true) });
    if (p.view === 'all') return json_(u.admin ? { ok: true, rows: openFindings_(function () { return true; }, false) }
      : { ok: false, reason: 'not admin' });
    if (p.view === 'photo') return json_({ ok: true, thumb: photo_(u, p.f) });
    return json_(me_(u));
  } catch (err) {
    return json_({ ok: false, reason: 'error' });
  } finally {
    if (lock) lock.releaseLock();
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock(); MEMO = {};
  lock.waitLock(20000);
  try {
    var body = JSON.parse(e.postData.contents);
    var rows = (body.rows || []).slice(0, 100);
    var u = sessionUser_(body.sid);
    if (!u || !u.active) return ContentService.createTextOutput('signin');
    if (body.type === 'usage') addUsage_(u, rows);
    if (body.type === 'findings') upsertFindings_(u, rows);
    if (body.type === 'feedback') feedback_(u, rows);
    if (body.type === 'photo') usersSheet_().getRange(u.row, U.photo).setValue(pic_(body.photo));   // own profile photo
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
function yes_(v) { v = String(v).trim().toLowerCase(); return v === 'yes' || v === 'true'; }   // Yes or a ticked box
// User IDs match without case; an all-digit ID (a phone number) matches with or without its leading 0.
function key_(v) { var k = String(v == null ? '' : v).trim().toUpperCase(); return /^\d+$/.test(k) ? k.replace(/^0+(?=\d)/, '') : k; }
function mail_(v) { return String(v == null ? '' : v).trim().toLowerCase(); }
// Profile photo: a web link, or a small square picture made on the phone (about 5 KB of text). Anything else = none.
function pic_(v) { v = String(v || '').trim(); return url_(v) || (/^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(v) && v.length < 15000 ? v : ''); }
function url_(v) { v = String(v || '').trim(); return /^https:\/\/[^\s"'<>]+$/.test(v) && v.length < 600 ? v : ''; }

// ---------------- Users ----------------
function usersSheet_() { return SpreadsheetApp.getActive().getSheetByName(USERS_TAB); }
function users_() {
  if (MEMO.users) return MEMO.users;
  var sh = usersSheet_();
  if (!sh) return [];
  layout_(sh);
  if (sh.getLastRow() < USERS_FIRST_ROW) return MEMO.users = [];
  var list = sh.getRange(USERS_FIRST_ROW, 1, sh.getLastRow() - USERS_FIRST_ROW + 1, U.pin).getValues()
    .map(function (r, i) {
      var rs = ROLE_LIST.filter(function (x) { return yes_(r[U[x.toLowerCase()] - 1]); });
      if (!rs.length) rs = ['Walker'];
      return { row: USERS_FIRST_ROW + i, id: key_(r[U.id - 1]), email: mail_(r[U.email - 1]), name: txt_(r[U.name - 1]),
        company: txt_(r[U.company - 1]).trim(), bu: txt_(r[U.bu - 1]).trim(), area: txt_(r[U.area - 1]),
        roles: rs, role: rs[rs.length - 1], admin: rs.indexOf('Admin') >= 0, owner: rs.indexOf('Owner') >= 0,
        catsText: txt_(r[U.cats - 1]),
        cats: txt_(r[U.cats - 1]).split(',').map(function (c) { return c.trim().toLowerCase(); }).filter(String),
        active: yes_(r[U.active - 1]), findings: rs.indexOf('Walker') >= 0 && String(r[U.send - 1]).trim().toLowerCase() !== 'no', photo: pic_(r[U.photo - 1]),
        used: r[U.used - 1], sess: String(r[U.sess - 1] || ''), pin: String(r[U.pin - 1] || '') };
    })
    .filter(function (u) { return u.id; });
  // A row typed by hand with no Company belongs to the Admin's company.
  var home = (list.filter(function (u) { return u.admin && u.company; })[0] || {}).company || '';
  list.forEach(function (u) { if (!u.company) u.company = home; });
  return MEMO.users = list;
}
// Common starting PIN for people who have no PIN yet: the digits in Users!C1 (empty = none).
function startPin_() {
  var v = String(usersSheet_().getRange(1, 3).getDisplayValue() || '').replace(/\D/g, '');
  return okPin_(v) ? v : '';
}
// Users tab layout: move an old sheet (Email in B, Roles text in G) to the hand-entry layout, once.
function layout_(sh) {
  if (MEMO.laidOut) return; MEMO.laidOut = true;
  var head = sh.getRange(USERS_FIRST_ROW - 1, 1, 1, 7).getValues()[0];
  if (String(head[6]).trim() !== 'Roles') return;
  var lock = LockService.getDocumentLock(); lock.waitLock(20000);   // not the script lock: doPost may hold that
  try {
    if (String(sh.getRange(USERS_FIRST_ROW - 1, 7).getValue()).trim() !== 'Roles') return;
    var n = Math.max(0, sh.getLastRow() - USERS_FIRST_ROW + 1);
    var old = n ? sh.getRange(USERS_FIRST_ROW, 1, n, 15).getValues() : [];
    var rows = old.map(function (r) {   // old: id,email,name,company,bu,area,roles,cats,active,send,photo,added,used,sess,pin
      var t = String(r[6] || '').toLowerCase(), any = /walker|owner|admin/.test(t);
      return [r[0], r[2], r[4], !any || t.indexOf('walker') >= 0, t.indexOf('owner') >= 0, t.indexOf('admin') >= 0, yes_(r[8]),
        r[5], r[3], r[1], r[7], r[9], r[10], r[11], r[12], r[13], r[14]];
    });
    // one write over all 17 columns (wider than the old 15), so nothing is lost if a later step fails
    sh.getRange(USERS_FIRST_ROW - 1, 1, n + 1, 17).setValues([U_HEAD].concat(rows));
    sh.getRange(USERS_FIRST_ROW - 1, 1, 1, 17).setFontWeight('bold');
    sh.getRange(1, 4).setValue(U_NOTE);
    tidyUsers_(sh);
  } finally { lock.releaseLock(); }
}
// Tick boxes for Walker / Owner / Admin / Active and a Business Unit list, for 500 rows below the header.
function tidyUsers_(sh) {
  sh = sh || usersSheet_();
  var n = Math.max(500, sh.getLastRow());
  sh.getRange(USERS_FIRST_ROW, U.id, n, 1).setNumberFormat('@');   // IDs as text: phone numbers keep their 0
  sh.getRange(USERS_FIRST_ROW, U.walker, n, 4).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
  var units = settings_().filter(function (s) { return s.type === 'Unit' && s.active; }).map(function (s) { return s.name; });
  var bu = sh.getRange(USERS_FIRST_ROW, U.bu, n, 1);
  if (units.length) bu.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(units, true).setAllowInvalid(true).build());
}
function findUser_(id) {
  var k = key_(id); if (!k) return null;
  return users_().filter(function (u) { return u.id === k; })[0] || null;
}
// Can "a" see / assign to "b"? Same company, and same Business Unit unless "a" is an Admin.
function scope_(a, b) { return a.company === b.company && (a.admin || a.bu === b.bu); }
// "Owner, admin" -> ['Owner', 'Admin'] (fixed order). Empty = Walker.
function person_(u) { return { id: u.id, name: u.name, roles: u.roles, bu: u.bu, area: u.area, photo: u.photo }; }
function people_(u) {
  return users_().filter(function (p) { return p.active && p.name && scope_(u, p); }).map(person_);
}
// Category -> default owner for this person's unit: Gemba Settings first (own unit, then "all units"),
// then the old "Default for Categories" column of the Users tab.
function catOwners_(u) {
  var m = {}, ok = {};
  users_().forEach(function (p) { if (p.active && scope_(u, p)) ok[p.id] = p; });
  settings_().filter(function (s) { return s.type === 'Category' && s.active && s.owner && (s.bu === u.bu || !s.bu); })
    .sort(function (a, b) { return (b.bu === u.bu) - (a.bu === u.bu); })
    .forEach(function (s) { var c = s.name.toLowerCase(), p = ok[s.owner]; if (p && !m[c]) m[c] = { id: p.id, name: p.name }; });
  Object.keys(ok).map(function (k) { return ok[k]; })
    .sort(function (a, b) { return (b.bu === u.bu) - (a.bu === u.bu); })
    .forEach(function (p) { p.cats.forEach(function (c) { if (!m[c]) m[c] = { id: p.id, name: p.name }; }); });
  return m;
}
// Shared lists for the page: units, and the areas / categories for this person's unit (plus "all units")
function shared_(u) {
  var s = settings_().filter(function (x) { return x.active; }), mine = function (x) { return !x.bu || x.bu === u.bu; };
  var names = function (t) { return s.filter(function (x) { return x.type === t && mine(x); }).map(function (x) { return x.name; }); };
  return { units: s.filter(function (x) { return x.type === 'Unit'; }).map(function (x) { return x.name; }),
    areas: names('Area'), cats: names('Category') };
}
function me_(u) {
  return { ok: true, id: u.id, name: u.name, email: u.email, company: u.company, bu: u.bu, area: u.area, role: u.role,
    roles: u.roles, findings: u.findings, photo: u.photo, people: people_(u), catOwners: catOwners_(u), shared: shared_(u) };
}
function touch_(u) { var sh = usersSheet_(); if (sh && u) sh.getRange(u.row, U.used).setValue(new Date()); }

// ---------------- Sign-in with User ID + PIN, and sessions ----------------
// Column O holds "salt:scrambled:1" (1 = must choose own PIN at next sign-in). Empty = no PIN yet.
function okPin_(v) { return /^\d{4,8}$/.test(String(v || '')); }
function pinHash_(salt, id, pin) { var h = salt + '|' + id + '|' + pin; for (var i = 0; i < 300; i++) h = hash_(salt + h); return h; }
function setPin_(u, pin, mustChange) {
  var salt = Utilities.getUuid().replace(/-/g, '');
  var sh = usersSheet_();
  sh.getRange(u.row, U.pin).setValue(salt + ':' + pinHash_(salt, u.id, pin) + ':' + (mustChange ? 1 : 0));
}
function pinOk_(u, pin) { var p = u.pin.split(':'); return p.length >= 2 && pinHash_(p[0], u.id, String(pin || '')) === p[1]; }
function login_(id, pin, newpin) {
  var u = findUser_(id);
  if (!u) return { ok: false, reason: 'wrong' };
  var cache = CacheService.getScriptCache(), key = 'pin' + u.id, n = Number(cache.get(key) || 0);
  if (n >= PIN_TRIES) return { ok: false, reason: 'locked' };
  var first = !u.pin && u.admin && !users_().some(function (x) { return x.admin && x.pin; });   // very first start
  var start = !u.pin && !first ? startPin_() : '';   // no PIN yet: the common starting PIN
  if (!u.pin && !first && !start) return { ok: false, reason: 'nopin' };
  if (!first && !(start ? String(pin || '') === start : pinOk_(u, pin))) {
    cache.put(key, String(n + 1), LOCK_MIN * 60);
    return n + 1 >= PIN_TRIES ? { ok: false, reason: 'locked' } : { ok: false, reason: 'wrong', left: PIN_TRIES - n - 1 };
  }
  if (!u.active) return { ok: false, reason: 'inactive' };
  if (first || start || u.pin.split(':')[2] === '1') {   // must choose own PIN now
    if (!newpin) return { ok: false, reason: 'newpin' };
    if (!okPin_(newpin)) return { ok: false, reason: 'pinform' };
    if (!first && String(newpin) === String(pin)) return { ok: false, reason: 'samepin' };
    if (startPin_() && String(newpin) === startPin_()) return { ok: false, reason: 'samepin' };
    setPin_(u, newpin, false);
  }
  cache.remove(key);
  var sid = Utilities.getUuid() + Utilities.getUuid();
  var keep = sessions_(u).slice(-2);
  keep.push(hash_(sid) + '|' + (Date.now() + SESSION_DAYS * 864e5));
  usersSheet_().getRange(u.row, U.sess).setValue(keep.join(' '));
  touch_(u);
  logEvent_(u, 'Sign-in', 'Signed in', 0, '');
  var out = me_(u); out.sid = sid; return out;
}
function changePin_(u, pin, newpin) {
  var cache = CacheService.getScriptCache(), key = 'pin' + u.id, n = Number(cache.get(key) || 0);
  if (n >= PIN_TRIES) return { ok: false, reason: 'locked' };
  if (!pinOk_(u, pin)) { cache.put(key, String(n + 1), LOCK_MIN * 60); return { ok: false, reason: 'wrong', left: PIN_TRIES - n - 1 }; }
  if (!okPin_(newpin)) return { ok: false, reason: 'pinform' };
  if (String(newpin) === String(pin)) return { ok: false, reason: 'samepin' };
  if (startPin_() && String(newpin) === startPin_()) return { ok: false, reason: 'samepin' };
  setPin_(u, newpin, false);
  cache.remove(key);
  return { ok: true };
}
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s))
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function sessions_(u) {   // live entries "hash|expiry"
  return u.sess.split(' ').filter(function (s) { var p = s.split('|'); return p[0] && Number(p[1]) > Date.now(); });
}
function sessionUser_(sid) {
  if (!sid || String(sid).length < 40) return null;
  var h = hash_(sid);
  return users_().filter(function (u) {
    return sessions_(u).some(function (s) { return s.split('|')[0] === h; });
  })[0] || null;
}
function dropSession_(u, sid) {
  var h = hash_(sid);
  usersSheet_().getRange(u.row, U.sess).setValue(sessions_(u).filter(function (s) { return s.split('|')[0] !== h; }).join(' '));
}

// ---------------- Admin: users ----------------
function userList_(admin) {
  return users_().filter(function (u) { return u.company === admin.company || !u.company; }).map(function (u) {
    return { id: u.id, email: u.email, name: u.name, company: u.company, bu: u.bu, area: u.area, role: u.role,
      roles: u.roles, cats: u.catsText, active: u.active, findings: u.findings, photo: u.photo,
      used: u.used instanceof Date ? u.used.toISOString() : '', hasPin: !!u.pin };
  });
}
// d: {id (empty = new), newId (the staff ID for a new person; empty = made up), name, bu, area, roles, cats, active,
//     photo, email (optional), reset (true = back to the starting PIN, signs out their phones)}
// New people get no PIN: they sign in with the starting PIN in Users!C1 and choose their own.
function saveUser_(admin, d) {
  var sh = usersSheet_(), list = users_();
  var email = mail_(d.email), name = txt_(d.name).trim().slice(0, 80);
  var rs = ROLE_LIST.filter(function (r) { return (d.roles || []).indexOf(r) >= 0; });
  if (!rs.length) return { ok: false, reason: 'Pick at least one role.' };
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, reason: 'Email looks wrong.' };
  if (!name) return { ok: false, reason: 'Name is needed.' };
  var u = d.id ? list.filter(function (x) { return x.id === key_(d.id); })[0] : null;
  if (d.id && !u) return { ok: false, reason: 'User not found.' };
  if (email && list.some(function (x) { return x.email === email && (!u || x.id !== u.id); })) return { ok: false, reason: 'This email is already on the list.' };
  var active = d.active !== false, send = rs.indexOf('Walker') >= 0, reset = !!d.reset && !!u;
  if (u && u.id === admin.id && (rs.indexOf('Admin') < 0 || !active)) return { ok: false, reason: 'You cannot remove your own Admin access.' };
  if (reset && u.id === admin.id) return { ok: false, reason: 'Change your own PIN from your name at the top.' };
  var first = [name, txt_(d.bu).trim().slice(0, 60), rs.indexOf('Walker') >= 0, rs.indexOf('Owner') >= 0, rs.indexOf('Admin') >= 0,
    active, txt_(d.area).slice(0, 80), (u && u.company) || admin.company, email, txt_(d.cats).slice(0, 200), send ? 'Yes' : 'No'];
  var id;
  if (u) {
    id = u.id;
    sh.getRange(u.row, U.name, 1, first.length).setValues([first]);
    if (d.photo !== undefined) sh.getRange(u.row, U.photo).setValue(pic_(d.photo));
    if (!active || reset) sh.getRange(u.row, U.sess).setValue('');   // switched off or PIN reset: sign out every phone
    if (reset) sh.getRange(u.row, U.pin).setValue('');               // back to the starting PIN
  } else {
    var taken = {}; list.forEach(function (x) { taken[x.id] = 1; });
    id = String(d.newId || '').trim().replace(/\s+/g, '').slice(0, 60);   // staff ID, Gmail or phone number
    if (id && !/^[A-Za-z0-9@._+-]+$/.test(id)) return { ok: false, reason: 'User ID: letters, numbers, @ . _ + - only.' };
    if (id && taken[key_(id)]) return { ok: false, reason: 'This User ID is already on the list.' };
    if (!id) {
      var pre = (admin.company.replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase() || 'GW') + '-';
      do { id = pre + (1000 + Math.floor(Math.random() * 9000)); } while (taken[id]);
    }
    var row = USERS_FIRST_ROW + list.reduce(function (m, x) { return Math.max(m, x.row - USERS_FIRST_ROW + 1); }, 0);   // under the last ID (empty tick boxes count as filled rows)
    room_(sh, row);
    sh.getRange(row, U.id).setNumberFormat('@');   // keep a phone number's leading 0
    sh.getRange(row, U.id, 1, first.length + 1).setValues([[id].concat(first)]);
    sh.getRange(row, U.photo, 1, 2).setValues([[pic_(d.photo), new Date()]]);
  }
  MEMO = {};
  return { ok: true, id: key_(id), users: userList_(admin) };
}
// ---------------- Admin: Gemba Settings (Units, Areas, Categories) ----------------
// Gemba Settings: Type | Business Unit | Name | Default Owner ID | Active | Changed
function settingsSheet_() { return SpreadsheetApp.getActive().getSheetByName(SETTINGS_TAB); }
function settings_() {
  if (MEMO.sets) return MEMO.sets;
  var sh = settingsSheet_();
  if (!sh || sh.getLastRow() < USERS_FIRST_ROW) return [];
  return MEMO.sets = sh.getRange(USERS_FIRST_ROW, 1, sh.getLastRow() - USERS_FIRST_ROW + 1, 5).getValues().map(function (r, i) {
    return { row: USERS_FIRST_ROW + i, type: txt_(r[0]).trim(), bu: txt_(r[1]).trim(), name: txt_(r[2]).trim(),
      owner: key_(r[3]), active: String(r[4]).trim().toLowerCase() !== 'no' };
  }).filter(function (s) { return SET_TYPES[s.type] && s.name; });
}
// d: {type, bu, name, owner, active, was: {bu, name}}. Same type + unit + name = same row (case ignored).
function saveSetting_(admin, d) {
  var type = SET_TYPES[d.type] ? d.type : '', name = txt_(d.name).trim().slice(0, 60);
  var bu = type === 'Unit' ? '' : txt_(d.bu).trim().slice(0, 60);
  if (!type || !name) return { ok: false, reason: 'Name is needed.' };
  var owner = key_(d.owner);
  if (owner && !users_().some(function (p) { return p.id === owner && p.active; })) return { ok: false, reason: 'That person is not active.' };
  var sh = settingsSheet_(), list = settings_(), low = function (v) { return String(v || '').toLowerCase(); };
  var was = d.was || { bu: bu, name: name };
  var hit = function (b, n) { return list.filter(function (s) { return s.type === type && low(s.bu) === low(b) && low(s.name) === low(n); })[0]; };
  var row = hit(was.bu, was.name), clash = hit(bu, name);
  if (clash && row && clash.row !== row.row) return { ok: false, reason: 'This name is already there.' };
  row = row || clash;
  var vals = [[type, bu, name, owner, d.active === false ? 'No' : 'Yes', new Date()]];
  if (row) sh.getRange(row.row, 1, 1, 6).setValues(vals);
  else { var r = Math.max(sh.getLastRow() + 1, USERS_FIRST_ROW); room_(sh, r); sh.getRange(r, 1, 1, 6).setValues(vals); }
  MEMO = {};
  if (type === 'Unit') try { tidyUsers_(); } catch (e) {}   // refresh the Business Unit list in the Users tab
  return { ok: true, rows: settings_() };
}

// Usage Log: Date-Time | Tool | Module | Mode | User Name | Role | Area | Action | Items | Remarks | User ID | Company
// Name, ID and company come from the signed-in user, not from the phone.
function addUsage_(u, rows) {
  var sh = SpreadsheetApp.getActive().getSheetByName(USAGE_TAB);
  if (!sh || !rows.length) return;
  touch_(u);
  var out = rows.map(function (r) {
    return [when_(r.at), txt_(r.tool), txt_(r.module), txt_(r.mode), u.name, u.roles.join(', '),
      txt_(r.area), txt_(r.action), Number(r.items) || 0, txt_(r.remarks), u.id, u.company];
  });
  var start = Math.max(sh.getLastRow() + 1, 3);
  room_(sh, start + out.length - 1);
  sh.getRange(start, 1, out.length, out[0].length).setValues(out);
}

// One usage row written by the script itself (sign-in, owner follow-up), so the Usage Log shows
// how many people use the system and what they do, not only report downloads. Never stops the main work.
function logEvent_(u, module, action, items, remarks) {
  try {
    addUsage_(u, [{ at: new Date().toISOString(), tool: 'Factory Report Page', module: module, mode: 'Script',
      area: u.area || '', action: action, items: items, remarks: remarks }]);
  } catch (e) {}
}

// Gemba Findings: ID | Date-Time | Area | Category | Finding | Photo / Video | Walked By | Report File |
//   Owner | Action / Feedback | Due Date | Status | Closed Date | Closure Remark | Days Open |
//   Owner ID | Forward Log | After Photo / Video | Before Photo (small) | Business Unit
// Written only for users with Active = Yes and Send Findings = Yes. The owner must be in the walker's
// Business Unit (Admin: anyone in the company); otherwise the finding stays Unassigned.
// The page fills A:H (and I:K only while they are empty). Status and closure are filled in the sheet.
function upsertFindings_(u, rows) {
  var sh = SpreadsheetApp.getActive().getSheetByName(FINDINGS_TAB);
  if (!sh || !rows.length || !u.findings) return;
  var okOwner = {};
  people_(u).forEach(function (p) { okOwner[p.id] = p.name; });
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
    var oid = okOwner[key_(r.ownerId)] ? key_(r.ownerId) : '', oname = oid ? okOwner[oid] : '';
    var row = ids[id];
    if (row) {
      sh.getRange(row, 1, 1, 8).setValues([base]);
      var cur = sh.getRange(row, 9, 1, 3).getValues()[0];
      var curId = sh.getRange(row, 16).getValue();
      var keep = [cur[0] && cur[0] !== 'Unassigned' ? cur[0] : (oname || cur[0]), cur[1] || txt_(r.action), cur[2] || due];
      sh.getRange(row, 9, 1, 3).setValues([keep]);
      if (!curId && oid) sh.getRange(row, 16).setValue(oid);
      if (thumb_(r.thumb) && !sh.getRange(row, 19).getValue()) sh.getRange(row, 19).setValue(thumb_(r.thumb));
    } else {
      row = next++; ids[id] = row;
      sh.getRange(row, 1, 1, 12).setValues([base.concat([oname || 'Unassigned', txt_(r.action), due,
        r.status === 'OK' ? 'No action' : 'Open'])]);
      if (oid) sh.getRange(row, 16).setValue(oid);
      if (thumb_(r.thumb)) sh.getRange(row, 19).setValue(thumb_(r.thumb));
      sh.getRange(row, F_BU).setValue(u.bu);
      sh.getRange(row, 15).setFormula('=IF(B' + row + '="","",IF(M' + row + '<>"",INT(M' + row + '),TODAY())-INT(B' + row + '))');
    }
  });
}

// ---------------- Owner feedback ----------------
function findingRows_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(FINDINGS_TAB);
  var last = sh ? sh.getLastRow() : 0;
  if (last < FINDINGS_FIRST_ROW) return { sh: sh, rows: [] };
  var vals = sh.getRange(FINDINGS_FIRST_ROW, 1, last - FINDINGS_FIRST_ROW + 1, F_BU).getValues();
  return { sh: sh, rows: vals.map(function (v, i) {
    return { row: FINDINGS_FIRST_ROW + i, id: txt_(v[0]), at: v[1], area: txt_(v[2]), cat: txt_(v[3]), text: txt_(v[4]),
      media: txt_(v[5]), walker: txt_(v[6]), report: txt_(v[7]), owner: txt_(v[8]), action: txt_(v[9]), due: v[10],
      status: txt_(v[11]) || 'Open', ownerId: key_(v[15]), forwards: txt_(v[16]), thumb: String(v[18] || ''), bu: txt_(v[19]) };
  }).filter(function (r) { return r.id; }) };
}
function iso_(d) { return d instanceof Date ? d.toISOString() : ''; }
function openFindings_(keep, withPhoto) {
  return findingRows_().rows.filter(function (r) { return !DONE[r.status] && keep(r); }).slice(-300)
    .map(function (r) {
      return { thumb: withPhoto ? r.thumb : '', hasPhoto: !!r.thumb, id: r.id, at: iso_(r.at), area: r.area, cat: r.cat, text: r.text, media: r.media, walker: r.walker,
        report: r.report, owner: r.owner, ownerId: r.ownerId, action: r.action, due: iso_(r.due), status: r.status, forwards: r.forwards, bu: r.bu };
    });
}
// Small before photo (about 20 KB, made on the phone). Only a JPEG data address under the cell limit is kept.
function thumb_(t) { t = String(t || ''); return /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(t) && t.length < 45000 ? t : ''; }
function photo_(u, id) {
  var r = findingRows_().rows.filter(function (x) { return x.id === txt_(id); })[0];
  return r && (r.ownerId === u.id || u.admin) ? r.thumb : '';
}
function stamp_() { return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'd-MMM HH:mm'); }
// rows: [{id, action, status: "In progress"|"Closed", after, to}]  (to = forward / assign to this User ID)
// Only the finding's current owner (or an Admin) can write; only feedback columns are touched.
// Send / assign only to someone the sender may assign to (own Business Unit; Admin: whole company).
function feedback_(u, rows) {
  var all = findingRows_(), sh = all.sh, byId = {};
  all.rows.forEach(function (r) { byId[r.id] = r; });
  rows.forEach(function (f) {
    var r = byId[txt_(f.id)]; if (!r) return;
    if (r.ownerId !== u.id && !u.admin) return;
    logEvent_(u, 'Owner follow-up', f.to ? 'Forwarded' : f.status === 'Closed' ? 'Closed finding' : 'Action written', 1, txt_(f.id));
    if (f.to) {
      var t = findUser_(f.to); if (!t || !t.active || !scope_(u, t)) return;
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
