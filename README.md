# Lockin — HRIS & Absensi (paket VPS)

Absensi seperti HRIS pada umumnya: dashboard, karyawan, absensi **GPS + selfie**,
shift/roster fleksibel, persetujuan (cuti/lembur/sakit/koreksi/luar radius), rekap + ekspor CSV,
penggajian simulasi, pengaturan akun (foto profil + ganti kata sandi + slip gaji),
info perusahaan (kuota karyawan **unlimited**, logo Jumpwin), dan peta radius GPS kantor.
Mode lokal/GitHub Pages berisi **data contoh presentasi**: Rezi (Super Admin),
Redo (Admin), dan 5 karyawan dummy, semuanya sudah aktif dan **tanpa data
absensi/pengajuan**. Server/VPS production tetap mulai kosong.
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
| **Mode lokal** | Dibuka statis / `npm run dev`, backend tidak terdeteksi | Data contoh Rezi + Redo + 5 karyawan dummy di `localStorage` browser itu saja, tanpa absensi. Antar HP **tidak** berbagi data. |
| **Terhubung VPS** | Dibuka dari domain VPS (backend + PostgreSQL jalan) | Bersama: login lewat API, semua karyawan/shift/absensi/pengajuan/pengaturan/rekap dari server. |

Indikator mode tampil di halaman masuk dan bilah atas. Di mode VPS, kalau API gagal
tampil pesan error Bahasa Indonesia — aplikasi **tidak** diam-diam jatuh ke data lokal.

Ada juga mode uji backend tanpa database (`npm run build && npm start` tanpa `DATABASE_URL`):
data kosong in-memory di server (hilang saat restart). Akun contoh hanya ada di
mode lokal/GitHub Pages; server/VPS tidak punya akun bawaan.
di production (`NODE_ENV=production`) server menolak jalan tanpa `DATABASE_URL`
dan `JWT_SECRET` asli.

## Data contoh lokal + setup pertama VPS
Di GitHub Pages/mode lokal, layar masuk menampilkan akun contoh yang sudah
aktif: Rezi `rezi@contoh.id` (Super Admin, JWN0000), Redo `redo@contoh.id`
(Admin, JWN0001), dan 5 karyawan dummy JWN0002–JWN0006. Kata sandi semua
akun contoh adalah `lockin123`; klik nama di panel data contoh untuk mengisi
email + kata sandi, centang “Saya bukan robot”, lalu Masuk. Tidak perlu
aktivasi email dan belum ada data absensi.

Di VPS production tidak ada data contoh:
1. Buka Lockin saat belum ada akun: layar **Buat Super Admin pertama** tampil.
   Di VPS production, isi juga kode `SETUP_TOKEN` dari `.env` (minimal 16 karakter acak)
   agar pengunjung pertama tidak bisa merebut Super Admin. Setelah satu akun ada,
   endpoint setup terkunci permanen.
2. Super Admin langsung masuk, lalu buat karyawan Admin + undang akunnya
   (Tambah karyawan → akses Admin). Admin membuka tautan aktivasi (72 jam),
   membuat kata sandi sendiri, lalu masuk.
3. Admin/Super Admin membuat user pertama dengan cara yang sama.
   ID karyawan terisi otomatis mulai **JWN0000** untuk Super Admin, lalu
   JWN0001, JWN0002, dan seterusnya. Saat tambah/edit karyawan, Super Admin
   dan Admin boleh mengedit nomor JWN sebelum simpan. Format wajib JWN + angka
   (spasi/huruf kecil dinormalisasi, misalnya `jwn 7` menjadi `JWN0007`).
   Nomor yang masih dipakai karyawan aktif maupun resign yang datanya masih
   tersimpan ditolak agar tidak duplikat; nomor yang benar-benar kosong,
   misalnya bekas data yang sudah dihapus, boleh dipakai lagi. Perubahan ID
   tercatat di audit log dan login memakai ID baru.
