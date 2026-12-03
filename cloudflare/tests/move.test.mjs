// Tes pindah pelari antar event (op 'moveRunner'): node cloudflare/tests/move.test.mjs  (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-move-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
const m = new Map();
const storage = { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
  list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null };
const store = new Store({ storage, blockConcurrencyWhile: async (f) => f() }, {});
const call = async (o) => (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(o) }))).json();
const t0 = Date.parse('2026-12-03T00:00:00Z');
const pts = []; for (let i = 0; i < 700; i++) pts.push([t0 + i * 10000, -7 + i * 0.0003, 110, 0, 0, 3.3, i * 33]);
await storage.put('evs', [
  { id: 'e10', name: '10K', status: 'running', startedAt: t0 },
  { id: 'e21', name: '21K', status: 'running', startedAt: t0 },
  { id: 'e42', name: '42K', status: 'scheduled', startAt: t0 + 9e9 }]);
await storage.put('runners', [{ id: 'r1', name: 'A', color: '#e6194b', eventId: 'e10', url: 'x' }]);
await storage.put('trk:e10:r1:00000', pts.slice(0, 500));
const x = { status: 'live', message: '', tail: pts.slice(500), cum: 23000, count: 700, begin: '', noBegin: false, zero: 0, nextAt: 0, fetchedAt: 1, lastT: pts[699][0], last: pts[699], cn: 0, cl: 500, off: true, offN: 5 };
await storage.put('live:e10', { runners: { r1: x } });
let r = await call({ op: 'moveRunner', id: 'r1', toEventId: 'e10' }); ok(r.error, 'ke event yang sama ditolak');
r = await call({ op: 'moveRunner', id: 'r1', toEventId: 'zzz' }); ok(r.error, 'event tak dikenal ditolak');
r = await call({ op: 'moveRunner', id: 'r1', toEventId: 'e42' }); ok(r.error && /belum berjalan/.test(r.error), 'event terjadwal ditolak bila ada data lari: ' + r.error);
r = await call({ op: 'moveRunner', id: 'r1', toEventId: 'e21' });
ok(r.ok && r.moved === 700, 'pindah ok, 700 titik ikut (' + JSON.stringify(r) + ')');
ok((await storage.get('runners'))[0].eventId === 'e21', 'eventId pelari = e21');
ok(![...m.keys()].some((k) => k.startsWith('trk:e10:r1:')), 'jejak lama di e10 bersih');
const n21 = [...m.keys()].filter((k) => k.startsWith('trk:e21:r1:'));
ok(n21.length === 2, 'jejak di e21: ' + n21.join(','));
const l10 = await storage.get('live:e10'), l21 = await storage.get('live:e21');
ok(!l10.runners.r1, 'status live dilepas dari e10');
ok(l21.runners.r1 && l21.runners.r1.cum === 23000 && l21.runners.r1.lastT === pts[699][0], 'status live (jarak, titik terakhir) ikut ke e21');
ok(!l21.runners.r1.off, 'status keluar jalur direset');
const tr = await call({ op: 'tracks', event: 'e21' });
ok(tr.tracks && tr.tracks.r1 && tr.tracks.r1.length > 100, 'tracks e21 memuat jejak lama (' + (tr.tracks.r1 || []).length + ' titik)');
ok(tr.splits && tr.splits.r1 && tr.splits.r1.l.length >= 20, 'split km lama ikut (' + (tr.splits.r1 || { l: [] }).l.length + ' km)');
const tr10 = await call({ op: 'tracks', event: 'e10' });
ok(!tr10.tracks || !tr10.tracks.r1 || tr10.tracks.r1.length === 0, 'e10 tidak lagi punya jejak pelari');
// pindah balik + pelari tanpa data ke event terjadwal
await storage.put('runners', [...(await storage.get('runners')), { id: 'r2', name: 'B', color: '#000000', eventId: 'e10', url: 'y' }]);
r = await call({ op: 'moveRunner', id: 'r2', toEventId: 'e42' }); ok(r.ok && r.moved === 0, 'pelari tanpa data boleh ke event terjadwal');
r = await call({ op: 'moveRunner', id: 'r1', toEventId: 'e10' }); ok(r.ok && r.moved === 700, 'pindah balik ke 10K, data tetap utuh');
process.exit(fails ? 1 : 0);
