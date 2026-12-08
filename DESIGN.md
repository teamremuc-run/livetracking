# DESIGN.md / UI_GUIDELINES.md — Panduan Visual Live Track

Palet warna, tipografi, aturan spacing, dan komponen UI standar untuk antarmuka Live Track.

## 1. Tema Visual

Tema **graphite**: abu arang seperti ujung pensil, hitam, dengan satu aksen merah. Angka kondensed seperti papan KM. Dirancang untuk keterbacaan di luar ruang (layar besar TV / LCD start-finish).

### 1.1 Palet Warna (CSS Custom Properties)

```css
:root {
  color-scheme: dark;
  --bg:       #1b1c1f;   /* Latar belakang utama */
  --surface:  #26282c;   /* Kartu / panel */
  --panel:    #202125;   /* Panel lebih gelap */
  --fg:       #e8e9ec;   /* Teks utama */
  --muted:    #9a9ea7;   /* Teks secondary */
  --line:     #3a3d43;   /* Garis pemisah */
  --line-soft:#31343a;   /* Garis lembut */
  --accent:   #c80018;   /* Merek merah (isian/garis) */
  --accent-fg:#ffffff;   /* Teks di atas aksen */
  --accent-soft:#3a1d21; /* Aksen transparan / gelap */
  --accent-text:#ff6a78; /* Versi terang untuk teks merah di latar gelap */
  --live:     #5fd6a4;   /* Hijau: pelari aktif / ON */
  --live-soft:#1f3a31;   /* Hijau gelap bg badge */
  --warn:     #f2a65a;   /* Oranjing: peringatan */
  --warn-soft:#3a2f23;   /* Oranjing gelap bg */
  --bad:      #ff8a90;   /* Merah muda: error / lewat batas */
  --bad-soft: #412628;   /* Merah gelap bg */
  --shadow:   0 1px 2px rgba(0,0,0,.45), 0 4px 14px rgba(0,0,0,.35);
  --r: 10px;   /* Border radius standar */
  --r-sm: 7px; /* Border radius kecil */
}
```

### 1.2 Tipografi

| Elemen | Font | Ukuran | Catatan |
|--------|------|--------|---------|
| Teks body | `Special Elite`, ui-monospace, monospace | 15px/1.45 | Satu ketebalan saja, tanpa font-synthesis tebal |
| Judul, label, angka besar | `Press Start 2P`, ui-monospace, monospace | Variabel | Pixel font, kondensed |
| Monospace data | ui-monospace, Menlo, Consolas, monospace | 11.5px–12px | Detail mentah, pre |
| `font-synthesis: none` diterapkan pada `html, body` |

### 1.3 Tata Letak Umum

- **Mobile**: peta di atas, lembar panel di bawah (slide-up sheet).
- **Desktop (≥820px)**: panel kiri (392px) + peta kanan.
- **TV mode (`/?tv=1`)**: peta penuh, panel samping kanan dengan papan peringkat besar, kursor disembunyikan, tvbar di atas dengan logo + jam + event.
- **PWA**: `display: standalone`, ikon TEAM REMUC, shortcut login admin, safe-area padding.

## 2. Komponen UI Standar

### 2.1 Warna Status

