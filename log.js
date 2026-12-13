/* Sign-in with User ID + PIN, usage record and Gemba findings record (Google Sheet, Project Tracker).
   - Everything here runs only when config.js has a logUrl (the sheet's web-app address). Empty = off,
     and the page works exactly as before, with no sign-in screen.
   - Sign-in: the person types their User ID and PIN (Admin adds people and sets a starting PIN in the Admin
     screen; the person chooses their own PIN at first sign-in). The phone keeps a session key for 30 days,
     so people sign in once a month. PINs are checked and kept (scrambled) only in the sheet's script.
   - Checked again on every open while online: if the Admin switches a person off, the page asks them to
     sign in again and stops. No internet: the phone keeps working with what it already has.
   - Records never block or break the page: rows wait in a small queue on the phone and are sent
     in the background; if the phone is offline they go the next time it is online.
   - Who sent a record is decided by the sheet from the session key, not by what the phone says. */
(function () {
  "use strict";
  const CFG = window.APP_CONFIG || {};
  const URL_ = CFG.logUrl || "";
  const QKEY = "ndr-logq", UKEY = "ndr-user", MAX = 200;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const getJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
  const setJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } };
  try { localStorage.removeItem("ndr-uid"); } catch (e) { /* old ID login, no longer used */ }

  // Saved on the phone: { sid, id, name, email, company, bu, area, roles: ["Walker", "Owner", "Admin"], findings, photo,
  //   people: [{id, name, roles, bu, area, photo}], catOwners: {category: {id, name}},
  //   shared: {units, areas, cats} (lists the Admin set for this person's unit) }
  const me = () => { const u = getJ(UKEY, null); return u && u.sid ? u : null; };
  const has = (role) => { const u = me(); return !!u && (u.roles || [u.role]).includes(role); };

  // ---------------- Queue to the sheet ----------------
  let sending = false;
  async function flush() {
    const u = me();
    if (!URL_ || sending || !navigator.onLine || !u) return;
    sending = true;
    try {
      let q = getJ(QKEY, []);
      while (q.length) {
        // text/plain + no-cors: a "simple" request, so the Google web app accepts it without a preflight
        await fetch(URL_, { method: "POST", mode: "no-cors", body: JSON.stringify({ ...q[0], sid: u.sid }) });
        q = getJ(QKEY, []); q.shift(); setJ(QKEY, q.slice(-MAX)); // sent: drop it (fetch only fails with no network)
      }
    } catch (e) { /* offline or blocked: keep the queue, try again later */ }
    sending = false;
  }
  // Phone storage full: keep the text, drop the small photos (they are only a convenience)
  function saveQ(q) {
    try { localStorage.setItem(QKEY, JSON.stringify(q)); }
    catch (e) { q.forEach((i) => (i.rows || []).forEach((r) => delete r.thumb)); setJ(QKEY, q); }
  }
  function push(item) {
    if (!URL_) return;
    try { const q = getJ(QKEY, []); q.push(item); saveQ(q.slice(-MAX)); setTimeout(flush, 0); } catch (e) { /* never break the page */ }
  }

  // ---------------- Talking to the sheet ----------------
  async function get(params) {
    const qs = Object.entries(params).filter(([, v]) => v != null && v !== "")
      .map(([k, v]) => k + "=" + encodeURIComponent(v)).join("&");
    const r = await fetch(`${URL_}?${qs}`, { cache: "no-store" });
    return r.json();
  }
  const withSid = (params) => { const u = me(); return u ? get({ tok: u.sid, ...params }) : Promise.resolve({ ok: false, reason: "signin" }); };

  // ---------------- Sign-in screen ----------------
  function accept(a, sid) {
    const u = { sid, id: a.id, name: a.name || "", email: a.email || "", company: a.company || "", bu: a.bu || "",
      area: a.area || "", role: a.role || "Walker", roles: a.roles || [a.role || "Walker"], findings: !!a.findings,
      photo: a.photo || "", people: a.people || [], catOwners: a.catOwners || {},
      shared: Object.assign({ units: [], areas: [], cats: [] }, a.shared) };
    setJ(UKEY, u); fillOwners(u); paintMe(); flush(); return u;
  }
  function fillOwners(u) {
    const dl = $("ownerList"); if (dl) {
      dl.innerHTML = "";
      for (const p of (u && u.people) || []) { const o = document.createElement("option"); o.value = p.name; dl.appendChild(o); }
    }
    window.dispatchEvent(new CustomEvent("ndr-user", { detail: u }));
  }
  function showGate(msg) {
    $("gate").classList.remove("hidden");
    step(1);
    $("gateMsg").textContent = msg || (navigator.onLine ? "" : "Internet is needed to sign in. Connect and try again.");
    setTimeout(() => $("gId").focus(), 50);
  }
  const hideGate = () => $("gate").classList.add("hidden");
  function signedOut(msg) { try { localStorage.removeItem(UKEY); localStorage.removeItem("ndr-admin"); localStorage.removeItem("ndr-ofcache"); } catch (e) { /* */ } paintMe(); fillOwners(null); showGate(msg); }

  let mode = "first";   // step 2: "first" = choose own PIN at sign-in, "change" = change PIN while signed in
  function step(n) {
    $("gStep1").classList.toggle("hidden", n !== 1);
    $("gStep2").classList.toggle("hidden", n !== 2);
    if (n === 2) {
      for (const id of ["gNew1", "gNew2", "gOld"]) $(id).value = "";
      $("gOld").classList.toggle("hidden", mode !== "change");
      $("gNewSub").textContent = mode === "change" ? "Change your PIN (4 to 8 digits)." : "First sign-in: choose your own PIN (4 to 8 digits). Keep it to yourself.";
      setTimeout(() => $(mode === "change" ? "gOld" : "gNew1").focus(), 50);
    }
  }
  const why = (a) => a.reason === "wrong" ? (a.left ? `User ID or PIN is wrong. ${a.left} ${a.left === 1 ? "try" : "tries"} left.` : "User ID or PIN is wrong.")
    : a.reason === "locked" ? "Too many wrong PINs. Wait 15 minutes, or ask the admin to reset your PIN."
    : a.reason === "nopin" ? "No PIN set for this ID yet. Ask the admin to set one."
    : a.reason === "inactive" ? "Your access is switched off. Please contact the admin."
    : a.reason === "pinform" ? "PIN must be 4 to 8 digits."
    : a.reason === "samepin" ? "Choose a PIN different from the starting one."
    : "Could not sign in. Try again in a minute.";
  let busy = false, held = null;
  async function signIn(ev) {
    ev && ev.preventDefault();
    if (busy) return;
    const id = $("gId").value.trim().toUpperCase(), pin = $("gPin").value.trim();
    if (!id) { $("gateMsg").textContent = "Type your User ID."; return; }
    busy = true; $("gateMsg").textContent = "Checking...";
    try {
      const a = await get({ act: "login", id, pin });
      if (a.ok) { $("gateMsg").textContent = ""; accept(a, a.sid); hideGate(); }
      else if (a.reason === "newpin") { held = { id, pin }; mode = "first"; $("gateMsg").textContent = ""; step(2); }
      else $("gateMsg").textContent = why(a);
    } catch (e) { $("gateMsg").textContent = "Could not reach the server. Check the internet and try again."; }
    busy = false;
  }
  async function newPin(ev) {
    ev && ev.preventDefault();
    if (busy) return;
    const n1 = $("gNew1").value.trim(), n2 = $("gNew2").value.trim();
    if (!/^\d{4,8}$/.test(n1)) { $("gateMsg").textContent = "PIN must be 4 to 8 digits."; return; }
    if (n1 !== n2) { $("gateMsg").textContent = "The two PINs are not the same."; return; }
    busy = true; $("gateMsg").textContent = "Saving...";
    try {
      if (mode === "change") {
        const a = await withSid({ act: "pin", pin: $("gOld").value.trim(), newpin: n1 });
        if (a.ok) { $("gateMsg").textContent = ""; hideGate(); window.NDR_UI && window.NDR_UI.toast && window.NDR_UI.toast("PIN changed ✓"); }
        else $("gateMsg").textContent = a.reason === "wrong" ? "Current PIN is wrong." : why(a);
      } else {
        const a = await get({ act: "login", id: held.id, pin: held.pin, newpin: n1 });
        if (a.ok) { held = null; $("gateMsg").textContent = ""; accept(a, a.sid); hideGate(); }
        else { $("gateMsg").textContent = why(a); if (a.reason !== "pinform" && a.reason !== "samepin") step(1); }
      }
    } catch (e) { $("gateMsg").textContent = "Could not reach the server. Check the internet and try again."; }
    busy = false;
  }
  function changePin() { mode = "change"; $("gate").classList.remove("hidden"); $("gateMsg").textContent = ""; step(2); }
  async function recheck() { // background re-check on every open while online
    const u = me(); if (!URL_ || !u || !navigator.onLine) return;
    try {
      const a = await withSid({});
      if (a.ok) accept(a, u.sid);
      else if (a.reason === "signin") signedOut("Please sign in again.");
      else if (a.reason === "inactive") signedOut("Your access is switched off. Please contact the admin.");
    } catch (e) { /* no answer: keep working with what the phone has */ }
  }
  async function signOut() {
    const u = me(); if (!u) return;
    let wantPin = false;
    const p = window.NDR_UI.ask({ title: "Signed in", ok: "Sign out",
      message: `<b>${esc(u.name)}</b> · ID ${esc(u.id)}${u.bu ? "<br>Business Unit: " + esc(u.bu) : ""}<br>Role: ${esc((u.roles || [u.role]).join(", "))}` +
        `<br><button type="button" id="chgPhoto" class="pp-btn" style="margin-top:10px">Change my photo</button>` +
        ` <button type="button" id="chgPin" class="pp-btn" style="margin-top:10px">Change my PIN</button>` });
    const b = $("chgPin"); if (b) b.onclick = () => { wantPin = true; $("askCancel").click(); };
    const ph = $("chgPhoto"); if (ph) ph.onclick = () => { $("askCancel").click(); pickPhoto(); };
    const ok = await p;
    if (wantPin) return changePin();
    if (!ok) return;
    withSid({ act: "logout" }).catch(() => {});
    signedOut("");
  }

  // ---------------- Own profile photo: camera or gallery, cut to a square, made small, shown at once ----------------
  function pickPhoto() {
    const f = document.createElement("input"); f.type = "file"; f.accept = "image/*";
    f.onchange = async () => {
      const file = f.files && f.files[0]; if (!file) return;
      const pic = await squarePic(file);
      if (!pic) return window.NDR_UI.toast("Could not read the photo.");
      const u = me(); if (!u) return;
      u.photo = pic; (u.people || []).forEach((p) => { if (p.id === u.id) p.photo = pic; });   // own photo in the pick lists too
      setJ(UKEY, u); paintMe();
      push({ type: "photo", photo: pic });
      setTimeout(recheck, 6000);   // after the sheet has it, fetch everyone's photos again
      window.NDR_UI.toast("Photo changed ✓");
    };
    f.click();
  }
  async function squarePic(file) {   // middle square, 128 px, JPEG under ~12 KB of text
    try {
      const url = URL.createObjectURL(file);
      const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = url; });
      const s = Math.min(img.naturalWidth, img.naturalHeight); if (!s) return "";
      let side = 128, q = 0.75, out = "";
      for (let k = 0; k < 5; k++) {
        const c = document.createElement("canvas"); c.width = c.height = side;
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, side, side);
        x.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, side, side);
        out = c.toDataURL("image/jpeg", q);
        if (out.length < 12000) break;
        side = Math.round(side * 0.85); q = Math.max(0.5, q - 0.1);
      }
      URL.revokeObjectURL(url);
      return out.length < 12000 ? out : "";
    } catch (e) { return ""; }
  }

  // ---------------- Avatars: photo link set by the Admin, or a coloured circle with initials ----------------
  const initials = (n) => String(n || "?").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  const hue = (s) => [...String(s || "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  function avatar(p, cls = "") {
    const n = (p && p.name) || "", i = esc(initials(n)), bg = `hsl(${hue(n)} 45% 42%)`;
    return p && p.photo
      ? `<img class="av ${cls}" src="${esc(p.photo)}" alt="" referrerpolicy="no-referrer" data-i="${i}" data-bg="${bg}">`
      : `<span class="av ${cls}" style="background:${bg}">${i}</span>`;
  }
  document.addEventListener("error", (e) => {   // photo did not load: show initials instead
    const t = e.target; if (!t.classList || !t.classList.contains("av") || t.tagName !== "IMG") return;
    const s = document.createElement("span"); s.className = t.className; s.style.background = t.dataset.bg; s.textContent = t.dataset.i;
    t.replaceWith(s);
  }, true);
  function paintMe() {
    const b = $("meChip"); if (!b) return;
    const u = me(); b.classList.toggle("hidden", !u);
    b.innerHTML = u ? avatar(u) : "";
    b.title = u ? `${u.name} · Sign out` : "";
  }

  // ---------------- Person picker (name + photo) on top of a normal <select> ----------------
  // The <select> keeps the value (so the rest of the page works the same); people see a button with the
  // chosen person's photo and name, and pick from a list with photos. Only the people the sheet allows.
  const person = (id) => ((me() || {}).people || []).find((p) => p.id === id);
  function syncPicker(sel) {
    const b = sel && sel._pp; if (!b) return;
    const o = sel.selectedOptions[0], id = sel.value, p = person(id) || { name: o ? o.textContent : "" };
    b.innerHTML = id ? `${avatar(p)}<span>${esc(p.name)}${p.bu ? ` <small>${esc(p.bu)}</small>` : ""}</span><i>▾</i>`
      : `<span class="av none">?</span><span>${esc(o ? o.textContent : "Pick a person")}</span><i>▾</i>`;
  }
  function picker(sel) {
    if (!sel || sel._pp) return;
    const b = document.createElement("button"); b.type = "button"; b.className = "pp-btn";
    sel.classList.add("hidden"); sel.after(b); sel._pp = b;
    new MutationObserver(() => syncPicker(sel)).observe(sel, { childList: true });
    sel.addEventListener("change", () => syncPicker(sel));
    b.addEventListener("click", () => openList(sel));
    syncPicker(sel);
  }
  function openList(sel) {
    const d = $("ppDialog"), list = $("ppList"), find = $("ppFind");
    const opts = [...sel.options].map((o) => ({ id: o.value, label: o.textContent, p: person(o.value) }));
    const draw = () => {
      const q = find.value.trim().toLowerCase();
      list.innerHTML = opts.filter((o) => !q || (o.label + " " + ((o.p && o.p.bu) || "") + " " + ((o.p && o.p.area) || "")).toLowerCase().includes(q))
        .map((o) => `<button type="button" class="pp-row${o.id === sel.value ? " on" : ""}" data-pp="${esc(o.id)}">
          ${o.id ? avatar(o.p || { name: o.label }) : '<span class="av none">?</span>'}
          <span><b>${esc(o.label)}</b>${o.p ? `<small>${esc([o.p.area, o.p.bu].filter(Boolean).join(" · "))}</small>` : ""}</span></button>`).join("")
        || '<p class="muted sm">No one found.</p>';
    };
    find.value = ""; find.classList.toggle("hidden", opts.length < 8); draw();
    find.oninput = draw;
    list.onclick = (e) => {
      const r = e.target.closest("[data-pp]"); if (!r) return;
      sel.value = r.dataset.pp; sel.dispatchEvent(new Event("change")); d.close();
    };
    $("ppClose").onclick = () => d.close();
    d.showModal();
  }

  function initGate() {
    if (!URL_ || !$("gate")) return;
    $("meChip") && $("meChip").addEventListener("click", signOut);
    $("gStep1").addEventListener("submit", signIn);
    $("gStep2").addEventListener("submit", newPin);
    $("gBack").addEventListener("click", () => { $("gateMsg").textContent = ""; if (mode === "change" && me()) hideGate(); else step(1); });
    const u = me();
    if (!u) showGate(""); else { fillOwners(u); paintMe(); }
    recheck();
  }

  function who(fallback) {
    const u = me() || {}, p = getJ("ndr-profile", null) || {};
    return { user: u.name || p.name || String(fallback || "").replace(/\s*\(.*\)\s*$/, "") };
  }

  window.NDR_LOG = {
    on: !!URL_,
    user: me, has,
    avatar, person, picker, syncPicker, openList,
    // Open findings for the "My Findings" screen: view "mine" or "all" (Admin), or one photo. Needs internet.
    list(view, f) { return withSid({ view, f }); },
    // Admin: users of the company, and add / change one. d = {id?, email, name, bu, area, role, cats, active, findings, photo}
    users() { return withSid({ view: "users" }); },
    saveUser(d) { return withSid({ act: "saveUser", d: JSON.stringify(d) }); },
    // Admin: Gemba Settings rows (Unit / Area / Category, unit, name, default owner, active), and save one
    settings() { return withSid({ view: "settings" }); },
    // Admin screen in one call. An older script answers without lists: then ask the two old ways.
    async admin() {
      const a = await withSid({ view: "admin" });
      if (!a.ok || (a.users && a.rows)) return a;
      const [u, t] = await Promise.all([withSid({ view: "users" }), withSid({ view: "settings" })]);
      return !u.ok ? u : !t.ok ? t : { ok: true, users: u.users, rows: t.rows };
    },
    saveSetting(d) { return withSid({ act: "saveSetting", d: JSON.stringify(d) }); },
    refresh: recheck,
    // Owner feedback: [{ id, action, status, after, to }]. Queued like the other records.
    feedback(rows) { if (me() && rows && rows.length) push({ type: "feedback", rows }); },
    // One row per report sent or saved. Same columns any tool can use (see the Usage Log tab).
    usage({ module, nameOnPage, area, action, items, remarks }) {
      const w = who(nameOnPage);
      push({ type: "usage", rows: [{ at: new Date().toISOString(), tool: "Factory Report Page", module, mode: "Page",
        user: w.user, area: area || "", action, items: items || 0, remarks: remarks || "" }] });
    },
    // Gemba findings for the follow-up record (one row per finding; same ID updates the same row).
    // Sent only for people with "Send Findings" = Yes; the sheet checks this again.
    findings(rows) {
      const u = me(); if (!rows || !rows.length || !u || !u.findings) return;
      push({ type: "findings", rows });
    },
    flush
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initGate); else initGate();
  window.addEventListener("online", () => { flush(); recheck(); });
  setTimeout(flush, 3000);
})();
