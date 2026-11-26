// Cloudflare Worker: halaman + API. Data pelari DIKUMPULKAN OLEH SERVER:
// Durable Object (class Store) memakai alarm untuk mengambil data Garmin/COROS tiap interval,
// menyimpan jejak per event, dan melayani semua penonton dari satu sumber (/api/live, /api/tracks).
// Worker biasa (10 ms CPU) tidak mengurai JSON besar; pengurai hanya jalan di Durable Object.
const LTParse = (function () { var module = { exports: {} };
// Pembacaan data Garmin/COROS di BROWSER (Worker tidak boleh mengurai JSON besar: batas 10 ms CPU).
// Logikanya sama dengan lib.js versi Node.
(function (root) {
  var num = function (v) { return (v === null || v === undefined || v === '' ? null : (isFinite(+v) ? +v : null)); };
  function toMs(v) {
    if (v === null || v === undefined) return null;
    if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;
    var t = Date.parse(v);
    return isNaN(t) ? null : t;
  }
  function pick(o, keys) {
    for (var i = 0; i < keys.length; i++) if (o[keys[i]] !== undefined && o[keys[i]] !== null) return o[keys[i]];
    return undefined;
  }
  // Ratakan objek (sampai 3 tingkat) supaya {location:{lat,lon}} atau {fitnessPointData:{speed}} terbaca.
  function flat(o) {
    var f = {};
    var keys = Object.keys(o);
    keys.forEach(function (k) { var v = o[k]; if (v === null || typeof v !== 'object') f[k] = v; });
    function dive(obj, depth) {
      Object.keys(obj).forEach(function (k) {
        var v = obj[k];
        if (v === null || v === undefined) return;
        if (typeof v !== 'object') { if (f[k] === undefined) f[k] = v; }
        else if (!Array.isArray(v) && depth < 3) dive(v, depth + 1);
      });
    }
    keys.forEach(function (k) { var v = o[k]; if (v && typeof v === 'object' && !Array.isArray(v)) dive(v, 1); });
    return f;
  }
  var TIME_KEYS = ['dateTime', 'time', 'timestamp', 'ts', 'utc', 'date', 'recordTime', 'startTime', 'recordedAt', 'eventTime', 'at'];
  function normPoint(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    var f = flat(o);
    var lat = num(pick(f, ['lat', 'latitude', 'Lat', 'Latitude']));
    var lon = num(pick(f, ['lon', 'lng', 'long', 'longitude', 'Lon', 'Lng', 'Longitude']));
    if (lat === null || lon === null) return null;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    if (lat === 0 && lon === 0) return null;
    var traw = pick(f, TIME_KEYS);
    return {
      lat: lat, lon: lon,
      t: toMs(traw),
      traw: traw,
      speed: num(pick(f, ['speedMetersPerSec', 'speed', 'velocity', 'spd'])),
      hr: num(pick(f, ['heartRateBeatsPerMin', 'heartRate', 'hr', 'heart_rate', 'bpm'])),
      alt: num(pick(f, ['altitude', 'alt', 'elevation', 'ele'])),
      dist: num(pick(f, ['totalDistanceMeters', 'distanceMeters', 'distance', 'dist', 'totalDistance', 'watchDistance', 'meters'])),
      raw: o
    };
  }
  function metaOf(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    var out = {};
    Object.keys(j).forEach(function (k) {
      var v = j[k];
      out[k] = (Array.isArray(v) && v.length > 5) ? '[' + v.length + ' item]' : v;
    });
    return out;
  }
  function extractPoints(json) {
    var best = [], seen = [];
    (function walk(n, depth) {
      if (!n || typeof n !== 'object' || depth > 8 || seen.indexOf(n) >= 0) return;
      seen.push(n);
      if (Array.isArray(n)) {
        var pts = [];
        for (var i = 0; i < n.length; i++) { var p = normPoint(n[i]); if (p) pts.push(p); }
        if (pts.length > best.length) best = pts;
        for (var k = 0; k < n.length; k++) if (n[k] && typeof n[k] === 'object') walk(n[k], depth + 1);
      } else {
        Object.keys(n).forEach(function (key) { walk(n[key], depth + 1); });
      }
    })(json, 0);
    if (!best.length) {
      var single = normPoint(json) || normPoint(json && (json.current || json.position || json.last));
      if (single) best = [single];
    }
    return best;
  }
  // COROS: cari JSON yang tertanam di HTML.
  function jsonFromHtml(text) {
    var m = text.match(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i) ||
      text.match(/__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/i);
    if (m) { try { return JSON.parse(m[1]); } catch (e) { /* abaikan */ } }
    return null;
  }

  // COROS: isi file lokasi (.gz) BELUM pernah dilihat, jadi dicoba beberapa format berurutan:
  // (1) JSON utuh, (2) satu JSON per baris (NDJSON), (3) objek JSON berurutan tanpa pemisah, (4) CSV/TSV dengan header.
  function splitObjects(text) {
    var out = [], depth = 0, start = -1, inStr = false, esc = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true;
      else if (c === '{') { if (depth === 0) start = i; depth++; }
      else if (c === '}' && depth > 0) { depth--; if (depth === 0 && start >= 0) { out.push(text.slice(start, i + 1)); start = -1; } }
    }
    return out;
  }

  // COROS (terbukti dari file asli): rekaman dipisah ';', tiap rekaman "lon*1e7,lat*1e7,detik sejak 2014-01-01 UTC,x,y,z".
  // Contoh: 1124312100,-74811516,407046200,2,1,1;  -> lon 112.43121, lat -7.4811516, 2026-11-25 ...
  var COROS_EPOCH = 1388534400; // 2014-01-01T00:00:00Z dalam detik Unix
  function corosRecords(text) {
    var pts = [];
    var recs = text.split(/[;\r\n]+/);
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i].trim();
      if (!r) continue;
      var m = r.match(/^(-?\d+),(-?\d+),(\d+)(?:,|$)/);
      if (!m) return []; // bukan format ini
      var a = +m[1] / 1e7, b = +m[2] / 1e7, lon = a, lat = b;
      if (Math.abs(lat) > 90 && Math.abs(lon) <= 90) { lon = b; lat = a; } // jaga-jaga jika urutan terbalik
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;
      var c = +m[3];
      var sec = c > 1.2e9 ? c : COROS_EPOCH + c; // nilai besar dianggap sudah detik Unix
      pts.push({ lat: lat, lon: lon, t: sec * 1000, traw: c, speed: null, hr: null, alt: null, dist: null, raw: r });
    }
    return pts;
  }
  function extractFromText(text) {
    text = String(text || '').replace(/^﻿/, '').trim();
    if (!text) return [];
    if (/^-?\d+,-?\d+,\d+/.test(text)) { var cp = corosRecords(text); if (cp.length) return cp; }
    var j = null, pts = [];
    try { j = JSON.parse(text); } catch (e) { /* bukan JSON utuh */ }
    if (j) { pts = extractPoints(j); if (pts.length) return pts; }
    var objs = splitObjects(text);
    if (objs.length) {
      objs.forEach(function (str) {
        try { var o = JSON.parse(str); var got = extractPoints(o); for (var i = 0; i < got.length; i++) pts.push(got[i]); } catch (e) { /* lewati */ }
      });
      if (pts.length) return pts;
    }
    var lines = text.split(/\r?\n/).filter(function (l) { return l.trim(); });
    if (lines.length > 1) {
      var sep = lines[0].indexOf('\t') >= 0 ? '\t' : lines[0].indexOf(';') >= 0 ? ';' : ',';
      var head = lines[0].split(sep).map(function (h) { return h.trim().replace(/^"|"$/g, ''); });
      if (head.some(function (h) { return /^(lat|latitude)$/i.test(h); })) {
        for (var k = 1; k < lines.length; k++) {
          var cells = lines[k].split(sep), o2 = {};
          for (var m = 0; m < head.length; m++) o2[head[m]] = (cells[m] || '').trim().replace(/^"|"$/g, '');
          var p = normPoint(o2);
          if (p) pts.push(p);
        }
      }
    }
    return pts;
  }
  var api = { extractFromText: extractFromText, normPoint: normPoint, metaOf: metaOf, extractPoints: extractPoints, jsonFromHtml: jsonFromHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LTParse = api;
})(typeof window !== 'undefined' ? window : this);

