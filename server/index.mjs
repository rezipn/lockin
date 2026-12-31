// Lockin backend — ringan: Express + PostgreSQL, jalan di 1 VPS.
// Tanpa DATABASE_URL: mode demo in-memory (data hilang saat restart, akun demo saja).
// Mode demo TIDAK boleh jadi jalur production: NODE_ENV=production wajib DATABASE_URL + JWT_SECRET asli.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(root, 'uploads'));
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const PRODUKSI_LIKE = process.env.NODE_ENV === 'production' || Boolean(process.env.DATABASE_URL || process.env.DOMAIN);
if (PRODUKSI_LIKE && (!process.env.DATABASE_URL || SECRET === 'dev-only-change-me' || SECRET.length < 32)) {
  console.error('Production wajib DATABASE_URL dan JWT_SECRET acak minimal 32 karakter di .env. Berhenti.');
  process.exit(1);
}
// Fail-closed: server dengan DOMAIN perusahaan tidak boleh diam-diam jalan
// sebagai demo in-memory (akun demo) hanya karena DATABASE_URL lupa diisi.
if (!process.env.DATABASE_URL && process.env.DOMAIN && process.env.ALLOW_DEMO_SERVER !== 'true') {
  console.error('DOMAIN terisi tetapi DATABASE_URL kosong. Isi .env produksi, atau set ALLOW_DEMO_SERVER=true khusus demo. Berhenti.');
  process.exit(1);
}

let pool = null;
if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: Number(process.env.DB_POOL_MAX||10), connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000, statement_timeout: 15000 });
}

// ---------- util ----------
const hashPw = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
const verifyPw = (pw, stored) => {
  try {
    const [salt, h] = String(stored).split(':');
    const calc = crypto.scryptSync(pw || '', salt, 64).toString('hex');
    return h.length === calc.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(calc));
  } catch { return false; }
};
const verifyPwAsync = (pw, stored) => new Promise((resolve) => {
  try { const [salt,h]=String(stored).split(':');
    crypto.scrypt(pw||'',salt,64,(e,calc)=>resolve(!e && h.length===calc.toString('hex').length && crypto.timingSafeEqual(Buffer.from(h),Buffer.from(calc.toString('hex')))));
  } catch { resolve(false); }
});
const sign = (obj) => {
  const b = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
};
const auth = async (req, res, next) => {
  const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!t) return res.status(401).json({ error: 'Silakan masuk dulu (token wajib).' });
  const [b, sig] = t.split('.');
  const sigBenar = b ? crypto.createHmac('sha256', SECRET).update(b).digest('base64url') : '';
  if (!b || !sig || sig.length !== sigBenar.length ||
      !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sigBenar)))
    return res.status(401).json({ error: 'Token tidak valid, silakan masuk lagi.' });
  let klaim;
  try { klaim = JSON.parse(Buffer.from(b, 'base64url').toString()); }
  catch { return res.status(401).json({ error: 'Token tidak valid, silakan masuk lagi.' }); }
  if (!klaim.exp || klaim.exp < Date.now()) return res.status(401).json({ error: 'Sesi kedaluwarsa, silakan masuk lagi.' });
  try {
    // Role/status selalu dibaca ulang: akun dinonaktifkan, role berubah, atau
    // kata sandi diganti (token_version naik) langsung membatalkan sesi lama.
    let u = null;
    if (!pool) u = demo.users.find((x) => x.id === klaim.id);
    else u = (await pool.query(
      `SELECT u.id,u.email,u.name,u.role,u.employee_id,u.photo,u.password_changed_at,
              u.activated_at,u.token_version,u.disabled_at,e.active AS employee_active,e.status AS employee_status
       FROM users u LEFT JOIN employees e ON e.id=u.employee_id WHERE u.id=$1`, [klaim.id])).rows[0];
    if (!u || !u.activated_at || u.disabled_at || Number(u.token_version||0) !== Number(klaim.tv||0) ||
        (u.employee_id && u.employee_active === false))
      return res.status(401).json({ error: 'Sesi tidak berlaku lagi, silakan masuk lagi.' });
    req.user = { id:u.id, email:u.email, name:u.name, role:u.role==='supervisor'?'admin':u.role,
      employee_id:u.employee_id ?? null, photo:u.photo||null,
      password_changed_at:u.password_changed_at||null, tv:Number(u.token_version||0) };
  } catch (e) { console.error(e); return res.status(503).json({ error: 'Server sedang bermasalah. Coba lagi.' }); }
  if (!ROLE_VALID.includes(req.user.role)) return res.status(401).json({ error: 'Role akun tidak dikenal, silakan masuk lagi.' });
  next();
};
const hanya = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Akun Anda tidak punya izin untuk aksi ini.' });
const buatTokenSesi = (user) => sign({ id:user.id, name:user.name, role:user.role, email:user.email,
  employee_id:user.employee_id ?? null,
  password_changed_at:user.password_changed_at||null, tv:Number(user.token_version ?? user.tv ?? 0),
  exp: Date.now() + 864e5 });