Di mode lokal/GitHub Pages tautan aktivasi hanya bekerja di browser yang sama
dan email tidak dikirim; email asli membutuhkan VPS + SMTP.

## Jalan lokal (uji)
```bash
npm install
npm run dev                    # frontend mode lokal, data contoh Rezi/Redo/5 dummy
# atau full-stack in-memory (mulai kosong):
npm run build && npm start     # http://localhost:3000
```

## Deploy ke VPS + domain (paket komplit)
> Urutan aman: **persetujuan atasan/HR dulu → pilot 1 departemen → baru perluas.**
> Jangan ambil kontrak VPS panjang sebelum pilot terbukti dipakai. Data asli karyawan
> jangan dimasukkan sebelum ada persetujuan tertulis dan backup jalan.

1. Arahkan DNS domain/subdomain (mis. `absensi.perusahaan.id`) ke IP VPS (record A).
2. Di VPS (Ubuntu): pasang Docker, lalu unggah folder ini.
3. `cp .env.example .env` lalu isi `DOMAIN`, `DB_PASSWORD`, `JWT_SECRET` (acak panjang),
   dan `SETUP_TOKEN` (acak, minimal 16 karakter). Jangan commit `.env`.
   Bila memakai captcha/peta produksi, isi kunci captcha + `VITE_MAP_TILE_URL`
   sekarang juga; `CAPTCHA_REQUIRED=true` hanya setelah site+secret key lengkap.
   Cek tanpa menampilkan rahasia: `node scripts/check-env.mjs .env`
4. `docker compose up -d --build` (migrasi skema idempoten jalan otomatis saat app start)
5. Verifikasi: `node scripts/smoke.mjs https://DOMAIN` dan
   `docker compose exec app npm run db:migrate` (aman diulang, tidak membuat akun)
6. Buka `https://DOMAIN` — Caddy mengurus sertifikat HTTPS otomatis.
   HTTPS wajib agar kamera + GPS berfungsi di browser HP.
7. Buka Lockin, buat Super Admin pertama dengan kode `SETUP_TOKEN`, atur
   koordinat/radius kantor di Pengaturan, buat Admin, lalu masukkan karyawan pilot. Akun login dibuat dari **Pengaturan → Akun Login &
   Undangan Aktivasi** (atau langkah Undang karyawan): hanya Super Admin/Admin;
   Admin hanya membuat akun Karyawan, akun Admin/Super Admin hanya oleh Super Admin.
   User menerima email tautan sekali pakai (72 jam), membuat kata sandi sendiri di HP,
   lalu langsung masuk. Email benar-benar terkirim hanya bila `APP_URL` + SMTP
   (`SMTP_HOST/PORT/SECURE/USER/PASS/FROM`) diisi di `.env` VPS; tanpa SMTP akun
   tetap pending dan UI menyatakan email belum terkirim.


## Login HP, captcha, ID/telepon, SSO, lupa kata sandi
- Tampilan masuk mengikuti pola kartu akun di HP: hanya logo Lockin asli +
  **lockin account** (tanpa logo Jumpwin di login), email/kata sandi + tombol mata, **Saya bukan robot**, tombol
  Masuk nonaktif sampai lengkap, pemisah “atau”, lalu **ID Karyawan**, **nomor
  telepon**, **SAML SSO**, dan **Lupa kata sandi**. Footer privasi/ketentuan/
  tentang akun, pilihan Bahasa Indonesia/English, dan branding Lockin terhubung.
- Login backend menerima `identifierType: email|employee|phone`. ID karyawan
  JWN dicocokkan ke `employees.nik` data yang masih tersimpan (ID sumber impor
  juga dicocokkan; ID JWN lama yang sudah diganti/dihapus tidak lagi dipakai);
  telepon dinormalisasi (`+62` = `0`) ke
  `employees.phone`. Bila ID/telepon duplikat, login ditolak agar tidak menebak akun.
