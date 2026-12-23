# ARCHITECTURE.md — Peta Teknis Live Track

Alur data, struktur folder, skema data Durable Object, dan integrasi API.

## 1. Alur Data Singkat

```
Email live track ──► Gmail (label "LiveTrack") ──► Apps Script (Code.gs, tiap 1 menit)
                                                       │ /api/sync, /api/ingest (INGEST_SECRET)
                                                       ▼
Garmin / COROS ◄── kolektor (alarm Durable Object) ◄── Worker + Durable Object `Store`
                                                       │ /api/live, /api/tracks, /api/config
                                                       ▼
                                                   Browser (peta)
```

Detail:
1. Pelari mengirim link live track Garmin/COROS ke email panitia.
2. Gmail filter menambahkan label `LiveTrack`.
3. Apps Script (`Code.gs`) berjalan tiap 1 menit, membaca email belum dibaca dengan label `LiveTrack`, mengekstrak link + nama, lalu POST ke `/api/sync` (dilindungi `INGEST_SECRET`).
4. Worker menyimpan item ke antrean `pending` di Durable Object. Admin men Terima/Tolak via `/admin`.
5. Durable Object `Store` memakai alarm untuk polling data GPS dari Garmin/COROS tiap interval (default 30 detik). Hanya server yang polling; browser penonton hanya baca dari `/api/live` dan `/api/tracks`.
6. Data dipublikasikan via `/api/live` (status terkini) dan `/api/tracks` (jejak lengkap).

## 2. Struktur Direktori (Directory Tree)

```
livetracking/
├── README.md
├── SPEC.md
├── AGENTS.md
├── ARCHITECTURE.md
├── DESIGN.md / UI_GUIDELINES.md
├── PLAN.md / TASKS.md
├── API_SPEC.md
├── CHANGELOG.md / DECISIONS.md
├── PANDUAN-EMAIL-LIVETRACK.md
├── index.html                      # Versi lama (root, tidak dipakai)
├── wrangler.jsonc                  # Root: durable_objects STORE, migration v1, keep_vars
├── Code.gs                         # Google Apps Script
├── cloudflare/
│   ├── wrangler.jsonc              # Duplikasi (tidak dipakai build)
│   ├── worker.src.js               # Worker + class Store (penyimpanan, kolektor, admin API)
│   ├── parse.js                    # LTParse (pembaca titik GPS Garmin & COROS)
│   ├── index.html                  # UI browser (publik + admin + TV + PWA)
│   ├── build.js                    # Gabungkan worker.src.js + parse.js + index.html → worker.js
│   ├── worker.js                   # Hasil build (dijalankan Cloudflare)
│   ├── PANDUAN-CLOUDFLARE.md
│   ├── pwa/                        # Ikon PWA
│   └── tests/                      # Tes Node (fetch & penyimpanan tiruan)
│       ├── auth.test.mjs
│       ├── checkpoint.test.mjs
│       ├── collector.test.mjs
│       ├── groups.test.mjs
│       ├── move.test.mjs
│       ├── restart.test.mjs
│       └── splits.test.mjs
└── (berkas lama — server.js, lib.js, store.js, src/, render.yaml — aman dihapus)
```

## 3. Komponen Utama

### 3.1 Durable Object `Store` (`cloudflare/worker.src.js`)
Penyimpanan dan logika inti di sisi server:
- `getLive(eid)` / `putLive(eid)` / `saveLive(eid)` / `dropLive(eid)` — status live per event (memori isolat + SQLite).
- `flush(eid, id, x)` — tulis jejak titik ke chunk `trk:<event>:<runner>:<n>` (CHUNK_MAX 500).
- `pollOne(eid, run, x, ctx)` — ambil satu titik baru dari sumber (Garmin/COROS).
- `pollCoros(...)` — polling khusus COROS (share → query → file .gz → parse).
- `collectAll(running)` — satu putaran polling semua event berjalan (batas 40 pelari/putaran, 6 parallel).
- `autoApprove()` — terima-otomatis antrean email ke satu event target.
- `checkOff(ev, pairs)` — deteksi keluar jalur (>2 km dari rute GPX).
- `checkCutoff(...)` — deteksi lewat batas waktu checkpoint.
- `verifyNew(ev, runners, live)` — verifikasi pelari baru berada di dalam rute GPX (ACCEPT_M 1500 m).
- `moveOne(...)` — pindahkan pelari + seluruh data lari ke event lain.
- `finish(ev)` — arsipkan event saat selesai.
- `summarize(ev, rid)` — ringkasan jam + pertama/terakhir.
- `exportData(b)` — ekspor GPX/CSV/JSON.
- `vapidKeys()` / `notify(...)` — Web Push admin.
- `qlog(...)` — log antrean (maks 150).
- `rearm()` — jadwalkan alarm Durable Object berikutnya.
- `fetchOp(req)` — router operasi admin (`get`, `live`, `tracks`, `export`, `startEvent`, `startGroup`, `updateEvent`, `endEvent`, `deleteEvent`, `setSettings`, `approvePending`, `rejectPending`, `addRunner`, `importRunners`, `updateRunner`, `moveRunner`, `removeRunner`, `setCheckpoints`, `addRoute`, `removeRoute`, `setPrimary`, `pushKey`, `pushSubscribe`, `pushUnsubscribe`, `pushTest`, `loginCheck`, `loginFail`, `loginOk`, `route`, `ingest`, `sync`, `ackAlerts`).

