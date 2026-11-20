# Live Track Map di Cloudflare Workers (gratis, tanpa kartu)

Deploy lewat GitHub: Cloudflare membaca `wrangler.jsonc` di root repo dan menjalankan `cloudflare/worker.js`.
Setelah mengubah `cloudflare/index.html`, `parse.js`, atau `worker.src.js`, jalankan `node cloudflare/build.js` untuk membuat ulang `worker.js`.

## Peran pengguna
- **Tamu**: hanya melihat peta, daftar pelari, detail, jejak, dan rute GPX. Tamu tidak pernah menerima link/token pelari.
- **Admin**: menambah/mengubah/menghapus pelari, mengubah warna, impor/ekspor JSON, unggah/hapus GPX, memilih rute acuan urutan.
- Login: user `admin`, password `admin` + `hhddmm` menurut waktu WIB (UTC+7).
  Contoh: 20 Nov pukul 06.xx -> `admin062011`. Jam sebelumnya juga diterima (agar tidak gagal saat pergantian jam).
  Sesi login berlaku 24 jam di browser itu.
- Keamanan: pola password ini bisa ditebak oleh orang yang tahu polanya. Untuk memperkuat token sesi, tambahkan
  secret `AUTH_SECRET` (Workers -> Settings -> Variables and Secrets -> Add, tipe Secret, isi teks acak panjang).
  Password tetap sama, tetapi token tidak lagi bisa dihitung dari pola.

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