- **Captcha demo jujur:** tanpa konfigurasi, checkbox “Saya bukan robot” hanya
  **simulasi tampilan**, bukan bukti anti-bot. Produksi: buat widget Cloudflare
  Turnstile (disarankan) atau Google reCAPTCHA untuk domain Lockin, isi
  `CAPTCHA_PROVIDER`, `CAPTCHA_SITE_KEY`, `CAPTCHA_SECRET_KEY`, dan
  `CAPTCHA_REQUIRED=true` di `.env` VPS. Frontend memuat widget resmi dan
  mengirim token sekali pakai; **backend** memverifikasi token + secret ke
  Cloudflare/Google sebelum memeriksa kata sandi. Secret tidak pernah ke browser.
  Bila `CAPTCHA_REQUIRED=true` tetapi key belum lengkap, login produksi ditolak
  (fail-closed), bukan diam-diam memakai simulasi.
- SAML SSO **belum diimplementasikan** dan tidak dipalsukan: mengisi env SAML saja
  tidak mengaktifkan SSO. Perlu konektor + metadata/sertifikat IdP perusahaan.
  Undangan aktivasi dan lupa kata sandi memakai token sekali pakai yang hanya
  hash-nya disimpan di database. Email dikirim via SMTP bila dikonfigurasi;
  tanpa SMTP server/UI jujur menyatakan belum terkirim. Lupa kata sandi selalu
  menjawab generik agar tidak membocorkan akun terdaftar.
- Percobaan login/reset dibatasi per IP (login 12/15 menit, reset 5/15 menit).
- **OTP email browser baru:** Super Admin mengaktifkan/menonaktifkan di
  Pengaturan → Umum & GPS dan melihat status SMTP tanpa secret. Setelah kata
  sandi benar, browser yang belum dipercaya menerima OTP 6 digit ke email akun
  via SMTP. Kode berlaku 5 menit, sekali pakai, hanya HMAC-nya disimpan,
  maksimal 5 percobaan salah dan 3 kirim ulang (jeda 60 detik). Pilihan
  “Jangan tanyakan lagi di browser ini” membuat cookie HttpOnly browser
  dipercaya 30 hari; tokennya hanya ter-hash di DB dan bisa dicabut user dari
  Pengaturan Akun atau semua user oleh Super Admin. Browser baru, incognito,
  cookie terhapus, kedaluwarsa, dicabut, atau kata sandi diganti = OTP lagi.
  Di GitHub Pages/demo tanpa SMTP email **tidak dikirim**; UI menampilkan kode
  demo berlabel “MODE DEMO · EMAIL TIDAK DIKIRIM” hanya untuk presentasi.
  Di production tanpa SMTP, login browser baru gagal tertutup dan kode tidak
  ditampilkan. `OTP_EMAIL_ENABLED=false` di `.env` hanya saklar darurat bila
  SMTP bermasalah.

## Backup & restore-check (wajib sebelum data asli)
- Backup satu paket (PostgreSQL custom-format + uploads + checksum):
  `bash scripts/backup.sh`
- Uji restore tanpa menimpa produksi (database sementara, lalu dihapus):
  `bash scripts/restore-check.sh backups/lockin-YYYYmmdd-HHMMSS`
- Jadwalkan backup **harian** (cron), salin **di luar VPS** (object storage/komputer kantor),
  dan jalankan restore-check berkala. Backup hanya di VPS yang sama bukan backup aman.
  Restore produksi sungguhan adalah operasi destruktif terpisah: backup dulu,
  hentikan app, restore, lalu smoke test — jangan lakukan tanpa persetujuan.
- Load test clock-in serentak hanya di staging data dummy:
  `LOCKIN_URL=https://staging LOCKIN_LOADTEST_TOKENS=tokens.json LOCKIN_LOADTEST_CONFIRM=staging-dummy npm run loadtest:clockin -- 50 100 200 374`
  Belum terbukti sampai dijalankan di VPS staging/PostgreSQL.

