/* User ID gate, usage record and Gemba findings record (Google Sheet, Project Tracker).
   - Everything here runs only when config.js has a logUrl (the sheet's web-app address). Empty = off,
     and the page works exactly as before, with no ID screen.
   - User ID: asked once per phone, checked against the "Users" tab. Checked again on every open
     while online; if the admin sets Active = No, the page shows a short message and stops.
     No internet: the phone keeps working with the ID it already has.
   - Records never block or break the page: rows wait in a small queue on the phone and are sent
     in the background; if the phone is offline they go the next time it is online.
   - Sends only what the report already shows (ID, name, area, counts, finding text).
     No photos, videos, phone numbers or emails.
   Limit: this is a public web page, so the ID screen is a gate, not a vault. It stops casual use
   and shows who uses it; it cannot stop a skilled person who copies the page's code. */
(function () {
  "use strict";
  const URL_ = (window.APP_CONFIG || {}).logUrl || "";
  const QKEY = "ndr-logq", UKEY = "ndr-uid", MAX = 200;
  const $ = (id) => document.getElementById(id);
  const getJ = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || "null") || d; } catch (e) { return d; } };
  const setJ = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } };

  // ---------------- Queue to the sheet ----------------
  let sending = false;
  async function flush() {
    if (!URL_ || sending || !navigator.onLine) return;
    sending = true;
    try {
      let q = getJ(QKEY, []);
      while (q.length) {
        // text/plain + no-cors: a "simple" request, so the Google web app accepts it without a preflight
        await fetch(URL_, { method: "POST", mode: "no-cors", body: JSON.stringify(q[0]) });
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

  // ---------------- User ID gate ----------------
  // Saved on the phone: { id, name, company, area, role, findings, people: [{id, name}], catOwners: {category: {id, name}} }
  // or { id, blocked: true }
  const me = () => getJ(UKEY, null);
  function fillOwners(u) {
    const dl = $("ownerList"); if (dl) {
      dl.innerHTML = "";
      for (const p of (u && u.people) || []) { const o = document.createElement("option"); o.value = p.name; dl.appendChild(o); }
    }
    window.dispatchEvent(new CustomEvent("ndr-user", { detail: u }));
  }
  function showGate(msg, blocked) {
    $("gate").classList.remove("hidden");
    $("gateT").textContent = blocked ? "Access is off" : "Enter your User ID";
    $("gateSub").textContent = blocked ? "Your ID is switched off. Please contact the admin."
      : "Ask your admin for your ID. You enter it only once on this phone.";
    $("gateId").classList.toggle("hidden", !!blocked);
    $("gateGo").textContent = blocked ? "Try again" : "Start";
    $("gateMsg").textContent = msg || "";
  }
  const hideGate = () => $("gate").classList.add("hidden");
  async function check(id, view, f) {
    const r = await fetch(`${URL_}?id=${encodeURIComponent(id)}${view ? "&view=" + view : ""}${f ? "&f=" + encodeURIComponent(f) : ""}`, { cache: "no-store" });
    return r.json();
  }
  function accept(a) {
    const u = { id: a.id, name: a.name || "", company: a.company || "", area: a.area || "", role: a.role || "Walker",
      findings: !!a.findings, people: a.people || [], catOwners: a.catOwners || {} };
    setJ(UKEY, u); fillOwners(u); return u;
  }
  async function start() {
    const btn = $("gateGo"), u = me();
    const id = (u && u.blocked ? u.id : $("gateId").value).trim().toUpperCase();
    if (!id) { $("gateMsg").textContent = "Type your User ID."; return; }
    if (!navigator.onLine) { $("gateMsg").textContent = "Internet is needed for this step. Connect and tap again."; return; }
    btn.disabled = true; $("gateMsg").textContent = "Checking...";
    try {
      const a = await check(id);
      if (a.ok) { accept(a); hideGate(); }
      else if (a.reason === "inactive") { setJ(UKEY, { id, blocked: true }); showGate("Still switched off.", true); }
      else if (a.reason === "unknown") { localStorage.removeItem(UKEY); showGate("This ID is not on the list. Check it with the admin."); }
      else $("gateMsg").textContent = "Could not check now. Try again in a minute.";
    } catch (e) { $("gateMsg").textContent = "Could not reach the server. Check the internet and try again."; }
    btn.disabled = false;
  }
  async function recheck() { // background re-check on every open while online
    const u = me(); if (!URL_ || !u || !navigator.onLine) return;
    try {
      const a = await check(u.id);
      if (a.ok) { accept(a); if (u.blocked) hideGate(); }
      else if (a.reason === "inactive") { setJ(UKEY, { id: u.id, blocked: true }); showGate("", true); }
      else if (a.reason === "unknown") { localStorage.removeItem(UKEY); showGate("Your ID is no longer on the list. Check it with the admin."); }
    } catch (e) { /* no answer: keep working with the saved ID */ }
  }
  function initGate() {
    if (!URL_ || !$("gate")) return;
    $("gateGo").addEventListener("click", start);
    $("gateId").addEventListener("keydown", (e) => { if (e.key === "Enter") start(); });
    const u = me();
    if (!u) showGate(navigator.onLine ? "" : "Internet is needed the first time. Connect and tap Start.");
    else if (u.blocked) showGate("", true);
    else fillOwners(u);
    recheck();
  }

  function who(fallback) {
    const u = me() || {}, p = getJ("ndr-profile", null) || {};
    const name = u.name || p.name || String(fallback || "").replace(/\s*\(.*\)\s*$/, "");
    return { uid: u.blocked ? "" : (u.id || ""), user: name, role: u.role || p.designation || "" };
  }

  window.NDR_LOG = {
    on: !!URL_,
    user: () => { const u = me(); return u && !u.blocked ? u : null; },
    // Open findings for the "My Findings" screen: view "mine" or "all" (Admin). Needs internet.
    async list(view, f) {
      const u = me(); if (!URL_ || !u || u.blocked) return { ok: false, reason: "no id" };
      return check(u.id, view, f);
    },
    // Owner feedback: [{ id, action, status, after, to }]. Queued like the other records.
    feedback(rows) {
      const u = me(); if (!u || u.blocked || !rows || !rows.length) return;
      push({ type: "feedback", uid: u.id, rows });
    },
    // One row per report sent or saved. Same columns any tool can use (see the Usage Log tab).
    usage({ module, nameOnPage, area, action, items, remarks }) {
      const w = who(nameOnPage);
      push({ type: "usage", rows: [{ at: new Date().toISOString(), tool: "Factory Report Page", module, mode: "Page",
        uid: w.uid, user: w.user, role: w.role, area: area || "", action, items: items || 0, remarks: remarks || "" }] });
    },
    // Gemba findings for the follow-up record (one row per finding; same ID updates the same row).
    // Sent only for IDs with "Send Findings" = Yes; the sheet checks this again.
    findings(rows) {
      const u = me(); if (!rows || !rows.length || !u || !u.findings) return;
      push({ type: "findings", rows: rows.map((r) => ({ ...r, uid: u.id })) });
    },
    flush
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initGate); else initGate();
  window.addEventListener("online", () => { flush(); recheck(); });
  setTimeout(flush, 3000);
})();