const bungkus = (fn) => (req, res) => fn(req, res).catch((e) => {
  if (e.code === '23505') return res.status(409).json({ error: 'Data sudah ada (NIK/nama shift/email duplikat).' });
  if (e.code === '23503') return res.status(400).json({ error: 'Data terkait tidak ditemukan.' });
  console.error(e);
  res.status(500).json({ error: 'Terjadi kesalahan di server. Coba lagi.' });
});
const distM = (a, b, c, d) => {
  const R = 6371000, t = (x) => x * Math.PI / 180;
  const h = Math.sin(t(c - a) / 2) ** 2 + Math.cos(t(a)) * Math.cos(t(c)) * Math.sin(t(d - b) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
};
const teks = (v, maks = 120) => (typeof v === 'string' ? v.trim().slice(0, maks) : '');
const STATUS_KARYAWAN = ['Tetap', 'Percobaan', 'Kontrak', 'Pelatihan', 'Resign'];
const JENIS_PENGAJUAN = ['Cuti', 'Lembur', 'Sakit', 'Koreksi Absensi', 'Izin', 'Reimbursement', 'Ganti Shift', 'Perubahan Data', 'Pinjaman'];
const hariIni = () => new Date().toLocaleDateString('sv-SE', { timeZone: process.env.TZ || 'Asia/Jakarta' });
// 3 akses Lockin: super_admin (tertinggi, approval default + gaji/pajak),
// admin (input data karyawan/saldo cuti/absensi, TANPA gaji & pajak, tanpa approval),
// karyawan = User/Employee dengan ESS (data & slip gaji sendiri; bisa jadi approver
// bila jabatan/job position-nya ditunjuk jalur approval).
const ZONA = process.env.TZ || 'Asia/Jakarta';
const jamZona = (v) => new Intl.DateTimeFormat('en-GB',{timeZone:ZONA,hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(v)).slice(0,5);
const tanggalZona = (v) => new Intl.DateTimeFormat('sv-SE',{timeZone:ZONA}).format(new Date(v));
const ROLE_VALID = ['super_admin', 'admin', 'karyawan'];
const JABATAN = ['Operator', 'Staf', 'Pemimpin', 'Manajer'];
// Jalur approval berdasarkan job position pemohon. Jabatan yang tidak ada di peta
// (mis. Manajer) -> default ke Super Admin.
const RUTE_DEFAULT = { Operator: 'Pemimpin', Staf: 'Pemimpin', Pemimpin: 'Manajer' };
const ruteUntuk = (jabatan, rute) => {
  const tujuan = (rute || RUTE_DEFAULT)[jabatan];
  return tujuan && JABATAN.includes(tujuan)
    ? { approver_type: 'job_position', approver_position: tujuan }
    : { approver_type: 'super_admin', approver_position: null };
};

// ---------- server tanpa database: mulai kosong ----------
// Tidak ada karyawan, absensi, pengajuan, atau akun dummy. Shift dan jalur
// approval hanya konfigurasi awal. Data mode ini hilang saat server restart.
const demo = {
  seq: 1000,
  employees: [],
  shifts: [
    { id: 1, name: 'Pagi', start_time: '07:00', end_time: '15:00', grace_minutes: 10, is_off: false },
    { id: 2, name: 'Siang', start_time: '15:00', end_time: '23:00', grace_minutes: 10, is_off: false },
    { id: 3, name: 'Malam', start_time: '23:00', end_time: '07:00', grace_minutes: 10, is_off: false },
    { id: 4, name: 'Kantor', start_time: '08:00', end_time: '17:00', grace_minutes: 15, is_off: false },
    { id: 5, name: 'OFF', start_time: null, end_time: null, grace_minutes: 0, is_off: true },
  ],
  attendance: [],
  requests: [],
  approvalRoutes: { ...RUTE_DEFAULT },
  settings: { company: 'PT Jumpwin Sports Indonesia', lat: -6.9667, lng: 110.4167, radius: 200, gpsAccuracyMax: 50, radiusStrict: true, selfie: true, gps: true, quota: 'unlimited', toleransiTelatMenit: 5, otpEmailEnabled: true },
  accountTokens: [], otpChallenges: [], trustedBrowsers: [],
  users: [],
  checklists: {}, records: {}, audit: [], files: [], // domain workspace + audit + berkas
  nextEmployeeCode: 0,
};

// ID karyawan selalu JWN + angka mulai 0 (JWN0000, JWN0001, …). Form tambah
// mengisinya otomatis, tetapi Super Admin/Admin boleh mengeditnya sebelum
// simpan dan saat edit data. Server menormalisasi spasi/huruf kecil dan
// menolak nomor yang masih dipakai karyawan aktif maupun resign yang datanya
// masih tersimpan (active=true). Nomor data terhapus (active=false) kosong
// dan boleh dipakai lagi. ID sumber impor disimpan di source_employee_id
// supaya impor ulang memperbarui orang yang sama tanpa duplikat.
const formatIdKaryawan = (n) => 'JWN' + String(Math.max(0, Math.floor(n))).padStart(4, '0');
const nomorIdKaryawan = (v) => {
  const m = String(v || '').replace(/\s+/g, '').toUpperCase().match(/^JWN(\d+)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
};
const normalisasiIdKaryawan = (v) => {
  const n = nomorIdKaryawan(v);
  return n == null ? null : formatIdKaryawan(n);
};
const pesanIdBentrok = (nik, bentrok) =>
  `ID karyawan ${nik} sudah dipakai oleh ${bentrok?.name || 'karyawan lain'}${bentrok?.status === 'Resign' || bentrok?.resign_date ? ' (data resign masih tersimpan)' : ''}. Pilih nomor JWN yang kosong.`;
const validasiIdKaryawan = (v, daftar = [], abaikanId = null) => {
  const nik = normalisasiIdKaryawan(v);
  if (!nik) return { error: 'Format ID karyawan harus JWN diikuti angka, contoh JWN0007.' };
  const bentrok = daftar.find((e) => e?.active !== false && Number(e?.id) !== Number(abaikanId)
    && normalisasiIdKaryawan(e?.nik) === nik);
  return bentrok ? { error: pesanIdBentrok(nik, bentrok) } : { nik };
};
const nomorIdBerikutnyaDari = (rows, mulai = 0) => Math.max(0, Math.floor(mulai) || 0,
  ...rows.map((e) => { const n = nomorIdKaryawan(e?.nik); return n == null ? 0 : n + 1; }));
function alokasiIdDemo() {
  const nomor = nomorIdBerikutnyaDari(demo.employees, demo.nextEmployeeCode || 0);
  demo.nextEmployeeCode = nomor + 1;
  return formatIdKaryawan(nomor);
}
// Alokasi PostgreSQL wajib di dalam transaksi pemanggil. Advisory lock yang
// sama untuk setup/tambah/edit/impor mencegah dua permintaan mendapat nomor
// sama; counter memberi saran otomatis berikutnya, sedangkan nomor kosong
// bekas data terhapus tetap boleh dipilih manual oleh Super Admin/Admin.
async function kunciDanBacaNomorId(client) {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('lockin-employee-code'))");
  const { rows } = await client.query(
    `SELECT COALESCE((SELECT (value #>> '{}')::bigint FROM settings WHERE key='employee_code_next'),0) AS counter,
            COALESCE((SELECT MAX(substring(nik FROM 4)::bigint)+1 FROM employees WHERE nik ~ '^JWN[0-9]+$'),0) AS dari_data`);
  return Math.max(Number(rows[0].counter || 0), Number(rows[0].dari_data || 0));
}
async function simpanNomorIdBerikutnya(client, nomor) {
  await client.query(
    `INSERT INTO settings(key,value) VALUES('employee_code_next', to_jsonb($1::bigint))
     ON CONFLICT(key) DO UPDATE SET value=to_jsonb(GREATEST((settings.value #>> '{}')::bigint,$1::bigint))`,
    [nomor]);
}

// ---------- akses data (PostgreSQL / demo) ----------
const SETTINGS_AWAL = {
  company: 'PT Jumpwin Sports Indonesia', lat: -6.9667, lng: 110.4167, radius: 200, gpsAccuracyMax: 50, radiusStrict: true, selfie: true, gps: true,
  industry: 'Manufaktur garmen', company_email: '', company_phone: '',
  address: '', npwp: '', signature: '', quota: 'unlimited', toleransiTelatMenit: 5, otpEmailEnabled: true,
};
async function ambilSettings() {
  if (!pool) return { ...SETTINGS_AWAL, ...demo.settings };
  const { rows } = await pool.query("SELECT value FROM settings WHERE key='office'");
  return { ...SETTINGS_AWAL, ...(rows[0]?.value || {}) };
}
async function ambilKaryawan(id) {
  if (!pool) return demo.employees.find((e) => e.id === Number(id) && e.active) || null;
  const { rows } = await pool.query('SELECT * FROM employees WHERE id=$1 AND active', [id]);
  return rows[0] || null;
}
const SHIFT_OFF = { id: 5, name: 'OFF', start_time: null, end_time: null, grace_minutes: 0, is_off: true };
const shiftOff = (x) => !!x && (x.is_off === true || x.isOff === true ||
  String(x.name || x || '').trim().toUpperCase() === 'OFF');
const normalisasiShift = (x) => shiftOff(x) ? { ...SHIFT_OFF, id: x.id || SHIFT_OFF.id } : { ...x, is_off: false };
const pastikanShiftOff = (daftar = []) => {
  const bersih = (daftar || []).filter(Boolean).map(normalisasiShift);
  const off = bersih.find(shiftOff) || SHIFT_OFF;
  return [...bersih.filter((x) => !shiftOff(x)), off];
};
async function ambilSemuaShift() {
  if (!pool) return pastikanShiftOff(demo.shifts);
  const { rows } = await pool.query('SELECT * FROM shifts ORDER BY is_off, start_time NULLS LAST, name');
  return pastikanShiftOff(rows);
}
async function ambilShift(nama) {
  if (String(nama || '').trim().toUpperCase() === 'OFF') {
    if (!pool) return demo.shifts.find(shiftOff) || SHIFT_OFF;
    const { rows } = await pool.query("SELECT * FROM shifts WHERE upper(name)='OFF' OR is_off=true LIMIT 1");
    return normalisasiShift(rows[0] || SHIFT_OFF);
  }
  if (!pool) return demo.shifts.find((s) => s.name === nama) || null;
  const { rows } = await pool.query('SELECT * FROM shifts WHERE name=$1', [nama]);
  return rows[0] ? normalisasiShift(rows[0]) : null;
}
async function namaShiftEfektif(emp, date) {
  const edits = await ambilRecords('attendance_edits');
  const ed = edits.find((r) => r.record_key === `${emp.id}|${date}`)?.payload;
  if (ed?.shift) return ed.shift;
  const roster = await ambilRecords('roster_shifts');
  const r = roster.find((x) => x.record_key === `${emp.id}_${date}`)?.payload;
  return r?.shift || emp.shift_name || 'Pagi';
}
async function shiftEfektif(emp, date) {
  return (await ambilShift(await namaShiftEfektif(emp, date))) || SHIFT_OFF;
}
function petaShiftEfektif(emp, edits, roster) {
  return (date) => edits.get(`${emp.id}|${date}`)?.shift ||
    roster.get(`${emp.id}_${date}`)?.shift || emp.shift_name || 'Pagi';
}

async function ambilRute() {
  if (!pool) return { ...demo.approvalRoutes };
  const { rows } = await pool.query("SELECT value FROM settings WHERE key='approval_routes'");
  return rows[0]?.value || { ...RUTE_DEFAULT };
}
// Karyawan yang terhubung ke akun login (untuk ESS + approver berdasarkan jabatan).
async function karyawanSaya(user) {
  if (!user?.employee_id) return null;
  return ambilKaryawan(user.employee_id);
}
// Siapa boleh memutuskan pengajuan ini?
// Super Admin: semua (tertinggi, termasuk jalur jabatan). Admin: tidak (input data saja).
// Karyawan: hanya bila jabatannya ditunjuk jalur approval dan bukan pengajuannya sendiri.
async function bolehMemutuskan(user, r) {
  if (user.role === 'super_admin') return true;
  if (user.role !== 'karyawan' || r.approver_type !== 'job_position') return false;
  if (Number(r.employee_id) === Number(user.employee_id)) return false;
  const saya = await karyawanSaya(user);
  return !!saya && saya.level === r.approver_position;
}


// ---------- records workspace + audit (pengganti localStorage di VPS) ----------
// Domain fleksibel untuk form profil/transaksi/master yang bentuknya JSON,
// tetapi tetap di PostgreSQL dengan filter employee_id + aturan role server.
const DOMAIN_RECORD = ['leave_transactions','leave_blocks','holidays','master_items','transfers',
  'prorate_rows','ptkp','profile_sections','employee_assets','data_changes','attendance_edits',
  'payroll_components','leave_policies','roster_shifts','announcements'];
const recordKeyValid = (v) => /^[A-Za-z0-9:_-]{1,120}$/.test(String(v||''));
function bolehBacaRecord(user, domain, row) {
  if (user.role === 'super_admin') return true;
  if (domain === 'ptkp' || domain === 'prorate_rows') return false;
  if (domain === 'payroll_components') return user.role === 'karyawan' && Number(row.employee_id) === Number(user.employee_id);
  if (domain === 'profile_sections' && String(row.record_key).endsWith(':payrollinfo'))
    return user.role === 'karyawan' && Number(row.employee_id) === Number(user.employee_id);
  if (user.role === 'admin') return true;
  if (['leave_blocks','holidays','master_items','leave_policies'].includes(domain)) return true;
  return Number(row.employee_id) === Number(user.employee_id);
}
function bolehTulisRecord(user, domain, employeeId, key) {
  if (user.role === 'super_admin') return true;
  if (['ptkp','prorate_rows','payroll_components'].includes(domain)) return false;
  if (domain === 'profile_sections' && String(key).endsWith(':payrollinfo')) return false;
  if (user.role === 'admin') return true;
  return domain === 'data_changes' && Number(employeeId) === Number(user.employee_id);
}
async function ambilRecords(domain) {
  if (!pool) return Object.values(demo.records[domain] || {});
  const { rows } = await pool.query(
    'SELECT domain,record_key,employee_id,payload,updated_at FROM lockin_records WHERE domain=$1 ORDER BY updated_at DESC', [domain]);
  return rows;
}
async function simpanRecord(domain, key, employeeId, payload, user, client = pool) {
  const row = { domain, record_key:String(key), employee_id:employeeId ?? null,
    payload: payload && typeof payload === 'object' ? payload : {}, updated_at:new Date().toISOString() };
  if (!pool) { (demo.records[domain] ||= {})[row.record_key] = row; return row; }
  const { rows } = await client.query(
    `INSERT INTO lockin_records(domain,record_key,employee_id,payload,updated_by,updated_at)
     VALUES($1,$2,$3,$4::jsonb,$5,now())
     ON CONFLICT(domain,record_key) DO UPDATE SET employee_id=EXCLUDED.employee_id,
       payload=EXCLUDED.payload, updated_by=EXCLUDED.updated_by, updated_at=now()
     RETURNING domain,record_key,employee_id,payload,updated_at`,
    [domain,row.record_key,row.employee_id,JSON.stringify(row.payload),user?.id||null]);
  return rows[0];
}
async function hapusRecord(domain, key) {
  if (!pool) { const ada = !!demo.records[domain]?.[key]; if (ada) delete demo.records[domain][key]; return ada; }
  const { rowCount } = await pool.query('DELETE FROM lockin_records WHERE domain=$1 AND record_key=$2', [domain,key]);
  return rowCount > 0;
}
async function catatAudit(user, action, entity='', entityId='', employeeId=null, detail={}, client=pool) {
  const row = { id: pool ? undefined : ++demo.seq, actor_user_id:user?.id||null,
    actor_name:user?.name||'', actor_role:user?.role||'', action, entity,
    entity_id:String(entityId??''), employee_id:employeeId??null, detail:detail||{},
    created_at:new Date().toISOString() };
  try {
    if (!pool) { demo.audit.unshift(row); demo.audit = demo.audit.slice(0,1000); }
    else await client.query(
      `INSERT INTO audit_log(actor_user_id,actor_name,actor_role,action,entity,entity_id,employee_id,detail)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,
      [row.actor_user_id,row.actor_name,row.actor_role,action,entity,row.entity_id,row.employee_id,JSON.stringify(row.detail)]);
  } catch (e) { if (client !== pool) throw e; console.error('Audit gagal:', e?.message||e); }
  return row;
}
const blokirCutiBentrok = async (employeeId, policy, start, end) => {
  const rows = await ambilRecords('leave_blocks');
  const emp = await ambilKaryawan(employeeId);
  return rows.map((r)=>r.payload).find((b)=> b?.active && b.start <= end && b.end >= start &&
    (!b.policy || b.policy === 'Semua kebijakan' || b.policy === policy) &&
    (!b.scope || ['Semua karyawan','Semua departemen','Semua organisasi','Semua','Perusahaan'].includes(b.scope) || b.scope === emp?.department ||
     Number(b.employeeId) === Number(employeeId)));
};



// ---------- akun login: undangan aktivasi + reset kata sandi ----------
// Hanya Super Admin/Admin yang membuat akun. Admin hanya boleh membuat akun
// Karyawan (tidak bisa menaikkan hak menjadi Admin/Super Admin). User yang
// diundang membuat kata sandinya sendiri lewat tautan sekali pakai; Admin
// tidak pernah tahu kata sandi user. Token mentah hanya ada di email/tautan,
// database hanya menyimpan hash SHA-256 token.
const emailSiap = () => Boolean(process.env.SMTP_HOST && process.env.SMTP_FROM && (!process.env.SMTP_USER || process.env.SMTP_PASS));
const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');
// OTP email browser baru (mirip Talenta): kode 6 digit hanya dikirim setelah
// kata sandi benar dan browser belum dipercaya. Server/DB hanya menyimpan
// HMAC kode; kode mentah hanya ada di email (atau respons demo berlabel di
// server demo non-produksi tanpa SMTP). Browser dipercaya 30 hari memakai
// token acak cookie HttpOnly; DB hanya menyimpan hash token dan token bisa
// dicabut user/Super Admin. OTP_EMAIL_ENABLED=false adalah saklar darurat
// .env bila SMTP bermasalah; pengaturan harian tetap di Pengaturan Super Admin.
const OTP_TTL_MS = (process.env.NODE_ENV === 'test' && Number(process.env.OTP_TTL_SECONDS) > 0)
  ? Number(process.env.OTP_TTL_SECONDS) * 1000 : 5 * 60 * 1000;
const OTP_RESEND_MS = (process.env.NODE_ENV === 'test' && Number(process.env.OTP_RESEND_SECONDS) >= 0 && process.env.OTP_RESEND_SECONDS !== '')
  ? Number(process.env.OTP_RESEND_SECONDS) * 1000 : 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_RESENDS = 3;
const TRUSTED_BROWSER_MS = 30 * 24 * 3600 * 1000;
const otpDemoMode = () => !pool && !PRODUKSI_LIKE && !emailSiap();
const samarkanEmail = (email) => {
  const [nama, domain] = String(email || '').split('@');
  if (!nama || !domain) return 'email terdaftar';
  const tampil = nama.length <= 2 ? nama[0] + '*' : nama.slice(0, 2) + '*'.repeat(Math.min(6, nama.length - 2));
  return tampil + '@' + domain;
};
const hashOtp = (challengeId, userId, kode) => crypto.createHmac('sha256', SECRET)
  .update(`lockin-otp:${challengeId}:${userId}:${kode}`).digest('hex');
const buatKodeOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const bacaCookie = (req, nama) => {
  const mentah = String(req.headers.cookie || '');
  for (const bagian of mentah.split(';')) {
    const i = bagian.indexOf('=');
    if (i > 0 && bagian.slice(0, i).trim() === nama) {
      try { return decodeURIComponent(bagian.slice(i + 1).trim()); } catch { return ''; }
    }
  }
  return '';
};
const cookieBrowserDipercaya = (req, token, maksDetik) => {
  const aman = process.env.NODE_ENV === 'production' || req.secure || req.headers['x-forwarded-proto'] === 'https';
  return `lockin_trusted=${encodeURIComponent(token || '')}; Path=/api/auth; Max-Age=${maksDetik}; HttpOnly; SameSite=Lax${aman ? '; Secure' : ''}`;
};
async function kirimEmailMentah({ to, subject, text }) {
  if (!emailSiap()) return { sent: false, reason: 'SMTP belum dikonfigurasi' };
  const port = Number(process.env.SMTP_PORT || 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '' } : undefined,
    connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
  });
  await transporter.sendMail({ from: process.env.SMTP_FROM, to, subject, text });
  return { sent: true };
}
async function kirimEmailOtp(user, kode) {
  return kirimEmailMentah({ to: user.email, subject: 'Kode OTP masuk Lockin',
    text: `Halo ${user.name},\n\nKode OTP untuk masuk Lockin dari browser baru:\n\n${kode}\n\nKode berlaku 5 menit dan hanya bisa dipakai sekali. Jangan bagikan kode ini kepada siapa pun, termasuk yang mengaku Admin/IT. Jika Anda tidak merasa masuk dari browser baru, abaikan email ini dan segera ganti kata sandi.\n\nLockin HRIS & Absensi` });
}
async function otpEmailAktif() {
  if (process.env.OTP_EMAIL_ENABLED === 'false') return false;
  const st = await ambilSettings();
  return st.otpEmailEnabled !== false;
}
async function browserDipercaya(req, user) {
  const token = bacaCookie(req, 'lockin_trusted');
  if (!token) return false;
  const hash = hashToken(token);
  let row = null;
  if (!pool) row = demo.trustedBrowsers.find((x) => x.token_hash === hash);
  else row = (await pool.query('SELECT * FROM trusted_browsers WHERE token_hash=$1', [hash])).rows[0];
  if (!row || Number(row.user_id) !== Number(user.id) || row.revoked_at ||
      new Date(row.expires_at).getTime() <= Date.now() ||
      Number(row.token_version || 0) !== Number(user.token_version || 0)) return false;
  if (!pool) row.last_used_at = new Date().toISOString();
  else await pool.query('UPDATE trusted_browsers SET last_used_at=now() WHERE id=$1', [row.id]).catch(() => {});
  return true;
}
async function buatBrowserDipercaya(req, res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + TRUSTED_BROWSER_MS);
  const row = { id: crypto.randomUUID(), user_id: user.id, token_hash: hashToken(token),
    token_version: Number(user.token_version || 0), expires_at: expiresAt.toISOString(),
    revoked_at: null, created_at: new Date().toISOString(), last_used_at: new Date().toISOString(),
    user_agent: teks(req.headers['user-agent'], 240) };
  if (!pool) demo.trustedBrowsers.push(row);
  else await pool.query(
    `INSERT INTO trusted_browsers(id,user_id,token_hash,token_version,expires_at,user_agent)
     VALUES($1,$2,$3,$4,$5,$6)`, [row.id, row.user_id, row.token_hash, row.token_version, row.expires_at, row.user_agent]);
  res.setHeader('Set-Cookie', cookieBrowserDipercaya(req, token, Math.floor(TRUSTED_BROWSER_MS / 1000)));
  return row;
}
async function cabutBrowserDipercaya(userId = null) {
  if (!pool) {
    let n = 0;
    demo.trustedBrowsers.forEach((x) => {
      if (!x.revoked_at && (userId == null || Number(x.user_id) === Number(userId))) {
        x.revoked_at = new Date().toISOString(); n++;
      }
    });
    return n;
  }
  const hasil = userId == null
    ? await pool.query('UPDATE trusted_browsers SET revoked_at=now() WHERE revoked_at IS NULL')
    : await pool.query('UPDATE trusted_browsers SET revoked_at=now() WHERE revoked_at IS NULL AND user_id=$1', [userId]);
  return hasil.rowCount || 0;
}
async function buatTantanganOtp(req, user) {
  const id = crypto.randomUUID();
  const kode = buatKodeOtp();
  const kini = new Date();
  const row = { id, user_id: user.id, code_hash: hashOtp(id, user.id, kode),
    token_version: Number(user.token_version || 0), attempts: 0, resend_count: 0,
    last_sent_at: kini.toISOString(), expires_at: new Date(kini.getTime() + OTP_TTL_MS).toISOString(),
    used_at: null, created_at: kini.toISOString() };
  if (!pool) {
    demo.otpChallenges.forEach((x) => {
      if (Number(x.user_id) === Number(user.id) && !x.used_at) x.used_at = kini.toISOString();
    });
    demo.otpChallenges.push(row);
  } else {
    await pool.query('UPDATE login_otp_challenges SET used_at=now() WHERE user_id=$1 AND used_at IS NULL', [user.id]);
    await pool.query(
      `INSERT INTO login_otp_challenges(id,user_id,code_hash,token_version,last_sent_at,expires_at)
       VALUES($1,$2,$3,$4,$5,$6)`, [row.id, row.user_id, row.code_hash, row.token_version, row.last_sent_at, row.expires_at]);
  }
  return { row, kode };
}
async function batalkanTantanganOtp(id) {
  if (!pool) {
    const row = demo.otpChallenges.find((x) => x.id === id);
    if (row && !row.used_at) row.used_at = new Date().toISOString();
  } else await pool.query('UPDATE login_otp_challenges SET used_at=now() WHERE id=$1 AND used_at IS NULL', [id]);
}
async function kirimTantanganOtp(req, res, user, tantangan, kode) {
  const demoMode = otpDemoMode();
  if (!demoMode) {
    try {
      const hasil = await kirimEmailOtp(user, kode);
      if (!hasil.sent) throw new Error(hasil.reason || 'SMTP belum siap');
    } catch (e) {
      await batalkanTantanganOtp(tantangan.id).catch(() => {});
      console.error('Gagal mengirim OTP email:', e?.message || e);
      return res.status(503).json({ error: 'Kode OTP belum bisa dikirim karena SMTP belum siap atau gagal. Hubungi Super Admin/IT; jangan bagikan kata sandi Anda.' });
    }
  }
  await catatAudit(user, 'auth.otp_sent', 'user', user.id, user.employee_id ?? null,
    { demo: demoMode, email_masked: samarkanEmail(user.email) }).catch(() => {});
  return res.json({ otpRequired: true, challengeId: tantangan.id,
    maskedEmail: samarkanEmail(user.email), expiresInSeconds: Math.round(OTP_TTL_MS / 1000),
    resendAfterSeconds: Math.ceil(OTP_RESEND_MS / 1000), emailSent: !demoMode, demo: demoMode,
    ...(demoMode ? { demoOtp: kode, message: 'MODE DEMO: email tidak dikirim karena server demo belum memakai SMTP. Kode demo hanya untuk presentasi.' } : {}) });
}
const buatTokenAkun = () => crypto.randomBytes(32).toString('base64url');
const emailValid = (v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);
function basisUrl(req) {
  const dariEnv = (process.env.APP_URL || '').trim().replace(/\/$/, '');
  if (dariEnv) return dariEnv;
  if (process.env.DOMAIN) return 'https://' + process.env.DOMAIN.replace(/^https?:\/\//, '').replace(/\/$/, '');
  if (pool || PRODUKSI_LIKE) throw new Error('APP_URL/DOMAIN wajib diisi untuk tautan email produksi.');
  return `${req.protocol}://${req.get('host')}`;
}
async function kirimEmailAkun({ to, name, purpose, link, expiresAt }) {
  if (!emailSiap()) return { sent: false, reason: 'SMTP belum dikonfigurasi' };
  const aktivasi = purpose === 'activation';
  const subject = aktivasi ? 'Aktifkan akun Lockin Anda' : 'Reset kata sandi Lockin';
  const batas = new Date(expiresAt).toLocaleString('id-ID', { timeZone: process.env.TZ || 'Asia/Jakarta' });
  const text = `Halo ${name},\n\n${aktivasi
    ? 'Akun Lockin Anda sudah dibuat oleh Admin. Buka tautan berikut di HP Anda untuk membuat kata sandi sendiri dan mengaktifkan akun:'
    : 'Buka tautan berikut untuk membuat kata sandi Lockin baru:'}\n\n${link}\n\nTautan sekali pakai ini berlaku sampai ${batas} WIB. Jangan bagikan tautan ini kepada siapa pun. Jika Anda tidak merasa meminta email ini, abaikan saja.\n\nLockin HRIS & Absensi`;
  return kirimEmailMentah({ to, subject, text });
}
async function pastikanSkema() {
  if (!pool) return;
  const sql = fs.readFileSync(path.join(root, 'db', 'schema.sql'), 'utf8');
  const client = await pool.connect();
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('lockin-migrate'))");
    await client.query(sql);
  } finally {
    await client.query("SELECT pg_advisory_unlock(hashtext('lockin-migrate'))").catch(()=>{});
    client.release();
  }
}
await pastikanSkema();
const akunPublik = (u) => ({
  id: u.id, name: u.name, role: u.role, email: u.email,
  employee_id: u.employee_id ?? null, photo: u.photo || null,
  password_changed_at: u.password_changed_at || null,
  status: u.activated_at ? 'Aktif' : 'Menunggu aktivasi',
  activated_at: u.activated_at || null, invited_at: u.invited_at || null,
});
async function simpanTokenAkun(userId, purpose, createdBy, jamBerlaku) {
  const token = buatTokenAkun();
  const expiresAt = new Date(Date.now() + jamBerlaku * 3600 * 1000);
  if (!pool) {
    demo.accountTokens.forEach((t) => {
      if (t.user_id === userId && t.purpose === purpose && !t.used_at) t.used_at = new Date().toISOString();
    });
    demo.accountTokens.push({ id: ++demo.seq, user_id: userId, purpose, token_hash: hashToken(token),
      expires_at: expiresAt.toISOString(), used_at: null, created_by: createdBy || null, created_at: new Date().toISOString() });
  } else {
    await pool.query("UPDATE account_tokens SET used_at=now() WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL", [userId, purpose]);
    await pool.query(
      'INSERT INTO account_tokens(user_id,purpose,token_hash,expires_at,created_by) VALUES($1,$2,$3,$4,$5)',
      [userId, purpose, hashToken(token), expiresAt, createdBy || null]);
  }
  return { token, expiresAt };
}
async function kirimTautanAkun(req, user, purpose, createdBy) {
  const jam = purpose === 'activation' ? 72 : 1;
  const { token, expiresAt } = await simpanTokenAkun(user.id, purpose, createdBy, jam);
  const link = `${basisUrl(req)}/#/${purpose === 'activation' ? 'aktivasi' : 'reset'}?token=${encodeURIComponent(token)}`;
  let hasilEmail = { sent: false, reason: 'SMTP belum dikonfigurasi' };
  try { hasilEmail = await kirimEmailAkun({ to: user.email, name: user.name, purpose, link, expiresAt }); }
  catch (e) { console.error('Gagal mengirim email akun:', e?.message || e); hasilEmail = { sent: false, reason: 'SMTP gagal mengirim' }; }
  const tampilkanDemo = !pool && process.env.NODE_ENV !== 'production' && process.env.DEMO_ACTIVATION_LINK === 'true';
  return { emailSent: hasilEmail.sent, emailConfigured: emailSiap(),
    message: hasilEmail.sent
      ? `Email ${purpose === 'activation' ? 'aktivasi' : 'reset'} terkirim ke ${user.email}.`
      : `Akun tersimpan, tetapi email belum terkirim (${hasilEmail.reason}). Atur SMTP di server lalu kirim ulang undangan.`,
    expiresAt: expiresAt.toISOString(), ...(tampilkanDemo ? { activationLink: link } : {}) };
}

// ---------- captcha produksi: Turnstile / reCAPTCHA diverifikasi BACKEND ----------
// Frontend hanya mengirim token sekali pakai. Secret TIDAK pernah dikirim ke browser.
// Tanpa CAPTCHA_SITE_KEY+CAPTCHA_SECRET_KEY, checkbox hanya simulasi demo dan
// ditolak di production bila CAPTCHA_REQUIRED=true.
const CAPTCHA_PROVIDER = ['turnstile','recaptcha'].includes(process.env.CAPTCHA_PROVIDER) ? process.env.CAPTCHA_PROVIDER : 'turnstile';
const CAPTCHA_SITE_KEY = process.env.CAPTCHA_SITE_KEY || '';
const CAPTCHA_SECRET_KEY = process.env.CAPTCHA_SECRET_KEY || '';
const captchaSiap = Boolean(CAPTCHA_SITE_KEY && CAPTCHA_SECRET_KEY);
const captchaWajib = process.env.CAPTCHA_REQUIRED === 'true' || captchaSiap;
const normalTelepon = (v) => String(v || '').replace(/\D/g, '').replace(/^62/, '0');
const percobaanLogin = new Map();
// Batas per IP+identitas dan hanya KEGAGALAN yang dihitung: ratusan karyawan
// di belakang satu NAT WiFi pabrik tidak saling memblokir saat login sukses.
function daftarPercobaan(req, kunci, jendelaMs) {
  const id = `${req.ip || 'local'}:${kunci}`; const kini = Date.now();
  const daftar = (percobaanLogin.get(id) || []).filter((t) => kini - t < jendelaMs);
  percobaanLogin.set(id, daftar); return { id, daftar };
}
function terlaluBanyakPercobaan(req, kunci, maks = 12, jendelaMs = 15 * 60 * 1000) {
  if (percobaanLogin.size > 10000) percobaanLogin.clear();
  return daftarPercobaan(req, kunci, jendelaMs).daftar.length >= maks;
}
function catatPercobaanGagal(req, kunci, jendelaMs = 15 * 60 * 1000) {
  const { id, daftar } = daftarPercobaan(req, kunci, jendelaMs);
  daftar.push(Date.now()); percobaanLogin.set(id, daftar);
}
// Kompatibilitas pemanggil lama: cek saja, tidak menghitung percobaan sukses.
function batasiPercobaan(req, kunci, maks = 12, jendelaMs = 15 * 60 * 1000) {
  return !terlaluBanyakPercobaan(req, kunci, maks, jendelaMs);
}
async function verifikasiCaptcha(req, res) {
  if (!captchaSiap) {
    if (PRODUKSI_LIKE && captchaWajib) {
      res.status(503).json({ error: 'Captcha produksi belum dikonfigurasi di server. Hubungi IT.' }); return false;
    }
    if (req.body?.captchaSimulation !== true) {
      res.status(400).json({ error: 'Centang “Saya bukan robot” dulu.' }); return false;
    }
    return true; // simulasi demo saja, bukan bukti keamanan
  }
  const token = typeof req.body?.captchaToken === 'string' ? req.body.captchaToken : '';
  if (!token) { res.status(400).json({ error: 'Verifikasi “Saya bukan robot” wajib diselesaikan.' }); return false; }
  const url = CAPTCHA_PROVIDER === 'turnstile'
    ? 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
    : 'https://www.google.com/recaptcha/api/siteverify';
  try {
    const body = new URLSearchParams({ secret: CAPTCHA_SECRET_KEY, response: token });
    if (req.ip) body.set('remoteip', req.ip);
    const r = await fetch(url, { method: 'POST', body, signal: AbortSignal.timeout(8000) });
    const j = await r.json().catch(() => null);
    if (!r.ok || j?.success !== true) {
      res.status(400).json({ error: 'Verifikasi captcha gagal atau kedaluwarsa. Coba lagi.' }); return false;
    }
    return true;
  } catch {
    res.status(502).json({ error: 'Server captcha tidak terjangkau. Coba lagi sebentar.' }); return false;
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // di belakang Caddy: req.ip = IP karyawan asli untuk rate-limit
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production')
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // CSP: script hanya dari domain sendiri + captcha resmi; tile peta OSM/CARTO.
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com https://www.google.com https://www.gstatic.com",
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://tile.openstreetmap.org https://*.basemaps.cartocdn.com ${process.env.MAP_TILE_ORIGIN || ''}`.trim(),
    "connect-src 'self' https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com https://www.google.com",
    "font-src 'self' data:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '));
  next();
});
app.use(express.json({ limit: '8mb' })); // selfie kecil; lampiran dibatasi per file di endpoint

async function setupDiperlukan() {
  if (!pool) return demo.users.length === 0;
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM users');
  return rows[0].n === 0;
}
app.get('/api/health', bungkus(async (_req, res) => {
  let database = 'memory';
  if (pool) { try { await pool.query('SELECT 1'); database = 'postgresql-ok'; } catch { database = 'postgresql-error'; } }
  res.status(database==='postgresql-error'?503:200).json({ status: database==='postgresql-error'?'error':'ok', database, mode: pool ? 'vps' : 'memory-server',
    setupRequired: await setupDiperlukan(), time: new Date().toISOString() });
}));

// ---------- masuk ----------
app.get('/api/auth/options', bungkus(async (_req, res) => {
  res.json({ setupRequired: await setupDiperlukan(),
    captcha: { provider: CAPTCHA_PROVIDER, siteKey: captchaSiap ? CAPTCHA_SITE_KEY : '', required: captchaWajib, simulation: !captchaSiap },
    ssoConfigured: false, ssoConfigPresent: Boolean(process.env.SAML_IDP_METADATA_URL && process.env.SAML_ENTITY_ID && process.env.SAML_ACS_URL),
    passwordResetEmailConfigured: emailSiap(), emailConfigured: emailSiap(),
    otpEmailEnabled: await otpEmailAktif(), otpDemoMode: otpDemoMode(),
  });
}));
// Setup pertama: hanya berjalan saat belum ada akun sama sekali. Di
// production wajib kode SETUP_TOKEN dari .env VPS agar pengunjung pertama
// tidak bisa merebut akun Super Admin.
app.post('/api/auth/setup', bungkus(async (req, res) => {
  if (!batasiPercobaan(req, 'setup', 5)) return res.status(429).json({ error: 'Terlalu banyak percobaan setup. Tunggu 15 menit lalu coba lagi.' });
  if (!(await verifikasiCaptcha(req, res))) return;
  const name = teks(req.body?.name, 80);
  const email = teks(req.body?.email, 160).toLowerCase();
  const phone = teks(req.body?.phone, 30);
  const dept = teks(req.body?.dept, 80) || 'HR & GA';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const konfirmasi = typeof req.body?.password_confirmation === 'string' ? req.body.password_confirmation : '';
  if (!name || !emailValid(email)) { catatPercobaanGagal(req,'setup'); return res.status(400).json({ error: 'Nama dan email valid Super Admin wajib diisi. ID karyawan dibuat otomatis mulai JWN0000.' }); }
  if (password.length < 8) return res.status(400).json({ error: 'Kata sandi Super Admin minimal 8 karakter.' });
  if (password !== konfirmasi) return res.status(400).json({ error: 'Konfirmasi kata sandi tidak sama.' });
  if (PRODUKSI_LIKE) {
    const wajib = process.env.SETUP_TOKEN || '';
    const diberi = typeof req.body?.setup_token === 'string' ? req.body.setup_token : '';
    const cocok = wajib.length >= 16 && diberi.length === wajib.length
      && crypto.timingSafeEqual(Buffer.from(diberi), Buffer.from(wajib));
    if (!cocok) { catatPercobaanGagal(req,'setup'); return res.status(403).json({ error: 'Kode setup tidak valid. Isi SETUP_TOKEN (minimal 16 karakter) di .env VPS lalu masukkan kode yang sama.' }); }
  }
  let u = null;
  if (!pool) {
    if (demo.users.length) return res.status(409).json({ error: 'Super Admin sudah dibuat. Masuk dengan akun yang ada.' });
    const nik = alokasiIdDemo();
    const emp = { id: ++demo.seq, nik, source_employee_id: '', name, email, phone, department: dept, level: 'Manajer',
      status: 'Tetap', gender: '', shift_name: 'Kantor',
      join_date: hariIni(), leave_balance: 0, active: true };
    demo.employees.push(emp);
    u = { id: ++demo.seq, email, password, name, role: 'super_admin', employee_id: emp.id,
      employee_code: nik, phone, activated_at: new Date().toISOString(),
      password_changed_at: new Date().toISOString(), invited_at: null };
    demo.users.push(u);
  } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('lockin-setup-pertama'))");
      const { rows: hitung } = await client.query('SELECT COUNT(*)::int AS n FROM users');
      if (hitung[0].n > 0) { await client.query('ROLLBACK');
        return res.status(409).json({ error: 'Super Admin sudah dibuat. Masuk dengan akun yang ada.' }); }
      const nomorId = await kunciDanBacaNomorId(client);
      const nik = formatIdKaryawan(nomorId);
      await simpanNomorIdBerikutnya(client, nomorId + 1);
      const { rows: emps } = await client.query(
        `INSERT INTO employees(nik,name,department,level,status,shift_name,join_date,leave_balance,active,email,phone)
         VALUES($1,$2,$3,'Manajer','Tetap','Kantor',CURRENT_DATE,0,true,$4,$5) RETURNING id`,
        [nik, name, dept, email, phone || null]);
      const { rows } = await client.query(
        `INSERT INTO users(email,password_hash,name,role,employee_id,activated_at,password_changed_at)
         VALUES($1,$2,$3,'super_admin',$4,now(),now()) RETURNING *`,
        [email, hashPw(password), name, emps[0].id]);
      await client.query('COMMIT');
      u = rows[0];
    } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
    finally { client.release(); }
  }
  const user = akunPublik(u);
  await buatBrowserDipercaya(req, res, u).catch(() => {});
  res.status(201).json({ ok: true, token: buatTokenSesi({ ...user, token_version: u.token_version }), user });
}));
app.post('/api/auth/login', bungkus(async (req, res) => {
  const type = ['email','employee','phone'].includes(req.body?.identifierType) ? req.body.identifierType : 'email';
  const identifier = teks(req.body?.identifier || req.body?.email, 160);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!identifier || !password) return res.status(400).json({ error: 'Identitas dan kata sandi wajib diisi.' });
  const kunciLogin = 'login:' + identifier.toLowerCase();
  if (terlaluBanyakPercobaan(req, kunciLogin)) return res.status(429).json({ error: 'Terlalu banyak percobaan masuk untuk identitas ini. Tunggu 15 menit lalu coba lagi.' });
  if (!(await verifikasiCaptcha(req, res))) return;
  let u = null;
  if (!pool) {
    const cocok = demo.users.filter((x) => type === 'email'
      ? x.email === identifier.toLowerCase()
      : type === 'employee'
        ? (() => { const emp = demo.employees.find((e) => e.id === x.employee_id && e.active);
            return [emp?.nik, emp?.source_employee_id]
              .some((v) => (normalisasiIdKaryawan(v) || String(v || '').replace(/\s+/g, '').toUpperCase()) === (normalisasiIdKaryawan(identifier) || identifier.replace(/\s+/g, '').toUpperCase())); })()
        : normalTelepon(x.phone) === normalTelepon(identifier));
    if (cocok.length === 1 && cocok[0].activated_at && !cocok[0].disabled_at && cocok[0].password === password) u = cocok[0];
  } else {
    const nilai = type === 'email' ? identifier.toLowerCase() : type === 'employee' ? (normalisasiIdKaryawan(identifier) || identifier.replace(/\s+/g, '').toUpperCase()) : normalTelepon(identifier);
    const kondisi = type === 'email' ? 'lower(u.email)=$1'
      : type === 'employee' ? "(e.active AND (upper(e.nik)=$1 OR upper(COALESCE(e.source_employee_id,''))=$1))"
      : "(e.active AND regexp_replace(regexp_replace(coalesce(e.phone,''),'[^0-9]','','g'),'^62','0')=$1)";
    const { rows } = await pool.query(
      `SELECT u.* FROM users u LEFT JOIN employees e ON e.id=u.employee_id WHERE ${kondisi} LIMIT 2`, [nilai]);
    // Nomor telepon/ID harus unik; bila duplikat, jangan tebak akun mana.
    if (rows.length === 1 && rows[0].activated_at && !rows[0].disabled_at && await verifyPwAsync(password, rows[0].password_hash)) u = rows[0];
  }
  if (!u) { catatPercobaanGagal(req, kunciLogin); return res.status(401).json({ error: 'Identitas atau kata sandi salah.' }); }
  const user = { id: u.id, name: u.name, role: u.role, email: u.email, employee_id: u.employee_id ?? null, photo: u.photo || null, password_changed_at: u.password_changed_at || null };
  if (await otpEmailAktif() && !(await browserDipercaya(req, u))) {
    const kunciOtp = 'otp-send:' + u.id;
    if (terlaluBanyakPercobaan(req, kunciOtp, 5, 15 * 60 * 1000))
      return res.status(429).json({ error: 'Terlalu banyak permintaan kode OTP. Tunggu 15 menit lalu coba lagi.' });
    catatPercobaanGagal(req, kunciOtp, 15 * 60 * 1000);
    const { row, kode } = await buatTantanganOtp(req, u);
    return kirimTantanganOtp(req, res, u, row, kode);
  }
  res.json({ token: buatTokenSesi({ ...user, token_version: u.token_version }), user });
}));
app.post('/api/auth/otp/verify', bungkus(async (req, res) => {
  const challengeId = teks(req.body?.challengeId, 80);
  const kode = teks(req.body?.code, 12).replace(/\D/g, '');
  const ingatBrowser = req.body?.rememberBrowser === true;
  if (!challengeId || !/^\d{6}$/.test(kode))
    return res.status(400).json({ error: 'Masukkan kode OTP 6 digit dari email Anda.' });
  const kunciOtp = 'otp-verify:' + challengeId;
  if (terlaluBanyakPercobaan(req, kunciOtp, OTP_MAX_ATTEMPTS, 15 * 60 * 1000))
    return res.status(429).json({ error: 'Terlalu banyak percobaan OTP. Masuk ulang untuk meminta kode baru.' });
  let tantangan = null, u = null;
  if (!pool) {
    tantangan = demo.otpChallenges.find((x) => x.id === challengeId) || null;
    if (tantangan) u = demo.users.find((x) => Number(x.id) === Number(tantangan.user_id)) || null;
  } else {
    const { rows } = await pool.query(
      `SELECT c.*, u.email,u.name,u.role,u.employee_id,u.photo,u.password_changed_at,
              u.activated_at,u.disabled_at,u.token_version AS user_token_version
       FROM login_otp_challenges c JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [challengeId]);
    if (rows[0]) {
      tantangan = rows[0];
      u = { id: rows[0].user_id, email: rows[0].email, name: rows[0].name, role: rows[0].role,
        employee_id: rows[0].employee_id, photo: rows[0].photo,
        password_changed_at: rows[0].password_changed_at, activated_at: rows[0].activated_at,
        disabled_at: rows[0].disabled_at, token_version: rows[0].user_token_version };
    }
  }
  if (!tantangan || !u || tantangan.used_at || !u.activated_at || u.disabled_at ||
      Number(tantangan.token_version || 0) !== Number(u.token_version || 0))
    return res.status(400).json({ error: 'Kode OTP sudah tidak berlaku. Masuk ulang untuk meminta kode baru.' });
  if (new Date(tantangan.expires_at).getTime() <= Date.now()) {
    // Challenge sengaja tidak dibatalkan di sini: tombol Kirim ulang masih
    // boleh membuat kode baru selama sesi OTP belum lewat 15 menit.
    return res.status(400).json({ error: 'Kode OTP sudah kedaluwarsa. Tekan Kirim ulang kode atau masuk ulang.' });
  }
  if (Number(tantangan.attempts || 0) >= OTP_MAX_ATTEMPTS) {
    await batalkanTantanganOtp(challengeId).catch(() => {});
    return res.status(429).json({ error: 'Kode OTP dibatalkan karena terlalu banyak percobaan salah. Masuk ulang untuk meminta kode baru.' });
  }
  const hash = hashOtp(challengeId, u.id, kode);
  const cocok = hash.length === String(tantangan.code_hash).length &&
    crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(String(tantangan.code_hash)));
  if (!cocok) {
    catatPercobaanGagal(req, kunciOtp, 15 * 60 * 1000);
    let attempts = Number(tantangan.attempts || 0) + 1;
    if (!pool) tantangan.attempts = attempts;
    else attempts = (await pool.query(
      'UPDATE login_otp_challenges SET attempts=attempts+1 WHERE id=$1 RETURNING attempts', [challengeId])).rows[0].attempts;
    const sisa = Math.max(0, OTP_MAX_ATTEMPTS - Number(attempts));
    if (sisa === 0) await batalkanTantanganOtp(challengeId).catch(() => {});
    await catatAudit(u, 'auth.otp_failed', 'user', u.id, u.employee_id ?? null, { attempts }).catch(() => {});
    return res.status(401).json({ error: sisa > 0
      ? `Kode OTP salah. Sisa percobaan ${sisa} kali.`
      : 'Kode OTP salah dan sudah dibatalkan. Masuk ulang untuk meminta kode baru.' });
  }
  if (!pool) tantangan.used_at = new Date().toISOString();
  else {
    const hasil = await pool.query(
      'UPDATE login_otp_challenges SET used_at=now() WHERE id=$1 AND used_at IS NULL AND expires_at>now()', [challengeId]);
    if (!hasil.rowCount) return res.status(400).json({ error: 'Kode OTP sudah dipakai atau kedaluwarsa. Masuk ulang untuk meminta kode baru.' });
  }
  if (ingatBrowser) await buatBrowserDipercaya(req, res, u);
  await catatAudit(u, 'auth.otp_verified', 'user', u.id, u.employee_id ?? null,
    { remember_browser: ingatBrowser }).catch(() => {});
  const user = { id: u.id, name: u.name, role: u.role, email: u.email, employee_id: u.employee_id ?? null,
    photo: u.photo || null, password_changed_at: u.password_changed_at || null };
  res.json({ token: buatTokenSesi({ ...user, token_version: u.token_version }), user,
    browserTrusted: ingatBrowser, trustedDays: ingatBrowser ? 30 : 0 });
}));
app.post('/api/auth/otp/resend', bungkus(async (req, res) => {
  const challengeId = teks(req.body?.challengeId, 80);
  if (!challengeId) return res.status(400).json({ error: 'Sesi OTP tidak ditemukan. Masuk ulang.' });
  let tantangan = null, u = null;
  if (!pool) {
    tantangan = demo.otpChallenges.find((x) => x.id === challengeId) || null;
    if (tantangan) u = demo.users.find((x) => Number(x.id) === Number(tantangan.user_id)) || null;
  } else {
    const { rows } = await pool.query(
      `SELECT c.*, u.email,u.name,u.role,u.employee_id,u.photo,u.password_changed_at,
              u.activated_at,u.disabled_at,u.token_version AS user_token_version
       FROM login_otp_challenges c JOIN users u ON u.id=c.user_id WHERE c.id=$1`, [challengeId]);
    if (rows[0]) {
      tantangan = rows[0];
      u = { id: rows[0].user_id, email: rows[0].email, name: rows[0].name, role: rows[0].role,
        employee_id: rows[0].employee_id, photo: rows[0].photo,
        password_changed_at: rows[0].password_changed_at, activated_at: rows[0].activated_at,
        disabled_at: rows[0].disabled_at, token_version: rows[0].user_token_version };
    }
  }
  if (!tantangan || !u || tantangan.used_at || !u.activated_at || u.disabled_at ||
      Number(tantangan.token_version || 0) !== Number(u.token_version || 0) ||
      Date.now() - new Date(tantangan.created_at).getTime() > 15 * 60 * 1000)
    return res.status(400).json({ error: 'Sesi OTP sudah berakhir. Masuk ulang untuk meminta kode baru.' });
  if (Number(tantangan.resend_count || 0) >= OTP_MAX_RESENDS)
    return res.status(429).json({ error: 'Batas kirim ulang OTP tercapai. Masuk ulang setelah beberapa menit.' });
  const tungguMs = OTP_RESEND_MS - (Date.now() - new Date(tantangan.last_sent_at).getTime());
  if (tungguMs > 0)
    return res.status(429).json({ error: `Tunggu ${Math.ceil(tungguMs / 1000)} detik sebelum mengirim ulang kode.` });
  const kunciOtp = 'otp-send:' + u.id;
  if (terlaluBanyakPercobaan(req, kunciOtp, 5, 15 * 60 * 1000))
    return res.status(429).json({ error: 'Terlalu banyak permintaan kode OTP. Tunggu 15 menit lalu coba lagi.' });
  catatPercobaanGagal(req, kunciOtp, 15 * 60 * 1000);
  const kode = buatKodeOtp();
  const kini = new Date();
  const expiresAt = new Date(kini.getTime() + OTP_TTL_MS);
  if (!pool) {
    tantangan.code_hash = hashOtp(challengeId, u.id, kode);
    tantangan.attempts = 0; tantangan.resend_count = Number(tantangan.resend_count || 0) + 1;
    tantangan.last_sent_at = kini.toISOString(); tantangan.expires_at = expiresAt.toISOString();
  } else await pool.query(
    `UPDATE login_otp_challenges
     SET code_hash=$1, attempts=0, resend_count=resend_count+1, last_sent_at=now(), expires_at=$2
     WHERE id=$3 AND used_at IS NULL`,
    [hashOtp(challengeId, u.id, kode), expiresAt, challengeId]);
  return kirimTantanganOtp(req, res, u, tantangan, kode);
}));
app.post('/api/auth/trusted-browsers/revoke', auth, bungkus(async (req, res) => {
  const jumlah = await cabutBrowserDipercaya(req.user.id);
  res.setHeader('Set-Cookie', cookieBrowserDipercaya(req, '', 0));
  await catatAudit(req.user, 'auth.trusted_browsers_revoked', 'user', req.user.id,
    req.user.employee_id ?? null, { count: jumlah }).catch(() => {});
  res.json({ ok: true, revoked: jumlah,
    message: 'Browser dipercaya akun Anda sudah dicabut. Login berikutnya wajib OTP email.' });
}));
app.post('/api/auth/forgot', bungkus(async (req, res) => {
  const identifier = teks(req.body?.identifier, 160);
  if (!identifier) return res.status(400).json({ error: 'Isi email, ID karyawan, atau nomor telepon dulu.' });
  if (terlaluBanyakPercobaan(req, 'forgot:'+identifier.toLowerCase(), 5)) return res.status(429).json({ error: 'Terlalu banyak permintaan reset. Tunggu 15 menit lalu coba lagi.' });
  catatPercobaanGagal(req, 'forgot:'+identifier.toLowerCase());
  if (!(await verifikasiCaptcha(req, res))) return;
  // Cari akun tanpa membocorkan hasil ke peminta. Tautan reset hanya dikirim
  // bila SMTP benar-benar siap; jawaban tetap generik.
  let u = null;
  if (!pool) {
    const cocok = demo.users.filter((x) => !x.disabled_at && (x.email === identifier.toLowerCase()
      || (() => { const emp = demo.employees.find((e) => e.id === x.employee_id && e.active);
          return [emp?.nik, emp?.source_employee_id]
            .some((v) => (normalisasiIdKaryawan(v) || String(v || '').replace(/\s+/g, '').toUpperCase()) === (normalisasiIdKaryawan(identifier) || identifier.replace(/\s+/g, '').toUpperCase())); })()
      || (x.phone && normalTelepon(x.phone) === normalTelepon(identifier))));
    if (cocok.length === 1) u = cocok[0];
  } else {
    const { rows } = await pool.query(
      `SELECT u.* FROM users u LEFT JOIN employees e ON e.id=u.employee_id
       WHERE u.disabled_at IS NULL AND (lower(u.email)=$1
          OR (e.active AND (upper(e.nik)=$2 OR upper(COALESCE(e.source_employee_id,''))=$2
          OR regexp_replace(regexp_replace(coalesce(e.phone,''),'[^0-9]','','g'),'^62','0')=$3)))
       LIMIT 2`,
      [identifier.toLowerCase(), normalisasiIdKaryawan(identifier) || identifier.replace(/\s+/g, '').toUpperCase(), normalTelepon(identifier)]);
    if (rows.length === 1) u = rows[0];
  }
  if (u && u.activated_at && emailSiap()) await kirimTautanAkun(req, u, 'reset', null);
  res.json({ ok: true, emailConfigured: emailSiap(), message: emailSiap()
    ? 'Jika akun ditemukan, tautan reset sekali pakai akan dikirim ke email terdaftar.'
    : 'Layanan email belum dikonfigurasi di server ini. Hubungi Super Admin/Admin untuk mengirim ulang undangan atau reset manual.' });
}));

// Aktivasi undangan / reset: user membuat kata sandi sendiri di HP-nya.
app.post('/api/auth/activate', bungkus(async (req, res) => {
  if (!batasiPercobaan(req, 'activate', 10)) return res.status(429).json({ error: 'Terlalu banyak percobaan aktivasi. Tunggu 15 menit lalu coba lagi.' });
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const konfirmasi = typeof req.body?.password_confirmation === 'string' ? req.body.password_confirmation : '';
  if (!token) return res.status(400).json({ error: 'Tautan aktivasi tidak lengkap. Minta Admin mengirim ulang undangan.' });
  if (password.length < 8) return res.status(400).json({ error: 'Kata sandi minimal 8 karakter.' });
  if (password !== konfirmasi) return res.status(400).json({ error: 'Konfirmasi kata sandi tidak sama.' });
  let catatan = null, u = null;
  if (!pool) {
    catatan = demo.accountTokens.find((t) => t.token_hash === hashToken(token));
    if (catatan) u = demo.users.find((x) => x.id === catatan.user_id);
  } else {
    const { rows } = await pool.query(
      `SELECT t.*, u.email, u.name, u.role, u.employee_id, u.photo, u.password_changed_at, u.activated_at
       FROM account_tokens t JOIN users u ON u.id=t.user_id WHERE t.token_hash=$1`, [hashToken(token)]);
    if (rows[0]) { catatan = rows[0]; u = { id: rows[0].user_id, email: rows[0].email, name: rows[0].name,
      role: rows[0].role, employee_id: rows[0].employee_id, photo: rows[0].photo,
      password_changed_at: rows[0].password_changed_at, activated_at: rows[0].activated_at }; }
  }
  if (!catatan || !u || catatan.used_at || new Date(catatan.expires_at).getTime() < Date.now()) {
    catatPercobaanGagal(req, 'activate');
    return res.status(400).json({ error: 'Tautan sudah kedaluwarsa atau sudah dipakai. Minta Super Admin/Admin mengirim ulang undangan.' }); }
  if (!pool) {
    u.password = password; u.activated_at = new Date().toISOString(); u.password_changed_at = u.activated_at; u.token_version = Number(u.token_version||0)+1;
    catatan.used_at = new Date().toISOString();
  } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const kunci = await client.query('SELECT used_at, expires_at FROM account_tokens WHERE id=$1 FOR UPDATE', [catatan.id]);
      if (!kunci.rows[0] || kunci.rows[0].used_at || new Date(kunci.rows[0].expires_at).getTime() < Date.now())
        throw Object.assign(new Error('Tautan sudah kedaluwarsa atau sudah dipakai.'), { status: 400 });
      const upd = await client.query(
        'UPDATE users SET password_hash=$1, activated_at=COALESCE(activated_at,now()), password_changed_at=now(), token_version=token_version+1, disabled_at=NULL WHERE id=$2 RETURNING activated_at,password_changed_at,token_version',
        [hashPw(password), u.id]);
      await client.query('UPDATE account_tokens SET used_at=now() WHERE id=$1', [catatan.id]);
      await client.query('COMMIT');
      u.activated_at = upd.rows[0].activated_at; u.password_changed_at = upd.rows[0].password_changed_at; u.token_version = upd.rows[0].token_version;
    } catch (e) { await client.query('ROLLBACK'); if (e.status) return res.status(e.status).json({ error: e.message }); throw e; }
    finally { client.release(); }
  }
  const user = akunPublik(u);
  await buatBrowserDipercaya(req, res, u).catch(() => {});
  res.json({ ok: true, message: catatan.purpose === 'activation' ? 'Akun berhasil diaktifkan.' : 'Kata sandi berhasil diganti.',
    token: buatTokenSesi({ ...user, token_version: u.token_version }), user });
}));

// Daftar akun login — hanya Super Admin/Admin.
app.get('/api/accounts', auth, hanya('super_admin', 'admin'), bungkus(async (_req, res) => {
  let rows;
  if (!pool) rows = demo.users.map((u) => ({ ...akunPublik(u),
    employee_name: demo.employees.find((e) => e.id === u.employee_id && e.active)?.name || '',
    employee_code: demo.employees.find((e) => e.id === u.employee_id && e.active)?.nik || '' }));
  else rows = (await pool.query(
    `SELECT u.id,u.email,u.name,u.role,u.employee_id,u.photo,u.password_changed_at,u.activated_at,u.invited_at,
            e.name AS employee_name, e.nik AS employee_code
     FROM users u LEFT JOIN employees e ON e.id=u.employee_id AND e.active ORDER BY u.name`)).rows
    .map((u) => ({ ...akunPublik(u), employee_name: u.employee_name || '', employee_code: u.employee_code || '' }));
  res.json({ emailConfigured: emailSiap(), accounts: rows });
}));

// Buat akun + kirim undangan aktivasi — hanya Super Admin/Admin.
app.post('/api/accounts/invite', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  const employeeId = Number(req.body?.employee_id);
  const email = teks(req.body?.email, 160).toLowerCase();
  const role = teks(req.body?.role, 30) || 'karyawan';
  if (!Number.isInteger(employeeId)) return res.status(400).json({ error: 'Pilih karyawan yang akan dibuatkan akun.' });
  if (!emailValid(email)) return res.status(400).json({ error: 'Email undangan wajib valid.' });
  if (!ROLE_VALID.includes(role)) return res.status(400).json({ error: 'Akses akun tidak dikenal.' });
  if (req.user.role === 'admin' && role !== 'karyawan')
    return res.status(403).json({ error: 'Admin hanya boleh membuat akun Karyawan. Akun Admin/Super Admin hanya dibuat Super Admin.' });
  const emp = await ambilKaryawan(employeeId);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan atau sudah tidak aktif.' });
  if (emp.status === 'Resign' || emp.resign_date) return res.status(400).json({ error: 'Karyawan resign tidak dibuatkan akun login. Aktifkan kembali dulu bila memang kembali bekerja.' });
  let u = null;
  const jagaUndanganPending = (daftar) => {
    const pending = daftar.find((x) => !x.activated_at);
    if (!pending) return null;
    if (req.user.role === 'admin' && pending.role !== 'karyawan')
      return 'Admin tidak boleh mengubah undangan pending Admin/Super Admin.';
    if (Number(pending.employee_id) !== employeeId || pending.email !== email)
      return 'Email/karyawan ini sudah punya undangan pending berbeda. Gunakan Kirim ulang undangan.';
    return null;
  };
  if (!pool) {
    const bentrok = demo.users.filter((x) => x.email === email || Number(x.employee_id) === employeeId);
    if (bentrok.some((x) => x.activated_at)) return res.status(409).json({ error: 'Karyawan/email ini sudah punya akun aktif.' });
    const tolak = jagaUndanganPending(bentrok); if (tolak) return res.status(409).json({ error: tolak });
    u = bentrok[0] || null;
    if (u) Object.assign(u, { email, name: emp.name, role, employee_id: employeeId, invited_by: req.user.id, invited_at: new Date().toISOString() });
    else { u = { id: ++demo.seq, email, password: null, name: emp.name, role, employee_id: employeeId,
      employee_code: emp.nik, phone: emp.phone || '', activated_at: null, invited_by: req.user.id, invited_at: new Date().toISOString() };
      demo.users.push(u); }
  } else {
    const { rows: bentrok } = await pool.query(
      'SELECT * FROM users WHERE lower(email)=$1 OR employee_id=$2 LIMIT 2', [email, employeeId]);
    if (bentrok.some((x) => x.activated_at)) return res.status(409).json({ error: 'Karyawan/email ini sudah punya akun aktif.' });
    if (bentrok.length > 1) return res.status(409).json({ error: 'Email dan karyawan terhubung ke akun berbeda. Periksa data akun dulu.' });
    const tolak = jagaUndanganPending(bentrok); if (tolak) return res.status(409).json({ error: tolak });
    if (bentrok[0]) {
      const { rows } = await pool.query(
        'UPDATE users SET email=$1,name=$2,role=$3,employee_id=$4,invited_by=$5,invited_at=now() WHERE id=$6 RETURNING *',
        [email, emp.name, role, employeeId, req.user.id, bentrok[0].id]);
      u = rows[0];
    } else {
      const { rows } = await pool.query(
        `INSERT INTO users(email,password_hash,name,role,employee_id,invited_by,invited_at)
         VALUES($1,$2,$3,$4,$5,$6,now()) RETURNING *`,
        [email, hashPw(crypto.randomBytes(32).toString('hex')), emp.name, role, employeeId, req.user.id]);
      u = rows[0];
    }
  }
  const hasil = await kirimTautanAkun(req, u, 'activation', req.user.id);
  res.status(201).json({ ok: true, account: akunPublik(u), ...hasil });
}));

// Kirim ulang undangan untuk akun yang belum aktif.
app.post('/api/accounts/:id/resend', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  let u = null;
  if (!pool) u = demo.users.find((x) => x.id === Number(req.params.id));
  else u = (await pool.query('SELECT * FROM users WHERE id=$1', [req.params.id])).rows[0];
  if (!u) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  if (u.activated_at) return res.status(409).json({ error: 'Akun sudah aktif, undangan tidak perlu dikirim ulang.' });
  if (req.user.role === 'admin' && u.role !== 'karyawan')
    return res.status(403).json({ error: 'Admin hanya boleh mengirim ulang undangan akun Karyawan.' });
  const hasil = await kirimTautanAkun(req, u, 'activation', req.user.id);
  res.json({ ok: true, account: akunPublik(u), ...hasil });
}));

app.post('/api/auth/sso/start', bungkus(async (req, res) => {
  const domain = teks(req.body?.domain, 160);
  if (!domain) return res.status(400).json({ error: 'Isi email kerja atau domain perusahaan dulu.' });
  const siap = Boolean(process.env.SAML_IDP_METADATA_URL && process.env.SAML_ENTITY_ID && process.env.SAML_ACS_URL);
  if (!siap) return res.status(501).json({ error: 'SAML SSO belum dikonfigurasi. IT perlu metadata Identity Provider, sertifikat, Entity ID, dan ACS URL perusahaan.' });
  return res.status(501).json({ error: 'Konfigurasi SAML terdeteksi, tetapi konektor Identity Provider belum diaktifkan. Hubungi IT untuk uji metadata dan sertifikat.' });
}));

// ---------- pengaturan akun (foto profil, nama, ganti kata sandi) ----------
app.get('/api/auth/me', auth, bungkus(async (req, res) => {
  let u = null;
  if (!pool) u = demo.users.find((x) => x.id === req.user.id);
  else u = (await pool.query('SELECT id,email,name,role,employee_id,photo,password_changed_at,activated_at,invited_at FROM users WHERE id=$1', [req.user.id])).rows[0];
  if (!u) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  res.json({ id: u.id, name: u.name, role: u.role, email: u.email, employee_id: u.employee_id ?? null, photo: u.photo || null, password_changed_at: u.password_changed_at || null });
}));
app.put('/api/auth/profile', auth, bungkus(async (req, res) => {
  const name = teks(req.body?.name, 80);
  if (!name) return res.status(400).json({ error: 'Nama wajib diisi.' });
  if (!pool) {
    const u = demo.users.find((x) => x.id === req.user.id);
    if (!u) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    u.name = name;
    return res.json({ ok: true, name });
  }
  const { rows } = await pool.query('UPDATE users SET name=$1 WHERE id=$2 RETURNING name', [name, req.user.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  res.json({ ok: true, name: rows[0].name });
}));
app.put('/api/auth/photo', auth, bungkus(async (req, res) => {
  const photo = typeof req.body?.photo === 'string' ? req.body.photo : '';
  if (photo) {
    if (!photo.startsWith('data:image/jpeg;base64,'))
      return res.status(400).json({ error: 'Foto profil harus gambar JPEG terkompres.' });
    const buf = Buffer.from(photo.slice('data:image/jpeg;base64,'.length), 'base64');
    if (!buf.length || buf.length > 300 * 1024)
      return res.status(413).json({ error: 'Foto profil terlalu besar, kompres dulu.' });
    if (buf[0] !== 0xff || buf[1] !== 0xd8)
      return res.status(400).json({ error: 'Foto profil harus gambar JPEG terkompres.' });
  }
  if (!pool) {
    const u = demo.users.find((x) => x.id === req.user.id);
    if (!u) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
    u.photo = photo || null;
    return res.json({ ok: true, photo: u.photo });
  }
  const { rows } = await pool.query('UPDATE users SET photo=$1 WHERE id=$2 RETURNING photo', [photo || null, req.user.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Akun tidak ditemukan.' });
  res.json({ ok: true, photo: rows[0].photo });
}));
app.post('/api/auth/change-password', auth, bungkus(async (req, res) => {
  const saatIni = typeof req.body?.current_password === 'string' ? req.body.current_password : '';
  const baru = typeof req.body?.new_password === 'string' ? req.body.new_password : '';
  if (!saatIni || !baru) return res.status(400).json({ error: 'Kata sandi saat ini dan kata sandi baru wajib diisi.' });
  if (baru.length < 8) return res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
  if (baru === saatIni) return res.status(400).json({ error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.' });
  if (!pool) {
    const u = demo.users.find((x) => x.id === req.user.id);
    if (!u || u.password !== saatIni) return res.status(401).json({ error: 'Kata sandi saat ini salah.' });
    u.password = baru; u.token_version = Number(u.token_version||0)+1;
    u.password_changed_at = new Date().toISOString();
    await cabutBrowserDipercaya(u.id);
    res.setHeader('Set-Cookie', cookieBrowserDipercaya(req, '', 0));
    return res.json({ ok: true, password_changed_at: u.password_changed_at, token: buatTokenSesi(u) });
  }
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!rows[0] || !verifyPw(saatIni, rows[0].password_hash))
    return res.status(401).json({ error: 'Kata sandi saat ini salah.' });
  const upd = await pool.query(
    'UPDATE users SET password_hash=$1, password_changed_at=now(), token_version=token_version+1 WHERE id=$2 RETURNING password_changed_at,token_version',
    [hashPw(baru), req.user.id]);
  await cabutBrowserDipercaya(req.user.id);
  res.setHeader('Set-Cookie', cookieBrowserDipercaya(req, '', 0));
  res.json({ ok: true, password_changed_at: upd.rows[0].password_changed_at, token: buatTokenSesi({ ...req.user, token_version: upd.rows[0].token_version }) });
}));

// ---------- aturan telat / lembur otomatis / BPJS (simulasi) ----------
// Toleransi keterlambatan perusahaan (Pengaturan Umum & GPS, default 5
// menit, semua shift): masuk <= toleransi = Tepat waktu tanpa potongan;
// lewat toleransi = Telat, menit potongan dari AWAL jam masuk shift.
// Lembur: otomatis dari
// clock out user setelah jam pulang shift; Admin tidak input durasi manual.
const menitJam = (t) => { const [a, b] = String(t || '').split(':').map(Number);
  return Number.isFinite(a) && Number.isFinite(b) ? a * 60 + b : null; };
const telatDariAwalShift = (shift, clockIn) => {
  if (shiftOff(shift)) return 0;
  const masuk = menitJam(clockIn), awal = menitJam(shift?.start_time ?? shift?.start);
  if (masuk == null || awal == null) return 0;
  let d = masuk - awal; if (d < -720) d += 1440; if (d > 720) d -= 1440;
  return Math.max(0, d);
};
const toleransiTelatMenit = (settings) => {
  if (settings?.toleransiTelatMenit == null) return 5;
  const n = Number(settings.toleransiTelatMenit);
  return Number.isFinite(n) ? Math.min(240, Math.max(0, Math.round(n))) : 5;
};
const lemburDariClockOut = (shift, clockOut) => {
  if (shiftOff(shift)) return 0;
  const pulang = menitJam(clockOut), awal = menitJam(shift?.start_time ?? shift?.start),
    akhir = menitJam(shift?.end_time ?? shift?.end);
  if (pulang == null || awal == null || akhir == null) return 0;
  const akhirAbs = akhir <= awal ? akhir + 1440 : akhir;
  let pulangAbs = pulang; if (pulangAbs < awal) pulangAbs += 1440;
  const m = pulangAbs - akhirAbs;
  return m > 0 && m <= 720 ? m : 0;
};
// Pulang sebelum jam selesai shift (termasuk shift malam lewat tengah
// malam): selisih menit wajib alasan + persetujuan jalur approval.
const pulangLebihAwalMenit = (shift, clockOut) => {
  if (shiftOff(shift)) return 0;
  const pulang = menitJam(clockOut), awal = menitJam(shift?.start_time ?? shift?.start),
    akhir = menitJam(shift?.end_time ?? shift?.end);
  if (pulang == null || awal == null || akhir == null) return 0;
  const akhirAbs = akhir <= awal ? akhir + 1440 : akhir;
  let pulangAbs = pulang; if (pulangAbs < awal) pulangAbs += 1440;
  const m = akhirAbs - pulangAbs;
  return m > 0 && m <= 1440 ? m : 0;
};
// BPJS simulasi dasarnya HANYA gaji pokok (tunjangan tidak dihitung):
// Kesehatan karyawan 1% memotong gaji, perusahaan 4% informasi slip saja
// (plafon dasar Rp12 jt), JHT karyawan 2%, JP karyawan 1% plafon Rp10.547.400.
const hitungBpjsKaryawan = (gajiPokok) => {
  const dasar = Math.max(0, Number(gajiPokok) || 0);
  const dasarKes = Math.min(dasar, 12000000);
  const kes = Math.round(dasarKes * 0.01);
  const kesPerusahaan = Math.round(dasarKes * 0.04);
  const jht = Math.round(dasar * 0.02);
  const jp = Math.round(Math.min(dasar, 10547400) * 0.01);
  return { dasar_bpjs: dasar, bpjs_kes: kes, bpjs_kes_perusahaan: kesPerusahaan,
    jht, jaminan_pensiun: jp, bpjs_total: kes + jht + jp };
};


// Cuti tahunan prorata: sebelum genap 1 tahun kuota 0. Pada tahun genap
// 1 tahun, kuota = bulan genap s.d. Desember inklusif (masuk Feb -> 11,
// Apr -> 9, Okt -> 3), aktif tepat pada tanggal genap 1 tahun. Januari
// tahun berikutnya kuota normal. Sisa tidak carry-over sampai HR memutuskan.
const tanggalIso = (v) => String(v||'').slice(0,10);
function tanggalGenapSatuTahun(joinDate) {
  const m = tanggalIso(joinDate).match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return null;
  const y=+m[1]+1, mo=+m[2], d=Math.min(+m[3], new Date(y,mo,0).getDate());
  return `${y}-${String(mo).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
function kuotaCutiTahunan(joinDate, year, annual=12) {
  const m=tanggalIso(joinDate).match(/^(\d{4})-(\d{2})-(\d{2})$/); if(!m) return annual;
  const anniversaryYear=+m[1]+1;
  if(year<anniversaryYear) return 0;
  if(year===anniversaryYear) return Math.min(annual, 13-(+m[2]));
  return annual;
}
function hakCutiAktifPada(joinDate, date) {
  const genap=tanggalGenapSatuTahun(joinDate);
  return !genap || date>=genap;
}
async function saldoCutiTahunan(emp, date, annual=12, excludeRequestId=null) {
  const year=Number(String(date).slice(0,4));
  const kuota=kuotaCutiTahunan(emp.join_date, year, annual);
  let reqs;
  if(!pool) reqs=demo.requests;
  else reqs=(await pool.query("SELECT * FROM requests WHERE employee_id=$1 AND status='Disetujui'",[emp.id])).rows;
  const terpakai=reqs.filter(r=>Number(r.employee_id)===Number(emp.id)&&r.status==='Disetujui'&&
    (r.policy||(r.kind==='Cuti'?'Cuti Tahunan':''))==='Cuti Tahunan'&&Number(r.id)!==Number(excludeRequestId))
    .reduce((total,r)=>{
      let cur=new Date(tanggalIso(r.request_date)+'T00:00:00');
      const end=new Date(tanggalIso(r.end_date||r.request_date)+'T00:00:00'); let n=0;
      while(cur<=end){ if(cur.getFullYear()===year)n++; cur.setDate(cur.getDate()+1); }
      return total+n;
    },0);
  const tx=(await ambilRecords('leave_transactions')).map(r=>r.payload)
    .filter(t=>Number(t.empId)===Number(emp.id)&&t.policy==='Cuti Tahunan'&&
      String(t.end||t.start||'').startsWith(String(year))&&!String(t.id).startsWith('req-'));
  const penyesuaian=tx.reduce((a,t)=>a+(Number(t.amount)||0),0);
  const aktif=hakCutiAktifPada(emp.join_date,date);
  return {kuota,terpakai,penyesuaian,sisa:aktif?Math.max(0,kuota-terpakai+penyesuaian):0,
    aktif,genap:tanggalGenapSatuTahun(emp.join_date),year};
}

// ---------- karyawan ----------
// Ekspor/impor Excel 54 kolom: kolom tambahan disimpan apa adanya.
// Kolom sensitif (NPWP/NIK KTP/bank/BPJS/pajak) hanya Super Admin:
// Admin tidak menerima (GET disaring) dan tidak bisa menulis/menghapusnya.
const KOLOM_SENSITIF = ['nik_ktp','npwp','ptkp','tax_status','tax_config','bank_name',
  'bank_account','bank_holder','bpjs_tk','bpjs_kes','passport','passport_exp'];
const KOLOM_EMP = ['nik','name','department','level','status','gender','shift_name','join_date',
  'leave_balance','position','level_raw','status_raw','resign_date','resign_reason','end_date','sign_date',
  'email','phone','phone_alt','birth_place','birth_date','marital','religion','blood',
  'address_ktp','address_domisili','barcode','branch','approval_line','manager','grade','kelas','source_employee_id',
  ...KOLOM_SENSITIF];
const saringSensitif = (row, role) => {
  if (!row || role === 'super_admin') return row;
  const salin = { ...row };
  KOLOM_SENSITIF.forEach((k) => { salin[k] = null; });
  return salin;
};

app.get('/api/employees', auth, bungkus(async (req, res) => {
  // Default: karyawan aktif saja. ?semua=1 (Super Admin/Admin): termasuk resign,
  // dipakai ekspor karyawan dengan filter aktif/resign.
  const semua = req.query.semua === '1' && req.user.role !== 'karyawan';
  let rows;
  if (!pool) rows = demo.employees.filter((e) => e.active && (semua || e.status !== 'Resign'));
  else rows = (await pool.query(
    `SELECT * FROM employees WHERE active ${semua ? '' : "AND status <> 'Resign'"} ORDER BY name`)).rows;
  if (req.user.role === 'karyawan') rows = rows.filter((e) => e.id === req.user.employee_id);
  res.json(rows.map((r) => saringSensitif(r, req.user.role)));
}));

function validasiKaryawan(body) {
  const tgl = (v) => { const x = teks(v, 10); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : null; };
  const d = {
    nik: teks(body?.nik, 40), source_employee_id: teks(body?.source_employee_id ?? body?.nik, 80), name: teks(body?.name), department: teks(body?.department, 60),
    level: teks(body?.level, 40) || 'Operator', status: teks(body?.status, 20) || 'Tetap',
    gender: teks(body?.gender, 20) || null, shift_name: (teks(body?.shift_name ?? body?.shift, 40) || 'Pagi').toUpperCase() === 'OFF' ? 'OFF' : (teks(body?.shift_name ?? body?.shift, 40) || 'Pagi'),
    join_date: tgl(body?.join_date ?? body?.join),
    leave_balance: body?.leave_balance == null || body?.leave_balance === '' ? null : Number(body.leave_balance),
    position: teks(body?.position, 80), level_raw: teks(body?.level_raw, 40),
    status_raw: teks(body?.status_raw, 40), resign_date: tgl(body?.resign_date), resign_reason: teks(body?.resign_reason, 80),
    end_date: tgl(body?.end_date), sign_date: tgl(body?.sign_date),
    email: teks(body?.email, 120), phone: teks(body?.phone, 30), phone_alt: teks(body?.phone_alt, 30),
    birth_place: teks(body?.birth_place, 60), birth_date: tgl(body?.birth_date),
    marital: teks(body?.marital, 30), religion: teks(body?.religion, 30), blood: teks(body?.blood, 10),
    address_ktp: teks(body?.address_ktp, 300), address_domisili: teks(body?.address_domisili, 300),
    barcode: teks(body?.barcode, 60), branch: teks(body?.branch, 120),
    approval_line: teks(body?.approval_line, 120), manager: teks(body?.manager, 120),
    grade: teks(body?.grade, 40), kelas: teks(body?.kelas, 40),
    nik_ktp: teks(body?.nik_ktp, 20), npwp: teks(body?.npwp, 20), ptkp: teks(body?.ptkp, 10),
    tax_status: teks(body?.tax_status, 60), tax_config: teks(body?.tax_config, 60),
    bank_name: teks(body?.bank_name, 60), bank_account: teks(body?.bank_account, 30),
    bank_holder: teks(body?.bank_holder, 120), bpjs_tk: teks(body?.bpjs_tk, 20),
    bpjs_kes: teks(body?.bpjs_kes, 20), passport: teks(body?.passport, 30),
    passport_exp: tgl(body?.passport_exp),
  };
  if (!d.name || !d.department) return { error: 'Nama dan departemen wajib diisi.' };
  if (!STATUS_KARYAWAN.includes(d.status)) return { error: 'Status harus Tetap, Percobaan, Kontrak, Pelatihan, atau Resign.' };
  if (d.gender && !['Laki-laki', 'Perempuan'].includes(d.gender)) return { error: 'Jenis kelamin harus Laki-laki atau Perempuan.' };
  if (d.leave_balance == null) d.leave_balance = hakCutiAktifPada(d.join_date, hariIni())
    ? kuotaCutiTahunan(d.join_date, Number(hariIni().slice(0,4))) : 0;
  if (!Number.isInteger(d.leave_balance) || d.leave_balance < 0 || d.leave_balance > 365)
    return { error: 'Saldo cuti harus bilangan bulat 0–365 hari.' };
  return { d };
}
// Admin tidak menulis kolom sensitif; saat ubah, nilai lama dipertahankan.
function jagaSensitif(d, role, lama) {
  if (role === 'super_admin') return d;
  KOLOM_SENSITIF.forEach((k) => { d[k] = lama ? (lama[k] ?? null) : null; });
  return d;
}
const sqlInsertEmp = `INSERT INTO employees(${KOLOM_EMP.join(',')}) VALUES(${KOLOM_EMP.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`;
const nilaiEmp = (d) => KOLOM_EMP.map((k) => d[k] ?? null);

app.post('/api/employees', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  const { d, error } = validasiKaryawan(req.body);
  if (error) return res.status(400).json({ error });
  jagaSensitif(d, req.user.role, null);
  // ID terisi otomatis di form, tetapi Super Admin/Admin boleh memilih nomor
  // kosong lain. ID kosong dari API lama tetap dialokasikan otomatis.
  const idDiminta = String(req.body?.nik || '').trim();
  d.source_employee_id = '';
  if (!pool) {
    if (idDiminta) {
      const cek = validasiIdKaryawan(idDiminta, demo.employees);
      if (cek.error) return res.status(normalisasiIdKaryawan(idDiminta) ? 409 : 400).json({ error: cek.error });
      d.nik = cek.nik;
      demo.nextEmployeeCode = Math.max(demo.nextEmployeeCode || 0, nomorIdKaryawan(d.nik) + 1);
    } else d.nik = alokasiIdDemo();
    const emp = { id: ++demo.seq, ...d, active: true };
    demo.employees.push(emp);
    await catatAudit(req.user, 'employee.create', 'employee', emp.id, emp.id,
      { nik: emp.nik, idDipilihManual: Boolean(idDiminta) });
    return res.status(201).json(saringSensitif(emp, req.user.role));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const nomorBerikut = await kunciDanBacaNomorId(client);
    if (idDiminta) {
      const nik = normalisasiIdKaryawan(idDiminta);
      if (!nik) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Format ID karyawan harus JWN diikuti angka, contoh JWN0007.' });
      }
      const bentrok = (await client.query(
        'SELECT id,name,status,resign_date FROM employees WHERE active AND upper(nik)=$1 LIMIT 1', [nik])).rows[0];
      if (bentrok) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: pesanIdBentrok(nik, bentrok) });
      }
      d.nik = nik;
    } else d.nik = formatIdKaryawan(nomorBerikut);
    await simpanNomorIdBerikutnya(client, Math.max(nomorBerikut, nomorIdKaryawan(d.nik) + 1));
    const { rows } = await client.query(sqlInsertEmp, nilaiEmp(d));
    await catatAudit(req.user, 'employee.create', 'employee', rows[0].id, rows[0].id,
      { nik: rows[0].nik, idDipilihManual: Boolean(idDiminta) }, client);
    await client.query('COMMIT');
    res.status(201).json(saringSensitif(rows[0], req.user.role));
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e?.code === '23505') return res.status(409).json({ error: pesanIdBentrok(d.nik, null) });
    throw e;
  } finally { client.release(); }
}));

