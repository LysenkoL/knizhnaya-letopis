import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const js = await readFile(new URL('../js/sync.js', import.meta.url), 'utf8');
const book = { id: 'sample', title: 'Family fixture', updatedAt: '2026-01-01', coverUrl: 'fixture.jpg', drive: { coverId: 'cover-cloud', audioId: 'audio-cloud' } };
const json = x => ({ text: async () => JSON.stringify({ ok: true, ...x }) });
const fakeMedia = () => json({ base64: 'Zml4dHVyZQ==', mime: 'audio/webm' });

async function scenario(setup, recv) {
  const rows = new Map(), blobs = new Map();
  let next = 0;
  if (setup) rows.set(book.id, { ...book, ...setup });
  const mock = {
    books: rows, blobs,
    get: async (table, id) => table === 'books' ? structuredClone(rows.get(id)) : undefined,
    getAll: async table => table === 'books' ? [...rows.values()].map(x => structuredClone(x)) : [],
    getFileBlob: async id => blobs.get(id),
    patchBook: async (id, when, change, files = []) => {
      const current = structuredClone(rows.get(id));
      if (!when(current)) return null;
      const updated = { ...current, ...(typeof change === 'function' ? change(current) : change), id };
      files.forEach(f => blobs.set(f.id, f.blob));
      rows.set(id, updated);
      return structuredClone(updated);
    },
    uid: () => 'file-' + ++next,
  };
  const makeSync = new Function('db', 'fetch', 'localStorage', 'window', 'CustomEvent',
    js.replace(/import \* as db from '\.\/db\.js';/, '').replace(/export /g, '') +
    '\nreturn {restoreFromDrive, restoreBookAudio, syncNow};');
  const service = makeSync(mock, async (_, req) => recv(JSON.parse(req.body), mock),
    { getItem: () => JSON.stringify({ url: 'https://test.invalid/', token: 'mock-token' }) },
    { dispatchEvent() {} }, class {});
  return { ...service, ...mock, rows };
}

for (const failedId of ['cover-cloud','audio-cloud']) {
  test('restore media independently and retry only the failed file: '+failedId, async () => {
    const attempts = [];
    let initiallyFail = true;
    const s = await scenario(null, async p => {
      if (p.action === 'list') return json({ books: [book] });
      attempts.push(p.id);
      if (initiallyFail && p.id === failedId) throw Error('fixture failure');
      return fakeMedia();
    });
    const first = await s.restoreFromDrive();
    const kind = failedId === 'cover-cloud' ? 'cover' : 'audio';
    const sibling = kind === 'cover' ? 'audio' : 'cover';
    assert.deepEqual(first.media[kind], { expected: 1, restored: 0, failed: 1 });
    assert.deepEqual(first.media[sibling], { expected: 1, restored: 1, failed: 0 });
    assert.equal(first.failures[0].kind, kind);
    assert.ok(s.rows.get(book.id)[sibling + 'File']);
    initiallyFail = false;
    attempts.length = 0;
    const retried = await s.restoreFromDrive();
    assert.deepEqual(attempts,[failedId]);
    assert.deepEqual(retried.media[kind], { expected: 1, restored: 1, failed: 0 });
    assert.ok(s.rows.get(book.id).audioFile);
    assert.ok(s.rows.get(book.id).coverFile);
    assert.equal(s.blobs.size,2);
  });
}

test('sync does not overwrite a newer recording saved as a cover fetch finishes', async () => {
  const s = await scenario({ dirty: true }, async (p,m) => {
    if (p.action === 'upsertBook') return json({ coverId: 'cover-cloud', audioId: 'audio-cloud' });
    m.books.set(book.id, { ...m.books.get(book.id), title: 'New content', updatedAt: '2026-02-01',
      audioFile:'voice-new', audioChanged: true, dirty: true, coverChanged: true });
    return fakeMedia();
  });
  const res = await s.syncNow();
  assert.equal(res.errors,0);
  assert.equal(s.rows.get(book.id).title,'New content');
  assert.equal(s.rows.get(book.id).audioFile,'voice-new');
  assert.equal(s.rows.get(book.id).dirty,true);
  assert.equal(s.blobs.size,0);
});

test('restore only the requested voice without changing the book or refetching later', async () => {
  const requests = [];
  const s = await scenario({ dirty: true, title: 'Unsynced title' }, async p => { requests.push(p.id); return fakeMedia(); });
  const id = await s.restoreBookAudio(book.id);
  assert.equal(await s.restoreBookAudio(book.id),id);
  assert.equal(s.rows.get(book.id).title,'Unsynced title');
  assert.equal(s.rows.get(book.id).dirty,true);
  assert.deepEqual(requests,['audio-cloud']);
  assert.ok(s.blobs.get(id).size);
});

test('missing staged audio is not submitted or marked synced', async () => {
  const s = await scenario({ dirty: true, audioChanged: true, audioFile: 'missing' }, async () => assert.fail('must not send'));
  const r = await s.syncNow();
  assert.equal(r.errors,1);
  assert.match(r.lastError,/Голосовая запись недоступна/);
  assert.equal(s.rows.get(book.id).dirty,true);
});
