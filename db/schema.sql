-- Lockin — skema PostgreSQL. Status memakai Bahasa Indonesia di DB/API/UI.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'karyawan'
    CHECK (role IN ('super_admin','admin','karyawan')),
  employee_id INT, photo TEXT, password_changed_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY, nik TEXT UNIQUE NOT NULL, name TEXT NOT NULL, department TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'Operator',
  status TEXT NOT NULL DEFAULT 'Tetap' CHECK (status IN ('Tetap','Percobaan','Kontrak')),
  gender TEXT, shift_name TEXT DEFAULT 'Pagi', join_date DATE, leave_balance INT NOT NULL DEFAULT 12,
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS shifts (
  id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, start_time TIME, end_time TIME,
  grace_minutes INT NOT NULL DEFAULT 10, is_off BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY, employee_id INT REFERENCES employees(id), work_date DATE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Masuk','Pulang')), clock_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, distance_m INT,
  status TEXT NOT NULL CHECK (status IN ('Tepat waktu','Telat','Di luar radius','Pulang lebih awal')),
  selfie_path TEXT, note TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(work_date, employee_id);
CREATE TABLE IF NOT EXISTS requests (
  id BIGSERIAL PRIMARY KEY, employee_id INT REFERENCES employees(id), kind TEXT NOT NULL,
  request_date DATE NOT NULL, reason TEXT,
  status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu','Disetujui','Ditolak')),
  approver_type TEXT NOT NULL DEFAULT 'super_admin' CHECK (approver_type IN ('super_admin','job_position')),
  approver_position TEXT,
  decided_by INT REFERENCES users(id), decided_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status, created_at DESC);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);

-- 3 akses: super_admin / admin / karyawan (ESS). Migrasi role lama:
-- admin lama (tertinggi) -> super_admin; supervisor lama -> admin (input/monitor,
-- tanpa gaji/pajak; approval kini Super Admin atau jabatan yang ditunjuk jalur).
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
-- Hanya migrasi lama sekali: promosikan admin tertua HANYA bila belum ada
-- super_admin sama sekali. Menjalankan migrate ulang tidak menaikkan Admin baru.
UPDATE users SET role='super_admin'
 WHERE role='admin'
   AND NOT EXISTS (SELECT 1 FROM users WHERE role='super_admin')
   AND id=(SELECT MIN(id) FROM users WHERE role='admin');
