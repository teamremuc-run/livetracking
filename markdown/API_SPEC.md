# API_SPEC.md — Kontrak Endpoint Live Track

Kontrak request/response payload, HTTP status, dan format error untuk semua endpoint Worker. Frontend dan backend tidak terpisah (sama-sama dalam `worker.js`), tetapi dokumen ini menjadi referensi integrasi eksternal (mis. Apps Script, klien kustom).

Base URL: `https://livetracking.teamremuc.workers.dev` (disesuaikan dengan domain Workers)

## 1. Autentikasi

| Jenis | Header | Sumber |
|-------|--------|--------|
| Admin session | `Authorization: Bearer <iat>.<exp>.<hmac-sha256-hex>` | Diterima dari `POST /api/login` |
| Email ingestion | `Authorization: Bearer <INGEST_SECRET>` | Secret Cloudflare, dikonfigurasi di Apps Script |

Token admin berlaku 24 jam. Ditandatangani HMAC-SHA256 dengan `AUTH_SECRET` (atau password pola lama selama transisi).

## 2. Endpoint Publik (Tanpa Auth)

### 2.1 GET /

**Deskripsi:** Halaman utama (publik / admin / TV).  
**Response:** `text/html`, `INDEX_HTML` (single-page app).  
**Cache:** `no-cache`.

### 2.2 GET /healthz

**Deskripsi:** Health check.  
**Response:** `200 text/plain "ok"`.

### 2.3 GET /manifest.webmanifest

**Deskripsi:** PWA manifest.  
**Response:** `200 application/manifest+json`, cache `public, max-age=86400`.

### 2.4 GET /sw.js

**Deskripsi:** Service worker (cache cangkang PWA saja).  
**Response:** `200 application/javascript`, `no-cache`, `Service-Worker-Allowed: /`.

### 2.5 GET /icons/:name

**Deskripsi:** Ikon PWA (base64 inline).  
**Response:** `200 image/png`, cache `public, max-age=604800`.

### 2.6 GET /api/live

**Deskripsi:** Status terkini semua pelari yang sedang berjalan. Digunakan penonton setiap interval polling.  
**Query:** none.  
**Response:** `200 application/json`

```json
{
  "events": [{ "id": "x1", "name": "Ultra 100K", "status": "running", "startedAt": 173..., "startAt": null, "endAt": null, "endedAt": null, "grp": null, "cat": null, "cot": null }],
  "interval": 30,
  "runners": {
    "r1": { "status": "live", "message": "", "src": "garmin", "note": "", "fetchedAt": 173..., "count": 1250, "km": 42.5, "last": { "t": 173..., "lat": -7.123456, "lon": 112.654321, "alt": 120, "hr": 150, "speed": 3.2, "dist": 42500 }, "pace": { "lapN": 42, "laps": [360, 355, ...], "avg": 358, "lapLast": 355, "lapNow": 362, "cur": 359 }, "cp": {} },
    "r2": { "status": "waiting", "message": "Belum ada titik GPS", ... }
  },
  "updatedAt": 173...,
  "cfgVer": 173...
}
```

**Cache:** 5 detik (memo isolat).

### 2.7 POST /api/tracks

**Deskripsi:** Jejak lengkap semua pelari untuk satu event. Digunakan penonton.  
**Body:** `{ "items": [{ "url": "...", "since": <ms> }] }` atau query `?event=<id>`.  
**Response:** `200 application/json`

```json
{
  "event": { "id": "x1", "name": "...", "status": "running", ... },
  "tracks": { "r1": [[1730000000, -7.123, 112.654], ...], "r2": [...] },
  "splits": { "r1": { "l": [360, 355, ...], "e": 42, "g": 850 } },
  "routes": [{ "id": "rt1", "name": "Rute Utama", "km": 42.195, "color": "#7c3aed", "n": 1200 }],
  "primary": "rt1",
  "cps": [{ "id": "cp1", "name": "CP 10K", "lat": -7.1, "lon": 112.6, "cutoff": 173..., "type": "cp", "timing": true }]
}
```

**Cache:** 20 detik (berjalan), 10 menit (selesai).

### 2.8 GET /api/route?id=<routeId>

**Deskripsi:** Detail rute GPX (segs + wpts).  
**Auth:** Admin jika `useGpx=false`,否则 publik.  
**Response:** `200 application/json` atau `404`.

### 2.9 GET /api/debug?url=<liveTrackUrl>

**Deskripsi:** Debug respons upstream (token/cookie disamarkan untuk Garmin; key/id disamarkan untuk COROS).  
**Auth:** Publik untuk Garmin, admin untuk COROS.  
**Response:** `200 application/json` (array detail langkah).

