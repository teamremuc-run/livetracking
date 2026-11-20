// Google Apps Script: sinkron email LiveTrack (Garmin/COROS) <-> antrean admin di Worker.
// Aturan:
//  - Antrean admin hanya berisi email LiveTrack yang BELUM DIBACA.
//  - Email tetap belum dibaca selama menunggu keputusan admin.
//  - Setelah admin Terima/Tolak, email ditandai TERBACA oleh script ini (maks. 1 menit kemudian).
//  - Jika email dibaca/dihapus/dilepas labelnya manual di Gmail, otomatis hilang dari antrean.
// Script Properties (Project Settings):
//   WORKER_URL    = https://runner-livetrack-workers.rizaldwiputra.workers.dev   (akhiran /api/ingest juga boleh)
//   INGEST_SECRET = sama persis dengan secret INGEST_SECRET di Worker
const LABEL = 'LiveTrack';
const MAX_THREADS = 50;

function processLiveTrackEmails() {
  const props = PropertiesService.getScriptProperties();
  const base = (props.getProperty('WORKER_URL') || '').replace(/\/(api\/ingest)?\/?$/, '');
  const secret = props.getProperty('INGEST_SECRET');
  if (!base || !secret) throw new Error('Isi Script Properties WORKER_URL dan INGEST_SECRET dulu.');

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
  Logger.log('HTTP ' + code + ' unread=' + items.length + ' baru=' + r.queued + ' duplikat=' + r.dup +
    ' dibuang=' + r.pruned + ' ditandai terbaca=' + (r.markRead || []).length);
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
