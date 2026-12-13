import test from 'node:test';
import assert from 'node:assert/strict';
import { readingStats, readingVoiceStatus } from '../js/reading-stats.js';

test('joint readings appear once, rereads count as entries, and missing pages are not zero pages', () => {
  const data = [
    { isbn: '9780140328721', who: 'mama', pages: 24, date: '2026-01-02' },
    { isbn: '9780140328721', who: 'together', pages: '24', date: '2026-01-10' },
    { who: 'alexandra', pages: null, date: '2026-12-13' },
    { who: 'unknown', pages: -1, date: '2026-13-01' },
    { who: 'mama', pages: 100, date: '2026-06-11', deleted: true },
  ];
  const stats = readingStats(data);
  assert.equal(stats.total, 4);
  assert.deepEqual(stats.who, { mama: 1, alexandra: 1, together: 1, unassigned: 1 });
  assert.equal(Object.values(stats.who).reduce((a, b) => a + b, 0), stats.total);
  assert.equal(stats.pages, 48);
  assert.equal(stats.pageEntries, 2);
  assert.equal(stats.months[0], 2);
  assert.equal(stats.months[11], 1);
  assert.equal(stats.months.reduce((a, b) => a + b, 0), 3);
});

test('missing audio and archived audio are distinguishable from local audio', () => {
  assert.equal(readingVoiceStatus({}), 'none');
  assert.equal(readingVoiceStatus({ drive: { audioId: 'old' } }), 'remote');
  assert.equal(readingVoiceStatus({ audioFile: 'here', drive: { audioId: 'old' } }), 'local');
});
