// Tes kolektor dengan storage tiruan + fetch tiruan (tanpa jaringan). Jalankan: node cloudflare/tests/collector.test.mjs
// (membutuhkan cloudflare/worker.js hasil `node build.js`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-test-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);

let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };

// ---- jam palsu ----
let NOW = Date.parse('2026-11-25T08:00:00Z');
const realNow = Date.now;
Date.now = () => NOW;

// ---- storage tiruan ----
function makeStorage() {
  const m = new Map(); const st = { alarm: null, puts: {}, putsTotal: 0 };
  return {
    st,
    get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined),
    put: async (k, v) => { m.set(k, structuredClone(v)); st.puts[k] = (st.puts[k] || 0) + 1; st.putsTotal++; },
    delete: async (k) => m.delete(k),
    list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, structuredClone(v)])),
    setAlarm: async (t) => { st.alarm = t; }, deleteAlarm: async () => { st.alarm = null; }, getAlarm: async () => st.alarm,
  };
}

// ---- COROS & Garmin tiruan ----
const world = { coros: { files: [[]], listed: 1, queries: 0, downloads: 0, expireUrl: false }, garmin: { pts: [], calls: 0, beginCalls: 0 } };
const REC0 = Math.floor((NOW - 1388534400000) / 1000); // detik sejak 2014 saat uji dimulai
const corosFileUrl = (i) => 'https://coros-sts-upload-us.s3.us-west-2.amazonaws.com/ssl/abc/' + (1700000000 + i) + '.gz';
const addCoros = (n = 1) => { const f = world.coros.files[world.coros.files.length - 1]; for (let i = 0; i < n; i++) { const k = world.coros.total = (world.coros.total || 0) + 1; f.push(`${1124312100 + k * 50},${-74811516 + k * 40},${REC0 + (NOW - Date.parse('2026-11-25T08:00:00Z')) / 1000 + k},2,1,1`); } };
const addGarmin = () => { const k = world.garmin.pts.length; world.garmin.pts.push({ dateTime: new Date(NOW).toISOString(), reportedTime: new Date(NOW).toISOString(), position: { lat: -7.28 + k * 1e-4, lon: 112.63 + k * 1e-4 }, speed: 3, altitude: 10, totalDistanceMeters: k * 30, heartRateBeatsPerMin: 140, eventTypes: [] }); };

globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  const h = opts.headers || {};
  if (url === 'https://livetrack.garmin.com/') return new Response('<html><head><meta name="csrf-token" content="CSRF123"></head></html>', { headers: { 'set-cookie': 'sid=1; Path=/' } });
  if (url.startsWith('https://livetrack.garmin.com/api/sessions/')) {
    if (h['Livetrack-Csrf-Token'] !== 'CSRF123') return new Response('no', { status: 403 });
    world.garmin.calls++;
    const b = new URL(url).searchParams.get('begin');
    let pts = world.garmin.pts;
    if (b) { world.garmin.beginCalls++; pts = pts.filter((p) => Date.parse(p.dateTime) > Date.parse(b)); }
    return new Response(JSON.stringify({ trackPoints: pts }));
  }
  if (url.startsWith('https://s.coros.com/')) return new Response(null, { status: 302, headers: { location: 'https://faq.coros.com/share/safety?id=QUJD%2BREU%3D&key=KEY1&regionId=1' } });
  if (url.startsWith('https://fastflow.coros.com/sos/location/query')) {
    world.coros.queries++;
    return new Response(JSON.stringify({ result: '0000', data: { name: 'Budi', expired: false, sosStatus: 1, updateTimestamp: Math.floor(NOW / 1000), locationFileList: world.coros.files.slice(0, world.coros.listed).map((f, i) => ({ fileUrl: corosFileUrl(i), size: 100 })) } }));
  }
  if (url.startsWith('https://coros-sts-upload-us.s3')) {
    world.coros.downloads++;
    const i = world.coros.files.findIndex((f, ix) => url.startsWith(corosFileUrl(ix)));
    if (i < 0) return new Response('', { status: 404 });
    return new Response(world.coros.files[i].join(';') + ';');
  }
  return new Response('?', { status: 404 });
};

const mk = () => {
  const storage = makeStorage();
  const store = new Store({ storage, blockConcurrencyWhile: (f) => f() }, {});
  const call = async (body) => (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(body) }))).json();
  return { storage, store, call };
};
const reset = () => { world.coros = { files: [[]], listed: 1, queries: 0, downloads: 0 }; world.garmin = { pts: [], calls: 0, beginCalls: 0 }; };
const dupFree = (pts) => new Set(pts.map((p) => p[0])).size === pts.length;

