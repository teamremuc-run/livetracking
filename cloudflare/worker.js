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
  var api = { normPoint: normPoint, metaOf: metaOf, extractPoints: extractPoints, jsonFromHtml: jsonFromHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LTParse = api;
})(typeof window !== 'undefined' ? window : this);

return module.exports; })();
const INDEX_HTML = "<!doctype html>\n<html lang=\"id\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<title>Live Track Map</title>\n<link rel=\"stylesheet\" href=\"https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css\">\n<style>\n  :root { --bg:#ffffff; --fg:#1b1f24; --muted:#667085; --line:#e4e7ec; --panel:#f8f9fb; --accent:#0b6bcb; }\n  @media (prefers-color-scheme: dark) {\n    :root { --bg:#14171c; --fg:#e8eaee; --muted:#9aa3b2; --line:#2a2f37; --panel:#1b1f26; --accent:#5aa9ff; }\n  }\n  * { box-sizing: border-box; }\n  html, body { height: 100%; margin: 0; background: var(--bg); color: var(--fg);\n    font: 14px/1.4 system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif; }\n  #app { display: flex; flex-direction: column; height: 100%; }\n  #map { flex: 1 1 55%; min-height: 220px; }\n  #side { flex: 1 1 45%; overflow: auto; border-top: 1px solid var(--line); background: var(--panel); padding: 12px 16px; }\n  @media (min-width: 820px) {\n    #app { flex-direction: row-reverse; }\n    #map { flex: 1 1 auto; }\n    #side { flex: 0 0 360px; border-top: 0; border-right: 1px solid var(--line); }\n  }\n  h1 { font-size: 16px; margin: 0 0 10px; }\n  form { display: grid; grid-template-columns: 1fr; gap: 6px; margin-bottom: 10px; }\n  input, button, select { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line);\n    border-radius: 6px; padding: 8px 10px; }\n  button { cursor: pointer; }\n  button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }\n  .row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; margin-bottom: 10px; color: var(--muted); font-size: 13px; }\n  .runner { display: grid; grid-template-columns: 14px 1fr auto; gap: 4px 10px; padding: 10px 0; border-bottom: 1px solid var(--line); cursor: pointer; }\n  .dot { width: 12px; height: 12px; border-radius: 50%; margin-top: 4px; }\n  .name { font-weight: 600; }\n  .stats { grid-column: 2 / 3; color: var(--muted); font-size: 13px; }\n  .badge { font-size: 12px; padding: 1px 8px; border-radius: 10px; border: 1px solid var(--line); height: fit-content; }\n  .badge.live { color: #067647; border-color: #067647; }\n  .badge.error, .badge.unsupported { color: #b42318; border-color: #b42318; }\n  .badge.stale { color: #b54708; border-color: #b54708; background: #fffaeb; font-weight: 600; }\n  .stats .old { color: #b54708; font-weight: 600; }\n  .runner.isstale { background: rgba(247,144,9,.10); }\n  .pin.old { opacity: .45; filter: grayscale(.6); }\n  .alert { background: #fffaeb; border: 1px solid #b54708; color: #93370d; border-radius: 6px; padding: 8px 10px; margin-bottom: 8px; font-size: 13px; }\n  #eventbox { border: 1px solid var(--line); border-radius: 8px; padding: 8px 10px; margin-bottom: 10px; font-size: 13px; }\n  #eventbox .evline { margin-bottom: 6px; }\n  #eventbox .evline b { font-weight: 600; }\n  #eventbox .running { color: #067647; }\n  #eventbox form { display: flex; gap: 6px; margin: 6px 0; }\n  #eventbox form input { flex: 1; min-width: 0; }\n  #eventbox select { max-width: 100%; }\n  .rm { grid-column: 3; background: none; border: 0; color: var(--muted); padding: 0 4px; justify-self: end; }\n  .msg { grid-column: 2 / 4; color: #b42318; font-size: 12px; }\n  .empty { color: var(--muted); padding: 16px 0; }\n  #toggle { position: fixed; top: 10px; right: 10px; z-index: 1200; box-shadow: 0 1px 4px rgba(0,0,0,.35); }\n  #app.maponly #side { display: none; }\n  .leaflet-tooltip.rlabel { font-weight: 600; background: var(--bg); color: var(--fg); border: 1px solid var(--line);\n    border-radius: 4px; padding: 1px 6px; box-shadow: 0 1px 3px rgba(0,0,0,.3); }\n  .leaflet-tooltip-top.rlabel::before { border-top-color: var(--line); }\n  .runner.open .name { text-decoration: underline; }\n  .detail { grid-column: 1 / 4; background: var(--bg); border: 1px solid var(--line); border-radius: 6px;\n    padding: 8px 10px; font-size: 12.5px; cursor: default; }\n  .detail .kv { display: grid; grid-template-columns: 118px 1fr; gap: 2px 8px; }\n  .detail .k { color: var(--muted); }\n  .detail .v { word-break: break-all; }\n  .detail h4 { margin: 10px 0 2px; font-size: 12px; color: var(--muted); font-weight: 600; }\n  .detail pre { margin: 0; max-height: 170px; overflow: auto; font: 11.5px/1.35 ui-monospace, Menlo, Consolas, monospace;\n    background: var(--panel); padding: 6px; border-radius: 4px; white-space: pre-wrap; word-break: break-all; }\n  details#io { margin: 0 0 10px; }\n  details#io summary { cursor: pointer; color: var(--accent); margin-bottom: 8px; }\n  details#io textarea { width: 100%; font: 12px/1.4 ui-monospace, Menlo, Consolas, monospace; background: var(--bg);\n    color: inherit; border: 1px solid var(--line); border-radius: 6px; padding: 8px; margin-bottom: 8px; resize: vertical; }\n  .pin { width: 26px; height: 26px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 1px 4px rgba(0,0,0,.5);\n    color: #fff; font-weight: 700; font-size: 12px; display: flex; align-items: center; justify-content: center; }\n  .locbtn { width: 38px; height: 38px; padding: 0; display: flex; align-items: center; justify-content: center;\n    background: var(--bg); color: var(--muted); border: 2px solid rgba(0,0,0,.3); border-radius: 6px; box-shadow: 0 1px 4px rgba(0,0,0,.35); }\n  .locbtn.busy { color: var(--accent); animation: locpulse 1s infinite; }\n  .locbtn.active { color: var(--accent); }\n  @keyframes locpulse { 50% { opacity: .35; } }\n  .leaflet-bottom.leaflet-right .leaflet-control.locwrap { margin-bottom: 18px; margin-right: 10px; }\n  .me { width: 18px; height: 18px; border-radius: 50%; background: #1a73e8; border: 3px solid #fff; box-shadow: 0 0 0 2px rgba(26,115,232,.35), 0 1px 4px rgba(0,0,0,.5); }\n  #toast { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 1300; max-width: 90%; background: #1b1f24; color: #fff;\n    padding: 8px 14px; border-radius: 8px; font-size: 13px; box-shadow: 0 2px 8px rgba(0,0,0,.4); display: none; }\n  [hidden] { display: none !important; }\n  .authbox { display: flex; gap: 8px; align-items: center; margin: 0 0 10px; color: var(--muted); font-size: 13px; }\n  .authbox .who { flex: 1; }\n  form#login { margin-bottom: 10px; }\n  .acts { grid-column: 3; display: flex; gap: 2px; align-items: center; justify-self: end; }\n  .ico { background: none; border: 0; padding: 2px 4px; font-size: 15px; line-height: 1; color: var(--muted); }\n  .ico.off { opacity: .35; }\n  .ico:disabled { opacity: .25; cursor: default; }\n  input.cpick { width: 22px; height: 22px; padding: 0; border: 0; background: none; cursor: pointer; }\n  .rank { font-weight: 700; color: var(--muted); margin-right: 6px; font-variant-numeric: tabular-nums; }\n  .progress { grid-column: 2 / 4; color: var(--muted); font-size: 12.5px; }\n  details#gpx, details#io { margin: 0 0 10px; }\n  details#gpx summary { cursor: pointer; color: var(--accent); margin-bottom: 8px; }\n  .route { display: grid; grid-template-columns: 14px 1fr auto; gap: 2px 10px; padding: 6px 0; border-bottom: 1px solid var(--line); align-items: center; }\n  .route .rname { cursor: pointer; }\n  .route .tag { font-size: 11px; color: var(--accent); }\n  .route .acts { grid-column: 3; }\n  .leaflet-popup-content { margin: 8px 10px; font-size: 12.5px; }\n\n</style>\n</head>\n<body>\n<div id=\"app\">\n  <div id=\"map\"></div>\n  <div id=\"side\">\n    <h1>Live Track Map</h1>\n    <div class=\"authbox\">\n      <span class=\"who\" id=\"who\">Tamu (hanya melihat)</span>\n      <button id=\"login-toggle\" type=\"button\">Login admin</button>\n      <button id=\"logout\" type=\"button\" hidden>Keluar</button>\n    </div>\n    <form id=\"login\" hidden autocomplete=\"on\">\n      <input id=\"lg-user\" placeholder=\"User\" autocomplete=\"username\" autocapitalize=\"none\" required>\n      <input id=\"lg-pass\" type=\"password\" placeholder=\"Password\" autocomplete=\"current-password\" required>\n      <button class=\"primary\" type=\"submit\">Masuk</button>\n    </form>\n    <form id=\"add\" hidden>\n      <input id=\"name\" placeholder=\"Nama pelari (opsional)\" autocomplete=\"off\">\n      <input id=\"url\" placeholder=\"Tempel link livetrack.garmin.com / s.coros.com\" autocomplete=\"off\" required>\n      <button class=\"primary\" type=\"submit\">Tambah pelari</button>\n    </form>\n    <div id=\"eventbox\">\n      <div class=\"evline\" id=\"evline\"></div>\n      <form id=\"event-start\" hidden>\n        <input id=\"ev-name\" placeholder=\"Nama event, mis. Jakarta 30 Jam\" maxlength=\"60\" autocomplete=\"off\">\n        <button class=\"primary\" type=\"submit\">Mulai event</button>\n      </form>\n      <div class=\"row\" style=\"margin:0\">\n        <button id=\"ev-end\" type=\"button\" hidden>Akhiri event</button>\n        <label id=\"ev-pick-wrap\" hidden>Event lalu\n          <select id=\"ev-pick\"></select>\n        </label>\n        <button id=\"ev-back\" type=\"button\" hidden>Kembali ke live</button>\n        <button id=\"ev-del\" type=\"button\" hidden>Hapus arsip</button>\n      </div>\n      <div id=\"arch\" hidden>\n        <div id=\"arch-sum\" class=\"evline\"></div>\n        <div class=\"row\" style=\"margin:4px 0\">\n          <button id=\"rp-play\" type=\"button\">▶ Putar ulang</button>\n          <select id=\"rp-speed\" title=\"Kecepatan putar ulang\">\n            <option value=\"60\">60×</option><option value=\"300\" selected>300×</option>\n            <option value=\"1800\">1.800×</option><option value=\"7200\">7.200×</option>\n          </select>\n          <span id=\"rp-clock\"></span>\n        </div>\n        <input id=\"rp-slider\" type=\"range\" min=\"0\" max=\"1000\" value=\"1000\" style=\"width:100%\">\n        <div class=\"row\" style=\"margin:6px 0 0\">\n          <button id=\"ev-link\" type=\"button\">Salin link event</button>\n        </div>\n        <div class=\"row\" id=\"ev-export\" style=\"margin:6px 0 0\" hidden>\n          <span>Ekspor:</span>\n          <select id=\"ex-runner\"></select>\n          <select id=\"ex-fmt\"><option value=\"gpx\">GPX</option><option value=\"csv\">CSV</option><option value=\"json\">JSON</option></select>\n          <button id=\"ex-go\" type=\"button\">Unduh</button>\n          <button id=\"ex-all\" type=\"button\">Semua pelari (JSON)</button>\n        </div>\n      </div>\n    </div>\n    <div class=\"row\">\n      <label id=\"interval-wrap\" hidden>Refresh (semua pengguna)\n        <select id=\"interval\">\n          <option value=\"10\">10 dtk</option>\n          <option value=\"15\">15 dtk</option>\n          <option value=\"30\" selected>30 dtk</option>\n          <option value=\"60\">60 dtk</option>\n        </select>\n      </label>\n      <button id=\"fit\" type=\"button\">Lihat semua</button>\n      <button id=\"pause\" type=\"button\">Jeda</button>\n    </div>\n    <details id=\"gpx\">\n      <summary>Rute GPX</summary>\n      <div id=\"gpx-admin\" class=\"row\" hidden>\n        <label title=\"Jika dimatikan, rute tidak tampil di peta dan tidak dipakai mengurutkan pelari (untuk semua pengguna)\"><input type=\"checkbox\" id=\"gpx-use\"> Pakai rute GPX</label>\n        <button id=\"gpx-btn\" type=\"button\" class=\"primary\">Unggah file GPX</button>\n        <input id=\"gpx-file\" type=\"file\" accept=\".gpx,.xml,application/gpx+xml,text/xml\" multiple hidden>\n      </div>\n      <div id=\"gpx-list\"></div>\n    </details>\n    <details id=\"pend\" hidden>\n      <summary>Antrean dari email (<span id=\"pend-n\">0</span>)</summary>\n      <div id=\"pend-list\"></div>\n    </details>\n    <details id=\"io\" hidden>\n      <summary>Impor / ekspor JSON (admin)</summary>\n      <textarea id=\"json\" rows=\"7\" spellcheck=\"false\" placeholder='{\"runners\":[{\"name\":\"Budi\",\"url\":\"https://livetrack.garmin.com/session/.../token/...\"},{\"name\":\"Sari\",\"url\":\"https://s.coros.com/...\"}]}'></textarea>\n      <div class=\"row\">\n        <button id=\"imp-text\" type=\"button\" class=\"primary\">Impor dari teks</button>\n        <button id=\"imp-file\" type=\"button\">Impor dari file</button>\n        <button id=\"exp-file\" type=\"button\">Ekspor (unduh)</button>\n        <button id=\"exp-copy\" type=\"button\">Salin JSON</button>\n      </div>\n      <input id=\"file\" type=\"file\" accept=\".json,application/json\" hidden>\n      <div id=\"iomsg\" class=\"row\"></div>\n    </details>\n    <div id=\"list\"></div>\n  </div>\n  <button id=\"toggle\" type=\"button\" title=\"Tampilkan hanya peta\">Sembunyikan panel</button>\n</div>\n\n<div id=\"toast\" role=\"status\"></div>\n<script src=\"https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js\"></script>\n<script>\n// Pembacaan data Garmin/COROS di BROWSER (Worker tidak boleh mengurai JSON besar: batas 10 ms CPU).\r\n// Logikanya sama dengan lib.js versi Node.\r\n(function (root) {\r\n  var num = function (v) { return (v === null || v === undefined || v === '' ? null : (isFinite(+v) ? +v : null)); };\r\n  function toMs(v) {\r\n    if (v === null || v === undefined) return null;\r\n    if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;\r\n    var t = Date.parse(v);\r\n    return isNaN(t) ? null : t;\r\n  }\r\n  function pick(o, keys) {\r\n    for (var i = 0; i < keys.length; i++) if (o[keys[i]] !== undefined && o[keys[i]] !== null) return o[keys[i]];\r\n    return undefined;\r\n  }\r\n  // Ratakan objek (sampai 3 tingkat) supaya {location:{lat,lon}} atau {fitnessPointData:{speed}} terbaca.\r\n  function flat(o) {\r\n    var f = {};\r\n    var keys = Object.keys(o);\r\n    keys.forEach(function (k) { var v = o[k]; if (v === null || typeof v !== 'object') f[k] = v; });\r\n    function dive(obj, depth) {\r\n      Object.keys(obj).forEach(function (k) {\r\n        var v = obj[k];\r\n        if (v === null || v === undefined) return;\r\n        if (typeof v !== 'object') { if (f[k] === undefined) f[k] = v; }\r\n        else if (!Array.isArray(v) && depth < 3) dive(v, depth + 1);\r\n      });\r\n    }\r\n    keys.forEach(function (k) { var v = o[k]; if (v && typeof v === 'object' && !Array.isArray(v)) dive(v, 1); });\r\n    return f;\r\n  }\r\n  var TIME_KEYS = ['dateTime', 'time', 'timestamp', 'ts', 'utc', 'date', 'recordTime', 'startTime', 'recordedAt', 'eventTime', 'at'];\r\n  function normPoint(o) {\r\n    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;\r\n    var f = flat(o);\r\n    var lat = num(pick(f, ['lat', 'latitude', 'Lat', 'Latitude']));\r\n    var lon = num(pick(f, ['lon', 'lng', 'long', 'longitude', 'Lon', 'Lng', 'Longitude']));\r\n    if (lat === null || lon === null) return null;\r\n    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;\r\n    if (lat === 0 && lon === 0) return null;\r\n    var traw = pick(f, TIME_KEYS);\r\n    return {\r\n      lat: lat, lon: lon,\r\n      t: toMs(traw),\r\n      traw: traw,\r\n      speed: num(pick(f, ['speedMetersPerSec', 'speed', 'velocity', 'spd'])),\r\n      hr: num(pick(f, ['heartRateBeatsPerMin', 'heartRate', 'hr', 'heart_rate', 'bpm'])),\r\n      alt: num(pick(f, ['altitude', 'alt', 'elevation', 'ele'])),\r\n      dist: num(pick(f, ['totalDistanceMeters', 'distanceMeters', 'distance', 'dist', 'totalDistance', 'watchDistance', 'meters'])),\r\n      raw: o\r\n    };\r\n  }\r\n  function metaOf(j) {\r\n    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;\r\n    var out = {};\r\n    Object.keys(j).forEach(function (k) {\r\n      var v = j[k];\r\n      out[k] = (Array.isArray(v) && v.length > 5) ? '[' + v.length + ' item]' : v;\r\n    });\r\n    return out;\r\n  }\r\n  function extractPoints(json) {\r\n    var best = [], seen = [];\r\n    (function walk(n, depth) {\r\n      if (!n || typeof n !== 'object' || depth > 8 || seen.indexOf(n) >= 0) return;\r\n      seen.push(n);\r\n      if (Array.isArray(n)) {\r\n        var pts = [];\r\n        for (var i = 0; i < n.length; i++) { var p = normPoint(n[i]); if (p) pts.push(p); }\r\n        if (pts.length > best.length) best = pts;\r\n        for (var k = 0; k < n.length; k++) if (n[k] && typeof n[k] === 'object') walk(n[k], depth + 1);\r\n      } else {\r\n        Object.keys(n).forEach(function (key) { walk(n[key], depth + 1); });\r\n      }\r\n    })(json, 0);\r\n    if (!best.length) {\r\n      var single = normPoint(json) || normPoint(json && (json.current || json.position || json.last));\r\n      if (single) best = [single];\r\n    }\r\n    return best;\r\n  }\r\n  // COROS: cari JSON yang tertanam di HTML.\r\n  function jsonFromHtml(text) {\r\n    var m = text.match(/<script[^>]*type=\"application\\/json\"[^>]*>([\\s\\S]*?)<\\/script>/i) ||\r\n      text.match(/__INITIAL_STATE__\\s*=\\s*(\\{[\\s\\S]*?\\});?\\s*<\\/script>/i);\r\n    if (m) { try { return JSON.parse(m[1]); } catch (e) { /* abaikan */ } }\r\n    return null;\r\n  }\r\n  var api = { normPoint: normPoint, metaOf: metaOf, extractPoints: extractPoints, jsonFromHtml: jsonFromHtml };\r\n  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LTParse = api;\r\n})(typeof window !== 'undefined' ? window : this);\r\n\n</script>\n<script>\n(function () {\n  var AUTHKEY = 'ltm.auth.v1', TRAILKEY = 'ltm.trail.v1';\n  var MAX_POINTS = 3000, ROUTE_OFF = 1500;\n\n  var map = L.map('map', { preferCanvas: true }).setView([-2.5, 118], 5);\n  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {\n    maxZoom: 19,\n    attribution: '&copy; <a href=\"https://www.openstreetmap.org/copyright\">OpenStreetMap</a> contributors'\n  }).addTo(map);\n\n  var runners = [], routes = [], primaryId = null, isAdmin = false;\n  var gpxOn = true, routeMeta = []; // gpxOn: diatur admin; bila mati, rute tidak digambar & tidak dipakai mengurutkan pelari\n  var timer = null, paused = false, autoFit = true, serverInterval = 30;\n  var eventInfo = null, eventList = [], viewing = null;\n  var auth = { token: '', exp: 0 };\n  var trailPref = {};\n  try { var a0 = JSON.parse(localStorage.getItem(AUTHKEY) || 'null'); if (a0 && a0.token && a0.exp > Date.now()) auth = a0; } catch (e) { /* abaikan */ }\n  try { trailPref = JSON.parse(localStorage.getItem(TRAILKEY) || '{}') || {}; } catch (e) { trailPref = {}; }\n  function saveAuth() { try { if (auth.token) localStorage.setItem(AUTHKEY, JSON.stringify(auth)); else localStorage.removeItem(AUTHKEY); } catch (e) { /* abaikan */ } }\n  function saveTrail() { try { localStorage.setItem(TRAILKEY, JSON.stringify(trailPref)); } catch (e) { /* abaikan */ } }\n\n  function $(id) { return document.getElementById(id); }\n  function el(tag, cls, text) {\n    var e = document.createElement(tag);\n    if (cls) e.className = cls;\n    if (text !== undefined) e.textContent = text;\n    return e;\n  }\n  var toastT = null;\n  function toast(msg) {\n    var t = $('toast');\n    t.textContent = msg; t.style.display = 'block';\n    clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 5000);\n  }\n\n  // ---- Warna acak (menghindari warna yang mirip dengan pelari/rute lain) ----\n  function hslToHex(h, s, l) {\n    s /= 100; l /= 100;\n    var a = s * Math.min(l, 1 - l);\n    function f(n) { var k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1))); }\n    return '#' + [f(0), f(8), f(4)].map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');\n  }\n  function hexHue(hex) {\n    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');\n    if (!m) return null;\n    var r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;\n    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;\n    if (!d) return null;\n    var h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;\n    h *= 60; if (h < 0) h += 360;\n    return h;\n  }\n  function randomColor() {\n    var used = [];\n    runners.concat(routes).forEach(function (x) { var h = hexHue(x.color); if (h !== null) used.push(h); });\n    var best = Math.random() * 360, bestScore = -1;\n    for (var i = 0; i < 24; i++) {\n      var h = Math.random() * 360, score = 360;\n      used.forEach(function (u) { var d = Math.abs(h - u); d = Math.min(d, 360 - d); if (d < score) score = d; });\n      if (score > bestScore) { bestScore = score; best = h; }\n    }\n    return hslToHex(best, 65 + Math.random() * 20, 40 + Math.random() * 8);\n  }\n\n  function hav(a, b) {\n    var R = 6371000, toR = Math.PI / 180;\n    var dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;\n    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +\n      Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);\n    return 2 * R * Math.asin(Math.sqrt(s));\n  }\n  // Titik terakhir dengan detail (dari /api/live); cadangan: titik terakhir pada garis.\n  function lastOf(r) { return r.last || r.points[r.points.length - 1]; }\n  function fmtPace(speed) {\n    if (!speed || speed < 0.3) return '-';\n    var s = 1000 / speed, m = Math.floor(s / 60), r = Math.round(s % 60);\n    if (r === 60) { m++; r = 0; }\n    return m + ':' + (r < 10 ? '0' : '') + r + ' /km';\n  }\n  function ago(t) {\n    if (!t) return '';\n    var s = Math.max(0, Math.round((Date.now() - t) / 1000));\n    if (s < 60) return s + ' dtk lalu';\n    if (s < 3600) return Math.round(s / 60) + ' mnt lalu';\n    return Math.round(s / 3600) + ' jam lalu';\n  }\n  var STALE_MS = 5 * 60000; // tidak ada titik baru > 5 menit = ditandai\n  function lastAge(r) {\n    var last = lastOf(r);\n    return last && last.t ? Date.now() - last.t : 0;\n  }\n  function isStale(r) { return r.status === 'live' && lastAge(r) > STALE_MS; }\n  function fmtGap(ms) {\n    var m = Math.floor(ms / 60000);\n    if (m < 60) return m + ' mnt';\n    return Math.floor(m / 60) + ' j ' + (m % 60) + ' mnt';\n  }\n  function fmtTime(t) { return t ? new Date(t).toLocaleString('id-ID') : '-'; }\n  function json(o) {\n    var s;\n    try { s = JSON.stringify(o, null, 2); } catch (e) { s = String(o); }\n    if (s === undefined) s = '(tidak ada)';\n    return s.length > 4000 ? s.slice(0, 4000) + '\\n... (dipotong)' : s;\n  }\n\n  // ---- API ke Worker ----\n  function logout(silent) {\n    auth = { token: '', exp: 0 }; saveAuth(); isAdmin = false;\n    updateAuthUI(); render(); renderRoutes();\n    if (!silent) toast('Anda keluar dari mode admin');\n  }\n  async function api(path, body) {\n    var opt = { headers: {} };\n    if (auth.token) opt.headers.Authorization = 'Bearer ' + auth.token;\n    if (body !== undefined) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }\n    var res = await fetch(path, opt);\n    var data = null;\n    try { data = await res.json(); } catch (e) { /* abaikan */ }\n    if (!res.ok) {\n      if (res.status === 401 && auth.token && path !== '/api/login') { logout(true); throw new Error('Sesi admin berakhir, silakan login lagi'); }\n      throw new Error((data && data.error) || ('HTTP ' + res.status));\n    }\n    return data;\n  }\n\n  // ---- Penanda dan garis jejak pelari (hanya garis, tanpa titik) ----\n  function makeIcon(r) {\n    var d = el('div', 'pin', (r.name || '?').trim().charAt(0).toUpperCase());\n    d.style.background = r.color;\n    return L.divIcon({ className: '', html: d, iconSize: [26, 26], iconAnchor: [13, 13] });\n  }\n  function ensureLine(r) {\n    if (!r.line) r.line = L.polyline([], { color: r.color, weight: 4, opacity: 0.85 }).addTo(map);\n  }\n  function ensureMarker(r, last) {\n    if (r.marker) return;\n    r.marker = L.marker([last.lat, last.lon], { icon: makeIcon(r), zIndexOffset: 500 }).addTo(map);\n    r.marker.bindTooltip(r.name || 'Pelari', { permanent: true, direction: 'top', offset: [0, -14], className: 'rlabel' });\n  }\n  function setTrailVisible(r) {\n    var l = r.line;\n    if (!l) return;\n    if (r.trail) { if (!map.hasLayer(l)) l.addTo(map); }\n    else if (map.hasLayer(l)) map.removeLayer(l);\n  }\n\n  // Garis jejak: daftar {t,lat,lon} yang sudah diringkas server; titik terbaru dari /api/live ditambahkan di ujungnya.\n  function pushPoint(r, p) {\n    var lp = r.points[r.points.length - 1];\n    if (lp && lp.t >= p.t) return;\n    r.points.push({ t: p.t, lat: p.lat, lon: p.lon });\n    if (r.points.length > MAX_POINTS) r.points = r.points.filter(function (_, i) { return i % 2 === 0 || i > r.points.length - 500; });\n  }\n  // Putar ulang (arsip): posisi tiap pelari pada waktu T, diinterpolasi dari garis yang tersimpan.\n  var replayT = null, replayTimer = null, tMin = 0, tMax = 0;\n  function posAt(r, T) {\n    var p = r.points, n = p.length;\n    if (!n || T < p[0].t) return null;\n    if (T >= p[n - 1].t) return { lat: p[n - 1].lat, lon: p[n - 1].lon, idx: n - 1 };\n    var lo = 0, hi = n - 1;\n    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (p[mid].t <= T) lo = mid; else hi = mid; }\n    var f = (T - p[lo].t) / ((p[hi].t - p[lo].t) || 1);\n    return { lat: p[lo].lat + (p[hi].lat - p[lo].lat) * f, lon: p[lo].lon + (p[hi].lon - p[lo].lon) * f, idx: lo };\n  }\n  function drawAt(r, T) {\n    var pos = posAt(r, T);\n    r.drawKey = null;\n    if (!pos) {\n      r.line.setLatLngs([]);\n      if (r.marker && map.hasLayer(r.marker)) map.removeLayer(r.marker);\n      return;\n    }\n    var ll = [];\n    for (var i = 0; i <= pos.idx; i++) ll.push([r.points[i].lat, r.points[i].lon]);\n    ll.push([pos.lat, pos.lon]);\n    r.line.setLatLngs(ll);\n    ensureMarker(r, pos);\n    if (!map.hasLayer(r.marker)) r.marker.addTo(map);\n    r.marker.setLatLng([pos.lat, pos.lon]);\n    setTrailVisible(r);\n  }\n  function fmtElapsed(ms) {\n    var m = Math.max(0, Math.floor(ms / 60000));\n    return 'T+' + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + (m % 60);\n  }\n  function setReplay(frac) {\n    replayT = tMin + frac * (tMax - tMin);\n    $('rp-slider').value = String(Math.round(frac * 1000));\n    $('rp-clock').textContent = fmtElapsed(replayT - tMin) + ' · ' + new Date(replayT).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });\n    runners.forEach(draw);\n  }\n  function stopReplay() {\n    clearInterval(replayTimer); replayTimer = null;\n    $('rp-play').textContent = '▶ Putar ulang';\n  }\n  function playReplay() {\n    if (replayTimer) { stopReplay(); return; }\n    if (!(tMax > tMin)) return;\n    var cur = replayT === null || replayT >= tMax ? tMin : replayT;\n    var speed = +$('rp-speed').value;\n    $('rp-play').textContent = '⏸ Jeda';\n    var last = Date.now();\n    replayTimer = setInterval(function () {\n      var now = Date.now(); cur += (now - last) * speed; last = now;\n      if (cur >= tMax) { cur = tMax; setReplay(1); stopReplay(); return; }\n      setReplay((cur - tMin) / (tMax - tMin));\n    }, 150);\n  }\n  function dimMarker(r) {\n    var pin = r.marker && r.marker.getElement() && r.marker.getElement().querySelector('.pin');\n    if (pin) pin.classList.toggle('old', isStale(r));\n  }\n  function draw(r) {\n    ensureLine(r);\n    if (viewing && replayT !== null) { drawAt(r, replayT); return; }\n    var last = lastOf(r);\n    var key = r.points.length + ':' + (last && last.t);\n    if (r.drawKey !== key) {\n      r.line.setLatLngs(r.points.map(function (p) { return [p.lat, p.lon]; }));\n      r.drawKey = key;\n    }\n    if (last) {\n      ensureMarker(r, last);\n      r.marker.setLatLng([last.lat, last.lon]);\n    }\n    dimMarker(r);\n    setTrailVisible(r);\n  }\n  function eraseRunner(r) {\n    [r.line, r.marker].forEach(function (l) { if (l && map.hasLayer(l)) map.removeLayer(l); });\n  }\n\n  function fitAll() {\n    var b = [];\n    runners.forEach(function (r) { r.points.forEach(function (p) { b.push([p.lat, p.lon]); }); });\n    if (!b.length) routes.forEach(function (rt) { (rt.segs || []).forEach(function (s) { s.forEach(function (p) { b.push(p); }); }); });\n    if (b.length) map.fitBounds(b, { padding: [40, 40], maxZoom: 17 });\n  }\n\n  // ---- Rute GPX: gambar, indeks jarak, dan urutan pelari ----\n  function hasLoadedRoute(rt) { return rt && rt.segs; }\n  function primaryRoute() {\n    var rt = routes.filter(function (x) { return x.id === primaryId && hasLoadedRoute(x); })[0];\n    return rt || routes.filter(hasLoadedRoute)[0] || null;\n  }\n  function drawRoute(rt) {\n    if (rt.layer) map.removeLayer(rt.layer);\n    var g = L.layerGroup();\n    rt.segs.forEach(function (seg) {\n      var pl = L.polyline(seg, { color: rt.color, weight: 5, opacity: 0.65, dashArray: '10 8', interactive: false });\n      g.addLayer(pl);\n    });\n    var first = rt.segs[0][0], lastSeg = rt.segs[rt.segs.length - 1], end = lastSeg[lastSeg.length - 1];\n    g.addLayer(L.circleMarker(first, { radius: 7, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).bindTooltip('Start · ' + rt.name));\n    g.addLayer(L.circleMarker(end, { radius: 7, color: '#fff', weight: 2, fillColor: '#111827', fillOpacity: 1 }).bindTooltip('Finish · ' + rt.name));\n    (rt.wpts || []).forEach(function (w) {\n      var m = L.circleMarker([w.lat, w.lon], { radius: 4, color: '#fff', weight: 1, fillColor: '#6b7280', fillOpacity: 1 });\n      if (w.name) m.bindTooltip(w.name);\n      g.addLayer(m);\n    });\n    g.addTo(map);\n    g.eachLayer(function (l) { if (l.bringToBack && l instanceof L.Polyline && !(l instanceof L.CircleMarker)) l.bringToBack(); });\n    rt.layer = g; rt.flat = null;\n  }\n  function routeIndex(rt) {\n    if (rt.flat) return rt.flat;\n    var pts = [], cum = [], d = 0;\n    rt.segs.forEach(function (seg) {\n      seg.forEach(function (p) {\n        if (pts.length) d += hav({ lat: pts[pts.length - 1][0], lon: pts[pts.length - 1][1] }, { lat: p[0], lon: p[1] });\n        pts.push(p); cum.push(d);\n      });\n    });\n    rt.flat = { pts: pts, cum: cum, total: d };\n    return rt.flat;\n  }\n  // Posisi pelari diproyeksikan ke titik terdekat pada rute -> jarak tempuh di sepanjang rute.\n  function progressOn(rt, lat, lon) {\n    var f = routeIndex(rt), best = Infinity, bestD = 0, k = Math.cos(lat * Math.PI / 180), M = 111320;\n    for (var i = 0; i < f.pts.length - 1; i++) {\n      var ax = (f.pts[i][1] - lon) * k * M, ay = (f.pts[i][0] - lat) * M;\n      var bx = (f.pts[i + 1][1] - lon) * k * M, by = (f.pts[i + 1][0] - lat) * M;\n      var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;\n      var t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;\n      var px = ax + t * dx, py = ay + t * dy, d2 = px * px + py * py;\n      if (d2 < best) { best = d2; bestD = f.cum[i] + t * (f.cum[i + 1] - f.cum[i]); }\n    }\n    var scale = rt.km > 0 && f.total > 0 ? (rt.km * 1000) / f.total : 1;\n    return { along: bestD * scale, off: Math.sqrt(best), total: rt.km > 0 ? rt.km * 1000 : f.total };\n  }\n  // Urutan: jika ada rute GPX, pelari diurutkan dari yang paling jauh menempuh rute; tanpa rute, urutan penambahan.\n  function ranked() {\n    if (viewing) return runners.slice().sort(function (a, b) { return ((b.km || 0) - (a.km || 0)) || (a.order - b.order); });\n    var rt = primaryRoute();\n    if (!rt) { runners.forEach(function (r) { r.prog = null; }); return runners.slice(); }\n    runners.forEach(function (r) {\n      var last = lastOf(r);\n      if (!last) { r.prog = null; return; }\n      var key = last.lat + ',' + last.lon + '|' + rt.id;\n      if (r.progKey !== key) { r.progKey = key; r.prog = progressOn(rt, last.lat, last.lon); }\n    });\n    function score(r) { return r.prog && r.prog.off <= ROUTE_OFF ? r.prog.along : -1; }\n    return runners.slice().sort(function (a, b) { return (score(b) - score(a)) || (a.order - b.order); });\n  }\n\n  // ---- Panel detail ----\n  function buildDetail(r, last) {\n    var d = el('div', 'detail');\n    d.addEventListener('click', function (ev) { ev.stopPropagation(); });\n    var kv = el('div', 'kv');\n    function add(k, v) { kv.appendChild(el('div', 'k', k)); kv.appendChild(el('div', 'v', v)); }\n    var first = r.points[0]; // t dalam ms\n    add('Status', r.status + (r.message ? ' — ' + r.message : ''));\n    add('Sumber', r.src === 'garmin' ? 'Garmin LiveTrack' : r.src === 'coros' ? 'COROS' : '-');\n    if (isAdmin && r.url) add('Link', r.url);\n    if (r.note) add('Catatan', r.note);\n    add('Titik tersimpan di server', String(r.count || 0));\n    add('Diperbarui server', fmtTime(r.fetchedAt));\n    if (last) {\n      add('Posisi', last.lat.toFixed(6) + ', ' + last.lon.toFixed(6));\n      add('Titik pertama', fmtTime(first && first.t));\n      add('Titik terakhir', fmtTime(last.t) + (last.t ? ' (' + ago(last.t) + ')' : ''));\n      add('Kecepatan', last.speed === null || last.speed === undefined ? '-' :\n        last.speed.toFixed(2) + ' m/s · ' + (last.speed * 3.6).toFixed(1) + ' km/jam · ' + fmtPace(last.speed));\n      add('Detak jantung', last.hr ? Math.round(last.hr) + ' bpm' : '-');\n      add('Ketinggian', last.alt === null || last.alt === undefined ? '-' : Math.round(last.alt) + ' m');\n      add('Jarak dari perangkat', last.dist ? (last.dist / 1000).toFixed(3) + ' km' : '-');\n      add('Jarak total', (r.km || 0).toFixed(3) + ' km');\n      if (r.prog) add('Posisi di rute', r.prog.off > ROUTE_OFF ? 'di luar rute (' + (r.prog.off / 1000).toFixed(1) + ' km dari jalur)' :\n        (r.prog.along / 1000).toFixed(2) + ' dari ' + (r.prog.total / 1000).toFixed(2) + ' km');\n    }\n    d.appendChild(kv);\n    if (r.sum && r.sum.hourly && r.sum.hourly.length) {\n      d.appendChild(el('h4', null, 'Jarak per jam (km)'));\n      var bars = el('div'); bars.style.cssText = 'display:flex;align-items:flex-end;gap:2px;height:48px';\n      var mx = Math.max.apply(null, r.sum.hourly) || 1;\n      r.sum.hourly.forEach(function (km, i) {\n        var b = el('div'); b.title = 'Jam ke-' + (i + 1) + ': ' + km.toFixed(2) + ' km';\n        b.style.cssText = 'flex:1;min-width:2px;background:' + r.color + ';height:' + Math.max(2, Math.round(km / mx * 100)) + '%';\n        bars.appendChild(b);\n      });\n      d.appendChild(bars);\n    }\n    if (last) {\n      var a = el('a', null, 'Buka posisi di Google Maps');\n      a.href = mapsUrl(last); a.target = '_blank'; a.rel = 'noopener';\n      a.style.display = 'inline-block'; a.style.marginTop = '6px';\n      d.appendChild(a);\n    }\n    return d;\n  }\n  function mapsUrl(p) { return 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lon; }\n\n  function ico(text, title, fn, cls) {\n    var b = el('button', 'ico' + (cls ? ' ' + cls : ''), text);\n    b.type = 'button'; b.title = title;\n    b.addEventListener('click', function (ev) { ev.stopPropagation(); fn(b); });\n    return b;\n  }\n\n  function render() {\n    var list = $('list');\n    list.textContent = '';\n    if (cfgError) { list.appendChild(el('div', 'msg', cfgError)); return; }\n    if (!runners.length) { list.appendChild(el('div', 'empty', isAdmin ? 'Belum ada pelari. Tempel link live track di atas.' : 'Belum ada pelari yang didaftarkan admin.')); return; }\n    var hasRoute = !!primaryRoute();\n    var stale = runners.filter(isStale);\n    if (stale.length) {\n      var al = el('div', 'alert', '⚠ ' + stale.length + ' pelari tidak mengirim titik > 5 menit: ' +\n        stale.map(function (r) { return (r.name || 'Pelari') + ' (' + fmtGap(lastAge(r)) + ')'; }).join(', '));\n      list.appendChild(al);\n    }\n    ranked().forEach(function (r, idx) {\n      var last = lastOf(r);\n      var row = el('div', 'runner');\n      var dot = el('div', 'dot'); dot.style.background = r.color;\n      var head = el('div');\n      if (hasRoute || viewing) head.appendChild(el('span', 'rank', '#' + (idx + 1)));\n      head.appendChild(el('span', 'name', r.name || 'Pelari'));\n      var st = isStale(r);\n      var badge = el('span', 'badge ' + r.status, r.status === 'live' ? 'live' : r.status === 'ended' ? 'selesai' : r.status === 'waiting' ? 'menunggu' : r.status === 'unsupported' ? 'tidak didukung' : 'error');\n      badge.style.marginLeft = '8px'; head.appendChild(badge);\n      if (st) {\n        var sb = el('span', 'badge stale', '⚠ diam ' + fmtGap(lastAge(r)));\n        sb.title = 'Titik terakhir diterima ' + fmtTime(last && last.t) + '. Posisi di peta sudah usang.';\n        sb.style.marginLeft = '6px'; head.appendChild(sb);\n        row.className += ' isstale';\n      }\n\n      var acts = el('div', 'acts');\n      var maps = ico('📍', 'Buka lokasi pelari di Google Maps', function () { if (last) window.open(mapsUrl(last), '_blank', 'noopener'); });\n      if (!last) maps.disabled = true;\n      acts.appendChild(maps);\n      acts.appendChild(ico('👣', r.trail ? 'Sembunyikan jejak' : 'Tampilkan jejak', function () {\n        r.trail = !r.trail; trailPref[r.id] = r.trail; saveTrail(); setTrailVisible(r); render();\n      }, r.trail ? '' : 'off'));\n      if (isAdmin) {\n        var cp = el('input', 'cpick'); cp.type = 'color'; cp.value = /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#e6194b'; cp.title = 'Warna pelari';\n        cp.addEventListener('click', function (ev) { ev.stopPropagation(); });\n        cp.addEventListener('change', function () { adminOp({ op: 'updateRunner', id: r.id, color: cp.value }); });\n        acts.appendChild(cp);\n        acts.appendChild(ico('✎', 'Ubah nama / link', function () { editRunner(r); }));\n        acts.appendChild(ico('✕', 'Hapus pelari', function () {\n          if (confirm('Hapus pelari \"' + r.name + '\"?')) adminOp({ op: 'removeRunner', id: r.id });\n        }));\n      }\n      row.appendChild(dot); row.appendChild(head); row.appendChild(acts);\n\n      var parts = [];\n      if (last) {\n        parts.push((r.km || 0).toFixed(2) + ' km');\n        parts.push(fmtPace(last.speed));\n        if (last.hr) parts.push(Math.round(last.hr) + ' bpm');\n        if (last.alt !== null && last.alt !== undefined) parts.push(Math.round(last.alt) + ' m');\n        if (last.t && !st) parts.push(ago(last.t));\n      }\n      if (viewing && r.sum) {\n        parts = [(r.km || 0).toFixed(2) + ' km'];\n        if (r.sum.firstT && r.sum.lastT > r.sum.firstT) {\n          var dur = r.sum.lastT - r.sum.firstT;\n          parts.push(fmtGap(dur));\n          if (r.km > 0.05) parts.push(fmtPace(r.km * 1000 / (dur / 1000)));\n        }\n      }\n      var statsEl = el('div', 'stats', parts.join(' · '));\n      if (st) {\n        var oldEl = el('span', 'old', 'data terakhir ' + fmtGap(lastAge(r)) + ' lalu');\n        if (parts.length) statsEl.appendChild(document.createTextNode(' · '));\n        statsEl.appendChild(oldEl);\n      }\n      row.appendChild(statsEl);\n      if (hasRoute && r.prog) {\n        row.appendChild(el('div', 'progress', r.prog.off > ROUTE_OFF ? 'Di luar rute' :\n          'Rute: ' + (r.prog.along / 1000).toFixed(2) + ' / ' + (r.prog.total / 1000).toFixed(2) + ' km'));\n      }\n      if (r.message && r.status !== 'live') row.appendChild(el('div', 'msg', r.message));\n      if (r.open) { row.className += ' open'; row.appendChild(buildDetail(r, last)); }\n      row.addEventListener('click', function () {\n        r.open = !r.open;\n        if (last) map.setView([last.lat, last.lon], Math.max(map.getZoom(), 15));\n        render();\n      });\n      list.appendChild(row);\n    });\n  }\n\n  function renderRoutes() {\n    var box = $('gpx-list');\n    box.textContent = '';\n    var list = gpxOn ? routes : routeMeta;\n    if (!gpxOn) box.appendChild(el('div', 'alert', 'GPX nonaktif: rute tidak tampil di peta dan tidak dipakai mengurutkan pelari.'));\n    if (!list.length) { box.appendChild(el('div', 'empty', 'Belum ada rute. Unggah file GPX di atas.')); return; }\n    var pr = gpxOn ? primaryRoute() : null;\n    list.forEach(function (rt) {\n      var row = el('div', 'route');\n      var dot = el('div', 'dot'); dot.style.background = rt.color;\n      var info = el('div');\n      var nm = el('span', 'rname', rt.name); nm.addEventListener('click', function () { zoomRoute(rt); });\n      info.appendChild(nm);\n      info.appendChild(el('span', 'stats', ' · ' + (rt.km ? rt.km.toFixed(2) + ' km' : '-')));\n      if (pr && pr.id === rt.id) info.appendChild(el('span', 'tag', '  ★ acuan urutan'));\n      row.appendChild(dot); row.appendChild(info);\n      var acts = el('div', 'acts');\n      acts.appendChild(ico('🔍', 'Lihat rute di peta', function () { zoomRoute(rt); }));\n      if (isAdmin) {\n        acts.appendChild(ico('★', 'Jadikan acuan urutan pelari', function () { adminOp({ op: 'setPrimary', id: rt.id }); }));\n        acts.appendChild(ico('✕', 'Hapus rute', function () { if (confirm('Hapus rute \"' + rt.name + '\"?')) adminOp({ op: 'removeRoute', id: rt.id }); }));\n      }\n      row.appendChild(acts);\n      box.appendChild(row);\n    });\n  }\n  function zoomRoute(rt) {\n    if (!rt.segs) return;\n    var b = []; rt.segs.forEach(function (s) { s.forEach(function (p) { b.push(p); }); });\n    autoFit = false;\n    map.fitBounds(b, { padding: [40, 40] });\n  }\n\n  // ---- Konfigurasi dari server (pelari + rute) ----\n  var cfgError = '', gpxOpened = false;\n  function syncRunners(list) {\n    var byId = {}; runners.forEach(function (r) { byId[r.id] = r; });\n    var seen = {}, next = [];\n    list.forEach(function (c, i) {\n      seen[c.id] = 1;\n      var r = byId[c.id];\n      if (!r) {\n        r = { id: c.id, points: [], status: 'waiting', message: '', km: 0, trail: trailPref[c.id] !== false, needTracks: true };\n      }\n      var recolor = r.color && r.color !== c.color, rename = r.name !== undefined && r.name !== c.name;\n      r.name = c.name; r.color = c.color; r.url = c.url || ''; r.order = i;\n      if (recolor) { if (r.line) r.line.setStyle({ color: r.color }); r.drawKey = null; }\n      if (r.marker && (recolor || rename)) { r.marker.setIcon(makeIcon(r)); r.marker.setTooltipContent(r.name || 'Pelari'); }\n      if (recolor || rename) draw(r);\n      next.push(r);\n    });\n    runners.forEach(function (r) { if (!seen[r.id]) eraseRunner(r); });\n    runners = next;\n  }\n  function syncRoutes(meta, primary) {\n    primaryId = primary;\n    var keep = {}; meta.forEach(function (m) { keep[m.id] = 1; });\n    routes = routes.filter(function (rt) { if (keep[rt.id]) return true; if (rt.layer) map.removeLayer(rt.layer); return false; });\n    var byId = {}; routes.forEach(function (rt) { byId[rt.id] = rt; });\n    routes = meta.map(function (m) {\n      var rt = byId[m.id] || { id: m.id };\n      var recolor = rt.color && rt.color !== m.color;\n      rt.name = m.name; rt.km = m.km; rt.color = m.color;\n      if (recolor && rt.segs) drawRoute(rt);\n      if (!rt.segs && !rt.loading) {\n        rt.loading = true;\n        api('/api/route?id=' + encodeURIComponent(rt.id)).then(function (d) {\n          rt.segs = d.segs; rt.wpts = d.wpts || [];\n          drawRoute(rt); runners.forEach(function (r) { r.progKey = null; });\n          if (autoFit && !runners.some(function (r) { return r.points.length; })) fitAll();\n          render(); renderRoutes();\n        }).catch(function () { /* dicoba lagi pada polling berikutnya */ }).then(function () { rt.loading = false; });\n      }\n      return rt;\n    });\n  }\n  async function loadConfig() {\n    try {\n      var d = await api('/api/config');\n      cfgError = '';\n      isAdmin = !!d.admin;\n      if (auth.token && !isAdmin) { auth = { token: '', exp: 0 }; saveAuth(); }\n      if (d.interval && d.interval !== serverInterval) { serverInterval = d.interval; schedule(); }\n      $('interval').value = String(serverInterval);\n      eventInfo = d.event || null; eventList = d.events || [];\n      renderPending(d.pending || []);\n      gpxOn = d.useGpx !== false; routeMeta = d.routes || [];\n      $('gpx-use').checked = gpxOn;\n      var rtMeta = gpxOn ? routeMeta : [], prim = gpxOn ? (d.primary || null) : null;\n      if (!viewing) {\n        syncRunners(d.runners || []);\n        syncRoutes(rtMeta, prim);\n      } else syncRoutes(rtMeta, prim);\n      updateAuthUI(); renderEvent(); render(); renderRoutes();\n      if (routes.length && !gpxOpened) { gpxOpened = true; $('gpx').open = true; }\n      if (!viewing) await pollLive();\n    } catch (e) {\n      cfgError = 'Tidak bisa memuat daftar pelari: ' + e.message;\n      render();\n    }\n  }\n  var pendOpened = false;\n  function renderPending(items) {\n    $('pend-n').textContent = items.length;\n    var box = $('pend-list');\n    // jangan bangun ulang saat admin sedang mengetik nama di antrean\n    var sig = JSON.stringify(items.map(function (p) { return p.id; }));\n    if (box.dataset.sig === sig) return;\n    box.dataset.sig = sig;\n    box.textContent = '';\n    if (!items.length) { box.appendChild(el('div', 'empty', 'Tidak ada link yang menunggu konfirmasi.')); return; }\n    if (!pendOpened) { pendOpened = true; $('pend').open = true; }\n    items.forEach(function (p) {\n      var card = el('div', 'detail');\n      card.appendChild(el('div', '', (p.platform === 'coros' ? 'COROS' : 'Garmin') + ' · ' + (p.email || '-') + ' · ' + fmtTime(Date.parse(p.receivedAt))));\n      if (p.subject) card.appendChild(el('div', 'stats', p.subject));\n      var nm = document.createElement('input');\n      nm.value = p.name; nm.maxLength = 60; nm.style.width = '100%'; nm.style.margin = '6px 0';\n      card.appendChild(nm);\n      var row = el('div', 'row'); row.style.margin = '0';\n      var ok = el('button', 'primary', 'Terima'), no = el('button', '', 'Tolak');\n      ok.type = no.type = 'button';\n      ok.addEventListener('click', function () { adminOp({ op: 'approvePending', id: p.id, name: nm.value, color: randomColor() }); });\n      no.addEventListener('click', function () { if (confirm('Tolak link dari \"' + p.name + '\"?')) adminOp({ op: 'rejectPending', id: p.id }); });\n      row.appendChild(ok); row.appendChild(no); card.appendChild(row);\n      box.appendChild(card);\n    });\n  }\n  async function adminOp(body) {\n    try {\n      var res = await api('/api/admin', body);\n      await loadConfig();\n      return res;\n    } catch (e) { toast(e.message); return null; }\n  }\n  function editRunner(r) {\n    var name = prompt('Nama pelari:', r.name);\n    if (name === null) return;\n    var url = prompt('Link live track (kosongkan = tidak diubah):', r.url || '');\n    var body = { op: 'updateRunner', id: r.id, name: name };\n    if (url && url.trim() && url.trim() !== r.url) body.url = url.trim();\n    adminOp(body);\n  }\n\n  function updateAuthUI() {\n    $('who').textContent = isAdmin ? 'Mode admin' : 'Tamu (hanya melihat)';\n    $('login-toggle').hidden = isAdmin;\n    $('logout').hidden = !isAdmin;\n    if (isAdmin) $('login').hidden = true;\n    $('add').hidden = !isAdmin;\n    $('io').hidden = !isAdmin;\n    $('pend').hidden = !isAdmin;\n    $('gpx-admin').hidden = !isAdmin;\n    $('interval-wrap').hidden = !isAdmin;\n    $('pause').hidden = !isAdmin;\n    $('gpx').hidden = !isAdmin;\n    if (!isAdmin && paused) { paused = false; $('pause').textContent = 'Jeda'; }\n  }\n\n  // ---- Isi respons mentah dari Garmin/COROS dibaca di sini (browser), bukan di Worker ----\n  // ---- Data dari server (server yang mengambil dari Garmin/COROS; browser hanya membaca) ----\n  var liveEventId = null, tracksLoading = false;\n  async function loadTracks(eid) {\n    if (tracksLoading) return;\n    tracksLoading = true;\n    try {\n      var d = await api('/api/tracks' + (eid ? '?event=' + encodeURIComponent(eid) : ''));\n      var tr = d.tracks || {};\n      runners.forEach(function (r) {\n        var a = tr[r.id] || [];\n        r.points = a.map(function (q) { return { t: q[0] * 1000, lat: q[1], lon: q[2] }; });\n        r.drawKey = null;\n      });\n      liveEventId = d.event ? d.event.id : null;\n      return d;\n    } catch (e) { toast('Gagal memuat jejak: ' + e.message); }\n    finally { tracksLoading = false; }\n  }\n  async function pollLive() {\n    if (viewing) return;\n    try {\n      var d = await api('/api/live');\n      var evId = d.event ? d.event.id : null;\n      if (evId !== liveEventId || runners.some(function (r) { return r.needTracks; })) { await loadTracks(evId); runners.forEach(function (r) { r.needTracks = false; }); }\n      eventInfo = d.event;\n      var rs = d.runners || {};\n      runners.forEach(function (r) {\n        var x = rs[r.id];\n        if (!x) { r.status = 'waiting'; r.message = d.event ? 'Menunggu data pertama' : 'Belum ada event berjalan'; r.last = null; return; }\n        r.status = x.status; r.message = x.message || ''; r.src = x.src; r.note = x.note || '';\n        r.fetchedAt = x.fetchedAt; r.count = x.count; r.km = x.km || 0; r.last = x.last;\n        if (x.last) pushPoint(r, x.last);\n        draw(r);\n      });\n      var had = autoFitDone;\n      render(); renderEvent();\n      if (autoFit && !had && runners.some(function (r) { return r.points.length; })) { autoFitDone = true; fitAll(); }\n    } catch (e) {\n      runners.forEach(function (r) { if (r.status === 'live') { r.message = 'Tidak bisa menghubungi server'; } });\n    }\n  }\n  var autoFitDone = false;\n\n  function schedule() {\n    clearInterval(timer);\n    timer = setInterval(function () { if (!paused && !document.hidden && !viewing) pollLive(); }, serverInterval * 1000);\n  }\n\n  // ---- Event & arsip ----\n  function fmtDT(t) { return t ? new Date(t).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-'; }\n  function renderEvent() {\n    var line = $('evline'); line.textContent = '';\n    var running = eventInfo && eventInfo.status === 'running';\n    if (viewing) {\n      var ev = eventList.filter(function (e) { return e.id === viewing; })[0];\n      line.appendChild(el('b', null, 'Arsip: ' + (ev ? ev.name : '')));\n      line.appendChild(document.createTextNode(ev ? ' · ' + fmtDT(ev.startedAt) + ' – ' + fmtDT(ev.endedAt) : ''));\n    } else if (!eventInfo) {\n      line.appendChild(document.createTextNode(isAdmin ? 'Belum ada event. Isi nama event lalu Mulai supaya server mulai merekam jejak.' : 'Belum ada event berjalan.'));\n    } else if (running) {\n      var b = el('b', 'running', '● ' + eventInfo.name); line.appendChild(b);\n      line.appendChild(document.createTextNode(' · mulai ' + fmtDT(eventInfo.startedAt)));\n    } else {\n      line.appendChild(el('b', null, eventInfo.name));\n      line.appendChild(document.createTextNode(' · selesai ' + fmtDT(eventInfo.endedAt) + ' · jejak tersimpan'));\n    }\n    $('event-start').hidden = !(isAdmin && !viewing && !running);\n    $('ev-end').hidden = !(isAdmin && !viewing && running);\n    $('ev-back').hidden = !viewing;\n    $('ev-del').hidden = !(isAdmin && viewing);\n    $('arch').hidden = !viewing;\n    if (viewing) {\n      var tot = 0, far = null;\n      runners.forEach(function (r) { tot += r.km || 0; if (!far || r.km > far.km) far = r; });\n      $('arch-sum').textContent = runners.length + ' pelari · total ' + tot.toFixed(1) + ' km' + (far ? ' · terjauh: ' + far.name + ' (' + far.km.toFixed(1) + ' km)' : '');\n      $('ev-export').hidden = !isAdmin;\n      var xr = $('ex-runner'), keep = xr.value; xr.textContent = '';\n      runners.forEach(function (r) { var o = el('option', null, r.name); o.value = r.id; xr.appendChild(o); });\n      if (keep) xr.value = keep;\n    }\n    var pick = $('ev-pick');\n    $('ev-pick-wrap').hidden = !eventList.length || !!viewing;\n    pick.textContent = '';\n    var o0 = el('option', null, 'Pilih event…'); o0.value = ''; pick.appendChild(o0);\n    eventList.forEach(function (e) { var o = el('option', null, e.name + ' (' + fmtDT(e.endedAt) + ')'); o.value = e.id; pick.appendChild(o); });\n  }\n  async function enterArchive(eid) {\n    try {\n      var d = await api('/api/tracks?event=' + encodeURIComponent(eid));\n      if (!d.event) { toast('Event tidak ditemukan'); return; }\n      runners.forEach(eraseRunner);\n      viewing = eid;\n      var snap = d.event.runners || [];\n      runners = snap.map(function (c, i) {\n        var r = { id: c.id, name: c.name, color: c.color, order: i, status: 'ended', message: 'Arsip event', km: c.km || 0, last: c.last || null,\n          count: 0, points: [], trail: true, sum: { firstT: c.firstT, lastT: c.lastT, hourly: c.hourly || [] } };\n        r.points = (d.tracks[c.id] || []).map(function (q) { return { t: q[0] * 1000, lat: q[1], lon: q[2] }; });\n        return r;\n      });\n      stopReplay(); replayT = null; tMin = Infinity; tMax = 0;\n      runners.forEach(function (r) {\n        if (r.points.length) { tMin = Math.min(tMin, r.points[0].t); tMax = Math.max(tMax, r.points[r.points.length - 1].t); }\n      });\n      if (tMin === Infinity) tMin = 0;\n      $('rp-slider').value = '1000'; $('rp-clock').textContent = 'Akhir event';\n      runners.forEach(draw);\n      autoFit = true; fitAll();\n      try { history.replaceState(null, '', '?event=' + encodeURIComponent(eid)); } catch (e) { /* abaikan */ }\n      renderEvent(); render();\n    } catch (e) { toast(e.message); }\n  }\n  async function leaveArchive() {\n    stopReplay(); replayT = null;\n    try { history.replaceState(null, '', location.pathname); } catch (e) { /* abaikan */ }\n    runners.forEach(eraseRunner);\n    runners = []; viewing = null; liveEventId = '__none__'; autoFitDone = false;\n    await loadConfig();\n  }\n  $('rp-play').addEventListener('click', playReplay);\n  $('rp-slider').addEventListener('input', function () { stopReplay(); setReplay(+this.value / 1000); });\n  $('ev-link').addEventListener('click', function () {\n    var url = location.origin + '/?event=' + encodeURIComponent(viewing);\n    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('Link disalin'); }, function () { prompt('Salin link:', url); });\n    else prompt('Salin link:', url);\n  });\n  async function download(runner, fmt) {\n    try {\n      var res = await fetch('/api/export?event=' + encodeURIComponent(viewing) + '&runner=' + encodeURIComponent(runner) + '&fmt=' + fmt, { headers: { Authorization: 'Bearer ' + auth.token } });\n      if (!res.ok) { var e = null; try { e = (await res.json()).error; } catch (x) { /* abaikan */ } throw new Error(e || 'HTTP ' + res.status); }\n      var blob = await res.blob();\n      var m = (res.headers.get('Content-Disposition') || '').match(/filename=\"([^\"]+)\"/);\n      var a = document.createElement('a');\n      a.href = URL.createObjectURL(blob); a.download = m ? m[1] : 'ekspor.' + fmt;\n      document.body.appendChild(a); a.click(); a.remove();\n      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);\n    } catch (e) { toast('Gagal mengekspor: ' + e.message); }\n  }\n  $('ex-go').addEventListener('click', function () { download($('ex-runner').value, $('ex-fmt').value); });\n  $('ex-all').addEventListener('click', function () { download('all', 'json'); });\n  $('ev-pick').addEventListener('change', function () { if (this.value) enterArchive(this.value); });\n  $('ev-back').addEventListener('click', leaveArchive);\n  $('ev-del').addEventListener('click', async function () {\n    var ev = eventList.filter(function (e) { return e.id === viewing; })[0];\n    if (!confirm('Hapus arsip \"' + (ev ? ev.name : '') + '\" beserta semua jejaknya? Ini tidak bisa dibatalkan.')) return;\n    var id = viewing;\n    await leaveArchive();\n    await adminOp({ op: 'deleteEvent', id: id });\n  });\n  $('event-start').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    var name = $('ev-name').value.trim();\n    if (!name) { toast('Isi nama event'); return; }\n    var r = await adminOp({ op: 'startEvent', name: name });\n    if (r) { $('ev-name').value = ''; autoFitDone = false; }\n  });\n  $('ev-end').addEventListener('click', function () {\n    if (confirm('Akhiri event \"' + (eventInfo ? eventInfo.name : '') + '\"? Jejak akan diarsipkan dan perekaman berhenti.')) adminOp({ op: 'endEvent' });\n  });\n\n  // ---- Login ----\n  $('login-toggle').addEventListener('click', function () { $('login').hidden = !$('login').hidden; if (!$('login').hidden) $('lg-user').focus(); });\n  $('logout').addEventListener('click', function () { logout(); loadConfig(); });\n  $('login').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    try {\n      var t = await api('/api/login', { user: $('lg-user').value, pass: $('lg-pass').value });\n      auth = { token: t.token, exp: t.exp }; saveAuth();\n      $('lg-pass').value = '';\n      await loadConfig();\n      toast(isAdmin ? 'Login berhasil' : 'Login gagal');\n    } catch (e) { toast(e.message); }\n  });\n\n  // ---- Tambah pelari (admin) ----\n  $('add').addEventListener('submit', async function (ev) {\n    ev.preventDefault();\n    var url = $('url').value.trim(), name = $('name').value.trim();\n    if (!url) return;\n    var res = await adminOp({ op: 'addRunner', name: name, url: url, color: randomColor() });\n    if (res) { $('url').value = ''; $('name').value = ''; }\n  });\n\n  // ---- Impor / ekspor JSON (admin) ----\n  function ioMsg(text, bad) { var m = $('iomsg'); m.textContent = text; m.style.color = bad ? '#b42318' : ''; }\n  function exportJSON() {\n    return JSON.stringify({\n      version: 1, exportedAt: new Date().toISOString(),\n      runners: runners.map(function (r) { return { name: r.name, url: r.url, color: r.color }; })\n    }, null, 2);\n  }\n  function parseImport(text) {\n    var d = JSON.parse(text);\n    var arr = Array.isArray(d) ? d : (d && (d.runners || d.pelari || d.items)) || [];\n    if (!Array.isArray(arr)) throw new Error('Format tidak dikenali');\n    return arr.map(function (x) {\n      if (typeof x === 'string') return { url: x };\n      if (!x || typeof x !== 'object') return {};\n      return { name: x.name || x.nama, url: x.url || x.link, color: x.color || x.warna };\n    });\n  }\n  async function importText(text) {\n    var items;\n    try { items = parseImport(text); } catch (e) { ioMsg('JSON tidak valid: ' + e.message, true); return; }\n    items.forEach(function (it) { if (!/^#[0-9a-f]{6}$/i.test(it.color || '')) it.color = randomColor(); });\n    var res = await adminOp({ op: 'importRunners', items: items });\n    if (!res) return;\n    var msg = res.added + ' pelari ditambahkan';\n    if (res.dup) msg += ', ' + res.dup + ' sudah ada';\n    if (res.bad) msg += ', ' + res.bad + ' dilewati (link tidak valid)';\n    ioMsg(msg, res.added === 0 && (res.bad || res.dup));\n  }\n  $('imp-text').addEventListener('click', function () {\n    var t = $('json').value.trim();\n    if (!t) { ioMsg('Tempel JSON dulu di kotak teks', true); return; }\n    importText(t);\n  });\n  $('imp-file').addEventListener('click', function () { $('file').click(); });\n  $('file').addEventListener('change', function () {\n    var f = this.files && this.files[0], input = this;\n    if (!f) return;\n    var rd = new FileReader();\n    rd.onload = function () { $('json').value = rd.result; importText(String(rd.result)); input.value = ''; };\n    rd.onerror = function () { ioMsg('Gagal membaca file', true); };\n    rd.readAsText(f);\n  });\n  $('exp-file').addEventListener('click', function () {\n    var text = exportJSON();\n    $('json').value = text;\n    try {\n      var a = document.createElement('a');\n      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));\n      a.download = 'pelari-livetrack.json';\n      document.body.appendChild(a); a.click(); a.remove();\n      ioMsg(runners.length + ' pelari diekspor');\n    } catch (e) { ioMsg('Unduhan diblokir, salin JSON dari kotak teks', true); }\n  });\n  $('exp-copy').addEventListener('click', function () {\n    var text = exportJSON();\n    $('json').value = text;\n    if (navigator.clipboard && navigator.clipboard.writeText) {\n      navigator.clipboard.writeText(text).then(function () { ioMsg('JSON disalin'); },\n        function () { ioMsg('Tidak bisa menyalin otomatis, salin dari kotak teks', true); });\n    } else { ioMsg('Salin manual dari kotak teks', true); }\n  });\n\n  // ---- Unggah GPX (admin): dibaca di browser, dijarangkan, lalu disimpan di server agar semua orang bisa melihat ----\n  function parseGpx(text, fname) {\n    var doc = new DOMParser().parseFromString(text, 'application/xml');\n    if (doc.getElementsByTagName('parsererror').length) throw new Error('File GPX tidak valid');\n    function readPts(parent, tag) {\n      var out = [], els = parent.getElementsByTagName(tag);\n      for (var i = 0; i < els.length; i++) {\n        var la = parseFloat(els[i].getAttribute('lat')), lo = parseFloat(els[i].getAttribute('lon'));\n        if (isFinite(la) && isFinite(lo)) out.push([la, lo]);\n      }\n      return out;\n    }\n    var segs = [], trks = doc.getElementsByTagName('trk'), i, j;\n    for (i = 0; i < trks.length; i++) {\n      var ss = trks[i].getElementsByTagName('trkseg');\n      for (j = 0; j < ss.length; j++) { var p = readPts(ss[j], 'trkpt'); if (p.length > 1) segs.push(p); }\n    }\n    if (!segs.length) {\n      var rtes = doc.getElementsByTagName('rte');\n      for (i = 0; i < rtes.length; i++) { var q = readPts(rtes[i], 'rtept'); if (q.length > 1) segs.push(q); }\n    }\n    if (!segs.length) throw new Error('Tidak ada jalur (trk/rte) di file GPX');\n    var km = 0, total = 0;\n    segs.forEach(function (s) {\n      total += s.length;\n      for (var k = 1; k < s.length; k++) km += hav({ lat: s[k - 1][0], lon: s[k - 1][1] }, { lat: s[k][0], lon: s[k][1] });\n    });\n    var step = Math.max(1, Math.ceil(total / 2500));\n    segs = segs.map(function (s) {\n      var o = s.filter(function (_, k) { return k % step === 0; });\n      if (o[o.length - 1] !== s[s.length - 1]) o.push(s[s.length - 1]);\n      return o;\n    });\n    var holder = trks[0] || doc.getElementsByTagName('rte')[0] || doc.documentElement;\n    var nm = holder.getElementsByTagName('name')[0];\n    var name = (nm && nm.textContent.trim()) || fname.replace(/\\.[^.]+$/, '');\n    var wpts = [], wels = doc.getElementsByTagName('wpt');\n    for (i = 0; i < wels.length && wpts.length < 200; i++) {\n      var la = parseFloat(wels[i].getAttribute('lat')), lo = parseFloat(wels[i].getAttribute('lon'));\n      var wn = wels[i].getElementsByTagName('name')[0];\n      if (isFinite(la) && isFinite(lo)) wpts.push({ lat: la, lon: lo, name: wn ? wn.textContent.trim() : '' });\n    }\n    return { name: name, km: km / 1000, segs: segs, wpts: wpts, color: randomColor() };\n  }\n  $('gpx-btn').addEventListener('click', function () { $('gpx-file').click(); });\n  $('gpx-file').addEventListener('change', async function () {\n    var files = Array.prototype.slice.call(this.files || []), input = this;\n    for (var i = 0; i < files.length; i++) {\n      var f = files[i];\n      if (f.size > 20 * 1024 * 1024) { toast(f.name + ': file terlalu besar (maks 20 MB)'); continue; }\n      try {\n        var rt = parseGpx(await f.text(), f.name);\n        var res = await adminOp({ op: 'addRoute', route: rt });\n        if (res) toast('Rute \"' + rt.name + '\" (' + rt.km.toFixed(1) + ' km) disimpan');\n      } catch (e) { toast(f.name + ': ' + e.message); }\n    }\n    input.value = '';\n    $('gpx').open = true;\n  });\n\n  // ---- Panel, interval, lokasi saya ----\n  $('toggle').addEventListener('click', function () {\n    var app = $('app');\n    var only = app.classList.toggle('maponly');\n    this.textContent = only ? 'Tampilkan panel' : 'Sembunyikan panel';\n    this.title = only ? 'Tampilkan daftar pelari' : 'Tampilkan hanya peta';\n    setTimeout(function () { map.invalidateSize(); }, 50);\n  });\n  $('gpx-use').addEventListener('change', function () { adminOp({ op: 'setSettings', useGpx: this.checked }); });\n  $('interval').addEventListener('change', function () { adminOp({ op: 'setSettings', interval: +$('interval').value }); });\n  $('fit').addEventListener('click', fitAll);\n  $('pause').addEventListener('click', function () {\n    paused = !paused; this.textContent = paused ? 'Lanjut' : 'Jeda';\n  });\n  map.on('dragstart', function () { autoFit = false; });\n\n  // Lokasi saya: titik biru + lingkaran akurasi, terus diperbarui selama tombol aktif.\n  var locWatch = null, locMarker = null, locCircle = null, locLL = null, locFirst = true, locBtn = null;\n  function locStop() {\n    if (locWatch !== null) navigator.geolocation.clearWatch(locWatch);\n    locWatch = null; locFirst = true;\n    if (locBtn) locBtn.className = 'locbtn';\n  }\n  function onLoc(p) {\n    locLL = [p.coords.latitude, p.coords.longitude];\n    var acc = Math.min(p.coords.accuracy || 0, 2000);\n    if (!locMarker) {\n      locMarker = L.marker(locLL, { interactive: false, keyboard: false, zIndexOffset: -500,\n        icon: L.divIcon({ className: '', html: '<div class=\"me\"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map);\n      locCircle = L.circle(locLL, { radius: acc, color: '#1a73e8', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);\n    } else {\n      locMarker.setLatLng(locLL); locCircle.setLatLng(locLL); locCircle.setRadius(acc);\n    }\n    locBtn.className = 'locbtn active';\n    if (locFirst) { locFirst = false; map.setView(locLL, Math.max(map.getZoom(), 16)); }\n  }\n  function onLocErr(e) {\n    var msg = e.code === 1 ? 'Izin lokasi ditolak. Aktifkan lokasi untuk situs ini di pengaturan browser.' :\n      e.code === 3 ? 'Waktu habis saat mencari lokasi. Coba lagi di tempat terbuka.' : 'Lokasi tidak tersedia.';\n    if (!window.isSecureContext) msg = 'Lokasi hanya bisa dipakai lewat HTTPS.';\n    toast(msg);\n    if (e.code === 1 || !locMarker) locStop();\n  }\n  function locate() {\n    if (!navigator.geolocation) { toast('Browser ini tidak mendukung lokasi.'); return; }\n    autoFit = false;\n    if (locWatch === null) {\n      locFirst = true; locBtn.className = 'locbtn busy';\n      locWatch = navigator.geolocation.watchPosition(onLoc, onLocErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });\n    } else if (locLL) {\n      map.setView(locLL, Math.max(map.getZoom(), 16));\n    }\n  }\n  var LocCtl = L.Control.extend({\n    options: { position: 'bottomright' },\n    onAdd: function () {\n      var wrap = L.DomUtil.create('div', 'leaflet-control locwrap');\n      var b = L.DomUtil.create('button', 'locbtn', wrap);\n      b.type = 'button'; b.title = 'Lokasi saya'; b.setAttribute('aria-label', 'Lokasi saya');\n      b.innerHTML = '<svg width=\"22\" height=\"22\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\"><circle cx=\"12\" cy=\"12\" r=\"6.5\"/><circle cx=\"12\" cy=\"12\" r=\"2\" fill=\"currentColor\"/><path d=\"M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4\"/></svg>';\n      L.DomEvent.disableClickPropagation(wrap);\n      b.addEventListener('click', locate);\n      locBtn = b;\n      return wrap;\n    }\n  });\n  new LocCtl().addTo(map);\n\n  updateAuthUI();\n  render(); renderRoutes();\n  loadConfig().then(function () {\n    var qe = null;\n    try { qe = new URLSearchParams(location.search).get('event'); } catch (e) { /* abaikan */ }\n    if (qe && eventList.some(function (e) { return e.id === qe; })) enterArchive(qe);\n  });\n  schedule();\n  setInterval(function () { if (!document.hidden) loadConfig(); }, 60000);\n  // Penanda \"diam\" tetap akurat walau polling dijeda/jarang: cek tiap 30 dtk, gambar ulang hanya bila himpunan pelari diam berubah.\n  var staleKey = '';\n  setInterval(function () {\n    var k = runners.filter(isStale).map(function (r) { return r.id; }).join(',');\n    if (k === staleKey) return;\n    staleKey = k; runners.forEach(dimMarker); render();\n  }, 30000);\n})();\n</script>\n</body>\n</html>\n";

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
const PER_TICK = 40;          // maks pelari per putaran (batas 50 subrequest)
const POOL = 6;               // unduhan paralel (batas 6 koneksi keluar)
const MAX_SEND = 700;         // titik per pelari yang dikirim ke penonton (garis diringkas)
const ck = (eid, rid, n) => 'trk:' + eid + ':' + rid + ':' + String(n).padStart(5, '0');

