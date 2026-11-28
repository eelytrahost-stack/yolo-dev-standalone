#!/usr/bin/env bash
# Yolo Panel: instalator (https://license.example.com/dev)
# Użycie: YOLO_BASE=https://license.example.com/dev bash <(curl -fsSL https://license.example.com/dev/install.sh)
# Opcje:   --key KLUCZ  --host DOMENA|IP  --port 3940  --bind 0.0.0.0  --dir /opt/yolo-panel  --yes  --no-service
#          --uninstall [--purge]
set -euo pipefail
BASE="${YOLO_BASE:-}"
DIR="/opt/yolo-panel"; PORT="3940"; BIND="127.0.0.1"; KEY="${YOLO_KEY:-}"; HOST="${YOLO_HOST:-}"; YES=0; NOSVC=0; UNINST=0; PURGE=0
while [ $# -gt 0 ]; do case "$1" in
  --key) KEY="${2:-}"; shift 2;; --host) HOST="${2:-}"; shift 2;; --port) PORT="${2:-}"; shift 2;; --bind) BIND="${2:-}"; shift 2;;
  --dir) DIR="${2:-}"; shift 2;; --yes|-y) YES=1; shift;; --no-service) NOSVC=1; shift;; --uninstall) UNINST=1; shift;; --purge) PURGE=1; shift;;
  -h|--help) sed -n '2,6p' "$0" 2>/dev/null || true; exit 0;; *) echo "Nieznana opcja: $1"; exit 2;; esac; done
if [ -t 1 ]; then G=$'\e[32m'; R=$'\e[31m'; Y=$'\e[33m'; C=$'\e[36m'; B=$'\e[1m'; N=$'\e[0m'; else G=; R=; Y=; C=; B=; N=; fi
STEP=0; TOTAL=7
step() { STEP=$((STEP+1)); printf "\n${C}${B}[%d/%d]${N} ${B}%s${N}\n" "$STEP" "$TOTAL" "$1"; }
ok() { printf "  ${G}✓${N} %s\n" "$1"; }; warn() { printf "  ${Y}!${N} %s\n" "$1"; }; die() { printf "\n  ${R}✗ %s${N}\n\n" "$1" >&2; exit 1; }
ask() { local v=""; if [ "$YES" = 1 ]; then printf '%s' "${2:-}"; return; fi; if [ -r /dev/tty ]; then read -r -p "  $1" v </dev/tty || true; else read -r -p "  $1" v || true; fi; printf '%s' "${v:-${2:-}}"; }
SVC="yolo-panel"; UNIT="/etc/systemd/system/$SVC.service"
printf "\n${G}${B}  ▣ YOLO PANEL${N}  ${B}instalator${N}\n  ───────────────────────────\n"
[ "$(id -u)" = 0 ] || die "Uruchom jako root (sudo -i), a następnie wklej polecenie ponownie."
# ---------- bezpieczenstwo Standalone ----------
if [ "$UNINST" = 1 ]; then
  die "Automatyczna deinstalacja jest wylaczona w tej wersji."
fi

[ -n "$BASE" ] || die "Ustaw YOLO_BASE"

if [ "$NOSVC" = 0 ] && [ -f "$UNIT" ]; then
  grep -Fxq "WorkingDirectory=$DIR" "$UNIT" || die "Istniejaca usluga korzysta z innego katalogu."
fi

UPDATE=0; [ -f "$DIR/server.js" ] && [ -f "$DIR/data/config.json" ] && UPDATE=1
CLIBIN="/usr/local/bin/yolo-panel"; [ "$NOSVC" = 1 ] && CLIBIN="$DIR/yolo-panel"
if [ "$UPDATE" = 0 ] && [ "$UNINST" = 0 ] && [ "$NOSVC" = 0 ]; then
  if [ -f "$UNIT" ] || [ -e "$DIR/panel.py" ]; then die "Usługa $SVC lub katalog $DIR już istnieje i nie jest Yolo Panelem. Użyj --dir /opt/yolo-panel-dev i --no-service albo innej nazwy katalogu."; fi
