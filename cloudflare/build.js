// Gabungkan index.html + parse.js + worker.src.js menjadi SATU file: worker.js (tempel ke editor Cloudflare).
const fs = require('fs');
const path = require('path');
const d = __dirname;
const parse = fs.readFileSync(path.join(d, 'parse.js'), 'utf8');
const html = fs.readFileSync(path.join(d, 'index.html'), 'utf8').replace('<!--PARSE-->', () => '<script>\n' + parse + '\n</script>');
// Ikon PWA (cloudflare/pwa/*.png) disisipkan sebagai base64 ke Worker lewat placeholder /*__PWA_ICONS__*/
const icons = {};
for (const f of fs.readdirSync(path.join(d, 'pwa')).filter((x) => x.endsWith('.png'))) icons[f] = fs.readFileSync(path.join(d, 'pwa', f)).toString('base64');
const src = fs.readFileSync(path.join(d, 'worker.src.js'), 'utf8').replace('/*__PWA_ICONS__*/', () => 'const PWA_ICONS = ' + JSON.stringify(icons) + ';').replace('/*__PARSE__*/', () => parse).replace('__INDEX_HTML__', () => JSON.stringify(html));
fs.writeFileSync(path.join(d, 'worker.js'), src);
console.log('worker.js', Buffer.byteLength(src), 'bytes');