app.put('/api/employees/:id', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  const { d, error } = validasiKaryawan(req.body);
  if (error) return res.status(400).json({ error });
  const idDiminta = String(req.body?.nik || '').trim();
  if (!pool) {
    const emp = demo.employees.find((e) => e.id === Number(req.params.id) && e.active);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    const nikLama = emp.nik;
    if (idDiminta) {
      const cek = validasiIdKaryawan(idDiminta, demo.employees, emp.id);
      if (cek.error) return res.status(normalisasiIdKaryawan(idDiminta) ? 409 : 400).json({ error: cek.error });
      d.nik = cek.nik;
    } else d.nik = emp.nik;
    d.source_employee_id = emp.source_employee_id || '';
    jagaSensitif(d, req.user.role, emp);
    Object.assign(emp, d);
    demo.users.filter((u) => Number(u.employee_id) === Number(emp.id))
      .forEach((u) => { u.employee_code = emp.nik; });
    demo.nextEmployeeCode = Math.max(demo.nextEmployeeCode || 0, nomorIdKaryawan(emp.nik) + 1);
    if (nikLama !== emp.nik) await catatAudit(req.user, 'employee.id_change', 'employee', emp.id, emp.id,
      { nikLama, nikBaru: emp.nik });
    return res.json(saringSensitif(emp, req.user.role));
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const nomorBerikut = await kunciDanBacaNomorId(client);
    const lama = (await client.query(
      'SELECT * FROM employees WHERE id=$1 AND active FOR UPDATE', [req.params.id])).rows[0];
    if (!lama) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    }
    if (idDiminta) {
      const nik = normalisasiIdKaryawan(idDiminta);
      if (!nik) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Format ID karyawan harus JWN diikuti angka, contoh JWN0007.' });
      }
      const bentrok = (await client.query(
        'SELECT id,name,status,resign_date FROM employees WHERE active AND id<>$1 AND upper(nik)=$2 LIMIT 1',
        [req.params.id, nik])).rows[0];
      if (bentrok) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: pesanIdBentrok(nik, bentrok) });
      }
      d.nik = nik;
    } else d.nik = lama.nik;
    d.source_employee_id = lama.source_employee_id || '';
    jagaSensitif(d, req.user.role, lama);
    const setSql = KOLOM_EMP.map((k, i) => `${k}=$${i + 1}`).join(',');
    const { rows } = await client.query(
      `UPDATE employees SET ${setSql} WHERE id=$${KOLOM_EMP.length + 1} AND active RETURNING *`,
      [...nilaiEmp(d), req.params.id]);
    await simpanNomorIdBerikutnya(client, Math.max(nomorBerikut, nomorIdKaryawan(rows[0].nik) + 1));
    if (lama.nik !== rows[0].nik) await catatAudit(req.user, 'employee.id_change', 'employee', rows[0].id, rows[0].id,
      { nikLama: lama.nik, nikBaru: rows[0].nik }, client);
    await client.query('COMMIT');
    res.json(saringSensitif(rows[0], req.user.role));
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e?.code === '23505') return res.status(409).json({ error: pesanIdBentrok(d.nik, null) });
    throw e;
  } finally { client.release(); }
}));