function hav(la1, lo1, la2, lo2) {
  const R = 6371000, r = Math.PI / 180;
  const a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
async function pool(tasks, n) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) { const t = tasks[i++]; try { await t(); } catch (e) { /* tiap tugas menangani error sendiri */ } }
  }));
}
const newRs = () => ({ status: 'waiting', message: '', tail: [], cum: 0, count: 0, begin: '', noBegin: false, zero: 0, nextAt: 0, fetchedAt: 0, lastT: 0, last: null, cn: 0, cl: 0 });
const kmOf = (x) => ((x.last && x.last[6] > 0 ? x.last[6] : x.cum) / 1000);
const pubEvent = (ev) => ev ? { id: ev.id, name: ev.name, status: ev.status, startedAt: ev.startedAt, endedAt: ev.endedAt || null } : null;
function lastObj(a) { return a ? { t: a[0], lat: a[1], lon: a[2], alt: a[3], hr: a[4], speed: a[5], dist: a[6] } : null; }
function thin(arr, max) {
  if (arr.length <= max) return arr;
  const step = Math.ceil(arr.length / max), out = [];
  for (let i = 0; i < arr.length; i += step) out.push(arr[i]);
  if (out[out.length - 1] !== arr[arr.length - 1]) out.push(arr[arr.length - 1]);
  return out;
}

