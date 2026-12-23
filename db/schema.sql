-- Lockin — skema PostgreSQL. Status memakai Bahasa Indonesia di DB/API/UI.
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'karyawan'
    CHECK (role IN ('admin','supervisor','karyawan')),
  employee_id INT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS employees (
  id SERIAL PRIMARY KEY, nik TEXT UNIQUE NOT NULL, name TEXT NOT NULL, department TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'Operator',
  status TEXT NOT NULL DEFAULT 'Tetap' CHECK (status IN ('Tetap','Percobaan','Kontrak')),
  gender TEXT, shift_name TEXT DEFAULT 'Pagi', join_date DATE, active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS shifts (
  id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, start_time TIME NOT NULL, end_time TIME NOT NULL,
  grace_minutes INT NOT NULL DEFAULT 10
);
CREATE TABLE IF NOT EXISTS attendance (
  id BIGSERIAL PRIMARY KEY, employee_id INT REFERENCES employees(id), work_date DATE NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Masuk','Pulang')), clock_time TIMESTAMPTZ NOT NULL DEFAULT now(),
  latitude DOUBLE PRECISION, longitude DOUBLE PRECISION, distance_m INT,
  status TEXT NOT NULL CHECK (status IN ('Tepat waktu','Telat','Di luar radius')),
  selfie_path TEXT, note TEXT, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(work_date, employee_id);
CREATE TABLE IF NOT EXISTS requests (
  id BIGSERIAL PRIMARY KEY, employee_id INT REFERENCES employees(id), kind TEXT NOT NULL,
  request_date DATE NOT NULL, reason TEXT,
  status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (status IN ('Menunggu','Disetujui','Ditolak')),
  decided_by INT REFERENCES users(id), decided_at TIMESTAMPTZ, created_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_requests_status ON requests(status, created_at DESC);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value JSONB NOT NULL);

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
 ('office','{"company":"PT Contoh Manufaktur","lat":-6.9667,"lng":110.4167,"radius":200,"selfie":true,"gps":true}'::jsonb)
ON CONFLICT (key) DO NOTHING;