### 3.2 Worker Router (`cloudflare/worker.src.js`, bawah)
- `GET /api/script` — status saklar script email (INGEST_SECRET).
- `POST /api/ingest`, `/api/sync`, `/api/ack`, `/` — email ingestion (INGEST_SECRET).
- `GET /` — halaman HTML (publik/admin/TV).
- `GET /healthz` — health check.
- `GET /manifest.webmanifest`, `/sw.js`, `/icons/*` — PWA.
- `POST /api/login` — login admin (batas 5 gagal/15 menit per IP).
- `GET /api/config` — config publik/admin.
- `GET /api/route` — detail rute.
- `POST /api/admin` — operasi admin (perlu token sesi).
- `GET /api/live` — status live (dipakai penonton, cache 5 detik).
- `GET /api/tracks` — jejak (dipakai penonton, cache 20 detik / 10 menit jika selesai).
- `GET /api/export` — ekspor (admin).
- `GET /api/debug` — debug upstream (admin untuk COROS).

### 3.3 LTParse (`cloudflare/parse.js`)
Pembaca titik GPS yang dipakai baik di Durable Object (server) maupun browser:
- `normPoint(o)` — normalisasi titik (lat, lon, waktu, speed, hr, alt, dist).
- `extractPoints(json)` — cari array titik dalam JSON bersarang.
- `extractFromText(text)` — parsing multi-format dari respons Garmin/COROS.
- `corosRecords(text)` — parsing format titik COROS terpisah `;`.
- `jsonFromHtml(text)` — ekstraksi JSON dari HTML COROS.

### 3.4 Frontend (`cloudflare/index.html`)
- Peta Leaflet dengan tema graphite, posisi + jejak pelari.
- Papan peringkat, detail per pelari, grafik pace per km.
- Admin panel (`/admin`), TV mode (`/?tv=1`), PWA, service worker.
- Semua UI bahasa Indonesia, zona waktu WIB.

### 3.5 Google Apps Script (`Code.gs`)
- `processLiveTrackEmails()` — baca Gmail label `LiveTrack`, POST ke `/api/sync`, tandai email dibaca setelah keputusan admin.
- `sendAlerts(...)` — kirim email peringatan keluar jalur.

## 4. Skema Data Durable Object (SQLite via KV-like API)