return module.exports; })();
const INDEX_HTML = "<!doctype html>\n<html lang=\"id\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Live Track Map</title>\n<link rel=\"preconnect\" href=\"https://fonts.googleapis.com\">\n<link rel=\"preconnect\" href=\"https://fonts.gstatic.com\" crossorigin>\n<link rel=\"stylesheet\" href=\"https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600&family=Barlow+Semi+Condensed:wght@600;700&display=swap\">\n<meta name=\"theme-color\" content=\"#1b1c1f\">\n<link rel=\"stylesheet\" href=\"https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css\">\n<style>\n  /* Live Track Map — tema graphite: abu arang seperti ujung pensil, satu aksen biru baja, angka kondensed seperti papan KM */\n  :root {\n    color-scheme: dark;\n    --bg:#1b1c1f; --surface:#26282c; --fg:#e8e9ec; --muted:#9a9ea7; --line:#3a3d43; --line-soft:#31343a;\n    --panel:#202125; --accent:#8db0ff; --accent-fg:#14171d; --accent-soft:#2b3550;\n    --live:#5fd6a4; --live-soft:#1f3a31; --warn:#f2a65a; --warn-soft:#3a2f23; --bad:#ff8a90; --bad-soft:#412628;\n    --shadow:0 1px 2px rgba(0,0,0,.45), 0 4px 14px rgba(0,0,0,.35);\n    --r:10px; --r-sm:7px;\n    --f-body: \"Barlow\", system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif;\n    --f-num: \"Barlow Semi Condensed\", \"Barlow\", system-ui, sans-serif;\n  }\n  * { box-sizing: border-box; }\n  html, body { height: 100%; margin: 0; background: var(--bg); color: var(--fg);\n    font: 15px/1.45 var(--f-body); -webkit-text-size-adjust: 100%; }\n  :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }\n\n  /* ---- Tata letak: HP = peta di atas + lembar bawah; desktop = panel kiri + peta ---- */\n  #app { display: flex; flex-direction: column; height: 100%; }\n  #map { flex: 1 1 52%; min-height: 220px; z-index: 0; }\n  #side { flex: 1 1 48%; overflow: auto; background: var(--panel); padding: 0 14px 28px;\n    border-radius: 16px 16px 0 0; margin-top: -14px; position: relative; z-index: 500;\n    box-shadow: 0 -6px 18px rgba(0,0,0,.45); overscroll-behavior: contain; }\n  @media (min-width: 820px) {\n    #app { flex-direction: row-reverse; }\n    #map { flex: 1 1 auto; }\n    #side { flex: 0 0 392px; margin-top: 0; border-radius: 0; box-shadow: none; border-right: 1px solid var(--line); padding: 0 18px 32px; }\n  }\n  #app.maponly #side { display: none; }\n  #app.maponly #map { flex: 1 1 100%; }\n\n  /* ---- Kepala panel ---- */\n  .brand { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;\n    margin: 0 -14px 12px; padding: 12px 14px 10px; background: color-mix(in srgb, var(--panel) 92%, transparent);\n    backdrop-filter: blur(8px); border-bottom: 1px solid var(--line); }\n  @media (min-width: 820px) { .brand { margin: 0 -18px 14px; padding: 14px 18px 12px; } }\n  .logo { height: 44px; width: auto; max-width: 96px; object-fit: contain; border-radius: 8px; flex: none; background: #000; }\n  .brand-text { min-width: 0; flex: 1; }\n  h1 { font: 700 22px/1.05 var(--f-num); letter-spacing: .01em; margin: 0; }\n  .tagline { margin: 2px 0 0; color: var(--muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n  .sheet-grip { width: 38px; height: 4px; border-radius: 4px; background: var(--line); margin: 8px auto 0; }\n  @media (min-width: 820px) { .sheet-grip { display: none; } }\n\n  /* ---- Form & tombol ---- */\n  form { display: grid; grid-template-columns: 1fr; gap: 8px; margin-bottom: 12px; }\n  input, button, select, textarea { font: inherit; color: inherit; }\n  input:not([type=checkbox]):not([type=color]):not([type=range]), select, textarea {\n    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-sm); padding: 9px 11px; min-height: 40px; }\n  input:focus, select:focus, textarea:focus { border-color: var(--accent); }\n  button { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-sm); padding: 8px 13px; min-height: 38px;\n    cursor: pointer; font-weight: 500; transition: background .15s, border-color .15s; }\n  button:hover { border-color: var(--accent); }\n  button:active { transform: translateY(1px); }\n  button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }\n  button.primary:hover { filter: brightness(1.08); }\n  button:disabled { opacity: .45; cursor: default; }\n  input[type=checkbox] { accent-color: var(--accent); width: 16px; height: 16px; margin: 0 6px 0 0; vertical-align: -3px; }\n  input[type=range] { accent-color: var(--accent); }\n  label { cursor: pointer; }\n\n  .authbox { display: flex; gap: 8px; align-items: center; margin: 0 0 12px; color: var(--muted); font-size: 13.5px; }\n  .authbox .who { flex: 1; min-width: 0; }\n  .authbox button { min-height: 34px; padding: 5px 12px; font-size: 13.5px; }\n  form#login, form#add { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 12px; box-shadow: var(--shadow); }\n\n  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; color: var(--muted); font-size: 13.5px; }\n  .row button { min-height: 36px; padding: 6px 12px; }\n  .row select { min-height: 36px; padding: 5px 9px; }\n  #pctl { display: flex; }\n  #fit, #pause { flex: 1 1 0; color: var(--fg); }\n\n  /* ---- Kartu event ---- */\n  #eventbox { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 12px; margin-bottom: 12px; box-shadow: var(--shadow); font-size: 14px; }\n  #eventbox .evline { margin-bottom: 8px; line-height: 1.35; color: var(--muted); }\n  #eventbox .evline b { font: 700 18px/1.2 var(--f-num); color: var(--fg); letter-spacing: .01em; }\n  #eventbox .evline b.running { color: var(--live); }\n  #eventbox form { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }\n  #eventbox form .evt { flex: 1 1 100%; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; color: var(--muted); }\n  #eventbox form input { flex: 1; min-width: 0; }\n  #eventbox select { max-width: 100%; }\n  #ev-clock { margin-top: 4px; font: 600 24px/1.1 var(--f-num); font-variant-numeric: tabular-nums; color: var(--fg); letter-spacing: .02em; }\n  #ev-new > summary { margin: 0 0 6px; }\n  #arch { border-top: 1px dashed var(--line); margin-top: 10px; padding-top: 10px; }\n\n  /* ---- Bagian lipat (accordion) ---- */\n  details#gpx, details#io, details#pend, details#qlog-box { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 0 12px; margin: 0 0 12px; }\n  details#qlog-box { background: transparent; border: 0; border-top: 1px solid var(--line-soft); border-radius: 0; padding: 0; margin: 8px 0 0; }\n  details > summary { cursor: pointer; font-weight: 600; color: var(--fg); padding: 11px 0; list-style: none; display: flex; align-items: center; gap: 8px; }\n  details > summary::-webkit-details-marker { display: none; }\n  details#gpx > summary::after, details#io > summary::after, details#pend > summary::after { content: \"\"; margin-left: auto; width: 8px; height: 8px;\n    border-right: 2px solid var(--muted); border-bottom: 2px solid var(--muted); transform: rotate(45deg); transition: transform .15s; flex: none; }\n  details[open]#gpx > summary::after, details[open]#io > summary::after, details[open]#pend > summary::after { transform: rotate(-135deg); }\n  details[open] > summary { border-bottom: 1px solid var(--line-soft); margin-bottom: 10px; }\n  details#ev-new > summary { color: var(--accent); }\n  details#ev-new { border: 0; padding: 0; margin: 0; background: none; }\n  details#ev-new > summary { padding: 6px 0; }\n  details#io textarea { width: 100%; font: 12px/1.4 ui-monospace, Menlo, Consolas, monospace; margin-bottom: 8px; resize: vertical; }\n  details#gpx, details#io, details#pend { padding-bottom: 1px; }\n  details[open] > :last-child { margin-bottom: 12px; }\n\n  /* ---- Daftar pelari ---- */\n  #list { display: flex; flex-direction: column; gap: 8px; }\n  .runner { position: relative; display: grid; grid-template-columns: 14px 1fr auto; gap: 4px 10px; padding: 12px 12px 12px 14px;\n    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); cursor: pointer; box-shadow: var(--shadow);\n    transition: border-color .15s, box-shadow .15s; }\n  .runner:hover { border-color: var(--accent); }\n  .runner.open { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft), var(--shadow); }\n  .runner.isstale { background: var(--warn-soft); border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); }\n  .dot { width: 12px; height: 12px; border-radius: 50%; margin-top: 7px; box-shadow: 0 0 0 3px var(--surface); }\n  .name { font: 700 19px/1.2 var(--f-num); letter-spacing: .01em; }\n  .runner.open .name { text-decoration: none; }\n  .rank { font: 700 19px/1.2 var(--f-num); color: var(--accent); margin-right: 8px; font-variant-numeric: tabular-nums; }\n  .stats { grid-column: 2 / 3; color: var(--muted); font-size: 13.5px; }\n  .runner .stats { display: flex; flex-wrap: wrap; gap: 2px 14px; margin-top: 2px; }\n  .runner .stats .m { white-space: nowrap; font-variant-numeric: tabular-nums; }\n  .runner .stats .m:first-child { font: 700 16px/1.3 var(--f-num); color: var(--fg); }\n  .stats .old { color: var(--warn); font-weight: 600; }\n  .progress { grid-column: 2 / 4; color: var(--muted); font-size: 13px; }\n  .msg { grid-column: 2 / 4; color: var(--bad); font-size: 12.5px; }\n  .empty { color: var(--muted); padding: 18px 4px; text-align: center; font-size: 14px; }\n  .rm { grid-column: 3; background: none; border: 0; color: var(--muted); padding: 0 4px; justify-self: end; }\n\n  .badge { display: inline-block; font-size: 11.5px; font-weight: 600; padding: 1px 9px; border-radius: 999px; border: 1px solid var(--line);\n    height: fit-content; vertical-align: 3px; color: var(--muted); background: var(--surface); }\n  .badge.live { color: var(--live); border-color: transparent; background: var(--live-soft); }\n  .badge.live::before { content: \"\"; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin-right: 5px; vertical-align: 1px; animation: livepulse 1.8s ease-in-out infinite; }\n  .badge.error, .badge.unsupported { color: var(--bad); border-color: transparent; background: var(--bad-soft); }\n  .badge.stale { color: var(--warn); border-color: transparent; background: var(--warn-soft); }\n  .badge.waiting { color: var(--accent); border-color: transparent; background: var(--accent-soft); }\n  @keyframes livepulse { 50% { opacity: .3; } }\n\n  .alert { background: var(--warn-soft); border: 1px solid color-mix(in srgb, var(--warn) 50%, transparent); color: var(--warn);\n    border-radius: var(--r-sm); padding: 9px 11px; margin-bottom: 4px; font-size: 13.5px; }\n\n  .acts { grid-column: 3; display: flex; gap: 2px; align-items: center; justify-self: end; }\n  .ico { background: none; border: 0; padding: 4px 6px; min-height: 32px; min-width: 32px; font-size: 16px; line-height: 1; color: var(--muted); border-radius: 6px; }\n  .ico:hover { background: var(--accent-soft); }\n  .ico.off { opacity: .35; }\n  .ico:disabled { opacity: .25; cursor: default; }\n  input.cpick { width: 26px; height: 26px; padding: 0; border: 0; background: none; cursor: pointer; min-height: 0; }\n\n  .detail { grid-column: 1 / 4; background: var(--bg); border: 1px solid var(--line-soft); border-radius: var(--r-sm); margin-top: 6px;\n    padding: 10px 12px; font-size: 13.5px; cursor: default; }\n  .detail .kv { display: grid; grid-template-columns: 128px 1fr; gap: 4px 10px; }\n  .detail .k { color: var(--muted); }\n  .detail .v { word-break: break-word; font-variant-numeric: tabular-nums; }\n  .detail h4 { margin: 12px 0 4px; font-size: 12.5px; color: var(--muted); font-weight: 600; }\n  .detail pre { margin: 0; max-height: 170px; overflow: auto; font: 11.5px/1.35 ui-monospace, Menlo, Consolas, monospace;\n    background: var(--panel); padding: 8px; border-radius: 6px; white-space: pre-wrap; word-break: break-all; }\n  .detail a { color: var(--accent); font-weight: 500; }\n\n  .route { display: grid; grid-template-columns: 14px 1fr auto; gap: 2px 10px; padding: 8px 0; border-bottom: 1px solid var(--line-soft); align-items: center; }\n  .route:last-child { border-bottom: 0; }\n  .route .rname { cursor: pointer; font-weight: 600; }\n  .route .tag { font-size: 12px; color: var(--accent); }\n\n  /* ---- Peta ---- */\n  #toggle { position: fixed; top: 10px; right: 10px; z-index: 1200; box-shadow: var(--shadow); min-height: 36px; padding: 6px 13px;\n    font-size: 13.5px; font-weight: 600; background: var(--surface); }\n  .pin { width: 28px; height: 28px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 1px 5px rgba(0,0,0,.5);\n    color: #fff; font: 700 12px/1 var(--f-num); display: flex; align-items: center; justify-content: center; }\n  .pin.old { opacity: .45; filter: grayscale(.6); }\n  .leaflet-tooltip.rlabel { font: 700 13px/1.2 var(--f-num); background: var(--surface); color: var(--fg); border: 0;\n    border-radius: 6px; padding: 2px 8px; box-shadow: var(--shadow); }\n  .leaflet-tooltip-top.rlabel::before { border-top-color: var(--surface); }\n  .leaflet-popup-content { margin: 10px 12px; font: 13px/1.4 var(--f-body); }\n  .leaflet-bar a, .leaflet-bar a:hover { color: #e8e9ec; background: var(--surface); border-color: var(--line); }\n  .leaflet-bar { border: 1px solid var(--line); box-shadow: var(--shadow); }\n  .leaflet-container { background: #2a2c30; }\n  .leaflet-tile-pane { filter: grayscale(.9) brightness(.82) contrast(1.08); } /* peta ikut nuansa graphite; penanda pelari tetap berwarna */\n  .leaflet-control-attribution { background: rgba(32,33,37,.8) !important; color: var(--muted) !important; }\n  .leaflet-control-attribution a { color: var(--accent) !important; }\n  .leaflet-popup-content-wrapper, .leaflet-popup-tip { background: var(--surface); color: var(--fg); }\n  .locbtn { width: 40px; height: 40px; padding: 0; display: flex; align-items: center; justify-content: center;\n    background: var(--surface); color: var(--muted); border: 0; border-radius: var(--r-sm); box-shadow: var(--shadow); }\n  .locbtn.busy { color: var(--accent); animation: locpulse 1s infinite; }\n  .locbtn.active { color: var(--accent); }\n  @keyframes locpulse { 50% { opacity: .35; } }\n  .leaflet-bottom.leaflet-right .leaflet-control.locwrap { margin-bottom: 22px; margin-right: 10px; }\n  .me { width: 18px; height: 18px; border-radius: 50%; background: #1a73e8; border: 3px solid #fff; box-shadow: 0 0 0 2px rgba(26,115,232,.35), 0 1px 4px rgba(0,0,0,.5); }\n\n  .ordwrap { text-align: right; max-width: 250px; }\n  .leaflet-top.leaflet-right .ordwrap { margin-top: 54px; margin-right: 10px; }\n  .ordbtn { width: auto; padding: 6px 12px; min-height: 36px; font-size: 13.5px; font-weight: 600; background: var(--surface); color: var(--fg); border: 0; border-radius: var(--r-sm); box-shadow: var(--shadow); cursor: pointer; }\n  .ordpanel { margin-top: 6px; text-align: left; background: var(--surface); color: var(--fg); border: 0; border-radius: var(--r); box-shadow: var(--shadow);\n    padding: 8px 10px; max-height: 45vh; overflow: auto; font-size: 13.5px; }\n  .ordrow { display: grid; grid-template-columns: 26px 10px 1fr auto; gap: 6px; align-items: center; padding: 5px 0; cursor: pointer; }\n  .ordrow .dot { width: 10px; height: 10px; margin: 0; box-shadow: none; }\n  .ordrow .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }\n  .ordrow .km { color: var(--muted); font-variant-numeric: tabular-nums; }\n  .ordhead { color: var(--muted); font-size: 12px; padding-bottom: 4px; border-bottom: 1px solid var(--line); margin-bottom: 3px; }\n\n  #toast { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 1300; max-width: calc(100% - 28px); background: #eceef2; color: #1b1c1f;\n    padding: 10px 16px; border-radius: 10px; font-size: 14px; box-shadow: 0 6px 20px rgba(0,0,0,.35); display: none; }\n  [hidden] { display: none !important; }\n  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }\n</style>\n</head>\n<body>\n<div id=\"app\">\n  <div id=\"map\"></div>\n  <div id=\"side\">\n    <div class=\"sheet-grip\" aria-hidden=\"true\"></div>\n    <header class=\"brand\">\n      <img class=\"logo\" alt=\"TEAM REMUC - feel the pain later, on purpose\" src=\"data:image/jpeg;base64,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\">\n      <div class=\"brand-text\"><h1>Live Track Map</h1><p class=\"tagline\">Posisi pelari langsung dari Garmin &amp; COROS</p></div>\n    </header>\n    <div class=\"authbox\" id=\"authbox\" hidden>\n      <span class=\"who\" id=\"who\">Tamu (hanya melihat)</span>\n      <button id=\"logout\" type=\"button\" hidden>Keluar</button>\n    </div>\n    <form id=\"login\" hidden autocomplete=\"on\">\n      <input id=\"lg-user\" placeholder=\"User\" autocomplete=\"username\" autocapitalize=\"none\" required>\n      <input id=\"lg-pass\" type=\"password\" placeholder=\"Password\" autocomplete=\"current-password\" required>\n      <button class=\"primary\" type=\"submit\">Masuk</button>\n    </form>\n    <form id=\"add\" hidden>\n      <input id=\"name\" placeholder=\"Nama pelari (opsional)\" autocomplete=\"off\">\n      <input id=\"url\" placeholder=\"Tempel link livetrack.garmin.com / s.coros.com\" autocomplete=\"off\" required>\n      <button class=\"primary\" type=\"submit\">Tambah pelari</button>\n    </form>\n    <div id=\"eventbox\">\n      <div class=\"evline\" id=\"evline\"></div>\n      <details id=\"ev-new\" hidden><summary>＋ Buat event baru (bisa beberapa event berjalan bersamaan)</summary>\n      <form id=\"event-start\">\n        <input id=\"ev-name\" placeholder=\"Nama event, mis. Jakarta 30 Jam\" maxlength=\"60\" autocomplete=\"off\">\n        <label class=\"evt\">Mulai (kosongkan = sekarang)<input id=\"ev-start-at\" type=\"datetime-local\"></label>\n        <label class=\"evt\">Selesai otomatis (opsional)<input id=\"ev-end-at\" type=\"datetime-local\"></label>\n        <label class=\"evt\" title=\"Rute GPX milik event ini. Opsional. GPX hanya bisa diunggah di sini (buat event) atau lewat Edit event.\">Rute GPX (opsional)<input id=\"ev-gpx\" type=\"file\" accept=\".gpx,.xml,application/gpx+xml,text/xml\" multiple></label>\n        <button class=\"primary\" id=\"ev-go\" type=\"submit\">Mulai event</button>\n      </form></details>\n      <details id=\"ev-edit-box\" hidden><summary>Edit event ini</summary>\n      <form id=\"event-edit\">\n        <label class=\"evt\">Nama event<input id=\"ee-name\" maxlength=\"60\" autocomplete=\"off\" required></label>\n        <label class=\"evt\" id=\"ee-start-wrap\">Mulai<input id=\"ee-start-at\" type=\"datetime-local\"></label>\n        <label class=\"evt\">Selesai otomatis (kosongkan = manual)<input id=\"ee-end-at\" type=\"datetime-local\"></label>\n        <label class=\"evt\" title=\"Tambah rute GPX ke event ini. Mengunggah GPX hanya bisa di sini atau saat membuat event.\">Tambah rute GPX (opsional)<input id=\"ee-gpx\" type=\"file\" accept=\".gpx,.xml,application/gpx+xml,text/xml\" multiple></label>\n        <button class=\"primary\" id=\"ee-go\" type=\"submit\">Simpan perubahan</button>\n      </form></details>\n      <div class=\"row\" style=\"margin:0\">\n        <label id=\"ev-sel-wrap\" hidden>Event live\n          <select id=\"ev-sel\" title=\"Pilih event yang ditampilkan\"></select>\n        </label>\n        <button id=\"ev-end\" type=\"button\" hidden>Akhiri event</button>\n        <label id=\"ev-pick-wrap\" hidden>Event lalu\n          <select id=\"ev-pick\"></select>\n        </label>\n        <button id=\"ev-back\" type=\"button\" hidden>Kembali ke live</button>\n        <button id=\"ev-del\" type=\"button\" hidden>Hapus arsip</button>\n      </div>\n      <div id=\"arch\" hidden>\n        <div id=\"arch-sum\" class=\"evline\"></div>\n        <div class=\"row\" style=\"margin:4px 0\">\n          <button id=\"rp-play\" type=\"button\">▶ Putar ulang</button>\n          <select id=\"rp-speed\" title=\"Kecepatan putar ulang\">\n            <option value=\"60\">60×</option><option value=\"300\" selected>300×</option>\n            <option value=\"1800\">1.800×</option><option value=\"7200\">7.200×</option>\n          </select>\n          <span id=\"rp-clock\"></span>\n        </div>\n        <input id=\"rp-slider\" type=\"range\" min=\"0\" max=\"1000\" value=\"1000\" style=\"width:100%\">\n        <div class=\"row\" style=\"margin:6px 0 0\">\n          <button id=\"ev-link\" type=\"button\">Salin link event</button>\n        </div>\n        <div class=\"row\" id=\"ev-export\" style=\"margin:6px 0 0\" hidden>\n          <span>Ekspor:</span>\n          <select id=\"ex-runner\"></select>\n          <select id=\"ex-fmt\"><option value=\"gpx\">GPX</option><option value=\"csv\">CSV</option><option value=\"json\">JSON</option></select>\n          <button id=\"ex-go\" type=\"button\">Unduh</button>\n          <button id=\"ex-all\" type=\"button\">Semua pelari (JSON)</button>\n        </div>\n      </div>\n    </div>\n    <div class=\"row\">\n      <label id=\"cfast-wrap\" hidden title=\"Pelari COROS diambil tiap 5 detik (Garmin tetap mengikuti interval umum). Penonton yang melihat pelari COROS ikut memuat data tiap 5 detik (±720 permintaan/jam per penonton; kuota gratis 100.000/hari), jadi aktifkan hanya saat event.\"><input type=\"checkbox\" id=\"coros-fast\"> COROS tiap 5 dtk</label>\n      <label id=\"interval-wrap\" hidden>Refresh (semua pengguna)\n        <select id=\"interval\">\n          <option value=\"10\">10 dtk</option>\n          <option value=\"15\">15 dtk</option>\n          <option value=\"30\" selected>30 dtk</option>\n          <option value=\"60\">60 dtk</option>\n        </select>\n      </label>\n      <button id=\"fit\" type=\"button\">Lihat semua</button>\n      <button id=\"pause\" type=\"button\">Jeda</button>\n    </div>\n    <details id=\"gpx\">\n      <summary>Rute GPX</summary>\n      <div id=\"gpx-admin\" class=\"row\" hidden>\n        <label title=\"Jika dimatikan, rute tidak tampil di peta dan tidak dipakai mengurutkan pelari (untuk semua pengguna)\"><input type=\"checkbox\" id=\"gpx-use\"> Pakai rute GPX</label>\n      </div>\n      <div id=\"gpx-note\" class=\"empty\" hidden></div>\n      <div id=\"gpx-list\"></div>\n    </details>\n    <details id=\"pend\" hidden>\n      <summary>Antrean dari email (<span id=\"pend-n\">0</span>) <span id=\"mail-badge\" class=\"stats\"></span></summary>\n      <div class=\"stats row\" style=\"margin-bottom:6px;align-items:center;gap:8px\">\n        <button id=\"mail-btn\" type=\"button\" title=\"Mode otomatis: menyala saat ada event berjalan, mati saat tidak ada. Toggle ini menimpa mode otomatis sampai event berikutnya mulai atau selesai.\">Matikan script</button>\n        <span id=\"mail-info\"></span>\n      </div>\n      <div class=\"stats\" id=\"pend-hint\" style=\"margin-bottom:6px\"></div>\n      <div id=\"auto-wrap\" class=\"stats\" hidden style=\"margin-bottom:6px\"><label>Terima otomatis ke <select id=\"auto-sel\" title=\"Terima otomatis hanya ke SATU event\"></select></label></div>\n      <div id=\"pend-list\"></div>\n      <details id=\"qlog-box\" style=\"margin-top:8px\">\n        <summary>Log antrean (request masuk, terima, tolak)</summary>\n        <div id=\"qlog-list\" class=\"stats\" style=\"max-height:220px;overflow:auto;font-family:monospace;font-size:11px\"></div>\n      </details>\n    </details>\n    <details id=\"io\" hidden>\n      <summary>Impor / ekspor JSON (admin)</summary>\n      <textarea id=\"json\" rows=\"7\" spellcheck=\"false\" placeholder='{\"runners\":[{\"name\":\"Budi\",\"url\":\"https://livetrack.garmin.com/session/.../token/...\"},{\"name\":\"Sari\",\"url\":\"https://s.coros.com/...\"}]}'></textarea>\n      <div class=\"row\">\n        <button id=\"imp-text\" type=\"button\" class=\"primary\">Impor dari teks</button>\n        <button id=\"imp-file\" type=\"button\">Impor dari file</button>\n        <button id=\"exp-file\" type=\"button\">Ekspor (unduh)</button>\n        <button id=\"exp-copy\" type=\"button\">Salin JSON</button>\n      </div>\n      <input id=\"file\" type=\"file\" accept=\".json,application/json\" hidden>\n      <div id=\"iomsg\" class=\"row\"></div>\n    </details>\n    <div id=\"list\"></div>\n  </div>\n  <button id=\"toggle\" type=\"button\" title=\"Tampilkan hanya peta\">Sembunyikan panel</button>\n</div>\n\n<div id=\"toast\" role=\"status\"></div>\n<script src=\"https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js\"></script>\n<script>\n// Pembacaan data Garmin/COROS di BROWSER (Worker tidak boleh mengurai JSON besar: batas 10 ms CPU).\n// Logikanya sama dengan lib.js versi Node.\n(function (root) {\n  var num = function (v) { return (v === null || v === undefined || v === '' ? null : (isFinite(+v) ? +v : null)); };\n  function toMs(v) {\n    if (v === null || v === undefined) return null;\n    if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;\n    var t = Date.parse(v);\n    return isNaN(t) ? null : t;\n  }\n  function pick(o, keys) {\n    for (var i = 0; i < keys.length; i++) if (o[keys[i]] !== undefined && o[keys[i]] !== null) return o[keys[i]];\n    return undefined;\n  }\n  // Ratakan objek (sampai 3 tingkat) supaya {location:{lat,lon}} atau {fitnessPointData:{speed}} terbaca.\n  function flat(o) {\n    var f = {};\n    var keys = Object.keys(o);\n    keys.forEach(function (k) { var v = o[k]; if (v === null || typeof v !== 'object') f[k] = v; });\n    function dive(obj, depth) {\n      Object.keys(obj).forEach(function (k) {\n        var v = obj[k];\n        if (v === null || v === undefined) return;\n        if (typeof v !== 'object') { if (f[k] === undefined) f[k] = v; }\n        else if (!Array.isArray(v) && depth < 3) dive(v, depth + 1);\n      });\n    }\n    keys.forEach(function (k) { var v = o[k]; if (v && typeof v === 'object' && !Array.isArray(v)) dive(v, 1); });\n    return f;\n  }\n  var TIME_KEYS = ['dateTime', 'time', 'timestamp', 'ts', 'utc', 'date', 'recordTime', 'startTime', 'recordedAt', 'eventTime', 'at'];\n  function normPoint(o) {\n    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;\n    var f = flat(o);\n    var lat = num(pick(f, ['lat', 'latitude', 'Lat', 'Latitude']));\n    var lon = num(pick(f, ['lon', 'lng', 'long', 'longitude', 'Lon', 'Lng', 'Longitude']));\n    if (lat === null || lon === null) return null;\n    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;\n    if (lat === 0 && lon === 0) return null;\n    var traw = pick(f, TIME_KEYS);\n    return {\n      lat: lat, lon: lon,\n      t: toMs(traw),\n      traw: traw,\n      speed: num(pick(f, ['speedMetersPerSec', 'speed', 'velocity', 'spd'])),\n      hr: num(pick(f, ['heartRateBeatsPerMin', 'heartRate', 'hr', 'heart_rate', 'bpm'])),\n      alt: num(pick(f, ['altitude', 'alt', 'elevation', 'ele'])),\n      dist: num(pick(f, ['totalDistanceMeters', 'distanceMeters', 'distance', 'dist', 'totalDistance', 'watchDistance', 'meters'])),\n      raw: o\n    };\n  }\n  function metaOf(j) {\n    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;\n    var out = {};\n    Object.keys(j).forEach(function (k) {\n      var v = j[k];\n      out[k] = (Array.isArray(v) && v.length > 5) ? '[' + v.length + ' item]' : v;\n    });\n    return out;\n  }\n  function extractPoints(json) {\n    var best = [], seen = [];\n    (function walk(n, depth) {\n      if (!n || typeof n !== 'object' || depth > 8 || seen.indexOf(n) >= 0) return;\n      seen.push(n);\n      if (Array.isArray(n)) {\n        var pts = [];\n        for (var i = 0; i < n.length; i++) { var p = normPoint(n[i]); if (p) pts.push(p); }\n        if (pts.length > best.length) best = pts;\n        for (var k = 0; k < n.length; k++) if (n[k] && typeof n[k] === 'object') walk(n[k], depth + 1);\n      } else {\n        Object.keys(n).forEach(function (key) { walk(n[key], depth + 1); });\n      }\n    })(json, 0);\n    if (!best.length) {\n      var single = normPoint(json) || normPoint(json && (json.current || json.position || json.last));\n      if (single) best = [single];\n    }\n    return best;\n  }\n  // COROS: cari JSON yang tertanam di HTML.\n  function jsonFromHtml(text) {\n    var m = text.match(/<script[^>]*type=\"application\\/json\"[^>]*>([\\s\\S]*?)<\\/script>/i) ||\n      text.match(/__INITIAL_STATE__\\s*=\\s*(\\{[\\s\\S]*?\\});?\\s*<\\/script>/i);\n    if (m) { try { return JSON.parse(m[1]); } catch (e) { /* abaikan */ } }\n    return null;\n  }\n\n  // COROS: isi file lokasi (.gz) BELUM pernah dilihat, jadi dicoba beberapa format berurutan:\n  // (1) JSON utuh, (2) satu JSON per baris (NDJSON), (3) objek JSON berurutan tanpa pemisah, (4) CSV/TSV dengan header.\n  function splitObjects(text) {\n    var out = [], depth = 0, start = -1, inStr = false, esc = false;\n    for (var i = 0; i < text.length; i++) {\n      var c = text[i];\n      if (inStr) { if (esc) esc = false; else if (c === '\\\\') esc = true; else if (c === '\"') inStr = false; continue; }\n      if (c === '\"') inStr = true;\n      else if (c === '{') { if (depth === 0) start = i; depth++; }\n      else if (c === '}' && depth > 0) { depth--; if (depth === 0 && start >= 0) { out.push(text.slice(start, i + 1)); start = -1; } }\n    }\n    return out;\n  }\n\n  // COROS (terbukti dari file asli): rekaman dipisah ';', tiap rekaman \"lon*1e7,lat*1e7,detik sejak 2014-01-01 UTC,x,y,z\".\n  // Contoh: 1124312100,-74811516,407046200,2,1,1;  -> lon 112.43121, lat -7.4811516, 2026-11-25 ...\n  var COROS_EPOCH = 1388534400; // 2014-01-01T00:00:00Z dalam detik Unix\n  function corosRecords(text) {\n    var pts = [];\n    var recs = text.split(/[;\\r\\n]+/);\n    for (var i = 0; i < recs.length; i++) {\n      var r = recs[i].trim();\n      if (!r) continue;\n      var m = r.match(/^(-?\\d+),(-?\\d+),(\\d+)(?:,|$)/);\n      if (!m) return []; // bukan format ini\n      var a = +m[1] / 1e7, b = +m[2] / 1e7, lon = a, lat = b;\n      if (Math.abs(lat) > 90 && Math.abs(lon) <= 90) { lon = b; lat = a; } // jaga-jaga jika urutan terbalik\n      if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) continue;\n      var c = +m[3];\n      var sec = c > 1.2e9 ? c : COROS_EPOCH + c; // nilai besar dianggap sudah detik Unix\n      pts.push({ lat: lat, lon: lon, t: sec * 1000, traw: c, speed: null, hr: null, alt: null, dist: null, raw: r });\n    }\n    return pts;\n  }\n  function extractFromText(text) {\n    text = String(text || '').replace(/^﻿/, '').trim();\n    if (!text) return [];\n    if (/^-?\\d+,-?\\d+,\\d+/.test(text)) { var cp = corosRecords(text); if (cp.length) return cp; }\n    var j = null, pts = [];\n    try { j = JSON.parse(text); } catch (e) { /* bukan JSON utuh */ }\n    if (j) { pts = extractPoints(j); if (pts.length) return pts; }\n    var objs = splitObjects(text);\n    if (objs.length) {\n      objs.forEach(function (str) {\n        try { var o = JSON.parse(str); var got = extractPoints(o); for (var i = 0; i < got.length; i++) pts.push(got[i]); } catch (e) { /* lewati */ }\n      });\n      if (pts.length) return pts;\n    }\n    var lines = text.split(/\\r?\\n/).filter(function (l) { return l.trim(); });\n    if (lines.length > 1) {\n      var sep = lines[0].indexOf('\\t') >= 0 ? '\\t' : lines[0].indexOf(';') >= 0 ? ';' : ',';\n      var head = lines[0].split(sep).map(function (h) { return h.trim().replace(/^\"|\"$/g, ''); });\n      if (head.some(function (h) { return /^(lat|latitude)$/i.test(h); })) {\n        for (var k = 1; k < lines.length; k++) {\n          var cells = lines[k].split(sep), o2 = {};\n          for (var m = 0; m < head.length; m++) o2[head[m]] = (cells[m] || '').trim().replace(/^\"|\"$/g, '');\n          var p = normPoint(o2);\n          if (p) pts.push(p);\n        }\n      }\n    }\n    return pts;\n  }\n  var api = { extractFromText: extractFromText, normPoint: normPoint, metaOf: metaOf, extractPoints: extractPoints, jsonFromHtml: jsonFromHtml };\n  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LTParse = api;\n})(typeof window !== 'undefined' ? window : this);\n\n</script>\n<script>\n(function () {\n  var AUTHKEY = 'ltm.auth.v1', TRAILKEY = 'ltm.trail.v1';\n  var MAX_POINTS = 3000, ROUTE_OFF = 1500;\n\n  var map = L.map('map', { preferCanvas: true }).setView([-2.5, 118], 5);\n  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {\n    maxZoom: 19,\n    attribution: '&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors'\n  }).addTo(map);\n\n  var runners = [], routes = [], primaryId = null, isAdmin = false;\n  var gpxOn = true, routeMeta = []; // gpxOn: diatur admin; bila mati, rute tidak digambar & tidak dipakai mengurutkan pelari\n  var timer = null, paused = false, autoFit = true, serverInterval = 30, corosFast = false, curEff = 0;\n  var cfgVer = 0, cfgLoading = false;                       // versi config dari server: config dimuat ulang hanya bila versinya naik\n  var lastAct = Date.now(), idle = false, IDLE_MS = 10 * 60000;   // tanpa interaksi 10 mnt: polling berhenti (hemat kuota)\n  var noIdle = /[?&]tv=1\\b/.test(location.search);          // ?tv=1 : layar pantau tanpa sentuhan, jangan berhenti\n  function hasRunning() { return activeList.some(function (e) { return e.status === 'running'; }); }\n  function effInterval() {\n    if (!hasRunning()) return Math.max(serverInterval, 60);  // tidak ada event berjalan: cukup tiap 60 dtk\n    return (corosFast && runners.some(function (r) { return r.src === 'coros'; })) ? 5 : serverInterval;\n  }\n  var eventInfo = null, eventList = [], viewing = null;\n  var activeList = [], evRoutesMap = {}, autoEventId = '', selEventId = ''; // banyak event aktif: eventInfo = event yang sedang ditampilkan\n  var SELKEY = 'ltm.sel.v1';\n  try { selEventId = localStorage.getItem(SELKEY) || ''; } catch (e) { /* abaikan */ }\n  function saveSel() { try { localStorage.setItem(SELKEY, selEventId); } catch (e) { /* abaikan */ } }\n  function pickSel() {\n    var f = activeList.filter(function (e) { return e.id === selEventId; })[0];\n    if (!f) { f = activeList.filter(function (e) { return e.status === 'running'; })[0] || activeList[0] || null; selEventId = f ? f.id : ''; }\n    eventInfo = f || null;\n  }\n  // Sama dengan autoTarget di server: pilihan admin (bila berjalan), selain itu event berjalan tertua; 'off' = mati.\n  function autoTargetEv() {\n    if (autoEventId === 'off') return null;\n    var run = activeList.filter(function (e) { return e.status === 'running'; });\n    var sel = run.filter(function (e) { return e.id === autoEventId; })[0];\n    if (sel) return sel;\n    run.sort(function (a, b) { return (a.startedAt || 0) - (b.startedAt || 0); });\n    return run[0] || null;\n  }\n  var ON_ADMIN_PATH = /^\\/(admin|login)\\/?$/.test(location.pathname), adminLoaded = false;\n  var auth = { token: '', exp: 0 };\n  var trailPref = {};\n  try { var a0 = JSON.parse(localStorage.getItem(AUTHKEY) || 'null'); if (a0 && a0.token && a0.exp > Date.now()) auth = a0; } catch (e) { /* abaikan */ }\n  try { trailPref = JSON.parse(localStorage.getItem(TRAILKEY) || '{}') || {}; } catch (e) { trailPref = {}; }\n  function saveAuth() { try { if (auth.token) localStorage.setItem(AUTHKEY, JSON.stringify(auth)); else localStorage.removeItem(AUTHKEY); } catch (e) { /* abaikan */ } }\n  function saveTrail() { try { localStorage.setItem(TRAILKEY, JSON.stringify(trailPref)); } catch (e) { /* abaikan */ } }\n\n  function $(id) { return document.getElementById(id); }\n  function el(tag, cls, text) {\n    var e = document.createElement(tag);\n    if (cls) e.className = cls;\n    if (text !== undefined) e.textContent = text;\n    return e;\n  }\n  var toastT = null;\n  function toast(msg) {\n    var t = $('toast');\n    t.textContent = msg; t.style.display = 'block';\n    clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 5000);\n  }\n\n  // ---- Warna acak (menghindari warna yang mirip dengan pelari/rute lain) ----\n  function hslToHex(h, s, l) {\n    s /= 100; l /= 100;\n    var a = s * Math.min(l, 1 - l);\n    function f(n) { var k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1))); }\n    return '#' + [f(0), f(8), f(4)].map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');\n  }\n  function hexHue(hex) {\n    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');\n    if (!m) return null;\n    var r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;\n    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;\n    if (!d) return null;\n    var h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;\n    h *= 60; if (h < 0) h += 360;\n    return h;\n  }\n  function randomColor() {\n    var used = [];\n    runners.concat(routes).forEach(function (x) { var h = hexHue(x.color); if (h !== null) used.push(h); });\n    var best = Math.random() * 360, bestScore = -1;\n    for (var i = 0; i < 24; i++) {\n      var h = Math.random() * 360, score = 360;\n      used.forEach(function (u) { var d = Math.abs(h - u); d = Math.min(d, 360 - d); if (d < score) score = d; });\n      if (score > bestScore) { bestScore = score; best = h; }\n    }\n    return hslToHex(best, 65 + Math.random() * 20, 40 + Math.random() * 8);\n  }\n\n  function hav(a, b) {\n    var R = 6371000, toR = Math.PI / 180;\n    var dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;\n    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +\n      Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);\n    return 2 * R * Math.asin(Math.sqrt(s));\n  }\n  // Titik terakhir dengan detail (dari /api/live); cadangan: titik terakhir pada garis.\n  function lastOf(r) { return r.last || r.points[r.points.length - 1]; }\n  function fmtSec(s) { // detik per km -> m:ss\n    if (!s || s < 60 || s > 3600) return '-';\n    var m = Math.floor(s / 60), r = Math.round(s % 60);\n    if (r === 60) { m++; r = 0; }\n    return m + ':' + (r < 10 ? '0' : '') + r;\n  }\n  function paceNow(r, last) { // kecepatan dari sumber bila ada; kalau tidak (COROS) pakai hitungan server dari titik terakhir\n    if (last && last.speed >= 0.3) return fmtPace(last.speed);\n    return r.pace && r.pace.cur ? fmtSec(r.pace.cur) + ' /km' : '-';\n  }\n  function fmtPace(speed) {\n    if (!speed || speed < 0.3) return '-';\n    var s = 1000 / speed, m = Math.floor(s / 60), r = Math.round(s % 60);\n    if (r === 60) { m++; r = 0; }\n    return m + ':' + (r < 10 ? '0' : '') + r + ' /km';\n  }\n  function ago(t) {\n    if (!t) return '';\n    var s = Math.max(0, Math.round((Date.now() - t) / 1000));\n    if (s < 60) return s + ' dtk lalu';\n    if (s < 3600) return Math.round(s / 60) + ' mnt lalu';\n    return Math.round(s / 3600) + ' jam lalu';\n  }\n  var STALE_MS = 5 * 60000; // tidak ada titik baru > 5 menit = ditandai\n  function lastAge(r) {\n    var last = lastOf(r);\n    return last && last.t ? Date.now() - last.t : 0;\n  }\n  function isStale(r) { return r.status === 'live' && lastAge(r) > STALE_MS; }\n  function fmtGap(ms) {\n    var m = Math.floor(ms / 60000);\n    if (m < 60) return m + ' mnt';\n    return Math.floor(m / 60) + ' j ' + (m % 60) + ' mnt';\n  }\n  function fmtTime(t) { return t ? new Date(t).toLocaleString('id-ID') : '-'; }\n  function json(o) {\n    var s;\n    try { s = JSON.stringify(o, null, 2); } catch (e) { s = String(o); }\n    if (s === undefined) s = '(tidak ada)';\n    return s.length > 4000 ? s.slice(0, 4000) + '\\n... (dipotong)' : s;\n  }\n\n  // ---- API ke Worker ----\n  function logout(silent) {\n    auth = { token: '', exp: 0 }; saveAuth(); isAdmin = false;\n    updateAuthUI(); render(); renderRoutes();\n    if (!silent) toast('Anda keluar dari mode admin');\n  }\n  async function api(path, body) {\n    var opt = { headers: {} };\n    if (auth.token) opt.headers.Authorization = 'Bearer ' + auth.token;\n    if (body !== undefined) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }\n    var res = await fetch(path, opt);\n    var data = null;\n    try { data = await res.json(); } catch (e) { /* abaikan */ }\n    if (!res.ok) {\n      if (res.status === 401 && auth.token && path !== '/api/login') { logout(true); throw new Error('Sesi admin berakhir, silakan login lagi'); }\n      throw new Error((data && data.error) || ('HTTP ' + res.status));\n    }\n    return data;\n  }\n\n  // ---- Penanda dan garis jejak pelari (hanya garis, tanpa titik) ----\n  function makeIcon(r) {\n    var d = el('div', 'pin', (r.name || '?').trim().charAt(0).toUpperCase());\n    d.style.background = r.color;\n    return L.divIcon({ className: '', html: d, iconSize: [26, 26], iconAnchor: [13, 13] });\n  }\n  function ensureLine(r) {\n    if (!r.line) r.line = L.polyline([], { color: r.color, weight: 4, opacity: 0.85 }).addTo(map);\n  }\n  function ensureMarker(r, last) {\n    if (r.marker) return;\n    r.marker = L.marker([last.lat, last.lon], { icon: makeIcon(r), zIndexOffset: 500 }).addTo(map);\n    r.marker.bindTooltip(r.name || 'Pelari', { permanent: true, direction: 'top', offset: [0, -14], className: 'rlabel' });\n  }\n  function setTrailVisible(r) {\n    var l = r.line;\n    if (!l) return;\n    if (r.trail) { if (!map.hasLayer(l)) l.addTo(map); }\n    else if (map.hasLayer(l)) map.removeLayer(l);\n  }\n\n  // Garis jejak: daftar {t,lat,lon} yang sudah diringkas server; titik terbaru dari /api/live ditambahkan di ujungnya.\n  function pushPoint(r, p) {\n    var lp = r.points[r.points.length - 1];\n    if (lp && lp.t >= p.t) return;\n    r.points.push({ t: p.t, lat: p.lat, lon: p.lon });\n    if (r.points.length > MAX_POINTS) r.points = r.points.filter(function (_, i) { return i % 2 === 0 || i > r.points.length - 500; });\n  }\n  // Putar ulang (arsip): posisi tiap pelari pada waktu T, diinterpolasi dari garis yang tersimpan.\n  var replayT = null, replayTimer = null, tMin = 0, tMax = 0;\n  function posAt(r, T) {\n    var p = r.points, n = p.length;\n    if (!n || T < p[0].t) return null;\n    if (T >= p[n - 1].t) return { lat: p[n - 1].lat, lon: p[n - 1].lon, idx: n - 1 };\n    var lo = 0, hi = n - 1;\n    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (p[mid].t <= T) lo = mid; else hi = mid; }\n    var f = (T - p[lo].t) / ((p[hi].t - p[lo].t) || 1);\n    return { lat: p[lo].lat + (p[hi].lat - p[lo].lat) * f, lon: p[lo].lon + (p[hi].lon - p[lo].lon) * f, idx: lo };\n  }\n  function drawAt(r, T) {\n    var pos = posAt(r, T);\n    r.drawKey = null;\n    if (!pos) {\n      r.line.setLatLngs([]);\n      if (r.marker && map.hasLayer(r.marker)) map.removeLayer(r.marker);\n      return;\n    }\n    var ll = [];\n    for (var i = 0; i <= pos.idx; i++) ll.push([r.points[i].lat, r.points[i].lon]);\n    ll.push([pos.lat, pos.lon]);\n    r.line.setLatLngs(ll);\n    ensureMarker(r, pos);\n    if (!map.hasLayer(r.marker)) r.marker.addTo(map);\n    r.marker.setLatLng([pos.lat, pos.lon]);\n    setTrailVisible(r);\n  }\n  function fmtElapsed(ms) {\n    var m = Math.max(0, Math.floor(ms / 60000));\n    return 'T+' + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + (m % 60);\n  }\n  function setReplay(frac) {\n    replayT = tMin + frac * (tMax - tMin);\n    $('rp-slider').value = String(Math.round(frac * 1000));\n    $('rp-clock').textContent = fmtElapsed(replayT - tMin) + ' · ' + new Date(replayT).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });\n    runners.forEach(draw);\n  }\n  function stopReplay() {\n    clearInterval(replayTimer); replayTimer = null;\n    $('rp-play').textContent = '▶ Putar ulang';\n  }\n  function playReplay() {\n    if (replayTimer) { stopReplay(); return; }\n    if (!(tMax > tMin)) return;\n    var cur = replayT === null || replayT >= tMax ? tMin : replayT;\n    var speed = +$('rp-speed').value;\n    $('rp-play').textContent = '⏸ Jeda';\n    var last = Date.now();\n    replayTimer = setInterval(function () {\n      var now = Date.now(); cur += (now - last) * speed; last = now;\n      if (cur >= tMax) { cur = tMax; setReplay(1); stopReplay(); return; }\n      setReplay((cur - tMin) / (tMax - tMin));\n    }, 150);\n  }\n  function dimMarker(r) {\n    var pin = r.marker && r.marker.getElement() && r.marker.getElement().querySelector('.pin');\n    if (pin) pin.classList.toggle('old', isStale(r));\n  }\n  function draw(r) {\n    ensureLine(r);\n    if (viewing && replayT !== null) { drawAt(r, replayT); return; }\n    var last = lastOf(r);\n    var key = r.points.length + ':' + (last && last.t);\n    if (r.drawKey !== key) {\n      r.line.setLatLngs(r.points.map(function (p) { return [p.lat, p.lon]; }));\n      r.drawKey = key;\n    }\n    if (last) {\n      ensureMarker(r, last);\n      r.marker.setLatLng([last.lat, last.lon]);\n    }\n    dimMarker(r);\n    setTrailVisible(r);\n  }\n  function eraseRunner(r) {\n    [r.line, r.marker].forEach(function (l) { if (l && map.hasLayer(l)) map.removeLayer(l); });\n  }\n\n  function fitAll() {\n    var b = [];\n    runners.forEach(function (r) { r.points.forEach(function (p) { b.push([p.lat, p.lon]); }); });\n    routes.forEach(function (rt) { (rt.segs || []).forEach(function (s) { s.forEach(function (p) { b.push(p); }); }); }); // rute ikut dalam \"Lihat semua\"\n    if (b.length) map.fitBounds(b, { padding: [40, 40], maxZoom: 17 });\n  }\n\n  // ---- Rute GPX: gambar, indeks jarak, dan urutan pelari ----\n  function hasLoadedRoute(rt) { return rt && rt.segs; }\n  function primaryRoute() {\n    var rt = routes.filter(function (x) { return x.id === primaryId && hasLoadedRoute(x); })[0];\n    return rt || routes.filter(hasLoadedRoute)[0] || null;\n  }\n  function drawRoute(rt) {\n    if (rt.layer) map.removeLayer(rt.layer);\n    var g = L.layerGroup();\n    rt.segs.forEach(function (seg) {\n      var pl = L.polyline(seg, { color: rt.color, weight: 5, opacity: 0.65, dashArray: '10 8', interactive: false });\n      g.addLayer(pl);\n    });\n    var first = rt.segs[0][0], lastSeg = rt.segs[rt.segs.length - 1], end = lastSeg[lastSeg.length - 1];\n    g.addLayer(L.circleMarker(first, { radius: 7, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).bindTooltip('Start · ' + rt.name));\n    g.addLayer(L.circleMarker(end, { radius: 7, color: '#fff', weight: 2, fillColor: '#111827', fillOpacity: 1 }).bindTooltip('Finish · ' + rt.name));\n    (rt.wpts || []).forEach(function (w) {\n      var m = L.circleMarker([w.lat, w.lon], { radius: 4, color: '#fff', weight: 1, fillColor: '#6b7280', fillOpacity: 1 });\n      if (w.name) m.bindTooltip(w.name);\n      g.addLayer(m);\n    });\n    g.addTo(map);\n    g.eachLayer(function (l) { if (l.bringToBack && l instanceof L.Polyline && !(l instanceof L.CircleMarker)) l.bringToBack(); });\n    rt.layer = g; rt.flat = null;\n  }\n  function routeIndex(rt) {\n    if (rt.flat) return rt.flat;\n    var pts = [], cum = [], d = 0;\n    rt.segs.forEach(function (seg) {\n      seg.forEach(function (p) {\n        if (pts.length) d += hav({ lat: pts[pts.length - 1][0], lon: pts[pts.length - 1][1] }, { lat: p[0], lon: p[1] });\n        pts.push(p); cum.push(d);\n      });\n    });\n    rt.flat = { pts: pts, cum: cum, total: d };\n    return rt.flat;\n  }\n  // Posisi pelari diproyeksikan ke titik terdekat pada rute -> jarak tempuh di sepanjang rute.\n  function progressOn(rt, lat, lon) {\n    var f = routeIndex(rt), best = Infinity, bestD = 0, k = Math.cos(lat * Math.PI / 180), M = 111320;\n    for (var i = 0; i < f.pts.length - 1; i++) {\n      var ax = (f.pts[i][1] - lon) * k * M, ay = (f.pts[i][0] - lat) * M;\n      var bx = (f.pts[i + 1][1] - lon) * k * M, by = (f.pts[i + 1][0] - lat) * M;\n      var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;\n      var t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;\n      var px = ax + t * dx, py = ay + t * dy, d2 = px * px + py * py;\n      if (d2 < best) { best = d2; bestD = f.cum[i] + t * (f.cum[i + 1] - f.cum[i]); }\n    }\n    var scale = rt.km > 0 && f.total > 0 ? (rt.km * 1000) / f.total : 1;\n    return { along: bestD * scale, off: Math.sqrt(best), total: rt.km > 0 ? rt.km * 1000 : f.total };\n  }\n  // Urutan: jika ada rute GPX, pelari diurutkan dari yang paling jauh menempuh rute; tanpa rute, urutan penambahan.\n  function ranked() {\n    if (viewing) return runners.slice().sort(function (a, b) { return ((b.km || 0) - (a.km || 0)) || (a.order - b.order); });\n    var rt = primaryRoute();\n    if (!rt) { runners.forEach(function (r) { r.prog = null; }); return runners.slice(); }\n    runners.forEach(function (r) {\n      var last = lastOf(r);\n      if (!last) { r.prog = null; return; }\n      var key = last.lat + ',' + last.lon + '|' + rt.id;\n      if (r.progKey !== key) { r.progKey = key; r.prog = progressOn(rt, last.lat, last.lon); }\n    });\n    function score(r) { return r.prog && r.prog.off <= ROUTE_OFF ? r.prog.along : -1; }\n    return runners.slice().sort(function (a, b) { return (score(b) - score(a)) || (a.order - b.order); });\n  }\n\n  // ---- Panel detail ----\n  function buildDetail(r, last) {\n    var d = el('div', 'detail');\n    d.addEventListener('click', function (ev) { ev.stopPropagation(); });\n    var kv = el('div', 'kv');\n    function add(k, v) { kv.appendChild(el('div', 'k', k)); kv.appendChild(el('div', 'v', v)); }\n    var first = r.points[0]; // t dalam ms\n    add('Status', r.status + (r.message ? ' — ' + r.message : ''));\n    add('Sumber', r.src === 'garmin' ? 'Garmin LiveTrack' : r.src === 'coros' ? 'COROS' : '-');\n    if (isAdmin && r.url) add('Link', r.url);\n    if (r.note) add('Catatan', r.note);\n    add('Titik tersimpan di server', String(r.count || 0));\n    add('Diperbarui server', fmtTime(r.fetchedAt));\n    if (last && last.t && r.fetchedAt) { // jeda dari SUMBER (Garmin/COROS), bukan dari server kita: selisih saat server mengambil dan waktu titik terakhir\n      var ageS = Math.max(0, Math.round((r.fetchedAt - last.t) / 1000));\n      add('Umur data', (ageS < 90 ? ageS + ' dtk' : ageS < 5400 ? Math.round(ageS / 60) + ' mnt' : (ageS / 3600).toFixed(1) + ' jam') + ' saat server mengambil' + (r.src === 'coros' && ageS > 90 ? ' (jeda umumnya dari COROS: HP/jam → cloud)' : ''));\n    }\n    if (last) {\n      add('Posisi', last.lat.toFixed(6) + ', ' + last.lon.toFixed(6));\n      add('Titik pertama', fmtTime(first && first.t));\n      add('Titik terakhir', fmtTime(last.t) + (last.t ? ' (' + ago(last.t) + ')' : ''));\n      add('Kecepatan', last.speed === null || last.speed === undefined ? '-' :\n        last.speed.toFixed(2) + ' m/s · ' + (last.speed * 3.6).toFixed(1) + ' km/jam · ' + fmtPace(last.speed));\n      if (r.pace) {\n        add('Pace sekarang', paceNow(r, last));\n        add('Pace rata-rata', r.pace.avg ? fmtSec(r.pace.avg) + ' /km (waktu bergerak)' : '-');\n        add('Pace lap 1 km terakhir', r.pace.lapLast ? fmtSec(r.pace.lapLast) + ' /km (lap ' + r.pace.lapN + ')' : '-');\n        if (r.pace.lapNow) add('Lap berjalan', fmtSec(r.pace.lapNow) + ' /km (lap ' + (r.pace.lapN + 1) + ')');\n        if (r.pace.laps && r.pace.laps.length) add('Lap terakhir', r.pace.laps.map(function (s, i) { return (r.pace.lapN - r.pace.laps.length + i + 1) + ': ' + fmtSec(s); }).join(' · '));\n      }\n      add('Detak jantung', last.hr ? Math.round(last.hr) + ' bpm' : '-');\n      add('Ketinggian', last.alt === null || last.alt === undefined ? '-' : Math.round(last.alt) + ' m');\n      add('Jarak dari perangkat', last.dist ? (last.dist / 1000).toFixed(3) + ' km' : '-');\n      add('Jarak total', (r.km || 0).toFixed(3) + ' km');\n      if (r.prog) add('Posisi di rute', r.prog.off > ROUTE_OFF ? 'di luar rute (' + (r.prog.off / 1000).toFixed(1) + ' km dari jalur)' :\n        (r.prog.along / 1000).toFixed(2) + ' dari ' + (r.prog.total / 1000).toFixed(2) + ' km');\n    }\n    d.appendChild(kv);\n    if (r.sum && r.sum.hourly && r.sum.hourly.length) {\n      d.appendChild(el('h4', null, 'Jarak per jam (km)'));\n      var bars = el('div'); bars.style.cssText = 'display:flex;align-items:flex-end;gap:2px;height:48px';\n      var mx = Math.max.apply(null, r.sum.hourly) || 1;\n      r.sum.hourly.forEach(function (km, i) {\n        var b = el('div'); b.title = 'Jam ke-' + (i + 1) + ': ' + km.toFixed(2) + ' km';\n        b.style.cssText = 'flex:1;min-width:2px;background:' + r.color + ';height:' + Math.max(2, Math.round(km / mx * 100)) + '%';\n        bars.appendChild(b);\n      });\n      d.appendChild(bars);\n    }\n    if (last) {\n      var a = el('a', null, 'Buka posisi di Google Maps');\n      a.href = mapsUrl(last); a.target = '_blank'; a.rel = 'noopener';\n      a.style.display = 'inline-block'; a.style.marginTop = '6px';\n      d.appendChild(a);\n    }\n    return d;\n  }\n  function mapsUrl(p) { return 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lon; }\n\n  function ico(text, title, fn, cls) {\n    var b = el('button', 'ico' + (cls ? ' ' + cls : ''), text);\n    b.type = 'button'; b.title = title;\n    b.addEventListener('click', function (ev) { ev.stopPropagation(); fn(b); });\n    return b;\n  }\n\n  function render() { renderList(); renderOrder(); }\n  function renderList() {\n    var list = $('list');\n    list.textContent = '';\n    if (cfgError) { list.appendChild(el('div', 'msg', cfgError)); return; }\n    if (!runners.length) { list.appendChild(el('div', 'empty', isAdmin ? 'Belum ada pelari. Tempel link live track di atas.' : 'Belum ada pelari yang didaftarkan admin.')); return; }\n    var hasRoute = !!primaryRoute();\n    var stale = runners.filter(isStale);\n    if (stale.length) {\n      var al = el('div', 'alert', '⚠ ' + stale.length + ' pelari tidak mengirim titik > 5 menit: ' +\n        stale.map(function (r) { return (r.name || 'Pelari') + ' (' + fmtGap(lastAge(r)) + ')'; }).join(', '));\n      list.appendChild(al);\n    }\n    ranked().forEach(function (r, idx) {\n      var last = lastOf(r);\n      var row = el('div', 'runner');\n      var dot = el('div', 'dot'); dot.style.background = r.color;\n      var head = el('div');\n      if (hasRoute || viewing) head.appendChild(el('span', 'rank', '#' + (idx + 1)));\n      head.appendChild(el('span', 'name', r.name || 'Pelari'));\n      var st = isStale(r);\n      var badge = el('span', 'badge ' + r.status, r.status === 'live' ? 'live' : r.status === 'ended' ? 'selesai' : r.status === 'waiting' ? 'menunggu' : r.status === 'unsupported' ? 'tidak didukung' : 'error');\n      badge.style.marginLeft = '8px'; head.appendChild(badge);\n      if (r.chk) { var cb = el('span', 'badge waiting', '⏳ cek lokasi'); cb.title = 'Diterima otomatis; lokasinya dicek terhadap rute GPX. Di luar rute akan dihapus.'; cb.style.marginLeft = '6px'; head.appendChild(cb); }\n      if (st) {\n        var sb = el('span', 'badge stale', '⚠ diam ' + fmtGap(lastAge(r)));\n        sb.title = 'Titik terakhir diterima ' + fmtTime(last && last.t) + '. Posisi di peta sudah usang.';\n        sb.style.marginLeft = '6px'; head.appendChild(sb);\n        row.className += ' isstale';\n      }\n\n      var acts = el('div', 'acts');\n      var maps = ico('📍', 'Buka lokasi pelari di Google Maps', function () { if (last) window.open(mapsUrl(last), '_blank', 'noopener'); });\n      if (!last) maps.disabled = true;\n      acts.appendChild(maps);\n      acts.appendChild(ico('👣', r.trail ? 'Sembunyikan jejak' : 'Tampilkan jejak', function () {\n        r.trail = !r.trail; trailPref[r.id] = r.trail; saveTrail(); setTrailVisible(r); render();\n      }, r.trail ? '' : 'off'));\n      if (isAdmin) {\n        var cp = el('input', 'cpick'); cp.type = 'color'; cp.value = /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#e6194b'; cp.title = 'Warna pelari';\n        cp.addEventListener('click', function (ev) { ev.stopPropagation(); });\n        cp.addEventListener('change', function () { adminOp({ op: 'updateRunner', id: r.id, color: cp.value }); });\n        acts.appendChild(cp);\n        acts.appendChild(ico('✎', 'Ubah nama / link', function () { editRunner(r); }));\n        acts.appendChild(ico('✕', 'Hapus pelari', function () {\n          if (confirm('Hapus pelari \"' + r.name + '\"?')) adminOp({ op: 'removeRunner', id: r.id });\n        }));\n      }\n      row.appendChild(dot); row.appendChild(head); row.appendChild(acts);\n\n      var parts = [];\n      if (last) {\n        parts.push((r.km || 0).toFixed(2) + ' km');\n        parts.push(paceNow(r, last));\n        if (r.pace && r.pace.avg) parts.push('rata² ' + fmtSec(r.pace.avg));\n        if (r.pace && (r.pace.lapLast || r.pace.lapNow)) parts.push('lap ' + fmtSec(r.pace.lapLast || r.pace.lapNow));\n        if (last.hr) parts.push(Math.round(last.hr) + ' bpm');\n        if (last.alt !== null && last.alt !== undefined) parts.push(Math.round(last.alt) + ' m');\n        if (last.t && !st) parts.push(ago(last.t));\n      }\n      if (viewing && r.sum) {\n        parts = [(r.km || 0).toFixed(2) + ' km'];\n        if (r.sum.firstT && r.sum.lastT > r.sum.firstT) {\n          var dur = r.sum.lastT - r.sum.firstT;\n          parts.push(fmtGap(dur));\n          if (r.km > 0.05) parts.push(fmtPace(r.km * 1000 / (dur / 1000)));\n        }\n      }\n      var statsEl = el('div', 'stats');\n      parts.forEach(function (t) { statsEl.appendChild(el('span', 'm', t)); });\n      if (st) {\n        var oldEl = el('span', 'old', 'data terakhir ' + fmtGap(lastAge(r)) + ' lalu');\n                statsEl.appendChild(oldEl);\n      }\n      row.appendChild(statsEl);\n      if (hasRoute && r.prog) {\n        row.appendChild(el('div', 'progress', r.prog.off > ROUTE_OFF ? 'Di luar rute' :\n          'Rute: ' + (r.prog.along / 1000).toFixed(2) + ' / ' + (r.prog.total / 1000).toFixed(2) + ' km'));\n      }\n      if (r.message && r.status !== 'live') row.appendChild(el('div', 'msg', r.message));\n      if (r.open) { row.className += ' open'; row.appendChild(buildDetail(r, last)); }\n      row.addEventListener('click', function () {\n        r.open = !r.open;\n        if (last) map.setView([last.lat, last.lon], Math.max(map.getZoom(), 15));\n        render();\n      });\n      list.appendChild(row);\n    });\n  }\n\n  // GPX hanya untuk event: admin bisa mengubah rute saat event berjalan/terjadwal; event selesai dan arsip hanya-lihat.\n  function routesEditable() { return isAdmin && !viewing && !!eventInfo && (eventInfo.status === 'running' || eventInfo.status === 'scheduled'); }\n  function renderRoutes() {\n    var box = $('gpx-list');\n    var edit = routesEditable();\n    $('gpx-admin').hidden = !edit;\n    var note = $('gpx-note');\n    note.textContent = viewing ? 'Rute GPX milik event arsip ini (hanya lihat).'\n      : !eventInfo ? 'GPX diunggah saat membuat event atau lewat Edit event. Buat event dulu; GPX bersifat opsional.'\n      : !edit && isAdmin ? 'Event sudah selesai; rute tidak bisa diubah.' : '';\n    note.hidden = !note.textContent;\n    box.textContent = '';\n    var list = gpxOn ? routes : routeMeta;\n    if (!gpxOn) box.appendChild(el('div', 'alert', 'GPX nonaktif: rute tidak tampil di peta dan tidak dipakai mengurutkan pelari.'));\n    if (!list.length) { box.appendChild(el('div', 'empty', edit ? 'Event ini belum punya rute GPX (opsional). Tambahkan lewat Edit event.' : 'Event ini tidak memakai rute GPX.')); return; }\n    var pr = gpxOn ? primaryRoute() : null;\n    list.forEach(function (rt) {\n      var row = el('div', 'route');\n      var dot = el('div', 'dot'); dot.style.background = rt.color;\n      var info = el('div');\n      var nm = el('span', 'rname', rt.name); nm.addEventListener('click', function () { zoomRoute(rt); });\n      info.appendChild(nm);\n      info.appendChild(el('span', 'stats', ' · ' + (rt.km ? rt.km.toFixed(2) + ' km' : '-')));\n      if (pr && pr.id === rt.id) info.appendChild(el('span', 'tag', '  ★ acuan urutan'));\n      row.appendChild(dot); row.appendChild(info);\n      var acts = el('div', 'acts');\n      acts.appendChild(ico('🔍', 'Lihat rute di peta', function () { zoomRoute(rt); }));\n      if (edit) {\n        acts.appendChild(ico('★', 'Jadikan acuan urutan pelari', function () { adminOp({ op: 'setPrimary', id: rt.id }); }));\n        acts.appendChild(ico('✕', 'Hapus rute', function () { if (confirm('Hapus rute \"' + rt.name + '\"?')) adminOp({ op: 'removeRoute', id: rt.id }); }));\n      }\n      row.appendChild(acts);\n      box.appendChild(row);\n    });\n  }\n  function zoomRoute(rt) {\n    if (!rt.segs) return;\n    var b = []; rt.segs.forEach(function (s) { s.forEach(function (p) { b.push(p); }); });\n    autoFit = false;\n    map.fitBounds(b, { padding: [40, 40] });\n  }\n\n  // ---- Konfigurasi dari server (pelari + rute) ----\n  var cfgError = '', gpxOpened = false;\n  function syncRunners(list) {\n    var byId = {}; runners.forEach(function (r) { byId[r.id] = r; });\n    var seen = {}, next = [];\n    list.forEach(function (c, i) {\n      seen[c.id] = 1;\n      var r = byId[c.id];\n      if (!r) {\n        r = { id: c.id, points: [], status: 'waiting', message: '', km: 0, trail: trailPref[c.id] !== false, needTracks: true };\n      }\n      var recolor = r.color && r.color !== c.color, rename = r.name !== undefined && r.name !== c.name;\n      r.name = c.name; r.color = c.color; r.url = c.url || ''; r.order = i; r.chk = !!c.chk;\n      if (recolor) { if (r.line) r.line.setStyle({ color: r.color }); r.drawKey = null; }\n      if (r.marker && (recolor || rename)) { r.marker.setIcon(makeIcon(r)); r.marker.setTooltipContent(r.name || 'Pelari'); }\n      if (recolor || rename) draw(r);\n      next.push(r);\n    });\n    runners.forEach(function (r) { if (!seen[r.id]) eraseRunner(r); });\n    runners = next;\n  }\n  var zoomRouteId = null; // rute yang baru diunggah: zoom ke sana setelah titiknya termuat\n  function syncRoutes(meta, primary) {\n    primaryId = primary;\n    var keep = {}; meta.forEach(function (m) { keep[m.id] = 1; });\n    routes = routes.filter(function (rt) { if (keep[rt.id]) return true; if (rt.layer) map.removeLayer(rt.layer); return false; });\n    var byId = {}; routes.forEach(function (rt) { byId[rt.id] = rt; });\n    routes = meta.map(function (m) {\n      var rt = byId[m.id] || { id: m.id };\n      var recolor = rt.color && rt.color !== m.color;\n      rt.name = m.name; rt.km = m.km; rt.color = m.color;\n      if (recolor && rt.segs) drawRoute(rt);\n      if (!rt.segs && !rt.loading) {\n        rt.loading = true;\n        api('/api/route?id=' + encodeURIComponent(rt.id)).then(function (d) {\n          rt.segs = d.segs; rt.wpts = d.wpts || [];\n          drawRoute(rt); runners.forEach(function (r) { r.progKey = null; });\n          if (zoomRouteId === rt.id) { zoomRouteId = null; zoomRoute(rt); }\n          else if (autoFit && !runners.some(function (r) { return r.points.length; })) fitAll();\n          render(); renderRoutes();\n        }).catch(function () { /* dicoba lagi pada polling berikutnya */ }).then(function () { rt.loading = false; });\n      }\n      return rt;\n    });\n  }\n  async function loadConfig() {\n    if (cfgLoading) return;\n    cfgLoading = true;\n    try {\n      var d = await api('/api/config');\n      if (d.cfgVer) cfgVer = Math.max(cfgVer, d.cfgVer);\n      cfgError = '';\n      isAdmin = !!d.admin;\n      if (auth.token && !isAdmin) { auth = { token: '', exp: 0 }; saveAuth(); }\n      corosFast = !!d.corosFast; $('coros-fast').checked = corosFast;\n      if (d.interval && d.interval !== serverInterval) { serverInterval = d.interval; schedule(); } else if (effInterval() !== curEff) schedule();\n      $('interval').value = String(serverInterval);\n      activeList = d.active || []; eventList = d.events || []; evRoutesMap = d.evRoutes || {}; autoEventId = d.autoEventId || '';\n      pickSel();\n      renderMailScript(!!d.emailScript, d.emailScriptSeen || 0, !!d.emailManual);\n      renderPending(d.pending || []);\n      renderQlog(d.qlog || []);\n      gpxOn = d.useGpx !== false;\n      $('gpx-use').checked = gpxOn;\n      if (!viewing) {\n        var curId = eventInfo ? eventInfo.id : null, er = (curId && evRoutesMap[curId]) || { routes: [], primary: null };\n        routeMeta = er.routes || [];\n        syncRunners((d.runners || []).filter(function (r) { return (r.eventId || null) === curId; }));\n        syncRoutes(gpxOn ? routeMeta : [], gpxOn ? (er.primary || null) : null);\n      }\n      adminLoaded = true; updateAuthUI(); renderEvent(); render(); renderRoutes();\n      if (routes.length && !gpxOpened) { gpxOpened = true; $('gpx').open = true; }\n      if (!viewing) await pollLive();\n    } catch (e) {\n      cfgError = 'Tidak bisa memuat daftar pelari: ' + e.message;\n      render();\n    } finally { cfgLoading = false; }\n  }\n  var QLOG_ICON = { masuk: '📥', duplikat: '♻️', terima: '✅', auto: '🤖', tolak: '⛔', tunda: '⏸', pangkas: '🧹', event: '🏁' };\n  function renderQlog(items) {\n    var box = $('qlog-list');\n    if (!box) return;\n    var sig = items.length ? items[0].t + ':' + items.length : '';\n    if (box.dataset.sig === sig) return;\n    box.dataset.sig = sig;\n    box.textContent = '';\n    if (!items.length) { box.appendChild(el('div', 'empty', 'Belum ada aktivitas antrean.')); return; }\n    items.forEach(function (l) {\n      box.appendChild(el('div', '', fmtTime(l.t) + ' ' + (QLOG_ICON[l.k] || '•') + ' ' + l.m));\n    });\n  }\n  var mailOn = false;\n  function renderMailScript(on, seen, manual) {\n    mailOn = on;\n    var b = $('mail-btn');\n    if (b) { b.textContent = on ? 'Matikan script' : 'Nyalakan script'; b.classList.toggle('primary', !on); }\n    $('mail-badge').textContent = on ? '· script aktif' : '· script mati';\n    var why = manual ? 'Diatur manual; kembali otomatis saat event berikutnya mulai atau selesai.'\n      : on ? 'Otomatis: menyala selama ada event berjalan.' : 'Otomatis: mati karena tidak ada event berjalan; menyala sendiri saat event dimulai.';\n    $('mail-info').textContent = why + (on ? (seen ? ' Terakhir dihubungi script: ' + fmtTime(seen) + '.' : ' Menunggu script Google menghubungi server (maks. 1 menit).') : '');\n  }\n  var pendOpened = false;\n  function renderPending(items) {\n    $('pend-n').textContent = items.length;\n    var box = $('pend-list');\n    // jangan bangun ulang saat admin sedang mengetik nama / memilih event di antrean\n    var evSig = activeList.map(function (e) { return e.id + e.name + e.status; }).join('|') + '#' + (eventInfo ? eventInfo.id : '');\n    var sig = evSig + JSON.stringify(items.map(function (p) { return [p.id, JSON.stringify(p.dups || {}), p.why || '', p.named === false]; }));\n    if (box.dataset.sig === sig) return;\n    box.dataset.sig = sig;\n    box.textContent = '';\n    if (!items.length) { box.appendChild(el('div', 'empty', 'Tidak ada link yang menunggu konfirmasi.')); return; }\n    if (!pendOpened) { pendOpened = true; $('pend').open = true; }\n    items.forEach(function (p) {\n      var card = el('div', 'detail');\n      card.appendChild(el('div', '', (p.platform === 'coros' ? 'COROS' : 'Garmin') + ' · ' + (p.email || '-') + ' · ' + fmtTime(Date.parse(p.receivedAt))));\n      if (p.subject) card.appendChild(el('div', 'stats', p.subject));\n      if (p.why) card.appendChild(el('div', 'stats', 'Menunggu admin: ' + p.why + '.'));\n      var warn = el('div', 'alert'); card.appendChild(warn);\n      var nm = document.createElement('input');\n      nm.value = p.name; nm.maxLength = 60; nm.style.width = '100%'; nm.style.margin = '6px 0';\n      card.appendChild(nm);\n      // Pilih event tujuan (permintaan ini hanya masuk ke SATU event), atau buat event baru saat itu juga.\n      card.appendChild(el('div', 'stats', 'Masukkan ke event:'));\n      var evSelEl = document.createElement('select');\n      evSelEl.style.margin = '0 0 6px'; evSelEl.style.maxWidth = '100%';\n      activeList.forEach(function (e) { var o = el('option', null, (e.status === 'running' ? '● ' : '⏱ ') + e.name); o.value = e.id; evSelEl.appendChild(o); });\n      var onew = el('option', null, '＋ Event baru…'); onew.value = '__new__'; evSelEl.appendChild(onew);\n      evSelEl.value = eventInfo ? eventInfo.id : '__new__';\n      card.appendChild(evSelEl);\n      var newEv = document.createElement('input');\n      newEv.placeholder = 'Nama event baru (langsung dimulai)'; newEv.maxLength = 60; newEv.style.width = '100%'; newEv.style.margin = '0 0 6px';\n      card.appendChild(newEv);\n      var row = el('div', 'row'); row.style.margin = '0';\n      var ok = el('button', 'primary', 'Terima'), no = el('button', '', 'Tolak');\n      ok.type = no.type = 'button';\n      ok.addEventListener('click', function () {\n        var body = { op: 'approvePending', id: p.id, name: nm.value, color: randomColor() };\n        if (evSelEl.value === '__new__') {\n          if (!newEv.value.trim()) { toast('Isi nama event baru dulu'); newEv.focus(); return; }\n          body.newEventName = newEv.value.trim();\n        } else body.eventId = evSelEl.value;\n        adminOp(body);\n      });\n      no.addEventListener('click', function () { if (confirm('Tolak link dari \"' + p.name + '\"?')) adminOp({ op: 'rejectPending', id: p.id }); });\n      row.appendChild(ok);\n      var repSlot = el('span'); row.appendChild(repSlot);\n      row.appendChild(no); card.appendChild(row);\n      function refresh() { // nama mirip dihitung per event: pelari bernama sama di event lain tidak dianggap duplikat\n        newEv.hidden = evSelEl.value !== '__new__';\n        var d = (p.dups || {})[evSelEl.value];\n        warn.textContent = ''; repSlot.textContent = '';\n        warn.hidden = true;\n        if (d) {\n          warn.hidden = false; warn.textContent = '⚠ Nama mirip pelari \"' + d.name + '\" di event ini: perlu keputusan manual (pelari baru, atau ganti link pelari itu).';\n          var rep = el('button', '', 'Ganti link ' + d.name); rep.type = 'button';\n          rep.addEventListener('click', function () { if (confirm('Ganti link \"' + d.name + '\" dengan link baru ini? Jejak lama tetap tersimpan.')) adminOp({ op: 'approvePending', id: p.id, replaceId: d.id }); });\n          repSlot.appendChild(rep);\n        } else if (p.named === false) { warn.hidden = false; warn.textContent = '⚠ Nama tidak dikenali dari email: isi namanya lalu Terima.'; }\n      }\n      evSelEl.addEventListener('change', refresh);\n      refresh();\n      box.appendChild(card);\n    });\n  }\n  var EVOPS = { addRunner: 1, importRunners: 1, addRoute: 1, removeRoute: 1, setPrimary: 1, endEvent: 1 }; // operasi yang menyasar event yang sedang ditampilkan\n  async function adminOp(body) {\n    try {\n      if (EVOPS[body.op] && body.eventId === undefined && eventInfo) body.eventId = eventInfo.id;\n      var res = await api('/api/admin', body);\n      if (res && ((body.op === 'startEvent' && res.id) || (body.op === 'approvePending' && body.newEventName && res.eventId))) { selEventId = res.id || res.eventId; saveSel(); autoFitDone = false; } // tampilkan event yang baru dibuat\n      await loadConfig();\n      return res;\n    } catch (e) { toast(e.message); return null; }\n  }\n  function editRunner(r) {\n    var name = prompt('Nama pelari:', r.name);\n    if (name === null) return;\n    var url = prompt('Link live track (kosongkan = tidak diubah):', r.url || '');\n    var body = { op: 'updateRunner', id: r.id, name: name };\n    if (url && url.trim() && url.trim() !== r.url) body.url = url.trim();\n    adminOp(body);\n  }\n\n  function updateAuthUI() {\n    $('who').textContent = isAdmin ? 'Mode admin' : 'Tamu (hanya melihat)';\n    $('logout').hidden = !isAdmin;\n    $('authbox').hidden = !isAdmin;            // tamu tidak melihat apa pun soal login\n    $('login').hidden = !(ON_ADMIN_PATH && !isAdmin); // form login hanya terbuka di /admin atau /login\n    if (ON_ADMIN_PATH && isAdmin && adminLoaded) location.replace('/');\n    $('add').hidden = !isAdmin;\n    $('io').hidden = !isAdmin;\n    $('pend').hidden = !isAdmin;\n    $('gpx-admin').hidden = !routesEditable();\n    $('interval-wrap').hidden = !isAdmin; $('cfast-wrap').hidden = !isAdmin;\n    $('pause').hidden = !isAdmin;\n    $('gpx').hidden = !isAdmin;\n    if (!isAdmin && paused) { paused = false; $('pause').textContent = 'Jeda'; }\n  }\n\n  // ---- Isi respons mentah dari Garmin/COROS dibaca di sini (browser), bukan di Worker ----\n  // ---- Data dari server (server yang mengambil dari Garmin/COROS; browser hanya membaca) ----\n  var liveEventId = null, tracksLoading = false;\n  async function loadTracks(eid) {\n    if (tracksLoading) return;\n    tracksLoading = true;\n    try {\n      var d = await api('/api/tracks' + (eid ? '?event=' + encodeURIComponent(eid) : ''));\n      var tr = d.tracks || {};\n      runners.forEach(function (r) {\n        var a = tr[r.id] || [];\n        r.points = a.map(function (q) { return { t: q[0] * 1000, lat: q[1], lon: q[2] }; });\n        r.drawKey = null;\n      });\n      liveEventId = d.event ? d.event.id : null;\n      return d;\n    } catch (e) { toast('Gagal memuat jejak: ' + e.message); }\n    finally { tracksLoading = false; }\n  }\n  async function pollLive() {\n    if (viewing) return;\n    try {\n      var d = await api('/api/live');\n      if (d.cfgVer && d.cfgVer > cfgVer) loadConfig(); // ada perubahan di server: baru sekarang config diambil\n      var prevSel = selEventId;\n      activeList = d.events || activeList; pickSel();\n      if (selEventId !== prevSel) { liveEventId = '__none__'; autoFitDone = false; await loadConfig(); return; } // event yang ditampilkan berakhir/berganti\n      var evId = eventInfo ? eventInfo.id : null;\n      if (evId !== liveEventId || runners.some(function (r) { return r.needTracks; })) { await loadTracks(evId); runners.forEach(function (r) { r.needTracks = false; }); }\n      var rs = d.runners || {};\n      runners.forEach(function (r) {\n        var x = rs[r.id];\n        if (!x) { r.status = 'waiting'; r.message = eventInfo ? 'Menunggu data pertama' : 'Belum ada event berjalan'; r.last = null; return; }\n        r.status = x.status; r.message = x.message || ''; r.src = x.src; r.note = x.note || '';\n        r.fetchedAt = x.fetchedAt; r.count = x.count; r.km = x.km || 0; r.last = x.last; r.pace = x.pace || null;\n        if (x.last) pushPoint(r, x.last);\n        draw(r);\n      });\n      if (effInterval() !== curEff) schedule();\n      var had = autoFitDone;\n      render(); renderEvent();\n      if (autoFit && !had && runners.some(function (r) { return r.points.length; })) { autoFitDone = true; fitAll(); }\n    } catch (e) {\n      runners.forEach(function (r) { if (r.status === 'live') { r.message = 'Tidak bisa menghubungi server'; } });\n    }\n  }\n  var autoFitDone = false;\n\n  function schedule() {\n    clearInterval(timer);\n    curEff = effInterval();\n    timer = setInterval(function () {\n      if (!noIdle && !idle && Date.now() - lastAct > IDLE_MS) { idle = true; toast('Pembaruan otomatis dihentikan (tidak ada aktivitas). Sentuh layar untuk melanjutkan.'); }\n      if (!paused && !document.hidden && !viewing && !idle) pollLive();\n    }, curEff * 1000);\n  }\n  function touchAct() { // interaksi pengguna: lanjutkan polling bila sempat berhenti\n    lastAct = Date.now();\n    if (idle) { idle = false; pollLive(); loadConfig(); }\n  }\n  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'focus'].forEach(function (ev) { window.addEventListener(ev, touchAct, { passive: true }); });\n  document.addEventListener('visibilitychange', function () { if (!document.hidden) touchAct(); });\n\n  // ---- Event & arsip ----\n  function fmtDT(t) { return t ? new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-'; }\n  function hms(ms) {\n    ms = Math.max(0, Math.floor(ms / 1000));\n    var h = Math.floor(ms / 3600), m = Math.floor((ms % 3600) / 60), s = ms % 60;\n    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;\n  }\n  var clockReload = false, lastActiveCount = -1;\n  function tickClock() {\n    var c = document.getElementById('ev-clock');\n    if (!c || !eventInfo || viewing) return;\n    var now = Date.now();\n    if (eventInfo.status === 'scheduled') {\n      c.textContent = 'Mulai dalam ' + hms(eventInfo.startAt - now) + (eventInfo.endAt ? ' · selesai otomatis ' + fmtDT(eventInfo.endAt) : '');\n      if (now >= eventInfo.startAt && !clockReload) { clockReload = true; setTimeout(function () { clockReload = false; loadConfig(); }, 3000); } // server memulai event sesuai jadwal\n    } else if (eventInfo.status === 'running') {\n      c.textContent = 'Berjalan ' + hms(now - eventInfo.startedAt) + (eventInfo.endAt ? ' · sisa ' + hms(eventInfo.endAt - now) + ' (selesai otomatis ' + fmtDT(eventInfo.endAt) + ')' : '');\n      if (eventInfo.endAt && now >= eventInfo.endAt + 5000 && !clockReload) { clockReload = true; setTimeout(function () { clockReload = false; loadConfig(); }, 5000); }\n    }\n  }\n  setInterval(tickClock, 1000);\n  function renderEvent() {\n    var line = $('evline'); line.textContent = '';\n    var running = eventInfo && eventInfo.status === 'running';\n    var scheduled = eventInfo && eventInfo.status === 'scheduled';\n    if (viewing) {\n      var ev = eventList.filter(function (e) { return e.id === viewing; })[0];\n      line.appendChild(el('b', null, 'Arsip: ' + (ev ? ev.name : '')));\n      line.appendChild(document.createTextNode(ev ? ' · ' + fmtDT(ev.startedAt) + ' – ' + fmtDT(ev.endedAt) : ''));\n    } else if (!eventInfo) {\n      line.appendChild(document.createTextNode(isAdmin ? 'Belum ada event. Isi nama event lalu Mulai supaya server mulai merekam jejak.' : 'Belum ada event berjalan.'));\n    } else if (running) {\n      var b = el('b', 'running', '● ' + eventInfo.name); line.appendChild(b);\n      line.appendChild(document.createTextNode(' · mulai ' + fmtDT(eventInfo.startedAt)));\n      var clk = el('div', null, ''); clk.id = 'ev-clock'; line.appendChild(clk);\n    } else if (scheduled) {\n      line.appendChild(el('b', null, '⏱ ' + eventInfo.name));\n      line.appendChild(document.createTextNode(' · terjadwal ' + fmtDT(eventInfo.startAt)));\n      var clk2 = el('div', null, ''); clk2.id = 'ev-clock'; line.appendChild(clk2);\n    } else {\n      line.appendChild(el('b', null, eventInfo.name));\n      line.appendChild(document.createTextNode(' · selesai ' + fmtDT(eventInfo.endedAt) + ' · jejak tersimpan'));\n    }\n    $('ev-new').hidden = !(isAdmin && !viewing);\n    syncEditForm();\n    if (activeList.length === 0 && lastActiveCount !== 0) $('ev-new').open = true; // belum ada event aktif: form dibuka\n    lastActiveCount = activeList.length;\n    var sw = $('ev-sel-wrap'); sw.hidden = activeList.length < 2 || !!viewing;\n    var swSig = activeList.map(function (e) { return e.id + e.name + e.status; }).join('|') + '#' + selEventId;\n    if (!sw.hidden && sw.dataset.sig !== swSig) {\n      sw.dataset.sig = swSig; var se = $('ev-sel'); se.textContent = '';\n      activeList.forEach(function (e) { var o = el('option', null, (e.status === 'running' ? '● ' : '⏱ ') + e.name); o.value = e.id; se.appendChild(o); });\n      se.value = selEventId;\n    }\n    $('ev-end').hidden = !(isAdmin && !viewing && (running || scheduled));\n    var multi = activeList.length > 1 && eventInfo; // beberapa event aktif: sebut nama event yang disasar tombol\n    $('ev-end').textContent = (scheduled ? 'Batalkan jadwal' : 'Akhiri event') + (multi ? ' \"' + eventInfo.name + '\"' : '');\n    var addBtn = document.querySelector('#add button[type=submit]');\n    if (addBtn) addBtn.textContent = multi ? 'Tambah pelari ke \"' + eventInfo.name + '\"' : 'Tambah pelari';\n    var tgt = autoTargetEv();\n    var tgtGpx = tgt && gpxOn && evRoutesMap[tgt.id] && (evRoutesMap[tgt.id].routes || []).length > 0;\n    $('pend-hint').textContent = tgt\n      ? 'Terima otomatis hanya ke SATU event: \"' + tgt.name + '\" (event lain tidak ikut menerima). ' + (tgtGpx ? 'Event itu punya rute GPX: lokasi pelari baru dicek, di luar rute (>1,5 km) dihapus tanpa riwayat. ' : '') + 'Nama mirip pelari di event itu atau tidak dikenali tetap menunggu keputusan Anda. Terima manual: pilih event tujuannya di tiap kartu.'\n      : (autoEventId === 'off' ? 'Terima otomatis dimatikan: semua permintaan menunggu keputusan manual.' : 'Tidak ada event berjalan: permintaan menunggu keputusan manual.');\n    var aw = $('auto-wrap'); aw.hidden = !(isAdmin && activeList.length);\n    var aSig = activeList.map(function (e) { return e.id + e.name + e.status; }).join('|') + '#' + autoEventId;\n    if (!aw.hidden && aw.dataset.sig !== aSig) {\n      aw.dataset.sig = aSig; var as = $('auto-sel'); as.textContent = '';\n      var oa = el('option', null, 'Otomatis (event berjalan tertua)'); oa.value = ''; as.appendChild(oa);\n      activeList.filter(function (e) { return e.status === 'running'; }).forEach(function (e) { var o = el('option', null, e.name); o.value = e.id; as.appendChild(o); });\n      var oo = el('option', null, 'Nonaktif (semua manual)'); oo.value = 'off'; as.appendChild(oo);\n      as.value = autoEventId;\n      if (as.value !== autoEventId) as.value = '';\n    }\n    tickClock();\n    renderRoutes();\n    $('ev-back').hidden = !viewing;\n    $('ev-del').hidden = !(isAdmin && viewing);\n    $('arch').hidden = !viewing;\n    if (viewing) {\n      var tot = 0, far = null;\n      runners.forEach(function (r) { tot += r.km || 0; if (!far || r.km > far.km) far = r; });\n      $('arch-sum').textContent = runners.length + ' pelari · total ' + tot.toFixed(1) + ' km' + (far ? ' · terjauh: ' + far.name + ' (' + far.km.toFixed(1) + ' km)' : '');\n      $('ev-export').hidden = !isAdmin;\n      var xr = $('ex-runner'), keep = xr.value; xr.textContent = '';\n      runners.forEach(function (r) { var o = el('option', null, r.name); o.value = r.id; xr.appendChild(o); });\n      if (keep) xr.value = keep;\n    }\n    var pick = $('ev-pick');\n    $('ev-pick-wrap').hidden = !eventList.length || !!viewing;\n    pick.textContent = '';\n    var o0 = el('option', null, 'Pilih event…'); o0.value = ''; pick.appendChild(o0);\n    eventList.forEach(function (e) { var o = el('option', null, e.name + ' (' + fmtDT(e.endedAt) + ')'); o.value = e.id; pick.appendChild(o); });\n  }\n  async function enterArchive(eid) {\n    try {\n      var d = await api('/api/tracks?event=' + encodeURIComponent(eid));\n      if (!d.event) { toast('Event tidak ditemukan'); return; }\n      runners.forEach(eraseRunner);\n      viewing = eid;\n      var snap = d.event.runners || [];\n      runners = snap.map(function (c, i) {\n        var r = { id: c.id, name: c.name, color: c.color, order: i, status: 'ended', message: 'Arsip event', km: c.km || 0, last: c.last || null,\n          count: 0, points: [], trail: true, sum: { firstT: c.firstT, lastT: c.lastT, hourly: c.hourly || [] } };\n        r.points = (d.tracks[c.id] || []).map(function (q) { return { t: q[0] * 1000, lat: q[1], lon: q[2] }; });\n        return r;\n      });\n      routeMeta = d.routes || [];\n      syncRoutes(gpxOn ? routeMeta : [], gpxOn ? (d.primary || null) : null);\n      stopReplay(); replayT = null; tMin = Infinity; tMax = 0;\n      runners.forEach(function (r) {\n        if (r.points.length) { tMin = Math.min(tMin, r.points[0].t); tMax = Math.max(tMax, r.points[r.points.length - 1].t); }\n      });\n      if (tMin === Infinity) tMin = 0;\n      $('rp-slider').value = '1000'; $('rp-clock').textContent = 'Akhir event';\n      runners.forEach(draw);\n      autoFit = true; fitAll();\n      try { history.replaceState(null, '', '?event=' + encodeURIComponent(eid)); } catch (e) { /* abaikan */ }\n      renderEvent(); render();\n    } catch (e) { toast(e.message); }\n  }\n  async function leaveArchive() {\n    stopReplay(); replayT = null;\n    try { history.replaceState(null, '', location.pathname); } catch (e) { /* abaikan */ }\n    runners.forEach(eraseRunner);\n    runners = []; viewing = null; liveEventId = '__none__'; autoFitDone = false;\n    await loadConfig();\n  }\n  $('rp-play').addEventListener('click', playReplay);\n  $('rp-slider').addEventListener('input', function () { stopReplay(); setReplay(+this.value / 1000); });\n  $('ev-link').addEventListener('click', function () {\n    var url = location.origin + '/?event=' + encodeURIComponent(viewing);\n    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('Link disalin'); }, function () { prompt('Salin link:', url); });\n    else prompt('Salin link:', url);\n  });\n  async function download(runner, fmt) {\n    try {\n      var res = await fetch('/api/export?event=' + encodeURIComponent(viewing) + '&runner=' + encodeURIComponent(runner) + '&fmt=' + fmt, { headers: { Authorization: 'Bearer ' + auth.token } });\n      if (!res.ok) { var e = null; try { e = (await res.json()).error; } catch (x) { /* abaikan */ } throw new Error(e || 'HTTP ' + res.status); }\n      var blob = await res.blob();\n      var m = (res.headers.get('Content-Disposition') || '').match(/filename=\"([^\"]+)\"/);\n      var a = document.createElement('a');\n      a.href = URL.createObjectURL(blob); a.download = m ? m[1] : 'ekspor.' + fmt;\n      document.body.appendChild(a); a.click(); a.remove();\n      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);\n    } catch (e) { toast('Gagal mengekspor: ' + e.message); }\n  }\n  $('ex-go').addEventListener('click', function () { download($('ex-runner').value, $('ex-fmt').value); });\n  $('ex-all').addEventListener('click', function () { download('all', 'json'); });\n  $('ev-sel').addEventListener('change', async function () {\n    selEventId = this.value; saveSel(); autoFitDone = false; liveEventId = '__none__';\n    await loadConfig();\n  });\n  $('auto-sel').addEventListener('change', function () { adminOp({ op: 'setSettings', autoEventId: this.value }); });\n  $('ev-pick').addEventListener('change', function () { if (this.value) enterArchive(this.value); });\n  $('ev-back').addEventListener('click', leaveArchive);\n  $('ev-del').addEventListener('click', async function () {\n    var ev = eventList.filter(function (e) { return e.id === viewing; })[0];\n    if (!confirm('Hapus arsip \"' + (ev ? ev.name : '') + '\" beserta semua jejaknya? Ini tidak bisa dibatalkan.')) return;\n    var id = viewing;\n    await leaveArchive();\n    await adminOp({ op: 'deleteEvent', id: id });\n  });\n  $('event-start').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    var name = $('ev-name').value.trim();\n    if (!name) { toast('Isi nama event'); return; }\n    var body = { op: 'startEvent', name: name };\n    var sa = $('ev-start-at').value, ea = $('ev-end-at').value;\n    if (sa) body.startAt = new Date(sa).getTime();\n    if (ea) body.endAt = new Date(ea).getTime();\n    var gin = $('ev-gpx'), gfiles = Array.prototype.slice.call(gin.files || []);\n    for (var gi = 0; gi < gfiles.length; gi++) { // periksa GPX dulu supaya event tidak dibuat bila file rusak\n      try { parseGpx(await gfiles[gi].text(), gfiles[gi].name); } catch (e) { toast(gfiles[gi].name + ': ' + e.message); return; }\n    }\n    var r = await adminOp(body);\n    if (r) {\n      $('ev-name').value = ''; $('ev-start-at').value = ''; $('ev-end-at').value = ''; autoFitDone = false;\n      if (r.scheduled) toast('Event dijadwalkan; server memulai otomatis');\n      if (gfiles.length) await uploadGpx(gfiles);\n      gin.value = '';\n    }\n  });\n  $('mail-btn').addEventListener('click', function () { adminOp({ op: 'setSettings', emailScript: !mailOn }); });\n  function toLocalInput(ms) {\n    if (!ms) return '';\n    var d = new Date(ms), z = function (n) { return (n < 10 ? '0' : '') + n; };\n    return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + 'T' + z(d.getHours()) + ':' + z(d.getMinutes());\n  }\n  var editFor = '';\n  function syncEditForm() {\n    var box = $('ev-edit-box');\n    var can = isAdmin && !viewing && !!eventInfo && (eventInfo.status === 'running' || eventInfo.status === 'scheduled');\n    box.hidden = !can;\n    if (!can) { editFor = ''; return; }\n    var sig = eventInfo.id + '|' + eventInfo.status;\n    if (editFor === sig) return; // jangan menimpa isian yang sedang diketik saat polling\n    editFor = sig;\n    $('ee-name').value = eventInfo.name;\n    var sched = eventInfo.status === 'scheduled';\n    $('ee-start-wrap').hidden = !sched;\n    $('ee-start-at').value = sched ? toLocalInput(eventInfo.startAt) : '';\n    $('ee-end-at').value = toLocalInput(eventInfo.endAt);\n    $('ee-gpx').value = '';\n  }\n  $('event-edit').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    if (!eventInfo) return;\n    var name = $('ee-name').value.trim();\n    if (!name) { toast('Isi nama event'); return; }\n    var body = { op: 'updateEvent', id: eventInfo.id, name: name };\n    if (eventInfo.status === 'scheduled') { var sa = $('ee-start-at').value; body.startAt = sa ? new Date(sa).getTime() : 0; }\n    var ea = $('ee-end-at').value; body.endAt = ea ? new Date(ea).getTime() : 0;\n    var gin = $('ee-gpx'), gfiles = Array.prototype.slice.call(gin.files || []);\n    for (var gi = 0; gi < gfiles.length; gi++) {\n      try { parseGpx(await gfiles[gi].text(), gfiles[gi].name); } catch (e) { toast(gfiles[gi].name + ': ' + e.message); return; }\n    }\n    var r = await adminOp(body);\n    if (r) {\n      toast('Event diperbarui' + (r.started ? ' dan dimulai' : ''));\n      if (gfiles.length) await uploadGpx(gfiles);\n      gin.value = ''; editFor = ''; syncEditForm();\n    }\n  });\n  $('ev-end').addEventListener('click', function () {\n    var sch = eventInfo && eventInfo.status === 'scheduled';\n    if (confirm(sch ? 'Batalkan jadwal event \"' + eventInfo.name + '\"?' : 'Akhiri event \"' + (eventInfo ? eventInfo.name : '') + '\"? Jejak akan diarsipkan dan perekaman berhenti.')) adminOp({ op: 'endEvent' });\n  });\n\n  // ---- Login ----\n  $('logout').addEventListener('click', function () { logout(); loadConfig(); });\n  $('login').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    try {\n      var t = await api('/api/login', { user: $('lg-user').value, pass: $('lg-pass').value });\n      auth = { token: t.token, exp: t.exp }; saveAuth();\n      $('lg-pass').value = '';\n      await loadConfig();\n      toast(isAdmin ? 'Login berhasil' : 'Login gagal');\n      if (isAdmin && ON_ADMIN_PATH) location.replace('/');\n    } catch (e) { toast(e.message); }\n  });\n\n  // ---- Tambah pelari (admin) ----\n  $('add').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    var url = $('url').value.trim(), name = $('name').value.trim();\n    if (!url) return;\n    var res = await adminOp({ op: 'addRunner', name: name, url: url, color: randomColor() });\n    if (res) { $('url').value = ''; $('name').value = ''; }\n  });\n\n  // ---- Impor / ekspor JSON (admin) ----\n  function ioMsg(text, bad) { var m = $('iomsg'); m.textContent = text; m.style.color = bad ? '#b42318' : ''; }\n  function exportJSON() {\n    return JSON.stringify({\n      version: 1, exportedAt: new Date().toISOString(),\n      runners: runners.map(function (r) { return { name: r.name, url: r.url, color: r.color }; })\n    }, null, 2);\n  }\n  function parseImport(text) {\n    var d = JSON.parse(text);\n    var arr = Array.isArray(d) ? d : (d && (d.runners || d.pelari || d.items)) || [];\n    if (!Array.isArray(arr)) throw new Error('Format tidak dikenali');\n    return arr.map(function (x) {\n      if (typeof x === 'string') return { url: x };\n      if (!x || typeof x !== 'object') return {};\n      return { name: x.name || x.nama, url: x.url || x.link, color: x.color || x.warna };\n    });\n  }\n  async function importText(text) {\n    var items;\n    try { items = parseImport(text); } catch (e) { ioMsg('JSON tidak valid: ' + e.message, true); return; }\n    items.forEach(function (it) { if (!/^#[0-9a-f]{6}$/i.test(it.color || '')) it.color = randomColor(); });\n    var res = await adminOp({ op: 'importRunners', items: items });\n    if (!res) return;\n    var msg = res.added + ' pelari ditambahkan';\n    if (res.dup) msg += ', ' + res.dup + ' sudah ada';\n    if (res.bad) msg += ', ' + res.bad + ' dilewati (link tidak valid)';\n    ioMsg(msg, res.added === 0 && (res.bad || res.dup));\n  }\n  $('imp-text').addEventListener('click', function () {\n    var t = $('json').value.trim();\n    if (!t) { ioMsg('Tempel JSON dulu di kotak teks', true); return; }\n    importText(t);\n  });\n  $('imp-file').addEventListener('click', function () { $('file').click(); });\n  $('file').addEventListener('change', function () {\n    var f = this.files && this.files[0], input = this;\n    if (!f) return;\n    var rd = new FileReader();\n    rd.onload = function () { $('json').value = rd.result; importText(String(rd.result)); input.value = ''; };\n    rd.onerror = function () { ioMsg('Gagal membaca file', true); };\n    rd.readAsText(f);\n  });\n  $('exp-file').addEventListener('click', function () {\n    var text = exportJSON();\n    $('json').value = text;\n    try {\n      var a = document.createElement('a');\n      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));\n      a.download = 'pelari-livetrack.json';\n      document.body.appendChild(a); a.click(); a.remove();\n      ioMsg(runners.length + ' pelari diekspor');\n    } catch (e) { ioMsg('Unduhan diblokir, salin JSON dari kotak teks', true); }\n  });\n  $('exp-copy').addEventListener('click', function () {\n    var text = exportJSON();\n    $('json').value = text;\n    if (navigator.clipboard && navigator.clipboard.writeText) {\n      navigator.clipboard.writeText(text).then(function () { ioMsg('JSON disalin'); },\n        function () { ioMsg('Tidak bisa menyalin otomatis, salin dari kotak teks', true); });\n    } else { ioMsg('Salin manual dari kotak teks', true); }\n  });\n\n  // ---- Unggah GPX (admin): dibaca di browser, dijarangkan, lalu disimpan di server agar semua orang bisa melihat ----\n  function parseGpx(text, fname) {\n    var doc = new DOMParser().parseFromString(text, 'application/xml');\n    if (doc.getElementsByTagName('parsererror').length) throw new Error('File GPX tidak valid');\n    function readPts(parent, tag) {\n      var out = [], els = parent.getElementsByTagName(tag);\n      for (var i = 0; i < els.length; i++) {\n        var la = parseFloat(els[i].getAttribute('lat')), lo = parseFloat(els[i].getAttribute('lon'));\n        if (isFinite(la) && isFinite(lo)) out.push([la, lo]);\n      }\n      return out;\n    }\n    var segs = [], trks = doc.getElementsByTagName('trk'), i, j;\n    for (i = 0; i < trks.length; i++) {\n      var ss = trks[i].getElementsByTagName('trkseg');\n      for (j = 0; j < ss.length; j++) { var p = readPts(ss[j], 'trkpt'); if (p.length > 1) segs.push(p); }\n    }\n    if (!segs.length) {\n      var rtes = doc.getElementsByTagName('rte');\n      for (i = 0; i < rtes.length; i++) { var q = readPts(rtes[i], 'rtept'); if (q.length > 1) segs.push(q); }\n    }\n    if (!segs.length) throw new Error('Tidak ada jalur (trk/rte) di file GPX');\n    var km = 0, total = 0;\n    segs.forEach(function (s) {\n      total += s.length;\n      for (var k = 1; k < s.length; k++) km += hav({ lat: s[k - 1][0], lon: s[k - 1][1] }, { lat: s[k][0], lon: s[k][1] });\n    });\n    var step = Math.max(1, Math.ceil(total / 2500));\n    segs = segs.map(function (s) {\n      var o = s.filter(function (_, k) { return k % step === 0; });\n      if (o[o.length - 1] !== s[s.length - 1]) o.push(s[s.length - 1]);\n      return o;\n    });\n    var holder = trks[0] || doc.getElementsByTagName('rte')[0] || doc.documentElement;\n    var nm = holder.getElementsByTagName('name')[0];\n    var name = (nm && nm.textContent.trim()) || fname.replace(/\\.[^.]+$/, '');\n    var wpts = [], wels = doc.getElementsByTagName('wpt');\n    for (i = 0; i < wels.length && wpts.length < 200; i++) {\n      var la = parseFloat(wels[i].getAttribute('lat')), lo = parseFloat(wels[i].getAttribute('lon'));\n      var wn = wels[i].getElementsByTagName('name')[0];\n      if (isFinite(la) && isFinite(lo)) wpts.push({ lat: la, lon: lo, name: wn ? wn.textContent.trim() : '' });\n    }\n    return { name: name, km: km / 1000, segs: segs, wpts: wpts, color: randomColor() };\n  }\n  async function uploadGpx(files) {\n    for (var i = 0; i < files.length; i++) {\n      var f = files[i];\n      if (f.size > 20 * 1024 * 1024) { toast(f.name + ': file terlalu besar (maks 20 MB)'); continue; }\n      try {\n        var rt = parseGpx(await f.text(), f.name);\n        var res = await adminOp({ op: 'addRoute', route: rt });\n        if (res) {\n          toast('Rute \"' + rt.name + '\" (' + rt.km.toFixed(1) + ' km) disimpan');\n          var nr = routes.filter(function (x) { return x.id === res.id; })[0];\n          if (nr && nr.segs) zoomRoute(nr); else if (res.id) zoomRouteId = res.id; // peta langsung menuju rute baru\n        }\n      } catch (e) { toast(f.name + ': ' + e.message); }\n    }\n    $('gpx').open = true;\n  }\n\n  // ---- Panel, interval, lokasi saya ----\n  $('toggle').addEventListener('click', function () {\n    var app = $('app');\n    var only = app.classList.toggle('maponly');\n    this.textContent = only ? 'Tampilkan panel' : 'Sembunyikan panel';\n    this.title = only ? 'Tampilkan daftar pelari' : 'Tampilkan hanya peta';\n    setTimeout(function () { map.invalidateSize(); }, 50);\n  });\n  $('coros-fast').addEventListener('change', function () { adminOp({ op: 'setSettings', corosFast: this.checked }); });\n  $('gpx-use').addEventListener('change', function () { adminOp({ op: 'setSettings', useGpx: this.checked }); });\n  $('interval').addEventListener('change', function () { adminOp({ op: 'setSettings', interval: +$('interval').value }); });\n  $('fit').addEventListener('click', fitAll);\n  $('pause').addEventListener('click', function () {\n    paused = !paused; this.textContent = paused ? 'Lanjut' : 'Jeda';\n  });\n  map.on('dragstart', function () { autoFit = false; });\n\n  // Lokasi saya: titik biru + lingkaran akurasi, terus diperbarui selama tombol aktif.\n  var locWatch = null, locMarker = null, locCircle = null, locLL = null, locFirst = true, locBtn = null;\n  function locStop() {\n    if (locWatch !== null) navigator.geolocation.clearWatch(locWatch);\n    locWatch = null; locFirst = true;\n    if (locBtn) locBtn.className = 'locbtn';\n  }\n  function onLoc(p) {\n    locLL = [p.coords.latitude, p.coords.longitude];\n    var acc = Math.min(p.coords.accuracy || 0, 2000);\n    if (!locMarker) {\n      locMarker = L.marker(locLL, { interactive: false, keyboard: false, zIndexOffset: -500,\n        icon: L.divIcon({ className: '', html: '<div class=\"me\"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map);\n      locCircle = L.circle(locLL, { radius: acc, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);\n    } else {\n      locMarker.setLatLng(locLL); locCircle.setLatLng(locLL); locCircle.setRadius(acc);\n    }\n    locBtn.className = 'locbtn active';\n    if (locFirst) { locFirst = false; map.setView(locLL, Math.max(map.getZoom(), 16)); }\n  }\n  function onLocErr(e) {\n    var msg = e.code === 1 ? 'Izin lokasi ditolak. Aktifkan lokasi untuk situs ini di pengaturan browser.' :\n      e.code === 3 ? 'Waktu habis saat mencari lokasi. Coba lagi di tempat terbuka.' : 'Lokasi tidak tersedia.';\n    if (!window.isSecureContext) msg = 'Lokasi hanya bisa dipakai lewat HTTPS.';\n    toast(msg);\n    if (e.code === 1 || !locMarker) locStop();\n  }\n  function locate() {\n    if (!navigator.geolocation) { toast('Browser ini tidak mendukung lokasi.'); return; }\n    autoFit = false;\n    if (locWatch === null) {\n      locFirst = true; locBtn.className = 'locbtn busy';\n      locWatch = navigator.geolocation.watchPosition(onLoc, onLocErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });\n    } else if (locLL) {\n      map.setView(locLL, Math.max(map.getZoom(), 16));\n    }\n  }\n  var LocCtl = L.Control.extend({\n    options: { position: 'bottomright' },\n    onAdd: function () {\n      var wrap = L.DomUtil.create('div', 'leaflet-control locwrap');\n      var b = L.DomUtil.create('button', 'locbtn', wrap);\n      b.type = 'button'; b.title = 'Lokasi saya'; b.setAttribute('aria-label', 'Lokasi saya');\n      b.innerHTML = '<svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"><circle cx=\"12\" cy=\"12\" r=\"6.5\"/><circle cx=\"12\" cy=\"12\" r=\"2\" fill=\"currentColor\"/><path d=\"M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4\"/></svg>';\n      L.DomEvent.disableClickPropagation(wrap);\n      b.addEventListener('click', locate);\n      locBtn = b;\n      return wrap;\n    }\n  });\n  new LocCtl().addTo(map);\n\n  // ---- Urutan pelari di peta (hanya bila event memakai GPX dan ada pelari di jalur): tombol tampil/sembunyi, panel agak transparan ----\n  var ordShow = (function () { try { var v = localStorage.getItem('ltm.ord.v1'); if (v !== null) return v === '1'; } catch (e) { /* abaikan */ } return window.innerWidth >= 700; })();\n  var ordWrap = null, ordBtn = null, ordPanel = null;\n  var OrdCtl = L.Control.extend({\n    options: { position: 'topright' },\n    onAdd: function () {\n      ordWrap = L.DomUtil.create('div', 'leaflet-control ordwrap');\n      ordBtn = L.DomUtil.create('button', 'ordbtn', ordWrap);\n      ordBtn.type = 'button'; ordBtn.setAttribute('aria-label', 'Urutan pelari');\n      ordPanel = L.DomUtil.create('div', 'ordpanel', ordWrap);\n      L.DomEvent.disableClickPropagation(ordWrap);\n      L.DomEvent.disableScrollPropagation(ordWrap);\n      ordBtn.addEventListener('click', function () {\n        ordShow = !ordShow;\n        try { localStorage.setItem('ltm.ord.v1', ordShow ? '1' : '0'); } catch (e) { /* abaikan */ }\n        renderOrder();\n      });\n      ordWrap.style.display = 'none';\n      return ordWrap;\n    }\n  });\n  new OrdCtl().addTo(map);\n  function renderOrder() {\n    if (!ordWrap) return;\n    var rt = (gpxOn && !viewing) ? primaryRoute() : null;\n    var on = rt ? ranked().filter(function (r) { return r.prog && r.prog.off <= ROUTE_OFF; }) : [];\n    if (!on.length) { ordWrap.style.display = 'none'; return; }   // tanpa GPX / tidak ada pelari di jalur: tombol disembunyikan\n    ordWrap.style.display = '';\n    ordBtn.textContent = ordShow ? '🏁 Sembunyikan urutan' : '🏁 Urutan (' + on.length + ')';\n    ordPanel.style.display = ordShow ? '' : 'none';\n    if (!ordShow) return;\n    ordPanel.textContent = '';\n    ordPanel.appendChild(el('div', 'ordhead', 'Urutan di rute ' + (rt.name || '') + (rt.km > 0 ? ' · ' + rt.km.toFixed(1) + ' km' : '')));\n    on.forEach(function (r, i) {\n      var row = el('div', 'ordrow');\n      row.appendChild(el('span', 'rank', '#' + (i + 1)));\n      var d = el('span', 'dot'); d.style.background = r.color; row.appendChild(d);\n      row.appendChild(el('span', 'nm', (r.name || 'Pelari') + (isStale(r) ? ' ⚠' : '')));\n      row.appendChild(el('span', 'km', (r.prog.along / 1000).toFixed(1) + ' km'));\n      row.addEventListener('click', function () { var l = lastOf(r); if (l) map.setView([l.lat, l.lon], Math.max(map.getZoom(), 15)); });\n      ordPanel.appendChild(row);\n    });\n  }\n\n  updateAuthUI();\n  if (ON_ADMIN_PATH) setTimeout(function () { if (!$('login').hidden) $('lg-user').focus(); }, 50);\n  render(); renderRoutes();\n  loadConfig().then(function () {\n    var qe = null;\n    try { qe = new URLSearchParams(location.search).get('event'); } catch (e) { /* abaikan */ }\n    if (qe && eventList.some(function (e) { return e.id === qe; })) enterArchive(qe);\n  });\n  schedule();\n  // Config biasa dimuat ulang hanya saat versinya naik (lihat pollLive). Cadangan tiap 10 menit (mis. token admin kedaluwarsa).\n  setInterval(function () { if (!document.hidden && !idle) loadConfig(); }, 600000);\n  // Penanda \"diam\" tetap akurat walau polling dijeda/jarang: cek tiap 30 dtk, gambar ulang hanya bila himpunan pelari diam berubah.\n  var staleKey = '';\n  setInterval(function () {\n    var k = runners.filter(isStale).map(function (r) { return r.id; }).join(',');\n    if (k === staleKey) return;\n    staleKey = k; runners.forEach(dimMarker); render();\n  }, 30000);\n})();\n</script>\n</body>\n</html>\n";

