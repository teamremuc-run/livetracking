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
      const found = extractLiveTrackUrl(msg.getPlainBody() + '\n' + msg.getBody());
      if (!found) {
        Logger.log('Tanpa link Garmin/COROS, ditandai terbaca: ' + subject);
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

function extractLiveTrackUrl(text) {
  // Garmin: https://livetrack.garmin.com/session/<id>/token/<token>
  const g = text.match(/https?:\/\/livetrack\.garmin\.com\/session\/[\w.-]+\/token\/[\w.-]+/i);
  if (g) return { platform: 'garmin', url: cleanUrl(g[0]) };
  // COROS: s.coros.com (utama), juga live./t.coros.com
  const c = text.match(/https?:\/\/(?:s|live|t)\.coros\.com\/[^\s"'<>\\]+/i);
  if (c) return { platform: 'coros', url: cleanUrl(c[0]) };
  return null;
}