| Kunci | Tipe | Isi |
|-------|------|-----|
| `evs` | Array | Event aktif (scheduled/running): {id, name, status, startAt, endAt, startedAt, endedAt, cat, tag, kw, cot, grp, wb, wa} |
| `ev:<id>` | Object | Event selesai (arsip): runners, cps, status, waktu |
| `events` | Array | Daftar event arsip untuk dropdown |
| `runners` | Array | Daftar pelari: {id, name, url, color, eventId, moves} |
| `live:<eventId>` | Object | Status live: {runners: {<id>: {status, last, lastT, tail, cum, pd, mov, laps, cp, cut, ...}}} |
| `trk:<event>:<runner>:<n>` | Array | Jejak titik per chunk: [[t, lat, lon, alt, hr, speed, dist], ...] |
| `routes:<event>` | Array | Metadata rute GPX: [{id, name, km, color, n}] |
| `route:<id>` | Object | Detail rute: {segs: [[[lat,lon,ele?],...]], wpts: [...]} |
| `primary:<event>` | String | ID rute primary |
| `cps:<event>` | Array | Checkpoint: [{id, name, lat, lon, cutoff, type, timing}] |
| `pending` | Array | Antrean email: {id, name, url, platform, tags, messageId, subject, receivedAt, ...} |
| `handled` | Array | Message ID sudah diproses (maks 500) |
| `rejected` | Array | Link ditolak admin (maks 300) |
| `qlog` | Array | Log antrean (maks 150, terbaru depan) |
| `settings` | Object | {interval, useGpx, corosFast, emailOverride, autoEventId, emailScriptSeen, cfgVer} |
| `pushsubs` | Array | Langganan push admin: {endpoint, p256dh, auth, exp, at} (maks 20, expired 24 jam) |
| `vapid` | Object | {pub, jwk} kunci VAPID |
| `alerts` | Array | Peringatan keluar jalur (maks 100) |
| `lg:<ip>` | Object | Batas login per IP: {n, t, until} |
| `elv:<event>:<runner>` | Object | Cache elevasi perkiraan |

## 5. Konstanta Penting

| Konstanta | Nilai | Keterangan |
|-----------|-------|------------|
| `FLUSH_AT` | 40 | Titik baru ditampung sebelum ditulis ke penyimpanan |
| `CHUNK_MAX` | 500 | Titik per chunk jejak |
| `SAVE_IDLE_MS` | 30000 | Tulis ulang live tiap ini meski tidak ada perubahan |
| `COROS_QUERY_MS` | 30000 | Interval query COROS web |
| `COROS_FAST` | 5 | Detik interval cepat COROS |
| `PER_TICK` | 40 | Maks pelari per putaran polling |
| `POOL` | 6 | Unduhan paralel |
| `MAX_SEND` | 700 | Titik per pelari dikirim ke penonton (diringkas) |
| `MAX_ACTIVE_EVENTS` | 10 | Event aktif bersamaan |
| `QLOG_MAX` | 150 | Log antrean |
| `MAX_CP` | 60 | Checkpoint per event |
| `CP_R` | 120 m | Radius melewati checkpoint |
| `ACCEPT_M` | 1500 m | Batas pelari baru di dalam rute |
| `OFF_ALERT_M` | 2000 m | Peringatan keluar jalur |
| `OFF_CLEAR_M` | 1500 m | Kembali ke jalur (hysteresis) |
| `OFF_CONFIRM` | 2 | Pengecekan berturut-turut sebelum alarm |
| `MOVE_R` | 50 | Meter; perpindahan minimum agar pelari dianggap bergerak |
| `EMAIL_LEAD_MIN` | 30 | Menit sebelum start untuk nyalakan script email |
| `MAX_SUBREQ` | 48 | Batas subrequest per permintaan Worker |
| Pending maks | 200 | Antrean email |
| Pelari per event maks | 100 | |
| Link ditolak diingat maks | 300 | |

## 6. Integrasi API Eksternal

| Layanan | Endpoint | Digunakan untuk |
|---------|----------|-----------------|
| Garmin LiveTrack | `https://livetrack.garmin.com` | Ambil CSRF token, track-points via `/api/sessions/<sid>/track-points/common?token=<token>&begin=...` |
| COROS | `https://s.coros.com/<kode>` → `https://faq.coros.com/share/safety?id=&key=` → `https://fastflow.coros.com/sos/location/query` | Ambil data lokasi, file `.gz` dari S3 |
| Open-Meteo | `https://api.open-meteo.com/v1/elevation` | Perkiraan elevasi jika data ketinggian kosong |
| OpenStreetMap | `https://tile.openstreetmap.org/{z}/{x}/{y}.png` | Tile peta publik |
| Leaflet | CDN cdnjs | Peta di browser |
| Google Fonts | CDN | Font Special Elite + Press Start 2P |
| Web Push | Endpoint browser | Notifikasi admin (VAPID) |

## 7. Batasan Paket Gratis Cloudflare

- 100.000 permintaan per hari (reset 07.00 WIB).
- 10 ms CPU per permintaan.
- 50 subrequest per permintaan.
- Tiap penonton yang membuka halaman memakai sebagian kuota; pengambilan data Garmin/COROS dilakukan sekali oleh server.
- Batas tulis harian Durable Object paket gratis belum terkonfirmasi; penulisan sengaja dihemat (flush setiap 40 titik atau idle 30 detik).