// Impor massal hasil baca Excel di frontend. Employee ID file adalah ID
// sumber: baris baru diberi ID JWN otomatis, ID JWN yang benar-benar kosong
// dipertahankan, dan ID aktif/resign yang masih tersimpan tidak diberikan ke
// orang lain. ID sumber lama disimpan di source_employee_id agar impor ulang
// memperbarui orang yang sama. mode 'perbarui': shift & saldo cuti lama
// dipertahankan. mode 'tambah': yang sudah ada dilewati. ID kosong tetap
// diberi JWN baru, tetapi impor ulang file tanpa ID tidak bisa dicocokkan.
app.post('/api/employees/import', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  const rowsIn = Array.isArray(req.body?.rows) ? req.body.rows : [];
  const mode = req.body?.mode === 'tambah' ? 'tambah' : 'perbarui';
  if (!rowsIn.length) return res.status(400).json({ error: 'Tidak ada baris untuk diimpor.' });
  if (rowsIn.length > 5000) return res.status(400).json({ error: 'Maksimal 5.000 baris per impor.' });
  let baru = 0, diperbarui = 0, dilewati = 0;
  const siap = [];
  for (const r of rowsIn) {
    const { d, error } = validasiKaryawan(r);
    if (error) { dilewati++; continue; }
    siap.push(d);
  }
  const kunci = (v) => String(v || '').replace(/\s+/g, '').toUpperCase();
  if (!pool) {
    let nomorBerikut = nomorIdBerikutnyaDari(demo.employees, demo.nextEmployeeCode || 0);
    for (const d of siap) {
      const idSumber = String(d.source_employee_id || d.nik || '').trim();
      const idSumberJwn = normalisasiIdKaryawan(idSumber);
      const tersimpan = demo.employees.filter((e) => e.active);
      const lama = idSumber
        ? tersimpan.find((e) => normalisasiIdKaryawan(e.nik) === (idSumberJwn || kunci(idSumber)))
          || tersimpan.find((e) => e.source_employee_id && kunci(e.source_employee_id) === kunci(idSumber))
        : null;
      if (lama) {
        if (mode !== 'perbarui') { dilewati++; continue; }
        jagaSensitif(d, req.user.role, lama);
        Object.assign(lama, d, {
          nik: lama.nik,
          source_employee_id: lama.source_employee_id || (idSumberJwn !== normalisasiIdKaryawan(lama.nik) ? idSumber : ''),
          shift_name: lama.shift_name, leave_balance: lama.leave_balance, active: true,
        });
        diperbarui++;
      } else {
        jagaSensitif(d, req.user.role, null);
        d.nik = idSumberJwn && !tersimpan.some((e) => normalisasiIdKaryawan(e.nik) === idSumberJwn)
          ? idSumberJwn : formatIdKaryawan(nomorBerikut);
        nomorBerikut = Math.max(nomorBerikut, (nomorIdKaryawan(d.nik) ?? -1) + 1);
        d.source_employee_id = idSumberJwn !== d.nik ? idSumber : '';
        demo.employees.push({ id: ++demo.seq, ...d, shift_name: 'Pagi', active: true });
        baru++;
      }
    }
    demo.nextEmployeeCode = nomorBerikut;
    await catatAudit(req.user, 'employee.import', 'employee', '', null, { baru, diperbarui, dilewati, mode });
    return res.json({ baru, diperbarui, dilewati });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let nomorBerikut = await kunciDanBacaNomorId(client);
    for (const d of siap) {
      const idSumber = String(d.source_employee_id || d.nik || '').trim();
      const idSumberJwn = normalisasiIdKaryawan(idSumber);
      let lama = null;
      if (idSumber) {
        lama = (await client.query(
          `SELECT * FROM employees
           WHERE active AND (upper(nik)=$1 OR upper(COALESCE(source_employee_id,''))=$2)
           ORDER BY CASE WHEN upper(nik)=$1 THEN 0 ELSE 1 END, id LIMIT 1`,
          [idSumberJwn || kunci(idSumber), kunci(idSumber)])).rows[0] || null;
      }
      if (lama) {
        if (mode !== 'perbarui') { dilewati++; continue; }
        jagaSensitif(d, req.user.role, lama);
        d.nik = lama.nik;
        d.source_employee_id = lama.source_employee_id
          || (idSumberJwn !== normalisasiIdKaryawan(lama.nik) ? idSumber : '');
        d.shift_name = lama.shift_name; d.leave_balance = lama.leave_balance;
        const setSql = KOLOM_EMP.map((k, i) => `${k}=$${i + 1}`).join(',');
        await client.query(`UPDATE employees SET ${setSql}, active=true WHERE id=$${KOLOM_EMP.length + 1}`,
          [...nilaiEmp(d), lama.id]);
        diperbarui++;
      } else {
        jagaSensitif(d, req.user.role, null);
        let nik = null;
        if (idSumberJwn) {
          const bentrok = (await client.query(
            'SELECT 1 FROM employees WHERE active AND upper(nik)=$1 LIMIT 1', [idSumberJwn])).rows[0];
          if (!bentrok) nik = idSumberJwn;
        }
        d.nik = nik || formatIdKaryawan(nomorBerikut);
        nomorBerikut = Math.max(nomorBerikut, (nomorIdKaryawan(d.nik) ?? -1) + 1);
        d.source_employee_id = idSumberJwn !== d.nik ? idSumber : '';
        d.shift_name = 'Pagi';
        await client.query(sqlInsertEmp, nilaiEmp(d));
        baru++;
      }
    }
    await simpanNomorIdBerikutnya(client, nomorBerikut);
    await catatAudit(req.user, 'employee.import', 'employee', '', null, { baru, diperbarui, dilewati, mode }, client);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally { client.release(); }
  res.json({ baru, diperbarui, dilewati });
}));
app.delete('/api/employees/:id', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  if (!pool) {
    const emp = demo.employees.find((e) => e.id === Number(req.params.id) && e.active);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    const nikDihapus = emp.nik;
    emp.active = false;
    demo.users.filter((u)=>Number(u.employee_id)===Number(emp.id)).forEach((u)=>{u.disabled_at=new Date().toISOString();u.employee_code='';u.token_version=Number(u.token_version||0)+1;});
    await catatAudit(req.user,'employee.delete','employee',emp.id,emp.id,{nik:nikDihapus,nama:emp.name,status:emp.status});
  } else {
    const client = await pool.connect();
    try { await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('lockin-employee-code'))");
      const { rows } = await client.query(
        'UPDATE employees SET active=false WHERE id=$1 AND active RETURNING id,nik,name,status', [req.params.id]);
      if (!rows[0]) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Karyawan tidak ditemukan.' }); }
      await client.query('UPDATE users SET disabled_at=now(), token_version=token_version+1 WHERE employee_id=$1', [req.params.id]);
      await catatAudit(req.user,'employee.delete','employee',req.params.id,Number(req.params.id),
        {nik:rows[0].nik,nama:rows[0].name,status:rows[0].status},client);
      await client.query('COMMIT');
    } catch(e){ await client.query('ROLLBACK').catch(()=>{}); throw e; } finally { client.release(); }
  }
  res.json({ ok: true });
}));

