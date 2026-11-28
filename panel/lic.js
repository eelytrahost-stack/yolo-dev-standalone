"use strict";
// Weryfikacja licencji Yolo Panel: odpowiedź podpisana Ed25519, karencja offline 72 h.
const crypto = require("crypto"), https = require("https"), http = require("http");
const GRACE = 72 * 3600;
module.exports = function (cfg, save, log) {
  const S = { status: "unknown", reason: "", payload: null, checked: 0, grace: false };
  const now = () => Math.floor(Date.now() / 1000);
  const post = (url, body) => new Promise((resolve, reject) => {
    const u = new URL(url), m = u.protocol === "http:" ? http : https, d = JSON.stringify(body);
    const r = m.request(u, { method: "POST", timeout: 12000, headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(d) } }, res => { let s = ""; res.setEncoding("utf8"); res.on("data", x => { s += x; if (s.length > 1e5) r.destroy(); }); res.on("end", () => { try { resolve(JSON.parse(s)); } catch (e) { reject(new Error("zła odpowiedź serwera licencji")); } }); });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", reject); r.end(d);
  });
  const verifySig = (payload, sig) => { try { return crypto.verify(null, Buffer.from(JSON.stringify(payload)), cfg.pubkey, Buffer.from(sig, "base64")); } catch (_) { return false; } };
  const apply = (payload, grace) => { S.payload = payload; S.status = "ok"; S.grace = !!grace; S.reason = ""; };
  async function check() {
    const nonce = crypto.randomBytes(12).toString("hex");
    try {
      const j = await post(cfg.licUrl, { key: cfg.key, host: cfg.host, nonce });
      S.checked = now();
      if (j.ok === false) { S.status = "invalid"; S.reason = j.reason || "unknown"; S.payload = null; log("licencja odrzucona: " + S.reason); return S; }
      if (!j.payload || !j.sig || !verifySig(j.payload, j.sig) || j.payload.nonce !== nonce || j.payload.host !== cfg.host || Math.abs(now() - j.payload.ts) > 900) { S.status = "invalid"; S.reason = "bad_signature"; S.payload = null; log("licencja: zły podpis lub odpowiedź"); return S; }
      cfg.lastGood = { payload: j.payload, sig: j.sig }; save(); apply(j.payload, false);
    } catch (e) {
      S.checked = now(); const g = cfg.lastGood;
      if (g && verifySig(g.payload, g.sig) && g.payload.host === cfg.host && now() - g.payload.ts < GRACE && (!g.payload.exp || g.payload.exp > now())) { apply(g.payload, true); S.reason = "offline"; }
      else { S.status = "invalid"; S.reason = g ? "grace_over" : "offline"; S.payload = null; }
      log("licencja: brak kontaktu z serwerem (" + e.message + "), tryb: " + S.status + (S.grace ? " (karencja)" : ""));
    }
    return S;
  }
  return { S, check, allowed: () => S.status === "ok", info: () => ({ status: S.status, reason: S.reason, grace: S.grace, plan: S.payload && S.payload.plan, nodes: S.payload && S.payload.nodes, exp: S.payload && S.payload.exp, host: cfg.host, key: cfg.key.slice(0, 9) + "…" + cfg.key.slice(-4), checked: S.checked, verifiedAt: S.payload && S.payload.ts }) };
};
