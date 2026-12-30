#!/usr/bin/env bash
# Backup Lockin: PostgreSQL (custom format) + uploads, checksum, retensi.
# Jalankan di VPS dari folder lockin: bash scripts/backup.sh
# Hasil di ${BACKUP_DIR:-./backups}/lockin-YYYYmmdd-HHMMSS/
# WAJIB salin keluar VPS (object storage) dan uji restore-check berkala.
set -euo pipefail
cd "$(dirname "$0")/.."
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date +%Y%m%d-%H%M%S)"
DEST="$BACKUP_DIR/lockin-$STAMP"
mkdir -p "$DEST"
echo "Backup database..."
docker compose exec -T db pg_dump -U lockin -d lockin -Fc > "$DEST/lockin.dump"
echo "Backup uploads..."
docker compose exec -T app tar -czf - -C /app uploads > "$DEST/uploads.tar.gz"
( cd "$DEST" && sha256sum lockin.dump uploads.tar.gz > SHA256SUMS )
echo "Selesai: $DEST"
ls -lh "$DEST"
# Retensi lokal saja; salinan luar VPS tetap tanggung jawab operator.
find "$BACKUP_DIR" -maxdepth 1 -type d -name 'lockin-*' -mtime +"$RETENTION_DAYS" -exec rm -rf {} +
echo "PERINGATAN: backup di VPS yang sama bukan backup aman. Salin ke object storage terpisah."
