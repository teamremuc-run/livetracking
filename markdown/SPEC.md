# SPEC / PRD — Live Track

**Nama project:** Live Track (LiveTrack)  
**Versi:** 1.0  
**Tanggal:** 2026-12-08  
**Teknologi:** Cloudflare Workers + Durable Objects (SQLite storage), Google Apps Script, Vanilla JS (Leaflet), PWA  
**Bahasa UI:** Indonesia  
**Pemilik:** TEAM REMUC

---

## 1. Latar Belakang & Tujuan

Live Track adalah sistem pelacakan posisi pelari lari/ultra secara real-time selama acara. Sistem mengambil data GPS dari link live track **Garmin** (`livetrack.garmin.com`) dan **COROS** (`s.coros.com`) di sisi server, lalu menampilkannya pada peta publik bagi penonton. Data pelari (link + token) **tidak pernah bocor ke penonton** — browser penonton hanya membaca dari server.

Tujuan utama:
- Memantau banyak pelari sekaligus pada satu peta dengan jejak, kecepatan, detak jantung, ketinggian.
- Papan peringkat menurut jarak total dan ETA finish.
- Admin mengelola pelari, event, kategori, checkpoint, rute GPX, dan cut-off waktu.
- Pendaftaran pelari via email live track (Gmail → Apps Script → antrean admin).

---

## 2. Lingkup & Out of Scope

### In scope

| Area | Cakupan |
|------|---------|
| Pengumpulan data server-side | Polling Garmin & COROS via Durable Object alarm, tiap interval (default 30 detik), hemat subrequest & penulisan |
| Tampilan publik | Peta OpenStreetMap, posisi + jejak pelari, papan peringkat, detail per pelari, grafik pace per km, ETA, cut-off |
| Admin panel (`/admin`) | CRUD pelari, import/export, buat event & kategori, checkpoint & cut-off, antrean email, push notifikasi admin |
| Email integration | Gmail label `LiveTrack` → Apps Script (tiap 1 menit) → `/api/ingest` / `/api/sync` → antrean Durable Object |
| PWA | Installable ke layar utama, service worker cache cangkang, shortcut login admin |
| TV / monitor mode | `/?tv=1` untuk layar besar start/finish |
| Export | GPX / CSV / JSON jejak per pelari atau seluruh event |

### Out of scope
- API publik resmi Garmin/COROS (tidak ada; menggunakan endpoint tidak resmi yang berisiko berubah).
- Manajemen pembayaran / pendaftaran peserta acara (hanya pelacakan posisi).
- Autentikasi multi-role (hanya satu user `admin`).

---

## 3. Persona Pengguna

| Persona | Kebutuhan | Akses |
|---------|-----------|-------|
| Penonton / keluarga | Melihat posisi pelari, jejak, pace, detak jantung, ketinggian, ETA, papan peringkat | Tanpa login, halaman publik |
| Pelari | Mengirim link live track pribadi ke panitia via email | Tidak berinteraksi langsung dengan sistem |
| Admin panitia | Menambah/mengelola pelari, event, kategori, checkpoint, rute GPX, cut-off, mengatur antrean email | Login `/admin` |
| Panitia TV | Layar besar start/finish dengan papan peringkat + info pelari terdepan | `/?tv=1`, tidak perlu login |

---

## 4. Fitur & Spesifikasi Fungsional

### 4.1 Pengumpulan Data (Server)
- Durable Object `Store` dengan alarm untuk polling otomatis.
- Interval polling konfigurabel: 10 / 15 / 30 / 60 detik.
- Mode COROS cepat (5 detik) hanya untuk pelari COROS; Garmin tetap interval umum.
- Maksimal 40 pelari per putaran, 6 unduhan paralel, batas 48 subrequest per permintaan.
- Garmin: butuh CSRF token dari halaman utama, parameter `begin` untuk unduhan inkremental, fallback unduhan penuh tiap 5 menit jika gagal.
- COROS: follow redirect ke `faq.coros.com/share/safety?id=&key=`, query `fastflow.coros.com/sos/location/query`, unduh file lokasi `.gz` dari S3, parsing multi-format (JSON, NDJSON, CSV, format titik terpisah `;`).
- Pelari yang memulai ulang dengan link baru + nama sama: otomatis melanjutkan jejak, jarak, pace, lap dari sesi lama.
- Deteksi aktivitas selesai (Garmin `eventTypes: END`, COROS `expired`).
- Akhiri event otomatis jika semua pelari status `ended`.