// ===== Skenario 1: COROS cepat 5 dtk + Garmin ikut interval 30 dtk =====
console.log('Skenario 1: corosFast, COROS tumbuh tiap putaran, chunk baru terbuka di tengah');
{
  reset();
  const { storage, store, call } = mk();
  await call({ op: 'setSettings', corosFast: true, interval: 30 });
  const v0 = (await call({ op: 'live' })).cfgVer;
  await call({ op: 'addRunner', name: 'Budi', url: 'https://s.coros.com/abc123' });
  await call({ op: 'addRunner', name: 'Ani', url: 'https://livetrack.garmin.com/session/S1/token/T1' });
  const ev = await call({ op: 'startEvent', name: 'Tes' });
  ok(ev.ok, 'event dimulai');
  const ROUNDS = 36;
  for (let r = 0; r < ROUNDS; r++) {
    if (r === 18) { world.coros.files.push([]); world.coros.listed = 2; } // chunk baru terbuka; yang lama berhenti tumbuh
    addCoros(1);
    if (r % 6 === 0) addGarmin();
    await store.alarm();
    NOW += 5000;
  }
  const live = await call({ op: 'live' });
  const runners = Object.values(live.runners);
  const coros = runners.find((x) => x.src === 'coros'), garmin = runners.find((x) => x.src === 'garmin');
  ok(coros && coros.count === ROUNDS, 'COROS: ' + (coros && coros.count) + ' titik (harus ' + ROUNDS + ')');
  ok(garmin && garmin.count === world.garmin.pts.length, 'Garmin: ' + (garmin && garmin.count) + ' titik (harus ' + world.garmin.pts.length + ')');
  const expectGarminCalls = Math.ceil((ROUNDS * 5) / 30);
  ok(world.garmin.calls <= expectGarminCalls + 1 && world.garmin.calls >= expectGarminCalls - 1, 'Garmin tidak ikut dipercepat: ' + world.garmin.calls + ' panggilan dalam ' + ROUNDS * 5 + ' dtk (±' + expectGarminCalls + ')');
  const expectQ = Math.ceil((ROUNDS * 5) / 30) + 1;
  ok(world.coros.queries <= expectQ, 'query COROS dihemat: ' + world.coros.queries + ' dari ' + ROUNDS + ' putaran (maks ' + expectQ + ')');
  const tr = await call({ op: 'tracks', event: ev.id });
  for (const [rid, a] of Object.entries(tr.tracks || {})) ok(a.length > 0, 'jejak ' + rid + ' terisi (' + a.length + ' titik)');
  const full = await store.pointsOf(ev.id, Object.keys(live.runners).find((k) => live.runners[k].src === 'coros'));
  ok(full.length === ROUNDS && dupFree(full), 'jejak lengkap COROS tanpa duplikat/hilang (' + full.length + ')');
  const v1 = live.cfgVer;
  ok(v1 > v0, 'cfgVer naik setelah aksi admin (' + v0 + ' -> ' + v1 + ')');
}

// ===== Skenario 2: tidak ada titik baru -> penulisan live dihemat =====
console.log('Skenario 2: tanpa titik baru, penulisan baris live dihemat');
{
  reset();
  const { storage, store, call } = mk();
  await call({ op: 'setSettings', corosFast: true, interval: 30 });
  await call({ op: 'addRunner', name: 'Budi', url: 'https://s.coros.com/abc123' });
  const ev = await call({ op: 'startEvent', name: 'Sepi' });
  addCoros(3);
  await store.alarm(); NOW += 5000;
  const key = 'live:' + ev.id, before = storage.st.puts[key];
  const verBefore = (await call({ op: 'live' })).cfgVer;
  const ROUNDS = 60; // 5 menit tanpa titik baru
  for (let r = 0; r < ROUNDS; r++) { await store.alarm(); NOW += 5000; }
  const writes = storage.st.puts[key] - before;
  ok(writes <= 11, 'penulisan live: ' + writes + ' dari ' + ROUNDS + ' putaran (dulu ' + ROUNDS + ')');
  const live = await call({ op: 'live' });
  const x = Object.values(live.runners)[0];
  ok(NOW - x.fetchedAt <= 5000 + 1, 'fetchedAt tetap segar untuk penonton lewat memori (' + (NOW - x.fetchedAt) + ' ms)');
  ok(live.cfgVer === verBefore, 'cfgVer TIDAK naik oleh putaran polling biasa');
  // titik baru langsung ditulis
  addCoros(1); const w0 = storage.st.puts[key]; await store.alarm();
  ok(storage.st.puts[key] === w0 + 1, 'titik baru langsung ditulis');
  // restart instance (memori hilang): data tetap utuh
  const s2 = new Store({ storage, blockConcurrencyWhile: (f) => f() }, {});
  const l2 = await (await s2.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify({ op: 'live' }) }))).json();
  ok(Object.values(l2.runners)[0].count === 4, 'setelah instance baru, jumlah titik tetap 4');
}

