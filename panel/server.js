"use strict";
// Yolo Panel v0.1 – panel zarządzania maszynami Proxmox VE z licencją online. Zero zależności, Node 18+.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const { Pve, fingerprint, okNode, okType, okVmid, ACTIONS } = require("./pve");
const VERSION = "0.1.0", DIR = __dirname, PUB = path.join(DIR, "public"), DATA = process.env.DATA_DIR || path.join(DIR, "data");
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const CF = path.join(DATA, "config.json"), MKF = path.join(DATA, "master.key"), AUD = path.join(DATA, "audit.log");
const now = () => Math.floor(Date.now() / 1000), log = m => console.log("[panel] " + m);
const hashPw = p => { const s = crypto.randomBytes(16).toString("hex"); return "s:" + s + ":" + crypto.scryptSync(p, s, 32).toString("hex"); };
const checkPw = (p, h) => { const [, s, x] = String(h || "").split(":"); if (!s || !x) return false; const a = crypto.scryptSync(String(p), s, 32), b = Buffer.from(x, "hex"); return a.length === b.length && crypto.timingSafeEqual(a, b); };
const writeJson = (f, o) => { const t = f + ".tmp"; fs.writeFileSync(t, JSON.stringify(o, null, 1), { mode: 0o600 }); fs.renameSync(t, f); };
const MK = (() => { try { return Buffer.from(fs.readFileSync(MKF, "utf8").trim(), "hex"); } catch (_) { const k = crypto.randomBytes(32); fs.writeFileSync(MKF, k.toString("hex"), { mode: 0o600 }); return k; } })();
const enc = t => { const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", MK, iv), e = Buffer.concat([c.update(String(t), "utf8"), c.final()]); return [iv, c.getAuthTag(), e].map(x => x.toString("base64")).join("."); };
const dec = t => { const [iv, tag, e] = String(t || "").split(".").map(x => Buffer.from(x, "base64")); const d = crypto.createDecipheriv("aes-256-gcm", MK, iv); d.setAuthTag(tag); return Buffer.concat([d.update(e), d.final()]).toString("utf8"); };
let cfg = null; try { cfg = JSON.parse(fs.readFileSync(CF, "utf8")); } catch (_) {}
const save = () => writeJson(CF, cfg);
// ---- CLI ----
const arg = process.argv[2];
if (arg === "--setup") {
  const e = process.env, need = ["YP_KEY", "YP_HOST", "YP_PUBKEY_B64", "YP_ADMIN_PASS", "YP_LIC_URL"].filter(k => !e[k]);
  if (need.length) { console.error("brak: " + need.join(", ")); process.exit(2); }
  cfg = Object.assign(cfg || {}, { key: e.YP_KEY, host: e.YP_HOST, licUrl: e.YP_LIC_URL, pubkey: Buffer.from(e.YP_PUBKEY_B64, "base64").toString("utf8"), port: +e.YP_PORT || 3940, bind: e.YP_BIND || "127.0.0.1", admin: hashPw(e.YP_ADMIN_PASS) });
  save(); console.log("SETUP_OK"); process.exit(0);
}
if (arg === "--passwd") { if (!cfg) { console.error("brak konfiguracji"); process.exit(2); } const p = crypto.randomBytes(9).toString("base64url"); cfg.admin = hashPw(p); save(); console.log("Nowe hasło administratora: " + p); process.exit(0); }
if (!cfg) { console.error("Panel nie jest skonfigurowany. Uruchom instalator."); process.exit(1); }
const Lic = require("./lic")(cfg, save, log);
const pveCfg = () => cfg.pve && cfg.pve.host ? { host: cfg.pve.host, port: cfg.pve.port || 8006, tokenId: cfg.pve.tokenId, secret: dec(cfg.pve.secret), fingerprint: cfg.pve.fingerprint || "" } : null;
const pve = () => { const c = pveCfg(); if (!c) throw Object.assign(new Error("Najpierw połącz Proxmoxa (zakładka Proxmox)"), { status: 409 }); return new Pve(c); };
// ---- pomocnicze ----
const SEC = { "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; script-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'" };
const send = (res, code, o, h) => { res.writeHead(code, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, SEC, h || {})); res.end(JSON.stringify(o)); };
const err = (res, code, m) => send(res, code, { ok: false, error: m });
const str = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 200);
const sessions = new Map(), rl = new Map();
const limited = (k, max, win) => { const t = Date.now(), a = (rl.get(k) || []).filter(x => t - x < win); a.push(t); rl.set(k, a); return a.length > max; };
setInterval(() => { const t = Date.now(); for (const [k, v] of sessions) if (v.exp < t) sessions.delete(k); for (const [k, v] of rl) if (!v.length || t - v[v.length - 1] > 3600e3) rl.delete(k); }, 600e3).unref();
const ipOf = req => String(req.headers["cf-connecting-ip"] || req.socket.remoteAddress || "").replace(/^::ffff:/, "");
const cookie = (req, n) => (String(req.headers.cookie || "").match(new RegExp("(?:^|; )" + n + "=([^;]+)")) || [])[1];
const audit = (who, what, extra) => { try { fs.appendFileSync(AUD, JSON.stringify({ t: now(), who, what, extra: str(extra, 200) }) + "\n", { mode: 0o600 }); } catch (_) {} };
const readBody = req => new Promise((ok, no) => { let s = ""; req.on("data", d => { s += d; if (s.length > 20000) { no(new Error("za duże")); req.destroy(); } }); req.on("end", () => { try { ok(s ? JSON.parse(s) : {}); } catch (_) { ok({}); } }); });
const MIME = { ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml" };
const allowedNodes = async p => { const res = await p.resources(), names = [...new Set(res.filter(r => r.type === "node").map(r => r.node))].sort(), n = Lic.S.payload ? Lic.S.payload.nodes : 1; return { res, names, allowed: new Set(names.slice(0, n)), limited: names.length > n }; };
const wrap = fn => async (req, res, ctx) => { try { await fn(req, res, ctx); } catch (e) { err(res, e.pve ? 502 : e.status || 500, e.message || "błąd"); } };
const needLic = res => { if (Lic.allowed()) return true; err(res, 403, "Licencja nieaktywna: panel działa w trybie tylko do odczytu"); return false; };
// ---- API ----
const R = {};
R["POST /api/login"] = async (req, res, c) => {
  if (limited("l" + c.ip, 10, 600e3)) return err(res, 429, "Za dużo prób, spróbuj za kilka minut");
  if (!checkPw(c.b.password, cfg.admin)) { audit("-", "nieudane logowanie", c.ip); return err(res, 401, "Nieprawidłowe hasło"); }
  const t = crypto.randomBytes(24).toString("hex"); sessions.set(t, { exp: Date.now() + 12 * 3600e3 }); audit("admin", "logowanie", c.ip);
  send(res, 200, { ok: true }, { "Set-Cookie": "yp_s=" + t + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=43200" + (c.secure ? "; Secure" : "") });
};
R["POST /api/logout"] = async (req, res) => { sessions.delete(cookie(req, "yp_s")); send(res, 200, { ok: true }, { "Set-Cookie": "yp_s=; Path=/; HttpOnly; Max-Age=0" }); };
R["GET /api/ping"] = async (req, res) => send(res, 200, { ok: true, version: VERSION });
R["GET /api/me"] = async (req, res, c) => send(res, 200, { ok: true, version: VERSION, licence: Lic.info(), pve: !!pveCfg() });
R["POST /api/password"] = async (req, res, c) => {
  if (!checkPw(c.b.old, cfg.admin)) return err(res, 400, "Obecne hasło jest nieprawidłowe");
  const n = String(c.b.new || ""); if (n.length < 10) return err(res, 400, "Nowe hasło: min. 10 znaków");
  cfg.admin = hashPw(n); save(); sessions.clear(); audit("admin", "zmiana hasła", ""); send(res, 200, { ok: true });
};
R["GET /api/licence"] = async (req, res) => send(res, 200, { ok: true, licence: Lic.info() });
R["POST /api/licence/recheck"] = async (req, res) => { await Lic.check(); send(res, 200, { ok: true, licence: Lic.info() }); };
R["GET /api/audit"] = async (req, res) => { let l = []; try { l = fs.readFileSync(AUD, "utf8").trim().split("\n").slice(-150).map(x => JSON.parse(x)).reverse(); } catch (_) {} send(res, 200, { ok: true, list: l }); };
R["GET /api/pve/config"] = async (req, res) => { const p = cfg.pve || {}; send(res, 200, { ok: true, host: p.host || "", port: p.port || 8006, tokenId: p.tokenId || "", fingerprint: p.fingerprint || "", hasSecret: !!p.secret }); };
R["POST /api/pve/fingerprint"] = async (req, res, c) => { const host = str(c.b.host, 120); if (!/^[A-Za-z0-9.\-:]{1,120}$/.test(host)) return err(res, 400, "Zły adres hosta"); send(res, 200, Object.assign({ ok: true }, await fingerprint(host, +c.b.port || 8006))); };
R["POST /api/pve/config"] = async (req, res, c) => {
  if (!needLic(res)) return; const b = c.b, host = str(b.host, 120), port = +b.port || 8006, tokenId = str(b.tokenId, 80), fp = str(b.fingerprint, 120).toUpperCase();
  if (!/^[A-Za-z0-9.\-:]{1,120}$/.test(host) || port < 1 || port > 65535) return err(res, 400, "Zły adres lub port");
  if (!/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+![A-Za-z0-9._-]+$/.test(tokenId)) return err(res, 400, "Token ID ma format user@realm!nazwa (np. yolopanel@pve!panel)");
  if (fp && !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(fp)) return err(res, 400, "Zły format odcisku SHA-256");
  const secret = str(b.secret, 100) || (cfg.pve && cfg.pve.secret ? dec(cfg.pve.secret) : ""); if (!secret) return err(res, 400, "Podaj sekret tokena");
  const test = new Pve({ host, port, tokenId, secret, fingerprint: fp }), v = await test.version();
  cfg.pve = { host, port, tokenId, secret: enc(secret), fingerprint: fp }; save(); audit("admin", "połączono Proxmoxa", host + ":" + port); send(res, 200, { ok: true, version: v.version });
};
R["POST /api/pve/disconnect"] = async (req, res) => { delete cfg.pve; save(); audit("admin", "odłączono Proxmoxa", ""); send(res, 200, { ok: true }); };
R["GET /api/pve/overview"] = async (req, res) => {
  const p = pve(), { res: rs, allowed, limited: lim } = await allowedNodes(p);
  send(res, 200, { ok: true, limited: lim, maxNodes: Lic.S.payload ? Lic.S.payload.nodes : 1,
    nodes: rs.filter(r => r.type === "node" && allowed.has(r.node)).map(r => ({ node: r.node, status: r.status, cpu: r.cpu, maxcpu: r.maxcpu, mem: r.mem, maxmem: r.maxmem, disk: r.disk, maxdisk: r.maxdisk, uptime: r.uptime })),
    guests: rs.filter(r => (r.type === "lxc" || r.type === "qemu") && allowed.has(r.node)).map(r => ({ vmid: r.vmid, name: r.name || "", type: r.type, node: r.node, status: r.status, cpu: r.cpu, maxcpu: r.maxcpu, mem: r.mem, maxmem: r.maxmem, disk: r.disk, maxdisk: r.maxdisk, uptime: r.uptime, template: !!r.template })).sort((a, b) => a.vmid - b.vmid) });
};
const guestArgs = (b, allowed) => { if (!okNode(b.node) || !okType(b.type) || !okVmid(b.vmid)) throw Object.assign(new Error("Nieprawidłowe parametry"), { status: 400 }); if (!allowed.has(b.node)) throw Object.assign(new Error("Ten węzeł przekracza limit licencji"), { status: 403 }); return [b.node, b.type, +b.vmid]; };
R["POST /api/pve/action"] = async (req, res, c) => {
  if (!needLic(res)) return; const p = pve(), { allowed } = await allowedNodes(p), [n, t, id] = guestArgs(c.b, allowed);
  if (!ACTIONS.includes(c.b.action)) return err(res, 400, "Nieznana akcja");
  const upid = await p.power(n, t, id, c.b.action); audit("admin", "akcja " + c.b.action, t + "/" + id + "@" + n); send(res, 200, { ok: true, upid, node: n });
};
R["POST /api/pve/delete"] = async (req, res, c) => {
  if (!needLic(res)) return; const p = pve(), { res: rs, allowed } = await allowedNodes(p), [n, t, id] = guestArgs(c.b, allowed), g = rs.find(r => r.vmid === id && r.node === n);
  if (!g) return err(res, 404, "Nie znaleziono maszyny"); if (g.status !== "stopped") return err(res, 409, "Najpierw zatrzymaj maszynę");
  if (str(c.b.confirm, 80) !== (g.name || String(id))) return err(res, 400, "Potwierdzenie nie pasuje do nazwy maszyny");
  const upid = await p.remove(n, t, id); audit("admin", "usunięto", t + "/" + id + " " + g.name + "@" + n); send(res, 200, { ok: true, upid, node: n });
};
R["GET /api/pve/options"] = async (req, res, c) => { const p = pve(), { allowed } = await allowedNodes(p), n = c.q.node; if (!okNode(n) || !allowed.has(n)) return err(res, 400, "Zły węzeł"); send(res, 200, Object.assign({ ok: true }, await p.options(n))); };
R["POST /api/pve/create"] = async (req, res, c) => {
  if (!needLic(res)) return; const p = pve(), { allowed } = await allowedNodes(p), b = c.b;
  if (!okNode(b.node) || !allowed.has(b.node)) return err(res, 400, "Zły węzeł");
  const host = str(b.hostname, 63).toLowerCase(), mem = Math.round(+b.memory), cores = Math.round(+b.cores), disk = Math.round(+b.disk), pw = String(b.password || ""), br = str(b.bridge, 30), st = str(b.storage, 60), tpl = str(b.template, 200), ip = str(b.ip, 50) || "dhcp", gw = str(b.gw, 45);
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(host)) return err(res, 400, "Nazwa hosta: a-z, 0-9, myślniki");
  if (!(mem >= 128 && mem <= 262144) || !(cores >= 1 && cores <= 128) || !(disk >= 1 && disk <= 4096)) return err(res, 400, "Zasoby poza zakresem (RAM 128 MB–256 GB, CPU 1–128, dysk 1–4096 GB)");
  if (pw.length < 8 || pw.length > 100) return err(res, 400, "Hasło roota: 8–100 znaków");
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(br) || !/^[A-Za-z0-9._-]{1,60}$/.test(st) || !/^[A-Za-z0-9._-]+:vztmpl\/[A-Za-z0-9._+-]+$/.test(tpl)) return err(res, 400, "Zły szablon, storage lub bridge");
  if (ip !== "dhcp" && !/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(ip)) return err(res, 400, "IP: dhcp albo adres z maską, np. 10.0.0.50/24");
  if (gw && !/^\d{1,3}(\.\d{1,3}){3}$/.test(gw)) return err(res, 400, "Zła brama");
  const vmid = b.vmid ? +b.vmid : +(await p.nextid()); if (!okVmid(vmid)) return err(res, 400, "Zły VMID");
  const upid = await p.createLxc(b.node, { vmid, hostname: host, ostemplate: tpl, storage: st, rootfs: st + ":" + disk, memory: mem, swap: Math.min(mem, 1024), cores, password: pw, unprivileged: 1, features: b.nesting ? "nesting=1" : undefined, start: b.start ? 1 : 0, onboot: b.onboot ? 1 : 0, net0: "name=eth0,bridge=" + br + ",ip=" + ip + (gw && ip !== "dhcp" ? ",gw=" + gw : "") });
  audit("admin", "utworzono LXC", vmid + " " + host + "@" + b.node); send(res, 200, { ok: true, upid, vmid, node: b.node });
};
R["GET /api/pve/task"] = async (req, res, c) => { if (!okNode(c.q.node) || !/^UPID:[A-Za-z0-9:._@!-]{10,200}$/.test(c.q.upid || "")) return err(res, 400, "Zły parametr"); const t = await pve().task(c.q.node, c.q.upid); send(res, 200, { ok: true, status: t.status, exitstatus: t.exitstatus || "" }); };
const PUBLIC_API = new Set(["POST /api/login", "GET /api/ping"]);
http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, "http://x"), p = u.pathname, M = req.method;
    if (p.startsWith("/api/")) {
      const key = M + " " + p, h = R[key]; if (!h) return err(res, 404, "brak");
      if (M === "POST" && req.headers["x-requested-with"] !== "yp") return err(res, 403, "brak nagłówka");
      if (!PUBLIC_API.has(key)) { const s = sessions.get(cookie(req, "yp_s")); if (!s || s.exp < Date.now()) return err(res, 401, "Zaloguj się"); }
      const b = M === "POST" ? await readBody(req) : {};
      return await wrap(h)(req, res, { b, q: Object.fromEntries(u.searchParams), ip: ipOf(req), secure: req.headers["x-forwarded-proto"] === "https" });
    }
    const name = p === "/" ? "index.html" : path.basename(p), f = path.join(PUB, name);
    if (!MIME[path.extname(name)] || !fs.existsSync(f)) { res.writeHead(404, SEC); return res.end("404"); }
    res.writeHead(200, Object.assign({ "Content-Type": MIME[path.extname(name)], "Cache-Control": name === "index.html" ? "no-cache" : "public, max-age=300" }, SEC)); fs.createReadStream(f).pipe(res);
  } catch (e) { console.error("[panel]", e && e.stack || e); if (!res.headersSent) err(res, 500, "błąd serwera"); else res.end(); }
}).listen(cfg.port || 3940, cfg.bind || "127.0.0.1", () => { log("v" + VERSION + " nasluchuje " + (cfg.bind || "127.0.0.1") + ":" + (cfg.port || 3940)); Lic.check().then(s => log("licencja: " + s.status + (s.reason ? " (" + s.reason + ")" : ""))); setInterval(() => Lic.check(), 30 * 60e3).unref(); });