| Status | Warna | Keterangan |
|--------|-------|------------|
| `live` | `--live` (#5fd6a4) + dot bernyanyi | Pelari aktif |
| `waiting` | `--accent-text` (#ff6a78) | Menunggu data pertama |
| `ended` | `--bad` (#ff8a90) | Selesai |
| `unsupported` | `--bad` | Format tidak dikenali |
| `error` | `--bad` | Error |
| `stale` | `--warn` (#f2a65a) | Data basi |

### 2.2 Badge

```html
<span class="badge live">live</span>
<span class="badge error">error</span>
<span class="badge waiting">menunggu</span>
<span class="badge stale">stale</span>
```
- Padding `1px 9px`, radius `999px`, border `1px solid var(--line)`.
- `.badge.live` memiliki dot animasi `livepulse` 1,8 detik.

### 2.3 Tombol

- Dasar: background `--surface`, border `1px solid var(--line)`, radius `--r-sm`, padding `8px 13px`, min-height `38px`.
- Hover: border berwarna `--accent`.
- Primary: background `--accent`, color `--accent-fg`.
- Disabled: opacity `0.45`.
- Aktif: `transform: translateY(1px)`.

### 2.4 Kartu Pelari (`.runner`)

- Grid 3 kolom: dot warna (14px) | nama + stats | tombol hapus.
- Background `--surface`, border `1px solid var(--line)`, radius `--r`, shadow `--shadow`.
- Hover: border `--accent`.
- Open: border `--accent` + ring `--accent-soft`.
- Detail membuka di bawah kartu (`.detail`, background `--bg`).

### 2.5 Papan Peringkat (`.lb-row`)

- Grid: posisi (34px) | separator | nama | jarak | pace.
- Posisi 1: warna `--accent-text`.
- Indikator naik/turun: `.lb-d.up` (--live) / `.lb-d.dn` (--bad).
- Mode live: bolinha bernyanyi di sebelah judul.
- TV mode: font besar clamp, `max-height` dihilangkan, baris lebih tinggi.

### 2.6 Grafik Pace per KM (`.pchart`, `.rs-prof`)

- SVG bar chart, sumbu X nomor km, sumbu Y detik/km.
- Garis rata-rata putus-putus (`--muted`).
- Titik checkpoint sebagai mark.
- Titik saat ini diisi `--accent-text`.

### 2.7 PWA & Ikon

- Manifest: `name: "Live Track - TEAM REMUC"`, `short_name: "LiveTrack"`, `display: standalone`, `theme_color: #1b1c1f`.
- Ikon: 192, 512, maskable-512, apple-touch-icon, favicon-48 (semua base64 inline di `worker.js`).
- Shortcut: "Login admin" → `/admin`.
- Service worker: cache cangkang (`/` dan ikon) saja; `/api/*` dan domain eksternal tidak di-cache (network-first, data selalu segar).

### 2.8 Dialog / Modal

- `dialog#howto`: panduan kirim LiveTrack (Garmin/COROS).
- `dialog#help`: bantuan singkat.
- `dialog#sharedlg`: dialog bagikan hasil.
- Backdrop: `rgba(0,0,0,.62)`, border `1px solid var(--line)`, radius `16px`, shadow besar.
- Mobile: layar penuh, radius bawah 0.

### 2.9 Tombol Lokasi Saya (`.locbtn`)

- Lingkaran 40px, ikon target, shadow `--shadow`.
- Busy: animasi `locpulse` 1 detik, warna `--accent-text`.
- Active: warna `--accent-text`.
- Titik saya: biru dengan border merah (`#c80018`), lingkaran akurasi.

### 2.10 Scrollbar

- Tipis, tanpa panah, thumb `--fg` 30% transparansi, hover 50%.

## 3. Aturan Spacing & Layout

- Padding panel: `0 14px` (mobile), `0 18px 32px` (desktop).
- Gap antar elemen: `8px`–`12px`.
- Margin-bottom komponen: `12px`.
- Border radius: `--r` (10px) kartu besar, `--r-sm` (7px) elemen kecil.
- Shadow: `--shadow` untuk kartu yang terapung.

## 4. Responsivitas & Aksesibilitas

- `:focus-visible`: outline 2px `--accent-text`, offset 2px.
- `prefers-reduced-motion: reduce`: semua animasi dan transisi dimatikan.
- `display-mode: standalone`: padding aman safe-area.
- Semua jam 24 jam WIB (UTC+7), zona waktu perangkat diabaikan untuk tampilan jam.

## 5. File Referensi

- Semua style ada di `cloudflare/index.html` (bagian `<style>`, baris 20–524).
- Build output: `cloudflare/worker.js` (INDEX_HTML diembeded).
- Setelah mengubah style: jalankan `node cloudflare/build.js` lalu tes.
