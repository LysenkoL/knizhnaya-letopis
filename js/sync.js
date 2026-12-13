// Синхронизация с Google Drive через ваш личный Google Apps Script.
// Скрипт (apps-script/Code.gs) пишет книги в Google Таблицу,
// а обложки и голосовые записи — в папку «Книжная летопись» на Google Drive.

import * as db from './db.js';

const CFG_KEY = 'letopis.cfg';

export function getCfg() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY) || '{}'); } catch (e) { return {}; }
}

export function setCfg(cfg) {
  try { localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) { /* ignore */ }
}

export function isConfigured() {
  const c = getCfg();
  return !!(c.url && c.token);
}

// ---------- статус для значка в шапке ----------
export const status = { state: 'off', pending: 0, lastOk: null, error: '' };
function emit() { window.dispatchEvent(new CustomEvent('sync-status', { detail: status })); }
function setState(state, extra = {}) { Object.assign(status, { state }, extra); emit(); }

export async function countPending() {
  const [books, sessions] = await Promise.all([db.getAll('books'), db.getAll('sessions')]);
  return books.filter(b => b.dirty).length + sessions.filter(s => s.dirty).length;
}

export async function refreshStatus() {
  status.pending = await countPending();
  if (!isConfigured()) setState('off');
  else if (status.state === 'syncing') emit();
  else setState(status.pending ? 'pending' : (status.error ? 'error' : 'ok'));
}

// ---------- запрос к скрипту ----------
export async function call(payload, cfgOverride) {
  const cfg = cfgOverride || getCfg();
  if (!cfg.url || !cfg.token) throw new Error('Хранилище не настроено');
  let r;
  try {
    // text/plain — «простой» запрос, браузер не делает предварительную проверку CORS
    r = await fetch(cfg.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...payload, token: cfg.token }),
      redirect: 'follow',
    });
  } catch (e) {
    throw new Error('Нет связи с Google. Проверьте интернет и адрес скрипта.');
  }
  const text = await r.text();
  let j;
  try { j = JSON.parse(text); } catch (e) {
    throw new Error('Скрипт ответил не данными. Проверьте, что при публикации выбран доступ «Все» (Anyone).');
  }
  if (!j.ok) throw new Error(j.error || 'Ошибка скрипта');
  return j;
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(fr.result);
    fr.onerror = () => reject(fr.error);
    fr.readAsDataURL(blob);
  });
}

