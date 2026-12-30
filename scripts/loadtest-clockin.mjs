// Load test clock-in serentak KHUSUS staging data dummy.
// Token dummy staging disediakan operator lewat file JSON:
//   LOCKIN_URL=https://staging... LOCKIN_LOADTEST_TOKENS=tokens.json \
//   LOCKIN_LOADTEST_CONFIRM=staging-dummy node scripts/loadtest-clockin.mjs 50 100 200 374
// tokens.json: [{"token":"...","employee_id":1}, ...]
// Script menolak jalan tanpa konfirmasi staging-dummy. Jangan pakai token/data asli.
import fs from 'node:fs';
const base = (process.env.LOCKIN_URL || '').replace(/\/$/, '');
if (!base) { console.error('LOCKIN_URL wajib diisi (staging).'); process.exit(1); }
if (process.env.LOCKIN_LOADTEST_CONFIRM !== 'staging-dummy') {
  console.error('Tolak: set LOCKIN_LOADTEST_CONFIRM=staging-dummy hanya untuk staging data dummy.'); process.exit(1);
}
const file = process.env.LOCKIN_LOADTEST_TOKENS || 'tokens.json';
const akun = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(akun) || !akun.length) { console.error('File token kosong.'); process.exit(1); }
const tahap = process.argv.slice(2).map(Number).filter((n) => n > 0);
const levels = tahap.length ? tahap : [50, 100, 200, 374];
const persen = (arr, p) => arr.length ? arr[Math.min(arr.length - 1, Math.floor(arr.length * p))] : 0;
for (const n of levels) {
  const batch = Array.from({ length: n }, (_, i) => akun[i % akun.length]);
  const mulai = Date.now();
  const hasil = await Promise.all(batch.map(async (a, i) => {
    const t0 = Date.now();
    try {
      const r = await fetch(base + '/api/attendance/clock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + a.token },
        body: JSON.stringify({ employee_id: a.employee_id, type: 'Masuk',
          idempotency_key: `loadtest-${Date.now()}-${n}-${i}` }),
      });
      return { status: r.status, ms: Date.now() - t0 };
    } catch { return { status: 0, ms: Date.now() - t0 }; }
  }));
  const ms = hasil.map((h) => h.ms).sort((a, b) => a - b);
  const ok = hasil.filter((h) => h.status >= 200 && h.status < 300).length;
  const konflik = hasil.filter((h) => h.status === 409).length;
  const gagal = hasil.length - ok - konflik;
  console.log(`n=${n} total=${Date.now() - mulai}ms ok=${ok} konflik409=${konflik} gagal=${gagal} p50=${persen(ms, .5)}ms p95=${persen(ms, .95)}ms max=${ms.at(-1)}ms`);
}
console.log('Catatan: 409 duplikat Masuk hari yang sama adalah perilaku yang diharapkan bila token dipakai ulang.');
