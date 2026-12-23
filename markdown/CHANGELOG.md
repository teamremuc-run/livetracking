# CHANGELOG.md / DECISIONS.md — Catatan Keputusan & Riwayat Perubahan

Catatan keputusan arsitektur (Architectural Decision Records) dan riwayat perubahan, sehingga AI tidak mengubah ulang logika yang sudah disepakati.

## 1. Riwayat Perubahan (Changelog)

### Auto follow lewati pelari berhenti, status script email, rapikan repo — 2026-12-23

- Auto follow melewati pelari yang tidak bergerak lebih dari 50 m selama 10 menit, dan memantaunya lagi setelah bergerak.
- Panel antrean menampilkan alasan script email menyala/mati dan kapan script terakhir menghubungi server.
- Log `Code.gs` membedakan gagal cek saklar (HTTP 401/404/503) dari saklar mati.
- `.wrangler/` dan salinan ganda `cloudflare/cloudflare/` dihapus dari repo.

### Perbaikan saklar manual script email — 2026-12-23

- Mati/nyala manual hanya berlaku selama daftar dan status event tidak berubah; tidak lagi terbawa ke event berikutnya.
- `/api/script` kini memakai jendela "sebelum start" kategori (`wb`).

### Script email menyala 30 menit sebelum start — 2026-12-23

- `EMAIL_LEAD_MIN` 120 → 30. Jendela "sebelum start" kategori (`wb`) yang lebih lama dari 30 menit tetap berlaku.

### Pop-up Event lalu — 2026-12-10

- Pemilih "Event lalu" dipindah dari menu samping ke pop-up sendiri (tombol 🗂 Event lalu di atas ☰ Menu, terlihat oleh semua penonton selama ada arsip). Tombol ⚙ Admin bergeser naik di atasnya. Keduanya tersembunyi saat menu terbuka, mode TV, dan saat memilih checkpoint.

### v1.0 — 2026-12-08 (Rilis Awal)

- Cloudflare Workers + Durable Objects (`Store`) sebagai backend utama.
- Google Apps Script (`Code.gs`) sebagai jembatan email Gmail → Worker.
- Frontend vanilla JS + Leaflet (OpenStreetMap), tema graphite, bahasa Indonesia.
- PWA installable, service worker cache cangkang, shortcut login admin.
- TV mode (`/?tv=1`) untuk layar besar start/finish.
- Polling Garmin & COROS via Durable Object alarm, interval 10/15/30/60 detik.
- Admin panel: CRUD pelari, event, grup kategori, checkpoint, cut-off, rute GPX, antrean email, push notifikasi.
- Export GPX / CSV / JSON.
- Dokumentasi: SPEC.md, AGENTS.md, ARCHITECTURE.md, DESIGN.md, PLAN.md, API_SPEC.md, CHANGELOG.md/DECISIONS.md.

### Versi Lama (Node/Render — tidak dipakai lagi)

- `server.js`, `lib.js`, `store.js`, `index.html` (root), `render.yaml`, `src/` — versi Node/Render lama.
- Memakai endpoint Garmin yang sudah mati.
- Semuanya aman dihapus.

---

## 2. Keputusan Arsitektur (ADR)

### ADR-001: Cloudflare Workers + Durable Objects (bukan Node/Render)

**Keputusan:** Gunakan Cloudflare Workers dengan Durable Object SQLite storage untuk backend.  
**Alasan:** Gratis, global edge, alarm bawaan untuk polling otomatis, tidak perlu manage server.  
**Dampak:** Kode gabung menjadi satu file `worker.js` melalui `build.js`; 10 ms CPU/permintaan; 50 subrequest/permintaan; penulisan Durable Object dihemat.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-002: Google Apps Script untuk Ingest Email

**Keputusan:** Gmail label `LiveTrack` → Apps Script tiap 1 menit → `POST /api/sync` (dilindungi `INGEST_SECRET`).  
**Alasan:** Gratis, mudah dipakai panitia, tidak perlu SMTP sendiri.  
**Dampak:** Antrean `pending` di Durable Object, admin harus Terima/Tolak manual, email ditandai dibaca hanya setelah keputusan.  
**Status:** Disetujui, sudah diimplementasi (`Code.gs`).