## Aturan & keamanan yang sudah diterapkan
- **3 akses:**
  | Role | Wewenang |
  |---|---|
  | **Super Admin** (`super_admin`) | Tertinggi. Seluruh request karyawan secara default diteruskan ke Super Admin untuk disetujui, kecuali ditetapkan lain pada jalur approval berdasarkan job position. Satu-satunya yang melihat gaji & pajak semua karyawan, mengubah pengaturan perusahaan dan jalur approval. Tetap bisa memutuskan pengajuan jalur jabatan. |
  | **Admin** (`admin`) | Hampir sama untuk operasional/input data: karyawan baru, saldo cuti, attendance, shift/jadwal, rekap. **Tanpa informasi gaji dan pajak** (`GET /api/payroll` → 403; menu Penggajian tampil hanya untuk Laporan Absensi/Lembur; Rincian Gaji terkunci), tanpa keputusan approval, tanpa ubah pengaturan/jalur. |
  | **User (Employee)** (`karyawan`) | ESS (Employee Self Service): absensi, pengajuan, rekap, profil, dan slip gaji **dirinya sendiri**. Bila jabatannya ditunjuk jalur approval, ia juga bisa memutuskan pengajuan yang diteruskan ke jabatannya (bukan pengajuannya sendiri). |
- **Jalur approval berdasarkan job position** (diatur Super Admin di Pengaturan /
  `PUT /api/approval-routes`): bawaan Operator→Pemimpin, Staf→Pemimpin,
  Pemimpin→Manajer; jabatan tanpa jalur (mis. Manajer) → **Super Admin (default)**.
  Setiap pengajuan menyimpan `approver_type` (`super_admin`/`job_position`) +
  `approver_position`; backend menolak keputusan dari akun yang tidak berhak (403).
- Radius absensi **ketat secara default**: posisi hanya di dalam bila
  `jarak + akurasi GPS <= radius`; akurasi wajib ≤50 m (diatur Super Admin,
  10–200 m) dan timestamp GPS tidak boleh basi >60 detik. GPS yang terlalu
  tidak akurat/basi ditolak agar diulang di area terbuka. Di luar radius ketat
  tetap tercatat dan masuk persetujuan sesuai jalur di atas. Ini memperketat
  bukti lokasi, tetapi PWA tetap tidak bisa menjamin bebas fake GPS.
- **Kalibrasi titik kantor:** Super Admin di **Pengaturan → Umum & GPS** menekan
  **Ambil titik kantor dari GPS saat ini** sambil berdiri di titik kantor.
  Lockin mengambil beberapa sampel presisi, memilih yang akurat, membuang
  outlier, menghitung rata-rata tertimbang akurasi, lalu menampilkan koordinat,
  akurasi, jumlah sampel, dan jarak dari titik lama. Titik hanya berubah setelah
  konfirmasi simpan. Di VPS tersimpan terpusat untuk semua HP; di Pages/local
  hanya browser itu. Peta Absensi tetap read-only untuk semua role.
- Absensi wajib login; karyawan hanya bisa absen & mengajukan untuk dirinya
  (`employee_id` diambil dari token, bukan kiriman HP). Super Admin/Admin boleh
  menginput untuk karyawan lain.
- Tulis karyawan (termasuk saldo cuti)/shift: Super Admin + Admin. Pengaturan &
  jalur approval: Super Admin saja. Karyawan: hanya data dirinya.
- Selfie wajib + GPS wajib bisa dimatikan di Pengaturan (hanya Super Admin).
  Selfie dibatasi ≤400 KB JPEG, nama file dibuat server; foto hanya bisa dilihat
  Super Admin/Admin lewat endpoint bertoken (anti path traversal).
- Kata sandi disimpan ter-hash (scrypt); token sesi berlaku 1 hari.
- Migrasi role lama di `db/schema.sql`: `admin` lama → `super_admin`,
  `supervisor` lama → `admin`.

