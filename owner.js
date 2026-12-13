/* My Findings - the owner's side of the Gemba follow-up. Needs a signed-in person with Role Owner or Admin.
   - Owner: sees the open findings sent to them, writes what was done, adds an after photo/video,
     taps Closed and shares a "Closed" card to the WhatsApp group. "Not mine" sends it to someone else.
   - Admin: sees all open findings (filter by owner or Unassigned) and can assign them.
   The sheet keeps text plus one small copy (about 20 KB) of the first before photo, so the owner can see
   the problem. The after photo/video stays on the phone and goes only into the WhatsApp share. Needs internet to load the list. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const { toast, ask, busy, compress, esc } = window.NDR_UI, MEDIA = window.NDR_MEDIA, L = window.NDR_LOG;
  if (!L || !L.on) return; // no sheet address: this screen does not exist

  let rows = [], cur = null, after = { photos: [], videos: [] }, filter = "";
  const me = () => L.user();
  const isAdmin = () => L.has("Admin");
  const day = (iso) => iso ? new Date(iso) : null;
  const dmy = (d) => d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "";
  const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
  const late = (r) => r.due && day(r.due) < today0();
  const daysOpen = (r) => r.at ? Math.max(0, Math.floor((Date.now() - day(r.at)) / 864e5)) : 0;

  // ---------------- Tab shows only for Owner / Admin ----------------
  function showTab() {
    const ok = L.has("Owner") || L.has("Admin");
    $("tabMine").classList.toggle("hidden", !ok);
  }
  window.addEventListener("ndr-user", showTab);
  window.addEventListener("ndr-view", (e) => { if (e.detail === "mine") load(); });
  showTab();

  // ---------------- Load and draw the list ----------------
  let loading = false, lastLoad = 0;
  async function load() {
    if (loading || Date.now() - lastLoad < 1500) return;
    lastLoad = Date.now();
    const u = me();
    if (!u) { $("ofList").innerHTML = ""; $("ofKpi").innerHTML = ""; $("ofMsg").textContent = "Sign in first."; return; }
    // Fast open: show the last list kept on this phone at once, then fetch the fresh one.
    const view = isAdmin() ? "all" : "mine", ck = "ndr-ofcache";
    let had = false;
    try { const c = JSON.parse(localStorage.getItem(ck) || "null"); if (c && c.id === u.id && c.view === view) { rows = c.rows; had = true; paint(); } } catch (e) { /* bad copy */ }
    if (!had) { $("ofList").innerHTML = ""; $("ofKpi").innerHTML = ""; }
    if (!navigator.onLine) { $("ofMsg").textContent = had ? "Offline: showing the last copy." : "Internet is needed to see your findings."; return; }
    $("ofMsg").textContent = had ? "Updating..." : "Loading..."; loading = true;
    try {
      const a = await L.list(view);
      if (!a.ok) { $("ofMsg").textContent = "Could not load (" + (a.reason || "error") + ")."; return; }
      rows = a.rows || [];
      try { localStorage.setItem(ck, JSON.stringify({ id: u.id, view, rows })); } catch (e) { /* phone storage full: skip the copy */ }
      $("ofMsg").textContent = "";
      paint();
    } catch (e) { $("ofMsg").textContent = had ? "Could not update. Showing the last copy." : "Could not reach the sheet. Check the internet and tap Refresh."; }
    finally { loading = false; }
  }
  function shown() {
    if (!isAdmin() || !filter) return rows;
    return filter === "-" ? rows.filter((r) => !r.ownerId) : rows.filter((r) => r.ownerId === filter);
  }
  function paint() {
    const admin = isAdmin(), list = shown();
    const k = [["Open", rows.length], ["In progress", rows.filter((r) => r.status === "In progress").length],
      ["Overdue", rows.filter(late).length, "bad"],
      admin ? ["Unassigned", rows.filter((r) => !r.ownerId).length, "bad"] : ["Over 7 days", rows.filter((r) => daysOpen(r) > 7).length]];
    $("ofKpi").innerHTML = k.map(([t, n, c]) => `<div class="${n && c ? c : ""}"><b>${n}</b>${t}</div>`).join("");
    if (admin) {
      const owners = [...new Map(rows.filter((r) => r.ownerId).map((r) => [r.ownerId, r.owner])).entries()];
      const opts = [["", "All open"], ["-", "Unassigned"], ...owners.map(([id, n]) => [id, `${n} (${rows.filter((r) => r.ownerId === id).length})`])];
      $("ofFilter").innerHTML = opts.map(([v, t]) => `<option value="${esc(v)}"${v === filter ? " selected" : ""}>${esc(t)}</option>`).join("");
      $("ofFilter").classList.remove("hidden");
    }
    if (!list.length) { $("ofList").innerHTML = `<section class="card"><p class="muted">Nothing open here. ✓</p></section>`; return; }
    $("ofList").innerHTML = list.map((r) => {
      const cls = !r.ownerId ? "un" : late(r) ? "late" : "";
      return `<section class="card of-card ${cls}" data-of="${esc(r.id)}">
        ${r.thumb ? `<img class="of-pic" src="${esc(r.thumb)}" alt="">` : ""}
        <div class="id">${esc(r.id)} · ${esc(r.area)} · ${esc(r.cat)}</div>
        <p>${esc(r.text)}</p>
        <div class="muted sm">${esc(r.walker)} · ${dmy(day(r.at))} · ${daysOpen(r)} day(s) open${r.media ? " · " + esc(r.media) : ""}</div>
        ${admin ? `<div class="sm">Owner: ${r.ownerId && L.person(r.ownerId) ? `<span class="own-tag">${L.avatar(L.person(r.ownerId), "sm")}<b>${esc(r.owner)}</b></span>` : `<b>${esc(r.ownerId ? r.owner : "Unassigned")}</b>`}</div>` : ""}
        ${r.action ? `<div class="sm">Done so far: ${esc(r.action)}</div>` : ""}
        <div style="margin-top:6px"><span class="tag">${esc(r.status)}</span>
          ${r.due ? `<span class="tag ${late(r) ? "late" : ""}">Due ${dmy(day(r.due))}</span>` : ""}</div>
      </section>`;
    }).join("");
  }
  $("ofReload").addEventListener("click", () => { lastLoad = 0; load(); });
  $("ofFilter").addEventListener("change", () => { filter = $("ofFilter").value; paint(); });
  $("ofList").addEventListener("click", (e) => { const c = e.target.closest("[data-of]"); if (c) open(c.dataset.of); });

  // ---------------- One finding: action, after photo, save / close / send ----------------
  function open(id) {
    cur = rows.find((r) => r.id === id); if (!cur) return;
    after = { photos: [], videos: [] };
    $("oTitle").textContent = cur.id;
    $("oInfo").innerHTML = `<b>${esc(cur.area)} · ${esc(cur.cat)}</b><br>${esc(cur.text)}<br>
      <span class="muted">By ${esc(cur.walker)}, ${dmy(day(cur.at))}.${cur.hasPhoto ? "" : " No photo with this finding."} All photos are in the walk report.</span>
      <div id="oBefore">${cur.thumb ? `<img class="of-big" src="${esc(cur.thumb)}" alt="Before">` : ""}</div>`;
    if (cur.hasPhoto && !cur.thumb) beforePhoto(cur);
    $("o_action").value = cur.action || "";
    const u = me(), people = (u.people || []).filter((p) => p.id !== cur.ownerId && (p.roles || []).includes("Owner"));
    $("o_to").innerHTML = '<option value="">Pick a person</option>' + people.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    L.picker($("o_to")); L.syncPicker($("o_to"));
    $("oFwdT").textContent = isAdmin() ? "Assign / send to someone" : "Not mine: send to someone else";
    $("oFwd").open = isAdmin() && !cur.ownerId;
    $("oErr").textContent = ""; thumbs(); $("oDialog").showModal();
  }
  async function beforePhoto(r) {   // Admin list comes without photos: fetch this one when opened
    try {
      const a = await L.list("photo", r.id);
      if (a.ok && a.thumb && /^data:image\/jpeg;base64,/.test(a.thumb)) {
        r.thumb = a.thumb;
        if (cur === r && $("oBefore")) $("oBefore").innerHTML = `<img class="of-big" src="${esc(r.thumb)}" alt="Before">`;
      }
    } catch (e) { /* offline: text only */ }
  }
  function thumbs() { $("oThumbs").innerHTML = MEDIA.thumbsHtml(after.photos, after.videos, "data-orm", "data-ovrm"); }
  $("oThumbs").addEventListener("click", (e) => {
    const v = e.target.closest("[data-ovrm]"); if (v) { after.videos.splice(+v.dataset.ovrm, 1); return thumbs(); }
    const b = e.target.closest("[data-orm]"); if (b) { after.photos.splice(+b.dataset.orm, 1); thumbs(); }
  });
  $("oCam").addEventListener("click", () => $("oCamIn").click());
  $("oVid").addEventListener("click", () => $("oVidIn").click());
  $("oCamIn").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    busy(true, "Processing photo...");
    try { after.photos.push(await compress(f)); } catch (err) { $("oErr").textContent = "Could not read the photo."; }
    busy(false); thumbs();
  });
  $("oVidIn").addEventListener("change", async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    busy(true, "Adding video...");
    try { after.videos.push(await MEDIA.readVideo(f)); } catch (err) { $("oErr").textContent = "Video not added: " + err.message; }
    busy(false); thumbs();
  });
  const afterText = () => [after.photos.length ? `${after.photos.length} photo(s)` : "", after.videos.length ? `${after.videos.length} video(s)` : ""]
    .filter(Boolean).join(", ");
  $("oCancel").addEventListener("click", () => $("oDialog").close());
  $("oSave").addEventListener("click", () => {
    const action = $("o_action").value.trim();
    if (!action) return ($("oErr").textContent = "Write what was done so far.");
    L.feedback([{ id: cur.id, action, status: "In progress", after: afterText() }]);
    cur.action = action; cur.status = "In progress";
    $("oDialog").close(); paint(); toast("Saved: In progress");
  });
  $("oSend").addEventListener("click", () => {
    const to = $("o_to").value, o = $("o_to").selectedOptions[0];
    if (!to) return ($("oErr").textContent = "Pick the person to send it to.");
    L.feedback([{ id: cur.id, to, action: $("o_action").value.trim() }]);
    if (isAdmin()) { cur.ownerId = to; cur.owner = o.textContent; } else rows = rows.filter((r) => r !== cur);
    $("oDialog").close(); paint(); toast("Sent to " + o.textContent);
  });
  $("oClose").addEventListener("click", async () => {
    const action = $("o_action").value.trim();
    if (!action) return ($("oErr").textContent = "Write what was done before closing.");
    const done = cur, media = { photos: after.photos, videos: after.videos };
    L.feedback([{ id: done.id, action, status: "Closed", after: afterText() }]);
    rows = rows.filter((r) => r !== done);
    $("oDialog").close(); paint(); toast("Closed ✓");
    if (await ask({ title: "Share in the WhatsApp group?", ok: "Share",
      message: "A small “Closed” card with the after photo goes to the group, so everyone knows it is done." })) {
      await shareCard(done, action, media);
    }
  });

  // ---------------- "Closed" card (picture) for the WhatsApp group ----------------
  function wrap(x, text, maxW) {
    const out = [];
    for (const para of String(text || "").split("\n")) {
      let line = "";
      for (const w of para.split(" ")) {
        const t = line ? line + " " + w : w;
        if (x.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t;
      }
      out.push(line);
    }
    return out;
  }
  function loadImg(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
  }
  async function cardBlob(r, action, media) {
    const W = 1080, P = 56, c = document.createElement("canvas"), x = c.getContext("2d");
    const u = me() || {}, ph = media.photos[0] || (media.videos[0] && { data: media.videos[0].thumb, w: media.videos[0].w, h: media.videos[0].h });
    const pics = [];
    if (r.thumb) { try { pics.push(["BEFORE", await loadImg(r.thumb)]); } catch (e) { /* skip */ } }
    if (ph) { try { pics.push(["AFTER", await loadImg(ph.data)]); } catch (e) { /* skip */ } }
    const cellW = pics.length === 2 ? (W - 2 * P - 24) / 2 : W - 2 * P;
    const picH = pics.length ? Math.round(Math.min(760, Math.max(...pics.map(([, i]) => cellW * (i.naturalHeight || i.height) / (i.naturalWidth || i.width || 1))))) : 0;
    x.font = "34px sans-serif";
    const fLines = wrap(x, r.text, W - 2 * P), aLines = wrap(x, action, W - 2 * P);
    c.width = W; c.height = 150 + 70 + fLines.length * 46 + 70 + aLines.length * 46 + (picH ? picH + 90 : 0) + 120;
    x.fillStyle = "#fff"; x.fillRect(0, 0, W, c.height);
    x.fillStyle = "#1e7e34"; x.fillRect(0, 0, W, 130);
    x.fillStyle = "#fff"; x.font = "bold 52px sans-serif"; x.textBaseline = "middle"; x.fillText("✓ CLOSED", P, 66);
    x.font = "30px sans-serif"; x.textAlign = "right"; x.fillText(r.id, W - P, 66); x.textAlign = "left";
    let y = 190; x.textBaseline = "alphabetic";
    x.fillStyle = "#667085"; x.font = "bold 28px sans-serif"; x.fillText(`${r.area} · ${r.cat}`.toUpperCase(), P, y); y += 52;
    x.fillStyle = "#1d2430"; x.font = "34px sans-serif"; for (const l of fLines) { x.fillText(l, P, y); y += 46; }
    y += 24; x.fillStyle = "#1e7e34"; x.font = "bold 28px sans-serif"; x.fillText("DONE", P, y); y += 46;
    x.fillStyle = "#1d2430"; x.font = "34px sans-serif"; for (const l of aLines) { x.fillText(l, P, y); y += 46; }
    if (pics.length) {
      y += 30;
      pics.forEach(([label, img], i) => {
        const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, s = Math.min(cellW / iw, picH / ih);
        const dw = iw * s, dh = ih * s, cx = P + i * (cellW + 24);
        x.fillStyle = label === "BEFORE" ? "#C0392B" : "#1e7e34"; x.font = "bold 26px sans-serif"; x.fillText(label, cx, y);
        x.drawImage(img, cx, y + 14, dw, dh);
      });
      y += picH + 50;
    }
    x.fillStyle = "#667085"; x.font = "26px sans-serif";
    x.fillText(`Closed by ${u.name || u.id} · ${new Date().toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`, P, c.height - 50);
    return new Promise((res) => c.toBlob(res, "image/jpeg", 0.85));
  }
  async function shareCard(r, action, media) {
    busy(true, "Making the card...");
    let files = [];
    try {
      const blob = await cardBlob(r, action, media);
      files = [new File([blob], `Closed_${r.id}.jpg`, { type: "image/jpeg" }),
        ...media.videos.map((v, i) => new File([v.blob], `Closed_${r.id}_after${i + 1}.${v.ext}`, { type: v.type }))];
    } catch (e) { busy(false); toast("Could not make the card."); return; }
    busy(false);
    const text = `✓ Closed ${r.id}: ${r.text}\nDone: ${action}`;
    try {
      if (navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files, text }); return; }
    } catch (e) { if (e.name === "AbortError") return; }
    for (const f of files) {
      const a = document.createElement("a"); a.href = URL.createObjectURL(f); a.download = f.name;
      document.body.appendChild(a); a.click(); a.remove();
    }
    toast("Card downloaded. Send it in the WhatsApp group.", 5000);
  }
  window.__of = { get rows() { return rows; }, load, cardBlob };
})();