function base64ToBlob(b64, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

export function publicBook(b) {
  const { coverFile, audioFile, dirty, coverChanged, audioChanged, ...rest } = b;
  return rest;
}

async function downloadDriveFile(id) {
  const j = await call({ action: 'file', id });
  const blob = base64ToBlob(j.base64, j.mime || 'application/octet-stream');
  if (!blob.size) throw new Error('Google вернул пустой файл');
  return blob;
}

async function syncBook(book) {
  const payload = { action: 'upsertBook', book: publicBook(book) };
  const drive = book.drive || {};
  if (book.coverChanged || !drive.coverId) {
    if (book.coverFile) {
      const blob = await db.getFileBlob(book.coverFile);
      if (!blob && (book.coverChanged || !drive.coverId) && !book.coverUrl) throw new Error('Фото обложки недоступно на устройстве');
      if (blob) payload.coverDataUrl = await blobToDataUrl(blob);
    }
    if (!payload.coverDataUrl && book.coverUrl) payload.coverUrl = book.coverUrl;
  }
  if (book.audioChanged || (!drive.audioId && book.audioFile)) {
    if (book.audioFile) {
      const blob = await db.getFileBlob(book.audioFile);
      if (!blob) throw new Error('Голосовая запись недоступна на устройстве');
      payload.audioDataUrl = await blobToDataUrl(blob);
      payload.audioMime = blob.type || book.audioMime || 'audio/webm';
    } else {
      payload.removeAudio = true;
    }
  }
  const res = await call(payload);

  if (payload.audioDataUrl && !res.audioId) throw new Error('Google не подтвердил сохранение голосовой записи');
  if (payload.coverDataUrl && !res.coverId) throw new Error('Google не подтвердил сохранение обложки');
  const cloud = { coverId: res.coverId || '', audioId: res.audioId || '' };
  const stillCurrent = fresh => fresh && fresh.updatedAt === book.updatedAt &&
    fresh.audioFile === book.audioFile && fresh.coverFile === book.coverFile &&
    fresh.coverChanged === book.coverChanged && fresh.audioChanged === book.audioChanged &&
    fresh.deleted === book.deleted;
  const synced = await db.patchBook(book.id, stillCurrent, {
    drive: cloud, dirty: false, coverChanged: false, audioChanged: false,
  });
  // Старая выгрузка не может пометить более новую правку как сохранённую.
  // Обложку из Drive привязываем отдельным атомарным изменением поля.
  if (!synced?.deleted && synced && !synced.coverFile && cloud.coverId) {
    try {
      const blob = await downloadDriveFile(cloud.coverId);
      const id = db.uid();
      await db.patchBook(book.id,
        fresh => fresh && !fresh.deleted && !fresh.coverFile && !fresh.coverChanged &&
          fresh.coverUrl === synced.coverUrl && fresh.drive?.coverId === cloud.coverId,
        { coverFile: id }, [{ id, blob, type: blob.type }]);
    } catch { /* можно повторить через «Восстановить» */ }
  }
}

async function syncSession(s) {
  const { dirty, ...pub } = s;
  await call({ action: 'upsertSession', session: pub });
  const fresh = await db.get('sessions', s.id);
  if (fresh) {
    fresh.dirty = false;
    await db.put('sessions', fresh);
  }
}

let running = null;
let requestedWhileRunning = false;
export function syncNow() {
  if (!isConfigured()) { refreshStatus(); return Promise.resolve({ skipped: true }); }
  if (running) { requestedWhileRunning = true; return running; }
  running = (async () => {
    setState('syncing', { error: '' });
    let errors = 0;
    let lastError = '';
    try {
      const books = (await db.getAll('books')).filter(b => b.dirty);
      for (const b of books) {
        try { await syncBook(b); } catch (e) { errors++; lastError = e.message; }
      }
      const sessions = (await db.getAll('sessions')).filter(s => s.dirty);
      for (const s of sessions) {
        try { await syncSession(s); } catch (e) { errors++; lastError = e.message; }
      }
      status.pending = await countPending();
      if (errors) setState('error', { error: lastError });
      else setState(status.pending ? 'pending' : 'ok', { lastOk: new Date().toISOString(), error: '' });
      return { errors, lastError };
    } finally {
      const rerun = requestedWhileRunning && errors === 0;
      requestedWhileRunning = false;
      running = null;
      if (rerun && status.pending) void syncNow().catch(() => {});
    }
  })();
  return running;
}

async function restoreMedia(b, kind, driveId, { allowMetadataEdits = false } = {}) {
  const blob = await downloadDriveFile(driveId);
  const id = db.uid();
  const fileKey = kind + 'File';
  const updated = await db.patchBook(b.id,
    fresh => fresh && !fresh.deleted && (!fresh.dirty || allowMetadataEdits) &&
      !fresh[kind + 'Changed'] && fresh.drive?.[kind + 'Id'] === driveId &&
      fresh[fileKey] === b[fileKey],
    { [fileKey]: id }, [{ id, blob, type: blob.type }]);
  if (!updated) throw new Error('Книга изменилась во время загрузки. Откройте её снова.');
  return id;
}

/** Download only the selected book's voice, without merging metadata. */
export async function restoreBookAudio(bookId) {
  const b = await db.get('books', bookId);
  if (!b || b.deleted) throw new Error('Книга недоступна на устройстве');
  if (b.audioFile && await db.getFileBlob(b.audioFile)) return b.audioFile;
  if (b.audioChanged) throw new Error('Сначала сохраните изменения голосовой записи');
  if (!b.drive?.audioId) throw new Error('В Google нет ссылки на эту запись');
  return restoreMedia(b, 'audio', b.drive.audioId, { allowMetadataEdits: true });
}

// Восстановление на новом телефоне: забираем всё из Google Drive.
export async function restoreFromDrive(onProgress = () => {}) {
  onProgress('Загружаю список книг…');
  const j = await call({ action: 'list' });
  let added = 0;
  for (const rb of j.books || []) {
    let inserting = false;
    const merged = await db.patchBook(rb.id,
      local => !local || (!local.dirty && (local.updatedAt || '') < (rb.updatedAt || '')),
      local => {
        inserting = !local;
        const sameCover = local?.drive && rb.drive && local.drive.coverId === rb.drive.coverId;
        const sameAudio = local?.drive && rb.drive && local.drive.audioId === rb.drive.audioId;
        return {
          ...rb, dirty: false, coverChanged: false, audioChanged: false,
          deleted: rb.deleted || null,
          coverFile: sameCover ? (local.coverFile || '') : '',
          audioFile: sameAudio ? (local.audioFile || '') : '',
        };
      });
    if (merged && inserting) added++;
  }
  for (const rs of j.sessions || []) {
    const local = await db.get('sessions', rs.id);
    if (!local) await db.put('sessions', { ...rs, dirty: false });
  }
  // Фото и голос независимы: сбой одного файла не откатывает второй.
  const media = {
    cover: { expected: 0, restored: 0, failed: 0 },
    audio: { expected: 0, restored: 0, failed: 0 },
  };
  const failures = [];
  const todo = [];
  for (const b of await db.getAll('books')) {
    if (b.deleted) continue;
    for (const kind of ['cover', 'audio']) {
      if (b[kind + 'Changed']) continue;
      const driveId = b.drive?.[kind + 'Id'];
      const fileKey = kind + 'File';
      if (driveId && (!b[fileKey] || !await db.getFileBlob(b[fileKey]))) {
        media[kind].expected++;
        todo.push({ b, kind, driveId });
      }
    }
  }
  for (const [i, job] of todo.entries()) {
    const { b, kind, driveId } = job;
    onProgress(`Скачиваю фото и голосовые записи: ${i + 1} из ${todo.length}`);
    try {
      await restoreMedia(b, kind, driveId, { allowMetadataEdits: true });
      media[kind].restored++;
    } catch (e) {
      media[kind].failed++;
      failures.push({ bookId: b.id, title: b.title, kind, message: e.message });
    }
  }
  await refreshStatus();
  return { added, total: (j.books || []).length, media, failures };
}

export async function serverLookup(isbn) {
  if (!isConfigured()) return null;
  try {
    const j = await call({ action: 'lookup', isbn });
    return j.book || null;
  } catch (e) { return null; }
}