UPDATE users SET role='admin' WHERE role='supervisor';
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('super_admin','admin','karyawan'));
ALTER TABLE users ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS leave_balance INT NOT NULL DEFAULT 12;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS approver_type TEXT NOT NULL DEFAULT 'super_admin';
ALTER TABLE requests ADD COLUMN IF NOT EXISTS approver_position TEXT;
-- Jalur approval berdasarkan job position pemohon; jabatan tanpa jalur -> Super Admin.
INSERT INTO settings(key,value) VALUES
 ('approval_routes','{"Operator":"Pemimpin","Staf":"Pemimpin","Pemimpin":"Manajer"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Samakan data lama (bila DB sudah pernah dibuat dengan istilah Inggris).
UPDATE employees SET status='Tetap' WHERE status='Permanent';
UPDATE employees SET status='Percobaan' WHERE status='Probation';
UPDATE employees SET status='Kontrak' WHERE status='Contract';
UPDATE employees SET shift_name='Kantor' WHERE shift_name='Office';
UPDATE requests SET status='Menunggu' WHERE status='Pending';
UPDATE requests SET status='Disetujui' WHERE status='Approved';
UPDATE requests SET status='Ditolak' WHERE status='Rejected';
UPDATE shifts SET name='Kantor' WHERE name='Office'
  AND NOT EXISTS (SELECT 1 FROM shifts WHERE name='Kantor');

INSERT INTO shifts(name,start_time,end_time,grace_minutes) VALUES
 ('Pagi','07:00','15:00',10),('Siang','15:00','23:00',10),('Malam','23:00','07:00',10),('Kantor','08:00','17:00',15)
ON CONFLICT (name) DO NOTHING;
INSERT INTO settings(key,value) VALUES
 ('office','{"company":"PT Jumpwin Sports Indonesia","lat":-6.9667,"lng":110.4167,"radius":200,"selfie":true,"gps":true}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Ekspor/impor karyawan 54 kolom (2026-12-23): kolom tambahan hasil impor
-- Excel HRIS. Status ditambah Pelatihan & Resign (Resign Date terisi).
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_status_check;
ALTER TABLE employees ADD CONSTRAINT employees_status_check
  CHECK (status IN ('Tetap','Percobaan','Kontrak','Pelatihan','Resign'));
ALTER TABLE employees ADD COLUMN IF NOT EXISTS position TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS level_raw TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS status_raw TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS resign_date DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS sign_date DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS phone_alt TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS birth_place TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS birth_date DATE;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS marital TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS religion TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS blood TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS address_ktp TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS address_domisili TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS barcode TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS branch TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS approval_line TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS manager TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS grade TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS kelas TEXT;
-- Sensitif (gaji/pajak/bank/BPJS/NIK KTP): hanya Super Admin via API.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS nik_ktp TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS npwp TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS ptkp TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS tax_status TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS tax_config TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_name TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_account TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bank_holder TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bpjs_tk TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS bpjs_kes TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS passport TEXT;
ALTER TABLE employees ADD COLUMN IF NOT EXISTS passport_exp DATE;

-- Akun login dibuat hanya Super Admin/Admin, lalu user mengaktifkan sendiri
-- lewat tautan email sekali pakai dan membuat kata sandinya sendiri.
ALTER TABLE users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_by INT REFERENCES users(id);
ALTER TABLE users ADD COLUMN IF NOT EXISTS invited_at TIMESTAMPTZ;
UPDATE users SET activated_at=COALESCE(activated_at, created_at, now())
  WHERE activated_at IS NULL AND invited_at IS NULL;
CREATE TABLE IF NOT EXISTS account_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose TEXT NOT NULL CHECK (purpose IN ('activation','reset')),
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_account_tokens_user
  ON account_tokens(user_id, purpose, created_at DESC);
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS accuracy_m INT;
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS gps_time TIMESTAMPTZ;

-- ID karyawan JWN + angka mulai 0 (JWN0000, JWN0001, …). Form mengisinya
-- otomatis, tetapi Super Admin/Admin boleh memilih nomor kosong lain.
-- ID sumber impor dipertahankan di source_employee_id agar impor ulang file
-- lama memperbarui orang yang sama. Counter memberi saran otomatis berikutnya;
-- nomor data terhapus boleh dipilih lagi, nomor aktif/resign tetap terkunci.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS source_employee_id TEXT;
CREATE INDEX IF NOT EXISTS idx_employees_source_employee_id
  ON employees (upper(source_employee_id));
WITH basis AS (
  SELECT COALESCE(MAX(substring(nik FROM 4)::bigint), -1) + 1 AS mulai
  FROM employees WHERE nik ~ '^JWN[0-9]+$'
), target AS (
  SELECT id, row_number() OVER (ORDER BY id) - 1 AS urut
  FROM employees WHERE nik !~ '^JWN[0-9]+$'
)
UPDATE employees e
SET source_employee_id = COALESCE(NULLIF(e.source_employee_id, ''), e.nik),
    nik = 'JWN' || CASE WHEN length((basis.mulai + target.urut)::text) < 4
      THEN lpad((basis.mulai + target.urut)::text, 4, '0')
      ELSE (basis.mulai + target.urut)::text END
FROM basis, target
WHERE e.id = target.id;
INSERT INTO settings(key, value)
SELECT 'employee_code_next',
       to_jsonb(COALESCE(MAX(substring(nik FROM 4)::bigint), -1) + 1)
FROM employees WHERE nik ~ '^JWN[0-9]+$'
ON CONFLICT(key) DO UPDATE
SET value = to_jsonb(GREATEST((settings.value #>> '{}')::bigint,
                              (EXCLUDED.value #>> '{}')::bigint));

-- Revisi: data resign (alasan) + cuti tahunan/lembur otomatis.
ALTER TABLE employees ADD COLUMN IF NOT EXISTS resign_reason TEXT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS policy TEXT;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS end_date DATE;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS days INT NOT NULL DEFAULT 1;

-- Checklist Onboarding (karyawan aktif) & Offboarding (khusus resign),
-- terhubung ke baris karyawan yang sama. Hapus karyawan (active=false)
-- menyembunyikan checklist-nya; hapus baris karyawan menghapus checklist.
CREATE TABLE IF NOT EXISTS employee_checklists (
  employee_id INT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('onboarding','offboarding')),
  items JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT NOT NULL DEFAULT '',
  updated_by INT REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (employee_id, kind)
);
CREATE INDEX IF NOT EXISTS idx_employee_checklists_kind
  ON employee_checklists(kind, updated_at DESC);

-- Audit menyeluruh 2026-12-30: domain yang sebelumnya hanya localStorage
-- kini punya rumah di PostgreSQL. payload JSONB dipakai untuk bentuk form
-- yang memang fleksibel; kolom domain/employee_id menjaga filter + role.
CREATE TABLE IF NOT EXISTS lockin_records (
  domain TEXT NOT NULL,
  record_key TEXT NOT NULL,
  employee_id INT REFERENCES employees(id) ON DELETE CASCADE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by INT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(domain, record_key)
);
CREATE INDEX IF NOT EXISTS idx_lockin_records_domain_emp
  ON lockin_records(domain, employee_id, updated_at DESC);
CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id INT REFERENCES users(id),
  actor_name TEXT NOT NULL DEFAULT '',
  actor_role TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL,
  entity TEXT NOT NULL DEFAULT '',
  entity_id TEXT NOT NULL DEFAULT '',
  employee_id INT REFERENCES employees(id) ON DELETE SET NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_employee ON audit_log(employee_id, created_at DESC);
CREATE TABLE IF NOT EXISTS employee_files (
  id BIGSERIAL PRIMARY KEY,
  employee_id INT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  category TEXT NOT NULL DEFAULT 'Dokumen karyawan',
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  size_bytes BIGINT NOT NULL DEFAULT 0,
  uploaded_by INT REFERENCES users(id),
  uploaded_by_name TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_employee_files_employee ON employee_files(employee_id, created_at DESC);
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INT NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_at TIMESTAMPTZ;
ALTER TABLE requests ADD COLUMN IF NOT EXISTS detail JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE requests DROP CONSTRAINT IF EXISTS requests_status_check;
ALTER TABLE requests ADD CONSTRAINT requests_status_check
  CHECK (status IN ('Menunggu','Disetujui','Ditolak','Dibatalkan'));
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_idempotency
  ON attendance(idempotency_key) WHERE idempotency_key IS NOT NULL;


-- Shift OFF (libur/ganti hari): shift sistem berwarna merah di UI, bukan jam
-- kerja. start/end wajib NULL agar tidak pernah dihitung telat/lembur dari
-- jam palsu. Roster per tanggal disimpan di lockin_records domain
-- roster_shifts (employee_id + payload {empId,date,shift}).
ALTER TABLE shifts ADD COLUMN IF NOT EXISTS is_off BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE shifts ALTER COLUMN start_time DROP NOT NULL;
ALTER TABLE shifts ALTER COLUMN end_time DROP NOT NULL;
UPDATE shifts SET is_off=true, start_time=NULL, end_time=NULL, grace_minutes=0
 WHERE upper(name)='OFF';
INSERT INTO shifts(name,start_time,end_time,grace_minutes,is_off)
VALUES ('OFF',NULL,NULL,0,true)
ON CONFLICT (name) DO UPDATE
SET is_off=true, start_time=NULL, end_time=NULL, grace_minutes=0;
ALTER TABLE shifts DROP CONSTRAINT IF EXISTS shifts_off_times_check;
ALTER TABLE shifts ADD CONSTRAINT shifts_off_times_check CHECK (
  (is_off=true AND start_time IS NULL AND end_time IS NULL)
  OR (is_off=false AND start_time IS NOT NULL AND end_time IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS idx_lockin_records_roster
  ON lockin_records(domain, employee_id, updated_at DESC)
  WHERE domain='roster_shifts';

-- Pulang lebih awal: alasan wajib + persetujuan jalur approval. Detail
-- absensi menyimpan shift/jam/selisih/alasan agar riwayat tetap terbaca
-- setelah pengajuan diputuskan; pengajuan Koreksi Absensi detail.earlyClockOut.
ALTER TABLE attendance ADD COLUMN IF NOT EXISTS detail JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE attendance DROP CONSTRAINT IF EXISTS attendance_status_check;
ALTER TABLE attendance ADD CONSTRAINT attendance_status_check
  CHECK (status IN ('Tepat waktu','Telat','Di luar radius','Pulang lebih awal'));

-- ID JWN fleksibel: unik hanya untuk data yang masih tersimpan
-- (active=true, termasuk resign). Baris terhapus (active=false) tetap ada
-- untuk audit/riwayat internal, tetapi nomornya kosong dan boleh dipakai
-- karyawan lain. Constraint lama unik semua baris harus dilepas dulu.
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_nik_key;
CREATE UNIQUE INDEX IF NOT EXISTS idx_employees_nik_tersimpan_unik
  ON employees (upper(nik)) WHERE active = true;
ALTER TABLE employees DROP CONSTRAINT IF EXISTS employees_nik_jwn_check;
ALTER TABLE employees ADD CONSTRAINT employees_nik_jwn_check
  CHECK (active = false OR nik ~ '^JWN[0-9]+$');
CREATE INDEX IF NOT EXISTS idx_employees_source_tersimpan
  ON employees (upper(source_employee_id)) WHERE active = true;

-- OTP email untuk login browser baru (mirip Talenta). Kode 6 digit hanya
-- disimpan sebagai HMAC, berlaku 5 menit, sekali pakai, maks 5 percobaan
-- salah dan 3 kirim ulang. Browser dipercaya 30 hari memakai token acak
-- cookie HttpOnly; database hanya menyimpan hash token dan dapat dicabut.
CREATE TABLE IF NOT EXISTS login_otp_challenges (
  id TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  token_version INT NOT NULL DEFAULT 0,
  attempts INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  resend_count INT NOT NULL DEFAULT 0 CHECK (resend_count >= 0),
  last_sent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_login_otp_user
  ON login_otp_challenges(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_otp_expiry
  ON login_otp_challenges(expires_at) WHERE used_at IS NULL;
CREATE TABLE IF NOT EXISTS trusted_browsers (
  id TEXT PRIMARY KEY,
  user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  token_version INT NOT NULL DEFAULT 0,
  user_agent TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_trusted_browsers_user
  ON trusted_browsers(user_id, expires_at DESC) WHERE revoked_at IS NULL;
