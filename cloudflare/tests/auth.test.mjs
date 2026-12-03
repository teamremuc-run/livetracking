// Tes login admin (ADMIN_PASSWORD, AUTH_SECRET, masa transisi): node cloudflare/tests/auth.test.mjs  (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-auth-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const worker = (await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href)).default;
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
const login = (env, pass) => worker.fetch(new Request('https://x/api/login', { method: 'POST', body: JSON.stringify({ user: 'admin', pass }) }), env);
const adminCall = (env, token) => worker.fetch(new Request('https://x/api/admin', { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify({ op: 'nope' }) }), env);
const legacy = () => { const d = new Date(Date.now() + 7 * 3600000), p = (n) => String(n).padStart(2, '0'); return 'admin' + p(d.getUTCHours()) + p(d.getUTCDate()) + p(d.getUTCMonth() + 1); };
const sign = (key, iat) => { const exp = iat + 86400000, pl = iat + '.' + exp; return pl + '.' + crypto.createHmac('sha256', key).update(pl).digest('hex'); };
const SEC = 'Bs2RrwrntF9rFB7gKlXTh0aDN6oaptC27nlDtf-0Enf2kmlT';
// 1) transisi: tanpa secret, password lama masih jalan
let r = await login({}, legacy()); ok(r.status === 200, 'transisi: password lama diterima saat secret belum diisi');
let t = (await r.json()).token; ok((await adminCall({}, t)).status !== 401, 'transisi: token diterima');
// 2) hanya AUTH_SECRET: password lama masih jalan, token diteken AUTH_SECRET, token berkunci lama (bisa dipalsukan) ditolak
const e2 = { AUTH_SECRET: SEC };
r = await login(e2, legacy()); ok(r.status === 200, 'AUTH_SECRET saja: password lama masih diterima (transisi)');
t = (await r.json()).token; ok((await adminCall(e2, t)).status !== 401, 'AUTH_SECRET saja: token asli diterima');
ok((await adminCall(e2, sign('k:' + legacy(), Date.now()))).status === 401, 'AUTH_SECRET saja: token palsu berkunci pola password ditolak');
// 3) ketat: ADMIN_PASSWORD + AUTH_SECRET
const e3 = { AUTH_SECRET: SEC, ADMIN_PASSWORD: 'kuda biru makan roti 42' };
r = await login(e3, legacy()); ok(r.status === 401, 'ketat: password lama DITOLAK');
r = await login(e3, 'salah'); ok(r.status === 401, 'ketat: password salah ditolak');
r = await login(e3, ' kuda biru makan roti 42 '); ok(r.status === 200, 'ketat: ADMIN_PASSWORD benar diterima');
t = (await r.json()).token; ok((await adminCall(e3, t)).status !== 401, 'ketat: token asli diterima');
ok((await adminCall(e3, sign('k:' + legacy(), Date.now()))).status === 401, 'ketat: token palsu ditolak');
ok((await adminCall(e3, sign('kunci-lain-yang-panjang-sekali', Date.now()))).status === 401, 'ketat: token berkunci lain ditolak');
ok((await adminCall({ AUTH_SECRET: 'kunci-lain-yang-panjang-sekali', ADMIN_PASSWORD: 'x' }, t)).status === 401, 'ganti AUTH_SECRET: token lama tidak berlaku');
// 4) ADMIN_PASSWORD tanpa AUTH_SECRET: ditolak dengan pesan jelas, token tidak pernah terbit
const e4 = { ADMIN_PASSWORD: 'kuda biru makan roti 42' };
r = await login(e4, 'kuda biru makan roti 42'); const j4 = await r.json(); ok(r.status === 503 && /AUTH_SECRET/.test(j4.error) && !j4.token, 'ADMIN_PASSWORD tanpa AUTH_SECRET: 503 + pesan jelas');
ok((await adminCall(e4, sign('k:' + legacy(), Date.now()))).status === 401, 'tanpa AUTH_SECRET dalam mode ketat: token palsu ditolak');
r = await login({ AUTH_SECRET: 'pendek', ADMIN_PASSWORD: 'x' }, 'x'); ok(r.status === 503, 'AUTH_SECRET < 16 karakter dianggap belum diisi');
process.exit(fails ? 1 : 0);
