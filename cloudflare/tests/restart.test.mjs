// Tes pelari berhenti lalu mulai ulang (link baru): rute/jarak/pace dilanjutkan. Jalankan: node --test cloudflare/tests/restart.test.mjs
// (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-restart-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
const m = new Map();
const storage = { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
  list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null };
const store = new Store({ storage, blockConcurrencyWhile: async (f) => f() }, {});
const post = async (b) => (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(b) }))).json();
const t0 = Date.parse('2026-12-02T06:00:00Z'), STEP = 0.0002994; // ±33,3 m per 10 dtk = pace 5:00/km
const OLD = 'https://livetrack.garmin.com/session/AAA/token/111', NEW = 'https://livetrack.garmin.com/session/BBB/token/222';
await storage.put('evs', [{ id: 'e1', name: 'Uji', status: 'running', startedAt: t0 }]);
await storage.put('runners', [{ id: 'r1', name: 'Budi Santoso', color: '#e6194b', eventId: 'e1', url: OLD }]);
// Sesi 1: 2,1 km (63 titik x 33,3 m), jarak perangkat ikut dikirim
const rs = { status: 'live', message: '', tail: [], cum: 0, count: 0, begin: '', noBegin: false, zero: 0, nextAt: 0, fetchedAt: 0, lastT: 0, last: null, cn: 0, cl: 0 };
const live = { runners: { r1: rs } };
// Isi lewat jalur sungguhan: ganti addPoint lewat pollOne terlalu berat; pakai ekspor internal bila ada, kalau tidak emulasi via reset
const { addPoint, carryRs, kmOf } = Store.__test;
ok(typeof addPoint === 'function' && typeof carryRs === 'function', 'addPoint/carryRs diekspor untuk tes');
if (addPoint) {
  for (let i = 0; i <= 63; i++) addPoint(rs, { t: t0 + i * 10000, lat: -7 + i * STEP, lon: 110, alt: 100, hr: 140, speed: 3.33, dist: i * 33.3 });
  const km1 = kmOf(rs); ok(Math.abs(km1 - 2.098) < 0.02, 'sesi 1 ≈ 2,1 km (' + km1.toFixed(3) + ')'); ok(rs.laps.length === 2, 'dua lap km selesai');
  // Berhenti 10 menit, mulai ulang di titik yang sama; jarak perangkat sesi baru mulai dari 0 lagi
  rs.cp = { c1: t0 + 5000 }; rs.cut = { c2: t0 + 9000 };
  const nx = carryRs(rs);
  ok(nx.cp && nx.cp.c1 === t0 + 5000 && nx.cut && nx.cut.c2 === t0 + 9000, 'waktu checkpoint dan cutoff ikut dibawa ke sesi baru');
  ok(nx.cn === 1 && nx.t0 === rs.t0 && nx.laps.length === 2, 'state dibawa ke sesi baru');
  const tr = t0 + 63 * 10000 + 600000;
  for (let i = 1; i <= 60; i++) addPoint(nx, { t: tr + i * 10000, lat: -7 + (63 + i) * STEP, lon: 110, alt: 100, hr: 140, speed: 3.33, dist: i * 33.3 });
  const km2 = kmOf(nx); ok(Math.abs(km2 - 4.096) < 0.03, 'jarak berlanjut ≈ 4,1 km, bukan 2,0 (' + km2.toFixed(3) + ')');
  ok(nx.laps.length === 4, 'empat lap km selesai (' + nx.laps.length + ')');
  ok(nx.laps.every((v) => v >= 290 && v <= 310), 'jeda 10 menit tidak masuk ke lap (' + nx.laps.join(',') + ')');
}
// Penerimaan otomatis: link baru dengan nama sama + platform sama menggantikan link lama (bukan pelari baru)
await storage.put('live:e1', live);
const r = await post({ op: 'ingest', url: NEW, runnerName: 'Budi Santoso', senderEmail: 'noreply@garmin.com', messageId: 'm1' });
const runners = await storage.get('runners');
console.log('  ingest', JSON.stringify(r));
ok(r.status === 'accepted', 'ingest langsung diterima otomatis');
ok(runners.length === 1 && runners[0].id === 'r1' && runners[0].url === NEW, 'pelari sama, link diganti, tidak ada pelari baru');
ok(((await storage.get('pending')) || []).length === 0, 'antrean kosong');
// Nama mirip tetapi tidak persis sama tetap menunggu admin
const r2 = await post({ op: 'ingest', url: 'https://livetrack.garmin.com/session/CCC/token/333', runnerName: 'Budi', messageId: 'm2' });
ok(r2.status === 'queued', 'nama hanya mirip tetap menunggu admin');
process.exit(fails ? 1 : 0);
