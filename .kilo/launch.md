# Launch — Jalankan Live Track Lokal (PC)

## Prasyarat

- Node.js >= 18
- Wrangler CLI (Cloudflare) — diinstal otomatis oleh skrip di bawah

## File launch

| File | Fungsi |
|------|--------|
| `launch.ps1` | Skrip PowerShell: install wrangler (jika belum), build `worker.js`, lalu jalankan `wrangler dev` |
| `launch.bat` | Wrapper batch untuk menjalankan `launch.ps1` |
| `.kilo/launch.md` | Dokumentasi ini |

## Cara jalankan (Windows PowerShell)

```powershell
# Di root project (livetracking)
.\launch.ps1
```

Atau lewat cmd:

```cmd
launch.bat
```

## Apa yang dilakukan skrip

1. `npm install wrangler --save-dev` — pastikan Wrangler CLI tersedia
2. `node cloudflare/build.js` — gabungkan `worker.src.js` + `parse.js` + `index.html` menjadi `cloudflare/worker.js`
3. `wrangler dev` — jalankan Worker + Durable Object `STORE` secara lokal dengan hot-reload

## Endpoint lokal

Setelah `wrangler dev` berjalan, buka:

- `http://localhost:8787` — halaman publik / admin
- `http://localhost:8787/healthz` — health check
- `http://localhost:8787/api/config` — config admin

## Secret lokal

Wrangler dev membutuhkan 3 secret untuk fitur admin & email:

```powershell
wrangler secret put ADMIN_PASSWORD
wrangler secret put AUTH_SECRET
wrangler secret put INGEST_SECRET
```

Isikan nilai acak. Tanpa `AUTH_SECRET`, mode admin akan menolak login (503).

## Deploy ke Cloudflare

```powershell
wrangler deploy
```

Sebelum deploy, isi 3 Secret di Cloudflare Dashboard → Workers & Pages → Livetracking → Settings → Variables and Secrets (tipe **Secret**, bukan Variable):
- `ADMIN_PASSWORD`
- `AUTH_SECRET`
- `INGEST_SECRET`

## Catatan

- Jangan commit `launch.ps1` / `launch.bat` / `node_modules` jika tidak diinginkan (tambahkan ke `.gitignore`).
- Data Durable Object saat `wrangler dev` disimpan di `.wrangler` (lokal, tidak akan terhapus saat restart dev).
- `cloudflare/worker.js` adalah hasil build — jangan edit langsung; edit `worker.src.js`, `parse.js`, `index.html`, lalu jalankan `launch.ps1` kembali.