### 4.2 Tampilan Publik (Penonton)
- Peta OpenStreetMap (tile publik), tema graphite, posisi pelari dengan label nama + jejak berwarna.
- Detail per pelari: jarak, pace (avg / cur / lap), detak jantung, ketinggian, titik pertama & terakhir, waktu lewat checkpoint.
- Papan peringkat menurut jarak total, dengan indikasi naik/turun posisi.
- Grafik pace per km (bar chart) + elevasi.
- ETA finish, waktu lewat checkpoint, cut-off per checkpoint.
- Peringatan pelari diam / keluar jalur (>2 km dari rute GPX acuan).
- Auto follow: peta bergantian mengikuti pelari tiap 10 detik.
- Putar ulang lari (replay) dan arsip event lama (`/?event=<id>`).
- Halaman satu pelari untuk keluarga (`/?runner=<id>`).
- Mode layar besar (`/?tv=1`).
- Semua jam 24 jam WIB (UTC+7).
- PWA: installable, ikon TEAM REMUC, shortcut login admin.
- Lokasi saya (geolokasi browser) sebagai referensi.

### 4.3 Admin Panel (`/admin`)
- Login user `admin` dengan password:
  - Pola lama (transisi): `admin` + hh + dd + mm WIB, berlaku 24 jam, token ditandatangani HMAC.
  - Pola baru (saat `ADMIN_PASSWORD` diisi): password statis + `AUTH_SECRET` untuk tanda tangan token.
  - Batas 5 percobaan gagal per IP dalam 15 menit → blokir 15 menit.
- CRUD pelari: nama, link, warna, event, import/export JSON.
- Buat event: tunggal atau grup kategori (120K, 80K, 50K) dengan jam start, COT (cut-off time), tag email, rute GPX masing-masing.
- Event terjadwal mulai & berakhir otomatis via alarm Durable Object.
- Checkpoint & cut-off waktu; notifikasi push saat pelari lewat batas.
- Antrean permintaan masuk dari email dengan saran kategori; Terima / Tolak.
- Pindahkan pelari (satu atau banyak) ke event/kategori lain tanpa kehilangan data lari.
- Ekspor jejak (GPX/CSV/JSON) dan hasil (CSV).
- Notifikasi push di perangkat admin (VAPID, Web Push API).
- Log antrean, status script Google email, peringatan konfigurasi (`ADMIN_PASSWORD`, `AUTH_SECRET`).
- Debug link Garmin/COROS (`/api/debug`).
- Health check `/healthz`.

### 4.4 Email Integration (Apps Script)
- Gmail filter dengan label `LiveTrack`, Apps Script berjalan tiap 1 menit.
- Ekstrak link Garmin/COROS dari email (termasuk link dibungkus pelacak / encoded).
- Tebak nama pelari dari subjek / nama pengirim / email lokal.
- Kirim item ke `/api/sync` (INGEST_SECRET); Worker tandai email yang diputuskan admin sebagai sudah dibaca.
- Antrean hanya berisi email belum dibaca; maksimal 200 antrean, 100 pelari, 300 link ditolak diingat.
- Email peringatan keluar jalur (>2 km dari rute) dikirim Apps Script setelah ack dari Worker.

### 4.5 Klasifikasi Kategori Otomatis
Sinyal bertingkat:
1. Tag alamat email tujuan (`live+30k@...`)
2. Kata kunci kategori di nama akun atau subjek (mis. "Budi 30K")
3. Jendela jam start (default 30 menit sebelum / sesudah flag off)
Jika ambigu → menunggu admin dengan daftar kandidat.

### 4.6 Keamanan & Batasan
- Hanya host `garmin.com` dan `coros.com` yang diizinkan untuk polling upstream.
- Link + token pelari tidak dikirim ke browser penonton.
- `INGEST_SECRET` rahasia untuk Apps Script; tidak ditulis di repo.
- `ADMIN_PASSWORD` dan `AUTH_SECRET` sebagai Cloudflare Secret (bukan Variable).
- Cache publik hanya cangkang PWA; semua `/api/*` `no-store`.
- Paket gratis Cloudflare: 100.000 permintaan/hari, 10 ms CPU/permintaan, 50 subrequest/permintaan.

---

## 5. Arsitektur & Alur Data

```
Email live track ──► Gmail (label LiveTrack) ──► Apps Script (Code.gs, tiap 1 menit)
                                                       │ /api/sync, /api/ingest (INGEST_SECRET)
                                                       ▼
Garmin / COROS ◄── kolektor (alarm Durable Object) ◄── Worker + Durable Object `Store`
                                                       │ /api/live, /api/tracks, /api/config
                                                       ▼
                                                   Browser (peta)
```

### Komponen
| File | Tanggung Jawab |
|------|----------------|
| `cloudflare/worker.src.js` | Worker + class `Store` (penyimpanan, kolektor, event, antrean, admin API) |
| `cloudflare/parse.js` | Pembaca titik GPS (LTParse, dipakai Durable Object & browser) |
| `cloudflare/index.html` | Antarmuka dan logika browser (publik + admin) |
| `cloudflare/build.js` | Menggabungkan ketiga file di atas menjadi satu `worker.js` |
| `cloudflare/worker.js` | Hasil build, dijalankan Cloudflare |
| `Code.gs` | Google Apps Script sinkron email |
| `wrangler.jsonc` | Konfigurasi Durable Object `STORE`, migration `v1`, `keep_vars: true` |