## API ringkas (semua kecuali health & login wajib `Authorization: Bearer <token>`)
`GET /api/health` · `GET /api/auth/options` · `POST /api/auth/login` · `POST /api/auth/otp/verify` · `POST /api/auth/otp/resend` · `POST /api/auth/trusted-browsers/revoke` · `POST /api/auth/forgot` · `POST /api/auth/sso/start` · `GET /api/auth/me` ·
`PUT /api/auth/profile` · `PUT /api/auth/photo` · `POST /api/auth/change-password` ·
`GET/POST /api/employees` (`?semua=1` Super Admin/Admin: termasuk resign, untuk ekspor) ·
`PUT/DELETE /api/employees/:id` · `POST /api/employees/import` (massal, maks 5.000 baris) ·
`GET /api/accounts` · `POST /api/accounts/invite` · `POST /api/accounts/:id/resend` (Super Admin/Admin) · `POST /api/auth/activate` ·
`GET/POST /api/shifts` · `DELETE /api/shifts/:id` ·
`POST /api/attendance/clock` · `GET /api/attendance?date=&from=&to=&limit=` ·
`GET /api/attendance/selfie/:file` (Super Admin/Admin) ·
`GET/POST /api/requests` · `POST /api/requests/:id/decide` (`Disetujui`/`Ditolak`) ·
`GET/PUT /api/settings` (PUT Super Admin) · `GET/PUT /api/approval-routes` (PUT Super Admin) ·
`GET /api/payroll` (Super Admin semua, karyawan slip sendiri, Admin 403) · `GET /api/recap?month=YYYY-MM`

## Format semua ekspor Excel
Semua ekspor `.xlsx` Lockin (karyawan 54 kolom, laporan absensi 60 kolom,
laporan lembur 41 kolom, rincian gaji 21 kolom, cuti, prorata, PTKP,
pindah karyawan, penggajian)
memakai tabel rapi yang sama: judul 16pt tebal, subjudul/perusahaan 11pt
tebal, header navy teks putih tebal rata tengah, isi Calibri 10pt untuk
laporan lebar / 11pt untuk tabel kecil, baris selang-seling, garis tabel
tipis, lebar kolom dan tinggi baris diatur, freeze pane, AutoFilter,
gridlines disembunyikan, angka/tanggal/Rp memakai format Excel asli, dan
print setup landscape (A3 untuk laporan lebar, A4 untuk tabel kecil) dengan
fit-to-width, header/kolom identitas berulang, nomor halaman, serta print area.
Template prorata tetap CSV karena format itu yang dipakai impor prorata.

## Ekspor / impor karyawan (Excel 54 kolom) + Inbox
Format mengikuti file ekspor HRIS yang dicek 2026-12-23: 1 sheet, 54 kolom
(Employee ID … TIN), status Probation/TRAINING/Contract/Permanent, aktif =
Resign Date kosong.
- **Ekspor**: Karyawan → Ekspor → pilih filter (Aktif saja / Aktif + resign /
  Resign saja) → Oke. File `.xlsx` dibuat dan hasilnya muncul di **Inbox**
  (lonceng, kategori Pembuat Laporan) sebagai "Ekspor Karyawan Selesai"
  dengan tombol Unduh — sama seperti alur ekspor HRIS.
- **Impor**: Karyawan → Impor → pilih `.xlsx`/`.csv` → pratinjau kualitas
  (baris, aktif/resign, kolom dikenal/kosong, duplikat Employee ID/email/
  NIK KTP, data inti kurang, tanggal rusak) → mode tambah+perbarui
  berdasarkan Employee ID/ID sumber (shift & saldo cuti lama dipertahankan)
  atau tambah yang baru saja. Employee ID file lama disimpan sebagai ID sumber
  dan karyawan baru diberi ID JWN otomatis berikutnya; ID JWN yang benar-benar
  kosong dari ekspor Lockin/bekas data terhapus dipertahankan, sedangkan ID
  aktif/resign yang masih tersimpan tidak diberikan ke orang lain. Employee ID
  boleh kosong (tetap diberi JWN), tetapi impor ulang file tanpa ID tidak bisa
  dicocokkan dan bisa membuat duplikat.
  Template .xlsx tersedia di panel Impor.
