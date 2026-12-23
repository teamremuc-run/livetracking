// Tes event lanjutan (kategori): pemilahan otomatis. Jalankan: node --test cloudflare/tests/groups.test.mjs  (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-grp-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);
const { classifyPending, plusTags, kwHit, emailAuto } = Store.__test;
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
const m = new Map();
const storage = { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
  list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null };
const store = new Store({ storage, blockConcurrencyWhile: async (f) => f() }, {});
const post = async (b) => (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(b) }))).json();
ok(JSON.stringify(plusTags('Live <live+50K@gmail.com>, x@y.com, live+15k@gmail.com')) === '["50k","15k"]', 'plusTags membaca tag +50k dan +15k');
const mk = (cat, extra) => Object.assign({ id: cat, name: 'Lawu ' + cat, cat, tag: cat.toLowerCase(), status: 'scheduled', grp: { id: 'g', name: 'Lawu', wb: 30, wa: 30 } }, extra);
ok(kwHit(mk('30K'), 'budi 30k') && kwHit(mk('30K'), 'budi 30 km trail') && !kwHit(mk('30K'), 'budi 130k') && !kwHit(mk('30K'), 'budi 300k'), 'kata kunci 30K: cocok "30k"/"30 km", tidak cocok "130k"/"300k"');
const T = Date.parse('2026-12-05T00:00:00Z');
// Jadwal mirip lomba: 120K, 80K, 50K berjauhan; 30K & 15K jam start SAMA
const evs = [mk('120K', { startAt: T - 4 * 3600e3 }), mk('80K', { startAt: T - 2 * 3600e3 }), mk('50K', { startAt: T }), mk('30K', { startAt: T + 7 * 3600e3 }), mk('15K', { startAt: T + 7 * 3600e3 })];
let r = classifyPending({ name: 'Budi', tags: ['50k'] }, evs, T - 3600e3);
ok(r.ev && r.ev.cat === '50K', 'tag email +50k -> 50K walau di luar jendela');
r = classifyPending({ name: 'Budi 80K', subject: '' }, evs, T - 5 * 3600e3);
ok(r.ev && r.ev.cat === '80K', 'kata kunci "80K" di nama -> 80K');
r = classifyPending({ name: 'Budi', tags: [] }, evs, T - 10 * 60e3);
ok(r.ev && r.ev.cat === '50K', '10 menit sebelum start 50K, hanya 50K yang jendelanya cocok -> 50K');
r = classifyPending({ name: 'Budi', tags: [] }, evs, T + 7 * 3600e3 + 5 * 60e3);
ok(!r.ev && r.cand.length === 2 && r.cand.includes('30K') && r.cand.includes('15K'), 'start sama (30K & 15K): ambigu, kandidat keduanya (' + (r.why || '') + ')');
r = classifyPending({ name: 'Budi 15K', tags: [] }, evs, T + 7 * 3600e3 + 5 * 60e3);
ok(r.ev && r.ev.cat === '15K', 'start sama tetapi nama memuat 15K -> 15K');
r = classifyPending({ name: 'Budi', tags: [] }, evs, T + 3 * 3600e3);
ok(!r.ev && r.cand.length === 5, 'di luar semua jendela: ambigu, semua kandidat');
// Alur sungguhan: startGroup lalu ingest dengan tag email
const now = Date.now(), H = 3600e3;
const g = await post({ op: 'startGroup', name: 'Siksorogo', winBefore: 30, winAfter: 30, cats: [
  { cat: '30K', startAt: now + 10 * H, cotH: 10 }, { cat: '15K', startAt: now + 10 * H, cotH: 6, tag: 'sepuluhlima' }, { cat: '50K', startAt: now + 3 * H, cotH: 16 }] });
