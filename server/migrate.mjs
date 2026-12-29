// Jalankan sekali saat deploy: npm run db:migrate
// Hanya membuat/memperbarui tabel. Super Admin pertama dibuat lewat layar
// setup Lockin (di production memakai kode SETUP_TOKEN dari .env VPS),
// jadi tidak ada akun/kata sandi bawaan.
import fs from 'node:fs';
import pg from 'pg';
if (!process.env.DATABASE_URL) { console.error('DATABASE_URL belum diset'); process.exit(1); }
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
await pool.query(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
console.log('Skema database siap. Buka Lockin untuk membuat Super Admin pertama melalui layar setup.');
await pool.end();
