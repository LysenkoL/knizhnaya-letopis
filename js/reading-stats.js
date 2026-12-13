// Подсчитываем прочтения (строки летописи), а не уникальные издания.
export function readingStats(entries) {
  const who = { mama: 0, alexandra: 0, together: 0, unassigned: 0 };
  const months = Array(12).fill(0);
  let total = 0, pages = 0, pageEntries = 0;
  for (const book of entries) {
    if (!book || book.deleted) continue;
    total++;
    const reader = book.who;
    who[reader === 'mama' || reader === 'alexandra' || reader === 'together' ? reader : 'unassigned']++;
    const n = Number(book.pages);
    if (Number.isSafeInteger(n) && n > 0) { pages += n; pageEntries++; }
    const match = /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.exec(book.date || '');
    if (match) months[Number(match[1]) - 1]++;
  }
  return { total, who, pages, pageEntries, months };
}

export function readingVoiceStatus(book, localFiles) {
  if (book.audioFile && (!localFiles || localFiles.has(book.audioFile))) return 'local';
  if (book.drive?.audioId) return 'remote';
  return book.audioFile || book.audioSec ? 'missing' : 'none';
}