const ALLOWED_HOST = /(^|\.)(garmin\.com|coros\.com)$/i;
const MAX_SUBREQ = 48;
const UA = 'Mozilla/5.0 (compatible; livetrack-map/1.0)';

function hostAllowed(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && ALLOWED_HOST.test(x.hostname); } catch { return false; }
}
function detect(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    if (h.endsWith('garmin.com')) return 'garmin';
    if (h.endsWith('coros.com')) return 'coros';
  } catch { /* abaikan */ }
  return null;
}

async function fetchUp(url, ctx, headers) {
  for (let hop = 0; hop <= 5; hop++) {
    if (!hostAllowed(url)) throw new Error('Host tidak diizinkan');
    if (++ctx.n > MAX_SUBREQ) throw new Error('Terlalu banyak subrequest');
    const res = await fetch(url, {
      redirect: 'manual',
      headers: Object.assign({ 'User-Agent': UA, Accept: 'application/json, text/html;q=0.8, */*;q=0.5' }, headers || {}),
      signal: AbortSignal.timeout(15000),
    });
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      if (res.body) res.body.cancel();
      url = new URL(loc, url).toString();
      continue;
    }
    return res;
  }
  throw new Error('Terlalu banyak redirect');
}

// LiveTrack baru (aplikasi Next.js): API butuh token CSRF dari halaman utama (meta csrf-token) + cookie-nya,
// dikirim sebagai header Livetrack-Csrf-Token. Token dipakai ulang 10 menit; diambil ulang bila ditolak 403.
// (Berdasarkan klien LiveTrack pihak ketiga; belum diuji dengan link asli.)
let CSRF = null; // { token, cookie, at }
const GARMIN = 'https://livetrack.garmin.com';

