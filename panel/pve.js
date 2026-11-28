"use strict";
// Klient API Proxmox VE (token API). Zero zależności.
const https = require("https"), tls = require("tls");
const NODE_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,39}$/, TYPES = ["lxc", "qemu"], ACTIONS = ["start", "stop", "shutdown", "reboot"];
const okNode = n => NODE_RE.test(String(n || "")), okType = t => TYPES.includes(t), okVmid = v => /^\d{3,9}$/.test(String(v)) && +v >= 100;
class Pve {
  constructor(c) { this.c = c; }
  req(method, p, body) {
    const c = this.c;
    return new Promise((resolve, reject) => {
      const data = body ? new URLSearchParams(Object.entries(body).filter(e => e[1] !== undefined && e[1] !== null && e[1] !== "").map(e => [e[0], String(e[1])])).toString() : "";
      const o = { hostname: c.host, port: c.port || 8006, path: "/api2/json" + p, method, timeout: 20000, agent: false, headers: { Authorization: "PVEAPIToken=" + c.tokenId + "=" + c.secret, Accept: "application/json", Connection: "close" } };
      if (data) { o.headers["Content-Type"] = "application/x-www-form-urlencoded"; o.headers["Content-Length"] = Buffer.byteLength(data); }
      const fail = e => reject(Object.assign(new Error(e.code === "ECONNREFUSED" ? "Połączenie odrzucone przez Proxmoxa (adres/port?)" : e.code === "ENOTFOUND" ? "Nie znaleziono hosta Proxmoxa" : e.message), { pve: true, status: e.status }));
      const go = () => {
        const r = https.request(o, res => {
          let s = ""; res.setEncoding("utf8"); res.on("data", d => { s += d; if (s.length > 4e6) r.destroy(new Error("odpowiedź za duża")); });
          res.on("end", () => {
            let j = null; try { j = JSON.parse(s); } catch (_) {}
            if (res.statusCode >= 200 && res.statusCode < 300 && j) return resolve(j.data);
            const msg = (j && j.errors && Object.values(j.errors).join("; ")) || res.statusMessage || "błąd";
            fail(Object.assign(new Error("Proxmox " + res.statusCode + ": " + String(msg).slice(0, 200)), { status: res.statusCode }));
          });
        });
        r.on("timeout", () => r.destroy(new Error("Proxmox nie odpowiada (timeout)"))); r.on("error", fail);
        if (data) r.write(data); r.end();
      };
      if (!c.fingerprint) return go();
      // certyfikat samopodpisany: najpierw sprawdzamy przypięty odcisk SHA-256, dopiero potem wysyłamy token
      const sock = tls.connect({ host: c.host, port: c.port || 8006, rejectUnauthorized: false, servername: /^[\d.:]+$/.test(c.host) ? undefined : c.host, timeout: 20000 });
      sock.once("secureConnect", () => {
        const fp = (sock.getPeerCertificate().fingerprint256 || "").toUpperCase();
        if (fp !== String(c.fingerprint).toUpperCase()) { sock.destroy(); return fail(new Error("Odcisk certyfikatu Proxmoxa się zmienił (nowy certyfikat lub atak). Zweryfikuj i zapisz odcisk ponownie.")); }
        delete o.agent; o.createConnection = () => sock; go();
      });
      sock.once("timeout", () => sock.destroy(new Error("Proxmox nie odpowiada (timeout)"))); sock.once("error", fail);
    });
  }
  version() { return this.req("GET", "/version"); }
  resources() { return this.req("GET", "/cluster/resources"); }
  nextid() { return this.req("GET", "/cluster/nextid"); }
  async options(node) {
    const [stor, br] = await Promise.all([this.req("GET", "/nodes/" + node + "/storage"), this.req("GET", "/nodes/" + node + "/network?type=bridge").catch(() => [])]);
    const templates = [];
    for (const s of stor.filter(x => (x.content || "").includes("vztmpl") && x.active !== 0)) {
      const l = await this.req("GET", "/nodes/" + node + "/storage/" + encodeURIComponent(s.storage) + "/content?content=vztmpl").catch(() => []);
      l.forEach(t => templates.push({ volid: t.volid, name: String(t.volid).split("/").pop().replace(/\.tar\.(gz|xz|zst)$/, ""), size: t.size }));
    }
    return { templates, storages: stor.filter(x => (x.content || "").includes("rootdir") && x.active !== 0).map(x => ({ storage: x.storage, avail: x.avail, type: x.type })), bridges: br.map(b => b.iface).sort(), nextid: await this.nextid() };
  }
  power(node, type, vmid, action) { return this.req("POST", "/nodes/" + node + "/" + type + "/" + vmid + "/status/" + action); }
  remove(node, type, vmid) { return this.req("DELETE", "/nodes/" + node + "/" + type + "/" + vmid + "?purge=1&destroy-unreferenced-disks=1"); }
  createLxc(node, p) { return this.req("POST", "/nodes/" + node + "/lxc", p); }
  task(node, upid) { return this.req("GET", "/nodes/" + node + "/tasks/" + encodeURIComponent(upid) + "/status"); }
}
// pobranie odcisku certyfikatu (TOFU: użytkownik potwierdza w panelu)
const fingerprint = (host, port) => new Promise((resolve, reject) => {
  const s = tls.connect({ host, port: port || 8006, rejectUnauthorized: false, timeout: 8000, servername: /^[\d.:]+$/.test(host) ? undefined : host }, () => { const c = s.getPeerCertificate(); s.end(); c && c.fingerprint256 ? resolve({ fingerprint: c.fingerprint256, subject: (c.subject && c.subject.CN) || "", valid_to: c.valid_to }) : reject(new Error("brak certyfikatu")); });
  s.on("timeout", () => { s.destroy(); reject(new Error("timeout")); }); s.on("error", e => reject(new Error(e.code === "ECONNREFUSED" ? "Połączenie odrzucone (adres/port?)" : e.message)));
});
module.exports = { Pve, fingerprint, okNode, okType, okVmid, ACTIONS };
