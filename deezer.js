// Song tempo from Deezer's public API (no key needed). Runs in Node because
// Deezer doesn't allow requests straight from a web page.
const { deezerQuery, pickDeezerMatch, normalizeBpm } = require('./app/mix.js');

async function getJson(url, fetchImpl) {
  const r = await fetchImpl(url, { signal: AbortSignal.timeout(5000) });
  if (!r.ok) throw new Error('Deezer ' + r.status);
  return r.json();
}

// Returns beats per minute, or null when Deezer doesn't know it. Throws when Deezer can't be reached.
async function tempoLookup(title, author, fetchImpl = fetch) {
  const q = deezerQuery(title, author);
  if (!q) return null;
  const found = await getJson('https://api.deezer.com/search?limit=5&q=' + encodeURIComponent(q), fetchImpl);
  const id = pickDeezerMatch(found?.data || [], title);
  if (!id) return null;
  const track = await getJson('https://api.deezer.com/track/' + encodeURIComponent(id), fetchImpl);
  return normalizeBpm(track?.bpm);
}

module.exports = { tempoLookup };
