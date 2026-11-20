// Tiny dependency-free server: serves index.html and a proxy API with a shared cache.
// Run: node server.js   (default http://localhost:8080)
const http = require('http');
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const lib = require('./lib');
const { createStore } = require('./store');

const PORT = process.env.PORT || 8080;
const INDEX = path.join(__dirname, 'index.html');
const store = createStore({ garmin: lib.garmin, coros: lib.coros }, lib.hostAllowed, lib.detectSource);

function json(req, res, code, obj) {
  const body = Buffer.from(JSON.stringify(obj));
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
  if (body.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    headers['Content-Encoding'] = 'gzip';
    res.writeHead(code, headers);
    return res.end(zlib.gzipSync(body));
  }
  res.writeHead(code, headers);
  res.end(body);
}

function readBody(req, limit = 100000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Body terlalu besar')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  try {
    if (u.pathname === '/' || u.pathname === '/index.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(INDEX));
    }
    if (u.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (u.pathname === '/api/tracks' && req.method === 'POST') {
      // Satu permintaan untuk semua pelari: {items:[{url, since}]}
      const body = JSON.parse((await readBody(req)) || '{}');
      const items = Array.isArray(body.items) ? body.items.slice(0, 100) : [];
      const results = {};
      await Promise.all(items.map(async (it) => {
        const url = String((it && it.url) || '');
        try { results[url] = await store.get(url, it.since); }
        catch (e) { results[url] = { status: 'error', message: String(e.message || e), points: [], full: false }; }
      }));
      return json(req, res, 200, { results });
    }
    if (u.pathname === '/api/track') {
      const url = u.searchParams.get('url') || '';
      return json(req, res, 200, await store.get(url, u.searchParams.get('since')));
    }
    if (u.pathname === '/api/debug') {
      // Shows the raw response so the parser can be adapted if the format changes.
      const url = u.searchParams.get('url') || '';
      const r = await lib.fetchText(url);
      return json(req, res, 200, { status: r.status, contentType: r.contentType, length: r.text.length, head: r.text.slice(0, 4000) });
    }
    res.writeHead(404);
    res.end('Not found');
  } catch (e) {
    json(req, res, 200, { status: 'error', message: String(e.message || e), points: [] });
  }
});

server.listen(PORT, () => console.log(`Livetrack map: http://localhost:${PORT}`));
