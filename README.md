# Live Track

Peta langsung untuk memantau banyak pelari sekaligus dari link live track Garmin (`livetrack.garmin.com`)
dan COROS (`s.coros.com`). Berjalan gratis di Cloudflare Workers dengan Durable Object, dipakai TEAM REMUC
untuk acara lari dan ultra.

Server sendiri yang mengambil data dari Garmin/COROS selama event berjalan. Browser penonton hanya
membaca data dari server, jadi link dan token pelari tidak pernah sampai ke penonton.

## Fitur

**Penonton (tanpa login)**
- Peta OpenStreetMap dengan posisi, jejak, dan nama tiap pelari; papan peringkat menurut jarak total.
- Detail per pelari: jarak, pace, grafik pace per km, detak jantung, ketinggian, waktu titik pertama dan terakhir.
- Rute GPX event, urutan pelari menurut posisi di rute, peringatan pelari diam atau keluar jalur.
- Perkiraan finish (ETA), waktu lewat checkpoint, dan batas waktu (cut-off) per checkpoint.
- Auto follow, putar ulang lari, arsip event lama (menu "Event lalu" atau `/?event=<id>`), dialog bagikan hasil.
- Halaman satu pelari untuk keluarga: `/?runner=<id>` (tombol 🔗 di kartu pelari menyalin linknya).
- Mode layar besar untuk garis start/finish: `/?tv=1`.
- Semua jam tampil 24 jam WIB (UTC+7), apa pun zona waktu perangkat. Bisa dipasang ke layar utama (PWA).

**Admin (login di `/admin`)**
- Tambah, ubah, hapus, impor/ekspor pelari; pindahkan pelari (satu atau banyak) ke event/kategori lain
  tanpa kehilangan data lari yang sudah berjalan.
- Buat event: satu event, atau beberapa kategori sekaligus (mis. 120K, 80K, 50K) dengan jam start, batas waktu
  (COT), tag email, dan rute GPX masing-masing. Event terjadwal mulai dan berakhir otomatis.
- Checkpoint dan batas waktu, antrean permintaan masuk dengan saran kategori, ekspor jejak (GPX/CSV/JSON)
  dan ekspor hasil (CSV), notifikasi push di perangkat admin.

## Cara kerja

    Email live track ─► Gmail (label LiveTrack) ─► Apps Script (Code.gs, tiap 1 menit)
                                                       │ /api/sync, /api/ingest (INGEST_SECRET)
                                                       ▼
    Garmin / COROS ◄── kolektor (alarm Durable Object) ◄── Worker + Durable Object `Store`
                                                       │ /api/live, /api/tracks, /api/config
                                                       ▼
                                                  Browser (peta)

- Permintaan dari email masuk ke antrean, lalu diterima otomatis bila event berjalan dan kategorinya jelas,
  selain itu menunggu admin. Panduan lengkap: [`PANDUAN-EMAIL-LIVETRACK.md`](PANDUAN-EMAIL-LIVETRACK.md).
- Pemilahan kategori otomatis memakai sinyal bertingkat: tag alamat email tujuan (`live+30k@...`), kata
  kunci kategori di nama akun atau subjek (mis. "Budi 30K"), lalu jendela jam start. Yang masih ambigu
  menunggu admin.
- Pelari yang memulai ulang dengan link baru dan nama sama otomatis melanjutkan rute dan jaraknya.

## Deploy ke Cloudflare (via GitHub)

1. Hubungkan repo ini ke Cloudflare Workers & Pages. Cloudflare membaca `wrangler.jsonc` di root dan
   menjalankan `cloudflare/worker.js`. Jangan biarkan Cloudflare membuat konfigurasi sendiri dengan bagian
   `assets`, karena Worker tidak akan jalan.
