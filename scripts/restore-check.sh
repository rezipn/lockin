#!/usr/bin/env bash
# Uji restore TANPA menimpa produksi: restore dump ke database sementara
# lockin_restore_check, hitung tabel inti, lalu hapus database sementara.
# Pakai: bash scripts/restore-check.sh backups/lockin-YYYYmmdd-HHMMSS
set -euo pipefail
cd "$(dirname "$0")/.."
SRC="${1:?Isi folder backup, contoh: backups/lockin-20261230-120000}"
[ -f "$SRC/lockin.dump" ] || { echo "lockin.dump tidak ada di $SRC"; exit 1; }
[ -f "$SRC/uploads.tar.gz" ] || { echo "uploads.tar.gz tidak ada di $SRC"; exit 1; }
if [ -f "$SRC/SHA256SUMS" ]; then ( cd "$SRC" && sha256sum -c SHA256SUMS ); fi
tar -tzf "$SRC/uploads.tar.gz" > /dev/null && echo "uploads.tar.gz terbaca."
docker compose exec -T db psql -U lockin -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS lockin_restore_check" \
  -c "CREATE DATABASE lockin_restore_check"
docker compose exec -T db pg_restore -U lockin -d lockin_restore_check --no-owner < "$SRC/lockin.dump"
docker compose exec -T db psql -U lockin -d lockin_restore_check -v ON_ERROR_STOP=1 -Atc \
  "SELECT 'employees='||count(*) FROM employees UNION ALL SELECT 'users='||count(*) FROM users UNION ALL SELECT 'attendance='||count(*) FROM attendance UNION ALL SELECT 'requests='||count(*) FROM requests"
docker compose exec -T db psql -U lockin -d postgres -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE lockin_restore_check"
echo "Restore-check LULUS. Produksi tidak diubah."
echo "Restore produksi sungguhan adalah operasi destruktif terpisah: hentikan app, backup dulu, baru pg_restore + ekstrak uploads, lalu smoke test."
