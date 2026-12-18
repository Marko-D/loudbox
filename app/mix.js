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
  function blendStart(duration, len) {
    if (!(len > 0) || !(duration >= 30) || duration < len * 2) return null;
    return duration - len;
  }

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

  const api = { STYLES, styleLength, fadeGains, blendStart, normalizeBpm, tempoDistance, orderByShape };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LoudboxMix = api;
})(this);