fi
# ---------- 1. kontrola systemu ----------
step "Kontrola systemu"
ARCH="$(uname -m)"; case "$ARCH" in x86_64|aarch64|arm64) ok "Architektura: $ARCH";; *) die "Nieobsługiwana architektura: $ARCH";; esac
. /etc/os-release 2>/dev/null || true; OSN="${PRETTY_NAME:-nieznany}"; ok "System: $OSN"
case "${ID:-}" in debian|ubuntu|raspbian) ;; *) warn "System spoza Debian/Ubuntu: instalator nie doinstaluje Node.js automatycznie (wymagany Node 18+).";; esac
if [ "$NOSVC" = 0 ]; then command -v systemctl >/dev/null 2>&1 || die "Brak systemd. Użyj opcji --no-service albo uruchom panel ręcznie."; fi
for c in curl tar sha256sum; do command -v "$c" >/dev/null 2>&1 || { if command -v apt-get >/dev/null 2>&1; then DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "$c" >/dev/null 2>&1 || apt-get install -y -qq coreutils >/dev/null 2>&1 || true; fi; command -v "$c" >/dev/null 2>&1 || die "Brak polecenia: $c"; }; done
MEM=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 1024); [ "$MEM" -ge 400 ] && ok "RAM: ${MEM} MB" || warn "Mało pamięci RAM (${MEM} MB): panel jest lekki, ale zalecane min. 512 MB"
mkdir -p "$(dirname "$DIR")"; FREE=$(df -Pm "$(dirname "$DIR")" | awk 'NR==2{print $4}'); [ "${FREE:-0}" -ge 300 ] && ok "Wolne miejsce: ${FREE} MB" || die "Za mało miejsca na dysku (${FREE} MB, wymagane 300 MB)"
curl -fsS --max-time 10 -o /dev/null "$BASE/api/meta" || die "Brak połączenia z serwerem licencji ($BASE). Sprawdź DNS i firewall serwera."; ok "Serwer licencji osiągalny"
if [ "$UPDATE" = 0 ] && command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$PORT\$"; then die "Port $PORT jest zajęty. Użyj innego: --port 3950"; fi
[ "$UPDATE" = 1 ] && ok "Wykryto istniejącą instalację: wykonam aktualizację (dane zostają)"
# ---------- 2. Node.js ----------
step "Node.js"
nodever() { node -v 2>/dev/null | sed 's/^v//; s/\..*//' || echo 0; }
if command -v node >/dev/null 2>&1 && [ "$(nodever)" -ge 18 ] 2>/dev/null; then ok "Node.js $(node -v)"; else
  command -v apt-get >/dev/null 2>&1 || die "Zainstaluj Node.js 18 lub nowszy i uruchom instalator ponownie."
  export DEBIAN_FRONTEND=noninteractive; apt-get update -qq >/dev/null 2>&1 || true; apt-get install -y -qq nodejs >/dev/null 2>&1 || true
  if ! command -v node >/dev/null 2>&1 || [ "$(nodever)" -lt 18 ] 2>/dev/null; then
    warn "Repozytorium systemu ma zbyt starego Node.js, dodaję oficjalne repozytorium NodeSource (22.x)"
    apt-get install -y -qq ca-certificates gnupg >/dev/null 2>&1 || true
    curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null 2>&1 || die "Nie udało się dodać repozytorium NodeSource."; apt-get install -y -qq nodejs >/dev/null 2>&1 || die "Nie udało się zainstalować Node.js."
  fi; ok "Zainstalowano Node.js $(node -v)"; fi
# ---------- 3. licencja ----------
step "Licencja"
if [ "$UPDATE" = 1 ]; then KEY="$(node -e 'console.log(require(process.argv[1]).key)' "$DIR/data/config.json")"; HOST="$(node -e 'console.log(require(process.argv[1]).host)' "$DIR/data/config.json")"; ok "Używam klucza i hosta z istniejącej konfiguracji"; else
  if [ -z "$HOST" ]; then DEF="$(curl -4fsS --max-time 5 https://api.ipify.org 2>/dev/null || hostname -I 2>/dev/null | awk '{print $1}' || true)"; HOST="$(ask "Domena lub adres IP, pod którym działa panel [${DEF}]: " "$DEF")"; fi
  HOST="$(printf '%s' "$HOST" | tr 'A-Z' 'a-z' | sed -E 's#^[a-z]+://##; s#[/?\#].*$##; s#:[0-9]+$##')"; [ -n "$HOST" ] || die "Podaj domenę lub adres IP."
  while true; do [ -n "$KEY" ] || KEY="$(ask "Klucz licencji (YDEV-XXXX-XXXX-XXXX-XXXX): ")"; KEY="$(printf '%s' "$KEY" | tr 'a-z' 'A-Z' | tr -d ' ')"
    if printf '%s' "$KEY" | grep -qE '^YDEV-[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$'; then break; fi; [ "$YES" = 1 ] && die "Zły format klucza."; warn "Zły format klucza."; KEY=""; done
  warn "Licencja zostanie przypisana do hosta: ${B}$HOST${N} (zmiana możliwa w koncie klienta, limit 3 na 30 dni)"
  [ "$YES" = 1 ] || { A="$(ask "Kontynuować? [T/n]: " "T")"; case "$A" in [Nn]*) die "Przerwano.";; esac; }