// ---------- checklist Onboarding / Offboarding ----------
// Onboarding hanya karyawan aktif; Offboarding hanya karyawan resign.
// Checklist terhubung ke baris karyawan yang sama (bukan daftar terpisah):
// karyawan baru otomatis tampil di Onboarding, yang diproses Resign otomatis
// tampil di Offboarding. Hanya Super Admin/Admin.
const CHECKLIST_ITEMS = {
  onboarding: ['data', 'akun', 'shift', 'atasan', 'orientasi', 'aset', 'bpjs'],
  offboarding: ['resign', 'serah', 'aset', 'akun', 'gaji', 'dokumen', 'arsip'],
};
const sudahResignServer = (e) => !!e?.resign_date || e?.status === 'Resign';
app.get('/api/employee-checklists', auth, hanya('super_admin', 'admin'), bungkus(async (_req, res) => {
  if (!pool) {
    const aktif = new Set(demo.employees.filter((e) => e.active).map((e) => e.id));
    return res.json({ checklists: Object.values(demo.checklists).filter((c) => aktif.has(c.employee_id)) });
  }
  const { rows } = await pool.query(
    `SELECT c.employee_id, c.kind, c.items, c.note, c.updated_at, u.name AS updated_by_name
     FROM employee_checklists c
     JOIN employees e ON e.id = c.employee_id AND e.active
     LEFT JOIN users u ON u.id = c.updated_by
     ORDER BY c.updated_at DESC`);
  res.json({ checklists: rows });
}));
app.put('/api/employee-checklists/:employeeId/:kind', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  const kind = teks(req.params.kind, 20);
  const kunciItem = CHECKLIST_ITEMS[kind];
  if (!kunciItem) return res.status(400).json({ error: 'Jenis checklist harus onboarding atau offboarding.' });
  const emp = await ambilKaryawan(req.params.employeeId);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  if (kind === 'onboarding' && sudahResignServer(emp))
    return res.status(400).json({ error: 'Karyawan sudah resign: gunakan checklist Offboarding.' });
  if (kind === 'offboarding' && !sudahResignServer(emp))
    return res.status(400).json({ error: 'Offboarding khusus karyawan resign. Proses Resign dulu dari menu Aksi karyawan.' });
  const masuk = (req.body?.items && typeof req.body.items === 'object') ? req.body.items : {};
  const items = {};
  kunciItem.forEach((k) => { items[k] = masuk[k] === true; });
  const note = teks(req.body?.note, 500);
  if (!pool) {
    const entri = { employee_id: emp.id, kind, items, note,
      updated_by_name: req.user.name || '', updated_at: new Date().toISOString() };
    demo.checklists[emp.id + ':' + kind] = entri;
    return res.json({ checklist: entri });
  }
  const { rows } = await pool.query(
    `INSERT INTO employee_checklists(employee_id, kind, items, note, updated_by, updated_at)
     VALUES($1,$2,$3::jsonb,$4,$5,now())
     ON CONFLICT(employee_id, kind) DO UPDATE
       SET items=EXCLUDED.items, note=EXCLUDED.note,
           updated_by=EXCLUDED.updated_by, updated_at=now()
     RETURNING employee_id, kind, items, note, updated_at`,
    [emp.id, kind, JSON.stringify(items), note, req.user.id || null]);
  res.json({ checklist: { ...rows[0], updated_by_name: req.user.name || '' } });
}));

// ---------- shift ----------
app.get('/api/shifts', auth, bungkus(async (_req, res) => {
  res.json(await ambilSemuaShift());
}));
app.post('/api/shifts', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  const name = teks(req.body?.name, 40);
  const start = teks(req.body?.start_time ?? req.body?.start, 5);
  const end = teks(req.body?.end_time ?? req.body?.end, 5);
  const grace = Number(req.body?.grace_minutes ?? req.body?.grace ?? 10);
  if (name.toUpperCase() === 'OFF')
    return res.status(409).json({ error: 'OFF adalah shift sistem libur/ganti hari dan tidak bisa dibuat ulang.' });
  if (!name || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end))
    return res.status(400).json({ error: 'Nama shift, jam masuk, dan jam pulang wajib format HH:MM.' });
  if (!Number.isInteger(grace) || grace < 0 || grace > 240)
    return res.status(400).json({ error: 'Toleransi telat harus 0–240 menit.' });
  if (!pool) {
    if (demo.shifts.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      return res.status(409).json({ error: 'Nama shift sudah ada.' });
    const s = { id: ++demo.seq, name, start_time: start, end_time: end, grace_minutes: grace, is_off: false };
    demo.shifts.push(s);
    return res.status(201).json(s);
  }
  const ada = (await pool.query('SELECT id FROM shifts WHERE lower(name)=lower($1) LIMIT 1', [name])).rows[0];
  if (ada) return res.status(409).json({ error: 'Nama shift sudah ada.' });
  const { rows } = await pool.query(
    'INSERT INTO shifts(name,start_time,end_time,grace_minutes,is_off) VALUES($1,$2,$3,$4,false) RETURNING *', [name, start, end, grace]);
  res.status(201).json(normalisasiShift(rows[0]));
}));
app.delete('/api/shifts/:id', auth, hanya('super_admin', 'admin'), bungkus(async (req, res) => {
  if (!pool) {
    const target = demo.shifts.find((s) => s.id === Number(req.params.id));
    if (shiftOff(target)) return res.status(409).json({ error: 'OFF adalah shift sistem libur/ganti hari dan tidak bisa dihapus.' });
    if (target && demo.employees.some((e)=>e.active && e.shift_name===target.name))
      return res.status(409).json({ error:'Shift masih dipakai karyawan aktif. Pindahkan jadwal mereka dulu.' });
    const i = demo.shifts.findIndex((s) => s.id === Number(req.params.id));
    if (i < 0) return res.status(404).json({ error: 'Shift tidak ditemukan.' });
    demo.shifts.splice(i, 1);
  } else {
    const target = (await pool.query('SELECT * FROM shifts WHERE id=$1', [req.params.id])).rows[0];
    if (!target) return res.status(404).json({ error: 'Shift tidak ditemukan.' });
    if (shiftOff(target)) return res.status(409).json({ error: 'OFF adalah shift sistem libur/ganti hari dan tidak bisa dihapus.' });
    const dipakai = (await pool.query('SELECT COUNT(*)::int AS n FROM employees e JOIN shifts s ON s.name=e.shift_name WHERE s.id=$1 AND e.active',[req.params.id])).rows[0].n;
    if (dipakai) return res.status(409).json({ error:'Shift masih dipakai '+dipakai+' karyawan aktif. Pindahkan jadwal mereka dulu.' });
    const { rowCount } = await pool.query('DELETE FROM shifts WHERE id=$1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Shift tidak ditemukan.' });
  }
  res.json({ ok: true });
}));

