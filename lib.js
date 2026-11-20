// Parsing and fetching helpers for Garmin LiveTrack and COROS live links.
// NOTE: both services use unofficial endpoints. They can change without notice.

const ALLOWED_HOST = /(^|\.)(garmin\.com|coros\.com)$/i;

function hostAllowed(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && ALLOWED_HOST.test(x.hostname);
  } catch {
    return false;
  }
}

function detectSource(url) {
  let h = '';
  try { h = new URL(url).hostname.toLowerCase(); } catch { return null; }
  if (h.endsWith('garmin.com')) return 'garmin';
  if (h.endsWith('coros.com')) return 'coros';
  return null;
}

const num = (v) => (v === null || v === undefined || v === '' ? null : (Number.isFinite(+v) ? +v : null));

function toMs(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v < 1e11 ? v * 1000 : v; // seconds vs ms
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : t;
}

function pick(o, keys) {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
}

// Normalise one raw point object into {lat, lon, t, speed(m/s), hr, alt, dist(m)} or null.
function normPoint(o) {
  if (!o || typeof o !== 'object') return null;
  const pos = o.position && typeof o.position === 'object' ? o.position : o;
  const lat = num(pick(pos, ['lat', 'latitude', 'Lat', 'Latitude']));
  const lon = num(pick(pos, ['lon', 'lng', 'long', 'longitude', 'Lon', 'Lng', 'Longitude']));
  if (lat === null || lon === null) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  if (lat === 0 && lon === 0) return null;
  return {
    lat,
    lon,
    t: toMs(pick(o, ['dateTime', 'time', 'timestamp', 'ts', 'utc', 'date', 'recordTime'])),
    speed: num(pick(o, ['speed', 'velocity', 'spd'])),
    hr: num(pick(o, ['heartRateBeatsPerMin', 'heartRate', 'hr', 'heart_rate', 'bpm'])),
    alt: num(pick(o, ['altitude', 'alt', 'elevation', 'ele'])),
    dist: num(pick(o, ['distance', 'dist', 'totalDistance', 'meters'])),
    raw: o, // data mentah; hanya titik terakhir yang dikirim ke browser (lihat getTrack)
  };
}

// Info tingkat sesi (selain array besar) untuk ditampilkan di panel detail.
function metaOf(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
  const out = {};
  for (const k of Object.keys(j)) {
    const v = j[k];
    if (Array.isArray(v) && v.length > 5) { out[k] = `[${v.length} item]`; continue; }
    out[k] = v;
  }
  return out;
}

// Walk any JSON and collect the largest array of objects that look like GPS points.
function extractPoints(json) {
  let best = [];
  const seen = new Set();
  (function walk(n, depth) {
    if (!n || typeof n !== 'object' || depth > 8 || seen.has(n)) return;
    seen.add(n);
    if (Array.isArray(n)) {
      const pts = n.map(normPoint).filter(Boolean);
      if (pts.length > best.length && pts.length >= Math.min(1, n.length)) best = pts;
      for (const x of n) if (x && typeof x === 'object') walk(x, depth + 1);
    } else {
      // A single object that is itself a point (e.g. "lastPosition")
      for (const k of Object.keys(n)) walk(n[k], depth + 1);
    }
  })(json, 0);
  if (!best.length) {
    // Fall back: maybe the root (or a "current" object) is a single point.
    const single = normPoint(json) || normPoint(json && (json.current || json.position || json.last));
    if (single) best = [single];
  }
  return best;
}

async function fetchText(url, opts = {}, hops = 0) {
  if (!hostAllowed(url)) throw new Error('Host tidak diizinkan: ' + url);
  const res = await fetch(url, {
    redirect: 'manual',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; livetrack-map/1.0)',
      Accept: 'application/json, text/html;q=0.8, */*;q=0.5',
      ...(opts.headers || {}),
    },
    signal: AbortSignal.timeout(15000),
  });
  if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
    if (hops > 5) throw new Error('Terlalu banyak redirect');
    const next = new URL(res.headers.get('location'), url).toString();
    return fetchText(next, opts, hops + 1);
  }
  const text = await res.text();
  return { status: res.status, finalUrl: url, text, contentType: res.headers.get('content-type') || '' };
}

async function garmin(url, fromT) {
  const sid = (url.match(/\/session\/([^/?#]+)/) || [])[1];
  const token = (url.match(/\/token\/([^/?#]+)/) || [])[1];
  if (!sid) throw new Error('Link Garmin tidak dikenali (harus ada /session/.../token/...)');
  const base = `https://livetrack.garmin.com/services/session/${sid}`;
  // fromT > 0: minta hanya titik setelah waktu itu (belum terbukti didukung Garmin; lihat store.js).
  const rt = fromT && fromT > 0 ? Math.floor(fromT) : 0;
  const attempts = [
    `${base}/trackpoints?requestTime=${rt}`,
    token ? `${base}/trackpoints?requestTime=${rt}&token=${token}` : null,
  ].filter(Boolean);
  let last = null;
  for (const u of attempts) {
    const r = await fetchText(u, token ? { headers: { 'X-Token': token } } : {});
    last = r;
    if (r.status === 200) {
      let j;
      try { j = JSON.parse(r.text); } catch { continue; }
      const pts = extractPoints(j.trackPoints || j);
      return { points: pts, status: pts.length ? 'live' : 'waiting', message: pts.length ? '' : 'Belum ada titik GPS', meta: metaOf(j) };
    }
  }
  const code = last ? last.status : 0;
  return { points: [], status: code === 404 || code === 410 ? 'ended' : 'error', message: `Garmin merespons HTTP ${code}` };
}

async function coros(url) {
  // COROS endpoint is not confirmed. We follow the short link, then try to
  // find JSON in the response. Use /api/debug to see what the page returns.
  const r = await fetchText(url);
  if (r.status >= 400) return { points: [], status: r.status === 404 || r.status === 410 ? 'ended' : 'error', message: `COROS merespons HTTP ${r.status}` };
  let json = null;
  try { json = JSON.parse(r.text); } catch {
    // Try JSON embedded in HTML (e.g. __NEXT_DATA__ or window state)
    const m = r.text.match(/<script[^>]*type="application\/json"[^>]*>([\s\S]*?)<\/script>/i) ||
      r.text.match(/__INITIAL_STATE__\s*=\s*(\{[\s\S]*?\});?\s*<\/script>/i);
    if (m) { try { json = JSON.parse(m[1]); } catch { /* ignore */ } }
  }
  const pts = json ? extractPoints(json) : [];
  if (!pts.length) {
    return { points: [], status: 'unsupported', message: 'Belum bisa membaca data dari link COROS ini. Buka /api/debug?url=... untuk melihat isi respons.' };
  }
  return { points: pts, status: 'live', message: '', meta: metaOf(json) };
}

async function getTrack(url) {
  const src = detectSource(url);
  if (!src || !hostAllowed(url)) throw new Error('Hanya link livetrack.garmin.com atau s.coros.com yang didukung');
  const out = src === 'garmin' ? await garmin(url) : await coros(url);
  out.points.sort((a, b) => (a.t || 0) - (b.t || 0));
  // Kirim data mentah hanya untuk titik terakhir supaya respons tetap kecil.
  out.points.forEach((p, i) => { if (i < out.points.length - 1) delete p.raw; });
  return { source: src, fetchedAt: Date.now(), ...out };
}

module.exports = { getTrack, garmin, coros, fetchText, extractPoints, normPoint, hostAllowed, detectSource };