fi
NONCE="$(node -e 'process.stdout.write(require("crypto").randomBytes(8).toString("hex"))')"
RESP="$(curl -fsS --max-time 15 -X POST "$BASE/api/verify" -H 'Content-Type: application/json' -d "{\"key\":\"$KEY\",\"host\":\"$HOST\",\"nonce\":\"$NONCE\"}")" || die "Nie udało się skontaktować z serwerem licencji."
VR="$(printf '%s' "$RESP" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const j=JSON.parse(s);console.log(j.payload&&j.payload.ok?"ok "+j.payload.plan+" "+j.payload.nodes:"err "+(j.reason||"unknown"))}catch(e){console.log("err bad_response")}})')"
case "$VR" in ok*) set -- $VR; ok "Licencja poprawna: plan ${B}$2${N}, węzły: ${B}$3${N}";; err*) case "${VR#err }" in
  not_found) die "Taki klucz nie istnieje. Skopiuj go dokładnie z zakładki Konto.";; expired) die "Licencja wygasła. Odnów ją w koncie klienta.";; suspended) die "Licencja jest zawieszona. Skontaktuj się ze wsparciem.";; revoked) die "Licencja została odwołana.";;
  host_mismatch) die "Klucz jest przypisany do innego hosta. Zmień host w koncie klienta lub użyj --host.";; bad_host) die "Nieprawidłowy host.";; *) die "Licencja odrzucona: ${VR#err }";; esac;; esac
# ---------- 4. pobieranie ----------
step "Pobieranie panelu"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
curl -fsS --max-time 120 -o "$TMP/p.tgz" "$BASE/yolo-panel.tgz" || die "Nie udało się pobrać panelu."; curl -fsS --max-time 20 -o "$TMP/p.sha" "$BASE/yolo-panel.sha256" || die "Nie udało się pobrać sumy kontrolnej."
EXP="$(awk '{print $1}' "$TMP/p.sha")"; GOT="$(sha256sum "$TMP/p.tgz" | awk '{print $1}')"; [ -n "$EXP" ] && [ "$EXP" = "$GOT" ] || die "Suma kontrolna się nie zgadza: pobieranie uszkodzone lub podmienione."; ok "Pobrano i zweryfikowano sumę SHA-256"
[ "$UPDATE" = 1 ] && [ "$NOSVC" = 0 ] && systemctl stop "$SVC" 2>/dev/null || true
mkdir -p "$DIR"; tar xzf "$TMP/p.tgz" -C "$DIR" --strip-components=1 || die "Błąd rozpakowywania."; ok "Zainstalowano w $DIR"
# ---------- 5. konfiguracja ----------
step "Konfiguracja"
id yolopanel >/dev/null 2>&1 || useradd -r -M -s /usr/sbin/nologin yolopanel; mkdir -p "$DIR/data"; PASS=""
if [ "$UPDATE" = 0 ]; then
  PUBB64="$(curl -fsS "$BASE/api/meta" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(Buffer.from(JSON.parse(s).pubkey).toString("base64")))')" || die "Nie udało się pobrać klucza publicznego licencji."
  PASS="$(node -e 'process.stdout.write(require("crypto").randomBytes(12).toString("base64url"))')"
  ( cd "$DIR" && DATA_DIR="$DIR/data" YP_KEY="$KEY" YP_HOST="$HOST" YP_LIC_URL="$BASE/api/verify" YP_PUBKEY_B64="$PUBB64" YP_PORT="$PORT" YP_BIND="$BIND" YP_ADMIN_PASS="$PASS" node server.js --setup >/dev/null ) || die "Błąd zapisu konfiguracji."; ok "Zapisano konfigurację (klucz publiczny licencji, hasło administratora)"
