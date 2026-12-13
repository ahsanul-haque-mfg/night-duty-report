/* Admin screen - everything the Admin sets, from the phone. Shown only to people with the Admin role.
   Four parts, one tap apart:
   - People: add a person (User ID + PIN), pick their Business Unit and roles (one or more), switch them on / off.
   - Units: the Business Units. People see and assign only inside their own unit.
   - Areas: shared areas for a unit (or all units). Every phone of that unit shows them in Gemba Walk.
   - Categories: shared categories, and who gets each category first in each unit (default owner).
   All of it is saved in the sheet (Users and Gemba Settings tabs); nothing is deleted, "off" only hides. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { toast, esc } = window.NDR_UI, L = window.NDR_LOG;
  const G = (window.APP_CONFIG || {}).gemba || {};
  if (!L || !L.on) return;

  let seg = "people", users = [], sets = [], loaded = false, unit = "", editing = null, sEdit = null;
  const units = () => sets.filter((s) => s.type === "Unit");
  const activeUnits = () => units().filter((s) => s.active).map((s) => s.name);
  const low = (v) => String(v || "").toLowerCase();
  const OWN = "(photo from their phone)";   // shown in place of a phone photo; clear the box to remove it

  // ---------------- Tab shows only for Admin ----------------
  const showTab = () => $("tabUsers").classList.toggle("hidden", !L.has("Admin"));
  window.addEventListener("ndr-user", showTab);
  window.addEventListener("ndr-view", (e) => { if (e.detail === "users") load(); });
  showTab();

  // Fast open: draw the last copy kept on this phone at once, then fetch fresh lists in the background.
  const CACHE = "ndr-admin";
  const keep = () => { try { localStorage.setItem(CACHE, JSON.stringify({ users, sets })); } catch (e) { /* full */ } };
  try { const c = JSON.parse(localStorage.getItem(CACHE) || "null"); if (c) { users = c.users || []; sets = c.sets || []; } } catch (e) { /* bad copy */ }
  let fetching = false;
  async function load(force) {
    if (!L.has("Admin")) { $("usMsg").textContent = "Only an Admin can open this screen."; return; }
    const had = loaded || users.length || sets.length;
    if (had) paint();
    if ((loaded && !force) || fetching) return;
    if (!navigator.onLine) { $("usMsg").textContent = had ? "Offline: showing the last copy." : "Internet is needed for this screen."; return; }
    $("usMsg").textContent = had ? "Updating..." : "Loading...";
    fetching = true;
    try {
      const a = await L.admin();
      if (!a.ok) { $("usMsg").textContent = a.reason === "signin" ? "Please sign in again." : "Could not load. Try again."; return; }
      users = a.users; sets = a.rows; loaded = true; keep(); $("usMsg").textContent = "";
      paint();
    } catch (e) { $("usMsg").textContent = had ? "Could not update. Showing the last copy." : "Could not reach the sheet. Check the internet."; }
    finally { fetching = false; }
  }

  // ---------------- Drawing ----------------
  $("adSeg").addEventListener("click", (e) => {
    const b = e.target.closest("[data-seg]"); if (!b) return;
    seg = b.dataset.seg; $("usFind").value = "";
    for (const x of document.querySelectorAll("#adSeg [data-seg]")) x.setAttribute("aria-pressed", x.dataset.seg === seg);
    paint();
  });
  $("usFind").addEventListener("input", () => paint());
  $("adUnit").addEventListener("change", () => { unit = $("adUnit").value; paint(); });
  const sw = (on, attr) => `<button type="button" class="sw" aria-pressed="${on}" aria-label="On / off" ${attr}></button>`;
  const where = (bu) => bu ? esc(bu) : "All units";

  function paint() {
    const q = low($("usFind").value).trim();
    const unitPick = seg === "areas" || seg === "cats";
    $("adUnit").classList.toggle("hidden", !unitPick);
    $("usFind").classList.toggle("hidden", unitPick);
    if (unitPick) {
      const list = activeUnits();
      if (seg === "cats" && !unit && list.length) unit = list[0];
      $("adUnit").innerHTML = (seg === "areas" ? '<option value="">All units</option>' : "") +
        list.map((u) => `<option${u === unit ? " selected" : ""}>${esc(u)}</option>`).join("");
      unit = $("adUnit").value;
    }
    $("usAdd").textContent = { people: "+ Add person", units: "+ Add unit", areas: "+ Add area", cats: "+ Add category" }[seg];
    const act = users.filter((u) => u.active);
    $("usKpi") && ($("usKpi").innerHTML = "");
    let h = "";
    if (seg === "people") {
      const list = users.filter((u) => !q || low([u.name, u.email, u.bu, u.area].join(" ")).includes(q));
      const groups = [...new Set(list.map((u) => u.bu || ""))].sort((a, b) => (a === "") - (b === "") || a.localeCompare(b));
      h = `<p class="muted sm">${act.length} active of ${users.length}</p>` + groups.map((g) =>
        `<div class="us-bu">${g ? esc(g) : "No unit yet"}</div>` + list.filter((u) => (u.bu || "") === g)
          .sort((a, b) => b.active - a.active || a.name.localeCompare(b.name)).map((u) =>
          `<div class="us-row${u.active ? "" : " off"}">${L.avatar(u)}
            <div class="who" data-uedit="${esc(u.id)}"><b>${esc(u.name || "(no name)")}</b>
              <small>${esc(u.roles.join(", "))} · ID ${esc(u.id)}${u.hasPin === false ? ' · <span class="new-tag">Not yet signed in</span>' : ""}</small></div>
            ${sw(u.active, `data-uon="${esc(u.id)}"`)}</div>`).join("")).join("") || '<p class="muted sm">No one yet. Tap “+ Add person”.</p>';
    } else if (seg === "units") {
      h = units().map((s) => {
        const n = users.filter((u) => u.bu === s.name && u.active).length;
        return `<div class="ad-row${s.active ? "" : " off"}"><div class="nm"><b>${esc(s.name)}</b><small>${n} active people</small></div>
          ${sw(s.active, `data-son="${esc(s.row)}"`)}</div>`;
      }).join("") || '<p class="muted sm">No units yet. Tap “+ Add unit” (e.g. Assembly, IMM, Plating).</p>';
    } else if (seg === "areas") {
      const mine = sets.filter((s) => s.type === "Area" && (s.bu === unit || (!unit ? true : !s.bu)));
      h = `<p class="muted sm">Basic areas (always shown): ${esc([...(G.fixedAreas || []), ...(G.areas || [])].length)}. Shared areas below show on every phone of ${unit ? esc(unit) : "every unit"}.</p>` +
        (mine.map((s) => `<div class="ad-row${s.active ? "" : " off"}"><div class="nm" data-sedit="${esc(s.row)}"><b>${esc(s.name)}</b><small>${where(s.bu)} · tap to rename</small></div>
          ${sw(s.active, `data-son="${esc(s.row)}"`)}</div>`).join("") || '<p class="muted sm">No shared areas yet.</p>');
    } else {
      if (!unit) { $("usList").innerHTML = '<p class="muted sm">Add a unit first (Units), then pick who gets each category.</p>'; return; }
      const shared = sets.filter((s) => s.type === "Category" && (s.bu === unit || !s.bu));
      const names = [...(G.categories || []), ...shared.map((s) => s.name), "Other"]
        .filter((c, i, a) => a.findIndex((x) => low(x) === low(c)) === i);
      h = `<p class="muted sm">Default owner in ${esc(unit)}: picked first when a walker chooses the category (they can change it).</p>` +
        names.map((c) => {
          const own = shared.find((s) => low(s.name) === low(c) && s.bu === unit) || shared.find((s) => low(s.name) === low(c));
          const basic = (G.categories || []).some((x) => low(x) === low(c)) || c === "Other";
          const p = own && own.owner && users.find((u) => u.id === own.owner);
          const btn = `<button type="button" class="pp-btn" data-cown="${esc(c)}">${p ? L.avatar(p) + `<span>${esc(p.name)}</span>` : '<span class="av none">?</span><span>No default</span>'}</button>`;
          return `<div class="ad-row${own && !own.active ? " off" : ""}"><div class="nm"${basic ? "" : ` data-sedit="${esc(own.row)}"`}><b>${esc(c)}</b>
            <small>${basic ? "Basic" : where(own.bu)}</small></div>${btn}${basic ? "" : sw(own.active, `data-son="${esc(own.row)}"`)}</div>`;
        }).join("");
    }
    $("usList").innerHTML = h;
  }

  // ---------------- Saving ----------------
  async function save(fn, d, okMsg) {
    if (!navigator.onLine) { toast("Internet is needed to save."); return null; }
    toast("Saving...");
    try {
      const a = await fn(d);
      if (!a.ok) { toast(a.reason === "signin" ? "Please sign in again." : (a.reason || "Could not save.")); return null; }
      if (a.users) users = a.users;
      if (a.rows) sets = a.rows;
      keep(); toast(okMsg || "Saved ✓"); paint(); L.refresh(); return a;
    } catch (e) { toast("Could not reach the sheet. Try again."); return null; }
  }
  const userData = (u, ch) => ({ id: u.id, email: u.email, name: u.name, bu: u.bu, area: u.area, roles: u.roles,
    cats: u.cats, active: u.active, photo: u.photo, ...ch });
  const setData = (s, ch) => ({ type: s.type, bu: s.bu, name: s.name, owner: s.owner, active: s.active, was: { bu: s.bu, name: s.name }, ...ch });

  $("usList").addEventListener("click", async (e) => {
    const t = e.target.closest("[data-uon],[data-son],[data-uedit],[data-sedit],[data-cown]"); if (!t) return;
    if (t.dataset.uon) {
      const u = users.find((x) => x.id === t.dataset.uon); if (!u) return;
      return save(L.saveUser, userData(u, { active: !u.active }), u.active ? `${u.name} switched off` : `${u.name} switched on`);
    }
    if (t.dataset.son) {
      const s = sets.find((x) => String(x.row) === t.dataset.son); if (!s) return;
      return save(L.saveSetting, setData(s, { active: !s.active }), s.active ? "Switched off" : "Switched on");
    }
    if (t.dataset.uedit) return openUser(users.find((x) => x.id === t.dataset.uedit));
    if (t.dataset.sedit) return openSet(sets.find((x) => String(x.row) === t.dataset.sedit));
    if (t.dataset.cown) return pickOwner(t.dataset.cown);
  });

  // Default owner of a category in the chosen unit: pick from the active people of that unit
  function pickOwner(cat) {
    const sel = $("adOwnSel"), people = users.filter((u) => u.active && u.bu === unit && u.roles.includes("Owner"));
    const row = sets.find((s) => s.type === "Category" && s.bu === unit && low(s.name) === low(cat));
    sel.innerHTML = '<option value="">No default</option>' +
      people.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    sel.value = (row && row.owner) || "";
    if (!people.length) { toast(`No active Owner in ${unit} yet. Tick “Owner” for someone in People.`); return; }
    sel.onchange = () => save(L.saveSetting, row ? setData(row, { owner: sel.value })
      : { type: "Category", bu: unit, name: cat, owner: sel.value, active: true }, "Default owner saved ✓");
    L.openList(sel, users);
  }

  $("usAdd").addEventListener("click", () => {
    if (seg === "people") return openUser(null);
    openSet(null);
  });

  // ---------------- Person dialog ----------------
  function openUser(u) {
    editing = u;
    $("uTitle").textContent = u ? "Edit person" : "Add person";
    $("u_email").value = u ? u.email : ""; $("u_name").value = u ? u.name : ""; $("u_newId").value = ""; $("u_reset").checked = false;
    $("u_idLine").textContent = u ? `User ID: ${u.id}` : "";
    $("u_newIdRow").classList.toggle("hidden", !!u);
    $("u_pinNote").classList.toggle("hidden", !!u);
    $("u_resetRow").classList.toggle("hidden", !u || u.id === (L.user() || {}).id);
    const list = fillBu(u ? u.bu : ""); buPrev = $("u_bu").value; $("u_newBu").classList.add("hidden");
    if (!u && list.length === 1) $("u_bu").value = list[0];
    const rs = u ? u.roles : ["Walker"];
    for (const b of document.querySelectorAll("#u_role [data-role]")) b.setAttribute("aria-pressed", rs.includes(b.dataset.role));
    $("u_area").value = u ? u.area : ""; $("u_photo").value = u ? (/^data:/.test(u.photo) ? OWN : u.photo) : "";
    $("u_active").checked = u ? u.active : true;
    $("uErr").textContent = "";
    if (!list.length) { $("u_newBu").classList.remove("hidden"); $("u_newBuName").value = ""; }
    $("uDialog").showModal();
  }
  function fillBu(sel) {   // unit list + "+ New unit" at the end
    const list = activeUnits(); if (sel && !list.includes(sel)) list.push(sel);
    $("u_bu").innerHTML = '<option value="">Pick a unit</option>' + list.map((x) => `<option>${esc(x)}</option>`).join("") +
      '<option value="__new">+ New unit</option>';
    $("u_bu").value = sel || "";
    return list;
  }
  let buPrev = "";
  $("u_bu").addEventListener("focus", () => { buPrev = $("u_bu").value; });
  // "+ New unit": a small box under the list (no pop-up, which some phone browsers close by themselves)
  $("u_bu").addEventListener("change", () => {
    if ($("u_bu").value !== "__new") { buPrev = $("u_bu").value; return; }
    $("u_bu").value = buPrev;
    $("u_newBu").classList.remove("hidden"); $("u_newBuName").value = ""; $("u_newBuName").focus();
  });
  async function addUnit() {
    const name = $("u_newBuName").value.trim().replace(/\s+/g, " ");
    if (!name) { $("uErr").textContent = "Type the unit name."; return; }
    const have = activeUnits().find((x) => x.toLowerCase() === name.toLowerCase());
    if (have) { fillBu(have); buPrev = have; $("u_newBu").classList.add("hidden"); $("uErr").textContent = ""; return; }
    if (!navigator.onLine) { $("uErr").textContent = "Internet is needed to add a unit."; return; }
    $("u_newBuAdd").disabled = true; $("uErr").textContent = "Adding...";
    try {
      const a = await L.saveSetting({ type: "Unit", name, active: true });
      if (!a.ok) $("uErr").textContent = a.reason === "signin" ? "Please sign in again." : "Could not add: " + (a.reason || "unknown");
      else {
        sets = a.rows || sets; keep(); paint();
        fillBu(name); buPrev = name; $("u_newBu").classList.add("hidden");
        $("uErr").textContent = ""; toast(`Unit “${name}” added ✓`);
      }
    } catch (e) { $("uErr").textContent = "Could not reach the sheet. Try again."; }
    $("u_newBuAdd").disabled = false;
  }
  $("u_newBuAdd").addEventListener("click", addUnit);
  $("u_newBuName").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addUnit(); } });
  $("u_role").addEventListener("click", (e) => {
    const b = e.target.closest("[data-role]"); if (b) b.setAttribute("aria-pressed", b.getAttribute("aria-pressed") !== "true");
  });
  $("uCancel").addEventListener("click", () => $("uDialog").close());
  $("uSave").addEventListener("click", async () => {
    const roles = [...document.querySelectorAll('#u_role [aria-pressed="true"]')].map((b) => b.dataset.role);
    const d = userData(editing || { cats: "" }, { id: editing ? editing.id : "", email: $("u_email").value.trim(), name: $("u_name").value.trim(),
      bu: $("u_bu").value, area: $("u_area").value.trim(), roles, active: $("u_active").checked, photo: $("u_photo").value.trim() === OWN && editing ? editing.photo : $("u_photo").value.trim() });
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) return ($("uErr").textContent = "Email looks wrong (or leave it empty).");
    const newId = editing ? "" : $("u_newId").value.replace(/\s+/g, ""), reset = !!editing && $("u_reset").checked;
    const idKey = (v) => { const k = String(v).trim().toUpperCase(); return /^\d+$/.test(k) ? k.replace(/^0+(?=\d)/, "") : k; };
    if (!editing && !newId) return ($("uErr").textContent = "Type their User ID (staff ID, Gmail or phone).");
    if (!editing && !/^[A-Za-z0-9@._+-]{2,60}$/.test(newId)) return ($("uErr").textContent = "User ID: letters, numbers, @ . _ + - only.");
    if (!editing && users.some((x) => idKey(x.id) === idKey(newId))) return ($("uErr").textContent = "This User ID is already on the list.");
    if (newId) d.newId = newId;
    if (reset) d.reset = true;
    if (!d.name) return ($("uErr").textContent = "Type the name.");
    if (!roles.length) return ($("uErr").textContent = "Tick at least one role.");
    if (!d.bu && !roles.includes("Admin")) return ($("uErr").textContent = "Pick the Business Unit.");
    $("uSave").disabled = true;
    const a = await save(L.saveUser, d, editing ? (reset ? "Saved ✓ PIN back to the starting PIN" : "Saved ✓") : `${d.name} added ✓`);
    $("uSave").disabled = false;
    if (!a) return;
    $("uDialog").close();
    if (!editing || reset) {
      window.NDR_UI.ask({ title: "Tell " + esc(d.name), ok: "Done",
        message: `User ID: <b>${esc(a.id || newId)}</b><br>First sign-in with the common starting PIN, then they choose their own PIN.` });
    }
  });

  // ---------------- Unit / Area / Category dialog ----------------
  function openSet(s) {
    const type = s ? s.type : { units: "Unit", areas: "Area", cats: "Category" }[seg];
    sEdit = s || { type, bu: type === "Unit" ? "" : unit, name: "", active: true, owner: "" };
    $("sTitle").textContent = (s ? "Edit " : "Add ") + type.toLowerCase();
    $("s_name").value = sEdit.name; $("s_active").checked = sEdit.active;
    $("s_buRow").classList.toggle("hidden", type === "Unit");
    const list = activeUnits();
    $("s_bu").innerHTML = '<option value="">All units</option>' + list.map((x) => `<option>${esc(x)}</option>`).join("");
    $("s_bu").value = sEdit.bu || "";
    $("sErr").textContent = ""; $("sDialog").showModal(); $("s_name").focus();
  }
  $("sCancel").addEventListener("click", () => $("sDialog").close());
  $("sSave").addEventListener("click", async () => {
    const name = $("s_name").value.trim();
    if (!name) return ($("sErr").textContent = "Type the name.");
    const d = sEdit.row ? setData(sEdit, { name, bu: $("s_bu").value, active: $("s_active").checked })
      : { type: sEdit.type, bu: sEdit.type === "Unit" ? "" : $("s_bu").value, name, owner: "", active: $("s_active").checked };
    $("sSave").disabled = true;
    const a = await save(L.saveSetting, d);
    $("sSave").disabled = false;
    if (a) $("sDialog").close();
  });

  window.__us = { load, get users() { return users; }, get sets() { return sets; }, openUser, openSet, pickOwner };
})();