async function readHead(res, max) {
  if (!res.body) return '';
  const reader = res.body.getReader(); const dec = new TextDecoder();
  let text = '';
  while (text.length < max) {
    const { done, value } = await reader.read();
    if (done) break;
    text += dec.decode(value, { stream: true });
  }
  reader.cancel();
  return text;
}

async function loadCsrf(ctx) {
  const res = await fetchUp(GARMIN + '/', ctx);
  const cookies = (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((c) => c.split(';')[0]).join('; ');
  const html = await readHead(res, 200000);
  const m = html.match(/<meta[^>]+name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']csrf-token["']/i);
  if (!m) throw new Error('Token CSRF Garmin tidak ditemukan (HTTP ' + res.status + ')');
  CSRF = { token: m[1], cookie: cookies, at: Date.now() };
  return CSRF;
}
function getCsrf(ctx, force) {
  if (ctx.csrfP) return ctx.csrfP;
  if (!force && CSRF && Date.now() - CSRF.at < 600000) return Promise.resolve(CSRF);
  ctx.csrfP = loadCsrf(ctx).finally(() => { ctx.csrfP = null; });
  return ctx.csrfP;
}
function csrfHeaders(c, pageUrl) {
  const h = { 'Livetrack-Csrf-Token': c.token, Accept: 'application/json', Referer: pageUrl };
  if (c.cookie) h.Cookie = c.cookie;
  return h;
}
function garminIds(url) {
  const sid = (url.match(/\/session\/([\w.-]+)/) || [])[1];
  const token = (url.match(/\/token\/([\w.-]+)/) || [])[1];
  if (!sid || !token) throw new Error('Link Garmin tidak dikenali (harus berbentuk /session/.../token/...)');
  return { sid, token };
}
function trackUrl(sid, token, begin) {
  return `${GARMIN}/api/sessions/${sid}/track-points/common?token=${encodeURIComponent(token)}` + (begin ? '&begin=' + encodeURIComponent(begin) : '');
}

