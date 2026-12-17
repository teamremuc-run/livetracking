# Live Track Map di Cloudflare Workers (gratis, tanpa kartu)

Deploy lewat GitHub: Cloudflare membaca `wrangler.jsonc` di root repo dan menjalankan `cloudflare/worker.js`.
Setelah mengubah `cloudflare/index.html`, `parse.js`, atau `worker.src.js`, jalankan `node cloudflare/build.js` untuk membuat ulang `worker.js`.

## Peran pengguna
- **Tamu**: hanya melihat peta, daftar pelari, detail, jejak, dan rute GPX. Tamu tidak pernah menerima link/token pelari.
- **Admin**: menambah/mengubah/menghapus pelari, mengubah warna, impor/ekspor JSON, unggah/hapus GPX, memilih rute acuan urutan.
- Login: user `admin`. Password = isi secret `ADMIN_PASSWORD` (password tetap yang Anda pilih sendiri). Sesi login berlaku 24 jam di browser itu.
- **Wajib diisi di Cloudflare** (Workers -> Settings -> Variables and Secrets -> Add, tipe **Secret**; jangan tulis nilainya di repo):
  - `ADMIN_PASSWORD`: password admin, panjang dan acak (mis. 4 kata acak).
  - `AUTH_SECRET`: teks acak min. 16 karakter (disarankan 40+), kunci tanda tangan token sesi.
  - `INGEST_SECRET`: rahasia untuk Google Apps Script (email live track).
- Masa transisi: selama `ADMIN_PASSWORD` belum diisi, password lama (`admin` + `hhddmm` WIB) masih diterima dan admin melihat peringatan merah di panel. Begitu `ADMIN_PASSWORD` diisi, password lama mati dan `AUTH_SECRET` wajib; tanpa itu login ditolak dengan pesan jelas.
- Mengganti `AUTH_SECRET` atau `ADMIN_PASSWORD` membuat semua admin yang sedang login harus login ulang.
- Batas percobaan: 5 salah dalam 15 menit dari satu IP -> diblokir 15 menit.

## Penyimpanan di server
Daftar pelari dan rute GPX disimpan di Durable Object `Store` (tersedia di paket gratis, versi SQLite).
Dikonfigurasi di `wrangler.jsonc` (`durable_objects` + `migrations`), tidak perlu membuat apa pun di dashboard.
Jika layar menampilkan "Penyimpanan server belum aktif", berarti `wrangler.jsonc` belum berisi bagian itu atau belum ter-deploy.
Catatan: jika Worker ditempel manual lewat editor dashboard (bukan GitHub), penyimpanan tidak aktif.

## Rute GPX dan urutan pelari
- Admin mengunggah file `.gpx` (trk/rte; waypoint ikut tampil). Rute dijarangkan di browser (maks ±2.500 titik) lalu disimpan di server.
- Jika ada rute, pelari diurutkan dari yang paling jauh menempuh rute (posisi diproyeksikan ke titik terdekat pada rute).
  Pelari yang lebih dari 1,5 km dari jalur ditampilkan "Di luar rute" dan diurutkan paling bawah.
- Untuk rute loop (start = finish), urutan bisa keliru di dekat garis finish.
- Banyak rute: tandai satu dengan bintang sebagai acuan urutan.

## Jejak, warna, Maps
- Tombol 👣 per pelari menampilkan/menyembunyikan jejak (titik kecil sepanjang lintasan, berwarna sesuai pelari; klik titik untuk waktu, pace, detak jantung).
- Warna pelari dipilih acak dan dijaga tidak mirip dengan yang sudah ada. Admin bisa mengubahnya dengan pemilih warna.
- Tombol 📍 per pelari membuka lokasi terakhirnya di Google Maps (di HP biasanya langsung membuka aplikasi Maps).

## Batas gratis Cloudflare
100.000 permintaan/hari (reset 07.00 WIB), 10 ms CPU per permintaan, 50 subrequest per permintaan.
Worker tidak membaca isi data Garmin; browser yang mengurainya. Maks 20 pelari per permintaan batch (otomatis dipecah).

## API LiveTrack baru
`/api/sessions/<id>/track-points/common?token=...&begin=...` dengan token CSRF dari halaman utama (terbukti jalan, Nov 2026).
Format parameter `begin` masih diuji: buka `/api/debug?url=<link live>` dan lihat jumlah titik untuk begin ISO/epoch.
Jika begin tidak didukung, aplikasi otomatis jatuh ke unduhan penuh tiap 5 menit untuk pelari itu.
COROS: parser masih tebakan.


## Rute jalan di Navigasi (openrouteservice)
Garis kuning dan panduan belok menuju rute memakai openrouteservice lewat `/api/road`. Langkah:
1. Daftar di https://account.heigit.org (akun openrouteservice) dan buat kunci **Standard** (gratis; menurut halaman plans Directions 2.000 per hari, 40 per menit; cek angka terbaru di akun). Worker memanggil `api.heigit.org/openrouteservice` karena `api.openrouteservice.org` sudah dimatikan sejak 24 Nov 2026; kunci lama tetap berlaku.
2. Cloudflare Dashboard -> Workers & Pages -> Worker -> Settings -> Variables and Secrets -> tambah **Secret** bernama `ORS_KEY` berisi kunci itu. Jangan taruh di `wrangler.jsonc` atau repo.
3. Tanpa `ORS_KEY` (atau kuota habis / layanan gagal) aplikasi tetap jalan: garis kuning menjadi garis lurus. Atribusi "Routing © openrouteservice" tampil di peta saat rute jalan dipakai.
