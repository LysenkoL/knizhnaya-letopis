// Локальное хранилище на телефоне (IndexedDB).
// books    — книги
// sessions — сеансы чтения с таймером (бусинки)
// files    — картинки обложек и голосовые записи (Blob)

const DB_NAME = 'letopis';
const DB_VERSION = 1;
let dbPromise = null;

function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('books')) db.createObjectStore('books', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function getAll(store) {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAll());
}

export async function getKeys(store) {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAllKeys());
}

export async function get(store, key) {
  if (key == null || key === '') return undefined;
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function put(store, value) {
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value);
  return done(tx);
}

// Book and newly created media either all commit locally or none do.
export async function putBookWithFiles(book, files = []) {
  const db = await openDb();
  const tx = db.transaction(['books', 'files'], 'readwrite');
  const committed = done(tx);
  try {
    files.forEach(file => tx.objectStore('files').put(file));
    tx.objectStore('books').put(book);
  } catch (e) {
    tx.abort();
    await committed.catch(() => {});
    throw e;
  }
  await committed;
}


/** Atomically apply a patch to the latest record, and commit its media together.
 * Predicate and patch run synchronously inside the transaction. A false predicate
 * does not write any files. A caller can allow insertion by accepting undefined. */
export async function patchBook(id, predicate, patch, files = []) {
  const db = await openDb();
  const tx = db.transaction(files.length ? ['books', 'files'] : ['books'], 'readwrite');
  const books = tx.objectStore('books');
  let next = null;
  let failure;
  const req = books.get(id);
  req.onsuccess = () => {
    try {
      const current = req.result;
      if (!predicate(current)) return;
      const changes = typeof patch === 'function' ? patch(current) : patch;
      if (!changes) return;
      next = { ...current, ...changes, id };
      for (const file of files) tx.objectStore('files').put(file);
      books.put(next);
    } catch (e) {
      failure = e;
      tx.abort();
    }
  };
  try { await done(tx); }
  catch (e) { throw failure || e || new Error('Изменение не сохранено'); }
  return next;
}

export async function del(store, key) {
  if (key == null || key === '') return;
  const db = await openDb();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  return done(tx);
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

// Просим браузер не удалять данные при нехватке места.
export async function askPersist() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (e) { /* ignore */ }
  return false;
}

// ----- файлы -----
export async function saveFile(blob) {
  const id = uid();
  await put('files', { id, blob, type: blob.type || '' });
  return id;
}

export async function getFileBlob(id) {
  const rec = await get('files', id);
  return rec ? rec.blob : null;
}

const urlCache = new Map();
export async function fileUrl(id) {
  if (!id) return null;
  if (urlCache.has(id)) return urlCache.get(id);
  const blob = await getFileBlob(id);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(id, url);
  return url;
}
