# Live Track Map

Peta OpenStreetMap sederhana untuk memantau banyak pelari sekaligus dari link
live track Garmin (`livetrack.garmin.com`) dan COROS (`s.coros.com`).

## Menjalankan

Butuh Node.js 18 atau lebih baru. Tanpa dependensi tambahan.

    node server.js

Buka http://localhost:8080. Untuk dipakai dari HP, jalankan di PC/laptop yang satu
Wi-Fi (buka `http://IP-laptop:8080`) atau deploy ke VPS/hosting Node apa pun.
Port bisa diganti: `PORT=3000 node server.js`.

## Pemakaian

1. Tempel link live track pelari, isi nama (opsional), klik Tambah pelari.
2. Posisi, jejak, jarak, pace, detak jantung, dan waktu update tampil di peta dan daftar.
3. Nama pelari tampil sebagai label di atas penandanya di peta.
4. Klik nama pelari di daftar: peta memusat ke pelari dan muncul detail lengkap (status, sumber, posisi,
   waktu titik pertama dan terakhir, kecepatan, pace, detak jantung, ketinggian, jarak, jumlah titik,
   data mentah titik terakhir, dan info sesi dari sumber). Klik lagi untuk menutup.
5. Tombol "Sembunyikan panel" (kanan atas) menyisakan peta saja; klik "Tampilkan panel" untuk kembali.
6. Daftar pelari tersimpan di browser.

## Impor / ekspor JSON

Buka bagian "Impor / ekspor JSON" di panel kanan. Impor bisa lewat file atau tempel teks;
ekspor lewat unduh file atau salin. Format yang diterima:

    {
      "runners": [
        { "name": "Budi", "url": "https://livetrack.garmin.com/session/.../token/..." },
        { "name": "Sari", "url": "https://s.coros.com/...", "color": "#e6194b" }
      ]
    }

Juga diterima: array objek `[{"name":"...","url":"..."}]` atau array link saja
`["https://...", "https://..."]`. `color` opsional (otomatis jika kosong). Link ganda dan
link yang bukan Garmin/COROS dilewati. Impor menambah ke daftar yang ada, tidak menimpanya.

## File

- `index.html`: antarmuka (Leaflet + tile OpenStreetMap)
- `server.js`: server kecil + proxy (browser tidak bisa langsung mengambil dari Garmin/COROS karena CORS)
- `lib.js`: pengambilan dan pembacaan data Garmin/COROS

## Catatan penting

- Garmin dan COROS tidak punya API publik untuk ini. Kode memakai endpoint tidak resmi
  yang bisa berubah kapan saja. Parser Garmin dan COROS BELUM diuji dengan link asli.
- Adapter COROS masih menebak: bila link tidak terbaca, status muncul "tidak didukung".
  Buka `/api/debug?url=<link COROS>` untuk melihat respons mentah, lalu sesuaikan `coros()` di `lib.js`.
- Proxy hanya mengizinkan host `garmin.com` dan `coros.com` (HTTPS) supaya tidak bisa
  disalahgunakan untuk mengambil situs lain.
- Link COROS Live Tracking kedaluwarsa 30 menit setelah aktivitas selesai.
- Tile OpenStreetMap publik cocok untuk pemakaian ringan. Untuk trafik besar, pakai penyedia tile sendiri.
