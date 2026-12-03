// Tes checkpoint + batas waktu + pindah massal: node cloudflare/tests/checkpoint.test.mjs  (butuh worker.js hasil `node build.js`)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lt-cp-'));
fs.copyFileSync(path.join(here, '..', 'worker.js'), path.join(tmp, 'worker.mjs'));
const { Store } = await import(pathToFileURL(path.join(tmp, 'worker.mjs')).href);
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('  GAGAL: ' + m); } else console.log('  ok: ' + m); };
const m = new Map();
const storage = { get: async (k) => (m.has(k) ? structuredClone(m.get(k)) : undefined), put: async (k, v) => { m.set(k, structuredClone(v)); }, delete: async (k) => m.delete(k),
  list: async ({ prefix }) => new Map([...m].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1))), setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null };
const store = new Store({ storage, blockConcurrencyWhile: async (f) => f() }, {});
const call = async (o) => (await store.fetch(new Request('https://store/', { method: 'POST', body: JSON.stringify(o) }))).json();
const t0 = Date.parse('2026-12-03T00:00:00Z');
const pts = []; for (let i = 0; i < 300; i++) pts.push([t0 + i * 10000, -7 + i * 0.0003, 110, 0, 0, 3.3, i * 33]);
await storage.put('evs', [{ id: 'a', name: '10K', status: 'running', startedAt: t0 }, { id: 'b', name: '21K', status: 'running', startedAt: t0 }]);
await storage.put('runners', [1, 2, 3].map((n) => ({ id: 'r' + n, name: 'P' + n, color: '#e6194b', eventId: 'a', url: 'u' + n })));
const live = { runners: {} };
for (const n of [1, 2, 3]) { await storage.put('trk:a:r' + n + ':00000', pts); live.runners['r' + n] = { status: 'live', message: '', tail: [], cum: 9900, count: 300, begin: '', noBegin: false, zero: 0, nextAt: 0, fetchedAt: 1, lastT: pts[299][0], last: pts[299], cn: 0, cl: 300 }; }
await storage.put('live:a', live);
// checkpoint: CP1 di titik ke-100 (dilewati), CP2 jauh di depan (tidak dilewati), batas keduanya sudah lewat
const cp1 = { id: 'c1', name: 'CP1', lat: -7 + 100 * 0.0003, lon: 110, cutoff: t0 + 1000 };
const cp2 = { id: 'c2', name: 'CP2', lat: -7 + 900 * 0.0003, lon: 110, cutoff: t0 + 2000 };
let r = await call({ op: 'setCheckpoints', eventId: 'a', items: [cp1, cp2, { name: 'rusak', lat: 'x', lon: 1 }] });
ok(r.ok && r.n === 2, 'setCheckpoints menyimpan 2 titik valid, 1 rusak dibuang');
let l = await storage.get('live:a');
const t1 = l.runners.r1.cp && l.runners.r1.cp.c1;
ok(t1 >= pts[95][0] && t1 <= pts[100][0], 'waktu lewat CP1 dihitung ulang dari jejak tersimpan (' + new Date(t1).toISOString() + ')');
ok(!(l.runners.r1.cp || {}).c2, 'CP2 belum dilewati');
await store.checkCutoff({ id: 'a', name: '10K' }, [cp1, cp2], [{ id: 'r1', name: 'P1' }, { id: 'r2', name: 'P2' }], await store.getLive('a'));
const ql = (await storage.get('qlog')) || [];
const cuts = ql.filter((q) => q.k === 'cutoff');
ok(cuts.length === 2 && cuts.every((q) => /CP2/.test(q.m)), 'lewat batas CP2 dicatat untuk 2 pelari (CP1 sudah dilewati)');
await store.checkCutoff({ id: 'a', name: '10K' }, [cp1, cp2], [{ id: 'r1', name: 'P1' }, { id: 'r2', name: 'P2' }], await store.getLive('a'));
ok(((await storage.get('qlog')) || []).filter((q) => q.k === 'cutoff').length === 2, 'tidak ada peringatan ganda');
// tracks/live membawa checkpoint
const tr = await call({ op: 'tracks', event: 'a' });
ok(tr.cps && tr.cps.length === 2, '/tracks membawa daftar checkpoint');
const lv = await call({ op: 'live' });
ok(lv.runners.r1.cp.c1 === t1, '/live membawa waktu lewat checkpoint');
// pindah massal ke event b yang punya checkpoint sendiri: waktu lewat dihitung dari jejak lama
await call({ op: 'setCheckpoints', eventId: 'b', items: [{ id: 'd1', name: 'Km3', lat: -7 + 50 * 0.0003, lon: 110, cutoff: 0 }] });
r = await call({ op: 'moveRunner', ids: ['r2', 'r3'], toEventId: 'b' });
ok(r.ok && r.count === 2 && r.moved === 600, 'pindah massal 2 pelari, 600 titik ikut (' + JSON.stringify(r) + ')');
l = await storage.get('live:b');
ok(l.runners.r2.cp.d1 >= pts[45][0] && l.runners.r2.cp.d1 <= pts[50][0], 'waktu lewat checkpoint event baru dihitung dari jejak lama');
const rs = await storage.get('runners');
ok(rs.find((q) => q.id === 'r2').moves[0].to === '21K', 'riwayat pindah tercatat');
r = await call({ op: 'moveRunner', ids: ['r2'], toEventId: 'b' });
ok(r.error, 'pindah ke event yang sama ditolak');
process.exit(fails ? 1 : 0);
