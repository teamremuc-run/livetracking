var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/bundle-qohxMD/strip-cf-connecting-ip-header.js
function stripCfConnectingIPHeader(input, init) {
  const request = new Request(input, init);
  request.headers.delete("CF-Connecting-IP");
  return request;
}
__name(stripCfConnectingIPHeader, "stripCfConnectingIPHeader");
globalThis.fetch = new Proxy(globalThis.fetch, {
  apply(target, thisArg, argArray) {
    return Reflect.apply(target, thisArg, [
      stripCfConnectingIPHeader.apply(null, argArray)
    ]);
  }
});

// cloudflare/worker.js
var LTParse = function() {
  var module = { exports: {} };
  (function(root) {
    var num = /* @__PURE__ */ __name(function(v) {
      return v === null || v === void 0 || v === "" ? null : isFinite(+v) ? +v : null;
    }, "num");
    function toMs(v) {
      if (v === null || v === void 0)
        return null;
      if (typeof v === "number")
        return v < 1e11 ? v * 1e3 : v;
      var t = Date.parse(v);
      return isNaN(t) ? null : t;
    }
    __name(toMs, "toMs");
    function pick(o, keys) {
      for (var i = 0; i < keys.length; i++)
        if (o[keys[i]] !== void 0 && o[keys[i]] !== null)
          return o[keys[i]];
      return void 0;
    }
    __name(pick, "pick");
    function flat(o) {
      var f = {};
      var keys = Object.keys(o);
      keys.forEach(function(k) {
        var v = o[k];
        if (v === null || typeof v !== "object")
          f[k] = v;
      });
      function dive(obj, depth) {
        Object.keys(obj).forEach(function(k) {
          var v = obj[k];
          if (v === null || v === void 0)
            return;
          if (typeof v !== "object") {
            if (f[k] === void 0)
              f[k] = v;
          } else if (!Array.isArray(v) && depth < 3)
            dive(v, depth + 1);
        });
      }
      __name(dive, "dive");
      keys.forEach(function(k) {
        var v = o[k];
        if (v && typeof v === "object" && !Array.isArray(v))
          dive(v, 1);
      });
      return f;
    }
    __name(flat, "flat");
    var TIME_KEYS = ["dateTime", "time", "timestamp", "ts", "utc", "date", "recordTime", "startTime", "recordedAt", "eventTime", "at"];
    function normPoint(o) {
      if (!o || typeof o !== "object" || Array.isArray(o))
        return null;
      var f = flat(o);
      var lat = num(pick(f, ["lat", "latitude", "Lat", "Latitude"]));
      var lon = num(pick(f, ["lon", "lng", "long", "longitude", "Lon", "Lng", "Longitude"]));
      if (lat === null || lon === null)
        return null;
      if (Math.abs(lat) > 90 || Math.abs(lon) > 180)
        return null;
      if (lat === 0 && lon === 0)
        return null;
      var traw = pick(f, TIME_KEYS);
      return {
        lat,
        lon,
        t: toMs(traw),
        traw,
        speed: num(pick(f, ["speedMetersPerSec", "speed", "velocity", "spd"])),
        hr: num(pick(f, ["heartRateBeatsPerMin", "heartRate", "hr", "heart_rate", "bpm"])),
        alt: num(pick(f, ["altitude", "alt", "elevation", "ele"])),
        dist: num(pick(f, ["totalDistanceMeters", "distanceMeters", "distance", "dist", "totalDistance", "watchDistance", "meters"])),
        raw: o
      };
    }
    __name(normPoint, "normPoint");
    function extractPoints(json) {
      var best = [], seen = [];
      (/* @__PURE__ */ __name(function walk(n, depth) {
        if (!n || typeof n !== "object" || depth > 8 || seen.indexOf(n) >= 0)
          return;
        seen.push(n);
        if (Array.isArray(n)) {
          var pts = [];
          for (var i = 0; i < n.length; i++) {
            var p = normPoint(n[i]);
            if (p)
              pts.push(p);
          }
          if (pts.length > best.length)
            best = pts;
          for (var k = 0; k < n.length; k++)
            if (n[k] && typeof n[k] === "object")
              walk(n[k], depth + 1);
        } else {
          Object.keys(n).forEach(function(key) {
            walk(n[key], depth + 1);
          });
        }
      }, "walk"))(json, 0);
      if (!best.length) {
        var single = normPoint(json) || normPoint(json && (json.current || json.position || json.last));
        if (single)
          best = [single];
      }
      return best;
    }
    __name(extractPoints, "extractPoints");
    function jsonFromHtml(text) {
      var m = text.match(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i) || text.match(/__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/i);
      if (m) {
        try {
          return JSON.parse(m[1]);
        } catch (e) {
        }
      }
      return null;
    }
    __name(jsonFromHtml, "jsonFromHtml");
    function splitObjects(text) {
      var out = [], depth = 0, start = -1, inStr = false, esc = false;
      for (var i = 0; i < text.length; i++) {
        var c = text[i];
        if (inStr) {
          if (esc)
            esc = false;
          else if (c === "\\")
            esc = true;
          else if (c === '"')
            inStr = false;
          continue;
        }
        if (c === '"')
          inStr = true;
        else if (c === "{") {
          if (depth === 0)
            start = i;
          depth++;
        } else if (c === "}" && depth > 0) {
          depth--;
          if (depth === 0 && start >= 0) {
            out.push(text.slice(start, i + 1));
            start = -1;
          }
        }
      }
      return out;
    }
    __name(splitObjects, "splitObjects");
    var COROS_EPOCH = 1388534400;
    function corosRecords(text) {
      var pts = [];
      var recs = text.split(/[;\r\n]+/);
      for (var i = 0; i < recs.length; i++) {
        var r = recs[i].trim();
        if (!r)
          continue;
        var m = r.match(/^(-?\d+),(-?\d+),(\d+)(?:,|$)/);
        if (!m)
          return [];
        var a = +m[1] / 1e7, b = +m[2] / 1e7, lon = a, lat = b;
        if (Math.abs(lat) > 90 && Math.abs(lon) <= 90) {
          lon = b;
          lat = a;
        }
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || lat === 0 && lon === 0)
          continue;
        var c = +m[3];
        var sec = c > 12e8 ? c : COROS_EPOCH + c;
        pts.push({ lat, lon, t: sec * 1e3, traw: c, speed: null, hr: null, alt: null, dist: null, raw: r });
      }
      return pts;
    }
    __name(corosRecords, "corosRecords");
    function extractFromText(text) {
      text = String(text || "").replace(/^﻿/, "").trim();
      if (!text)
        return [];
      if (/^-?\d+,-?\d+,\d+/.test(text)) {
        var cp = corosRecords(text);
        if (cp.length)
          return cp;
      }
      var j = null, pts = [];
      try {
        j = JSON.parse(text);
      } catch (e) {
      }
      if (j) {
        pts = extractPoints(j);
        if (pts.length)
          return pts;
      }
      var objs = splitObjects(text);
      if (objs.length) {
        objs.forEach(function(str) {
          try {
            var o = JSON.parse(str);
            var got = extractPoints(o);
            for (var i = 0; i < got.length; i++)
              pts.push(got[i]);
          } catch (e) {
          }
        });
        if (pts.length)
          return pts;
      }
      var lines = text.split(/\r?\n/).filter(function(l) {
        return l.trim();
      });
      if (lines.length > 1) {
        var sep = lines[0].indexOf("	") >= 0 ? "	" : lines[0].indexOf(";") >= 0 ? ";" : ",";
        var head = lines[0].split(sep).map(function(h) {
          return h.trim().replace(/^"|"$/g, "");
        });
        if (head.some(function(h) {
          return /^(lat|latitude)$/i.test(h);
        })) {
          for (var k = 1; k < lines.length; k++) {
            var cells = lines[k].split(sep), o2 = {};
            for (var m = 0; m < head.length; m++)
              o2[head[m]] = (cells[m] || "").trim().replace(/^"|"$/g, "");
            var p = normPoint(o2);
            if (p)
              pts.push(p);
          }
        }
      }
      return pts;
    }
    __name(extractFromText, "extractFromText");
    var api = { extractFromText, normPoint, extractPoints, jsonFromHtml };
    if (typeof module !== "undefined" && module.exports)
      module.exports = api;
    else
      root.LTParse = api;
  })(typeof window !== "undefined" ? window : this);
  return module.exports;
}();
var INDEX_HTML = `<!doctype html>\r
<html lang="id">\r
<head>\r
<meta charset="utf-8">\r
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\r
<title>Live Track</title>\r
<link rel="preconnect" href="https://fonts.googleapis.com">\r
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\r
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Special+Elite&display=swap">\r
<meta name="theme-color" content="#1b1c1f">\r
<link rel="manifest" href="/manifest.webmanifest">\r
<script>if ('serviceWorker' in navigator) window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js').catch(function () {}); });<\/script>\r
<link rel="icon" type="image/png" sizes="48x48" href="/icons/favicon-48.png">\r
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\r
<meta name="mobile-web-app-capable" content="yes">\r
<meta name="apple-mobile-web-app-capable" content="yes">\r
<meta name="apple-mobile-web-app-title" content="LiveTrack">\r
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">\r
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.css">\r
<style>\r
  /* Live Track Map \u2014 tema graphite: abu arang seperti ujung pensil, hitam, dan satu aksen merah, angka kondensed seperti papan KM */\r
  :root {\r
    color-scheme: dark;\r
    --bg:#1b1c1f; --surface:#26282c; --fg:#e8e9ec; --muted:#9a9ea7; --line:#3a3d43; --line-soft:#31343a;\r
    --panel:#202125; --accent:#c80018; --accent-fg:#ffffff; --accent-soft:#3a1d21; --accent-text:#ff6a78; /* --accent = merah merek untuk isian/garis; --accent-text = versi lebih terang agar teks merah tetap terbaca di latar gelap */\r
    --live:#5fd6a4; --live-soft:#1f3a31; --warn:#f2a65a; --warn-soft:#3a2f23; --bad:#ff8a90; --bad-soft:#412628;\r
    --shadow:0 1px 2px rgba(0,0,0,.45), 0 4px 14px rgba(0,0,0,.35);\r
    --r:10px; --r-sm:7px;\r
    --f-body: "Special Elite", "Courier New", ui-monospace, monospace;\r
    --f-num: "Special Elite", "Courier New", ui-monospace, monospace;\r
    --f-pix: "Press Start 2P", "Courier New", ui-monospace, monospace;\r
  }\r
  * { box-sizing: border-box; }\r
  html, body { height: 100%; margin: 0; background: var(--bg); color: var(--fg);\r
    font: 15px/1.45 var(--f-body); -webkit-text-size-adjust: 100%; }\r
  :focus-visible { outline: 2px solid var(--accent-text); outline-offset: 2px; }\r
\r
  /* ---- Tata letak: HP = peta di atas + lembar bawah; desktop = panel kiri + peta ---- */\r
  #app { display: flex; flex-direction: column; height: 100%; }\r
  @media (display-mode: standalone) { body { padding-top: env(safe-area-inset-top); background: var(--bg); } #toggle { top: calc(10px + env(safe-area-inset-top)); } }\r
  #map { flex: 1 1 52%; min-height: 220px; z-index: 0; }\r
  #side { flex: 1 1 48%; overflow: auto; background: var(--panel); padding: 0 14px calc(28px + env(safe-area-inset-bottom));\r
    border-radius: 16px 16px 0 0; margin-top: -14px; position: relative; z-index: 500;\r
    box-shadow: 0 -6px 18px rgba(0,0,0,.45); overscroll-behavior: contain; }\r
  @media (min-width: 820px) {\r
    #app { flex-direction: row-reverse; }\r
    #map { flex: 1 1 auto; }\r
    #side { flex: 0 0 392px; margin-top: 0; border-radius: 0; box-shadow: none; border-right: 1px solid var(--line); padding: 0 18px 32px; }\r
  }\r
  #app.maponly #side { display: none; }\r
  #app.maponly #map { flex: 1 1 100%; }\r
\r
  /* ---- Kepala panel ---- */\r
  .brand { position: sticky; top: 0; z-index: 5; display: flex; align-items: center; gap: 12px;\r
    margin: 0 -14px 12px; padding: 12px 14px 10px; background: color-mix(in srgb, var(--panel) 92%, transparent);\r
    backdrop-filter: blur(8px); border-bottom: 1px solid var(--line); }\r
  @media (min-width: 820px) { .brand { margin: 0 -18px 14px; padding: 14px 18px 12px; } }\r
  .logo { height: 44px; width: auto; max-width: 96px; object-fit: contain; border-radius: 8px; flex: none; background: #000; }\r
  .brand-text { min-width: 0; flex: 1; }\r
  h1 { font: 700 22px/1.05 var(--f-num); letter-spacing: .01em; margin: 0; }\r
  .tagline { margin: 2px 0 0; color: var(--muted); font-size: 12.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\r
  .sheet-grip { width: 38px; height: 4px; border-radius: 4px; background: var(--line); margin: 8px auto 0; }\r
  @media (min-width: 820px) { .sheet-grip { display: none; } }\r
\r
  /* ---- Form & tombol ---- */\r
  form { display: grid; grid-template-columns: 1fr; gap: 8px; margin-bottom: 12px; }\r
  input, button, select, textarea { font: inherit; color: inherit; }\r
  input:not([type=checkbox]):not([type=color]):not([type=range]), select, textarea {\r
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-sm); padding: 9px 11px; min-height: 40px; }\r
  input:focus, select:focus, textarea:focus { border-color: var(--accent-text); }\r
  button { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r-sm); padding: 8px 13px; min-height: 38px;\r
    cursor: pointer; font-weight: 500; transition: background .15s, border-color .15s; }\r
  button:hover { border-color: var(--accent); }\r
  button:active { transform: translateY(1px); }\r
  button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); font-weight: 600; }\r
  button.primary:hover { filter: brightness(1.08); }\r
  button:disabled { opacity: .45; cursor: default; }\r
  input[type=checkbox] { accent-color: var(--accent); width: 16px; height: 16px; margin: 0 6px 0 0; vertical-align: -3px; }\r
  input[type=range] { accent-color: var(--accent); }\r
  label { cursor: pointer; }\r
\r
  .authbox { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 0 0 12px; color: var(--muted); font-size: 13.5px; }\r
  .authbox .who { flex: 1 1 100%; min-width: 0; }\r
  #push-btn.on { color: var(--live); border-color: color-mix(in srgb, var(--live) 55%, var(--line)); }\r
  .authbox button { min-height: 34px; padding: 5px 12px; font-size: 13.5px; }\r
  .pwrow { position: relative; display: flex; }\r
  .pwrow input { flex: 1; padding-right: 44px; }\r
  .pweye { position: absolute; right: 0; top: 0; bottom: 0; width: 42px; background: none; border: 0; cursor: pointer; font-size: 16px; opacity: .7; }\r
  .pweye[aria-pressed="true"] { opacity: 1; }\r
  form#login, form#add { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 12px; box-shadow: var(--shadow); }\r
\r
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin-bottom: 12px; color: var(--muted); font-size: 13.5px; }\r
  .row button { min-height: 36px; padding: 6px 12px; }\r
  .row select { min-height: 36px; padding: 5px 9px; }\r
  #pctl { display: flex; }\r
  #fit, #pause { flex: 1 1 0; color: var(--fg); }\r
\r
  /* ---- Kartu event ---- */\r
  #eventbox { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 12px; margin-bottom: 12px; box-shadow: var(--shadow); font-size: 14px; }\r
  #eventbox .evline { margin-bottom: 8px; line-height: 1.35; color: var(--muted); }\r
  #eventbox .evline b { font: 700 18px/1.2 var(--f-num); color: var(--fg); letter-spacing: .01em; }\r
  #eventbox .evline b.running { color: var(--live); }\r
  #eventbox form { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }\r
  #eventbox form .evt { flex: 1 1 100%; display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; color: var(--muted); }\r
  #eventbox form input { flex: 1; min-width: 0; }\r
  #eventbox select { max-width: 100%; }\r
  #ev-clock { margin-top: 4px; font: 600 24px/1.1 var(--f-num); font-variant-numeric: tabular-nums; color: var(--fg); letter-spacing: .02em; }\r
  #ev-new > summary { margin: 0 0 6px; }\r
  #arch { border-top: 1px dashed var(--line); margin-top: 10px; padding-top: 10px; }\r
\r
  /* ---- Bagian lipat (accordion) ---- */\r
  details#gpx, details#io, details#pend, details#qlog-box { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); padding: 0 12px; margin: 0 0 12px; }\r
  details#qlog-box { background: transparent; border: 0; border-top: 1px solid var(--line-soft); border-radius: 0; padding: 0; margin: 8px 0 0; }\r
  details > summary { cursor: pointer; font-weight: 600; color: var(--fg); padding: 11px 0; list-style: none; display: flex; align-items: center; gap: 8px; }\r
  details > summary::-webkit-details-marker { display: none; }\r
  details#gpx > summary::after, details#io > summary::after, details#pend > summary::after { content: ""; margin-left: auto; width: 8px; height: 8px;\r
    border-right: 2px solid var(--muted); border-bottom: 2px solid var(--muted); transform: rotate(45deg); transition: transform .15s; flex: none; }\r
  details[open]#gpx > summary::after, details[open]#io > summary::after, details[open]#pend > summary::after { transform: rotate(-135deg); }\r
  details[open] > summary { border-bottom: 1px solid var(--line-soft); margin-bottom: 10px; }\r
  details#ev-new > summary { color: var(--accent-text); }\r
  details#ev-new { border: 0; padding: 0; margin: 0; background: none; }\r
  .seg { display: flex; border: 1px solid var(--line); border-radius: 8px; overflow: hidden; margin: 6px 0; }\r
  .seg button { flex: 1; border: 0; border-radius: 0; background: transparent; padding: 7px 8px; cursor: pointer; }\r
  .seg button.on { background: var(--accent); color: #fff; }\r
  #eventbox form .hint, #eventbox .hint { font-size: 12px; color: var(--muted); line-height: 1.45; white-space: pre-line; }\r
  #eventbox form .err { color: #ff6b6b; font-size: 12.5px; }\r
  #eventbox textarea { width: 100%; box-sizing: border-box; font: inherit; }\r
  #grp-rows { gap: 8px; }\r
  #grp-rows .grp-row { display: grid; grid-template-columns: 1fr 110px; gap: 8px; padding: 10px; border: 1px solid var(--line); border-radius: 10px; }\r
  #grp-rows .grp-row label { display: flex; flex-direction: column; gap: 3px; font-size: 12.5px; color: var(--muted); min-width: 0; }\r
  #grp-rows .grp-row input { width: 100%; box-sizing: border-box; min-width: 0; }\r
  #grp-rows .g-head { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: center; color: var(--fg); font-weight: 600; }\r
  #grp-rows .g-full { grid-column: 1 / -1; }\r
  #grp-rows .g-prev { font-size: 12px; color: var(--muted); min-height: 1em; }\r
  #grp-rows .g-opt > summary { font-size: 12.5px; color: var(--muted); cursor: pointer; }\r
  #grp-form .grp-win { display: flex; gap: 6px; }\r
  #grp-form .grp-win input { flex: 1; min-width: 0; }\r
  details#ev-new > summary { padding: 6px 0; }\r
  details#io textarea { width: 100%; font: 12px/1.4 ui-monospace, Menlo, Consolas, monospace; margin-bottom: 8px; resize: vertical; }\r
  details#gpx, details#io, details#pend { padding-bottom: 1px; }\r
  details[open] > :last-child { margin-bottom: 12px; }\r
\r
\r
\r
  /* ---- Auto follow: peta bergantian mengikuti pelari tiap 10 detik ---- */\r
  .leaflet-bottom.leaflet-left .leaflet-control.followwrap { margin-left: 10px; margin-bottom: 22px; }\r
  .leaflet-bottom.leaflet-right .leaflet-control-zoom { margin-right: 15px; margin-bottom: 8px; }\r
  .followbtn { width: auto; max-width: 230px; padding: 6px 12px; min-height: 40px; display: flex; align-items: center; gap: 7px; font: 600 13.5px/1.2 var(--f-body);\r
    background: var(--surface); color: var(--fg); border: 0; border-radius: var(--r-sm); box-shadow: var(--shadow); cursor: pointer; text-align: left; }\r
  .followbtn .fb-dot { width: 9px; height: 9px; border-radius: 50%; background: var(--muted); flex: none; }\r
  .followbtn.on { box-shadow: 0 0 0 2px var(--accent), var(--shadow); }\r
  .followbtn.on .fb-dot { background: var(--accent-text); animation: lbpulse 1.6s ease-in-out infinite; }\r
  .followbtn .fb-t { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\r
  .followbtn .fb-n { font: 700 13px var(--f-num); font-variant-numeric: tabular-nums; color: var(--muted); flex: none; }\r
  .followbar { height: 3px; margin-top: 4px; border-radius: 2px; background: var(--line); overflow: hidden; display: none; }\r
  .followbtn.on + .followbar { display: block; }\r
  .followbar > i { display: block; height: 100%; background: var(--accent-text); width: 0; }\r
  .lb-row.follow { box-shadow: inset 3px 0 0 var(--accent-text); }\r
  .lb-row.follow .lb-name::before { content: "\u{1F441} "; }\r
  @media (prefers-reduced-motion: reduce) { .followbtn.on .fb-dot { animation: none; } }\r
\r
  /* ---- Papan peringkat (live + putar ulang) ---- */\r
  .badge.check { color: var(--bad); background: var(--bad-soft); border-color: transparent; font-weight: 700; }\r
  .cprow { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 0 10px; padding: 5px 0; border-bottom: 1px solid var(--line-soft); font-variant-numeric: tabular-nums; font-size: 13px; align-items: center; }\r
  .cprow .cpb { color: var(--muted); font-size: 12px; }\r
  .cprow.late .cpt { color: var(--bad); font-weight: 700; }\r
  .cprow .cpx { background: none; border: 0; color: var(--muted); cursor: pointer; min-height: 32px; min-width: 32px; }\r
  .wpi { background: none; border: 0; } .wpi-in { width: 30px; height: 30px; display: flex; align-items: center; justify-content: center; border-radius: 50%; background: #fff; border: 2px solid #64748b; font-size: 16px; box-shadow: 0 1px 4px rgba(0,0,0,.4); }\r
  .wpi-in.tm { border-color: #f59e0b; } .cprow .cpn small { color: var(--muted); font-weight: 400; }\r
  .evt.chk { display: flex; align-items: center; gap: 8px; } .evt.chk input { width: 18px; height: 18px; flex: none; }\r
  #cps .row button { flex: 0 0 auto; } #cp-type { width: 100%; }\r
  #cps .row input { flex: 1 1 90px; min-width: 0; }\r
  .bulkbar { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 0 0 10px; padding: 8px 10px; border: 1px dashed var(--line); border-radius: var(--r); background: var(--surface); }\r
  .bulkbar select { flex: 1 1 120px; min-width: 0; }\r
  .bulkck { width: 20px; height: 20px; margin: 0 6px 0 0; vertical-align: middle; }\r
  body.solo #lb { display: none !important; }\r
  body.tv #side > details, body.tv #eventbox, body.tv #list, body.tv #authbox, body.tv .bulkbar { display: none !important; }\r
  #lb { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); margin: 0 0 12px; box-shadow: var(--shadow); overflow: hidden; }\r
  #lb[hidden] { display: none; }\r
  .lb-head { display: flex; align-items: center; gap: 8px; width: 100%; padding: 10px 12px; background: none; border: 0; border-radius: 0; color: var(--fg); cursor: pointer; text-align: left; min-height: 40px; }\r
  .lb-title { font: 700 16px/1 var(--f-num); letter-spacing: .06em; text-transform: uppercase; }\r
  .lb-mode { margin-left: auto; font: 600 12px/1 var(--f-num); letter-spacing: .04em; color: var(--muted); white-space: nowrap; }\r
  .lb-mode.live { color: var(--live); }\r
  .lb-mode.live::before { content: "\u25CF "; animation: lbpulse 1.6s ease-in-out infinite; }\r
  @keyframes lbpulse { 50% { opacity: .35; } }\r
  @media (prefers-reduced-motion: reduce) { .lb-mode.live::before { animation: none; } }\r
  .lb-chev { width: 8px; height: 8px; border-right: 2px solid var(--muted); border-bottom: 2px solid var(--muted); transform: rotate(45deg); transition: transform .15s; flex: none; margin-left: 4px; }\r
  #lb.shut .lb-chev { transform: rotate(-45deg); }\r
  #lb.shut .lb-body { display: none; }\r
  .lb-body { border-top: 1px solid var(--line-soft); max-height: 340px; overflow: auto; overscroll-behavior: contain; }\r
  .lb-row { position: relative; display: grid; grid-template-columns: 34px 10px minmax(0, 1fr) auto auto; align-items: center; gap: 0 9px; padding: 7px 12px; min-height: 40px;\r
    border-bottom: 1px solid var(--line-soft); cursor: pointer; isolation: isolate; font-variant-numeric: tabular-nums; }\r
  .lb-row:last-child { border-bottom: 0; }\r
  .lb-row:hover { background: color-mix(in srgb, var(--fg) 5%, transparent); }\r
  .lb-fill { position: absolute; left: 0; top: 0; bottom: 0; z-index: -1; opacity: .16; transition: width .4s ease; }\r
  @media (prefers-reduced-motion: reduce) { .lb-fill { transition: none; } }\r
  .lb-pos { font: 700 20px/1 var(--f-num); text-align: center; position: relative; }\r
  .lb-row.p1 .lb-pos { color: var(--accent-text); }\r
  .lb-d { position: absolute; left: 0; right: 0; bottom: -9px; font: 600 9.5px/1 var(--f-num); }\r
  .lb-d.up { color: var(--live); } .lb-d.dn { color: var(--bad); }\r
  .lb-dot { width: 10px; height: 10px; border-radius: 50%; }\r
  .lb-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }\r
  .lb-name small { color: var(--warn); font-weight: 600; margin-left: 4px; }\r
  .lb-km { text-align: right; font: 700 16px/1.1 var(--f-num); }\r
  .lb-km span { display: block; font: 500 11.5px/1.2 var(--f-body); color: var(--muted); }\r
  .lb-pace { min-width: 52px; text-align: right; font: 600 13.5px/1.1 var(--f-num); color: var(--muted); }\r
  .lb-pace small { display: block; font: 500 10.5px/1.2 var(--f-body); }\r
  .lb-empty { padding: 12px; color: var(--muted); font-size: 13.5px; }\r
\r
  /* ---- Grafik bar pace per km ---- */\r
  .pchart { display: block; width: 100%; height: auto; overflow: visible; }\r
  .pchart .pc-t { fill: var(--muted); font: 600 9px var(--f-num); }\r
  .pchart .pc-v { fill: var(--fg); font: 600 9px var(--f-num); }\r
  .pchart .pc-avg { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 3; }\r
  .pchart .pc-base { stroke: var(--line); stroke-width: 1; }\r
  .pchart rect.pc-best { stroke: var(--fg); stroke-width: 1.3; }\r
  .pc-cap { color: var(--muted); font-size: 12px; margin-top: 4px; }\r
  .pc-cap b { color: var(--fg); font-weight: 600; font-variant-numeric: tabular-nums; }\r
  .pcmini { grid-column: 2 / 4; margin-top: 4px; max-width: 220px; }\r
\r
  /* ---- Daftar pelari ---- */\r
  #list { display: flex; flex-direction: column; gap: 8px; }\r
  .runner { position: relative; display: grid; grid-template-columns: 14px 1fr auto; gap: 4px 10px; padding: 12px 12px 12px 14px;\r
    background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); cursor: pointer; box-shadow: var(--shadow);\r
    transition: border-color .15s, box-shadow .15s; }\r
  .runner:hover { border-color: var(--accent); }\r
  .runner.open { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent-soft), var(--shadow); }\r
  .runner.isstale { background: var(--warn-soft); border-color: color-mix(in srgb, var(--warn) 45%, var(--line)); }\r
  .dot { width: 12px; height: 12px; border-radius: 50%; margin-top: 7px; box-shadow: 0 0 0 3px var(--surface); }\r
  .name { font: 700 19px/1.2 var(--f-num); letter-spacing: .01em; }\r
  .runner.open .name { text-decoration: none; }\r
  .rank { font: 700 19px/1.2 var(--f-num); color: var(--accent-text); margin-right: 8px; font-variant-numeric: tabular-nums; }\r
  .stats { grid-column: 2 / 3; color: var(--muted); font-size: 13.5px; }\r
  .runner .stats { display: flex; flex-wrap: wrap; gap: 2px 14px; margin-top: 2px; }\r
  .runner .stats .m { white-space: nowrap; font-variant-numeric: tabular-nums; }\r
  .runner .stats .m:first-child { font: 700 16px/1.3 var(--f-num); color: var(--fg); }\r
  .stats .old { color: var(--warn); font-weight: 600; }\r
  .progress { grid-column: 2 / 4; color: var(--muted); font-size: 13px; }\r
  .msg { grid-column: 2 / 4; color: var(--bad); font-size: 12.5px; }\r
  .empty { color: var(--muted); padding: 18px 4px; text-align: center; font-size: 14px; }\r
  .rm { grid-column: 3; background: none; border: 0; color: var(--muted); padding: 0 4px; justify-self: end; }\r
\r
  .badge { display: inline-block; font-size: 11.5px; font-weight: 600; padding: 1px 9px; border-radius: 999px; border: 1px solid var(--line);\r
    height: fit-content; vertical-align: 3px; color: var(--muted); background: var(--surface); }\r
  .badge.live { color: var(--live); border-color: transparent; background: var(--live-soft); }\r
  .badge.live::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: currentColor; margin-right: 5px; vertical-align: 1px; animation: livepulse 1.8s ease-in-out infinite; }\r
  .badge.error, .badge.unsupported { color: var(--bad); border-color: transparent; background: var(--bad-soft); }\r
  .badge.stale { color: var(--warn); border-color: transparent; background: var(--warn-soft); }\r
  .badge.waiting { color: var(--accent-text); border-color: transparent; background: var(--accent-soft); }\r
  @keyframes livepulse { 50% { opacity: .3; } }\r
\r
  .alert { background: var(--warn-soft); border: 1px solid color-mix(in srgb, var(--warn) 50%, transparent); color: var(--warn);\r
    border-radius: var(--r-sm); padding: 9px 11px; margin-bottom: 4px; font-size: 13.5px; }\r
\r
  .acts { grid-column: 3; display: flex; gap: 2px; align-items: center; justify-self: end; }\r
  .ico { background: none; border: 0; padding: 4px 6px; min-height: 32px; min-width: 32px; font-size: 16px; line-height: 1; color: var(--muted); border-radius: 6px; }\r
  .ico:hover { background: var(--accent-soft); }\r
  .ico.off { opacity: .35; }\r
  .ico:disabled { opacity: .25; cursor: default; }\r
  input.cpick { width: 26px; height: 26px; padding: 0; border: 0; background: none; cursor: pointer; min-height: 0; }\r
\r
  .detail { grid-column: 1 / 4; background: var(--bg); border: 1px solid var(--line-soft); border-radius: var(--r-sm); margin-top: 6px;\r
    padding: 10px 12px; font-size: 13.5px; cursor: default; }\r
  .detail .kv { display: grid; grid-template-columns: 128px 1fr; gap: 4px 10px; }\r
  .detail .k { color: var(--muted); }\r
  .detail .v { word-break: break-word; font-variant-numeric: tabular-nums; }\r
  .detail h4 { margin: 12px 0 4px; font-size: 12.5px; color: var(--muted); font-weight: 600; }\r
  .detail pre { margin: 0; max-height: 170px; overflow: auto; font: 11.5px/1.35 ui-monospace, Menlo, Consolas, monospace;\r
    background: var(--panel); padding: 8px; border-radius: 6px; white-space: pre-wrap; word-break: break-all; }\r
  .detail a { color: var(--accent-text); font-weight: 500; }\r
\r
  .route { display: grid; grid-template-columns: 14px 1fr auto; gap: 2px 10px; padding: 8px 0; border-bottom: 1px solid var(--line-soft); align-items: center; }\r
  .route:last-child { border-bottom: 0; }\r
  .route .rname { cursor: pointer; font-weight: 600; }\r
  .route .tag { font-size: 12px; color: var(--accent-text); }\r
\r
\r
  /* ---- Tombol bantuan "?" di bawah tombol sembunyi/tampilkan panel ---- */\r
  #help-btn { position: fixed; top: calc(66px + env(safe-area-inset-top, 0px)); right: calc(10px + env(safe-area-inset-right, 0px)); z-index: 1200; width: 36px; height: 36px; min-height: 36px; padding: 0;\r
    border-radius: 50%; font: 700 17px/1 var(--f-num); background: var(--surface); box-shadow: var(--shadow); display: flex; align-items: center; justify-content: center; }\r
  @media (display-mode: standalone) { #help-btn { top: calc(66px + env(safe-area-inset-top)); } }\r
  .leaflet-top.leaflet-right .ordwrap { margin-top: 110px; }\r
  dialog#help .hlist { list-style: none; margin: 0; padding: 12px 16px 16px; }\r
  dialog#help .hlist li { margin: 0 0 12px; padding: 0; line-height: 1.5; font-size: 14.5px; }\r
  dialog#help .hlist b { display: block; font: 700 15.5px/1.3 var(--f-num); letter-spacing: .01em; margin-bottom: 1px; }\r
\r
  /* ---- Peta ---- */\r
  #toggle { position: fixed; top: calc(10px + env(safe-area-inset-top)); right: calc(10px + env(safe-area-inset-right)); z-index: 1200; box-shadow: var(--shadow); min-height: 36px; padding: 6px 13px;\r
    font-size: 13.5px; font-weight: 600; background: var(--surface); }\r
  .pin { width: 28px; height: 28px; border-radius: 50%; border: 3px solid #fff; box-shadow: 0 1px 5px rgba(0,0,0,.5);\r
    color: #fff; font: 700 12px/1 var(--f-num); display: flex; align-items: center; justify-content: center; }\r
  .pin.old { opacity: .45; filter: grayscale(.6); }\r
  .leaflet-tooltip.rlabel { font: 700 13px/1.2 var(--f-num); background: var(--surface); color: var(--fg); border: 0;\r
    border-radius: 6px; padding: 2px 8px; box-shadow: var(--shadow); }\r
  .leaflet-tooltip-top.rlabel::before { border-top-color: var(--surface); }\r
  .leaflet-popup-content { margin: 10px 12px; font: 13px/1.4 var(--f-body); }\r
  .leaflet-bar a, .leaflet-bar a:hover { color: #e8e9ec; background: var(--surface); border-color: var(--line); }\r
  .leaflet-bar { border: 1px solid var(--line); box-shadow: var(--shadow); }\r
  .leaflet-container { background: #26282c; }\r
  .leaflet-tile-pane { filter: grayscale(1) invert(1) brightness(1.05) contrast(1.1); } /* peta ikut nuansa graphite; penanda pelari tetap berwarna */\r
  .leaflet-control-attribution { background: rgba(32,33,37,.8) !important; color: var(--muted) !important; }\r
  .leaflet-control-attribution a { color: var(--accent-text) !important; }\r
  .leaflet-popup-content-wrapper, .leaflet-popup-tip { background: var(--surface); color: var(--fg); }\r
  .locbtn { width: 40px; height: 40px; padding: 0; display: flex; align-items: center; justify-content: center;\r
    background: var(--surface); color: var(--muted); border: 0; border-radius: var(--r-sm); box-shadow: var(--shadow); }\r
  .locbtn.busy { color: var(--accent-text); animation: locpulse 1s infinite; }\r
  .locbtn.active { color: var(--accent-text); }\r
  @keyframes locpulse { 50% { opacity: .35; } }\r
  .leaflet-bottom.leaflet-right .leaflet-control.locwrap { margin-bottom: 22px; margin-right: 10px; }\r
  .me { width: 18px; height: 18px; border-radius: 50%; background: #f1f2f4; border: 3px solid #c80018; box-shadow: 0 0 0 3px rgba(200,0,24,.35), 0 1px 4px rgba(0,0,0,.5); }\r
\r
  .ordwrap { text-align: right; max-width: 250px; }\r
  .leaflet-top.leaflet-right .ordwrap { margin-top: 54px; margin-right: 10px; }\r
  .ordbtn { width: auto; padding: 6px 12px; min-height: 36px; font-size: 13.5px; font-weight: 600; background: var(--surface); color: var(--fg); border: 0; border-radius: var(--r-sm); box-shadow: var(--shadow); cursor: pointer; }\r
  .ordpanel { margin-top: 6px; text-align: left; background: var(--surface); color: var(--fg); border: 0; border-radius: var(--r); box-shadow: var(--shadow);\r
    padding: 8px 10px; max-height: 45vh; overflow: auto; font-size: 13.5px; }\r
  .ordrow { display: grid; grid-template-columns: 26px 10px 1fr auto; gap: 6px; align-items: center; padding: 5px 0; cursor: pointer; }\r
  .ordrow .dot { width: 10px; height: 10px; margin: 0; box-shadow: none; }\r
  .ordrow .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }\r
  .ordrow .km { color: var(--muted); font-variant-numeric: tabular-nums; }\r
  .ordhead { color: var(--muted); font-size: 12px; padding-bottom: 4px; border-bottom: 1px solid var(--line); margin-bottom: 3px; }\r
\r
  #toast { position: fixed; left: 50%; top: 14px; transform: translateX(-50%); z-index: 1300; max-width: calc(100% - 28px); background: #eceef2; color: #1b1c1f;\r
    padding: 10px 16px; border-radius: 10px; font-size: 14px; box-shadow: 0 6px 20px rgba(0,0,0,.35); display: none; }\r
\r
  /* ---- Panduan kirim LiveTrack (Garmin / COROS) ---- */\r
  .howto-row { display: flex; align-items: center; gap: 8px; margin: 0 0 12px; flex-wrap: wrap; }\r
  .howto-label { color: var(--muted); font-size: 13.5px; margin-right: 2px; }\r
  .howto-btn { min-height: 34px; padding: 5px 14px; font-size: 13.5px; font-weight: 600; border-radius: 999px; }\r
  dialog#howto { background: var(--surface); color: var(--fg); border: 1px solid var(--line); border-radius: 16px; padding: 0; width: min(560px, calc(100% - 24px));\r
    max-height: min(86vh, 760px); overflow: auto; box-shadow: 0 18px 50px rgba(0,0,0,.6); }\r
  dialog#help { background: var(--surface); color: var(--fg); border: 1px solid var(--line); border-radius: 16px; padding: 0; width: min(560px, calc(100% - 24px));\r
    max-height: min(86vh, 760px); overflow: auto; box-shadow: 0 18px 50px rgba(0,0,0,.6); }\r
  dialog#howto::backdrop { background: rgba(0,0,0,.62); }\r
  dialog#help::backdrop { background: rgba(0,0,0,.62); }\r
  dialog#howto[open] { display: block; }\r
  dialog#help[open] { display: block; }\r
  dialog#sharedlg { background: var(--surface); color: var(--fg); border: 1px solid var(--line); border-radius: 16px; padding: 0; width: min(440px, calc(100% - 24px)); max-height: calc(100% - 24px); overflow: auto; }\r
  dialog#sharedlg::backdrop { background: rgba(0,0,0,.62); }\r
  dialog#sharedlg[open] { display: block; }\r
  #sharedlg .sh-img { display: block; width: 100%; height: auto; background: #0f1012; }\r
  #sharedlg .sh-bar { display: flex; gap: 8px; padding: 12px; }\r
  #sharedlg .sh-opt { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 0 12px 12px; font: 600 14px var(--f-body); }\r
  #sharedlg .sh-lbl { margin-right: 2px; }\r
  #sharedlg .sh-chk { display: inline-flex; align-items: center; gap: 4px; margin-right: 10px; cursor: pointer; }\r
  #sharedlg .sh-sw { width: 30px; height: 30px; padding: 0; border-radius: 50%; border: 2px solid var(--line); cursor: pointer; color: rgba(255,255,255,.85); font-size: 12px; line-height: 1; }\r
  #sharedlg .sh-sw.on { outline: 3px solid var(--accent); outline-offset: 2px; }\r
  #sharedlg .sh-bar button { flex: 1; min-height: 44px; border-radius: 10px; border: 1px solid var(--line); background: var(--surface); color: var(--fg); font: 600 15px var(--f-body); cursor: pointer; }\r
  #sharedlg .sh-bar button.pri { background: var(--accent); border-color: var(--accent); color: #fff; }\r
  .sharebtn { display: block; margin-top: 8px; padding: 8px 12px; min-height: 40px; border-radius: 10px; border: 1px solid var(--line); background: var(--accent-soft); color: var(--fg); font: 600 14px var(--f-body); cursor: pointer; }\r
  .sharebtn:disabled { opacity: .35; cursor: default; }\r
  .howto-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 14px 16px 10px; background: var(--surface); border-bottom: 1px solid var(--line-soft); }\r
  .howto-head h2 { margin: 0; font: 700 21px/1.1 var(--f-num); }\r
  .howto-mail { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 12px 16px 0; padding: 10px 12px; background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-sm); font-size: 13.5px; color: var(--muted); }\r
  .howto-mail code { font: 600 15px/1.2 var(--f-body); color: var(--fg); user-select: all; word-break: break-all; }\r
  .howto-mail button { margin-left: auto; min-height: 32px; padding: 4px 12px; font-size: 13.5px; }\r
  .howto-tabs { display: flex; gap: 6px; margin: 12px 16px 0; }\r
  .howto-tabs button { flex: 1; font-weight: 600; }\r
  .howto-tabs button[aria-selected="true"] { background: var(--accent); border-color: var(--accent); color: var(--accent-fg); }\r
  dialog#howto section { padding: 0 16px; }\r
  dialog#help section { padding: 0 16px; }\r
  dialog#howto h3 { margin: 16px 0 6px; font: 700 17px/1.25 var(--f-num); }\r
  dialog#help h3 { margin: 16px 0 6px; font: 700 17px/1.25 var(--f-num); }\r
  .howto-note { margin: 0 0 8px; color: var(--muted); font-size: 14px; }\r
  dialog#howto ol, dialog#howto ul { margin: 6px 0 0; padding-left: 22px; }\r
  dialog#help ol, dialog#help ul { margin: 6px 0 0; padding-left: 22px; }\r
  dialog#howto li { margin: 0 0 8px; line-height: 1.5; font-size: 14.5px; }\r
  dialog#help li { margin: 0 0 8px; line-height: 1.5; font-size: 14.5px; }\r
  dialog#howto li ul { margin-top: 6px; }\r
  dialog#help li ul { margin-top: 6px; }\r
  .howto-hari-h { margin: 6px 0 16px; padding-bottom: 4px; border-top: 1px solid var(--line-soft); }\r
  @media (max-width: 819px) { .howto-mail span { flex: 1 1 100%; } .howto-mail code { flex: 1 1 auto; min-width: 0; } }\r
  @media (max-width: 819px) { dialog#howto { margin: auto 0 0; width: 100%; max-width: none; max-height: 88vh; border-radius: 16px 16px 0 0; border-bottom: 0; } }\r
  @media (max-width: 819px) { dialog#help { margin: auto 0 0; width: 100%; max-width: none; max-height: 88vh; border-radius: 16px 16px 0 0; border-bottom: 0; } }\r
  [hidden] { display: none !important; }\r
  @media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }\r
\r
  /* Popup bantuan: tepat di tengah area PETA (bukan di tengah seluruh layar / lembar bawah) */\r
  dialog#help.pop { position: fixed; margin: 0; inset: auto; top: 50%; left: calc(392px + (100vw - 392px) / 2); transform: translate(-50%, -50%);\r
    width: min(500px, calc(100vw - 392px - 28px)); max-width: none; max-height: min(78vh, 640px); border: 1px solid var(--line); border-radius: 16px; box-shadow: 0 12px 40px rgba(0,0,0,.55); z-index: 1300; }\r
  @media (max-width: 819px) { dialog#help.pop { top: 28vh; left: 50%; width: calc(100vw - 24px); max-height: 38vh; } }\r
  @media (display-mode: standalone) and (max-width: 819px) { dialog#help.pop { top: calc(27vh + env(safe-area-inset-top)); } }\r
\r
  /* ---- Scrollbar tipis mengikuti tema (tanpa panah) ---- */\r
  * { scrollbar-width: thin; scrollbar-color: color-mix(in srgb, var(--fg) 30%, transparent) transparent; }\r
  ::-webkit-scrollbar { width: 8px; height: 8px; }\r
  ::-webkit-scrollbar-track { background: transparent; }\r
  ::-webkit-scrollbar-thumb { background: color-mix(in srgb, var(--fg) 30%, transparent); border-radius: 8px; border: 2px solid transparent; background-clip: content-box; }\r
  ::-webkit-scrollbar-thumb:hover { background: color-mix(in srgb, var(--fg) 50%, transparent); background-clip: content-box; }\r
  ::-webkit-scrollbar-button, ::-webkit-scrollbar-corner { display: none; }\r
\r
  /* ---- Popup pelari + lembar Detail/Splits ---- */\r
  .rpop .leaflet-popup-content-wrapper { border-radius: 16px; box-shadow: 0 8px 28px rgba(0,0,0,.28); }\r
  .rpop .leaflet-popup-content { margin: 14px 16px; width: auto !important; }\r
  .rp-name { font: 600 19px/1.15 var(--f-num); margin-right: 18px; }\r
  .rp-st { font-size: 13px; margin: 4px 0 8px; } .rp-st.bad, .rp-foot.bad { color: var(--bad); } .rp-st.ok { color: var(--live); font-weight: 600; } .rp-st.info { color: var(--accent-text); font-weight: 600; }\r
  .rp-row { display: flex; justify-content: space-between; gap: 12px; padding: 2px 0; font-size: 13.5px; }\r
  .rp-k { color: var(--muted); } .rp-v { font-family: var(--f-num); font-size: 15px; font-variant-numeric: tabular-nums; } .rp-v.dim { color: var(--muted); }\r
  .rp-hr { border: 0; border-top: 1px solid var(--line); margin: 8px 0; }\r
  .rp-foot { text-align: right; font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }\r
  .rp-btns { display: flex; gap: 8px; margin-top: 10px; }\r
  .rp-btn { flex: 1; min-height: 38px; border: 0; border-radius: 8px; background: var(--accent-soft); color: var(--accent-text); font: 600 14px var(--f-body); cursor: pointer; }\r
  .rsheet { position: fixed; left: 0; right: 0; bottom: 0; z-index: 1250; display: flex; flex-direction: column; max-height: 78vh; background: var(--surface); color: var(--fg);\r
    border-radius: 16px 16px 0 0; box-shadow: 0 -6px 30px rgba(0,0,0,.35); padding-bottom: env(safe-area-inset-bottom); }\r
  .rsheet[hidden] { display: none; }\r
  @media (min-width: 820px) { .rsheet { left: auto; right: 16px; bottom: 16px; width: 440px; border-radius: 16px; max-height: 80vh; } }\r
  .rs-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 14px 16px 6px; }\r
  .rs-name { font: 700 22px/1.1 var(--f-num); } .rs-sub { color: var(--muted); font-size: 13px; }\r
  .rs-x { width: 40px; height: 40px; border: 0; border-radius: 10px; background: var(--bg); color: var(--fg); font-size: 16px; cursor: pointer; }\r
  .rs-tabs { display: flex; gap: 6px; padding: 4px 16px 8px; border-bottom: 1px solid var(--line); }\r
  .rs-tab { flex: 1; min-height: 40px; border: 0; border-radius: 8px; background: var(--bg); color: var(--muted); font: 600 14px var(--f-body); cursor: pointer; }\r
  .rs-tab.on { background: var(--accent-soft); color: var(--accent-text); }\r
  .rs-body { overflow: auto; padding: 8px 16px 18px; -webkit-overflow-scrolling: touch; }\r
  .rs-note { color: var(--muted); font-size: 13px; padding: 12px 0; }\r
  .rs-prof { width: 100%; height: auto; display: block; margin: 4px 0 8px; background: var(--bg); border: 1px solid var(--line-soft); border-radius: 8px; }\r
  .rs-prof .gl { stroke: var(--line); stroke-width: .6; } .rs-prof .ax { fill: var(--muted); font-size: 9px; }\r
  .rs-prof .area { fill: color-mix(in srgb, var(--accent-text) 18%, transparent); } .rs-prof .ln { fill: none; stroke: var(--accent-text); stroke-width: 1.6; stroke-linejoin: round; }\r
  .rs-prof .cpi { font-size: 9px; pointer-events: none; }\r
  .rs-prof .cpl { stroke: var(--muted); stroke-width: .8; stroke-dasharray: 3 3; } .rs-prof .cpp { fill: var(--muted); stroke: var(--surface); stroke-width: 1.5; }\r
  .rs-prof .me { fill: var(--accent-text); } .rs-prof .met { fill: #fff; font-size: 10px; font-weight: 600; } .rs-prof .dot { fill: var(--accent-text); stroke: #fff; stroke-width: 2; }\r
  .rs-big { padding: 8px 0 4px; } .rs-biglbl { color: var(--muted); font-size: 13px; } .rs-bigv { font: 700 32px/1.1 var(--f-num); }\r
  .rs-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px 8px; padding: 10px 0 2px; }\r
  .rs-ck { color: var(--muted); font-size: 12px; } .rs-cv { font: 600 18px/1.2 var(--f-num); font-variant-numeric: tabular-nums; }\r
  .sp-row { display: grid; grid-template-columns: minmax(0,1.5fr) .9fr 1fr .9fr; gap: 6px; align-items: center; padding: 10px 4px; border-bottom: 1px solid var(--line-soft); font-size: 13.5px; font-variant-numeric: tabular-nums; }\r
  .sp-head { color: var(--muted); font-size: 12px; position: sticky; top: -8px; background: var(--surface); }\r
  .sp-n b, .sp-s b { display: block; font-weight: 600; } .sp-n small, .sp-s small { display: block; color: var(--muted); font-size: 11.5px; }\r
  .sp-row.nr { color: var(--muted); } .sp-nr { grid-column: 2 / 5; text-align: right; }\r
  .sp-row.cur { background: color-mix(in srgb, var(--accent-text) 10%, transparent); border-radius: 8px; }\r
  .sp-r { text-align: right; font-weight: 600; } .sp-p { color: var(--fg); }\r
\r
  /* ---- Monitor view (TV / LCD): /monitor, /tv, atau ?tv=1 ---- */\r
  .tvlink { flex: none; font: 600 13px/1 var(--f-body); padding: 9px 11px; border: 1px solid var(--line); border-radius: 9px; color: var(--fg); text-decoration: none; background: var(--surface); white-space: nowrap; }\r
  .tvlink:hover { border-color: var(--accent-text); }\r
  body.tv { --tvh: clamp(58px, 7.2vh, 92px); --tvside: min(640px, 38vw); cursor: default; }\r
  body.tv.nocursor, body.tv.nocursor * { cursor: none !important; }\r
  body.tv #app { position: fixed; left: 0; right: 0; bottom: 0; top: var(--tvh); height: auto; flex-direction: row-reverse; }\r
  body.tv #map { flex: 1 1 auto; }\r
  body.tv #side { flex: 0 0 var(--tvside); margin-top: 0; border-radius: 0; box-shadow: none; border-right: 1px solid var(--line); padding: 10px 14px 14px; overflow: hidden; display: flex; flex-direction: column; }\r
  body.tv .sheet-grip, body.tv .brand, body.tv #side > form, body.tv #secwarn, body.tv #toggle, body.tv #help-btn, body.tv .tvlink,\r
  body.tv .leaflet-control-zoom, body.tv .ordwrap, body.tv .locbtn, body.tv .followwrap, body.tv .leaflet-control-attribution { display: none !important; }\r
  body.tv #lb { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; margin: 0 0 10px; }\r
  body.tv #lb .lb-head { pointer-events: none; padding: 12px 16px; } body.tv #lb .lb-chev { display: none; }\r
  body.tv #lb .lb-title { font-size: clamp(18px, 1.5vw, 30px); } body.tv #lb .lb-mode { font-size: clamp(14px, 1.1vw, 22px); }\r
  body.tv #lb .lb-body { flex: 1 1 auto; min-height: 0; max-height: none; overflow: hidden; }\r
  body.tv #lb.shut .lb-body { display: block; }\r
  body.tv .lb-row { min-height: clamp(48px, 6vh, 84px); padding: 6px 16px; font-size: clamp(17px, 1.55vw, 36px); grid-template-columns: 2em 12px minmax(0, 1fr) auto auto; gap: 0 12px; }\r
  body.tv .lb-pos { font-size: 1.15em; }\r
  body.tv .lb-km { font-size: .78em; } body.tv .lb-km span { font-size: .62em; } body.tv .lb-pace { font-size: .78em; } body.tv .lb-pace small { font-size: .62em; }\r
  .tvf-r b { white-space: nowrap; }\r
  body.tv .lb-row.follow { background: color-mix(in srgb, var(--accent-text) 14%, transparent); }\r
  body.tv .lb-d { font-size: 11px; bottom: -4px; }\r
  body.tv #tvfeed { flex: none; background: var(--surface); border: 1px solid var(--line); border-radius: var(--r); overflow: hidden; }\r
  .tvf-h { font: 700 clamp(14px, 1.1vw, 22px)/1 var(--f-num); letter-spacing: .06em; text-transform: uppercase; padding: 10px 16px; border-bottom: 1px solid var(--line-soft); color: var(--muted); }\r
  .tvf-r { display: flex; gap: 10px; align-items: baseline; padding: 6px 16px; font-size: clamp(14px, 1.15vw, 24px); border-bottom: 1px solid var(--line-soft); font-variant-numeric: tabular-nums; }\r
  .tvf-r:last-child { border-bottom: 0; } .tvf-r b { font-weight: 600; } .tvf-r .tvf-c { color: var(--muted); } .tvf-r .tvf-t { margin-left: auto; white-space: nowrap; font-family: var(--f-num); }\r
  .tvf-e { padding: 10px 16px; color: var(--muted); font-size: clamp(14px, 1.1vw, 22px); }\r
  #tvbar { position: fixed; top: 0; left: 0; right: 0; height: var(--tvh); z-index: 1300; display: none; align-items: center; gap: clamp(10px, 1.4vw, 28px); padding: 0 clamp(12px, 1.6vw, 32px);\r
    background: var(--panel); border-bottom: 1px solid var(--line); box-shadow: var(--shadow); }\r
  body.tv #tvbar { display: flex; }\r
  #tvbar .tv-logo { height: 70%; width: auto; max-width: 150px; object-fit: contain; border-radius: 8px; background: #000; flex: none; }\r
  .tv-ttl { min-width: 0; flex: 0 1 auto; } .tv-ev { font: 700 clamp(20px, 2.1vw, 44px)/1.05 var(--f-num); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\r
  .tv-sub { color: var(--muted); font-size: clamp(12px, 1vw, 20px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\r
  .tv-chips { display: flex; gap: 8px; flex: 1 1 auto; min-width: 0; overflow: hidden; justify-content: center; }\r
  .tv-chip { padding: 6px 14px; border-radius: 999px; border: 1px solid var(--line); color: var(--muted); font: 600 clamp(13px, 1.1vw, 22px)/1 var(--f-num); white-space: nowrap; }\r
  .tv-chip.on { background: var(--accent-soft); color: var(--accent-text); border-color: var(--accent-text); }\r
  .tv-live { font: 700 clamp(13px, 1.1vw, 22px)/1 var(--f-num); letter-spacing: .06em; color: var(--live); white-space: nowrap; }\r
  .tv-live.off { color: var(--muted); } .tv-live.on::before { content: "\u25CF "; animation: lbpulse 1.6s ease-in-out infinite; }\r
  .tv-clock { font: 700 clamp(22px, 2.4vw, 50px)/1 var(--f-num); font-variant-numeric: tabular-nums; white-space: nowrap; }\r
  .tv-clock small { font-size: .45em; color: var(--muted); margin-left: 6px; font-weight: 600; }\r
  .tv-btn { width: clamp(34px, 3vw, 54px); height: clamp(34px, 3vw, 54px); border: 1px solid var(--line); border-radius: 10px; background: var(--surface); color: var(--fg); font-size: clamp(16px, 1.4vw, 26px); cursor: pointer; text-decoration: none; display: flex; align-items: center; justify-content: center; flex: none; }\r
  #tvcard { position: fixed; z-index: 1100; left: calc(var(--tvside) + 18px); bottom: 18px; width: clamp(440px, 36vw, 760px); max-width: calc(100vw - var(--tvside) - 36px); display: none;\r
    background: color-mix(in srgb, var(--surface) 94%, transparent); backdrop-filter: blur(6px); border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 10px 40px rgba(0,0,0,.4); padding: clamp(12px, 1.3vw, 26px); }\r
  body.tv #tvcard.on { display: block; }\r
  .tvc-h { display: flex; align-items: center; gap: 12px; } .tvc-dot { width: 18px; height: 18px; border-radius: 50%; flex: none; }\r
  .tvc-n { font: 700 clamp(26px, 2.8vw, 58px)/1.05 var(--f-num); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\r
  .tvc-p { margin-left: auto; font: 700 clamp(22px, 2.2vw, 46px)/1 var(--f-num); color: var(--accent-text); }\r
  .tvc-st { font-size: clamp(13px, 1.1vw, 22px); color: var(--live); margin: 2px 0 8px; font-weight: 600; } .tvc-st.bad { color: var(--bad); } .tvc-st.info { color: var(--accent-text); }\r
  .tvc-g { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px 14px; margin-bottom: 10px; }\r
  .tvc-k { color: var(--muted); font-size: clamp(11px, .9vw, 18px); } .tvc-v { font: 700 clamp(20px, 1.9vw, 40px)/1.1 var(--f-num); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\r
  .tvc-v small { font-size: .5em; color: var(--muted); font-weight: 600; margin-left: 3px; }\r
  .tvc-ft { display: flex; flex-wrap: wrap; gap: 4px 18px; color: var(--muted); font-size: clamp(12px, 1vw, 20px); margin-top: 6px; } .tvc-ft b { color: var(--fg); font-weight: 600; }\r
  #tvcard .rs-prof { margin: 0; }\r
  body.tv .leaflet-tooltip.rlabel { font-size: clamp(13px, 1.1vw, 22px); }\r
  @media (max-width: 900px) { body.tv { --tvside: 46vw; } #tvcard { width: calc(100vw - var(--tvside) - 36px); } .tvc-g { grid-template-columns: repeat(2, 1fr); } .tv-chips { display: none; } }\r
\r
  /* ---- Menu pop-up di tengah peta (menggantikan panel samping): peta selalu penuh; tombol "Menu" di tengah bawah membuka/menutup ---- */\r
  body:not(.tv) #app { flex-direction: column; }\r
  body:not(.tv) #map { flex: 1 1 100%; min-height: 0; }\r
  body:not(.tv) .sheet-grip { display: none; }\r
  body:not(.tv) #side { position: fixed; left: 50%; top: calc(50% - 24px); transform: translate(-50%, -50%); width: min(580px, calc(100vw - 20px)); max-height: min(78vh, 800px); flex: none;\r
    margin: 0; padding: 0 16px 22px; border: 1px solid var(--line); border-radius: 18px; box-shadow: 0 18px 64px rgba(0,0,0,.55); z-index: 1150; display: none; }\r
  body.menu-open:not(.tv):not(.picking) #side { display: block; animation: menuin .16s ease-out; }\r
  @keyframes menuin { from { opacity: 0; transform: translate(-50%, calc(-50% + 10px)); } to { opacity: 1; transform: translate(-50%, -50%); } }\r
  @media (prefers-reduced-motion: reduce) { body.menu-open:not(.tv) #side { animation: none; } }\r
  body:not(.tv) .brand { margin: 0 -16px 12px; border-radius: 18px 18px 0 0; }\r
  body:not(.tv) #toggle { top: auto; bottom: calc(16px + env(safe-area-inset-bottom)); left: 50%; right: auto; transform: translateX(-50%); min-height: 44px; padding: 8px 22px; border-radius: 999px;\r
    font: 400 12px/1 var(--f-pix); white-space: nowrap; background: var(--accent); color: var(--accent-fg); border: 2px solid #fff; box-shadow: 0 6px 22px rgba(0,0,0,.5); }\r
  body.menu-open:not(.tv) #toggle { background: var(--surface); color: var(--fg); border-color: var(--line); }\r
  body.menu-open:not(.tv) #help-btn { display: none; }\r
\r
  /* ---- Font: Special Elite (teks) + Press Start 2P (judul, label, angka besar). Keduanya hanya punya satu ketebalan: tanpa tebal buatan. ---- */\r
  html, body { font-synthesis: none; font-size: 14px; }\r
  h1, h4, .lb-title, .rp-name, .rs-name, .rs-bigv, .tv-ev, .tv-clock, .tvc-n, .tvc-p, .tvc-v, .tv-live, .tv-chip, .tvf-h, .lb-pos, .ordhead, .rs-cv, .rp-v { font-family: var(--f-pix); font-weight: 400; letter-spacing: 0; }\r
  h1 { font-size: 15px; line-height: 1.35; }\r
  .tagline { font-size: 12px; }\r
  .lb-title { font-size: 10px; line-height: 1.4; } .lb-mode { font-size: 12px; } .lb-pos { font-size: 14px; }\r
  .rp-name { font-size: 12px; line-height: 1.5; } .rp-v { font-size: 12px; } .rp-btn, .rs-tab { font-weight: 400; }\r
  .rs-name { font-size: 14px; line-height: 1.4; } .rs-bigv { font-size: 22px; } .rs-cv { font-size: 12px; line-height: 1.5; }\r
  .sp-n b, .sp-s b, .sp-r, .rp-st.ok, .rp-st.info { font-weight: 400; }\r
  body.tv .lb-title { font-size: clamp(11px, 1.05vw, 20px); } body.tv .lb-mode { font-size: clamp(12px, 1vw, 20px); }\r
  .tv-ev { font-size: clamp(14px, 1.5vw, 30px); line-height: 1.3; } .tv-clock { font-size: clamp(16px, 1.8vw, 36px); } .tv-clock small { font-family: var(--f-body); }\r
  .tv-live, .tv-chip { font-size: clamp(10px, .9vw, 18px); line-height: 1.4; } .tvf-h { font-size: clamp(10px, .9vw, 18px); }\r
  .tvc-n { font-size: clamp(16px, 1.7vw, 34px); line-height: 1.3; } .tvc-p { font-size: clamp(14px, 1.5vw, 30px); } .tvc-v { font-size: clamp(13px, 1.2vw, 24px); line-height: 1.4; }\r
  body.tv .lb-row { font-size: clamp(15px, 1.4vw, 32px); } body.tv .lb-pos { font-size: clamp(13px, 1.2vw, 26px); }\r
\r
  /* Auto follow: kanan atas, di atas tombol "?" */\r
  .leaflet-bottom.leaflet-left .leaflet-control.followwrap { position: fixed; top: calc(10px + env(safe-area-inset-top, 0px)); right: calc(10px + env(safe-area-inset-right, 0px)); left: auto; bottom: auto; margin: 0; z-index: 1000; }\r
  /* Tombol menu: kiri bawah */\r
  body:not(.tv) #toggle { left: calc(10px + env(safe-area-inset-left, 0px)); transform: none; }\r
  /* Saat mengikuti pelari / detail pelari dibuka: menu menempel di bawah (footer) supaya titik pelari di peta tetap terlihat */\r
  body.dock:not(.tv) #side { top: auto; bottom: calc(70px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); max-height: min(42vh, 440px); }\r
  @keyframes menudock { from { opacity: 0; transform: translate(-50%, 12px); } to { opacity: 1; transform: translate(-50%, 0); } }\r
  body.menu-open.dock:not(.tv):not(.picking) #side { animation-name: menudock; }\r
\r
  /* Layar lebar: menu pop-up di TENGAH-KIRI (bukan tepat di tengah), peta di sisi kanannya tetap terlihat; kamera follow menyesuaikan ke tengah area peta yang terlihat */\r
  @media (min-width: 820px) {\r
    body:not(.tv) #side, body.dock:not(.tv) #side { left: 12px; right: auto; top: calc(50% - 26px); bottom: auto; transform: translateY(-50%); width: min(430px, 38vw); max-height: calc(100vh - 150px); }\r
    @keyframes menuinL { from { opacity: 0; transform: translate(-14px, -50%); } to { opacity: 1; transform: translate(0, -50%); } }\r
    body.menu-open:not(.tv):not(.picking) #side, body.menu-open.dock:not(.tv):not(.picking) #side { animation-name: menuinL; }\r
  }\r
\r
  /* Dropdown / combobox: judul panjang dipotong dengan "\u2026" (bukan melebar keluar kartu); teks lengkap ada di tooltip & daftar pilihan */\r
  #side select { display: block; max-width: 100%; min-width: 0; text-overflow: ellipsis; white-space: nowrap; overflow: hidden; }\r
  #side label:has(> select), #side .row > label { min-width: 0; max-width: 100%; }\r
  #ev-sel-wrap, #ev-pick-wrap, #auto-wrap label { display: flex; flex-direction: column; gap: 3px; flex: 1 1 160px; min-width: 0; max-width: 100%; }\r
  #ev-sel, #ev-pick, #auto-sel, #ex-runner { width: 100%; }\r
  #auto-wrap label { flex-direction: row; align-items: center; flex-wrap: nowrap; }\r
  #auto-wrap select { flex: 1 1 0; width: auto; }\r
  /* Ukuran menu bisa diatur: tarik pegangan di pojok (dobel klik = kembali ke ukuran awal) */\r
  #side-rs { position: fixed; left: 0; top: 0; display: none; width: 34px; height: 34px; cursor: nwse-resize; touch-action: none; z-index: 1160; border-radius: 50%; background: transparent; }\r
  #side-rs::after { content: ""; position: absolute; right: 8px; bottom: 8px; width: 16px; height: 16px; border-radius: 0 0 12px 0; border-right: 3px solid var(--muted); border-bottom: 3px solid var(--muted); opacity: .8; transition: opacity .15s, transform .15s; }\r
  #side-rs:hover::after, #side-rs.on::after { opacity: 1; border-color: var(--accent); transform: scale(1.15); }\r
  body.menu-open:not(.tv):not(.picking) #side-rs { display: block; }\r
  body.dock:not(.tv) #side-rs { cursor: nesw-resize; }\r
  body.dock:not(.tv) #side-rs::after { bottom: auto; top: 8px; border-bottom: 0; border-top: 3px solid var(--muted); border-radius: 0 12px 0 0; }\r
  body.dock:not(.tv) #side-rs:hover::after, body.dock:not(.tv) #side-rs.on::after { border-top-color: var(--accent); }\r
  body.sized-w:not(.tv) #side { width: var(--mw); }\r
  body.sized-h:not(.tv) #side { height: var(--mh); max-height: var(--mh); }\r
  body.resizing { user-select: none; }\r
</style>\r
</head>\r
<body>\r
<div id="app">\r
  <div id="map"></div>\r
  <div id="side">\r
    <div class="sheet-grip" aria-hidden="true"></div>\r
    <header class="brand">\r
      <img class="logo" alt="TEAM REMUC - feel the pain later, on purpose" src="data:image/jpeg;base64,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">\r
      <div class="brand-text"><h1>Live Track</h1><p class="tagline">Posisi pelari langsung</p></div>\r
      <a class="tvlink" id="tv-open" href="/monitor" target="_blank" rel="noopener" title="Tampilan layar besar untuk TV / LCD (nonton bareng)">\u{1F4FA} Monitor</a>\r
    </header>\r
    <div class="authbox" id="authbox" hidden>\r
      <span class="who" id="who">Tamu (hanya melihat)</span>\r
      <button id="push-btn" type="button" hidden title="Notifikasi di perangkat ini: event dimulai/berakhir, pelari diterima/ditolak. Hanya untuk admin yang sedang login. Di iPhone, aplikasi harus dipasang ke Layar Utama dulu.">\u{1F514} Aktifkan notifikasi</button>\r
      <button id="push-test" type="button" hidden>Tes</button>\r
      <button id="logout" type="button" hidden>Keluar</button>\r
    </div>\r
    <div class="alert" id="secwarn" hidden role="alert"></div>\r
    <form id="login" hidden autocomplete="on">\r
      <input id="lg-user" placeholder="User" autocomplete="username" autocapitalize="none" required>\r
      <div class="pwrow"><input id="lg-pass" type="password" placeholder="Password" autocomplete="current-password" required>\r
        <button type="button" id="lg-eye" class="pweye" aria-label="Tampilkan password" aria-pressed="false" title="Tampilkan / sembunyikan password">\u{1F441}</button></div>\r
      <button class="primary" type="submit">Masuk</button>\r
    </form>\r
    <form id="add" hidden>\r
      <input id="name" placeholder="Nama pelari (opsional)" autocomplete="off">\r
      <input id="url" placeholder="Tempel link livetrack.garmin.com / s.coros.com" autocomplete="off" required>\r
      <button class="primary" type="submit">Tambah pelari</button>\r
    </form>\r
    <div id="eventbox">\r
      <div class="evline" id="evline"></div>\r
      <details id="ev-new" hidden><summary>\uFF0B Buat event</summary>\r
      <div class="seg" id="ev-mode"><button type="button" data-m="single" class="on">Satu event</button><button type="button" data-m="multi">Beberapa kategori</button></div>\r
      <form id="event-start">\r
        <label class="evt">Nama event<input id="ev-name" placeholder="mis. Jakarta 30 Jam" maxlength="60" autocomplete="off"></label>\r
        <div class="evt">Mulai\r
          <div class="seg" id="ev-when"><button type="button" data-w="now" class="on">Sekarang</button><button type="button" data-w="later">Jadwalkan</button></div>\r
          <input id="ev-start-at" type="datetime-local" hidden aria-label="Jam mulai (WIB)">\r
        </div>\r
        <label class="evt">Batas waktu / COT dalam jam (opsional)<input id="ev-cot" type="number" min="1" max="336" step="0.5" inputmode="decimal" placeholder="kosong = diakhiri manual"></label>\r
        <label class="evt" title="Rute GPX milik event ini. Opsional. GPX hanya bisa diunggah di sini (buat event) atau lewat Edit event.">Rute GPX (opsional)<input id="ev-gpx" type="file" accept=".gpx,.xml,application/gpx+xml,text/xml" multiple></label>\r
        <div class="evt hint" id="ev-prev"></div>\r
        <button class="primary" id="ev-go" type="submit">Mulai event</button>\r
      </form>\r
      <form id="grp-form" hidden>\r
        <label class="evt">Nama event<input id="grp-name" placeholder="mis. Siksorogo Lawu Ultra 2026" maxlength="50" autocomplete="off"></label>\r
        <div id="grp-rows" class="evt"></div>\r
        <div class="row grp-tools"><button type="button" id="grp-add">\uFF0B Tambah kategori</button><button type="button" id="grp-paste-btn">Tempel jadwal</button></div>\r
        <div id="grp-paste" class="evt" hidden>\r
          <textarea id="grp-paste-txt" rows="5" placeholder="Satu kategori per baris: nama, tanggal jam (WIB), COT jam&#10;120K, 2026-12-04 20:00, 36&#10;80K, 2026-12-04 22:00, 24"></textarea>\r
          <button type="button" id="grp-paste-go">Isi kategori dari teks</button>\r
        </div>\r
        <details class="evt" id="grp-adv"><summary>Pemilahan otomatis pelari</summary>\r
          <div class="hint">Pelari dipilah ke kategori lewat: (1) alamat email tujuan bertag, mis. <b>live+30k@\u2026</b>; (2) kata kunci kategori di nama, mis. "Budi 30K"; (3) jendela jam start bila hanya satu kategori yang cocok. Kategori berjam start sama hanya bisa dibedakan oleh (1) dan (2). Yang tidak pasti menunggu Anda dengan saran kategori.</div>\r
          <label class="evt">Jendela start otomatis (menit sebelum / sesudah jam start)\r
            <span class="grp-win"><input id="grp-wb" type="number" min="0" max="180" value="30"><input id="grp-wa" type="number" min="0" max="180" value="30"></span>\r
          </label>\r
        </details>\r
        <div class="evt err" id="grp-err" hidden></div>\r
        <button class="primary" type="submit">Buat semua kategori</button>\r
      </form></details>\r
      <details id="ev-edit-box" hidden><summary>Edit event ini</summary>\r
      <form id="event-edit">\r
        <label class="evt">Nama event<input id="ee-name" maxlength="60" autocomplete="off" required></label>\r
        <label class="evt" id="ee-start-wrap">Mulai (WIB)<input id="ee-start-at" type="datetime-local"></label>\r
        <label class="evt">Selesai otomatis, WIB (kosongkan = manual)<input id="ee-end-at" type="datetime-local"></label>\r
        <label class="evt" title="Tambah rute GPX ke event ini. Mengunggah GPX hanya bisa di sini atau saat membuat event.">Tambah rute GPX (opsional)<input id="ee-gpx" type="file" accept=".gpx,.xml,application/gpx+xml,text/xml" multiple></label>\r
        <button class="primary" id="ee-go" type="submit">Simpan perubahan</button>\r
      </form></details>\r
      <div class="row" style="margin:0">\r
        <label id="ev-sel-wrap" hidden>Event live\r
          <select id="ev-sel" title="Pilih event yang ditampilkan"></select>\r
        </label>\r
        <button id="ev-end" type="button" hidden>Akhiri event</button>\r
        <label id="ev-pick-wrap" hidden>Event lalu\r
          <select id="ev-pick"></select>\r
        </label>\r
        <button id="ev-back" type="button" hidden>Kembali ke live</button>\r
        <button id="ev-del" type="button" hidden>Hapus arsip</button>\r
      </div>\r
      <div id="arch" hidden>\r
        <div id="arch-sum" class="evline"></div>\r
        <div class="row" style="margin:4px 0">\r
          <button id="rp-play" type="button">\u25B6 Putar ulang</button>\r
          <select id="rp-speed" title="Kecepatan putar ulang">\r
            <option value="60">60\xD7</option><option value="300" selected>300\xD7</option>\r
            <option value="1800">1.800\xD7</option><option value="7200">7.200\xD7</option>\r
          </select>\r
          <span id="rp-clock"></span>\r
        </div>\r
        <input id="rp-slider" type="range" min="0" max="1000" value="1000" style="width:100%">\r
        <div class="row" style="margin:6px 0 0">\r
          <button id="ev-link" type="button">Salin link event</button>\r
        </div>\r
        <div class="row" id="ev-export" style="margin:6px 0 0" hidden>\r
          <span>Ekspor:</span>\r
          <select id="ex-runner"></select>\r
          <select id="ex-fmt"><option value="gpx">GPX</option><option value="csv">CSV</option><option value="json">JSON</option></select>\r
          <button id="ex-go" type="button">Unduh</button>\r
          <button id="ex-all" type="button">Semua pelari (JSON)</button>\r
        </div>\r
      </div>\r
    </div>\r
    <div class="row">\r
      <label id="cfast-wrap" hidden title="Pelari COROS diambil tiap 5 detik (Garmin tetap mengikuti interval umum). Penonton yang melihat pelari COROS ikut memuat data tiap 5 detik (\xB1720 permintaan/jam per penonton; kuota gratis 100.000/hari), jadi aktifkan hanya saat event."><input type="checkbox" id="coros-fast"> COROS tiap 5 dtk</label>\r
      <label id="interval-wrap" hidden>Refresh (semua pengguna)\r
        <select id="interval">\r
          <option value="10">10 dtk</option>\r
          <option value="15">15 dtk</option>\r
          <option value="30" selected>30 dtk</option>\r
          <option value="60">60 dtk</option>\r
        </select>\r
      </label>\r
      <button id="pause" type="button">Jeda</button>\r
    </div>\r
    <div id="stale-wrap" class="row" style="margin-top:6px;color:var(--bad);font-size:12.5px" hidden></div>\r
    <details id="gpx">\r
      <summary>Rute GPX</summary>\r
      <div id="gpx-admin" class="row" hidden>\r
        <label title="Jika dimatikan, rute tidak tampil di peta dan tidak dipakai mengurutkan pelari (untuk semua pengguna)"><input type="checkbox" id="gpx-use"> Pakai rute GPX</label>\r
      </div>\r
      <div id="gpx-note" class="empty" hidden></div>\r
      <div id="gpx-list"></div>\r
    </details>\r
    <details id="pend" hidden>\r
      <summary>Antrean dari email (<span id="pend-n">0</span>) <span id="mail-badge" class="stats"></span></summary>\r
      <div class="stats row" style="margin-bottom:6px;align-items:center;gap:8px">\r
        <button id="mail-btn" type="button" title="Mode otomatis: menyala saat ada event berjalan, mati saat tidak ada. Toggle ini menimpa mode otomatis sampai event berikutnya mulai atau selesai.">Matikan script</button>\r
        <span id="mail-info"></span>\r
      </div>\r
      <div class="stats" id="pend-hint" style="margin-bottom:6px"></div>\r
      <div id="auto-wrap" class="stats" hidden style="margin-bottom:6px"><label>Terima otomatis ke <select id="auto-sel" title="Terima otomatis hanya ke SATU event"></select></label></div>\r
      <div id="pend-list"></div>\r
      <details id="qlog-box" style="margin-top:8px">\r
        <summary>Log antrean (request masuk, terima, tolak)</summary>\r
        <div id="qlog-list" class="stats" style="max-height:220px;overflow:auto;font-family:monospace;font-size:11px"></div>\r
      </details>\r
    </details>\r
    <details id="cps" hidden>\r
      <summary>Checkpoint &amp; waypoint <span id="cps-n"></span></summary>\r
      <div id="cps-note" class="stats"></div>\r
      <div id="cps-list"></div>\r
      <div id="cps-admin" hidden>\r
        <label class="evt">Jenis titik<select id="cp-type"></select></label>\r
        <div class="evt hint" id="cp-typeinfo"></div>\r
        <label class="evt">Nama titik<input id="cp-name" maxlength="40" placeholder="mis. Pos 1 / Mata air"></label>\r
        <div id="cp-routebox" hidden>\r
          <div class="evt">Posisi di jalur GPX <b id="cp-rtname"></b></div>\r
          <div class="row"><input id="cp-km" inputmode="decimal" placeholder="Kilometer, mis. 12.5"><button id="cp-km-go" type="button">Taruh di km</button><button id="cp-pickr" type="button">Klik di jalur</button></div>\r
        </div>\r
        <div class="evt hint" id="cp-norte">Unggah GPX di event ini dulu untuk menaruh titik berdasarkan kilometer atau klik di jalur. Atau isi Lat/Lon manual.</div>\r
        <div class="row"><input id="cp-lat" inputmode="decimal" placeholder="Lat"><input id="cp-lon" inputmode="decimal" placeholder="Lon"><button id="cp-pick" type="button">Klik di peta</button></div>\r
        <label class="evt chk"><input id="cp-timing" type="checkbox" checked> Catat waktu lewat (masuk tabel Splits &amp; hasil)</label>\r
        <label class="evt" id="cp-cutwrap">Batas waktu lewat, WIB 24 jam (opsional)<input id="cp-cut" type="datetime-local"></label>\r
        <div class="row"><button id="cp-add" type="button" class="primary">Tambah titik</button></div>\r
        <div class="row"><button id="cp-import" type="button" hidden>Impor waypoint dari GPX</button></div>\r
      </div>\r
    </details>\r
    <details id="io" hidden>\r
      <summary>Impor / ekspor JSON (admin)</summary>\r
      <textarea id="json" rows="7" spellcheck="false" placeholder='{"runners":[{"name":"Budi","url":"https://livetrack.garmin.com/session/.../token/..."},{"name":"Sari","url":"https://s.coros.com/..."}]}'></textarea>\r
      <div class="row">\r
        <button id="imp-text" type="button" class="primary">Impor dari teks</button>\r
        <button id="imp-file" type="button">Impor dari file</button>\r
        <button id="exp-file" type="button">Ekspor (unduh)</button>\r
        <button id="exp-copy" type="button">Salin JSON</button>\r
        <button id="exp-csv" type="button" title="Hasil semua pelari yang tampil: jarak, durasi, pace, waktu checkpoint (WIB 24 jam)">Ekspor hasil (CSV)</button>\r
      </div>\r
      <input id="file" type="file" accept=".json,application/json" hidden>\r
      <div id="iomsg" class="row"></div>\r
    </details>\r
    <section id="lb" hidden aria-label="Papan peringkat"></section>\r
    <div id="list"></div>\r
  </div>\r
  <button id="toggle" type="button" title="Buka / tutup menu" aria-expanded="false">\u2630 Menu</button>\r
  <button id="help-btn" type="button" title="Tentang aplikasi ini" aria-label="Tentang aplikasi ini">?</button>\r
</div>\r
\r
<div id="toast" role="status"></div>\r
<dialog id="help" class="pop" aria-labelledby="help-title">\r
  <div class="howto-head">\r
    <h2 id="help-title">Tentang aplikasi ini</h2>\r
    <button type="button" class="ico" id="help-close" aria-label="Tutup">\u2715</button>\r
  </div>\r
  <ul class="hlist">\r
    <li><b>Apa ini?</b>Peta untuk memantau banyak pelari sekaligus, langsung dari link Garmin LiveTrack dan COROS yang mereka kirim. Dibuat untuk TEAM REMUC.</li>\r
    <li><b>Dari mana datanya?</b>Server mengambil posisi pelari secara berkala selama event berjalan (sesuai pengaturan admin), lalu semua penonton melihat data yang sama. Link pribadi pelari tidak pernah ditampilkan ke penonton. GPS menggunakan smartwatch-based jadi battery HP tidak terbebani terlalu berat</li>\r
    <li><b>Membaca layar</b>Papan peringkat diurutkan menurut jarak tempuh. Ketuk pelari untuk detail dan grafik pace per km (batang lebih tinggi = lebih cepat). \u{1F4CD} membuka lokasi di Google Maps, \u{1F463} menampilkan atau menyembunyikan jejak.</li>\r
    <li><b>Tanda \u26A0 diam</b>Pelari tidak mengirim titik baru lebih dari 5 menit (sinyal atau HP). Jeda kecil dari COROS itu normal.</li>\r
    <li><b>Auto follow</b>Tombol di kiri bawah peta: peta bergantian mengikuti tiap pelari setiap 10 detik. Berhenti sendiri saat semua pelari finish, dan menunggu saat putar ulang dijeda.</li>\r
    <li><b>Event lalu &amp; putar ulang</b>Event yang selesai disimpan sebagai arsip. Pilih di &ldquo;Event lalu&rdquo;, lalu geser penggeser atau tekan \u25B6 untuk memutar ulang lomba.</li>\r
    <li><b>Cara kirim LiveTrack</b>Pelari mengirim link live track lewat email. Lihat langkahnya:\r
      <div class="howto-row" id="howto-row" style="margin:8px 0 0">\r
        <button type="button" class="howto-btn" data-howto="garmin">Garmin</button>\r
        <button type="button" class="howto-btn" data-howto="coros">COROS</button>\r
      </div></li>\r
  </ul>\r
</dialog>\r
\r
<dialog id="howto" aria-labelledby="howto-title">\r
  <div class="howto-head">\r
    <h2 id="howto-title">Cara kirim LiveTrack</h2>\r
    <button type="button" class="ico" id="howto-close" aria-label="Tutup">\u2715</button>\r
  </div>\r
  <div class="howto-mail">\r
    <span>Kirim ke email</span>\r
    <code id="howto-email">teamremuc@gmail.com</code>\r
    <button type="button" id="howto-copy">Salin</button>\r
  </div>\r
  <div class="howto-tabs" role="tablist">\r
    <button type="button" role="tab" data-howto="garmin" id="tab-garmin">Garmin Connect</button>\r
    <button type="button" role="tab" data-howto="coros" id="tab-coros">COROS</button>\r
  </div>\r
\r
  <section id="howto-garmin" role="tabpanel">\r
    <h3>Membuat dan mengirim LiveTrack di Garmin Connect</h3>\r
    <p class="howto-note">Butuh koneksi Bluetooth aktif antara jam Garmin dan HP (dengan paket data aktif) selama aktivitas berlangsung.</p>\r
    <ol>\r
      <li>Buka aplikasi <b>Garmin Connect</b> di HP.</li>\r
      <li>Ketuk menu <b>More</b> (tiga titik di kanan bawah pada iOS, atau garis tiga di kiri atas pada Android).</li>\r
      <li>Pilih <b>Safety &amp; Tracking</b> &gt; <b>LiveTrack</b>.</li>\r
      <li>Masukkan penerima email: ketuk ikon <b>Recipients</b> / <b>Email</b> (atau ikon pensil/tambah), tambahkan <b>teamremuc@gmail.com</b>, lalu simpan.</li>\r
      <li>Atur pemicu pengiriman (<b>Auto Start</b>):\r
        <ul>\r
          <li>Aktifkan <b>Auto Start</b> agar tautan LiveTrack otomatis terkirim ke teamremuc@gmail.com setiap kali tombol Start aktivitas ditekan di jam.</li>\r
          <li>Jika Auto Start dimatikan, ketuk <b>Start LiveTrack</b> secara manual di aplikasi sebelum mulai berlari.</li>\r
        </ul>\r
      </li>\r
      <li>Pastikan <b>Extend LiveTrack</b> aktif (opsional) jika tautan ingin tetap bisa dilihat hingga 24 jam setelah aktivitas selesai.</li>\r
      <li>Mulai aktivitas (Run / Trail Run) di jam Garmin. Tautan pelacakan langsung akan otomatis masuk ke kotak masuk teamremuc@gmail.com.</li>\r
    </ol>\r
  </section>\r
\r
  <section id="howto-coros" role="tabpanel" hidden>\r
    <h3>Membuat dan mengirim LiveTrack (Safety Alert) di COROS</h3>\r
    <p class="howto-note">Di COROS, pelacakan langsung memakai menu <b>Safety Alerts</b> yang mengirim tautan live tracking ke kontak darurat lewat email.</p>\r
    <ol>\r
      <li>Buka aplikasi <b>COROS</b> di HP.</li>\r
      <li>Masuk ke tab <b>Profile</b> (ikon perisai/profil di kanan bawah).</li>\r
      <li>Pilih <b>Settings</b> (ikon roda gigi di pojok kanan atas) &gt; <b>Safety Alerts</b>.</li>\r
      <li>Tambahkan kontak penerima: ketuk <b>Add Contact</b> / <b>Emergency Contact</b>, isi nama (misalnya <i>Team Remuc</i>) dan alamat email <b>teamremuc@gmail.com</b>, lalu simpan.</li>\r
      <li>Selama berlari, bawa HP dengan aplikasi COROS berjalan di latar belakang (<i>background</i>), izin lokasi <b>Always Allow</b>, dan Bluetooth aktif.</li>\r
      <li>Saat memulai aktivitas (Run / Trail Run) di jam COROS, sistem otomatis mengirim email berisi tautan Live Tracking ke teamremuc@gmail.com.</li>\r
    </ol>\r
  </section>\r
\r
  <section class="howto-hari-h">\r
    <h3>Catatan penting saat hari H</h3>\r
    <ul>\r
      <li><b>Bawa HP dan koneksi internet stabil.</b> Garmin dan COROS memakai HP sebagai jembatan pengirim data GPS ke server (kecuali seri Garmin tertentu yang punya koneksi LTE bawaan).</li>\r
      <li><b>Matikan penghemat baterai untuk aplikasinya.</b> Pastikan Garmin Connect atau COROS tidak dibatasi aktivitas latar belakangnya di pengaturan HP, supaya pembaruan lokasi real-time tidak berhenti di tengah jalan.</li>\r
    </ul>\r
  </section>\r
</dialog>\r
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js"><\/script>\r
<script>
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
    var m = text.match(/<script[^>]*type="application\\/json"[^>]*>([\\s\\S]*?)<\\/script>/i) ||
      text.match(/__INITIAL_STATE__\\s*=\\s*(\\{[\\s\\S]*?\\});?\\s*<\\/script>/i);
    if (m) { try { return JSON.parse(m[1]); } catch (e) { /* abaikan */ } }
    return null;
  }

  // COROS: isi file lokasi (.gz) BELUM pernah dilihat, jadi dicoba beberapa format berurutan:
  // (1) JSON utuh, (2) satu JSON per baris (NDJSON), (3) objek JSON berurutan tanpa pemisah, (4) CSV/TSV dengan header.
  function splitObjects(text) {
    var out = [], depth = 0, start = -1, inStr = false, esc = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inStr) { if (esc) esc = false; else if (c === '\\\\') esc = true; else if (c === '"') inStr = false; continue; }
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
    var recs = text.split(/[;\\r\\n]+/);
    for (var i = 0; i < recs.length; i++) {
      var r = recs[i].trim();
      if (!r) continue;
      var m = r.match(/^(-?\\d+),(-?\\d+),(\\d+)(?:,|$)/);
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
    text = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!text) return [];
    if (/^-?\\d+,-?\\d+,\\d+/.test(text)) { var cp = corosRecords(text); if (cp.length) return cp; }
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
    var lines = text.split(/\\r?\\n/).filter(function (l) { return l.trim(); });
    if (lines.length > 1) {
      var sep = lines[0].indexOf('\\t') >= 0 ? '\\t' : lines[0].indexOf(';') >= 0 ? ';' : ',';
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
  var api = { extractFromText: extractFromText, normPoint: normPoint, extractPoints: extractPoints, jsonFromHtml: jsonFromHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.LTParse = api;
})(typeof window !== 'undefined' ? window : this);

<\/script>\r
<script>\r
(function () {\r
  var AUTHKEY = 'ltm.auth.v1', TRAILKEY = 'ltm.trail.v1';\r
  var MAX_POINTS = 3000, ROUTE_OFF = 1500;\r
\r
  var map = L.map('map', { preferCanvas: true, zoomControl: false }).setView([-2.5, 118], 5);\r
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {\r
    maxZoom: 19,\r
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'\r
  }).addTo(map);\r
\r
  var runners = [], routes = [], primaryId = null, isAdmin = false;\r
  var gpxOn = true, routeMeta = []; // gpxOn: diatur admin; bila mati, rute tidak digambar & tidak dipakai mengurutkan pelari\r
  var timer = null, paused = false, autoFit = true, serverInterval = 30, corosFast = false, curEff = 0;\r
  var cfgVer = 0, cfgLoading = false;                       // versi config dari server: config dimuat ulang hanya bila versinya naik\r
  var lastAct = Date.now(), idle = false, IDLE_MS = 10 * 60000;   // tanpa interaksi 10 mnt: polling berhenti (hemat kuota)\r
  var noIdle = /[?&](tv|monitor)=1\\b/.test(location.search) || /^\\/(tv|monitor)\\/?$/.test(location.pathname);          // ?tv=1 : layar pantau tanpa sentuhan, jangan berhenti\r
  function hasRunning() { return activeList.some(function (e) { return e.status === 'running'; }); }\r
  function effInterval() {\r
    if (!hasRunning()) return Math.max(serverInterval, 60);  // tidak ada event berjalan: cukup tiap 60 dtk\r
    return (corosFast && runners.some(function (r) { return r.src === 'coros'; })) ? 5 : serverInterval;\r
  }\r
  var eventInfo = null, eventList = [], viewing = null;\r
  var cpList = [], cpLayer = L.layerGroup().addTo(map), cpPick = false;\r
  var soloId = (new URLSearchParams(location.search).get('runner') || '').slice(0, 20), soloSet = false; // ?runner=<id>: halaman satu pelari\r
  var tvMode = noIdle;                                                     // ?tv=1: layar besar\r
  var bulk = { on: false, sel: {}, to: '' };\r
  try { if (soloId) document.body.classList.add('solo'); if (tvMode) document.body.classList.add('tv'); } catch (e) { /* abaikan */ }\r
  var activeList = [], evRoutesMap = {}, autoEventId = '', selEventId = ''; // banyak event aktif: eventInfo = event yang sedang ditampilkan\r
  var SELKEY = 'ltm.sel.v1';\r
  try { selEventId = localStorage.getItem(SELKEY) || ''; } catch (e) { /* abaikan */ }\r
  function saveSel() { try { localStorage.setItem(SELKEY, selEventId); } catch (e) { /* abaikan */ } }\r
  function pickSel() {\r
    var f = activeList.filter(function (e) { return e.id === selEventId; })[0];\r
    if (!f) { f = activeList.filter(function (e) { return e.status === 'running'; })[0] || activeList[0] || null; selEventId = f ? f.id : ''; }\r
    eventInfo = f || null;\r
  }\r
  // Sama dengan autoTarget di server: pilihan admin (bila berjalan), selain itu event berjalan tertua; 'off' = mati.\r
  function autoTargetEv() {\r
    if (autoEventId === 'off') return null;\r
    var run = activeList.filter(function (e) { return e.status === 'running'; });\r
    var sel = run.filter(function (e) { return e.id === autoEventId; })[0];\r
    if (sel) return sel;\r
    run.sort(function (a, b) { return (a.startedAt || 0) - (b.startedAt || 0); });\r
    return run[0] || null;\r
  }\r
  var ON_ADMIN_PATH = /^\\/(admin|login)\\/?$/.test(location.pathname), adminLoaded = false;\r
  var auth = { token: '', exp: 0 };\r
  var trailPref = {};\r
  try { var a0 = JSON.parse(localStorage.getItem(AUTHKEY) || 'null'); if (a0 && a0.token && a0.exp > Date.now()) auth = a0; } catch (e) { /* abaikan */ }\r
  try { trailPref = JSON.parse(localStorage.getItem(TRAILKEY) || '{}') || {}; } catch (e) { trailPref = {}; }\r
  function saveAuth() { try { if (auth.token) localStorage.setItem(AUTHKEY, JSON.stringify(auth)); else localStorage.removeItem(AUTHKEY); } catch (e) { /* abaikan */ } }\r
  function saveTrail() { try { localStorage.setItem(TRAILKEY, JSON.stringify(trailPref)); } catch (e) { /* abaikan */ } }\r
\r
  function $(id) { return document.getElementById(id); }\r
  function el(tag, cls, text) {\r
    var e = document.createElement(tag);\r
    if (cls) e.className = cls;\r
    if (text !== undefined) e.textContent = text;\r
    return e;\r
  }\r
  var toastT = null;\r
  function toast(msg) {\r
    var t = $('toast');\r
    t.textContent = msg; t.style.display = 'block';\r
    clearTimeout(toastT); toastT = setTimeout(function () { t.style.display = 'none'; }, 5000);\r
  }\r
\r
  // ---- Warna acak (menghindari warna yang mirip dengan pelari/rute lain) ----\r
  function hslToHex(h, s, l) {\r
    s /= 100; l /= 100;\r
    var a = s * Math.min(l, 1 - l);\r
    function f(n) { var k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1))); }\r
    return '#' + [f(0), f(8), f(4)].map(function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('');\r
  }\r
  function hexHue(hex) {\r
    var m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '');\r
    if (!m) return null;\r
    var r = parseInt(m[1], 16) / 255, g = parseInt(m[2], 16) / 255, b = parseInt(m[3], 16) / 255;\r
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;\r
    if (!d) return null;\r
    var h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;\r
    h *= 60; if (h < 0) h += 360;\r
    return h;\r
  }\r
  function randomColor() {\r
    var used = [];\r
    runners.concat(routes).forEach(function (x) { var h = hexHue(x.color); if (h !== null) used.push(h); });\r
    var best = Math.random() * 360, bestScore = -1;\r
    for (var i = 0; i < 24; i++) {\r
      var h = Math.random() * 360, score = 360;\r
      used.forEach(function (u) { var d = Math.abs(h - u); d = Math.min(d, 360 - d); if (d < score) score = d; });\r
      if (score > bestScore) { bestScore = score; best = h; }\r
    }\r
    return hslToHex(best, 65 + Math.random() * 20, 40 + Math.random() * 8);\r
  }\r
\r
  function hav(a, b) {\r
    var R = 6371000, toR = Math.PI / 180;\r
    var dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;\r
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) +\r
      Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) * Math.sin(dLon / 2);\r
    return 2 * R * Math.asin(Math.sqrt(s));\r
  }\r
  // Titik terakhir dengan detail (dari /api/live); cadangan: titik terakhir pada garis.\r
  function lastOf(r) { return r.last || r.points[r.points.length - 1]; }\r
  function fmtSec(s) { // detik per km -> m:ss\r
    if (!s || s < 60 || s > 3600) return '-';\r
    var m = Math.floor(s / 60), r = Math.round(s % 60);\r
    if (r === 60) { m++; r = 0; }\r
    return m + ':' + (r < 10 ? '0' : '') + r;\r
  }\r
  function paceNow(r, last) { // kecepatan dari sumber bila ada; kalau tidak (COROS) pakai hitungan server dari titik terakhir\r
    if (last && last.speed >= 0.3) return fmtPace(last.speed);\r
    return r.pace && r.pace.cur ? fmtSec(r.pace.cur) + ' /km' : '-';\r
  }\r
  function fmtPace(speed) {\r
    if (!speed || speed < 0.3) return '-';\r
    var s = 1000 / speed, m = Math.floor(s / 60), r = Math.round(s % 60);\r
    if (r === 60) { m++; r = 0; }\r
    return m + ':' + (r < 10 ? '0' : '') + r + ' /km';\r
  }\r
  function ago(t) {\r
    if (!t) return '';\r
    var s = Math.max(0, Math.round((Date.now() - t) / 1000));\r
    if (s < 60) return s + ' dtk lalu';\r
    if (s < 3600) return Math.round(s / 60) + ' mnt lalu';\r
    return Math.round(s / 3600) + ' jam lalu';\r
  }\r
  // Perkiraan finish: sisa jarak rute x rata-rata pace 5 km terakhir (cadangan: rata-rata keseluruhan). Hanya pelari live di dalam rute.\r
  function etaOf(r) {\r
    if (r.status !== 'live' || !r.prog || r.prog.off > ROUTE_OFF) return null;\r
    var rem = r.prog.total - r.prog.along;\r
    if (!(rem > 50)) return null;\r
    var laps = ((r.pace && r.pace.laps) || []).slice(-5).filter(function (v) { return v >= 120 && v <= 2400; });\r
    var sec = laps.length ? laps.reduce(function (a, b) { return a + b; }, 0) / laps.length : (r.pace && r.pace.avg) || 0;\r
    if (!sec) return null;\r
    return { t: Date.now() + (rem / 1000) * sec * 1000, remKm: rem / 1000, sec: sec };\r
  }\r
  // Pelari diam: dekat checkpoint (<= 200 m) dan < 30 mnt = istirahat; > 15 mnt di tempat lain = perlu dicek; selain itu hanya diam.\r
  function staleKind(r) {\r
    var age = lastAge(r), last = lastOf(r), gap = fmtGap(age), near = null;\r
    if (last) cpList.forEach(function (c) { if (!near && hav(last, c) <= 200) near = c; });\r
    if (near && age < 30 * 60000) return { text: '\u23F8 istirahat di ' + near.name + ' ' + gap, sev: 0, title: 'Berhenti dekat checkpoint "' + near.name + '".' };\r
    if (age > 15 * 60000) return { text: '\u{1F6A8} perlu dicek ' + gap, sev: 1, title: 'Tidak ada titik baru lebih dari 15 menit dan bukan di checkpoint. Bisa sinyal/baterai habis atau butuh bantuan.' };\r
    return { text: '\u26A0 diam ' + gap, sev: 0, title: 'Tidak ada titik baru lebih dari 5 menit.' };\r
  }\r
  // Jenis titik (checkpoint & waypoint). Padanan simbol Garmin / COROS dipakai sebagai panduan dan saat impor waypoint dari GPX.\r
  var CP_TYPES = [\r
    { id: 'cp', icon: '\u{1F6A9}', label: 'Checkpoint waktu', garmin: 'Flag / titik timing', coros: 'Named Pin', timing: true },\r
    { id: 'water', icon: '\u{1F4A7}', label: 'Sumber air', garmin: 'Drinking Water / Water', coros: 'Water Station' },\r
    { id: 'food', icon: '\u{1F34C}', label: 'Makan & logistik', garmin: 'Food, Aid Station, Restaurant, Convenience Store', coros: 'Supply / Feed' },\r
    { id: 'toilet', icon: '\u{1F6BB}', label: 'Toilet & fasilitas', garmin: 'Restroom, Shower', coros: 'Toilet' },\r
    { id: 'rest', icon: '\u26FA', label: 'Tempat istirahat / kemah', garmin: 'Campground, Lodging / Hotel, Picnic Area', coros: 'Campsite, Hut / Cabin' },\r
    { id: 'trail', icon: '\u26F0\uFE0F', label: 'Titik jalur & puncak', garmin: 'Trailhead, Summit, Scenic Area, Danger', coros: 'Named Pin (kustom)' },\r
    { id: 'general', icon: '\u{1F4CD}', label: 'Penanda umum / bebas', garmin: 'Flag, Pin, Triangle, Circle (aneka warna)', coros: 'Named Pin / Voice Pin (catatan suara)' }\r
  ];\r
  function cpTypeOf(c) { var id = c && c.type || 'cp'; return CP_TYPES.filter(function (t) { return t.id === id; })[0] || CP_TYPES[0]; }\r
  function isTiming(c) { return !c || c.timing !== false; } // titik lama (tanpa field) = checkpoint waktu\r
  function guessType(sym, name) { // dari simbol/nama waypoint GPX\r
    var t = (String(sym || '') + ' ' + String(name || '')).toLowerCase();\r
    if (/water|air minum|mata air|sumber air|spring|fountain/.test(t)) return 'water';\r
    if (/restroom|toilet|shower|\\bwc\\b|kamar mandi/.test(t)) return 'toilet';\r
    if (/food|aid|restaurant|convenience|store|warung|makan|supply|feed|snack|minimarket/.test(t)) return 'food';\r
    if (/camp|lodging|hotel|picnic|\\bhut\\b|cabin|shelter|basecamp|tenda|penginapan/.test(t)) return 'rest';\r
    if (/trailhead|summit|puncak|scenic|danger|bahaya|peak|viewpoint|pos pendakian/.test(t)) return 'trail';\r
    return 'general';\r
  }\r
  function wpIcon(c) {\r
    var ty = cpTypeOf(c), d = el('span', 'wpi-in' + (isTiming(c) ? ' tm' : ''), ty.icon);\r
    return L.divIcon({ className: 'wpi', html: d, iconSize: [30, 30], iconAnchor: [15, 15] });\r
  }\r
  function setCps(list) {\r
    cpList = list || [];\r
    cpLayer.clearLayers();\r
    cpList.forEach(function (c) {\r
      var ty = cpTypeOf(c), m = L.marker([c.lat, c.lon], { icon: wpIcon(c), zIndexOffset: 200 });\r
      var km = cpKm(c);\r
      m.bindTooltip(ty.icon + ' ' + c.name + (km !== null && km !== undefined ? ' \xB7 km ' + (km / 1000).toFixed(1) : '') + (isTiming(c) ? '' : ' \xB7 ' + ty.label) + (c.cutoff ? ' \xB7 batas ' + fmtClock(c.cutoff) + ' WIB' : ''));\r
      cpLayer.addLayer(m);\r
    });\r
    renderCps();\r
  }\r
  function cpLate(r, c) { var tm = r.cp && r.cp[c.id]; return !!(c.cutoff && ((tm && tm > c.cutoff) || (!tm && Date.now() > c.cutoff && r.status !== 'waiting'))); }\r
  var STALE_MS = 5 * 60000; // tidak ada titik baru > 5 menit = ditandai\r
  function lastAge(r) {\r
    var last = lastOf(r);\r
    return last && last.t ? Date.now() - last.t : 0;\r
  }\r
  function isStale(r) { return r.status === 'live' && lastAge(r) > STALE_MS; }\r
  function fmtGap(ms) {\r
    var m = Math.floor(ms / 60000);\r
    if (m < 60) return m + ' mnt';\r
    return Math.floor(m / 60) + ' j ' + (m % 60) + ' mnt';\r
  }\r
  // Semua waktu tampil 24 jam dalam WIB (UTC+7), apa pun zona waktu perangkat.\r
  var WIB_MS = 7 * 3600000, BLN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];\r
  function z2(n) { return (n < 10 ? '0' : '') + n; }\r
  function wib(t) { return new Date(t + WIB_MS); }\r
  function fmtClock(t, sec) { var d = wib(t); return z2(d.getUTCHours()) + ':' + z2(d.getUTCMinutes()) + (sec ? ':' + z2(d.getUTCSeconds()) : ''); }\r
  function fmtTime(t) { if (!t) return '-'; var d = wib(t); return z2(d.getUTCDate()) + '/' + z2(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear() + ' ' + fmtClock(t, true) + ' WIB'; }\r
  function wibInputMs(v) { return Date.parse(v + (v.length === 16 ? ':00' : '') + '+07:00'); } // isi datetime-local = WIB\r
  function json(o) {\r
    var s;\r
    try { s = JSON.stringify(o, null, 2); } catch (e) { s = String(o); }\r
    if (s === undefined) s = '(tidak ada)';\r
    return s.length > 4000 ? s.slice(0, 4000) + '\\n... (dipotong)' : s;\r
  }\r
\r
  // ---- API ke Worker ----\r
  function logout(silent) {\r
    auth = { token: '', exp: 0 }; saveAuth(); isAdmin = false;\r
    updateAuthUI(); render(); renderRoutes();\r
    if (!silent) toast('Anda keluar dari mode admin');\r
  }\r
  async function api(path, body) {\r
    var opt = { headers: {} };\r
    if (auth.token) opt.headers.Authorization = 'Bearer ' + auth.token;\r
    if (body !== undefined) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }\r
    var res = await fetch(path, opt);\r
    var data = null;\r
    try { data = await res.json(); } catch (e) { /* abaikan */ }\r
    if (!res.ok) {\r
      if (res.status === 401 && auth.token && path !== '/api/login') { logout(true); throw new Error('Sesi admin berakhir, silakan login lagi'); }\r
      throw new Error((data && data.error) || ('HTTP ' + res.status));\r
    }\r
    return data;\r
  }\r
\r
  // ---- Penanda dan garis jejak pelari (hanya garis, tanpa titik) ----\r
  function makeIcon(r) {\r
    var d = el('div', 'pin', (r.name || '?').trim().charAt(0).toUpperCase());\r
    d.style.background = r.color;\r
    return L.divIcon({ className: '', html: d, iconSize: [26, 26], iconAnchor: [13, 13] });\r
  }\r
  function ensureLine(r) {\r
    if (!r.line) r.line = L.polyline([], { color: r.color, weight: 4, opacity: 0.85 }).addTo(map);\r
  }\r
  function ensureMarker(r, last) {\r
    if (r.marker) return;\r
    r.marker = L.marker([last.lat, last.lon], { icon: makeIcon(r), zIndexOffset: 500 }).addTo(map);\r
    r.marker.bindTooltip(r.name || 'Pelari', { permanent: true, direction: 'top', offset: [0, -14], className: 'rlabel' });\r
    r.marker.bindPopup(function () { return popupNode(r); }, { className: 'rpop', minWidth: 250, maxWidth: 300, autoPanPadding: [16, 16], closeButton: true });\r
    r.marker.on('preclick', function () { var pp = r.marker.getPopup(); if (pp) pp.options.autoPan = !(follow && follow.on); }); // saat auto follow, popup tidak menggeser peta (pelari tetap di tengah)\r
  }\r
  function setTrailVisible(r) {\r
    var l = r.line;\r
    if (!l) return;\r
    if (r.trail) { if (!map.hasLayer(l)) l.addTo(map); }\r
    else if (map.hasLayer(l)) map.removeLayer(l);\r
  }\r
\r
  // Garis jejak: daftar {t,lat,lon} yang sudah diringkas server; titik terbaru dari /api/live ditambahkan di ujungnya.\r
  function pushPoint(r, p) {\r
    var lp = r.points[r.points.length - 1];\r
    if (lp && lp.t >= p.t) return;\r
    r.points.push({ t: p.t, lat: p.lat, lon: p.lon });\r
    if (r.points.length > MAX_POINTS) r.points = r.points.filter(function (_, i) { return i % 2 === 0 || i > r.points.length - 500; });\r
  }\r
  // Putar ulang (arsip): posisi tiap pelari pada waktu T, diinterpolasi dari garis yang tersimpan.\r
  var replayT = null, replayTimer = null, tMin = 0, tMax = 0;\r
  function posAt(r, T) {\r
    var p = r.points, n = p.length;\r
    if (!n || T < p[0].t) return null;\r
    if (T >= p[n - 1].t) return { lat: p[n - 1].lat, lon: p[n - 1].lon, idx: n - 1 };\r
    var lo = 0, hi = n - 1;\r
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (p[mid].t <= T) lo = mid; else hi = mid; }\r
    var f = (T - p[lo].t) / ((p[hi].t - p[lo].t) || 1);\r
    return { lat: p[lo].lat + (p[hi].lat - p[lo].lat) * f, lon: p[lo].lon + (p[hi].lon - p[lo].lon) * f, idx: lo };\r
  }\r
  function drawAt(r, T) {\r
    var pos = posAt(r, T);\r
    r.drawKey = null;\r
    if (!pos) {\r
      r.line.setLatLngs([]);\r
      if (r.marker && map.hasLayer(r.marker)) map.removeLayer(r.marker);\r
      refreshPopup(r);\r
      return;\r
    }\r
    var ll = [];\r
    for (var i = 0; i <= pos.idx; i++) ll.push([r.points[i].lat, r.points[i].lon]);\r
    ll.push([pos.lat, pos.lon]);\r
    r.line.setLatLngs(ll);\r
    ensureMarker(r, pos);\r
    if (!map.hasLayer(r.marker)) r.marker.addTo(map);\r
    r.marker.setLatLng([pos.lat, pos.lon]);\r
    setTrailVisible(r);\r
    refreshPopup(r);\r
  }\r
  function fmtElapsed(ms) {\r
    var m = Math.max(0, Math.floor(ms / 60000));\r
    return 'T+' + Math.floor(m / 60) + ':' + (m % 60 < 10 ? '0' : '') + (m % 60);\r
  }\r
  function setReplay(frac) {\r
    replayT = tMin + frac * (tMax - tMin);\r
    $('rp-slider').value = String(Math.round(frac * 1000));\r
    $('rp-clock').textContent = fmtElapsed(replayT - tMin) + ' \xB7 ' + fmtClock(replayT, true) + ' WIB';\r
    runners.forEach(draw);\r
    renderLeaderboard(); refreshCharts();\r
  }\r
  function stopReplay() {\r
    clearInterval(replayTimer); replayTimer = null;\r
    $('rp-play').textContent = '\u25B6 Putar ulang';\r
  }\r
  function playReplay() {\r
    if (replayTimer) { stopReplay(); return; }\r
    if (!(tMax > tMin)) return;\r
    var cur = replayT === null || replayT >= tMax ? tMin : replayT;\r
    var speed = +$('rp-speed').value;\r
    $('rp-play').textContent = '\u23F8 Jeda';\r
    var last = Date.now();\r
    replayTimer = setInterval(function () {\r
      var now = Date.now(); cur += (now - last) * speed; last = now;\r
      if (cur >= tMax) { cur = tMax; setReplay(1); stopReplay(); return; }\r
      setReplay((cur - tMin) / (tMax - tMin));\r
    }, 150);\r
  }\r
  function dimMarker(r) {\r
    var pin = r.marker && r.marker.getElement() && r.marker.getElement().querySelector('.pin');\r
    if (pin) pin.classList.toggle('old', isStale(r));\r
  }\r
  function draw(r) {\r
    ensureLine(r);\r
    if (viewing && replayT !== null) { drawAt(r, replayT); return; }\r
    var last = lastOf(r);\r
    var key = r.points.length + ':' + (last && last.t);\r
    if (r.drawKey !== key) {\r
      r.line.setLatLngs(r.points.map(function (p) { return [p.lat, p.lon]; }));\r
      r.drawKey = key;\r
    }\r
    if (last) {\r
      ensureMarker(r, last);\r
      r.marker.setLatLng([last.lat, last.lon]);\r
    }\r
    dimMarker(r);\r
    setTrailVisible(r);\r
    refreshPopup(r);\r
  }\r
  function eraseRunner(r) {\r
    [r.line, r.marker].forEach(function (l) { if (l && map.hasLayer(l)) map.removeLayer(l); });\r
  }\r
\r
  function fitAll() {\r
    var b = [];\r
    runners.forEach(function (r) { r.points.forEach(function (p) { b.push([p.lat, p.lon]); }); });\r
    routes.forEach(function (rt) { (rt.segs || []).forEach(function (s) { s.forEach(function (p) { b.push(p); }); }); }); // rute ikut dalam "Lihat semua"\r
    if (b.length) map.fitBounds(b, { padding: [40, 40], maxZoom: 17 });\r
  }\r
\r
  // ---- Rute GPX: gambar, indeks jarak, dan urutan pelari ----\r
  function hasLoadedRoute(rt) { return rt && rt.segs; }\r
  function primaryRoute() {\r
    var rt = routes.filter(function (x) { return x.id === primaryId && hasLoadedRoute(x); })[0];\r
    return rt || routes.filter(hasLoadedRoute)[0] || null;\r
  }\r
  function drawRoute(rt) {\r
    if (rt.layer) map.removeLayer(rt.layer);\r
    var g = L.layerGroup();\r
    rt.segs.forEach(function (seg) {\r
      var pl = L.polyline(seg, { color: rt.color, weight: 5, opacity: 0.65, dashArray: '10 8', interactive: false });\r
      g.addLayer(pl);\r
    });\r
    var first = rt.segs[0][0], lastSeg = rt.segs[rt.segs.length - 1], end = lastSeg[lastSeg.length - 1];\r
    g.addLayer(L.circleMarker(first, { radius: 7, color: '#fff', weight: 2, fillColor: '#16a34a', fillOpacity: 1 }).bindTooltip('Start \xB7 ' + rt.name));\r
    g.addLayer(L.circleMarker(end, { radius: 7, color: '#fff', weight: 2, fillColor: '#111827', fillOpacity: 1 }).bindTooltip('Finish \xB7 ' + rt.name));\r
    (rt.wpts || []).forEach(function (w) {\r
      var m = L.circleMarker([w.lat, w.lon], { radius: 4, color: '#fff', weight: 1, fillColor: '#6b7280', fillOpacity: 1 });\r
      if (w.name) m.bindTooltip(w.name);\r
      g.addLayer(m);\r
    });\r
    g.addTo(map);\r
    g.eachLayer(function (l) { if (l.bringToBack && l instanceof L.Polyline && !(l instanceof L.CircleMarker)) l.bringToBack(); });\r
    rt.layer = g; rt.flat = null;\r
  }\r
  function routeIndex(rt) {\r
    if (rt.flat) return rt.flat;\r
    var pts = [], cum = [], d = 0;\r
    rt.segs.forEach(function (seg) {\r
      seg.forEach(function (p) {\r
        if (pts.length) d += hav({ lat: pts[pts.length - 1][0], lon: pts[pts.length - 1][1] }, { lat: p[0], lon: p[1] });\r
        pts.push(p); cum.push(d);\r
      });\r
    });\r
    rt.flat = { pts: pts, cum: cum, total: d };\r
    return rt.flat;\r
  }\r
  // Posisi pelari diproyeksikan ke titik terdekat pada rute -> jarak tempuh di sepanjang rute.\r
  function progressOn(rt, lat, lon) {\r
    var f = routeIndex(rt), best = Infinity, bestD = 0, k = Math.cos(lat * Math.PI / 180), M = 111320;\r
    for (var i = 0; i < f.pts.length - 1; i++) {\r
      var ax = (f.pts[i][1] - lon) * k * M, ay = (f.pts[i][0] - lat) * M;\r
      var bx = (f.pts[i + 1][1] - lon) * k * M, by = (f.pts[i + 1][0] - lat) * M;\r
      var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;\r
      var t = L2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)) : 0;\r
      var px = ax + t * dx, py = ay + t * dy, d2 = px * px + py * py;\r
      if (d2 < best) { best = d2; bestD = f.cum[i] + t * (f.cum[i + 1] - f.cum[i]); }\r
    }\r
    var scale = rt.km > 0 && f.total > 0 ? (rt.km * 1000) / f.total : 1;\r
    return { along: bestD * scale, off: Math.sqrt(best), total: rt.km > 0 ? rt.km * 1000 : f.total };\r
  }\r
  // Urutan: jika ada rute GPX, pelari diurutkan dari yang paling jauh menempuh rute; tanpa rute, urutan penambahan.\r
  function ranked() {\r
    if (viewing) return runners.slice().sort(function (a, b) { return ((b.km || 0) - (a.km || 0)) || (a.order - b.order); });\r
    var rt = primaryRoute();\r
    if (!rt) { runners.forEach(function (r) { r.prog = null; }); return runners.slice(); }\r
    runners.forEach(function (r) {\r
      var last = lastOf(r);\r
      if (!last) { r.prog = null; return; }\r
      var key = last.lat + ',' + last.lon + '|' + rt.id;\r
      if (r.progKey !== key) { r.progKey = key; r.prog = progressOn(rt, last.lat, last.lon); }\r
    });\r
    function score(r) { return r.prog && r.prog.off <= ROUTE_OFF ? r.prog.along : -1; }\r
    return runners.slice().sort(function (a, b) { return (score(b) - score(a)) || (a.order - b.order); });\r
  }\r
\r
  // ---- Panel detail ----\r
  function buildDetail(r, last) {\r
    var d = el('div', 'detail');\r
    d.addEventListener('click', function (ev) { ev.stopPropagation(); });\r
    var kv = el('div', 'kv');\r
    function add(k, v) { kv.appendChild(el('div', 'k', k)); kv.appendChild(el('div', 'v', v)); }\r
    var first = r.points[0]; // t dalam ms\r
    add('Status', r.status + (r.message ? ' \u2014 ' + r.message : ''));\r
    add('Sumber', r.src === 'garmin' ? 'Garmin LiveTrack' : r.src === 'coros' ? 'COROS' : '-');\r
    if (isAdmin && r.url) add('Link', r.url);\r
    if (r.note) add('Catatan', r.note);\r
    add('Titik tersimpan di server', String(r.count || 0));\r
    add('Diperbarui server', fmtTime(r.fetchedAt));\r
    if (last && last.t && r.fetchedAt) { // jeda dari SUMBER (Garmin/COROS), bukan dari server kita: selisih saat server mengambil dan waktu titik terakhir\r
      var ageS = Math.max(0, Math.round((r.fetchedAt - last.t) / 1000));\r
      add('Umur data', (ageS < 90 ? ageS + ' dtk' : ageS < 5400 ? Math.round(ageS / 60) + ' mnt' : (ageS / 3600).toFixed(1) + ' jam') + ' saat server mengambil' + (r.src === 'coros' && ageS > 90 ? ' (jeda umumnya dari COROS: HP/jam \u2192 cloud)' : ''));\r
    }\r
    if (last) {\r
      add('Posisi', last.lat.toFixed(6) + ', ' + last.lon.toFixed(6));\r
      add('Titik pertama', fmtTime(first && first.t));\r
      add('Titik terakhir', fmtTime(last.t) + (last.t ? ' (' + ago(last.t) + ')' : ''));\r
      add('Kecepatan', last.speed === null || last.speed === undefined ? '-' :\r
        last.speed.toFixed(2) + ' m/s \xB7 ' + (last.speed * 3.6).toFixed(1) + ' km/jam \xB7 ' + fmtPace(last.speed));\r
      if (r.pace) {\r
        add('Pace sekarang', paceNow(r, last));\r
        add('Pace rata-rata', r.pace.avg ? fmtSec(r.pace.avg) + ' /km (waktu bergerak)' : '-');\r
        add('Pace lap 1 km terakhir', r.pace.lapLast ? fmtSec(r.pace.lapLast) + ' /km (lap ' + r.pace.lapN + ')' : '-');\r
        if (r.pace.lapNow) add('Lap berjalan', fmtSec(r.pace.lapNow) + ' /km (lap ' + (r.pace.lapN + 1) + ')');\r
        if (r.pace.laps && r.pace.laps.length) add('Lap terakhir', r.pace.laps.map(function (s, i) { return (r.pace.lapN - r.pace.laps.length + i + 1) + ': ' + fmtSec(s); }).join(' \xB7 '));\r
      }\r
      add('Detak jantung', last.hr ? Math.round(last.hr) + ' bpm' : '-');\r
      add('Ketinggian', last.alt === null || last.alt === undefined ? '-' : Math.round(last.alt) + ' m');\r
      add('Jarak dari perangkat', last.dist ? (last.dist / 1000).toFixed(3) + ' km' : '-');\r
      add('Jarak total', (r.km || 0).toFixed(3) + ' km');\r
      var etaD = etaOf(r);\r
      if (etaD) { add('Perkiraan finish', fmtClock(etaD.t, true) + ' WIB (sisa ' + etaD.remKm.toFixed(2) + ' km, pace ' + fmtSec(etaD.sec) + ' /km dari 5 km terakhir)'); }\r
      if (r.prog) add('Posisi di rute', r.prog.off > ROUTE_OFF ? 'di luar rute (' + (r.prog.off / 1000).toFixed(1) + ' km dari jalur)' :\r
        (r.prog.along / 1000).toFixed(2) + ' dari ' + (r.prog.total / 1000).toFixed(2) + ' km');\r
    }\r
    d.appendChild(kv);\r
    if (cpList.some(isTiming)) {\r
      d.appendChild(el('h4', null, 'Checkpoint (waktu lewat, WIB)'));\r
      cpList.filter(isTiming).forEach(function (c) {\r
        var tm = r.cp && r.cp[c.id], late = cpLate(r, c);\r
        var row = el('div', 'cprow' + (late ? ' late' : ''));\r
        row.appendChild(el('span', 'cpn', c.name));\r
        row.appendChild(el('span', 'cpt', tm ? fmtClock(tm, true) : '\u2014'));\r
        row.appendChild(el('span', 'cpb', c.cutoff ? (late ? '\u26A0 ' : '') + 'batas ' + fmtClock(c.cutoff) : ''));\r
        d.appendChild(row);\r
      });\r
    }\r
    if (r.moves && r.moves.length) {\r
      d.appendChild(el('h4', null, 'Riwayat pindah'));\r
      r.moves.forEach(function (m) { d.appendChild(el('div', 'cprow', fmtTime(m.t) + ' \xB7 ' + m.from + ' \u2192 ' + m.to)); });\r
    }\r
    d.appendChild(el('h4', null, 'Pace per km'));\r
    r.chartHost = el('div', 'pchost'); d.appendChild(r.chartHost); fillDetailChart(r);\r
    if (r.sum && r.sum.hourly && r.sum.hourly.length) {\r
      d.appendChild(el('h4', null, 'Jarak per jam (km)'));\r
      var bars = el('div'); bars.style.cssText = 'display:flex;align-items:flex-end;gap:2px;height:48px';\r
      var mx = Math.max.apply(null, r.sum.hourly) || 1;\r
      r.sum.hourly.forEach(function (km, i) {\r
        var b = el('div'); b.title = 'Jam ke-' + (i + 1) + ': ' + km.toFixed(2) + ' km';\r
        b.style.cssText = 'flex:1;min-width:2px;background:' + r.color + ';height:' + Math.max(2, Math.round(km / mx * 100)) + '%';\r
        bars.appendChild(b);\r
      });\r
      d.appendChild(bars);\r
    }\r
    if (last) {\r
      var a = el('a', null, 'Buka posisi di Google Maps');\r
      a.href = mapsUrl(last); a.target = '_blank'; a.rel = 'noopener';\r
      a.style.display = 'inline-block'; a.style.marginTop = '6px';\r
      d.appendChild(a);\r
    }\r
    var shd = el('button', 'sharebtn', '\u{1F4E4} Bagikan hasil lari'); shd.type = 'button';\r
    shd.disabled = r.points.length < 2;\r
    shd.addEventListener('click', function (ev) { ev.stopPropagation(); shareRun(r); });\r
    d.appendChild(shd);\r
    return d;\r
  }\r
  function mapsUrl(p) { return 'https://www.google.com/maps/search/?api=1&query=' + p.lat + ',' + p.lon; }\r
\r
  // ---- Popup pelari di peta + lembar Detail / Splits (gaya timing: jarak, sisa, depan/belakang, profil elevasi, tabel checkpoint) ----\r
  function evStartOf(r) {\r
    var id = viewing || r.eventId || (eventInfo && eventInfo.id) || '';\r
    var e = (activeList || []).concat(eventList || []).filter(function (q) { return q.id === id; })[0] || eventInfo;\r
    var t = e ? (e.startedAt || e.startAt || 0) : 0;\r
    return t || (r.points && r.points[0] ? r.points[0].t : 0);\r
  }\r
  function fmtHM(ms) { // 2j 38m\r
    var m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60);\r
    return h ? h + 'j ' + z2(m % 60) + 'm' : m + 'm';\r
  }\r
  function fmtSplit(ms) { return ms >= 3600000 ? fmtHM(ms) : Math.floor(ms / 60000) + 'm ' + z2(Math.round((ms % 60000) / 1000)) + 's'; }\r
  function fmtPaceSec(sec) { // detik per km -> "m:ss /km" (tanpa batas atas 60 mnt seperti fmtSec; untuk jalur ultra/jalan kaki)\r
    if (!(sec >= 60) || !isFinite(sec)) return '-';\r
    var m = Math.floor(sec / 60), r = Math.round(sec % 60); if (r === 60) { m++; r = 0; }\r
    return m + ':' + z2(r) + ' /km';\r
  }\r
  function ordID(n) { return 'ke-' + n; }\r
  function sameEventRunners(r) { return runners.filter(function (q) { return (q.eventId || null) === (r.eventId || null); }); }\r
  function curT() { return viewing && replayT !== null ? replayT : null; } // waktu putar ulang aktif (null = live / arsip tanpa putar ulang)\r
  function kmNow(q) { var T = curT(); if (T !== null) { var d = distAt(q, T); return d === null ? 0 : d / 1000; } return q.km || 0; }\r
  function neighbours(r) {\r
    var arr = sameEventRunners(r).filter(function (q) { return q === r || kmNow(q) > 0; }).sort(function (a, b) { return (kmNow(b) - kmNow(a)) || (a.order - b.order); });\r
    var i = arr.indexOf(r);\r
    return { rank: i + 1, n: arr.length, ahead: i > 0 ? arr[i - 1] : null, behind: i >= 0 && i < arr.length - 1 ? arr[i + 1] : null };\r
  }\r
  function fmtGapDist(g) { g = Math.max(0, g); return g < 1 ? Math.round(g * 1000) + ' m' : g.toFixed(2) + ' km'; }\r
  function cpKm(c) { // jarak checkpoint di sepanjang rute acuan (m); null bila tidak ada rute\r
    var rt = primaryRoute();\r
    if (!rt) return null;\r
    var key = rt.id + ':' + c.lat + ',' + c.lon;\r
    if (c._kmKey !== key) { c._kmKey = key; var pr = progressOn(rt, c.lat, c.lon); c._km = pr.off <= ROUTE_OFF ? pr.along : null; }\r
    return c._km;\r
  }\r
  function cpStations(all) { // titik berurutan menurut jarak rute (tanpa rute: urutan daftar); default hanya checkpoint waktu, all=true termasuk waypoint\r
    var list = cpList.filter(function (c) { return all || isTiming(c); }).map(function (c, i) { return { c: c, km: cpKm(c), i: i }; });\r
    if (list.some(function (x) { return x.km !== null; })) list.sort(function (a, b) { return ((a.km === null ? 1e12 : a.km) - (b.km === null ? 1e12 : b.km)) || (a.i - b.i); });\r
    return list;\r
  }\r
  function elevOnRoute(rt, alongM) { // ketinggian rute (m) pada jarak tertentu; null bila GPX tanpa elevasi\r
    var f = routeIndex(rt), sc = rt.km > 0 && f.total > 0 ? (rt.km * 1000) / f.total : 1, d = alongM / sc;\r
    for (var i = 1; i < f.pts.length; i++) if (f.cum[i] >= d) {\r
      var a = f.pts[i - 1], b = f.pts[i];\r
      if (typeof a[2] !== 'number' || typeof b[2] !== 'number') return null;\r
      var span = f.cum[i] - f.cum[i - 1], t = span > 0 ? (d - f.cum[i - 1]) / span : 0;\r
      return a[2] + (b[2] - a[2]) * t;\r
    }\r
    var l = f.pts[f.pts.length - 1];\r
    return l && typeof l[2] === 'number' ? l[2] : null;\r
  }\r
  // Angka pelari saat ini: live = data terbaru dari server; putar ulang = dihitung dari jejak pada waktu putar (jarak, kecepatan, posisi di rute); arsip = akhir jejak.\r
  function statAt(r) {\r
    var T = curT(), rt = gpxOn ? primaryRoute() : null, last = lastOf(r);\r
    var s = { mode: viewing ? 'archive' : 'live', km: r.km || 0, pos: null, alt: null, altEst: false, speed: null, pace: null, t: 0, along: null, rem: null, started: true };\r
    if (T !== null) {\r
      s.mode = 'replay';\r
      var pos = posAt(r, T), d = distAt(r, T);\r
      if (!pos || d === null) { s.started = false; return s; }\r
      var pc = paceAtReplay(r, T, d);\r
      s.pos = pos; s.km = d / 1000; s.speed = pc ? 3600 / pc : 0; s.pace = pc || null; s.t = Math.min(T, r.points[r.points.length - 1].t);\r
    } else {\r
      s.pos = last; s.t = last && last.t || 0;\r
      s.speed = last && last.speed !== undefined && last.speed !== null ? last.speed * 3.6 : null;\r
      s.pace = last && last.speed >= 0.3 ? 1000 / last.speed : (s.mode === 'live' && r.pace && r.pace.cur ? r.pace.cur : null); // pace saat ini (detik/km)\r
      s.alt = last && last.alt !== undefined && last.alt !== null ? last.alt : null;\r
    }\r
    if (rt && s.pos) {\r
      var pr = progressOn(rt, s.pos.lat, s.pos.lon);\r
      if (pr.off <= ROUTE_OFF) {\r
        s.along = pr.along; s.rem = Math.max(0, (pr.total - pr.along) / 1000);\r
        if (s.alt === null) { var e = elevOnRoute(rt, pr.along); if (e !== null) { s.alt = e; s.altEst = true; } }\r
      }\r
    }\r
    return s;\r
  }\r
  function rpRow(k, v, dim) { var d = el('div', 'rp-row'); d.appendChild(el('span', 'rp-k', k)); d.appendChild(el('span', 'rp-v' + (dim ? ' dim' : ''), v)); return d; }\r
  function popupFill(d, r) { // isi ulang bagian angka (tombol tidak dibangun ulang supaya klik tidak hilang saat data berubah)\r
    var b = d.querySelector('.rp-body'); if (!b) return;\r
    var s = statAt(r), stale = s.mode === 'live' && (isStale(r) || r.status !== 'live');\r
    b.textContent = '';\r
    b.appendChild(el('div', 'rp-name', r.name || 'Pelari'));\r
    var st = s.mode === 'replay' ? '\u25B6 Putar ulang' : s.mode === 'archive' ? 'Arsip \xB7 lokasi terakhir' : stale ? 'Lokasi terakhir diketahui' : '\u25CF Live';\r
    b.appendChild(el('div', 'rp-st ' + (stale ? 'bad' : s.mode === 'live' ? 'ok' : 'info'), st));\r
    if (!s.started) { b.appendChild(el('div', 'rp-foot', 'Belum mulai pada waktu ini')); return; }\r
    b.appendChild(rpRow('Jarak tempuh', s.km.toFixed(2) + ' km'));\r
    b.appendChild(rpRow('Sisa jarak', s.rem === null ? '-' : s.rem.toFixed(2) + ' km'));\r
    b.appendChild(rpRow('Ketinggian', s.alt === null ? '-' : (s.altEst ? '~' : '') + Math.round(s.alt) + ' m'));\r
    b.appendChild(rpRow('Pace', s.pace ? fmtPaceSec(s.pace) : '-', stale));\r
    var nb = neighbours(r);\r
    if (nb.ahead || nb.behind) {\r
      b.appendChild(el('hr', 'rp-hr'));\r
      if (nb.ahead) b.appendChild(rpRow('\u25B2 ' + nb.ahead.name, '+' + fmtGapDist(kmNow(nb.ahead) - s.km)));\r
      if (nb.behind) b.appendChild(rpRow('\u25BC ' + nb.behind.name, '-' + fmtGapDist(s.km - kmNow(nb.behind))));\r
    }\r
    b.appendChild(el('hr', 'rp-hr'));\r
    if (s.mode === 'live') b.appendChild(el('div', 'rp-foot', 'Kontak terakhir: ' + (r.fetchedAt ? fmtClock(r.fetchedAt, true) + ' (' + ago(r.fetchedAt) + ')' : '-')));\r
    b.appendChild(el('div', 'rp-foot' + (stale ? ' bad' : ''), 'Waktu GPS: ' + (s.t ? fmtTime(s.t) : '-')));\r
  }\r
  function popupNode(r) {\r
    var d = el('div', 'rp');\r
    d.appendChild(el('div', 'rp-body'));\r
    var bt = el('div', 'rp-btns');\r
    ['Detail', 'Splits'].forEach(function (nm) {\r
      var b = el('button', 'rp-btn', nm); b.type = 'button';\r
      b.addEventListener('click', function (ev) { ev.stopPropagation(); openSheet(r, nm === 'Detail' ? 'detail' : 'splits'); });\r
      bt.appendChild(b);\r
    });\r
    d.appendChild(bt);\r
    r._pop = d; popupFill(d, r);\r
    return d;\r
  }\r
  function popupOpen(r) { return !!(r.marker && r.marker.isPopupOpen && r.marker.isPopupOpen() && r._pop && r._pop.isConnected); }\r
  function refreshPopup(r) { // dipanggil tiap data baru (live) / tiap frame putar ulang / tiap detik\r
    if (popupOpen(r)) popupFill(r._pop, r);\r
    if (sheet.r === r && sheet.root && !sheet.root.hidden && Date.now() - sheet.at > 400) renderSheet();\r
  }\r
  setInterval(function () { runners.forEach(function (r) { if (popupOpen(r)) popupFill(r._pop, r); }); if (sheet.r && sheet.root && !sheet.root.hidden && Date.now() - sheet.at > 1900) renderSheet(); }, 1000);\r
\r
  // Lembar bawah: tab Detail (profil elevasi + statistik) dan Splits (tabel checkpoint)\r
  var sheet = { r: null, tab: 'detail', at: 0, root: null, body: null, title: null, sub: null, tabs: {} };\r
  function ensureSheet() {\r
    if (sheet.root) return;\r
    var root = el('div', 'rsheet'); root.hidden = true;\r
    var head = el('div', 'rs-head');\r
    var tt = el('div', 'rs-tt'); sheet.title = el('div', 'rs-name'); sheet.sub = el('div', 'rs-sub'); tt.appendChild(sheet.title); tt.appendChild(sheet.sub);\r
    var x = el('button', 'rs-x', '\u2715'); x.type = 'button'; x.title = 'Tutup'; x.addEventListener('click', closeSheet);\r
    head.appendChild(tt); head.appendChild(x);\r
    var tabs = el('div', 'rs-tabs');\r
    [['detail', 'Detail'], ['splits', 'Splits']].forEach(function (t) {\r
      var b = el('button', 'rs-tab', t[1]); b.type = 'button';\r
      b.addEventListener('click', function () { sheet.tab = t[0]; renderSheet(); });\r
      sheet.tabs[t[0]] = b; tabs.appendChild(b);\r
    });\r
    sheet.body = el('div', 'rs-body');\r
    root.appendChild(head); root.appendChild(tabs); root.appendChild(sheet.body);\r
    document.body.appendChild(root); sheet.root = root;\r
    document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !root.hidden) closeSheet(); });\r
  }\r
  function openSheet(r, tab) {\r
    ensureSheet(); sheet.r = r; sheet.tab = tab || 'detail'; sheet.root.hidden = false; setMenu(false);\r
    if (r.marker && r.marker.closePopup) r.marker.closePopup();\r
    sheet.body.scrollTop = 0; renderSheet();\r
  }\r
  function closeSheet() { if (sheet.root) sheet.root.hidden = true; sheet.r = null; }\r
  function renderSheet() {\r
    var r = sheet.r; if (!r || !sheet.root) return;\r
    var top = sheet.body.scrollTop;\r
    sheet.title.textContent = r.name || 'Pelari';\r
    var ev = (activeList || []).concat(eventList || []).filter(function (q) { return q.id === (r.eventId || (eventInfo && eventInfo.id)); })[0] || eventInfo;\r
    sheet.sub.textContent = ev ? (ev.cat || ev.name || '') : '';\r
    Object.keys(sheet.tabs).forEach(function (k) { sheet.tabs[k].classList.toggle('on', k === sheet.tab); });\r
    sheet.body.textContent = '';\r
    sheet.body.appendChild(sheet.tab === 'splits' ? splitsView(r) : detailView(r));\r
    sheet.body.scrollTop = top; sheet.at = Date.now();\r
  }\r
  function svg(tag, attrs, text) {\r
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);\r
    for (var k in attrs) e.setAttribute(k, attrs[k]);\r
    if (text !== undefined) e.textContent = text;\r
    return e;\r
  }\r
  function niceStep(span, n) { var raw = span / n, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), f = raw / mag; return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * mag; }\r
  function elevProfile(r, along) {\r
    var rt = primaryRoute();\r
    if (!rt) return el('div', 'rs-note', 'Belum ada rute GPX pada event ini, jadi profil elevasi tidak bisa digambar.');\r
    var f = routeIndex(rt), scale = rt.km > 0 && f.total > 0 ? (rt.km * 1000) / f.total : 1, totalKm = (f.total * scale) / 1000;\r
    var pts = [];\r
    for (var i = 0; i < f.pts.length; i++) if (typeof f.pts[i][2] === 'number') pts.push([(f.cum[i] * scale) / 1000, f.pts[i][2]]);\r
    if (pts.length < 2) return el('div', 'rs-note', 'Rute ini belum membawa data elevasi. Unggah ulang GPX yang berisi <ele> (Edit event \u2192 GPX) agar profil tampil.');\r
    var step = Math.max(1, Math.ceil(pts.length / 400)); pts = pts.filter(function (_, k) { return k % step === 0 || k === pts.length - 1; });\r
    var W = 340, H = 168, L = 38, R = 8, T = 30, B = 22, pw = W - L - R, ph = H - T - B;\r
    var lo = Infinity, hi = -Infinity; pts.forEach(function (q) { if (q[1] < lo) lo = q[1]; if (q[1] > hi) hi = q[1]; });\r
    var ys = niceStep(Math.max(hi - lo, 50), 3); lo = Math.floor(lo / ys) * ys; hi = Math.ceil(hi / ys) * ys; if (hi === lo) hi = lo + ys;\r
    function X(km) { return L + (km / totalKm) * pw; }\r
    function Y(m) { return T + (1 - (m - lo) / (hi - lo)) * ph; }\r
    var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, 'class': 'rs-prof', role: 'img', 'aria-label': 'Profil elevasi rute' });\r
    for (var g = lo; g <= hi + 0.1; g += ys) { s.appendChild(svg('line', { x1: L, x2: W - R, y1: Y(g), y2: Y(g), 'class': 'gl' })); s.appendChild(svg('text', { x: L - 4, y: Y(g) + 3, 'class': 'ax', 'text-anchor': 'end' }, String(Math.round(g)))); }\r
    var xs = niceStep(totalKm, 7);\r
    for (var xk = 0; xk <= totalKm + 0.01; xk += xs) s.appendChild(svg('text', { x: X(xk), y: H - 6, 'class': 'ax', 'text-anchor': 'middle' }, String(Math.round(xk))));\r
    var d = 'M' + X(pts[0][0]).toFixed(1) + ',' + Y(pts[0][1]).toFixed(1);\r
    pts.forEach(function (q) { d += 'L' + X(q[0]).toFixed(1) + ',' + Y(q[1]).toFixed(1); });\r
    s.appendChild(svg('path', { d: d + 'L' + X(pts[pts.length - 1][0]).toFixed(1) + ',' + (T + ph) + 'L' + X(pts[0][0]).toFixed(1) + ',' + (T + ph) + 'Z', 'class': 'area' }));\r
    s.appendChild(svg('path', { d: d, 'class': 'ln' }));\r
    function elevAt(km) { for (var j = 1; j < pts.length; j++) if (pts[j][0] >= km) { var a = pts[j - 1], b = pts[j], t = b[0] > a[0] ? (km - a[0]) / (b[0] - a[0]) : 0; return a[1] + t * (b[1] - a[1]); } return pts[pts.length - 1][1]; }\r
    cpStations(true).forEach(function (st) {\r
      if (st.km === null) return;\r
      var x = X(st.km / 1000), ty = cpTypeOf(st.c);\r
      s.appendChild(svg('line', { x1: x, x2: x, y1: T - 6, y2: T + ph, 'class': 'cpl' }));\r
      var pin = svg('circle', { cx: x, cy: T - 12, r: 7, 'class': 'cpp' }); pin.appendChild(svg('title', {}, ty.label + ': ' + st.c.name)); s.appendChild(pin);\r
      var ic = svg('text', { x: x, y: T - 8.5, 'text-anchor': 'middle', 'class': 'cpi' }, ty.icon); s.appendChild(ic);\r
    });\r
    if (along !== null && along !== undefined) {\r
      var km = along / 1000, rx = X(Math.min(km, totalKm)), ry = Y(elevAt(km));\r
      var nm = (r.name || '').split(' ')[0].slice(0, 12), bw = Math.max(34, nm.length * 6.4 + 12), bx = Math.min(Math.max(rx - bw / 2, L), W - R - bw);\r
      s.appendChild(svg('rect', { x: bx, y: ry - 30, width: bw, height: 18, rx: 4, 'class': 'me' }));\r
      s.appendChild(svg('text', { x: bx + bw / 2, y: ry - 17, 'text-anchor': 'middle', 'class': 'met' }, nm));\r
      s.appendChild(svg('circle', { cx: rx, cy: ry, r: 5, 'class': 'dot' }));\r
    }\r
    return s;\r
  }\r
  function raceTimeAt(r, t) { var s0 = evStartOf(r); return s0 && t > s0 ? t - s0 : 0; }\r
  function cpT(r, id) { var t = r.cp && r.cp[id] || 0, T = curT(); return T !== null && t > T ? 0 : t; } // saat putar ulang, checkpoint setelah waktu putar dianggap belum sampai\r
  function lapPace(r) { // pace lap (km) terakhir yang sudah selesai; saat putar ulang sampai waktu putar\r
    var sf = splitsFor(r), a = sf.s;\r
    if (a.length) return { sec: a[a.length - 1], n: sf.off + a.length };\r
    var ls = curT() === null && r.pace && r.pace.laps && r.pace.laps.length ? r.pace.laps : null;\r
    return ls ? { sec: ls[ls.length - 1], n: r.pace.lapN || ls.length } : null;\r
  }\r
  function detailView(r) {\r
    var w = el('div', 'rs-sec'), s = statAt(r), nb = neighbours(r), st = cpStations(), start = evStartOf(r);\r
    w.appendChild(elevProfile(r, s.along));\r
    if (!s.started) { w.appendChild(el('div', 'rs-note', 'Pelari ini belum mulai pada waktu putar ulang ini.')); return w; }\r
    var reached = st.filter(function (x) { return cpT(r, x.c.id); });\r
    var lastCp = reached.length ? reached.reduce(function (a, b) { return cpT(r, b.c.id) > cpT(r, a.c.id) ? b : a; }) : null;\r
    var big = el('div', 'rs-big');\r
    var lbl = lastCp ? 'Waktu lomba di ' + lastCp.c.name : 'Waktu lomba';\r
    var tms = lastCp ? raceTimeAt(r, cpT(r, lastCp.c.id)) : (start ? Math.max(0, (s.t || Date.now()) - start) : 0);\r
    big.appendChild(el('div', 'rs-biglbl', lbl)); big.appendChild(el('div', 'rs-bigv', tms ? fmtHM(tms) : '-'));\r
    w.appendChild(big);\r
    var elapsed = start && s.t > start ? s.t - start : 0;\r
    var avg = s.mode === 'live' && r.pace && r.pace.avg ? 3600 / r.pace.avg : (elapsed > 60000 && s.km > 0.05 ? s.km / (elapsed / 3600000) : null);\r
    var grid = el('div', 'rs-grid');\r
    function cell(k, v) { var c = el('div', 'rs-cell'); c.appendChild(el('div', 'rs-ck', k)); c.appendChild(el('div', 'rs-cv', v)); grid.appendChild(c); }\r
    cell('Peringkat', nb.rank ? ordID(nb.rank) + ' dari ' + nb.n : '-');\r
    cell('Jarak', s.km.toFixed(2) + ' km');\r
    var lp = lapPace(r);\r
    cell(lp ? 'Pace / lap \xB7 km ' + lp.n : 'Pace / lap', lp ? fmtPaceSec(lp.sec) : '-');\r
    cell('Total naik', typeof r.elev === 'number' && s.mode !== 'replay' ? (r.elevEst ? '~' : '') + Math.round(r.elev).toLocaleString('id-ID') + ' m' : '-');\r
    cell('Ketinggian', s.alt === null ? '-' : (s.altEst ? '~' : '') + Math.round(s.alt).toLocaleString('id-ID') + ' m');\r
    cell('Sisa jarak', s.rem === null ? '-' : s.rem.toFixed(2) + ' km');\r
    w.appendChild(grid);\r
    return w;\r
  }\r
  function splitsView(r) {\r
    var w = el('div', 'rs-sec'), st = cpStations(), start = evStartOf(r), rt = primaryRoute(), s = statAt(r);\r
    var rows = st.map(function (x) { return { name: x.c.name, km: x.km === null ? null : x.km / 1000, t: cpT(r, x.c.id), id: x.c.id }; });\r
    if (rt) { // baris FINISH: dianggap sampai bila posisi pelari di ujung rute\r
      var tot = rt.km > 0 ? rt.km : routeIndex(rt).total / 1000, at = s.started && s.along !== null && s.along >= tot * 1000 - 150 ? s.t : 0;\r
      rows.push({ name: 'FINISH', km: tot, t: at, id: null });\r
    }\r
    if (!rows.length) { w.appendChild(el('div', 'rs-note', 'Belum ada checkpoint di event ini. Admin bisa menambahkannya di panel Checkpoint.')); return w; }\r
    var head = el('div', 'sp-row sp-head'); ['Pos', 'Urutan', 'Split', 'Waktu lomba'].forEach(function (h) { head.appendChild(el('span', null, h)); }); w.appendChild(head);\r
    var prevT = start, prevKm = 0, lastReached = -1;\r
    rows.forEach(function (q, i) { if (q.t) lastReached = i; });\r
    var peers = sameEventRunners(r);\r
    rows.forEach(function (q, i) {\r
      var row = el('div', 'sp-row' + (q.t ? '' : ' nr') + (i === lastReached ? ' cur' : ''));\r
      var nm = el('span', 'sp-n'); nm.appendChild(el('b', null, q.name));\r
      nm.appendChild(el('small', null, (q.km === null ? '' : q.km.toFixed(2) + ' km') + (q.t ? (q.km === null ? '' : ', ') + fmtClock(q.t, true) : '')));\r
      row.appendChild(nm);\r
      if (!q.t) { row.appendChild(el('span', 'sp-nr', 'Belum sampai')); w.appendChild(row); return; }\r
      var place = '-', cnt = 0, before = 0;\r
      if (q.id) peers.forEach(function (p) { var t2 = cpT(p, q.id); if (t2) { cnt++; if (t2 < q.t) before++; } });\r
      if (q.id) place = ordID(before + 1) + ' dari ' + cnt;\r
      row.appendChild(el('span', 'sp-p', place));\r
      var seg = prevT && q.t > prevT ? q.t - prevT : 0, dk = q.km !== null && prevKm !== null ? q.km - prevKm : null;\r
      var sp = el('span', 'sp-s'); sp.appendChild(el('b', null, seg ? fmtSplit(seg) : '-'));\r
      sp.appendChild(el('small', null, seg && dk > 0 ? fmtPaceSec(seg / 1000 / dk) : ''));\r
      row.appendChild(sp);\r
      row.appendChild(el('span', 'sp-r', start && q.t > start ? fmtHM(q.t - start) : '-'));\r
      prevT = q.t; prevKm = q.km !== null ? q.km : prevKm;\r
      w.appendChild(row);\r
    });\r
    return w;\r
  }\r
\r
  function ico(text, title, fn, cls) {\r
    var b = el('button', 'ico' + (cls ? ' ' + cls : ''), text);\r
    b.type = 'button'; b.title = title;\r
    b.addEventListener('click', function (ev) { ev.stopPropagation(); fn(b); });\r
    return b;\r
  }\r
\r
\r
  // ---- Bagikan hasil lari: gambar PNG dibuat di browser (canvas); tidak ada permintaan ke server ----\r
  var SH_FONT = '"Special Elite","Courier New",monospace', SH_PIX = '"Press Start 2P","Courier New",monospace';\r
  function fmtHMS(ms) {\r
    var s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;\r
    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (x < 10 ? '0' : '') + x;\r
  }\r
  function shareEventName() {\r
    if (viewing) { var e = eventList.filter(function (q) { return q.id === viewing; })[0]; return e ? e.name : ''; }\r
    return eventInfo ? eventInfo.name : '';\r
  }\r
  // Angka sama dengan kartu pelari: jarak resmi server, waktu = titik pertama sampai terakhir, pace = rata-rata server (waktu bergerak) bila ada.\r
  function shareStats(r) {\r
    var last = lastOf(r), p = r.points, km = r.km || 0;\r
    var t0 = r.sum && r.sum.firstT ? r.sum.firstT : (p.length ? p[0].t : 0);\r
    var t1 = r.sum && r.sum.lastT ? r.sum.lastT : (last && last.t ? last.t : (p.length ? p[p.length - 1].t : 0));\r
    var dur = t1 > t0 ? t1 - t0 : 0;\r
    var pace = r.pace && r.pace.avg ? fmtSec(r.pace.avg) : (dur && km > 0.05 ? fmtSec(dur / 1000 / km) : '-');\r
    return { km: km, dur: dur, pace: pace, t0: t0, elev: typeof r.elev === 'number' ? r.elev : null, elevEst: !!r.elevEst };\r
  }\r
  function shareProject(lines, box) { // lines: [[[lat,lon],...],...] -> fungsi (lat,lon) => {x,y}; skala sama di kedua sumbu\r
    var minLa = 90, maxLa = -90, minLo = 180, maxLo = -180;\r
    lines.forEach(function (l) { l.forEach(function (q) {\r
      if (q[0] < minLa) minLa = q[0]; if (q[0] > maxLa) maxLa = q[0];\r
      if (q[1] < minLo) minLo = q[1]; if (q[1] > maxLo) maxLo = q[1];\r
    }); });\r
    var k = Math.cos(((minLa + maxLa) / 2) * Math.PI / 180);\r
    var w = Math.max((maxLo - minLo) * k, 1e-6), h = Math.max(maxLa - minLa, 1e-6);\r
    var sc = Math.min(box.w / w, box.h / h);\r
    var ox = box.x + (box.w - w * sc) / 2, oy = box.y + (box.h - h * sc) / 2;\r
    return function (la, lo) { return { x: ox + (lo - minLo) * k * sc, y: oy + (maxLa - la) * sc }; };\r
  }\r
  function shRound(g, x, y, w, h, rad) {\r
    g.beginPath(); g.moveTo(x + rad, y);\r
    g.arcTo(x + w, y, x + w, y + h, rad); g.arcTo(x + w, y + h, x, y + h, rad);\r
    g.arcTo(x, y + h, x, y, rad); g.arcTo(x, y, x + w, y, rad); g.closePath();\r
  }\r
  function shFit(g, text, weight, px, maxW) { // kecilkan huruf sampai muat\r
    while (px > 20) { g.font = '400 ' + px + 'px ' + SH_FONT; if (g.measureText(text).width <= maxW) break; px -= 2; }\r
    return px;\r
  }\r
  function shareDraw(r, logo, mode, opt) {\r
    opt = opt || {}; // mode: 'transparent' | 'black'; lanskap ringkas 1200x630\r
    var W = 1200, H = 520, SC = 2, c = document.createElement('canvas'); // resolusi 2x: 2400x1040 px\r
    c.width = W * SC; c.height = H * SC;\r
    var g = c.getContext('2d'), st = shareStats(r);\r
    g.scale(SC, SC); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';\r
    if (mode === 'black') { g.fillStyle = '#0f1012'; g.fillRect(0, 0, W, H); }\r
    var WH = '#ffffff', WH2 = 'rgba(255,255,255,.78)';\r
    var col = /^#[0-9a-f]{6}$/i.test(opt.color) ? opt.color : (/^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#4da3ff');\r
    // Jejak pelari (kiri atas), tanpa kotak; rute GPX event sebagai garis redup\r
    var trail = r.points.map(function (p) { return [p.lat, p.lon]; });\r
    var proj = shareProject([trail], { x: 60, y: 34, w: 520, h: 300 });\r
    g.lineJoin = 'round'; g.lineCap = 'round';\r
    var rt = gpxOn ? primaryRoute() : null;\r
    if (rt) {\r
      g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 6;\r
      rt.segs.forEach(function (s) {\r
        g.beginPath();\r
        s.forEach(function (q, i) { var o = proj(q[0], q[1]); if (i) g.lineTo(o.x, o.y); else g.moveTo(o.x, o.y); });\r
        g.stroke();\r
      });\r
    }\r
    function path() { g.beginPath(); trail.forEach(function (q, i) { var o = proj(q[0], q[1]); if (i) g.lineTo(o.x, o.y); else g.moveTo(o.x, o.y); }); }\r
    path(); g.strokeStyle = col; g.globalAlpha = 0.22; g.lineWidth = 20; g.stroke();\r
    g.globalAlpha = 1; path(); g.strokeStyle = col; g.lineWidth = 7; g.stroke();\r
    path(); g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = 2.5; g.stroke();\r
    // Grafik pace per km (kiri bawah): batang lebih tinggi = lebih cepat\r
    var sp = r.splits || [], off = (r.splitEnd || sp.length) - sp.length;\r
    var gx = 60, gw = 520, gBase = 462; // sejajar dengan baris Pace rata-rata / Elev gain di kanan\r
    g.textAlign = 'left'; g.fillStyle = WH2; g.font = '400 20px ' + SH_FONT; g.fillText('PACE PER KM', gx, 387);\r
    var bars = [], gr = Math.max(1, Math.ceil(sp.length / 24));\r
    for (var i = 0; i < sp.length; i += gr) {\r
      var it = sp.slice(i, i + gr).filter(function (v) { return v >= 120 && v <= 2400; });\r
      bars.push({ v: it.length ? it.reduce(function (a, b) { return a + b; }, 0) / it.length : null, km: off + i + 1 });\r
    }\r
    var vals = bars.map(function (b) { return b.v; }).filter(function (v) { return v !== null; });\r
    if (!vals.length) {\r
      g.textAlign = 'center'; g.fillStyle = WH2; g.font = '400 24px ' + SH_FONT; g.fillText('Belum ada km penuh', gx + gw / 2, 440);\r
    } else {\r
      var pm = Math.min.apply(null, vals), pM = Math.max.apply(null, vals), slot = gw / bars.length, bw = Math.min(56, slot * 0.72);\r
      var lblStep = Math.max(1, Math.ceil(bars.length / 12)), valOn = bw >= 34;\r
      bars.forEach(function (b, i) {\r
        var x = gx + slot * i + (slot - bw) / 2;\r
        if (b.v !== null) {\r
          var h = pM > pm ? 22 + 36 * (pM - b.v) / (pM - pm) : 44;\r
          g.fillStyle = col; shRound(g, x, gBase - h, bw, h, Math.min(6, bw / 3)); g.fill();\r
          if (valOn) { g.textAlign = 'center'; g.fillStyle = WH; g.font = '400 ' + (bw >= 44 ? 20 : 17) + 'px ' + SH_FONT; g.fillText(fmtSec(b.v), x + bw / 2, gBase - h - 8); }\r
        }\r
        if (i % lblStep === 0) { g.textAlign = 'center'; g.fillStyle = WH2; g.font = '400 18px ' + SH_FONT; g.fillText(String(b.km), x + bw / 2, gBase + 20); }\r
      });\r
    }\r
    // Kolom kanan: logo kecil, event/tanggal, empat angka utama (2x2)\r
    var cxm = 900;\r
    g.textBaseline = 'alphabetic'; g.textAlign = 'center';\r
    if (logo && logo.width) {\r
      var lw = 190, lh = Math.round(lw * logo.height / logo.width);\r
      g.drawImage(logo, cxm - lw / 2, 50, lw, lh);\r
    } else {\r
      g.fillStyle = WH; g.font = '28px ' + SH_PIX; g.fillText('TEAM REMUC', cxm, 86);\r
    }\r
    var lines = []; // teks opsional di bawah logo: nama pelari, keterangan event (nama event + tanggal)\r
    if (opt.name) lines.push({ t: r.name || 'Pelari', w: 700, px: 44, c: WH });\r
    if (opt.event) {\r
      var sub = [], en = shareEventName(); if (en) sub.push(en);\r
      if (st.t0) sub.push((function (d) { return d.getUTCDate() + ' ' + BLN[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); })(wib(st.t0)));\r
      if (sub.length) lines.push({ t: sub.join(' \xB7 '), w: 500, px: 24, c: WH2 });\r
    }\r
    lines.forEach(function (ln, i) {\r
      var px = shFit(g, ln.t, ln.w, ln.px, 500);\r
      g.textAlign = 'center'; g.fillStyle = ln.c; g.font = '400 ' + px + 'px ' + SH_FONT;\r
      g.fillText(ln.t, cxm, (lines.length === 2 ? 142 : 148) + i * 32);\r
    });\r
    var cells = [\r
      { label: 'JARAK', val: st.km.toFixed(2), unit: 'km' },\r
      { label: 'WAKTU', val: fmtHMS(st.dur), unit: '' },\r
      { label: 'PACE RATA-RATA', val: st.pace, unit: st.pace === '-' ? '' : '/km' },\r
      { label: 'ELEV GAIN', val: st.elev === null ? '-' : (st.elevEst ? '~' : '') + Math.round(st.elev), unit: st.elev === null ? '' : 'm' }\r
    ];\r
    g.fillStyle = 'rgba(255,255,255,.22)'; g.fillRect(cxm - 200, 345, 400, 2); g.fillRect(cxm - 1, 185, 2, 300);\r
    cells.forEach(function (k, i) {\r
      var mx = cxm + (i % 2 ? 100 : -100), top = i < 2 ? 190 : 365, cwid = 190;\r
      g.textAlign = 'center'; g.fillStyle = WH2; g.font = '400 20px ' + SH_FONT; g.fillText(k.label, mx, top + 22);\r
      var uw = 0, upx = 28;\r
      if (k.unit) { g.font = '400 ' + upx + 'px ' + SH_FONT; uw = g.measureText(k.unit).width + 6; }\r
      var vpx = shFit(g, k.val, 700, 66, cwid - uw);\r
      g.font = '400 ' + vpx + 'px ' + SH_FONT;\r
      var vw = g.measureText(k.val).width, x0 = mx - (vw + uw) / 2;\r
      g.textAlign = 'left'; g.fillStyle = WH; g.fillText(k.val, x0, top + 96);\r
      if (k.unit) { g.font = '400 ' + upx + 'px ' + SH_FONT; g.fillStyle = WH2; g.fillText(k.unit, x0 + vw + 6, top + 96); }\r
    });\r
    return c;\r
  }\r
  var shareLogoP = null;\r
  function shareLogo() {\r
    if (shareLogoP) return shareLogoP;\r
    var src = document.querySelector('.brand .logo');\r
    shareLogoP = new Promise(function (res) {\r
      if (!src) { res(null); return; }\r
      var im = new Image();\r
      im.onload = function () { // buang latar gelap (kecerahan -> alpha); potong ke kotak TEAMREMUC saja\r
        try {\r
          var sx = Math.round(im.naturalWidth * 0.12), sy = Math.round(im.naturalHeight * 0.36), sw = Math.round(im.naturalWidth * 0.76), sh = Math.round(im.naturalHeight * 0.275);\r
          var cv = document.createElement('canvas'); cv.width = sw; cv.height = sh;\r
          var cg = cv.getContext('2d'); cg.drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);\r
          var d = cg.getImageData(0, 0, sw, sh), a = d.data;\r
          for (var i = 0; i < a.length; i += 4) {\r
            var L = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2], t = (L - 75) / 90;\r
            t = t < 0 ? 0 : t > 1 ? 1 : t;\r
            a[i] = a[i + 1] = a[i + 2] = 255; a[i + 3] = Math.round(t * t * (3 - 2 * t) * 255);\r
          }\r
          cg.putImageData(d, 0, 0); res(cv);\r
        } catch (e) { res(null); }\r
      };\r
      im.onerror = function () { res(null); }; im.src = src.src;\r
    });\r
    return shareLogoP;\r
  }\r
  var shUrl = null;\r
  var SH_CHECK = 'repeating-conic-gradient(#3a3d42 0 25%, #2c2f34 0 50%) 0 0 / 24px 24px';\r
  var SH_COLORS = ['#ff3b30', '#ff9500', '#ffd60a', '#30d158', '#0a84ff', '#bf5af2', '#ffffff'];\r
  var SH_KEY = 'lt-share-opt';\r
  var shOpt = { mode: 'transparent', color: '', name: false, event: true }; // color '' = warna pelari\r
  try {\r
    var so = JSON.parse(localStorage.getItem(SH_KEY) || 'null');\r
    if (so) {\r
      if (so.mode === 'black' || so.mode === 'transparent') shOpt.mode = so.mode;\r
      if (SH_COLORS.indexOf(so.color) >= 0) shOpt.color = so.color;\r
      if (typeof so.name === 'boolean') shOpt.name = so.name;\r
      if (typeof so.event === 'boolean') shOpt.event = so.event;\r
    }\r
  } catch (e) { /* abaikan */ }\r
  function shSave() { try { localStorage.setItem(SH_KEY, JSON.stringify(shOpt)); } catch (e) { /* abaikan */ } }\r
  function shareDialog(r, st, logo) {\r
    var dlg = $('sharedlg');\r
    if (!dlg) {\r
      dlg = el('dialog'); dlg.id = 'sharedlg'; document.body.appendChild(dlg);\r
      dlg.addEventListener('close', function () { if (shUrl) { URL.revokeObjectURL(shUrl); shUrl = null; } });\r
      dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });\r
    }\r
    var base = 'remuc-' + ((r.name || 'pelari').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'pelari') + '-' + st.km.toFixed(1) + 'km';\r
    var text = (r.name || 'Pelari') + ' \xB7 ' + st.km.toFixed(2) + ' km \xB7 ' + st.pace + ' /km \xB7 ' + fmtHMS(st.dur) + ' #TEAMREMUC';\r
    var file = null, fname = '', seq = 0;\r
    var runnerCol = /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#4da3ff';\r
    dlg.textContent = '';\r
    var img = el('img', 'sh-img'); img.alt = 'Hasil lari ' + (r.name || '');\r
    // Pilihan latar\r
    var tabs = el('div', 'sh-bar');\r
    var bT = el('button', '', 'Transparan'); bT.type = 'button';\r
    var bB = el('button', '', 'Latar hitam'); bB.type = 'button';\r
    tabs.appendChild(bT); tabs.appendChild(bB);\r
    // Pilihan warna rute\r
    var optC = el('div', 'sh-opt'); optC.appendChild(el('span', 'sh-lbl', 'Warna rute'));\r
    var swatches = [];\r
    [''].concat(SH_COLORS).forEach(function (c) {\r
      var b = el('button', 'sh-sw'); b.type = 'button'; b.title = c ? c : 'Warna pelari'; b.style.background = c || runnerCol;\r
      if (!c) b.textContent = '\u25CF'; // tanda "warna pelari"\r
      b.addEventListener('click', function () { shOpt.color = c; shSave(); sync(); });\r
      swatches.push([c, b]); optC.appendChild(b);\r
    });\r
    // Pilihan teks\r
    var optT = el('div', 'sh-opt');\r
    function check(label, key) {\r
      var lb = el('label', 'sh-chk'), cb = el('input'); cb.type = 'checkbox'; cb.checked = !!shOpt[key];\r
      cb.addEventListener('change', function () { shOpt[key] = cb.checked; shSave(); render(); });\r
      lb.appendChild(cb); lb.appendChild(document.createTextNode(' ' + label)); optT.appendChild(lb);\r
    }\r
    check('Nama pelari', 'name'); check('Keterangan event', 'event');\r
    var bar = el('div', 'sh-bar');\r
    var b1 = el('button', 'pri', 'Bagikan'); b1.type = 'button';\r
    b1.addEventListener('click', function () {\r
      if (!file) return;\r
      navigator.share({ files: [file], title: 'Hasil lari ' + (r.name || ''), text: text }).catch(function (e) { if (e && e.name !== 'AbortError') toast('Gagal membagikan: ' + e.message); });\r
    });\r
    var b2 = el('button', '', 'Unduh gambar'); b2.type = 'button';\r
    b2.addEventListener('click', function () {\r
      if (!shUrl) return;\r
      var a = el('a'); a.href = shUrl; a.download = fname; document.body.appendChild(a); a.click(); a.remove();\r
    });\r
    var b3 = el('button', '', 'Tutup'); b3.type = 'button'; b3.addEventListener('click', function () { dlg.close(); });\r
    function sync() { // tandai pilihan aktif lalu gambar ulang\r
      bT.className = shOpt.mode === 'transparent' ? 'pri' : ''; bB.className = shOpt.mode === 'black' ? 'pri' : '';\r
      swatches.forEach(function (q) { q[1].className = 'sh-sw' + (q[0] === shOpt.color ? ' on' : ''); });\r
      render();\r
    }\r
    async function render() {\r
      var my = ++seq;\r
      var blob = await new Promise(function (res) { shareDraw(r, logo, shOpt.mode, shOpt).toBlob(res, 'image/png'); });\r
      if (my !== seq || !blob) return;\r
      if (shUrl) URL.revokeObjectURL(shUrl);\r
      shUrl = URL.createObjectURL(blob);\r
      fname = base + (shOpt.mode === 'transparent' ? '-transparan' : '-hitam') + '.png';\r
      file = null; try { file = new File([blob], fname, { type: 'image/png' }); } catch (e) { file = null; }\r
      var canShare = !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));\r
      b1.hidden = !canShare; b2.className = canShare ? '' : 'pri';\r
      img.src = shUrl; img.style.background = shOpt.mode === 'transparent' ? SH_CHECK : '#0f1012';\r
    }\r
    bT.addEventListener('click', function () { shOpt.mode = 'transparent'; shSave(); sync(); });\r
    bB.addEventListener('click', function () { shOpt.mode = 'black'; shSave(); sync(); });\r
    bar.appendChild(b1); bar.appendChild(b2); bar.appendChild(b3);\r
    dlg.appendChild(img); dlg.appendChild(tabs); dlg.appendChild(optC); dlg.appendChild(optT); dlg.appendChild(bar);\r
    sync();\r
    if (!dlg.open) dlg.showModal();\r
  }\r
  async function shareRun(r) {\r
    var st = shareStats(r);\r
    if (r.points.length < 2 || st.km < 0.05 || !st.dur) { toast('Belum ada cukup data lari untuk dibagikan'); return; }\r
    try {\r
      if (document.fonts && document.fonts.load) await Promise.race([\r
        Promise.all([document.fonts.load('30px "Special Elite"'), document.fonts.load('28px "Press Start 2P"')]),\r
        new Promise(function (res) { setTimeout(res, 1500); })\r
      ]);\r
    } catch (e) { /* font cadangan dipakai */ }\r
    try { // saat live: ambil pace per km dan elev gain terbaru dari server\r
      var eid = viewing ? null : (eventInfo && eventInfo.id);\r
      if (eid) {\r
        var td = await api('/api/tracks?event=' + encodeURIComponent(eid)), tsp = (td.splits || {})[r.id];\r
        if (tsp) { r.splits = tsp.l; r.splitEnd = tsp.e; r.elev = typeof tsp.g === 'number' ? tsp.g : null; r.elevEst = !!tsp.ge; }\r
      }\r
    } catch (e) { /* pakai data yang sudah dimuat */ }\r
    try {\r
      var logo = await shareLogo();\r
      shareDialog(r, st, logo);\r
    } catch (e) { toast('Gagal membuat gambar: ' + e.message); }\r
  }\r
\r
  // ---- Jarak kumulatif per pelari (untuk papan peringkat saat putar ulang) ----\r
  // r.points = garis ringkas dari server; jarak dihitung haversine lalu diskalakan agar total = r.km (jarak resmi dari server).\r
  function cumOf(r) {\r
    var n = r.points.length;\r
    if (r.cdN === n && r.cd) return r.cd;\r
    var cd = new Array(n), d = 0;\r
    for (var i = 0; i < n; i++) { if (i) d += hav(r.points[i - 1], r.points[i]); cd[i] = d; }\r
    var k = r.km > 0 && d > 0 ? (r.km * 1000) / d : 1;\r
    if (k !== 1) for (i = 0; i < n; i++) cd[i] *= k;\r
    r.cd = cd; r.cdN = n;\r
    return cd;\r
  }\r
  function distAt(r, T) { // meter yang sudah ditempuh pada waktu T; null = belum mulai\r
    var p = r.points, n = p.length;\r
    if (!n || T < p[0].t) return null;\r
    var cd = cumOf(r);\r
    if (T >= p[n - 1].t) return cd[n - 1];\r
    var lo = 0, hi = n - 1;\r
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (p[mid].t <= T) lo = mid; else hi = mid; }\r
    var f = (T - p[lo].t) / ((p[hi].t - p[lo].t) || 1);\r
    return cd[lo] + (cd[hi] - cd[lo]) * f;\r
  }\r
  function paceAtReplay(r, T, d1) { // pace (detik/km) dalam jendela terakhir; jendela melebar bila titik jarang\r
    var p = r.points, n = p.length;\r
    if (n < 2 || d1 === null) return null;\r
    var win = Math.max(300000, 4 * (p[n - 1].t - p[0].t) / (n - 1));\r
    var t0 = Math.max(p[0].t, T - win), d0 = distAt(r, t0), dt = Math.min(T, p[n - 1].t) - t0;\r
    if (d0 === null || dt < 20000 || d1 - d0 < 20) return null;\r
    return dt / 1000 / ((d1 - d0) / 1000);\r
  }\r
\r
  // ---- Papan peringkat ----\r
  var LBKEY = 'ltm.lb.v1', lbShut = false, lbPrev = {}, lbHist = null, lbCtx = '';\r
  try { lbShut = localStorage.getItem(LBKEY) === 'shut'; } catch (e) { /* abaikan */ }\r
  function fmtGapKm(g) { return g < 0.0005 ? '' : g < 1 ? '+' + Math.round(g * 1000) + ' m' : '+' + g.toFixed(2) + ' km'; }\r
  function lbRows() {\r
    var T = viewing && replayT !== null ? replayT : null;\r
    return runners.map(function (r) {\r
      var km = null, pace = null, last = lastOf(r);\r
      if (T !== null) {\r
        var d = distAt(r, T);\r
        if (d !== null) { km = d / 1000; var sp = paceAtReplay(r, T, d); pace = sp ? fmtSec(sp) : null; }\r
      } else if (last || (r.km || 0) > 0) {\r
        km = r.km || 0;\r
        if (viewing) { pace = r.sum && r.sum.lastT > r.sum.firstT && km > 0.05 ? fmtSec((r.sum.lastT - r.sum.firstT) / 1000 / km) : null; }\r
        else { var pn = paceNow(r, last); pace = pn === '-' ? null : pn.replace(' /km', ''); }\r
      }\r
      return { r: r, km: km, pace: pace };\r
    }).sort(function (a, b) { return ((b.km === null ? -1 : b.km) - (a.km === null ? -1 : a.km)) || (a.r.order - b.r.order); });\r
  }\r
  function renderLeaderboard() {\r
    var box = $('lb');\r
    if (!box) return;\r
    if (cfgError || !runners.length) { box.hidden = true; return; }\r
    box.hidden = false;\r
    var rows = lbRows(), replaying = viewing && replayT !== null;\r
    var ctx = (viewing || 'live') + ':' + (eventInfo ? eventInfo.id : '');\r
    if (ctx !== lbCtx) { lbCtx = ctx; lbPrev = {}; lbHist = null; }\r
    var cur = {}; rows.forEach(function (x, i) { cur[x.r.id] = i + 1; });\r
    if (!replaying) { // panah naik/turun = dibanding \xB11 menit lalu (tidak berkedip tiap gambar ulang)\r
      var now = Date.now();\r
      if (!lbHist) lbHist = { t: now, ranks: cur };\r
      else if (now - lbHist.t > 60000) { lbPrev = lbHist.ranks; lbHist = { t: now, ranks: cur }; }\r
    } else lbPrev = {};\r
    box.className = lbShut ? 'shut' : '';\r
    box.textContent = '';\r
    var head = el('button', 'lb-head'); head.type = 'button'; head.setAttribute('aria-expanded', lbShut ? 'false' : 'true');\r
    head.appendChild(el('span', 'lb-title', 'Papan peringkat'));\r
    var mode = viewing ? (replaying ? '\u23EA ' + fmtElapsed(replayT - tMin) : 'Hasil akhir') : (hasRunning() ? 'LIVE' : 'Event tidak berjalan');\r
    head.appendChild(el('span', 'lb-mode' + (!viewing && hasRunning() ? ' live' : ''), mode));\r
    head.appendChild(el('span', 'lb-chev'));\r
    head.addEventListener('click', function () { lbShut = !lbShut; try { localStorage.setItem(LBKEY, lbShut ? 'shut' : 'open'); } catch (e) { /* abaikan */ } renderLeaderboard(); });\r
    box.appendChild(head);\r
    var body = el('div', 'lb-body');\r
    var lead = rows[0] && rows[0].km > 0 ? rows[0].km : 0;\r
    rows.forEach(function (x, i) {\r
      var r = x.r, row = el('div', 'lb-row' + (i === 0 && x.km > 0 ? ' p1' : '') + (follow && follow.on && follow.rid === x.r.id ? ' follow' : ''));\r
      var fill = el('span', 'lb-fill'); fill.style.background = r.color; fill.style.width = (lead && x.km ? Math.max(2, Math.round(x.km / lead * 100)) : 0) + '%';\r
      row.appendChild(fill);\r
      var pos = el('div', 'lb-pos', x.km === null ? '\u2013' : String(i + 1));\r
      var was = lbPrev[r.id];\r
      if (x.km !== null && was && was !== i + 1) pos.appendChild(el('span', 'lb-d ' + (was > i + 1 ? 'up' : 'dn'), (was > i + 1 ? '\u25B2' : '\u25BC') + Math.abs(was - (i + 1))));\r
      row.appendChild(pos);\r
      var dot = el('span', 'lb-dot'); dot.style.background = r.color; row.appendChild(dot);\r
      var nm = el('div', 'lb-name', r.name || 'Pelari');\r
      if (!viewing && isStale(r)) nm.appendChild(el('small', null, '\u26A0 diam'));\r
      else if (!viewing && r.status === 'ended') nm.appendChild(el('small', null, 'selesai'));\r
      row.appendChild(nm);\r
      var kmEl = el('div', 'lb-km', x.km === null ? '\u2013' : x.km.toFixed(2) + ' km');\r
      if (x.km !== null && i > 0 && lead) { var g = fmtGapKm(lead - x.km); if (g) kmEl.appendChild(el('span', null, g)); }\r
      row.appendChild(kmEl);\r
      var pc = el('div', 'lb-pace', x.pace || '\u2013'); pc.appendChild(el('small', null, '/km'));\r
      row.appendChild(pc);\r
      row.addEventListener('click', function () {\r
        var pos2 = replaying ? posAt(r, replayT) : lastOf(r);\r
        if (pos2) map.setView([pos2.lat, pos2.lon], Math.max(map.getZoom(), 15));\r
      });\r
      body.appendChild(row);\r
    });\r
    box.appendChild(body);\r
  }\r
\r
  // ---- Grafik bar pace per km ----\r
  // Tinggi batang = kecepatan (lebih tinggi = lebih cepat), label = pace m:ss /km. Lebih dari 60 km: dikelompokkan, tiap batang = rata-rata beberapa km.\r
  function svgEl(tag, attrs, text) {\r
    var n = document.createElementNS('http://www.w3.org/2000/svg', tag);\r
    for (var k in attrs) n.setAttribute(k, attrs[k]);\r
    if (text !== undefined) n.textContent = text;\r
    return n;\r
  }\r
  function splitsFor(r) { // km yang sudah selesai (saat putar ulang: sampai posisi waktu sekarang)\r
    var s = r.splits || [];\r
    if (viewing && replayT !== null) {\r
      var d = distAt(r, replayT);\r
      if (d === null) return { s: [], off: 0 };\r
      var off = (r.splitEnd || s.length) - s.length;\r
      return { s: s.slice(0, Math.max(0, Math.floor(d / 1000) - off)), off: off };\r
    }\r
    return { s: s, off: (r.splitEnd || s.length) - s.length };\r
  }\r
  function mergeSplits(r) { // sambungkan km baru dari /api/live (pace.laps) ke splits yang dimuat dari /api/tracks\r
    var p = r.pace;\r
    if (!p || !p.laps || !r.splits || r.splitEnd === undefined) return;\r
    var miss = p.lapN - r.splitEnd;\r
    if (miss <= 0) return;\r
    if (miss > p.laps.length) { if (!r.tkAt || Date.now() - r.tkAt > 60000) { r.tkAt = Date.now(); r.needTracks = true; } return; }\r
    r.splits = r.splits.concat(p.laps.slice(p.laps.length - miss));\r
    r.splitEnd = p.lapN;\r
  }\r
  function paceChart(r, mini) {\r
    var sf = splitsFor(r), all = sf.s;\r
    var maxBars = mini ? 24 : 60, g = 1, base = sf.off, seq = all;\r
    if (mini) { seq = all.slice(-maxBars); base += all.length - seq.length; }\r
    else if (all.length > maxBars) g = Math.ceil(all.length / maxBars);\r
    var bars = [];\r
    for (var i = 0; i < seq.length; i += g) {\r
      var items = seq.slice(i, i + g).filter(function (v) { return v >= 120 && v <= 2400; });\r
      bars.push({ v: items.length ? items.reduce(function (a, b) { return a + b; }, 0) / items.length : null, from: base + i + 1, to: base + Math.min(seq.length, i + g) });\r
    }\r
    var vals = bars.filter(function (b) { return b.v !== null; }).map(function (b) { return b.v; });\r
    var W = mini ? 220 : 340, H = mini ? 30 : 118, padT = mini ? 2 : 14, padB = mini ? 2 : 16, padX = 2;\r
    var svg = svgEl('svg', { 'class': 'pchart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', preserveAspectRatio: 'xMinYMid meet' });\r
    if (!vals.length) { return null; }\r
    var fast = Math.min.apply(null, vals), slow = Math.max.apply(null, vals), rng = slow - fast;\r
    var floorP = slow + rng * 0.2 + 10, topP = fast - rng * 0.1 - 3, ph = H - padT - padB;\r
    function hOf(v) { return Math.max(0.08, Math.min(1, (floorP - v) / (floorP - topP))); }\r
    var n = bars.length, slot = (W - padX * 2) / n, gap = slot > 6 ? 2 : slot > 2.5 ? 1 : 0.5, bw = Math.max(0.8, slot - gap);\r
    svg.setAttribute('aria-label', 'Pace per km ' + (r.name || 'pelari') + ': tercepat ' + fmtSec(fast) + ', terlambat ' + fmtSec(slow) + ' per km');\r
    if (!mini) svg.appendChild(svgEl('line', { 'class': 'pc-base', x1: padX, x2: W - padX, y1: H - padB + 0.5, y2: H - padB + 0.5 }));\r
    var every = Math.max(1, Math.ceil(n / 8)), showV = !mini && n <= 14, bestIdx = bars.findIndex(function (b) { return b.v === fast; });\r
    bars.forEach(function (b, k) {\r
      var x = padX + k * slot + gap / 2;\r
      var tip = (b.from === b.to ? 'Km ' + b.from : 'Km ' + b.from + '\u2013' + b.to) + (b.v === null ? ': tidak valid (jeda/GPS)' : ': ' + fmtSec(b.v) + ' /km');\r
      if (b.v === null) { var t0 = svgEl('rect', { x: x, y: H - padB - 2, width: bw, height: 2, fill: r.color, opacity: 0.3 }); t0.appendChild(svgEl('title', {}, tip)); svg.appendChild(t0); return; }\r
      var h = hOf(b.v) * ph, y = H - padB - h;\r
      var rc = svgEl('rect', { x: x, y: y, width: bw, height: h, rx: bw > 5 ? 1.5 : 0, fill: r.color, opacity: k === bestIdx ? 1 : 0.8, 'class': k === bestIdx && !mini ? 'pc-best' : '' });\r
      rc.appendChild(svgEl('title', {}, tip));\r
      svg.appendChild(rc);\r
      if (showV) svg.appendChild(svgEl('text', { 'class': 'pc-v', x: x + bw / 2, y: y - 3, 'text-anchor': 'middle' }, fmtSec(b.v)));\r
      if (!mini && k % every === 0) svg.appendChild(svgEl('text', { 'class': 'pc-t', x: x + bw / 2, y: H - 4, 'text-anchor': 'middle' }, String(b.from)));\r
    });\r
    if (!mini && vals.length > 1) { // garis putus-putus = rata-rata\r
      var avg = vals.reduce(function (a, b) { return a + b; }, 0) / vals.length, ya = H - padB - hOf(avg) * ph;\r
      svg.appendChild(svgEl('line', { 'class': 'pc-avg', x1: padX, x2: W - padX, y1: ya, y2: ya }));\r
    }\r
    svg._info = { fast: fast, slow: slow, avg: vals.reduce(function (a, b) { return a + b; }, 0) / vals.length, bars: bars, g: g, best: bars[bestIdx], worst: bars.filter(function (b) { return b.v === slow; })[0] };\r
    return svg;\r
  }\r
  function fillDetailChart(r) {\r
    var host = r.chartHost;\r
    if (!host) return;\r
    host.textContent = '';\r
    var svg = paceChart(r, false);\r
    if (!svg) { host.appendChild(el('div', 'pc-cap', 'Belum ada kilometer penuh yang selesai.')); return; }\r
    host.appendChild(svg);\r
    var i = svg._info, cap = el('div', 'pc-cap');\r
    function km(b) { return b.from === b.to ? 'km ' + b.from : 'km ' + b.from + '\u2013' + b.to; }\r
    cap.innerHTML = 'Batang lebih tinggi = lebih cepat. Garis putus = rata-rata <b>' + fmtSec(i.avg) + '</b> /km \xB7 tercepat <b>' + fmtSec(i.fast) + '</b> (' + km(i.best) + ') \xB7 terlambat <b>' + fmtSec(i.slow) + '</b> (' + km(i.worst) + ')' +\r
      (i.g > 1 ? '. Tiap batang = rata-rata ' + i.g + ' km.' : '.');\r
    host.appendChild(cap);\r
  }\r
  function fillStrip(r) {\r
    var host = r.stripHost;\r
    if (!host) return;\r
    host.textContent = '';\r
    var svg = paceChart(r, true);\r
    if (svg) { host.hidden = false; host.appendChild(svg); } else host.hidden = true;\r
  }\r
  function refreshCharts() { // putar ulang: perbarui grafik yang sedang tampil tanpa membangun ulang seluruh daftar\r
    runners.forEach(function (r) {\r
      if (r.stripHost && r.stripHost.isConnected) fillStrip(r);\r
      if (r.chartHost && r.chartHost.isConnected) fillDetailChart(r);\r
    });\r
  }\r
\r
  function render() { renderList(); renderOrder(); renderLeaderboard(); renderCps(); }\r
  function renderList() {\r
    var list = $('list');\r
    list.textContent = '';\r
    if (cfgError) { list.appendChild(el('div', 'msg', cfgError)); return; }\r
    if (!runners.length) { list.appendChild(el('div', 'empty', isAdmin ? 'Belum ada pelari. Tempel link live track di atas.' : 'Belum ada pelari yang didaftarkan admin.')); return; }\r
    if (soloId) {\r
      var sb0 = el('div', 'alert', 'Menampilkan satu pelari. ');\r
      var sa = el('a', '', 'Lihat semua pelari'); sa.href = location.pathname + (viewing ? '?event=' + encodeURIComponent(viewing) : '');\r
      sb0.appendChild(sa); list.appendChild(sb0);\r
    }\r
    var hasRoute = !!primaryRoute();\r
    var stale = runners.filter(isStale);\r
    if (stale.length) {\r
      var al = el('div', 'alert', '\u26A0 ' + stale.length + ' pelari tidak mengirim titik > 5 menit: ' +\r
        stale.map(function (r) { return (staleKind(r).sev ? '\u{1F6A8} ' : '') + (r.name || 'Pelari') + ' (' + fmtGap(lastAge(r)) + ')'; }).join(', '));\r
      list.appendChild(al);\r
    }\r
    if (isAdmin && !viewing && activeList.length > 1 && !soloId) list.appendChild(bulkBar());\r
    ranked().forEach(function (r, idx) {\r
      var last = lastOf(r);\r
      var row = el('div', 'runner');\r
      var dot = el('div', 'dot'); dot.style.background = r.color;\r
      var head = el('div');\r
      if (hasRoute || viewing) head.appendChild(el('span', 'rank', '#' + (idx + 1)));\r
      head.appendChild(el('span', 'name', r.name || 'Pelari'));\r
      var st = isStale(r);\r
      var badge = el('span', 'badge ' + r.status, r.status === 'live' ? 'live' : r.status === 'ended' ? 'selesai' : r.status === 'waiting' ? 'menunggu' : r.status === 'unsupported' ? 'tidak didukung' : 'error');\r
      badge.style.marginLeft = '8px'; head.appendChild(badge);\r
      if (r.chk) { var cb = el('span', 'badge waiting', '\u23F3 cek lokasi'); cb.title = 'Diterima otomatis; lokasinya dicek terhadap rute GPX. Di luar rute akan dihapus.'; cb.style.marginLeft = '6px'; head.appendChild(cb); }\r
      if (st) {\r
        var sk = staleKind(r);\r
        var sb = el('span', 'badge stale' + (sk.sev ? ' check' : ''), sk.text);\r
        sb.title = sk.title + ' Titik terakhir diterima ' + fmtTime(last && last.t) + '.';\r
        sb.style.marginLeft = '6px'; head.appendChild(sb);\r
        row.className += ' isstale';\r
      }\r
\r
      var acts = el('div', 'acts');\r
      var maps = ico('\u{1F4CD}', 'Buka lokasi pelari di Google Maps', function () { if (last) window.open(mapsUrl(last), '_blank', 'noopener'); });\r
      if (!last) maps.disabled = true;\r
      acts.appendChild(maps);\r
      acts.appendChild(ico('\u{1F463}', r.trail ? 'Sembunyikan jejak' : 'Tampilkan jejak', function () {\r
        r.trail = !r.trail; trailPref[r.id] = r.trail; saveTrail(); setTrailVisible(r); render();\r
      }, r.trail ? '' : 'off'));\r
      var shb = ico('\u{1F4E4}', 'Bagikan hasil lari (gambar rute, jarak, pace, waktu)', function () { shareRun(r); });\r
      if (r.points.length < 2) shb.disabled = true;\r
      acts.appendChild(shb);\r
      acts.appendChild(ico('\u{1F517}', 'Salin link halaman pelari ini (untuk keluarga)', function () {\r
        var u = location.origin + '/?runner=' + encodeURIComponent(r.id) + (viewing ? '&event=' + encodeURIComponent(viewing) : '');\r
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u).then(function () { toast('Link pelari disalin'); }, function () { prompt('Salin link:', u); });\r
        else prompt('Salin link:', u);\r
      }));\r
      if (isAdmin) {\r
        var cp = el('input', 'cpick'); cp.type = 'color'; cp.value = /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : '#e6194b'; cp.title = 'Warna pelari';\r
        cp.addEventListener('click', function (ev) { ev.stopPropagation(); });\r
        cp.addEventListener('change', function () { adminOp({ op: 'updateRunner', id: r.id, color: cp.value }); });\r
        acts.appendChild(cp);\r
        acts.appendChild(ico('\u270E', 'Ubah nama / link', function () { editRunner(r); }));\r
        acts.appendChild(ico('\u21C4', 'Pindah ke event / kategori lain (data lari sebelumnya ikut)', function () { moveRunner(r); }));\r
        acts.appendChild(ico('\u2715', 'Hapus pelari', function () {\r
          if (confirm('Hapus pelari "' + r.name + '"?')) adminOp({ op: 'removeRunner', id: r.id });\r
        }));\r
      }\r
      if (bulk.on && isAdmin && !viewing) {\r
        var ck = el('input', 'bulkck'); ck.type = 'checkbox'; ck.checked = !!bulk.sel[r.id]; ck.title = 'Pilih untuk dipindah';\r
        ck.addEventListener('click', function (ev) { ev.stopPropagation(); });\r
        ck.addEventListener('change', function () { if (ck.checked) bulk.sel[r.id] = 1; else delete bulk.sel[r.id]; bulkCount(); });\r
        head.insertBefore(ck, head.firstChild);\r
      }\r
      row.appendChild(dot); row.appendChild(head); row.appendChild(acts);\r
\r
      var parts = [];\r
      if (last) {\r
        parts.push((r.km || 0).toFixed(2) + ' km');\r
        parts.push(paceNow(r, last));\r
        var etaC = etaOf(r); if (etaC) parts.push('ETA ' + fmtClock(etaC.t) + ' WIB');\r
        if (r.pace && r.pace.avg) parts.push('rata\xB2 ' + fmtSec(r.pace.avg));\r
        if (r.pace && (r.pace.lapLast || r.pace.lapNow)) parts.push('lap ' + fmtSec(r.pace.lapLast || r.pace.lapNow));\r
        if (last.hr) parts.push(Math.round(last.hr) + ' bpm');\r
        if (last.alt !== null && last.alt !== undefined) parts.push(Math.round(last.alt) + ' m');\r
        if (last.t && !st) parts.push(ago(last.t));\r
      }\r
      if (viewing && r.sum) {\r
        parts = [(r.km || 0).toFixed(2) + ' km'];\r
        if (r.sum.firstT && r.sum.lastT > r.sum.firstT) {\r
          var dur = r.sum.lastT - r.sum.firstT;\r
          parts.push(fmtGap(dur));\r
          if (r.km > 0.05) parts.push(fmtPace(r.km * 1000 / (dur / 1000)));\r
        }\r
      }\r
      var statsEl = el('div', 'stats');\r
      parts.forEach(function (t) { statsEl.appendChild(el('span', 'm', t)); });\r
      if (st) {\r
        var oldEl = el('span', 'old', 'data terakhir ' + fmtGap(lastAge(r)) + ' lalu');\r
                statsEl.appendChild(oldEl);\r
      }\r
      row.appendChild(statsEl);\r
      r.stripHost = el('div', 'pcmini'); r.stripHost.title = 'Pace per km (batang lebih tinggi = lebih cepat)'; row.appendChild(r.stripHost); fillStrip(r);\r
      if (hasRoute && r.prog) {\r
        row.appendChild(el('div', 'progress', r.prog.off > ROUTE_OFF ? 'Di luar rute' :\r
          'Rute: ' + (r.prog.along / 1000).toFixed(2) + ' / ' + (r.prog.total / 1000).toFixed(2) + ' km'));\r
      }\r
      if (r.message && r.status !== 'live') row.appendChild(el('div', 'msg', r.message));\r
      if (r.open) { row.className += ' open'; row.appendChild(buildDetail(r, last)); }\r
      row.addEventListener('click', function () {\r
        r.open = !r.open;\r
        if (last) map.setView([last.lat, last.lon], Math.max(map.getZoom(), 15));\r
        render();\r
      });\r
      list.appendChild(row);\r
    });\r
  }\r
\r
  // GPX hanya untuk event: admin bisa mengubah rute saat event berjalan/terjadwal; event selesai dan arsip hanya-lihat.\r
  function routesEditable() { return isAdmin && !viewing && !!eventInfo && (eventInfo.status === 'running' || eventInfo.status === 'scheduled'); }\r
  function renderRoutes() {\r
    var box = $('gpx-list');\r
    var edit = routesEditable();\r
    $('gpx-admin').hidden = !edit;\r
    var note = $('gpx-note');\r
    note.textContent = viewing ? 'Rute GPX milik event arsip ini (hanya lihat).'\r
      : !eventInfo ? 'GPX diunggah saat membuat event atau lewat Edit event. Buat event dulu; GPX bersifat opsional.'\r
      : !edit && isAdmin ? 'Event sudah selesai; rute tidak bisa diubah.' : '';\r
    note.hidden = !note.textContent;\r
    box.textContent = '';\r
    var list = gpxOn ? routes : routeMeta;\r
    if (!gpxOn) box.appendChild(el('div', 'alert', 'GPX nonaktif: rute tidak tampil di peta dan tidak dipakai mengurutkan pelari.'));\r
    if (!list.length) { box.appendChild(el('div', 'empty', edit ? 'Event ini belum punya rute GPX (opsional). Tambahkan lewat Edit event.' : 'Event ini tidak memakai rute GPX.')); return; }\r
    var pr = gpxOn ? primaryRoute() : null;\r
    list.forEach(function (rt) {\r
      var row = el('div', 'route');\r
      var dot = el('div', 'dot'); dot.style.background = rt.color;\r
      var info = el('div');\r
      var nm = el('span', 'rname', rt.name); nm.addEventListener('click', function () { zoomRoute(rt); });\r
      info.appendChild(nm);\r
      info.appendChild(el('span', 'stats', ' \xB7 ' + (rt.km ? rt.km.toFixed(2) + ' km' : '-')));\r
      if (pr && pr.id === rt.id) info.appendChild(el('span', 'tag', '  \u2605 acuan urutan'));\r
      row.appendChild(dot); row.appendChild(info);\r
      var acts = el('div', 'acts');\r
      acts.appendChild(ico('\u{1F50D}', 'Lihat rute di peta', function () { zoomRoute(rt); }));\r
      if (edit) {\r
        acts.appendChild(ico('\u2605', 'Jadikan acuan urutan pelari', function () { adminOp({ op: 'setPrimary', id: rt.id }); }));\r
        acts.appendChild(ico('\u2715', 'Hapus rute', function () { if (confirm('Hapus rute "' + rt.name + '"?')) adminOp({ op: 'removeRoute', id: rt.id }); }));\r
      }\r
      row.appendChild(acts);\r
      box.appendChild(row);\r
    });\r
  }\r
  function zoomRoute(rt) {\r
    if (!rt.segs) return;\r
    var b = []; rt.segs.forEach(function (s) { s.forEach(function (p) { b.push(p); }); });\r
    autoFit = false;\r
    map.fitBounds(b, { padding: [40, 40] });\r
  }\r
\r
  // ---- Konfigurasi dari server (pelari + rute) ----\r
  var cfgError = '', gpxOpened = false;\r
  function syncRunners(list) {\r
    if (soloId) list = list.filter(function (c) { return c.id === soloId; });\r
    var byId = {}; runners.forEach(function (r) { byId[r.id] = r; });\r
    var seen = {}, next = [];\r
    list.forEach(function (c, i) {\r
      seen[c.id] = 1;\r
      var r = byId[c.id];\r
      if (!r) {\r
        r = { id: c.id, points: [], status: 'waiting', message: '', km: 0, trail: trailPref[c.id] !== false, needTracks: true };\r
      }\r
      var recolor = r.color && r.color !== c.color, rename = r.name !== undefined && r.name !== c.name;\r
      r.name = c.name; r.color = c.color; r.url = c.url || ''; r.order = i; r.chk = !!c.chk; r.moves = c.moves || [];\r
      if (recolor) { if (r.line) r.line.setStyle({ color: r.color }); r.drawKey = null; }\r
      if (r.marker && (recolor || rename)) { r.marker.setIcon(makeIcon(r)); r.marker.setTooltipContent(r.name || 'Pelari'); }\r
      if (recolor || rename) draw(r);\r
      next.push(r);\r
    });\r
    runners.forEach(function (r) { if (!seen[r.id]) eraseRunner(r); });\r
    runners = next;\r
  }\r
  var zoomRouteId = null; // rute yang baru diunggah: zoom ke sana setelah titiknya termuat\r
  function syncRoutes(meta, primary) {\r
    primaryId = primary;\r
    var keep = {}; meta.forEach(function (m) { keep[m.id] = 1; });\r
    routes = routes.filter(function (rt) { if (keep[rt.id]) return true; if (rt.layer) map.removeLayer(rt.layer); return false; });\r
    var byId = {}; routes.forEach(function (rt) { byId[rt.id] = rt; });\r
    routes = meta.map(function (m) {\r
      var rt = byId[m.id] || { id: m.id };\r
      var recolor = rt.color && rt.color !== m.color;\r
      rt.name = m.name; rt.km = m.km; rt.color = m.color;\r
      if (recolor && rt.segs) drawRoute(rt);\r
      if (!rt.segs && !rt.loading) {\r
        rt.loading = true;\r
        api('/api/route?id=' + encodeURIComponent(rt.id)).then(function (d) {\r
          rt.segs = d.segs; rt.wpts = d.wpts || [];\r
          drawRoute(rt); runners.forEach(function (r) { r.progKey = null; }); try { setCps(cpList); } catch (e) { /* abaikan */ }\r
          if (zoomRouteId === rt.id) { zoomRouteId = null; zoomRoute(rt); }\r
          else if (autoFit && !runners.some(function (r) { return r.points.length; })) fitAll();\r
          render(); renderRoutes();\r
        }).catch(function () { /* dicoba lagi pada polling berikutnya */ }).then(function () { rt.loading = false; });\r
      }\r
      return rt;\r
    });\r
  }\r
  async function loadConfig() {\r
    if (cfgLoading) return;\r
    cfgLoading = true;\r
    try {\r
      var d = await api('/api/config');\r
      if (d.cfgVer) cfgVer = Math.max(cfgVer, d.cfgVer);\r
      cfgError = '';\r
      isAdmin = !!d.admin;\r
      if (auth.token && !isAdmin) { auth = { token: '', exp: 0 }; saveAuth(); }\r
      corosFast = !!d.corosFast;\r
      if (d.interval && d.interval !== serverInterval) { serverInterval = d.interval; schedule(); } else if (effInterval() !== curEff) schedule();\r
      $('interval').value = String(serverInterval);\r
      activeList = d.active || []; eventList = d.events || []; evRoutesMap = d.evRoutes || {}; autoEventId = d.autoEventId || '';\r
      if (soloId && !soloSet && !viewing) { // halaman satu pelari: tampilkan event milik pelari itu\r
        soloSet = true;\r
        var sr = (d.runners || []).filter(function (q) { return q.id === soloId; })[0];\r
        if (sr && sr.eventId && activeList.some(function (e) { return e.id === sr.eventId; })) { selEventId = sr.eventId; saveSel(); }\r
        else if (!sr) toast('Pelari tidak ditemukan atau event sudah selesai. Buka dari "Event lalu".');\r
      }\r
      pickSel();\r
      renderMailScript(!!d.emailScript, d.emailScriptSeen || 0, !!d.emailManual);\r
      (function (w) { // peringatan keamanan: secret belum diisi di Cloudflare (hanya admin menerima daftar ini)\r
        var sw = $('secwarn'); if (!sw) return;\r
        w = (isAdmin && d.secWarn) || [];\r
        sw.hidden = !w.length;\r
        sw.textContent = w.length ? '\u{1F512} Keamanan: secret ' + w.join(' dan ') + ' belum diisi di Cloudflare (Settings \u2192 Variables and Secrets). ' + (w.indexOf('ADMIN_PASSWORD') >= 0 ? 'Login masih memakai password lama berbasis jam yang mudah ditebak.' : 'Token login belum dilindungi kunci rahasia.') : '';\r
      })();\r
      renderPending(d.pending || []);\r
      renderQlog(d.qlog || []);\r
      gpxOn = d.useGpx !== false;\r
      $('gpx-use').checked = gpxOn;\r
      if (!viewing) {\r
        var curId = eventInfo ? eventInfo.id : null, er = (curId && evRoutesMap[curId]) || { routes: [], primary: null };\r
        routeMeta = er.routes || [];\r
        syncRunners((d.runners || []).filter(function (r) { return (r.eventId || null) === curId; }));\r
        syncRoutes(gpxOn ? routeMeta : [], gpxOn ? (er.primary || null) : null);\r
      }\r
      adminLoaded = true; updateAuthUI(); renderEvent(); render(); renderRoutes();\r
      if (routes.length && !gpxOpened) { gpxOpened = true; $('gpx').open = true; }\r
      if (!viewing) await pollLive();\r
    } catch (e) {\r
      cfgError = 'Tidak bisa memuat daftar pelari: ' + e.message;\r
      render();\r
    } finally { cfgLoading = false; }\r
  }\r
  var QLOG_ICON = { masuk: '\u{1F4E5}', duplikat: '\u267B\uFE0F', terima: '\u2705', auto: '\u{1F916}', tolak: '\u26D4', tunda: '\u23F8', pindah: '\u{1F500}', pangkas: '\u{1F9F9}', event: '\u{1F3C1}' };\r
  function renderQlog(items) {\r
    var box = $('qlog-list');\r
    if (!box) return;\r
    var sig = items.length ? items[0].t + ':' + items.length : '';\r
    if (box.dataset.sig === sig) return;\r
    box.dataset.sig = sig;\r
    box.textContent = '';\r
    if (!items.length) { box.appendChild(el('div', 'empty', 'Belum ada aktivitas antrean.')); return; }\r
    items.forEach(function (l) {\r
      box.appendChild(el('div', '', fmtTime(l.t) + ' ' + (QLOG_ICON[l.k] || '\u2022') + ' ' + l.m));\r
    });\r
  }\r
  var mailOn = false;\r
  function renderMailScript(on, seen, manual) {\r
    mailOn = on;\r
    var b = $('mail-btn');\r
    if (b) { b.textContent = on ? 'Matikan script' : 'Nyalakan script'; b.classList.toggle('primary', !on); }\r
    $('mail-badge').textContent = on ? '\xB7 script aktif' : '\xB7 script mati';\r
    var why = manual ? 'Diatur manual; kembali otomatis saat event berikutnya mulai atau selesai.'\r
      : on ? 'Otomatis: menyala selama ada event berjalan.' : 'Otomatis: mati karena tidak ada event berjalan; menyala sendiri saat event dimulai.';\r
    $('mail-info').textContent = why + (on ? (seen ? ' Terakhir dihubungi script: ' + fmtTime(seen) + '.' : ' Menunggu script Google menghubungi server (maks. 1 menit).') : '');\r
  }\r
  var pendOpened = false;\r
  function renderPending(items) {\r
    $('pend-n').textContent = items.length;\r
    var box = $('pend-list');\r
    // jangan bangun ulang saat admin sedang mengetik nama / memilih event di antrean\r
    var evSig = activeList.map(function (e) { return e.id + e.name + e.status; }).join('|') + '#' + (eventInfo ? eventInfo.id : '');\r
    var sig = evSig + JSON.stringify(items.map(function (p) { return [p.id, JSON.stringify(p.dups || {}), p.why || '', p.named === false, JSON.stringify(p.cand || [])]; }));\r
    if (box.dataset.sig === sig) return;\r
    box.dataset.sig = sig;\r
    box.textContent = '';\r
    if (!items.length) { box.appendChild(el('div', 'empty', 'Tidak ada link yang menunggu konfirmasi.')); return; }\r
    if (!pendOpened) { pendOpened = true; $('pend').open = true; }\r
    items.forEach(function (p) {\r
      var card = el('div', 'detail');\r
      card.appendChild(el('div', '', (p.platform === 'coros' ? 'COROS' : 'Garmin') + ' \xB7 ' + (p.email || '-') + ' \xB7 ' + fmtTime(Date.parse(p.receivedAt))));\r
      if (p.subject) card.appendChild(el('div', 'stats', p.subject));\r
      if (p.why) card.appendChild(el('div', 'stats', 'Menunggu admin: ' + p.why + '.'));\r
      var warn = el('div', 'alert'); card.appendChild(warn);\r
      var nm = document.createElement('input');\r
      nm.value = p.name; nm.maxLength = 60; nm.style.width = '100%'; nm.style.margin = '6px 0';\r
      card.appendChild(nm);\r
      // Pilih event tujuan (permintaan ini hanya masuk ke SATU event), atau buat event baru saat itu juga.\r
      if (p.cand && p.cand.length) { // event lanjutan: saran kategori, satu ketuk untuk menerima\r
        card.appendChild(el('div', 'stats', 'Saran kategori:'));\r
        var sg = el('div', 'row'); sg.style.margin = '0 0 6px';\r
        p.cand.forEach(function (id) {\r
          var ce = activeList.filter(function (e) { return e.id === id; })[0]; if (!ce) return;\r
          var cb = el('button', '', 'Masuk ' + (ce.cat || ce.name)); cb.type = 'button';\r
          cb.addEventListener('click', function () { adminOp({ op: 'approvePending', id: p.id, name: nm.value, color: randomColor(), eventId: id }); });\r
          sg.appendChild(cb);\r
        });\r
        card.appendChild(sg);\r
      }\r
      card.appendChild(el('div', 'stats', 'Masukkan ke event:'));\r
      var evSelEl = document.createElement('select');\r
      evSelEl.style.margin = '0 0 6px'; evSelEl.style.maxWidth = '100%';\r
      activeList.forEach(function (e) { var o = el('option', null, (e.status === 'running' ? '\u25CF ' : '\u23F1 ') + e.name); o.value = e.id; evSelEl.appendChild(o); });\r
      var onew = el('option', null, '\uFF0B Event baru\u2026'); onew.value = '__new__'; evSelEl.appendChild(onew);\r
      evSelEl.value = (p.cand && p.cand.length && activeList.some(function (e) { return e.id === p.cand[0]; })) ? p.cand[0] : (eventInfo ? eventInfo.id : '__new__');\r
      card.appendChild(evSelEl);\r
      var newEv = document.createElement('input');\r
      newEv.placeholder = 'Nama event baru (langsung dimulai)'; newEv.maxLength = 60; newEv.style.width = '100%'; newEv.style.margin = '0 0 6px';\r
      card.appendChild(newEv);\r
      var row = el('div', 'row'); row.style.margin = '0';\r
      var ok = el('button', 'primary', 'Terima'), no = el('button', '', 'Tolak');\r
      ok.type = no.type = 'button';\r
      ok.addEventListener('click', function () {\r
        var body = { op: 'approvePending', id: p.id, name: nm.value, color: randomColor() };\r
        if (evSelEl.value === '__new__') {\r
          if (!newEv.value.trim()) { toast('Isi nama event baru dulu'); newEv.focus(); return; }\r
          body.newEventName = newEv.value.trim();\r
        } else body.eventId = evSelEl.value;\r
        adminOp(body);\r
      });\r
      no.addEventListener('click', function () { if (confirm('Tolak link dari "' + p.name + '"?')) adminOp({ op: 'rejectPending', id: p.id }); });\r
      row.appendChild(ok);\r
      var repSlot = el('span'); row.appendChild(repSlot);\r
      row.appendChild(no); card.appendChild(row);\r
      function refresh() { // nama mirip dihitung per event: pelari bernama sama di event lain tidak dianggap duplikat\r
        newEv.hidden = evSelEl.value !== '__new__';\r
        var d = (p.dups || {})[evSelEl.value];\r
        warn.textContent = ''; repSlot.textContent = '';\r
        warn.hidden = true;\r
        if (d) {\r
          warn.hidden = false; warn.textContent = '\u26A0 Nama mirip pelari "' + d.name + '" di event ini: perlu keputusan manual (pelari baru, atau ganti link pelari itu).';\r
          var rep = el('button', '', 'Ganti link ' + d.name); rep.type = 'button';\r
          rep.addEventListener('click', function () { if (confirm('Ganti link "' + d.name + '" dengan link baru ini? Jejak lama tetap tersimpan.')) adminOp({ op: 'approvePending', id: p.id, replaceId: d.id }); });\r
          repSlot.appendChild(rep);\r
        } else if (p.named === false) { warn.hidden = false; warn.textContent = '\u26A0 Nama tidak dikenali dari email: isi namanya lalu Terima.'; }\r
      }\r
      evSelEl.addEventListener('change', refresh);\r
      refresh();\r
      box.appendChild(card);\r
    });\r
  }\r
  var EVOPS = { addRunner: 1, importRunners: 1, addRoute: 1, removeRoute: 1, setPrimary: 1, endEvent: 1 }; // operasi yang menyasar event yang sedang ditampilkan\r
  async function adminOp(body) {\r
    try {\r
      if (EVOPS[body.op] && body.eventId === undefined && eventInfo) body.eventId = eventInfo.id;\r
      var res = await api('/api/admin', body);\r
      if (res && ((body.op === 'startEvent' && res.id) || (body.op === 'approvePending' && body.newEventName && res.eventId))) { selEventId = res.id || res.eventId; saveSel(); autoFitDone = false; } // tampilkan event yang baru dibuat\r
      await loadConfig();\r
      return res;\r
    } catch (e) { toast(e.message); return null; }\r
  }\r
  function pointAtKm(rt, km) { // koordinat pada jarak km di sepanjang rute (jarak diskalakan ke km resmi GPX, sama dengan progressOn)\r
    var f = routeIndex(rt), sc = rt.km > 0 && f.total > 0 ? (rt.km * 1000) / f.total : 1, d = Math.max(0, Math.min(f.total, (km * 1000) / sc));\r
    for (var i = 1; i < f.pts.length; i++) if (f.cum[i] >= d) {\r
      var a = f.pts[i - 1], b = f.pts[i], span = f.cum[i] - f.cum[i - 1], t = span > 0 ? (d - f.cum[i - 1]) / span : 0;\r
      return { lat: a[0] + (b[0] - a[0]) * t, lon: a[1] + (b[1] - a[1]) * t };\r
    }\r
    var l = f.pts[f.pts.length - 1]; return { lat: l[0], lon: l[1] };\r
  }\r
  function routeKmTotal(rt) { return rt.km > 0 ? rt.km : routeIndex(rt).total / 1000; }\r
  var cpPreview = null, lastPickAt = 0;\r
  function setPreview(p) {\r
    if (cpPreview) { map.removeLayer(cpPreview); cpPreview = null; }\r
    if (p) cpPreview = L.circleMarker([p.lat, p.lon], { radius: 11, color: '#fff', weight: 3, fillColor: '#16a34a', fillOpacity: .9, interactive: false }).addTo(map);\r
  }\r
  function fillPos(p, km) {\r
    $('cp-lat').value = p.lat.toFixed(5); $('cp-lon').value = p.lon.toFixed(5);\r
    if (km !== undefined) $('cp-km').value = km.toFixed(2).replace(/\\.?0+$/, '');\r
    setPreview(p);\r
  }\r
  function renderCps() {\r
    var box = $('cps'); if (!box) return;\r
    var edit = routesEditable(), rt = primaryRoute();\r
    box.hidden = !(cpList.length || edit);\r
    $('cps-n').textContent = cpList.length ? '\xB7 ' + cpList.length : '';\r
    $('cps-admin').hidden = !edit;\r
    var wps = rt && rt.wpts ? rt.wpts.length : 0;\r
    var sig = JSON.stringify(cpList) + (edit ? 'e' : '') + (cpPick || '') + (rt ? rt.id + ':' + wps : '');\r
    if (box.dataset.sig === sig) return;\r
    box.dataset.sig = sig;\r
    var nTim = cpList.filter(isTiming).length;\r
    $('cps-note').textContent = cpList.length ? (nTim ? 'Waktu lewat tercatat saat pelari pertama kali masuk radius 120 m dari checkpoint waktu. ' : '') + 'Waypoint (air, makan, toilet, dst.) hanya penanda di peta dan profil elevasi.' : (edit ? 'Belum ada titik. Tambahkan checkpoint waktu atau waypoint (jenis + nama + lokasi di jalur GPX).' : '');\r
    $('cp-routebox').hidden = !rt; $('cp-norte').hidden = !!rt;\r
    if (rt) $('cp-rtname').textContent = '\xB7 ' + (rt.name || 'rute') + ' (0\u2013' + routeKmTotal(rt).toFixed(1) + ' km)';\r
    var imp = $('cp-import'); imp.hidden = !(rt && wps); if (wps) imp.textContent = 'Impor ' + wps + ' waypoint dari GPX';\r
    var lst = $('cps-list'); lst.textContent = '';\r
    var order = cpList.slice().sort(function (a, b) { var ka = cpKm(a), kb = cpKm(b); return (ka === null || ka === undefined ? 1e12 : ka) - (kb === null || kb === undefined ? 1e12 : kb); });\r
    order.forEach(function (c) {\r
      var ty = cpTypeOf(c), km = cpKm(c), row = el('div', 'cprow');\r
      var nm = el('span', 'cpn', ty.icon + ' ' + c.name);\r
      if (km !== null && km !== undefined) nm.appendChild(el('small', null, ' km ' + (km / 1000).toFixed(1)));\r
      row.appendChild(nm);\r
      row.appendChild(el('span', 'cpb', isTiming(c) ? (c.cutoff ? 'batas ' + fmtClock(c.cutoff) + ' WIB' : 'waktu \xB7 tanpa batas') : ty.label));\r
      if (edit) {\r
        var x = el('button', 'cpx', '\u2715'); x.type = 'button'; x.title = 'Hapus titik';\r
        x.addEventListener('click', function () { if (confirm('Hapus "' + c.name + '"?')) saveCps(cpList.filter(function (q) { return q.id !== c.id; })); });\r
        row.appendChild(x);\r
      } else row.appendChild(el('span'));\r
      lst.appendChild(row);\r
    });\r
    document.body.classList.toggle('picking', !!cpPick); // saat memilih titik, menu disembunyikan sementara agar peta bisa diklik\r
    $('cp-pick').classList.toggle('primary', cpPick === 'free'); $('cp-pickr').classList.toggle('primary', cpPick === 'route');\r
  }\r
  async function saveCps(items) {\r
    items = items.map(function (c) { return { id: c.id, name: c.name, lat: c.lat, lon: c.lon, cutoff: c.cutoff || 0, type: c.type || 'cp', timing: c.timing !== false }; }); // tanpa field cache klien\r
    var res = await adminOp({ op: 'setCheckpoints', items: items });\r
    if (res && res.ok) { liveEventId = null; try { pollLive(); } catch (e) { /* menyusul */ } }\r
    return res;\r
  }\r
  (function () { // isian jenis titik + info padanan simbol Garmin / COROS\r
    var sel = $('cp-type');\r
    CP_TYPES.forEach(function (t) { var o = el('option', null, t.icon + ' ' + t.label); o.value = t.id; sel.appendChild(o); });\r
    function info() {\r
      var t = CP_TYPES.filter(function (q) { return q.id === sel.value; })[0] || CP_TYPES[0];\r
      $('cp-typeinfo').textContent = t.timing ? 'Titik timing: waktu lewat tiap pelari dicatat dan tampil di Splits.' : 'Garmin: ' + t.garmin + ' \xB7 COROS: ' + t.coros;\r
      $('cp-timing').checked = !!t.timing; $('cp-cutwrap').hidden = !t.timing;\r
    }\r
    sel.addEventListener('change', info); info();\r
    $('cp-timing').addEventListener('change', function () { $('cp-cutwrap').hidden = !this.checked; });\r
  })();\r
  $('cp-pick').addEventListener('click', function () { cpPick = cpPick === 'free' ? false : 'free'; if (cpPick) toast('Klik titik di peta untuk mengisi lokasi'); $('cps').dataset.sig = ''; renderCps(); });\r
  $('cp-pickr').addEventListener('click', function () { cpPick = cpPick === 'route' ? false : 'route'; if (cpPick) toast('Klik di dekat jalur GPX: titik akan menempel ke jalur'); $('cps').dataset.sig = ''; renderCps(); });\r
  function kmGo() {\r
    var rt = primaryRoute(); if (!rt) { toast('Belum ada rute GPX'); return; }\r
    var km = parseFloat(String($('cp-km').value).replace(',', '.')), tot = routeKmTotal(rt);\r
    if (!isFinite(km) || km < 0 || km > tot + 0.001) { toast('Isi kilometer 0 sampai ' + tot.toFixed(1)); return; }\r
    fillPos(pointAtKm(rt, km), km);\r
  }\r
  $('cp-km-go').addEventListener('click', kmGo);\r
  $('cp-km').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); kmGo(); } });\r
  map.on('click', function (e) {\r
    if (!cpPick) return;\r
    var mode = cpPick; cpPick = false; lastPickAt = Date.now();\r
    if (mode === 'route') {\r
      var rt = primaryRoute();\r
      if (!rt) { toast('Belum ada rute GPX'); }\r
      else {\r
        var pr = progressOn(rt, e.latlng.lat, e.latlng.lng);\r
        if (pr.off > 400) toast('Terlalu jauh dari jalur GPX (' + Math.round(pr.off) + ' m). Klik lebih dekat.');\r
        else fillPos(pointAtKm(rt, pr.along / 1000), pr.along / 1000);\r
      }\r
    } else { $('cp-lat').value = e.latlng.lat.toFixed(5); $('cp-lon').value = e.latlng.lng.toFixed(5); $('cp-km').value = ''; setPreview({ lat: e.latlng.lat, lon: e.latlng.lng }); }\r
    $('cps').dataset.sig = ''; renderCps();\r
  });\r
  $('cp-add').addEventListener('click', async function () {\r
    var lat = parseFloat($('cp-lat').value), lon = parseFloat($('cp-lon').value);\r
    if (!isFinite(lat) || !isFinite(lon)) { toast('Isi lokasi: kilometer di jalur, klik di jalur/peta, atau Lat/Lon'); return; }\r
    var ty = $('cp-type').value, timing = $('cp-timing').checked, cut = $('cp-cut').value;\r
    var tdef = CP_TYPES.filter(function (q) { return q.id === ty; })[0] || CP_TYPES[0];\r
    var item = { name: $('cp-name').value.trim() || (tdef.label + ' ' + (cpList.length + 1)), lat: lat, lon: lon, type: ty, timing: timing, cutoff: timing && cut ? wibInputMs(cut) : 0 };\r
    var res = await saveCps(cpList.concat([item]));\r
    if (res && res.ok) { $('cp-name').value = ''; $('cp-lat').value = ''; $('cp-lon').value = ''; $('cp-km').value = ''; $('cp-cut').value = ''; setPreview(null); }\r
  });\r
  $('cp-import').addEventListener('click', async function () { // waypoint di berkas GPX -> titik (jenis ditebak dari simbol/nama), tidak mencatat waktu\r
    var rt = primaryRoute(); if (!rt || !rt.wpts || !rt.wpts.length) return;\r
    var add = [];\r
    rt.wpts.forEach(function (w) {\r
      if (cpList.concat(add).some(function (c) { return hav(c, w) < 30; })) return;\r
      add.push({ name: (w.name || '').trim() || 'Waypoint ' + (cpList.length + add.length + 1), lat: w.lat, lon: w.lon, type: guessType(w.sym, w.name), timing: false, cutoff: 0 });\r
    });\r
    if (!add.length) { toast('Semua waypoint GPX sudah ada'); return; }\r
    var res = await saveCps(cpList.concat(add));\r
    if (res && res.ok) toast(add.length + ' waypoint diimpor (jenis ditebak dari simbol/nama; cek daftar)');\r
  });\r
  var bulkCountEl = null;\r
  function bulkCount() { if (bulkCountEl) bulkCountEl.textContent = Object.keys(bulk.sel).length + ' dipilih'; }\r
  function bulkBar() {\r
    var bar = el('div', 'bulkbar');\r
    if (!bulk.on) {\r
      var b0 = el('button', '', '\u2611 Pindah banyak pelari'); b0.type = 'button';\r
      b0.addEventListener('click', function () { bulk.on = true; bulk.sel = {}; render(); });\r
      bar.appendChild(b0); return bar;\r
    }\r
    var cur = eventInfo ? eventInfo.id : '';\r
    var opts = activeList.filter(function (e) { return e.id !== cur; });\r
    var sel = el('select'); sel.title = 'Event tujuan';\r
    opts.forEach(function (e) { var o = el('option', '', e.name); o.value = e.id; sel.appendChild(o); });\r
    if (bulk.to && opts.some(function (e) { return e.id === bulk.to; })) sel.value = bulk.to; else bulk.to = sel.value;\r
    sel.addEventListener('change', function () { bulk.to = sel.value; });\r
    bulkCountEl = el('span', '', ''); bar.appendChild(bulkCountEl); bulkCount();\r
    var all = el('button', '', 'Semua'); all.type = 'button';\r
    all.addEventListener('click', function () { runners.forEach(function (r) { bulk.sel[r.id] = 1; }); render(); });\r
    var go = el('button', 'primary', 'Pindahkan'); go.type = 'button';\r
    go.addEventListener('click', async function () {\r
      var ids = Object.keys(bulk.sel);\r
      if (!ids.length) { toast('Pilih pelari dulu'); return; }\r
      var to = activeList.filter(function (e) { return e.id === sel.value; })[0];\r
      if (!to || !confirm('Pindahkan ' + ids.length + ' pelari ke "' + to.name + '"? Data lari sebelumnya ikut.')) return;\r
      var res = await adminOp({ op: 'moveRunner', ids: ids, toEventId: to.id });\r
      if (res && res.ok) { toast(res.count + ' pelari dipindah ke "' + res.to + '"' + (res.failed && res.failed.length ? ' (gagal: ' + res.failed.join('; ') + ')' : '')); bulk.on = false; bulk.sel = {}; liveEventId = null; try { pollLive(); } catch (e) { /* menyusul */ } }\r
    });\r
    var cn = el('button', '', 'Batal'); cn.type = 'button';\r
    cn.addEventListener('click', function () { bulk.on = false; bulk.sel = {}; render(); });\r
    [sel, all, go, cn].forEach(function (x) { bar.appendChild(x); });\r
    return bar;\r
  }\r
  // Pindah pelari ke event/kategori lain tanpa kehilangan data lari yang sudah berjalan (server memindahkan jejak, jarak, pace).\r
  async function moveRunner(r) {\r
    var cur = r.eventId || (eventInfo && eventInfo.id) || '';\r
    var opts = (activeList || []).filter(function (e) { return e.id !== cur && (e.status === 'running' || e.status === 'scheduled'); });\r
    if (!opts.length) { toast('Tidak ada event/kategori lain yang aktif. Buat event tujuan dulu.'); return; }\r
    var msg = 'Pindahkan "' + (r.name || 'Pelari') + '" ke:\\n' + opts.map(function (e, i) { return (i + 1) + '. ' + e.name + (e.status === 'scheduled' ? ' (terjadwal ' + fmtDT(e.startAt) + ')' : ''); }).join('\\n') + '\\n\\nKetik nomor tujuan. Data lari sebelumnya ikut dipindah.';\r
    var ans = prompt(msg, opts.length === 1 ? '1' : '');\r
    if (ans === null) return;\r
    var to = opts[parseInt(ans, 10) - 1];\r
    if (!to) { toast('Nomor tidak valid'); return; }\r
    var res = await adminOp({ op: 'moveRunner', id: r.id, toEventId: to.id });\r
    if (res && res.ok) { toast('Dipindah ke "' + res.to + '" (' + res.moved + ' titik ikut)'); try { liveEventId = null; pollLive(); } catch (e) { /* polling berikutnya menyusul */ } }\r
  }\r
  function editRunner(r) {\r
    var name = prompt('Nama pelari:', r.name);\r
    if (name === null) return;\r
    var url = prompt('Link live track (kosongkan = tidak diubah):', r.url || '');\r
    var body = { op: 'updateRunner', id: r.id, name: name };\r
    if (url && url.trim() && url.trim() !== r.url) body.url = url.trim();\r
    adminOp(body);\r
  }\r
\r
  function updateAuthUI() {\r
    $('who').textContent = isAdmin ? 'Mode admin' : 'Tamu (hanya melihat)';\r
    $('logout').hidden = !isAdmin;\r
    pushUI();\r
    $('authbox').hidden = !isAdmin;            // tamu tidak melihat apa pun soal login\r
    $('login').hidden = !(ON_ADMIN_PATH && !isAdmin); // form login hanya terbuka di /admin atau /login\r
    if (ON_ADMIN_PATH && isAdmin && adminLoaded) location.replace('/');\r
    $('add').hidden = !isAdmin;\r
    $('io').hidden = !isAdmin;\r
    $('pend').hidden = !isAdmin;\r
    $('gpx-admin').hidden = !routesEditable();\r
    $('interval-wrap').hidden = !isAdmin;\r
    $('pause').hidden = !isAdmin;\r
    $('gpx').hidden = !isAdmin;\r
    $('stale-wrap').hidden = !isAdmin;\r
    if (!isAdmin && paused) { paused = false; $('pause').textContent = 'Jeda'; }\r
  }\r
\r
  // ---- Isi respons mentah dari Garmin/COROS dibaca di sini (browser), bukan di Worker ----\r
  // ---- Data dari server (server yang mengambil dari Garmin/COROS; browser hanya membaca) ----\r
  var liveEventId = null, tracksLoading = false;\r
  async function loadTracks(eid) {\r
    if (tracksLoading) return;\r
    tracksLoading = true;\r
    try {\r
      var d = await api('/api/tracks' + (eid ? '?event=' + encodeURIComponent(eid) : ''));\r
      var tr = d.tracks || {};\r
      runners.forEach(function (r) {\r
        var a = tr[r.id] || [];\r
        r.points = a.map(function (q) { return { t: q[0] * 1000, lat: q[1], lon: q[2] }; });\r
        r.drawKey = null;\r
        var sp = (d.splits || {})[r.id];\r
        r.splits = sp ? sp.l : []; r.splitEnd = sp ? sp.e : 0; r.elev = sp && typeof sp.g === 'number' ? sp.g : null; r.elevEst = !!(sp && sp.ge);\r
      });\r
      liveEventId = d.event ? d.event.id : null;\r
      setCps(d.cps || []);\r
      return d;\r
    } catch (e) { toast('Gagal memuat jejak: ' + e.message); }\r
    finally { tracksLoading = false; }\r
  }\r
  async function pollLive() {\r
    if (viewing) return;\r
    try {\r
      var d = await api('/api/live');\r
      if (d.cfgVer && d.cfgVer > cfgVer) loadConfig(); // ada perubahan di server: baru sekarang config diambil\r
      var prevSel = selEventId;\r
      activeList = d.events || activeList; pickSel();\r
      if (selEventId !== prevSel) { liveEventId = '__none__'; autoFitDone = false; await loadConfig(); return; } // event yang ditampilkan berakhir/berganti\r
      var evId = eventInfo ? eventInfo.id : null;\r
      if (evId !== liveEventId || runners.some(function (r) { return r.needTracks; })) { await loadTracks(evId); runners.forEach(function (r) { r.needTracks = false; }); }\r
      var rs = d.runners || {};\r
      runners.forEach(function (r) {\r
        var x = rs[r.id];\r
        if (!x) { r.status = 'waiting'; r.message = eventInfo ? 'Menunggu data pertama' : 'Belum ada event berjalan'; r.last = null; return; }\r
        r.status = x.status; r.message = x.message || ''; r.src = x.src; r.note = x.note || '';\r
        r.fetchedAt = x.fetchedAt; r.count = x.count; r.km = x.km || 0; r.last = x.last; r.pace = x.pace || null; r.cp = x.cp || {};\r
        if (x.last) pushPoint(r, x.last);\r
        mergeSplits(r);\r
        draw(r);\r
      });\r
      if (effInterval() !== curEff) schedule();\r
      var had = autoFitDone;\r
      render(); renderEvent();\r
      if (tvMode && !tvStarted && runners.length) { tvStarted = true; follow.on = true; follow.rid = null; followTick = Date.now(); followStep(true); followUI(); renderLeaderboard(); }\r
      if (autoFit && !had && runners.some(function (r) { return r.points.length; })) { autoFitDone = true; fitAll(); }\r
    } catch (e) {\r
      runners.forEach(function (r) { if (r.status === 'live') { r.message = 'Tidak bisa menghubungi server'; } });\r
    }\r
  }\r
  var autoFitDone = false, tvStarted = false;\r
\r
  function schedule() {\r
    clearInterval(timer);\r
    curEff = effInterval();\r
    timer = setInterval(function () {\r
      if (!noIdle && !idle && Date.now() - lastAct > IDLE_MS) { idle = true; toast('Pembaruan otomatis dihentikan (tidak ada aktivitas). Sentuh layar untuk melanjutkan.'); }\r
      if (!paused && !document.hidden && !viewing && !idle) pollLive();\r
    }, curEff * 1000);\r
  }\r
  function touchAct() { // interaksi pengguna: lanjutkan polling bila sempat berhenti\r
    lastAct = Date.now();\r
    if (idle) { idle = false; pollLive(); loadConfig(); }\r
  }\r
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'focus'].forEach(function (ev) { window.addEventListener(ev, touchAct, { passive: true }); });\r
  document.addEventListener('visibilitychange', function () { if (!document.hidden) touchAct(); });\r
\r
  // ---- Event & arsip ----\r
  function fmtDT(t) { if (!t) return '-'; var d = wib(t); return d.getUTCDate() + ' ' + BLN[d.getUTCMonth()].slice(0, 3) + ' ' + d.getUTCFullYear() + ' ' + fmtClock(t) + ' WIB'; }\r
  function hms(ms) {\r
    ms = Math.max(0, Math.floor(ms / 1000));\r
    var h = Math.floor(ms / 3600), m = Math.floor((ms % 3600) / 60), s = ms % 60;\r
    return h + ':' + (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;\r
  }\r
  var clockReload = false, lastActiveCount = -1;\r
  function tickClock() {\r
    var c = document.getElementById('ev-clock');\r
    if (!c || !eventInfo || viewing) return;\r
    var now = Date.now();\r
    if (eventInfo.status === 'scheduled') {\r
      c.textContent = 'Mulai dalam ' + hms(eventInfo.startAt - now) + (eventInfo.endAt ? ' \xB7 selesai otomatis ' + fmtDT(eventInfo.endAt) : '');\r
      if (now >= eventInfo.startAt && !clockReload) { clockReload = true; setTimeout(function () { clockReload = false; loadConfig(); }, 3000); } // server memulai event sesuai jadwal\r
    } else if (eventInfo.status === 'running') {\r
      c.textContent = 'Berjalan ' + hms(now - eventInfo.startedAt) + (eventInfo.endAt ? ' \xB7 sisa ' + hms(eventInfo.endAt - now) + ' (selesai otomatis ' + fmtDT(eventInfo.endAt) + ')' : '');\r
      if (eventInfo.endAt && now >= eventInfo.endAt + 5000 && !clockReload) { clockReload = true; setTimeout(function () { clockReload = false; loadConfig(); }, 5000); }\r
    }\r
  }\r
  setInterval(tickClock, 1000);\r
  function renderEvent() {\r
    var line = $('evline'); line.textContent = '';\r
    var running = eventInfo && eventInfo.status === 'running';\r
    var scheduled = eventInfo && eventInfo.status === 'scheduled';\r
    if (viewing) {\r
      var ev = eventList.filter(function (e) { return e.id === viewing; })[0];\r
      line.appendChild(el('b', null, 'Arsip: ' + (ev ? ev.name : '')));\r
      line.appendChild(document.createTextNode(ev ? ' \xB7 ' + fmtDT(ev.startedAt) + ' \u2013 ' + fmtDT(ev.endedAt) : ''));\r
    } else if (!eventInfo) {\r
      line.appendChild(document.createTextNode(isAdmin ? 'Belum ada event. Isi nama event lalu Mulai supaya server mulai merekam jejak.' : 'Belum ada event berjalan.'));\r
    } else if (running) {\r
      var b = el('b', 'running', '\u25CF ' + eventInfo.name); line.appendChild(b);\r
      line.appendChild(document.createTextNode(' \xB7 mulai ' + fmtDT(eventInfo.startedAt)));\r
      var clk = el('div', null, ''); clk.id = 'ev-clock'; line.appendChild(clk);\r
    } else if (scheduled) {\r
      line.appendChild(el('b', null, '\u23F1 ' + eventInfo.name));\r
      line.appendChild(document.createTextNode(' \xB7 terjadwal ' + fmtDT(eventInfo.startAt)));\r
      var clk2 = el('div', null, ''); clk2.id = 'ev-clock'; line.appendChild(clk2);\r
    } else {\r
      line.appendChild(el('b', null, eventInfo.name));\r
      line.appendChild(document.createTextNode(' \xB7 selesai ' + fmtDT(eventInfo.endedAt) + ' \xB7 jejak tersimpan'));\r
    }\r
    $('ev-new').hidden = !(isAdmin && !viewing);\r
    syncEditForm();\r
    if (activeList.length === 0 && lastActiveCount !== 0) $('ev-new').open = true; // belum ada event aktif: form dibuka\r
    lastActiveCount = activeList.length;\r
    var sw = $('ev-sel-wrap'); sw.hidden = activeList.length < 2 || !!viewing;\r
    var swSig = activeList.map(function (e) { return e.id + e.name + e.status; }).join('|') + '#' + selEventId;\r
    if (!sw.hidden && sw.dataset.sig !== swSig) {\r
      sw.dataset.sig = swSig; var se = $('ev-sel'); se.textContent = '';\r
      activeList.forEach(function (e) { var o = el('option', null, (e.status === 'running' ? '\u25CF ' : '\u23F1 ') + e.name); o.value = e.id; se.appendChild(o); });\r
      se.value = selEventId;\r
    }\r
    $('ev-end').hidden = !(isAdmin && !viewing && (running || scheduled));\r
    var multi = activeList.length > 1 && eventInfo; // beberapa event aktif: sebut nama event yang disasar tombol\r
    $('ev-end').textContent = (scheduled ? 'Batalkan jadwal' : 'Akhiri event') + (multi ? ' "' + eventInfo.name + '"' : '');\r
    var addBtn = document.querySelector('#add button[type=submit]');\r
    if (addBtn) addBtn.textContent = multi ? 'Tambah pelari ke "' + eventInfo.name + '"' : 'Tambah pelari';\r
    var tgt = autoTargetEv();\r
    var tgtGpx = tgt && gpxOn && evRoutesMap[tgt.id] && (evRoutesMap[tgt.id].routes || []).length > 0;\r
    $('pend-hint').textContent = tgt\r
      ? 'Terima otomatis hanya ke SATU event: "' + tgt.name + '" (event lain tidak ikut menerima). ' + (tgtGpx ? 'Event itu punya rute GPX: lokasi pelari baru dicek, di luar rute (>1,5 km) dihapus tanpa riwayat. ' : '') + 'Nama mirip pelari di event itu atau tidak dikenali tetap menunggu keputusan Anda. Terima manual: pilih event tujuannya di tiap kartu.'\r
      : (autoEventId === 'off' ? 'Terima otomatis dimatikan: semua permintaan menunggu keputusan manual.' : 'Tidak ada event berjalan: permintaan menunggu keputusan manual.');\r
    var aw = $('auto-wrap'); aw.hidden = !(isAdmin && activeList.length);\r
    var aSig = activeList.map(function (e) { return e.id + e.name + e.status; }).join('|') + '#' + autoEventId;\r
    if (!aw.hidden && aw.dataset.sig !== aSig) {\r
      aw.dataset.sig = aSig; var as = $('auto-sel'); as.textContent = '';\r
      var oa = el('option', null, 'Otomatis (event berjalan tertua)'); oa.value = ''; as.appendChild(oa);\r
      activeList.filter(function (e) { return e.status === 'running'; }).forEach(function (e) { var o = el('option', null, e.name); o.value = e.id; as.appendChild(o); });\r
      var oo = el('option', null, 'Nonaktif (semua manual)'); oo.value = 'off'; as.appendChild(oo);\r
      as.value = autoEventId;\r
      if (as.value !== autoEventId) as.value = '';\r
    }\r
    tickClock();\r
    renderRoutes();\r
    $('ev-back').hidden = !viewing;\r
    $('ev-del').hidden = !(isAdmin && viewing);\r
    $('arch').hidden = !viewing;\r
    if (viewing) {\r
      var tot = 0, far = null;\r
      runners.forEach(function (r) { tot += r.km || 0; if (!far || r.km > far.km) far = r; });\r
      $('arch-sum').textContent = runners.length + ' pelari \xB7 total ' + tot.toFixed(1) + ' km' + (far ? ' \xB7 terjauh: ' + far.name + ' (' + far.km.toFixed(1) + ' km)' : '');\r
      $('ev-export').hidden = !isAdmin;\r
      var xr = $('ex-runner'), keep = xr.value; xr.textContent = '';\r
      runners.forEach(function (r) { var o = el('option', null, r.name); o.value = r.id; xr.appendChild(o); });\r
      if (keep) xr.value = keep;\r
    }\r
    var pick = $('ev-pick');\r
    $('ev-pick-wrap').hidden = !eventList.length || !!viewing;\r
    pick.textContent = '';\r
    var o0 = el('option', null, 'Pilih event\u2026'); o0.value = ''; pick.appendChild(o0);\r
    eventList.forEach(function (e) { var o = el('option', null, e.name + ' (' + fmtDT(e.endedAt) + ')'); o.value = e.id; pick.appendChild(o); });\r
  }\r
  async function enterArchive(eid) {\r
    try {\r
      var d = await api('/api/tracks?event=' + encodeURIComponent(eid));\r
      if (!d.event) { toast('Event tidak ditemukan'); return; }\r
      runners.forEach(eraseRunner);\r
      viewing = eid;\r
      var snap = (d.event.runners || []).filter(function (c) { return !soloId || c.id === soloId; });\r
      setCps(d.cps || []);\r
      runners = snap.map(function (c, i) {\r
        var r = { id: c.id, name: c.name, color: c.color, order: i, status: 'ended', message: 'Arsip event', km: c.km || 0, last: c.last || null,\r
          count: 0, points: [], trail: true, cp: c.cp || {}, moves: c.moves || [], sum: { firstT: c.firstT, lastT: c.lastT, hourly: c.hourly || [] } };\r
        r.points = (d.tracks[c.id] || []).map(function (q) { return { t: q[0] * 1000, lat: q[1], lon: q[2] }; });\r
        var sp = (d.splits || {})[c.id];\r
        r.splits = sp ? sp.l : []; r.splitEnd = sp ? sp.e : 0; r.elev = sp && typeof sp.g === 'number' ? sp.g : null; r.elevEst = !!(sp && sp.ge);\r
        return r;\r
      });\r
      routeMeta = d.routes || [];\r
      syncRoutes(gpxOn ? routeMeta : [], gpxOn ? (d.primary || null) : null);\r
      stopReplay(); replayT = null; tMin = Infinity; tMax = 0;\r
      runners.forEach(function (r) {\r
        if (r.points.length) { tMin = Math.min(tMin, r.points[0].t); tMax = Math.max(tMax, r.points[r.points.length - 1].t); }\r
      });\r
      if (tMin === Infinity) tMin = 0;\r
      $('rp-slider').value = '1000'; $('rp-clock').textContent = 'Akhir event';\r
      runners.forEach(draw);\r
      autoFit = true; fitAll();\r
      try { history.replaceState(null, '', '?event=' + encodeURIComponent(eid)); } catch (e) { /* abaikan */ }\r
      renderEvent(); render();\r
    } catch (e) { toast(e.message); }\r
  }\r
  async function leaveArchive() {\r
    stopReplay(); replayT = null;\r
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* abaikan */ }\r
    runners.forEach(eraseRunner);\r
    runners = []; viewing = null; liveEventId = '__none__'; autoFitDone = false;\r
    await loadConfig();\r
  }\r
  $('rp-play').addEventListener('click', playReplay);\r
  $('rp-slider').addEventListener('input', function () { stopReplay(); setReplay(+this.value / 1000); });\r
  $('ev-link').addEventListener('click', function () {\r
    var url = location.origin + '/?event=' + encodeURIComponent(viewing);\r
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { toast('Link disalin'); }, function () { prompt('Salin link:', url); });\r
    else prompt('Salin link:', url);\r
  });\r
  async function download(runner, fmt) {\r
    try {\r
      var res = await fetch('/api/export?event=' + encodeURIComponent(viewing) + '&runner=' + encodeURIComponent(runner) + '&fmt=' + fmt, { headers: { Authorization: 'Bearer ' + auth.token } });\r
      if (!res.ok) { var e = null; try { e = (await res.json()).error; } catch (x) { /* abaikan */ } throw new Error(e || 'HTTP ' + res.status); }\r
      var blob = await res.blob();\r
      var m = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);\r
      var a = document.createElement('a');\r
      a.href = URL.createObjectURL(blob); a.download = m ? m[1] : 'ekspor.' + fmt;\r
      document.body.appendChild(a); a.click(); a.remove();\r
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);\r
    } catch (e) { toast('Gagal mengekspor: ' + e.message); }\r
  }\r
  $('ex-go').addEventListener('click', function () { download($('ex-runner').value, $('ex-fmt').value); });\r
  $('ex-all').addEventListener('click', function () { download('all', 'json'); });\r
  document.addEventListener('change', function (e) { var t = e.target; if (t && t.tagName === 'SELECT' && t.selectedOptions && t.selectedOptions[0]) t.title = t.selectedOptions[0].textContent; });\r
  $('ev-sel').addEventListener('change', async function () {\r
    selEventId = this.value; saveSel(); autoFitDone = false; liveEventId = '__none__';\r
    await loadConfig();\r
  });\r
  $('auto-sel').addEventListener('change', function () { adminOp({ op: 'setSettings', autoEventId: this.value }); });\r
  $('ev-pick').addEventListener('change', function () { if (this.value) enterArchive(this.value); });\r
  $('ev-back').addEventListener('click', leaveArchive);\r
  $('ev-del').addEventListener('click', async function () {\r
    var ev = eventList.filter(function (e) { return e.id === viewing; })[0];\r
    if (!confirm('Hapus arsip "' + (ev ? ev.name : '') + '" beserta semua jejaknya? Ini tidak bisa dibatalkan.')) return;\r
    var id = viewing;\r
    await leaveArchive();\r
    await adminOp({ op: 'deleteEvent', id: id });\r
  });\r
  // ---- Buat event: satu panel, dua mode (satu event / beberapa kategori). Semua jam diisi dalam WIB. ----\r
  function wibMs(v) { return v ? wibInputMs(v) : NaN; } // isi datetime-local = WIB (helper WIB zip baru)\r
  var HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];\r
  function wibTxt(ms) { var d = wib(ms); return HARI[d.getUTCDay()] + ', ' + d.getUTCDate() + ' ' + BLN[d.getUTCMonth()].slice(0, 3) + ' ' + fmtClock(ms) + ' WIB'; }\r
  function segSet(box, attr, val) { Array.prototype.forEach.call(box.children, function (b) { b.classList.toggle('on', b.getAttribute(attr) === val); }); }\r
  var evWhen = 'now';\r
  function evPreview() {\r
    var cot = parseFloat($('ev-cot').value), st = evWhen === 'later' ? wibMs($('ev-start-at').value) : Date.now(), out = [];\r
    out.push(evWhen === 'later' ? (st > 0 ? 'Mulai ' + wibTxt(st) : 'Pilih jam mulai') : 'Mulai begitu tombol ditekan');\r
    if (cot > 0 && st > 0) out.push('Berakhir otomatis ' + wibTxt(st + cot * 3600000) + ' (COT ' + cot + ' jam)');\r
    $('ev-prev').textContent = out.join('\\n');\r
    $('ev-go').textContent = evWhen === 'later' ? 'Jadwalkan event' : 'Mulai event';\r
  }\r
  Array.prototype.forEach.call($('ev-when').children, function (b) {\r
    b.addEventListener('click', function () {\r
      evWhen = b.getAttribute('data-w'); segSet($('ev-when'), 'data-w', evWhen);\r
      $('ev-start-at').hidden = evWhen !== 'later';\r
      if (evWhen === 'later' && !$('ev-start-at').value) { var d = new Date(Date.now() + 7 * 3600000 + 3600000); d.setUTCMinutes(0, 0, 0); $('ev-start-at').value = d.toISOString().slice(0, 16); } // bawaan: jam bulat berikutnya (WIB)\r
      evPreview();\r
    });\r
  });\r
  ['ev-start-at', 'ev-cot'].forEach(function (id) { $(id).addEventListener('input', evPreview); });\r
  evPreview();\r
  Array.prototype.forEach.call($('ev-mode').children, function (b) {\r
    b.addEventListener('click', function () {\r
      var m = b.getAttribute('data-m'); segSet($('ev-mode'), 'data-m', m);\r
      $('event-start').hidden = m !== 'single'; $('grp-form').hidden = m !== 'multi';\r
    });\r
  });\r
\r
  function grpErr(msg) { $('grp-err').hidden = !msg; $('grp-err').textContent = msg || ''; }\r
  function grpRows() {\r
    return Array.prototype.slice.call($('grp-rows').children).map(function (d) {\r
      var q = function (c) { return d.querySelector(c); };\r
      return { cat: q('.g-cat').value.trim(), startAt: wibMs(q('.g-start').value), cotH: parseFloat(q('.g-cot').value), tag: q('.g-tag').value.trim(), files: Array.prototype.slice.call(q('.g-gpx').files || []), row: d };\r
    });\r
  }\r
  function grpRefresh() {\r
    grpRows().forEach(function (r, i) {\r
      r.row.querySelector('.g-title').textContent = 'Kategori ' + (i + 1) + (r.cat ? ' \xB7 ' + r.cat : '');\r
      r.row.querySelector('.g-tag').placeholder = 'bawaan: ' + (r.cat.toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'nama kategori');\r
      r.row.querySelector('.g-prev').textContent = (r.startAt > 0 && r.cotH > 0) ? 'Start ' + wibTxt(r.startAt) + ' \u2192 COT ' + wibTxt(r.startAt + r.cotH * 3600000) : (r.startAt > 0 ? 'Start ' + wibTxt(r.startAt) : '');\r
    });\r
  }\r
  function grpAddRow(v) {\r
    var d = el('div', 'grp-row');\r
    d.innerHTML = '<div class="g-head"><span class="g-title"></span><button type="button" class="g-rm" title="Hapus kategori ini">\u2715 Hapus</button></div>' +\r
      '<label>Kategori<input class="g-cat" maxlength="20" autocomplete="off" placeholder="mis. 120K"></label>' +\r
      '<label>COT (jam)<input class="g-cot" type="number" min="1" max="168" step="0.5" inputmode="decimal" placeholder="36"></label>' +\r
      '<label class="g-full">Jam start / flag off (WIB)<input class="g-start" type="datetime-local"></label>' +\r
      '<div class="g-prev g-full"></div>' +\r
      '<details class="g-opt g-full"><summary>Opsional: tag email &amp; rute GPX kategori ini</summary>' +\r
      '<label>Tag email (live+<i>tag</i>@\u2026)<input class="g-tag" maxlength="20" autocomplete="off"></label>' +\r
      '<label>Rute GPX<input class="g-gpx" type="file" accept=".gpx,.xml,application/gpx+xml,text/xml" multiple></label></details>';\r
    d.querySelector('.g-rm').addEventListener('click', function () { d.remove(); grpRefresh(); });\r
    Array.prototype.forEach.call(d.querySelectorAll('input'), function (x) { x.addEventListener('input', grpRefresh); });\r
    if (v) { d.querySelector('.g-cat').value = v.cat; d.querySelector('.g-start').value = v.start; d.querySelector('.g-cot').value = v.cot; }\r
    $('grp-rows').appendChild(d); grpRefresh(); return d;\r
  }\r
  grpAddRow(); grpAddRow();\r
  $('grp-add').addEventListener('click', function () { var d = grpAddRow(); d.querySelector('.g-cat').focus(); });\r
  $('grp-paste-btn').addEventListener('click', function () { $('grp-paste').hidden = !$('grp-paste').hidden; });\r
  function parseSched(line) { // "120K, 2026-12-04 20:00, 36" atau "50K | 05/12/2026 00:00 | 17 jam"\r
    var p = line.split(/[,\\t|;]/).map(function (x) { return x.trim(); }).filter(Boolean);\r
    if (p.length < 3) return null;\r
    var dm = /(\\d{4})-(\\d{1,2})-(\\d{1,2})[ T](\\d{1,2})[:.](\\d{2})/.exec(p[1]), start;\r
    if (dm) start = dm[1] + '-' + ('0' + dm[2]).slice(-2) + '-' + ('0' + dm[3]).slice(-2) + 'T' + ('0' + dm[4]).slice(-2) + ':' + dm[5];\r
    else { dm = /(\\d{1,2})[\\/.-](\\d{1,2})[\\/.-](\\d{4})\\s+(\\d{1,2})[:.](\\d{2})/.exec(p[1]); if (dm) start = dm[3] + '-' + ('0' + dm[2]).slice(-2) + '-' + ('0' + dm[1]).slice(-2) + 'T' + ('0' + dm[4]).slice(-2) + ':' + dm[5]; }\r
    var cot = parseFloat(String(p[2]).replace(',', '.'));\r
    return start && cot > 0 ? { cat: p[0].slice(0, 20), start: start, cot: cot } : null;\r
  }\r
  $('grp-paste-go').addEventListener('click', function () {\r
    var lines = $('grp-paste-txt').value.split('\\n').map(function (l) { return l.trim(); }).filter(Boolean), ok = [], bad = [];\r
    lines.forEach(function (l) { var r = parseSched(l); if (r) ok.push(r); else bad.push(l); });\r
    if (bad.length) { grpErr('Baris tidak terbaca: "' + bad[0] + '". Format: nama, 2026-12-04 20:00, COT jam'); return; }\r
    if (!ok.length) { grpErr('Tempel dulu jadwalnya'); return; }\r
    grpErr(''); $('grp-rows').textContent = ''; ok.forEach(grpAddRow);\r
    $('grp-paste').hidden = true; $('grp-paste-txt').value = '';\r
  });\r
  $('grp-form').addEventListener('submit', async function (ev) {\r
    ev.preventDefault(); grpErr('');\r
    var name = $('grp-name').value.trim();\r
    if (!name) { grpErr('Isi nama event'); $('grp-name').focus(); return; }\r
    var rows = grpRows().filter(function (r) { return r.cat || r.cotH > 0 || r.startAt > 0; });\r
    if (!rows.length) { grpErr('Isi minimal satu kategori'); return; }\r
    for (var i = 0; i < rows.length; i++) {\r
      var r = rows[i], n = 'Kategori ' + (i + 1) + (r.cat ? ' (' + r.cat + ')' : '');\r
      if (!r.cat) { grpErr(n + ': nama kategori belum diisi'); r.row.querySelector('.g-cat').focus(); return; }\r
      if (!(r.startAt > 0)) { grpErr(n + ': jam start belum diisi'); r.row.querySelector('.g-start').focus(); return; }\r
      if (!(r.cotH > 0)) { grpErr(n + ': COT (jam) belum diisi'); r.row.querySelector('.g-cot').focus(); return; }\r
      for (var gi = 0; gi < r.files.length; gi++) { try { parseGpx(await r.files[gi].text(), r.files[gi].name); } catch (e) { grpErr(n + ': ' + r.files[gi].name + ' - ' + e.message); return; } }\r
    }\r
    var res = await adminOp({ op: 'startGroup', name: name, winBefore: +$('grp-wb').value || 0, winAfter: +$('grp-wa').value || 0,\r
      cats: rows.map(function (r) { return { cat: r.cat, startAt: r.startAt, cotH: r.cotH, tag: r.tag }; }) });\r
    if (!res) return;\r
    for (var k = 0; k < rows.length; k++) if (rows[k].files.length && res.ids && res.ids[k]) await uploadGpx(rows[k].files, res.ids[k]);\r
    $('grp-name').value = ''; $('grp-rows').textContent = ''; grpAddRow(); grpAddRow();\r
    toast(rows.length + ' kategori dibuat' + (res.scheduled ? ' (' + res.scheduled + ' terjadwal, server memulai otomatis)' : ''));\r
  });\r
  $('event-start').addEventListener('submit', async function (ev) {\r
    ev.preventDefault();\r
    var name = $('ev-name').value.trim();\r
    if (!name) { toast('Isi nama event'); $('ev-name').focus(); return; }\r
    var body = { op: 'startEvent', name: name };\r
    if (evWhen === 'later') {\r
      var sa = wibMs($('ev-start-at').value);\r
      if (!(sa > 0)) { toast('Pilih jam mulai'); return; }\r
      body.startAt = sa;\r
    }\r
    var cot = parseFloat($('ev-cot').value);\r
    if (cot > 0) body.endAt = (body.startAt || Date.now()) + Math.round(cot * 3600000);\r
    var gin = $('ev-gpx'), gfiles = Array.prototype.slice.call(gin.files || []);\r
    for (var gi = 0; gi < gfiles.length; gi++) { // periksa GPX dulu supaya event tidak dibuat bila file rusak\r
      try { parseGpx(await gfiles[gi].text(), gfiles[gi].name); } catch (e) { toast(gfiles[gi].name + ': ' + e.message); return; }\r
    }\r
    var r = await adminOp(body);\r
    if (r) {\r
      $('ev-name').value = ''; $('ev-cot').value = ''; $('ev-start-at').value = ''; autoFitDone = false;\r
      evWhen = 'now'; segSet($('ev-when'), 'data-w', 'now'); $('ev-start-at').hidden = true; evPreview();\r
      if (r.scheduled) toast('Event dijadwalkan; server memulai otomatis');\r
      if (gfiles.length) await uploadGpx(gfiles);\r
      gin.value = '';\r
    }\r
  });\r
  $('mail-btn').addEventListener('click', function () { adminOp({ op: 'setSettings', emailScript: !mailOn }); });\r
  function toLocalInput(ms) {\r
    if (!ms) return '';\r
    var d = wib(ms);\r
    return d.getUTCFullYear() + '-' + z2(d.getUTCMonth() + 1) + '-' + z2(d.getUTCDate()) + 'T' + z2(d.getUTCHours()) + ':' + z2(d.getUTCMinutes());\r
  }\r
  var editFor = '';\r
  function syncEditForm() {\r
    var box = $('ev-edit-box');\r
    var can = isAdmin && !viewing && !!eventInfo && (eventInfo.status === 'running' || eventInfo.status === 'scheduled');\r
    box.hidden = !can;\r
    if (!can) { editFor = ''; return; }\r
    var sig = eventInfo.id + '|' + eventInfo.status;\r
    if (editFor === sig) return; // jangan menimpa isian yang sedang diketik saat polling\r
    editFor = sig;\r
    $('ee-name').value = eventInfo.name;\r
    var sched = eventInfo.status === 'scheduled';\r
    $('ee-start-wrap').hidden = !sched;\r
    $('ee-start-at').value = sched ? toLocalInput(eventInfo.startAt) : '';\r
    $('ee-end-at').value = toLocalInput(eventInfo.endAt);\r
    $('ee-gpx').value = '';\r
  }\r
  $('event-edit').addEventListener('submit', async function (ev) {\r
    ev.preventDefault();\r
    if (!eventInfo) return;\r
    var name = $('ee-name').value.trim();\r
    if (!name) { toast('Isi nama event'); return; }\r
    var body = { op: 'updateEvent', id: eventInfo.id, name: name };\r
    if (eventInfo.status === 'scheduled') { var sa = $('ee-start-at').value; body.startAt = sa ? wibInputMs(sa) : 0; }\r
    var ea = $('ee-end-at').value; body.endAt = ea ? wibInputMs(ea) : 0;\r
    var gin = $('ee-gpx'), gfiles = Array.prototype.slice.call(gin.files || []);\r
    for (var gi = 0; gi < gfiles.length; gi++) {\r
      try { parseGpx(await gfiles[gi].text(), gfiles[gi].name); } catch (e) { toast(gfiles[gi].name + ': ' + e.message); return; }\r
    }\r
    var r = await adminOp(body);\r
    if (r) {\r
      toast('Event diperbarui' + (r.started ? ' dan dimulai' : ''));\r
      if (gfiles.length) await uploadGpx(gfiles);\r
      gin.value = ''; editFor = ''; syncEditForm();\r
    }\r
  });\r
  $('ev-end').addEventListener('click', function () {\r
    var sch = eventInfo && eventInfo.status === 'scheduled';\r
    if (confirm(sch ? 'Batalkan jadwal event "' + eventInfo.name + '"?' : 'Akhiri event "' + (eventInfo ? eventInfo.name : '') + '"? Jejak akan diarsipkan dan perekaman berhenti.')) adminOp({ op: 'endEvent' });\r
  });\r
\r
  // ---- Login ----\r
  // ---- Panduan LiveTrack Garmin / COROS ----\r
  (function () {\r
    var dlg = $('howto');\r
    if (!dlg) return;\r
    function show(which) {\r
      ['garmin', 'coros'].forEach(function (k) {\r
        $('howto-' + k).hidden = k !== which;\r
        $('tab-' + k).setAttribute('aria-selected', k === which ? 'true' : 'false');\r
      });\r
    }\r
    function open(which) {\r
      show(which);\r
      if (typeof dlg.showModal === 'function') { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute('open', '');\r
      dlg.scrollTop = 0;\r
    }\r
    document.querySelectorAll('.howto-btn').forEach(function (b) { b.addEventListener('click', function () { open(b.getAttribute('data-howto')); }); });\r
    document.querySelectorAll('.howto-tabs button').forEach(function (b) { b.addEventListener('click', function () { show(b.getAttribute('data-howto')); }); });\r
    $('howto-close').addEventListener('click', function () { if (dlg.close) dlg.close(); else dlg.removeAttribute('open'); });\r
    dlg.addEventListener('click', function (e) { if (e.target === dlg && dlg.close) dlg.close(); }); // klik di luar lembar = tutup\r
    $('howto-copy').addEventListener('click', async function () {\r
      var t = $('howto-email').textContent.trim();\r
      try { await navigator.clipboard.writeText(t); toast('Email disalin'); }\r
      catch (e) { var r = document.createRange(); r.selectNodeContents($('howto-email')); var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); toast('Tekan lama untuk menyalin'); }\r
    });\r
  })();\r
\r
  // PWA tidak punya bilah alamat: ketuk logo 5 kali (jeda antar ketukan maks 2 dtk) membuka halaman login admin.\r
  (function () {\r
    var n = 0, tm = null, lg = document.querySelector('.brand .logo');\r
    if (!lg) return;\r
    lg.addEventListener('click', function () {\r
      if (isAdmin || ON_ADMIN_PATH) return;\r
      n++; clearTimeout(tm); tm = setTimeout(function () { n = 0; }, 2000);\r
      if (n >= 5) { n = 0; location.href = '/admin'; }\r
    });\r
  })();\r
\r
  // ---- Notifikasi push (khusus admin) ----\r
  var PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window, pushRenewAt = 0;\r
  function u8FromB64u(t) { t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; var r = atob(t), a = new Uint8Array(r.length); for (var i = 0; i < r.length; i++) a[i] = r.charCodeAt(i); return a; }\r
  async function pushSub() { try { var reg = await navigator.serviceWorker.getRegistration(); return reg ? await reg.pushManager.getSubscription() : null; } catch (e) { return null; } }\r
  async function pushUI() {\r
    var b = $('push-btn'), t = $('push-test');\r
    var show = PUSH_OK && isAdmin;\r
    b.hidden = !show; t.hidden = true;\r
    if (!show) return;\r
    if (Notification.permission === 'denied') { b.textContent = '\u{1F514} Notifikasi diblokir'; b.classList.remove('on'); b.title = 'Izinkan notifikasi untuk situs ini di pengaturan browser, lalu muat ulang.'; return; }\r
    var sub = await pushSub();\r
    b.classList.toggle('on', !!sub);\r
    b.textContent = sub ? '\u{1F514} Notifikasi aktif' : '\u{1F514} Aktifkan notifikasi';\r
    t.hidden = !sub;\r
    if (sub && Date.now() - pushRenewAt > 6 * 3600 * 1000) { // perpanjang selama admin masih login (langganan kedaluwarsa 24 jam tanpa kunjungan admin)\r
      pushRenewAt = Date.now();\r
      try { await api('/api/admin', { op: 'pushSubscribe', sub: sub.toJSON() }); } catch (e) { /* sesi habis: tidak diperpanjang */ }\r
    }\r
  }\r
  async function pushOff() {\r
    var sub = await pushSub();\r
    if (!sub) return;\r
    try { await api('/api/admin', { op: 'pushUnsubscribe', endpoint: sub.endpoint }); } catch (e) { /* abaikan */ }\r
    try { await sub.unsubscribe(); } catch (e) { /* abaikan */ }\r
  }\r
  $('push-btn').addEventListener('click', async function () {\r
    try {\r
      if (await pushSub()) { await pushOff(); toast('Notifikasi dimatikan di perangkat ini'); }\r
      else {\r
        var perm = await Notification.requestPermission();\r
        if (perm !== 'granted') { toast('Izin notifikasi tidak diberikan'); pushUI(); return; }\r
        var k = await api('/api/admin', { op: 'pushKey' });\r
        var reg = await navigator.serviceWorker.ready;\r
        var sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8FromB64u(k.key) });\r
        await api('/api/admin', { op: 'pushSubscribe', sub: sub.toJSON() });\r
        pushRenewAt = Date.now();\r
        toast('Notifikasi aktif di perangkat ini');\r
      }\r
    } catch (e) { toast('Notifikasi gagal: ' + e.message); }\r
    pushUI();\r
  });\r
  $('push-test').addEventListener('click', async function () {\r
    try { await api('/api/admin', { op: 'pushTest' }); toast('Tes dikirim'); } catch (e) { toast(e.message); }\r
  });\r
  $('logout').addEventListener('click', async function () { await pushOff(); logout(); loadConfig(); }); // keluar = perangkat ini berhenti menerima notifikasi\r
  $('login').addEventListener('submit', async function (ev) {\r
    ev.preventDefault();\r
    try {\r
      var t = await api('/api/login', { user: $('lg-user').value, pass: $('lg-pass').value });\r
      auth = { token: t.token, exp: t.exp }; saveAuth();\r
      $('lg-pass').value = '';\r
      await loadConfig();\r
      toast(isAdmin ? 'Login berhasil' : 'Login gagal');\r
      if (isAdmin && ON_ADMIN_PATH) location.replace('/');\r
    } catch (e) { toast(e.message); }\r
  });\r
\r
  // ---- Tambah pelari (admin) ----\r
  $('add').addEventListener('submit', async function (ev) {\r
    ev.preventDefault();\r
    var url = $('url').value.trim(), name = $('name').value.trim();\r
    if (!url) return;\r
    var res = await adminOp({ op: 'addRunner', name: name, url: url, color: randomColor() });\r
    if (res) { $('url').value = ''; $('name').value = ''; }\r
  });\r
\r
  // ---- Impor / ekspor JSON (admin) ----\r
  function ioMsg(text, bad) { var m = $('iomsg'); m.textContent = text; m.style.color = bad ? '#b42318' : ''; }\r
  function exportJSON() {\r
    return JSON.stringify({\r
      version: 1, exportedAt: new Date().toISOString(),\r
      runners: runners.map(function (r) { return { name: r.name, url: r.url, color: r.color }; })\r
    }, null, 2);\r
  }\r
  function parseImport(text) {\r
    var d = JSON.parse(text);\r
    var arr = Array.isArray(d) ? d : (d && (d.runners || d.pelari || d.items)) || [];\r
    if (!Array.isArray(arr)) throw new Error('Format tidak dikenali');\r
    return arr.map(function (x) {\r
      if (typeof x === 'string') return { url: x };\r
      if (!x || typeof x !== 'object') return {};\r
      return { name: x.name || x.nama, url: x.url || x.link, color: x.color || x.warna };\r
    });\r
  }\r
  async function importText(text) {\r
    var items;\r
    try { items = parseImport(text); } catch (e) { ioMsg('JSON tidak valid: ' + e.message, true); return; }\r
    items.forEach(function (it) { if (!/^#[0-9a-f]{6}$/i.test(it.color || '')) it.color = randomColor(); });\r
    var res = await adminOp({ op: 'importRunners', items: items });\r
    if (!res) return;\r
    var msg = res.added + ' pelari ditambahkan';\r
    if (res.dup) msg += ', ' + res.dup + ' sudah ada';\r
    if (res.bad) msg += ', ' + res.bad + ' dilewati (link tidak valid)';\r
    ioMsg(msg, res.added === 0 && (res.bad || res.dup));\r
  }\r
  $('imp-text').addEventListener('click', function () {\r
    var t = $('json').value.trim();\r
    if (!t) { ioMsg('Tempel JSON dulu di kotak teks', true); return; }\r
    importText(t);\r
  });\r
  $('imp-file').addEventListener('click', function () { $('file').click(); });\r
  $('file').addEventListener('change', function () {\r
    var f = this.files && this.files[0], input = this;\r
    if (!f) return;\r
    var rd = new FileReader();\r
    rd.onload = function () { $('json').value = rd.result; importText(String(rd.result)); input.value = ''; };\r
    rd.onerror = function () { ioMsg('Gagal membaca file', true); };\r
    rd.readAsText(f);\r
  });\r
  $('exp-csv').addEventListener('click', function () {\r
    var rows = ranked(), q = function (v) { return '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"'; };\r
    var head = ['Peringkat', 'Nama', 'Status', 'Jarak (km)', 'Mulai (WIB)', 'Titik terakhir (WIB)', 'Durasi', 'Pace rata-rata (/km)'];\r
    cpList.filter(isTiming).forEach(function (c) { head.push('Lewat ' + c.name + ' (WIB)'); });\r
    head.push('Event');\r
    var lines = [head.map(q).join(',')];\r
    rows.forEach(function (r, i) {\r
      var f = r.sum && r.sum.firstT ? r.sum.firstT : (r.points[0] && r.points[0].t) || 0;\r
      var l = r.sum && r.sum.lastT ? r.sum.lastT : (lastOf(r) && lastOf(r).t) || 0;\r
      var dur = f && l ? l - f : 0, km = r.km || 0;\r
      var pace = r.pace && r.pace.avg ? r.pace.avg : (km > 0.1 && dur ? dur / 1000 / km : 0);\r
      var cols = [i + 1, r.name, r.status === 'ended' ? 'selesai' : r.status, km.toFixed(2), f ? fmtTime(f) : '', l ? fmtTime(l) : '', dur ? fmtHMS(dur) : '', pace ? fmtSec(pace) : ''];\r
      cpList.filter(isTiming).forEach(function (c) { cols.push(r.cp && r.cp[c.id] ? fmtClock(r.cp[c.id], true) : ''); });\r
      cols.push(shareEventName());\r
      lines.push(cols.map(q).join(','));\r
    });\r
    var a = document.createElement('a');\r
    a.href = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\\r\\n')], { type: 'text/csv;charset=utf-8' }));\r
    a.download = 'hasil-' + (shareEventName() || 'event').replace(/[^\\w.-]+/g, '_') + '.csv';\r
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);\r
  });\r
  $('exp-file').addEventListener('click', function () {\r
    var text = exportJSON();\r
    $('json').value = text;\r
    try {\r
      var a = document.createElement('a');\r
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));\r
      a.download = 'pelari-livetrack.json';\r
      document.body.appendChild(a); a.click(); a.remove();\r
      ioMsg(runners.length + ' pelari diekspor');\r
    } catch (e) { ioMsg('Unduhan diblokir, salin JSON dari kotak teks', true); }\r
  });\r
  $('exp-copy').addEventListener('click', function () {\r
    var text = exportJSON();\r
    $('json').value = text;\r
    if (navigator.clipboard && navigator.clipboard.writeText) {\r
      navigator.clipboard.writeText(text).then(function () { ioMsg('JSON disalin'); },\r
        function () { ioMsg('Tidak bisa menyalin otomatis, salin dari kotak teks', true); });\r
    } else { ioMsg('Salin manual dari kotak teks', true); }\r
  });\r
\r
  // ---- Unggah GPX (admin): dibaca di browser, dijarangkan, lalu disimpan di server agar semua orang bisa melihat ----\r
  function parseGpx(text, fname) {\r
    var doc = new DOMParser().parseFromString(text, 'application/xml');\r
    if (doc.getElementsByTagName('parsererror').length) throw new Error('File GPX tidak valid');\r
    function readPts(parent, tag) {\r
      var out = [], els = parent.getElementsByTagName(tag);\r
      for (var i = 0; i < els.length; i++) {\r
        var la = parseFloat(els[i].getAttribute('lat')), lo = parseFloat(els[i].getAttribute('lon'));\r
        if (isFinite(la) && isFinite(lo)) {\r
          var ee = els[i].getElementsByTagName('ele')[0], ev = ee ? parseFloat(ee.textContent) : NaN;\r
          out.push(isFinite(ev) ? [la, lo, Math.round(ev)] : [la, lo]); // elevasi (m) ikut dibawa untuk profil elevasi\r
        }\r
      }\r
      return out;\r
    }\r
    var segs = [], trks = doc.getElementsByTagName('trk'), i, j;\r
    for (i = 0; i < trks.length; i++) {\r
      var ss = trks[i].getElementsByTagName('trkseg');\r
      for (j = 0; j < ss.length; j++) { var p = readPts(ss[j], 'trkpt'); if (p.length > 1) segs.push(p); }\r
    }\r
    if (!segs.length) {\r
      var rtes = doc.getElementsByTagName('rte');\r
      for (i = 0; i < rtes.length; i++) { var q = readPts(rtes[i], 'rtept'); if (q.length > 1) segs.push(q); }\r
    }\r
    if (!segs.length) throw new Error('Tidak ada jalur (trk/rte) di file GPX');\r
    var km = 0, total = 0;\r
    segs.forEach(function (s) {\r
      total += s.length;\r
      for (var k = 1; k < s.length; k++) km += hav({ lat: s[k - 1][0], lon: s[k - 1][1] }, { lat: s[k][0], lon: s[k][1] });\r
    });\r
    var step = Math.max(1, Math.ceil(total / 2500));\r
    segs = segs.map(function (s) {\r
      var o = s.filter(function (_, k) { return k % step === 0; });\r
      if (o[o.length - 1] !== s[s.length - 1]) o.push(s[s.length - 1]);\r
      return o;\r
    });\r
    var holder = trks[0] || doc.getElementsByTagName('rte')[0] || doc.documentElement;\r
    var nm = holder.getElementsByTagName('name')[0];\r
    var name = (nm && nm.textContent.trim()) || fname.replace(/\\.[^.]+$/, '');\r
    var wpts = [], wels = doc.getElementsByTagName('wpt');\r
    for (i = 0; i < wels.length && wpts.length < 200; i++) {\r
      var la = parseFloat(wels[i].getAttribute('lat')), lo = parseFloat(wels[i].getAttribute('lon'));\r
      var wn = wels[i].getElementsByTagName('name')[0], wsy = wels[i].getElementsByTagName('sym')[0] || wels[i].getElementsByTagName('type')[0];\r
      if (isFinite(la) && isFinite(lo)) wpts.push({ lat: la, lon: lo, name: wn ? wn.textContent.trim() : '', sym: wsy ? wsy.textContent.trim().slice(0, 40) : '' });\r
    }\r
    return { name: name, km: km / 1000, segs: segs, wpts: wpts, color: randomColor() };\r
  }\r
  async function uploadGpx(files, eid) { // eid: event tujuan (bawaan: event yang sedang ditampilkan)\r
    for (var i = 0; i < files.length; i++) {\r
      var f = files[i];\r
      if (f.size > 20 * 1024 * 1024) { toast(f.name + ': file terlalu besar (maks 20 MB)'); continue; }\r
      try {\r
        var rt = parseGpx(await f.text(), f.name);\r
        var res = await adminOp(eid ? { op: 'addRoute', route: rt, eventId: eid } : { op: 'addRoute', route: rt });\r
        if (res) {\r
          toast('Rute "' + rt.name + '" (' + rt.km.toFixed(1) + ' km) disimpan');\r
          var nr = routes.filter(function (x) { return x.id === res.id; })[0];\r
          if (nr && nr.segs) zoomRoute(nr); else if (res.id) zoomRouteId = res.id; // peta langsung menuju rute baru\r
        }\r
      } catch (e) { toast(f.name + ': ' + e.message); }\r
    }\r
    $('gpx').open = true;\r
  }\r
\r
  // ---- Panel, interval, lokasi saya ----\r
  var MENUKEY = 'ltm.menu.v1';\r
  function setMenu(on) {\r
    document.body.classList.toggle('menu-open', !!on);\r
    var tb = $('toggle'); tb.textContent = on ? '\u2715 Tutup' : '\u2630 Menu'; tb.setAttribute('aria-expanded', on ? 'true' : 'false');\r
    try { localStorage.setItem(MENUKEY, on ? '1' : '0'); } catch (e) { /* abaikan */ }\r
  }\r
  $('toggle').addEventListener('click', function () { setMenu(!document.body.classList.contains('menu-open')); });\r
  map.on('click', function () { if (!tvMode && !cpPick && Date.now() - lastPickAt > 400 && document.body.classList.contains('menu-open')) setMenu(false); }); // klik peta menutup menu (kecuali sedang memilih titik)\r
  $('side').addEventListener('click', function (e) { if (!tvMode && e.target.closest && e.target.closest('.lb-row')) setMenu(false); }); // pilih pelari di papan peringkat: lihat petanya\r
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !tvMode && document.body.classList.contains('menu-open') && (!sheet.root || sheet.root.hidden)) setMenu(false); });\r
  function syncDock() { document.body.classList.toggle('dock', !tvMode && !!((follow && follow.on) || runners.some(function (r) { return r.open; }))); }\r
  setInterval(syncDock, 300); syncDock();\r
\r
  // ---- Ukuran menu pop-up diatur pengguna (tarik pegangan pojok), disimpan per tata letak ----\r
  (function () {\r
    var KEY = 'ltm.menusize.v1', rs = document.createElement('div'), side = $('side'), sizes = {};\r
    rs.id = 'side-rs'; rs.title = 'Tarik untuk mengubah ukuran menu (dobel klik: ukuran awal)'; rs.setAttribute('aria-hidden', 'true'); document.body.appendChild(rs);\r
    function place() { // pegangan menempel tepat di pojok kanan-bawah menu (kanan-atas saat menu di bawah)\r
      if (!document.body.classList.contains('menu-open')) return;\r
      var q = side.getBoundingClientRect(), dk = document.body.classList.contains('dock');\r
      rs.style.transform = 'translate(' + Math.round(q.right - 28) + 'px,' + Math.round((dk ? q.top - 6 : q.bottom - 28)) + 'px)';\r
    }\r
    (function loop() { place(); requestAnimationFrame(loop); })();\r
    try { sizes = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { sizes = {}; }\r
    function lay() { var b = document.body; return b.classList.contains('dock') ? 'dock' : (window.innerWidth >= 820 ? 'desk' : 'mob'); }\r
    function clamp(w, h) { return { w: w ? Math.max(280, Math.min(w, window.innerWidth - 20)) : 0, h: h ? Math.max(180, Math.min(h, window.innerHeight - 90)) : 0 }; }\r
    var cur = '';\r
    function apply() {\r
      var k = lay(), z = sizes[k] || {}, c = clamp(z.w, z.h), b = document.body;\r
      b.classList.toggle('sized-w', !!c.w); b.classList.toggle('sized-h', !!c.h);\r
      if (c.w) b.style.setProperty('--mw', c.w + 'px'); if (c.h) b.style.setProperty('--mh', c.h + 'px');\r
      cur = k;\r
    }\r
    function save() { try { localStorage.setItem(KEY, JSON.stringify(sizes)); } catch (e) { /* abaikan */ } }\r
    var d = null;\r
    rs.addEventListener('pointerdown', function (e) {\r
      var q = side.getBoundingClientRect(), k = lay();\r
      d = { x: e.clientX, y: e.clientY, w: q.width, h: q.height, k: k, fx: k === 'desk' ? 1 : 2, fy: k === 'desk' ? 2 : (k === 'dock' ? -1 : 2) };\r
      try { rs.setPointerCapture(e.pointerId); } catch (x) { }\r
      rs.classList.add('on'); document.body.classList.add('resizing'); e.preventDefault();\r
    });\r
    rs.addEventListener('pointermove', function (e) {\r
      if (!d) return;\r
      var c = clamp(d.w + (e.clientX - d.x) * d.fx, d.h + (e.clientY - d.y) * d.fy);\r
      sizes[d.k] = { w: c.w, h: c.h }; apply();\r
    });\r
    function end() { if (!d) return; d = null; rs.classList.remove('on'); document.body.classList.remove('resizing'); save(); }\r
    rs.addEventListener('pointerup', end); rs.addEventListener('pointercancel', end);\r
    rs.addEventListener('dblclick', function () { delete sizes[lay()]; save(); document.body.style.removeProperty('--mw'); document.body.style.removeProperty('--mh'); apply(); });\r
    setInterval(function () { if (!d && lay() !== cur) { document.body.style.removeProperty('--mw'); document.body.style.removeProperty('--mh'); apply(); } }, 300);\r
    window.addEventListener('resize', function () { if (!d) apply(); });\r
    apply();\r
  })();\r
  try { if (!tvMode && (ON_ADMIN_PATH || localStorage.getItem(MENUKEY) === '1')) setMenu(true); } catch (e) { /* abaikan */ }\r
  $('gpx-use').addEventListener('change', function () { adminOp({ op: 'setSettings', useGpx: this.checked }); });\r
  $('interval').addEventListener('change', function () { adminOp({ op: 'setSettings', interval: +$('interval').value }); });\r
  var FitCtl = L.Control.extend({ // pengganti tombol "Lihat semua": ikon kecil di peta\r
    options: { position: 'topleft' },\r
    onAdd: function () {\r
      var c = L.DomUtil.create('div', 'leaflet-bar'), a = L.DomUtil.create('a', '', c);\r
      a.href = '#'; a.title = 'Lihat semua pelari dan rute'; a.setAttribute('role', 'button'); a.setAttribute('aria-label', 'Lihat semua pelari dan rute');\r
      a.textContent = '\u2922'; a.style.cssText = 'font-size:18px;line-height:30px;text-align:center;';\r
      L.DomEvent.on(a, 'click', function (e) { L.DomEvent.stop(e); fitAll(); });\r
      return c;\r
    }\r
  });\r
  new FitCtl().addTo(map);\r
  $('pause').addEventListener('click', function () {\r
    paused = !paused; this.textContent = paused ? 'Lanjut' : 'Jeda';\r
  });\r
\r
  // ---- Tab admin ----\r
  (function () {\r
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.admintab'));\r
    var panels = Array.prototype.slice.call(document.querySelectorAll('.admintabpanel'));\r
    tabs.forEach(function (t) { t.addEventListener('click', function () {\r
      tabs.forEach(function (x) { x.classList.toggle('on', x === t); });\r
      panels.forEach(function (p) { p.classList.toggle('on', p.id === 'tab-' + t.dataset.tab); });\r
    }); });\r
  })();\r
\r
  // ---- Peringatan pelari diam > X menit (tampil di menu admin, bukan hanya kartu) ----\r
  var STALE_MIN = 5;\r
  function staleWarning() {\r
    if (!isAdmin) { $('stale-wrap').textContent = ''; return; }\r
    var now = Date.now(), stale = [];\r
    runners.forEach(function (r) {\r
      var last = r.fetchedAt ? r.fetchedAt : 0;\r
      if (last && now - last > STALE_MIN * 60000) stale.push(r.name + ' (' + Math.round((now - last) / 60000) + ' mnt)');\r
    });\r
    if (stale.length) $('stale-wrap').innerHTML = '\u26A0 Pelari tidak update: ' + stale.join('; ');\r
    else $('stale-wrap').textContent = '';\r
  }\r
  setInterval(staleWarning, 30000);\r
\r
  map.on('dragstart', function () { autoFit = false; });\r
\r
  // Lokasi saya: titik biru + lingkaran akurasi, terus diperbarui selama tombol aktif.\r
  var locWatch = null, locMarker = null, locCircle = null, locLL = null, locFirst = true, locBtn = null;\r
  function locStop() {\r
    if (locWatch !== null) navigator.geolocation.clearWatch(locWatch);\r
    locWatch = null; locFirst = true;\r
    if (locBtn) locBtn.className = 'locbtn';\r
  }\r
  function onLoc(p) {\r
    locLL = [p.coords.latitude, p.coords.longitude];\r
    var acc = Math.min(p.coords.accuracy || 0, 2000);\r
    if (!locMarker) {\r
      locMarker = L.marker(locLL, { interactive: false, keyboard: false, zIndexOffset: -500,\r
        icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }) }).addTo(map);\r
      locCircle = L.circle(locLL, { radius: acc, color: '#c80018', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);\r
    } else {\r
      locMarker.setLatLng(locLL); locCircle.setLatLng(locLL); locCircle.setRadius(acc);\r
    }\r
    locBtn.className = 'locbtn active';\r
    if (locFirst) { locFirst = false; map.setView(locLL, Math.max(map.getZoom(), 16)); }\r
  }\r
  function onLocErr(e) {\r
    var msg = e.code === 1 ? 'Izin lokasi ditolak. Aktifkan lokasi untuk situs ini di pengaturan browser.' :\r
      e.code === 3 ? 'Waktu habis saat mencari lokasi. Coba lagi di tempat terbuka.' : 'Lokasi tidak tersedia.';\r
    if (!window.isSecureContext) msg = 'Lokasi hanya bisa dipakai lewat HTTPS.';\r
    toast(msg);\r
    if (e.code === 1 || !locMarker) locStop();\r
  }\r
  function locate() {\r
    if (!navigator.geolocation) { toast('Browser ini tidak mendukung lokasi.'); return; }\r
    autoFit = false;\r
    if (locWatch === null) {\r
      locFirst = true; locBtn.className = 'locbtn busy';\r
      locWatch = navigator.geolocation.watchPosition(onLoc, onLocErr, { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });\r
    } else if (locLL) {\r
      map.setView(locLL, Math.max(map.getZoom(), 16));\r
    }\r
  }\r
  var LocCtl = L.Control.extend({\r
    options: { position: 'bottomright' },\r
    onAdd: function () {\r
      var wrap = L.DomUtil.create('div', 'leaflet-control locwrap');\r
      var b = L.DomUtil.create('button', 'locbtn', wrap);\r
      b.type = 'button'; b.title = 'Lokasi saya'; b.setAttribute('aria-label', 'Lokasi saya');\r
      b.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4"/></svg>';\r
      L.DomEvent.disableClickPropagation(wrap);\r
      b.addEventListener('click', locate);\r
      locBtn = b;\r
      return wrap;\r
    }\r
  });\r
  new LocCtl().addTo(map);\r
  L.control.zoom({ position: 'bottomright', zoomInTitle: 'Perbesar', zoomOutTitle: 'Perkecil' }).addTo(map); // ditambah setelah tombol lokasi: di sudut bawah, kontrol yang lebih akhir tampil lebih atas\r
\r
  // ---- Urutan pelari di peta (hanya bila event memakai GPX dan ada pelari di jalur): tombol tampil/sembunyi, panel agak transparan ----\r
  var ordShow = (function () { try { var v = localStorage.getItem('ltm.ord.v1'); if (v !== null) return v === '1'; } catch (e) { /* abaikan */ } return window.innerWidth >= 700; })();\r
  var ordWrap = null, ordBtn = null, ordPanel = null;\r
  var OrdCtl = L.Control.extend({\r
    options: { position: 'topright' },\r
    onAdd: function () {\r
      ordWrap = L.DomUtil.create('div', 'leaflet-control ordwrap');\r
      ordBtn = L.DomUtil.create('button', 'ordbtn', ordWrap);\r
      ordBtn.type = 'button'; ordBtn.setAttribute('aria-label', 'Urutan pelari');\r
      ordPanel = L.DomUtil.create('div', 'ordpanel', ordWrap);\r
      L.DomEvent.disableClickPropagation(ordWrap);\r
      L.DomEvent.disableScrollPropagation(ordWrap);\r
      ordBtn.addEventListener('click', function () {\r
        ordShow = !ordShow;\r
        try { localStorage.setItem('ltm.ord.v1', ordShow ? '1' : '0'); } catch (e) { /* abaikan */ }\r
        renderOrder();\r
      });\r
      ordWrap.style.display = 'none';\r
      return ordWrap;\r
    }\r
  });\r
  new OrdCtl().addTo(map);\r
\r
\r
  (function () { // tombol bantuan "?": popup non-modal di tengah peta; tutup dengan \u2715, klik di luar, atau Esc\r
    var d = $('help'), b = $('help-btn');\r
    if (!d || !b) return;\r
    function closeH() { if (d.close) d.close(); else d.removeAttribute('open'); }\r
    b.addEventListener('click', function (e) {\r
      e.stopPropagation();\r
      if (d.open) { closeH(); return; }\r
      if (typeof d.show === 'function') d.show(); else d.setAttribute('open', '');\r
      d.scrollTop = 0;\r
    });\r
    $('help-close').addEventListener('click', closeH);\r
    d.querySelectorAll('.howto-btn').forEach(function (x) { x.addEventListener('click', closeH); }); // panduan Garmin/COROS tampil di dialog sendiri\r
    document.addEventListener('click', function (e) { if (d.open && !d.contains(e.target)) closeH(); });\r
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && d.open) closeH(); });\r
  })();\r
\r
  // ---- Auto follow: tombol di peta; saat aktif, peta mengikuti satu pelari dan berpindah ke pelari berikutnya (urut peringkat) tiap 10 detik ----\r
  var FOLLOW_MS = 10000, follow = { on: false, rid: null, nextAt: 0 }, followBtn = null, followLbl = null, followNum = null, followFill = null;\r
  var FollowCtl = L.Control.extend({\r
    options: { position: 'bottomleft' },\r
    onAdd: function () {\r
      var wrap = L.DomUtil.create('div', 'leaflet-control followwrap');\r
      followBtn = L.DomUtil.create('button', 'followbtn', wrap);\r
      followBtn.type = 'button'; followBtn.setAttribute('aria-pressed', 'false');\r
      followBtn.appendChild(L.DomUtil.create('span', 'fb-dot'));\r
      followLbl = L.DomUtil.create('span', 'fb-t', followBtn); followLbl.textContent = 'Auto follow';\r
      followNum = L.DomUtil.create('span', 'fb-n', followBtn);\r
      var bar = L.DomUtil.create('div', 'followbar', wrap); followFill = L.DomUtil.create('i', '', bar);\r
      L.DomEvent.disableClickPropagation(wrap);\r
      followBtn.addEventListener('click', function () {\r
        if (!follow.on && allFinished()) { toast(viewing ? 'Semua pelari sudah finish di titik ini. Mulai putar ulang atau geser penggeser ke awal dulu.' : 'Semua pelari sudah finish.'); return; }\r
        follow.on = !follow.on; follow.rid = null; follow.nextAt = 0; followTick = Date.now();\r
        if (follow.on) followStep(true);\r
        followUI(); renderLeaderboard();\r
      });\r
      return wrap;\r
    }\r
  });\r
  new FollowCtl().addTo(map);\r
  var followTick = 0;\r
  function allFinished() { // live: semua pelari berstatus selesai; arsip: belum diputar atau waktu putar ulang sudah di akhir\r
    if (viewing) return replayT === null || replayT >= tMax;\r
    return runners.length > 0 && runners.every(function (r) { return r.status === 'ended'; });\r
  }\r
  function followStop(msg) { follow.on = false; follow.rid = null; followUI(); renderLeaderboard(); if (msg) toast(msg); }\r
  // Pelari yang diikuti selalu di TENGAH area peta yang terlihat: bila lembar Detail/Splits menutupi sebagian peta (bawah di HP, kanan di desktop), titik tengah digeser.\r
  function visibleOffset() { // geser (px) dari tengah peta ke tengah AREA PETA YANG TERLIHAT, setelah dikurangi menu pop-up dan lembar Detail/Splits\r
    var mr = $('map').getBoundingClientRect(), L0 = mr.left, R0 = mr.right, T0 = mr.top, B0 = mr.bottom, l = L0, r = R0, t = T0, b = B0;\r
    [sheet.root, $('side')].forEach(function (e) {\r
      if (!e || e.hidden) return;\r
      var cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return;\r
      var q = e.getBoundingClientRect();\r
      if (!q.width || q.right <= L0 || q.left >= R0 || q.bottom <= T0 || q.top >= B0) return;\r
      var cx = (q.left + q.right) / 2, cy = (q.top + q.bottom) / 2, mx = (L0 + R0) / 2, my = (T0 + B0) / 2;\r
      if (Math.abs(cx - mx) < (R0 - L0) * 0.12 && Math.abs(cy - my) < (B0 - T0) * 0.12) return; // menu tepat di tengah: tidak bisa dihindari\r
      if (q.width >= (R0 - L0) * 0.7) { if (cy > my) b = Math.min(b, Math.max(q.top, T0)); else t = Math.max(t, Math.min(q.bottom, B0)); } // lebar penuh: menutup dari bawah / atas\r
      else if (cx > mx) r = Math.min(r, Math.max(q.left, L0)); else l = Math.max(l, Math.min(q.right, R0)); // di sisi kanan / kiri\r
    });\r
    return { x: ((L0 + R0) - (l + r)) / 2, y: ((T0 + B0) - (t + b)) / 2 };\r
  }\r
  // Pelari yang diikuti selalu di TENGAH area peta yang terlihat (bukan tengah kontainer): menu di kiri / lembar Detail di kanan / menu di bawah menggeser titik tengah.\r
  function followCenter(p, first) {\r
    var z = first ? Math.max(map.getZoom(), 15) : map.getZoom(), ll = L.latLng(p.lat, p.lon);\r
    try {\r
      var o = visibleOffset();\r
      if (o.x || o.y) ll = map.unproject(map.project(ll, z).add([o.x, o.y]), z);\r
    } catch (e) { /* tanpa penyesuaian */ }\r
    if (first) map.setView(ll, z, { animate: true });\r
    else map.panTo(ll, { animate: true, duration: 0.45, noMoveStart: true });\r
  }\r
  function followPos(r) { return viewing && replayT !== null ? posAt(r, replayT) : lastOf(r); }\r
  function followStep(first) { // pindah ke pelari berikutnya yang punya posisi (urutan = papan peringkat)\r
    var cand = lbRows().map(function (x) { return x.r; }).filter(function (r) { return followPos(r); });\r
    if (!cand.length) { follow.rid = null; follow.nextAt = Date.now() + 2000; return; }\r
    var i = -1; cand.forEach(function (r, k) { if (r.id === follow.rid) i = k; });\r
    var nx = cand[first && i < 0 ? 0 : (i + 1) % cand.length];\r
    follow.rid = nx.id; follow.nextAt = Date.now() + FOLLOW_MS;\r
    var p = followPos(nx);\r
    if (p) followCenter(p, true);\r
    renderLeaderboard();\r
  }\r
  function followUI() {\r
    if (!followBtn) return;\r
    followBtn.className = 'followbtn' + (follow.on ? ' on' : '');\r
    followBtn.setAttribute('aria-pressed', follow.on ? 'true' : 'false');\r
    var r = follow.rid && runners.filter(function (x) { return x.id === follow.rid; })[0];\r
    followBtn.title = follow.on ? 'Matikan auto follow' : 'Auto follow: peta bergantian mengikuti pelari tiap 10 detik';\r
    if (!follow.on) { followLbl.textContent = 'Auto follow'; followNum.textContent = ''; followFill.style.width = '0'; return; }\r
    var paused = viewing && !replayTimer;\r
    followLbl.textContent = r ? (paused ? '\u23F8 Jeda: ' : 'Mengikuti: ') + (r.name || 'Pelari') : 'Mencari pelari\u2026';\r
    var left = Math.max(0, follow.nextAt - Date.now());\r
    followNum.textContent = r ? Math.ceil(left / 1000) + ' dtk' : '';\r
    followFill.style.width = r ? Math.round((1 - left / FOLLOW_MS) * 100) + '%' : '0';\r
  }\r
  setInterval(function () { // tiap 0,5 dtk: pusatkan pada pelari yang diikuti (ikut bergerak saat live/putar ulang); tiap 10 dtk ganti pelari\r
    if (!follow.on) return;\r
    var nowT = Date.now(), dt = nowT - (followTick || nowT); followTick = nowT;\r
    if (allFinished()) { followStop(viewing ? 'Putar ulang selesai: auto follow berhenti.' : 'Semua pelari sudah finish: auto follow berhenti.'); return; }\r
    if (viewing && !replayTimer) { follow.nextAt += dt; followUI(); return; } // putar ulang dijeda: hitungan mundur ikut berhenti\r
    if (Date.now() >= follow.nextAt) followStep(false);\r
    else {\r
      var r = follow.rid && runners.filter(function (x) { return x.id === follow.rid; })[0], p = r && followPos(r);\r
      if (p) followCenter(p, false);\r
      else if (!r || !p) followStep(false);\r
    }\r
    followUI();\r
  }, 500);\r
\r
  // ---- Monitor view (TV / LCD): bar atas (event, jam, kategori), papan peringkat besar, kartu pelari yang diikuti (auto follow), feed checkpoint ----\r
  if (tvMode) (function () {\r
    var bar = el('div', 'tvbar'); bar.id = 'tvbar';\r
    var lg = document.querySelector('.logo'); if (lg && lg.src) { var im = el('img', 'tv-logo'); im.alt = 'Logo'; im.src = lg.src; bar.appendChild(im); }\r
    var ttl = el('div', 'tv-ttl'), evEl = el('div', 'tv-ev', 'Live Track'), subEl = el('div', 'tv-sub', ''); ttl.appendChild(evEl); ttl.appendChild(subEl); bar.appendChild(ttl);\r
    var chips = el('div', 'tv-chips'); bar.appendChild(chips);\r
    var liveEl = el('div', 'tv-live off', ''); bar.appendChild(liveEl);\r
    var clock = el('div', 'tv-clock'); bar.appendChild(clock);\r
    var fs = el('button', 'tv-btn', '\u26F6'); fs.type = 'button'; fs.title = 'Layar penuh (F)';\r
    function toggleFs() { try { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } catch (e) { /* abaikan */ } }\r
    fs.addEventListener('click', toggleFs); bar.appendChild(fs);\r
    var ex = el('a', 'tv-btn', '\u2715'); ex.href = '/'; ex.title = 'Keluar dari Monitor'; bar.appendChild(ex);\r
    document.body.insertBefore(bar, document.body.firstChild);\r
    var card = el('div', 'tvcard'); card.id = 'tvcard'; document.body.appendChild(card);\r
    var feed = el('div', 'tvfeed'); feed.id = 'tvfeed'; $('side').appendChild(feed);\r
    document.addEventListener('keydown', function (e) { if (e.key === 'f' || e.key === 'F') toggleFs(); });\r
    var ct = null; document.addEventListener('mousemove', function () { document.body.classList.remove('nocursor'); clearTimeout(ct); ct = setTimeout(function () { document.body.classList.add('nocursor'); }, 4000); });\r
    ct = setTimeout(function () { document.body.classList.add('nocursor'); }, 4000);\r
    try { var wl = null, getWl = function () { if (navigator.wakeLock && !document.hidden) navigator.wakeLock.request('screen').then(function (l) { wl = l; }).catch(function () {}); }; getWl(); document.addEventListener('visibilitychange', getWl); } catch (e) { /* abaikan */ }\r
    var q = new URLSearchParams(location.search), rotateOn = q.get('rotate') !== '0', ROTATE_MS = Math.max(10, +q.get('every') || 45) * 1000, lastRot = Date.now();\r
    setTimeout(function () { location.reload(); }, 6 * 3600000); // muat ulang tiap 6 jam: layar yang menyala berhari-hari tetap segar\r
    function lastCpOf(r) {\r
      var best = null; cpStations().forEach(function (x) { var t = cpT(r, x.c.id); if (t && (!best || t > best.t)) best = { t: t, name: x.c.name }; });\r
      return best;\r
    }\r
    function metric(k, v, u) { var d = el('div'); d.appendChild(el('div', 'tvc-k', k)); var vv = el('div', 'tvc-v', v); if (u) vv.appendChild(el('small', null, u)); d.appendChild(vv); return d; }\r
    function renderBar() {\r
      var ev = viewing ? eventList.filter(function (e) { return e.id === viewing; })[0] : eventInfo;\r
      evEl.textContent = ev ? (ev.grp ? ev.grp.name : ev.name) : 'Live Track';\r
      var live = runners.filter(function (r) { return r.status === 'live'; }).length, done = runners.filter(function (r) { return r.status === 'ended'; }).length;\r
      subEl.textContent = (ev && ev.cat ? ev.cat + ' \xB7 ' : '') + runners.length + ' pelari \xB7 ' + live + ' berjalan \xB7 ' + done + ' selesai' + (ev && ev.startedAt ? ' \xB7 berjalan ' + fmtHM(Date.now() - ev.startedAt) : '');\r
      var run = !viewing && hasRunning();\r
      liveEl.textContent = viewing ? 'ARSIP' : run ? 'LIVE' : 'MENUNGGU START'; liveEl.className = 'tv-live ' + (run ? 'on' : 'off');\r
      var d = wib(Date.now()); clock.textContent = ''; clock.appendChild(document.createTextNode(z2(d.getUTCHours()) + ':' + z2(d.getUTCMinutes()) + ':' + z2(d.getUTCSeconds()))); clock.appendChild(el('small', null, 'WIB'));\r
      chips.textContent = '';\r
      if (activeList.length > 1) activeList.forEach(function (e) { chips.appendChild(el('span', 'tv-chip' + (eventInfo && eventInfo.id === e.id ? ' on' : ''), e.cat || e.name)); });\r
    }\r
    function renderCard() {\r
      var r = follow.rid && runners.filter(function (x) { return x.id === follow.rid; })[0] || null;\r
      if (!r) { card.classList.remove('on'); return; }\r
      var s = statAt(r), nb = neighbours(r), last = lastOf(r) || {}, stale = s.mode === 'live' && (isStale(r) || r.status !== 'live');\r
      card.textContent = '';\r
      var h = el('div', 'tvc-h'); var dot = el('span', 'tvc-dot'); dot.style.background = r.color; h.appendChild(dot); h.appendChild(el('div', 'tvc-n', r.name || 'Pelari')); h.appendChild(el('div', 'tvc-p', '#' + nb.rank)); card.appendChild(h);\r
      card.appendChild(el('div', 'tvc-st ' + (stale ? 'bad' : s.mode === 'live' ? '' : 'info'), s.mode === 'replay' ? '\u25B6 Putar ulang' : s.mode === 'archive' ? 'Arsip' : stale ? 'Lokasi terakhir diketahui \xB7 ' + (last.t ? ago(last.t) : '') : r.status === 'ended' ? 'Selesai' : '\u25CF Live'));\r
      if (!s.started) { card.classList.add('on'); return; }\r
      var eta = s.mode === 'live' ? etaOf(r) : null, pace = s.mode === 'live' ? paceNow(r, last) : (s.speed > 0.3 ? fmtSec(3600 / s.speed) + ' /km' : '-');\r
      var g = el('div', 'tvc-g');\r
      g.appendChild(metric('Jarak', s.km.toFixed(2), 'km'));\r
      g.appendChild(metric('Sisa', s.rem === null ? '-' : s.rem.toFixed(2), s.rem === null ? '' : 'km'));\r
      g.appendChild(metric('Pace', pace.replace(' /km', ''), pace === '-' ? '' : '/km'));\r
      g.appendChild(metric(eta ? 'Perkiraan finish' : 'Ketinggian', eta ? fmtClock(eta.t) : (s.alt === null ? '-' : (s.altEst ? '~' : '') + Math.round(s.alt)), eta ? 'WIB' : (s.alt === null ? '' : 'm')));\r
      card.appendChild(g);\r
      var pf = elevProfile(r, s.along); if (pf.nodeName && pf.nodeName.toLowerCase() === 'svg') card.appendChild(pf);\r
      var ft = el('div', 'tvc-ft'), lc = lastCpOf(r);\r
      if (lc) { var a = el('span'); a.appendChild(document.createTextNode('CP terakhir ')); a.appendChild(el('b', null, lc.name + ' ' + fmtClock(lc.t, true))); ft.appendChild(a); }\r
      if (nb.ahead) { var b1 = el('span'); b1.appendChild(document.createTextNode('\u25B2 ')); b1.appendChild(el('b', null, nb.ahead.name + ' +' + fmtGapDist(kmNow(nb.ahead) - s.km))); ft.appendChild(b1); }\r
      if (nb.behind) { var b2 = el('span'); b2.appendChild(document.createTextNode('\u25BC ')); b2.appendChild(el('b', null, nb.behind.name + ' -' + fmtGapDist(s.km - kmNow(nb.behind)))); ft.appendChild(b2); }\r
      card.appendChild(ft);\r
      card.classList.add('on');\r
    }\r
    function renderFeed() {\r
      var items = [];\r
      runners.forEach(function (r) { Object.keys(r.cp || {}).forEach(function (id) { var t = cpT(r, id); var c = cpList.filter(function (x) { return x.id === id; })[0]; if (t && c) items.push({ t: t, who: r.name, cp: c.name, r: r }); }); });\r
      items.sort(function (a, b) { return b.t - a.t; });\r
      feed.textContent = '';\r
      feed.appendChild(el('div', 'tvf-h', 'Checkpoint terbaru'));\r
      if (!items.length) { feed.appendChild(el('div', 'tvf-e', 'Belum ada pelari yang melewati checkpoint.')); return; }\r
      items.slice(0, 6).forEach(function (x) {\r
        var row = el('div', 'tvf-r'); row.appendChild(el('b', null, x.who || 'Pelari')); row.appendChild(el('span', 'tvf-c', x.cp));\r
        row.appendChild(el('span', 'tvf-t', fmtClock(x.t, true) + (evStartOf(x.r) && x.t > evStartOf(x.r) ? ' \xB7 ' + fmtHM(x.t - evStartOf(x.r)) : ''))); feed.appendChild(row);\r
      });\r
    }\r
    function fitRows() { // papan peringkat tanpa scroll: bila pelari lebih banyak dari baris yang muat, tampilkan bergantian (halaman) tiap 8 dtk\r
      var body = document.querySelector('#lb .lb-body'); if (!body) return;\r
      var rows = body.querySelectorAll('.lb-row'); if (!rows.length) return;\r
      var rh = rows[0].offsetHeight || 1, fit = Math.max(3, Math.floor(body.clientHeight / rh));\r
      if (rows.length <= fit) { rows.forEach ? 0 : 0; Array.prototype.forEach.call(rows, function (x) { x.style.display = ''; }); return; }\r
      var pages = Math.ceil(rows.length / fit), pg = Math.floor(Date.now() / 8000) % pages, fol = -1;\r
      Array.prototype.forEach.call(rows, function (x, i) { if (x.classList.contains('follow')) fol = i; });\r
      if (fol >= 0 && follow.on) pg = Math.floor(fol / fit); // pelari yang diikuti selalu tampil\r
      Array.prototype.forEach.call(rows, function (x, i) { x.style.display = Math.floor(i / fit) === pg ? '' : 'none'; });\r
      var m = document.querySelector('#lb .lb-mode'); if (m) m.textContent = (m.textContent || '') + ' \xB7 ' + (pg + 1) + '/' + pages;\r
    }\r
    function rotate() {\r
      if (!rotateOn || viewing || activeList.length < 2 || Date.now() - lastRot < ROTATE_MS) return;\r
      lastRot = Date.now();\r
      var i = 0; activeList.forEach(function (e, k) { if (eventInfo && e.id === eventInfo.id) i = k; });\r
      selEventId = activeList[(i + 1) % activeList.length].id; autoFitDone = false; liveEventId = '__none__'; // tanpa saveSel: tidak mengubah pilihan di halaman biasa\r
      follow.rid = null; loadConfig();\r
    }\r
    setInterval(function () { renderBar(); renderCard(); rotate(); }, 1000);\r
    setInterval(function () { renderFeed(); fitRows(); }, 2000);\r
    renderBar();\r
  })();\r
\r
  function renderOrder() {\r
    if (!ordWrap) return;\r
    var rt = (gpxOn && !viewing) ? primaryRoute() : null;\r
    var on = rt ? ranked().filter(function (r) { return r.prog && r.prog.off <= ROUTE_OFF; }) : [];\r
    if (!on.length) { ordWrap.style.display = 'none'; return; }   // tanpa GPX / tidak ada pelari di jalur: tombol disembunyikan\r
    ordWrap.style.display = '';\r
    ordBtn.textContent = ordShow ? '\u{1F3C1} Sembunyikan urutan' : '\u{1F3C1} Urutan (' + on.length + ')';\r
    ordPanel.style.display = ordShow ? '' : 'none';\r
    if (!ordShow) return;\r
    ordPanel.textContent = '';\r
    ordPanel.appendChild(el('div', 'ordhead', 'Urutan di rute ' + (rt.name || '') + (rt.km > 0 ? ' \xB7 ' + rt.km.toFixed(1) + ' km' : '')));\r
    on.forEach(function (r, i) {\r
      var row = el('div', 'ordrow');\r
      row.appendChild(el('span', 'rank', '#' + (i + 1)));\r
      var d = el('span', 'dot'); d.style.background = r.color; row.appendChild(d);\r
      row.appendChild(el('span', 'nm', (r.name || 'Pelari') + (isStale(r) ? ' \u26A0' : '')));\r
      row.appendChild(el('span', 'km', (r.prog.along / 1000).toFixed(1) + ' km'));\r
      row.addEventListener('click', function () { var l = lastOf(r); if (l) map.setView([l.lat, l.lon], Math.max(map.getZoom(), 15)); });\r
      ordPanel.appendChild(row);\r
    });\r
  }\r
\r
  updateAuthUI();\r
  $('lg-eye').addEventListener('click', function () {\r
    var p = $('lg-pass'), show = p.type === 'password';\r
    p.type = show ? 'text' : 'password';\r
    this.setAttribute('aria-pressed', show ? 'true' : 'false');\r
    this.setAttribute('aria-label', show ? 'Sembunyikan password' : 'Tampilkan password');\r
    this.textContent = show ? '\u{1F648}' : '\u{1F441}';\r
  });\r
  if (ON_ADMIN_PATH) setTimeout(function () { if (!$('login').hidden) $('lg-user').focus(); }, 50);\r
  render(); renderRoutes();\r
  loadConfig().then(function () {\r
    var qe = null;\r
    try { qe = new URLSearchParams(location.search).get('event'); } catch (e) { /* abaikan */ }\r
    if (qe && eventList.some(function (e) { return e.id === qe; })) enterArchive(qe);\r
  });\r
  schedule();\r
  // Config biasa dimuat ulang hanya saat versinya naik (lihat pollLive). Cadangan tiap 10 menit (mis. token admin kedaluwarsa).\r
  setInterval(function () { if (!document.hidden && !idle) loadConfig(); }, 600000);\r
  // Penanda "diam" tetap akurat walau polling dijeda/jarang: cek tiap 30 dtk, gambar ulang hanya bila himpunan pelari diam berubah.\r
  var staleKey = '';\r
  setInterval(function () {\r
    var k = runners.filter(isStale).map(function (r) { return r.id; }).join(',');\r
    if (k === staleKey) return;\r
    staleKey = k; runners.forEach(dimMarker); render();\r
  }, 30000);\r
})();\r
<\/script>\r
</body>\r
</html>\r
`;
var PWA_ICONS = { "apple-touch-icon.png": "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E080meUgCCilIyMjfiBgnLqplVKZTMZEms16nXHGGRhjx3GUUpZlPbFp08vbttu2ValUHnvssYGBgdbW1iAIzIG79davDg3va1nRVijUjqwQgnO+a9eucqlkQgjGdtm2bZuUklJ2223fvuiii4x08Tzv+uv/3nU9E+EwF1er1fgSm0S/ZVlbtmx99tlnk8mE0nJsbOyJP/3pvPPOSyaTX/va5595+s+tK1ZKIQwb2/CgDMnjX//15o0bz89ms5VKRSlVrVajYU2iyvO866+//oc//GEqlent63v3u9/zf7//vWOPO3ZsbEwp5bmewXG16lBKC8W853qU0chLwXictjl7fBx0OeR4kTwANDQ2CikJMkcB7d61S0kVBEFjU0N7e7vnebVVCIKWltYVK9rjPvfRRx/teb7vB0qrZDL5+B//ePXV13ArYVInCCFKyMjIvhtuuOGGG24oFosmWBL5ZyIQWqP/95vfiiCwLYtz3t/f/9RTT19wwcZyuZzJZB955JH77r2vsaFRKw0YOGdK6SAQAPDiiy9WKpV0Oj02OuYHPgC88MKLCKFMJvvYH/54z3/f+/aL3m6i+ARoOs3y+UJUtTyVpSulzOUafvObB0dGRlpamovFPELoj3/4Y6VSef6FF77+ja9nMjkU1vVIIYvFUrVapZRyzp966qmLLrroxhtv3LDh1YlEIkwN6iDwi8XSr371q1tvvfWRRx6xbVtIkU5nXnrppYsvufQD1/7dBRdszGSyqVTSRHv9wC/kC1te3CKVoJgaQiCetoJ7ngzSCcWPUjLGMum063oWZx7xq9VqX18/BhyIoK21jXNeqVYJEGNS+NjTYesCrdF4hQdCSilG6ec//4UtW17s6lntuZ7ZAUKglM8//vjjpXLZ802Rzzg6ldYjI8MPPfSgOeWEEtd1n9i0yYTCAMr//M//smfvnmwmhwgUC2PVajUIfMepptOpF198sb+//+1vf3sQ1Fgdg4ODyWRSKZ1KpD75yU/f+tWvG2JHGDwAIEgIL58vRHy7GgOYUkYp44mRkbFMOu26brFY4Jw/+OBvX/Oa1xSKhXKpbNkJIww8z7vqqquCwHddj1IyNjZm2/aDDz64adOm008/ff369e3t7ZzzQqG4e/eup59+evPmzQghUw5u+FbZbLZYLN54083f+/73Tlq/vrOry7bsYrHY19e3ZevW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", "favicon-48.png": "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", "icon-192.png": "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4esrnmsaxurVq1KpZDweK5dtDNweOXLk0Ud/29LafOBA/8GDh9as6Q15uBBC07T+/f133fU/kqkUJryi70fjfHh4JJvN9vX1BQETbXBw8OjRoz/4wQ8+9KEP4QiO43z605988IGHtv/h6d4zzwwT3zKZTG9vb2dnZzabBSC2bb/73e9ubW21bRuAKqV++9vHGONKyWeffTbMqmOM5XK5r992m67rju2ZlolrxGVms1lkUQi1a6655l//9de///3vucbX9az9+m23nXfeeZiARSndvXv33/7tN/7oj/7INE3XdZUiruv+5V9+8YILzv/Nb35z7NhQIhFfs2bNG97whh07XsxmM7phEKJodb1YmDU6wwCqKbAC8HP8fJEkha7r7e1tnudyxqUkADA0NJzPF0zTIkr19vYCpUgVzvnQ0NDu3buLxaLrumHOVKFQ+PrXv37m6tXlchm5tBASQ5JCShrhfIxznwkpRQi5+M1v6u7pwWkik9u2bdu+ffu6u7td137llVfWrOkNKw1QLN5++x1DQ8eTzSnGmMa5FFJJSQg5fPiQ5zloggkhCSFHj74updy2bdsvf/nLD3zgA+VymRASs6xbbvnSf/z4x1d0rUD3o+d57e3tP/7xvVHlAaNOhCim8YOHDr2w40XDiCkldu7cOTIykko12Y6diMe//48/eGHHCyu6eoZKQ7qhB9m6CgBeeeWVUqlMKWUMpJQtLS3/9//+n3379gohVq1alUwm0W5F3eAf//Ef9+7dc9ddd99885cGBo/hrtnF4ua3XPqmN70xm8natp3P54vF0uFDB6UQQIlUWFFdU9pLZ1EHitaAVhIilbQsK9mU8jyPAZNSUkL7+/tt27Ysi2vamatXu64rpQoysOwtW7YE6Vo+8DOZzHXXXed5HqEUU8xM0ziR/SmEIL7V7X3gqqtiloXeMwTWr371K0LIWDrtud4zz/zh/e9/H1raQgjLsp588vcP3P9ge3tbyS7pmoZph4iw/v7+RCKJbAOfsmfPa8ViEYB973vfe8973ht4yUubN7/1r268kQG4ros6ilLK8yboiOAJT9eNp57aOnx8pKW5VUnYvXv3K6+8csmll+qatnfvvu9+9/ZkqllKSSlgzTVWEVmW9eSTTz711L9dfvnl2WxW13XHcZRSGzZswCy5fL6AOa3xePyOO+746U9/asUSX//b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", "icon-512.png": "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", "icon-maskable-512.png": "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1H/lV96zbmgAH4JJUQYMADfMSCEeeODBv/27vyv19LDY1dPiNYYYR0gxxrSOtm3fZl+03dZwbIinr42JIqWUCqOIMSaFtDFkyQVAjFn96KMH3vWud1VrNeF5O3ftinOfYvAf11aLj0cs+JkzNsYA4PTp8SAIr7/++j2XXR6jrSYYC+j3P3z48EMPP3Lg4GM2HTYZNouiyPPE1Vdf/Zu/+YFcLqeVYnGJRtzBuFarffT//Vip1JOg2jkFwInp43nexo1j7sOTTFcDAKdPn15cWPL9nBAS197RcgxGpxqNxqZNmzB9c/UOVc55vd547LHHpBBhGLpexFVcO2a0VirpGpoB8G5frUNEAmAt3v825STGVf8tbo8xTKMYSG7X0NBQzvMR1DC52MyGzoDB9PT07Oyc9DwVKewHzozypNi2dUvMmwBEYnRb56ut8rdJFdn8C855IwjHx8exUh972xqtfu39vzrQ32eM8aTwpOTgKmpGSrF//6Nf+9o/lst99Vro+/kzZ85MTk5iko/ribIoXULwa6+9DnV/TB/CtiQvf8XLEX0IW+Ck0nWUivbd++MDjx4CAM4la7YghAT4CHZs39pbLt10w/U/89NvMMZIIQQHKQWuimFxNv2ff+r2+fnFYqFgEE45bo7YQujUFpLv2rWzbb6m693wfc/zvJzvIzZTGATAuNFMKSOFzOdz//RP33nd63/q1KlxLrx8vrhueBgNOuvpcj1mANxobnQi9ZNNxD8efPQQY+yVr3hVoVAw2kghESbECql/+dd/C0P10MMPJy11m1n2iN78e7/3X2699YXYkcKWEKPL67Of+5uHHn5wcHCdbTCXskG11oVCYcsWPGwtWUD45pMnT1YrNcGlrQBLdHOsZ46twF27dmFgvCldOmb+NtN7arXa0tIST8CyrGzLxtJbdRQAYDamlar9avm3aV/CaQgTjgTA+fh80Pq2wUDHXDVxr7wEvXL9+vVx5A14W4v07NTZ6elpDlwbjdA0YRj19vbu2r27zb1ZdTa9MSA4TExMTk5O5nK5RqPhef7SUuV5z3veG97wBpNgLNvbjmYEamaf/exnz54963me1kYKMTU1PTEx4TKFbKr4tddeg658e1HL5fKLX/Sitm9GNnHgwMHDR44ePny4Xm94nnAbIdv89N7e3muuuead73on+rVbeSswgHzO/8Gdd33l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" };
var PWA_MANIFEST = JSON.stringify({
  name: "Live Track - TEAM REMUC",
  short_name: "LiveTrack",
  description: "Posisi pelari langsung",
  lang: "id",
  start_url: "/",
  scope: "/",
  id: "/",
  display: "standalone",
  orientation: "any",
  background_color: "#1b1c1f",
  theme_color: "#1b1c1f",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
  ],
  // Tekan lama ikon aplikasi (Android): pintasan ke halaman login admin, karena PWA tidak punya bilah alamat.
  shortcuts: [{ name: "Login admin", short_name: "Admin", description: "Buka halaman login admin", url: "/admin", icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }] }]
});
var PWA_SW = `const C='ltm-shell-v1';
self.addEventListener('install',function(e){self.skipWaiting();});
self.addEventListener('activate',function(e){e.waitUntil(caches.keys().then(function(ks){return Promise.all(ks.filter(function(k){return k!==C;}).map(function(k){return caches.delete(k);}));}).then(function(){return self.clients.claim();}));});
self.addEventListener('push',function(e){
  var d={};try{d=e.data.json();}catch(x){}
  e.waitUntil(self.registration.showNotification(d.title||'Live Track',{body:d.body||'',icon:'/icons/icon-192.png',tag:d.tag||undefined,data:{url:d.url||'/'}}));
});
self.addEventListener('notificationclick',function(e){
  e.notification.close();
  var url=(e.notification.data&&e.notification.data.url)||'/';
  e.waitUntil(self.clients.matchAll({type:'window',includeUncontrolled:true}).then(function(cs){
    for(var i=0;i<cs.length;i++){if('focus' in cs[i]) return cs[i].focus();}
    return self.clients.openWindow(url);
  }));
});
self.addEventListener('fetch',function(e){
  var r=e.request,u=new URL(r.url);
  if(r.method!=='GET'||u.origin!==self.location.origin||u.pathname.indexOf('/api/')===0||u.pathname==='/sw.js') return;
  var nav=r.mode==='navigate', icon=u.pathname.indexOf('/icons/')===0||u.pathname==='/manifest.webmanifest';
  if(!nav&&!icon) return;
  var key=nav?'/':u.pathname;
  e.respondWith(fetch(r).then(function(res){
    if(res&&res.ok&&(nav?u.pathname==='/':true)){var cp=res.clone();caches.open(C).then(function(c){c.put(key,cp);});}
    return res;
  }).catch(function(){return caches.match(key).then(function(m){return m||new Response('Offline. Sambungkan internet untuk melihat posisi pelari.',{status:503,headers:{'Content-Type':'text/plain; charset=utf-8'}});});}));
});`;
var b64bytes = /* @__PURE__ */ __name((b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), "b64bytes");
var b64uEnc = /* @__PURE__ */ __name((buf) => {
  const a = new Uint8Array(buf);
  let t = "";
  for (let i = 0; i < a.length; i++)
    t += String.fromCharCode(a[i]);
  return btoa(t).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}, "b64uEnc");
var b64uDec = /* @__PURE__ */ __name((str) => {
  let t = String(str).replace(/-/g, "+").replace(/_/g, "/");
  while (t.length % 4)
    t += "=";
  return Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
}, "b64uDec");
var catBytes = /* @__PURE__ */ __name((...a) => {
  const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  let i = 0;
  for (const x of a) {
    o.set(x, i);
    i += x.length;
  }
  return o;
}, "catBytes");
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, k, len * 8));
}
__name(hkdf, "hkdf");
async function pushEncrypt(sub, payload) {
  const te = new TextEncoder();
  const uaPub = b64uDec(sub.p256dh), auth = b64uDec(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPub = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, eph.privateKey, 256));
  const prk = await hkdf(auth, secret, catBytes(te.encode("WebPush: info\0"), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, prk, te.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, prk, te.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, catBytes(te.encode(payload), new Uint8Array([2]))));
  const hdr = new Uint8Array(21);
  hdr.set(salt, 0);
  new DataView(hdr.buffer).setUint32(16, 4096);
  hdr[20] = 65;
  return catBytes(hdr, asPub, ct);
}
__name(pushEncrypt, "pushEncrypt");
async function vapidAuth(vk, endpoint, subject) {
  const te = new TextEncoder();
  const head = b64uEnc(te.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64uEnc(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1e3) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey("jwk", vk.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, te.encode(head + "." + body)));
  return "vapid t=" + head + "." + body + "." + b64uEnc(sig) + ", k=" + vk.pub;
}
__name(vapidAuth, "vapidAuth");
var PUSH_OPS = ["pushKey", "pushSubscribe", "pushUnsubscribe", "pushTest"];
var ALLOWED_HOST = /(^|\.)(garmin\.com|coros\.com)$/i;
var MAX_SUBREQ = 48;
var UA = "Mozilla/5.0 (compatible; livetrack-map/1.0)";
function hostAllowed(u) {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && ALLOWED_HOST.test(x.hostname);
  } catch {
    return false;
  }
}
__name(hostAllowed, "hostAllowed");
function detect(u) {
  try {
    const h = new URL(u).hostname.toLowerCase();
    if (h.endsWith("garmin.com"))
      return "garmin";
    if (h.endsWith("coros.com"))
      return "coros";
  } catch {
  }
  return null;
}
__name(detect, "detect");
async function fetchUp(url, ctx, headers) {
  for (let hop = 0; hop <= 5; hop++) {
    if (!hostAllowed(url))
      throw new Error("Host tidak diizinkan");
    if (++ctx.n > MAX_SUBREQ)
      throw new Error("Terlalu banyak subrequest");
    const res = await fetch(url, {
      redirect: "manual",
      headers: Object.assign({ "User-Agent": UA, Accept: "application/json, text/html;q=0.8, */*;q=0.5" }, headers || {}),
      signal: AbortSignal.timeout(15e3)
    });
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      if (res.body)
        res.body.cancel();
      url = new URL(loc, url).toString();
      continue;
    }
    return res;
  }
  throw new Error("Terlalu banyak redirect");
}
__name(fetchUp, "fetchUp");
var CSRF = null;
var GARMIN = "https://livetrack.garmin.com";
async function readHead(res, max) {
  if (!res.body)
    return "";
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "";
  while (text.length < max) {
    const { done, value } = await reader.read();
    if (done)
      break;
    text += dec.decode(value, { stream: true });
  }
  reader.cancel();
  return text;
}
__name(readHead, "readHead");
async function loadCsrf(ctx) {
  const res = await fetchUp(GARMIN + "/", ctx);
  const cookies = (res.headers.getSetCookie ? res.headers.getSetCookie() : []).map((c) => c.split(";")[0]).join("; ");
  const html = await readHead(res, 2e5);
  const m = html.match(/<meta[^>]+name=["']csrf-token["'][^>]*content=["']([^"']+)["']/i) || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*name=["']csrf-token["']/i);
  if (!m)
    throw new Error("Token CSRF Garmin tidak ditemukan (HTTP " + res.status + ")");
  CSRF = { token: m[1], cookie: cookies, at: Date.now() };
  return CSRF;
}
__name(loadCsrf, "loadCsrf");
function getCsrf(ctx, force) {
  if (ctx.csrfP)
    return ctx.csrfP;
  if (!force && CSRF && Date.now() - CSRF.at < 6e5)
    return Promise.resolve(CSRF);
  ctx.csrfP = loadCsrf(ctx).finally(() => {
    ctx.csrfP = null;
  });
  return ctx.csrfP;
}
__name(getCsrf, "getCsrf");
function csrfHeaders(c, pageUrl) {
  const h = { "Livetrack-Csrf-Token": c.token, Accept: "application/json", Referer: pageUrl };
  if (c.cookie)
    h.Cookie = c.cookie;
  return h;
}
__name(csrfHeaders, "csrfHeaders");
function garminIds(url) {
  const sid = (url.match(/\/session\/([\w.-]+)/) || [])[1];
  const token = (url.match(/\/token\/([\w.-]+)/) || [])[1];
  if (!sid || !token)
    throw new Error("Link Garmin tidak dikenali (harus berbentuk /session/.../token/...)");
  return { sid, token };
}
__name(garminIds, "garminIds");
function trackUrl(sid, token, begin) {
  return `${GARMIN}/api/sessions/${sid}/track-points/common?token=${encodeURIComponent(token)}` + (begin ? "&begin=" + encodeURIComponent(begin) : "");
}
__name(trackUrl, "trackUrl");
async function upstream(url, begin, ctx) {
  const src = detect(url);
  if (!src || !hostAllowed(url))
    throw new Error("Hanya link livetrack.garmin.com atau s.coros.com yang didukung");
  if (src === "garmin") {
    const { sid, token } = garminIds(url);
    const api = trackUrl(sid, token, begin);
    let c = await getCsrf(ctx, false);
    let res = await fetchUp(api, ctx, csrfHeaders(c, url));
    if (res.status === 403) {
      if (res.body)
        res.body.cancel();
      c = await getCsrf(ctx, true);
      res = await fetchUp(api, ctx, csrfHeaders(c, url));
    }
    return res;
  }
  return fetchUp(url, ctx);
}
__name(upstream, "upstream");
function jsonRes(obj, status) {
  return new Response(typeof obj === "string" ? obj : JSON.stringify(obj), {
    status: status || 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
__name(jsonRes, "jsonRes");
var fail = /* @__PURE__ */ __name((msg, status) => jsonRes({ error: msg }, status || 400), "fail");
var COROS_API = "https://fastflow.coros.com/sos/location/query";
var COROS_FILE_HOST = /^coros-[\w-]+\.s3[\w.-]*\.amazonaws\.com$/i;
var COROS_MAX_FILES = 6;
var fileKey = /* @__PURE__ */ __name((u) => String(u).split("?")[0], "fileKey");
async function corosShare(url, ctx) {
  let u = new URL(url);
  for (let hop = 0; hop < 4 && !(u.hostname === "faq.coros.com" && u.searchParams.get("key")); hop++) {
    if (!hostAllowed(u.toString()))
      throw new Error("Host tidak diizinkan");
    if (++ctx.n > MAX_SUBREQ)
      throw new Error("Terlalu banyak subrequest");
    const res = await fetch(u.toString(), { redirect: "manual", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15e3) });
    const loc = res.headers.get("location");
    if (res.body)
      res.body.cancel();
    if (res.status === 404 || res.status === 410) {
      const e = new Error("Sesi COROS berakhir atau tidak ditemukan");
      e.ended = true;
      throw e;
    }
    if (!(res.status >= 300 && res.status < 400 && loc))
      break;
    u = new URL(loc, u);
  }
  const id = (u.searchParams.get("id") || "").replace(/ /g, "+"), key = u.searchParams.get("key");
  if (!id || !key)
    throw new Error("Link COROS tidak menuju halaman pelacakan (id/key tidak ditemukan)");
  return { id, key, region: u.searchParams.get("regionId") || "" };
}
__name(corosShare, "corosShare");
async function corosQuery(sh, ctx) {
  const api = COROS_API + "?id=" + encodeURIComponent(sh.id) + "&key=" + encodeURIComponent(sh.key);
  const res = await fetchUp(api, ctx, { Accept: "application/json" });
  const text = await res.text();
  if (res.status === 404 || res.status === 410) {
    const e = new Error("Sesi COROS berakhir");
    e.ended = true;
    throw e;
  }
  if (res.status >= 400)
    throw new Error("COROS merespons HTTP " + res.status);
  let j;
  try {
    j = JSON.parse(text);
  } catch (e) {
    throw new Error("Respons COROS bukan JSON");
  }
  if (j.result && j.result !== "0000")
    throw new Error("COROS: " + (j.message || j.result));
  return j.data || {};
}
__name(corosQuery, "corosQuery");
function corosFiles(d) {
  const out = [];
  (Array.isArray(d.locationFileList) ? d.locationFileList : []).forEach((f) => {
    const url = typeof f === "string" ? f : f && (f.url || f.fileUrl || f.locationFileUrl) || Object.values(f || {}).find((v) => typeof v === "string" && /^https:/.test(v));
    if (url)
      out.push({ url, size: f && (f.size || f.fileSize) || 0 });
  });
  return out.sort((a, b) => fileKey(a.url) < fileKey(b.url) ? -1 : 1);
}
__name(corosFiles, "corosFiles");
async function corosFileBytes(url, ctx) {
  const u = new URL(url);
  if (u.protocol !== "https:" || !COROS_FILE_HOST.test(u.hostname))
    throw new Error("Host file lokasi COROS tidak dikenal");
  if (++ctx.n > MAX_SUBREQ)
    throw new Error("Terlalu banyak subrequest");
  const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Date.now(), { headers: { "User-Agent": UA }, cache: "no-store", signal: AbortSignal.timeout(15e3) });
  if (!res.ok) {
    if (res.body)
      res.body.cancel();
    throw new Error("File lokasi COROS HTTP " + res.status);
  }
  if (+res.headers.get("content-length") > 5e6) {
    if (res.body)
      res.body.cancel();
    throw new Error("File lokasi COROS terlalu besar");
  }
  return new Uint8Array(await res.arrayBuffer());
}
__name(corosFileBytes, "corosFileBytes");
async function bytesToText(buf) {
  if (buf.length > 2 && buf[0] === 31 && buf[1] === 139) {
    const ab = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    return new TextDecoder().decode(ab);
  }
  return new TextDecoder().decode(buf);
}
__name(bytesToText, "bytesToText");
var hexHead = /* @__PURE__ */ __name((buf, n) => [...buf.slice(0, n)].map((b) => b.toString(16).padStart(2, "0")).join(" "), "hexHead");
var enc = new TextEncoder();
async function hmacHex(key, msg) {
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
__name(hmacHex, "hmacHex");
function passFor(ts) {
  const d = new Date(ts + 7 * 36e5);
  const p = /* @__PURE__ */ __name((n) => String(n).padStart(2, "0"), "p");
  return "admin" + p(d.getUTCHours()) + p(d.getUTCDate()) + p(d.getUTCMonth() + 1);
}
__name(passFor, "passFor");
function safeEq(a, b) {
  a = String(a);
  b = String(b);
  let x = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    x |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return x === 0;
}
__name(safeEq, "safeEq");
var hasAuthSecret = /* @__PURE__ */ __name((env) => !!(env && typeof env.AUTH_SECRET === "string" && env.AUTH_SECRET.length >= 16), "hasAuthSecret");
var strictAuth = /* @__PURE__ */ __name((env) => !!(env && typeof env.ADMIN_PASSWORD === "string" && env.ADMIN_PASSWORD.length > 0), "strictAuth");
var secWarn = /* @__PURE__ */ __name((env) => {
  const w = [];
  if (!strictAuth(env))
    w.push("ADMIN_PASSWORD");
  if (!hasAuthSecret(env))
    w.push("AUTH_SECRET");
  return w;
}, "secWarn");
var keyFor = /* @__PURE__ */ __name((env, iat) => hasAuthSecret(env) ? env.AUTH_SECRET : strictAuth(env) ? null : "k:" + passFor(iat), "keyFor");
async function login(env, user, pass) {
  if (String(user || "").trim().toLowerCase() !== "admin")
    return null;
  const now = Date.now();
  if (strictAuth(env)) {
    if (!hasAuthSecret(env))
      return { error: "AUTH_SECRET belum diisi (min. 16 karakter) di Cloudflare. Login admin dinonaktifkan sampai diisi." };
    if (!safeEq(String(pass || "").trim(), env.ADMIN_PASSWORD))
      return null;
  } else if (![now, now - 36e5].some((ts) => safeEq(String(pass || "").trim(), passFor(ts))))
    return null;
  const exp = now + 24 * 36e5;
  const payload = now + "." + exp;
  return { token: payload + "." + await hmacHex(keyFor(env, now), payload), exp };
}
__name(login, "login");
async function isAdmin(request, env) {
  const m = (request.headers.get("Authorization") || "").match(/^Bearer (\d+)\.(\d+)\.([0-9a-f]{64})$/);
  if (!m)
    return false;
  const iat = +m[1], exp = +m[2], now = Date.now();
  if (exp < now || exp - iat > 25 * 36e5 || iat > now + 6e4)
    return false;
  const key = keyFor(env, iat);
  if (!key)
    return false;
  return safeEq(m[3], await hmacHex(key, m[1] + "." + m[2]));
}
__name(isAdmin, "isAdmin");
function storeStub(env) {
  if (!env || !env.STORE)
    throw new Error("Penyimpanan server belum aktif: binding STORE tidak ada. Pastikan wrangler.jsonc berisi durable_objects dan migrations (lihat panduan).");
  return env.STORE.get(env.STORE.idFromName("main"));
}
__name(storeStub, "storeStub");
async function storeCall(env, body) {
  const r = await storeStub(env).fetch("https://store/", { method: "POST", body: JSON.stringify(body) });
  const d = await r.json();
  if (d && d.error)
    throw new Error(d.error);
  return d;
}
__name(storeCall, "storeCall");
var STATE = null;
async function getState(env, force) {
  if (!force && STATE && Date.now() - STATE.at < 1e4)
    return STATE.data;
  const data = await storeCall(env, { op: "get" });
  STATE = { at: Date.now(), data };
  return data;
}
__name(getState, "getState");
var MEMO = /* @__PURE__ */ new Map();
async function memo(key, fn) {
  const e = MEMO.get(key);
  if (e && e.exp > Date.now())
    return e.val;
  const [val, ttl] = await fn();
  if (MEMO.size > 100)
    MEMO.clear();
  MEMO.set(key, { val, exp: Date.now() + ttl });
  return val;
}
__name(memo, "memo");
var OKCOLOR = /^#[0-9a-f]{6}$/i;
var normName = /* @__PURE__ */ __name((n) => String(n || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, ""), "normName");
function sameName(a, b) {
  const x = normName(a), y = normName(b);
  if (!x || !y)
    return false;
  return x === y || Math.min(x.length, y.length) >= 3 && (x.includes(y) || y.includes(x));
}
__name(sameName, "sameName");
function autoColor(n) {
  const h = n * 137.508 % 360, s = 0.7, l = 0.45, a = s * Math.min(l, 1 - l);
  const f = /* @__PURE__ */ __name((v) => {
    const k = (v + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)));
  }, "f");
  const x = /* @__PURE__ */ __name((v) => Math.round(255 * f(v)).toString(16).padStart(2, "0"), "x");
  return "#" + x(0) + x(8) + x(4);
}
__name(autoColor, "autoColor");
function cleanName(n, fallback) {
  return String(n || "").trim().slice(0, 60) || fallback;
}
__name(cleanName, "cleanName");
function validRunnerUrl(u) {
  u = String(u || "").trim();
  if (u.length > 600 || !hostAllowed(u) || !detect(u))
    return null;
  if (detect(u) === "garmin" && !/\/session\/[\w.-]+\/token\/[\w.-]+/.test(u))
    return null;
  if (detect(u) === "coros" && !/^https:\/\/(?:(?:s|live|t)\.coros\.com\/[\w-]{3,}|faq\.coros\.com\/share\/safety\?.*\bkey=)/i.test(u))
    return null;
  return u;
}
__name(validRunnerUrl, "validRunnerUrl");
function guessName(subject, fromName, email) {
  const c = String(subject || "").match(/location sharing from\s+(.{2,50}?)\s*$/i);
  if (c)
    return cleanName(c[1], "");
  const w = String(subject || "").match(/^\s*Watch\s+(.{2,50}?)(?:['\u2019]s|['\u2019])\s+LiveTrack/i);
  if (w)
    return cleanName(w[1], "");
  const m = String(subject || "").match(/^\s*(.{2,50}?)\s+(?:has\s+)?(?:invited you|wants you|sent you|shared|is sharing|mengundang|membagikan)/i);
  if (m)
    return cleanName(m[1], "");
  const f = String(fromName || "").trim();
  if (f && !/garmin|coros|no-?reply|notification|livetrack/i.test(f))
    return cleanName(f, "");
  const local = String(email || "").split("@")[0];
  if (local && !/no-?reply|notification|livetrack|garmin|coros/i.test(local))
    return cleanName(local, "");
  return "";
}
__name(guessName, "guessName");
var FLUSH_AT = 40;
var CHUNK_MAX = 500;
var SAVE_IDLE_MS = 3e4;
var COROS_QUERY_MS = 3e4;
var COROS_FAST = 5;
var PER_TICK = 40;
var POOL = 6;
var MAX_SEND = 700;
var ck = /* @__PURE__ */ __name((eid, rid, n) => "trk:" + eid + ":" + rid + ":" + String(n).padStart(5, "0"), "ck");
function hav(la1, lo1, la2, lo2) {
  const R = 6371e3, r = Math.PI / 180;
  const a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}
__name(hav, "hav");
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
      if (d < best)
        best = d;
    }
  }
  return best;
}
__name(distToRoute, "distToRoute");
async function eventRoutes(s, ev) {
  if (!ev)
    return { routes: [], primary: null };
  let routes = await s.get("routes:" + ev.id);
  if (routes === void 0) {
    const legacy = await s.get("routes");
    if (legacy && legacy.length && (ev.status === "running" || ev.status === "scheduled")) {
      routes = legacy;
      await s.put("routes:" + ev.id, legacy);
      const lp = await s.get("primary");
      if (lp)
        await s.put("primary:" + ev.id, lp);
      await s.delete("routes");
      await s.delete("primary");
    } else
      routes = [];
  }
  let primary = await s.get("primary:" + ev.id) || null;
  if (!routes.some((r) => r.id === primary))
    primary = routes.length ? routes[0].id : null;
  return { routes, primary };
}
__name(eventRoutes, "eventRoutes");
async function loadEvs(s) {
  let evs = await s.get("evs");
  if (evs === void 0) {
    const old = await s.get("event");
    evs = old && (old.status === "running" || old.status === "scheduled") ? [old] : [];
    await s.put("evs", evs);
    if (old !== void 0)
      await s.delete("event");
  }
  return evs;
}
__name(loadEvs, "loadEvs");
async function loadRunners(s, evs) {
  const rs = await s.get("runners") || [];
  let ch = false;
  for (const r of rs)
    if (r.eventId === void 0) {
      r.eventId = evs[0] ? evs[0].id : null;
      ch = true;
    }
  if (ch)
    await s.put("runners", rs);
  return rs;
}
__name(loadRunners, "loadRunners");
function plusTags(to) {
  const out = [], re = /\+([a-z0-9_-]{1,20})@/gi;
  let m;
  while ((m = re.exec(String(to || ""))) && out.length < 5)
    out.push(m[1].toLowerCase());
  return out;
}
__name(plusTags, "plusTags");
function kwHit(ev, text) {
  const toks = [ev.cat].concat(ev.kw || []).filter(Boolean).map((x) => String(x).toLowerCase().trim());
  for (const t of toks) {
    const m = /^(\d+)\s*k(?:m)?$/.exec(t);
    const re = m ? new RegExp("(^|[^a-z0-9])" + m[1] + "\\s*k(m)?([^a-z0-9]|$)") : new RegExp("(^|[^a-z0-9])" + t.replace(/[^a-z0-9]+/g, "[^a-z0-9]*") + "([^a-z0-9]|$)");
    if (re.test(text))
      return true;
  }
  return false;
}
__name(kwHit, "kwHit");
var grpLive = /* @__PURE__ */ __name((e) => e.grp && (e.status === "running" || e.status === "scheduled"), "grpLive");
var NEAR_MAX_MIN = 120;
var NEAR_GAP_MIN = 60;
function classifyPending(p, evs, nowMs) {
  const rcv = Date.parse(p && p.receivedAt);
  const now = Number.isFinite(rcv) && rcv <= nowMs + 6e4 ? rcv : nowMs;
  const gev = evs.filter(grpLive);
  const t0 = /* @__PURE__ */ __name((e) => e.startedAt || e.startAt || now, "t0");
  const label = /* @__PURE__ */ __name((e) => e.cat || e.name, "label");
  for (const tg of p.tags || []) {
    const m = gev.filter((e) => e.tag === tg);
    if (m.length === 1)
      return { ev: m[0], how: "alamat email tujuan +" + tg };
  }
  const text = (String(p.name || "") + " " + String(p.subject || "")).toLowerCase();
  const byKw = gev.filter((e) => kwHit(e, text));
  if (byKw.length === 1)
    return { ev: byKw[0], how: 'kata kunci "' + label(byKw[0]) + '" di nama/subjek' };
  const pool2 = byKw.length ? byKw : gev;
  const inWin = pool2.filter((e) => now >= t0(e) - e.grp.wb * 6e4 && now <= t0(e) + e.grp.wa * 6e4);
  if (inWin.length === 1)
    return { ev: inWin[0], how: "masuk dalam jendela start " + label(inWin[0]) };
  const list = (inWin.length ? inWin : pool2).slice().sort((a, b) => Math.abs(now - t0(a)) - Math.abs(now - t0(b)));
  if (!inWin.length && list.length) {
    const d1 = Math.abs(now - t0(list[0])) / 6e4, d2 = list[1] ? Math.abs(now - t0(list[1])) / 6e4 : Infinity;
    if (d1 <= NEAR_MAX_MIN && d2 - d1 >= Math.max(NEAR_GAP_MIN, 2 * d1))
      return { ev: list[0], how: "jam start terdekat " + label(list[0]) + " (" + Math.round(d1) + " menit dari start)" };
  }
  return { cand: list.map((e) => e.id).slice(0, 6), why: "kategori belum pasti (kandidat: " + list.slice(0, 6).map(label).join(", ") + ")" };
}
__name(classifyPending, "classifyPending");
function autoTarget(evs, settings) {
  const running = evs.filter((e) => e.status === "running");
  const sel = settings && settings.autoEventId;
  if (sel === "off")
    return { ev: null, why: "terima-otomatis dimatikan admin" };
  if (sel) {
    const e = running.find((x) => x.id === sel);
    if (e)
      return { ev: e };
  }
  if (!running.length)
    return { ev: null, why: "tidak ada event berjalan" };
  const plain = running.filter((e) => !e.grp);
  if (!plain.length)
    return { ev: null, why: "tidak ada event berjalan" };
  plain.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return { ev: plain[0] };
}
__name(autoTarget, "autoTarget");
var AUTO_NEEDS_GPX = false;
var MAX_ACTIVE_EVENTS = 10;
var QLOG_MAX = 150;
var CP_R = 120;
var MAX_CP = 60;
var CP_TYPES = ["cp", "water", "food", "toilet", "rest", "trail", "general"];
var timingOnly = /* @__PURE__ */ __name((list) => (list || []).filter((c) => c && c.timing !== false), "timingOnly");
var ACCEPT_M = 1500;
var OFF_ALERT_M = 2e3;
var OFF_CLEAR_M = 1500;
var OFF_CONFIRM = 2;
async function pool(tasks, n) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
    while (i < tasks.length) {
      const t = tasks[i++];
      try {
        await t();
      } catch (e) {
      }
    }
  }));
}
__name(pool, "pool");
var newRs = /* @__PURE__ */ __name(() => ({ status: "waiting", message: "", tail: [], cum: 0, count: 0, begin: "", noBegin: false, zero: 0, nextAt: 0, fetchedAt: 0, lastT: 0, last: null, cn: 0, cl: 0 }), "newRs");
function carryRs(old) {
  const nx = newRs();
  nx.cn = (old.cn || 0) + 1;
  if (old.t0 !== void 0 && old.last) {
    nx.cum = old.cum || 0;
    nx.last = old.last;
    nx.lastT = old.lastT;
    nx.t0 = old.t0;
    nx.pd = old.pd || 0;
    nx.mov = old.mov || 0;
    nx.laps = old.laps || [];
    nx.lapT = old.lapT;
    nx.lapN = old.lapN || 0;
    nx.win = [];
    nx.doff = old.pd || 0;
    nx.resume = true;
    if (old.cp)
      nx.cp = old.cp;
    if (old.cut)
      nx.cut = old.cut;
  }
  return nx;
}
__name(carryRs, "carryRs");
var liveSig = /* @__PURE__ */ __name((live) => JSON.stringify(live.runners, (k, v) => k === "fetchedAt" || k === "cQAt" ? void 0 : v), "liveSig");
var kmOf = /* @__PURE__ */ __name((x) => (x.last && x.last[6] > 0 ? x.last[6] : x.cum) / 1e3, "kmOf");
var EMAIL_LEAD_MIN = 120;
var emailAuto = /* @__PURE__ */ __name((list, now) => {
  const t = now || Date.now();
  return (list || []).some((e) => e && (e.status === "running" || e.status === "scheduled" && e.startAt && t >= e.startAt - Math.max(EMAIL_LEAD_MIN, e.grp && e.grp.wb || 0) * 6e4));
}, "emailAuto");
var emailOn = /* @__PURE__ */ __name((settings, list) => {
  const auto = emailAuto(list), o = settings && settings.emailOverride;
  return o && o.base === auto ? !!o.val : auto;
}, "emailOn");
var pubEvent = /* @__PURE__ */ __name((ev) => ev ? { id: ev.id, name: ev.name, status: ev.status, startedAt: ev.startedAt || null, startAt: ev.startAt || null, endAt: ev.endAt || null, endedAt: ev.endedAt || null, grp: ev.grp ? { id: ev.grp.id, name: ev.grp.name } : null, cat: ev.cat || null, cot: ev.cot || null } : null, "pubEvent");
function lastObj(a) {
  return a ? { t: a[0], lat: a[1], lon: a[2], alt: a[3], hr: a[4], speed: a[5], dist: a[6] } : null;
}
__name(lastObj, "lastObj");
function thin(arr, max) {
  if (arr.length <= max)
    return arr;
  const step = Math.ceil(arr.length / max), out = [];
  for (let i = 0; i < arr.length; i += step)
    out.push(arr[i]);
  if (out[out.length - 1] !== arr[arr.length - 1])
    out.push(arr[arr.length - 1]);
  return out;
}
__name(thin, "thin");
function gainOf(alts) {
  let gain = 0, ref = null;
  for (const v of alts) {
    if (typeof v !== "number" || !isFinite(v))
      continue;
    if (ref === null)
      ref = v;
    else if (v - ref >= 3) {
      gain += v - ref;
      ref = v;
    } else if (ref - v >= 3)
      ref = v;
  }
  return ref === null ? null : Math.round(gain);
}
__name(gainOf, "gainOf");
async function estimateGain(arr) {
  try {
    const pts = [];
    let cum = 0, last = null, lastTake = 0;
    for (const a of arr) {
      if (last)
        cum += hav(last[1], last[2], a[1], a[2]);
      last = a;
      if (!pts.length || cum - lastTake >= 100) {
        pts.push([a[1], a[2]]);
        lastTake = cum;
      }
    }
    if (pts.length < 2)
      return null;
    const step = Math.ceil(pts.length / 200), use = pts.filter((_, i) => i % step === 0);
    const alts = [];
    for (let i = 0; i < use.length; i += 100) {
      const ch = use.slice(i, i + 100);
      const u = "https://api.open-meteo.com/v1/elevation?latitude=" + ch.map((q) => q[0].toFixed(5)).join(",") + "&longitude=" + ch.map((q) => q[1].toFixed(5)).join(",");
      const res = await fetch(u, { signal: AbortSignal.timeout(8e3) });
      if (!res.ok)
        return null;
      const j = await res.json();
      if (!j || !Array.isArray(j.elevation) || j.elevation.length !== ch.length)
        return null;
      alts.push(...j.elevation);
    }
    return gainOf(alts);
  } catch (e) {
    return null;
  }
}
__name(estimateGain, "estimateGain");
function splitsOf(arr) {
  const out = [];
  let cum = 0, pd = 0, pT = 0, lapT = 0, lapN = 0, prev = null, gain = 0, ref = null;
  for (const a of arr) {
    if (typeof a[3] === "number" && isFinite(a[3])) {
      if (ref === null)
        ref = a[3];
      else if (a[3] - ref >= 3) {
        gain += a[3] - ref;
        ref = a[3];
      } else if (ref - a[3] >= 3)
        ref = a[3];
    }
    if (prev)
      cum += hav(prev[1], prev[2], a[1], a[2]);
    const d = Math.max(pd, a[6] > 0 ? a[6] : cum);
    if (!prev) {
      lapT = a[0];
      lapN = Math.floor(d / 1e3);
    } else {
      const ds = d - pd;
      while (d >= (lapN + 1) * 1e3 && ds > 0) {
        const tc = pT + ((lapN + 1) * 1e3 - pd) / ds * (a[0] - pT);
        out.push(Math.round((tc - lapT) / 1e3));
        lapT = tc;
        lapN++;
      }
    }
    pd = d;
    pT = a[0];
    prev = a;
  }
  return { l: out.slice(-400), e: lapN, g: ref === null ? null : Math.round(gain) };
}
__name(splitsOf, "splitsOf");
function markCp(x, cps, t, lat, lon) {
  for (const c of cps) {
    if (x.cp && x.cp[c.id])
      continue;
    if (Math.abs(lat - c.lat) > 3e-3 || Math.abs(lon - c.lon) > 3e-3)
      continue;
    if (hav(lat, lon, c.lat, c.lon) <= CP_R)
      (x.cp = x.cp || {})[c.id] = t;
  }
}
__name(markCp, "markCp");
function addPoint(x, p) {
  const prev = x.last;
  let pT = x.lastT;
  if (x.doff && p.dist > 0)
    p = Object.assign({}, p, { dist: p.dist + x.doff });
  if (prev)
    x.cum += hav(prev[1], prev[2], p.lat, p.lon);
  x.last = [p.t, +p.lat.toFixed(6), +p.lon.toFixed(6), p.alt, p.hr, p.speed, p.dist];
  x.tail.push(x.last);
  x.lastT = p.t;
  const d = Math.max(x.pd || 0, p.dist > 0 ? p.dist : x.cum);
  if (x.t0 === void 0) {
    x.t0 = p.t;
    x.pd = d;
    x.mov = 0;
    x.laps = [];
    x.lapT = p.t;
    x.lapN = Math.floor(d / 1e3);
    x.win = [[p.t, d]];
    return;
  }
  if (x.resume) {
    x.resume = false;
    x.lapT += Math.max(0, p.t - pT);
    pT = p.t;
    x.win = [];
  }
  const dt = (p.t - pT) / 1e3, ds = d - x.pd;
  if (dt > 0 && dt <= 120 && ds / dt >= 0.5)
    x.mov += dt;
  while (d >= (x.lapN + 1) * 1e3 && ds > 0) {
    const target = (x.lapN + 1) * 1e3;
    const tc = pT + (target - x.pd) / ds * (p.t - pT);
    x.laps.push(Math.round((tc - x.lapT) / 1e3));
    x.lapT = tc;
    x.lapN++;
  }
  if (x.laps.length > 120)
    x.laps = x.laps.slice(-120);
  x.win.push([p.t, d]);
  if (x.win.length > 12)
    x.win.shift();
  x.pd = d;
}
__name(addPoint, "addPoint");
function paceOf(x) {
  if (x.t0 === void 0 || !x.last)
    return null;
  const o = { lapN: x.lapN, laps: (x.laps || []).slice(-8) };
  const km = x.pd / 1e3;
  if (km >= 0.1 && x.mov > 30)
    o.avg = Math.round(x.mov / km);
  if (o.laps.length)
    o.lapLast = o.laps[o.laps.length - 1];
  const ld = x.pd - x.lapN * 1e3;
  if (ld >= 100)
    o.lapNow = Math.round((x.last[0] - x.lapT) / ld);
  const w = x.win || [];
  if (w.length >= 2) {
    const a = w.find((q) => w[w.length - 1][0] - q[0] <= 9e4) || w[0], b = w[w.length - 1];
    const sp = b[0] > a[0] ? (b[1] - a[1]) * 1e3 / (b[0] - a[0]) : 0;
    if (b[0] - a[0] >= 15e3 && sp >= 0.5)
      o.cur = Math.round(1e3 / sp);
  }
  return o;
}
__name(paceOf, "paceOf");
var Store = class {
  constructor(state) {
    this.s = state.storage;
    this.mem = /* @__PURE__ */ new Map();
    this.sigs = /* @__PURE__ */ new Map();
  }
  // Baris 'live:<event>' disimpan juga di memori instance: fetchedAt/updatedAt tetap benar untuk penonton walau penulisan ke
  // penyimpanan dihemat (lihat saveLive). Semua akses ke baris ini HARUS lewat getLive/putLive/dropLive supaya memori tidak basi.
  async getLive(eid) {
    if (this.mem.has(eid))
      return this.mem.get(eid);
    const live = await this.s.get("live:" + eid);
    if (!live)
      return { runners: {} };
    this.mem.set(eid, live);
    this.sigs.set(eid, liveSig(live));
    return live;
  }
  async putLive(eid, live) {
    this.mem.set(eid, live);
    this.sigs.set(eid, liveSig(live));
    live.savedAt = Date.now();
    await this.s.put("live:" + eid, live);
  }
  // Tulis hanya bila ada perubahan berarti (titik baru, status, selesai, dll.); selain itu cukup tiap SAVE_IDLE_MS untuk fetchedAt/updatedAt.
  async saveLive(eid, live) {
    const sg = liveSig(live);
    if (sg !== this.sigs.get(eid) || Date.now() - (live.savedAt || 0) >= SAVE_IDLE_MS)
      await this.putLive(eid, live);
  }
  async dropLive(eid) {
    this.mem.delete(eid);
    this.sigs.delete(eid);
    await this.s.delete("live:" + eid);
  }
  async flush(eid, id, x) {
    if (!x.tail.length)
      return;
    const s = this.s;
    let n = x.cn || 0;
    const cur = x.cl ? await s.get(ck(eid, id, n)) || [] : [];
    let all = cur.concat(x.tail);
    while (all.length > CHUNK_MAX) {
      await s.put(ck(eid, id, n), all.slice(0, CHUNK_MAX));
      all = all.slice(CHUNK_MAX);
      n++;
    }
    await s.put(ck(eid, id, n), all);
    x.cn = n;
    x.cl = all.length;
    x.tail = [];
  }
  // Ambil satu pelari dari sumbernya dan tambahkan titik barunya. Kebenaran data tidak bergantung pada parameter `begin`:
  // titik selalu disaring dengan waktu terakhir yang sudah tersimpan; begin hanya untuk menghemat unduhan.
  async pollOne(eid, run, x, ctx) {
    const now = Date.now();
    x.fetchedAt = now;
    x.src = detect(run.url);
    const verify = x.zero >= 8;
    const begin = !x.noBegin && !verify && x.lastT && x.begin ? x.begin : "";
    if (x.src === "coros")
      return this.pollCoros(eid, run, x, ctx, now);
    const label = x.src === "garmin" ? "Garmin" : "COROS";
    let res, text;
    try {
      res = await upstream(run.url, begin, ctx);
      text = await res.text();
    } catch (e) {
      x.status = "error";
      x.message = String(e && e.message || e);
      return;
    }
    const code = res.status;
    if (code >= 400) {
      if (begin && (code === 400 || code === 422)) {
        x.noBegin = true;
        x.begin = "";
        x.note = "Garmin menolak parameter begin; memakai unduhan penuh tiap 5 menit.";
        return;
      }
      if (code === 404 || code === 410) {
        x.status = "ended";
        x.message = "Sesi berakhir atau tidak ditemukan";
        return;
      }
      x.status = "error";
      x.message = label + " merespons HTTP " + code + (code === 403 ? " (ditolak)" : "");
      return;
    }
    let j = null;
    try {
      j = JSON.parse(text);
    } catch (e) {
    }
    if (!j && x.src === "coros")
      j = LTParse.jsonFromHtml(text);
    if (!j) {
      x.status = "error";
      x.message = "Respons " + label + " bukan JSON";
      return;
    }
    let pts = [];
    if (x.src === "garmin" && Array.isArray(j.trackPoints)) {
      for (const o of j.trackPoints) {
        const p = LTParse.normPoint(o);
        if (p)
          pts.push(p);
      }
    } else
      pts = LTParse.extractPoints(j);
    if (pts.some((p) => !p.t)) {
      const q = pts[pts.length - 1];
      const moved = !x.last || x.last[1] !== q.lat || x.last[2] !== q.lon;
      pts = moved ? [Object.assign({}, q, { t: now, traw: void 0 })] : [];
    }
    pts.sort((a, b) => a.t - b.t);
    const looksFull = !!begin && x.count >= 20 && pts.length >= Math.max(20, x.count * 0.8);
    if (looksFull) {
      x.noBegin = true;
      x.note = "Garmin mengirim seluruh riwayat; pelari ini diperbarui tiap 5 menit.";
    }
    const fresh = pts.filter((p) => p.t > x.lastT);
    if (fresh.length) {
      if (verify) {
        x.noBegin = true;
        x.note = "Parameter begin tidak andal; memakai unduhan penuh tiap 5 menit.";
      }
      x.zero = 0;
    } else if (begin)
      x.zero++;
    else if (verify)
      x.zero = 0;
    for (const p of fresh)
      addPoint(x, p);
    {
      const cl = ctx && ctx.cps && ctx.cps[eid];
      if (cl && cl.length)
        for (const p of fresh)
          markCp(x, cl, p.t, p.lat, p.lon);
    }
    x.count += fresh.length;
    if (pts.length) {
      const lt = pts[pts.length - 1].traw;
      if (lt !== void 0 && lt !== null)
        x.begin = String(lt);
    }
    if (x.count) {
      x.status = "live";
      x.message = "";
    } else if (x.src === "coros") {
      x.status = "unsupported";
      x.message = "Belum bisa membaca data dari link COROS ini.";
    } else {
      x.status = "waiting";
      x.message = "Belum ada titik GPS";
    }
    if (x.src === "garmin" && /"eventTypes"\s*:\s*\[[^\]]*"END"/.test(text)) {
      x.status = "ended";
      x.message = "Aktivitas selesai";
    }
    if ((looksFull || x.noBegin || !begin) && text.length > 3e5)
      x.nextAt = now + 3e5;
    if (x.tail.length >= FLUSH_AT || x.status === "ended")
      await this.flush(eid, run.id, x);
  }
  async pollCoros(eid, run, x, ctx, now) {
    let pts = [];
    try {
      if (!x.cShare)
        x.cShare = await corosShare(run.url, ctx);
      let d, all;
      if (x.cQAt && x.cOpen && now - x.cQAt < COROS_QUERY_MS && now >= x.cQAt) {
        all = [{ url: x.cOpen }];
      } else {
        try {
          d = await corosQuery(x.cShare, ctx);
        } catch (e) {
          if (!e.ended)
            x.cShare = null;
          throw e;
        }
        x.cMeta = { name: d.name || "", sos: d.sosStatus, upd: d.updateTimestamp, exp: d.expired };
        if (d.expired) {
          x.status = "ended";
          x.message = "Sesi COROS berakhir";
          await this.flush(eid, run.id, x);
          return;
        }
        all = corosFiles(d);
        x.cQAt = now;
        x.cOpen = all.length ? all[all.length - 1].url : "";
      }
      const seen = new Set(x.cSeen || []);
      const openKey = all.length ? fileKey(all[all.length - 1].url) : "";
      let list = all.filter((f) => !seen.has(fileKey(f.url)));
      if (!all.length && d && d.mergeFileUrl && d.mergeFileSize > 120 && !seen.has(fileKey(d.mergeFileUrl)))
        list = [{ url: d.mergeFileUrl }];
      let unknown = "";
      for (const f of list.slice(0, COROS_MAX_FILES)) {
        const buf = await corosFileBytes(f.url, ctx);
        const text = await bytesToText(buf);
        const got = LTParse.extractFromText(text);
        if (!got.length && buf.length > 0 && !/^\s*$/.test(text))
          unknown = text.slice(0, 120).replace(/[^\x20-\x7e]/g, "?");
        pts = pts.concat(got);
        if ((got.length || !buf.length) && fileKey(f.url) !== openKey)
          seen.add(fileKey(f.url));
      }
      x.cSeen = [...seen].slice(-200);
      if (unknown)
        x.note = "Format file lokasi COROS belum dikenali: " + unknown;
      if (pts.some((p) => !p.t)) {
        const q = pts[pts.length - 1];
        const moved = !x.last || x.last[1] !== q.lat || x.last[2] !== q.lon;
        pts = moved ? [Object.assign({}, q, { t: d && d.updateTimestamp ? d.updateTimestamp * 1e3 : now, traw: void 0 })] : [];
      }
    } catch (e) {
      if (e && e.ended) {
        x.status = "ended";
        x.message = String(e.message);
        await this.flush(eid, run.id, x);
        return;
      }
      x.cQAt = 0;
      x.status = "error";
      x.message = String(e && e.message || e);
      return;
    }
    pts.sort((a, b) => a.t - b.t);
    const fresh = pts.filter((p, i) => p.t > x.lastT && (i === 0 || p.t !== pts[i - 1].t));
    for (const p of fresh)
      addPoint(x, p);
    {
      const cl = ctx && ctx.cps && ctx.cps[eid];
      if (cl && cl.length)
        for (const p of fresh)
          markCp(x, cl, p.t, p.lat, p.lon);
    }
    x.count += fresh.length;
    if (x.count) {
      x.status = "live";
      x.message = "";
      if (!/belum dikenali/.test(x.note || ""))
        x.note = x.note || "";
      else if (fresh.length)
        x.note = "";
    } else if (x.note && /belum dikenali/.test(x.note)) {
      x.status = "unsupported";
      x.message = "Format data COROS belum dikenali (admin: buka /api/debug?url=\u2026).";
    } else {
      x.status = "waiting";
      x.message = "Belum ada titik GPS";
    }
    if (x.tail.length >= FLUSH_AT)
      await this.flush(eid, run.id, x);
  }
  // Link pelari diganti: simpan jejak lama, mulai pembacaan baru untuk link baru.
  async resetLive(rid, eid, carry) {
    const s = this.s;
    if (!eid)
      return;
    const live = await this.getLive(eid);
    if (live && live.runners[rid]) {
      await this.flush(eid, rid, live.runners[rid]);
      const nx = carry ? carryRs(live.runners[rid]) : Object.assign(newRs(), { cn: (live.runners[rid].cn || 0) + 1 });
      live.runners[rid] = nx;
      await this.putLive(eid, live);
    }
  }
  // Kunci VAPID dibuat sekali dan disimpan di Durable Object (tanpa secret yang perlu diatur manual).
  async vapidKeys() {
    let v = await this.s.get("vapid");
    if (!v) {
      const kp = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
      v = { pub: b64uEnc(await crypto.subtle.exportKey("raw", kp.publicKey)), jwk: await crypto.subtle.exportKey("jwk", kp.privateKey) };
      await this.s.put("vapid", v);
    }
    return v;
  }
  // Notifikasi push HANYA ke perangkat yang didaftarkan saat login admin dan belum kedaluwarsa (24 jam sejak login/kunjungan admin terakhir).
  // Tidak pernah melempar galat: kegagalan push tidak boleh mengganggu alur utama.
  async notify(title, body, tag) {
    try {
      const now = Date.now();
      const all = await this.s.get("pushsubs") || [];
      const subs = all.filter((x) => x.exp > now);
      if (!subs.length) {
        if (all.length)
          await this.s.put("pushsubs", []);
        return;
      }
      const vk = await this.vapidKeys();
      const subject = await this.s.get("pushorigin") || "https://example.com";
      const payload = JSON.stringify({ title: String(title).slice(0, 80), body: String(body).slice(0, 160), tag: tag || void 0, url: "/" });
      const dead = [];
      await Promise.all(subs.map(async (sb) => {
        try {
          const r = await fetch(sb.endpoint, {
            method: "POST",
            headers: { "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "3600", Urgency: "high", Authorization: await vapidAuth(vk, sb.endpoint, subject) },
            body: await pushEncrypt(sb, payload),
            signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(5e3) : void 0
          });
          if (r.status === 404 || r.status === 410)
            dead.push(sb.endpoint);
          else if (!r.ok)
            console.log("[push] " + r.status + " " + new URL(sb.endpoint).host);
        } catch (e) {
          console.log("[push] gagal: " + String(e && e.message || e));
        }
      }));
      if (dead.length || subs.length !== all.length)
        await this.s.put("pushsubs", subs.filter((x) => !dead.includes(x.endpoint)));
    } catch (e) {
      console.log("[push] " + String(e && e.message || e));
    }
  }
  // Log antrean: ke console (Workers Logs / wrangler tail) dan ke penyimpanan ('qlog', terbaru di depan) untuk panel admin.
  // kind: masuk | duplikat | terima | tolak | auto | tunda | pangkas
  async qlog(kind, msg, extra) {
    try {
      console.log("[antrean] " + kind + " | " + msg + (extra ? " | " + JSON.stringify(extra) : ""));
      const l = await this.s.get("qlog") || [];
      l.unshift({ t: Date.now(), k: kind, m: String(msg).slice(0, 200) });
      await this.s.put("qlog", l.slice(0, QLOG_MAX));
      await this.bumpCfg();
    } catch (e) {
      console.log("[antrean] gagal menulis log: " + String(e && e.message || e));
    }
  }
  // Terima-otomatis: permintaan di antrean masuk ke SATU event saja (autoTarget): event pilihan admin, atau event berjalan tertua.
  // Event lain tidak pernah ikut menerima permintaan yang sama (satu permintaan -> satu pelari -> satu event).
  // Jika event tujuan punya rute GPX, lokasi pelari baru dicek (verifyNew). Yang perlu keputusan manual (nama mirip pelari di event tujuan,
  // nama tidak dikenali, tidak ada event tujuan) tetap di antrean dengan alasan di p.why; log hanya ditulis saat alasannya berubah.
  async autoApprove() {
    const s = this.s;
    const pending = await s.get("pending") || [];
    if (!pending.length)
      return 0;
    const evs = await loadEvs(s);
    const runners = await loadRunners(s, evs);
    const settings = await s.get("settings") || {};
    const { ev: target, why: noTarget } = autoTarget(evs, settings);
    const handled = await s.get("handled") || [];
    let hasRoute = false;
    if (target)
      hasRoute = settings.useGpx !== false && (await eventRoutes(s, target)).routes.length > 0;
    const hasGroups = !settings.autoEventId && evs.some(grpLive);
    let blocked = settings.autoEventId === "off" ? noTarget || "terima-otomatis dimatikan admin" : hasGroups ? "" : noTarget || "";
    if (target && !hasGroups && AUTO_NEEDS_GPX && !hasRoute)
      blocked = "event tujuan tidak punya rute GPX";
    const key = blocked ? "x:" + blocked + ":" + pending.length : "";
    if (blocked && this._blockLog !== key) {
      this._blockLog = key;
      await this.qlog("tunda", pending.length + " permintaan menunggu admin: " + blocked);
    }
    let n = 0, changed = false;
    const kept = [];
    for (const p of [...pending].reverse()) {
      const ex = p.named === false ? null : runners.find((r) => r.url !== p.url && normName(r.name) === normName(p.name) && detect(r.url) === p.platform && evs.some((e) => e.id === r.eventId));
      if (ex) {
        ex.url = p.url;
        await this.resetLive(ex.id, ex.eventId, true);
        if (p.messageId)
          handled.push(p.messageId);
        n++;
        changed = true;
        const xe = evs.find((e) => e.id === ex.eventId);
        await this.notify("Pelari lanjut", ex.name + " memulai ulang" + (xe ? " di " + xe.name : "") + ", rute dilanjutkan", "rn-ok-" + ex.id + "-" + Date.now());
        await this.qlog("auto", 'LANJUT otomatis: "' + ex.name + '" memulai sesi baru (' + (p.platform || "?") + "), rute & jarak sebelumnya dilanjutkan");
        continue;
      }
      const dups = {};
      for (const e of evs) {
        const d = runners.find((r) => r.eventId === e.id && sameName(r.name, p.name));
        if (d)
          dups[e.id] = { id: d.id, name: d.name };
      }
      if (JSON.stringify(p.dups || {}) !== JSON.stringify(dups)) {
        p.dups = dups;
        changed = true;
      }
      let why = blocked, tgt = target, hasRouteP = hasRoute, how = "";
      if (!why && hasGroups) {
        const cl = classifyPending(p, evs, Date.now());
        if (cl.ev) {
          tgt = cl.ev;
          how = cl.how;
          hasRouteP = settings.useGpx !== false && (await eventRoutes(s, tgt)).routes.length > 0;
        } else {
          tgt = null;
          why = cl.why;
          if (JSON.stringify(p.cand || []) !== JSON.stringify(cl.cand)) {
            p.cand = cl.cand;
            changed = true;
          }
        }
      }
      if (!why) {
        if (p.named === false)
          why = "nama tidak dikenali dari email";
        else if (dups[tgt.id])
          why = 'nama mirip pelari "' + dups[tgt.id].name + '" di event "' + tgt.name + '"';
        else if (runners.filter((r) => r.eventId === tgt.id).length >= 100)
          why = 'event "' + tgt.name + '" sudah 100 pelari';
        else if (runners.some((r) => r.url === p.url))
          why = "link sudah menjadi pelari";
      }
      if (!why) {
        const nr = { id: crypto.randomUUID().slice(0, 8), name: p.name, url: p.url, color: autoColor(runners.length), eventId: tgt.id };
        if (hasRouteP)
          nr.chk = true;
        runners.push(nr);
        if (p.messageId)
          handled.push(p.messageId);
        n++;
        changed = true;
        await this.notify("Pelari diterima", p.name + " masuk ke " + tgt.name + " (otomatis)", "rn-ok-" + nr.id);
        await this.qlog("auto", 'DITERIMA otomatis ke event "' + tgt.name + '": "' + p.name + '" (' + (p.platform || "?") + (how ? ", dipilah lewat " + how : "") + (hasRouteP ? ", lokasi akan dicek ke rute GPX" : ", tanpa cek GPX") + ")");
      } else {
        if (p.why !== why) {
          p.why = why;
          changed = true;
          if (!blocked)
            await this.qlog("tunda", 'MENUNGGU admin: "' + p.name + '" - ' + why);
        }
        kept.unshift(p);
      }
    }
    if (changed) {
      await s.put("runners", runners);
      await s.put("pending", kept);
      await s.put("handled", handled.slice(-500));
    }
    return n;
  }
  // Jadwalkan alarm berikutnya: yang paling awal dari semua event aktif (mulai terjadwal / putaran polling / waktu selesai).
  async rearm() {
    const s = this.s;
    const evs = await loadEvs(s);
    const cfg = await s.get("settings") || {};
    let interval = cfg.interval || 30;
    if (cfg.corosFast && interval > COROS_FAST) {
      const runIds = new Set(evs.filter((e) => e.status === "running").map((e) => e.id));
      if ((await loadRunners(s, evs)).some((r) => runIds.has(r.eventId) && detect(r.url) === "coros"))
        interval = COROS_FAST;
    }
    const now = Date.now();
    let next = Infinity;
    for (const e of evs) {
      if (e.status === "scheduled")
        next = Math.min(next, e.startAt);
      else if (e.status === "running") {
        let n = now + interval * 1e3;
        if (e.endAt && e.endAt < n)
          n = e.endAt;
        next = Math.min(next, n);
      }
    }
    if (next === Infinity)
      await s.deleteAlarm();
    else
      await s.setAlarm(Math.max(next, now + 200));
  }
  // Peringatan keluar jalur: titik terbaru pelari > OFF_ALERT_M dari rute acuan (2 pengecekan berturut-turut) -> satu peringatan.
  // Peringatan menunggu di 'alerts' sampai diambil dan di-ack oleh Apps Script (yang mengirim email).
  async checkOff(ev, pairs) {
    const s = this.s;
    if ((await s.get("settings") || {}).useGpx === false)
      return;
    const er = await eventRoutes(s, ev);
    const pid = er.primary;
    if (!pid)
      return;
    const rt = await s.get("route:" + pid);
    if (!rt || !rt.segs)
      return;
    const fresh = [];
    for (const [r, x] of pairs) {
      if (!x.last || x.last[0] === x.offT || x.status === "ended")
        continue;
      x.offT = x.last[0];
      if (Date.now() - x.last[0] > 9e5)
        continue;
      const d = distToRoute(rt.segs, x.last[1], x.last[2]);
      x.offD = Math.round(d);
      if (d > OFF_ALERT_M) {
        x.offN = (x.offN || 0) + 1;
        if (x.offN >= OFF_CONFIRM && !x.off) {
          x.off = true;
          fresh.push({ id: crypto.randomUUID().slice(0, 8), kind: "offroute", at: Date.now(), runnerId: r.id, name: r.name, distM: Math.round(d), lat: x.last[1], lon: x.last[2], t: x.last[0], event: ev.name, route: (er.routes.find((q) => q.id === pid) || {}).name || "" });
        }
      } else if (d < OFF_CLEAR_M) {
        x.offN = 0;
        x.off = false;
      }
    }
    if (fresh.length)
      await s.put("alerts", fresh.concat(await s.get("alerts") || []).slice(0, 100));
  }
  // Hapus pelari TANPA RIWAYAT: dari daftar, status live, dan semua titik jejaknya (tidak ada di arsip/ekspor).
  async dropRunner(ev, id) {
    const s = this.s;
    for (const k of (await s.list({ prefix: "trk:" + ev.id + ":" + id + ":" })).keys())
      await s.delete(k);
    const live = await this.getLive(ev.id);
    if (live && live.runners[id]) {
      delete live.runners[id];
      await this.putLive(ev.id, live);
    }
  }
  // Pelari hasil terima-otomatis (milik event ini): setelah titik pertamanya ada, cek jaraknya ke rute GPX event.
  // Di dalam (<= ACCEPT_M) -> tetap; di luar -> langsung dihapus tanpa riwayat. Belum ada titik -> tunggu.
  async verifyNew(ev, runners, live) {
    const s = this.s;
    if (!runners.some((r) => r.chk && r.eventId === ev.id))
      return;
    const er = await eventRoutes(s, ev);
    const useGpx = (await s.get("settings") || {}).useGpx !== false;
    const segs = [];
    if (useGpx)
      for (const m of er.routes) {
        const rt = await s.get("route:" + m.id);
        if (rt && rt.segs)
          segs.push(...rt.segs);
      }
    let changed = false;
    for (let i = runners.length - 1; i >= 0; i--) {
      const r = runners[i];
      if (!r.chk || r.eventId !== ev.id)
        continue;
      if (!segs.length) {
        delete r.chk;
        changed = true;
        continue;
      }
      const x = live.runners[r.id];
      if (!x || !x.last)
        continue;
      const dm = distToRoute(segs, x.last[1], x.last[2]);
      if (dm <= ACCEPT_M) {
        delete r.chk;
        changed = true;
        await this.qlog("auto", 'Lokasi OK: "' + r.name + '" ' + Math.round(dm) + ' m dari rute, dipertahankan (event "' + ev.name + '")');
      } else {
        runners.splice(i, 1);
        delete live.runners[r.id];
        await this.dropRunner(ev, r.id);
        changed = true;
        await this.notify("Pelari ditolak", r.name + " di luar rute (" + Math.round(dm) + " m), dihapus otomatis", "rn-drop-" + r.id);
        await this.qlog("tolak", 'DIHAPUS otomatis: "' + r.name + '" ' + Math.round(dm) + " m dari rute GPX (batas " + ACCEPT_M + ' m, event "' + ev.name + '")');
      }
    }
    if (changed)
      await s.put("runners", runners);
  }
  // Pindahkan satu pelari ke event `to` beserta seluruh data lari sebelumnya. Mengembalikan {moved} atau {err}.
  async moveOne(runners, evs, r, to, countInTo) {
    const s = this.s;
    if (to.id === r.eventId)
      return { err: "sudah ada di event ini" };
    if (countInTo >= 100)
      return { err: "event tujuan penuh (100 pelari)" };
    const from = evs.find((e) => e.id === r.eventId);
    let moved = 0, srcLive = null, x = null;
    if (from) {
      srcLive = await this.getLive(from.id);
      x = srcLive.runners[r.id] || null;
    }
    const hasData = !!(x && (x.lastT || x.cl || x.tail && x.tail.length));
    if (hasData && to.status !== "running")
      return { err: "event tujuan belum berjalan, data lari tidak bisa dipindah (tunggu event dimulai)" };
    if (hasData) {
      await this.flush(from.id, r.id, x);
      const fp = "trk:" + from.id + ":" + r.id + ":", tp = "trk:" + to.id + ":" + r.id + ":";
      for (const [k, rows] of await s.list({ prefix: fp })) {
        await s.put(tp + k.slice(fp.length), rows);
        await s.delete(k);
        moved += Array.isArray(rows) ? rows.length : 0;
      }
      delete x.off;
      delete x.offN;
      delete x.offD;
      x.nextAt = 0;
      x.cp = {};
      x.cut = {};
      const dstLive = await this.getLive(to.id);
      dstLive.runners[r.id] = x;
      delete srcLive.runners[r.id];
      await this.putLive(to.id, dstLive);
      await this.putLive(from.id, srcLive);
      await this.rescanCps(to.id, [r.id]);
    } else if (x) {
      delete srcLive.runners[r.id];
      await this.putLive(from.id, srcLive);
    }
    const fromName = from ? from.name : "-";
    if (from)
      await s.delete("elv:" + from.id + ":" + r.id);
    r.eventId = to.id;
    delete r.chk;
    r.moves = (r.moves || []).concat([{ t: Date.now(), from: fromName, to: to.name }]).slice(-10);
    await this.qlog("pindah", 'DIPINDAH: "' + r.name + '" dari "' + fromName + '" ke "' + to.name + '" (' + moved + " titik lari sebelumnya ikut dipindah)");
    await this.notify("Pelari dipindah", r.name + ": " + fromName + " \u2192 " + to.name, "rn-mv-" + r.id + "-" + Date.now());
    return { moved };
  }
  // Satu putaran polling untuk SEMUA event berjalan. Batas subrequest (50) dibagi bersama: pelari yang paling lama belum diambil didahulukan.
  async collectAll(running) {
    const s = this.s;
    const runners = await loadRunners(s, await loadEvs(s));
    const now = Date.now();
    const cfg = await s.get("settings") || {};
    const gateMs = cfg.corosFast ? Math.max(0, (cfg.interval || 30) * 1e3 - 1500) : 0;
    const lives = {}, cand = [];
    for (const ev of running) {
      const live = await this.getLive(ev.id);
      lives[ev.id] = live;
      for (const r of runners.filter((q) => q.eventId === ev.id)) {
        const x = live.runners[r.id] || (live.runners[r.id] = newRs());
        if (x.status === "ended" || x.nextAt > now)
          continue;
        if (gateMs && detect(r.url) !== "coros" && now - x.fetchedAt < gateMs)
          continue;
        cand.push([ev, r, x]);
      }
    }
    cand.sort((a, b) => a[2].fetchedAt - b[2].fetchedAt);
    const due = cand.slice(0, PER_TICK);
    const ctx = { n: 0, cps: {} };
    for (const ev of running)
      ctx.cps[ev.id] = timingOnly(await s.get("cps:" + ev.id));
    await pool(due.map(([ev, r, x]) => () => this.pollOne(ev.id, r, x, ctx)), POOL);
    for (const ev of running) {
      const live = lives[ev.id];
      try {
        await this.checkOff(ev, due.filter((d) => d[0].id === ev.id).map((d) => [d[1], d[2]]));
      } catch (e) {
        await s.put("lastError", "checkOff: " + String(e && e.message || e));
      }
      try {
        await this.checkCutoff(ev, ctx.cps[ev.id], runners.filter((q) => q.eventId === ev.id), live);
      } catch (e) {
        await s.put("lastError", "checkCutoff: " + String(e && e.message || e));
      }
      try {
        await this.verifyNew(ev, runners, live);
      } catch (e) {
        await s.put("lastError", "verifyNew: " + String(e && e.message || e));
      }
      live.updatedAt = Date.now();
      await this.saveLive(ev.id, live);
    }
    for (const ev of running) {
      const mine = runners.filter((r) => r.eventId === ev.id);
      if (mine.length && mine.every((r) => (lives[ev.id].runners[r.id] || {}).status === "ended"))
        await this.finish(ev);
    }
  }
  // Batas waktu checkpoint (cutoff): pelari yang sudah mulai tetapi belum tercatat lewat checkpoint saat batas terlewati -> satu
  // pemberitahuan push + baris log (sekali per pelari per checkpoint). Tidak lewat email Apps Script (formatnya khusus keluar jalur).
  async checkCutoff(ev, cps, mine, live) {
    if (!cps || !cps.length)
      return;
    const now = Date.now(), hits = [];
    for (const c of cps) {
      if (!c.cutoff || now <= c.cutoff)
        continue;
      for (const r of mine) {
        const x = live.runners[r.id];
        if (!x || x.status === "ended" || !x.count || x.cp && x.cp[c.id])
          continue;
        x.cut = x.cut || {};
        if (x.cut[c.id])
          continue;
        x.cut[c.id] = now;
        hits.push([r, c]);
      }
    }
    for (const [r, c] of hits)
      await this.qlog("cutoff", 'LEWAT BATAS: "' + r.name + '" belum melewati "' + c.name + '" (batas ' + new Date(c.cutoff + 7 * 36e5).toISOString().slice(11, 16) + ' WIB, event "' + ev.name + '")');
    if (hits.length)
      await this.notify("Lewat batas waktu", hits.length === 1 ? hits[0][0].name + " belum melewati " + hits[0][1].name : hits.length + " pelari belum melewati batas waktu checkpoint", "cut-" + ev.id + "-" + now);
  }
  // Hitung ulang waktu lewat checkpoint semua pelari event dari SELURUH titik tersimpan (checkpoint diubah / pelari dipindah).
  async rescanCps(eid, rids) {
    const cps = timingOnly(await this.s.get("cps:" + eid));
    const live = await this.getLive(eid);
    for (const id of rids || Object.keys(live.runners)) {
      const x = live.runners[id];
      if (!x)
        continue;
      x.cp = {};
      x.cut = {};
      if (cps.length)
        for (const a of await this.pointsOf(eid, id))
          markCp(x, cps, a[0], a[1], a[2]);
    }
    await this.putLive(eid, live);
  }
  // Akhiri satu event: arsipkan (snapshot pelari), hapus pelari event itu dari daftar live. Event lain tidak terpengaruh.
  async finish(ev) {
    const s = this.s;
    const live = await this.getLive(ev.id);
    for (const id of Object.keys(live.runners))
      await this.flush(ev.id, id, live.runners[id]);
    await this.putLive(ev.id, live);
    const evs0 = await loadEvs(s);
    const all = await loadRunners(s, evs0);
    ev.runners = [];
    for (const r of all.filter((q) => q.eventId === ev.id && !q.chk)) {
      const x = live.runners[r.id] || newRs();
      const sm = await this.summarize(ev, r.id);
      ev.runners.push({ id: r.id, name: r.name, color: r.color, moves: r.moves || [], cp: x.cp || {}, status: x.status, km: kmOf(x), last: lastObj(x.last), firstT: sm.firstT, lastT: sm.lastT, hourly: sm.hourly });
    }
    ev.cps = await s.get("cps:" + ev.id) || [];
    ev.status = "finished";
    ev.endedAt = Date.now();
    await s.put("evs", evs0.filter((e) => e.id !== ev.id));
    await s.put("runners", all.filter((q) => q.eventId !== ev.id));
    await s.put("ev:" + ev.id, ev);
    const events = await s.get("events") || [];
    if (!events.some((e) => e.id === ev.id))
      events.unshift({ id: ev.id, name: ev.name, startedAt: ev.startedAt, endedAt: ev.endedAt, n: ev.runners.length });
    await s.put("events", events);
    await this.qlog("event", 'Event "' + ev.name + '" selesai & diarsipkan (' + ev.runners.length + " pelari)");
    await this.notify("Event berakhir", ev.name + " selesai dengan " + ev.runners.length + " pelari", "ev-end-" + ev.id);
    await this.rearm();
  }
  // Ringkasan per pelari: waktu pertama/terakhir dan jarak per jam sejak mulai event (dari titik tersimpan, satu pelari sekali baca).
  async summarize(ev, rid) {
    const hourly = [];
    let firstT = null, lastT = null, prev = null;
    for (const [, rows] of await this.s.list({ prefix: "trk:" + ev.id + ":" + rid + ":" })) {
      for (const a of rows) {
        if (firstT === null)
          firstT = a[0];
        lastT = a[0];
        if (prev) {
          const h = Math.min(59, Math.max(0, Math.floor((a[0] - ev.startedAt) / 36e5)));
          while (hourly.length <= h)
            hourly.push(0);
          const d = hav(prev[1], prev[2], a[1], a[2]);
          if (d < 500)
            hourly[h] += d;
        }
        prev = a;
      }
    }
    return { firstT, lastT, hourly: hourly.map((m) => +(m / 1e3).toFixed(2)) };
  }
  async pointsOf(eid, rid) {
    const out = [];
    for (const [, rows] of await this.s.list({ prefix: "trk:" + eid + ":" + rid + ":" }))
      for (const a of rows)
        out.push(a);
    const live = await this.getLive(eid);
    const x = live && live.runners[rid];
    if (x && x.tail)
      for (const a of x.tail)
        out.push(a);
    return out;
  }
  // Ekspor: gpx / csv per pelari, atau json untuk seluruh event (runner='all').
  async exportData(b) {
    const s = this.s;
    const evs = await loadEvs(s);
    const eid = String(b.event || evs[0] && evs[0].id || "");
    const ev = evs.find((e) => e.id === eid) || await s.get("ev:" + eid);
    if (!ev)
      return new Response(JSON.stringify({ error: "Event tidak ditemukan" }), { status: 404 });
    const names = {};
    for (const r of ev.runners || (await loadRunners(s, evs)).filter((q) => q.eventId === eid))
      names[r.id] = r.name;
    const slug = /* @__PURE__ */ __name((t) => String(t || "x").replace(/[^\w.-]+/g, "_").slice(0, 40), "slug");
    const head = /* @__PURE__ */ __name((type, ext, base2) => ({ "Content-Type": type + "; charset=utf-8", "Content-Disposition": 'attachment; filename="' + base2 + "." + ext + '"', "Cache-Control": "no-store" }), "head");
    const iso = /* @__PURE__ */ __name((t) => new Date(t).toISOString(), "iso");
    if (b.runner === "all" || b.fmt === "json") {
      const parts = ['{"event":' + JSON.stringify({ id: ev.id, name: ev.name, startedAt: ev.startedAt, endedAt: ev.endedAt || null }) + ',"fields":["t","lat","lon","alt","hr","speed","dist"],"runners":['];
      let first = true;
      const ids = b.runner === "all" ? Object.keys(names) : [String(b.runner)];
      for (const rid2 of ids) {
        const pts2 = await this.pointsOf(eid, rid2);
        parts.push((first ? "" : ",") + '{"id":' + JSON.stringify(rid2) + ',"name":' + JSON.stringify(names[rid2] || rid2) + ',"points":' + JSON.stringify(pts2) + "}");
        first = false;
      }
      parts.push("]}");
      return new Response(parts.join(""), { headers: head("application/json", "json", slug(ev.name) + (b.runner === "all" ? "" : "-" + slug(names[b.runner]))) });
    }
    const rid = String(b.runner || "");
    if (!names[rid])
      return new Response(JSON.stringify({ error: "Pelari tidak ditemukan" }), { status: 404 });
    const pts = await this.pointsOf(eid, rid);
    const base = slug(ev.name) + "-" + slug(names[rid]);
    if (b.fmt === "csv") {
      const lines = ["waktu_utc,lat,lon,alt_m,hr_bpm,speed_mps,jarak_m"];
      for (const a of pts)
        lines.push([iso(a[0]), a[1], a[2], a[3] ?? "", a[4] ?? "", a[5] ?? "", a[6] ?? ""].join(","));
      return new Response(lines.join("\n"), { headers: head("text/csv", "csv", base) });
    }
    const esc = /* @__PURE__ */ __name((t) => String(t).replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]), "esc");
    const g = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<gpx version="1.1" creator="Live Track Map" xmlns="http://www.topografix.com/GPX/1/1">',
      "<metadata><name>" + esc(ev.name) + "</name></metadata>",
      "<trk><name>" + esc(names[rid]) + "</name><trkseg>"
    ];
    for (const a of pts)
      g.push('<trkpt lat="' + a[1] + '" lon="' + a[2] + '">' + (a[3] != null ? "<ele>" + a[3] + "</ele>" : "") + "<time>" + iso(a[0]) + "</time></trkpt>");
    g.push("</trkseg></trk></gpx>");
    return new Response(g.join("\n"), { headers: head("application/gpx+xml", "gpx", base) });
  }
  async markHandled(p) {
    if (!p || !p.messageId)
      return;
    const h = await this.s.get("handled") || [];
    h.push(p.messageId);
    await this.s.put("handled", h.slice(-500));
  }
  async alarm() {
    const s = this.s;
    const evs = await loadEvs(s);
    if (!evs.length)
      return;
    const now = Date.now();
    let started = false;
    for (const ev of evs) {
      if (ev.status === "scheduled" && now >= ev.startAt) {
        ev.status = "running";
        ev.startedAt = now;
        started = true;
        await this.putLive(ev.id, { runners: {} });
        await this.qlog("event", 'Event terjadwal "' + ev.name + '" dimulai; script Google email menyala otomatis');
        await this.notify("Event dimulai", ev.name + " sedang berjalan", "ev-start-" + ev.id);
      }
    }
    if (started) {
      await s.put("evs", evs);
      await this.autoApprove();
    }
    const running = evs.filter((e) => e.status === "running");
    if (running.length) {
      try {
        await this.collectAll(running);
      } catch (e) {
        await s.put("lastError", String(e && e.message || e) + " @" + (/* @__PURE__ */ new Date()).toISOString());
      }
    }
    for (const e of await loadEvs(s)) {
      if (e.status === "running" && e.endAt && Date.now() >= e.endAt)
        await this.finish(e);
    }
    await this.rearm();
  }
  // Nomor versi config: naik tiap ada perubahan yang memengaruhi /api/config (aksi admin, ingest/sync email, log antrean,
  // event mulai/selesai). Ikut di /api/live supaya browser memuat ulang config hanya bila versinya berubah.
  async bumpCfg() {
    const st = await this.s.get("settings") || {};
    st.cfgVer = Math.max(Date.now(), (st.cfgVer || 0) + 1);
    await this.s.put("settings", st);
  }
  async fetch(req) {
    const b = await req.clone().json();
    const res = await this.fetchOp(req);
    if (ADMIN_OPS.includes(b.op)) {
      let ok = true;
      try {
        ok = !(await res.clone().json() || {}).error;
      } catch (e) {
      }
      if (ok)
        await this.bumpCfg();
    }
    return res;
  }
  async fetchOp(req) {
    const b = await req.json();
    const s = this.s;
    const out = /* @__PURE__ */ __name((o) => new Response(JSON.stringify(o === void 0 ? null : o)), "out");
    const bad = /* @__PURE__ */ __name((m) => out({ error: m }), "bad");
    const evs = await loadEvs(s);
    const runners = await loadRunners(s, evs);
    const pending = await s.get("pending") || [];
    const pickEv = /* @__PURE__ */ __name((id, must) => {
      if (id) {
        const e = evs.find((x) => x.id === String(id));
        return e ? { ev: e } : { err: "Event tidak ditemukan atau sudah selesai" };
      }
      if (evs.length === 1)
        return { ev: evs[0] };
      if (evs.length > 1 && must)
        return { err: "Ada " + evs.length + " event aktif: pilih event tujuannya" };
      return { ev: null };
    }, "pickEv");
    const inEv = /* @__PURE__ */ __name((eid) => runners.filter((r) => r.eventId === eid).length, "inEv");
    const routeCtx = /* @__PURE__ */ __name(async () => {
      const pe = pickEv(b.eventId, true);
      if (pe.err)
        return { err: pe.err };
      if (!pe.ev)
        return { err: "Rute GPX diunggah untuk event (berjalan atau terjadwal). Buat event dulu; GPX bersifat opsional." };
      const er = await eventRoutes(s, pe.ev);
      return { ev: pe.ev, routes: er.routes, primary: er.primary };
    }, "routeCtx");
    const settings = Object.assign({ interval: 30 }, await s.get("settings") || {});
    const newId = /* @__PURE__ */ __name(() => crypto.randomUUID().slice(0, 8), "newId");
    switch (b.op) {
      case "get": {
        const evRoutes = {};
        for (const e of evs)
          evRoutes[e.id] = await eventRoutes(s, e);
        return out({ qlog: (await s.get("qlog") || []).slice(0, 60), runners, pending, evRoutes, settings, active: evs.map(pubEvent), events: await s.get("events") || [] });
      }
      case "live": {
        const rs = {};
        let upd = 0;
        for (const ev of evs) {
          if (ev.status !== "running")
            continue;
          const live = await this.getLive(ev.id);
          for (const [id, x] of Object.entries(live.runners)) {
            rs[id] = { status: x.status, message: x.message, src: x.src, note: x.note || "", fetchedAt: x.fetchedAt, count: x.count, km: kmOf(x), last: lastObj(x.last), pace: paceOf(x), cp: x.cp || {} };
          }
          upd = Math.max(upd, live.updatedAt || 0);
        }
        return out({ events: evs.map(pubEvent), interval: settings.interval, runners: rs, updatedAt: upd, cfgVer: settings.cfgVer || 0 });
      }
      case "tracks": {
        const eid = String(b.event || evs[0] && evs[0].id || "");
        const ev = evs.find((e) => e.id === eid) || await s.get("ev:" + eid);
        if (!ev)
          return out({ event: null, tracks: {} });
        const rows = await s.list({ prefix: "trk:" + eid + ":" });
        const by = {};
        for (const [k, v] of rows) {
          const rid = k.split(":")[2];
          (by[rid] = by[rid] || []).push(...v);
        }
        const live = await this.getLive(eid);
        for (const [rid, x] of Object.entries(live.runners))
          if (x.tail && x.tail.length)
            (by[rid] = by[rid] || []).push(...x.tail);
        const tracks = {}, splits = {};
        for (const [rid, arr] of Object.entries(by)) {
          tracks[rid] = thin(arr, MAX_SEND).map((a) => [Math.round(a[0] / 1e3), a[1], a[2]]);
          splits[rid] = splitsOf(arr);
          if (splits[rid].g === null && arr.length > 5) {
            const ck2 = "elv:" + eid + ":" + rid, c = await s.get(ck2), now = Date.now();
            const fresh = c && (ev.endedAt ? c.n === arr.length : now - c.at < 3e5);
            if (fresh && c.g !== null) {
              splits[rid].g = c.g;
              splits[rid].ge = 1;
            } else if (!fresh) {
              const g2 = await estimateGain(arr);
              await s.put(ck2, { n: arr.length, at: now, g: g2 });
              if (g2 !== null) {
                splits[rid].g = g2;
                splits[rid].ge = 1;
              }
            }
          }
        }
        const rr = await eventRoutes(s, ev);
        return out({ event: Object.assign(pubEvent(ev), { runners: ev.runners || null }), tracks, splits, routes: rr.routes, primary: rr.primary, cps: ev.cps || await s.get("cps:" + eid) || [] });
      }
      case "export":
        return this.exportData(b);
      case "startEvent": {
        if (evs.length >= MAX_ACTIVE_EVENTS)
          return bad("Maksimal " + MAX_ACTIVE_EVENTS + " event aktif bersamaan");
        const name = cleanName(b.name, "");
        if (!name)
          return bad("Nama event wajib diisi");
        if (evs.some((e) => e.name.toLowerCase() === name.toLowerCase()))
          return bad('Sudah ada event aktif bernama "' + name + '"');
        const now = Date.now();
        const startAt = +b.startAt > 0 ? +b.startAt : 0;
        const endAt = +b.endAt > 0 ? +b.endAt : 0;
        if (endAt && endAt <= Math.max(now, startAt))
          return bad("Waktu selesai harus setelah waktu mulai");
        if (endAt && endAt > now + 14 * 864e5)
          return bad("Waktu selesai terlalu jauh (maks 14 hari)");
        const id = newId();
        let adopted = 0;
        for (const r of runners)
          if (!r.eventId) {
            r.eventId = id;
            adopted++;
          }
        if (adopted)
          await s.put("runners", runners);
        if (startAt > now + 5e3) {
          evs.push({ id, name, status: "scheduled", startAt, endAt: endAt || null });
          await s.put("evs", evs);
          await this.qlog("event", 'Event "' + name + '" dijadwalkan ' + new Date(startAt).toISOString());
          await this.rearm();
          return out({ ok: true, id, scheduled: true });
        }
        evs.push({ id, name, status: "running", startedAt: now, endAt: endAt || null });
        await s.put("evs", evs);
        await this.putLive(id, { runners: {} });
        await this.qlog("event", 'Event "' + name + '" dimulai (' + evs.filter((e) => e.status === "running").length + " event berjalan)");
        await this.notify("Event dimulai", name + " sedang berjalan", "ev-start-" + id);
        await this.autoApprove();
        await s.setAlarm(now + 500);
        return out({ ok: true, id });
      }
      case "startGroup": {
        const gname = cleanName(b.name, "");
        if (!gname)
          return bad("Nama event wajib diisi");
        const cats = (Array.isArray(b.cats) ? b.cats : []).slice(0, MAX_ACTIVE_EVENTS);
        if (!cats.length)
          return bad("Isi minimal satu kategori");
        if (evs.length + cats.length > MAX_ACTIVE_EVENTS)
          return bad("Maksimal " + MAX_ACTIVE_EVENTS + " event aktif bersamaan (sekarang " + evs.length + ", akan ditambah " + cats.length + ")");
        const now = Date.now(), clamp = /* @__PURE__ */ __name((v, d) => Number.isFinite(+v) && +v >= 0 ? Math.min(180, Math.round(+v)) : d, "clamp");
        const wb = clamp(b.winBefore, 30), wa = clamp(b.winAfter, 30), gid = newId(), made = [], tags = /* @__PURE__ */ new Set(), labels = /* @__PURE__ */ new Set();
        for (const c of cats) {
          const cat = cleanName(c && c.cat, "").slice(0, 20);
          if (!cat)
            return bad("Nama kategori wajib diisi");
          if (labels.has(cat.toLowerCase()))
            return bad('Kategori "' + cat + '" ganda');
          labels.add(cat.toLowerCase());
          const startAt = +c.startAt;
          if (!(startAt > 0))
            return bad('Jam start kategori "' + cat + '" wajib diisi');
          const cot = +c.cotH;
          if (!(cot > 0) || cot > 168)
            return bad('COT kategori "' + cat + '" harus 1-168 jam');
          const endAt = startAt + Math.round(cot * 36e5);
          if (endAt <= now)
            return bad('Kategori "' + cat + '" sudah melewati COT');
          if (endAt > now + 14 * 864e5)
            return bad('COT kategori "' + cat + '" melebihi 14 hari dari sekarang');
          const tag = (String(c.tag || "").toLowerCase().replace(/[^a-z0-9_-]/g, "") || cat.toLowerCase().replace(/[^a-z0-9_-]/g, "")).slice(0, 20);
          if (!tag)
            return bad('Tag email kategori "' + cat + '" tidak valid');
          if (tags.has(tag))
            return bad('Tag email "' + tag + '" ganda');
          tags.add(tag);
          const name = (gname + " " + cat).slice(0, 60);
          if (evs.some((e) => e.name.toLowerCase() === name.toLowerCase()))
            return bad('Sudah ada event aktif bernama "' + name + '"');
          const kw = (Array.isArray(c.kw) ? c.kw : String(c.kw || "").split(",")).map((x) => cleanName(x, "").toLowerCase()).filter(Boolean).slice(0, 5);
          made.push({ id: newId(), name, cat, tag, kw, cot, startAt, endAt, grp: { id: gid, name: gname, wb, wa } });
        }
        for (const m of made) {
          if (m.startAt > now + 5e3)
            m.status = "scheduled";
          else {
            m.status = "running";
            m.startedAt = now;
            delete m.startAt;
          }
          evs.push(m);
        }
        await s.put("evs", evs);
        for (const m of made)
          if (m.status === "running")
            await this.putLive(m.id, { runners: {} });
        await this.qlog("event", 'Event lanjutan "' + gname + '" dibuat: ' + made.map((m) => m.cat + " (" + (m.status === "scheduled" ? "start " + new Date(m.startAt).toISOString() : "berjalan") + ", COT " + m.cot + " jam)").join(", "));
        await this.rearm();
        await this.autoApprove();
        await s.setAlarm(now + 500);
        return out({ ok: true, group: gid, ids: made.map((m) => m.id), scheduled: made.filter((m) => m.status === "scheduled").length });
      }
      case "updateEvent": {
        const ev = evs.find((e) => e.id === String(b.id || ""));
        if (!ev)
          return bad("Event tidak ditemukan atau sudah diarsipkan");
        const now = Date.now();
        if (b.name !== void 0) {
          const nm = cleanName(b.name, "");
          if (!nm)
            return bad("Nama event wajib diisi");
          if (evs.some((e) => e.id !== ev.id && e.name.toLowerCase() === nm.toLowerCase()))
            return bad('Sudah ada event aktif bernama "' + nm + '"');
          ev.name = nm;
        }
        let startNow = false;
        if (b.startAt !== void 0) {
          if (ev.status !== "scheduled") {
            if (+b.startAt > 0)
              return bad("Waktu mulai tidak bisa diubah setelah event berjalan");
          } else if (+b.startAt > now + 5e3)
            ev.startAt = +b.startAt;
          else
            startNow = true;
        }
        if (b.endAt !== void 0) {
          const endAt = +b.endAt > 0 ? +b.endAt : 0;
          const from = ev.status === "scheduled" && !startNow ? ev.startAt : now;
          if (endAt && endAt <= Math.max(now, from))
            return bad("Waktu selesai harus setelah waktu mulai");
          if (endAt && endAt > now + 14 * 864e5)
            return bad("Waktu selesai terlalu jauh (maks 14 hari)");
          ev.endAt = endAt || null;
        }
        if (startNow) {
          ev.status = "running";
          ev.startedAt = now;
          delete ev.startAt;
          await this.putLive(ev.id, { runners: {} });
        }
        await s.put("evs", evs);
        await this.qlog("event", 'Event "' + ev.name + '" diubah' + (startNow ? " dan dimulai sekarang" : ""));
        if (startNow)
          await this.notify("Event dimulai", ev.name + " sedang berjalan", "ev-start-" + ev.id);
        if (startNow) {
          await this.autoApprove();
          await s.setAlarm(now + 500);
        } else
          await this.rearm();
        return out({ ok: true, id: ev.id, started: startNow });
      }
      case "pushKey":
        return out({ key: (await this.vapidKeys()).pub });
      case "pushSubscribe": {
        const sb = b.sub || {}, k = sb.keys || {};
        let okKey = false;
        try {
          okKey = b64uDec(k.p256dh).length === 65 && b64uDec(k.auth).length >= 16;
        } catch (e) {
          okKey = false;
        }
        if (!/^https:\/\//.test(String(sb.endpoint || "")) || String(sb.endpoint).length > 700 || !okKey)
          return bad("Langganan notifikasi tidak valid");
        const now = Date.now();
        const subs = (await s.get("pushsubs") || []).filter((x) => x.endpoint !== sb.endpoint && x.exp > now);
        subs.push({ endpoint: String(sb.endpoint), p256dh: k.p256dh, auth: k.auth, exp: now + 24 * 3600 * 1e3, at: now });
        await s.put("pushsubs", subs.slice(-20));
        if (b._origin)
          await s.put("pushorigin", String(b._origin));
        return out({ ok: true, n: subs.length });
      }
      case "pushUnsubscribe": {
        await s.put("pushsubs", (await s.get("pushsubs") || []).filter((x) => x.endpoint !== String(b.endpoint || "")));
        return out({ ok: true });
      }
      case "pushTest": {
        await this.notify("Tes notifikasi", "Notifikasi Live Track aktif di perangkat admin ini.", "test");
        return out({ ok: true });
      }
      case "loginCheck": {
        const g = await s.get("lg:" + String(b.ip)) || { n: 0, until: 0 }, now = Date.now();
        if (g.until > now)
          return out({ blocked: true, wait: g.until - now, n: g.n });
        return out({ blocked: false, n: g.t && now - g.t <= 9e5 ? g.n : 0 });
      }
      case "loginFail": {
        const k = "lg:" + String(b.ip), now = Date.now();
        let g = await s.get(k) || { n: 0, t: 0, until: 0 };
        if (!g.t || now - g.t > 9e5)
          g = { n: 0, t: now, until: 0 };
        g.n++;
        if (g.n >= 5)
          g.until = now + 9e5;
        await s.put(k, g);
        await this.qlog("auto", "Login admin gagal (" + g.n + "x)" + (g.until ? "; IP diblokir 15 menit" : ""));
        return out({ ok: true });
      }
      case "loginOk": {
        await s.delete("lg:" + String(b.ip));
        return out({ ok: true });
      }
      case "endEvent": {
        const pe = pickEv(b.id || b.eventId, true);
        if (pe.err)
          return bad(pe.err);
        const ev = pe.ev;
        if (!ev)
          return bad("Tidak ada event yang berjalan");
        if (ev.status === "scheduled") {
          for (const r of runners)
            if (r.eventId === ev.id)
              r.eventId = null;
          await s.put("runners", runners);
          await s.put("evs", evs.filter((e) => e.id !== ev.id));
          await this.qlog("event", 'Jadwal event "' + ev.name + '" dibatalkan');
          await this.rearm();
          return out({ ok: true, cancelled: true });
        }
        await this.finish(ev);
        return out({ ok: true });
      }
      case "deleteEvent": {
        const id = String(b.id);
        const act = evs.find((e) => e.id === id);
        if (act && act.status === "running")
          return bad("Event masih berjalan");
        for (const k of (await s.list({ prefix: "trk:" + id + ":" })).keys())
          await s.delete(k);
        for (const r of await s.get("routes:" + id) || [])
          await s.delete("route:" + r.id);
        await s.delete("routes:" + id);
        await s.delete("primary:" + id);
        await s.delete("cps:" + id);
        await this.dropLive(id);
        await s.delete("ev:" + id);
        await s.put("events", (await s.get("events") || []).filter((e) => e.id !== id));
        if (act) {
          await s.put("evs", evs.filter((e) => e.id !== id));
          await s.put("runners", runners.filter((r) => r.eventId !== id));
          await this.rearm();
        }
        return out({ ok: true });
      }
      case "setSettings": {
        if (b.interval !== void 0) {
          const iv = +b.interval;
          if (![10, 15, 30, 60].includes(iv))
            return bad("Interval tidak valid");
          settings.interval = iv;
        }
        if (b.useGpx !== void 0)
          settings.useGpx = !!b.useGpx;
        if (b.corosFast !== void 0) {
          settings.corosFast = !!b.corosFast;
          await this.qlog("auto", "Polling COROS 5 detik " + (settings.corosFast ? "DIAKTIFKAN" : "DIMATIKAN") + " oleh admin");
        }
        if (b.emailScript !== void 0) {
          const auto = emailAuto(evs), val = !!b.emailScript;
          settings.emailOverride = val === auto ? null : { val, base: auto };
          await this.qlog("auto", "Script Google email " + (val ? "DIAKTIFKAN" : "DIMATIKAN") + " oleh admin" + (val === auto ? " (kembali otomatis)" : " (manual)"));
        }
        if (b.autoEventId !== void 0) {
          const v = String(b.autoEventId || "");
          if (v && v !== "off" && !evs.some((e) => e.id === v))
            return bad("Event tujuan terima-otomatis tidak ditemukan");
          settings.autoEventId = v;
          await this.qlog("auto", "Target terima-otomatis: " + (v === "off" ? "DIMATIKAN" : v ? '"' + evs.find((e) => e.id === v).name + '"' : "otomatis (event berjalan tertua)"));
        }
        await s.put("settings", settings);
        if (b.autoEventId !== void 0)
          await this.autoApprove();
        return out({ ok: true });
      }
      case "route":
        return out(await s.get("route:" + String(b.id)));
      case "ingest": {
        const url = validRunnerUrl(b.url);
        if (!url)
          return bad("Link tidak valid (butuh livetrack.garmin.com/session/\u2026/token/\u2026 atau s.coros.com)");
        const rejected = await s.get("rejected") || [];
        const who = cleanName(b.runnerName, "") || guessName(b.subject, b.fromName, b.senderEmail) || "Pelari baru";
        if (runners.some((r) => r.url === url)) {
          await this.qlog("duplikat", 'Request masuk (ingest) "' + who + '" diabaikan: link sudah menjadi pelari');
          return out({ ok: true, status: "duplicate", message: "Sudah menjadi pelari" });
        }
        if (pending.some((p) => p.url === url)) {
          await this.qlog("duplikat", 'Request masuk (ingest) "' + who + '" diabaikan: sudah ada di antrean');
          return out({ ok: true, status: "duplicate", message: "Sudah ada di antrean" });
        }
        if (rejected.includes(url)) {
          await this.qlog("duplikat", 'Request masuk (ingest) "' + who + '" diabaikan: pernah ditolak admin');
          return out({ ok: true, status: "duplicate", message: "Pernah ditolak admin" });
        }
        if (pending.length >= 200) {
          await this.qlog("tolak", 'Request masuk (ingest) "' + who + '" ditolak sistem: antrean penuh (200)');
          return bad("Antrean penuh (200). Proses atau tolak sebagian dulu.");
        }
        const email = String(b.senderEmail || "").slice(0, 120);
        const entry = {
          id: newId(),
          name: who,
          named: who !== "Pelari baru",
          email,
          platform: detect(url),
          url,
          tags: plusTags(b.to),
          messageId: String(b.messageId || "").slice(0, 40) || void 0,
          subject: String(b.subject || "").slice(0, 150),
          receivedAt: Number.isFinite(Date.parse(b.receivedAt)) ? new Date(b.receivedAt).toISOString() : (/* @__PURE__ */ new Date()).toISOString()
        };
        pending.unshift(entry);
        await s.put("pending", pending);
        await this.qlog("masuk", 'Request masuk (ingest): "' + entry.name + '" (' + (entry.platform || "?") + ", " + (email || "email ?") + ")");
        const autoN = await this.autoApprove();
        return out({ ok: true, status: autoN ? "accepted" : "queued", id: entry.id, name: entry.name });
      }
      case "sync": {
        if (!emailOn(settings, evs))
          return out({ ok: true, enabled: false, queued: 0, dup: 0, invalid: 0, pruned: 0, markRead: [], alerts: [] });
        settings.emailScriptSeen = Date.now();
        await s.put("settings", settings);
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 200);
        const rejected = await s.get("rejected") || [];
        const handled = await s.get("handled") || [];
        const markRead = [], seen = /* @__PURE__ */ new Set();
        let queued = 0, dup = 0, invalid = 0;
        for (const it of items) {
          const mid = String(it && it.messageId || "").slice(0, 40);
          if (!mid) {
            invalid++;
            continue;
          }
          seen.add(mid);
          const url = validRunnerUrl(it.url);
          if (!url) {
            invalid++;
            markRead.push(mid);
            await this.qlog("duplikat", 'Email diabaikan (link tidak valid): "' + String(it.subject || "").slice(0, 80) + '"');
            continue;
          }
          if (handled.includes(mid) || rejected.includes(url) || runners.some((r) => r.url === url)) {
            markRead.push(mid);
            continue;
          }
          if (pending.some((p) => p.url === url)) {
            dup++;
            continue;
          }
          if (pending.length >= 200) {
            await this.qlog("tolak", "Request masuk ditolak sistem: antrean penuh (200)");
            continue;
          }
          const email = String(it.senderEmail || "").slice(0, 120);
          const guessed = cleanName(it.runnerName, "") || guessName(it.subject, it.fromName, email);
          pending.unshift({
            id: newId(),
            messageId: mid,
            name: guessed || "Pelari baru",
            named: !!guessed,
            email,
            platform: detect(url),
            url,
            tags: plusTags(it.to),
            subject: String(it.subject || "").slice(0, 150),
            receivedAt: Number.isFinite(Date.parse(it.receivedAt)) ? new Date(it.receivedAt).toISOString() : (/* @__PURE__ */ new Date()).toISOString()
          });
          queued++;
          await this.qlog("masuk", 'Request masuk (sync): "' + (guessed || "Pelari baru") + '" (' + (detect(url) || "?") + ", " + (email || "email ?") + ")");
        }
        const keep = pending.filter((p) => !p.messageId || seen.has(p.messageId));
        const pruned = pending.length - keep.length;
        if (pruned)
          await this.qlog("pangkas", pruned + " permintaan dihapus dari antrean (email sudah dibaca/dihapus di Gmail)");
        if (queued || pruned)
          await s.put("pending", keep);
        const auto = await this.autoApprove();
        return out({ ok: true, queued, dup, invalid, pruned, auto, markRead, alerts: (await s.get("alerts") || []).slice(0, 20) });
      }
      case "ackAlerts": {
        const ids = new Set(Array.isArray(b.ids) ? b.ids.map(String) : []);
        await s.put("alerts", (await s.get("alerts") || []).filter((a) => !ids.has(a.id)));
        return out({ ok: true });
      }
      case "approvePending": {
        const i = pending.findIndex((p2) => p2.id === b.id);
        if (i < 0)
          return bad("Item antrean tidak ditemukan");
        const p = pending[i];
        if (runners.some((r) => r.url === p.url)) {
          pending.splice(i, 1);
          await this.markHandled(p);
          await s.put("pending", pending);
          await this.qlog("duplikat", 'Terima manual "' + p.name + '" dibatalkan: link sudah menjadi pelari');
          return bad("Link ini sudah menjadi pelari");
        }
        if (b.replaceId) {
          const t = runners.find((r) => r.id === b.replaceId);
          if (!t)
            return bad("Pelari yang akan diganti tidak ditemukan");
          t.url = p.url;
          pending.splice(i, 1);
          await this.markHandled(p);
          await this.resetLive(t.id, t.eventId, true);
          await s.put("runners", runners);
          await s.put("pending", pending);
          const te = evs.find((e) => e.id === t.eventId);
          await this.notify("Pelari diterima", t.name + ": link diganti" + (te ? " di " + te.name : ""), "rn-ok-" + t.id);
          await this.qlog("terima", 'DITERIMA admin (ganti link) di event "' + (te ? te.name : "-") + '": "' + t.name + '"');
          return out({ ok: true, replaced: t.name });
        }
        let pe, created = false;
        const nn = cleanName(b.newEventName, "");
        if (nn) {
          if (evs.length >= MAX_ACTIVE_EVENTS)
            return bad("Maksimal " + MAX_ACTIVE_EVENTS + " event aktif bersamaan");
          if (evs.some((e) => e.name.toLowerCase() === nn.toLowerCase()))
            return bad('Sudah ada event aktif bernama "' + nn + '": pilih event itu');
          const nev = { id: newId(), name: nn, status: "running", startedAt: Date.now(), endAt: null };
          evs.push(nev);
          await s.put("evs", evs);
          await this.putLive(nev.id, { runners: {} });
          for (const r of runners)
            if (!r.eventId)
              r.eventId = nev.id;
          await this.qlog("event", 'Event "' + nn + '" dibuat dari antrean dan langsung dimulai');
          await this.notify("Event dimulai", nn + " sedang berjalan", "ev-start-" + nev.id);
          pe = { ev: nev };
          created = true;
        } else
          pe = pickEv(b.eventId, true);
        if (pe.err)
          return bad(pe.err);
        if (!pe.ev)
          return bad("Belum ada event berjalan: pilih event atau isi nama event baru");
        const eid = pe.ev.id;
        if (inEv(eid) >= 100)
          return bad("Maksimal 100 pelari per event");
        runners.push({ id: newId(), name: cleanName(b.name, p.name), url: p.url, color: OKCOLOR.test(b.color) ? b.color : "#e6194b", eventId: eid });
        pending.splice(i, 1);
        await this.markHandled(p);
        await s.put("runners", runners);
        await s.put("pending", pending);
        await this.notify("Pelari diterima", cleanName(b.name, p.name) + " masuk ke " + pe.ev.name, "rn-ok-" + p.id);
        await this.qlog("terima", 'DITERIMA admin ke event "' + pe.ev.name + '"' + (created ? " (baru)" : "") + ': "' + cleanName(b.name, p.name) + '" (' + (p.platform || "?") + ")");
        if (created)
          await s.setAlarm(Date.now() + 500);
        return out({ ok: true, eventId: eid });
      }
      case "rejectPending": {
        const p = pending.find((x) => x.id === b.id);
        if (!p)
          return bad("Item antrean tidak ditemukan");
        const rejected = await s.get("rejected") || [];
        rejected.push(p.url);
        await s.put("rejected", rejected.slice(-300));
        await this.markHandled(p);
        await s.put("pending", pending.filter((x) => x.id !== b.id));
        await this.notify("Pelari ditolak", p.name + " ditolak admin", "rn-no-" + p.id);
        await this.qlog("tolak", 'DITOLAK admin: "' + p.name + '" (' + (p.platform || "?") + ", " + (p.email || "email ?") + ")");
        return out({ ok: true });
      }
      case "addRunner": {
        const pe = pickEv(b.eventId, true);
        if (pe.err)
          return bad(pe.err);
        const eid = pe.ev ? pe.ev.id : null;
        if (inEv(eid) >= 100)
          return bad("Maksimal 100 pelari per event");
        const url = validRunnerUrl(b.url);
        if (!url)
          return bad("Link tidak valid. Pakai link livetrack.garmin.com (\u2026/session/\u2026/token/\u2026) atau s.coros.com");
        if (runners.some((r) => r.url === url))
          return bad("Link ini sudah ditambahkan");
        runners.push({ id: newId(), name: cleanName(b.name, "Pelari " + (inEv(eid) + 1)), url, color: OKCOLOR.test(b.color) ? b.color : "#e6194b", eventId: eid });
        await s.put("runners", runners);
        return out({ ok: true });
      }
      case "importRunners": {
        const pe = pickEv(b.eventId, true);
        if (pe.err)
          return bad(pe.err);
        const eid = pe.ev ? pe.ev.id : null;
        let added = 0, dup = 0, bad_ = 0;
        for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 200)) {
          const url = validRunnerUrl(it && it.url);
          if (!url) {
            bad_++;
            continue;
          }
          if (runners.some((r) => r.url === url)) {
            dup++;
            continue;
          }
          if (inEv(eid) >= 100) {
            bad_++;
            continue;
          }
          runners.push({ id: it && it.id && /^[\w-]{1,20}$/.test(String(it.id)) ? String(it.id) : newId(), name: cleanName(it.name, "Pelari " + (inEv(eid) + 1)), url, color: OKCOLOR.test(it.color) ? it.color : "#e6194b", eventId: eid });
          added++;
        }
        await s.put("runners", runners);
        return out({ ok: true, added, dup, bad: bad_ });
      }
      case "updateRunner": {
        const r = runners.find((x) => x.id === b.id);
        if (!r)
          return bad("Pelari tidak ditemukan");
        if (b.name !== void 0)
          r.name = cleanName(b.name, r.name);
        if (b.color !== void 0 && OKCOLOR.test(b.color))
          r.color = b.color;
        if (b.url !== void 0) {
          const url = validRunnerUrl(b.url);
          if (!url)
            return bad("Link tidak valid");
          if (r.url !== url) {
            r.url = url;
            await this.resetLive(r.id, r.eventId, true);
          }
        }
        await s.put("runners", runners);
        return out({ ok: true });
      }
      case "moveRunner": {
        const to = evs.find((e) => e.id === String(b.toEventId || ""));
        if (!to)
          return bad("Event tujuan tidak ditemukan atau sudah selesai");
        const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 100) : [String(b.id || "")];
        const done = [], fail2 = [];
        let movedPts = 0;
        for (const id of ids) {
          const r = runners.find((x) => x.id === id);
          if (!r) {
            fail2.push("pelari tidak ditemukan");
            continue;
          }
          const res = await this.moveOne(runners, evs, r, to, inEv(to.id));
          if (res.err)
            fail2.push(r.name + ": " + res.err);
          else {
            done.push(r.name);
            movedPts += res.moved;
          }
        }
        if (!done.length)
          return bad(fail2[0] || "Tidak ada pelari dipindah");
        await s.put("runners", runners);
        await s.setAlarm(Date.now() + 500);
        return out({ ok: true, count: done.length, moved: movedPts, to: to.name, failed: fail2 });
      }
      case "setCheckpoints": {
        const pe = pickEv(b.eventId, true);
        if (pe.err)
          return bad(pe.err);
        if (!pe.ev)
          return bad("Buat event dulu untuk mengatur checkpoint");
        const list = [];
        for (const c of (Array.isArray(b.items) ? b.items : []).slice(0, MAX_CP)) {
          if (!c || !isFinite(c.lat) || !isFinite(c.lon) || Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180)
            continue;
          list.push({ id: /^[\w-]{1,8}$/.test(String(c.id || "")) ? String(c.id) : newId(), name: cleanName(c.name, "CP " + (list.length + 1)), lat: +(+c.lat).toFixed(5), lon: +(+c.lon).toFixed(5), cutoff: +c.cutoff > 0 ? Math.round(+c.cutoff) : 0, type: CP_TYPES.includes(c.type) ? c.type : "cp", timing: !(c.timing === false || c.timing === 0) });
        }
        await s.put("cps:" + pe.ev.id, list);
        if (pe.ev.status === "running")
          await this.rescanCps(pe.ev.id);
        await this.qlog("event", 'Checkpoint event "' + pe.ev.name + '" diatur: ' + list.length + " titik");
        return out({ ok: true, n: list.length });
      }
      case "removeRunner": {
        await s.put("runners", runners.filter((x) => x.id !== b.id));
        return out({ ok: true });
      }
      case "addRoute": {
        const rc = await routeCtx();
        if (rc.err)
          return bad(rc.err);
        const evNow = rc.ev, routes = rc.routes;
        if (routes.length >= 10)
          return bad("Maksimal 10 rute GPX");
        const rt = b.route || {};
        const segs = [];
        let n = 0;
        for (const seg of (Array.isArray(rt.segs) ? rt.segs : []).slice(0, 50)) {
          if (!Array.isArray(seg))
            continue;
          const cs = [];
          for (const p of seg.slice(0, 5e3)) {
            if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180)
              cs.push(p[2] !== void 0 && p[2] !== null && isFinite(p[2]) && Math.abs(p[2]) < 1e4 ? [+(+p[0]).toFixed(5), +(+p[1]).toFixed(5), Math.round(+p[2])] : [+(+p[0]).toFixed(5), +(+p[1]).toFixed(5)]);
          }
          if (cs.length > 1) {
            segs.push(cs);
            n += cs.length;
          }
        }
        if (!n)
          return bad("Rute tidak berisi titik");
        if (n > 6e3)
          return bad("Rute terlalu besar");
        const wpts = [];
        for (const w of (Array.isArray(rt.wpts) ? rt.wpts : []).slice(0, 200)) {
          if (w && isFinite(w.lat) && isFinite(w.lon))
            wpts.push({ lat: +(+w.lat).toFixed(5), lon: +(+w.lon).toFixed(5), name: cleanName(w.name, ""), sym: String(w.sym || "").replace(/[^\w .,/&()-]/g, "").slice(0, 40) });
        }
        const id = newId();
        const meta = { id, name: cleanName(rt.name, "Rute " + (routes.length + 1)), km: Math.max(0, +rt.km || 0), color: OKCOLOR.test(rt.color) ? rt.color : "#7c3aed", n };
        await s.put("route:" + id, { segs, wpts });
        routes.push(meta);
        await s.put("routes:" + evNow.id, routes);
        await this.autoApprove();
        return out({ ok: true, id });
      }
      case "removeRoute": {
        const rc = await routeCtx();
        if (rc.err)
          return bad(rc.err);
        const evNow = rc.ev, routes = rc.routes;
        if (!routes.some((r) => r.id === b.id))
          return bad("Rute tidak ditemukan");
        await s.delete("route:" + String(b.id));
        await s.put("routes:" + evNow.id, routes.filter((r) => r.id !== b.id));
        return out({ ok: true });
      }
      case "setPrimary": {
        const rc = await routeCtx();
        if (rc.err)
          return bad(rc.err);
        const evNow = rc.ev, routes = rc.routes;
        if (!routes.some((r) => r.id === b.id))
          return bad("Rute tidak ditemukan");
        await s.put("primary:" + evNow.id, b.id);
        return out({ ok: true });
      }
      default:
        return bad("Operasi tidak dikenal");
    }
  }
};
__name(Store, "Store");
var ADMIN_OPS = ["addRunner", "importRunners", "updateRunner", "moveRunner", "setCheckpoints", "removeRunner", "addRoute", "removeRoute", "setPrimary", "approvePending", "rejectPending", "setSettings", "startEvent", "startGroup", "updateEvent", "endEvent", "deleteEvent"];
Store.__test = { addPoint, carryRs, kmOf, classifyPending, plusTags, kwHit, emailAuto };
var worker_default = {
  async fetch(request, env) {
    const u = new URL(request.url);
    try {
      if (request.method === "GET" && u.pathname === "/api/script") {
        if (!env.INGEST_SECRET)
          return fail("INGEST_SECRET belum diset di Worker", 503);
        const h0 = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
        if (!safeEq(h0, env.INGEST_SECRET)) {
          await new Promise((r) => setTimeout(r, 600));
          return fail("Unauthorized", 401);
        }
        const st0 = await getState(env, true);
        return jsonRes({ enabled: emailOn(st0.settings, st0.active) });
      }
      if (request.method === "POST" && (u.pathname === "/api/ingest" || u.pathname === "/" || u.pathname === "/api/sync" || u.pathname === "/api/ack")) {
        if (!env.INGEST_SECRET)
          return fail("INGEST_SECRET belum diset di Worker", 503);
        const h = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
        if (!safeEq(h, env.INGEST_SECRET)) {
          await new Promise((r2) => setTimeout(r2, 600));
          return fail("Unauthorized", 401);
        }
        if (u.pathname === "/api/ack") {
          const ab = await request.json().catch(() => null);
          return jsonRes(await storeCall(env, { op: "ackAlerts", ids: ab && ab.ids }));
        }
        if (u.pathname === "/api/sync") {
          const sb = await request.json().catch(() => null);
          if (!sb || !Array.isArray(sb.items))
            return fail("Body harus {items:[...]}");
          const sr = await storeCall(env, { op: "sync", items: sb.items });
          STATE = null;
          return jsonRes(sr);
        }
        const b = await request.json().catch(() => null);
        if (!b || typeof b !== "object")
          return fail("Body harus JSON");
        if (!validRunnerUrl(b.liveTrackUrl))
          return fail("liveTrackUrl tidak valid (butuh livetrack.garmin.com/session/\u2026/token/\u2026 atau s.coros.com)");
        const r = await storeCall(env, { op: "ingest", url: b.liveTrackUrl, runnerName: b.runnerName, fromName: b.fromName, senderEmail: b.senderEmail, to: b.to, subject: b.subject, receivedAt: b.receivedAt, messageId: b.messageId });
        STATE = null;
        return jsonRes(r, r.status === "queued" || r.status === "accepted" ? 201 : 200);
      }
      if (u.pathname === "/" || u.pathname === "/index.html" || /^\/(admin|login|tv|monitor)\/?$/.test(u.pathname)) {
        return new Response(INDEX_HTML, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" } });
      }
      if (u.pathname === "/healthz")
        return new Response("ok");
      if (u.pathname === "/manifest.webmanifest")
        return new Response(PWA_MANIFEST, { headers: { "Content-Type": "application/manifest+json; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
      if (u.pathname === "/sw.js")
        return new Response(PWA_SW, { headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache", "Service-Worker-Allowed": "/" } });
      if (u.pathname.indexOf("/icons/") === 0 && PWA_ICONS[u.pathname.slice(7)])
        return new Response(b64bytes(PWA_ICONS[u.pathname.slice(7)]), { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=604800" } });
      if (u.pathname === "/api/login" && request.method === "POST") {
        const b = await request.json().catch(() => ({}));
        const ip = (request.headers.get("CF-Connecting-IP") || "unknown").slice(0, 64);
        const g = await storeCall(env, { op: "loginCheck", ip }).catch(() => null);
        if (g && g.blocked)
          return fail("Terlalu banyak percobaan login. Coba lagi dalam " + Math.max(1, Math.ceil(g.wait / 6e4)) + " menit", 429);
        const t = await login(env, b.user, b.pass);
        if (t && t.error)
          return fail(t.error, 503);
        if (!t) {
          await storeCall(env, { op: "loginFail", ip }).catch(() => null);
          await new Promise((r) => setTimeout(r, 600));
          return fail("User atau password salah", 401);
        }
        if (g && g.n)
          await storeCall(env, { op: "loginOk", ip }).catch(() => null);
        return jsonRes(t);
      }
      if (u.pathname === "/api/config") {
        const admin = await isAdmin(request, env);
        const st = await getState(env, admin);
        const runners = admin ? st.runners : st.runners.filter((r) => !r.chk).map((r) => ({ id: r.id, name: r.name, color: r.color, eventId: r.eventId, moves: r.moves || [] }));
        const useGpx = !(st.settings && st.settings.useGpx === false);
        const showRoutes = admin || useGpx;
        return jsonRes({ admin, runners, pending: admin ? st.pending || [] : void 0, qlog: admin ? st.qlog || [] : void 0, useGpx, evRoutes: showRoutes ? st.evRoutes : {}, autoEventId: admin ? st.settings && st.settings.autoEventId || "" : void 0, emailScript: admin ? emailOn(st.settings, st.active) : void 0, emailManual: admin ? !!(st.settings && st.settings.emailOverride && st.settings.emailOverride.base === emailAuto(st.active)) : void 0, emailScriptSeen: admin ? st.settings && st.settings.emailScriptSeen || 0 : void 0, secWarn: admin ? secWarn(env) : void 0, cfgVer: st.settings && st.settings.cfgVer || 0, interval: st.settings && st.settings.interval || 30, corosFast: !!(st.settings && st.settings.corosFast), active: st.active || [], events: st.events || [] });
      }
      if (u.pathname === "/api/route") {
        if (!await isAdmin(request, env)) {
          const st = await getState(env, false);
          if (st.settings && st.settings.useGpx === false)
            return fail("Rute tidak tersedia", 404);
        }
        const d = await storeCall(env, { op: "route", id: u.searchParams.get("id") || "" });
        return d ? jsonRes(d) : fail("Rute tidak ditemukan", 404);
      }
      if (u.pathname === "/api/admin" && request.method === "POST") {
        if (!await isAdmin(request, env))
          return fail("Perlu login admin", 401);
        const b = await request.json();
        if (PUSH_OPS.includes(b.op)) {
          b._origin = u.origin;
          return jsonRes(await storeCall(env, b));
        }
        if (!ADMIN_OPS.includes(b.op))
          return fail("Operasi tidak dikenal");
        const r = await storeCall(env, b);
        STATE = null;
        MEMO.clear();
        return jsonRes(r);
      }
      if (u.pathname === "/api/live") {
        return jsonRes(await memo("live", async () => [await storeCall(env, { op: "live" }), 5e3]));
      }
      if (u.pathname === "/api/tracks") {
        const eid = (u.searchParams.get("event") || "").slice(0, 20);
        return jsonRes(await memo("tr:" + eid, async () => {
          const d = await storeCall(env, { op: "tracks", event: eid });
          return [d, d.event && d.event.status === "finished" ? 6e5 : 2e4];
        }));
      }
      if (u.pathname === "/api/export") {
        if (!await isAdmin(request, env))
          return fail("Perlu login admin", 401);
        const q = u.searchParams;
        const r = await storeStub(env).fetch("https://store/", { method: "POST", body: JSON.stringify({ op: "export", event: (q.get("event") || "").slice(0, 20), runner: (q.get("runner") || "").slice(0, 20), fmt: q.get("fmt") || "gpx" }) });
        return new Response(r.body, { status: r.status, headers: r.headers });
      }
      if (u.pathname === "/api/debug") {
        const url = u.searchParams.get("url") || "";
        if (detect(url) === "coros") {
          if (!await isAdmin(request, env))
            return fail("Perlu login admin", 401);
          const ctx2 = { n: 0 }, out2 = [];
          let sh = null;
          const red = /* @__PURE__ */ __name((t) => {
            t = String(t);
            if (sh) {
              t = t.split(sh.key).join("<KEY>").split(sh.id).join("<ID>").split(encodeURIComponent(sh.id)).join("<ID>");
            }
            return t;
          }, "red");
          try {
            sh = await corosShare(url, ctx2);
            out2.push({ name: "link -> id/key", ok: true, idLength: sh.id.length, keyLength: sh.key.length, region: sh.region });
            const d = await corosQuery(sh, ctx2);
            out2.push({ name: "API query", data: JSON.parse(red(JSON.stringify(d, (k, v) => typeof v === "string" && /^https:/.test(v) ? fileKey(v) : v))) });
            const files = corosFiles(d);
            if (!files.length && d.mergeFileUrl)
              files.push({ url: d.mergeFileUrl });
            for (const f of files.slice(-3)) {
              try {
                const buf = await corosFileBytes(f.url, ctx2);
                const gz = buf[0] === 31 && buf[1] === 139;
                const text = await bytesToText(buf);
                const pts = LTParse.extractFromText(text);
                out2.push({
                  name: "file " + fileKey(f.url).split("/").slice(-2).join("/"),
                  bytes: buf.length,
                  gzip: gz,
                  decodedChars: text.length,
                  points: pts.length,
                  firstPoint: pts[0] && { lat: pts[0].lat, lon: pts[0].lon, t: pts[0].t },
                  lastPoint: pts.length && { lat: pts[pts.length - 1].lat, lon: pts[pts.length - 1].lon, t: pts[pts.length - 1].t },
                  head: text.slice(0, 700),
                  hex: hexHead(buf, 48)
                });
              } catch (e) {
                out2.push({ name: "file " + fileKey(f.url), error: String(e && e.message || e) });
              }
            }
          } catch (e) {
            out2.push({ name: "error", error: red(e && e.message || e) });
          }
          return new Response(JSON.stringify(out2, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
        }
        if (detect(url) !== "garmin")
          return jsonRes({ error: "Debug hanya untuk link Garmin atau COROS" });
        const begin = u.searchParams.get("begin") || "";
        const { sid, token } = garminIds(url);
        const ctx = { n: 0 };
        const out = [];
        const redact = /* @__PURE__ */ __name((t) => {
          t = token ? t.split(token).join("<TOKEN>") : t;
          return CSRF && CSRF.token ? t.split(CSRF.token).join("<CSRF>") : t;
        }, "redact");
        const peek = /* @__PURE__ */ __name(async (name, cu, hdr) => {
          try {
            const res = await fetchUp(cu, ctx, hdr);
            const head = await readHead(res, 1800);
            out.push({ name, url: redact(cu), status: res.status, type: res.headers.get("content-type"), head: redact(head.slice(0, 1800)) });
            return res.status;
          } catch (e) {
            out.push({ name, url: redact(cu), error: String(e && e.message || e) });
          }
        }, "peek");
        let c = null;
        try {
          c = await getCsrf(ctx, true);
          out.push({ name: "csrf", ok: true, tokenLength: c.token.length, cookieCount: c.cookie ? c.cookie.split(";").length : 0 });
        } catch (e) {
          out.push({ name: "csrf", ok: false, error: String(e && e.message || e) });
        }
        const count = /* @__PURE__ */ __name(async (name, cu, hdr) => {
          try {
            const res = await fetchUp(cu, ctx, hdr);
            const text = await readHead(res, 4e5);
            const m = text.match(/"dateTime":"[^"]+"/g) || [];
            out.push({ name, url: redact(cu), status: res.status, points: m.length, first: m[0], last: m[m.length - 1], cut: text.length >= 4e5, head: m.length ? void 0 : redact(text.slice(0, 300)) });
          } catch (e) {
            out.push({ name, url: redact(cu), error: String(e && e.message || e) });
          }
        }, "count");
        if (c) {
          const H = csrfHeaders(c, url);
          const t = Date.now() - 12e4;
          await count("semua titik", trackUrl(sid, token, ""), H);
          await count("begin=ISO (2 mnt lalu)", trackUrl(sid, token, new Date(t).toISOString()), H);
          await count("begin=epoch ms", trackUrl(sid, token, String(t)), H);
          await count("begin=epoch detik", trackUrl(sid, token, String(Math.floor(t / 1e3))), H);
          if (begin)
            await count("begin=" + begin, trackUrl(sid, token, begin), H);
          await peek("tanpa header CSRF", trackUrl(sid, token, ""), { Accept: "application/json" });
        }
        return new Response(JSON.stringify(out, null, 2), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
      }
      return new Response("Not found", { status: 404 });
    } catch (e) {
      return fail(String(e && e.message || e), 500);
    }
  }
};

// node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    return Response.json(error, {
      status: 500,
      headers: { "MF-Experimental-Error-Stack": "true" }
    });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-qohxMD/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-qohxMD/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof __Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
__name(__Facade_ScheduledController__, "__Facade_ScheduledController__");
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = (request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    };
    #dispatcher = (type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    };
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  Store,
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