- **Kolom sensitif** (NPWP, NIK KTP, bank, BPJS, PTKP/pajak, paspor):
  hanya Super Admin yang mengekspor/mengimpor/melihatnya. Admin mengekspor
  dengan kolom itu kosong dan impor Admin tidak menyimpan/menimpa nilai lama.
- Hasil ekspor tersimpan di browser (maks 10 terakhir); di mode server data
  diambil segar dari API saat ekspor. Jangan impor data asli ke demo publik
  (GitHub Pages) — data asli hanya di VPS setelah persetujuan + backup.

## Laporan Absensi (Attendance Simplify 60 kolom)
Lokasi menu: **Penggajian → Proses Penggajian → Laporan → Absensi**
(juga bisa dibuka dari Waktu → Laporan Waktu).
- Format `.xlsx`: judul, perusahaan, baris kosong, header bertingkat baris
  4–6, data mulai baris 7; 10 kolom identitas + 31 kolom tanggal + 19 total.
- Kode harian: `H` hadir, `A` absen, `LI` terlambat, `EO` pulang awal,
  `NCI` tidak check-in, `NCO` tidak check-out, `SD` sakit surat dokter,
  `RI` rawat inap, `CT` cuti tahunan, `CTAB` cuti setengah hari,
  `CKA` khitanan anak, `CKM` keluarga meninggal, `S` sakit tanpa surat.
  Kombinasi dipisah `/`, misalnya `H/LI/NCO`.
- **Cutoff:** tanggal setelah hari ini selalu kosong dan tidak dihitung absen.
  Pada hari berjalan, `A` dan `NCO` masih provisional sehingga tidak dihitung.
  Total selalu dihitung ulang dari kode harian, bukan dipercaya dari file impor.
- **Ekspor:** pilih periode/saringan → Ekspor ke Inbox → hasil muncul di
  Inbox kategori Absensi dengan tombol Unduh.
- **Impor:** Super Admin/Admin memilih `.xlsx`/`.csv` → pratinjau agregat
  (periode, karyawan, kode, sel masa depan dibersihkan, total tidak cocok) →
  Terapkan snapshot. Snapshot tersimpan di browser; jangan impor data asli ke
  demo publik. Karyawan ESS hanya melihat/mengekspor baris dirinya.
- Kalender libur bawaan demo masih terbatas; hari kerja dihitung Senin–Jumat
  dan Sabtu–Minggu sebagai day off. Master kalender perusahaan perlu diisi
  sebelum laporan dipakai untuk payroll resmi.

## Laporan Lembur (Overtime Report 41 kolom)
Lokasi menu: **Penggajian → Proses Penggajian → Laporan → Lembur**.
- Format `.xlsx`: perusahaan, judul periode, header baris 3, baris 4 kosong,
  data mulai baris 5; 8 kolom identitas + 31 durasi harian `HH:MM` +
  `Total Overtime` + `Total Payment`, lalu baris total.
- Total lembur selalu dihitung ulang dari durasi harian. Tanggal setelah
  cutoff kosong dan tidak dihitung.
- **Ekspor:** pilih periode/saringan → Ekspor ke Inbox → hasil muncul di
  Inbox kategori Lembur dengan tombol Unduh.
- **Impor:** Super Admin/Admin memilih `.xlsx`/`.csv` → pratinjau agregat
  (periode, karyawan, total jam, sel masa depan dibersihkan, total tidak
  cocok) → Terapkan snapshot. Jangan impor data asli ke demo publik.
- `Total Payment` adalah nominal gaji: Admin hanya melihat/mengekspor jam
  lembur dengan kolom pembayaran dikosongkan dan impor Admin tidak menyimpan
  nominal. Karyawan ESS hanya melihat/mengekspor baris dirinya. Pembayaran
  demo memakai tarif simulasi, bukan hitungan payroll resmi.