export class Store {
  constructor(state) { this.s = state.storage; }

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
    for (const p of fresh) {
      if (x.last) x.cum += hav(x.last[1], x.last[2], p.lat, p.lon);
      x.last = [p.t, +p.lat.toFixed(6), +p.lon.toFixed(6), p.alt, p.hr, p.speed, p.dist];
      x.tail.push(x.last);
      x.lastT = p.t;
    }
    x.count += fresh.length;
    if (pts.length) { const lt = pts[pts.length - 1].traw; if (lt !== undefined && lt !== null) x.begin = String(lt); }
    if (x.count) { x.status = 'live'; x.message = ''; }
    else if (x.src === 'coros') { x.status = 'unsupported'; x.message = 'Belum bisa membaca data dari link COROS ini.'; }
    else { x.status = 'waiting'; x.message = 'Belum ada titik GPS'; }
    if (x.src === 'garmin' && /"eventTypes"\s*:\s*\[[^\]]*"END"/.test(text)) { x.status = 'ended'; x.message = 'Aktivitas selesai'; }
    if ((looksFull || x.noBegin || !begin) && text.length > 300000) x.nextAt = now + 300000;
    if (x.tail.length >= FLUSH_AT || x.status === 'ended') await this.flush(eid, run.id, x);
  }

  async collect(ev) {
    const s = this.s;
    const runners = (await s.get('runners')) || [];
    const live = (await s.get('live:' + ev.id)) || { runners: {} };
    const now = Date.now();
    const rsOf = (id) => live.runners[id] || (live.runners[id] = newRs());
    const due = runners.filter((r) => { const x = rsOf(r.id); return x.status !== 'ended' && !(x.nextAt > now); })
      .sort((a, b) => rsOf(a.id).fetchedAt - rsOf(b.id).fetchedAt).slice(0, PER_TICK);
    const ctx = { n: 0 };
    await pool(due.map((r) => () => this.pollOne(ev.id, r, rsOf(r.id), ctx)), POOL);
    live.updatedAt = Date.now();
    await s.put('live:' + ev.id, live);
    if (runners.length && runners.every((r) => rsOf(r.id).status === 'ended')) await this.finish(ev);
  }

  async finish(ev) {
    const s = this.s;
    const live = (await s.get('live:' + ev.id)) || { runners: {} };
    for (const id of Object.keys(live.runners)) await this.flush(ev.id, id, live.runners[id]);
    await s.put('live:' + ev.id, live);
    const runners = (await s.get('runners')) || [];
    ev.runners = [];
    for (const r of runners) {
      const x = live.runners[r.id] || newRs();
      const sm = await this.summarize(ev, r.id);
      ev.runners.push({ id: r.id, name: r.name, color: r.color, status: x.status, km: kmOf(x), last: lastObj(x.last), firstT: sm.firstT, lastT: sm.lastT, hourly: sm.hourly });
    }
    ev.status = 'finished'; ev.endedAt = Date.now();
    await s.put('event', ev);
    await s.put('ev:' + ev.id, ev);
    const events = (await s.get('events')) || [];
    if (!events.some((e) => e.id === ev.id)) events.unshift({ id: ev.id, name: ev.name, startedAt: ev.startedAt, endedAt: ev.endedAt, n: ev.runners.length });
    await s.put('events', events);
    await s.deleteAlarm();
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
    const live = await this.s.get('live:' + eid);
    const x = live && live.runners[rid];
    if (x && x.tail) for (const a of x.tail) out.push(a);
    return out;
  }

  // Ekspor: gpx / csv per pelari, atau json untuk seluruh event (runner='all').
  async exportData(b) {
    const s = this.s;
    const cur = await s.get('event');
    const eid = String(b.event || (cur && cur.id) || '');
    const ev = cur && cur.id === eid ? cur : await s.get('ev:' + eid);
    if (!ev) return new Response(JSON.stringify({ error: 'Event tidak ditemukan' }), { status: 404 });
    const names = {};
    for (const r of (ev.runners || (await s.get('runners')) || [])) names[r.id] = r.name;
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
    const ev = await s.get('event');
    if (!ev || ev.status !== 'running') return;
    const interval = (((await s.get('settings')) || {}).interval) || 30;
    try { await this.collect(ev); } catch (e) { await s.put('lastError', String((e && e.message) || e) + ' @' + new Date().toISOString()); }
    const cur = await s.get('event');
    if (cur && cur.status === 'running') await s.setAlarm(Date.now() + interval * 1000);
  }
  async fetch(req) {
    const b = await req.json();
    const s = this.s;
    const out = (o) => new Response(JSON.stringify(o === undefined ? null : o));
    const bad = (m) => out({ error: m });
    const runners = (await s.get('runners')) || [];
    const routes = (await s.get('routes')) || [];
    const pending = (await s.get('pending')) || [];   // antrean link dari email, menunggu konfirmasi admin
    let primary = (await s.get('primary')) || null;
    if (!routes.some((r) => r.id === primary)) primary = routes.length ? routes[0].id : null;
    const settings = Object.assign({ interval: 30 }, (await s.get('settings')) || {});
    const newId = () => crypto.randomUUID().slice(0, 8);

    switch (b.op) {
      case 'get': return out({ runners, pending, routes, primary, settings, event: (await s.get('event')) || null, events: (await s.get('events')) || [] });
      case 'live': {
        const ev = await s.get('event');
        if (!ev) return out({ event: null, interval: settings.interval, runners: {} });
        const live = (await s.get('live:' + ev.id)) || { runners: {} };
        const rs = {};
        for (const [id, x] of Object.entries(live.runners)) {
          rs[id] = { status: x.status, message: x.message, src: x.src, note: x.note || '', fetchedAt: x.fetchedAt, count: x.count, km: kmOf(x), last: lastObj(x.last) };
        }
        return out({ event: pubEvent(ev), interval: settings.interval, runners: rs, updatedAt: live.updatedAt || 0 });
      }
      case 'tracks': {
        const cur = await s.get('event');
        const eid = String(b.event || (cur && cur.id) || '');
        const ev = cur && cur.id === eid ? cur : await s.get('ev:' + eid);
        if (!ev) return out({ event: null, tracks: {} });
        const rows = await s.list({ prefix: 'trk:' + eid + ':' });
        const by = {};
        for (const [k, v] of rows) { const rid = k.split(':')[2]; (by[rid] = by[rid] || []).push(...v); }
        const live = (await s.get('live:' + eid)) || { runners: {} };
        for (const [rid, x] of Object.entries(live.runners)) if (x.tail && x.tail.length) (by[rid] = by[rid] || []).push(...x.tail);
        const tracks = {};
        for (const [rid, arr] of Object.entries(by)) tracks[rid] = thin(arr, MAX_SEND).map((a) => [Math.round(a[0] / 1000), a[1], a[2]]);
        return out({ event: Object.assign(pubEvent(ev), { runners: ev.runners || null }), tracks });
      }
      case 'export': return this.exportData(b);
      case 'startEvent': {
        const ev = await s.get('event');
        if (ev && ev.status === 'running') return bad('Event "' + ev.name + '" masih berjalan. Akhiri dulu.');
        const name = cleanName(b.name, '');
        if (!name) return bad('Nama event wajib diisi');
        if (!runners.length) return bad('Tambahkan pelari dulu');
        const id = newId();
        await s.put('event', { id, name, status: 'running', startedAt: Date.now() });
        await s.put('live:' + id, { runners: {} });
        await s.setAlarm(Date.now() + 500);
        return out({ ok: true, id });
      }
      case 'endEvent': {
        const ev = await s.get('event');
        if (!ev || ev.status !== 'running') return bad('Tidak ada event yang berjalan');
        await this.finish(ev);
        return out({ ok: true });
      }
      case 'deleteEvent': {
        const cur = await s.get('event');
        if (cur && cur.id === b.id && cur.status === 'running') return bad('Event masih berjalan');
        for (const k of (await s.list({ prefix: 'trk:' + String(b.id) + ':' })).keys()) await s.delete(k);
        await s.delete('live:' + String(b.id)); await s.delete('ev:' + String(b.id));
        await s.put('events', ((await s.get('events')) || []).filter((e) => e.id !== b.id));
        if (cur && cur.id === b.id) await s.delete('event');
        return out({ ok: true });
      }
      case 'setSettings': {
        if (b.interval !== undefined) {
          const iv = +b.interval;
          if (![10, 15, 30, 60].includes(iv)) return bad('Interval tidak valid');
          settings.interval = iv;
        }
        if (b.useGpx !== undefined) settings.useGpx = !!b.useGpx;
        await s.put('settings', settings);
        return out({ ok: true });
      }
      case 'route': return out(await s.get('route:' + String(b.id)));
      case 'ingest': {
        const url = validRunnerUrl(b.url);
        if (!url) return bad('Link tidak valid (butuh livetrack.garmin.com/session/…/token/… atau s.coros.com)');
        const rejected = (await s.get('rejected')) || [];
        if (runners.some((r) => r.url === url)) return out({ ok: true, status: 'duplicate', message: 'Sudah menjadi pelari' });
        if (pending.some((p) => p.url === url)) return out({ ok: true, status: 'duplicate', message: 'Sudah ada di antrean' });
        if (rejected.includes(url)) return out({ ok: true, status: 'duplicate', message: 'Pernah ditolak admin' });
        if (pending.length >= 200) return bad('Antrean penuh (200). Proses atau tolak sebagian dulu.');
        const email = String(b.senderEmail || '').slice(0, 120);
        const entry = {
          id: newId(),
          name: cleanName(b.runnerName, '') || guessName(b.subject, b.fromName, email) || 'Pelari baru',
          email, platform: detect(url), url, messageId: String(b.messageId || '').slice(0, 40) || undefined,
          subject: String(b.subject || '').slice(0, 150),
          receivedAt: Number.isFinite(Date.parse(b.receivedAt)) ? new Date(b.receivedAt).toISOString() : new Date().toISOString(),
        };
        pending.unshift(entry);
        await s.put('pending', pending);
        return out({ ok: true, status: 'queued', id: entry.id, name: entry.name });
      }
      // Sinkron dengan Gmail: items = SEMUA email LiveTrack yang masih belum dibaca. Yang sudah diputuskan admin dikembalikan
      // di markRead (Apps Script menandainya terbaca); yang sudah dibaca/hilang dari Gmail dibuang dari antrean.
      case 'sync': {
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
          if (!url) { invalid++; markRead.push(mid); continue; }
          if (handled.includes(mid) || rejected.includes(url) || runners.some((r) => r.url === url)) { markRead.push(mid); continue; }
          if (pending.some((p) => p.url === url)) { dup++; continue; }
          if (pending.length >= 200) continue;
          const email = String(it.senderEmail || '').slice(0, 120);
          pending.unshift({
            id: newId(), messageId: mid,
            name: cleanName(it.runnerName, '') || guessName(it.subject, it.fromName, email) || 'Pelari baru',
            email, platform: detect(url), url,
            subject: String(it.subject || '').slice(0, 150),
            receivedAt: Number.isFinite(Date.parse(it.receivedAt)) ? new Date(it.receivedAt).toISOString() : new Date().toISOString(),
          });
          queued++;
        }
        const keep = pending.filter((p) => !p.messageId || seen.has(p.messageId));
        const pruned = pending.length - keep.length;
        if (queued || pruned) await s.put('pending', keep);
        return out({ ok: true, queued, dup, invalid, pruned, markRead });
      }
      case 'approvePending': {
        const i = pending.findIndex((p) => p.id === b.id);
        if (i < 0) return bad('Item antrean tidak ditemukan');
        const p = pending[i];
        if (runners.some((r) => r.url === p.url)) { pending.splice(i, 1); await this.markHandled(p); await s.put('pending', pending); return bad('Link ini sudah menjadi pelari'); }
        if (runners.length >= 100) return bad('Maksimal 100 pelari');
        runners.push({ id: newId(), name: cleanName(b.name, p.name), url: p.url, color: OKCOLOR.test(b.color) ? b.color : '#e6194b' });
        pending.splice(i, 1);
        await this.markHandled(p);
        await s.put('runners', runners);
        await s.put('pending', pending);
        return out({ ok: true });
      }
      case 'rejectPending': {
        const p = pending.find((x) => x.id === b.id);
        if (!p) return bad('Item antrean tidak ditemukan');
        const rejected = (await s.get('rejected')) || [];
        rejected.push(p.url);
        await s.put('rejected', rejected.slice(-300));
        await this.markHandled(p);
        await s.put('pending', pending.filter((x) => x.id !== b.id));
        return out({ ok: true });
      }
      case 'addRunner': {
        if (runners.length >= 100) return bad('Maksimal 100 pelari');
        const url = validRunnerUrl(b.url);
        if (!url) return bad('Link tidak valid. Pakai link livetrack.garmin.com (…/session/…/token/…) atau s.coros.com');
        if (runners.some((r) => r.url === url)) return bad('Link ini sudah ditambahkan');
        runners.push({ id: newId(), name: cleanName(b.name, 'Pelari ' + (runners.length + 1)), url, color: OKCOLOR.test(b.color) ? b.color : '#e6194b' });
        await s.put('runners', runners);
        return out({ ok: true });
      }
      case 'importRunners': {
        let added = 0, dup = 0, bad_ = 0;
        for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 200)) {
          const url = validRunnerUrl(it && it.url);
          if (!url) { bad_++; continue; }
          if (runners.some((r) => r.url === url)) { dup++; continue; }
          if (runners.length >= 100) { bad_++; continue; }
          runners.push({ id: newId(), name: cleanName(it.name, 'Pelari ' + (runners.length + 1)), url, color: OKCOLOR.test(it.color) ? it.color : '#e6194b' });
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
            const ev = await s.get('event');
            if (ev) { const live = await s.get('live:' + ev.id); if (live && live.runners[r.id]) { await this.flush(ev.id, r.id, live.runners[r.id]); const nx = newRs(); nx.cn = (live.runners[r.id].cn || 0) + 1; live.runners[r.id] = nx; await s.put('live:' + ev.id, live); } }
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
        await s.put('routes', routes);
        return out({ ok: true, id });
      }
      case 'removeRoute': {
        await s.delete('route:' + String(b.id));
        await s.put('routes', routes.filter((r) => r.id !== b.id));
        return out({ ok: true });
      }
      case 'setPrimary': {
        if (!routes.some((r) => r.id === b.id)) return bad('Rute tidak ditemukan');
        await s.put('primary', b.id);
        return out({ ok: true });
      }
      default: return bad('Operasi tidak dikenal');
    }
  }
}

