/* Loudbox mixing math: fade curves, blend timing, tempo helpers and mix ordering.
   Pure functions, shared by the page (window.LoudboxMix) and the tests (module.exports). */
(function (root) {
  const STYLES = {
    off: { label: 'Off', length: 0 },
    crossfade: { label: 'Crossfade', length: null }, // null = the user's own length
    long: { label: 'Long blend', length: 20 },
    quick: { label: 'Quick mix', length: 3 },
    dip: { label: 'Fade out, fade in', length: 5 },
  };

  function styleLength(style, userLen) {
    const s = STYLES[style];
    if (!s || style === 'off') return 0;
    if (s.length === null) return Math.max(2, Math.min(15, Number(userLen) || 8));
    return s.length;
  }

  function fadeGains(style, p) {
    p = Math.max(0, Math.min(1, Number(p) || 0));
    if (style === 'dip') {
      return { out: Math.max(0, 1 - p / 0.5), in: p < 0.6 ? 0 : (p - 0.6) / 0.4 };
    }
    return { out: p >= 1 ? 0 : Math.cos((p * Math.PI) / 2), in: p >= 1 ? 1 : Math.sin((p * Math.PI) / 2) };
  }

  // when (seconds into the song) to start bringing in the next one; null = don't blend
  // (a live stream reports the time since it began as its duration, so it is never blended)
  function blendStart(duration, len, isLive = false) {
    if (isLive || !(len > 0) || !(duration >= 30) || duration < len * 2) return null;
    return duration - len;
  }

  // Loudness of the outgoing and incoming song for a blend phase: nothing changes until the fade runs.
  function blendLevels(phase, style, p) {
    return phase === 'fading' ? fadeGains(style, p) : { out: 1, in: 0 };
  }

  // The outgoing song ended during a blend: once the new song is playing (or being started), hand over to it;
  // before that, give up on the blend and let the normal end-of-song logic run.
  const endedAction = (phase) => (phase === 'fading' || phase === 'starting' ? 'forward' : 'cancel');

  function normalizeBpm(bpm) {
    let b = Number(bpm);
    if (!Number.isFinite(b) || b <= 0) return null;
    while (b < 70) b *= 2;
    while (b > 180) b /= 2;
    return b;
  }

  const tempoDistance = (a, b) => Math.min(Math.abs(a - b), Math.abs(2 * a - b), Math.abs(a - 2 * b));

  // Known-tempo songs are arranged by the shape; unknown ones keep their place.
  function orderByShape(seedBpm, songs, shape) {
    const slots = [], known = [];
    songs.forEach((s, i) => { if (s.bpm != null) { slots.push(i); known.push(s); } });
    let sorted;
    const asc = known.slice().sort((a, b) => a.bpm - b.bpm);
    if (shape === 'wind') sorted = asc.slice().reverse();
    else if (shape === 'peak') sorted = asc.filter((_, i) => i % 2 === 0).concat(asc.filter((_, i) => i % 2 === 1).reverse());
    else if (shape === 'same' && seedBpm != null) sorted = known.slice().sort((a, b) => tempoDistance(a.bpm, seedBpm) - tempoDistance(b.bpm, seedBpm));
    else sorted = asc;
    const out = songs.map((s) => s.id);
    slots.forEach((slot, k) => { out[slot] = sorted[k].id; });
    return out;
  }

  // Turn a YouTube title into a Deezer search: drop "(Official Video)"-style tags and "ft." tails.
  function deezerQuery(title, author) {
    let t = String(title || '')
      .replace(/[\[(][^\])]*\b(official|video|audio|lyrics?|visuali[sz]er|hd|4k)\b[^\])]*[\])]/gi, ' ')
      .replace(/\s(ft|feat)\.?\s[^()[\]]*/gi, ' ')
      .replace(/\s+/g, ' ').trim();
    if (!t.includes(' - ')) {
      const a = String(author || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim();
      if (a) t += ' ' + a;
    }
    return t;
  }

  // "(Maan Studio Remix)" → "maan studio"; null when the title isn't a remix
  function remixer(title) {
    const m = String(title).match(/[\[(]([^\])]*?)\s*\b(remix|bootleg)\b[^\])]*[\])]/i) || String(title).match(/-\s*([^-()]*?)\s*\b(remix|bootleg)\b/i);
    if (!m) return /\b(remix|bootleg)\b/i.test(title) ? '' : null;
    return m[1].replace(/\b(19|20)\d\d\b/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  // First Deezer result that is the same kind of version: the original for an original,
  // the same remixer's remix for a remix.
  function pickDeezerMatch(results, ytTitle) {
    const want = remixer(ytTitle);
    for (const r of results || []) {
      const got = remixer(r.title || '');
      if (want === null && got === null) return r.id;
      if (want && got && (got.includes(want) || want.includes(got))) return r.id;
    }
    return null;
  }

  // Tempo from a loudness envelope (one value per `hop` seconds).
  // Onsets = rises in loudness; the beat is the repeat distance with the strongest autocorrelation
  // in the 70–180 BPM range. null when there's no clear beat (silence, noise, speech).
  function estimateBpm(energy, hop) {
    const n = energy.length;
    if (n < 4 || !(hop > 0)) return null;
    const on = new Float64Array(n);
    let sum = 0;
    for (let i = 1; i < n; i++) { on[i] = Math.max(0, energy[i] - energy[i - 1]); sum += on[i]; }
    if (sum < 1e-9) return null;
    const mean = sum / n;
    for (let i = 0; i < n; i++) on[i] = Math.max(0, on[i] - mean);
    const minLag = Math.max(1, Math.floor(60 / 180 / hop)), maxLag = Math.ceil(60 / 70 / hop);
    if (maxLag + 1 >= n) return null;
    const ac = (lag) => { let s = 0; for (let i = lag; i < n; i++) s += on[i] * on[i - lag]; return s / (n - lag); };
    const vals = [];
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) vals.push(ac(lag));
    let best = 1, total = 0;
    for (let k = 1; k < vals.length - 1; k++) { total += vals[k]; if (vals[k] > vals[best]) best = k; }
    const avg = total / (vals.length - 2);
    if (!(vals[best] > 0) || vals[best] < 1.3 * avg) return null;
    // refine between whole lags (parabola through the peak and its neighbours)
    const a = vals[best - 1], b = vals[best], c = vals[best + 1], d = a - 2 * b + c;
    const shift = d < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d)) : 0;
    const lag = minLag - 1 + best + shift;
    const bpm = normalizeBpm(60 / (lag * hop));
    return bpm === null ? null : Math.round(bpm * 2) / 2;
  }

  const api = { blendLevels, endedAction, estimateBpm, STYLES, styleLength, fadeGains, blendStart, normalizeBpm, tempoDistance, orderByShape, deezerQuery, pickDeezerMatch };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoudboxMix = api;
})(this);
