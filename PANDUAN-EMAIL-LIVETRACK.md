# Alur otomatis: Email LiveTrack → Antrean admin → Pelari di peta

```
Email live track → Gmail filter + label "LiveTrack" → Apps Script (tiap 1 menit, ambil link)
  → sinkron ke Worker (/api/sync) → antrean "menunggu konfirmasi" (Durable Object)
  → Admin klik Terima di panel "Antrean dari email" → pelari masuk daftar & ikut dipantau
```

## Yang diperbaiki dari panduan lama
| Panduan lama | Masalah | Sekarang |
|---|---|---|
| Simpan di Cloudflare KV, `wrangler.toml`, `src/index.js` | Proyek ini memakai Durable Object (`wrangler.jsonc`, `cloudflare/worker.js`); KV tidak terhubung, kode lama menimpa Worker | Antrean disimpan di Durable Object yang sama; **tanpa KV, tanpa ubah wrangler.jsonc** |
| Endpoint `/runners`, `/admin/approve` dengan `WEBHOOK_SECRET` | Daftar pelari terbuka untuk umum (link + token bocor); login admin tidak dipakai | Antrean hanya terlihat admin (login biasa). Secret khusus `INGEST_SECRET` hanya untuk Apps Script |
| `eventId` per pelari | Proyek ini tidak punya event per pelari; semua pelari ikut event yang sedang berjalan | Terima = masuk daftar pelari; otomatis ikut event yang sedang berjalan / berikutnya |
| Regex COROS `live/t.coros.com` | Proyek memakai `s.coros.com` | `s`, `live`, `t` didukung |
| Regex Garmin `/session/[^\s]+` | Ikut menangkap tanda baca di ujung; format harus `/session/…/token/…` | Regex tepat + pembersihan `&amp;` dan tanda baca |
| Email ditandai terbaca walau POST gagal | Link hilang kalau Worker error | Email tetap **belum dibaca** selama menunggu admin; ditandai terbaca hanya setelah admin Terima/Tolak |
| `runnerName` dari alamat pengirim | Pengirim biasanya "Garmin <noreply@garmin.com>" → semua bernama "Garmin" | Nama ditebak dari subjek ("Rizal invited you…"), bisa diedit saat Terima |
| Secret ditulis di kode | Bocor jika script dibagikan | Disimpan di Script Properties |
| `getThreads` lalu cek satu-satu | Boros | `GmailApp.search('label:LiveTrack is:unread')` |

## Langkah 1 – Pasang kode baru ke Worker
Ganti file di repo GitHub (struktur folder sama), commit; Cloudflare build otomatis:
`cloudflare/worker.src.js`, `cloudflare/index.html`, `cloudflare/worker.js` (hasil `node build.js`).
`wrangler.jsonc` tidak berubah.

## Langkah 2 – Buat secret
Cloudflare Dashboard → Workers & Pages → `livetracking` → Settings → Variables and Secrets → Add → tipe **Secret**:
- Nama: `INGEST_SECRET`, nilai: teks acak panjang (mis. 32 karakter). Simpan, lalu Deploy.
(Opsional tapi disarankan: `AUTH_SECRET` untuk token login admin.)
Via CLI: `npx wrangler secret put INGEST_SECRET`

Uji cepat (harus 201 `queued`, lalu 200 `duplicate` jika diulang):
```
curl -X POST https://livetracking.teamremuc.workers.dev/api/ingest \
  -H "Authorization: Bearer ISI_INGEST_SECRET" -H "Content-Type: application/json" \
  -d '{"liveTrackUrl":"https://livetrack.garmin.com/session/ABC/token/XYZ","subject":"Rizal invited you to watch their LiveTrack activity","senderEmail":"noreply@garmin.com","fromName":"Garmin"}'
```

## Langkah 3 – Filter & label Gmail
1. Gmail → ikon filter di kotak pencarian → **Has the words**: `"live track" OR "livetrack"` (boleh ditambah `from:garmin.com OR from:coros.com` agar tidak salah tangkap).
2. **Create filter** → centang **Apply the label** → New label → `LiveTrack` → Create filter.
(Filter hanya berlaku untuk email baru; label email lama manual jika perlu.)

## Langkah 4 – Google Apps Script
1. script.google.com (akun Gmail yang sama) → New project → tempel isi `Code.gs`.
2. ⚙ Project Settings → **Script Properties** → tambah:
   - `WORKER_URL` = `https://livetracking.teamremuc.workers.dev` (akhiran `/api/ingest` juga masih diterima)
   - `INGEST_SECRET` = (sama dengan secret INGEST_SECRET di Cloudflare; jangan ditulis di repo)
3. Pilih fungsi `processLiveTrackEmails` → Run → beri izin (Review permissions → Advanced → Go to project → Allow).
4. Triggers (ikon jam) → Add Trigger → `processLiveTrackEmails` · Time-driven · Minutes timer · Every minute → Save.
5. Cek hasil di View → Executions / log, contoh: `HTTP 200 unread=3 baru=1 duplikat=2 dibuang=0 ditandai terbaca=0`.

### Aturan antrean ↔ Gmail
- Antrean hanya berisi email LiveTrack yang **belum dibaca**. Email tetap belum dibaca selama menunggu keputusan.
- Admin **Terima/Tolak** → paling lambat 1 menit kemudian script menandai email itu **sudah dibaca**.
- Email dibaca / dihapus / dilepas labelnya manual di Gmail → otomatis hilang dari antrean.
- Link yang sama di beberapa email: hanya satu item di antrean; sisanya ikut ditandai terbaca setelah keputusan.
- Tanpa cara menandai terbaca (script mati/Worker error), tidak ada yang berubah; dicoba lagi menit berikutnya.

## Langkah 5 – Konfirmasi admin
1. Buka situs Worker → **Login admin** (`admin` + `admin` + `hhddmm` WIB, mis. 20 Nov 14.xx → `admin142011`).
2. Buka panel **Antrean dari email (n)** (terbuka otomatis bila ada isi, mengikuti refresh peta).
3. Periksa/edit nama → **Terima** (masuk daftar pelari, warna acak) atau **Tolak** (link tidak akan diantrekan lagi).
4. Jika event sedang berjalan, pelari baru langsung dipantau pada putaran berikutnya; jika belum, tekan **Mulai event** seperti biasa.

## Catatan & batas
- Terbukti lewat uji lokal: autentikasi, antrean, deduplikasi, tamu tidak melihat antrean, Terima → pelari. **Belum diuji dengan email Garmin/COROS asli**: format subjek (penebak nama) dan bentuk link COROS perlu dicek pada email pertama; jika link dibungkus redirect pelacak, kirim contoh emailnya (tanpa token) agar regex disesuaikan.
- Tombol **Jeda** hanya terlihat oleh admin.
- Antrean maks. 200; pelari maks. 100. Link yang ditolak diingat 300 terakhir.
- Link berisi token: siapa pun yang memegangnya bisa melihat lokasi pelari. Jangan sebar `INGEST_SECRET`.
