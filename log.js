/* Usage record and Gemba findings record, sent to the Google Sheet (Project Tracker).
   - Only runs when config.js has a logUrl (the Google Sheet's web-app address). Empty = off.
   - Never blocks or breaks the page: rows wait in a small queue on the phone and are sent
     in the background; if the phone is offline they go the next time it is online.
   - Sends only what the report already shows (name typed on the page, area, counts, finding text).
     No photos, videos, phone numbers or emails. */
(function () {
  "use strict";
  const URL_ = (window.APP_CONFIG || {}).logUrl || "";
  const QKEY = "ndr-logq", MAX = 200;
  const read = () => { try { return JSON.parse(localStorage.getItem(QKEY) || "[]"); } catch (e) { return []; } };
  const write = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-MAX))); } catch (e) { /* storage blocked */ } };
  let sending = false;

  async function flush() {
    if (!URL_ || sending || !navigator.onLine) return;
    sending = true;
    try {
      let q = read();
      while (q.length) {
        const item = q[0];
        // text/plain + no-cors: a "simple" request, so the Google web app accepts it without a preflight
        await fetch(URL_, { method: "POST", mode: "no-cors", body: JSON.stringify(item) });
        q = read(); q.shift(); write(q); // sent: drop it (fetch only fails when there is no network)
      }
    } catch (e) { /* offline or blocked: keep the queue, try again later */ }
    sending = false;
  }
  function push(item) {
    if (!URL_) return;
    try { const q = read(); q.push(item); write(q); setTimeout(flush, 0); } catch (e) { /* never break the page */ }
  }
  function who(fallback) {
    let p = null; try { p = JSON.parse(localStorage.getItem("ndr-profile") || "null"); } catch (e) { /* none */ }
    if (p && p.name) return { user: p.name, role: p.designation || "" };
    return { user: String(fallback || "").replace(/\s*\(.*\)\s*$/, ""), role: "" };
  }

  window.NDR_LOG = {
    on: !!URL_,
    // One row per report sent or saved. Same columns any tool can use (see the Usage Log tab).
    usage({ module, nameOnPage, area, action, items, remarks }) {
      const w = who(nameOnPage);
      push({ type: "usage", rows: [{ at: new Date().toISOString(), tool: "Factory Report Page", module, mode: "Page",
        user: w.user, role: w.role, area: area || "", action, items: items || 0, remarks: remarks || "" }] });
    },
    // Gemba findings for the follow-up record (one row per finding; same ID updates the same row)
    findings(rows) { if (rows && rows.length) push({ type: "findings", rows }); },
    flush
  };
  window.addEventListener("online", flush);
  setTimeout(flush, 3000);
})();