// begin: nilai waktu titik terakhir persis seperti dikirim Garmin (string kosong = ambil semua).
async function upstream(url, begin, ctx) {
  const src = detect(url);
  if (!src || !hostAllowed(url)) throw new Error('Hanya link livetrack.garmin.com atau s.coros.com yang didukung');
  if (src === 'garmin') {
    const { sid, token } = garminIds(url);
    const api = trackUrl(sid, token, begin);
    let c = await getCsrf(ctx, false);
    let res = await fetchUp(api, ctx, csrfHeaders(c, url));
    if (res.status === 403) {
      if (res.body) res.body.cancel();
      c = await getCsrf(ctx, true);
      res = await fetchUp(api, ctx, csrfHeaders(c, url));
    }
    return res;
  }
  return fetchUp(url, ctx);
}

function jsonRes(obj, status) {
  return new Response(typeof obj === 'string' ? obj : JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}
const fail = (msg, status) => jsonRes({ error: msg }, status || 400);

// ---------------- COROS ----------------
// Alur (diamati dari tautan asli): s.coros.com/<kode> --302--> faq.coros.com/share/safety?id=<id>&key=<key>&regionId=<n>
// halaman itu memanggil https://fastflow.coros.com/sos/location/query?id=&key= -> JSON {result:'0000', data:{name, expired,
// sosStatus, updateTimestamp, locationFileList:[{url,size}], mergeFileUrl, mergeFileSize}}; titik lokasi ada di file .gz (S3).
// Isi file .gz BELUM pernah dilihat; LTParse.extractFromText mencoba beberapa format. Cek lewat /api/debug?url=<link> (admin).
const COROS_API = 'https://fastflow.coros.com/sos/location/query';
const COROS_FILE_HOST = /^coros-[\w-]+\.s3[\w.-]*\.amazonaws\.com$/i;
const COROS_MAX_FILES = 6;
const fileKey = (u) => String(u).split('?')[0];

async function corosShare(url, ctx) {
  let u = new URL(url);
  for (let hop = 0; hop < 4 && !(u.hostname === 'faq.coros.com' && u.searchParams.get('key')); hop++) {
    if (!hostAllowed(u.toString())) throw new Error('Host tidak diizinkan');
    if (++ctx.n > MAX_SUBREQ) throw new Error('Terlalu banyak subrequest');
    const res = await fetch(u.toString(), { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
    const loc = res.headers.get('location');
    if (res.body) res.body.cancel();
    if (res.status === 404 || res.status === 410) { const e = new Error('Sesi COROS berakhir atau tidak ditemukan'); e.ended = true; throw e; }
    if (!(res.status >= 300 && res.status < 400 && loc)) break;
    u = new URL(loc, u);
  }
  const id = (u.searchParams.get('id') || '').replace(/ /g, '+'), key = u.searchParams.get('key'); // id base64: '+' tidak boleh berubah jadi spasi
  if (!id || !key) throw new Error('Link COROS tidak menuju halaman pelacakan (id/key tidak ditemukan)');
  return { id, key, region: u.searchParams.get('regionId') || '' };
}
async function corosQuery(sh, ctx) {
  const api = COROS_API + '?id=' + encodeURIComponent(sh.id) + '&key=' + encodeURIComponent(sh.key);
  const res = await fetchUp(api, ctx, { Accept: 'application/json' });
  const text = await res.text();
  if (res.status === 404 || res.status === 410) { const e = new Error('Sesi COROS berakhir'); e.ended = true; throw e; }
  if (res.status >= 400) throw new Error('COROS merespons HTTP ' + res.status);
  let j; try { j = JSON.parse(text); } catch (e) { throw new Error('Respons COROS bukan JSON'); }
  if (j.result && j.result !== '0000') throw new Error('COROS: ' + (j.message || j.result));
  return j.data || {};
}
function corosFiles(d) {
  const out = [];
  (Array.isArray(d.locationFileList) ? d.locationFileList : []).forEach((f) => {
    const url = typeof f === 'string' ? f : (f && (f.url || f.fileUrl || f.locationFileUrl)) || Object.values(f || {}).find((v) => typeof v === 'string' && /^https:/.test(v));
    if (url) out.push({ url, size: (f && (f.size || f.fileSize)) || 0 });
  });
  return out.sort((a, b) => fileKey(a.url) < fileKey(b.url) ? -1 : 1);
}
async function corosFileBytes(url, ctx) {
  const u = new URL(url);
  if (u.protocol !== 'https:' || !COROS_FILE_HOST.test(u.hostname)) throw new Error('Host file lokasi COROS tidak dikenal');
  if (++ctx.n > MAX_SUBREQ) throw new Error('Terlalu banyak subrequest');
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { headers: { 'User-Agent': UA }, cache: 'no-store', signal: AbortSignal.timeout(15000) }); // ?t= seperti web COROS: file terbuka terus bertambah
  if (!res.ok) { if (res.body) res.body.cancel(); throw new Error('File lokasi COROS HTTP ' + res.status); }
  if (+res.headers.get('content-length') > 5e6) { if (res.body) res.body.cancel(); throw new Error('File lokasi COROS terlalu besar'); }
  return new Uint8Array(await res.arrayBuffer());
}
async function bytesToText(buf) {
  if (buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b) {
    const ab = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return new TextDecoder().decode(ab);
  }
  return new TextDecoder().decode(buf); // sudah dibuka otomatis oleh fetch (Content-Encoding: gzip) atau memang teks
}
const hexHead = (buf, n) => [...buf.slice(0, n)].map((b) => b.toString(16).padStart(2, '0')).join(' ');

// ---------------- Login admin ----------------
// User: admin. Password: "admin" + jam(hh) + tanggal(dd) + bulan(mm) menurut WIB (UTC+7), mis. 20 Nov pukul 06.xx -> admin062011.
// Jam sebelumnya juga diterima agar tidak gagal saat pergantian jam. Token sesi berlaku 24 jam, ditandatangani HMAC.
// Opsional: set variabel/secret AUTH_SECRET di Cloudflare supaya token tidak bisa dihitung dari pola password.
const enc = new TextEncoder();
async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function passFor(ts) {
  const d = new Date(ts + 7 * 3600000);
  const p = (n) => String(n).padStart(2, '0');
  return 'admin' + p(d.getUTCHours()) + p(d.getUTCDate()) + p(d.getUTCMonth() + 1);
}
function safeEq(a, b) {
  a = String(a); b = String(b);
  let x = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) x |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return x === 0;
}
const keyFor = (env, iat) => (env && env.AUTH_SECRET) || 'k:' + passFor(iat);
async function login(env, user, pass) {
  if (String(user || '').trim().toLowerCase() !== 'admin') return null;
  const now = Date.now();
  if (![now, now - 3600000].some((ts) => safeEq(String(pass || '').trim(), passFor(ts)))) return null;
  const exp = now + 24 * 3600000;
  const payload = now + '.' + exp;
  return { token: payload + '.' + (await hmacHex(keyFor(env, now), payload)), exp };
}
async function isAdmin(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer (\d+)\.(\d+)\.([0-9a-f]{64})$/);
  if (!m) return false;
  const iat = +m[1], exp = +m[2], now = Date.now();
  if (exp < now || exp - iat > 25 * 3600000 || iat > now + 60000) return false;
  return safeEq(m[3], await hmacHex(keyFor(env, iat), m[1] + '.' + m[2]));
}

// ---------------- Penyimpanan di server (Durable Object) ----------------
function storeStub(env) {
  if (!env || !env.STORE) throw new Error('Penyimpanan server belum aktif: binding STORE tidak ada. Pastikan wrangler.jsonc berisi durable_objects dan migrations (lihat panduan).');
  return env.STORE.get(env.STORE.idFromName('main'));
}
async function storeCall(env, body) {
  const r = await storeStub(env).fetch('https://store/', { method: 'POST', body: JSON.stringify(body) });
  const d = await r.json();
  if (d && d.error) throw new Error(d.error);
  return d;
}
let STATE = null; // cache 10 dtk di memori isolate: { at, data }
async function getState(env, force) {
  if (!force && STATE && Date.now() - STATE.at < 10000) return STATE.data;
  const data = await storeCall(env, { op: 'get' });
  STATE = { at: Date.now(), data };
  return data;
}

// Cache bersama untuk semua penonton (memori isolate; data biasa tanpa subrequest).
// fn mengembalikan [nilai, ttlMs]. Dibersihkan tiap ada perubahan admin.
const MEMO = new Map();
async function memo(key, fn) {
  const e = MEMO.get(key);
  if (e && e.exp > Date.now()) return e.val;
  const [val, ttl] = await fn();
  if (MEMO.size > 100) MEMO.clear();
  MEMO.set(key, { val, exp: Date.now() + ttl });
  return val;
}

