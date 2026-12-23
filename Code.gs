// Google Apps Script: sinkron email LiveTrack (Garmin/COROS) <-> antrean admin di Worker.
// Aturan:
//  - Antrean admin hanya berisi email LiveTrack yang BELUM DIBACA.
//  - Email tetap belum dibaca selama menunggu keputusan admin.
//  - Setelah admin Terima/Tolak, email ditandai TERBACA oleh script ini (maks. 1 menit kemudian).
//  - Script hanya bekerja saat tombol "Aktifkan script Google email" di panel admin menyala.
//  - Jika email dibaca/dihapus/dilepas labelnya manual di Gmail, otomatis hilang dari antrean.
// Script Properties (Project Settings):
//   WORKER_URL    = https://runner-livetrack-workers.rizaldwiputra.workers.dev   (akhiran /api/ingest juga boleh)
//   INGEST_SECRET = sama persis dengan secret INGEST_SECRET di Worker
const LABEL = 'LiveTrack';
const MAX_THREADS = 50;
const ALERT_EMAIL_DEFAULT = 'teamremuc@gmail.com'; // penerima peringatan; ganti lewat Script Property ALERT_EMAIL

function processLiveTrackEmails() {
  const props = PropertiesService.getScriptProperties();
  const base = (props.getProperty('WORKER_URL') || '').replace(/\/(api\/ingest)?\/?$/, '');
  const secret = props.getProperty('INGEST_SECRET');
  if (!base || !secret) throw new Error('Isi Script Properties WORKER_URL dan INGEST_SECRET dulu.');

  // Saklar dari panel admin ("Aktifkan script Google email"). Mati = langsung berhenti, Gmail tidak disentuh.
  try {
    const st = UrlFetchApp.fetch(base + '/api/script', { headers: { Authorization: 'Bearer ' + secret }, muteHttpExceptions: true });
    const status = st.getResponseCode();
    if (status !== 200) {
      const hints = { 401: 'INGEST_SECRET tidak sama dengan yang di Worker', 404: 'WORKER_URL salah', 503: 'INGEST_SECRET belum diisi di Worker' };
      Logger.log('Gagal cek saklar (HTTP ' + status + '): ' + (hints[status] || st.getContentText().slice(0, 200)));
      return;
    }
    if (!JSON.parse(st.getContentText()).enabled) {
      Logger.log('Script sedang mati (saklar di panel admin atau belum waktunya event), dilewati.');
      return;
    }
  } catch (e) {
    Logger.log('Gagal cek status saklar: ' + e);
    return;
  }

  const threads = GmailApp.search('label:' + LABEL + ' is:unread', 0, MAX_THREADS);
  const items = [];
  const byId = {};

  for (const thread of threads) {
    for (const msg of thread.getMessages()) {
      if (!msg.isUnread()) continue;
      const subject = msg.getSubject() || '';
      const text = msg.getPlainBody() + '\n' + msg.getBody();
      const found = extractLiveTrackUrl(text);
      if (!found) {
        Logger.log('Tanpa link live track, ditandai terbaca: ' + subject + ' | URL garmin/coros di email: ' + listCandidateUrls(text).join(' | '));
        msg.markRead();
        continue;
      }
      const from = parseFrom(msg.getFrom() || '');
      const id = msg.getId();
      byId[id] = msg;
      items.push({
        messageId: id,
        fromName: from.name,
        senderEmail: from.email,
        to: msg.getTo() || '', // alamat tujuan: dipakai memilah kategori lewat tag "+30k" (event lanjutan)
        platform: found.platform,
        liveTrackUrl: found.url,
        url: found.url,
        subject: subject,
        receivedAt: msg.getDate().toISOString(),
      });
    }
  }

  // Selalu kirim (walau kosong) supaya Worker bisa membuang antrean yang emailnya sudah dibaca.
  let res;
  try {
    res = UrlFetchApp.fetch(base + '/api/sync', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + secret },
      payload: JSON.stringify({ items: items }),
      muteHttpExceptions: true,
    });
  } catch (e) {
    Logger.log('Gagal menghubungi Worker: ' + e);
    return;
  }
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    Logger.log('HTTP ' + code + ' ' + res.getContentText().slice(0, 200));
    return; // tidak ada email yang diubah; dicoba lagi menit depan
  }
  const r = JSON.parse(res.getContentText());
  for (const id of r.markRead || []) {
    if (byId[id]) byId[id].markRead();
  }
  sendAlerts(base, secret, r.alerts || [], props.getProperty('ALERT_EMAIL') || ALERT_EMAIL_DEFAULT);
  Logger.log('HTTP ' + code + ' unread=' + items.length + ' baru=' + r.queued + ' duplikat=' + r.dup +
    ' dibuang=' + r.pruned + ' ditandai terbaca=' + (r.markRead || []).length);
}

