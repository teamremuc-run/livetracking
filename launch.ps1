$ErrorActionPreference = 'Stop'

Write-Host "=== Live Track Local Launch ===" -ForegroundColor Cyan

# 1. Pastikan wrangler tersedia
$wrangler = Get-Command wrangler -ErrorAction SilentlyContinue
if (-not $wrangler) {
  Write-Host "Wrangler belum terpasang. Menginstal wrangler (devDependency)..." -ForegroundColor Yellow
  npm install wrangler --save-dev
  if ($LASTEXITCODE -ne 0) { Write-Host "Gagal menginstal wrangler." -ForegroundColor Red; exit 1 }
  Write-Host "Wrangler terpasang." -ForegroundColor Green
} else {
  Write-Host "Wrangler sudah tersedia: $($wrangler.Source)" -ForegroundColor Green
}

# 2. Build worker.js dari sumber
Write-Host "Membangun cloudflare/worker.js..." -ForegroundColor Yellow
node cloudflare/build.js
if ($LASTEXITCODE -ne 0) { Write-Host "Build gagal." -ForegroundColor Red; exit 1 }
Write-Host "Build selesai." -ForegroundColor Green

# 3. Jalankan wrangler dev
Write-Host "Menjalankan wrangler dev (http://localhost:8787)..." -ForegroundColor Cyan
npx wrangler dev
