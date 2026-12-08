# PLAN.md / TASKS.md — Checklist Pengerjaan Bertahap Live Track

Checklist eksekusi tugas satu per satu. Tandai `[x]` saat selesai. Diulang di awal setiap sesi kerja.

## Fase 1: Fondasi & Dokumentasi (Selesai)

- [x] Eksplorasi codebase: README, wrangler.jsonc, worker.js, parse.js, index.html, Code.gs, PANDUAN-EMAIL-LIVETRACK.md, tes
- [x] Buat SPEC.md / PRD.md (spesifikasi fungsional lengkap)
- [x] Buat AGENTS.md (buku aturan AI)
- [x] Buat ARCHITECTURE.md (peta teknis & skema data)
- [x] Buat DESIGN.md / UI_GUIDELINES.md (panduan visual)
- [x] Buat PLAN.md / TASKS.md (checklist ini)
- [x] Buat API_SPEC.md (kontrak endpoint)
- [x] Buat CHANGELOG.md / DECISIONS.md (catatan keputusan)

## Fase 2: Verifikasi Build & Test

- [ ] Jalankan `node cloudflare/build.js` — verifikasi build berhasil
- [ ] Jalankan `for t in cloudflare/tests/*.test.mjs; do node --test "$t"; done` — verifikasi semua tes lolos
- [ ] Dokumentasikan hasil build/test di CHANGELOG.md

## Fase 3: Peningkatan Fitur (Roadmap)

- [ ] Review dan validasi endpoint API terhadap API_SPEC.md
- [ ] Uji integrasi Google Apps Script (Code.gs) dengan Worker
- [ ] Uji flow antrean email: ingest → pending → approve/reject → pelari di peta
- [ ] Uji fitur admin: buat event, checkpoint, cut-off, rute GPX
- [ ] Uji fitur publik: peta, papan peringkat, detail pelari, ETA, cut-off
- [ ] Uji PWA: install, service worker, offline shell
- [ ] Uji TV mode (`/?tv=1`)
- [ ] Uji ekspor: GPX / CSV / JSON
- [ ] Uji notifikasi push admin
- [ ] Uji Debug endpoint (`/api/debug`) untuk Garmin dan COROS

## Fase 4: Produksi & Deploy

- [ ] Siapkan repo GitHub, hubungkan ke Cloudflare Workers & Pages
- [ ] Isi 3 Secret: `ADMIN_PASSWORD`, `AUTH_SECRET`, `INGEST_SECRET`
- [ ] Pasang `Code.gs` di Google Apps Script, atur Script Properties, trigger tiap 1 menit
- [ ] Buat filter Gmail label `LiveTrack`
- [ ] Sebelum acara: buat/jadwalkan event, uji satu sesi live lewat `/api/debug`
- [ ] Dokumentasikan hasil deploy di CHANGELOG.md

## Status Terkini

| Item | Status | Catatan |
|------|--------|---------|
| Dokumentasi lengkap | Selesai | 8 file dibuat |
| Build & test | Belum diverifikasi | Perlu dijalankan |
| Integrasi email | Belum diuji | Perlu Apps Script + Gmail filter |
| Deploy produksi | Belum dilakukan | Perlu Cloudflare Secret |