### Data Model (Durable Object)
- `evs` — daftar event aktif (scheduled/running)
- `ev:<id>` — event yang sudah selesai (arsip)
- `events` — daftar event arsip untuk dropdown
- `runners` — daftar pelari (id, nama, url, warna, eventId, moves)
- `live:<eventId>` — status live pelari dalam event (memori + penyimpanan)
- `trk:<event>:<runner>:<n>` — jejak titik per chunk (CHUNK_MAX 500)
- `routes:<event>` / `route:<id>` / `primary:<event>` — rute GPX
- `cps:<event>` — checkpoint & cut-off
- `pending` — antrean permintaan email
- `handled` — message ID sudah diproses (maks 500)
- `rejected` — link ditolak admin (maks 300)
- `qlog` — log antrean (maks 150)
- `settings` — interval, useGpx, corosFast, email override, auto event, cfgVer
- `pushsubs` — langganan push admin (maks 20, expired 24 jam)
- `vapid` — kunci VAPID untuk push
- `alerts` — peringatan keluar jalur (maks 100)
- `lg:<ip>` — batas percobaan login per IP

---

## 6. API Endpoint

| Endpoint | Method | Auth | Deskripsi |
|----------|--------|------|-----------|
| `/` | GET | — | Halaman publik / admin / TV |
| `/healthz` | GET | — | Health check |
| `/api/config` | GET | Admin opsional | Config + daftar pelari + pending (admin only) |
| `/api/live` | GET | — | Status live semua pelari (dipakai penonton) |
| `/api/tracks` | GET/POST | — | Jejak pelari per event (dipakai penonton) |
| `/api/route` | GET | — | Detail rute GPX |
| `/api/export` | GET | Admin | Ekspor GPX/CSV/JSON |
| `/api/admin` | POST | Admin | Semua operasi admin (CRUD, event, checkpoint, approve, reject, settings) |
| `/api/login` | POST | — | Login admin, kembalikan token sesi 24 jam |
| `/api/ingest` | POST | INGEST_SECRET | Terima satu link dari Apps Script |
| `/api/sync` | POST | INGEST_SECRET | Sinkron antrean email dari Apps Script |
| `/api/ack` | POST | INGEST_SECRET | Ack peringatan keluar jalur |
| `/api/script` | GET | INGEST_SECRET | Cek status saklar script email |
| `/api/debug` | GET | Admin (COROS) / publik (Garmin) | Debug respons upstream |

---

## 7. Non-Fungsional

| Aset | Persyaratan |
|------|-------------|
| Ketersediaan | Cloudflare Workers (global edge) |
| Skalabilitas | Maks 10 event aktif bersamaan, 100 pelari per event, 200 antrean email |
| Performansi | Polling interval minimal 10 detik; data penonton difetch dari cache memori isolat |
| Keamanan | Rahasia disimpan di Cloudflare Secret, tidak di repo; token sesi HMAC 24 jam |
| Kompatibilitas | Browser modern, PWA installable, layar besar TV |
| Bahasa | Indonesia (UI), WIB (UTC+7) untuk semua jam |
| Monitoring | Observability Cloudflare aktif, qlog di Durable Object |

---

## 8. Rencana Peluncuran

1. Siapkan repo di GitHub, hubungkan ke Cloudflare Workers & Pages.
2. Isi 3 Secret: `ADMIN_PASSWORD`, `AUTH_SECRET`, `INGEST_SECRET`.
3. Pasang `Code.gs` di Google Apps Script, atur Script Properties `WORKER_URL` dan `INGEST_SECRET`, tambah trigger tiap 1 menit.
4. Buat filter Gmail label `LiveTrack`.
5. Sebelum acara: buat/jadwalkan event, uji satu sesi live lewat `/api/debug` (konsol browser yang sudah login admin).

---

## 9. Risiko & Batasan

- Garmin dan COROS tidak punya API publik; endpoint tidak resmi dapat berubah kapan saja.
- Paket gratis Cloudflare memiliki batas kuota harian; penonton yang banyak akan memakan kuota bersama.
- Link live track yang berisi token dapat dilihat siapa pun yang memegangnya; tidak boleh dibagikan.
- Link COROS kedaluwarsa 30 menit setelah aktivitas selesai.
- Format parameter `begin` Garmin dan pemblokiran IP Cloudflare belum terkonfirmasi dengan data asli; fallback unduhan penuh tiap 5 menit.