const OKCOLOR = /^#[0-9a-f]{6}$/i;
// Nama dianggap duplikat jika sama setelah dinormalkan, atau salah satunya memuat yang lain ("Rizal" ~ "Rizal Dwi Putra").
const normName = (n) => String(n || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '');
function sameName(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x)));
}
// Warna otomatis (sudut emas pada roda warna) supaya pelari yang diterima otomatis tetap mudah dibedakan.
function autoColor(n) {
  const h = (n * 137.508) % 360, s = 0.7, l = 0.45, a = s * Math.min(l, 1 - l);
  const f = (v) => { const k = (v + h / 30) % 12; return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1))); };
  const x = (v) => Math.round(255 * f(v)).toString(16).padStart(2, '0');
  return '#' + x(0) + x(8) + x(4);
}
function cleanName(n, fallback) { return String(n || '').trim().slice(0, 60) || fallback; }
function validRunnerUrl(u) {
  u = String(u || '').trim();
  if (u.length > 600 || !hostAllowed(u) || !detect(u)) return null;
  if (detect(u) === 'garmin' && !/\/session\/[\w.-]+\/token\/[\w.-]+/.test(u)) return null;
  // COROS: link pendek (s./live./t.coros.com/<kode>, dialihkan COROS ke bentuk panjang) atau bentuk panjangnya
  // (faq.coros.com/share/safety?id=...&key=...). Halaman coros.com lain ditolak.
  if (detect(u) === 'coros' && !/^https:\/\/(?:(?:s|live|t)\.coros\.com\/[\w-]{3,}|faq\.coros\.com\/share\/safety\?.*\bkey=)/i.test(u)) return null;
  return u;
}

// Tebak nama pelari dari email: subjek ("Rizal invited you to ...") lalu nama pengirim (kecuali akun otomatis Garmin/COROS).
function guessName(subject, fromName, email) {
  const c = String(subject || '').match(/location sharing from\s+(.{2,50}?)\s*$/i); // COROS: "Real-time location sharing from bayukarna"
  if (c) return cleanName(c[1], '');
  const w = String(subject || '').match(/^\s*Watch\s+(.{2,50}?)(?:['\u2019]s|['\u2019])\s+LiveTrack/i); // "Watch Rizal's LiveTrack"
  if (w) return cleanName(w[1], '');
  const m = String(subject || '').match(/^\s*(.{2,50}?)\s+(?:has\s+)?(?:invited you|wants you|sent you|shared|is sharing|mengundang|membagikan)/i);
  if (m) return cleanName(m[1], '');
  const f = String(fromName || '').trim();
  if (f && !/garmin|coros|no-?reply|notification|livetrack/i.test(f)) return cleanName(f, '');
  const local = String(email || '').split('@')[0];
  if (local && !/no-?reply|notification|livetrack|garmin|coros/i.test(local)) return cleanName(local, '');
  return '';
}

// ---------------- Pengumpul data di server ----------------
const FLUSH_AT = 40;          // titik baru ditampung di baris 'live' sampai sebanyak ini, baru ditulis ke penyimpanan (hemat penulisan)
const CHUNK_MAX = 500;        // titik per baris penyimpanan jejak
const SAVE_IDLE_MS = 30000;   // tanpa perubahan, baris 'live' ditulis paling sering tiap ini
const COROS_QUERY_MS = 30000; // web COROS memanggil 'query' tiap ±30 dtk; file terbuka cukup diunduh ulang di antaranya
const COROS_FAST = 5;          // detik: interval khusus pelari COROS bila admin mengaktifkan
const PER_TICK = 40;          // maks pelari per putaran (batas 50 subrequest)
const POOL = 6;               // unduhan paralel (batas 6 koneksi keluar)
const MAX_SEND = 700;         // titik per pelari yang dikirim ke penonton (garis diringkas)
const ck = (eid, rid, n) => 'trk:' + eid + ':' + rid + ':' + String(n).padStart(5, '0');

function hav(la1, lo1, la2, lo2) {
  const R = 6371000, r = Math.PI / 180;
  const a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
// Jarak terdekat (meter) titik ke garis rute. Proyeksi lokal (cukup akurat untuk jarak ratusan meter sampai beberapa km).
function distToRoute(segs, lat, lon) {
  const M = 111320, k = Math.cos(lat * Math.PI / 180);
  let best = Infinity;
  for (const seg of segs) {
    for (let i = 1; i < seg.length; i++) {
      const ax = (seg[i - 1][1] - lon) * k * M, ay = (seg[i - 1][0] - lat) * M;
      const bx = (seg[i][1] - lon) * k * M, by = (seg[i][0] - lat) * M;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0;
      const d = Math.hypot(ax + t * dx, ay + t * dy);
      if (d < best) best = d;
    }
  }
  return best;
}
// Rute GPX milik EVENT: disimpan di 'routes:<eventId>' dan 'primary:<eventId>' (event tidak wajib punya rute).
// Migrasi satu kali: rute global lama (kunci 'routes'/'primary') diambil alih oleh event yang sedang berjalan.
async function eventRoutes(s, ev) {
  if (!ev) return { routes: [], primary: null };
  let routes = await s.get('routes:' + ev.id);
  if (routes === undefined) {
    const legacy = await s.get('routes');
    if (legacy && legacy.length && (ev.status === 'running' || ev.status === 'scheduled')) {
      routes = legacy; await s.put('routes:' + ev.id, legacy);
      const lp = await s.get('primary'); if (lp) await s.put('primary:' + ev.id, lp);
      await s.delete('routes'); await s.delete('primary');
    } else routes = [];
  }
  let primary = (await s.get('primary:' + ev.id)) || null;
  if (!routes.some((r) => r.id === primary)) primary = routes.length ? routes[0].id : null;
  return { routes, primary };
}
// ---------------- Banyak event aktif ----------------
// 'evs' = daftar event aktif (scheduled/running). Event selesai pindah ke arsip ('ev:<id>' + daftar 'events'). Tiap pelari punya `eventId`
// (null = belum punya event; akan diambil alih event berikutnya yang dibuat). Migrasi satu kali dari kunci tunggal 'event'.
async function loadEvs(s) {
  let evs = await s.get('evs');
  if (evs === undefined) {
    const old = await s.get('event');
    evs = old && (old.status === 'running' || old.status === 'scheduled') ? [old] : [];
    await s.put('evs', evs);
    if (old !== undefined) await s.delete('event');
  }
  return evs;
}
async function loadRunners(s, evs) {
  const rs = (await s.get('runners')) || [];
  let ch = false;
  for (const r of rs) if (r.eventId === undefined) { r.eventId = evs[0] ? evs[0].id : null; ch = true; }
  if (ch) await s.put('runners', rs);
  return rs;
}
// Event tujuan terima-otomatis: SATU event saja. 'off' = dimatikan; pilihan admin bila event itu berjalan; selain itu event berjalan tertua.
function autoTarget(evs, settings) {
  const running = evs.filter((e) => e.status === 'running');
  const sel = settings && settings.autoEventId;
  if (sel === 'off') return { ev: null, why: 'terima-otomatis dimatikan admin' };
  if (sel) { const e = running.find((x) => x.id === sel); if (e) return { ev: e }; }
  if (!running.length) return { ev: null, why: 'tidak ada event berjalan' };
  running.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return { ev: running[0] };
}
// Terima-otomatis butuh rute GPX? false (default): event berjalan SELALU menerima otomatis; bila event punya rute GPX, lokasi pelari baru
// tetap dicek (verifyNew). true: tanpa rute GPX antrean menunggu admin (perilaku commit 0ea55b2, penyebab "tidak mau terima otomatis").
const AUTO_NEEDS_GPX = false;
const MAX_ACTIVE_EVENTS = 10;   // event yang boleh aktif (berjalan/terjadwal) bersamaan
const QLOG_MAX = 150;       // jumlah baris log antrean yang disimpan (admin melihatnya di panel "Log antrean")
const ACCEPT_M = 1500;      // pelari hasil terima-otomatis harus berada sejauh ini dari rute GPX event (sama dengan OFF_CLEAR_M); selain itu dihapus
const OFF_ALERT_M = 2000;   // peringatan jika pelari lebih jauh dari ini dari rute acuan
const OFF_CLEAR_M = 1500;   // dianggap kembali ke jalur jika lebih dekat dari ini (hysteresis; mencegah peringatan berulang)
const OFF_CONFIRM = 2;      // butuh 2 pengecekan berturut-turut dengan titik baru (cegah lonjakan GPS)
async function pool(tasks, n) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) { const t = tasks[i++]; try { await t(); } catch (e) { /* tiap tugas menangani error sendiri */ } }
  }));
}
const newRs = () => ({ status: 'waiting', message: '', tail: [], cum: 0, count: 0, begin: '', noBegin: false, zero: 0, nextAt: 0, fetchedAt: 0, lastT: 0, last: null, cn: 0, cl: 0 });
// Tanda tangan isi baris 'live' tanpa bagian yang berubah tiap putaran (fetchedAt, cQAt, updatedAt, savedAt).
const liveSig = (live) => JSON.stringify(live.runners, (k, v) => (k === 'fetchedAt' || k === 'cQAt') ? undefined : v);
const kmOf = (x) => ((x.last && x.last[6] > 0 ? x.last[6] : x.cum) / 1000);
// Script Google email otomatis: menyala selama ada minimal satu event berstatus 'running' (jadwal mulai sudah lewat),
// mati sendiri begitu semua event selesai/dibatalkan/belum mulai. Tidak ada saklar manual.
const emailAuto = (list) => (list || []).some((e) => e && e.status === 'running');
// Saklar manual (toggle) menimpa mode otomatis, tetapi hanya selama status otomatis belum berubah:
// begitu event mulai/selesai (status otomatis berganti), penimpaan kedaluwarsa dan mode otomatis berlaku lagi.
const emailOn = (settings, list) => {
  const auto = emailAuto(list), o = settings && settings.emailOverride;
  return o && o.base === auto ? !!o.val : auto;
};
const pubEvent = (ev) => ev ? { id: ev.id, name: ev.name, status: ev.status, startedAt: ev.startedAt || null, startAt: ev.startAt || null, endAt: ev.endAt || null, endedAt: ev.endedAt || null } : null;
function lastObj(a) { return a ? { t: a[0], lat: a[1], lon: a[2], alt: a[3], hr: a[4], speed: a[5], dist: a[6] } : null; }
function thin(arr, max) {
  if (arr.length <= max) return arr;
  const step = Math.ceil(arr.length / max), out = [];
  for (let i = 0; i < arr.length; i += step) out.push(arr[i]);
  if (out[out.length - 1] !== arr[arr.length - 1]) out.push(arr[arr.length - 1]);
  return out;
}

// Tambah satu titik baru ke status pelari + hitung statistik pace SENDIRI dari waktu & jarak titik (COROS tidak mengirim kecepatan,
// Garmin kadang kosong). Jarak = jarak perangkat bila ada (seperti kmOf), kalau tidak jarak haversine; selalu naik monoton.
// Pace rata-rata memakai waktu bergerak (selang <= 120 dtk dan >= 0,5 m/s); lap = tiap 1 km (waktu lewat diinterpolasi).
function addPoint(x, p) {
  const prev = x.last, pT = x.lastT;
  if (prev) x.cum += hav(prev[1], prev[2], p.lat, p.lon);
  x.last = [p.t, +p.lat.toFixed(6), +p.lon.toFixed(6), p.alt, p.hr, p.speed, p.dist];
  x.tail.push(x.last);
  x.lastT = p.t;
  const d = Math.max(x.pd || 0, p.dist > 0 ? p.dist : x.cum);
  if (x.t0 === undefined) { // titik pertama (atau baris lama sebelum fitur ini): statistik mulai dari sini
    x.t0 = p.t; x.pd = d; x.mov = 0; x.laps = []; x.lapT = p.t; x.lapN = Math.floor(d / 1000); x.win = [[p.t, d]];
    return;
  }
  const dt = (p.t - pT) / 1000, ds = d - x.pd;
  if (dt > 0 && dt <= 120 && ds / dt >= 0.5) x.mov += dt;
  while (d >= (x.lapN + 1) * 1000 && ds > 0) {
    const target = (x.lapN + 1) * 1000;
    const tc = pT + ((target - x.pd) / ds) * (p.t - pT);
    x.laps.push(Math.round((tc - x.lapT) / 1000));
    x.lapT = tc; x.lapN++;
  }
  if (x.laps.length > 120) x.laps = x.laps.slice(-120);
  x.win.push([p.t, d]); if (x.win.length > 12) x.win.shift();
  x.pd = d;
}
// Ringkasan pace untuk penonton (detik per km): avg = rata-rata (waktu bergerak), cur = ±1 menit terakhir, lapLast/lapNow = lap 1 km terakhir / yang berjalan.
function paceOf(x) {
  if (x.t0 === undefined || !x.last) return null;
  const o = { lapN: x.lapN, laps: (x.laps || []).slice(-8) };
  const km = x.pd / 1000;
  if (km >= 0.1 && x.mov > 30) o.avg = Math.round(x.mov / km);
  if (o.laps.length) o.lapLast = o.laps[o.laps.length - 1];
  const ld = x.pd - x.lapN * 1000;
  if (ld >= 100) o.lapNow = Math.round((x.last[0] - x.lapT) / ld);
  const w = x.win || [];
  if (w.length >= 2) {
    const a = w.find((q) => w[w.length - 1][0] - q[0] <= 90000) || w[0], b = w[w.length - 1];
    const sp = b[0] > a[0] ? ((b[1] - a[1]) * 1000) / (b[0] - a[0]) : 0;
    if (b[0] - a[0] >= 15000 && sp >= 0.5) o.cur = Math.round(1000 / sp);
  }
  return o;
}

export class Store {
  constructor(state) { this.s = state.storage; this.mem = new Map(); this.sigs = new Map(); }

  // Baris 'live:<event>' disimpan juga di memori instance: fetchedAt/updatedAt tetap benar untuk penonton walau penulisan ke
  // penyimpanan dihemat (lihat saveLive). Semua akses ke baris ini HARUS lewat getLive/putLive/dropLive supaya memori tidak basi.
  async getLive(eid) {
    if (this.mem.has(eid)) return this.mem.get(eid);
    const live = await this.s.get('live:' + eid);
    if (!live) return { runners: {} }; // belum ada: jangan simpan di memori (event arsip/tidak dikenal)
    this.mem.set(eid, live); this.sigs.set(eid, liveSig(live));
    return live;
  }
  async putLive(eid, live) { // tulis paksa
    this.mem.set(eid, live); this.sigs.set(eid, liveSig(live));
    live.savedAt = Date.now();
    await this.s.put('live:' + eid, live);
  }
  // Tulis hanya bila ada perubahan berarti (titik baru, status, selesai, dll.); selain itu cukup tiap SAVE_IDLE_MS untuk fetchedAt/updatedAt.
  async saveLive(eid, live) {
    const sg = liveSig(live);
    if (sg !== this.sigs.get(eid) || Date.now() - (live.savedAt || 0) >= SAVE_IDLE_MS) await this.putLive(eid, live);
  }
  async dropLive(eid) { this.mem.delete(eid); this.sigs.delete(eid); await this.s.delete('live:' + eid); }

  async flush(eid, id, x) {
    if (!x.tail.length) return;
    const s = this.s;
    let n = x.cn || 0;
    const cur = x.cl ? ((await s.get(ck(eid, id, n))) || []) : [];
    let all = cur.concat(x.tail);
    while (all.length > CHUNK_MAX) { await s.put(ck(eid, id, n), all.slice(0, CHUNK_MAX)); all = all.slice(CHUNK_MAX); n++; }
    await s.put(ck(eid, id, n), all);
    x.cn = n; x.cl = all.length; x.tail = [];
  }

  // Ambil satu pelari dari sumbernya dan tambahkan titik barunya. Kebenaran data tidak bergantung pada parameter `begin`:
  // titik selalu disaring dengan waktu terakhir yang sudah tersimpan; begin hanya untuk menghemat unduhan.
  async pollOne(eid, run, x, ctx) {
    const now = Date.now();
    x.fetchedAt = now;
    x.src = detect(run.url);
    const verify = x.zero >= 8; // begin tidak memberi titik baru 8 kali berturut-turut: uji dengan unduhan penuh
    const begin = (!x.noBegin && !verify && x.lastT && x.begin) ? x.begin : '';
    if (x.src === 'coros') return this.pollCoros(eid, run, x, ctx, now);
    const label = x.src === 'garmin' ? 'Garmin' : 'COROS';
    let res, text;
    try { res = await upstream(run.url, begin, ctx); text = await res.text(); }
    catch (e) { x.status = 'error'; x.message = String((e && e.message) || e); return; }
    const code = res.status;
    if (code >= 400) {
      if (begin && (code === 400 || code === 422)) { x.noBegin = true; x.begin = ''; x.note = 'Garmin menolak parameter begin; memakai unduhan penuh tiap 5 menit.'; return; }
      if (code === 404 || code === 410) { x.status = 'ended'; x.message = 'Sesi berakhir atau tidak ditemukan'; return; }
      x.status = 'error'; x.message = label + ' merespons HTTP ' + code + (code === 403 ? ' (ditolak)' : ''); return;
    }
    let j = null;
    try { j = JSON.parse(text); } catch (e) { /* bukan JSON murni */ }
    if (!j && x.src === 'coros') j = LTParse.jsonFromHtml(text);
    if (!j) { x.status = 'error'; x.message = 'Respons ' + label + ' bukan JSON'; return; }
    let pts = [];
    if (x.src === 'garmin' && Array.isArray(j.trackPoints)) {
      for (const o of j.trackPoints) { const p = LTParse.normPoint(o); if (p) pts.push(p); }
    } else pts = LTParse.extractPoints(j);
    if (pts.some((p) => !p.t)) { // tanpa cap waktu (COROS): anggap satu cuplikan posisi sekarang
      const q = pts[pts.length - 1];
      const moved = !x.last || x.last[1] !== q.lat || x.last[2] !== q.lon;
      pts = moved ? [Object.assign({}, q, { t: now, traw: undefined })] : [];
    }
    pts.sort((a, b) => a.t - b.t);
    const looksFull = !!begin && x.count >= 20 && pts.length >= Math.max(20, x.count * 0.8);
    if (looksFull) { x.noBegin = true; x.note = 'Garmin mengirim seluruh riwayat; pelari ini diperbarui tiap 5 menit.'; }
    const fresh = pts.filter((p) => p.t > x.lastT);
    if (fresh.length) {
      if (verify) { x.noBegin = true; x.note = 'Parameter begin tidak andal; memakai unduhan penuh tiap 5 menit.'; }
      x.zero = 0;
    } else if (begin) x.zero++;
    else if (verify) x.zero = 0;
    for (const p of fresh) addPoint(x, p);
    x.count += fresh.length;
    if (pts.length) { const lt = pts[pts.length - 1].traw; if (lt !== undefined && lt !== null) x.begin = String(lt); }
    if (x.count) { x.status = 'live'; x.message = ''; }
    else if (x.src === 'coros') { x.status = 'unsupported'; x.message = 'Belum bisa membaca data dari link COROS ini.'; }
    else { x.status = 'waiting'; x.message = 'Belum ada titik GPS'; }
    if (x.src === 'garmin' && /"eventTypes"\s*:\s*\[[^\]]*"END"/.test(text)) { x.status = 'ended'; x.message = 'Aktivitas selesai'; }
    if ((looksFull || x.noBegin || !begin) && text.length > 300000) x.nextAt = now + 300000;
    if (x.tail.length >= FLUSH_AT || x.status === 'ended') await this.flush(eid, run.id, x);
  }

  async pollCoros(eid, run, x, ctx, now) {
    let pts = [];
    try {
      if (!x.cShare) x.cShare = await corosShare(run.url, ctx);
      let d, all;
      // Web COROS memanggil 'query' tiap ±30 dtk dan hanya mengunduh ulang file terbuka di antaranya. Ditiru di sini: bila query terakhir
      // < 30 dtk dan file terbuka diketahui, lewati query (hemat 1 subrequest per pelari per putaran). Query penuh tetap dilakukan
      // bila ada error (cQAt direset) agar chunk baru/URL baru ketahuan.
      if (x.cQAt && x.cOpen && now - x.cQAt < COROS_QUERY_MS && now >= x.cQAt) {
        all = [{ url: x.cOpen }];
      } else {
        try { d = await corosQuery(x.cShare, ctx); } catch (e) { if (!e.ended) x.cShare = null; throw e; } // id/key mungkin kedaluwarsa: ambil ulang dari link pendek
        x.cMeta = { name: d.name || '', sos: d.sosStatus, upd: d.updateTimestamp, exp: d.expired };
        if (d.expired) { x.status = 'ended'; x.message = 'Sesi COROS berakhir'; await this.flush(eid, run.id, x); return; }
        all = corosFiles(d);
        x.cQAt = now; x.cOpen = all.length ? all[all.length - 1].url : '';
      }
      const seen = new Set(x.cSeen || []);
      // File chunk TERBARU masih "terbuka": COROS terus menambah isinya (web COROS mengunduh ulang tiap ±5 dtk, ukurannya naik).
      // Jadi file terbaru dibaca ulang tiap putaran; titik lama disaring lewat lastT. File ditandai selesai (seen) hanya bila
      // diunduh saat sudah ada file yang lebih baru.
      const openKey = all.length ? fileKey(all[all.length - 1].url) : '';
      let list = all.filter((f) => !seen.has(fileKey(f.url)));
      if (!all.length && d && d.mergeFileUrl && d.mergeFileSize > 120 && !seen.has(fileKey(d.mergeFileUrl))) list = [{ url: d.mergeFileUrl }];
      let unknown = '';
      for (const f of list.slice(0, COROS_MAX_FILES)) {
        const buf = await corosFileBytes(f.url, ctx);
        const text = await bytesToText(buf);
        const got = LTParse.extractFromText(text);
        if (!got.length && buf.length > 0 && !/^\s*$/.test(text)) unknown = text.slice(0, 120).replace(/[^\x20-\x7e]/g, '?');
        pts = pts.concat(got);
        if ((got.length || !buf.length) && fileKey(f.url) !== openKey) seen.add(fileKey(f.url)); // selesai hanya jika bukan file terbaru; format belum dikenali: dicoba lagi
      }
      x.cSeen = [...seen].slice(-200);
      if (unknown) x.note = 'Format file lokasi COROS belum dikenali: ' + unknown;
      if (pts.some((p) => !p.t)) { // tanpa cap waktu: pakai waktu pembaruan terakhir dari COROS
        const q = pts[pts.length - 1];
        const moved = !x.last || x.last[1] !== q.lat || x.last[2] !== q.lon;
        pts = moved ? [Object.assign({}, q, { t: ((d && d.updateTimestamp) ? d.updateTimestamp * 1000 : now), traw: undefined })] : [];
      }
    } catch (e) {
      if (e && e.ended) { x.status = 'ended'; x.message = String(e.message); await this.flush(eid, run.id, x); return; }
      x.cQAt = 0; // error (mis. URL file kedaluwarsa): putaran berikutnya query penuh
      x.status = 'error'; x.message = String((e && e.message) || e); return;
    }
    pts.sort((a, b) => a.t - b.t);
    const fresh = pts.filter((p, i) => p.t > x.lastT && (i === 0 || p.t !== pts[i - 1].t));
    for (const p of fresh) addPoint(x, p);
    x.count += fresh.length;
    if (x.count) { x.status = 'live'; x.message = ''; if (!/belum dikenali/.test(x.note || '')) x.note = x.note || ''; else if (fresh.length) x.note = ''; }
    else if (x.note && /belum dikenali/.test(x.note)) { x.status = 'unsupported'; x.message = 'Format data COROS belum dikenali (admin: buka /api/debug?url=…).'; }
    else { x.status = 'waiting'; x.message = 'Belum ada titik GPS'; }
    if (x.tail.length >= FLUSH_AT) await this.flush(eid, run.id, x);
  }

  // Link pelari diganti: simpan jejak lama, mulai pembacaan baru untuk link baru.
  async resetLive(rid, eid) {
    const s = this.s;
    if (!eid) return;
    const live = await this.getLive(eid);
    if (live && live.runners[rid]) {
      await this.flush(eid, rid, live.runners[rid]);
      const nx = newRs(); nx.cn = (live.runners[rid].cn || 0) + 1;
      live.runners[rid] = nx;
      await this.putLive(eid, live);
    }
  }

  // Log antrean: ke console (Workers Logs / wrangler tail) dan ke penyimpanan ('qlog', terbaru di depan) untuk panel admin.
  // kind: masuk | duplikat | terima | tolak | auto | tunda | pangkas
  async qlog(kind, msg, extra) {
    try {
      console.log('[antrean] ' + kind + ' | ' + msg + (extra ? ' | ' + JSON.stringify(extra) : ''));
      const l = (await this.s.get('qlog')) || [];
      l.unshift({ t: Date.now(), k: kind, m: String(msg).slice(0, 200) });
      await this.s.put('qlog', l.slice(0, QLOG_MAX));
      await this.bumpCfg();
    } catch (e) { console.log('[antrean] gagal menulis log: ' + String((e && e.message) || e)); }
  }

  // Terima-otomatis: permintaan di antrean masuk ke SATU event saja (autoTarget): event pilihan admin, atau event berjalan tertua.
  // Event lain tidak pernah ikut menerima permintaan yang sama (satu permintaan -> satu pelari -> satu event).
  // Jika event tujuan punya rute GPX, lokasi pelari baru dicek (verifyNew). Yang perlu keputusan manual (nama mirip pelari di event tujuan,
  // nama tidak dikenali, tidak ada event tujuan) tetap di antrean dengan alasan di p.why; log hanya ditulis saat alasannya berubah.
  async autoApprove() {
    const s = this.s;
    const pending = (await s.get('pending')) || [];
    if (!pending.length) return 0;
    const evs = await loadEvs(s);
    const runners = await loadRunners(s, evs);
    const settings = (await s.get('settings')) || {};
    const { ev: target, why: noTarget } = autoTarget(evs, settings);
    const handled = (await s.get('handled')) || [];
    let hasRoute = false;
    if (target) hasRoute = settings.useGpx !== false && (await eventRoutes(s, target)).routes.length > 0;
    let blocked = noTarget || '';
    if (target && AUTO_NEEDS_GPX && !hasRoute) blocked = 'event tujuan tidak punya rute GPX';
    const key = blocked ? 'x:' + blocked + ':' + pending.length : '';
    if (blocked && this._blockLog !== key) { this._blockLog = key; await this.qlog('tunda', pending.length + ' permintaan menunggu admin: ' + blocked); }
    let n = 0, changed = false;
    const kept = [];
    for (const p of [...pending].reverse()) { // dari yang terlama
      const dups = {}; // nama mirip, per event aktif (dipakai UI saat memilih event tujuan)
      for (const e of evs) { const d = runners.find((r) => r.eventId === e.id && sameName(r.name, p.name)); if (d) dups[e.id] = { id: d.id, name: d.name }; }
      if (JSON.stringify(p.dups || {}) !== JSON.stringify(dups)) { p.dups = dups; changed = true; }
      let why = blocked;
      if (!why) {
        if (p.named === false) why = 'nama tidak dikenali dari email';
        else if (dups[target.id]) why = 'nama mirip pelari "' + dups[target.id].name + '" di event "' + target.name + '"';
        else if (runners.filter((r) => r.eventId === target.id).length >= 100) why = 'event "' + target.name + '" sudah 100 pelari';
        else if (runners.some((r) => r.url === p.url)) why = 'link sudah menjadi pelari';
      }
      if (!why) {
        const nr = { id: crypto.randomUUID().slice(0, 8), name: p.name, url: p.url, color: autoColor(runners.length), eventId: target.id };
        if (hasRoute) nr.chk = true; // lokasi dicek setelah titik pertama
        runners.push(nr);
        if (p.messageId) handled.push(p.messageId);
        n++; changed = true;
        await this.qlog('auto', 'DITERIMA otomatis ke event "' + target.name + '": "' + p.name + '" (' + (p.platform || '?') + (hasRoute ? ', lokasi akan dicek ke rute GPX' : ', tanpa cek GPX') + ')');
      } else {
        if (p.why !== why) { p.why = why; changed = true; if (!blocked) await this.qlog('tunda', 'MENUNGGU admin: "' + p.name + '" - ' + why); }
        kept.unshift(p);
      }
    }
    if (changed) {
      await s.put('runners', runners);
      await s.put('pending', kept);
      await s.put('handled', handled.slice(-500));
    }
    return n;
  }

