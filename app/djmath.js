/* Loudbox DJ screen math: crossfader, EQ, pitch, beat grid, sync and waveform data.
   Pure functions, shared by the page (window.LoudboxDJMath) and the tests (module.exports). */
(function (root) {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  // crossfader position x: -1 = only deck A, 1 = only deck B (equal power, no dip in the middle)
  function xfadeGains(x) {
    const p = (clamp(Number(x) || 0, -1, 1) + 1) / 2;
    return { a: p >= 1 ? 0 : Math.cos((p * Math.PI) / 2), b: p <= 0 ? 0 : Math.sin((p * Math.PI) / 2) };
  }

  // Play pressed on a deck: if the crossfader has it (nearly) muted and the other deck is quiet, the crossfader
  // swings fully to it (returns the new position). While the other deck plays it stays put (returns 'muted'
  // so the screen can say why); null when the deck can already be heard.
  // which deck the phone remote shows and controls: the one you hear
  function remoteLead({ live, x, A, B }) {
    if (live) return live;
    const g = xfadeGains(x), pick = (ok) => {
      const a = ok(A), b = ok(B);
      return a && b ? (g.b > g.a ? 'B' : 'A') : a ? 'A' : b ? 'B' : null;
    };
    return pick((d) => d.loaded && d.playing && 1) || pick((d) => d.loaded);
  }
  function playXfade(x, side, otherPlaying) {
    const g = xfadeGains(x), share = side === 'A' ? g.a : g.b;
    if (share > 0.05) return null;
    return otherPlaying ? 'muted' : side === 'A' ? -1 : 1;
  }

  // EQ knob -1..1 → decibels: up to +12 dB boost, down to -26 dB (almost a kill)
  const eqDb = (v) => { v = clamp(Number(v) || 0, -1, 1); return v >= 0 ? v * 12 : v * 26; };

  // pitch fader -1..1 → playback rate, ±8 %
  const PITCH_RANGE = 0.08;
  const pitchRate = (p) => 1 + PITCH_RANGE * clamp(Number(p) || 0, -1, 1);

  // How well a beat grid (tempo + start) fits the onsets: the best start and its score.
  function gridFit(onsets, hop, bpm) {
    const period = 60 / bpm, steps = Math.max(1, Math.round(period / hop)), end = onsets.length * hop;
    let best = 0, bestSum = -1;
    for (let k = 0; k < steps; k++) {
      let sum = 0;
      for (let t = k * hop; t < end; t += period) {
        const i = Math.round(t / hop);
        sum += (onsets[i] || 0) + 0.5 * ((onsets[i - 1] || 0) + (onsets[i + 1] || 0));
      }
      if (sum > bestSum) { bestSum = sum; best = k; }
    }
    return { phase: best * hop, score: bestSum };
  }
  // Where the beat grid starts (seconds, within one beat)
  const beatPhase = (onsets, hop, bpm) => gridFit(onsets, hop, bpm).phase;

  // A rough tempo made exact: the tempo within ±1.5 BPM whose beat grid lines up best over the whole stretch
  function refineBpm(onsets, hop, bpm) {
    let best = bpm, bestScore = -1;
    for (let c = bpm - 1.5; c <= bpm + 1.5 + 1e-9; c += 0.01) {
      const { score } = gridFit(onsets, hop, c);
      if (score > bestScore) { bestScore = score; best = c; }
    }
    return Math.round(best * 100) / 100;
  }

  // How to sync a deck to the master: the playback rate that gives the same effective tempo
  // (allowing half/double tempo) and the position that puts its beats on the master's beats.
  function syncPlan(master, slave) {
    if (!(master.bpm > 0) || !(slave.bpm > 0)) return { error: 'unknown' };
    const target = master.bpm * (master.rate || 1);
    const f = [0.5, 1, 2].reduce((b, x) => (Math.abs(slave.bpm * x - target) < Math.abs(slave.bpm * b - target) ? x : b), 1);
    const rate = target / (slave.bpm * f);
    if (rate < 1 - PITCH_RANGE - 1e-9 || rate > 1 + PITCH_RANGE + 1e-9) return { error: 'too far' };
    const mFrac = (((master.time - master.phase) * master.bpm) / 60) % 1;
    const period = 60 / (slave.bpm * f);
    const beatsIn = Math.floor((slave.time - slave.phase) / period);
    let seekTo = slave.phase + (beatsIn + (mFrac + 1) % 1) * period;
    if (seekTo - slave.time > period / 2) seekTo -= period;
    if (slave.time - seekTo > period / 2) seekTo += period;
    while (seekTo < 0) seekTo += period; // a whole beat later, never off the grid
    return { rate, seekTo };
  }

  // waveform: loudest sample in each block of `perPeak` samples
  function peaks(samples, perPeak) {
    const n = Math.ceil(samples.length / perPeak), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let j = i * perPeak, e = Math.min(samples.length, j + perPeak); j < e; j++) { const v = Math.abs(samples[j]); if (v > m) m = v; }
      out[i] = m;
    }
    return out;
  }

  // loudness (RMS) per block, for tempo detection
  function envelope(samples, hop) {
    const n = Math.floor(samples.length / hop), out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = i * hop, e = j + hop; j < e; j++) s += samples[j] * samples[j];
      out[i] = Math.sqrt(s / hop);
    }
    return out;
  }

  // onsets: rises in loudness (for the beat grid)
  function onsets(env) {
    const out = new Float32Array(env.length);
    for (let i = 1; i < env.length; i++) out[i] = Math.max(0, env[i] - env[i - 1]);
    return out;
  }

  // auto mix: crossfader position p (0..1) of the way from the playing side to the other
  function autoX(from, p) {
    p = Math.max(0, Math.min(1, Number(p) || 0));
    return from === 'A' ? -1 + 2 * p : 1 - 2 * p;
  }

  const api = { remoteLead, playXfade, autoX, refineBpm, xfadeGains, eqDb, pitchRate, PITCH_RANGE, beatPhase, syncPlan, peaks, envelope, onsets };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoudboxDJMath = api;
})(this);