### 2.10 GET /api/config

**Deskripsi:** Config + daftar pelari + pending.  
**Auth:** Admin opsional (tanpa token = tampilan publik, pending disembunyikan).  
**Response:** `200 application/json`

```json
{
  "admin": true|false,
  "runners": [{ "id": "r1", "name": "Budi", "color": "#e6194b", "eventId": "x1", "moves": [] }],
  "pending": [...],           // hanya admin
  "qlog": [...],              // hanya admin
  "useGpx": true,
  "evRoutes": { "x1": { "routes": [...], "primary": "rt1" } },
  "autoEventId": "",
  "emailScript": true,
  "emailManual": false,
  "emailScriptSeen": 173...,
  "secWarn": [],              // ["ADMIN_PASSWORD", "AUTH_SECRET"] jika belum diisi
  "cfgVer": 173...,
  "interval": 30,
  "corosFast": false,
  "active": [{ "id": "x1", "name": "...", "status": "running", ... }],
  "events": [{ "id": "a1", "name": "...", "startedAt": ..., "endedAt": ..., "n": 45 }]
}
```

## 3. Endpoint Admin (Perlu Login Admin via `POST /api/admin`)

Semua operasi admin dilewatkan ke `POST /api/admin` dengan body JSON `{ "op": "...", ... }`. Header: `Authorization: Bearer <token>`.

### 3.1 POST /api/login

**Body:** `{ "user": "admin", "pass": "<password>" }`  
**Response:** `200 { "token": "<iat>.<exp>.<hmac>", "exp": 173... }`  
**Error:** `401` user/pass salah; `429` IP diblokir (5 gagal dalam 15 menit → blokir 15 menit); `503` AUTH_SECRET belum diisi saat mode ketat.

### 3.2 Operasi Admin (daftar lengkap)

| Op | Deskripsi | Body konto | Response sukses |
|----|-----------|------------|-----------------|
| `get` | Ambil semua config | `{}` | `{ qlog, runners, pending, evRoutes, settings, active, events }` |
| `live` | Status live | `{}` | `{ events, interval, runners, updatedAt, cfgVer }` |
| `tracks` | Jejak | `{ event? }` | `{ event, tracks, splits, routes, primary, cps }` |
| `export` | Ekspor GPX/CSV/JSON | `{ event, runner, fmt }` | File attachment (GPX/CSV/JSON) |
| `startEvent` | Buat event tunggal | `{ name, startAt?, endAt? }` | `{ ok: true, id, scheduled? }` |
| `startGroup` | Buat grup kategori | `{ name, cats: [{cat, startAt, cotH, tag, kw?}], winBefore?, winAfter? }` | `{ ok: true, group, ids, scheduled }` |
| `updateEvent` | Ubah event | `{ id, name?, startAt?, endAt? }` | `{ ok: true, id, started? }` |
| `endEvent` | Akhiri / batalkan event | `{ id }` atau `{ eventId }` | `{ ok: true }` atau `{ cancelled: true }` |
| `deleteEvent` | Hapus event (belum berjalan) | `{ id }` | `{ ok: true }` |
| `setSettings` | Ubah pengaturan | `{ interval?, useGpx?, corosFast?, emailScript?, autoEventId? }` | `{ ok: true }` |
| `approvePending` | Terima antrean email | `{ id, name?, color?, eventId?, newEventName?, replaceId? }` | `{ ok: true, eventId }` |
| `rejectPending` | Tolak antrean email | `{ id }` | `{ ok: true }` |
| `addRunner` | Tambah pelari manual | `{ eventId, name, url, color? }` | `{ ok: true }` |
| `importRunners` | Impor banyak pelari | `{ eventId, items: [{name, url, color}] }` | `{ ok: true, added, dup, bad }` |
| `updateRunner` | Ubah pelari | `{ id, name?, color?, url? }` | `{ ok: true }` |
| `moveRunner` | Pindahkan pelari | `{ toEventId, id }` atau `{ toEventId, ids: [...] }` | `{ ok: true, count, moved, to, failed }` |
| `removeRunner` | Hapus pelari | `{ id }` | `{ ok: true }` |
| `setCheckpoints` | Set checkpoint event | `{ eventId, items: [{id?, name, lat, lon, cutoff?, type?, timing?}] }` | `{ ok: true, n }` |
| `addRoute` | Tambah rute GPX | `{ eventId, route: {name, segs: [[[lat,lon,ele?]]], wpts, km?, color?} }` | `{ ok: true, id }` |
| `removeRoute` | Hapus rute | `{ eventId, id }` | `{ ok: true }` |
| `setPrimary` | Set rute primary | `{ eventId, id }` | `{ ok: true }` |
| `pushKey` | Ambil kunci VAPID publik | `{}` | `{ key: "<base64url>" }` |
| `pushSubscribe` | Daftarkan push | `{ sub: {endpoint, keys:{p256dh,auth}}, _origin? }` | `{ ok: true, n }` |
| `pushUnsubscribe` | Hapus push | `{ endpoint }` | `{ ok: true }` |
| `pushTest` | Kirim notifikasi tes | `{}` | `{ ok: true }` |
| `loginCheck` | Cek batas login IP | `{ ip }` | `{ blocked, wait, n }` |
| `loginFail` | Catat gagal login | `{ ip }` | `{ ok: true }` |
| `loginOk` | Reset gagal login | `{ ip }` | `{ ok: true }` |
| `ingest` | Terima satu link (Apps Script) | `{ liveTrackUrl, runnerName, fromName, senderEmail, to, subject, receivedAt, messageId }` | `{ ok: true, status: 'accepted'\|'queued', id, name }` |
| `sync` | Sinkron antrean email (Apps Script) | `{ items: [...] }` | `{ ok: true, queued, dup, invalid, pruned, auto, markRead, alerts }` |
| `ackAlerts` | Ack peringatan keluar jalur | `{ ids: [...] }` | `{ ok: true }` |