## Laporan Rincian Gaji (Salary Detail 21 kolom)
Lokasi menu: **Penggajian → Proses Penggajian → Laporan → Rincian Gaji**.
- Format `.xlsx`: perusahaan, `Salary Report MM YYYY`, header bertingkat
  baris 3–4 (`Allowance` 4 komponen, `Deduction` 6 komponen), data mulai
  baris 5, baris `GRAND TOTAL`; 5 identitas + Basic Salary + tunjangan +
  Total Allowance + potongan + Total Deduction + Take Home Pay +
  Bank Account + Bank Account Holder.
- Total Allowance, Total Deduction, dan Take Home Pay selalu dihitung
  ulang dari komponen; total kosong/tidak cocok di file impor dilaporkan
  sebagai hitungan agregat di pratinjau (tanpa nominal individu).
- **Ekspor:** pilih periode/saringan → Ekspor ke Inbox → hasil muncul di
  Inbox kategori Penggajian dengan tombol Unduh. Hasil ekspor gaji tidak
  disimpan ke localStorage, hanya sesi browser berjalan.
- **Impor:** hanya Super Admin; pratinjau agregat → Terapkan snapshot.
  Snapshot hanya di memori sesi (hilang saat keluar/muat ulang), tidak
  menetap di browser. Jangan impor data asli ke demo publik.
- **Akses:** Super Admin semua karyawan; karyawan ESS hanya baris dirinya;
  Admin terkunci penuh — tidak membuka, mengekspor, atau mengimpor
  rincian gaji. Komponen BPJS/JHT/PPh 21 demo adalah simulasi, bukan
  hitungan payroll resmi.

## Cuti tahunan prorata
- Sebelum genap 1 tahun: kuota **0**.
- Tahun genap 1 tahun: kuota prorata bulan genap s.d. Desember inklusif,
  aktif **tepat pada tanggal genap 1 tahun** (bukan awal bulan itu).
  Contoh: masuk Februari 2026 → Feb–Des 2027 kuota **11**; April 2026 → **9**;
  Oktober 2026 → **3**.
- Januari tahun berikutnya: kuota normal **12** (atau nilai Pengaturan).
- Sisa tahun berjalan **tidak carry-over** sampai HR memutuskan aturan lain.
  Pengajuan melebihi sisa / sebelum tanggal genap ditolak frontend + backend.

## Sisa celah sebelum pilot (jujur)
- Jalur PostgreSQL belum diuji di mesin pengembangan ini (tidak ada PostgreSQL/Docker);
  uji `db:migrate` + login + absensi sekali di VPS/staging sebelum pilot.
- UI pembuatan akun + undangan aktivasi sudah ada (Super Admin/Admin, Admin hanya
  Karyawan); pembuatan massal belum ada. Email asli tetap butuh SMTP VPS.
- Profil/payroll component/transaksi & blokir cuti/berkas/aset/lampiran pengajuan/
  edit absensi/audit/master/libur/pengumuman tersimpan backend/PostgreSQL di VPS;
  mode lokal/GitHub Pages tetap per-browser dan lampiran hanya nama file.
- Penggajian masih simulasi nominal dummy; rekap alpha belum dihitung dari jadwal.
  Lembur dihitung otomatis dari clock out user setelah jam pulang shift (Admin
  tidak input durasi manual); potongan telat dihitung dari awal jam masuk shift.
- Belum ada audit wajah otomatis — selfie diaudit manual oleh Super Admin/Admin.
- Roster per tanggal sudah ada untuk shift efektif/libur-ganti hari, tetapi
  pola bergilir mingguan otomatis dan split-shift (dua sesi masuk/pulang dalam
  sehari) belum ada; keputusan HR tetap diperlukan untuk pola tersebut.

