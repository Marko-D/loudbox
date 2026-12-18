const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../app/mix.js');

test('fadeGains crossfade is equal-power', () => {
  assert.deepEqual(M.fadeGains('crossfade', 0), { out: 1, in: 0 });
  const end = M.fadeGains('crossfade', 1);
  assert.ok(end.out < 1e-9); assert.equal(end.in, 1);
  const mid = M.fadeGains('crossfade', 0.5);
  assert.ok(Math.abs(mid.out - 0.7071) < 1e-3 && Math.abs(mid.in - 0.7071) < 1e-3);
});

test('fadeGains dip fades out, pauses, then fades in', () => {
  assert.equal(M.fadeGains('dip', 0.3).in, 0);
  assert.equal(M.fadeGains('dip', 0.55).out, 0);
});

test('blendStart skips short, live and off cases', () => {
  assert.equal(M.blendStart(200, 8), 192);
  assert.equal(M.blendStart(20, 3), null);
  assert.equal(M.blendStart(0, 8), null);
  assert.equal(M.blendStart(200, 0), null);
});

test('normalizeBpm folds into 70-180', () => {
  assert.equal(M.normalizeBpm(60), 120);
  assert.equal(M.normalizeBpm(240), 120);
  assert.equal(M.normalizeBpm(0), null);
  assert.equal(M.normalizeBpm('x'), null);
  assert.equal(M.normalizeBpm(128), 128);
});

test('tempoDistance treats half and double tempo as close', () => {
  assert.equal(M.tempoDistance(64, 128), 0);
  assert.equal(M.tempoDistance(120, 126), 6);
});

test('orderByShape build keeps unknown songs in place', () => {
  assert.deepEqual(M.orderByShape(null, [{ id: 'a', bpm: 130 }, { id: 'b', bpm: null }, { id: 'c', bpm: 90 }, { id: 'd', bpm: 110 }], 'build'), ['c', 'b', 'd', 'a']);
});

test('orderByShape same sorts by closeness to the seed', () => {
  assert.deepEqual(M.orderByShape(124, [{ id: 'a', bpm: 90 }, { id: 'b', bpm: 126 }, { id: 'c', bpm: 62 }], 'same'), ['c', 'b', 'a']);
});

test('orderByShape peak rises then falls; wind reverses build', () => {
  const s = [80, 90, 100, 110, 120].map((b, i) => ({ id: 's' + i, bpm: b }));
  assert.deepEqual(M.orderByShape(null, s, 'peak'), ['s0', 's2', 's4', 's3', 's1']);
  assert.deepEqual(M.orderByShape(null, s, 'wind'), M.orderByShape(null, s, 'build').reverse());
});

test('deezerQuery cleans YouTube titles', () => {
  assert.equal(M.deezerQuery('Akon - Right Now (Na Na Na) [Official Video]', 'AkonVEVO'), 'Akon - Right Now (Na Na Na)');
  assert.equal(M.deezerQuery('Levels', 'Avicii - Topic'), 'Levels Avicii');
  assert.equal(M.deezerQuery('Titanium ft. Sia (Lyrics)', 'X'), 'Titanium X');
});

test('pickDeezerMatch matches remix to remix and original to original', () => {
  const list = [{ id: 1, title: 'Mr. Saxobeat (Radio Edit)' }, { id: 2, title: 'Mr. Saxobeat (Maan Studio Remix)' }];
  assert.equal(M.pickDeezerMatch(list, 'Alexandra Stan - Mr. Saxobeat (Maan Studio Remix)'), 2);
  assert.equal(M.pickDeezerMatch(list, 'Alexandra Stan - Mr. Saxobeat (Sadrican 2026 Remix)'), null);
  assert.equal(M.pickDeezerMatch(list, 'Alexandra Stan - Mr. Saxobeat'), 1);
  assert.equal(M.pickDeezerMatch([], 'x'), null);
});
