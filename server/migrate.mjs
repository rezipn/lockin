// Jalankan sekali saat deploy: npm run db:migrate
// Membuat tabel + akun Super Admin pertama dari env SUPER_ADMIN_EMAIL/ADMIN_EMAIL + ADMIN_PASSWORD.
import fs from 'node:fs';
import crypto from 'node:crypto';
import pg from 'pg';
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL belum diset'); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const email = process.env.SUPER_ADMIN_EMAIL || process.env.ADMIN_EMAIL || 'superadmin@contoh.id';
const pw = process.env.ADMIN_PASSWORD;
if (!pw) { console.error('ADMIN_PASSWORD wajib diset untuk akun Super Admin pertama'); process.exit(1); }
const salt = crypto.randomBytes(16).toString('hex');
const hash = salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
await pool.query(
  "INSERT INTO users(email,password_hash,name,role,activated_at) VALUES($1,$2,'Super Admin','super_admin',now()) ON CONFLICT(email) DO UPDATE SET role='super_admin',activated_at=COALESCE(users.activated_at,now())",
  [email, hash]);
console.log('Migrasi selesai. Super Admin:', email);
await pool.end();