## Revisi karyawan/resign, absensi, lembur, cuti, BPJS
- **Karyawan** punya menu **Aksi** per baris: Lihat profil, Ubah data,
  **Resign…** (status berubah, tanggal + alasan tersimpan, data & riwayat
  tetap ada di chip **Data Resign**, bisa Aktifkan kembali), dan
  **Hapus karyawan…** (hilang dari daftar, bukan resign). Pengunduran diri
  massal juga menyimpan tanggal efektif + alasan.
- **Absensi:** kartu statistik Hadir/Telat/**Belum clock in** bisa diklik;
  klik Belum clock in menampilkan semua user yang belum absen pada tanggal itu.
- **Telat:** **Toleransi keterlambatan (menit)** diatur Super Admin di
  **Pengaturan → Umum & GPS**, default **5 menit** untuk semua shift.
  Masuk dalam toleransi = Tepat waktu tanpa potongan; lewat toleransi =
  Telat (status, kode LI, statistik, rekap) dan menit potongan dihitung
  dari awal jam masuk shift (tab Potongan + Rincian Gaji; tarif per menit
  diatur Super Admin).
- **Shift OFF + roster:** pilihan **OFF — Libur** berwarna merah tersedia di
  Edit Absensi, Shift & Jadwal (roster per tanggal), tambah/ubah/pindah karyawan,
  pengajuan ganti shift, profil, Absensi, dan laporan. OFF adalah shift sistem
  tanpa jam kerja (tidak bisa dibuat ulang/dihapus), tidak dihitung hadir, telat,
  alpha, atau lembur, dan clock in pada OFF ditolak dengan pesan jelas. Bila
  karyawan sudah clock in sebelum roster diubah ke OFF, clock out penutup tetap
  boleh. Urutan shift efektif: Edit Absensi tanggal itu → roster tanggal itu →
  shift bawaan karyawan. Pengajuan ganti shift yang disetujui menulis roster.
- **Lembur:** otomatis dari clock out user sendiri setelah jam pulang shift;
  Admin tidak bisa input durasi lembur (form, Edit Absensi, dan API menolak).
  Tampilan user mengikuti jam clock out yang dia input. Tarif per jam diatur
  Super Admin (simulasi).
- **Cuti tahunan:** kuota 12 hari/tahun (diatur Super Admin), saldo tampil di
  daftar karyawan & form pengajuan, pengajuan melebihi saldo ditolak, dan
  saldo berkurang sekali saat disetujui (lokal + server + PostgreSQL).
- **Onboarding & Offboarding:** menu **Karyawan → Onboarding** (checklist
  karyawan aktif/baru masuk: data & dokumen, akun aktivasi, shift, atasan/
  jalur approval, orientasi, aset/seragam/APD, BPJS & data penggajian) dan
  **Karyawan → Offboarding** (khusus karyawan resign: tanggal & alasan,
  serah terima, pengembalian aset, akun dinonaktifkan, gaji terakhir & BPJS
  dicek Super Admin, dokumen keluar, arsip data). Terhubung ke data karyawan
  yang sama — karyawan baru otomatis masuk Onboarding, yang diproses Resign
  otomatis masuk Offboarding, yang diaktifkan kembali keluar dari
  Offboarding. Progres + catatan per karyawan; mode lokal tersimpan di
  browser, server/VPS di PostgreSQL (`employee_checklists`, hanya
  Super Admin/Admin; API menolak Onboarding untuk resign dan sebaliknya).
- **BPJS otomatis dari gaji pokok saja:** tunjangan tidak masuk dasar BPJS.
  Kesehatan total 5% dari gaji pokok (plafon dasar Rp12 jt): karyawan 1%
  memotong gaji dan perusahaan 4% tampil di slip gaji HP user sebagai
  informasi, tidak mengurangi gaji bersih. JHT karyawan 2% gaji pokok dan
  Jaminan Pensiun karyawan 1% gaji pokok (plafon Rp10.547.400). Slip ESS
  menampilkan pendapatan, potongan karyawan, dan iuran perusahaan terpisah.
  Tetap simulasi, bukan payroll resmi.
