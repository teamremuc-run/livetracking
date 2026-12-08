# AGENTS.md — Buku Aturan Utama Proyek Live Track

Dibaca otomatis di setiap sesi AI agent. File ini adalah referensi tunggal untuk coding style, struktur folder, build/test, dan larangan.

## 1. Ringkasan Proyek

Live Track adalah sistem pelacakan posisi pelari lari/ultra secara real-time. Berjalan di **Cloudflare Workers + Durable Objects**, dengan **Google Apps Script** sebagai jembatan email (Gmail → antrean admin). Frontend: vanilla JS + Leaflet (OpenStreetMap), PWA installable. UI bahasa Indonesia, zona waktu WIB (UTC+7).

## 2. Struktur Folder

```
livetracking/
├── README.md                      # Panduan singkat & cara deploy
├── SPEC.md                        # PRD / spesifikasi fungsional lengkap
├── AGENTS.md                      # Buku aturan AI (file ini)
├── ARCHITECTURE.md                # Peta teknis & skema data
├── DESIGN.md / UI_GUIDELINES.md   # Panduan visual & komponen
├── PLAN.md / TASKS.md             # Checklist pengerjaan bertahap
├── API_SPEC.md                    # Kontrak endpoint request/response
├── CHANGELOG.md / DECISIONS.md    # Catatan keputusan arsitektur (ADR)
├── PANDUAN-EMAIL-LIVETRACK.md     # Panduan integrasi email (Apps Script)
├── index.html                     # Versi lama (root, tidak dipakai)
├── wrangler.jsonc                 # Konfigurasi Cloudflare (Durable Object STORE)
├── Code.gs                        # Google Apps Script sinkron email
├── cloudflare/
│   ├── wrangler.jsonc             # Konfigurasi duplikasi (tidak dipakai build)
│   ├── worker.src.js              # Sumber Worker + class Store (penyimpanan, kolektor, admin API)
│   ├── parse.js                   # LTParse: pembaca titik GPS (Garmin & COROS)
│   ├── index.html                 # Antarmuka browser (publik + admin + TV)
│   ├── build.js                   # Menggabungkan worker.src.js + parse.js + index.html → worker.js
│   ├── worker.js                  # Hasil build (dijalankan Cloudflare)
│   ├── PANDUAN-CLOUDFLARE.md      # Panduan deploy Cloudflare
│   ├── pwa/                       # Ikon PWA (favicon, apple-touch-icon, 192, 512, maskable)
│   └── tests/                     # Tes Node (fetch & penyimpanan tiruan)
│       ├── auth.test.mjs
│       ├── checkpoint.test.mjs
│       ├── collector.test.mjs
│       ├── groups.test.mjs
│       ├── move.test.mjs
│       ├── restart.test.mjs
│       └── splits.test.mjs
└── (berkas lama — server.js, lib.js, store.js, src/, render.yaml — versi Node/Render lama, aman dihapus)
```

## 3. Teknologi & Versi

| Komponen | Versi / Catatan |
|----------|-----------------|
| Node.js | 18 atau lebih baru |
| Cloudflare Workers | compatibility_date 2026-11-18 |
| Durable Objects | SQLite storage, binding `STORE`, class `Store`, migration `v1` |
| Frontend | Vanilla ES5-style JS (tidak ada bundler/framework), Leaflet 1.9.4 |
| PWA | Service worker, manifest, ikon inline base64 di worker.js |
| Google Apps Script | Code.gs, trigger time-driven tiap 1 menit |
| Build | `node cloudflare/build.js` |
| Test | `for t in cloudflare/tests/*.test.mjs; do node --test "$t"; done` |

## 4. Cara Menjalankan Build & Test

```powershell
# Build worker.js dari sumber
node cloudflare/build.js

# Jalankan semua tes
for t in cloudflare/tests/*.test.mjs; do node --test "$t"; done
```

Tes memakai penyimpanan dan `fetch` tiruan, tanpa Garmin/COROS asli.

## 5. Coding Style & Konvensi

- **Tidak ada komentar dalam kode** kecuali diminta pengguna. Komentar yang ada di sumber adalah bagian dari kode asli, jangan tambahkan baru saat edit.
- Kode JS ditulis gaya ES5-ish (var, function expression) di `worker.src.js` dan `parse.js` agar kompatibel dengan build single-file.
- CSS di `cloudflare/index.html` menggunakan variabel CSS (tema graphite: `--bg:#1b1c1f`, `--accent:#c80018`, font `Special Elite` + `Press Start 2P`).
- Semua jam ditampilkan 24 jam WIB (UTC+7).
- File rahasia (`ADMIN_PASSWORD`, `AUTH_SECRET`, `INGEST_SECRET`) **tidak pernah ditulis di repo** atau `wrangler.jsonc` (vars). Gunakan Cloudflare Secret dashboard. `keep_vars: true` di wrangler.jsonc.
- Build output `cloudflare/worker.js` adalah hasil digabungkan; setelah mengubah `index.html`, `parse.js`, atau `worker.src.js`, selalu bangun ulang dan jalankan tes.

## 6. Endpoint API Penting

| Endpoint | Method | Auth | Keterangan |
|----------|--------|------|------------|
| `/` | GET | — | Halaman publik / admin / TV |
| `/healthz` | GET | — | Health check |
| `/api/config` | GET | Admin opsional | Config + daftar pelari + pending |
| `/api/live` | GET | — | Status live semua pelari |
| `/api/tracks` | GET/POST | — | Jejak pelari per event |
| `/api/admin` | POST | Admin | Semua operasi admin |
| `/api/login` | POST | — | Login admin (token sesi 24 jam) |
| `/api/ingest` | POST | INGEST_SECRET | Terima satu link dari Apps Script |
| `/api/sync` | POST | INGEST_SECRET | Sinkron antrean email |
| `/api/ack` | POST | INGEST_SECRET | Ack peringatan keluar jalur |
| `/api/script` | GET | INGEST_SECRET | Cek status saklar script email |
| `/api/debug` | GET | Admin (COROS) / publik (Garmin) | Debug respons upstream |
| `/api/export` | GET | Admin | Ekspor GPX/CSV/JSON |
| `/api/route` | GET | — | Detail rute GPX |

## 7. Hal yang Dilarang

- Jangan menulis nilai rahasia (secret) ke repo atau `wrangler.jsonc` vars.
- Jangan membiarkan Cloudflare membuat konfigurasi `assets` sendiri di wrangler; Worker tidak akan jalan.
- Jangan tambah komentar baru dalam kode JS kecuali diminta pengguna.
- Jangan mengubah `wrangler.jsonc` tanpa memahamiDurable Object binding dan migration.
- Jangan mengandalkan API resmi Garmin/COROS (tidak ada; endpoint tidak resmi dapat berubah).
- Jangan commit perubahan kecuali diminta pengguna secara eksplisit.

## 8. Environment yang Diperlukan

- 3 Secret di Cloudflare Dashboard → Settings → Variables and Secrets (tipe **Secret**):
  - `ADMIN_PASSWORD`: password admin (user `admin`), panjang dan acak
  - `AUTH_SECRET`: teks acak minimal 16 karakter (disarankan 40+), kunci token sesi
  - `INGEST_SECRET`: teks acak untuk Google Apps Script
- Script Properties di Google Apps Script: `WORKER_URL` dan `INGEST_SECRET`.