  // Jadwalkan alarm berikutnya: yang paling awal dari semua event aktif (mulai terjadwal / putaran polling / waktu selesai).
  async rearm() {
    const s = this.s;
    const evs = await loadEvs(s);
    const cfg = (await s.get('settings')) || {};
    let interval = cfg.interval || 30;
    if (cfg.corosFast && interval > COROS_FAST) { // ada pelari COROS di event berjalan: putaran lebih rapat (Garmin disaring di collectAll)
      const runIds = new Set(evs.filter((e) => e.status === 'running').map((e) => e.id));
      if ((await loadRunners(s, evs)).some((r) => runIds.has(r.eventId) && detect(r.url) === 'coros')) interval = COROS_FAST;
    }
    const now = Date.now();
    let next = Infinity;
    for (const e of evs) {
      if (e.status === 'scheduled') next = Math.min(next, e.startAt);
      else if (e.status === 'running') { let n = now + interval * 1000; if (e.endAt && e.endAt < n) n = e.endAt; next = Math.min(next, n); }
    }
    if (next === Infinity) await s.deleteAlarm(); else await s.setAlarm(Math.max(next, now + 200));
  }

  // Peringatan keluar jalur: titik terbaru pelari > OFF_ALERT_M dari rute acuan (2 pengecekan berturut-turut) -> satu peringatan.
  // Peringatan menunggu di 'alerts' sampai diambil dan di-ack oleh Apps Script (yang mengirim email).
  async checkOff(ev, pairs) {
    const s = this.s;
    if (((await s.get('settings')) || {}).useGpx === false) return;
    const er = await eventRoutes(s, ev);
    const pid = er.primary;
    if (!pid) return;
    const rt = await s.get('route:' + pid);
    if (!rt || !rt.segs) return;
    const fresh = [];
    for (const [r, x] of pairs) {
      if (!x.last || x.last[0] === x.offT || x.status === 'ended') continue;
      x.offT = x.last[0];
      if (Date.now() - x.last[0] > 900000) continue; // titik basi (>15 menit): bukan alasan untuk alarm
      const d = distToRoute(rt.segs, x.last[1], x.last[2]);
      x.offD = Math.round(d);
      if (d > OFF_ALERT_M) {
        x.offN = (x.offN || 0) + 1;
        if (x.offN >= OFF_CONFIRM && !x.off) {
          x.off = true;
          fresh.push({ id: crypto.randomUUID().slice(0, 8), kind: 'offroute', at: Date.now(), runnerId: r.id, name: r.name, distM: Math.round(d), lat: x.last[1], lon: x.last[2], t: x.last[0], event: ev.name, route: (er.routes.find((q) => q.id === pid) || {}).name || '' });
        }
      } else if (d < OFF_CLEAR_M) { x.offN = 0; x.off = false; }
    }
    if (fresh.length) await s.put('alerts', fresh.concat((await s.get('alerts')) || []).slice(0, 100));
  }

  // Hapus pelari TANPA RIWAYAT: dari daftar, status live, dan semua titik jejaknya (tidak ada di arsip/ekspor).
  async dropRunner(ev, id) {
    const s = this.s;
    for (const k of (await s.list({ prefix: 'trk:' + ev.id + ':' + id + ':' })).keys()) await s.delete(k);
    const live = await this.getLive(ev.id);
    if (live && live.runners[id]) { delete live.runners[id]; await this.putLive(ev.id, live); }
  }

  // Pelari hasil terima-otomatis (milik event ini): setelah titik pertamanya ada, cek jaraknya ke rute GPX event.
  // Di dalam (<= ACCEPT_M) -> tetap; di luar -> langsung dihapus tanpa riwayat. Belum ada titik -> tunggu.
  async verifyNew(ev, runners, live) {
    const s = this.s;
    if (!runners.some((r) => r.chk && r.eventId === ev.id)) return;
    const er = await eventRoutes(s, ev);
    const useGpx = ((await s.get('settings')) || {}).useGpx !== false;
    const segs = [];
    if (useGpx) for (const m of er.routes) { const rt = await s.get('route:' + m.id); if (rt && rt.segs) segs.push(...rt.segs); }
    let changed = false;
    for (let i = runners.length - 1; i >= 0; i--) {
      const r = runners[i];
      if (!r.chk || r.eventId !== ev.id) continue;
      if (!segs.length) { delete r.chk; changed = true; continue; } // GPX hilang/dimatikan: tidak bisa dicek, jadikan pelari biasa
      const x = live.runners[r.id];
      if (!x || !x.last) continue;
      const dm = distToRoute(segs, x.last[1], x.last[2]);
      if (dm <= ACCEPT_M) { delete r.chk; changed = true; await this.qlog('auto', 'Lokasi OK: "' + r.name + '" ' + Math.round(dm) + ' m dari rute, dipertahankan (event "' + ev.name + '")'); }
      else { runners.splice(i, 1); delete live.runners[r.id]; await this.dropRunner(ev, r.id); changed = true; await this.qlog('tolak', 'DIHAPUS otomatis: "' + r.name + '" ' + Math.round(dm) + ' m dari rute GPX (batas ' + ACCEPT_M + ' m, event "' + ev.name + '")'); }
    }
    if (changed) await s.put('runners', runners);
  }

  // Satu putaran polling untuk SEMUA event berjalan. Batas subrequest (50) dibagi bersama: pelari yang paling lama belum diambil didahulukan.
  async collectAll(running) {
    const s = this.s;
    const runners = await loadRunners(s, await loadEvs(s));
    const now = Date.now();
    const cfg = (await s.get('settings')) || {};
    const gateMs = cfg.corosFast ? Math.max(0, (cfg.interval || 30) * 1000 - 1500) : 0;
    const lives = {}, cand = [];
    for (const ev of running) {
      const live = await this.getLive(ev.id);
      lives[ev.id] = live;
      for (const r of runners.filter((q) => q.eventId === ev.id)) {
        const x = live.runners[r.id] || (live.runners[r.id] = newRs());
        if (x.status === 'ended' || x.nextAt > now) continue;
        if (gateMs && detect(r.url) !== 'coros' && now - x.fetchedAt < gateMs) continue; // mode COROS cepat: Garmin tetap di interval umum
        cand.push([ev, r, x]);
      }
    }
    cand.sort((a, b) => a[2].fetchedAt - b[2].fetchedAt);
    const due = cand.slice(0, PER_TICK);
    const ctx = { n: 0 };
    await pool(due.map(([ev, r, x]) => () => this.pollOne(ev.id, r, x, ctx)), POOL);
    for (const ev of running) {
      const live = lives[ev.id];
      try { await this.checkOff(ev, due.filter((d) => d[0].id === ev.id).map((d) => [d[1], d[2]])); } catch (e) { await s.put('lastError', 'checkOff: ' + String((e && e.message) || e)); }
      try { await this.verifyNew(ev, runners, live); } catch (e) { await s.put('lastError', 'verifyNew: ' + String((e && e.message) || e)); }
      live.updatedAt = Date.now();
      await this.saveLive(ev.id, live);
    }
    for (const ev of running) { // event selesai bila semua pelarinya selesai
      const mine = runners.filter((r) => r.eventId === ev.id);
      if (mine.length && mine.every((r) => (lives[ev.id].runners[r.id] || {}).status === 'ended')) await this.finish(ev);
    }
  }

  // Akhiri satu event: arsipkan (snapshot pelari), hapus pelari event itu dari daftar live. Event lain tidak terpengaruh.
  async finish(ev) {
    const s = this.s;
    const live = await this.getLive(ev.id);
    for (const id of Object.keys(live.runners)) await this.flush(ev.id, id, live.runners[id]);
    await this.putLive(ev.id, live);
    const evs0 = await loadEvs(s);
    const all = await loadRunners(s, evs0);
    ev.runners = [];
    for (const r of all.filter((q) => q.eventId === ev.id && !q.chk)) {
      const x = live.runners[r.id] || newRs();
      const sm = await this.summarize(ev, r.id);
      ev.runners.push({ id: r.id, name: r.name, color: r.color, status: x.status, km: kmOf(x), last: lastObj(x.last), firstT: sm.firstT, lastT: sm.lastT, hourly: sm.hourly });
    }
    ev.status = 'finished'; ev.endedAt = Date.now();
    await s.put('evs', evs0.filter((e) => e.id !== ev.id));
    await s.put('runners', all.filter((q) => q.eventId !== ev.id));
    await s.put('ev:' + ev.id, ev);
    const events = (await s.get('events')) || [];
    if (!events.some((e) => e.id === ev.id)) events.unshift({ id: ev.id, name: ev.name, startedAt: ev.startedAt, endedAt: ev.endedAt, n: ev.runners.length });
    await s.put('events', events);
    await this.qlog('event', 'Event "' + ev.name + '" selesai & diarsipkan (' + ev.runners.length + ' pelari)');
    await this.rearm();
  }

  // Ringkasan per pelari: waktu pertama/terakhir dan jarak per jam sejak mulai event (dari titik tersimpan, satu pelari sekali baca).
  async summarize(ev, rid) {
    const hourly = []; let firstT = null, lastT = null, prev = null;
    for (const [, rows] of await this.s.list({ prefix: 'trk:' + ev.id + ':' + rid + ':' })) {
      for (const a of rows) {
        if (firstT === null) firstT = a[0];
        lastT = a[0];
        if (prev) {
          const h = Math.min(59, Math.max(0, Math.floor((a[0] - ev.startedAt) / 3600000)));
          while (hourly.length <= h) hourly.push(0);
          const d = hav(prev[1], prev[2], a[1], a[2]);
          if (d < 500) hourly[h] += d; // lompatan GPS tidak masuk akal diabaikan
        }
        prev = a;
      }
    }
    return { firstT, lastT, hourly: hourly.map((m) => +(m / 1000).toFixed(2)) };
  }

  async pointsOf(eid, rid) {
    const out = [];
    for (const [, rows] of await this.s.list({ prefix: 'trk:' + eid + ':' + rid + ':' })) for (const a of rows) out.push(a);
    const live = await this.getLive(eid);
    const x = live && live.runners[rid];
    if (x && x.tail) for (const a of x.tail) out.push(a);
    return out;
  }

  // Ekspor: gpx / csv per pelari, atau json untuk seluruh event (runner='all').
  async exportData(b) {
    const s = this.s;
    const evs = await loadEvs(s);
    const eid = String(b.event || (evs[0] && evs[0].id) || '');
    const ev = evs.find((e) => e.id === eid) || await s.get('ev:' + eid);
    if (!ev) return new Response(JSON.stringify({ error: 'Event tidak ditemukan' }), { status: 404 });
    const names = {};
    for (const r of (ev.runners || (await loadRunners(s, evs)).filter((q) => q.eventId === eid))) names[r.id] = r.name;
    const slug = (t) => String(t || 'x').replace(/[^\w.-]+/g, '_').slice(0, 40);
    const head = (type, ext, base) => ({ 'Content-Type': type + '; charset=utf-8', 'Content-Disposition': 'attachment; filename="' + base + '.' + ext + '"', 'Cache-Control': 'no-store' });
    const iso = (t) => new Date(t).toISOString();
    if (b.runner === 'all' || b.fmt === 'json') {
      const parts = ['{"event":' + JSON.stringify({ id: ev.id, name: ev.name, startedAt: ev.startedAt, endedAt: ev.endedAt || null }) + ',"fields":["t","lat","lon","alt","hr","speed","dist"],"runners":['];
      let first = true;
      const ids = b.runner === 'all' ? Object.keys(names) : [String(b.runner)];
      for (const rid of ids) {
        const pts = await this.pointsOf(eid, rid);
        parts.push((first ? '' : ',') + '{"id":' + JSON.stringify(rid) + ',"name":' + JSON.stringify(names[rid] || rid) + ',"points":' + JSON.stringify(pts) + '}');
        first = false;
      }
      parts.push(']}');
      return new Response(parts.join(''), { headers: head('application/json', 'json', slug(ev.name) + (b.runner === 'all' ? '' : '-' + slug(names[b.runner]))) });
    }
    const rid = String(b.runner || '');
    if (!names[rid]) return new Response(JSON.stringify({ error: 'Pelari tidak ditemukan' }), { status: 404 });
    const pts = await this.pointsOf(eid, rid);
    const base = slug(ev.name) + '-' + slug(names[rid]);
    if (b.fmt === 'csv') {
      const lines = ['waktu_utc,lat,lon,alt_m,hr_bpm,speed_mps,jarak_m'];
      for (const a of pts) lines.push([iso(a[0]), a[1], a[2], a[3] ?? '', a[4] ?? '', a[5] ?? '', a[6] ?? ''].join(','));
      return new Response(lines.join('\n'), { headers: head('text/csv', 'csv', base) });
    }
    const esc = (t) => String(t).replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
    const g = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="Live Track Map" xmlns="http://www.topografix.com/GPX/1/1">',
      '<metadata><name>' + esc(ev.name) + '</name></metadata>', '<trk><name>' + esc(names[rid]) + '</name><trkseg>'];
    for (const a of pts) g.push('<trkpt lat="' + a[1] + '" lon="' + a[2] + '">' + (a[3] != null ? '<ele>' + a[3] + '</ele>' : '') + '<time>' + iso(a[0]) + '</time></trkpt>');
    g.push('</trkseg></trk></gpx>');
    return new Response(g.join('\n'), { headers: head('application/gpx+xml', 'gpx', base) });
  }

  async markHandled(p) {
    if (!p || !p.messageId) return;
    const h = (await this.s.get('handled')) || [];
    h.push(p.messageId);
    await this.s.put('handled', h.slice(-500));
  }

  async alarm() {
    const s = this.s;
    const evs = await loadEvs(s);
    if (!evs.length) return;
    const now = Date.now();
    let started = false;
    for (const ev of evs) { // timer mulai
      if (ev.status === 'scheduled' && now >= ev.startAt) {
        ev.status = 'running'; ev.startedAt = now; started = true;
        await this.putLive(ev.id, { runners: {} });
        await this.qlog('event', 'Event terjadwal "' + ev.name + '" dimulai; script Google email menyala otomatis');
      }
    }
    if (started) { await s.put('evs', evs); await this.autoApprove(); }
    const running = evs.filter((e) => e.status === 'running');
    if (running.length) {
      try { await this.collectAll(running); } catch (e) { await s.put('lastError', String((e && e.message) || e) + ' @' + new Date().toISOString()); }
    }
    for (const e of await loadEvs(s)) { // timer selesai: satu putaran terakhir sudah dijalankan
      if (e.status === 'running' && e.endAt && Date.now() >= e.endAt) await this.finish(e);
    }
    await this.rearm();
  }
  // Nomor versi config: naik tiap ada perubahan yang memengaruhi /api/config (aksi admin, ingest/sync email, log antrean,
  // event mulai/selesai). Ikut di /api/live supaya browser memuat ulang config hanya bila versinya berubah.
  async bumpCfg() {
    const st = (await this.s.get('settings')) || {};
    st.cfgVer = Math.max(Date.now(), (st.cfgVer || 0) + 1); // selalu naik
    await this.s.put('settings', st);
  }
  async fetch(req) {
    const b = await req.clone().json();
    const res = await this.fetchOp(req);
    if (ADMIN_OPS.includes(b.op)) { // ingest/sync menaikkan versi lewat qlog hanya bila ada yang berubah (sync rutin tidak)
      let ok = true; try { ok = !(await res.clone().json() || {}).error; } catch (e) { /* abaikan */ }
      if (ok) await this.bumpCfg();
    }
    return res;
  }
  async fetchOp(req) {
    const b = await req.json();
    const s = this.s;
    const out = (o) => new Response(JSON.stringify(o === undefined ? null : o));
    const bad = (m) => out({ error: m });
    const evs = await loadEvs(s);
    const runners = await loadRunners(s, evs);
    const pending = (await s.get('pending')) || [];   // antrean link dari email, menunggu konfirmasi admin
    // Pilih event aktif: id eksplisit; tanpa id hanya bila tepat satu event aktif. must: wajib ada bila ada >1 event.
    const pickEv = (id, must) => {
      if (id) { const e = evs.find((x) => x.id === String(id)); return e ? { ev: e } : { err: 'Event tidak ditemukan atau sudah selesai' }; }
      if (evs.length === 1) return { ev: evs[0] };
      if (evs.length > 1 && must) return { err: 'Ada ' + evs.length + ' event aktif: pilih event tujuannya' };
      return { ev: null };
    };
    const inEv = (eid) => runners.filter((r) => r.eventId === eid).length;
    const routeCtx = async () => {
      const pe = pickEv(b.eventId, true);
      if (pe.err) return { err: pe.err };
      if (!pe.ev) return { err: 'Rute GPX diunggah untuk event (berjalan atau terjadwal). Buat event dulu; GPX bersifat opsional.' };
      const er = await eventRoutes(s, pe.ev);
      return { ev: pe.ev, routes: er.routes, primary: er.primary };
    };
    const settings = Object.assign({ interval: 30 }, (await s.get('settings')) || {});
    const newId = () => crypto.randomUUID().slice(0, 8);

    switch (b.op) {
      case 'get': {
        const evRoutes = {};
        for (const e of evs) evRoutes[e.id] = await eventRoutes(s, e);
        return out({ qlog: ((await s.get('qlog')) || []).slice(0, 60), runners, pending, evRoutes, settings, active: evs.map(pubEvent), events: (await s.get('events')) || [] });
      }
      case 'live': {
        const rs = {}; let upd = 0;
        for (const ev of evs) {
          if (ev.status !== 'running') continue;
          const live = await this.getLive(ev.id);
          for (const [id, x] of Object.entries(live.runners)) {
            rs[id] = { status: x.status, message: x.message, src: x.src, note: x.note || '', fetchedAt: x.fetchedAt, count: x.count, km: kmOf(x), last: lastObj(x.last), pace: paceOf(x) };
          }
          upd = Math.max(upd, live.updatedAt || 0);
        }
        return out({ events: evs.map(pubEvent), interval: settings.interval, runners: rs, updatedAt: upd, cfgVer: settings.cfgVer || 0 });
      }
      case 'tracks': {
        const eid = String(b.event || (evs[0] && evs[0].id) || '');
        const ev = evs.find((e) => e.id === eid) || await s.get('ev:' + eid);
        if (!ev) return out({ event: null, tracks: {} });
        const rows = await s.list({ prefix: 'trk:' + eid + ':' });
        const by = {};
        for (const [k, v] of rows) { const rid = k.split(':')[2]; (by[rid] = by[rid] || []).push(...v); }
        const live = await this.getLive(eid);
        for (const [rid, x] of Object.entries(live.runners)) if (x.tail && x.tail.length) (by[rid] = by[rid] || []).push(...x.tail);
        const tracks = {};
        for (const [rid, arr] of Object.entries(by)) tracks[rid] = thin(arr, MAX_SEND).map((a) => [Math.round(a[0] / 1000), a[1], a[2]]);
        const rr = await eventRoutes(s, ev);
        return out({ event: Object.assign(pubEvent(ev), { runners: ev.runners || null }), tracks, routes: rr.routes, primary: rr.primary });
      }
      case 'export': return this.exportData(b);
      case 'startEvent': {
        if (evs.length >= MAX_ACTIVE_EVENTS) return bad('Maksimal ' + MAX_ACTIVE_EVENTS + ' event aktif bersamaan');
        const name = cleanName(b.name, '');
        if (!name) return bad('Nama event wajib diisi');
        if (evs.some((e) => e.name.toLowerCase() === name.toLowerCase())) return bad('Sudah ada event aktif bernama "' + name + '"');
        const now = Date.now();
        const startAt = +b.startAt > 0 ? +b.startAt : 0;
        const endAt = +b.endAt > 0 ? +b.endAt : 0;
        if (endAt && endAt <= Math.max(now, startAt)) return bad('Waktu selesai harus setelah waktu mulai');
        if (endAt && endAt > now + 14 * 86400000) return bad('Waktu selesai terlalu jauh (maks 14 hari)');
        const id = newId();
        let adopted = 0;
        for (const r of runners) if (!r.eventId) { r.eventId = id; adopted++; } // pelari tanpa event diambil alih event baru
        if (adopted) await s.put('runners', runners);
        if (startAt > now + 5000) { // timer mulai: server menunggu sampai waktunya
          evs.push({ id, name, status: 'scheduled', startAt, endAt: endAt || null });
          await s.put('evs', evs);
          await this.qlog('event', 'Event "' + name + '" dijadwalkan ' + new Date(startAt).toISOString());
          await this.rearm();
          return out({ ok: true, id, scheduled: true });
        }
        evs.push({ id, name, status: 'running', startedAt: now, endAt: endAt || null });
        await s.put('evs', evs);
        await this.putLive(id, { runners: {} });
        await this.qlog('event', 'Event "' + name + '" dimulai (' + evs.filter((e) => e.status === 'running').length + ' event berjalan)');
        await this.autoApprove(); // event live: antrean yang menunggu langsung diproses
        await s.setAlarm(now + 500);
        return out({ ok: true, id });
      }
      case 'updateEvent': { // ubah event yang belum diarsipkan (terjadwal/berjalan): nama, waktu mulai (hanya terjadwal), waktu selesai
        const ev = evs.find((e) => e.id === String(b.id || ''));
        if (!ev) return bad('Event tidak ditemukan atau sudah diarsipkan');
        const now = Date.now();
        if (b.name !== undefined) {
          const nm = cleanName(b.name, '');
          if (!nm) return bad('Nama event wajib diisi');
          if (evs.some((e) => e.id !== ev.id && e.name.toLowerCase() === nm.toLowerCase())) return bad('Sudah ada event aktif bernama "' + nm + '"');
          ev.name = nm;
        }
        let startNow = false;
        if (b.startAt !== undefined) {
          if (ev.status !== 'scheduled') { if (+b.startAt > 0) return bad('Waktu mulai tidak bisa diubah setelah event berjalan'); }
          else if (+b.startAt > now + 5000) ev.startAt = +b.startAt;
          else startNow = true; // dikosongkan / sudah lewat: mulai sekarang
        }
        if (b.endAt !== undefined) {
          const endAt = +b.endAt > 0 ? +b.endAt : 0;
          const from = ev.status === 'scheduled' && !startNow ? ev.startAt : now;
          if (endAt && endAt <= Math.max(now, from)) return bad('Waktu selesai harus setelah waktu mulai');
          if (endAt && endAt > now + 14 * 86400000) return bad('Waktu selesai terlalu jauh (maks 14 hari)');
          ev.endAt = endAt || null;
        }
        if (startNow) { ev.status = 'running'; ev.startedAt = now; delete ev.startAt; await this.putLive(ev.id, { runners: {} }); }
        await s.put('evs', evs);
        await this.qlog('event', 'Event "' + ev.name + '" diubah' + (startNow ? ' dan dimulai sekarang' : ''));
        if (startNow) { await this.autoApprove(); await s.setAlarm(now + 500); } else await this.rearm();
        return out({ ok: true, id: ev.id, started: startNow });
      }
      case 'loginCheck': {
        const g = (await s.get('lg:' + String(b.ip))) || { n: 0, until: 0 }, now = Date.now();
        if (g.until > now) return out({ blocked: true, wait: g.until - now, n: g.n });
        return out({ blocked: false, n: g.t && now - g.t <= 900000 ? g.n : 0 });
      }
      case 'loginFail': {
        const k = 'lg:' + String(b.ip), now = Date.now();
        let g = (await s.get(k)) || { n: 0, t: 0, until: 0 };
        if (!g.t || now - g.t > 900000) g = { n: 0, t: now, until: 0 };
        g.n++;
        if (g.n >= 5) g.until = now + 900000;
        await s.put(k, g);
        await this.qlog('auto', 'Login admin gagal (' + g.n + 'x)' + (g.until ? '; IP diblokir 15 menit' : ''));
        return out({ ok: true });
      }
      case 'loginOk': { await s.delete('lg:' + String(b.ip)); return out({ ok: true }); }
      case 'endEvent': {
        const pe = pickEv(b.id || b.eventId, true);
        if (pe.err) return bad(pe.err);
        const ev = pe.ev;
        if (!ev) return bad('Tidak ada event yang berjalan');
        if (ev.status === 'scheduled') { // batalkan jadwal
          for (const r of runners) if (r.eventId === ev.id) r.eventId = null;
          await s.put('runners', runners);
          await s.put('evs', evs.filter((e) => e.id !== ev.id));
          await this.qlog('event', 'Jadwal event "' + ev.name + '" dibatalkan');
          await this.rearm();
          return out({ ok: true, cancelled: true });
        }
        await this.finish(ev);
        return out({ ok: true });
      }
      case 'deleteEvent': {
        const id = String(b.id);
        const act = evs.find((e) => e.id === id);
        if (act && act.status === 'running') return bad('Event masih berjalan');
        for (const k of (await s.list({ prefix: 'trk:' + id + ':' })).keys()) await s.delete(k);
        for (const r of ((await s.get('routes:' + id)) || [])) await s.delete('route:' + r.id);
        await s.delete('routes:' + id); await s.delete('primary:' + id);
        await this.dropLive(id); await s.delete('ev:' + id);
        await s.put('events', ((await s.get('events')) || []).filter((e) => e.id !== id));
        if (act) { await s.put('evs', evs.filter((e) => e.id !== id)); await s.put('runners', runners.filter((r) => r.eventId !== id)); await this.rearm(); }
        return out({ ok: true });
      }
      case 'setSettings': {
        if (b.interval !== undefined) {
          const iv = +b.interval;
          if (![10, 15, 30, 60].includes(iv)) return bad('Interval tidak valid');
          settings.interval = iv;
        }
        if (b.useGpx !== undefined) settings.useGpx = !!b.useGpx;
        if (b.corosFast !== undefined) { // COROS tiap 5 dtk (hanya pelari COROS; Garmin tetap mengikuti interval umum)
          settings.corosFast = !!b.corosFast;
          await this.qlog('auto', 'Polling COROS 5 detik ' + (settings.corosFast ? 'DIAKTIFKAN' : 'DIMATIKAN') + ' oleh admin');
        }
        if (b.emailScript !== undefined) { // toggle script Google email: menimpa mode otomatis sampai event berikutnya mulai/selesai
          const auto = emailAuto(evs), val = !!b.emailScript;
          settings.emailOverride = val === auto ? null : { val, base: auto };
          await this.qlog('auto', 'Script Google email ' + (val ? 'DIAKTIFKAN' : 'DIMATIKAN') + ' oleh admin' + (val === auto ? ' (kembali otomatis)' : ' (manual)'));
        }
        if (b.autoEventId !== undefined) { // event tujuan terima-otomatis: '' = otomatis (berjalan tertua), 'off' = mati, atau id event aktif
          const v = String(b.autoEventId || '');
          if (v && v !== 'off' && !evs.some((e) => e.id === v)) return bad('Event tujuan terima-otomatis tidak ditemukan');
          settings.autoEventId = v;
          await this.qlog('auto', 'Target terima-otomatis: ' + (v === 'off' ? 'DIMATIKAN' : v ? '"' + evs.find((e) => e.id === v).name + '"' : 'otomatis (event berjalan tertua)'));
        }
        await s.put('settings', settings);
        if (b.autoEventId !== undefined) await this.autoApprove();
        return out({ ok: true });
      }
      case 'route': return out(await s.get('route:' + String(b.id)));
      case 'ingest': {
        const url = validRunnerUrl(b.url);
        if (!url) return bad('Link tidak valid (butuh livetrack.garmin.com/session/…/token/… atau s.coros.com)');
        const rejected = (await s.get('rejected')) || [];
        const who = cleanName(b.runnerName, '') || guessName(b.subject, b.fromName, b.senderEmail) || 'Pelari baru';
        if (runners.some((r) => r.url === url)) { await this.qlog('duplikat', 'Request masuk (ingest) "' + who + '" diabaikan: link sudah menjadi pelari'); return out({ ok: true, status: 'duplicate', message: 'Sudah menjadi pelari' }); }
        if (pending.some((p) => p.url === url)) { await this.qlog('duplikat', 'Request masuk (ingest) "' + who + '" diabaikan: sudah ada di antrean'); return out({ ok: true, status: 'duplicate', message: 'Sudah ada di antrean' }); }
        if (rejected.includes(url)) { await this.qlog('duplikat', 'Request masuk (ingest) "' + who + '" diabaikan: pernah ditolak admin'); return out({ ok: true, status: 'duplicate', message: 'Pernah ditolak admin' }); }
        if (pending.length >= 200) { await this.qlog('tolak', 'Request masuk (ingest) "' + who + '" ditolak sistem: antrean penuh (200)'); return bad('Antrean penuh (200). Proses atau tolak sebagian dulu.'); }
        const email = String(b.senderEmail || '').slice(0, 120);
        const entry = {
          id: newId(),
          name: who, named: who !== 'Pelari baru',
          email, platform: detect(url), url, messageId: String(b.messageId || '').slice(0, 40) || undefined,
          subject: String(b.subject || '').slice(0, 150),
          receivedAt: Number.isFinite(Date.parse(b.receivedAt)) ? new Date(b.receivedAt).toISOString() : new Date().toISOString(),
        };
        pending.unshift(entry);
        await s.put('pending', pending);
        await this.qlog('masuk', 'Request masuk (ingest): "' + entry.name + '" (' + (entry.platform || '?') + ', ' + (email || 'email ?') + ')');
        const autoN = await this.autoApprove();
        return out({ ok: true, status: autoN ? 'accepted' : 'queued', id: entry.id, name: entry.name });
      }
      // Sinkron dengan Gmail: items = SEMUA email LiveTrack yang masih belum dibaca. Yang sudah diputuskan admin dikembalikan
      // di markRead (Apps Script menandainya terbaca); yang sudah dibaca/hilang dari Gmail dibuang dari antrean.
      case 'sync': {
        if (!emailOn(settings, evs)) return out({ ok: true, enabled: false, queued: 0, dup: 0, invalid: 0, pruned: 0, markRead: [], alerts: [] });
        settings.emailScriptSeen = Date.now(); await s.put('settings', settings); // terakhir script menghubungi server
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200);
        const rejected = (await s.get('rejected')) || [];
        const handled = (await s.get('handled')) || [];
        const markRead = [], seen = new Set();
        let queued = 0, dup = 0, invalid = 0;
        for (const it of items) {
          const mid = String((it && it.messageId) || '').slice(0, 40);
          if (!mid) { invalid++; continue; }
          seen.add(mid);
          const url = validRunnerUrl(it.url);
          if (!url) { invalid++; markRead.push(mid); await this.qlog('duplikat', 'Email diabaikan (link tidak valid): "' + String(it.subject || '').slice(0, 80) + '"'); continue; }
          if (handled.includes(mid) || rejected.includes(url) || runners.some((r) => r.url === url)) { markRead.push(mid); continue; }
          if (pending.some((p) => p.url === url)) { dup++; continue; }
          if (pending.length >= 200) { await this.qlog('tolak', 'Request masuk ditolak sistem: antrean penuh (200)'); continue; }
          const email = String(it.senderEmail || '').slice(0, 120);
          const guessed = cleanName(it.runnerName, '') || guessName(it.subject, it.fromName, email);
          pending.unshift({
            id: newId(), messageId: mid,
            name: guessed || 'Pelari baru', named: !!guessed,
            email, platform: detect(url), url,
            subject: String(it.subject || '').slice(0, 150),
            receivedAt: Number.isFinite(Date.parse(it.receivedAt)) ? new Date(it.receivedAt).toISOString() : new Date().toISOString(),
          });
          queued++;
          await this.qlog('masuk', 'Request masuk (sync): "' + (guessed || 'Pelari baru') + '" (' + (detect(url) || '?') + ', ' + (email || 'email ?') + ')');
        }
        const keep = pending.filter((p) => !p.messageId || seen.has(p.messageId));
        const pruned = pending.length - keep.length;
        if (pruned) await this.qlog('pangkas', pruned + ' permintaan dihapus dari antrean (email sudah dibaca/dihapus di Gmail)');
        if (queued || pruned) await s.put('pending', keep);
        const auto = await this.autoApprove();
        return out({ ok: true, queued, dup, invalid, pruned, auto, markRead, alerts: ((await s.get('alerts')) || []).slice(0, 20) });
      }
      case 'ackAlerts': {
        const ids = new Set(Array.isArray(b.ids) ? b.ids.map(String) : []);
        await s.put('alerts', ((await s.get('alerts')) || []).filter((a) => !ids.has(a.id)));
        return out({ ok: true });
      }
      case 'approvePending': {
        const i = pending.findIndex((p) => p.id === b.id);
        if (i < 0) return bad('Item antrean tidak ditemukan');
        const p = pending[i];
        if (runners.some((r) => r.url === p.url)) { pending.splice(i, 1); await this.markHandled(p); await s.put('pending', pending); await this.qlog('duplikat', 'Terima manual "' + p.name + '" dibatalkan: link sudah menjadi pelari'); return bad('Link ini sudah menjadi pelari'); }
        if (b.replaceId) { // permintaan dari pelari yang sudah ada (mis. memulai ulang jam): ganti link pelari itu, jangan buat pelari baru
          const t = runners.find((r) => r.id === b.replaceId);
          if (!t) return bad('Pelari yang akan diganti tidak ditemukan');
          t.url = p.url;
          pending.splice(i, 1);
          await this.markHandled(p);
          await this.resetLive(t.id, t.eventId);
          await s.put('runners', runners);
          await s.put('pending', pending);
          const te = evs.find((e) => e.id === t.eventId);
          await this.qlog('terima', 'DITERIMA admin (ganti link) di event "' + (te ? te.name : '-') + '": "' + t.name + '"');
          return out({ ok: true, replaced: t.name });
        }
        // Event tujuan: dipilih admin, ATAU dibuat saat itu juga (newEventName: event langsung berjalan). Pelari tidak boleh tanpa event.
        let pe, created = false;
        const nn = cleanName(b.newEventName, '');
        if (nn) {
          if (evs.length >= MAX_ACTIVE_EVENTS) return bad('Maksimal ' + MAX_ACTIVE_EVENTS + ' event aktif bersamaan');
          if (evs.some((e) => e.name.toLowerCase() === nn.toLowerCase())) return bad('Sudah ada event aktif bernama "' + nn + '": pilih event itu');
          const nev = { id: newId(), name: nn, status: 'running', startedAt: Date.now(), endAt: null };
          evs.push(nev);
          await s.put('evs', evs);
          await this.putLive(nev.id, { runners: {} });
          for (const r of runners) if (!r.eventId) r.eventId = nev.id; // pelari lama tanpa event ikut event baru
          await this.qlog('event', 'Event "' + nn + '" dibuat dari antrean dan langsung dimulai');
          pe = { ev: nev }; created = true;
        } else pe = pickEv(b.eventId, true); // otomatis hanya bila tepat satu event aktif
        if (pe.err) return bad(pe.err);
        if (!pe.ev) return bad('Belum ada event berjalan: pilih event atau isi nama event baru');
        const eid = pe.ev.id;
        if (inEv(eid) >= 100) return bad('Maksimal 100 pelari per event');
        runners.push({ id: newId(), name: cleanName(b.name, p.name), url: p.url, color: OKCOLOR.test(b.color) ? b.color : '#e6194b', eventId: eid });
        pending.splice(i, 1);
        await this.markHandled(p);
        await s.put('runners', runners);
        await s.put('pending', pending);
        await this.qlog('terima', 'DITERIMA admin ke event "' + pe.ev.name + '"' + (created ? ' (baru)' : '') + ': "' + cleanName(b.name, p.name) + '" (' + (p.platform || '?') + ')');
        if (created) await s.setAlarm(Date.now() + 500); // mulai polling event baru
        return out({ ok: true, eventId: eid });
      }
      case 'rejectPending': {
        const p = pending.find((x) => x.id === b.id);
        if (!p) return bad('Item antrean tidak ditemukan');
        const rejected = (await s.get('rejected')) || [];
        rejected.push(p.url);
        await s.put('rejected', rejected.slice(-300));
        await this.markHandled(p);
        await s.put('pending', pending.filter((x) => x.id !== b.id));
        await this.qlog('tolak', 'DITOLAK admin: "' + p.name + '" (' + (p.platform || '?') + ', ' + (p.email || 'email ?') + ')');
        return out({ ok: true });
      }
      case 'addRunner': {
        const pe = pickEv(b.eventId, true);
        if (pe.err) return bad(pe.err);
        const eid = pe.ev ? pe.ev.id : null;
        if (inEv(eid) >= 100) return bad('Maksimal 100 pelari per event');
        const url = validRunnerUrl(b.url);
        if (!url) return bad('Link tidak valid. Pakai link livetrack.garmin.com (…/session/…/token/…) atau s.coros.com');
        if (runners.some((r) => r.url === url)) return bad('Link ini sudah ditambahkan');
        runners.push({ id: newId(), name: cleanName(b.name, 'Pelari ' + (inEv(eid) + 1)), url, color: OKCOLOR.test(b.color) ? b.color : '#e6194b', eventId: eid });
        await s.put('runners', runners);
        return out({ ok: true });
      }
      case 'importRunners': {
        const pe = pickEv(b.eventId, true);
        if (pe.err) return bad(pe.err);
        const eid = pe.ev ? pe.ev.id : null;
        let added = 0, dup = 0, bad_ = 0;
        for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 200)) {
          const url = validRunnerUrl(it && it.url);
          if (!url) { bad_++; continue; }
          if (runners.some((r) => r.url === url)) { dup++; continue; }
          if (inEv(eid) >= 100) { bad_++; continue; }
          runners.push({ id: newId(), name: cleanName(it.name, 'Pelari ' + (inEv(eid) + 1)), url, color: OKCOLOR.test(it.color) ? it.color : '#e6194b', eventId: eid });
          added++;
        }
        await s.put('runners', runners);
        return out({ ok: true, added, dup, bad: bad_ });
      }
      case 'updateRunner': {
        const r = runners.find((x) => x.id === b.id);
        if (!r) return bad('Pelari tidak ditemukan');
        if (b.name !== undefined) r.name = cleanName(b.name, r.name);
        if (b.color !== undefined && OKCOLOR.test(b.color)) r.color = b.color;
        if (b.url !== undefined) {
          const url = validRunnerUrl(b.url);
          if (!url) return bad('Link tidak valid');
          if (r.url !== url) {
            r.url = url;
            await this.resetLive(r.id, r.eventId);
          }
        }
        await s.put('runners', runners);
        return out({ ok: true });
      }
      case 'removeRunner': {
        await s.put('runners', runners.filter((x) => x.id !== b.id));
        return out({ ok: true });
      }
      case 'addRoute': {
        const rc = await routeCtx();
        if (rc.err) return bad(rc.err);
        const evNow = rc.ev, routes = rc.routes;
        if (routes.length >= 10) return bad('Maksimal 10 rute GPX');
        const rt = b.route || {};
        const segs = []; let n = 0;
        for (const seg of (Array.isArray(rt.segs) ? rt.segs : []).slice(0, 50)) {
          if (!Array.isArray(seg)) continue;
          const cs = [];
          for (const p of seg.slice(0, 5000)) {
            if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) cs.push([+(+p[0]).toFixed(5), +(+p[1]).toFixed(5)]);
          }
          if (cs.length > 1) { segs.push(cs); n += cs.length; }
        }
        if (!n) return bad('Rute tidak berisi titik');
        if (n > 6000) return bad('Rute terlalu besar');
        const wpts = [];
        for (const w of (Array.isArray(rt.wpts) ? rt.wpts : []).slice(0, 200)) {
          if (w && isFinite(w.lat) && isFinite(w.lon)) wpts.push({ lat: +(+w.lat).toFixed(5), lon: +(+w.lon).toFixed(5), name: cleanName(w.name, '') });
        }
        const id = newId();
        const meta = { id, name: cleanName(rt.name, 'Rute ' + (routes.length + 1)), km: Math.max(0, +rt.km || 0), color: OKCOLOR.test(rt.color) ? rt.color : '#7c3aed', n };
        await s.put('route:' + id, { segs, wpts });
        routes.push(meta);
        await s.put('routes:' + evNow.id, routes);
        await this.autoApprove(); // rute baru: antrean yang menunggu bisa diterima otomatis
        return out({ ok: true, id });
      }
      case 'removeRoute': {
        const rc = await routeCtx();
        if (rc.err) return bad(rc.err);
        const evNow = rc.ev, routes = rc.routes;
        if (!routes.some((r) => r.id === b.id)) return bad('Rute tidak ditemukan');
        await s.delete('route:' + String(b.id));
        await s.put('routes:' + evNow.id, routes.filter((r) => r.id !== b.id));
        return out({ ok: true });
      }
      case 'setPrimary': {
        const rc = await routeCtx();
        if (rc.err) return bad(rc.err);
        const evNow = rc.ev, routes = rc.routes;
        if (!routes.some((r) => r.id === b.id)) return bad('Rute tidak ditemukan');
        await s.put('primary:' + evNow.id, b.id);
        return out({ ok: true });
      }
      default: return bad('Operasi tidak dikenal');
    }
  }
}

