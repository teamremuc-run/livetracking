// Tes push penonton (pelari favorit): node cloudflare/tests/follow.test.mjs  (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-follow-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
let NOW = Date.parse('2026-12-09T01:00:00Z'); Date.now = () => NOW;
const m = new Map();
const storage = { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
  list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), setAlarm: async (t) => { storage.alarm = t; }, deleteAlarm: async () => { storage.alarm = null; }, getAlarm: async () => storage.alarm };
const store = new Store({ storage, blockConcurrencyWhile: async (f) => f() }, {});
const call = async (o) => (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(o) }))).json();

const b64u = (buf) => Buffer.from(buf).toString('base64url');
const mkSub = async (n) => {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { endpoint: 'https://push.example.test/send/' + n, keys: { p256dh: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) } };
};
const sent = []; let deadEp = null;
const pts = []; const ptsB = []; let gk = 0;
globalThis.fetch = async (url, opts = {}) => {
  url = String(url);
  if (url.startsWith('https://push.example.test/')) { sent.push(url); return new Response('', { status: url === deadEp ? 410 : 201 }); }
  if (url === 'https://livetrack.garmin.com/') return new Response('<html><head><meta name="csrf-token" content="C1"></head></html>', { headers: { 'set-cookie': 'sid=1; Path=/' } });
  if (url.startsWith('https://livetrack.garmin.com/api/sessions/')) return new Response(JSON.stringify({ trackPoints: url.includes('/S2') ? ptsB : pts }));
  return new Response('?', { status: 404 });
};
const addPt = (lat, end) => { gk++; ptsB.push({ dateTime: new Date(NOW).toISOString(), reportedTime: new Date(NOW).toISOString(), position: { lat: -7.5, lon: 112 }, speed: 3, altitude: 10, totalDistanceMeters: gk * 30, heartRateBeatsPerMin: 120, eventTypes: [] }); pts.push({ dateTime: new Date(NOW).toISOString(), reportedTime: new Date(NOW).toISOString(), position: { lat, lon: 112 }, speed: 3, altitude: 10, totalDistanceMeters: gk * 30, heartRateBeatsPerMin: 120, eventTypes: end ? ['END'] : [] }); };

await call({ op: 'addRunner', name: 'Ani', url: 'https://livetrack.garmin.com/session/S1/token/T1' });
await call({ op: 'addRunner', name: 'Budi', url: 'https://livetrack.garmin.com/session/S2/token/T2' });
const rs = await storage.get('runners'); const ani = rs[0].id, budi = rs[1].id;
const s1 = await mkSub(1), s2 = await mkSub(2);

let r = await call({ op: 'followKey' });
ok(typeof r.key === 'string' && r.key.length > 60, 'kunci VAPID publik tersedia untuk penonton');
r = await call({ op: 'followSub', sub: { endpoint: 'http://x', keys: {} }, ids: [ani] });
ok(r.error, 'langganan tidak valid ditolak');
r = await call({ op: 'followSub', sub: s1, ids: [ani, 'tidak-ada', ani], _origin: 'https://lt.example' });
ok(r.ok && r.ids.length === 1 && r.ids[0] === ani, 'id tidak dikenal dan duplikat dibuang');
await call({ op: 'followSub', sub: s2, ids: [budi] });
ok((await storage.get('fsubs')).length === 2, 'dua langganan tersimpan');
ok(!('keys' in (await storage.get('fsubs'))[0]), 'kunci disimpan datar (p256dh/auth)');

await call({ op: 'startEvent', name: 'Tes' });
await call({ op: 'setCheckpoints', items: [{ id: 'c1', name: 'CP1', lat: -7.0, lon: 112, cutoff: 0 }] });
addPt(-7.05, false); await store.alarm(); NOW += 5000;
ok(sent.length === 0, 'belum ada notifikasi sebelum pelari lewat checkpoint');
addPt(-7.0, false); await store.alarm(); NOW += 5000;
await store.alarm();
ok(sent.length === 1 && sent[0] === s1.endpoint, 'hanya pengikut Ani yang menerima notifikasi CP (' + sent.length + ')');
addPt(-7.0004, false); await store.alarm(); NOW += 5000; await store.alarm();
ok(sent.length === 1, 'CP yang sama tidak diberitahukan dua kali');

deadEp = s1.endpoint;
addPt(-7.0005, true); await store.alarm(); NOW += 5000; await store.alarm();
ok(sent.length === 2 && sent[1] === s1.endpoint, 'pelari selesai memicu notifikasi finish');
ok((await storage.get('fsubs')).every((x) => x.endpoint !== s1.endpoint), 'langganan yang dijawab 410 dihapus');

await call({ op: 'followOff', endpoint: s2.endpoint });
ok((await storage.get('fsubs')).length === 0, 'berhenti mengikuti menghapus langganan');
const before = sent.length;
await call({ op: 'followSub', sub: s2, ids: [] });
ok((await storage.get('fsubs')).length === 0, 'daftar kosong = tidak ada langganan');
ok(sent.length === before, 'tidak ada kiriman tersisa');
process.exit(fails ? 1 : 0);
