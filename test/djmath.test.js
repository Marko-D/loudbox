const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../app/djmath.js');
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const frac = (x) => x - Math.floor(x);

test('xfadeGains is equal-power from A to B', () => {
  assert.deepEqual(D.xfadeGains(-1), { a: 1, b: 0 });
  const mid = D.xfadeGains(0); near(mid.a, 0.7071); near(mid.b, 0.7071);
  const r = D.xfadeGains(1); near(r.a, 0); assert.equal(r.b, 1);
});

test('eqDb and pitchRate', () => {
  assert.equal(D.eqDb(1), 12); assert.equal(D.eqDb(-1), -26); assert.equal(D.eqDb(0), 0);
  near(D.pitchRate(0.5), 1.04);
});

test('beatPhase finds where the beat starts', () => {
  const hop = 0.01, n = 3000, on = new Array(n).fill(0);
  for (let t = 0.13; t < 30; t += 0.5) on[Math.round(t / hop)] = 1;
  near(D.beatPhase(on, hop, 120), 0.13, 0.02);
});

test('syncPlan matches tempo and lines up the beat', () => {
  const m = { bpm: 124, rate: 1, time: 10, phase: 0.1 }, s = { bpm: 120, time: 5, phase: 0.2 };
  const p = D.syncPlan(m, s);
  near(p.rate, 124 / 120, 1e-4);
  near(frac((p.seekTo - s.phase) * s.bpm / 60), frac((m.time - m.phase) * m.bpm / 60), 1e-6);
  assert.ok(Math.abs(p.seekTo - s.time) <= 60 / 120 / 2 + 1e-9);
});

test('syncPlan uses double or half tempo when closer, and refuses big gaps', () => {
  near(D.syncPlan({ bpm: 124, rate: 1, time: 0, phase: 0 }, { bpm: 62, time: 0, phase: 0 }).rate, 1, 1e-9);
  assert.equal(D.syncPlan({ bpm: 124, rate: 1, time: 0, phase: 0 }, { bpm: 100, time: 0, phase: 0 }).error, 'too far');
  assert.equal(D.syncPlan({ bpm: null, rate: 1, time: 0, phase: 0 }, { bpm: 100, time: 0, phase: 0 }).error, 'unknown');
});

test('peaks keeps the loudest sample per block', () => {
  assert.deepEqual(Array.from(D.peaks([0, 0.5, -0.9, 0.1], 2)).map((x) => Math.round(x * 10) / 10), [0.5, 0.9]);
});

test('refineBpm sharpens a rough tempo to within 0.05 BPM', () => {
  const hop = 512 / 44100, secs = 60, n = Math.round(secs / hop), on = new Float32Array(n);
  for (let t = 0.25; t < secs; t += 60 / 124) on[Math.round(t / hop)] = 1;
  const b = D.refineBpm(on, hop, 124.5);
  assert.ok(Math.abs(b - 124) <= 0.05, 'got ' + b);
});

test('autoX glides the crossfader from the playing side to the other', () => {
  assert.equal(D.autoX('A', 0), -1);
  assert.equal(D.autoX('A', 1), 1);
  assert.equal(D.autoX('A', 0.5), 0);
  assert.equal(D.autoX('B', 0), 1);
  assert.equal(D.autoX('B', 0.25), 0.5);
  assert.equal(D.autoX('B', 2), -1); // clamped
});

test('syncPlan lines up the beat for a deck still at 0:00 (never clamps off the grid)', () => {
  const m = { bpm: 120, rate: 1, time: 10.25, phase: 0 }, s = { bpm: 120, time: 0, phase: 0.1 };
  const p = D.syncPlan(m, s);
  assert.ok(p.seekTo >= 0);
  near(frac((p.seekTo - s.phase) * s.bpm / 60), frac((m.time - m.phase) * m.bpm / 60), 1e-6);
});

test('playXfade: playing a deck the crossfader has muted swings it over when the other deck is quiet', () => {
  assert.equal(D.playXfade(1, 'A', false), -1);   // all the way on B, B silent → move to A
  assert.equal(D.playXfade(-1, 'B', false), 1);
  assert.equal(D.playXfade(0.99, 'A', false), -1); // as good as muted counts too
});
test('playXfade: leaves the crossfader alone when the deck can be heard, or while the other deck plays', () => {
  assert.equal(D.playXfade(0, 'A', false), null);   // centred: both decks heard
  assert.equal(D.playXfade(-1, 'A', false), null);  // already on A
  assert.equal(D.playXfade(1, 'A', true), 'muted'); // B is playing: a mix in progress, only say why it's silent
});

test('remoteLead: the phone shows the deck you hear', () => {
  const deck = (loaded, playing) => ({ loaded, playing });
  // auto mix decides while it runs
  assert.equal(D.remoteLead({ live: 'B', x: -1, A: deck(true, true), B: deck(true, true) }), 'B');
  // a playing deck the crossfader lets through beats one it mutes
  assert.equal(D.remoteLead({ live: null, x: 1, A: deck(true, true), B: deck(true, true) }), 'B');
  assert.equal(D.remoteLead({ live: null, x: 1, A: deck(true, true), B: deck(true, false) }), 'A');
  // nothing playing: the loaded deck the crossfader is on, else any loaded deck
  assert.equal(D.remoteLead({ live: null, x: 1, A: deck(true, false), B: deck(true, false) }), 'B');
  assert.equal(D.remoteLead({ live: null, x: 1, A: deck(true, false), B: deck(false, false) }), 'A');
  // empty decks
  assert.equal(D.remoteLead({ live: null, x: 0, A: deck(false, false), B: deck(false, false) }), null);
});
