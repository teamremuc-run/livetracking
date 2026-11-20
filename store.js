// Cache di server per link live track.
// Server mengambil dari Garmin/COROS paling sering sekali per CACHE_TTL_SEC untuk tiap link,
// dipakai bersama semua penonton. Browser hanya menerima titik baru (since) atau riwayat yang
// sudah diperkecil (thinned), bukan seluruh riwayat tiap polling.

function createStore(fetchers, hostAllowed, detectSource, opts = {}) {
  const TTL = (opts.ttlSec ?? (+process.env.CACHE_TTL_SEC || 20)) * 1000;
  const FULL_EVERY = (opts.fullEveryMin ?? (+process.env.FULL_REFRESH_MIN || 10)) * 60000;
  const INCREMENTAL = opts.incremental ?? (process.env.GARMIN_INCREMENTAL !== '0');
  const MAX_PARALLEL = opts.maxParallel ?? (+process.env.MAX_PARALLEL || 6);
  const MAX_STORE = 60000;      // titik per pelari di memori server
  const MAX_FULL_SEND = 1500;   // titik riwayat yang dikirim saat browser baru membuka
  const MAX_INC_SEND = 2000;
  const MAX_STATES = 200;
  const IDLE_MS = 15 * 60000;

  const states = new Map();
  let active = 0;
  const queue = [];

  function limit(fn) {
    return new Promise((resolve, reject) => {
      const run = () => {
        active++;
        fn().then(resolve, reject).finally(() => { active--; const n = queue.shift(); if (n) n(); });
      };
      if (active < MAX_PARALLEL) run(); else queue.push(run);
    });
  }

  function thin(arr, max) {
    if (arr.length <= max) return arr;
    const out = [];
    const step = (arr.length - 1) / (max - 1);
    for (let i = 0; i < max; i++) out.push(arr[Math.round(i * step)]);
    return out;
  }

  function newState(url) {
    return { url, source: detectSource(url), points: [], status: 'waiting', message: '', meta: null,
      lastRaw: null, fetchedAt: 0, fullAt: 0, inflight: null, lastUsed: Date.now() };
  }

  async function refresh(st) {
    const now = Date.now();
    const lastT = st.points.length ? st.points[st.points.length - 1].t : null;
    const canInc = INCREMENTAL && st.source === 'garmin' && lastT && now - st.fullAt < FULL_EVERY;
    try {
      const out = st.source === 'garmin' ? await fetchers.garmin(st.url, canInc ? lastT - 30000 : 0) : await fetchers.coros(st.url);
      const pts = out.points || [];
      pts.sort((a, b) => (a.t || 0) - (b.t || 0));
      if (pts.length) st.lastRaw = pts[pts.length - 1].raw || st.lastRaw;
      pts.forEach((p) => { delete p.raw; });
      const hasNoT = pts.some((p) => !p.t);
      if (!canInc) {
        if (pts.length) { st.points = pts; st.fullAt = now; }
        if (out.meta) st.meta = out.meta;
      } else if (pts.length) {
        if (hasNoT) { st.points = pts; }
        else {
          const seen = new Set(st.points.slice(-500).map((p) => p.t));
          let added = 0;
          for (const p of pts) if (p.t > lastT - 30000 && !seen.has(p.t)) { st.points.push(p); added++; }
          if (added) st.points.sort((a, b) => a.t - b.t);
        }
        if (!st.meta && out.meta) st.meta = out.meta;
      }
      if (st.points.length > MAX_STORE) {
        const keep = st.points.slice(-5000);
        st.points = thin(st.points.slice(0, -5000), Math.floor(MAX_STORE / 2)).concat(keep);
      }
      st.status = out.status === 'waiting' && st.points.length ? 'live' : out.status;
      st.message = out.message || '';
    } catch (e) {
      st.status = 'error';
      st.message = String((e && e.message) || e);
    }
    st.fetchedAt = Date.now(); // juga saat gagal, supaya tidak dihujani permintaan
  }

  async function get(url, since) {
    if (!hostAllowed(url) || !detectSource(url)) throw new Error('Hanya link livetrack.garmin.com atau s.coros.com yang didukung');
    let st = states.get(url);
    if (!st) {
      if (states.size >= MAX_STATES) {
        let oldest = null;
        for (const s of states.values()) if (!oldest || s.lastUsed < oldest.lastUsed) oldest = s;
        if (oldest) states.delete(oldest.url);
      }
      st = newState(url);
      states.set(url, st);
    }
    st.lastUsed = Date.now();
    if (!st.inflight && Date.now() - st.fetchedAt > TTL) {
      st.inflight = limit(() => refresh(st)).finally(() => { st.inflight = null; });
    }
    if (st.inflight) await st.inflight;

    since = +since || 0;
    const noT = st.points.length && !st.points[st.points.length - 1].t;
    let full = true, points;
    if (since > 0 && !noT) {
      full = false;
      points = thin(st.points.filter((p) => p.t > since), MAX_INC_SEND);
    } else {
      points = thin(st.points, MAX_FULL_SEND);
    }
    return { source: st.source, status: st.status, message: st.message, fetchedAt: st.fetchedAt,
      meta: st.meta, lastRaw: st.lastRaw, full, total: st.points.length, points };
  }

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, s] of states) if (!s.inflight && now - s.lastUsed > IDLE_MS) states.delete(k);
  }, 5 * 60000);
  if (timer.unref) timer.unref();

  return { get, _states: states };
}

module.exports = { createStore };
