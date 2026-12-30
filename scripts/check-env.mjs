// Cek kelengkapan .env VPS tanpa menampilkan nilai rahasia.
// Pakai: node scripts/check-env.mjs [.env]
import fs from 'node:fs';
const path = process.argv[2] || '.env';
if (!fs.existsSync(path)) { console.error(`File ${path} tidak ada. Salin .env.example menjadi .env di VPS.`); process.exit(1); }
const env = {};
for (const line of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/); if (m) env[m[1]] = m[2].trim();
}
let gagal = 0;
const wajib = (k, min = 1) => {
  const ok = (env[k] || '').length >= min && !/ganti|contoh|placeholder/i.test(env[k] || '');
  console.log(`${ok ? 'OK  ' : 'GAGAL'} ${k}${ok ? '' : ' belum diisi/placeholder'}`); if (!ok) gagal++;
};
wajib('DOMAIN'); wajib('DB_PASSWORD', 12); wajib('JWT_SECRET', 32); wajib('SETUP_TOKEN', 16);
const captchaWajib = env.CAPTCHA_REQUIRED === 'true';
const captchaSiap = !!(env.CAPTCHA_SITE_KEY && env.CAPTCHA_SECRET_KEY);
console.log(`${captchaWajib && !captchaSiap ? 'GAGAL' : 'OK  '} CAPTCHA_REQUIRED=${env.CAPTCHA_REQUIRED || 'false'} kunci ${captchaSiap ? 'ada' : 'belum ada'}`);
if (captchaWajib && !captchaSiap) gagal++;
const smtpSiap = !!(env.SMTP_HOST && env.SMTP_FROM && (!env.SMTP_USER || env.SMTP_PASS));
console.log(`${smtpSiap ? 'OK  ' : 'WARN'} SMTP ${smtpSiap ? 'siap' : 'belum lengkap — email aktivasi tidak terkirim'}`);
console.log(`${env.APP_URL ? 'OK  ' : 'WARN'} APP_URL ${env.APP_URL ? 'ada' : 'belum — tautan email memakai DOMAIN'}`);
console.log(`${env.VITE_MAP_TILE_URL ? 'OK  ' : 'WARN'} VITE_MAP_TILE_URL ${env.VITE_MAP_TILE_URL ? 'ada (rebuild image setelah ubah)' : 'kosong — tile OpenStreetMap demo'}`);
console.log('INFO SAML belum diimplementasikan; env SAML tidak mengaktifkan SSO.');
process.exit(gagal ? 1 : 0);