### ADR-003: Tidak Ada API Resmi Garmin/COROS

**Keputusan:** Gunakan endpoint tidak resmi (livetrack.garmin.com, s.coros.com, fastflow.coros.com).  
**Alasan:** Tidak ada API publik untuk live track ini.  
**Risiko:** Endpoint dapat berubah kapan saja; format parameter `begin` Garmin belum terkonfirmasi; pemblokiran IP Cloudflare belum diketahui. Fallback: unduhan penuh tiap 5 menit.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-004: Link + Token Pelari Tidak Dikirim ke Browser Penonton

**Keputusan:** Server polling data, browser hanya baca dari `/api/live` dan `/api/tracks`.  
**Alasan:** Keamanan privasi pelari; token live track tidak bocor ke penonton.  
**Dampak:** Browser penonton tidak memiliki URL sumber pelari.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-005: Satu User Admin (`admin`) + Token Sesi HMAC

**Keputusan:** Autentikasi admin tunggal dengan token sesi 24 jam ditandatangani HMAC-SHA256.  
**Alasan:** Sederhana, cukup untuk panitia kecil.  
**Transisi:** Pola lama `admin` + hh + dd + mm WIB masih diterima selama `ADMIN_PASSWORD` belum diisi. Setelah diisi, `AUTH_SECRET` wajib.  
**Keamanan:** Batas 5 percobaan gagal per IP dalam 15 menit → blokir 15 menit.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-006: Semua Jam Tampil WIB (UTC+7)

**Keputusan:** Semua stempel waktu di UI dikonversi ke WIB, tanpa peduli zona waktu perangkat.  
**Alasan:** Acara di Indonesia, konsistensi bagi penonton dan panitia.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-007: PWA Tanpa Cache Data API

**Keputusan:** Service worker hanya cache cangkang (`/` dan ikon); semua `/api/*` dan domain eksternal `no-store` / network-first.  
**Alasan:** Data pelati harus selalu segar; tidak ingin data basi ditampilkan.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-008: Build Single-File (`build.js` menggabungkan 3 sumber)

**Keputusan:** `worker.src.js` + `parse.js` + `index.html` digabung menjadi `cloudflare/worker.js`.  
**Alasan:** Cloudflare Workers menjalankan satu file utama; lebih mudah deploy satu artefak.  
**Dampak:** Setelah mengubah salah satu sumber, harus menjalankan `node cloudflare/build.js` dan tes.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-009: Kode JS Gaya ES5-ish (Tanpa Komentar Baru)

**Keputusan:** Sumber ditulis gaya ES5 (var, function expression); tidak menambahkan komentar baru kecuali diminta pengguna.  
**Alasan:** Kompatibilitas build dan konsistensi dengan kode asli.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-010: Rahasia Tidak Ditulis di Repo

**Keputusan:** `ADMIN_PASSWORD`, `AUTH_SECRET`, `INGEST_SECRET` disimpan di Cloudflare Secret dashboard, bukan `wrangler.jsonc` vars atau repo.  
**Alasan:** Keamanan; `keep_vars: true` mencegah variabel dashboard terhapus saat deploy.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-011: Antrean Email Maks 200, Pelari Maks 100 per Event

**Keputusan:** Batas antrean `pending` 200 item; maks 100 pelari per event.  
**Alasan:** Hemat penyimpanan Durable Object dan mencegah penyalahgunaan.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-012: Terima-Otomatis ke Satu Event Target

**Keputusan:** `autoApprove()` menerima antrean ke satu event saja (pilihan admin atau event berjalan tertua).  
**Alasan:** Satu permintaan → satu pelari → satu event, hindari duplikasi.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-013: Verifikasi Pelari Baru Terhadap Rute GPX (ACCEPT_M 1500 m)

