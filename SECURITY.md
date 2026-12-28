# Keamanan Lockin

## Aturan rahasia

- Nilai asli `.env` hanya ada di VPS. **Jangan commit, jangan kirim lewat
  chat/screenshot, jangan taruh di README/issues.**
- `.env.example` hanya placeholder. Variabel `VITE_*` terlihat publik di
  browser — jangan pernah isi password/secret/token server di sana.
- Data karyawan asli, ekspor Excel Talenta, backup database, dan foto selfie
  tidak boleh masuk repo GitHub. `.gitignore` + `.dockerignore` sudah
  memblokir pola file tersebut, tetapi tetap periksa `git status` sebelum push.
- Akun demo (`@contoh.id`) hanya untuk data dummy. Server produksi wajib
  `NODE_ENV=production` + `DATABASE_URL` + `JWT_SECRET` acak ≥32 karakter;
  server menolak jalan bila tidak terpenuhi.

## Repo publik vs privat

Repo ini publik agar demo GitHub Pages gratis bisa jalan: siapa pun bisa
melihat kode dan akun demo dummy. Itu aman selama tidak ada rahasia/data asli.
Bila perusahaan ingin kode tertutup, jadikan repo privat sebelum data asli
masuk dan pindahkan demo ke VPS/domain perusahaan (GitHub Pages dari repo
privat butuh paket berbayar).

## Bila rahasia terlanjur bocor

Menghapus file dari commit terbaru tidak cukup — riwayat Git tetap menyimpannya.
Segera ganti/rotasi rahasia tersebut di VPS (password DB, JWT_SECRET, captcha
secret, password admin), lalu bersihkan riwayat repo bila perlu.

## Produksi

- HTTPS lewat Caddy, database tidak dibuka ke internet, app jalan non-root.
- Password di-hash scrypt, token ditandatangani HMAC, login dibatasi rate-limit,
  captcha diverifikasi backend, header keamanan + CSP aktif.
- Backup database + folder selfie terpisah dari VPS, dan **uji restore**
  sebelum data asli masuk.
