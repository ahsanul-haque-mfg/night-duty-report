/* Gemba Walk Report - second report on the same page. Runs on the phone, no server.
   Simple entry: pick the area once, then for each finding: photo + category + short text (+ optional OK / Not OK).
   Time is stamped automatically. Uses the shared helpers from app.js (window.NDR_UI). */
(function () {
  "use strict";
  const CFG = window.APP_CONFIG, G = CFG.gemba, UI = window.NDR_UI;
  const $ = (id) => document.getElementById(id);
  const { toast, ask, busy, compress, esc } = UI, MEDIA = window.NDR_MEDIA;

  // ---------------- Switch between the two reports ----------------
  const VIEWS = {
    duty:  { title: "Control Duty Report", sub: "Night surveillance · Safety · Security · Housekeeping" },
    gemba: { title: "Gemba Walk Report",   sub: "Any area · Photo + finding · Auto time" },
    mine:  { title: "My Findings",         sub: "Findings sent to you · Action · Close · Share" },
    users: { title: "Admin",               sub: "People · Units · Areas · Categories" }
  };
  function showView(v) {
    if (!VIEWS[v]) v = "duty";
    $("hTitle").textContent = VIEWS[v].title; $("hSub").textContent = VIEWS[v].sub;
    document.title = VIEWS[v].title;
    for (const id of ["cdMain", "cdBottom"]) $(id).classList.toggle("hidden", v !== "duty");
    for (const id of ["gwMain", "gwBottom"]) $(id).classList.toggle("hidden", v !== "gemba");
    $("ofMain").classList.toggle("hidden", v !== "mine");
    $("usMain").classList.toggle("hidden", v !== "users");
    window.dispatchEvent(new CustomEvent("ndr-view", { detail: v }));
    for (const b of document.querySelectorAll("[data-view]")) b.setAttribute("aria-selected", b.dataset.view === v);
    if (v === "gemba" && !gw.walker) { gw.walker = profileName(); $("gw_walker").value = gw.walker; }
    window.scrollTo(0, 0);
  }
  $("tabs").addEventListener("click", (e) => {
    e.stopPropagation(); // tab taps do not count toward the 5-tap credit on the header
    const b = e.target.closest("[data-view]"); if (!b) return;
    location.hash = b.dataset.view === "duty" ? "" : b.dataset.view;
    showView(b.dataset.view);
  });
  window.addEventListener("hashchange", () => showView(location.hash.slice(1) || "duty"));

  // ---------------- Storage ----------------
  const KEY = "gemba-draft", BACKUP = "gemba-previous";
  function idb() {
    return new Promise((res, rej) => {
      const r = indexedDB.open("night-duty-report", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
  }
  async function dbGet(k) {
    const db = await idb();
    return new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  }
  async function dbPut(k, v) {
    const db = await idb();
    return new Promise((res, rej) => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(v, k);
      tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
  }
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* blocked */ } }
  };
  // areas the user added on this phone, and built-in areas the user hid
  const own = Object.assign({ areas: [], hidden: [], cats: [] }, ls.get("gw-custom", {}));
  if (!Array.isArray(own.hidden)) own.hidden = [];
  if (!Array.isArray(own.cats)) own.cats = [];
  const saveOwn = () => ls.set("gw-custom", own);

  // ---------------- State ----------------
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const pad2 = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
  const hhmm = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
  // Fixed finding ID, shown in the report and used as the key in the Gemba Findings sheet
  function ensureIds() {
    if (!gw.findings.length) return;
    if (!gw.wid) { const d = new Date(Math.min(...gw.findings.map((f) => f.at)));
      gw.wid = `GW-${String(d.getFullYear()).slice(2)}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`; }
    gw.seq = Math.max(gw.seq || 0, ...gw.findings.map((f) => f.no || 0));
    [...gw.findings].sort((a, b) => a.at - b.at).forEach((f) => { if (!f.no) f.no = ++gw.seq; });
  }
  const fid = (f) => (gw.wid && f.no ? `${gw.wid}-${pad2(f.no)}` : "");
  function profileName() {
    const p = ls.get("ndr-profile", null);
    if (!p || !p.name) return ls.get("ndr-officer", "");
    return p.designation ? `${p.name} (${p.designation})` : p.name;
  }
  function blank() {
    return { walker: profileName(), date: today(), area: "", zone: "",
      findings: [], // { id, no, at (ms), cat, text, status: ""|"ok"|"ng", action, owner, due, photos: [], videos: [] }
      wid: "", seq: 0, // walk ID (GW-yymmdd-hhmm) and counter: each finding gets a fixed ID like GW-261213-0931-01
      changedAt: 0, exportedAt: 0 };
  }
  let gw = blank(), t = null;
  function save(now) {
    gw.changedAt = Date.now(); clearTimeout(t); $("gwStatus").textContent = "Saving...";
    t = setTimeout(async () => {
      try { await dbPut(KEY, gw); $("gwStatus").textContent = "Auto-saved " + new Date().toLocaleTimeString(); }
      catch (e) { $("gwStatus").textContent = "Save failed: " + e.message; }
    }, now ? 0 : 300);
  }

  // ---------------- Walk details: name + area chips ----------------
  // Fixed areas (config fixedAreas) can never be removed. Listed areas (config areas) can be hidden
  // and shown again. Areas the user added can be renamed or deleted. All stays on this phone.
  const FIXED = G.fixedAreas || [];
  const same = (a, b) => a.toLowerCase() === b.toLowerCase();
  // Shared areas / categories: set by the Admin for this person's unit (sheet), same on every phone.
  const shared = () => { const L = window.NDR_LOG, u = L && L.on && L.user(); return (u && u.shared) || { areas: [], cats: [] }; };
  const uniq = (list) => list.filter((a, i) => list.findIndex((b) => same(a, b)) === i);
  const areas = () => uniq([...FIXED, ...G.areas.filter((a) => !own.hidden.includes(a)), ...shared().areas, ...own.areas]);
  let managing = false, renaming = null;
  function renderAreas() {
    const list = areas(); if (gw.area && !list.includes(gw.area)) list.push(gw.area);
    if (managing) {
      $("gwAreas").innerHTML = list.map((a) => {
        let btns = "🔒";
        if (own.areas.includes(a)) btns = `<button type="button" class="chip-x" data-ren="${esc(a)}" title="Rename">✎</button>` +
          `<button type="button" class="chip-x" data-del="${esc(a)}" title="Delete">✕</button>`;
        else if (G.areas.includes(a)) btns = `<button type="button" class="chip-x" data-ren="${esc(a)}" title="Rename">✎</button>` +
          `<button type="button" class="chip-x" data-hide="${esc(a)}" title="Hide">✕</button>`;
        return `<span class="chip${own.areas.includes(a) ? " own" : ""}">${esc(a)} ${btns}</span>`;
      }).join("") +
        (own.hidden.length ? `<button type="button" class="chip add" id="gwAreaShow">↺ Show hidden (${own.hidden.length})</button>` : "") +
        '<button type="button" class="chip add" id="gwAreaDone">✓ Done</button>';
      $("gwAreaHint").classList.remove("hidden");
      return;
    }
    $("gwAreaHint").classList.add("hidden");
    $("gwAreas").innerHTML = list.map((a) =>
      `<button type="button" class="pick" data-area="${esc(a)}" aria-pressed="${a === gw.area}">${esc(a)}</button>`).join("") +
      '<button type="button" class="chip add" id="gwAreaNew">+ New area</button>' +
      '<button type="button" class="chip add" id="gwAreaMng">⚙ Manage areas</button>';
  }
  function openAdd(name) {
    renaming = name || null;
    $("gwAreaIn").value = name || ""; $("gwAreaOk").textContent = name ? "Save" : "Add";
    $("gwAreaAdd").classList.remove("hidden"); $("gwAreaIn").focus();
  }
  window.addEventListener("ndr-user", () => renderAreas());   // shared areas arrive after sign-in
  $("gwAreas").addEventListener("click", async (e) => {
    const el = e.target.closest("button"); if (!el) return;
    if (el.id === "gwAreaNew") return openAdd();
    if (el.id === "gwAreaMng") { managing = true; return renderAreas(); }
    if (el.id === "gwAreaDone") { managing = false; $("gwAreaAdd").classList.add("hidden"); return renderAreas(); }
    if (el.id === "gwAreaShow") { own.hidden = []; saveOwn(); renderAreas(); return toast("Hidden areas are shown again"); }
    if (el.dataset.ren) return openAdd(el.dataset.ren);
    if (el.dataset.hide) { own.hidden.push(el.dataset.hide); saveOwn(); renderAreas(); return toast("Area hidden. Tap Show hidden to bring it back."); }
    if (el.dataset.del) {
      const a = el.dataset.del;
      if (!(await ask({ title: "Delete area?", message: `Delete <b>${esc(a)}</b> from this phone?`, ok: "Delete", danger: true }))) return;
      own.areas = own.areas.filter((x) => x !== a); saveOwn(); renderAreas(); return toast("Area deleted");
    }
    if (el.dataset.area) { gw.area = el.dataset.area; renderAreas(); save(true); }
  });
  function addArea() {
    const v = $("gwAreaIn").value.replace(/\s+/g, " ").trim().slice(0, 60);
    if (!v) return toast("Enter an area name.");
    const hit = areas().find((a) => same(a, v) && a !== renaming);
    if (renaming) {
      if (hit) return toast("This area already exists.");
      const old = renaming;
      if (own.areas.includes(old)) own.areas[own.areas.indexOf(old)] = v;
      else { own.hidden.push(old); own.areas.push(v); }   // a listed area: hide the old name, keep the new one
      if (gw.area === old) { gw.area = v; save(true); }
      saveOwn(); toast("Area renamed");
    } else {
      const back = own.hidden.find((a) => same(a, v));     // typing a hidden area's name shows it again
      if (back) own.hidden = own.hidden.filter((a) => a !== back);
      else if (!hit) own.areas.push(v);
      saveOwn(); gw.area = hit || back || v; save(true); toast("Area added on this phone");
    }
    renaming = null; $("gwAreaIn").value = ""; $("gwAreaAdd").classList.add("hidden"); renderAreas();
  }
  $("gwAreaOk").addEventListener("click", addArea);
  $("gwAreaIn").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addArea(); } });
  $("gwAreaNo").addEventListener("click", () => { renaming = null; $("gwAreaAdd").classList.add("hidden"); });

  // ---------------- About (same developer card as Control Duty) ----------------
  $("gwAbout").addEventListener("click", () => $("aboutBtn").click());
  if (!$("creditFoot").classList.contains("hidden")) {
    $("gwCredit").innerHTML = $("creditFoot").innerHTML; $("gwCredit").classList.remove("hidden");
    $("gwCredit").addEventListener("click", () => $("creditFoot").click());
  }

  for (const k of ["walker", "zone"]) $("gw_" + k).addEventListener("input", () => { gw[k] = $("gw_" + k).value; save(); });

  // ---------------- Findings list (grouped by category) ----------------
  // Basic categories (config) are locked; users can add their own with "+ Category" (saved on this phone).
  const cats = () => uniq([...G.categories, ...shared().cats, ...own.cats, "Other"]);
  const catOrder = (c) => { const i = cats().indexOf(c); return i < 0 ? 99 : i; };
  const sorted = () => gw.findings.map((f, i) => ({ f, i }))
    .sort((a, b) => catOrder(a.f.cat) - catOrder(b.f.cat) || a.f.at - b.f.at || a.i - b.i).map((x) => x.f);
  const ST = { ok: "OK", ng: "Not OK" };
  // Owner with their small photo (initials when there is no photo)
  const ownerTag = (f) => { const L = window.NDR_LOG, p = f.ownerId && L && L.person ? L.person(f.ownerId) : null;
    return p ? `<span class="own-tag">${L.avatar(p, "sm")}${esc(f.owner)}</span>` : esc(f.owner); };
  function renderList() {
    const n = gw.findings.length, ng = gw.findings.filter((f) => f.status === "ng").length;
    $("gwCount").textContent = n ? `${n} finding${n === 1 ? "" : "s"}${ng ? ` · ${ng} Not OK` : ""}` : "";
    if (!n) { $("gwList").innerHTML = '<div class="empty">No findings yet.<br>Tap <b>+ Add Finding</b>, take a photo, pick a category and write a line.</div>'; return; }
    let html = "", last = null;
    for (const f of sorted()) {
      if (f.cat !== last) { html += `<div class="group-title">${esc(f.cat)}</div>`; last = f.cat; }
      html += `<div class="card finding" style="margin-bottom:8px">
        <div class="body">
          <div class="floor">${fid(f) ? esc(fid(f)) + " · " : ""}${hhmm(f.at)}${f.status ? ` · <span class="st st-${f.status}">${ST[f.status]}</span>` : ""}</div>
          <div class="text">${esc(f.text)}</div>
          ${f.action || f.owner || f.due ? `<div class="muted sm">${[f.action && "Action: " + esc(f.action), f.owner && "Owner: " + ownerTag(f), f.due && "Due: " + esc(f.due)].filter(Boolean).join(" · ")}</div>` : ""}
          <div class="thumbs">${MEDIA.thumbsHtml(f.photos, f.videos)}</div>
        </div>
        <div class="actions"><button class="btn-secondary" data-ed="${f.id}">Edit</button>
          <button class="btn-ghost" data-del="${f.id}">Delete</button></div></div>`;
    }
    $("gwList").innerHTML = html;
  }
  $("gwList").addEventListener("click", async (e) => {
    const ed = e.target.closest("[data-ed]"), del = e.target.closest("[data-del]");
    if (ed) openF(ed.dataset.ed);
    if (del && await ask({ title: "Delete this finding?", message: "Its photos will also be removed.", ok: "Delete", danger: true })) {
      gw.findings = gw.findings.filter((x) => x.id !== del.dataset.del); renderList(); save(true); toast("Finding deleted");
    }
  });

  // ---------------- Add / edit finding: photo -> category -> text ----------------
  let ex = null, exSnap = "";
  const snap = () => JSON.stringify([ex.cat, ex.status, $("x_text").value.trim(), ex.photos.length, ex.videos.length]);
  function openF(id) {
    const src = gw.findings.find((x) => x.id === id);
    const lastCat = gw.findings.length ? gw.findings[gw.findings.length - 1].cat : "";
    ex = src ? { ...src, photos: [...src.photos], videos: [...(src.videos || [])] } : { id: null, at: 0, cat: lastCat, text: "", status: "", action: "", owner: "", due: "", photos: [], videos: [] };
    $("xTitle").textContent = src ? `Edit Finding · ${hhmm(src.at)}` : "Add Finding";
    for (const f of ["text", "action", "owner", "due"]) $("x_" + f).value = ex[f] || "";
    $("xMore").open = !!(ex.action || ex.due || (!tracked() && ex.owner));
    ownSetup();
    catMng = false; $("xCatAdd").classList.add("hidden");
    $("xErr").textContent = ""; paintF(); $("xDialog").showModal(); exSnap = snap();
  }
  function paintF() {
    $("xCats").innerHTML = catMng
      ? cats().map((c) => own.cats.includes(c)
        ? `<span class="chip own">${esc(c)} <button type="button" class="chip-x" data-xcdel="${esc(c)}" title="Delete">✕</button></span>`
        : `<span class="chip">${esc(c)} 🔒</span>`).join("") + '<button type="button" class="chip add" data-xcdone="1">✓ Done</button>'
      : cats().map((c) => `<button type="button" class="pick" data-xcat="${esc(c)}" aria-pressed="${c === ex.cat}">${esc(c)}</button>`).join("") +
        '<button type="button" class="chip add" data-xcnew="1">+ Category</button>' +
        (own.cats.length ? '<button type="button" class="chip add" data-xcmng="1">⚙</button>' : "");
    for (const b of document.querySelectorAll("[data-xst]")) b.setAttribute("aria-pressed", b.dataset.xst === ex.status);
    $("xThumbs").innerHTML = MEDIA.thumbsHtml(ex.photos, ex.videos, "data-xrm", "data-xvrm");
  }
  // ---------------- Owner per finding (only with a User ID from the sheet) ----------------
  // The walker picks who fixes it. Each category can have a default owner (Users tab); one tap changes it.
  const tracked = () => { const L = window.NDR_LOG, u = L && L.on && L.user(); return u && u.people && u.people.length ? u : null; };
  function catOwner(cat) { const u = tracked(); return (u && u.catOwners && u.catOwners[String(cat || "").toLowerCase()]) || null; }
  function ownSetup() {
    const u = tracked();
    $("xOwnRow").classList.toggle("hidden", !u); $("xOwnTxt").classList.toggle("hidden", !!u);
    $("xMoreT").textContent = u ? "Action / due date (optional)" : "Action / owner / due date (optional)";
    if (!u) return;
    if (!ex.id && !ex.ownerPicked) { const d = catOwner(ex.cat); ex.ownerId = d ? d.id : ""; }
    const opts = [{ id: "", name: "Unassigned" }, ...u.people.filter((p) => (p.roles || []).includes("Owner"))];
    if (ex.ownerId && !opts.some((p) => p.id === ex.ownerId)) opts.push({ id: ex.ownerId, name: ex.owner || ex.ownerId });
    $("x_ownerSel").innerHTML = opts.map((p) => `<option value="${esc(p.id)}"${p.id === (ex.ownerId || "") ? " selected" : ""}>${esc(p.name)}</option>`).join("");
    window.NDR_LOG.picker($("x_ownerSel")); window.NDR_LOG.syncPicker($("x_ownerSel"));
  }
  $("x_ownerSel").addEventListener("change", () => { ex.ownerPicked = true; ex.ownerId = $("x_ownerSel").value; });
  let catMng = false;
  $("xCats").addEventListener("click", async (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.xcat) {
      ex.cat = b.dataset.xcat;
      if (tracked() && !ex.id && !ex.ownerPicked) { const d = catOwner(ex.cat); ex.ownerId = d ? d.id : ""; $("x_ownerSel").value = ex.ownerId; window.NDR_LOG.syncPicker($("x_ownerSel")); }
      return paintF();
    }
    if (b.dataset.xcnew) { $("xCatAdd").classList.remove("hidden"); return $("xCatIn").focus(); }
    if (b.dataset.xcmng) { catMng = true; return paintF(); }
    if (b.dataset.xcdone) { catMng = false; return paintF(); }
    if (b.dataset.xcdel) {
      const c = b.dataset.xcdel;
      if (!(await ask({ title: "Delete category?", message: `Delete <b>${esc(c)}</b> from this phone? Findings already saved keep it.`, ok: "Delete", danger: true }))) return;
      own.cats = own.cats.filter((x) => x !== c); saveOwn(); if (!own.cats.length) catMng = false; paintF(); toast("Category deleted");
    }
  });
  function addCat() {
    const v = $("xCatIn").value.replace(/\s+/g, " ").trim().slice(0, 30);
    if (!v) return toast("Enter a category name.");
    const hit = cats().find((c) => same(c, v));
    if (!hit) { own.cats.push(v); saveOwn(); toast("Category added on this phone"); }
    ex.cat = hit || v; $("xCatIn").value = ""; $("xCatAdd").classList.add("hidden"); paintF();
  }
  $("xCatOk").addEventListener("click", addCat);
  $("xCatIn").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addCat(); } });
  $("xCatNo").addEventListener("click", () => { $("xCatIn").value = ""; $("xCatAdd").classList.add("hidden"); });
  $("xStatus").addEventListener("click", (e) => {
    const b = e.target.closest("[data-xst]"); if (!b) return;
    ex.status = ex.status === b.dataset.xst ? "" : b.dataset.xst; paintF(); // tap again to clear
  });
  $("xThumbs").addEventListener("click", (e) => {
    const v = e.target.closest("[data-xvrm]"); if (v) { ex.videos.splice(+v.dataset.xvrm, 1); return paintF(); }
    const b = e.target.closest("[data-xrm]"); if (b) { ex.photos.splice(+b.dataset.xrm, 1); return paintF(); }
    const t = e.target.closest(".t:not(.vid)"); if (t) markOne([...$("xThumbs").querySelectorAll(".t:not(.vid)")].indexOf(t));   // tap a photo: mark it
  });
  // Mark the problem on the photo (circle, arrow, pen). New photos open the marker one by one; Skip leaves a photo as it is.
  async function markOne(i) {
    if (!window.NDR_MARK || !ex || !ex.photos[i]) return;
    const out = await window.NDR_MARK.edit(ex.photos[i]);
    if (out && ex) { ex.photos[i] = out; paintF(); }
  }
  async function markFrom(i) { for (; ex && i < ex.photos.length; i++) await markOne(i); }
  // Video: record now with the camera, or pick a clip later
  $("xVidCam").addEventListener("click", () => $("gwVidCam").click());
  $("xVidGal").addEventListener("click", () => $("gwVidGal").click());
  for (const id of ["gwVidCam", "gwVidGal"]) {
    $(id).addEventListener("change", async (e) => {
      const files = [...e.target.files]; e.target.value = ""; if (!files.length || !ex) return;
      $("xErr").textContent = ""; const failed = [];
      for (const f of files) { busy(true, "Adding video..."); try { ex.videos.push(await MEDIA.readVideo(f)); } catch (err) { failed.push(err.message); } }
      busy(false); paintF();
      if (failed.length) $("xErr").textContent = "Video not added: " + failed.join("; ");
    });
  }
  $("gwAddF").addEventListener("click", () => {
    if (!gw.area) { toast("Select the area first."); $("gwAreas").scrollIntoView({ block: "center" }); return; }
    openF(null);
  });
  $("xCam").addEventListener("click", () => $("gwCam").click());
  $("xGal").addEventListener("click", () => $("gwGal").click());
  for (const id of ["gwCam", "gwGal"]) {
    $(id).addEventListener("change", async (e) => {
      const files = [...e.target.files]; e.target.value = ""; if (!files.length || !ex) return;
      busy(true, "Processing photos...");
      const from = ex.photos.length;
      try { for (const f of files) ex.photos.push(await compress(f)); } catch (err) { $("xErr").textContent = "Could not read a photo: " + err.message; }
      busy(false); paintF();
      await markFrom(from);
    });
  }
  async function closeF() {
    if (snap() !== exSnap && !(await ask({ title: "Discard this finding?", message: "Text and photos you entered will be lost.", ok: "Discard", danger: true }))) return;
    $("xDialog").close();
  }
  $("xCancel").addEventListener("click", closeF);
  $("xDialog").addEventListener("cancel", (e) => { e.preventDefault(); closeF(); });
  $("xSave").addEventListener("click", async () => {
    for (const f of ["text", "action", "owner", "due"]) ex[f] = $("x_" + f).value.trim();
    if (tracked()) { const o = $("x_ownerSel").selectedOptions[0]; ex.ownerId = $("x_ownerSel").value; ex.owner = ex.ownerId && o ? o.textContent : ""; }
    if (!ex.cat) return ($("xErr").textContent = "Pick a category.");
    if (!ex.text) return ($("xErr").textContent = "Write the finding (one line is enough).");
    if (!ex.photos.length && !ex.videos.length && !(await ask({ title: "No photo added", message: "Save this finding without a photo?", ok: "Save anyway" }))) return;
    if (ex.id) gw.findings[gw.findings.findIndex((x) => x.id === ex.id)] = ex;
    else { ex.id = uid(); ex.at = Date.now(); ex.no = 0; gw.findings.push(ex); ensureIds(); } // time and ID stamped automatically
    $("xDialog").close(); renderList(); save(true); toast("Finding saved");
  });

  // ---------------- Excel: grouped by category, one row per finding with photos ----------------
  function fmtDate(iso) {
    if (!iso) return "-";
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  function validate() {
    if (!gw.walker.trim()) return "Enter who did the walk.";
    if (!gw.area) return "Select the area.";
    if (!gw.findings.length) return "Add at least one finding.";
    return null;
  }
  async function buildWorkbook() {
    const wb = new ExcelJS.Workbook(); wb.creator = gw.walker; wb.created = new Date();
    const ws = wb.addWorksheet("Gemba Walk", {
      pageSetup: { paperSize: 9, orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
        margins: { left: 0.3, right: 0.3, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 } },
      views: [{ showGridLines: false }]
    });
    const per = Math.max(1, CFG.photosPerRow | 0), photoW = per >= 3 ? 16 : 22;
    const cols = [5, 8, 9, 34]; for (let i = 0; i < per; i++) cols.push(photoW);
    ws.columns = cols.map((w) => ({ width: w }));
    const last = cols.length, navy = "FF1F4E79";
    const thin = { style: "thin", color: { argb: "FF9AA5B1" } }, box = { top: thin, left: thin, bottom: thin, right: thin };
    const fill = (c) => ({ type: "pattern", pattern: "solid", fgColor: { argb: c } });
    let r = 1;
    if (CFG.companyName) { ws.mergeCells(r, 1, r, last); Object.assign(ws.getCell(r, 1), { value: CFG.companyName, font: { bold: true, size: 12 }, alignment: { horizontal: "center" } }); r++; }
    ws.mergeCells(r, 1, r, last);
    Object.assign(ws.getCell(r, 1), { value: G.reportTitle, font: { bold: true, size: 14, color: { argb: "FFFFFFFF" } }, fill: fill(navy),
      alignment: { horizontal: "center", vertical: "middle" } });
    ws.getRow(r).height = 24; r++;

    const fs = sorted(), vLabel = MEDIA.labelVideos(fs), vPic = await MEDIA.markedThumbs(fs, vLabel);
    const pics = (f) => [...f.photos, ...(f.videos || []).map((v) => vPic.get(v.id))];
    const ok = fs.filter((f) => f.status === "ok").length, ng = fs.filter((f) => f.status === "ng").length;
    const times = fs.map((f) => f.at).sort((a, b) => a - b);
    const info = [
      ["Walked By:", gw.walker.trim(), "Date:", `${fmtDate(gw.date)} · ${hhmm(times[0])}–${hhmm(times[times.length - 1])}`],
      ["Area:", gw.area + (gw.zone.trim() ? " · " + gw.zone.trim() : ""), "Summary:",
        `${fs.length} findings${ng ? `, ${ng} Not OK` : ""}${ok ? `, ${ok} OK` : ""}`]
    ];
    for (const [l1, v1, l2, v2] of info) {
      ws.mergeCells(r, 1, r, 2); ws.mergeCells(r, 3, r, 4); ws.mergeCells(r, 6, r, last);
      ws.getCell(r, 1).value = l1; ws.getCell(r, 3).value = v1; ws.getCell(r, 5).value = l2; ws.getCell(r, 6).value = v2;
      for (let c = 1; c <= last; c++) { const cell = ws.getCell(r, c); cell.border = box; cell.alignment = { vertical: "middle", wrapText: true }; }
      ws.getCell(r, 1).font = { bold: true }; ws.getCell(r, 5).font = { bold: true };
      ws.getRow(r).height = 22; r++;
    }
    r++;
    ["SL", "Time", "Status", "Finding"].forEach((h, i) => (ws.getCell(r, i + 1).value = h));
    ws.mergeCells(r, 5, r, last); ws.getCell(r, 5).value = "Photos";
    for (let c = 1; c <= last; c++) Object.assign(ws.getCell(r, c), { border: box, font: { bold: true, color: { argb: "FFFFFFFF" } },
      fill: fill("FF2E75B6"), alignment: { horizontal: "center", vertical: "middle" } });
    ws.getRow(r).height = 20; ws.pageSetup.printTitlesRow = `${r}:${r}`; r++;

    const ROW_PT = 82, rowPx = ROW_PT * 4 / 3, colPx = Math.floor(photoW * 7 + 5), bw = colPx - 8, bh = rowPx - 8;
    let sl = 0, cat = null;
    for (const f of fs) {
      if (f.cat !== cat) { // category band
        cat = f.cat; ws.mergeCells(r, 1, r, last);
        Object.assign(ws.getCell(r, 1), { value: cat, font: { bold: true, color: { argb: navy } }, fill: fill("FFDCE6F2"), border: box });
        ws.getRow(r).height = 20; r++;
      }
      const fp = pics(f), n = Math.max(1, Math.ceil(fp.length / per)), r0 = r, r1 = r + n - 1;
      for (let rr = r0; rr <= r1; rr++) {
        ws.getRow(rr).height = fp.length ? ROW_PT : 32;
        for (let c = 1; c <= last; c++) ws.getCell(rr, c).border = box;
      }
      const extra = [videoNote(f, vLabel), f.action && "Action: " + f.action, f.owner && "Owner: " + f.owner, f.due && "Due: " + fmtDate(f.due)].filter(Boolean).join("\n");
      [++sl, hhmm(f.at), ST[f.status] || "-", (fid(f) ? fid(f) + "\n" : "") + f.text + (extra ? "\n" + extra : "")].forEach((v, j) => {
        if (n > 1) ws.mergeCells(r0, j + 1, r1, j + 1);
        Object.assign(ws.getCell(r0, j + 1), { value: v, alignment: { vertical: "middle", wrapText: true, horizontal: j < 3 ? "center" : "left" } });
      });
      if (f.status === "ng") Object.assign(ws.getCell(r0, 3), { font: { bold: true, color: { argb: "FFC0392B" } }, fill: fill("FFFDECEA") });
      if (f.status === "ok") ws.getCell(r0, 3).font = { bold: true, color: { argb: "FF1E7E34" } };
      fp.forEach((p, k) => {
        const rr = r0 + Math.floor(k / per), cc = 5 + (k % per), sc = Math.min(bw / p.w, bh / p.h), w = p.w * sc, h = p.h * sc;
        ws.addImage(wb.addImage({ base64: p.data, extension: "jpeg" }), {
          tl: { col: cc - 1 + (colPx - w) / 2 / colPx, row: rr - 1 + (rowPx - h) / 2 / rowPx }, ext: { width: w, height: h }, editAs: "oneCell" });
      });
      r = r1 + 1;
    }
    r++;
    ws.mergeCells(r, 1, r, last);
    Object.assign(ws.getCell(r, 1), { value: `Report created ${new Date().toLocaleString("en-GB")}`, font: { italic: true, size: 9, color: { argb: "FF667085" } } });

    const buf = await wb.xlsx.writeBuffer();
    const safe = (s) => s.trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "_").slice(0, 25);
    const name = `Gemba_Walk_${gw.date}_${safe(gw.area) || "Area"}.xlsx`;
    return new File([buf], name, { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  async function makeFile() {
    const err = validate(); if (err) { toast(err, 3500); return null; }
    ensureIds(); save(true);
    busy(true, "Generating Excel...");
    try { return await buildWorkbook(); } catch (e) { toast("Excel generation failed: " + e.message, 5000); return null; } finally { busy(false); }
  }
  function markExported() { gw.exportedAt = Date.now(); dbPut(KEY, gw).catch(() => {}); }
  function download(file) {
    markExported();
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  $("gwDl").addEventListener("click", async () => {
    const f = await makeFile(); if (!f) return;
    const vids = reportVideos(); download(f); vids.forEach(MEDIA.download); logWalk("dl", f.name);
    toast("Saved: " + f.name + (vids.length ? ` + ${vids.length} video(s)` : ""));
  });
  const videoNote = (f, vLabel) => (f.videos && f.videos.length ? `🎥 Video ${f.videos.map((v) => vLabel.get(v.id)).join(", ")} (sent with this report)` : "");
  const baseName = () => `Gemba_${gw.date}_${gw.area.trim().replace(/[^\w\- ]+/g, "").replace(/\s+/g, "_").slice(0, 20) || "Area"}`;
  function reportVideos() { const s = sorted(); return MEDIA.videoFiles(s, MEDIA.labelVideos(s), baseName()); }
  // Same report as a PDF (for phones that cannot send an Excel file into WhatsApp)
  async function buildPdf(xlsxName) {
    const s = sorted(), vLabel = MEDIA.labelVideos(s), vPic = await MEDIA.markedThumbs(s, vLabel);
    const ok = s.filter((f) => f.status === "ok").length, ng = s.filter((f) => f.status === "ng").length;
    const times = s.map((f) => f.at).sort((a, b) => a - b), groups = [];
    s.forEach((f, i) => {
      if (!groups.length || groups[groups.length - 1].name !== f.cat) groups.push({ name: f.cat, items: [] });
      const extra = [videoNote(f, vLabel), f.action && "Action: " + f.action, f.owner && "Owner: " + f.owner, f.due && "Due: " + fmtDate(f.due)].filter(Boolean).join("\n");
      groups[groups.length - 1].items.push({ sl: i + 1, meta: (fid(f) ? fid(f) + " · " : "") + hhmm(f.at) + (f.status ? " · " + ST[f.status] : ""),
        metaColor: f.status === "ng" ? "#C0392B" : f.status === "ok" ? "#1E7E34" : "", text: f.text + (extra ? "\n" + extra : ""),
        pics: [...f.photos, ...(f.videos || []).map((v) => vPic.get(v.id))] });
    });
    return MEDIA.buildPdf({ title: G.reportTitle, company: CFG.companyName,
      info: [["Walked By", gw.walker.trim()], ["Date", `${fmtDate(gw.date)} · ${hhmm(times[0])}–${hhmm(times[times.length - 1])}`],
        ["Area", gw.area + (gw.zone.trim() ? " · " + gw.zone.trim() : "")],
        ["Summary", `${s.length} findings${ng ? `, ${ng} Not OK` : ""}${ok ? `, ${ok} OK` : ""}`]],
      groups, foot: `Report created ${new Date().toLocaleString("en-GB")}` }, xlsxName.replace(/\.xlsx$/, ".pdf"));
  }
  // Report is prepared first; the Send tap on the confirm box then opens the share menu straight away
  // (a phone only opens the share menu right after a tap).
  async function share(via) {
    const file = await makeFile(); if (!file) return;
    const vids = reportVideos();
    busy(true, "Preparing report...");
    const pack = await MEDIA.prepare(file, vids, () => buildPdf(file.name));
    busy(false);
    const nPh = gw.findings.reduce((a, f) => a + f.photos.length, 0);
    if (!(await ask({ title: via === "mail" ? "Send by email" : "Send on WhatsApp", ok: "Send",
      message: `${esc(gw.area)}: <b>${gw.findings.length} findings</b>, ${nPh} photos${vids.length ? `, ${vids.length} video(s)` : ""}.` }))) return;
    const subject = `Gemba Walk Report - ${gw.area} - ${fmtDate(gw.date)} - ${gw.walker.trim()}`;
    const body = `${subject}\n${gw.findings.length} findings. Report attached.`;
    const r = await MEDIA.send(pack, via, subject, body, toast);
    if (r !== "cancelled") { markExported(); logWalk(r === "shared" ? via : "dl", file.name); }
  }
  // Usage row + one row per finding in the Google Sheet record (only if logUrl is set; never blocks the page)
  function logWalk(via, fileName) {
    const L = window.NDR_LOG; if (!L || !L.on) return;
    const s = sorted(), vLabel = MEDIA.labelVideos(s), area = gw.area + (gw.zone.trim() ? " · " + gw.zone.trim() : "");
    const ph = s.reduce((a, f) => a + f.photos.length, 0), vd = s.reduce((a, f) => a + (f.videos || []).length, 0);
    L.usage({ module: "Gemba Walk", nameOnPage: gw.walker.trim(), area,
      action: { wa: "Report sent (WhatsApp)", mail: "Report sent (Email)", dl: "Report downloaded" }[via],
      items: s.length, remarks: `${ph} photos, ${vd} videos` });
    // First photo of each finding goes as a small copy, so the owner can see the problem
    Promise.all(s.map((f) => (f.photos[0] ? MEDIA.smallPhoto(f.photos[0].data) : Promise.resolve(""))))
      .catch(() => s.map(() => "")).then((thumbs) => L.findings(s.map((f, i) => ({ id: fid(f), thumb: thumbs[i] || "", at: new Date(f.at).toISOString(), area, cat: f.cat, text: f.text,
      status: ST[f.status] || "", media: [f.photos.length ? `${f.photos.length} photo(s)` : "",
        ...(f.videos || []).map((v) => "Video " + vLabel.get(v.id))].filter(Boolean).join(", "),
      walker: gw.walker.trim(), owner: f.owner || "", ownerId: f.ownerId || "", action: f.action || "", due: f.due || "", report: fileName }))));
  }
  $("gwWa").addEventListener("click", () => share("wa"));
  $("gwMail").addEventListener("click", () => share("mail"));

  // ---------------- New walk / restore ----------------
  $("gwNew").addEventListener("click", async () => {
    const sent = gw.exportedAt && gw.exportedAt >= gw.changedAt;
    if (!(await ask({ title: "Start a new Gemba walk?", ok: "Continue", danger: true,
      message: sent ? "The current walk was shared / downloaded after the last change."
        : '<span class="warn">⚠ This walk has NOT been shared or downloaded since the last change.</span>' }))) return;
    if (!(await ask({ title: "Confirm clear", ok: "Clear walk", danger: true, phrase: "CLEAR",
      message: "Type the word below. The cleared walk is kept as a backup and can be restored." }))) return;
    try { await dbPut(BACKUP, gw); } catch (e) { /* ignore */ }
    gw = blank(); paint(); save(true); refreshRestore(); toast("New walk started");
  });
  async function refreshRestore() {
    let p = null; try { p = await dbGet(BACKUP); } catch (e) { /* none */ }
    const okp = !!(p && p.findings && p.findings.length);
    $("gwRestore").classList.toggle("hidden", !okp); return okp ? p : null;
  }
  $("gwRestore").addEventListener("click", async () => {
    const p = await refreshRestore(); if (!p) return;
    if (!(await ask({ title: "Restore previous walk?", ok: "Restore",
      message: `Backup: <b>${esc(p.area || "-")}</b>, ${esc(p.date)}, ${p.findings.length} finding(s). The current walk goes into the backup slot.` }))) return;
    const cur = gw; gw = Object.assign(blank(), p);
    try { await dbPut(BACKUP, cur); } catch (e) { /* ignore */ }
    paint(); save(true); toast("Previous walk restored");
  });

  function paint() { $("gw_walker").value = gw.walker; $("gw_zone").value = gw.zone; renderAreas(); renderList(); }

  // ---------------- Boot ----------------
  (async () => {
    try {
      const d = await dbGet(KEY);
      if (d) gw = Object.assign(blank(), d, { findings: Array.isArray(d.findings) ? d.findings : [] }); // older drafts had no findings list
      await refreshRestore();
    } catch (e) { /* no storage */ }
    paint();
  })();
  showView(location.hash.slice(1) || "duty");

  window.__gw = { get state() { return gw; }, buildWorkbook, showView };
})();
