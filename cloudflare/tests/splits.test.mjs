// Tes pace per km di /api/tracks (op 'tracks'): node cloudflare/tests/splits.test.mjs  (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-splits-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
const m = new Map();
const storage = { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
  list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null };
const store = new Store({ storage, blockConcurrencyWhile: async (f) => f() }, {});
const t0 = Date.parse('2026-11-25T08:00:00Z'), step = 0.0002994; // ±33,3 m per 10 dtk = pace 5:00/km
const pts = []; for (let i = 0; i <= 160; i++) pts.push([t0 + i * 10000, -7 + i * step, 110, 0, 0, 3.33, 0]);
// km ke-3 diperlambat: 60 titik antara km 2 dan 3 berjarak setengah (pace 10:00)
await storage.put('evs', [{ id: 'e1', name: 'Uji', status: 'running', startedAt: t0 }]);
await storage.put('trk:e1:r1:00000', pts);
await storage.put('runners', [{ id: 'r1', name: 'A', color: '#e6194b', eventId: 'e1', url: 'x', src: 'garmin' }]);
const res = await (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify({ op: 'tracks', event: 'e1' }) }))).json();
const sp = res.splits && res.splits.r1;
console.log('  splits', JSON.stringify(sp));
ok(sp && sp.l.length === 5, '5 km penuh dari 5,3 km');
ok(sp && sp.l.every((v) => Math.abs(v - 300) <= 3), 'tiap km ≈ 300 dtk (5:00/km)');
ok(sp && sp.e === 5, 'e = nomor km terakhir (5)');
ok(res.tracks.r1[0].length === 3, 'format tracks tidak berubah ([t,lat,lon])');
process.exit(fails ? 1 : 0);