const ADMIN_OPS = ['addRunner', 'importRunners', 'updateRunner', 'removeRunner', 'addRoute', 'removeRoute', 'setPrimary', 'approvePending', 'rejectPending', 'setSettings', 'startEvent', 'endEvent', 'deleteEvent'];

export default {
  async fetch(request, env) {
    const u = new URL(request.url);
    try {
      // Penerima link dari Google Apps Script (email live track). Rahasia: secret INGEST_SECRET (Authorization: Bearer ...).
      // Dua alamat diterima: POST /api/ingest dan POST / (agar URL Apps Script lama tetap jalan).
      if (request.method === 'POST' && (u.pathname === '/api/ingest' || u.pathname === '/' || u.pathname === '/api/sync')) {
        if (!env.INGEST_SECRET) return fail('INGEST_SECRET belum diset di Worker', 503);
        const h = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
        if (!safeEq(h, env.INGEST_SECRET)) { await new Promise((r) => setTimeout(r, 600)); return fail('Unauthorized', 401); }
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
        return jsonRes(r, r.status === 'queued' ? 201 : 200);
      }
      if (u.pathname === '/' || u.pathname === '/index.html') {
        return new Response(INDEX_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
      }
      if (u.pathname === '/healthz') return new Response('ok');

      if (u.pathname === '/api/login' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const t = await login(env, b.user, b.pass);
        if (!t) { await new Promise((r) => setTimeout(r, 600)); return fail('User atau password salah', 401); }
        return jsonRes(t);
      }

      // Daftar pelari + rute. Tamu TIDAK menerima link/token pelari.
      if (u.pathname === '/api/config') {
        const admin = await isAdmin(request, env);
        const st = await getState(env, admin);
        const runners = admin ? st.runners : st.runners.map((r) => ({ id: r.id, name: r.name, color: r.color }));
        const useGpx = !(st.settings && st.settings.useGpx === false);
        const showRoutes = admin || useGpx; // tamu tidak menerima rute bila admin mematikan GPX
        return jsonRes({ admin, runners, pending: admin ? (st.pending || []) : undefined, useGpx, routes: showRoutes ? st.routes : [], primary: showRoutes ? st.primary : null, interval: (st.settings && st.settings.interval) || 30, event: pubEvent(st.event), events: st.events || [] });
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
        if (detect(url) !== 'garmin') return jsonRes({ error: 'Debug hanya untuk link Garmin' });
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
