# Lockin — HRIS & Absensi (paket VPS)

Absensi seperti HRIS pada umumnya: dashboard, karyawan, absensi **GPS + selfie**,
shift/roster fleksibel, persetujuan (cuti/lembur/sakit/koreksi/luar radius), rekap + ekspor CSV,
penggajian simulasi. Tata letak terinspirasi pola HRIS umum; logo, aset, dan data adalah dummy/original.
Seluruh tampilan dan status memakai Bahasa Indonesia (Tetap/Percobaan/Kontrak,
Menunggu/Disetujui/Ditolak, Tepat waktu/Telat/Di luar radius).

## Stack (ringan untuk ±400 karyawan)
- Frontend: React + TypeScript + Vite (build statis, disajikan backend — 1 domain)
- Backend: Node.js + Express (1 proses, hemat RAM)
- Database: PostgreSQL 16
- Deploy: Docker Compose — app + PostgreSQL + Caddy (HTTPS otomatis)
- Selfie dikompres di HP (±80–120 KB) → ±25 GB/tahun untuk 400 karyawan × 2×/hari × 26 hari.
  VPS 2 vCPU/8 GB/100 GB cukup; naik kelas bila audit wajah otomatis sinkron dibutuhkan.

## Dua mode — baca ini dulu (jujur)
| Mode | Kapan | Data |
|---|---|---|
| **Demo lokal** | Dibuka statis / `npm run dev` / `?demo`, backend tidak terdeteksi | Dummy di `localStorage` browser itu saja. Antar HP **tidak** berbagi data. |
| **Terhubung VPS** | Dibuka dari domain VPS (backend + PostgreSQL jalan) | Bersama: login lewat API, semua karyawan/shift/absensi/pengajuan/pengaturan/rekap dari server. |

Indikator mode tampil di halaman masuk dan bilah atas. Di mode VPS, kalau API gagal
tampil pesan error Bahasa Indonesia — aplikasi **tidak** diam-diam jatuh ke data lokal.

Ada juga mode uji backend tanpa database (`npm run build && npm start` tanpa `DATABASE_URL`):
data demo in-memory di server (hilang saat restart), indikatornya "Terhubung server demo".
Akun demo (`admin@` / `supervisor@` / `karyawan@contoh.id`, kata sandi demo) **hanya** ada di
mode itu; di production (`NODE_ENV=production`) server menolak jalan tanpa `DATABASE_URL`
dan `JWT_SECRET` asli, dan akun demo tidak berlaku.

## Jalan lokal (uji)
```bash
npm install
npm run dev                    # frontend demo lokal, data dummy di browser
# atau full-stack demo in-memory:
npm run build && npm start     # http://localhost:3000
```

## Deploy ke VPS + domain (paket komplit)
> Urutan aman: **persetujuan atasan/HR dulu → pilot 1 departemen → baru perluas.**
> Jangan ambil kontrak VPS panjang sebelum pilot terbukti dipakai. Data asli karyawan
> jangan dimasukkan sebelum ada persetujuan tertulis dan backup jalan.

1. Arahkan DNS domain/subdomain (mis. `absensi.perusahaan.id`) ke IP VPS (record A).
2. Di VPS (Ubuntu): pasang Docker, lalu unggah folder ini.
3. `cp .env.example .env` lalu isi `DOMAIN`, `DB_PASSWORD`, `JWT_SECRET` (acak panjang),
   `ADMIN_EMAIL`, `ADMIN_PASSWORD` (kuat, jangan dipakai di tempat lain). Jangan commit `.env`.
4. `docker compose up -d --build`
5. Buat tabel + akun admin pertama (migrate):
   `docker compose exec app npm run db:migrate`
   (container app sudah membawa `DATABASE_URL`/`ADMIN_*` dari `.env`).
6. Buka `https://DOMAIN` — Caddy mengurus sertifikat HTTPS otomatis.
   HTTPS wajib agar kamera + GPS berfungsi di browser HP.
7. Masuk sebagai admin, atur koordinat/radius kantor di Pengaturan, buat shift,
   lalu masukkan karyawan pilot. Akun login karyawan dibuat manual di tabel `users`
   (kolom `employee_id` diisi id karyawan) — pembuatan akun massal belum ada di UI.

## Backup (wajib sebelum data asli)
- Database: `docker compose exec db pg_dump -U lockin lockin > backup-$(date +%F).sql`
- Foto selfie: volume `uploads` (`docker compose cp app:/app/uploads ./backup-uploads-$(date +%F)`).
- Jadwalkan **harian** (cron) dan simpan salinan **di luar VPS** (mis. komputer kantor / cloud lain).
  Backup yang hanya ada di VPS yang sama bukan backup. Uji restore sekali sebelum pilot.

## Aturan & keamanan yang sudah diterapkan
- Di luar radius GPS **tidak ditolak otomatis**: tetap tercatat, masuk persetujuan supervisor.
- Absensi wajib login; karyawan hanya bisa absen & mengajukan untuk dirinya
  (`employee_id` diambil dari token, bukan kiriman HP). Admin/supervisor boleh untuk karyawan lain.
- Tulis karyawan/shift/pengaturan hanya admin. Supervisor: baca + memutuskan persetujuan.
  Karyawan: hanya melihat data dirinya (karyawan, absensi, pengajuan, rekap).
- Selfie wajib + GPS wajib bisa dimatikan di Pengaturan (hanya admin).
  Selfie dibatasi ≤400 KB JPEG, nama file dibuat server; foto hanya bisa dilihat
  admin/supervisor lewat endpoint bertoken (anti path traversal).
- Kata sandi disimpan ter-hash (scrypt); token sesi berlaku 1 hari.

## API ringkas (semua kecuali health & login wajib `Authorization: Bearer <token>`)
`GET /api/health` · `POST /api/auth/login` ·
`GET/POST /api/employees` · `PUT/DELETE /api/employees/:id` ·
`GET/POST /api/shifts` · `DELETE /api/shifts/:id` ·
`POST /api/attendance/clock` · `GET /api/attendance?date=&from=&to=&limit=` ·
`GET /api/attendance/selfie/:file` (admin/supervisor) ·
`GET/POST /api/requests` · `POST /api/requests/:id/decide` (`Disetujui`/`Ditolak`) ·
`GET/PUT /api/settings` · `GET /api/recap?month=YYYY-MM`

## Sisa celah sebelum pilot (jujur)
- Jalur PostgreSQL belum diuji di mesin pengembangan ini (tidak ada PostgreSQL/Docker);
  uji `db:migrate` + login + absensi sekali di VPS/staging sebelum pilot.
- Belum ada UI pembuatan akun login karyawan (massal maupun satu-satu) dan ganti kata sandi.
- Penggajian masih simulasi nominal dummy; rekap alpha belum dihitung dari jadwal
  (lembur dihitung dari pengajuan lembur yang disetujui, bukan jam).
- Belum ada audit wajah otomatis — selfie diaudit manual oleh supervisor/HR.
- Roster per tanggal (jadwal bergilir mingguan) belum ada; yang ada shift tetap per karyawan
  yang bisa diubah admin di hari yang sama.
