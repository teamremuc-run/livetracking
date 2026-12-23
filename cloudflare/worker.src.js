// Cloudflare Worker: halaman + API. Data pelari DIKUMPULKAN OLEH SERVER:
// Durable Object (class Store) memakai alarm untuk mengambil data Garmin/COROS tiap interval,
// menyimpan jejak per event, dan melayani semua penonton dari satu sumber (/api/live, /api/tracks).
// Worker biasa (10 ms CPU) tidak mengurai JSON besar; pengurai hanya jalan di Durable Object.
const LTParse = (function () { var module = { exports: {} };
/*__PARSE__*/
return module.exports; })();
const INDEX_HTML = __INDEX_HTML__;
/*__PWA_ICONS__*/
// ---- PWA: manifest, service worker, ikon (logo TEAM REMUC) ----
const PWA_MANIFEST = JSON.stringify({
  name: 'Live Track - TEAM REMUC', short_name: 'LiveTrack', description: 'Posisi pelari langsung',
  lang: 'id', start_url: '/', scope: '/', id: '/', display: 'standalone', orientation: 'any',
  background_color: '#1b1c1f', theme_color: '#1b1c1f',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
  // Tekan lama ikon aplikasi (Android): pintasan ke halaman login admin, karena PWA tidak punya bilah alamat.
  shortcuts: [{ name: 'Login admin', short_name: 'Admin', description: 'Buka halaman login admin', url: '/admin', icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }] }],
});
// Service worker: HANYA cangkang halaman (/ dan ikon) yang di-cache, network-first. Semua /api/* dan domain lain
// (peta, Leaflet, font) tidak disentuh, jadi data pelari selalu langsung dari server dan tidak menambah permintaan.
const PWA_SW = `const C='ltm-shell-v1';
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
const b64bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

// ---- Web Push (VAPID RFC 8292 + enkripsi aes128gcm RFC 8291) dengan WebCrypto; tanpa pustaka ----
const b64uEnc = (buf) => { const a = new Uint8Array(buf); let t = ''; for (let i = 0; i < a.length; i++) t += String.fromCharCode(a[i]); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const b64uDec = (str) => { let t = String(str).replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; return Uint8Array.from(atob(t), (c) => c.charCodeAt(0)); };
const catBytes = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
async function hkdf(salt, ikm, info, len) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8));
}
async function pushEncrypt(sub, payload) { // sub: {p256dh, auth} base64url
  const te = new TextEncoder();
  const uaPub = b64uDec(sub.p256dh), auth = b64uDec(sub.auth);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const prk = await hkdf(auth, secret, catBytes(te.encode('WebPush: info\0'), uaPub, asPub), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, prk, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, prk, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, catBytes(te.encode(payload), new Uint8Array([2]))));
  const hdr = new Uint8Array(21); hdr.set(salt, 0); new DataView(hdr.buffer).setUint32(16, 4096); hdr[20] = 65;
  return catBytes(hdr, asPub, ct);
}
async function vapidAuth(vk, endpoint, subject) {
  const te = new TextEncoder();
  const head = b64uEnc(te.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64uEnc(te.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject })));
  const key = await crypto.subtle.importKey('jwk', vk.jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(head + '.' + body)));
  return 'vapid t=' + head + '.' + body + '.' + b64uEnc(sig) + ', k=' + vk.pub;
}
const FOLLOW_MAX_SUBS = 500, FOLLOW_MAX_IDS = 20, FOLLOW_TTL = 7 * 24 * 3600 * 1000, FQ_MAX = 300, FQ_PER_TICK = 8; // push penonton untuk pelari favorit
const PUSH_OPS = ['pushKey', 'pushSubscribe', 'pushUnsubscribe', 'pushTest']; // khusus admin; tidak menaikkan versi config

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
// Keamanan: secret ADMIN_PASSWORD (password tetap) dan AUTH_SECRET (kunci tanda tangan token, min. 16 karakter).
// MASA TRANSISI: selama ADMIN_PASSWORD belum diisi, password lama (admin+jam WIB) tetap diterima dan admin diberi peringatan.
// Begitu ADMIN_PASSWORD diisi, password lama MATI dan AUTH_SECRET menjadi wajib (tanpa itu login ditolak 503).
const hasAuthSecret = (env) => !!(env && typeof env.AUTH_SECRET === 'string' && env.AUTH_SECRET.length >= 16);
const strictAuth = (env) => !!(env && typeof env.ADMIN_PASSWORD === 'string' && env.ADMIN_PASSWORD.length > 0);
const secWarn = (env) => { const w = []; if (!strictAuth(env)) w.push('ADMIN_PASSWORD'); if (!hasAuthSecret(env)) w.push('AUTH_SECRET'); return w; };
const keyFor = (env, iat) => hasAuthSecret(env) ? env.AUTH_SECRET : (strictAuth(env) ? null : 'k:' + passFor(iat));
async function login(env, user, pass) {
  if (String(user || '').trim().toLowerCase() !== 'admin') return null;
  const now = Date.now();
  if (strictAuth(env)) {
    if (!hasAuthSecret(env)) return { error: 'AUTH_SECRET belum diisi (min. 16 karakter) di Cloudflare. Login admin dinonaktifkan sampai diisi.' };
    if (!safeEq(String(pass || '').trim(), env.ADMIN_PASSWORD)) return null;
  } else if (![now, now - 3600000].some((ts) => safeEq(String(pass || '').trim(), passFor(ts)))) return null;
  const exp = now + 24 * 3600000;
  const payload = now + '.' + exp;
  return { token: payload + '.' + (await hmacHex(keyFor(env, now), payload)), exp };
}
async function isAdmin(request, env) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer (\d+)\.(\d+)\.([0-9a-f]{64})$/);
  if (!m) return false;
  const iat = +m[1], exp = +m[2], now = Date.now();
  if (exp < now || exp - iat > 25 * 3600000 || iat > now + 60000) return false;
  const key = keyFor(env, iat);
  if (!key) return false;
  return safeEq(m[3], await hmacHex(key, m[1] + '.' + m[2]));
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
// ---- Event lanjutan: satu grup berisi beberapa kategori (tiap kategori = satu event dengan jam start & COT sendiri) ----
// Permintaan baru dipilah otomatis ke kategori dengan sinyal bertingkat: (1) alamat email tujuan ber-tag "+30k", (2) kata kunci di nama/subjek
// ("Budi 30K"), (3) jendela jam start (default 30 menit sebelum s/d 30 menit sesudah flag off, bila hanya satu kategori yang cocok).
// Selain itu permintaan menunggu admin dengan daftar kandidat. Kategori dengan jam start sama hanya bisa dibedakan oleh (1) dan (2).
function plusTags(to) { // semua tag "+xxx" pada alamat tujuan email, huruf kecil
  const out = [], re = /\+([a-z0-9_-]{1,20})@/gi; let m;
  while ((m = re.exec(String(to || ''))) && out.length < 5) out.push(m[1].toLowerCase());
  return out;
}
function kwHit(ev, text) { // kategori disebut di teks: "30K", "30 k", "30km", atau kata kunci kustom
  const toks = [ev.cat].concat(ev.kw || []).filter(Boolean).map((x) => String(x).toLowerCase().trim());
  for (const t of toks) {
    const m = /^(\d+)\s*k(?:m)?$/.exec(t);
    const re = m ? new RegExp('(^|[^a-z0-9])' + m[1] + '\\s*k(m)?([^a-z0-9]|$)') : new RegExp('(^|[^a-z0-9])' + t.replace(/[^a-z0-9]+/g, '[^a-z0-9]*') + '([^a-z0-9]|$)');
    if (re.test(text)) return true;
  }
  return false;
}
const grpLive = (e) => e.grp && (e.status === 'running' || e.status === 'scheduled');
const NEAR_MAX_MIN = 120;   // pemilahan "start terdekat": email boleh sampai sekian menit dari jam start kategori (di luar jendela wb/wa)
const NEAR_GAP_MIN = 60;    // ...asal kategori terdekat lebih dekat dari kategori kedua minimal sekian menit DAN 2x lipat jaraknya
function classifyPending(p, evs, nowMs) { // -> { ev, how } bila pasti, atau { cand: [id...], why } bila ambigu
  // Waktu yang dipakai = saat email DITERIMA (bukan saat diproses): antrean yang tertahan (script mati, admin telat) tetap dipilah benar.
  const rcv = Date.parse(p && p.receivedAt);
  const now = Number.isFinite(rcv) && rcv <= nowMs + 60000 ? rcv : nowMs;
  const gev = evs.filter(grpLive);
  const t0 = (e) => e.startedAt || e.startAt || now;
  const label = (e) => e.cat || e.name;
  for (const tg of (p.tags || [])) { const m = gev.filter((e) => e.tag === tg); if (m.length === 1) return { ev: m[0], how: 'alamat email tujuan +' + tg }; }
  const text = (String(p.name || '') + ' ' + String(p.subject || '')).toLowerCase();
  const byKw = gev.filter((e) => kwHit(e, text));
  if (byKw.length === 1) return { ev: byKw[0], how: 'kata kunci "' + label(byKw[0]) + '" di nama/subjek' };
  const pool = byKw.length ? byKw : gev;
  const inWin = pool.filter((e) => now >= t0(e) - e.grp.wb * 60000 && now <= t0(e) + e.grp.wa * 60000);
  if (inWin.length === 1) return { ev: inWin[0], how: 'masuk dalam jendela start ' + label(inWin[0]) };
  const list = (inWin.length ? inWin : pool).slice().sort((a, b) => Math.abs(now - t0(a)) - Math.abs(now - t0(b)));
  if (!inWin.length && list.length) { // di luar semua jendela (telat/kecepatan): ambil start TERDEKAT bila jelas lebih dekat dari yang lain
    const d1 = Math.abs(now - t0(list[0])) / 60000, d2 = list[1] ? Math.abs(now - t0(list[1])) / 60000 : Infinity;
    if (d1 <= NEAR_MAX_MIN && d2 - d1 >= Math.max(NEAR_GAP_MIN, 2 * d1)) return { ev: list[0], how: 'jam start terdekat ' + label(list[0]) + ' (' + Math.round(d1) + ' menit dari start)' };
  }
  return { cand: list.map((e) => e.id).slice(0, 6), why: 'kategori belum pasti (kandidat: ' + list.slice(0, 6).map(label).join(', ') + ')' };
}
// Event tujuan terima-otomatis: SATU event saja. 'off' = dimatikan; pilihan admin bila event itu berjalan; selain itu event berjalan tertua.
function autoTarget(evs, settings) {
  const running = evs.filter((e) => e.status === 'running');
  const sel = settings && settings.autoEventId;
  if (sel === 'off') return { ev: null, why: 'terima-otomatis dimatikan admin' };
  if (sel) { const e = running.find((x) => x.id === sel); if (e) return { ev: e }; }
  if (!running.length) return { ev: null, why: 'tidak ada event berjalan' };
  const plain = running.filter((e) => !e.grp); // event berkategori dipilah oleh classifyPending, bukan dijadikan tujuan umum
  if (!plain.length) return { ev: null, why: 'tidak ada event berjalan' };
  plain.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  return { ev: plain[0] };
}
// Terima-otomatis butuh rute GPX? false (default): event berjalan SELALU menerima otomatis; bila event punya rute GPX, lokasi pelari baru
// tetap dicek (verifyNew). true: tanpa rute GPX antrean menunggu admin (perilaku commit 0ea55b2, penyebab "tidak mau terima otomatis").
const AUTO_NEEDS_GPX = false;
const MAX_ACTIVE_EVENTS = 10;   // event yang boleh aktif (berjalan/terjadwal) bersamaan
const QLOG_MAX = 150;       // jumlah baris log antrean yang disimpan (admin melihatnya di panel "Log antrean")
const CP_R = 120;           // meter: pelari dianggap melewati checkpoint bila titiknya sedekat ini (waktu = titik PERTAMA di dalam radius)
const MAX_CP = 60;          // titik (checkpoint waktu + waypoint) per event
const CP_TYPES = ['cp', 'water', 'food', 'toilet', 'rest', 'trail', 'general']; // jenis titik; hanya yang timing !== false dicatat waktu lewatnya
const timingOnly = (list) => (list || []).filter((c) => c && c.timing !== false);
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
// Pelari berhenti lalu memulai sesi baru (link baru): lanjutkan statistik sesi lama. Jejak lama tetap tersimpan (chunk berikutnya);
// jarak perangkat sesi baru dimulai dari 0 lagi, jadi ditambah doff = jarak total sebelumnya (bukan x.off: itu penanda keluar jalur); km/lap/pace/waktu bergerak berlanjut.
function carryRs(old) {
  const nx = newRs();
  nx.cn = (old.cn || 0) + 1;
  if (old.t0 !== undefined && old.last) {
    nx.cum = old.cum || 0; nx.last = old.last; nx.lastT = old.lastT; nx.t0 = old.t0; nx.pd = old.pd || 0; nx.mov = old.mov || 0; nx.ap = old.ap; nx.mt = old.mt;
    nx.laps = old.laps || []; nx.lapT = old.lapT; nx.lapN = old.lapN || 0; nx.win = []; nx.doff = old.pd || 0; nx.resume = true;
    if (old.cp) nx.cp = old.cp; // waktu lewat checkpoint & penanda cutoff tidak hilang saat pelari memulai ulang
    if (old.cut) nx.cut = old.cut;
  }
  return nx;
}
// Tanda tangan isi baris 'live' tanpa bagian yang berubah tiap putaran (fetchedAt, cQAt, updatedAt, savedAt).
const liveSig = (live) => JSON.stringify(live.runners, (k, v) => (k === 'fetchedAt' || k === 'cQAt') ? undefined : v);
const kmOf = (x) => ((x.last && x.last[6] > 0 ? x.last[6] : x.cum) / 1000);
// Script Google email otomatis: menyala selama ada event 'running', ATAU ada event 'scheduled' yang start-nya sudah dekat
// (EMAIL_LEAD_MIN menit sebelum start, atau jendela "sebelum start" kategori bila lebih lama). Pelari mengirim link LiveTrack
// SEBELUM flag-off, saat kategori masih 'scheduled'; tanpa ini saklar mati dan email kategori yang belum mulai tidak pernah diterima.
// Mati sendiri begitu semua event selesai atau start-nya masih jauh.
const EMAIL_LEAD_MIN = 30;
const emailAuto = (list, now) => {
  const t = now || Date.now();
  return (list || []).some((e) => e && (e.status === 'running' ||
    (e.status === 'scheduled' && e.startAt && t >= e.startAt - Math.max(EMAIL_LEAD_MIN, (e.grp && e.grp.wb) || 0) * 60000)));
};
// Saklar manual (toggle) menimpa mode otomatis, tetapi hanya selama status otomatis belum berubah:
// begitu event mulai/selesai (status otomatis berganti), penimpaan kedaluwarsa dan mode otomatis berlaku lagi.
const emailSig = (list) => (list || []).map((e) => e.id + ':' + e.status).sort().join(',');
const emailOn = (settings, list) => {
  const auto = emailAuto(list), o = settings && settings.emailOverride;
  return o && o.base === auto && o.sig === emailSig(list) ? !!o.val : auto;
};
const pubEvent = (ev) => ev ? { id: ev.id, name: ev.name, status: ev.status, startedAt: ev.startedAt || null, startAt: ev.startAt || null, endAt: ev.endAt || null, endedAt: ev.endedAt || null, grp: ev.grp ? { id: ev.grp.id, name: ev.grp.name, wb: ev.grp.wb } : null, cat: ev.cat || null, cot: ev.cot || null } : null;
function lastObj(a) { return a ? { t: a[0], lat: a[1], lon: a[2], alt: a[3], hr: a[4], speed: a[5], dist: a[6] } : null; }
function thin(arr, max) {
  if (arr.length <= max) return arr;
  const step = Math.ceil(arr.length / max), out = [];
  for (let i = 0; i < arr.length; i += step) out.push(arr[i]);
  if (out[out.length - 1] !== arr[arr.length - 1]) out.push(arr[arr.length - 1]);
  return out;
}

// Perkiraan elev gain dari peta: bila jam tidak mengirim ketinggian, ketinggian tiap titik jalur diambil dari model elevasi dunia
// (Open-Meteo, DEM 90 m, gratis tanpa kunci). Jalur disampel tiap >= 100 m (maks 200 titik = 2 permintaan). Gagal/tidak terjangkau -> null.
function gainOf(alts) {
  let gain = 0, ref = null;
  for (const v of alts) {
    if (typeof v !== 'number' || !isFinite(v)) continue;
    if (ref === null) ref = v; else if (v - ref >= 3) { gain += v - ref; ref = v; } else if (ref - v >= 3) ref = v;
  }
  return ref === null ? null : Math.round(gain);
}
async function estimateGain(arr) {
  try {
    const pts = []; let cum = 0, last = null, lastTake = 0;
    for (const a of arr) {
      if (last) cum += hav(last[1], last[2], a[1], a[2]);
      last = a;
      if (!pts.length || cum - lastTake >= 100) { pts.push([a[1], a[2]]); lastTake = cum; }
    }
    if (pts.length < 2) return null;
    const step = Math.ceil(pts.length / 200), use = pts.filter((_, i) => i % step === 0);
    const alts = [];
    for (let i = 0; i < use.length; i += 100) {
      const ch = use.slice(i, i + 100);
      const u = 'https://api.open-meteo.com/v1/elevation?latitude=' + ch.map((q) => q[0].toFixed(5)).join(',') + '&longitude=' + ch.map((q) => q[1].toFixed(5)).join(',');
      const res = await fetch(u, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const j = await res.json();
      if (!j || !Array.isArray(j.elevation) || j.elevation.length !== ch.length) return null;
      alts.push(...j.elevation);
    }
    return gainOf(alts);
  } catch (e) { return null; }
}

// Pace per km (detik) dari seluruh titik tersimpan [t_ms, lat, lon, alt, hr, speed, dist]: jarak = jarak perangkat bila ada, kalau tidak haversine
// (monoton, sama seperti addPoint); waktu lewat tiap km diinterpolasi. Hanya km penuh; maks 400 km terakhir.
function splitsOf(arr) {
  const out = []; let cum = 0, pd = 0, pT = 0, lapT = 0, lapN = 0, prev = null, gain = 0, ref = null;
  for (const a of arr) {
    if (typeof a[3] === 'number' && isFinite(a[3])) { // elev gain: hanya naik >= 3 m dari titik acuan (abaikan derau GPS)
      if (ref === null) ref = a[3];
      else if (a[3] - ref >= 3) { gain += a[3] - ref; ref = a[3]; } else if (ref - a[3] >= 3) ref = a[3];
    }
    if (prev) cum += hav(prev[1], prev[2], a[1], a[2]);
    const d = Math.max(pd, a[6] > 0 ? a[6] : cum);
    if (!prev) { lapT = a[0]; lapN = Math.floor(d / 1000); }
    else {
      const ds = d - pd;
      while (d >= (lapN + 1) * 1000 && ds > 0) {
        const tc = pT + (((lapN + 1) * 1000 - pd) / ds) * (a[0] - pT);
        out.push(Math.round((tc - lapT) / 1000)); lapT = tc; lapN++;
      }
    }
    pd = d; pT = a[0]; prev = a;
  }
  return { l: out.slice(-400), e: lapN, g: ref === null ? null : Math.round(gain) }; // l = detik per km penuh, e = nomor km terakhir yang selesai (untuk menyambung dengan pace.laps dari /api/live)
}

// Tambah satu titik baru ke status pelari + hitung statistik pace SENDIRI dari waktu & jarak titik (COROS tidak mengirim kecepatan,
// Garmin kadang kosong). Jarak = jarak perangkat bila ada (seperti kmOf), kalau tidak jarak haversine; selalu naik monoton.
// Pace rata-rata memakai waktu bergerak (selang <= 120 dtk dan >= 0,5 m/s); lap = tiap 1 km (waktu lewat diinterpolasi).
// Catat waktu pelari pertama kali masuk radius tiap checkpoint (x.cp = {idCheckpoint: waktu_ms}); yang sudah tercatat tidak ditimpa.
function markCp(x, cps, t, lat, lon) {
  for (const c of cps) {
    if (x.cp && x.cp[c.id]) continue;
    if (Math.abs(lat - c.lat) > 0.003 || Math.abs(lon - c.lon) > 0.003) continue; // saringan cepat sebelum haversine
    if (hav(lat, lon, c.lat, c.lon) <= CP_R) (x.cp = x.cp || {})[c.id] = t;
  }
}
const MOVE_R = 50;
function addPoint(x, p) {
  const prev = x.last; let pT = x.lastT;
  if (x.doff && p.dist > 0) p = Object.assign({}, p, { dist: p.dist + x.doff }); // sesi lanjutan: jarak perangkat dimulai dari 0 lagi
  if (prev) x.cum += hav(prev[1], prev[2], p.lat, p.lon);
  x.last = [p.t, +p.lat.toFixed(6), +p.lon.toFixed(6), p.alt, p.hr, p.speed, p.dist];
  x.tail.push(x.last);
  x.lastT = p.t;
  if (!x.ap || hav(x.ap[0], x.ap[1], p.lat, p.lon) > MOVE_R) { x.ap = [x.last[1], x.last[2]]; x.mt = p.t; }
  const d = Math.max(x.pd || 0, p.dist > 0 ? p.dist : x.cum);
  if (x.t0 === undefined) { // titik pertama (atau baris lama sebelum fitur ini): statistik mulai dari sini
    x.t0 = p.t; x.pd = d; x.mov = 0; x.laps = []; x.lapT = p.t; x.lapN = Math.floor(d / 1000); x.win = [[p.t, d]];
    return;
  }
  if (x.resume) { x.resume = false; x.lapT += Math.max(0, p.t - pT); pT = p.t; x.win = []; } // lama berhenti tidak dihitung ke lap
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
    { const cl = ctx && ctx.cps && ctx.cps[eid]; if (cl && cl.length) for (const p of fresh) markCp(x, cl, p.t, p.lat, p.lon); }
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
    { const cl = ctx && ctx.cps && ctx.cps[eid]; if (cl && cl.length) for (const p of fresh) markCp(x, cl, p.t, p.lat, p.lon); }
    x.count += fresh.length;
    if (x.count) { x.status = 'live'; x.message = ''; if (!/belum dikenali/.test(x.note || '')) x.note = x.note || ''; else if (fresh.length) x.note = ''; }
    else if (x.note && /belum dikenali/.test(x.note)) { x.status = 'unsupported'; x.message = 'Format data COROS belum dikenali (admin: buka /api/debug?url=…).'; }
    else { x.status = 'waiting'; x.message = 'Belum ada titik GPS'; }
    if (x.tail.length >= FLUSH_AT) await this.flush(eid, run.id, x);
  }

  // Link pelari diganti: simpan jejak lama, mulai pembacaan baru untuk link baru.
  async resetLive(rid, eid, carry) { // carry = lanjutkan jarak/pace/lap dari sesi sebelumnya (pelari yang sama memulai ulang)
    const s = this.s;
    if (!eid) return;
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
    let v = await this.s.get('vapid');
    if (!v) {
      const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      v = { pub: b64uEnc(await crypto.subtle.exportKey('raw', kp.publicKey)), jwk: await crypto.subtle.exportKey('jwk', kp.privateKey) };
      await this.s.put('vapid', v);
    }
    return v;
  }
  // Notifikasi push HANYA ke perangkat yang didaftarkan saat login admin dan belum kedaluwarsa (24 jam sejak login/kunjungan admin terakhir).
  // Tidak pernah melempar galat: kegagalan push tidak boleh mengganggu alur utama.
  async notify(title, body, tag) {
    try {
      const now = Date.now();
      const all = (await this.s.get('pushsubs')) || [];
      const subs = all.filter((x) => x.exp > now);
      if (!subs.length) { if (all.length) await this.s.put('pushsubs', []); return; }
      const vk = await this.vapidKeys();
      const subject = (await this.s.get('pushorigin')) || 'https://example.com';
      const payload = JSON.stringify({ title: String(title).slice(0, 80), body: String(body).slice(0, 160), tag: tag || undefined, url: '/' });
      const dead = [];
      await Promise.all(subs.map(async (sb) => {
        try {
          const r = await fetch(sb.endpoint, {
            method: 'POST',
            headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'high', Authorization: await vapidAuth(vk, sb.endpoint, subject) },
            body: await pushEncrypt(sb, payload),
            signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
          });
          if (r.status === 404 || r.status === 410) dead.push(sb.endpoint);
          else if (!r.ok) console.log('[push] ' + r.status + ' ' + new URL(sb.endpoint).host);
        } catch (e) { console.log('[push] gagal: ' + String((e && e.message) || e)); }
      }));
      if (dead.length || subs.length !== all.length) await this.s.put('pushsubs', subs.filter((x) => !dead.includes(x.endpoint)));
    } catch (e) { console.log('[push] ' + String((e && e.message) || e)); }
  }
  async pushTo(sb, vk, subject, payload) {
    try {
      const r = await fetch(sb.endpoint, {
        method: 'POST',
        headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '3600', Urgency: 'normal', Authorization: await vapidAuth(vk, sb.endpoint, subject) },
        body: await pushEncrypt(sb, payload),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined,
      });
      if (r.status === 404 || r.status === 410) return 'dead';
      return r.ok ? 'ok' : 'err';
    } catch (e) { return 'err'; }
  }
  // Notifikasi untuk penonton yang mengikuti pelari: items = [{rid, title, body, tag}] -> antrean 'fq' (satu pekerjaan per langganan).
  // Pengiriman dicicil per putaran (followDrain) supaya tidak menghabiskan batas subrequest kolektor.
  async followEnqueue(items) {
    try {
      if (!items.length) return;
      const now = Date.now();
      const subs = ((await this.s.get('fsubs')) || []).filter((x) => x.exp > now);
      if (!subs.length) return;
      const q = (await this.s.get('fq')) || [];
      for (const it of items) for (const sb of subs) if (sb.ids.includes(it.rid)) q.push({ e: sb.endpoint, title: it.title, body: it.body, tag: it.tag, url: '/?runner=' + it.rid });
      if (q.length) { await this.s.put('fq', q.slice(-FQ_MAX)); this.fqEmpty = false; }
    } catch (e) { console.log('[follow] ' + String((e && e.message) || e)); }
  }
  async followDrain(max) {
    try {
      if (this.fqEmpty === true || max <= 0) return;
      const q = (await this.s.get('fq')) || [];
      if (!q.length) { this.fqEmpty = true; return; }
      const take = q.slice(0, max), rest = q.slice(max);
      const now = Date.now();
      const all = (await this.s.get('fsubs')) || [];
      const vk = await this.vapidKeys();
      const subject = (await this.s.get('pushorigin')) || 'https://example.com';
      const dead = [];
      await Promise.all(take.map(async (j) => {
        const sb = all.find((x) => x.endpoint === j.e);
        if (!sb || sb.exp <= now) return;
        const res = await this.pushTo(sb, vk, subject, JSON.stringify({ title: String(j.title).slice(0, 80), body: String(j.body).slice(0, 160), tag: j.tag, url: j.url }));
        if (res === 'dead') dead.push(sb.endpoint);
      }));
      await this.s.put('fq', rest);
      if (!rest.length) this.fqEmpty = true;
      if (dead.length) await this.s.put('fsubs', all.filter((x) => !dead.includes(x.endpoint)));
    } catch (e) { console.log('[follow] ' + String((e && e.message) || e)); }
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
  async saveEvs(list) {
    await this.s.put('evs', list);
    const st = await this.s.get('settings');
    if (st && st.emailOverride && st.emailOverride.sig !== emailSig(list)) {
      st.emailOverride = null;
      await this.s.put('settings', st);
    }
  }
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
    const hasGroups = !settings.autoEventId && evs.some(grpLive); // ada event berkategori: pemilahan per permintaan
    let blocked = settings.autoEventId === 'off' ? (noTarget || 'terima-otomatis dimatikan admin') : (hasGroups ? '' : (noTarget || ''));
    if (target && !hasGroups && AUTO_NEEDS_GPX && !hasRoute) blocked = 'event tujuan tidak punya rute GPX';
    const key = blocked ? 'x:' + blocked + ':' + pending.length : '';
    if (blocked && this._blockLog !== key) { this._blockLog = key; await this.qlog('tunda', pending.length + ' permintaan menunggu admin: ' + blocked); }
    let n = 0, changed = false;
    const kept = [];
    for (const p of [...pending].reverse()) { // dari yang terlama
      // Pelari yang sama memulai ulang (nama persis sama + platform sama dengan pelari di event aktif): ganti link-nya dan LANJUTKAN
      // rute/jarak/pace yang sudah ada, tanpa menunggu admin. Link LiveTrack berganti tiap sesi, jadi nama dari email jadi penanda.
      const ex = p.named === false ? null : runners.find((r) => r.url !== p.url && normName(r.name) === normName(p.name) && detect(r.url) === p.platform && evs.some((e) => e.id === r.eventId));
      if (ex) {
        ex.url = p.url;
        await this.resetLive(ex.id, ex.eventId, true);
        if (p.messageId) handled.push(p.messageId);
        n++; changed = true;
        const xe = evs.find((e) => e.id === ex.eventId);
        await this.notify('Pelari lanjut', ex.name + ' memulai ulang' + (xe ? ' di ' + xe.name : '') + ', rute dilanjutkan', 'rn-ok-' + ex.id + '-' + Date.now());
        await this.qlog('auto', 'LANJUT otomatis: "' + ex.name + '" memulai sesi baru (' + (p.platform || '?') + '), rute & jarak sebelumnya dilanjutkan');
        continue;
      }
      const dups = {}; // nama mirip, per event aktif (dipakai UI saat memilih event tujuan)
      for (const e of evs) { const d = runners.find((r) => r.eventId === e.id && sameName(r.name, p.name)); if (d) dups[e.id] = { id: d.id, name: d.name }; }
      if (JSON.stringify(p.dups || {}) !== JSON.stringify(dups)) { p.dups = dups; changed = true; }
      let why = blocked, tgt = target, hasRouteP = hasRoute, how = '';
      if (!why && hasGroups) {
        const cl = classifyPending(p, evs, Date.now());
        if (cl.ev) { tgt = cl.ev; how = cl.how; hasRouteP = settings.useGpx !== false && (await eventRoutes(s, tgt)).routes.length > 0; }
        else { tgt = null; why = cl.why; if (JSON.stringify(p.cand || []) !== JSON.stringify(cl.cand)) { p.cand = cl.cand; changed = true; } }
      }
      if (!why) {
        if (p.named === false) why = 'nama tidak dikenali dari email';
        else if (dups[tgt.id]) why = 'nama mirip pelari "' + dups[tgt.id].name + '" di event "' + tgt.name + '"';
        else if (runners.filter((r) => r.eventId === tgt.id).length >= 100) why = 'event "' + tgt.name + '" sudah 100 pelari';
        else if (runners.some((r) => r.url === p.url)) why = 'link sudah menjadi pelari';
      }
      if (!why) {
        const nr = { id: crypto.randomUUID().slice(0, 8), name: p.name, url: p.url, color: autoColor(runners.length), eventId: tgt.id };
        if (hasRouteP) nr.chk = true; // lokasi dicek setelah titik pertama
        runners.push(nr);
        if (p.messageId) handled.push(p.messageId);
        n++; changed = true;
        await this.notify('Pelari diterima', p.name + ' masuk ke ' + tgt.name + ' (otomatis)', 'rn-ok-' + nr.id);
        await this.qlog('auto', 'DITERIMA otomatis ke event "' + tgt.name + '": "' + p.name + '" (' + (p.platform || '?') + (how ? ', dipilah lewat ' + how : '') + (hasRouteP ? ', lokasi akan dicek ke rute GPX' : ', tanpa cek GPX') + ')');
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
    if (this.fqEmpty === false) next = Math.min(next, now + 3000); // antrean notifikasi penonton belum habis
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
      else { runners.splice(i, 1); delete live.runners[r.id]; await this.dropRunner(ev, r.id); changed = true; await this.notify('Pelari ditolak', r.name + ' di luar rute (' + Math.round(dm) + ' m), dihapus otomatis', 'rn-drop-' + r.id); await this.qlog('tolak', 'DIHAPUS otomatis: "' + r.name + '" ' + Math.round(dm) + ' m dari rute GPX (batas ' + ACCEPT_M + ' m, event "' + ev.name + '")'); }
    }
    if (changed) await s.put('runners', runners);
  }

  // Pindahkan satu pelari ke event `to` beserta seluruh data lari sebelumnya. Mengembalikan {moved} atau {err}.
  async moveOne(runners, evs, r, to, countInTo) {
    const s = this.s;
    if (to.id === r.eventId) return { err: 'sudah ada di event ini' };
    if (countInTo >= 100) return { err: 'event tujuan penuh (100 pelari)' };
    const from = evs.find((e) => e.id === r.eventId);
    let moved = 0, srcLive = null, x = null;
    if (from) { srcLive = await this.getLive(from.id); x = srcLive.runners[r.id] || null; }
    const hasData = !!(x && (x.lastT || x.cl || (x.tail && x.tail.length)));
    if (hasData && to.status !== 'running') return { err: 'event tujuan belum berjalan, data lari tidak bisa dipindah (tunggu event dimulai)' };
    if (hasData) {
      await this.flush(from.id, r.id, x); // tulis dulu titik yang masih di memori
      const fp = 'trk:' + from.id + ':' + r.id + ':', tp = 'trk:' + to.id + ':' + r.id + ':';
      for (const [k, rows] of await s.list({ prefix: fp })) {
        await s.put(tp + k.slice(fp.length), rows);
        await s.delete(k);
        moved += Array.isArray(rows) ? rows.length : 0;
      }
      delete x.off; delete x.offN; delete x.offD; // status keluar jalur dihitung ulang terhadap rute event baru
      x.nextAt = 0; x.cp = {}; x.cut = {};
      const dstLive = await this.getLive(to.id);
      dstLive.runners[r.id] = x;
      delete srcLive.runners[r.id];
      await this.putLive(to.id, dstLive);
      await this.putLive(from.id, srcLive);
      await this.rescanCps(to.id, [r.id]); // waktu lewat checkpoint event baru dihitung dari seluruh jejak lama
    } else if (x) { // belum ada data: cukup lepas dari event lama
      delete srcLive.runners[r.id];
      await this.putLive(from.id, srcLive);
    }
    const fromName = from ? from.name : '-';
    if (from) await s.delete('elv:' + from.id + ':' + r.id); // cache perkiraan elev gain milik event lama
    r.eventId = to.id; delete r.chk;
    r.moves = (r.moves || []).concat([{ t: Date.now(), from: fromName, to: to.name }]).slice(-10);
    await this.qlog('pindah', 'DIPINDAH: "' + r.name + '" dari "' + fromName + '" ke "' + to.name + '" (' + moved + ' titik lari sebelumnya ikut dipindah)');
    await this.notify('Pelari dipindah', r.name + ': ' + fromName + ' → ' + to.name, 'rn-mv-' + r.id + '-' + Date.now());
    return { moved };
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
    const ctx = { n: 0, cps: {} };
    for (const ev of running) ctx.cps[ev.id] = timingOnly(await s.get('cps:' + ev.id));
    const before = new Map(due.map(([ev, r, x]) => [r.id, { cp: Object.assign({}, x.cp), ended: x.status === 'ended' }]));
    await pool(due.map(([ev, r, x]) => () => this.pollOne(ev.id, r, x, ctx)), POOL);
    const fitems = [];
    for (const [ev, r, x] of due) {
      const b0 = before.get(r.id);
      for (const c of (ctx.cps[ev.id] || [])) {
        if (x.cp && x.cp[c.id] && !(b0.cp && b0.cp[c.id])) fitems.push({ rid: r.id, title: r.name + ' lewat ' + c.name, body: 'Pukul ' + new Date(x.cp[c.id] + 7 * 3600000).toISOString().slice(11, 16) + ' WIB · ' + kmOf(x).toFixed(1) + ' km · ' + ev.name, tag: 'f-' + r.id + '-' + c.id });
      }
      if (x.status === 'ended' && !b0.ended) fitems.push({ rid: r.id, title: r.name + ' selesai', body: kmOf(x).toFixed(1) + ' km · ' + ev.name, tag: 'f-' + r.id + '-end' });
    }
    await this.followEnqueue(fitems);
    for (const ev of running) {
      const live = lives[ev.id];
      try { await this.checkOff(ev, due.filter((d) => d[0].id === ev.id).map((d) => [d[1], d[2]])); } catch (e) { await s.put('lastError', 'checkOff: ' + String((e && e.message) || e)); }
      try { await this.checkCutoff(ev, ctx.cps[ev.id], runners.filter((q) => q.eventId === ev.id), live); } catch (e) { await s.put('lastError', 'checkCutoff: ' + String((e && e.message) || e)); }
      try { await this.verifyNew(ev, runners, live); } catch (e) { await s.put('lastError', 'verifyNew: ' + String((e && e.message) || e)); }
      live.updatedAt = Date.now();
      await this.saveLive(ev.id, live);
    }
    for (const ev of running) { // event selesai bila semua pelarinya selesai
      const mine = runners.filter((r) => r.eventId === ev.id);
      if (mine.length && mine.every((r) => (lives[ev.id].runners[r.id] || {}).status === 'ended')) await this.finish(ev);
    }
    await this.followDrain(Math.min(FQ_PER_TICK, MAX_SUBREQ - ctx.n - 4));
  }

  // Batas waktu checkpoint (cutoff): pelari yang sudah mulai tetapi belum tercatat lewat checkpoint saat batas terlewati -> satu
  // pemberitahuan push + baris log (sekali per pelari per checkpoint). Tidak lewat email Apps Script (formatnya khusus keluar jalur).
  async checkCutoff(ev, cps, mine, live) {
    if (!cps || !cps.length) return;
    const now = Date.now(), hits = [];
    for (const c of cps) {
      if (!c.cutoff || now <= c.cutoff) continue;
      for (const r of mine) {
        const x = live.runners[r.id];
        if (!x || x.status === 'ended' || !x.count || (x.cp && x.cp[c.id])) continue;
        x.cut = x.cut || {};
        if (x.cut[c.id]) continue;
        x.cut[c.id] = now; hits.push([r, c]);
      }
    }
    for (const [r, c] of hits) await this.qlog('cutoff', 'LEWAT BATAS: "' + r.name + '" belum melewati "' + c.name + '" (batas ' + new Date(c.cutoff + 7 * 3600000).toISOString().slice(11, 16) + ' WIB, event "' + ev.name + '")');
    if (hits.length) await this.notify('Lewat batas waktu', hits.length === 1 ? hits[0][0].name + ' belum melewati ' + hits[0][1].name : hits.length + ' pelari belum melewati batas waktu checkpoint', 'cut-' + ev.id + '-' + now);
  }
  // Hitung ulang waktu lewat checkpoint semua pelari event dari SELURUH titik tersimpan (checkpoint diubah / pelari dipindah).
  async rescanCps(eid, rids) {
    const cps = timingOnly(await this.s.get('cps:' + eid));
    const live = await this.getLive(eid);
    for (const id of (rids || Object.keys(live.runners))) {
      const x = live.runners[id];
      if (!x) continue;
      x.cp = {}; x.cut = {};
      if (cps.length) for (const a of await this.pointsOf(eid, id)) markCp(x, cps, a[0], a[1], a[2]);
    }
    await this.putLive(eid, live);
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
      ev.runners.push({ id: r.id, name: r.name, color: r.color, moves: r.moves || [], cp: x.cp || {}, status: x.status, km: kmOf(x), last: lastObj(x.last), firstT: sm.firstT, lastT: sm.lastT, hourly: sm.hourly });
    }
    ev.cps = (await s.get('cps:' + ev.id)) || [];
    ev.status = 'finished'; ev.endedAt = Date.now();
    await this.saveEvs(evs0.filter((e) => e.id !== ev.id));
    await s.put('runners', all.filter((q) => q.eventId !== ev.id));
    await s.put('ev:' + ev.id, ev);
    const events = (await s.get('events')) || [];
    if (!events.some((e) => e.id === ev.id)) events.unshift({ id: ev.id, name: ev.name, startedAt: ev.startedAt, endedAt: ev.endedAt, n: ev.runners.length });
    await s.put('events', events);
    await this.qlog('event', 'Event "' + ev.name + '" selesai & diarsipkan (' + ev.runners.length + ' pelari)');
    await this.notify('Event berakhir', ev.name + ' selesai dengan ' + ev.runners.length + ' pelari', 'ev-end-' + ev.id);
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
        await this.notify('Event dimulai', ev.name + ' sedang berjalan', 'ev-start-' + ev.id);
      }
    }
    if (started) { await this.saveEvs(evs); await this.autoApprove(); }
    const running = evs.filter((e) => e.status === 'running');
    if (running.length) {
      try { await this.collectAll(running); } catch (e) { await s.put('lastError', String((e && e.message) || e) + ' @' + new Date().toISOString()); }
    }
    if (!running.length) await this.followDrain(FQ_PER_TICK);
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
            rs[id] = { status: x.status, message: x.message, src: x.src, note: x.note || '', fetchedAt: x.fetchedAt, count: x.count, km: kmOf(x), last: lastObj(x.last), pace: paceOf(x), cp: x.cp || {}, mt: x.mt || 0 };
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
        const tracks = {}, splits = {};
        for (const [rid, arr] of Object.entries(by)) {
          tracks[rid] = thin(arr, MAX_SEND).map((a) => [Math.round(a[0] / 1000), a[1], a[2]]);
          splits[rid] = splitsOf(arr);
          if (splits[rid].g === null && arr.length > 5) { // jam tanpa data ketinggian: perkirakan dari peta (cache; diperbarui paling cepat tiap 5 menit)
            const ck2 = 'elv:' + eid + ':' + rid, c = await s.get(ck2), now = Date.now();
            const fresh = c && (ev.endedAt ? c.n === arr.length : now - c.at < 300000);
            if (fresh && c.g !== null) { splits[rid].g = c.g; splits[rid].ge = 1; }
            else if (!fresh) {
              const g2 = await estimateGain(arr);
              await s.put(ck2, { n: arr.length, at: now, g: g2 });
              if (g2 !== null) { splits[rid].g = g2; splits[rid].ge = 1; }
            }
          }
        }
        const rr = await eventRoutes(s, ev);
        return out({ event: Object.assign(pubEvent(ev), { runners: ev.runners || null }), tracks, splits, routes: rr.routes, primary: rr.primary, cps: ev.cps || (await s.get('cps:' + eid)) || [] });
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
          await this.saveEvs(evs);
          await this.qlog('event', 'Event "' + name + '" dijadwalkan ' + new Date(startAt).toISOString());
          await this.rearm();
          return out({ ok: true, id, scheduled: true });
        }
        evs.push({ id, name, status: 'running', startedAt: now, endAt: endAt || null });
        await this.saveEvs(evs);
        await this.putLive(id, { runners: {} });
        await this.qlog('event', 'Event "' + name + '" dimulai (' + evs.filter((e) => e.status === 'running').length + ' event berjalan)');
        await this.notify('Event dimulai', name + ' sedang berjalan', 'ev-start-' + id);
        await this.autoApprove(); // event live: antrean yang menunggu langsung diproses
        await s.setAlarm(now + 500);
        return out({ ok: true, id });
      }
      case 'startGroup': { // event lanjutan: satu grup, beberapa kategori; tiap kategori = satu event (jam start, COT, rute sendiri)
        const gname = cleanName(b.name, '');
        if (!gname) return bad('Nama event wajib diisi');
        const cats = (Array.isArray(b.cats) ? b.cats : []).slice(0, MAX_ACTIVE_EVENTS);
        if (!cats.length) return bad('Isi minimal satu kategori');
        if (evs.length + cats.length > MAX_ACTIVE_EVENTS) return bad('Maksimal ' + MAX_ACTIVE_EVENTS + ' event aktif bersamaan (sekarang ' + evs.length + ', akan ditambah ' + cats.length + ')');
        const now = Date.now(), clamp = (v, d) => (Number.isFinite(+v) && +v >= 0 ? Math.min(180, Math.round(+v)) : d);
        const wb = clamp(b.winBefore, 30), wa = clamp(b.winAfter, 30), gid = newId(), made = [], tags = new Set(), labels = new Set();
        for (const c of cats) {
          const cat = cleanName(c && c.cat, '').slice(0, 20);
          if (!cat) return bad('Nama kategori wajib diisi');
          if (labels.has(cat.toLowerCase())) return bad('Kategori "' + cat + '" ganda');
          labels.add(cat.toLowerCase());
          const startAt = +c.startAt;
          if (!(startAt > 0)) return bad('Jam start kategori "' + cat + '" wajib diisi');
          const cot = +c.cotH;
          if (!(cot > 0) || cot > 168) return bad('COT kategori "' + cat + '" harus 1-168 jam');
          const endAt = startAt + Math.round(cot * 3600000);
          if (endAt <= now) return bad('Kategori "' + cat + '" sudah melewati COT');
          if (endAt > now + 14 * 86400000) return bad('COT kategori "' + cat + '" melebihi 14 hari dari sekarang');
          const tag = (String(c.tag || '').toLowerCase().replace(/[^a-z0-9_-]/g, '') || cat.toLowerCase().replace(/[^a-z0-9_-]/g, '')).slice(0, 20);
          if (!tag) return bad('Tag email kategori "' + cat + '" tidak valid');
          if (tags.has(tag)) return bad('Tag email "' + tag + '" ganda');
          tags.add(tag);
          const name = (gname + ' ' + cat).slice(0, 60);
          if (evs.some((e) => e.name.toLowerCase() === name.toLowerCase())) return bad('Sudah ada event aktif bernama "' + name + '"');
          const kw = (Array.isArray(c.kw) ? c.kw : String(c.kw || '').split(',')).map((x) => cleanName(x, '').toLowerCase()).filter(Boolean).slice(0, 5);
          made.push({ id: newId(), name, cat, tag, kw, cot, startAt, endAt, grp: { id: gid, name: gname, wb, wa } });
        }
        for (const m of made) {
          if (m.startAt > now + 5000) m.status = 'scheduled';
          else { m.status = 'running'; m.startedAt = now; delete m.startAt; }
          evs.push(m);
        }
        await this.saveEvs(evs);
        for (const m of made) if (m.status === 'running') await this.putLive(m.id, { runners: {} });
        await this.qlog('event', 'Event lanjutan "' + gname + '" dibuat: ' + made.map((m) => m.cat + ' (' + (m.status === 'scheduled' ? 'start ' + new Date(m.startAt).toISOString() : 'berjalan') + ', COT ' + m.cot + ' jam)').join(', '));
        await this.rearm();
        await this.autoApprove();
        await s.setAlarm(now + 500);
        return out({ ok: true, group: gid, ids: made.map((m) => m.id), scheduled: made.filter((m) => m.status === 'scheduled').length });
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
        await this.saveEvs(evs);
        await this.qlog('event', 'Event "' + ev.name + '" diubah' + (startNow ? ' dan dimulai sekarang' : ''));
        if (startNow) await this.notify('Event dimulai', ev.name + ' sedang berjalan', 'ev-start-' + ev.id);
        if (startNow) { await this.autoApprove(); await s.setAlarm(now + 500); } else await this.rearm();
        return out({ ok: true, id: ev.id, started: startNow });
      }
      case 'followKey': return out({ key: (await this.vapidKeys()).pub });
      case 'followSub': {
        const sb = b.sub || {}, k = sb.keys || {};
        let okKey = false;
        try { okKey = b64uDec(k.p256dh).length === 65 && b64uDec(k.auth).length >= 16; } catch (e) { okKey = false; }
        if (!/^https:\/\//.test(String(sb.endpoint || '')) || String(sb.endpoint).length > 700 || !okKey) return bad('Langganan notifikasi tidak valid');
        const known = new Set(runners.filter((r) => !r.chk).map((r) => r.id));
        const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String).filter((id) => known.has(id)))].slice(0, FOLLOW_MAX_IDS);
        const now = Date.now();
        const subs = ((await s.get('fsubs')) || []).filter((x) => x.endpoint !== sb.endpoint && x.exp > now);
        if (ids.length) subs.push({ endpoint: String(sb.endpoint), p256dh: k.p256dh, auth: k.auth, ids, exp: now + FOLLOW_TTL, at: now });
        await s.put('fsubs', subs.slice(-FOLLOW_MAX_SUBS));
        if (b._origin && !(await s.get('pushorigin'))) await s.put('pushorigin', String(b._origin));
        return out({ ok: true, ids });
      }
      case 'followOff': {
        await s.put('fsubs', ((await s.get('fsubs')) || []).filter((x) => x.endpoint !== String(b.endpoint || '')));
        return out({ ok: true });
      }
      case 'pushKey': return out({ key: (await this.vapidKeys()).pub });
      case 'pushSubscribe': {
        const sb = b.sub || {}, k = sb.keys || {};
        let okKey = false;
        try { okKey = b64uDec(k.p256dh).length === 65 && b64uDec(k.auth).length >= 16; } catch (e) { okKey = false; }
        if (!/^https:\/\//.test(String(sb.endpoint || '')) || String(sb.endpoint).length > 700 || !okKey) return bad('Langganan notifikasi tidak valid');
        const now = Date.now();
        const subs = ((await s.get('pushsubs')) || []).filter((x) => x.endpoint !== sb.endpoint && x.exp > now);
        subs.push({ endpoint: String(sb.endpoint), p256dh: k.p256dh, auth: k.auth, exp: now + 24 * 3600 * 1000, at: now });
        await s.put('pushsubs', subs.slice(-20));
        if (b._origin) await s.put('pushorigin', String(b._origin));
        return out({ ok: true, n: subs.length });
      }
      case 'pushUnsubscribe': {
        await s.put('pushsubs', ((await s.get('pushsubs')) || []).filter((x) => x.endpoint !== String(b.endpoint || '')));
        return out({ ok: true });
      }
      case 'pushTest': {
        await this.notify('Tes notifikasi', 'Notifikasi Live Track aktif di perangkat admin ini.', 'test');
        return out({ ok: true });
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
          await this.saveEvs(evs.filter((e) => e.id !== ev.id));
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
        await s.delete('routes:' + id); await s.delete('primary:' + id); await s.delete('cps:' + id);
        await this.dropLive(id); await s.delete('ev:' + id);
        await s.put('events', ((await s.get('events')) || []).filter((e) => e.id !== id));
        if (act) { await this.saveEvs(evs.filter((e) => e.id !== id)); await s.put('runners', runners.filter((r) => r.eventId !== id)); await this.rearm(); }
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
          settings.emailOverride = val === auto ? null : { val, base: auto, sig: emailSig(evs) };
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
          email, platform: detect(url), url, tags: plusTags(b.to), messageId: String(b.messageId || '').slice(0, 40) || undefined,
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
            email, platform: detect(url), url, tags: plusTags(it.to),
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
      case 'scriptPing': {
        settings.emailScriptSeen = Date.now(); await s.put('settings', settings);
        return out({ ok: true });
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
          await this.resetLive(t.id, t.eventId, true);
          await s.put('runners', runners);
          await s.put('pending', pending);
          const te = evs.find((e) => e.id === t.eventId);
          await this.notify('Pelari diterima', t.name + ': link diganti' + (te ? ' di ' + te.name : ''), 'rn-ok-' + t.id);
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
          await this.saveEvs(evs);
          await this.putLive(nev.id, { runners: {} });
          for (const r of runners) if (!r.eventId) r.eventId = nev.id; // pelari lama tanpa event ikut event baru
          await this.qlog('event', 'Event "' + nn + '" dibuat dari antrean dan langsung dimulai');
          await this.notify('Event dimulai', nn + ' sedang berjalan', 'ev-start-' + nev.id);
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
        await this.notify('Pelari diterima', cleanName(b.name, p.name) + ' masuk ke ' + pe.ev.name, 'rn-ok-' + p.id);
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
        await this.notify('Pelari ditolak', p.name + ' ditolak admin', 'rn-no-' + p.id);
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
          runners.push({ id: (it && it.id && /^[\w-]{1,20}$/.test(String(it.id))) ? String(it.id) : newId(), name: cleanName(it.name, 'Pelari ' + (inEv(eid) + 1)), url, color: OKCOLOR.test(it.color) ? it.color : '#e6194b', eventId: eid });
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
            await this.resetLive(r.id, r.eventId, true);
          }
        }
        await s.put('runners', runners);
        return out({ ok: true });
      }
      case 'moveRunner': {
        // Pindahkan satu pelari (id) atau banyak (ids) ke event/kategori lain SAAT lari berjalan; seluruh data lari sebelumnya ikut.
        const to = evs.find((e) => e.id === String(b.toEventId || ''));
        if (!to) return bad('Event tujuan tidak ditemukan atau sudah selesai');
        const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, 100) : [String(b.id || '')];
        const done = [], fail = [];
        let movedPts = 0;
        for (const id of ids) {
          const r = runners.find((x) => x.id === id);
          if (!r) { fail.push('pelari tidak ditemukan'); continue; }
          const res = await this.moveOne(runners, evs, r, to, inEv(to.id));
          if (res.err) fail.push(r.name + ': ' + res.err); else { done.push(r.name); movedPts += res.moved; }
        }
        if (!done.length) return bad(fail[0] || 'Tidak ada pelari dipindah');
        await s.put('runners', runners);
        await s.setAlarm(Date.now() + 500); // ambil titik terbaru langsung
        return out({ ok: true, count: done.length, moved: movedPts, to: to.name, failed: fail });
      }
      case 'setCheckpoints': {
        // Checkpoint event: [{id?, name, lat, lon, cutoff? (ms epoch, batas waktu lewat)}]. Waktu lewat tiap pelari dicatat kolektor.
        const pe = pickEv(b.eventId, true);
        if (pe.err) return bad(pe.err);
        if (!pe.ev) return bad('Buat event dulu untuk mengatur checkpoint');
        const list = [];
        for (const c of (Array.isArray(b.items) ? b.items : []).slice(0, MAX_CP)) {
          if (!c || !isFinite(c.lat) || !isFinite(c.lon) || Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180) continue;
          list.push({ id: /^[\w-]{1,8}$/.test(String(c.id || '')) ? String(c.id) : newId(), name: cleanName(c.name, 'CP ' + (list.length + 1)), lat: +(+c.lat).toFixed(5), lon: +(+c.lon).toFixed(5), cutoff: +c.cutoff > 0 ? Math.round(+c.cutoff) : 0, type: CP_TYPES.includes(c.type) ? c.type : 'cp', timing: !(c.timing === false || c.timing === 0) });
        }
        await s.put('cps:' + pe.ev.id, list);
        if (pe.ev.status === 'running') await this.rescanCps(pe.ev.id);
        await this.qlog('event', 'Checkpoint event "' + pe.ev.name + '" diatur: ' + list.length + ' titik');
        return out({ ok: true, n: list.length });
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
            if (Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180) cs.push(p[2] !== undefined && p[2] !== null && isFinite(p[2]) && Math.abs(p[2]) < 10000 ? [+(+p[0]).toFixed(5), +(+p[1]).toFixed(5), Math.round(+p[2])] : [+(+p[0]).toFixed(5), +(+p[1]).toFixed(5)]); // elemen ke-3 = elevasi (m) untuk profil elevasi
          }
          if (cs.length > 1) { segs.push(cs); n += cs.length; }
        }
        if (!n) return bad('Rute tidak berisi titik');
        if (n > 6000) return bad('Rute terlalu besar');
        const wpts = [];
        for (const w of (Array.isArray(rt.wpts) ? rt.wpts : []).slice(0, 200)) {
          if (w && isFinite(w.lat) && isFinite(w.lon)) wpts.push({ lat: +(+w.lat).toFixed(5), lon: +(+w.lon).toFixed(5), name: cleanName(w.name, ''), sym: String(w.sym || '').replace(/[^\w .,/&()-]/g, '').slice(0, 40) });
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

const ADMIN_OPS = ['addRunner', 'importRunners', 'updateRunner', 'moveRunner', 'setCheckpoints', 'removeRunner', 'addRoute', 'removeRoute', 'setPrimary', 'approvePending', 'rejectPending', 'setSettings', 'startEvent', 'startGroup', 'updateEvent', 'endEvent', 'deleteEvent'];

Store.__test = { addPoint, carryRs, kmOf, classifyPending, plusTags, kwHit, emailAuto }; // hanya untuk tes (tests/restart.test.mjs)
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
        if (Date.now() - ((st0.settings && st0.settings.emailScriptSeen) || 0) > 5 * 60000) { await storeCall(env, { op: 'scriptPing' }); STATE = null; }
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
        const r = await storeCall(env, { op: 'ingest', url: b.liveTrackUrl, runnerName: b.runnerName, fromName: b.fromName, senderEmail: b.senderEmail, to: b.to, subject: b.subject, receivedAt: b.receivedAt, messageId: b.messageId });
        STATE = null;
        return jsonRes(r, r.status === 'queued' || r.status === 'accepted' ? 201 : 200);
      }
      // /tv dan /monitor = Monitor view (layar besar). /admin dan /login memakai halaman yang sama; di sana form login otomatis terbuka (tombol login tidak ada di halaman publik).
      if (u.pathname === '/' || u.pathname === '/index.html' || /^\/(admin|login|tv|monitor|help|bantuan)\/?$/.test(u.pathname)) { // /help dan /bantuan: halaman sama, dialog bantuan terbuka otomatis
        return new Response(INDEX_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
      }
      if (u.pathname === '/healthz') return new Response('ok');
      if (u.pathname === '/manifest.webmanifest') return new Response(PWA_MANIFEST, { headers: { 'Content-Type': 'application/manifest+json; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
      if (u.pathname === '/sw.js') return new Response(PWA_SW, { headers: { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' } });
      if (u.pathname.indexOf('/icons/') === 0 && PWA_ICONS[u.pathname.slice(7)]) return new Response(b64bytes(PWA_ICONS[u.pathname.slice(7)]), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' } });

      if (u.pathname === '/api/login' && request.method === 'POST') {
        const b = await request.json().catch(() => ({}));
        // Batas percobaan per IP: 5 salah dalam 15 menit -> diblokir 15 menit (disimpan di Durable Object, berlaku lintas isolate).
        const ip = (request.headers.get('CF-Connecting-IP') || 'unknown').slice(0, 64);
        const g = await storeCall(env, { op: 'loginCheck', ip }).catch(() => null);
        if (g && g.blocked) return fail('Terlalu banyak percobaan login. Coba lagi dalam ' + Math.max(1, Math.ceil(g.wait / 60000)) + ' menit', 429);
        const t = await login(env, b.user, b.pass);
        if (t && t.error) return fail(t.error, 503);
        if (!t) { await storeCall(env, { op: 'loginFail', ip }).catch(() => null); await new Promise((r) => setTimeout(r, 600)); return fail('User atau password salah', 401); }
        if (g && g.n) await storeCall(env, { op: 'loginOk', ip }).catch(() => null);
        return jsonRes(t);
      }

      // Daftar pelari + rute. Tamu TIDAK menerima link/token pelari.
      if (u.pathname === '/api/config') {
        const admin = await isAdmin(request, env);
        const st = await getState(env, admin);
        const runners = admin ? st.runners : st.runners.filter((r) => !r.chk).map((r) => ({ id: r.id, name: r.name, color: r.color, eventId: r.eventId, moves: r.moves || [] }));
        const useGpx = !(st.settings && st.settings.useGpx === false);
        const showRoutes = admin || useGpx; // tamu tidak menerima rute bila admin mematikan GPX
        return jsonRes({ admin, runners, pending: admin ? (st.pending || []) : undefined, qlog: admin ? (st.qlog || []) : undefined, useGpx, evRoutes: showRoutes ? st.evRoutes : {}, autoEventId: admin ? ((st.settings && st.settings.autoEventId) || '') : undefined, emailScript: admin ? emailOn(st.settings, st.active) : undefined, emailManual: admin ? !!(st.settings && st.settings.emailOverride && st.settings.emailOverride.base === emailAuto(st.active) && st.settings.emailOverride.sig === emailSig(st.active)) : undefined, emailScriptSeen: admin ? ((st.settings && st.settings.emailScriptSeen) || 0) : undefined, secWarn: admin ? secWarn(env) : undefined, cfgVer: (st.settings && st.settings.cfgVer) || 0, interval: (st.settings && st.settings.interval) || 30, corosFast: !!(st.settings && st.settings.corosFast), active: st.active || [], events: st.events || [] });
      }
      // Rute jalan (mobil) dari posisi tamu ke titik rute GPX terdekat, lewat openrouteservice di api.heigit.org (host api.openrouteservice.org sudah dimatikan 24 Nov 2026; kunci di secret ORS_KEY). Koordinat dibulatkan (~11 m) agar bisa di-cache; hasil disimpan 60 dtk.
      if (u.pathname === '/api/road') {
        const num = (k) => { const v = parseFloat(u.searchParams.get(k)); return isFinite(v) ? Math.round(v * 1e4) / 1e4 : NaN; };
        const a = [num('flat'), num('flon')], b = [num('tlat'), num('tlon')];
        if (a.concat(b).some((v) => isNaN(v)) || Math.abs(a[0]) > 90 || Math.abs(b[0]) > 90 || Math.abs(a[1]) > 180 || Math.abs(b[1]) > 180) return fail('Koordinat tidak valid', 400);
        const kx = Math.cos(a[0] * Math.PI / 180) * 111320, dxm = (b[1] - a[1]) * kx, dym = (b[0] - a[0]) * 111320;
        if (Math.sqrt(dxm * dxm + dym * dym) > 100000) return fail('Terlalu jauh', 400);
        if (!env.ORS_KEY) return fail('ORS_KEY belum diisi di Cloudflare', 503);
        // Arah gerak kendaraan (opsional): supaya titik awal menempel ke lajur yang searah, bukan lajur seberang (yang memaksa putar balik jauh)
        const hv = parseFloat(u.searchParams.get('hdg')), hdg = isFinite(hv) && hv >= 0 && hv <= 360 ? Math.round(hv / 15) * 15 % 360 : null;
        const ck = new Request('https://road.cache.local/ors/' + a.join(',') + '/' + b.join(',') + '/' + (hdg == null ? 'x' : hdg));
        try {
          const hit = await caches.default.match(ck);
          if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
        } catch (e) { /* cache tidak tersedia: lanjut */ }
        let ors = null;
        for (const useHdg of hdg == null ? [false] : [true, false]) {
          try {
            const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), 7000);
            const payload = { coordinates: [[a[1], a[0]], [b[1], b[0]]], instructions: true, radiuses: [1000, 1000] };
            if (useHdg) payload.bearings = [[hdg, 50], []];
            const r = await fetch('https://api.heigit.org/openrouteservice/v2/directions/driving-car/geojson', {
              method: 'POST', signal: ctl.signal,
              headers: { Authorization: env.ORS_KEY, 'Content-Type': 'application/json', Accept: 'application/geo+json' },
              body: JSON.stringify(payload)
            });
            clearTimeout(tm);
            if (r.status === 401 || r.status === 403) return fail('Kunci ORS salah atau kuota harian habis', 429);
            if (r.status === 429) return fail('Kuota per menit ORS terlampaui', 429);
            if (!r.ok) { if (useHdg) continue; /* coba lagi tanpa arah */ let m = ''; try { const j = await r.json(); m = (j.error && (j.error.message || j.error)) || ''; } catch (e) { /* abaikan */ } return fail('ORS ' + r.status + (m ? ': ' + String(m).slice(0, 80) : ''), 502); }
            ors = await r.json();
            if (ors && ors.features && ors.features[0]) break;
          } catch (e) { ors = null; }
        }
        const ft = ors && ors.features && ors.features[0];
        const cs0 = ft && ft.geometry && ft.geometry.coordinates;
        if (!cs0 || cs0.length < 2) return fail('ORS tidak mengembalikan rute', 502);
        const sm = (ft.properties && ft.properties.summary) || {};
        // Tipe langkah ORS: 0 kiri, 1 kanan, 2 tajam kiri, 3 tajam kanan, 4 serong kiri, 5 serong kanan, 7 masuk bundaran, 9 putar balik, 12 tetap kiri, 13 tetap kanan
        const MOD = { 0: 'left', 1: 'right', 2: 'sharp left', 3: 'sharp right', 4: 'slight left', 5: 'slight right', 9: 'uturn', 12: 'slight left', 13: 'slight right' };
        const man = [];
        ((ft.properties && ft.properties.segments) || []).forEach((sg) => (sg.steps || []).forEach((st) => {
          const wp = st.way_points && st.way_points[0], c = cs0[wp];
          if (!c || wp === 0) return;
          const rb = st.type === 7, md = rb ? 'right' : MOD[st.type];
          if (!md) return; // lurus / keluar bundaran / tujuan: tidak perlu dipandu
          man.push({ lat: Math.round(c[1] * 1e5) / 1e5, lon: Math.round(c[0] * 1e5) / 1e5, m: md, rb: rb ? (st.exit_number || 1) : 0, n: st.name && st.name !== '-' ? String(st.name).slice(0, 60) : '' });
        }));
        let cs = cs0;
        if (cs.length > 400) { const step = Math.ceil(cs.length / 400), keep = []; for (let i = 0; i < cs.length; i += step) keep.push(cs[i]); if (keep[keep.length - 1] !== cs[cs.length - 1]) keep.push(cs[cs.length - 1]); cs = keep; }
        const out = JSON.stringify({ man: man.slice(0, 80), pts: cs.map((c) => [Math.round(c[1] * 1e5) / 1e5, Math.round(c[0] * 1e5) / 1e5]), dist: Math.round(sm.distance || 0), dur: Math.round(sm.duration || 0) });
        try { await caches.default.put(ck, new Response(out, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=60' } })); } catch (e) { /* abaikan */ }
        return new Response(out, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
      }
      if (u.pathname === '/api/route') {
        if (!(await isAdmin(request, env))) {
          const st = await getState(env, false);
          if (st.settings && st.settings.useGpx === false) return fail('Rute tidak tersedia', 404);
        }
        const d = await storeCall(env, { op: 'route', id: u.searchParams.get('id') || '' });
        return d ? jsonRes(d) : fail('Rute tidak ditemukan', 404);
      }
      if (u.pathname === '/api/follow') {
        if (request.method === 'GET') return jsonRes(await storeCall(env, { op: 'followKey' }));
        if (request.method === 'POST') {
          const raw = await request.text();
          if (raw.length > 3000) return fail('Permintaan terlalu besar');
          let fb = null; try { fb = JSON.parse(raw); } catch (e) { fb = null; }
          if (!fb || typeof fb !== 'object') return fail('Body tidak valid');
          if (fb.op === 'unsubscribe') return jsonRes(await storeCall(env, { op: 'followOff', endpoint: fb.endpoint }));
          return jsonRes(await storeCall(env, { op: 'followSub', sub: fb.sub, ids: fb.ids, _origin: u.origin }));
        }
      }
      if (u.pathname === '/api/admin' && request.method === 'POST') {
        if (!(await isAdmin(request, env))) return fail('Perlu login admin', 401);
        const b = await request.json();
        if (PUSH_OPS.includes(b.op)) { b._origin = u.origin; return jsonRes(await storeCall(env, b)); }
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
