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
