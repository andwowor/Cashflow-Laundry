#!/usr/bin/env bash
# Memasang Dashboard Kas Laundry + robot Smartlink di server Ubuntu 22.04/24.04 (x86_64).
# Jalankan sebagai root. Aman diulang: .env, kredensial, dan data/ yang sudah ada tidak ditimpa.
#
# Server mulai dalam MODE CEK SAJA (tidak menulis ke spreadsheet, robot hanya bisa "Cek saja").
# Port 3000 tidak dibuka ke internet; alamat publik nanti lewat Cloudflare Tunnel.
set -euo pipefail

REPO="${REPO:-https://github.com/andwowor/cashflow-laundry.git}"
CABANG="${CABANG:-claude/beautiful-bohr-8l57ky}"
AKUN=laundry
RUMAH=/home/$AKUN
APP=$RUMAH/cashflow-laundry

info() { printf '\n== %s\n' "$*"; }
gagal() { printf 'GAGAL: %s\n' "$*" >&2; exit 1; }
sebagai() { runuser -u "$AKUN" -- env HOME="$RUMAH" PATH=/usr/local/bin:/usr/bin:/bin "$@"; }

[ "$(id -u)" = 0 ] || gagal "jalankan sebagai root (sudo)."
. /etc/os-release
case "$ID $VERSION_ID" in "ubuntu 22.04" | "ubuntu 24.04") ;; *) gagal "butuh Ubuntu 22.04 atau 24.04, server ini $PRETTY_NAME." ;; esac
[ "$(dpkg --print-architecture)" = amd64 ] || gagal "Google Chrome butuh server x86_64."

export DEBIAN_FRONTEND=noninteractive
info "Paket dasar"
apt-get update -q
apt-get install -yq ca-certificates curl gnupg git ufw tzdata fonts-liberation fonts-noto-core fonts-noto-color-emoji unattended-upgrades
ln -sf /usr/share/zoneinfo/Asia/Makassar /etc/localtime
echo Asia/Makassar > /etc/timezone

install -d -m 755 /etc/apt/keyrings
if ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 20 ? 0 : 1)' 2>/dev/null; then
  info "Node.js 22"
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
  apt-get update -q && apt-get install -yq nodejs
fi
if ! command -v google-chrome-stable >/dev/null; then
  info "Google Chrome"
  curl -fsSL https://dl.google.com/linux/linux_signing_key.pub | gpg --dearmor --yes -o /etc/apt/keyrings/google-chrome.gpg
  echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list
  apt-get update -q && apt-get install -yq google-chrome-stable
fi
if ! command -v cloudflared >/dev/null; then
  info "cloudflared"
  curl -fsSL https://pkg.cloudflare.com/cloudflare-main.gpg -o /etc/apt/keyrings/cloudflare-main.gpg
  echo "deb [signed-by=/etc/apt/keyrings/cloudflare-main.gpg] https://pkg.cloudflare.com/cloudflared any main" > /etc/apt/sources.list.d/cloudflared.list
  apt-get update -q && apt-get install -yq cloudflared
fi
command -v pm2 >/dev/null || npm install -g --no-audit --no-fund pm2
# Versi dikunci: robot (src/langganan.js) diuji dengan versi ini.
CLAUDE_VERSI=2.1.358
if ! claude --version 2>/dev/null | grep -q "^$CLAUDE_VERSI "; then
  info "Claude Code (robot lewat langganan Claude)"
  npm install -g --no-audit --no-fund "@anthropic-ai/claude-code@$CLAUDE_VERSI"
fi

if [ "$(swapon --noheadings --show | wc -l)" = 0 ] && [ ! -e /swapfile ]; then
  info "Swap 2 GB (cadangan memori untuk Chrome)"
  if fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile; then
    echo "/swapfile none swap sw 0 0" >> /etc/fstab
  else
    rm -f /swapfile
    echo "Swap tidak bisa dibuat di server ini; dilanjutkan tanpa swap."
  fi
fi

info "Aplikasi"
id "$AKUN" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$AKUN"
if [ -d "$APP/.git" ]; then
  sebagai git -C "$APP" pull --ff-only origin "$CABANG"
else
  sebagai git clone --branch "$CABANG" "$REPO" "$APP"
fi
sebagai npm --prefix "$APP" ci --omit=dev --no-audit --no-fund
sebagai mkdir -p "$APP/credentials" "$APP/data"
chmod 700 "$APP/credentials" "$APP/data"
if [ ! -e "$APP/.env" ]; then
  sebagai cp "$APP/.env.example" "$APP/.env"
  # Sandi contoh ada di repo publik, jadi dikosongkan: login ditolak sampai .env asli disalin.
  sed -i 's/^DASHBOARD_PASSWORD=.*/DASHBOARD_PASSWORD=/' "$APP/.env"
fi
grep -q '^MODE_CEK_SAJA=' "$APP/.env" || printf '\n# 1 = server uji: tidak menulis data apa pun\nMODE_CEK_SAJA=1\n' >> "$APP/.env"
chmod 600 "$APP/.env"

info "Firewall: hanya SSH yang dibuka"
# Port SSH dibaca dari sesi/konfigurasi supaya akses tidak terkunci bila bukan 22.
SSH_PORT="$(sshd -T 2>/dev/null | awk '$1=="port"{print $2; exit}' || true)"
ufw allow "${SSH_PORT:-22}/tcp" >/dev/null
[ -z "${SSH_CONNECTION:-}" ] || ufw allow "$(echo "$SSH_CONNECTION" | awk '{print $4}')/tcp" >/dev/null
ufw --force enable

info "Menyalakan dashboard"
cd "$APP"
sebagai pm2 startOrRestart "$APP/deploy/vps/ecosystem.config.js" --update-env
sebagai pm2 save
pm2 startup systemd -u "$AKUN" --hp "$RUMAH" >/dev/null

info "Pemeriksaan"
for _ in $(seq 1 20); do
  curl -fsS -o /dev/null http://127.0.0.1:3000/login 2>/dev/null && OK=1 && break
  sleep 1
done
[ "${OK:-}" = 1 ] || gagal "dashboard belum menjawab. Lihat log: runuser -u $AKUN -- pm2 logs laundry --nostream"
sebagai google-chrome-stable --version
grep -q '^MODE_CEK_SAJA=1' "$APP/.env" && echo "Mode: CEK SAJA (tidak menulis data)." || echo "Mode: MENULIS DATA."
[ -s "$APP/credentials/service-account.json" ] || echo "Belum ada: kredensial Google dan .env asli (disalin di tahap berikutnya)."
echo "Selesai."