ok(g.ok && g.ids.length === 3 && g.scheduled === 3, 'startGroup membuat 3 event terjadwal (' + JSON.stringify(g) + ')');
const evsNow = await storage.get('evs');
ok(evsNow.every((e) => e.grp && e.endAt - e.startAt > 0) && evsNow.find((e) => e.cat === '50K').endAt - evsNow.find((e) => e.cat === '50K').startAt === 16 * H, 'COT 16 jam menjadi endAt = start + 16 jam');
const bad1 = await post({ op: 'startGroup', name: 'X', cats: [{ cat: 'A', startAt: now + H, cotH: 5 }, { cat: 'a', startAt: now + H, cotH: 5 }] });
ok(bad1.error || bad1.ok === false, 'kategori ganda ditolak (' + (bad1.error || '') + ')');
const i1 = await post({ op: 'ingest', url: 'https://livetrack.garmin.com/session/S1/token/T1', runnerName: 'Andi Wijaya', to: 'live+sepuluhlima@gmail.com', messageId: 'a1' });
const rn = await storage.get('runners');
ok(i1.status === 'accepted' && rn.length === 1 && evsNow.find((e) => e.id === rn[0].eventId).cat === '15K', 'ingest dengan tag +sepuluhlima langsung masuk kategori 15K');
const i2 = await post({ op: 'ingest', url: 'https://livetrack.garmin.com/session/S2/token/T2', runnerName: 'Citra Lestari', messageId: 'a2' });
const pend = await storage.get('pending');
ok(i2.status === 'queued' && pend.length === 1 && pend[0].cand && pend[0].cand.length === 3 && /kategori belum pasti/.test(pend[0].why), 'tanpa petunjuk dan di luar jendela: menunggu admin dengan kandidat (' + (pend[0] && pend[0].why) + ')');
const i3 = await post({ op: 'ingest', url: 'https://livetrack.garmin.com/session/S3/token/T3', runnerName: 'Dewi 30K', messageId: 'a3' });
const rn3 = await storage.get('runners');
ok(i3.status === 'accepted' && evsNow.find((e) => e.id === rn3[1].eventId).cat === '30K', 'nama memuat 30K langsung masuk kategori 30K');
const i4 = await post({ op: 'ingest', url: 'https://livetrack.garmin.com/session/S4/token/T4', runnerName: 'Andi Wijaya', messageId: 'a4' });
const rn4 = await storage.get('runners');
ok(i4.status === 'accepted' && rn4.length === 2 && rn4[0].url.endsWith('T4'), 'restart pelari yang sama (nama sama) melanjutkan di kategori semula, tanpa pelari baru');
// Start terdekat: telat 45 menit dari start 50K (di luar jendela 30 menit) tetap 50K karena 80K jauh lebih jauh
r = classifyPending({ name: 'Budi', tags: [] }, evs, T + 45 * 60e3);
ok(r.ev && r.ev.cat === '50K', 'telat 45 menit dari start 50K -> tetap 50K (start terdekat)');
r = classifyPending({ name: 'Budi', tags: [] }, evs, T - 3 * 3600e3);
ok(!r.ev, 'di tengah dua start (120K & 80K sama jauh): tetap menunggu admin');
r = classifyPending({ name: 'Budi', tags: [], receivedAt: new Date(T + 5 * 60e3).toISOString() }, evs, T + 6 * 3600e3);
ok(r.ev && r.ev.cat === '50K', 'email diterima saat start 50K tetapi diproses 6 jam kemudian -> dipilah dari jam terima (50K)');
// Saklar email otomatis: kategori terjadwal yang start-nya dekat harus ikut menyalakan script (email datang SEBELUM flag-off)
ok(emailAuto([mk('50K', { startAt: Date.now() + 29 * 60e3 })]) === true, 'email otomatis ON 29 menit sebelum start kategori terjadwal');
ok(emailAuto([mk('50K', { startAt: Date.now() + 31 * 60e3 })]) === false, 'email otomatis masih OFF 31 menit sebelum start');
ok(emailAuto([mk('50K', { startAt: Date.now() + 30 * 3600e3 })]) === false, 'email otomatis OFF bila start masih jauh (30 jam)');
ok(emailAuto([mk('50K', { status: 'running' })]) === true && emailAuto([]) === false, 'ON saat berjalan, OFF bila tidak ada event');
// Rute GPX membawa elevasi (elemen ke-3) untuk profil elevasi; titik tanpa elevasi tetap diterima
const ar = await post({ op: 'addRoute', eventId: evsNow[0].id, route: { name: 'T', km: 1, segs: [[[-7.6, 111.2, 1234.4], [-7.601, 111.201], [-7.602, 111.202, 'x']]] } });
const sr = ar.ok ? await storage.get('route:' + ar.id) : null;
ok(sr && sr.segs[0][0].length === 3 && sr.segs[0][0][2] === 1234 && sr.segs[0][1].length === 2 && sr.segs[0][2].length === 2, 'addRoute menyimpan elevasi bulat (m) sebagai elemen ke-3 (' + (ar.error || '') + ')');
// Checkpoint waktu vs waypoint: jenis & timing tersimpan; titik lama tanpa field dianggap checkpoint waktu
const sc = await post({ op: 'setCheckpoints', eventId: evsNow[0].id, items: [
  { name: 'Pos 1', lat: -7.6, lon: 111.2, cutoff: 0 }, { name: 'Mata air', lat: -7.61, lon: 111.21, type: 'water', timing: false }, { name: 'X', lat: -7.62, lon: 111.22, type: 'bogus' }] });
const cl = await storage.get('cps:' + evsNow[0].id);
ok(sc.ok && cl.length === 3 && cl[0].type === 'cp' && cl[0].timing === true && cl[1].type === 'water' && cl[1].timing === false && cl[2].type === 'cp', 'setCheckpoints menyimpan type/timing (default cp & waktu; jenis tak dikenal -> cp)');
process.exit(fails ? 1 : 0);
