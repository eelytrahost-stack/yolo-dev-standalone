"use strict";
// Yolo Dev – strona produktu, sklep i serwer licencji (license.example.com/dev). Zero zależności, Node 22+.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const PORT = +process.env.PORT || 3930, BASE = "/dev", DIR = __dirname, PUB = path.join(DIR, "public");
const DATA = process.env.DATA_DIR || path.join(DIR, "data");
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const DBF = path.join(DATA, "dev.db");
const db = new DatabaseSync(DBF);
try { fs.chmodSync(DBF, 0o600); } catch (_) {}
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, pass TEXT, role TEXT DEFAULT 'customer', created INTEGER, last_login INTEGER DEFAULT 0, banned INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER, exp INTEGER);
CREATE TABLE IF NOT EXISTS plans(id TEXT PRIMARY KEY, name TEXT, price INTEGER, days INTEGER, nodes INTEGER, perks TEXT, sort INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS licenses(id INTEGER PRIMARY KEY AUTOINCREMENT, lkey TEXT UNIQUE, uid INTEGER DEFAULT 0, plan TEXT, status TEXT DEFAULT 'active', expires INTEGER DEFAULT 0, nodes INTEGER DEFAULT 1, bound TEXT DEFAULT '', binds TEXT DEFAULT '[]', created INTEGER, last_seen INTEGER DEFAULT 0, last_ip TEXT DEFAULT '', note TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER, plan TEXT, license_id INTEGER DEFAULT 0, amount INTEGER, ref TEXT, status TEXT DEFAULT 'pending', created INTEGER, done INTEGER DEFAULT 0, note TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, t INTEGER, who TEXT, what TEXT, extra TEXT);
CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);`);
const now = () => Math.floor(Date.now() / 1000);
const q = { get: (s, ...a) => db.prepare(s).get(...a), all: (s, ...a) => db.prepare(s).all(...a), run: (s, ...a) => db.prepare(s).run(...a) };
const kvGet = (k, d) => { const r = q.get("SELECT v FROM kv WHERE k=?", k); return r ? r.v : d; };
const kvSet = (k, v) => q.run("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v", k, String(v));
if (!kvGet("priv")) { const kp = crypto.generateKeyPairSync("ed25519"); kvSet("priv", kp.privateKey.export({ type: "pkcs8", format: "pem" })); kvSet("pub", kp.publicKey.export({ type: "spki", format: "pem" })); }
const PRIV = crypto.createPrivateKey(kvGet("priv")), PUBKEY = kvGet("pub");
if (!q.get("SELECT 1 x FROM plans LIMIT 1")) {
  const P = [["starter", "Starter", 2900, 30, 1, ["1 węzeł (Wings)", "Do 10 serwerów gier", "Aktualizacje przez 30 dni", "Wsparcie na Discordzie"], 1],
    ["pro", "Pro", 5900, 30, 5, ["Do 5 węzłów", "Bez limitu serwerów", "Aktualizacje przez 30 dni", "Priorytetowe wsparcie"], 2],
    ["lifetime", "Lifetime", 39900, 0, 20, ["Licencja bezterminowa", "Do 20 węzłów", "Aktualizacje 1 rok", "Wsparcie priorytetowe"], 3]];
  for (const p of P) q.run("INSERT INTO plans(id,name,price,days,nodes,perks,sort) VALUES(?,?,?,?,?,?,?)", p[0], p[1], p[2], p[3], p[4], JSON.stringify(p[5]), p[6]);
}
if (kvGet("orders_open") === undefined) kvSet("orders_open", "0");
if (kvGet("pay_info") === undefined) kvSet("pay_info", "Po złożeniu zamówienia podamy dane do płatności. Użyj numeru zamówienia w tytule przelewu.");

const audit = (who, what, extra) => q.run("INSERT INTO audit(t,who,what,extra) VALUES(?,?,?,?)", now(), who || "system", what, String(extra || "").slice(0, 300));
const hashPw = p => { const s = crypto.randomBytes(16); return s.toString("hex") + "$" + crypto.scryptSync(p, s, 64).toString("hex"); };
const checkPw = (p, st) => { try { const [s, h] = String(st).split("$"); return crypto.timingSafeEqual(crypto.scryptSync(p, Buffer.from(s, "hex"), 64), Buffer.from(h, "hex")); } catch (_) { return false; } };
const AL = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", rs = n => Array.from({ length: n }, () => AL[crypto.randomInt(AL.length)]).join("");
const newKey = () => { for (;;) { const k = "YDEV-" + [rs(4), rs(4), rs(4), rs(4)].join("-"); if (!q.get("SELECT 1 x FROM licenses WHERE lkey=?", k)) return k; } };
const str = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const num = (v, d) => { const x = Number(v); return Number.isFinite(x) ? x : (d || 0); };

if (process.argv[2] === "--mkadmin") {
  const em = str(process.argv[3], 120).toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { console.error("Użycie: node server.js --mkadmin email@domena.pl"); process.exit(1); }
  const pw = crypto.randomBytes(9).toString("base64url"), u = q.get("SELECT id FROM users WHERE email=?", em);
  if (u) q.run("UPDATE users SET pass=?, role='admin', banned=0 WHERE id=?", hashPw(pw), u.id); else q.run("INSERT INTO users(email,pass,role,created) VALUES(?,?,'admin',?)", em, hashPw(pw), now());
  audit("cli", "mkadmin", em); console.log("ADMIN: " + em + "\nHASLO: " + pw + "\n(zmień je po zalogowaniu; to hasło widzisz tylko teraz)"); process.exit(0);
}

const hits = new Map();
const limited = (k, n, ms) => { const t = Date.now(), a = (hits.get(k) || []).filter(x => t - x < ms); a.push(t); hits.set(k, a); return a.length > n; };
setInterval(() => { const t = Date.now(); for (const [k, a] of hits) if (!a.some(x => t - x < 3600000)) hits.delete(k); for (const s of q.all("SELECT token FROM sessions WHERE exp<?", now())) q.run("DELETE FROM sessions WHERE token=?", s.token); }, 600000).unref();
const ipOf = req => { const r = req.socket.remoteAddress || ""; return /^(::1|127\.|::ffff:127\.)/.test(r) ? str(req.headers["cf-connecting-ip"] || req.headers["x-real-ip"] || r, 60) : r; };
const SEC = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "same-origin", "X-Frame-Options": "DENY" };
const send = (res, code, o, hd) => { res.writeHead(code, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, SEC, hd || {})); res.end(JSON.stringify(o)); };
const err = (res, code, m) => send(res, code, { ok: false, error: m });
const readBody = req => new Promise(r => { let s = "", n = 0; req.on("data", c => { n += c.length; if (n > 65536) { req.destroy(); r({}); } else s += c; }); req.on("end", () => { try { r(JSON.parse(s || "{}")); } catch (_) { r({}); } }); req.on("error", () => r({})); });
const cookie = (req, n) => { const m = String(req.headers.cookie || "").match(new RegExp("(?:^|; )" + n + "=([^;]+)")); return m ? m[1] : ""; };
const authUser = req => { const t = cookie(req, "yd_s"); if (!/^[a-f0-9]{48}$/.test(t)) return null; const s = q.get("SELECT uid FROM sessions WHERE token=? AND exp>?", t, now()); if (!s) return null; const u = q.get("SELECT * FROM users WHERE id=?", s.uid); return u && !u.banned ? u : null; };

const plansList = all => q.all("SELECT * FROM plans" + (all ? "" : " WHERE active=1") + " ORDER BY sort").map(p => ({ id: p.id, name: p.name, price: p.price, days: p.days, nodes: p.nodes, perks: JSON.parse(p.perks || "[]"), active: !!p.active }));
const pubLic = l => ({ id: l.id, key: l.lkey, plan: l.plan, status: l.status, expires: l.expires, nodes: l.nodes, bound: l.bound, last_seen: l.last_seen, created: l.created, binds30: JSON.parse(l.binds || "[]").filter(t => now() - t < 2592000).length });
const normHost = h => { let s = str(h, 120).toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/[\/?#].*$/, ""); if ((s.match(/:/g) || []).length === 1) s = s.replace(/:\d+$/, ""); return /^[a-z0-9.\-:\[\]]{3,100}$/.test(s) ? s : ""; };
const X = require("./ext")({ db, q, now, send, err, str, num, audit, limited, kvGet, kvSet, rs, hashPw, authUser, crypto }); /* STAGE2 */
const extend = (l, plan) => { if (!plan.days) return 0; const base = l.expires > now() ? l.expires : now(); return base + plan.days * 86400; };

async function api(req, res, p, qs) {
  const M = req.method, ip = ipOf(req);
  if (M === "POST" && p !== "/api/verify" && req.headers["x-requested-with"] !== "yd") return err(res, 403, "brak naglowka");
  const b = M === "POST" ? await readBody(req) : {};
  if (await X.handle(req, res, p, M, b, qs, ip)) return;
  if (p === "/api/meta") return send(res, 200, { ok: true, plans: plansList(false), ordersOpen: kvGet("orders_open") === "1", pubkey: PUBKEY });
  if (p === "/api/verify" && M === "POST") {
    if (limited("v" + ip, 60, 60000) || limited("vg", 3000, 60000)) return err(res, 429, "limit zapytan");
    const k = str(b.key, 40).toUpperCase(), host = normHost(b.host), l = /^YDEV-[A-Z0-9-]{19}$/.test(k) ? q.get("SELECT * FROM licenses WHERE lkey=?", k) : null;
    if (!l) { return send(res, 200, { ok: false, reason: "not_found" }); }
    if (l.status !== "active") return send(res, 200, { ok: false, reason: l.status });
    if (l.expires && l.expires < now()) return send(res, 200, { ok: false, reason: "expired" });
    if (!host) return send(res, 200, { ok: false, reason: "bad_host" });
    if (!l.bound) { const bs = JSON.parse(l.binds || "[]"); bs.push(now()); q.run("UPDATE licenses SET bound=?, binds=? WHERE id=?", host, JSON.stringify(bs.slice(-20)), l.id); l.bound = host; }
    if (l.bound !== host) return send(res, 200, { ok: false, reason: "host_mismatch" });
    q.run("UPDATE licenses SET last_seen=?, last_ip=? WHERE id=?", now(), ip, l.id);
    const payload = { ok: true, plan: l.plan, nodes: l.nodes, exp: l.expires, host, ts: now(), nonce: str(b.nonce, 64) };
    return send(res, 200, { payload, sig: crypto.sign(null, Buffer.from(JSON.stringify(payload)), PRIV).toString("base64") });
  }
  if (p === "/api/register" && M === "POST") {
    if (limited("r" + ip, 5, 3600000)) return err(res, 429, "Za duzo rejestracji, sprobuj pozniej");
    const em = str(b.email, 120).toLowerCase(), pw = String(b.password || "").slice(0, 200);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) return err(res, 400, "Podaj poprawny e-mail"); if (pw.length < 8) return err(res, 400, "Haslo: minimum 8 znakow");
    if (q.get("SELECT 1 x FROM users WHERE email=?", em)) return err(res, 400, "Konto z tym e-mailem juz istnieje");
    const r = q.run("INSERT INTO users(email,pass,created) VALUES(?,?,?)", em, hashPw(pw), now()); const uid = Number(r.lastInsertRowid);
    q.run("UPDATE licenses SET uid=? WHERE uid=0 AND lower(note)=?", uid, "email:" + em);
    return login(req, res, uid);
  }
  if (p === "/api/login" && M === "POST") {
    if (limited("l" + ip, 10, 600000)) return err(res, 429, "Za duzo prob, sprobuj za 10 minut");
    const em = str(b.email, 120).toLowerCase(); if (limited("le" + em, 10, 600000)) return err(res, 429, "Za duzo prob, sprobuj za 10 minut");
    const u = q.get("SELECT * FROM users WHERE email=?", em);
    if (!u || u.banned || !checkPw(String(b.password || "").slice(0, 200), u.pass)) return err(res, 401, "Zly e-mail lub haslo");
    return login(req, res, u.id);
  }
  const me = authUser(req);
  if (p === "/api/logout" && M === "POST") { q.run("DELETE FROM sessions WHERE token=?", cookie(req, "yd_s")); return send(res, 200, { ok: true }, { "Set-Cookie": "yd_s=; Path=" + BASE + "; Max-Age=0" }); }
  if (p === "/api/me") return send(res, 200, { ok: true, me: me ? { email: me.email, role: me.role } : null });
  if (!me) return err(res, 401, "Zaloguj sie");
  const adm = me.role === "admin";
  if (p === "/api/licenses") return send(res, 200, { ok: true, list: q.all("SELECT * FROM licenses WHERE uid=? ORDER BY id DESC", me.id).map(pubLic) });
  if (p === "/api/licenses/claim" && M === "POST") {
    if (limited("c" + me.id, 10, 3600000)) return err(res, 429, "Za duzo prob");
    const l = q.get("SELECT * FROM licenses WHERE lkey=? AND uid=0", str(b.key, 40).toUpperCase()); if (!l) return err(res, 404, "Nie znaleziono wolnego klucza");
    q.run("UPDATE licenses SET uid=? WHERE id=?", me.id, l.id); return send(res, 200, { ok: true });
  }
  if (p === "/api/licenses/bind" && M === "POST") {
    const l = q.get("SELECT * FROM licenses WHERE id=? AND uid=?", num(b.id), me.id); if (!l) return err(res, 404, "brak licencji");
    const host = normHost(b.host); if (!host) return err(res, 400, "Podaj domene lub adres IP (bez http://)");
    const bs = JSON.parse(l.binds || "[]").filter(t => now() - t < 2592000); if (bs.length >= 3 && host !== l.bound) return err(res, 429, "Limit: 3 zmiany hosta na 30 dni. Napisz do supportu.");
    if (host !== l.bound) bs.push(now()); q.run("UPDATE licenses SET bound=?, binds=? WHERE id=?", host, JSON.stringify(bs), l.id); return send(res, 200, { ok: true });
  }
  if (p === "/api/orders") {
    if (M === "POST") {
      if (kvGet("orders_open") !== "1") return err(res, 403, "Zamowienia sa chwilowo zamkniete");
      if (limited("o" + me.id, 10, 3600000)) return err(res, 429, "Za duzo zamowien");
      const pl = q.get("SELECT * FROM plans WHERE id=? AND active=1", str(b.plan, 30)); if (!pl) return err(res, 400, "Nieznany plan");
      let lid = 0; if (b.license_id) { const l = q.get("SELECT * FROM licenses WHERE id=? AND uid=?", num(b.license_id), me.id); if (!l) return err(res, 404, "brak licencji"); lid = l.id; }
      const ref = "YD-" + rs(6); q.run("INSERT INTO orders(uid,plan,license_id,amount,ref,created) VALUES(?,?,?,?,?,?)", me.id, pl.id, lid, pl.price, ref, now());
      return send(res, 200, { ok: true, ref, amount: pl.price, payInfo: kvGet("pay_info", "") });
    }
    return send(res, 200, { ok: true, payInfo: kvGet("pay_info", ""), list: q.all("SELECT id,plan,license_id,amount,ref,status,created FROM orders WHERE uid=? ORDER BY id DESC LIMIT 50", me.id) });
  }
  if (!p.startsWith("/api/admin/")) return err(res, 404, "brak");
  if (!adm) return err(res, 403, "Brak uprawnien");
  const a = p.slice(11), who = me.email;
  if (a === "overview") return send(res, 200, { ok: true, users: q.get("SELECT COUNT(*) n FROM users").n, licenses: q.get("SELECT COUNT(*) n FROM licenses").n, active: q.get("SELECT COUNT(*) n FROM licenses WHERE status='active' AND (expires=0 OR expires>?)", now()).n, online: q.get("SELECT COUNT(*) n FROM licenses WHERE last_seen>?", now() - 86400).n, pending: q.get("SELECT COUNT(*) n FROM orders WHERE status='pending'").n, revenue: q.get("SELECT COALESCE(SUM(amount),0) n FROM orders WHERE status='paid'").n });
  if (a === "licenses") {
    if (M === "POST") {
      if (b.action === "create") {
        const pl = q.get("SELECT * FROM plans WHERE id=?", str(b.plan, 30)); if (!pl) return err(res, 400, "plan");
        const em = str(b.email, 120).toLowerCase(), u = em ? q.get("SELECT id FROM users WHERE email=?", em) : null, days = b.days !== undefined && b.days !== "" ? Math.max(0, Math.round(num(b.days))) : pl.days;
        const key = newKey(); q.run("INSERT INTO licenses(lkey,uid,plan,expires,nodes,created,note) VALUES(?,?,?,?,?,?,?)", key, u ? u.id : 0, pl.id, days ? now() + days * 86400 : 0, Math.max(1, Math.round(num(b.nodes, pl.nodes))), now(), u || !em ? "" : "email:" + em);
        audit(who, "licencja utworzona", key + " " + em); return send(res, 200, { ok: true, key });
      }
      const l = q.get("SELECT * FROM licenses WHERE id=?", num(b.id)); if (!l) return err(res, 404, "brak");
      if (b.action === "status" && ["active", "suspended", "revoked"].includes(b.status)) q.run("UPDATE licenses SET status=? WHERE id=?", b.status, l.id);
      else if (b.action === "extend") q.run("UPDATE licenses SET expires=? WHERE id=?", Math.max(l.expires, now()) + Math.round(num(b.days)) * 86400, l.id);
      else if (b.action === "lifetime") q.run("UPDATE licenses SET expires=0 WHERE id=?", l.id);
      else if (b.action === "nodes") q.run("UPDATE licenses SET nodes=? WHERE id=?", Math.max(1, Math.round(num(b.nodes, 1))), l.id);
      else if (b.action === "unbind") q.run("UPDATE licenses SET bound='' WHERE id=?", l.id);
      else if (b.action === "note") q.run("UPDATE licenses SET note=? WHERE id=?", str(b.note, 200), l.id);
      else return err(res, 400, "akcja");
      audit(who, "licencja " + b.action, l.lkey); return send(res, 200, { ok: true });
    }
    return send(res, 200, { ok: true, list: q.all("SELECT l.*, u.email FROM licenses l LEFT JOIN users u ON u.id=l.uid ORDER BY l.id DESC LIMIT 500").map(l => Object.assign(pubLic(l), { email: l.email || "", note: l.note, last_ip: l.last_ip })) });
  }
  if (a === "orders") {
    if (M === "POST") {
      const o = q.get("SELECT * FROM orders WHERE id=? AND status='pending'", num(b.id)); if (!o) return err(res, 400, "brak");
      if (b.decision === "approve") {
        const pl = q.get("SELECT * FROM plans WHERE id=?", o.plan); let key = "";
        if (o.license_id) { const l = q.get("SELECT * FROM licenses WHERE id=?", o.license_id); if (!l) return err(res, 404, "licencja usunieta"); q.run("UPDATE licenses SET expires=?, plan=?, nodes=?, status='active' WHERE id=?", extend(l, pl), pl.id, pl.nodes, l.id); key = l.lkey; }
        else { key = newKey(); q.run("INSERT INTO licenses(lkey,uid,plan,expires,nodes,created) VALUES(?,?,?,?,?,?)", key, o.uid, pl.id, pl.days ? now() + pl.days * 86400 : 0, pl.nodes, now()); }
        q.run("UPDATE orders SET status='paid', done=?, note=? WHERE id=?", now(), str(b.note, 200), o.id); audit(who, "zamowienie oplacone", o.ref + " " + key); return send(res, 200, { ok: true, key });
      }
      q.run("UPDATE orders SET status='rejected', done=?, note=? WHERE id=?", now(), str(b.note, 200), o.id); audit(who, "zamowienie odrzucone", o.ref); return send(res, 200, { ok: true });
    }
    return send(res, 200, { ok: true, list: q.all("SELECT o.*, u.email FROM orders o LEFT JOIN users u ON u.id=o.uid ORDER BY (o.status='pending') DESC, o.id DESC LIMIT 300") });
  }
  if (a === "users") {
    if (M === "POST") { const u = q.get("SELECT * FROM users WHERE id=?", num(b.id)); if (!u || u.id === me.id) return err(res, 400, "brak"); q.run("UPDATE users SET banned=? WHERE id=?", b.banned ? 1 : 0, u.id); if (b.banned) q.run("DELETE FROM sessions WHERE uid=?", u.id); audit(who, b.banned ? "ban" : "unban", u.email); return send(res, 200, { ok: true }); }
    return send(res, 200, { ok: true, list: q.all("SELECT id,email,role,created,last_login,banned FROM users ORDER BY id DESC LIMIT 500") });
  }
  if (a === "settings") {
    if (M === "POST") {
      if (b.ordersOpen != null) kvSet("orders_open", b.ordersOpen ? "1" : "0"); if (b.payInfo != null) kvSet("pay_info", str(b.payInfo, 1000));
      if (Array.isArray(b.plans)) for (const x of b.plans) { const pl = q.get("SELECT id FROM plans WHERE id=?", str(x.id, 30)); if (pl) q.run("UPDATE plans SET name=?, price=?, days=?, nodes=?, perks=?, active=? WHERE id=?", str(x.name, 40) || pl.id, Math.max(0, Math.round(num(x.price))), Math.max(0, Math.round(num(x.days))), Math.max(1, Math.round(num(x.nodes, 1))), JSON.stringify((Array.isArray(x.perks) ? x.perks : []).slice(0, 8).map(s => str(s, 80)).filter(Boolean)), x.active ? 1 : 0, pl.id); }
      audit(who, "zmiana ustawien"); return send(res, 200, { ok: true });
    }
    return send(res, 200, { ok: true, ordersOpen: kvGet("orders_open") === "1", payInfo: kvGet("pay_info", ""), plans: plansList(true), pubkey: PUBKEY });
  }
  if (a === "audit") return send(res, 200, { ok: true, list: q.all("SELECT * FROM audit ORDER BY id DESC LIMIT 200") });
  return err(res, 404, "brak");
}
function login(req, res, uid) {
  const t = crypto.randomBytes(24).toString("hex"); q.run("INSERT INTO sessions(token,uid,exp) VALUES(?,?,?)", t, uid, now() + 14 * 86400); q.run("UPDATE users SET last_login=? WHERE id=?", now(), uid);
  return send(res, 200, { ok: true }, { "Set-Cookie": "yd_s=" + t + "; Path=" + BASE + "; HttpOnly; SameSite=Lax; Max-Age=1209600" + (req.headers["x-forwarded-proto"] === "https" ? "; Secure" : "") });
}
const MIME = { ".sh": "text/plain; charset=utf-8", ".tgz": "application/gzip", ".sha256": "text/plain; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
const CSP = "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";
http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x"), p = u.pathname;
    if (p !== BASE && !p.startsWith(BASE + "/")) { res.writeHead(404); return res.end("404"); }
    const sub = p.slice(BASE.length) || "/";
    if (sub.startsWith("/api/")) return await api(req, res, sub, Object.fromEntries(u.searchParams));
    const name = sub === "/" ? "index.html" : path.basename(sub), f = path.join(PUB, name);
    if (!MIME[path.extname(name)] || !fs.existsSync(f)) { res.writeHead(404, SEC); return res.end("404"); }
    res.writeHead(200, Object.assign({ "Content-Type": MIME[path.extname(name)], "Cache-Control": name === "index.html" ? "no-cache" : "public, max-age=300", "Content-Security-Policy": CSP }, SEC)); fs.createReadStream(f).pipe(res);
  } catch (e) { console.error("[dev]", e && e.stack || e); if (!res.headersSent) err(res, 500, "blad serwera"); else res.end(); }
}).listen(PORT, "127.0.0.1", () => console.log("[dev] nasluchuje 127.0.0.1:" + PORT + BASE));
