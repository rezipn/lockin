// Lockin backend — ringan: Express + PostgreSQL, jalan di 1 VPS.
// Tanpa DATABASE_URL: mode demo in-memory (data hilang saat restart, akun demo saja).
// Mode demo TIDAK boleh jadi jalur production: NODE_ENV=production wajib DATABASE_URL + JWT_SECRET asli.
import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const PORT = process.env.PORT || 3000;
const SECRET = process.env.JWT_SECRET || 'dev-only-change-me';
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || path.join(root, 'uploads'));
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

if (process.env.NODE_ENV === 'production' && (!process.env.DATABASE_URL || SECRET === 'dev-only-change-me')) {
  console.error('Production wajib DATABASE_URL dan JWT_SECRET asli di .env. Berhenti.');
  process.exit(1);
}

let pool = null;
if (process.env.DATABASE_URL) {
  const { default: pg } = await import('pg');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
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
const sign = (obj) => {
  const b = Buffer.from(JSON.stringify(obj)).toString('base64url');
  return b + '.' + crypto.createHmac('sha256', SECRET).update(b).digest('base64url');
};
const auth = (req, res, next) => {
  const t = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  if (!t) return res.status(401).json({ error: 'Silakan masuk dulu (token wajib).' });
  const [b, sig] = t.split('.');
  if (!b || !sig || crypto.createHmac('sha256', SECRET).update(b).digest('base64url') !== sig)
    return res.status(401).json({ error: 'Token tidak valid, silakan masuk lagi.' });
  try { req.user = JSON.parse(Buffer.from(b, 'base64url').toString()); }
  catch { return res.status(401).json({ error: 'Token tidak valid, silakan masuk lagi.' }); }
  if (!req.user.exp || req.user.exp < Date.now()) return res.status(401).json({ error: 'Sesi kedaluwarsa, silakan masuk lagi.' });
  next();
};
const hanya = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Akun Anda tidak punya izin untuk aksi ini.' });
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
const STATUS_KARYAWAN = ['Tetap', 'Percobaan', 'Kontrak'];
const JENIS_PENGAJUAN = ['Cuti', 'Lembur', 'Sakit', 'Koreksi Absensi', 'Izin'];
const hariIni = () => new Date().toLocaleDateString('sv-SE', { timeZone: process.env.TZ || 'Asia/Jakarta' });

// ---------- mode demo in-memory (tanpa DATABASE_URL) ----------
const DEPT = ['Produksi', 'Cutting', 'QC', 'Gudang', 'PPIC', 'HR & GA', 'Keuangan', 'Ekspor-Impor'];
const NAMA = ['Andi Pratama', 'Budi Santoso', 'Citra Lestari', 'Dewi Anggraini', 'Eko Wijaya', 'Fitri Rahmawati', 'Galih Permana', 'Hana Kusuma', 'Irfan Hakim', 'Joko Susilo', 'Kartika Sari', 'Lukman Nulhakim', 'Maya Putri', 'Nanda Rizki', 'Oktavia Rini', 'Putra Mahesa', 'Rina Amelia', 'Sigit Purnomo', 'Tania Dewi', 'Umar Faruq', 'Vina Melati', 'Wahyu Hidayat', 'Yuni Astuti', 'Zaki Ramadhan'];
const demo = {
  seq: 1000,
  employees: NAMA.map((name, i) => ({
    id: i + 1, nik: 'EMP-' + (1001 + i), name, department: DEPT[i % DEPT.length],
    level: i % 9 === 0 ? 'Pemimpin' : i % 5 === 0 ? 'Staf' : 'Operator',
    status: i % 7 === 0 ? 'Kontrak' : i % 4 === 0 ? 'Percobaan' : 'Tetap',
    gender: i % 3 === 0 ? 'Laki-laki' : 'Perempuan', shift_name: ['Pagi', 'Siang', 'Malam'][i % 3],
    join_date: `202${2 + (i % 3)}-0${1 + (i % 9)}-15`, active: true,
  })),
  shifts: [
    { id: 1, name: 'Pagi', start_time: '07:00', end_time: '15:00', grace_minutes: 10 },
    { id: 2, name: 'Siang', start_time: '15:00', end_time: '23:00', grace_minutes: 10 },
    { id: 3, name: 'Malam', start_time: '23:00', end_time: '07:00', grace_minutes: 10 },
    { id: 4, name: 'Kantor', start_time: '08:00', end_time: '17:00', grace_minutes: 15 },
  ],
  attendance: [],
  requests: [
    { id: 1, employee_id: 3, kind: 'Cuti', request_date: hariIni(), reason: 'Keperluan keluarga', status: 'Menunggu', created_at: new Date().toISOString() },
    { id: 2, employee_id: 5, kind: 'Lembur', request_date: hariIni(), reason: 'Selesaikan order prioritas', status: 'Menunggu', created_at: new Date().toISOString() },
    { id: 3, employee_id: 8, kind: 'Koreksi Absensi', request_date: hariIni(), reason: 'HP mati saat absen masuk', status: 'Menunggu', created_at: new Date().toISOString() },
    { id: 4, employee_id: 2, kind: 'Sakit', request_date: hariIni(), reason: 'Surat dokter terlampir', status: 'Disetujui', created_at: new Date().toISOString() },
  ],
  settings: { company: 'PT Contoh Manufaktur', lat: -6.9667, lng: 110.4167, radius: 200, selfie: true, gps: true },
  users: [
    { id: 1, email: 'admin@contoh.id', password: 'demo123', name: 'Admin HR', role: 'admin', employee_id: null },
    { id: 2, email: 'supervisor@contoh.id', password: 'demo123', name: 'Supervisor Produksi', role: 'supervisor', employee_id: null },
    { id: 3, email: 'karyawan@contoh.id', password: 'demo123', name: 'Andi Pratama', role: 'karyawan', employee_id: 1 },
  ],
};
demo.attendance = demo.employees.slice(0, 18).map((e, i) => ({
  id: i + 1, employee_id: e.id, work_date: hariIni(), type: 'Masuk',
  clock_time: new Date(`${hariIni()}T0${6 + (i % 2)}:${String(42 + i).padStart(2, '0')}:00+07:00`).toISOString(),
  latitude: -6.9667, longitude: 110.4167, distance_m: 40 + i * 7,
  status: i > 14 ? 'Telat' : 'Tepat waktu', selfie_path: null, note: 'GPS + selfie',
}));

// ---------- akses data (PostgreSQL / demo) ----------
async function ambilSettings() {
  if (!pool) return { ...demo.settings };
  const { rows } = await pool.query("SELECT value FROM settings WHERE key='office'");
  return { company: 'PT Contoh Manufaktur', lat: -6.9667, lng: 110.4167, radius: 200, selfie: true, gps: true, ...(rows[0]?.value || {}) };
}
async function ambilKaryawan(id) {
  if (!pool) return demo.employees.find((e) => e.id === Number(id) && e.active) || null;
  const { rows } = await pool.query('SELECT * FROM employees WHERE id=$1 AND active', [id]);
  return rows[0] || null;
}
async function ambilShift(nama) {
  if (!pool) return demo.shifts.find((s) => s.name === nama) || null;
  const { rows } = await pool.query('SELECT * FROM shifts WHERE name=$1', [nama]);
  return rows[0] || null;
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' })); // selfie terkompres ~80-120KB

app.get('/api/health', bungkus(async (_req, res) => {
  let database = 'demo-in-memory';
  if (pool) { try { await pool.query('SELECT 1'); database = 'postgresql-ok'; } catch { database = 'postgresql-error'; } }
  res.json({ status: 'ok', database, mode: pool ? 'vps' : 'demo-server', time: new Date().toISOString() });
}));

// ---------- masuk ----------
app.post('/api/auth/login', bungkus(async (req, res) => {
  const email = teks(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
  let u = null;
  if (!pool) {
    const d = demo.users.find((x) => x.email === email && x.password === password);
    if (d) u = d;
  } else {
    const { rows } = await pool.query('SELECT * FROM users WHERE lower(email)=$1', [email]);
    if (rows[0] && verifyPw(password, rows[0].password_hash)) u = rows[0];
  }
  if (!u) return res.status(401).json({ error: 'Email atau kata sandi salah.' });
  const user = { id: u.id, name: u.name, role: u.role, email: u.email, employee_id: u.employee_id ?? null };
  res.json({ token: sign({ ...user, exp: Date.now() + 864e5 }), user });
}));

// ---------- karyawan ----------
app.get('/api/employees', auth, bungkus(async (req, res) => {
  let rows;
  if (!pool) rows = demo.employees.filter((e) => e.active);
  else rows = (await pool.query('SELECT * FROM employees WHERE active ORDER BY name')).rows;
  if (req.user.role === 'karyawan') rows = rows.filter((e) => e.id === req.user.employee_id);
  res.json(rows);
}));

function validasiKaryawan(body) {
  const d = {
    nik: teks(body?.nik, 40), name: teks(body?.name), department: teks(body?.department, 60),
    level: teks(body?.level, 40) || 'Operator', status: teks(body?.status, 20) || 'Tetap',
    gender: teks(body?.gender, 20) || null, shift_name: teks(body?.shift_name ?? body?.shift, 40) || 'Pagi',
    join_date: teks(body?.join_date ?? body?.join, 10) || null,
  };
  if (!d.nik || !d.name || !d.department) return { error: 'NIK, nama, dan departemen wajib diisi.' };
  if (!STATUS_KARYAWAN.includes(d.status)) return { error: 'Status harus Tetap, Percobaan, atau Kontrak.' };
  if (d.gender && !['Laki-laki', 'Perempuan'].includes(d.gender)) return { error: 'Jenis kelamin harus Laki-laki atau Perempuan.' };
  if (d.join_date && !/^\d{4}-\d{2}-\d{2}$/.test(d.join_date)) return { error: 'Tanggal masuk harus format YYYY-MM-DD.' };
  return { d };
}

app.post('/api/employees', auth, hanya('admin'), bungkus(async (req, res) => {
  const { d, error } = validasiKaryawan(req.body);
  if (error) return res.status(400).json({ error });
  if (!pool) {
    if (demo.employees.some((e) => e.active && e.nik === d.nik)) return res.status(409).json({ error: 'NIK sudah dipakai karyawan lain.' });
    const emp = { id: ++demo.seq, ...d, active: true };
    demo.employees.push(emp);
    return res.status(201).json(emp);
  }
  const { rows } = await pool.query(
    'INSERT INTO employees(nik,name,department,level,status,gender,shift_name,join_date) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',
    [d.nik, d.name, d.department, d.level, d.status, d.gender, d.shift_name, d.join_date]);
  res.status(201).json(rows[0]);
}));

app.put('/api/employees/:id', auth, hanya('admin'), bungkus(async (req, res) => {
  const { d, error } = validasiKaryawan(req.body);
  if (error) return res.status(400).json({ error });
  if (!pool) {
    const emp = demo.employees.find((e) => e.id === Number(req.params.id) && e.active);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    if (demo.employees.some((e) => e.active && e.id !== emp.id && e.nik === d.nik)) return res.status(409).json({ error: 'NIK sudah dipakai karyawan lain.' });
    Object.assign(emp, d);
    return res.json(emp);
  }
  const { rows } = await pool.query(
    'UPDATE employees SET nik=$1,name=$2,department=$3,level=$4,status=$5,gender=$6,shift_name=$7,join_date=$8 WHERE id=$9 AND active RETURNING *',
    [d.nik, d.name, d.department, d.level, d.status, d.gender, d.shift_name, d.join_date, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  res.json(rows[0]);
}));

app.delete('/api/employees/:id', auth, hanya('admin'), bungkus(async (req, res) => {
  if (!pool) {
    const emp = demo.employees.find((e) => e.id === Number(req.params.id) && e.active);
    if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    emp.active = false;
  } else {
    const { rowCount } = await pool.query('UPDATE employees SET active=false WHERE id=$1 AND active', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
  }
  res.json({ ok: true });
}));

// ---------- shift ----------
app.get('/api/shifts', auth, bungkus(async (_req, res) => {
  if (!pool) return res.json(demo.shifts);
  const { rows } = await pool.query('SELECT * FROM shifts ORDER BY start_time, name');
  res.json(rows);
}));
app.post('/api/shifts', auth, hanya('admin'), bungkus(async (req, res) => {
  const name = teks(req.body?.name, 40);
  const start = teks(req.body?.start_time ?? req.body?.start, 5);
  const end = teks(req.body?.end_time ?? req.body?.end, 5);
  const grace = Number(req.body?.grace_minutes ?? req.body?.grace ?? 10);
  if (!name || !/^\d{2}:\d{2}$/.test(start) || !/^\d{2}:\d{2}$/.test(end))
    return res.status(400).json({ error: 'Nama shift, jam masuk, dan jam pulang wajib format HH:MM.' });
  if (!Number.isInteger(grace) || grace < 0 || grace > 240)
    return res.status(400).json({ error: 'Toleransi telat harus 0–240 menit.' });
  if (!pool) {
    if (demo.shifts.some((s) => s.name.toLowerCase() === name.toLowerCase()))
      return res.status(409).json({ error: 'Nama shift sudah ada.' });
    const s = { id: ++demo.seq, name, start_time: start, end_time: end, grace_minutes: grace };
    demo.shifts.push(s);
    return res.status(201).json(s);
  }
  const { rows } = await pool.query(
    'INSERT INTO shifts(name,start_time,end_time,grace_minutes) VALUES($1,$2,$3,$4) RETURNING *', [name, start, end, grace]);
  res.status(201).json(rows[0]);
}));
app.delete('/api/shifts/:id', auth, hanya('admin'), bungkus(async (req, res) => {
  if (!pool) {
    const i = demo.shifts.findIndex((s) => s.id === Number(req.params.id));
    if (i < 0) return res.status(404).json({ error: 'Shift tidak ditemukan.' });
    demo.shifts.splice(i, 1);
  } else {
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
  // Karyawan hanya untuk dirinya: employee_id diambil dari token, bukan dari kiriman HP.
  let employeeId = req.user.employee_id ?? null;
  const diminta = req.body?.employee_id ?? req.body?.empId ?? null;
  if (req.user.role === 'karyawan') {
    if (!employeeId) return res.status(403).json({ error: 'Akun Anda belum terhubung ke data karyawan. Hubungi HR.' });
    if (diminta != null && Number(diminta) !== Number(employeeId))
      return res.status(403).json({ error: 'Karyawan hanya bisa absen untuk dirinya sendiri.' });
  } else if (diminta != null) employeeId = Number(diminta);
  if (!employeeId || !Number.isInteger(Number(employeeId)))
    return res.status(400).json({ error: 'Pilih karyawan yang absen.' });
  employeeId = Number(employeeId);
  const emp = await ambilKaryawan(employeeId);
  if (!emp) return res.status(404).json({ error: 'Karyawan tidak ditemukan.' });

  const settings = await ambilSettings();
  const lat = req.body?.lat ?? req.body?.latitude ?? null;
  const lng = req.body?.lng ?? req.body?.longitude ?? null;
  if (settings.gps && (lat == null || lng == null))
    return res.status(400).json({ error: 'Lokasi GPS wajib untuk absensi.' });
  if ((lat != null && (typeof lat !== 'number' || lat < -90 || lat > 90)) ||
      (lng != null && (typeof lng !== 'number' || lng < -180 || lng > 180)))
    return res.status(400).json({ error: 'Koordinat GPS tidak valid.' });
  const selfie = typeof req.body?.selfie === 'string' ? req.body.selfie : '';
  if (settings.selfie && !selfie) return res.status(400).json({ error: 'Selfie wajib untuk absensi.' });

  const distance = (lat != null && lng != null) ? distM(settings.lat, settings.lng, lat, lng) : null;
  const outside = distance != null && distance > settings.radius;
  let status = 'Tepat waktu';
  if (outside) status = 'Di luar radius';
  else if (type === 'Masuk') {
    const shift = await ambilShift(emp.shift_name);
    if (shift) {
      const jam = new Date().toLocaleTimeString('sv-SE', { timeZone: process.env.TZ || 'Asia/Jakarta', hour12: false }).slice(0, 5);
      const keMenit = (s) => Number(String(s).slice(0, 2)) * 60 + Number(String(s).slice(3, 5));
      let selisih = keMenit(jam) - keMenit(shift.start_time);
      if (selisih < -720) selisih += 1440; // shift malam lewat tengah malam
      if (selisih > Number(shift.grace_minutes ?? 10)) status = 'Telat';
    }
  }

  let selfiePath = null;
  if (selfie) {
    if (!selfie.startsWith('data:image/jpeg;base64,'))
      return res.status(400).json({ error: 'Selfie harus gambar JPEG terkompres.' });
    const buf = Buffer.from(selfie.slice('data:image/jpeg;base64,'.length), 'base64');
    if (!buf.length || buf.length > 400 * 1024)
      return res.status(413).json({ error: 'Selfie terlalu besar, kompres dulu di HP.' });
    if (buf[0] !== 0xff || buf[1] !== 0xd8) return res.status(400).json({ error: 'Selfie harus gambar JPEG terkompres.' });
    selfiePath = `${Date.now()}-${employeeId}-${crypto.randomBytes(6).toString('hex')}.jpg`;
    fs.writeFileSync(path.join(UPLOAD_DIR, selfiePath), buf);
  }

  const note = outside ? 'Menunggu persetujuan supervisor' : 'GPS + selfie';
  let record;
  if (!pool) {
    record = {
      id: ++demo.seq, employee_id: employeeId, work_date: hariIni(), type,
      clock_time: new Date().toISOString(), latitude: lat, longitude: lng,
      distance_m: distance, status, selfie_path: selfiePath, note,
    };
    demo.attendance.unshift(record);
    if (outside) demo.requests.unshift({
      id: ++demo.seq, employee_id: employeeId, kind: 'Koreksi Absensi', request_date: hariIni(),
      reason: `Absen ${type} di luar radius (${distance} m)`, status: 'Menunggu', created_at: new Date().toISOString(),
    });
  } else {
    const { rows } = await pool.query(
      `INSERT INTO attendance(employee_id,work_date,type,latitude,longitude,distance_m,status,selfie_path,note)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [employeeId, hariIni(), type, lat, lng, distance, status, selfiePath, note]);
    record = rows[0];
    if (outside) await pool.query(
      "INSERT INTO requests(employee_id,kind,request_date,reason,status) VALUES($1,'Koreksi Absensi',$2,$3,'Menunggu')",
      [employeeId, hariIni(), `Absen ${type} di luar radius (${distance} m)`]);
  }
  res.status(201).json({ ...record, distance });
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
    selfie_url: a.selfie_path && req.user.role !== 'karyawan' ? `/api/attendance/selfie/${a.selfie_path}` : null,
    selfie_path: undefined,
  }));
  res.json(rows);
}));

// Lihat selfie: hanya admin/supervisor, nama file dijaga dari path traversal.
app.get('/api/attendance/selfie/:file', auth, hanya('admin', 'supervisor'), (req, res) => {
  const nama = path.basename(req.params.file);
  if (!/^[\w.-]+\.jpg$/.test(nama)) return res.status(400).json({ error: 'Nama file tidak valid.' });
  const penuh = path.resolve(UPLOAD_DIR, nama);
  if (!penuh.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(penuh))
    return res.status(404).json({ error: 'Foto selfie tidak ditemukan.' });
  res.type('jpg').sendFile(penuh);
});

// ---------- pengajuan / persetujuan ----------
app.get('/api/requests', auth, bungkus(async (req, res) => {
  let rows;
  if (!pool) rows = demo.requests.map((r) => ({ ...r, name: demo.employees.find((e) => e.id === r.employee_id)?.name || '-' }));
  else rows = (await pool.query(
    'SELECT r.*, e.name FROM requests r LEFT JOIN employees e ON e.id=r.employee_id ORDER BY r.created_at DESC LIMIT 500')).rows;
  if (req.user.role === 'karyawan') rows = rows.filter((r) => r.employee_id === req.user.employee_id);
  res.json(rows.map((r) => ({ ...r, request_date: String(r.request_date).slice(0, 10) })));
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
  if (!employeeId || !(await ambilKaryawan(employeeId)))
    return res.status(400).json({ error: 'Pilih karyawan yang mengajukan.' });
  employeeId = Number(employeeId);
  if (!pool) {
    const r = { id: ++demo.seq, employee_id: employeeId, kind, request_date: date, reason, status: 'Menunggu', created_at: new Date().toISOString() };
    demo.requests.unshift(r);
    return res.status(201).json(r);
  }
  const { rows } = await pool.query(
    "INSERT INTO requests(employee_id,kind,request_date,reason,status) VALUES($1,$2,$3,$4,'Menunggu') RETURNING *",
    [employeeId, kind, date, reason]);
  res.status(201).json(rows[0]);
}));

app.post('/api/requests/:id/decide', auth, hanya('admin', 'supervisor'), bungkus(async (req, res) => {
  const decision = teks(req.body?.decision, 20);
  if (!['Disetujui', 'Ditolak'].includes(decision))
    return res.status(400).json({ error: 'Keputusan harus Disetujui atau Ditolak.' });
  if (!pool) {
    const r = demo.requests.find((x) => x.id === Number(req.params.id));
    if (!r) return res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
    r.status = decision;
    return res.json(r);
  }
  const { rows } = await pool.query(
    'UPDATE requests SET status=$1, decided_by=$2, decided_at=now() WHERE id=$3 RETURNING *',
    [decision, req.user.id || null, req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Pengajuan tidak ditemukan.' });
  res.json(rows[0]);
}));

// ---------- pengaturan ----------
app.get('/api/settings', auth, bungkus(async (_req, res) => res.json(await ambilSettings())));
app.put('/api/settings', auth, hanya('admin'), bungkus(async (req, res) => {
  const s = {
    company: teks(req.body?.company) || 'PT Contoh Manufaktur',
    lat: Number(req.body?.lat), lng: Number(req.body?.lng), radius: Number(req.body?.radius),
    selfie: req.body?.selfie !== false, gps: req.body?.gps !== false,
  };
  if (!Number.isFinite(s.lat) || s.lat < -90 || s.lat > 90 || !Number.isFinite(s.lng) || s.lng < -180 || s.lng > 180)
    return res.status(400).json({ error: 'Koordinat kantor tidak valid.' });
  if (!Number.isFinite(s.radius) || s.radius < 10 || s.radius > 5000)
    return res.status(400).json({ error: 'Radius GPS harus 10–5000 meter.' });
  s.radius = Math.round(s.radius);
  if (!pool) demo.settings = s;
  else await pool.query(
    "INSERT INTO settings(key,value) VALUES('office',$1::jsonb) ON CONFLICT(key) DO UPDATE SET value=$1::jsonb",
    [JSON.stringify(s)]);
  res.json(s);
}));

// ---------- rekap ----------
app.get('/api/recap', auth, bungkus(async (req, res) => {
  const month = teks(req.query.month, 7) || hariIni().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'Bulan harus format YYYY-MM.' });
  let rows;
  if (!pool) {
    rows = demo.employees.filter((e) => e.active).map((e) => {
      const att = demo.attendance.filter((a) => a.employee_id === e.id && a.work_date.startsWith(month));
      const req = demo.requests.filter((r) => r.employee_id === e.id && r.request_date.startsWith(month) && r.status === 'Disetujui');
      return {
        employee_id: e.id, nik: e.nik, name: e.name, department: e.department,
        hadir: att.filter((a) => a.type === 'Masuk').length,
        telat: att.filter((a) => a.status === 'Telat').length,
        izin: req.filter((r) => ['Izin', 'Cuti'].includes(r.kind)).length,
        sakit: req.filter((r) => r.kind === 'Sakit').length,
        alpha: 0, lembur: req.filter((r) => r.kind === 'Lembur').length,
      };
    });
  } else {
    rows = (await pool.query(
      `SELECT e.id AS employee_id, e.nik, e.name, e.department,
         COUNT(a.id) FILTER (WHERE a.type='Masuk') AS hadir,
         COUNT(a.id) FILTER (WHERE a.status='Telat') AS telat,
         (SELECT COUNT(*) FROM requests r WHERE r.employee_id=e.id AND r.status='Disetujui'
            AND r.kind IN ('Izin','Cuti') AND to_char(r.request_date,'YYYY-MM')=$1) AS izin,
         (SELECT COUNT(*) FROM requests r WHERE r.employee_id=e.id AND r.status='Disetujui'
            AND r.kind='Sakit' AND to_char(r.request_date,'YYYY-MM')=$1) AS sakit,
         0 AS alpha,
         (SELECT COUNT(*) FROM requests r WHERE r.employee_id=e.id AND r.status='Disetujui'
            AND r.kind='Lembur' AND to_char(r.request_date,'YYYY-MM')=$1) AS lembur
       FROM employees e
       LEFT JOIN attendance a ON a.employee_id=e.id AND to_char(a.work_date,'YYYY-MM')=$1
       WHERE e.active GROUP BY e.id ORDER BY e.name`, [month])).rows;
  }
  if (req.user.role === 'karyawan') rows = rows.filter((r) => r.employee_id === req.user.employee_id);
  res.json(rows.map((r) => ({
    ...r, hadir: Number(r.hadir), telat: Number(r.telat), izin: Number(r.izin),
    sakit: Number(r.sakit), alpha: Number(r.alpha), lembur: Number(r.lembur),
  })));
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
