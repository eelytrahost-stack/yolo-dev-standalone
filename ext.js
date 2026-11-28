"use strict";
// Yolo Dev – etap 2: strony (prawne, pomoc, changelog, roadmapa), status, kontakt, tickety, kupony, statystyki, zespół, powiadomienia
module.exports = function (C) {
  const { db, q, now, send, err, str, num, audit, limited, kvGet, kvSet, rs, hashPw, authUser, crypto } = C;
  db.exec(`CREATE TABLE IF NOT EXISTS pages(slug TEXT PRIMARY KEY, kind TEXT, title TEXT, body TEXT, tag TEXT DEFAULT '', sort INTEGER DEFAULT 0, published INTEGER DEFAULT 1, updated INTEGER);
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, uid INTEGER, subject TEXT, status TEXT DEFAULT 'open', prio TEXT DEFAULT 'normal', created INTEGER, updated INTEGER);
CREATE TABLE IF NOT EXISTS ticket_msgs(id INTEGER PRIMARY KEY AUTOINCREMENT, tid INTEGER, uid INTEGER, staff INTEGER DEFAULT 0, body TEXT, t INTEGER);
CREATE TABLE IF NOT EXISTS coupons(code TEXT PRIMARY KEY, type TEXT, value INTEGER, max_uses INTEGER DEFAULT 0, plan TEXT DEFAULT '', expires INTEGER DEFAULT 0, active INTEGER DEFAULT 1, created INTEGER);
CREATE TABLE IF NOT EXISTS contact(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, email TEXT, subject TEXT, body TEXT, t INTEGER, status TEXT DEFAULT 'new', ip TEXT);
CREATE TABLE IF NOT EXISTS incidents(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, body TEXT, status TEXT DEFAULT 'investigating', created INTEGER, resolved INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS heartbeat(t INTEGER PRIMARY KEY);`);
  for (const c of ["ALTER TABLE orders ADD COLUMN coupon TEXT DEFAULT ''", "ALTER TABLE orders ADD COLUMN discount INTEGER DEFAULT 0"]) { try { db.exec(c); } catch (_) {} }

  const PERMS = { support: ["tickets", "contact"], editor: ["pages"] };
  const can = (u, p) => !!u && (u.role === "admin" || (PERMS[u.role] || []).includes(p));
  const KINDS = ["legal", "help", "changelog", "roadmap"];
  const notify = text => { const w = kvGet("webhook", ""); if (!/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(w)) return; fetch(w, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ content: String(text).slice(0, 1800), allowed_mentions: { parse: [] } }), signal: AbortSignal.timeout(5000) }).catch(() => {}); };

  // ---- seed treści ----
  if (!q.get("SELECT 1 x FROM pages LIMIT 1")) {
    const t = now(), P = (slug, kind, title, body, tag, sort) => q.run("INSERT INTO pages(slug,kind,title,body,tag,sort,published,updated) VALUES(?,?,?,?,?,?,1,?)", slug, kind, title, body, tag || "", sort || 0, t);
    P("regulamin", "legal", "Regulamin", "SZABLON: uzupełnij dane w nawiasach kwadratowych i skonsultuj treść z prawnikiem przed publikacją.\n\n## 1. Postanowienia ogólne\nNiniejszy regulamin określa zasady korzystania z serwisu license.example.com/dev oraz zakupu licencji na oprogramowanie Yolo Panel. Usługodawcą jest [NAZWA / IMIĘ I NAZWISKO], [ADRES], NIP [NIP], kontakt: [E-MAIL].\n\n## 2. Definicje\n- Licencja: prawo do korzystania z oprogramowania Yolo Panel na jednym hoście (domena lub adres IP) przez okres wskazany w zamówieniu.\n- Klucz: ciąg znaków identyfikujący licencję.\n- Klient: osoba korzystająca z serwisu i składająca zamówienie.\n\n## 3. Zamówienia i płatności\nZamówienie składa się w koncie klienta. Płatność realizuje się na dane wskazane po złożeniu zamówienia, z numerem zamówienia w tytule. Licencja jest wydawana po zaksięgowaniu wpłaty. Ceny podane są w złotych polskich i zawierają podatek VAT, o ile [DOTYCZY].\n\n## 4. Zakres licencji\nLicencja nie obejmuje prawa do odsprzedaży, udostępniania klucza osobom trzecim ani obchodzenia mechanizmów weryfikacji. Zmiana hosta jest możliwa w koncie klienta w limicie 3 zmian na 30 dni.\n\n## 5. Weryfikacja i wygaśnięcie\nOprogramowanie weryfikuje licencję online. Po wygaśnięciu, zawieszeniu lub odwołaniu licencji oprogramowanie może ograniczyć działanie. Licencję można odnowić w koncie klienta.\n\n## 6. Odstąpienie od umowy i reklamacje\n[UZUPEŁNIJ zasady odstąpienia od umowy i zwrotów dla treści cyfrowych zgodnie z obowiązującymi przepisami oraz tryb składania reklamacji.]\n\n## 7. Odpowiedzialność\n[UZUPEŁNIJ ograniczenia odpowiedzialności zgodnie z obowiązującymi przepisami.]\n\n## 8. Postanowienia końcowe\nRegulamin wchodzi w życie z dniem publikacji. Usługodawca może go zmienić, informując klientów w serwisie.", "", 1);
    P("polityka", "legal", "Polityka prywatności", "SZABLON: uzupełnij dane w nawiasach kwadratowych i skonsultuj treść z prawnikiem przed publikacją.\n\n## 1. Administrator danych\nAdministratorem danych osobowych jest [NAZWA / IMIĘ I NAZWISKO], [ADRES], kontakt: [E-MAIL].\n\n## 2. Jakie dane przetwarzamy\n- Konto: adres e-mail oraz skrót hasła (hasło nie jest przechowywane w formie jawnej).\n- Zamówienia i licencje: numer zamówienia, wybrany plan, kwota, klucz licencji, host przypisany do licencji, data i adres IP ostatniej weryfikacji.\n- Wsparcie i kontakt: treść zgłoszeń, adres e-mail, adres IP przy wysłaniu formularza.\n\n## 3. Cele i podstawy\nDane przetwarzamy w celu realizacji umowy (konto, zamówienia, licencje), obsługi zgłoszeń, zapewnienia bezpieczeństwa serwisu oraz wypełnienia obowiązków prawnych, w tym podatkowych.\n\n## 4. Okres przechowywania\nDane konta i licencji przechowujemy przez czas korzystania z usług, a dane rozliczeniowe przez okres wymagany przepisami. Zgłoszenia kontaktowe usuwamy po ich obsłużeniu, w terminie [OKRES].\n\n## 5. Odbiorcy danych\nDane przechowujemy na serwerach [DOSTAWCA HOSTINGU]. Powiadomienia o zdarzeniach mogą być wysyłane na prywatny kanał administracji. Nie sprzedajemy danych.\n\n## 6. Cookies i zasoby zewnętrzne\nSerwis używa jednego ciasteczka sesyjnego (yd_s), niezbędnego do logowania. Nie stosujemy analityki ani reklam. Czcionki są ładowane z serwerów Google Fonts, co powoduje przekazanie Twojego adresu IP do Google.\n\n## 7. Twoje prawa\nMasz prawo dostępu do danych, ich sprostowania, usunięcia, ograniczenia przetwarzania, sprzeciwu oraz przenoszenia danych. Masz też prawo wniesienia skargi do Prezesa Urzędu Ochrony Danych Osobowych.", "", 2);
    P("instalacja-panelu", "help", "Jak zainstalować panel", "Yolo Panel jest w fazie beta. Po otwarciu sprzedaży instalacja będzie wymagała jednego polecenia z kluczem licencji.\n\n## Wymagania\n- Linux (Debian 12 lub Ubuntu 22.04 i nowszy)\n- Dostęp root lub sudo\n- Domena lub stały adres IP, który wpiszesz w licencji\n\n## Kroki\n- Kup licencję i skopiuj klucz z zakładki Konto.\n- Uruchom instalator z kluczem na serwerze.\n- Zaloguj się do panelu i dodaj pierwszy węzeł.", "Instalacja", 1);
    P("klucz-licencji", "help", "Gdzie znajdę klucz licencji", "Klucz znajdziesz w zakładce Konto, w tabeli Licencje. Kliknij klucz, aby go skopiować. Jeśli administrator wystawił Ci klucz ręcznie, wpisz go w polu Mam klucz od administratora i przypisz do konta.", "Licencje", 2);
    P("zmiana-hosta", "help", "Jak zmienić domenę lub IP licencji", "W zakładce Konto przy licencji kliknij Zmień host i wpisz nową domenę lub adres IP, bez http://. Limit to 3 zmiany w ciągu 30 dni. Jeśli potrzebujesz więcej, napisz do wsparcia.", "Licencje", 3);
    P("odnowienie", "help", "Jak odnowić licencję", "W zakładce Konto przy licencji kliknij Odnów, wybierz plan i opłać zamówienie. Termin ważności zostanie przedłużony od daty wygaśnięcia, a klucz pozostanie ten sam.", "Płatności", 4);
    P("karencja-offline", "help", "Co jeśli serwer licencji jest niedostępny", "Panel zapamiętuje ostatnią podpisaną odpowiedź licencyjną i uznaje ją za ważną do 72 godzin. Dzięki temu chwilowa awaria nie zatrzymuje Twoich serwerów gier. Aktualny stan usług sprawdzisz na stronie Status.", "Licencje", 5);
    P("kupony", "help", "Jak użyć kodu rabatowego", "W zakładce Konto w sekcji Nowe zamówienie wpisz kod w polu Kod rabatowy przed kliknięciem Zamów. Rabat zobaczysz w potwierdzeniu zamówienia.", "Płatności", 6);
    P("v0-1-0", "changelog", "0.1.0 – Strona i serwer licencji", "- Strona produktu, cennik i dokumentacja\n- Konta klientów, zamówienia i klucze licencji\n- Weryfikacja online z podpisem Ed25519\n- Panel admina: licencje, zamówienia, użytkownicy, ustawienia", "0.1.0", t - 86400);
    P("v0-2-0", "changelog", "0.2.0 – Wsparcie, kupony i statystyki", "- Tickety wsparcia z odpowiedziami\n- Kupony rabatowe\n- Statystyki przychodu i wygasających licencji\n- Role zespołu: pomocnik i redaktor\n- Strony: regulamin, polityka, centrum pomocy, status, kontakt, changelog i roadmapa\n- Powiadomienia na Discordzie", "0.2.0", t);
    P("rm-panel", "roadmap", "Panel serwerów gier", "Demon węzła i panel do zarządzania serwerami Minecraft z konsolą na żywo.", "planned", 1);
    P("rm-proxmox", "roadmap", "Integracja z Proxmox", "Tworzenie i zarządzanie kontenerami LXC oraz maszynami VM przez API Proxmoxa, z konsolą i statystykami zużycia.", "progress", 2);
    P("rm-pay", "roadmap", "Płatności online", "Automatyczne zamówienia i wydawanie kluczy po zaksięgowaniu wpłaty.", "planned", 3);
    P("rm-mail", "roadmap", "Powiadomienia e-mail", "Klucze, przypomnienia o wygasaniu i odpowiedzi wsparcia na e-mail.", "planned", 4);
    P("rm-site", "roadmap", "Strona i serwer licencji", "Sklep, konta, licencje, wsparcie i panel admina.", "done", 5);
  }

  // ---- heartbeat (status usług) ----
  const beat = () => { try { q.run("INSERT OR IGNORE INTO heartbeat(t) VALUES(?)", Math.floor(now() / 60)); q.run("DELETE FROM heartbeat WHERE t<?", Math.floor(now() / 60) - 90 * 1440); } catch (_) {} };
  beat(); setInterval(beat, 60000).unref();

  const dayKey = t => new Date(t * 1000).toISOString().slice(0, 10);
  const pageOut = (p, full) => ({ slug: p.slug, kind: p.kind, title: p.title, tag: p.tag, sort: p.sort, updated: p.updated, body: full ? p.body : undefined, excerpt: full ? undefined : String(p.body).replace(/[#\-]/g, "").slice(0, 140) });
  const couponCalc = (code, plan, price) => {
    code = str(code, 30).toUpperCase(); if (!code) return { discount: 0, code: "" };
    const c = q.get("SELECT * FROM coupons WHERE code=?", code);
    if (!c || !c.active) return { error: "Nieprawidłowy kod rabatowy" };
    if (c.expires && c.expires < now()) return { error: "Kod rabatowy wygasł" };
    if (c.plan && c.plan !== plan) return { error: "Kod nie dotyczy tego planu" };
    if (c.max_uses && q.get("SELECT COUNT(*) n FROM orders WHERE coupon=? AND status!='rejected'", code).n >= c.max_uses) return { error: "Kod został już wykorzystany" };
    const d = c.type === "percent" ? Math.floor(price * Math.min(100, c.value) / 100) : Math.min(price, c.value);
    return { discount: Math.max(0, d), code };
  };
  const newPw = () => crypto.randomBytes(9).toString("base64url");

  return {
    can, notify,
    async handle(req, res, p, M, b, qs, ip) {
      // ---------- publiczne ----------
      if (p === "/api/pages" && M === "GET") { const k = str(qs.kind, 20); if (!KINDS.includes(k)) { err(res, 400, "kind"); return true; } send(res, 200, { ok: true, list: q.all("SELECT * FROM pages WHERE kind=? AND published=1 ORDER BY " + (k === "changelog" ? "sort DESC" : "sort ASC, title ASC"), k).map(x => pageOut(x, k === "changelog" || k === "roadmap")) }); return true; }
      if (p === "/api/page" && M === "GET") { const x = q.get("SELECT * FROM pages WHERE slug=? AND published=1", str(qs.slug, 60)); if (!x) { err(res, 404, "Nie znaleziono strony"); return true; } send(res, 200, { ok: true, page: pageOut(x, true) }); return true; }
      if (p === "/api/status" && M === "GET") {
        let dbok = true; try { q.get("SELECT 1 x"); } catch (_) { dbok = false; }
        const nowMin = Math.floor(now() / 60), first = (q.get("SELECT MIN(t) m FROM heartbeat").m) || nowMin, days = [];
        for (let i = 29; i >= 0; i--) { const s = Math.floor((now() - i * 86400) / 86400) * 1440, e = s + 1440, d = new Date(s * 60000).toISOString().slice(0, 10); if (e <= first) { days.push({ d, pct: null }); continue; } const from = Math.max(s, first), to = Math.min(e, nowMin + 1), exp = Math.max(1, to - from), n = q.get("SELECT COUNT(*) n FROM heartbeat WHERE t>=? AND t<?", from, to).n; days.push({ d, pct: Math.min(100, Math.round(n / exp * 1000) / 10) }); }
        const inc = q.all("SELECT * FROM incidents ORDER BY id DESC LIMIT 10"), open = inc.some(i => !i.resolved);
        send(res, 200, { ok: true, overall: !dbok ? "down" : open ? "degraded" : "ok", components: [{ id: "web", name: "Strona i panel klienta", ok: true }, { id: "api", name: "API weryfikacji licencji", ok: dbok }, { id: "db", name: "Baza danych", ok: dbok }], last_verify: (q.get("SELECT MAX(last_seen) m FROM licenses").m) || 0, days, incidents: inc }); return true;
      }
      if (p === "/api/contact" && M === "POST") {
        if (b.website) { send(res, 200, { ok: true }); return true; }
        if (limited("ct" + ip, 5, 3600000)) { err(res, 429, "Za dużo wiadomości, spróbuj później"); return true; }
        const name = str(b.name, 60), email = str(b.email, 120).toLowerCase(), subject = str(b.subject, 100), body = String(b.body || "").trim().slice(0, 3000);
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !subject || body.length < 10) { err(res, 400, "Uzupełnij e-mail, temat i wiadomość (min. 10 znaków)"); return true; }
        q.run("INSERT INTO contact(name,email,subject,body,t,ip) VALUES(?,?,?,?,?,?)", name, email, subject, body, now(), ip); notify("📨 Nowa wiadomość z formularza: " + subject + " (" + email + ")"); send(res, 200, { ok: true }); return true;
      }
      // ---------- zalogowani ----------
      const me = authUser(req);
      if (p === "/api/coupon/check" && M === "POST") {
        if (!me) { err(res, 401, "Zaloguj sie"); return true; }
        const pl = q.get("SELECT * FROM plans WHERE id=? AND active=1", str(b.plan, 30)); if (!pl) { err(res, 400, "Nieznany plan"); return true; }
        const r = couponCalc(b.code, pl.id, pl.price); if (r.error) { err(res, 400, r.error); return true; } send(res, 200, { ok: true, discount: r.discount, final: pl.price - r.discount }); return true;
      }
      if (p === "/api/orders" && M === "POST") {
        if (!me) { err(res, 401, "Zaloguj sie"); return true; }
        if (kvGet("orders_open") !== "1") { err(res, 403, "Zamowienia sa chwilowo zamkniete"); return true; }
        if (limited("o" + me.id, 10, 3600000)) { err(res, 429, "Za duzo zamowien"); return true; }
        const pl = q.get("SELECT * FROM plans WHERE id=? AND active=1", str(b.plan, 30)); if (!pl) { err(res, 400, "Nieznany plan"); return true; }
        let lid = 0; if (b.license_id) { const l = q.get("SELECT * FROM licenses WHERE id=? AND uid=?", num(b.license_id), me.id); if (!l) { err(res, 404, "brak licencji"); return true; } lid = l.id; }
        const cp = couponCalc(b.coupon, pl.id, pl.price); if (cp.error) { err(res, 400, cp.error); return true; }
        const ref = "YD-" + rs(6), amount = pl.price - cp.discount;
        q.run("INSERT INTO orders(uid,plan,license_id,amount,ref,created,coupon,discount) VALUES(?,?,?,?,?,?,?,?)", me.id, pl.id, lid, amount, ref, now(), cp.code, cp.discount);
        notify("🛒 Nowe zamówienie " + ref + ": " + pl.name + ", " + (amount / 100).toFixed(2) + " zł (" + me.email + ")"); send(res, 200, { ok: true, ref, amount, discount: cp.discount, payInfo: kvGet("pay_info", "") }); return true;
      }
      if (p === "/api/tickets" && me) {
        if (M === "POST") {
          if (limited("tk" + me.id, 5, 3600000)) { err(res, 429, "Za dużo zgłoszeń, spróbuj później"); return true; }
          const subject = str(b.subject, 100), body = String(b.body || "").trim().slice(0, 4000); if (!subject || body.length < 5) { err(res, 400, "Podaj temat i opis"); return true; }
          const r = q.run("INSERT INTO tickets(uid,subject,created,updated) VALUES(?,?,?,?)", me.id, subject, now(), now()), id = Number(r.lastInsertRowid);
          q.run("INSERT INTO ticket_msgs(tid,uid,staff,body,t) VALUES(?,?,0,?,?)", id, me.id, body, now()); notify("🎫 Nowy ticket #" + id + ": " + subject + " (" + me.email + ")"); send(res, 200, { ok: true, id }); return true;
        }
        send(res, 200, { ok: true, list: q.all("SELECT * FROM tickets WHERE uid=? ORDER BY updated DESC LIMIT 100", me.id) }); return true;
      }
      if (p === "/api/ticket" && me && M === "GET") {
        const t = q.get("SELECT * FROM tickets WHERE id=? AND uid=?", num(qs.id), me.id); if (!t) { err(res, 404, "brak"); return true; }
        send(res, 200, { ok: true, ticket: t, msgs: q.all("SELECT m.*, u.email FROM ticket_msgs m LEFT JOIN users u ON u.id=m.uid WHERE tid=? ORDER BY m.id", t.id).map(m => ({ staff: !!m.staff, body: m.body, t: m.t, who: m.staff ? "Wsparcie" : "Ty" })) }); return true;
      }
      if (p === "/api/ticket/reply" && me && M === "POST") {
        const t = q.get("SELECT * FROM tickets WHERE id=? AND uid=?", num(b.id), me.id); if (!t) { err(res, 404, "brak"); return true; }
        const body = String(b.body || "").trim().slice(0, 4000); if (body.length < 2) { err(res, 400, "Wpisz wiadomość"); return true; }
        if (limited("tr" + me.id, 30, 3600000)) { err(res, 429, "Za dużo wiadomości"); return true; }
        q.run("INSERT INTO ticket_msgs(tid,uid,staff,body,t) VALUES(?,?,0,?,?)", t.id, me.id, body, now()); q.run("UPDATE tickets SET status='open', updated=? WHERE id=?", now(), t.id); notify("💬 Odpowiedź w tickecie #" + t.id + " (" + me.email + ")"); send(res, 200, { ok: true }); return true;
      }
      if (p === "/api/ticket/close" && me && M === "POST") { q.run("UPDATE tickets SET status='closed', updated=? WHERE id=? AND uid=?", now(), num(b.id), me.id); send(res, 200, { ok: true }); return true; }
      // ---------- personel (/api/admin/x-*) ----------
      if (!p.startsWith("/api/admin/x-")) return false;
      if (!me || me.role === "customer") { err(res, me ? 403 : 401, me ? "Brak uprawnien" : "Zaloguj sie"); return true; }
      const a = p.slice(13), who = me.email, deny = () => { err(res, 403, "Brak uprawnien"); return true; }, ok = o => { send(res, 200, Object.assign({ ok: true }, o || {})); return true; };
      if (a === "tickets") {
        if (!can(me, "tickets")) return deny();
        if (M === "POST") {
          const t = q.get("SELECT * FROM tickets WHERE id=?", num(b.id)); if (!t) { err(res, 404, "brak"); return true; }
          if (b.action === "reply") { const body = String(b.body || "").trim().slice(0, 4000); if (body.length < 2) { err(res, 400, "Wpisz wiadomość"); return true; } q.run("INSERT INTO ticket_msgs(tid,uid,staff,body,t) VALUES(?,?,1,?,?)", t.id, me.id, body, now()); q.run("UPDATE tickets SET status='answered', updated=? WHERE id=?", now(), t.id); audit(who, "ticket odpowiedź", "#" + t.id); }
          else if (b.action === "close") { q.run("UPDATE tickets SET status='closed', updated=? WHERE id=?", now(), t.id); audit(who, "ticket zamknięty", "#" + t.id); }
          else if (b.action === "reopen") q.run("UPDATE tickets SET status='open', updated=? WHERE id=?", now(), t.id);
          else if (b.action === "prio" && ["low", "normal", "high"].includes(b.prio)) q.run("UPDATE tickets SET prio=? WHERE id=?", b.prio, t.id);
          else { err(res, 400, "akcja"); return true; }
          return ok();
        }
        if (qs.id) { const t = q.get("SELECT t.*, u.email FROM tickets t LEFT JOIN users u ON u.id=t.uid WHERE t.id=?", num(qs.id)); if (!t) { err(res, 404, "brak"); return true; } return ok({ ticket: t, msgs: q.all("SELECT m.*, u.email FROM ticket_msgs m LEFT JOIN users u ON u.id=m.uid WHERE tid=? ORDER BY m.id", t.id).map(m => ({ staff: !!m.staff, body: m.body, t: m.t, who: m.staff ? (m.email || "Wsparcie") : (m.email || "Klient") })) }); }
        return ok({ list: q.all("SELECT t.*, u.email, (SELECT COUNT(*) FROM ticket_msgs WHERE tid=t.id) n FROM tickets t LEFT JOIN users u ON u.id=t.uid ORDER BY (t.status='closed'), (t.status='open') DESC, t.updated DESC LIMIT 300") });
      }
      if (a === "contact") {
        if (!can(me, "contact")) return deny();
        if (M === "POST") { const m = q.get("SELECT id FROM contact WHERE id=?", num(b.id)); if (!m) { err(res, 404, "brak"); return true; } if (b.del) q.run("DELETE FROM contact WHERE id=?", m.id); else q.run("UPDATE contact SET status=? WHERE id=?", b.status === "done" ? "done" : "new", m.id); return ok(); }
        return ok({ list: q.all("SELECT * FROM contact ORDER BY (status='new') DESC, id DESC LIMIT 300") });
      }
      if (a === "pages") {
        if (!can(me, "pages")) return deny();
        if (M === "POST") {
          const slug = str(b.slug, 60).toLowerCase(); if (!/^[a-z0-9-]{2,60}$/.test(slug)) { err(res, 400, "Slug: a-z, 0-9 i myślniki (2-60 znaków)"); return true; }
          if (b.del) { q.run("DELETE FROM pages WHERE slug=?", slug); audit(who, "strona usunięta", slug); return ok(); }
          const kind = str(b.kind, 20); if (!KINDS.includes(kind)) { err(res, 400, "Typ strony"); return true; }
          const title = str(b.title, 120); if (!title) { err(res, 400, "Podaj tytuł"); return true; }
          q.run("INSERT INTO pages(slug,kind,title,body,tag,sort,published,updated) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(slug) DO UPDATE SET kind=excluded.kind,title=excluded.title,body=excluded.body,tag=excluded.tag,sort=excluded.sort,published=excluded.published,updated=excluded.updated", slug, kind, title, String(b.body || "").slice(0, 20000), str(b.tag, 40), Math.round(num(b.sort)), b.published ? 1 : 0, now());
          audit(who, "strona zapisana", slug); return ok();
        }
        if (qs.slug) { const x = q.get("SELECT * FROM pages WHERE slug=?", str(qs.slug, 60)); return x ? ok({ page: x }) : (err(res, 404, "brak"), true); }
        return ok({ list: q.all("SELECT slug,kind,title,tag,sort,published,updated FROM pages ORDER BY kind, sort, title") });
      }
      if (me.role !== "admin") return deny();
      if (a === "coupons") {
        if (M === "POST") {
          if (b.action === "create") {
            const code = str(b.code, 30).toUpperCase().replace(/[^A-Z0-9_-]/g, "") || rs(8), type = b.type === "amount" ? "amount" : "percent", value = Math.round(num(b.value));
            if (value < 1 || (type === "percent" && value > 100)) { err(res, 400, type === "percent" ? "Rabat: 1-100%" : "Rabat: kwota w groszach, min. 1"); return true; }
            if (q.get("SELECT 1 x FROM coupons WHERE code=?", code)) { err(res, 400, "Taki kod już istnieje"); return true; }
            const days = Math.max(0, Math.round(num(b.days))); q.run("INSERT INTO coupons(code,type,value,max_uses,plan,expires,created) VALUES(?,?,?,?,?,?,?)", code, type, value, Math.max(0, Math.round(num(b.max_uses))), str(b.plan, 30), days ? now() + days * 86400 : 0, now()); audit(who, "kupon utworzony", code); return ok({ code });
          }
          const c = q.get("SELECT * FROM coupons WHERE code=?", str(b.code, 30)); if (!c) { err(res, 404, "brak"); return true; }
          if (b.action === "toggle") q.run("UPDATE coupons SET active=? WHERE code=?", c.active ? 0 : 1, c.code); else if (b.action === "delete") q.run("DELETE FROM coupons WHERE code=?", c.code); else { err(res, 400, "akcja"); return true; }
          audit(who, "kupon " + b.action, c.code); return ok();
        }
        return ok({ list: q.all("SELECT * FROM coupons ORDER BY created DESC").map(c => Object.assign(c, { used: q.get("SELECT COUNT(*) n FROM orders WHERE coupon=? AND status!='rejected'", c.code).n })) });
      }
      if (a === "stats") {
        const D = 30, t0 = now() - D * 86400, rev = {}, usr = {}, days = [];
        for (let i = D - 1; i >= 0; i--) { const k = dayKey(now() - i * 86400); days.push(k); rev[k] = 0; usr[k] = 0; }
        for (const o of q.all("SELECT done, amount FROM orders WHERE status='paid' AND done>?", t0)) { const k = dayKey(o.done); if (k in rev) rev[k] += o.amount; }
        for (const u of q.all("SELECT created FROM users WHERE created>?", t0)) { const k = dayKey(u.created); if (k in usr) usr[k]++; }
        const plans = q.all("SELECT * FROM plans"), mrr = q.all("SELECT plan, COUNT(*) n FROM licenses WHERE status='active' AND (expires=0 OR expires>?) GROUP BY plan", now()).reduce((s, r) => { const p = plans.find(x => x.id === r.plan); return s + (p && p.days ? p.price / p.days * 30 * r.n : 0); }, 0);
        return ok({ days, revenue: days.map(k => rev[k]), users: days.map(k => usr[k]), total30: days.reduce((s, k) => s + rev[k], 0), mrr: Math.round(mrr), byPlan: q.all("SELECT plan, COUNT(*) n FROM licenses WHERE status='active' AND (expires=0 OR expires>?) GROUP BY plan", now()), expiring: q.all("SELECT l.lkey, l.plan, l.expires, u.email FROM licenses l LEFT JOIN users u ON u.id=l.uid WHERE l.status='active' AND l.expires>? AND l.expires<? ORDER BY l.expires LIMIT 50", now(), now() + 7 * 86400), counts: { users: q.get("SELECT COUNT(*) n FROM users").n, openTickets: q.get("SELECT COUNT(*) n FROM tickets WHERE status!='closed'").n, newContact: q.get("SELECT COUNT(*) n FROM contact WHERE status='new'").n, pendingOrders: q.get("SELECT COUNT(*) n FROM orders WHERE status='pending'").n } });
      }
      if (a === "incidents") {
        if (M === "POST") {
          if (b.action === "create") { const title = str(b.title, 120); if (!title) { err(res, 400, "Podaj tytuł"); return true; } q.run("INSERT INTO incidents(title,body,status,created) VALUES(?,?,?,?)", title, str(b.body, 800), "investigating", now()); audit(who, "incydent", title); notify("⚠️ Incydent: " + title); return ok(); }
          const i = q.get("SELECT * FROM incidents WHERE id=?", num(b.id)); if (!i) { err(res, 404, "brak"); return true; }
          if (b.action === "resolve") { q.run("UPDATE incidents SET status='resolved', resolved=? WHERE id=?", now(), i.id); notify("✅ Incydent rozwiązany: " + i.title); } else if (b.action === "delete") q.run("DELETE FROM incidents WHERE id=?", i.id); else { err(res, 400, "akcja"); return true; }
          return ok();
        }
        return ok({ list: q.all("SELECT * FROM incidents ORDER BY id DESC LIMIT 50") });
      }
      if (a === "team") {
        if (M === "POST") {
          if (b.action === "add") {
            const em = str(b.email, 120).toLowerCase(), role = ["support", "editor", "admin"].includes(b.role) ? b.role : "support"; if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { err(res, 400, "Podaj poprawny e-mail"); return true; }
            const u = q.get("SELECT * FROM users WHERE email=?", em);
            if (u) { if (u.id === me.id) { err(res, 400, "Nie możesz zmienić własnej roli"); return true; } q.run("UPDATE users SET role=? WHERE id=?", role, u.id); audit(who, "rola zespołu", em + " → " + role); return ok({ email: em }); }
            const pw = newPw(); q.run("INSERT INTO users(email,pass,role,created) VALUES(?,?,?,?)", em, hashPw(pw), role, now()); audit(who, "nowy członek zespołu", em + " " + role); return ok({ email: em, password: pw });
          }
          const u = q.get("SELECT * FROM users WHERE id=?", num(b.id)); if (!u || u.id === me.id) { err(res, 400, "brak"); return true; }
          if (b.action === "remove") { q.run("UPDATE users SET role='customer' WHERE id=?", u.id); q.run("DELETE FROM sessions WHERE uid=?", u.id); audit(who, "usunięto z zespołu", u.email); return ok(); }
          if (b.action === "reset") { const pw = newPw(); q.run("UPDATE users SET pass=? WHERE id=?", hashPw(pw), u.id); q.run("DELETE FROM sessions WHERE uid=?", u.id); audit(who, "reset hasła", u.email); return ok({ password: pw }); }
          err(res, 400, "akcja"); return true;
        }
        return ok({ list: q.all("SELECT id,email,role,created,last_login FROM users WHERE role!='customer' ORDER BY role, email") });
      }
      if (a === "notify") {
        if (M === "POST") { const w = str(b.webhook, 300); if (w && !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d+\/[\w-]+$/.test(w)) { err(res, 400, "To nie wygląda na webhook Discorda"); return true; } kvSet("webhook", w); audit(who, "webhook powiadomień", w ? "ustawiony" : "usunięty"); if (b.test && w) notify("✅ Test powiadomień Yolo Dev działa."); return ok(); }
        return ok({ webhook: kvGet("webhook", "") ? "ustawiony" : "" });
      }
      err(res, 404, "brak"); return true;
    }
  };
};