**Keputusan:** Pelari hasil terima-otomatis dengan `chk=true` diverifikasi lokasi terhadap rute GPX; di luar 1500 m dihapus tanpa riwayat.  
**Alasan:** Mencegah pelari salah masuk ke event.  
**Status:** Disetujui, sudah diimplementasi (`AUTO_NEEDS_GPX = false` default; verifikasi aktif bila rute ada).

### ADR-014: Klasifikasi Kategori Sinyal Bertingkat

**Keputusan:** (1) tag email `+30k`, (2) kata kunci nama/subjek, (3) jendela jam start. Ambigu → antrean admin.  
**Alasan:** Fleksibel untuk berbagai format email Garmin/COROS.  
**Status:** Disetujui, sudah diimplementasi (`classifyPending`).

### ADR-015: Web Push Admin (VAPID, Tanpa Pustaka Eksternal)

**Keputusan:** Notifikasi push admin menggunakan Web Crypto + VAPID RFC 8292 / enkripsi RFC 8291, kunci disimpan di Durable Object.  
**Alasan:** Tidak perlu layanan push pihak ketiga atau kunci VAPID manual.  
**Dampak:** Hanya perangkat admin yang login, expired 24 jam.  
**Status:** Disetujui, sudah diimplementasi.

### ADR-016: Push Penonton untuk Pelari Favorit

**Keputusan:** Penonton menandai favorit (disimpan di browser, `ltm.fav.v1`, maks 20) dan boleh berlangganan push lewat `GET/POST /api/follow` (publik). Server menyimpan `fsubs` (maks 500, kedaluwarsa 7 hari, diperbarui klien) dan antrean `fq` (maks 300). Notifikasi dikirim saat pelari pertama kali melewati checkpoint waktu atau status menjadi `ended`; pengiriman dicicil `FQ_PER_TICK` = 8 per putaran dan dibatasi sisa subrequest agar kolektor tidak terganggu.
**Alasan:** Keluarga pelari tidak perlu membuka peta terus-menerus; infrastruktur VAPID sudah ada.
**Dampak:** Langganan browser dipakai bersama dengan push admin; klien memakai flag `ltm.follow.v1` dan `ltm.admpush.v1` supaya salah satunya tidak mematikan yang lain. Kunci VAPID publik dibuka lewat `/api/follow`.
**Risiko:** Endpoint publik bisa dipakai mengisi slot langganan (FIFO, maks 500). Pencarian BIB baru bekerja bila pelari punya field `bib` (belum ada daftar peserta).
**Status:** Disetujui, sudah diimplementasi.
**Tanggal:** 2026-12-09

---

## 3. Hal yang Tidak Harus Diubah Tanpa Evaluasi Ulang

| Item | Alasan |
|------|--------|
| `wrangler.jsonc` durable_objects + migration | Menghapus akan merusak Durable Object `Store`. |
| `keep_vars: true` | Menghapus akan menghapus Secret di dashboard saat deploy. |
| Endpoint Garmin/COROS hardcoded | Mengubah tanpa data asli risiko gagal polling. |
| Konstanta `FLUSH_AT`, `CHUNK_MAX`, `SAVE_IDLE_MS` | Mempengaruhi kuota penulisan Durable Object. |
| `AUTO_NEEDS_GPX = false` | Mengubah ke `true` akan menyebabkan antrean menunggu admin bila tidak ada rute GPX. |
| Logika login (`login`, `isAdmin`, `passFor`) | Mengubah akan merusak sesi admin yang ada. |

---

## 4. Template ADR untuk Keputusan Baru

Jika ada keputusan arsitektur baru, tambahkan entri berikut:

```
### ADR-NNN: Judul Keputusan

**Keputusan:** [Apa yang diputuskan]  
**Alasan:** [Mengapa diputuskan]  
**Dampak:** [Apa yang terpengaruh]  
**Risiko:** [Risiko yang ditimbulkan dan mitigasi]  
**Status:** Disetujui / Tertunda / Dicabut  
**Tanggal:** [YYYY-MM-DD]
```
