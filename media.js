/* Shared helpers for both reports (Control Duty and Gemba Walk):
   1. Video clips on a finding: record with the phone camera or pick from the gallery.
      Excel cannot play video, so the report shows the clip's first frame marked "V1", "V2"...
      and the clips are sent as separate files together with the report.
   2. PDF copy of the report. Android Chrome does not allow a web page to send an Excel file
      into WhatsApp (only pictures, videos, PDF and text). On those phones the WhatsApp button
      sends a PDF of the same report instead; iPhone and others still get the Excel.
   3. Sending: report + video clips go out together through the phone's share menu. */
(function () {
  "use strict";
  const CFG = window.APP_CONFIG || {};
  const LIM = Object.assign({ maxMB: 25, maxSec: 60, shareMaxMB: 45, maxClips: 9 }, CFG.video || {});
  const MB = 1024 * 1024;

  // ---------------- Video on a finding ----------------
  function placeholder() {
    const c = document.createElement("canvas"); c.width = 640; c.height = 360;
    const x = c.getContext("2d"); x.fillStyle = "#344054"; x.fillRect(0, 0, 640, 360);
    x.fillStyle = "#fff"; x.font = "bold 44px sans-serif"; x.textAlign = "center"; x.fillText("VIDEO", 320, 196);
    return { data: c.toDataURL("image/jpeg", 0.7), w: 640, h: 360 };
  }
  // Read the clip's length and first frame. Some phones cannot preview a clip in the browser;
  // then a plain "VIDEO" picture is used and the clip is still sent.
  function probe(file) {
    return new Promise((res) => {
      const v = document.createElement("video"), url = URL.createObjectURL(file);
      let done = false;
      const fin = (r) => { if (done) return; done = true; clearTimeout(t); URL.revokeObjectURL(url); res(r); };
      const t = setTimeout(() => fin({ dur: v.duration || 0, pic: null }), 8000);
      v.muted = true; v.playsInline = true; v.preload = "auto";
      v.onloadedmetadata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); } catch (e) { fin({ dur: v.duration || 0, pic: null }); } };
      v.onseeked = () => {
        try {
          const s = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
          const w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
          if (!w || !h) return fin({ dur: v.duration || 0, pic: null });
          const c = document.createElement("canvas"); c.width = w; c.height = h;
          c.getContext("2d").drawImage(v, 0, 0, w, h);
          fin({ dur: v.duration || 0, pic: { data: c.toDataURL("image/jpeg", 0.7), w, h } });
        } catch (e) { fin({ dur: v.duration || 0, pic: null }); }
      };
      v.onerror = () => fin({ dur: 0, pic: null });
      v.src = url;
    });
  }
  async function readVideo(file) {
    if (file.size > LIM.maxMB * MB)
      throw new Error(`video is ${(file.size / MB).toFixed(0)} MB. Keep each clip under ${LIM.maxMB} MB (record 10-20 seconds).`);
    const { dur, pic } = await probe(file);
    if (dur && isFinite(dur) && dur > LIM.maxSec + 1)
      throw new Error(`video is ${Math.round(dur)} seconds. Keep each clip under ${LIM.maxSec} seconds.`);
    const m = /\.([a-z0-9]{2,4})$/i.exec(file.name || "");
    const ext = (m ? m[1] : (file.type.split("/")[1] || "mp4")).toLowerCase().replace("quicktime", "mov");
    const p = pic || placeholder();
    return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), blob: file,
      type: file.type || "video/mp4", ext, size: file.size, dur: dur && isFinite(dur) ? Math.round(dur) : 0,
      thumb: p.data, w: p.w, h: p.h };
  }
  // Thumbnails for the screen (photos and videos together)
  function thumbsHtml(photos, videos, rmPhoto, rmVideo) {
    const x = (attr, i) => (attr ? `<button type="button" class="x" ${attr}="${i}">×</button>` : "");
    return (photos || []).map((p, i) => `<div class="t"><img src="${p.data}" alt="">${x(rmPhoto, i)}</div>`).join("") +
      (videos || []).map((v, i) => `<div class="t vid"><img src="${v.thumb}" alt=""><span class="play">▶</span>${x(rmVideo, i)}</div>`).join("");
  }

  // Number every clip in report order: V1, V2, ...
  function labelVideos(findings) {
    const map = new Map(); let n = 0;
    for (const f of findings) for (const v of f.videos || []) map.set(v.id, "V" + ++n);
    return map;
  }
  function loadImg(src) {
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = src; });
  }
  // First frame with a play mark and the clip's label, for the Excel and the PDF
  async function markedThumb(v, label) {
    const img = await loadImg(v.thumb);
    const c = document.createElement("canvas"); c.width = v.w; c.height = v.h;
    const x = c.getContext("2d"); x.drawImage(img, 0, 0, v.w, v.h);
    const r = Math.min(v.w, v.h) * 0.16;
    x.fillStyle = "rgba(0,0,0,.55)"; x.beginPath(); x.arc(v.w / 2, v.h / 2, r, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#fff"; x.beginPath();
    x.moveTo(v.w / 2 - r * 0.35, v.h / 2 - r * 0.5); x.lineTo(v.w / 2 + r * 0.55, v.h / 2); x.lineTo(v.w / 2 - r * 0.35, v.h / 2 + r * 0.5); x.fill();
    const fs = Math.max(18, Math.round(v.h * 0.11)), tw = fs * (label.length * 0.62 + 3.4);
    x.fillStyle = "#c62828"; x.fillRect(0, 0, tw, fs * 1.5);
    x.fillStyle = "#fff"; x.font = `bold ${fs}px sans-serif`; x.textBaseline = "middle"; x.fillText("VIDEO " + label, fs * 0.4, fs * 0.78);
    return { data: c.toDataURL("image/jpeg", 0.8), w: v.w, h: v.h };
  }
  async function markedThumbs(findings, labels) {
    const out = new Map();
    for (const f of findings) for (const v of f.videos || []) {
      try { out.set(v.id, await markedThumb(v, labels.get(v.id))); } catch (e) { out.set(v.id, { data: v.thumb, w: v.w, h: v.h }); }
    }
    return out;
  }
  function videoFiles(findings, labels, base) {
    const files = [];
    for (const f of findings) for (const v of f.videos || [])
      files.push(new File([v.blob], `${labels.get(v.id)}_${base}.${v.ext}`, { type: v.type }));
    return files;
  }

  // ---------------- PDF (drawn page by page, so Bangla text shows correctly) ----------------
  // doc = { title, company, info: [[label, value], ...], groups: [{ name, items: [{ sl, meta, metaColor, text, pics: [{data,w,h}] }] }], foot }
  async function buildPdf(doc, fileName) {
    const W = 1240, H = 1754, M = 60, CW = W - 2 * M, FONT = "sans-serif";
    const pages = []; let c, x, y;
    const newPage = () => {
      if (c) pages.push(c);
      c = document.createElement("canvas"); c.width = W; c.height = H; x = c.getContext("2d");
      x.fillStyle = "#fff"; x.fillRect(0, 0, W, H); y = M;
    };
    const wrap = (text, font, width) => {
      x.font = font; const lines = [];
      for (const para of String(text).split("\n")) {
        let line = "";
        for (const word of para.split(/\s+/)) {
          const t = line ? line + " " + word : word;
          if (x.measureText(t).width <= width) { line = t; continue; }
          if (line) lines.push(line);
          line = word;
          while (x.measureText(line).width > width && line.length > 1) { // very long word
            let k = line.length; while (k > 1 && x.measureText(line.slice(0, k)).width > width) k--;
            lines.push(line.slice(0, k)); line = line.slice(k);
          }
        }
        lines.push(line);
      }
      return lines;
    };
    const room = (h) => { if (y + h > H - M - 40) newPage(); };
    const text = (lines, font, color, lh, left = M) => {
      x.font = font; x.fillStyle = color; x.textBaseline = "top";
      for (const l of lines) { room(lh); x.fillText(l, left, y); y += lh; }
    };
    newPage();
    if (doc.company) { text([doc.company], `bold 30px ${FONT}`, "#101828", 42); }
    x.fillStyle = "#1F4E79"; x.fillRect(M, y, CW, 64);
    x.fillStyle = "#fff"; x.font = `bold 36px ${FONT}`; x.textBaseline = "middle"; x.textAlign = "center";
    x.fillText(doc.title, W / 2, y + 33); x.textAlign = "left"; y += 84;
    for (const [k, v] of doc.info) {
      const lines = wrap(v, `26px ${FONT}`, CW - 260);
      room(lines.length * 36 + 6);
      x.font = `bold 26px ${FONT}`; x.fillStyle = "#475467"; x.textBaseline = "top"; x.fillText(k, M, y);
      x.font = `26px ${FONT}`; x.fillStyle = "#101828";
      lines.forEach((l, i) => x.fillText(l, M + 260, y + i * 36));
      y += lines.length * 36 + 6;
    }
    y += 14;
    const cols = 3, gap = 16, cell = (CW - 40 - gap * (cols - 1)) / cols, cellH = cell * 0.75;
    const imgs = new Map();
    for (const g of doc.groups) for (const it of g.items) for (const p of it.pics) if (!imgs.has(p.data)) {
      try { imgs.set(p.data, await loadImg(p.data)); } catch (e) { /* skip broken picture */ }
    }
    for (const g of doc.groups) {
      room(56 + 120);
      x.fillStyle = "#DCE6F2"; x.fillRect(M, y, CW, 48);
      x.fillStyle = "#1F4E79"; x.font = `bold 28px ${FONT}`; x.textBaseline = "middle"; x.fillText(g.name, M + 16, y + 25);
      y += 62;
      for (const it of g.items) {
        const tl = wrap(it.text, `28px ${FONT}`, CW - 40);
        room(40 + Math.min(tl.length, 3) * 38);
        x.font = `bold 26px ${FONT}`; x.fillStyle = "#101828"; x.textBaseline = "top"; x.fillText(it.sl + ".", M, y);
        x.font = `bold 24px ${FONT}`; x.fillStyle = it.metaColor || "#475467"; x.fillText(it.meta || "", M + 40, y + 2);
        y += 36;
        text(tl, `28px ${FONT}`, "#101828", 38, M + 40);
        y += 8;
        for (let i = 0; i < it.pics.length; i += cols) {
          room(cellH + gap);
          it.pics.slice(i, i + cols).forEach((p, k) => {
            const img = imgs.get(p.data), cx = M + 40 + k * (cell + gap);
            x.fillStyle = "#F2F4F7"; x.fillRect(cx, y, cell, cellH);
            if (!img) return;
            const s = Math.min(cell / p.w, cellH / p.h), w = p.w * s, h = p.h * s;
            x.drawImage(img, cx + (cell - w) / 2, y + (cellH - h) / 2, w, h);
          });
          y += cellH + gap;
        }
        x.strokeStyle = "#D0D5DD"; x.lineWidth = 2; x.beginPath(); x.moveTo(M, y + 4); x.lineTo(W - M, y + 4); x.stroke();
        y += 22;
      }
    }
    pages.push(c);
    const jpgs = [];
    for (let i = 0; i < pages.length; i++) {
      const p = pages[i], px = p.getContext("2d");
      px.font = `20px ${FONT}`; px.fillStyle = "#667085"; px.textBaseline = "bottom";
      px.fillText(`${doc.foot || ""}   ·   Page ${i + 1} of ${pages.length}`, M, H - M + 20);
      const blob = await new Promise((r) => p.toBlob(r, "image/jpeg", 0.82));
      jpgs.push({ bytes: new Uint8Array(await blob.arrayBuffer()), w: W, h: H });
    }
    return new File([jpegPdf(jpgs)], fileName, { type: "application/pdf" });
  }
  // Minimal PDF writer: one JPEG picture per A4 page
  function jpegPdf(pages) {
    const enc = new TextEncoder(), parts = [], offs = []; let len = 0;
    const put = (s) => { const b = typeof s === "string" ? enc.encode(s) : s; parts.push(b); len += b.length; };
    const obj = (body) => { offs.push(len); put(`${offs.length} 0 obj\n${body}\nendobj\n`); };
    const PW = 595.28, PH = 841.89;
    put("%PDF-1.4\n");
    obj("<< /Type /Catalog /Pages 2 0 R >>");
    obj(`<< /Type /Pages /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] /Count ${pages.length} >>`);
    pages.forEach((p, i) => {
      const n = 3 + i * 3, draw = `q ${PW} 0 0 ${PH} 0 0 cm /Im0 Do Q`;
      obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 ${n + 2} 0 R >> >> /Contents ${n + 1} 0 R >>`);
      obj(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
      offs.push(len);
      put(`${n + 2} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`);
      put(p.bytes); put("\nendstream\nendobj\n");
    });
    const xref = len;
    put(`xref\n0 ${offs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join(""));
    put(`trailer\n<< /Size ${offs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  // ---------------- Sending ----------------
  const can = (files) => { try { return !!(navigator.canShare && navigator.canShare({ files })); } catch (e) { return false; } };
  // Called before the final tap: works out what the phone allows and builds the PDF only if needed.
  async function prepare(xlsx, vids, makePdf) {
    const pack = { xlsx, vids, pdf: null };
    if (!can([xlsx])) {
      try { const pdf = await makePdf(); if (can([pdf])) pack.pdf = pdf; } catch (e) { /* fall back to download */ }
    }
    return pack;
  }
  function download(file) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  // Must be called straight from the user's tap, so the share menu is allowed to open.
  // Returns "shared", "cancelled" or "downloaded".
  async function send(pack, via, subject, body, toast) {
    const report = can([pack.xlsx]) ? pack.xlsx : pack.pdf;
    if (report) {
      const size = pack.vids.reduce((s, f) => s + f.size, 0);
      let files = [report], left = pack.vids;
      if (pack.vids.length && pack.vids.length <= LIM.maxClips && size <= LIM.shareMaxMB * MB && can([report, ...pack.vids])) {
        files = [report, ...pack.vids]; left = [];
      }
      const what = report === pack.pdf ? "PDF report" : "Excel report";
      toast(`${via === "mail" ? "Select Gmail / Outlook / Mail" : "Select WhatsApp"} (${what}${files.length > 1 ? ` + ${files.length - 1} video` : ""})`, 3500);
      try {
        // WhatsApp sometimes drops the file when text is added, so text goes only with email.
        await navigator.share(via === "mail" ? { files, title: subject, text: body } : { files });
        if (left.length) {
          left.forEach(download);
          toast(`Videos were too big to send together. ${left.length} video file(s) downloaded: send them separately.`, 7000);
        }
        return "shared";
      } catch (e) { if (e.name === "AbortError") return "cancelled"; }
    }
    download(pack.xlsx); pack.vids.forEach(download);
    if (via === "mail") {
      location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      toast("File downloaded. Attach it to the email.", 5000);
    } else toast(`File downloaded${pack.vids.length ? " (with videos)" : ""}. Attach it in WhatsApp.`, 5000);
    return "downloaded";
  }

  // Small copy of a photo for the sheet (owner sees it on My Findings). Shrinks until it is under ~30 KB of text.
  async function smallPhoto(src) {
    try {
      const img = await loadImg(src), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
      if (!iw || !ih) return "";
      let side = 360, q = 0.6, out = "";
      for (let i = 0; i < 6; i++) {
        const s = Math.min(1, side / Math.max(iw, ih)), w = Math.round(iw * s), h = Math.round(ih * s);
        const c = document.createElement("canvas"); c.width = w; c.height = h;
        const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); x.drawImage(img, 0, 0, w, h);
        out = c.toDataURL("image/jpeg", q);
        if (out.length < 30000) return out;
        side = Math.round(side * 0.8); q = Math.max(0.4, q - 0.05);
      }
      return "";
    } catch (e) { return ""; }
  }
  window.NDR_MEDIA = { LIM, smallPhoto, readVideo, thumbsHtml, labelVideos, markedThumbs, videoFiles, buildPdf, jpegPdf, prepare, send, download };
})();
