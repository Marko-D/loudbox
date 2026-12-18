const test = require('node:test');
const assert = require('node:assert/strict');
const { tempoLookup } = require('../deezer.js');

const fakeFetch = (routes) => async (url) => {
  const hit = Object.keys(routes).find((k) => url.includes(k));
  if (!hit) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => routes[hit] };
};

test('tempoLookup finds the matching track and returns its tempo', async () => {
  const f = fakeFetch({
    '/search?': { data: [{ id: 7, title: 'Levels (Original Version)' }] },
    '/track/7': { id: 7, bpm: 126 },
  });
  assert.equal(await tempoLookup('Avicii - Levels', 'Avicii', f), 126);
});

test('tempoLookup returns null when Deezer has no tempo or no match', async () => {
  assert.equal(await tempoLookup('X', 'Y', fakeFetch({ '/search?': { data: [{ id: 1, title: 'X' }] }, '/track/1': { bpm: 0 } })), null);
  assert.equal(await tempoLookup('X (Foo Remix)', 'Y', fakeFetch({ '/search?': { data: [{ id: 1, title: 'X' }] } })), null);
});

test('tempoLookup throws when Deezer is unreachable, so the miss is not cached', async () => {
  await assert.rejects(tempoLookup('X', 'Y', async () => { throw new Error('offline'); }));
});
