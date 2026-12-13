const APP = 'knizhnaya-letopis';
const media = {
  cover: { file: 'coverFile', drive: 'coverId', data: 'coverData', mime: /^image\/(?:png|jpeg|webp|gif|bmp|avif|heic|heif|tiff)$/i },
  audio: { file: 'audioFile', drive: 'audioId', data: 'audioData', mime: /^(?:audio\/(?:webm|ogg|mp4|mpeg|wav|x-wav|aac|x-m4a|opus|flac|3gpp|amr|mp3|m4a|wave)|application\/ogg)$/i },
};
const map = () => ({cover: {expected: 0, embedded: 0, missing: 0}, audio: {expected: 0, embedded: 0, missing: 0}});

export async function makeBackup(books, sessions, {getFileBlob, publicBook, blobToDataUrl}) {
  const transfers = map();
  const records = [];
  for (const book of books) {
    const item = {...publicBook(book)};
    if (!book.deleted) {
      for (const [kind, fields] of Object.entries(media)) {
        const stats = transfers[kind];
        if (!book[fields.file] && !book.drive?.[fields.drive] && !(kind === 'cover' && book.coverUrl) && !(kind === 'audio' && book.audioSec)) continue;
        stats.expected++;
        try {
          const blob = book[fields.file] ? await getFileBlob(book[fields.file]) : null;
          if (!blob?.size) { stats.missing++; continue; }
          item[fields.data] = await blobToDataUrl(blob);
          stats.embedded++;
        } catch { stats.missing++; }
      }
    }
    records.push(item);
  }
  return {app: APP, version: 1, exportedAt: new Date().toISOString(), media: transfers, books: records, sessions: sessions.map(({dirty, ...row}) => row)};
}

export function readBackup(source) {
  const data = JSON.parse(source);
  if (!data || data.app !== APP || data.version !== 1 || !Array.isArray(data.books) || !Array.isArray(data.sessions || []))
    throw new Error('Это не поддерживаемая копия летописи.');
  for (const b of [...data.books, ...(data.sessions || [])]) {
    if (!b || typeof b.id !== 'string' || !b.id || b.id.length > 200) throw new Error('В копии есть повреждённая запись.');
  }
  return data;
}

export async function decodeBackupMedia(data, kind) {
  if (typeof data !== 'string') return null;
  const prefix = /^data:([^;,]+)(;[^;,]+)*;base64,/i.exec(data);
  if (!prefix || !media[kind]?.mime.test(prefix[1])) return null;
  const blob = await (await fetch(data)).blob();
  return blob.size > 0 ? blob : null;
}
