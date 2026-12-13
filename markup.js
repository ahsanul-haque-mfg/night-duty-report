/* Mark a photo with a finger before it is saved: pen, circle or arrow, a few colours, undo and clear.
   The marks are drawn into the photo itself, so the report, the Excel, the PDF and the small sheet copy all show them.
   NDR_MARK.edit(photo) -> Promise of the marked photo ({data, w, h}), or null when nothing was drawn or Skip was tapped. */
(function () {
  "use strict";
  const COLORS = ["#e11d2a", "#facc15", "#16a34a", "#2563eb", "#ffffff"];
  let d = null;

  function build() {
    const st = document.createElement("style");
    st.textContent = `#mkDialog{width:min(640px,98vw)} #mkDialog .mk-bar{display:flex;flex-wrap:wrap;gap:6px;padding:8px 10px;align-items:center}
      #mkDialog .mk-bar button{width:auto;min-width:40px;height:40px;padding:0 10px;border-radius:10px;border:1px solid var(--line,#ccd);background:#fff;font-size:16px}
      #mkDialog .mk-bar button[aria-pressed="true"]{outline:3px solid #111;outline-offset:-3px}
      #mkDialog .mk-c{width:32px;min-width:32px;height:32px;border-radius:50%;padding:0}
      #mkDialog .mk-wrap{display:flex;justify-content:center;background:#222;padding:6px}
      #mkDialog canvas{touch-action:none;max-width:100%;max-height:62vh;display:block}
      #mkDialog .mk-foot{display:flex;gap:8px;padding:10px} #mkDialog .mk-foot button{flex:1}`;
    document.head.appendChild(st);
    d = document.createElement("dialog"); d.id = "mkDialog";
    d.innerHTML = `<div class="d-head">Mark the problem <span class="muted sm">(draw with your finger)</span></div>
      <div class="mk-bar">
        <button type="button" data-tool="pen" aria-label="Pen">✏️</button>
        <button type="button" data-tool="circle" aria-label="Circle">◯</button>
        <button type="button" data-tool="arrow" aria-label="Arrow">➚</button>
        ${COLORS.map((c) => `<button type="button" class="mk-c" data-col="${c}" style="background:${c}" aria-label="Colour"></button>`).join("")}
        <button type="button" id="mkUndo">↶ Undo</button><button type="button" id="mkClear">Clear</button>
      </div>
      <div class="mk-wrap"><canvas id="mkCanvas"></canvas></div>
      <div class="mk-foot"><button type="button" class="btn-secondary" id="mkSkip">Skip</button><button type="button" id="mkDone">Done ✓</button></div>`;
    document.body.appendChild(d);
  }

  function edit(photo) {
    if (!photo || !photo.data) return Promise.resolve(null);
    if (!d) build();
    return new Promise((resolve) => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        const cv = d.querySelector("#mkCanvas"), W = img.naturalWidth, H = img.naturalHeight;
        cv.width = W; cv.height = H;
        const x = cv.getContext("2d");
        const lw = Math.max(4, Math.round(Math.max(W, H) / 110));
        let tool = "circle", col = COLORS[0], marks = [], cur = null;
        const press = () => {
          for (const b of d.querySelectorAll("[data-tool]")) b.setAttribute("aria-pressed", b.dataset.tool === tool);
          for (const b of d.querySelectorAll("[data-col]")) b.setAttribute("aria-pressed", b.dataset.col === col);
        };
        const shape = (m) => {
          x.strokeStyle = m.col; x.fillStyle = m.col; x.lineWidth = lw; x.lineCap = "round"; x.lineJoin = "round";
          const [a, b] = [m.pts[0], m.pts[m.pts.length - 1]];
          x.beginPath();
          if (m.tool === "pen") { m.pts.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y))); x.stroke(); }
          else if (m.tool === "circle") {
            x.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.max(2, Math.abs(b.x - a.x) / 2), Math.max(2, Math.abs(b.y - a.y) / 2), 0, 0, Math.PI * 2); x.stroke();
          } else {
            const ang = Math.atan2(b.y - a.y, b.x - a.x), h = lw * 4;
            x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke();
            x.beginPath(); x.moveTo(b.x, b.y);
            x.lineTo(b.x - h * Math.cos(ang - 0.5), b.y - h * Math.sin(ang - 0.5));
            x.lineTo(b.x - h * Math.cos(ang + 0.5), b.y - h * Math.sin(ang + 0.5)); x.closePath(); x.fill();
          }
        };
        const draw = () => { x.drawImage(img, 0, 0, W, H); marks.forEach(shape); if (cur) shape(cur); };
        const at = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
        cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); const p = at(e); cur = { tool, col, pts: [p, p] }; draw(); };
        cv.onpointermove = (e) => { if (!cur) return; const p = at(e); if (tool === "pen") cur.pts.push(p); else cur.pts[1] = p; draw(); };
        cv.onpointerup = cv.onpointercancel = () => { if (cur) { marks.push(cur); cur = null; draw(); } };
        d.querySelector(".mk-bar").onclick = (e) => {
          const b = e.target.closest("button"); if (!b) return;
          if (b.dataset.tool) tool = b.dataset.tool;
          if (b.dataset.col) col = b.dataset.col;
          if (b.id === "mkUndo") marks.pop();
          if (b.id === "mkClear") marks = [];
          press(); draw();
        };
        const end = (out) => { d.oncancel = null; d.close(); resolve(out); };
        d.querySelector("#mkSkip").onclick = () => end(null);
        d.oncancel = (e) => { e.preventDefault(); end(null); };
        d.querySelector("#mkDone").onclick = () => {
          if (!marks.length) return end(null);
          draw(); end({ ...photo, data: cv.toDataURL("image/jpeg", 0.8), w: W, h: H });
        };
        press(); draw(); d.showModal();
      };
      img.src = photo.data;
    });
  }
  window.NDR_MARK = { edit };
})();
