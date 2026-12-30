#!/usr/bin/env bash
# Menghubungkan robot di server ke langganan Claude pemilik (tanpa biaya API).
# Jalankan sebagai root di server, lewat terminal interaktif. Login terjadi di halaman resmi Claude;
# token hanya disimpan di .env server dan tidak ditampilkan lagi oleh skrip ini.
set -euo pipefail
AKUN=laundry
RUMAH=/home/$AKUN
APP=$RUMAH/cashflow-laundry
gagal() { printf '\nGAGAL: %s\n' "$*" >&2; exit 1; }
sebagai() { runuser -u "$AKUN" -- env -u ANTHROPIC_API_KEY HOME="$RUMAH" PATH=/usr/local/bin:/usr/bin:/bin TERM="${TERM:-xterm-256color}" "$@"; }

[ "$(id -u)" = 0 ] || gagal "jalankan sebagai root."
[ -t 0 ] || gagal "butuh terminal interaktif (pakai ssh -t)."
command -v claude >/dev/null || gagal "Claude Code belum terpasang. Jalankan deploy/vps/pasang.sh dulu."
[ -f "$APP/.env" ] || gagal "$APP/.env tidak ada."

cd "$RUMAH"
echo "1) Buka alamat yang muncul di browser, setujui, lalu tempel kodenya di sini."
sebagai claude setup-token
echo
echo "2) Salin token di atas (diawali sk-ant-oat), tempel di sini, lalu Enter. Token tidak akan terlihat."
read -rs TOKEN
TOKEN="$(printf '%s' "$TOKEN" | tr -d '[:space:]')"
[[ "$TOKEN" =~ ^sk-ant-oat[A-Za-z0-9_-]+$ ]] || gagal "itu bukan token langganan (harus diawali sk-ant-oat). .env tidak diubah."

echo "Menguji token..."
UJI="$(cd /tmp && CLAUDE_CODE_OAUTH_TOKEN="$TOKEN" sebagai claude -p --model claude-sonnet-5-5 --tools "" --setting-sources "" --strict-mcp-config --no-session-persistence "Balas satu kata: OK" </dev/null 2>&1)" ||
  gagal "token ditolak: $(printf '%s' "$UJI" | head -c 300). .env tidak diubah."

SEMENTARA="$(mktemp "$APP/.env.XXXXXX")"
grep -v '^CLAUDE_CODE_OAUTH_TOKEN=' "$APP/.env" > "$SEMENTARA" || true
printf '\nCLAUDE_CODE_OAUTH_TOKEN=%s\n' "$TOKEN" >> "$SEMENTARA"
chown "$AKUN:$AKUN" "$SEMENTARA"
chmod 600 "$SEMENTARA"
mv "$SEMENTARA" "$APP/.env"
sebagai pm2 restart laundry >/dev/null
echo "BERHASIL: robot di server sekarang memakai langganan Claude. Jendela Terminal ini boleh ditutup."