**Error response:** `400 { "error": "<pesan>" }` atau `401 { "error": "Perlu login admin" }`.

## 4. Endpoint Email Ingestion (INGEST_SECRET)

### 4.1 POST /api/ingest

**Header:** `Authorization: Bearer <INGEST_SECRET>`  
**Body:**
```json
{
  "liveTrackUrl": "https://livetrack.garmin.com/session/xxx/token/yyy",
  "runnerName": "Budi",
  "fromName": "Garmin",
  "senderEmail": "noreply@garmin.com",
  "to": "live+30k@domain.com",
  "subject": "Budi invited you to watch their LiveTrack activity",
  "receivedAt": "2026-12-08T03:00:00Z",
  "messageId": "<msg-id>"
}
```
**Response:** `201 { ok: true, status: 'accepted'|'queued', id, name }` atau `200 { ok: true, status: 'duplicate', message: '...' }`.

### 4.2 POST /api/sync

**Header:** `Authorization: Bearer <INGEST_SECRET>`  
**Body:** `{ "items": [...] }` (semua email belum dibaca dari Gmail)  
**Response:** `200 { ok: true, queued, dup, invalid, pruned, auto, markRead: [...], alerts: [...] }`

### 4.3 POST /api/ack

**Header:** `Authorization: Bearer <INGEST_SECRET>`  
**Body:** `{ "ids": ["<alertId>", ...] }`  
**Response:** `200 { ok: true }`

### 4.4 GET /api/script

**Header:** `Authorization: Bearer <INGEST_SECRET>`  
**Response:** `200 { "enabled": true|false }` — saklar script email dari panel admin.

## 5. Format Error Umum

```json
{ "error": "<pesan kesalahan>" }
```

| Status | Keterangan |
|--------|------------|
| 400 | Permintaan tidak valid / operasi gagal |
| 401 | Tidak terautentikasi (admin) atau unauthorized (INGEST_SECRET) |
| 404 | Sumber tidak ditemukan |
| 429 | Terlalu banyak percobaan login per IP |
| 503 | Secret belum diisi (INGEST_SECRET / AUTH_SECRET) |
| 500 | Kesalahan internal server |

## 6. Batasan Penting

- Maksimal 10 event aktif bersamaan.
- Maksimal 100 pelari per event.
- Maksimal 200 antrean email.
- Maksimal 300 link ditolak diingat.
- Maksimal 60 checkpoint per event.
- Maksimal 10 rute GPX per event, 50 segmen, 5000 titik per segmen, 6000 titik total.
- Maksimal 20 langganan push admin (expired 24 jam).
- Maksimal 150 baris log antrean (qlog).
- Maksimal 100 peringatan keluar jalur.
- Maksimal 500 message ID handled.
- Link yang diizinkan hanya host `garmin.com` dan `coros.com`.
- Garmin: format URL harus `/session/<id>/token/<token>`.
- COROS: `s.coros.com/<kode>`, `live.coros.com/<kode>`, `t.coros.com/<kode>`, atau `faq.coros.com/share/safety?id=&key=`.