else ok "Konfiguracja bez zmian"; fi
chown -R yolopanel:yolopanel "$DIR/data"; chmod 700 "$DIR/data"; chown -R root:root "$DIR/server.js" "$DIR/pve.js" "$DIR/lic.js" "$DIR/public" 2>/dev/null || true
cat > "$CLIBIN" <<CLI
#!/usr/bin/env bash
case "\${1:-}" in
  status) systemctl status $SVC --no-pager;; logs) journalctl -u $SVC -n \${2:-80} --no-pager;; restart) systemctl restart $SVC && echo "Zrestartowano.";;
  passwd) systemctl stop $SVC; (cd $DIR && DATA_DIR=$DIR/data runuser -u yolopanel -- node server.js --passwd); systemctl start $SVC;;
  update) YOLO_BASE="$BASE" bash <(curl -fsSL "$BASE/install.sh") --dir "$DIR" --yes;;
  uninstall) bash <(curl -fsSL $BASE/install.sh) --uninstall --dir $DIR;;
  *) echo "Użycie: yolo-panel {status|logs [n]|restart|passwd|update|uninstall}";;
esac
CLI
chmod 755 "$CLIBIN"; ok "Polecenie: yolo-panel (status, logs, restart, passwd, update, uninstall)"
# ---------- 6. usługa ----------
step "Usługa systemd"
if [ "$NOSVC" = 1 ]; then warn "Pominięto (--no-service). Uruchom ręcznie: cd $DIR && DATA_DIR=$DIR/data node server.js"; else
cat > "$UNIT" <<UNITEOF
[Unit]
Description=Yolo Panel (zarzadzanie Proxmox VE)
After=network-online.target
Wants=network-online.target

[Service]
User=yolopanel
WorkingDirectory=$DIR
Environment=DATA_DIR=$DIR/data
ExecStart=$(command -v node) $DIR/server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DIR/data

[Install]
WantedBy=multi-user.target
UNITEOF
systemctl daemon-reload && systemctl enable --now "$SVC" >/dev/null 2>&1 || die "Nie udało się uruchomić usługi (journalctl -u $SVC)."
P="$(node -e 'console.log(require(process.argv[1]).port||3940)' "$DIR/data/config.json")"; UP=0; for i in $(seq 1 20); do curl -fsS --max-time 2 "http://127.0.0.1:$P/api/ping" >/dev/null 2>&1 && { UP=1; break; }; sleep 1; done
[ "$UP" = 1 ] && ok "Panel działa (port $P)" || die "Panel nie odpowiada. Sprawdź: yolo-panel logs"; fi
# ---------- 7. podsumowanie ----------
step "Gotowe"
P="$(node -e 'console.log(require(process.argv[1]).port||3940)' "$DIR/data/config.json")"
printf "\n  ${G}${B}Yolo Panel jest zainstalowany.${N}\n\n  Adres:   ${B}http://%s:%s${N}\n" "$HOST" "$P"
[ -n "$PASS" ] && printf "  Hasło:   ${B}%s${N}   ${Y}(zapisz je teraz, nie zostanie pokazane ponownie; reset: yolo-panel passwd)${N}\n" "$PASS"
cat <<TXT

  ${B}Co dalej:${N}
  1. Zaloguj się i wejdź w zakładkę ${B}Proxmox${N}. Na hoście Proxmoxa utwórz token API:

       pveum role add YoloPanel -privs "VM.Audit VM.PowerMgmt VM.Allocate VM.Config.Disk VM.Config.CPU VM.Config.Memory VM.Config.Network VM.Config.Options Datastore.Audit Datastore.AllocateSpace Sys.Audit SDN.Use"
       pveum user add yolopanel@pve
       pveum aclmod / -user yolopanel@pve -role YoloPanel
       pveum user token add yolopanel@pve panel --privsep 0

  2. Wpisz Token ID (yolopanel@pve!panel) i sekret w panelu, pobierz odcisk certyfikatu i zapisz.
  3. ${Y}Panel działa po HTTP.${N} Przed wystawieniem do internetu umieść go za HTTPS (nginx/Caddy) albo ogranicz dostęp
     firewallem lub instalacją z opcją --bind 127.0.0.1.

TXT