// Peringatan pelari keluar jalur (>2 km dari rute acuan). Satu email berisi semua peringatan pada putaran ini.
// Setelah email terkirim, peringatan di-ack ke Worker supaya tidak dikirim lagi.
function sendAlerts(base, secret, alerts, to) {
  if (!alerts.length || !to) return;
  const tz = 'Asia/Jakarta';
  const fmt = (ms) => Utilities.formatDate(new Date(ms), tz, 'dd MMM HH:mm:ss') + ' WIB';
  const lines = alerts.map((a) =>
    '- ' + a.name + ': ' + (a.distM / 1000).toFixed(1) + ' km dari rute' + (a.route ? ' "' + a.route + '"' : '') +
    '\n  Posisi terakhir ' + fmt(a.t) + '\n  https://www.google.com/maps/search/?api=1&query=' + a.lat + ',' + a.lon);
  const ev = alerts[0].event ? ' (event: ' + alerts[0].event + ')' : '';
  const subject = '[Live Track] ' + (alerts.length === 1 ? alerts[0].name + ' keluar jalur ' + (alerts[0].distM / 1000).toFixed(1) + ' km' : alerts.length + ' pelari keluar jalur');
  const body = 'Pelari berikut lebih dari 2 km dari jalur' + ev + ':\n\n' + lines.join('\n\n') + '\n\nPeta: ' + base + '/';
  try {
    GmailApp.sendEmail(to, subject, body);
  } catch (e) {
    Logger.log('Gagal kirim email peringatan: ' + e); // tidak di-ack; dicoba lagi menit depan
    return;
  }
  try {
    UrlFetchApp.fetch(base + '/api/ack', {
      method: 'post', contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + secret },
      payload: JSON.stringify({ ids: alerts.map((a) => a.id) }), muteHttpExceptions: true,
    });
  } catch (e) { Logger.log('Gagal ack peringatan: ' + e); }
  Logger.log('Email peringatan terkirim ke ' + to + ' (' + alerts.length + ' pelari)');
}

function parseFrom(raw) {
  const m = raw.match(/^\s*"?(.*?)"?\s*<(.+?)>\s*$/);
  return m ? { name: m[1].trim(), email: m[2].trim() } : { name: '', email: raw.trim() };
}

function cleanUrl(u) {
  return u.replace(/&amp;/g, '&').replace(/[)\].,;:!?]+$/, '');
}

// ---- Pola link live track. Jika Garmin/COROS mengubah bentuk link, cukup ubah daftar ini. ----
// Garmin: https://livetrack.garmin.com/session/<id>/token/<token>
// COROS : https://s.coros.com/<kode>   (juga live./t.coros.com). Hanya segmen pertama path; tanpa ekor pelacak.
const LINK_PATTERNS = [
  { platform: 'garmin', re: /https?:\/\/livetrack\.garmin\.com\/session\/[\w.-]+\/token\/[\w.-]+/i },
  { platform: 'coros', re: /https?:\/\/(?:s|live|t)\.coros\.com\/[\w-]{3,}(?:\?[\w%.=&;-]*)?/i },
  // cadangan: bentuk panjang hasil pengalihan link pendek COROS (hanya dipakai bila link pendek tidak ada di email)
  { platform: 'coros', re: /https?:\/\/faq\.coros\.com\/share\/safety\?[^\s"'<>\\]*\bkey=[^\s"'<>\\]*/i },
];

// Email dari COROS membungkus link dengan pelacak (mis. awstrack.me/L0/https:%2F%2Fs.coros.com%2Fxxx/1/...).
// Bentuk terenkode itu didekode dulu agar link aslinya terbaca.
function decodeWrapped(text) {
  return text.replace(/https?:%2F%2F[^\s"'<>&]+/gi, function (m) {
    try { return decodeURIComponent(m); } catch (e) { return m; }
  });
}

function extractLiveTrackUrl(text) {
  const variants = [text, decodeWrapped(text)];
  for (const p of LINK_PATTERNS) {          // urutan pola = prioritas (link pendek sebelum link panjang)
    for (const variant of variants) {
      const m = variant.match(p.re);
      if (m) return { platform: p.platform, url: cleanUrl(m[0]) };
    }
  }
  return null;
}

// Untuk pelacakan masalah: daftar URL garmin/coros yang ada di email (tanpa memotong, hanya di log).
function listCandidateUrls(text) {
  return (decodeWrapped(text).match(/https?:\/\/[^\s"'<>]*(?:coros|garmin)\.com[^\s"'<>]*/gi) || []).slice(0, 5);
}