const ADMIN_OPS = ['addRunner', 'importRunners', 'updateRunner', 'removeRunner', 'addRoute', 'removeRoute', 'setPrimary', 'approvePending', 'rejectPending', 'setSettings', 'startEvent', 'updateEvent', 'endEvent', 'deleteEvent'];

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    try {
      // Penerima link dari Google Apps Script (email live track). Rahasia: secret INGEST_SECRET (Authorization: Bearer ...).
      // Dua alamat diterima: POST /api/ingest dan POST / (agar URL Apps Script lama tetap jalan).
      // Status saklar untuk Apps Script (ringan, tanpa menyentuh Gmail): GET /api/script -> {enabled}
      if (request.method === 'GET' && u.pathname === '/api/script') {
        if (!env.INGEST_SECRET) return fail('INGEST_SECRET belum diset di Worker', 503);
        const h0 = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
        if (!safeEq(h0, env.INGEST_SECRET)) { await new Promise((r) => setTimeout(r, 600)); return fail('Unauthorized', 401); }
        const st0 = await getState(env, true);
        return jsonRes({ enabled: emailOn(st0.settings, st0.active) });
      }
      if (request.method === 'POST' && (u.pathname === '/api/ingest' || u.pathname === '/' || u.pathname === '/api/sync' || u.pathname === '/api/ack')) {
        if (!env.INGEST_SECRET) return fail('INGEST_SECRET belum diset di Worker', 503);
        const h = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
        if (!safeEq(h, env.INGEST_SECRET)) { await new Promise((r) => setTimeout(r, 600)); return fail('Unauthorized', 401); }
        if (u.pathname === '/api/ack') {
          const ab = await request.json().catch(() => null);
          return jsonRes(await storeCall(env, { op: 'ackAlerts', ids: ab && ab.ids }));
        }
        if (u.pathname === '/api/sync') {
          const sb = await request.json().catch(() => null);
          if (!sb || !Array.isArray(sb.items)) return fail('Body harus {items:[...]}');
          const sr = await storeCall(env, { op: 'sync', items: sb.items });
          STATE = null;
          return jsonRes(sr);
        }
        const b = await request.json().catch(() => null);
        if (!b || typeof b !== 'object') return fail('Body harus JSON');
        if (!validRunnerUrl(b.liveTrackUrl)) return fail('liveTrackUrl tidak valid (butuh livetrack.garmin.com/session/…/token/… atau s.coros.com)');
        const r = await storeCall(env, { op: 'ingest', url: b.liveTrackUrl, runnerName: b.runnerName, fromName: b.fromName, senderEmail: b.senderEmail, subject: b.subject, receivedAt: b.receivedAt, messageId: b.messageId });
        STATE = null;
        return jsonRes(r, r.status === 'queued' || r.status === 'accepted' ? 201 : 200);
      }
      // /admin dan /login memakai halaman yang sama; di sana form login otomatis terbuka (tombol login tidak ada di halaman publik).
      if (u.pathname === '/' || u.pathname === '/index.html' || /^\/(admin|login)\/?$/.test(u.pathname)) {
        return new Response(INDEX_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
      }
      if (u.pathname === '/healthz') return new Response('ok');

      if (u.pathname === '/api/login' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        // Batas percobaan per IP: 5 salah dalam 15 menit -> diblokir 15 menit (disimpan di Durable Object, berlaku lintas isolate).
        const ip = (request.headers.get('CF-Connecting-IP') || 'unknown').slice(0, 64);
        const g = await storeCall(env, { op: 'loginCheck', ip }).catch(() => null);
        if (g && g.blocked) return fail('Terlalu banyak percobaan login. Coba lagi dalam ' + Math.max(1, Math.ceil(g.wait / 60000)) + ' menit', 429);
        const t = await login(env, b.user, b.pass);
        if (!t) { await storeCall(env, { op: 'loginFail', ip }).catch(() => null); await new Promise((r) => setTimeout(r, 600)); return fail('User atau password salah', 401); }
        if (g && g.n) await storeCall(env, { op: 'loginOk', ip }).catch(() => null);
        return jsonRes(t);
      }

      // Daftar pelari + rute. Tamu TIDAK menerima link/token pelari.
      if (u.pathname === '/api/config') {
        const admin = await isAdmin(request, env);
        const st = await getState(env, admin);
        const runners = admin ? st.runners : st.runners.filter((r) => !r.chk).map((r) => ({ id: r.id, name: r.name, color: r.color, eventId: r.eventId }));
        const useGpx = !(st.settings && st.settings.useGpx === false);
        const showRoutes = admin || useGpx; // tamu tidak menerima rute bila admin mematikan GPX
        return jsonRes({ admin, runners, pending: admin ? (st.pending || []) : undefined, qlog: admin ? (st.qlog || []) : undefined, useGpx, evRoutes: showRoutes ? st.evRoutes : {}, autoEventId: admin ? ((st.settings && st.settings.autoEventId) || '') : undefined, emailScript: admin ? emailOn(st.settings, st.active) : undefined, emailManual: admin ? !!(st.settings && st.settings.emailOverride && st.settings.emailOverride.base === emailAuto(st.active)) : undefined, emailScriptSeen: admin ? ((st.settings && st.settings.emailScriptSeen) || 0) : undefined, cfgVer: (st.settings && st.settings.cfgVer) || 0, interval: (st.settings && st.settings.interval) || 30, corosFast: !!(st.settings && st.settings.corosFast), active: st.active || [], events: st.events || [] });
      }
      if (u.pathname === '/api/route') {
        if (!(await isAdmin(request, env))) {
          const st = await getState(env, false);
          if (st.settings && st.settings.useGpx === false) return fail('Rute tidak tersedia', 404);
        }
        const d = await storeCall(env, { op: 'route', id: u.searchParams.get('id') || '' });
        return d ? jsonRes(d) : fail('Rute tidak ditemukan', 404);
      }
      if (u.pathname === '/api/admin' && request.method === 'POST') {
        if (!(await isAdmin(request, env))) return fail('Perlu login admin', 401);
        const b = await request.json();
        if (!ADMIN_OPS.includes(b.op)) return fail('Operasi tidak dikenal');
        const r = await storeCall(env, b);
        STATE = null; MEMO.clear();
        return jsonRes(r);
      }

      // Keadaan terkini semua pelari (kecil; dipakai semua penonton tiap interval).
      if (u.pathname === '/api/live') {
        return jsonRes(await memo('live', async () => [await storeCall(env, { op: 'live' }), 5000]));
      }
      // Jejak (garis) semua pelari untuk satu event; tanpa ?event= = event terkini. Event selesai tidak berubah lagi.
      if (u.pathname === '/api/tracks') {
        const eid = (u.searchParams.get('event') || '').slice(0, 20);
        return jsonRes(await memo('tr:' + eid, async () => {
          const d = await storeCall(env, { op: 'tracks', event: eid });
          return [d, d.event && d.event.status === 'finished' ? 600000 : 20000];
        }));
      }

      // Ekspor jejak (admin): gpx/csv per pelari, json per pelari atau seluruh event. Respons dari Durable Object diteruskan apa adanya.
      if (u.pathname === '/api/export') {
        if (!(await isAdmin(request, env))) return fail('Perlu login admin', 401);
        const q = u.searchParams;
        const r = await storeStub(env).fetch('https://store/', { method: 'POST', body: JSON.stringify({ op: 'export', event: (q.get('event') || '').slice(0, 20), runner: (q.get('runner') || '').slice(0, 20), fmt: q.get('fmt') || 'gpx' }) });
        return new Response(r.body, { status: r.status, headers: r.headers });
      }

      // Alat uji: tampilkan jawaban mentah API LiveTrack (token/cookie disamarkan).
      if (u.pathname === '/api/debug') {
        const url = u.searchParams.get('url') || '';
        if (detect(url) === 'coros') {
          if (!(await isAdmin(request, env))) return fail('Perlu login admin', 401);
          const ctx = { n: 0 }, out = [];
          let sh = null;
          const red = (t) => { t = String(t); if (sh) { t = t.split(sh.key).join('<KEY>').split(sh.id).join('<ID>').split(encodeURIComponent(sh.id)).join('<ID>'); } return t; };
          try {
            sh = await corosShare(url, ctx);
            out.push({ name: 'link -> id/key', ok: true, idLength: sh.id.length, keyLength: sh.key.length, region: sh.region });
            const d = await corosQuery(sh, ctx);
            out.push({ name: 'API query', data: JSON.parse(red(JSON.stringify(d, (k, v) => (typeof v === 'string' && /^https:/.test(v) ? fileKey(v) : v)))) });
            const files = corosFiles(d);
            if (!files.length && d.mergeFileUrl) files.push({ url: d.mergeFileUrl });
            for (const f of files.slice(-3)) {
              try {
                const buf = await corosFileBytes(f.url, ctx);
                const gz = buf[0] === 0x1f && buf[1] === 0x8b;
                const text = await bytesToText(buf);
                const pts = LTParse.extractFromText(text);
                out.push({ name: 'file ' + fileKey(f.url).split('/').slice(-2).join('/'), bytes: buf.length, gzip: gz, decodedChars: text.length, points: pts.length,
                  firstPoint: pts[0] && { lat: pts[0].lat, lon: pts[0].lon, t: pts[0].t }, lastPoint: pts.length && { lat: pts[pts.length - 1].lat, lon: pts[pts.length - 1].lon, t: pts[pts.length - 1].t },
                  head: text.slice(0, 700), hex: hexHead(buf, 48) });
              } catch (e) { out.push({ name: 'file ' + fileKey(f.url), error: String((e && e.message) || e) }); }
            }
          } catch (e) { out.push({ name: 'error', error: red((e && e.message) || e) }); }
          return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
        }
        if (detect(url) !== 'garmin') return jsonRes({ error: 'Debug hanya untuk link Garmin atau COROS' });
        const begin = u.searchParams.get('begin') || '';
        const { sid, token } = garminIds(url);
        const ctx = { n: 0 };
        const out = [];
        const redact = (t) => { t = token ? t.split(token).join('<TOKEN>') : t; return CSRF && CSRF.token ? t.split(CSRF.token).join('<CSRF>') : t; };
        const peek = async (name, cu, hdr) => {
          try {
            const res = await fetchUp(cu, ctx, hdr);
            const head = await readHead(res, 1800);
            out.push({ name, url: redact(cu), status: res.status, type: res.headers.get('content-type'), head: redact(head.slice(0, 1800)) });
            return res.status;
          } catch (e) { out.push({ name, url: redact(cu), error: String((e && e.message) || e) }); }
        };
        let c = null;
        try {
          c = await getCsrf(ctx, true);
          out.push({ name: 'csrf', ok: true, tokenLength: c.token.length, cookieCount: c.cookie ? c.cookie.split(';').length : 0 });
        } catch (e) { out.push({ name: 'csrf', ok: false, error: String((e && e.message) || e) }); }
        // Hitung titik pada tiap respons (tanpa mengurai JSON) untuk menguji format parameter begin.
        const count = async (name, cu, hdr) => {
          try {
            const res = await fetchUp(cu, ctx, hdr);
            const text = await readHead(res, 400000);
            const m = text.match(/"dateTime":"[^"]+"/g) || [];
            out.push({ name, url: redact(cu), status: res.status, points: m.length, first: m[0], last: m[m.length - 1], cut: text.length >= 400000, head: m.length ? undefined : redact(text.slice(0, 300)) });
          } catch (e) { out.push({ name, url: redact(cu), error: String((e && e.message) || e) }); }
        };
        if (c) {
          const H = csrfHeaders(c, url);
          const t = Date.now() - 120000; // 2 menit lalu
          await count('semua titik', trackUrl(sid, token, ''), H);
          await count('begin=ISO (2 mnt lalu)', trackUrl(sid, token, new Date(t).toISOString()), H);
          await count('begin=epoch ms', trackUrl(sid, token, String(t)), H);
          await count('begin=epoch detik', trackUrl(sid, token, String(Math.floor(t / 1000))), H);
          if (begin) await count('begin=' + begin, trackUrl(sid, token, begin), H);
          await peek('tanpa header CSRF', trackUrl(sid, token, ''), { Accept: 'application/json' });
        }
        return new Response(JSON.stringify(out, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
      }

      return new Response('Not found', { status: 404 });
    } catch (e) {
      return fail(String((e && e.message) || e), 500);
    }
  },
};