// ---------- absensi ----------
// Absen masuk/pulang: GPS + selfie. Luar radius TIDAK ditolak — dicatat + pengajuan persetujuan.
app.post('/api/attendance/clock', auth, bungkus(async (req, res) => {
  const type = teks(req.body?.type, 10);
  if (!['Masuk', 'Pulang'].includes(type)) return res.status(400).json({ error: 'Tipe absensi harus Masuk atau Pulang.' });
  // Semua role (Super Admin/Admin/Karyawan) absen hanya untuk dirinya:
  // employee_id selalu dari token, bukan dari kiriman HP.
  let employeeId = req.user.employee_id ?? null;
  const diminta = req.body?.employee_id ?? req.body?.empId ?? null;
  if (!employeeId) return res.status(403).json({ error: 'Akun Anda belum terhubung ke data karyawan. Hubungi HR.' });
  if (diminta != null && Number(diminta) !== Number(employeeId))
    return res.status(403).json({ error: 'Anda hanya bisa absen untuk diri sendiri.' });
  if (!Number.isInteger(Number(employeeId)))
    return res.status(400).json({ error: 'Akun Anda belum terhubung ke data karyawan. Hubungi HR.' });
  employeeId = Number(employeeId);
  const emp = await ambilKaryawan(employeeId);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  const shiftHariIni = await shiftEfektif(emp, hariIni());
  if (shiftOff(shiftHariIni)) {
    let sudahMasuk = false;
    if (!pool) sudahMasuk = demo.attendance.some((a) => a.employee_id === employeeId && a.work_date === hariIni() && a.type === 'Masuk');
    else sudahMasuk = Boolean((await pool.query(
      "SELECT 1 FROM attendance WHERE employee_id=$1 AND work_date=$2 AND type='Masuk' LIMIT 1",
      [employeeId, hariIni()])).rows[0]);
    if (type === 'Masuk')
      return res.status(409).json({ error: 'Hari ini jadwal Anda OFF (libur/ganti hari), clock in tidak diperlukan.', shift: 'OFF' });
    if (type === 'Pulang' && !sudahMasuk)
      return res.status(409).json({ error: 'Hari ini jadwal Anda OFF dan belum ada clock in, clock out tidak diperlukan.', shift: 'OFF' });
    // Sudah clock in sebelum roster diubah ke OFF: Pulang tetap boleh untuk
    // menutup hari, tetapi status tidak telat dan lembur dihitung 0.
  }

  const settings = await ambilSettings();
  const lat = req.body?.lat ?? req.body?.latitude ?? null;
  const lng = req.body?.lng ?? req.body?.longitude ?? null;
  if (settings.gps && (lat == null || lng == null))
    return res.status(400).json({ error: 'Lokasi GPS wajib untuk absensi.' });
  if ((lat != null && (typeof lat !== 'number' || lat < -90 || lat > 90)) ||
      (lng != null && (typeof lng !== 'number' || lng < -180 || lng > 180)))
    return res.status(400).json({ error: 'Koordinat GPS tidak valid.' });
  const selfie = typeof req.body?.selfie === 'string' ? req.body.selfie : '';
  // Swafoto opsional seperti Talenta mobile; settings.selfie hanya menampilkan opsinya.

  const accuracy = req.body?.accuracy ?? req.body?.acc ?? null;
  const gpsTime = req.body?.gps_timestamp ?? req.body?.gpsTimestamp ?? null;
  const accuracyMax = Math.min(200, Math.max(10, Number(settings.gpsAccuracyMax) || 50));
  if (settings.gps) {
    if (typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 1000)
      return res.status(400).json({ error: 'Akurasi GPS tidak terbaca. Muat ulang GPS di area terbuka lalu coba lagi.' });
    if (accuracy > accuracyMax)
      return res.status(400).json({ error: `GPS belum cukup akurat (±${Math.round(accuracy)} m, batas ±${accuracyMax} m). Pindah ke area terbuka, muat ulang GPS, lalu coba lagi.` });
    const gpsMs = typeof gpsTime === 'number' ? gpsTime : Date.parse(gpsTime || '');
    if (!Number.isFinite(gpsMs) || Math.abs(Date.now() - gpsMs) > 60 * 1000)
      return res.status(400).json({ error: 'Lokasi GPS sudah basi. Muat ulang GPS lalu segera kirim absensi.' });
  }
  const distance = (lat != null && lng != null) ? distM(settings.lat, settings.lng, lat, lng) : null;
  // Radius ketat (default): posisi hanya dianggap di dalam bila seluruh
  // lingkaran ketidakpastian GPS berada di dalam radius kantor.
  const outside = distance != null && (settings.radiusStrict === false
    ? distance > settings.radius
    : distance + Math.ceil(accuracy || 0) > settings.radius);
  let status = 'Tepat waktu';
  if (outside) status = 'Di luar radius';
  else if (type === 'Masuk' && !shiftOff(shiftHariIni)) {
    const shift = shiftHariIni;
    if (shift?.start_time) {
      const jam = jamZona(new Date());
      const keMenit = (s) => Number(String(s).slice(0, 2)) * 60 + Number(String(s).slice(3, 5));
      let selisih = keMenit(jam) - keMenit(shift.start_time);
      if (selisih < -720) selisih += 1440; // shift malam lewat tengah malam
      if (selisih > toleransiTelatMenit(settings)) status = 'Telat';
    }
  }

  const jamSekarang = jamZona(new Date());
  const awalMenit = type === 'Pulang' ? pulangLebihAwalMenit(shiftHariIni, jamSekarang) : 0;
  const alasanPulangAwal = teks(req.body?.early_reason ?? req.body?.earlyReason ?? req.body?.note, 500);
  if (awalMenit > 0 && !alasanPulangAwal)
    return res.status(400).json({
      error: `Clock out ${awalMenit} menit sebelum jam selesai shift (${String(shiftHariIni.end_time).slice(0,5)}). Alasan pulang lebih awal wajib diisi dan akan masuk persetujuan atasan/Super Admin.`,
      earlyClockOut: true, earlyMinutes: awalMenit,
      shiftName: shiftHariIni.name, shiftStart: String(shiftHariIni.start_time).slice(0,5),
      shiftEnd: String(shiftHariIni.end_time).slice(0,5), clockOut: jamSekarang,
    });
  if (awalMenit > 0 && !outside) status = 'Pulang lebih awal';
  const detailAbsensi = awalMenit > 0 ? {
    earlyClockOut: true, shiftName: shiftHariIni.name,
    shiftStart: String(shiftHariIni.start_time).slice(0,5),
    shiftEnd: String(shiftHariIni.end_time).slice(0,5),
    clockOut: jamSekarang, earlyMinutes: awalMenit,
    earlyReason: alasanPulangAwal, outsideRadius: outside,
  } : (outside ? { outsideRadius: true } : {});

  let selfiePath = null;
  if (selfie) {
    if (!selfie.startsWith('data:image/jpeg;base64,'))
      return res.status(400).json({ error: 'Selfie harus gambar JPEG terkompres.' });
    const buf = Buffer.from(selfie.slice('data:image/jpeg;base64,'.length), 'base64');
    if (!buf.length || buf.length > 400 * 1024)
      return res.status(413).json({ error: 'Selfie terlalu besar, kompres dulu di HP.' });
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'Selfie harus gambar JPEG terkompres.' });
    selfiePath = `${Date.now()}-${employeeId}-${crypto.randomBytes(6).toString('hex')}.jpg`;
    await fs.promises.writeFile(path.join(UPLOAD_DIR, selfiePath), buf);
  }

  const catatan = awalMenit > 0 ? alasanPulangAwal : teks(req.body?.note, 500);
  const note = catatan || (outside ? 'Menunggu persetujuan' : selfie ? 'GPS + swafoto' : 'GPS · swafoto opsional tidak diambil');
  const idempotencyKey = teks(req.get('idempotency-key') || req.body?.idempotency_key, 100) || null;
  if (!pool) {
    const lama = demo.attendance.find((a)=> (idempotencyKey && a.idempotency_key===idempotencyKey) ||
      (a.employee_id===employeeId && a.work_date===hariIni() && a.type===type));
    if (lama) return res.status(409).json({ error:`Absen ${type} hari ini sudah tercatat. Bila jamnya salah, ajukan koreksi absensi.`, record:lama });
  }
  let record;
  if (!pool) {
    record = {
      id: ++demo.seq, employee_id: employeeId, work_date: hariIni(), type,
      clock_time: new Date().toISOString(), latitude: lat, longitude: lng,
      distance_m: distance, accuracy_m: accuracy == null ? null : Math.round(accuracy),
      gps_time: gpsTime ? new Date(gpsTime).toISOString() : null, status, selfie_path: selfiePath, note, idempotency_key:idempotencyKey,
      detail: detailAbsensi,
    };
    demo.attendance.unshift(record);
    if (outside || awalMenit > 0) demo.requests.unshift({
      id: ++demo.seq, employee_id: employeeId, kind: 'Koreksi Absensi', request_date: hariIni(),
      reason: awalMenit > 0
        ? `Pulang lebih awal ${awalMenit} menit (shift ${detailAbsensi.shiftName} ${detailAbsensi.shiftStart}–${detailAbsensi.shiftEnd}, clock out ${jamSekarang}): ${alasanPulangAwal}${outside ? ` · juga di luar radius ketat (${distance} m, akurasi ±${Math.round(accuracy || 0)} m, radius ${settings.radius} m)` : ''}`
        : `Absen ${type} di luar radius ketat (${distance} m, akurasi ±${Math.round(accuracy || 0)} m, radius ${settings.radius} m)`,
      status: 'Menunggu', detail: { ...detailAbsensi, attendance_id: record.id, distance, accuracy: Math.round(accuracy || 0) },
      ...ruteUntuk(emp.level, await ambilRute()), created_at: new Date().toISOString(),
    });
    if (awalMenit > 0) await catatAudit(req.user, 'attendance.early_clock_out', 'attendance',
      `${employeeId}|${hariIni()}`, employeeId, detailAbsensi);
  } else {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`lockin-clock-${employeeId}-${hariIni()}-${type}`]);
      const lama = (await client.query(
        `SELECT * FROM attendance WHERE ($1::text IS NOT NULL AND idempotency_key=$1)
           OR (employee_id=$2 AND work_date=$3 AND type=$4) ORDER BY id LIMIT 1`,
        [idempotencyKey, employeeId, hariIni(), type])).rows[0];
      if (lama) { await client.query('ROLLBACK');
        return res.status(409).json({ error:`Absen ${type} hari ini sudah tercatat. Bila jamnya salah, ajukan koreksi absensi.`, record:lama }); }
      const { rows } = await client.query(
        `INSERT INTO attendance(employee_id,work_date,type,latitude,longitude,distance_m,accuracy_m,gps_time,status,selfie_path,note,idempotency_key,detail)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) RETURNING *`,
        [employeeId, hariIni(), type, lat, lng, distance, accuracy == null ? null : Math.round(accuracy),
         gpsTime ? new Date(gpsTime) : null, status, selfiePath, note, idempotencyKey, JSON.stringify(detailAbsensi)]);
      record = rows[0];
      if (outside || awalMenit > 0) {
        const rute = ruteUntuk(emp.level, await ambilRute());
        await client.query(
          "INSERT INTO requests(employee_id,kind,request_date,reason,status,approver_type,approver_position,detail) VALUES($1,'Koreksi Absensi',$2,$3,'Menunggu',$4,$5,$6::jsonb)",
          [employeeId, hariIni(),
           awalMenit > 0
             ? `Pulang lebih awal ${awalMenit} menit (shift ${detailAbsensi.shiftName} ${detailAbsensi.shiftStart}–${detailAbsensi.shiftEnd}, clock out ${jamSekarang}): ${alasanPulangAwal}${outside ? ` · juga di luar radius ketat (${distance} m, akurasi ±${Math.round(accuracy || 0)} m, radius ${settings.radius} m)` : ''}`
             : `Absen ${type} di luar radius ketat (${distance} m, akurasi ±${Math.round(accuracy || 0)} m, radius ${settings.radius} m)`,
           rute.approver_type, rute.approver_position,
           JSON.stringify({ ...detailAbsensi, attendance_id: record.id, distance, accuracy: Math.round(accuracy || 0) })]);
      }
      if (awalMenit > 0) await catatAudit(req.user, 'attendance.early_clock_out', 'attendance',
        `${employeeId}|${hariIni()}`, employeeId, detailAbsensi, client);
      await client.query('COMMIT');
    } catch(e){ await client.query('ROLLBACK').catch(()=>{}); throw e; } finally { client.release(); }
  }
  res.status(201).json({ ...record, detail: detailAbsensi, earlyClockOut: awalMenit > 0, earlyMinutes: awalMenit, distance, accuracy: accuracy == null ? null : Math.round(accuracy), radius: settings.radius, radiusStrict: settings.radiusStrict !== false });
}));

app.get('/api/attendance', auth, bungkus(async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 1000);
  const tanggal = teks(req.query.date, 10);
  const dari = teks(req.query.from, 10);
  const sampai = teks(req.query.to, 10);
  for (const t of [tanggal, dari, sampai])
    if (t && !/^\d{4}-\d{2}-\d{2}$/.test(t)) return res.status(400).json({ error: 'Tanggal harus format YYYY-MM-DD.' });
  let rows;
  if (!pool) {
    rows = [...demo.attendance].sort((a, b) => String(b.clock_time).localeCompare(String(a.clock_time)));
  } else {
    const syarat = [], nilai = [];
    if (tanggal) { nilai.push(tanggal); syarat.push(`a.work_date=$${nilai.length}`); }
    if (dari) { nilai.push(dari); syarat.push(`a.work_date>=$${nilai.length}`); }
    if (sampai) { nilai.push(sampai); syarat.push(`a.work_date<=$${nilai.length}`); }
    if (req.user.role === 'karyawan') { nilai.push(req.user.employee_id); syarat.push(`a.employee_id=$${nilai.length}`); }
    else if (req.query.employee_id) { nilai.push(Number(req.query.employee_id)); syarat.push(`a.employee_id=$${nilai.length}`); }
    nilai.push(limit);
    rows = (await pool.query(
      `SELECT a.*, e.name AS employee_name FROM attendance a LEFT JOIN employees e ON e.id=a.employee_id
       ${syarat.length ? 'WHERE ' + syarat.join(' AND ') : ''} ORDER BY a.clock_time DESC LIMIT $${nilai.length}`, nilai)).rows;
  }
  if (!pool) {
    if (tanggal) rows = rows.filter((a) => a.work_date === tanggal);
    if (dari) rows = rows.filter((a) => a.work_date >= dari);
    if (sampai) rows = rows.filter((a) => a.work_date <= sampai);
    rows = rows.map((a) => ({ ...a, employee_name: demo.employees.find((e) => e.id === a.employee_id)?.name || '-' }));
  }
  if (req.user.role === 'karyawan') rows = rows.filter((a) => a.employee_id === req.user.employee_id);
  else if (req.query.employee_id) rows = rows.filter((a) => a.employee_id === Number(req.query.employee_id));
  rows = rows.slice(0, limit).map((a) => ({
    ...a,
    work_date: String(a.work_date).slice(0, 10),
    selfie_url: a.selfie_path ? `/api/attendance/selfie/${a.selfie_path}` : null,
    selfie_path: undefined,
  }));
  res.json(rows);
}));

// Lihat selfie: hanya Super Admin/Admin, nama file dijaga dari path traversal.
app.get('/api/attendance/selfie/:file', auth, bungkus(async (req, res) => {
  const nama = path.basename(req.params.file);
  if (req.user.role === 'karyawan') {
    let milik = false;
    if (!pool) milik = demo.attendance.some((a)=>a.selfie_path===nama && Number(a.employee_id)===Number(req.user.employee_id));
    else milik = Boolean((await pool.query('SELECT 1 FROM attendance WHERE selfie_path=$1 AND employee_id=$2 LIMIT 1',[nama,req.user.employee_id])).rows[0]);
    if (!milik) return res.status(403).json({ error:'Selfie ini bukan milik Anda.' });
  }
  if (!/^[\w.-]+\.jpg$/.test(nama)) return res.status(400).json({ error: 'Nama file tidak valid.' });
  const penuh = path.resolve(UPLOAD_DIR, nama);
  if (!penuh.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(penuh))
    return res.status(404).json({ error: 'Foto selfie tidak ditemukan.' });
  res.type('jpg').sendFile(penuh);
}));


