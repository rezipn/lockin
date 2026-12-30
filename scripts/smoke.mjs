// Smoke test HTTP: node scripts/smoke.mjs https://domain-lockin
const base = (process.argv[2] || process.env.LOCKIN_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
for (const path of ['/api/health', '/api/auth/options', '/']) {
  const r = await fetch(base + path);
  console.log(path, r.status, r.ok ? 'OK' : 'GAGAL');
  if (!r.ok) process.exitCode = 1;
}
