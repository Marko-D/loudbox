// Loudbox phone remote. Talks only to the Loudbox app on the PC that showed the QR code.
(() => {
  const $ = (id) => document.getElementById(id);
  const KEY = new URLSearchParams(location.search).get('k') || '';
  const ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4.5v15L20 12z"/></svg>';
  const ICON_PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zm8 0h4v16h-4z"/></svg>';
  const ICON_MORE = '<svg viewBox="0 0 24 24"><path d="M5 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm7 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"/></svg>';

  let state = null;       // last state from the PC
  let stateAt = 0;        // when it arrived, to tick the position locally
  let seeking = false, volDragging = false, expired = false, events = null;

  const thumb = (id, q = 'mqdefault') => `https://i.ytimg.com/vi/${id}/${q}.jpg`;
  const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  let toastTimer;
  function toast(text) {
    const t = $('toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
  }
  function setStatus(text, bad = false) { const s = $('status'); s.textContent = text; s.classList.toggle('bad', bad); }

  function showExpired() {
    expired = true;
    if (events) events.close();
    $('main').hidden = true; $('expired').hidden = false; setStatus('');
  }

  async function send(cmd) {
    if (expired) return false;
    try {
      const r = await fetch('/remote/cmd', { method: 'POST', headers: { 'x-loudbox-key': KEY, 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
      if (r.status === 403) { showExpired(); return false; }
      return r.ok;
    } catch { setStatus('Lost connection — retrying…', true); return false; }
  }

  /* ---- now playing ---- */
  function position() {
    if (!state) return 0;
    const t = state.t + (state.playing ? (Date.now() - stateAt) / 1000 : 0);
    return state.dur ? Math.min(t, state.dur) : t;
  }
  function renderProgress() {
    if (!state || seeking) return;
    const t = position();
    $('cur').textContent = fmt(t);
    $('dur').textContent = fmt(state.dur);
    $('seek').value = state.dur ? Math.round((t / state.dur) * 1000) : 0;
  }
  function songRow(song, { actions }) {
    const row = document.createElement('div');
    row.className = 'row';
    const img = document.createElement('img'); img.alt = ''; img.loading = 'lazy';
    if (song.id) img.src = thumb(song.id, 'default'); else img.className = 'pc'; // a song from the PC has no picture
    const text = document.createElement('div');
    const t = document.createElement('div'); t.className = 't'; t.textContent = song.title || song.id;
    const a = document.createElement('div'); a.className = 'a'; a.textContent = song.author || '';
    text.append(t, a);
    row.append(img, text);
    if (actions) {
      const more = document.createElement('button'); more.className = 'more'; more.innerHTML = ICON_MORE; more.setAttribute('aria-label', 'More options');
      row.append(more);
      const box = document.createElement('div'); box.className = 'row-actions'; box.hidden = true;
      const mk = (label, type, msg) => { const b = document.createElement('button'); b.className = 'chip'; b.textContent = label; b.onclick = async () => { box.hidden = true; if (await send({ type, song })) toast(msg); }; return b; };
      box.append(mk('Play next', 'playNext', 'Plays next'), mk('Add to queue', 'addToQueue', 'Added to queue'));
      more.onclick = (e) => { e.stopPropagation(); box.hidden = !box.hidden; };
      row.onclick = async () => { if (await send({ type: 'playNow', song })) toast('Playing on your PC'); };
      const wrap = document.createElement('div'); wrap.append(row, box);
      return wrap;
    }
    return row;
  }
  function render() {
    const s = state && state.song;
    $('title').textContent = s ? s.title : 'Nothing playing';
    $('artist').textContent = s ? s.author : 'Pick a song below';
    $('cover-empty').hidden = !!(s && s.id);
    $('cover-empty').textContent = s ? 'Song from your PC' : 'Nothing playing';
    const img = $('cover');
    if (s && s.id) { const src = thumb(s.id); if (img.getAttribute('src') !== src) img.src = src; img.hidden = false; } else img.hidden = true;
    const playing = !!(state && state.playing);
    $('play').innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
    $('play').setAttribute('aria-label', playing ? 'Pause' : 'Play');
    if (state && !volDragging) $('volume').value = state.volume;
    renderProgress();
    const list = $('upnext');
    list.replaceChildren();
    const up = (state && state.upNext) || [];
    if (!up.length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Nothing queued.'; list.append(p); }
    else up.forEach((song) => list.append(songRow(song, { actions: false })));
  }

  /* ---- live updates from the PC ---- */
  function connect() {
    events = new EventSource('/remote/events?k=' + encodeURIComponent(KEY));
    events.onopen = () => { retryDelay = 2000; setStatus('Connected'); $('main').hidden = false; };
    events.onmessage = (e) => {
      state = JSON.parse(e.data);
      stateAt = Date.now();
      $('main').hidden = false;
      setStatus(state ? 'Connected' : 'Connected — nothing playing');
      render();
    };
    events.onerror = async () => {
      if (expired) return;
      setStatus('Lost connection — retrying…', true);
      // a wrong or old key looks like a dropped connection to EventSource; ask the server which it is
      const ok = await checkKey();
      if (ok === false) return showExpired();
      // the browser normally retries by itself, but some give up for good (e.g. after the phone sleeps)
      if (events.readyState === EventSource.CLOSED) retryLater();
    };
  }
  let retryTimer = null, retryDelay = 2000;
  function retryLater() {
    if (retryTimer || expired) return;
    retryTimer = setTimeout(() => { retryTimer = null; retryDelay = Math.min(retryDelay * 2, 30000); reconnect(); }, retryDelay);
  }
  function reconnect() {
    if (expired || (events && events.readyState !== EventSource.CLOSED)) return;
    connect();
  }
  // coming back to the page (phone unlocked, tab reopened, network back): reconnect right away if needed
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reconnect(); });
  window.addEventListener('online', reconnect);
  // true: key is good; false: key is old or wrong; null: PC not reachable right now
  async function checkKey() {
    try { const r = await fetch('/remote/check?k=' + encodeURIComponent(KEY), { cache: 'no-store' }); return r.status === 403 ? false : r.ok; } catch { return null; }
  }

  /* ---- controls ---- */
  $('play').onclick = () => send({ type: 'toggle' });
  $('prev').onclick = () => send({ type: 'prev' });
  $('next').onclick = () => send({ type: 'next' });
  const seek = $('seek');
  seek.addEventListener('input', () => { seeking = true; if (state && state.dur) $('cur').textContent = fmt((seek.value / 1000) * state.dur); });
  seek.addEventListener('change', () => {
    seeking = false;
    if (!state || !state.dur) return;
    const t = (seek.value / 1000) * state.dur;
    state.t = t; stateAt = Date.now();
    send({ type: 'seek', t });
  });
  const vol = $('volume');
  vol.addEventListener('input', () => { volDragging = true; });
  vol.addEventListener('change', () => { volDragging = false; send({ type: 'volume', v: Number(vol.value) }); });

  $('search-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('q').value.trim();
    if (!q) return;
    $('q').blur();
    const box = $('results');
    box.replaceChildren(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'Searching…' }));
    try {
      const r = await fetch('/api/search?q=' + encodeURIComponent(q) + '&k=' + encodeURIComponent(KEY));
      if (r.status === 403) return showExpired();
      const list = await r.json();
      box.replaceChildren();
      if (!Array.isArray(list) || !list.length) { box.append(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'No results.' })); return; }
      list.slice(0, 20).forEach((song) => box.append(songRow(song, { actions: true })));
    } catch {
      box.replaceChildren(Object.assign(document.createElement('p'), { className: 'hint', textContent: 'Search didn’t work. Try again.' }));
    }
  });

  setInterval(() => { if (state && state.playing) renderProgress(); }, 500);
  if (!KEY) showExpired();
  else checkKey().then((ok) => (ok === false ? showExpired() : connect()));
})();