// ===== Skenario 3: error unduhan COROS memaksa query penuh =====
console.log('Skenario 3: URL file gagal -> putaran berikut query penuh');
{
  reset();
  const { storage, store, call } = mk();
  await call({ op: 'setSettings', corosFast: true, interval: 30 });
  await call({ op: 'addRunner', name: 'Budi', url: 'https://s.coros.com/abc123' });
  await call({ op: 'startEvent', name: 'Err' });
  addCoros(2); await store.alarm(); NOW += 5000;
  const q0 = world.coros.queries;
  await store.alarm(); NOW += 5000;
  ok(world.coros.queries === q0, 'putaran kedua (<30 dtk) tidak query');
  const saved = world.coros.files; world.coros.files = []; // unduhan akan 404
  await store.alarm(); NOW += 5000;
  world.coros.files = saved;
  const q1 = world.coros.queries;
  addCoros(1);
  await store.alarm(); NOW += 5000;
  ok(world.coros.queries === q1 + 1, 'setelah error: query penuh di putaran berikutnya');
  const live = await call({ op: 'live' });
  ok(Object.values(live.runners)[0].count === 3, 'titik pulih setelah error: ' + Object.values(live.runners)[0].count);
}

// ===== Skenario 4: pace dihitung sendiri (COROS tanpa kecepatan): 3 m/s = 5:33/km, lap 1 km =====
console.log('Skenario 4: pace rata-rata, pace lap, pace sekarang dari titik COROS');
{
  reset();
  const { store, call } = mk();
  await call({ op: 'setSettings', corosFast: true, interval: 30 });
  await call({ op: 'addRunner', name: 'Budi', url: 'https://s.coros.com/abc123' });
  await call({ op: 'startEvent', name: 'Pace' });
  const f = world.coros.files[0];
  for (let k = 1; k <= 240; k++) { // 240 putaran x 5 dtk, 15 m per putaran = 3 m/s -> 3,6 km
    f.push(`1124312100,${-74811516 + k * 1347},${Math.floor((NOW - 1388534400000) / 1000)},2,1,1`);
    await store.alarm(); NOW += 5000;
  }
  const x = Object.values((await call({ op: 'live' })).runners)[0];
  const pc = x.pace || {};
  const near = (v, t, tol) => typeof v === 'number' && Math.abs(v - t) <= tol;
  ok(x.last && !x.last.speed, 'COROS tidak punya kecepatan dari sumber');
  ok(near(pc.avg, 333, 6), 'pace rata-rata ' + pc.avg + ' dtk/km (harus ~333 = 5:33)');
  ok(pc.lapN === 3 && pc.laps.length === 3 && pc.laps.every((v) => near(v, 333, 8)), 'tiga lap 1 km: ' + JSON.stringify(pc.laps));
  ok(near(pc.lapLast, 333, 8), 'pace lap terakhir ' + pc.lapLast);
  ok(near(pc.cur, 333, 8), 'pace sekarang ' + pc.cur);
  ok(near(pc.lapNow, 333, 10), 'pace lap berjalan ' + pc.lapNow);
  // berhenti 5 menit (titik sama): waktu bergerak tidak bertambah, avg tidak anjlok
  const avg0 = pc.avg;
  for (let k = 0; k < 60; k++) { await store.alarm(); NOW += 5000; }
  const pc2 = Object.values((await call({ op: 'live' })).runners)[0].pace || {};
  ok(near(pc2.avg, avg0, 6), 'diam 5 menit: pace rata-rata (waktu bergerak) tetap ' + pc2.avg);
}

Date.now = realNow;
console.log(fails ? '\n' + fails + ' GAGAL' : '\nSemua tes lulus');
process.exit(fails ? 1 : 0);