// Edit/hapus absensi oleh Super Admin/Admin: override tersimpan server +
// audit log, bukan lagi localStorage browser pengedit.
app.put('/api/attendance/edit', auth, hanya('super_admin','admin'), bungkus(async (req, res) => {
  const empId = Number(req.body?.employee_id), date = teks(req.body?.date,10);
  const edit = req.body?.edit;
  if (!Number.isInteger(empId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !edit || typeof edit!=='object')
    return res.status(400).json({ error:'Karyawan, tanggal, dan isi edit absensi wajib valid.' });
  const emp = await ambilKaryawan(empId); if (!emp) return res.status(404).json({error:'Karyawan tidak ditemukan.'});
  const namaShift = teks(edit.shift,40).toUpperCase() === 'OFF' ? 'OFF' : teks(edit.shift,40);
  if (namaShift && !(await ambilShift(namaShift)))
    return res.status(400).json({error:'Shift tidak ditemukan.'});
  const bersih = namaShift === 'OFF'
    ? { shift:'OFF', clockIn:'', clockOut:'', kemarin:false, timeOff:'', hapus:!!edit.hapus,
        otBefore:'00:00', otBeforeBreak:'00:00', otAfter:'00:00', otAfterBreak:'00:00' }
    : { shift:namaShift, clockIn:teks(edit.clockIn,5), clockOut:teks(edit.clockOut,5),
        kemarin:!!edit.kemarin, timeOff:teks(edit.timeOff,80), hapus:!!edit.hapus,
        otBefore:'00:00', otBeforeBreak:'00:00', otAfter:'00:00', otAfterBreak:'00:00' };
  for (const jam of [bersih.clockIn,bersih.clockOut]) if (jam && !/^\d{2}:\d{2}$/.test(jam))
    return res.status(400).json({error:'Jam absensi harus format HH:MM.'});
  const key = `${empId}|${date}`;
  const row = await simpanRecord('attendance_edits', key, empId, bersih, req.user);
  await catatAudit(req.user, bersih.hapus?'attendance.delete':'attendance.edit','attendance',key,empId,bersih);
  res.json({ edit: row.payload });
}));
app.get('/api/attendance/history', auth, hanya('super_admin','admin'), bungkus(async (req, res) => {
  const empId = Number(req.query.employee_id), date = teks(req.query.date,10);
  let rows;
  if (!pool) rows = demo.audit.filter((a)=>a.entity==='attendance' && (!empId||a.employee_id===empId) && (!date||a.entity_id.endsWith('|'+date)));
  else rows = (await pool.query(
    `SELECT * FROM audit_log WHERE entity='attendance'
       AND ($1::int IS NULL OR employee_id=$1) AND ($2::text='' OR entity_id LIKE '%|'||$2)
     ORDER BY created_at DESC LIMIT 300`, [empId||null,date])).rows;
  res.json({ rows });
}));

async function terapkanGantiShift(r, user, client = pool) {
  if (r.kind !== 'Ganti Shift') return;
  const emp = await ambilKaryawan(r.employee_id);
  const tujuanRaw = teks(r.detail?.shiftBaru, 40);
  const tujuan = tujuanRaw.toUpperCase() === 'OFF' ? 'OFF' : tujuanRaw;
  if (!emp || !tujuan || !(await ambilShift(tujuan))) return;
  const date = String(r.request_date).slice(0, 10);
  const key = `${emp.id}_${date}`;
  if (tujuan === emp.shift_name) {
    if (!pool) await hapusRecord('roster_shifts', key);
    else await client.query('DELETE FROM lockin_records WHERE domain=$1 AND record_key=$2', ['roster_shifts', key]);
  } else {
    await simpanRecord('roster_shifts', key, emp.id, { empId: emp.id, date, shift: tujuan }, user, client);
  }
}

// ---------- pengajuan / persetujuan ----------
app.get('/api/requests', auth, bungkus(async (req, res) => {
  let rows;
  if (!pool) rows = demo.requests.map((r) => ({ ...r, name: demo.employees.find((e) => e.id === r.employee_id)?.name || '-' }));
  else rows = (await pool.query(
    'SELECT r.*, e.name FROM requests r LEFT JOIN employees e ON e.id=r.employee_id ORDER BY r.created_at DESC LIMIT 500')).rows;
  if (req.user.role === 'karyawan') {
    const saya = await karyawanSaya(req.user);
    rows = rows.filter((r) => r.employee_id === req.user.employee_id
      || (r.approver_type === 'job_position' && saya && r.approver_position === saya.level
          && r.employee_id !== req.user.employee_id));
  }
  res.json(rows.map((r) => { const detail = { ...(r.detail||{}) };
    if (Array.isArray(detail.attachments)) detail.attachments = detail.attachments.map(({path, ...a}) => a);
    return { ...r, request_date: String(r.request_date).slice(0, 10), end_date:r.end_date?String(r.end_date).slice(0,10):null, detail }; }));
}));

app.post('/api/requests', auth, bungkus(async (req, res) => {
  const kind = teks(req.body?.kind, 40);
  const date = teks(req.body?.request_date ?? req.body?.date, 10);
  const reason = teks(req.body?.reason, 500);
  if (!JENIS_PENGAJUAN.includes(kind)) return res.status(400).json({ error: 'Jenis pengajuan tidak dikenal.' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'Tanggal pengajuan wajib format YYYY-MM-DD.' });
  if (!reason) return res.status(400).json({ error: 'Alasan pengajuan wajib diisi.' });
  let employeeId = req.user.employee_id ?? null;
  const diminta = req.body?.employee_id ?? req.body?.empId ?? null;
  if (req.user.role === 'karyawan') {
    if (!employeeId) return res.status(403).json({ error: 'Akun Anda belum terhubung ke data karyawan. Hubungi HR.' });
    if (diminta != null && Number(diminta) !== Number(employeeId))
      return res.status(403).json({ error: 'Karyawan hanya bisa mengajukan untuk dirinya sendiri.' });
  } else if (diminta != null) employeeId = Number(diminta);
  const pemohon = employeeId ? await ambilKaryawan(employeeId) : null;
  if (!pemohon) return res.status(400).json({ error: 'Pilih karyawan yang mengajukan.' });
  employeeId = Number(employeeId);
  const POLICY_VALID = { Cuti:['Cuti Tahunan','Cuti Melahirkan','Izin Khusus'],
    Sakit:['Sakit Dengan Surat Dokter','Sakit Tanpa Surat Dokter'], Izin:['Izin Khusus','Cuti Tahunan'] };
  let policy = teks(req.body?.policy, 80) || (kind === 'Cuti' ? 'Cuti Tahunan' : '');
  if (POLICY_VALID[kind] && !POLICY_VALID[kind].includes(policy))
    return res.status(400).json({ error:'Kebijakan tidak dikenal untuk jenis pengajuan ini.' });
  if (kind === 'Cuti' && policy !== 'Cuti Melahirkan') policy = policy === 'Izin Khusus' ? policy : 'Cuti Tahunan';
  const endDate = /^\d{4}-\d{2}-\d{2}$/.test(teks(req.body?.end_date, 10)) ? teks(req.body?.end_date, 10) : date;
  if (endDate < date) return res.status(400).json({ error:'Tanggal akhir tidak boleh sebelum tanggal mulai.' });
  // Hari selalu dihitung server dari tanggal; angka days dari klien diabaikan.
  const days = Math.round((new Date(endDate) - new Date(date)) / 86400000) + 1;
  if (days > 365) return res.status(400).json({ error:'Rentang pengajuan maksimal 365 hari.' });
  if (['Cuti','Sakit','Izin'].includes(kind)) {
    let semua;
    if (!pool) semua = demo.requests;
    else semua = (await pool.query('SELECT * FROM requests WHERE employee_id=$1',[employeeId])).rows;
    const tumpang = semua.find((r)=>Number(r.employee_id)===employeeId && ['Cuti','Sakit','Izin'].includes(r.kind)
      && ['Menunggu','Disetujui'].includes(r.status)
      && String(r.request_date).slice(0,10) <= endDate && String(r.end_date||r.request_date).slice(0,10) >= date);
    if (tumpang) return res.status(400).json({ error:'Tanggal bentrok dengan pengajuan '+tumpang.kind+' yang masih '+tumpang.status+'.' });
  }
  const detailMasuk = (req.body?.detail && typeof req.body.detail==='object' && !Array.isArray(req.body.detail)) ? req.body.detail : {};
  if (JSON.stringify(detailMasuk).length > 50000) return res.status(413).json({error:'Detail pengajuan terlalu besar.'});
  const lampiranMasuk = Array.isArray(req.body?.attachments) ? req.body.attachments.slice(0,5) : [];
  const detail = { ...detailMasuk, files: Array.isArray(detailMasuk.files) ? detailMasuk.files.map((x)=>teks(x,180)).filter(Boolean) : [] };
  if (kind === 'Lembur' && (req.user.role === 'admin' || employeeId !== Number(req.user.employee_id)))
    return res.status(403).json({ error: 'Lembur tidak diinput Admin/orang lain. Durasi lembur otomatis dari clock out user sendiri setelah jam pulang shift.' });
  if (kind === 'Ganti Shift') {
    const tujuanRaw = teks(detail.shiftBaru, 40);
    const tujuan = tujuanRaw.toUpperCase() === 'OFF' ? 'OFF' : tujuanRaw;
    if (!tujuan || !(await ambilShift(tujuan)))
      return res.status(400).json({ error: 'Shift tujuan tidak ditemukan.' });
    detail.shiftBaru = tujuan;
    detail.shiftLama = teks(detail.shiftLama, 40).toUpperCase() === 'OFF' ? 'OFF' : (teks(detail.shiftLama, 40) || pemohon.shift_name);
  }
  if (kind === 'Lembur') {
    const shiftDipilih = teks(detail.shift, 40);
    if (shiftDipilih.toUpperCase() === 'OFF' || (await namaShiftEfektif(pemohon, date)) === 'OFF')
      return res.status(400).json({ error: 'Tanggal itu OFF (libur/ganti hari), lembur tidak bisa diajukan.' });
    if (shiftDipilih && !(await ambilShift(shiftDipilih)))
      return res.status(400).json({ error: 'Shift lembur tidak ditemukan.' });
  }
  if (['Cuti','Sakit','Izin'].includes(kind)) {
    const blokir = await blokirCutiBentrok(employeeId, policy, date, endDate);
    if (blokir) return res.status(400).json({ error:`Tanggal tersebut masuk blokir cuti (${blokir.start} s.d. ${blokir.end}${blokir.reason?': '+blokir.reason:''}). Pengajuan ditolak otomatis.` });
  }
  if (policy === 'Cuti Tahunan') {
    const stCuti = await ambilSettings();
    const saldo = await saldoCutiTahunan(pemohon, date, Number(stCuti.cutiTahunanPerTahun)||12);
    if (!saldo.aktif) return res.status(400).json({ error:`Cuti tahunan belum aktif. Hak prorata ${saldo.kuota} hari baru aktif pada tanggal genap 1 tahun (${saldo.genap}).` });
    if (days > saldo.sisa) return res.status(400).json({ error:`Saldo cuti tahunan ${saldo.year} tinggal ${saldo.sisa} hari (kuota ${saldo.kuota}, terpakai ${saldo.terpakai}), pengajuan ${days} hari melebihi saldo.` });
  }
  // Default ke Super Admin, kecuali jalur approval berdasarkan job position pemohon.
  const rute = ruteUntuk(pemohon.level, await ambilRute());
  detail.attachments = [];
  for (const item of lampiranMasuk) {
    const saved = await simpanLampiranKeDisk(item, 'request-attachments');
    if (saved.error) return res.status(400).json({ error:saved.error });
    detail.attachments.push({ name:saved.name, path:saved.stored_path, size:saved.size, mime:saved.mime });
    if (!detail.files.includes(saved.name)) detail.files.push(saved.name);
  }
  if (!pool) {
    const r = { id: ++demo.seq, employee_id: employeeId, kind, request_date: date, end_date: endDate, days, policy, reason, detail, status: 'Menunggu', ...rute, created_at: new Date().toISOString() };
    demo.requests.unshift(r);
    return res.status(201).json(r);
  }
  const { rows } = await pool.query(
    "INSERT INTO requests(employee_id,kind,request_date,end_date,days,policy,reason,status,approver_type,approver_position,detail) VALUES($1,$2,$3,$4,$5,$6,$7,'Menunggu',$8,$9,$10::jsonb) RETURNING *",
    [employeeId, kind, date, endDate, days, policy, reason, rute.approver_type, rute.approver_position, JSON.stringify(detail)]);
  res.status(201).json(rows[0]);
}));

app.post('/api/requests/:id/decide', auth, bungkus(async (req, res) => {
  const decision = teks(req.body?.decision, 20);
  if (!['Disetujui', 'Ditolak'].includes(decision))
    return res.status(400).json({ error: 'Keputusan harus Disetujui atau Ditolak.' });
  let r;
  if (!pool) r = demo.requests.find((x) => x.id === Number(req.params.id));
  else r = (await pool.query('SELECT * FROM requests WHERE id=$1', [req.params.id])).rows[0];
  if (!r) return res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
  if (r.status !== 'Menunggu') return res.status(409).json({ error:'Pengajuan sudah diputuskan/dibatalkan dan tidak bisa diputuskan lagi.' });
  if (!(await bolehMemutuskan(req.user, r)))
    return res.status(403).json({ error: r.approver_type === 'job_position'
      ? `Pengajuan ini diteruskan ke jabatan ${r.approver_position} (atau Super Admin). Akun Anda tidak bisa memutuskannya.`
      : 'Pengajuan ini diteruskan ke Super Admin. Akun Anda tidak bisa memutuskannya.' });
  const kebijakan = r.policy || (r.kind === 'Cuti' ? 'Cuti Tahunan' : '');
  const hari = Number(r.days) || 1;
  const potongSaldo = decision === 'Disetujui' && kebijakan === 'Cuti Tahunan' && r.status !== 'Disetujui';
  let saldoKeputusan = null;
  if (potongSaldo) {
    const pemohon = await ambilKaryawan(r.employee_id);
    const stCuti = await ambilSettings();
    saldoKeputusan = pemohon ? await saldoCutiTahunan(pemohon, String(r.request_date).slice(0,10), Number(stCuti.cutiTahunanPerTahun)||12, r.id) : null;
    if (saldoKeputusan && !saldoKeputusan.aktif)
      return res.status(400).json({ error:`Cuti tahunan belum aktif sampai tanggal genap 1 tahun (${saldoKeputusan.genap}).` });
    if (saldoKeputusan && hari > saldoKeputusan.sisa)
      return res.status(400).json({ error: `Saldo cuti tahunan tinggal ${saldoKeputusan.sisa} hari, tidak cukup untuk ${hari} hari.` });
  }
  if (!pool) {
    r.status = decision; r.decided_by = req.user.id; r.decided_at = new Date().toISOString();
    if (potongSaldo) {
      const emp = demo.employees.find((e) => e.id === r.employee_id);
      if (emp && saldoKeputusan) emp.leave_balance = Math.max(0, saldoKeputusan.sisa - hari);
      await simpanRecord('leave_transactions', 'req-'+r.id, r.employee_id,
        {id:'req-'+r.id,empId:r.employee_id,policy:'Cuti Tahunan',type:'Pemakaian',amount:-hari,start:String(r.request_date).slice(0,10),end:String(r.end_date||r.request_date).slice(0,10),note:'Pengajuan cuti tahunan disetujui',created:hariIni()}, req.user);
    }
    if (decision === 'Disetujui') await terapkanGantiShift(r, req.user);
    await catatAudit(req.user,'request.decide','request',r.id,r.employee_id,{decision,kind:r.kind,shiftBaru:r.detail?.shiftBaru||null,earlyClockOut:!!r.detail?.earlyClockOut,earlyMinutes:r.detail?.earlyMinutes||0,earlyReason:r.detail?.earlyReason||null,shiftName:r.detail?.shiftName||null,shiftStart:r.detail?.shiftStart||null,shiftEnd:r.detail?.shiftEnd||null,clockOut:r.detail?.clockOut||null});
    return res.json(r);
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const terkunci = (await client.query('SELECT * FROM requests WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];
    if (!terkunci || terkunci.status !== 'Menunggu') { await client.query('ROLLBACK');
      return res.status(409).json({ error:'Pengajuan sudah diputuskan/dibatalkan dan tidak bisa diputuskan lagi.' }); }
    const { rows } = await client.query(
      "UPDATE requests SET status=$1, decided_by=$2, decided_at=now() WHERE id=$3 AND status='Menunggu' RETURNING *",
      [decision, req.user.id || null, req.params.id]);
    if (potongSaldo) {
      await client.query('UPDATE employees SET leave_balance=$1 WHERE id=$2',
        [Math.max(0,(saldoKeputusan?.sisa||0)-hari), r.employee_id]);
      await simpanRecord('leave_transactions','req-'+r.id,r.employee_id,
        {id:'req-'+r.id,empId:r.employee_id,policy:'Cuti Tahunan',type:'Pemakaian',amount:-hari,
         start:String(r.request_date).slice(0,10),end:String(r.end_date||r.request_date).slice(0,10),
         note:'Pengajuan cuti tahunan disetujui',created:hariIni()},req.user,client);
    }
    if (decision === 'Disetujui') await terapkanGantiShift(r, req.user, client);
    await catatAudit(req.user,'request.decide','request',r.id,r.employee_id,{decision,kind:r.kind,shiftBaru:r.detail?.shiftBaru||null,earlyClockOut:!!r.detail?.earlyClockOut,earlyMinutes:r.detail?.earlyMinutes||0,earlyReason:r.detail?.earlyReason||null,shiftName:r.detail?.shiftName||null,shiftStart:r.detail?.shiftStart||null,shiftEnd:r.detail?.shiftEnd||null,clockOut:r.detail?.clockOut||null},client);
    await client.query('COMMIT');
    res.json(rows[0]);
  } catch (e) { await client.query('ROLLBACK').catch(() => {}); throw e; }
  finally { client.release(); }
}));


app.post('/api/requests/:id/cancel', auth, bungkus(async (req, res) => {
  let r;
  if (!pool) r = demo.requests.find((x)=>x.id===Number(req.params.id));
  else r = (await pool.query('SELECT * FROM requests WHERE id=$1',[req.params.id])).rows[0];
  if (!r) return res.status(404).json({error:'Pengajuan tidak ditemukan.'});
  if (req.user.role!=='super_admin' && Number(r.employee_id)!==Number(req.user.employee_id))
    return res.status(403).json({error:'Hanya pengaju atau Super Admin yang bisa membatalkan.'});
  if (r.status!=='Menunggu') return res.status(409).json({error:'Pengajuan yang sudah diputuskan tidak bisa dibatalkan.'});
  if (!pool) { r.status='Dibatalkan'; }
  else { const upd=await pool.query("UPDATE requests SET status='Dibatalkan',decided_by=$1,decided_at=now() WHERE id=$2 AND status='Menunggu' RETURNING *",[req.user.id,req.params.id]);
    if(!upd.rows[0]) return res.status(409).json({error:'Pengajuan sudah berubah status.'}); r=upd.rows[0]; }
  await catatAudit(req.user,'request.cancel','request',r.id,r.employee_id,{kind:r.kind});
  res.json(r);
}));
app.get('/api/requests/:id/attachments/:index', auth, bungkus(async (req, res) => {
  let r;
  if (!pool) r = demo.requests.find((x)=>x.id===Number(req.params.id));
  else r = (await pool.query('SELECT * FROM requests WHERE id=$1',[req.params.id])).rows[0];
  if (!r) return res.status(404).json({error:'Pengajuan tidak ditemukan.'});
  const boleh = req.user.role!=='karyawan' || Number(r.employee_id)===Number(req.user.employee_id) || await bolehMemutuskan(req.user,r);
  if (!boleh) return res.status(403).json({error:'Lampiran ini bukan untuk akun Anda.'});
  const att = (r.detail?.attachments||[])[Number(req.params.index)];
  if (!att?.path) return res.status(404).json({error:'Lampiran tidak ditemukan.'});
  const penuh = path.resolve(UPLOAD_DIR, att.path);
  if (!penuh.startsWith(UPLOAD_DIR+path.sep) || !fs.existsSync(penuh)) return res.status(404).json({error:'Isi lampiran tidak ditemukan.'});
  res.type(att.mime||'application/octet-stream').download(penuh, att.name||'lampiran');
}));


// ---------- workspace records, audit, berkas karyawan ----------
app.get('/api/records/:domain', auth, bungkus(async (req, res) => {
  const domain = teks(req.params.domain, 60);
  if (!DOMAIN_RECORD.includes(domain)) return res.status(404).json({ error: 'Domain data tidak dikenal.' });
  const rows = (await ambilRecords(domain)).filter((r) => bolehBacaRecord(req.user, domain, r));
  res.json({ records: rows });
}));
app.put('/api/records/:domain/:key', auth, bungkus(async (req, res) => {
  const domain = teks(req.params.domain, 60), key = teks(req.params.key, 120);
  if (!DOMAIN_RECORD.includes(domain) || !recordKeyValid(key))
    return res.status(400).json({ error: 'Domain/kunci data tidak valid.' });
  const payload = req.body?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload))
    return res.status(400).json({ error: 'Payload data wajib objek.' });
  if (JSON.stringify(payload).length > 200000) return res.status(413).json({ error: 'Data terlalu besar.' });
  const employeeId = req.body?.employee_id == null ? (payload.empId ?? payload.employee_id ?? null) : req.body.employee_id;
  if (!bolehTulisRecord(req.user, domain, employeeId, key))
    return res.status(403).json({ error: 'Akun Anda tidak punya izin mengubah data ini.' });
  if (domain === 'roster_shifts') {
    const empId = Number(payload.empId ?? employeeId);
    const date = teks(payload.date, 10);
    const shiftRaw = teks(payload.shift, 40);
    const shift = shiftRaw.toUpperCase() === 'OFF' ? 'OFF' : shiftRaw;
    if (!Number.isInteger(empId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || key !== `${empId}_${date}` || !shift || !(await ambilShift(shift)))
      return res.status(400).json({ error: 'Roster tidak valid: karyawan, tanggal, kunci, dan shift harus cocok.' });
    if (!(await ambilKaryawan(empId))) return res.status(404).json({ error: 'Karyawan roster tidak ditemukan.' });
    payload.empId = empId; payload.date = date; payload.shift = shift;
  }
  if (domain === 'attendance_edits' && payload.shift) {
    const shiftRaw = teks(payload.shift, 40);
    const shift = shiftRaw.toUpperCase() === 'OFF' ? 'OFF' : shiftRaw;
    if (!(await ambilShift(shift))) return res.status(400).json({ error: 'Shift edit absensi tidak ditemukan.' });
    payload.shift = shift;
    if (shift === 'OFF') { payload.clockIn = ''; payload.clockOut = ''; payload.kemarin = false; payload.timeOff = ''; }
  }
  const row = await simpanRecord(domain, key, employeeId, payload, req.user);
  await catatAudit(req.user, 'record.put', domain, key, employeeId, {});
  res.json({ record: row });
}));
app.delete('/api/records/:domain/:key', auth, bungkus(async (req, res) => {
  const domain = teks(req.params.domain, 60), key = teks(req.params.key, 120);
  if (!DOMAIN_RECORD.includes(domain) || !recordKeyValid(key))
    return res.status(400).json({ error: 'Domain/kunci data tidak valid.' });
  const lama = (await ambilRecords(domain)).find((r) => r.record_key === key);
  if (!lama) return res.status(404).json({ error: 'Data tidak ditemukan.' });
  if (!bolehTulisRecord(req.user, domain, lama.employee_id, key))
    return res.status(403).json({ error: 'Akun Anda tidak punya izin menghapus data ini.' });
  await hapusRecord(domain, key);
  await catatAudit(req.user, 'record.delete', domain, key, lama.employee_id, {});
  res.json({ ok: true });
}));
// Transaksi saldo cuti: saldo + catatan berubah dalam satu transaksi.
app.post('/api/leave-transactions', auth, hanya('super_admin','admin'), bungkus(async (req, res) => {
  const tx = req.body?.tx || {};
  const empId = Number(tx.empId), amount = Number(tx.amount);
  if (!Number.isInteger(empId) || !Number.isInteger(amount) || Math.abs(amount) > 365)
    return res.status(400).json({ error: 'Karyawan dan jumlah hari transaksi tidak valid.' });
  const emp = await ambilKaryawan(empId);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  const stTx = await ambilSettings();
  const saldoAwal = tx.policy==='Cuti Tahunan'
    ? (await saldoCutiTahunan(emp, tx.start||hariIni(), Number(stTx.cutiTahunanPerTahun)||12)).sisa
    : (emp.leave_balance ?? 0);
  const baru = Math.max(0, saldoAwal + amount);
  const payload = { ...tx, id: tx.id || Date.now(), empId, amount, created: tx.created || hariIni() };
  if (!pool) {
    const e = demo.employees.find((x)=>x.id===empId); if (e) e.leave_balance = baru;
    await simpanRecord('leave_transactions', String(payload.id), empId, payload, req.user);
  } else {
    const client = await pool.connect();
    try { await client.query('BEGIN');
      await client.query('UPDATE employees SET leave_balance=$1 WHERE id=$2', [baru, empId]);
      await simpanRecord('leave_transactions', String(payload.id), empId, payload, req.user, client);
      await catatAudit(req.user,'leave_transaction.create','employee',empId,empId,{amount,balance:baru},client);
      await client.query('COMMIT');
    } catch(e){ await client.query('ROLLBACK').catch(()=>{}); throw e; } finally { client.release(); }
  }
  if (!pool) await catatAudit(req.user,'leave_transaction.create','employee',empId,empId,{amount,balance:baru});
  res.status(201).json({ tx: payload, leave_balance: baru });
}));
app.get('/api/audit-log', auth, hanya('super_admin','admin'), bungkus(async (req, res) => {
  const limit = Math.min(500, Math.max(1, Number(req.query.limit)||200));
  if (!pool) return res.json({ rows: demo.audit.slice(0, limit) });
  const { rows } = await pool.query('SELECT * FROM audit_log ORDER BY created_at DESC LIMIT $1', [limit]);
  res.json({ rows });
}));
const EKSTENSI_BERKAS = { pdf:'application/pdf', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png',
  xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', xls:'application/vnd.ms-excel',
  docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc:'application/msword',
  csv:'text/csv', txt:'text/plain', ppt:'application/vnd.ms-powerpoint',
  pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
function decodeLampiran(item, maksBytes = 2*1024*1024) {
  const name = teks(item?.name, 180); const dataUrl = typeof item?.dataUrl === 'string' ? item.dataUrl : '';
  const ext = (name.split('.').pop()||'').toLowerCase();
  if (!name || !EKSTENSI_BERKAS[ext]) return { error:`Format file ${name||''} tidak didukung.` };
  const m = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!m) return { error:`Isi file ${name} tidak terbaca.` };
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > maksBytes) return { error:`File ${name} melebihi ${Math.round(maksBytes/1024/1024)} MB.` };
  return { name, ext, mime: EKSTENSI_BERKAS[ext], buf, size: buf.length };
}
async function simpanLampiranKeDisk(item, subdir) {
  const d = decodeLampiran(item); if (d.error) return d;
  const dir = path.join(UPLOAD_DIR, subdir); await fs.promises.mkdir(dir, { recursive:true });
  const stored = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.${d.ext}`;
  await fs.promises.writeFile(path.join(dir, stored), d.buf);
  return { ...d, stored_path: `${subdir}/${stored}` };
}
app.get('/api/employee-files', auth, bungkus(async (req, res) => {
  let rows;
  if (!pool) rows = demo.files;
  else rows = (await pool.query('SELECT id,employee_id,category,original_name,mime_type,size_bytes,uploaded_by_name,created_at FROM employee_files ORDER BY created_at DESC LIMIT 500')).rows;
  if (req.user.role === 'karyawan') rows = rows.filter((r)=>Number(r.employee_id)===Number(req.user.employee_id));
  res.json({ files: rows.map((r)=>({ id:r.id, empId:r.employee_id, name:r.original_name, cat:r.category,
    by:r.uploaded_by_name, size:Number(r.size_bytes||0), created_at:r.created_at })) });
}));
app.post('/api/employee-files', auth, hanya('super_admin','admin'), bungkus(async (req, res) => {
  const empId = Number(req.body?.employee_id);
  const emp = await ambilKaryawan(empId);
  if (!emp) return res.status(404).json({ error:'Karyawan tidak ditemukan.' });
  const saved = await simpanLampiranKeDisk(req.body?.file, 'employee-files');
  if (saved.error) return res.status(400).json({ error:saved.error });
  let row;
  if (!pool) { row = { id:++demo.seq, employee_id:empId, category:teks(req.body?.category,80)||'Dokumen karyawan',
      original_name:saved.name, stored_path:saved.stored_path, mime_type:saved.mime, size_bytes:saved.size,
      uploaded_by_name:req.user.name, created_at:new Date().toISOString() }; demo.files.unshift(row); }
  else row = (await pool.query(
    `INSERT INTO employee_files(employee_id,category,original_name,stored_path,mime_type,size_bytes,uploaded_by,uploaded_by_name)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [empId, teks(req.body?.category,80)||'Dokumen karyawan', saved.name, saved.stored_path, saved.mime, saved.size, req.user.id, req.user.name])).rows[0];
  await catatAudit(req.user,'employee_file.upload','employee_file',row.id,empId,{name:saved.name});
  res.status(201).json({ file:{ id:row.id, empId, name:row.original_name, cat:row.category, by:row.uploaded_by_name, size:Number(row.size_bytes) } });
}));
app.get('/api/employee-files/:id/download', auth, bungkus(async (req, res) => {
  let row;
  if (!pool) row = demo.files.find((f)=>f.id===Number(req.params.id));
  else row = (await pool.query('SELECT * FROM employee_files WHERE id=$1',[req.params.id])).rows[0];
  if (!row) return res.status(404).json({ error:'Berkas tidak ditemukan.' });
  if (req.user.role==='karyawan' && Number(row.employee_id)!==Number(req.user.employee_id))
    return res.status(403).json({ error:'Berkas ini bukan milik Anda.' });
  const penuh = path.resolve(UPLOAD_DIR, row.stored_path);
  if (!penuh.startsWith(UPLOAD_DIR+path.sep) || !fs.existsSync(penuh))
    return res.status(404).json({ error:'Isi berkas tidak ditemukan di server.' });
  res.type(row.mime_type).download(penuh, row.original_name);
}));
app.delete('/api/employee-files/:id', auth, hanya('super_admin','admin'), bungkus(async (req, res) => {
  let row;
  if (!pool) { const i=demo.files.findIndex((f)=>f.id===Number(req.params.id)); if(i<0) return res.status(404).json({error:'Berkas tidak ditemukan.'}); row=demo.files.splice(i,1)[0]; }
  else row = (await pool.query('DELETE FROM employee_files WHERE id=$1 RETURNING *',[req.params.id])).rows[0];
  if (!row) return res.status(404).json({ error:'Berkas tidak ditemukan.' });
  const penuh = path.resolve(UPLOAD_DIR, row.stored_path);
  if (penuh.startsWith(UPLOAD_DIR+path.sep)) await fs.promises.unlink(penuh).catch(()=>{});
  await catatAudit(req.user,'employee_file.delete','employee_file',row.id,row.employee_id,{name:row.original_name});
  res.json({ ok:true });
}));

