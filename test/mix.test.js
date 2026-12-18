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

function pulses(spacing, seconds = 30, hop = 0.01) {
  const n = Math.round(seconds / hop), out = new Array(n).fill(0.05);
  for (let t = 0; t < seconds; t += spacing) { const i = Math.round(t / hop); if (i < n) out[i] = 1; }
  return out;
}

test('estimateBpm finds 120 BPM in a steady beat', () => {
  const b = M.estimateBpm(pulses(0.5), 0.01);
  assert.ok(Math.abs(b - 120) <= 1.5, 'got ' + b);
});

test('estimateBpm finds 129 BPM', () => {
  const b = M.estimateBpm(pulses(60 / 129), 0.01);
  assert.ok(Math.abs(b - 129) <= 1.5, 'got ' + b);
});

test('estimateBpm returns null for silence and for noise', () => {
  assert.equal(M.estimateBpm(new Array(3000).fill(0), 0.01), null);
  let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  assert.equal(M.estimateBpm(Array.from({ length: 3000 }, rnd), 0.01), null);
});

test('blendStart never blends a live stream', () => {
  assert.equal(M.blendStart(10800, 8, true), null);
  assert.equal(M.blendStart(200, 8, false), 192);
});

test('blendLevels keeps the current song at full volume until the fade starts', () => {
  for (const phase of ['loading', 'ready', 'starting']) assert.deepEqual(M.blendLevels(phase, 'crossfade', 0.9), { out: 1, in: 0 });
  assert.deepEqual(M.blendLevels('fading', 'crossfade', 0), { out: 1, in: 0 });
  assert.equal(M.blendLevels('fading', 'crossfade', 1).in, 1);
});

test('endedAction: the old song ending mid-blend hands over instead of restarting the new one', () => {
  assert.equal(M.endedAction('fading'), 'forward');
  assert.equal(M.endedAction('starting'), 'forward');
  assert.equal(M.endedAction('loading'), 'cancel');
  assert.equal(M.endedAction('ready'), 'cancel');
});