2. Isi tiga **Secret** di Settings → Variables and Secrets (tipe Secret, bukan Variable biasa):

   | Nama | Isi |
   |---|---|
   | `ADMIN_PASSWORD` | Password admin (user `admin`), panjang dan acak |
   | `AUTH_SECRET` | Teks acak minimal 16 karakter (disarankan 40+), kunci token sesi |
   | `INGEST_SECRET` | Teks acak untuk Google Apps Script |

   Jangan menulis nilai rahasia di repo atau di `vars` pada `wrangler.jsonc`. `keep_vars: true` sudah
   diset supaya variabel dari dashboard tidak terhapus saat deploy.
   Selama `ADMIN_PASSWORD` belum diisi, login masih memakai pola lama berbasis jam yang mudah ditebak,
   dan panel admin menampilkan peringatan merah.
3. Pasang `Code.gs` di Google Apps Script sesuai [`PANDUAN-EMAIL-LIVETRACK.md`](PANDUAN-EMAIL-LIVETRACK.md).
4. Sebelum acara: buat atau jadwalkan event (kolektor tidak jalan tanpa event berjalan), lalu uji satu sesi
   live lewat `/api/debug` dari konsol browser yang sudah login admin.

Detail Cloudflare ada di [`cloudflare/PANDUAN-CLOUDFLARE.md`](cloudflare/PANDUAN-CLOUDFLARE.md).

## Mengubah kode

Sumbernya ada di `cloudflare/`:

| File | Isi |
|---|---|
| `index.html` | Antarmuka dan logika browser |
| `parse.js` | Pembaca titik GPS (dipakai Durable Object) |
| `worker.src.js` | Worker + class `Store` (penyimpanan, kolektor, event, antrean) |
| `build.js` | Menggabungkan ketiganya menjadi satu `worker.js` |
| `worker.js` | Hasil build, yang dijalankan Cloudflare |
| `tests/` | Tes Node |

Setelah mengubah `index.html`, `parse.js`, atau `worker.src.js`, selalu bangun ulang dan jalankan tes:

    node cloudflare/build.js
    for t in cloudflare/tests/*.test.mjs; do node --test "$t"; done

Butuh Node.js 18 atau lebih baru. Tes memakai penyimpanan dan `fetch` tiruan, tanpa Garmin/COROS asli.

## Batas dan catatan penting

- Garmin dan COROS tidak punya API publik untuk ini. Kode memakai endpoint tidak resmi yang bisa berubah
  kapan saja. Format parameter `begin` Garmin dan kemungkinan pemblokiran IP Cloudflare belum terbukti
  dengan data asli; bila gagal, aplikasi jatuh ke unduhan penuh tiap 5 menit per pelari.
- Paket gratis Cloudflare: 100.000 permintaan per hari (reset 07.00 WIB), 10 ms CPU per permintaan,
  50 subrequest per permintaan. Tiap penonton yang membuka halaman memakai sebagian kuota itu, sedangkan
  pengambilan data Garmin/COROS dilakukan sekali oleh server. Batas tulis harian Durable Object paket gratis
  belum terkonfirmasi, jadi penulisan sengaja dihemat.
- Link live track yang memuat token bisa dilihat siapa pun yang memegangnya. Jangan membagikannya.
- Tile OpenStreetMap publik cocok untuk pemakaian ringan; untuk trafik besar pakai penyedia tile sendiri.
- Link COROS kedaluwarsa 30 menit setelah aktivitas selesai.

## Berkas lama

`server.js`, `lib.js`, `store.js`, `index.html` (di root), `render.yaml`, dan `src/` adalah versi Node/Render lama.
Versi itu memakai endpoint Garmin yang sudah mati dan tidak dipakai lagi; semuanya aman dihapus.



wrangler secret put ADMIN_PASSWORD
wrangler secret put AUTH_SECRET
wrangler secret put INGEST_SECRET

AdminSystem123
sP5XfwaqkLWTeQpKQOm7OZs5gjTHbHlMC3F1q9VTs4wGHpvv
2bcfacb96c62b54a2aad297477dd8597