// ---------- pengaturan ----------
app.get('/api/settings', auth, bungkus(async (req, res) => {
  const s = await ambilSettings();
  if (req.user.role === 'karyawan') { const { npwp, signature, ...publik } = s; return res.json(publik); }
  res.json(s);
}));
app.put('/api/settings', auth, hanya('super_admin'), bungkus(async (req, res) => {
  const lama = await ambilSettings();
  const s = {
    ...lama,
    company: teks(req.body?.company) || lama.company,
    lat: req.body?.lat == null ? lama.lat : Number(req.body.lat),
    lng: req.body?.lng == null ? lama.lng : Number(req.body.lng),
    radius: req.body?.radius == null ? lama.radius : Number(req.body.radius),
    gpsAccuracyMax: req.body?.gpsAccuracyMax == null ? (lama.gpsAccuracyMax ?? 50) : Number(req.body.gpsAccuracyMax),
    radiusStrict: req.body?.radiusStrict == null ? lama.radiusStrict !== false : req.body.radiusStrict !== false,
    selfie: req.body?.selfie == null ? lama.selfie : req.body.selfie !== false,
    gps: req.body?.gps == null ? lama.gps : req.body.gps !== false,
    industry: teks(req.body?.industry, 80) || lama.industry,
    company_email: teks(req.body?.company_email, 120) || lama.company_email,
    company_phone: teks(req.body?.company_phone, 40) || lama.company_phone,
    address: teks(req.body?.address, 300) || lama.address,
    npwp: teks(req.body?.npwp, 40) || lama.npwp,
    quota: 'unlimited',
    tarifLemburPerJam: req.body?.tarifLemburPerJam == null ? (lama.tarifLemburPerJam ?? 25000) : Math.max(0, Number(req.body.tarifLemburPerJam) || 0),
    potonganTelatPerMenit: req.body?.potonganTelatPerMenit == null ? (lama.potonganTelatPerMenit ?? 1000) : Math.max(0, Number(req.body.potonganTelatPerMenit) || 0),
    cutiTahunanPerTahun: req.body?.cutiTahunanPerTahun == null ? (lama.cutiTahunanPerTahun ?? 12) : Math.max(0, Math.min(365, Number(req.body.cutiTahunanPerTahun) || 0)),
    toleransiTelatMenit: req.body?.toleransiTelatMenit == null ? (lama.toleransiTelatMenit ?? 5) : Number(req.body.toleransiTelatMenit),
    otpEmailEnabled: req.body?.otpEmailEnabled == null ? lama.otpEmailEnabled !== false : req.body.otpEmailEnabled === true,
  };
  if (typeof req.body?.signature === 'string') {
    const sig = req.body.signature;
    if (sig && (!/^data:image\/(jpeg|png);base64,/.test(sig) || sig.length > 400 * 1024))
      return res.status(400).json({ error: 'Tanda tangan harus gambar JPEG/PNG terkompres (maks ±300 KB).' });
    s.signature = sig;
  }
  if (!Number.isFinite(s.lat) || s.lat < -90 || s.lat > 90 || !Number.isFinite(s.lng) || s.lng < -180 || s.lng > 180)
    return res.status(400).json({ error: 'Koordinat kantor tidak valid.' });
  if (!Number.isFinite(s.radius) || s.radius < 10 || s.radius > 5000)
    return res.status(400).json({ error: 'Radius GPS harus 10–5000 meter.' });
  s.radius = Math.round(s.radius);
  if (!Number.isFinite(s.gpsAccuracyMax) || s.gpsAccuracyMax < 10 || s.gpsAccuracyMax > 200)
    return res.status(400).json({ error: 'Batas akurasi GPS harus 10–200 meter.' });
  s.gpsAccuracyMax = Math.round(s.gpsAccuracyMax);
  if (!Number.isInteger(s.toleransiTelatMenit) || s.toleransiTelatMenit < 0 || s.toleransiTelatMenit > 240)
    return res.status(400).json({ error: 'Toleransi keterlambatan harus bilangan bulat 0–240 menit.' });
  if (!pool) demo.settings = s;
  else await pool.query(
    "INSERT INTO settings(key,value) VALUES('office',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=$1::jsonb",
    [JSON.stringify(s)]);
  if ((lama.otpEmailEnabled !== false) !== s.otpEmailEnabled)
    await catatAudit(req.user, s.otpEmailEnabled ? 'settings.otp_email_enabled' : 'settings.otp_email_disabled',
      'settings', 'office', null, { smtp_configured: emailSiap() });
  if (lama.lat !== s.lat || lama.lng !== s.lng || lama.radius !== s.radius)
    await catatAudit(req.user, 'settings.gps', 'settings', 'office', null,
      { lat_lama: lama.lat, lng_lama: lama.lng, lat_baru: s.lat, lng_baru: s.lng,
        jarak_m: distM(lama.lat, lama.lng, s.lat, s.lng), radius_lama: lama.radius, radius_baru: s.radius });
  res.json(s);
}));


app.get('/api/settings/config-status', auth, hanya('super_admin'), bungkus(async (_req,res)=>{
  res.json({ database: pool?'postgresql':'memory', smtpConfigured:emailSiap(),
    captchaConfigured:captchaSiap, captchaRequired:captchaWajib, captchaProvider:CAPTCHA_PROVIDER,
    ssoImplemented:false, ssoConfigPresent:Boolean(process.env.SAML_IDP_METADATA_URL),
    appUrlConfigured:Boolean(process.env.APP_URL||process.env.DOMAIN),
    mapTileConfigured:Boolean(process.env.VITE_MAP_TILE_URL||process.env.MAP_TILE_ORIGIN),
    otpEmailEnabled:await otpEmailAktif(), otpEmailSetting:(await ambilSettings()).otpEmailEnabled !== false,
    otpEnvDisabled:process.env.OTP_EMAIL_ENABLED === 'false', otpDemoMode:otpDemoMode() });
}));
app.post('/api/settings/otp/revoke-all', auth, hanya('super_admin'), bungkus(async (req,res)=>{
  const jumlah = await cabutBrowserDipercaya(null);
  res.setHeader('Set-Cookie', cookieBrowserDipercaya(req, '', 0));
  await catatAudit(req.user,'settings.otp_trusted_browsers_revoked_all','settings','otp',null,{count:jumlah});
  res.json({ok:true,revoked:jumlah,message:'Semua browser dipercaya sudah dicabut. Login berikutnya wajib OTP email.'});
}));
app.post('/api/settings/email-test', auth, hanya('super_admin'), bungkus(async (req,res)=>{
  const to=teks(req.body?.to,160).toLowerCase();
  if(!emailValid(to)) return res.status(400).json({error:'Alamat email tujuan tes tidak valid.'});
  if(!emailSiap()) return res.status(503).json({error:'SMTP belum dikonfigurasi lengkap di .env VPS.'});
  try{
    const port=Number(process.env.SMTP_PORT||587);
    const transporter=nodemailer.createTransport({host:process.env.SMTP_HOST,port,
      secure:process.env.SMTP_SECURE?process.env.SMTP_SECURE==='true':port===465,
      auth:process.env.SMTP_USER?{user:process.env.SMTP_USER,pass:process.env.SMTP_PASS||''}:undefined,
      connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000});
    await transporter.verify();
    await transporter.sendMail({from:process.env.SMTP_FROM,to,subject:'Tes email Lockin',
      text:'Email tes Lockin berhasil dikirim. SMTP aktivasi siap dipakai.'});
    await catatAudit(req.user,'smtp.test','settings','smtp',null,{to});
    res.json({ok:true,message:'Email tes terkirim ke '+to});
  }catch(e){ console.error('Tes SMTP gagal:',e?.message||e);
    res.status(502).json({error:'SMTP gagal: '+(e?.message||'tidak terjangkau')}); }
}));

// ---------- jalur approval berdasarkan job position ----------
app.get('/api/approval-routes', auth, bungkus(async (_req, res) => {
  res.json({ routes: await ambilRute(), jabatan: JABATAN, default: 'super_admin' });
}));
app.put('/api/approval-routes', auth, hanya('super_admin'), bungkus(async (req, res) => {
  const masuk = req.body?.routes || {};
  const rute = {};
  for (const j of JABATAN) {
    const tujuan = masuk[j];
    if (tujuan == null || tujuan === '' || tujuan === 'super_admin') continue; // kosong = default Super Admin
    if (!JABATAN.includes(tujuan) || tujuan === j)
      return res.status(400).json({ error: `Jalur ${j} harus ke jabatan lain (${JABATAN.join('/')}) atau kosong untuk Super Admin.` });
    rute[j] = tujuan;
  }
  if (!pool) demo.approvalRoutes = rute;
  else await pool.query(
    "INSERT INTO settings(key,value) VALUES('approval_routes',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=$1::jsonb",
    [JSON.stringify(rute)]);
  res.json({ routes: rute, jabatan: JABATAN, default: 'super_admin' });
}));

// ---------- penggajian & pajak (SIMULASI) ----------
// Komponen gaji per karyawan dibaca dari payroll_components (Super Admin
// mengisi lewat Info Penggajian). Belum diisi = Rp0, tidak dikarang dummy.
// BPJS dasar gaji pokok saja; PPh 21 masih simulasi 5% sampai aturan resmi
// perusahaan/TER dikonfirmasi HR — label simulasi wajib tetap tampil.
app.get('/api/payroll', auth, bungkus(async (req, res) => {
  if (req.user.role === 'admin')
    return res.status(403).json({ error: 'Informasi gaji dan pajak hanya untuk Super Admin (karyawan hanya melihat slipnya sendiri lewat ESS).' });
  const month = teks(req.query.month,7) || hariIni().slice(0,7);
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({error:'Bulan harus format YYYY-MM.'});
  let emps, shifts, atts;
  if (!pool) { emps=demo.employees.filter(e=>e.active); shifts=await ambilSemuaShift(); atts=demo.attendance; }
  else { emps=(await pool.query('SELECT * FROM employees WHERE active ORDER BY name')).rows;
    shifts=await ambilSemuaShift();
    atts=(await pool.query("SELECT * FROM attendance WHERE to_char(work_date,'YYYY-MM')=$1",[month])).rows; }
  if (req.user.role==='karyawan') emps=emps.filter(e=>e.id===req.user.employee_id);
  const st=await ambilSettings();
  const tarifLembur=Number(st.tarifLemburPerJam)||25000, tarifTelat=Number(st.potonganTelatPerMenit)||0;
  const komponen=new Map((await ambilRecords('payroll_components')).map(r=>[Number(r.employee_id),r.payload]));
  const edits=new Map((await ambilRecords('attendance_edits')).map(r=>[r.record_key,r.payload]));
  const roster=new Map((await ambilRecords('roster_shifts')).map(r=>[r.record_key,r.payload]));
  const rows=emps.map(e=>{
    const k=komponen.get(e.id)||{};
    const pokok=Math.max(0,Number(k.gajiPokok)||0);
    const tunjanganProfesi=Math.max(0,Number(k.tunjanganProfesi)||0);
    const tunjanganPosisi=Math.max(0,Number(k.tunjanganPosisi)||0);
    const namaEfektif=petaShiftEfektif(e,edits,roster);
    const mine=atts.filter(a=>a.employee_id===e.id && String(a.work_date).slice(0,7)===month);
    const tanggalEdit=[...edits.keys()].filter(k=>k.startsWith(e.id+'|')&&k.slice(String(e.id).length+1).startsWith(month)).map(k=>k.split('|')[1]);
    const tanggal=[...new Set([...mine.map(a=>String(a.work_date).slice(0,10)),...tanggalEdit])];
    let lemburMenit=0,telatMenit=0;
    for(const tgl of tanggal){ const ed=edits.get(e.id+'|'+tgl); if(ed?.hapus) continue;
      const shx=shifts.find(x=>x.name===namaEfektif(tgl))||SHIFT_OFF;
      if(shiftOff(shx)) continue;
      const masuk=ed?.clockIn!==undefined?ed.clockIn:(mine.find(a=>String(a.work_date).slice(0,10)===tgl&&a.type==='Masuk')?jamZona(mine.find(a=>String(a.work_date).slice(0,10)===tgl&&a.type==='Masuk').clock_time):'');
      const pulang=ed?.clockOut!==undefined?ed.clockOut:(mine.find(a=>String(a.work_date).slice(0,10)===tgl&&a.type==='Pulang')?jamZona(mine.find(a=>String(a.work_date).slice(0,10)===tgl&&a.type==='Pulang').clock_time):'');
      lemburMenit+=lemburDariClockOut(shx,pulang);
      const m=telatDariAwalShift(shx,masuk); if(m>toleransiTelatMenit(st)) telatMenit+=m;
    }
    const lembur=Math.round(lemburMenit/60*tarifLembur), potonganTelat=telatMenit*tarifTelat;
    let bpjs=hitungBpjsKaryawan(pokok);
    if(k.biayaBpjsKes==='Ditanggung perusahaan') bpjs={...bpjs,bpjs_kes:0,bpjs_kes_perusahaan:Math.round(Math.min(pokok,12000000)*0.05),bpjs_total:bpjs.jht+bpjs.jaminan_pensiun};
    const pendapatan=pokok+tunjanganProfesi+tunjanganPosisi+lembur;
    const potongan=potonganTelat+bpjs.bpjs_total;
    const pajak=Math.round(Math.max(0,pendapatan-potongan)*0.05);
    return {employee_id:e.id,nik:e.nik,name:e.name,department:e.department,period:month,
      gaji_pokok:pokok,tunjangan_profesi:tunjanganProfesi,tunjangan_posisi:tunjanganPosisi,
      lembur,lembur_menit:lemburMenit,telat_menit:telatMenit,potongan_telat:potonganTelat,
      ...bpjs,potongan,pajak,gaji_bersih:pendapatan-potongan-pajak,komponen_diisi:pokok>0};
  });
  res.json({simulasi:true,period:month,catatan:'Simulasi: BPJS dari gaji pokok; PPh 21 simulasi 5%, bukan hitungan resmi.',rows});
}));

// ---------- rekap ----------
app.get('/api/recap', auth, bungkus(async (req, res) => {
  const month=teks(req.query.month,7)||hariIni().slice(0,7);
  if(!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({error:'Bulan harus format YYYY-MM.'});
  let emps,shifts,atts,reqs;
  if(!pool){emps=demo.employees.filter(e=>e.active);shifts=await ambilSemuaShift();atts=demo.attendance;reqs=demo.requests;}
  else{emps=(await pool.query('SELECT * FROM employees WHERE active ORDER BY name')).rows;
    shifts=await ambilSemuaShift();
    atts=(await pool.query("SELECT * FROM attendance WHERE to_char(work_date,'YYYY-MM')=$1",[month])).rows;
    reqs=(await pool.query('SELECT * FROM requests WHERE status=$1',['Disetujui'])).rows;}
  const st=await ambilSettings();
  const holidays=new Set((await ambilRecords('holidays')).map(r=>r.payload?.date).filter(Boolean));
  const edits=new Map((await ambilRecords('attendance_edits')).map(r=>[r.record_key,r.payload]));
  const roster=new Map((await ambilRecords('roster_shifts')).map(r=>[r.record_key,r.payload]));
  const [y,m]=month.split('-').map(Number), jumlahHari=new Date(y,m,0).getDate(), hariIniStr=hariIni();
  let rows=emps.map(e=>{
    const namaEfektif=petaShiftEfektif(e,edits,roster);
    const mine=atts.filter(a=>a.employee_id===e.id&&String(a.work_date).slice(0,7)===month);
    const tanggalMasuk=new Set(), tanggalCuti=new Set(), tanggalOff=new Set();
    let telat=0,lemburMenit=0;
    for(let d=1;d<=jumlahHari;d++){const tgl=`${month}-${String(d).padStart(2,'0')}`;const ed=edits.get(e.id+'|'+tgl);
      const shx=shifts.find(x=>x.name===namaEfektif(tgl))||SHIFT_OFF;
      if(shiftOff(shx)){tanggalOff.add(tgl);continue;}
      if(ed?.hapus) continue;
      const masukRow=mine.find(a=>String(a.work_date).slice(0,10)===tgl&&a.type==='Masuk');
      const pulangRow=mine.find(a=>String(a.work_date).slice(0,10)===tgl&&a.type==='Pulang');
      const masuk=ed?.clockIn!==undefined?ed.clockIn:(masukRow?jamZona(masukRow.clock_time):'');
      const pulang=ed?.clockOut!==undefined?ed.clockOut:(pulangRow?jamZona(pulangRow.clock_time):'');
      if(masuk){tanggalMasuk.add(tgl);const mm=telatDariAwalShift(shx,masuk);if(mm>toleransiTelatMenit(st))telat++;}
      lemburMenit+=lemburDariClockOut(shx,pulang);
      if(ed?.timeOff) tanggalCuti.add(tgl);
    }
    const disetujui=reqs.filter(r=>r.employee_id===e.id&&r.status==='Disetujui');
    disetujui.filter(r=>['Cuti','Sakit','Izin'].includes(r.kind)).forEach(r=>{
      let cur=new Date(String(r.request_date).slice(0,10)+'T00:00:00');const end=new Date(String(r.end_date||r.request_date).slice(0,10)+'T00:00:00');
      while(cur<=end){const iso=cur.toISOString().slice(0,10);if(iso.startsWith(month))tanggalCuti.add(iso);cur.setDate(cur.getDate()+1);}
    });
    let alpha=0;
    for(let d=1;d<=jumlahHari;d++){const tgl=`${month}-${String(d).padStart(2,'0')}`;
      if(tgl>=hariIniStr) continue; const dow=new Date(tgl+'T00:00:00').getDay();
      if(dow===0||dow===6||holidays.has(tgl)) continue;
      if(!tanggalMasuk.has(tgl)&&!tanggalCuti.has(tgl)&&!tanggalOff.has(tgl)) alpha++;
    }
    return {employee_id:e.id,nik:e.nik,name:e.name,department:e.department,
      hadir:tanggalMasuk.size,telat,
      izin:disetujui.filter(r=>['Izin','Cuti'].includes(r.kind)&&String(r.request_date).startsWith(month)).length,
      sakit:disetujui.filter(r=>r.kind==='Sakit'&&String(r.request_date).startsWith(month)).length,
      alpha,off:tanggalOff.size,lembur:Math.round(lemburMenit/60*10)/10};
  });
  if(req.user.role==='karyawan') rows=rows.filter(r=>r.employee_id===req.user.employee_id);
  res.json(rows);
}));

// API tidak dikenal jangan jatuh ke halaman frontend.
app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint tidak ditemukan.' }));

// Serve frontend build (dist) — 1 domain untuk web + API.
const dist = path.join(root, 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));
}
app.listen(PORT, () => console.log(`Lockin jalan di :${PORT} (${pool ? 'PostgreSQL' : 'demo in-memory'})`));
