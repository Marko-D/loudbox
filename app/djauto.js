/* Loudbox DJ screen: auto mix. The decks take turns through the "Up next" list,
   blending with the chosen mix style; PC songs with close tempos are synced first. */
(function () {
  const DJ = window.LoudboxDJ, DM = window.LoudboxDJMath, MX = window.LoudboxMix, UI = window.LoudboxDJUI;
  const { decks, mixer } = DJ;
  const upNext = UI.upNext;
  const PRELOAD = 5; // seconds before the mix point that the next song loads
  const other = (s) => (s === 'A' ? 'B' : 'A');
  const auto = { on: false, style: state.mix.style === 'off' ? 'crossfade' : state.mix.style, shape: 'same', len: Math.max(4, Math.min(15, Number(state.mix.len) || 8)), live: null, next: null, t: null, busy: false };
  let timer = 0;

  const SHAPES = [['same', 'Same tempo'], ['build', 'Build up'], ['wind', 'Wind down'], ['peak', 'Peak']];
  const styleName = (k) => (k === 'off' ? 'Straight cut' : MX.STYLES[k].label);

  /* ---------------- the auto mix card ---------------- */
  const STYLE_KEYS = ['crossfade', 'long', 'quick', 'dip', 'off'];
  const LENGTHS = [4, 6, 8, 12, 15];
  const SHAPE_POINTS = { same: [3, 3, 3, 3, 3], build: [1, 2, 3, 4, 5], wind: [5, 4, 3, 2, 1], peak: [1, 3, 5, 3, 1] };
  // a little picture of the fade: the playing song (deck A colour) going out, the next (deck B colour) coming in
  function curveSvg(style) {
    const W = 56, H = 26, pts = (which) => Array.from({ length: 29 }, (_, i) => {
      const p = i / 28;
      const g = style === 'off' ? { out: p < 0.5 ? 1 : 0, in: p < 0.5 ? 0 : 1 } : MX.fadeGains(style, p);
      return ((p * W).toFixed(1)) + ',' + ((H - 3 - g[which] * (H - 6)).toFixed(1));
    }).join(' ');
    return '<svg class="dj-curve" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><polyline class="o" points="' + pts('out') + '"/><polyline class="i" points="' + pts('in') + '"/></svg>';
  }
  function shapeSvg(k) {
    const p = SHAPE_POINTS[k].map((v, i) => (2 + i * 7) + ',' + (14 - v * 2.4)).join(' ');
    return '<svg class="dj-spark" viewBox="0 0 32 16" aria-hidden="true"><polyline points="' + p + '"/></svg>';
  }
  const styleLen = (k) => (k === 'off' ? 'Instant' : k === 'crossfade' ? auto.len + ' s' : MX.STYLES[k].length + ' s');

  function render() {
    const card = UI.root?.querySelector('#dj-auto'); if (!card) return;
    if (!card.dataset.built) {
      card.dataset.built = '1';
      card.innerHTML = '<div class="dj-auto-main"><div class="dj-card-head"><h3>Auto mix</h3>'
        + '<button class="dj-switch" id="dj-auto-on" role="switch" aria-checked="false" aria-label="Auto mix"><i></i></button></div>'
        + '<p class="dj-auto-line" id="dj-auto-line"></p>'
        + '<div class="dj-auto-meter" id="dj-auto-meter" aria-hidden="true"><i></i></div></div>'
        + '<div class="dj-group"><div class="dj-ghead"><span class="dj-glabel" id="dj-l-style">Transition</span>'
        + '<span class="dj-legend" aria-hidden="true"><i class="o"></i>Out<i class="i"></i>In</span></div>'
        + '<div class="dj-tiles" role="radiogroup" aria-labelledby="dj-l-style">'
        + STYLE_KEYS.map((k) => '<button class="dj-tile" role="radio" data-style="' + k + '" title="' + styleName(k) + '">' + curveSvg(k) + '<small data-len="' + k + '"></small><b>' + (k === 'dip' ? 'Fade out/in' : styleName(k)) + '</b></button>').join('')
        + '</div>'
        + '<div class="dj-lenrow" id="dj-len-group"><span class="dj-glabel" id="dj-l-len">Crossfade length</span>'
        + '<div class="dj-seg" role="radiogroup" aria-labelledby="dj-l-len">' + LENGTHS.map((n) => '<button role="radio" data-len-set="' + n + '" aria-label="' + n + ' seconds">' + n + '</button>').join('') + '</div></div></div>'
        + '<div class="dj-group"><div class="dj-ghead"><span class="dj-glabel" id="dj-l-order">Order by tempo</span></div>'
        + '<div class="dj-tiles dj-tiles-order" role="radiogroup" aria-labelledby="dj-l-order">'
        + SHAPES.map(([k, t]) => '<button class="dj-tile" role="radio" data-shape="' + k + '">' + shapeSvg(k) + '<b>' + t + '</b></button>').join('') + '</div></div>'
        + '<button class="dj-fill" id="dj-auto-fill">Fill with similar songs</button>';
      card.querySelector('#dj-auto-on').onclick = () => (auto.on ? stop() : start());
      card.addEventListener('click', (ev) => {
        const st = ev.target.closest('[data-style]'), ln = ev.target.closest('[data-len-set]'), sh = ev.target.closest('[data-shape]');
        if (st) auto.style = st.dataset.style;
        else if (ln) auto.len = Number(ln.dataset.lenSet);
        else if (sh) { auto.shape = sh.dataset.shape; reorder(); }
        else return;
        render();
      });
      // Fill adds to the playlist, so it lives at the bottom of Up next
      const fillBtn0 = card.querySelector('#dj-auto-fill');
      fillBtn0.className = 'dj-mini dj-fill-mini';
      UI.root.querySelector('#dj-side-tools').appendChild(fillBtn0);
      fillBtn0.onclick = fill;
    }
    card.querySelector('#dj-auto-on').setAttribute('aria-checked', String(auto.on));
    card.classList.toggle('is-on', auto.on);
    card.querySelectorAll('[data-style]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.style === auto.style)));
    card.querySelectorAll('[data-len]').forEach((el) => { el.textContent = styleLen(el.dataset.len); });
    card.querySelectorAll('[data-len-set]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.lenSet) === auto.len)));
    // the length only applies to Crossfade; it stays in place (dimmed) so nothing jumps around
    const lenOff = auto.style !== 'crossfade', lg = card.querySelector('#dj-len-group');
    lg.classList.toggle('is-off', lenOff);
    lg.querySelectorAll('button').forEach((b) => { b.disabled = lenOff; });
    card.querySelectorAll('[data-shape]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.shape === auto.shape)));
    const fillBtn = UI.root.querySelector('#dj-auto-fill');
    fillBtn.disabled = auto.busy; fillBtn.textContent = auto.busy ? 'Finding songs…' : 'Fill with similar songs';
    status();
    UI.renderList();
  }
  // one line saying what auto mix will do next (also shown in the header while it runs)
  const clock = (s) => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function status(at) {
    const line = UI.root?.querySelector('#dj-auto-line'), chip = UI.root?.querySelector('#dj-status');
    if (!line || !chip) return;
    let text;
    if (!auto.on) text = 'Plays Up next from the top, blending each song into the next.';
    else if (auto.t) text = 'Blending into deck ' + other(auto.live) + '…';
    else if (auto.next === 'loading') text = 'Loading the next song…';
    else if (!upNext.length && !auto.next) text = 'Last song. Auto mix stops after it.';
    else if (at != null && auto.live) text = 'Next blend in ' + clock(at - decks[auto.live].engine.time);
    else text = 'Auto mix is on.';
    if (line.textContent !== text) line.textContent = text;
    const meter = UI.root.querySelector('#dj-auto-meter'), live = auto.live && decks[auto.live].engine;
    let p = 0;
    if (auto.on && auto.t) p = Math.min(1, (performance.now() - auto.t.started) / (auto.t.len * 1000));
    else if (auto.on && live && at > 0) p = Math.min(1, live.time / at);
    meter.style.setProperty('--p', p.toFixed(4));
    meter.classList.toggle('is-blend', !!(auto.on && auto.t));
    meter.hidden = !auto.on;
    chip.hidden = !auto.on;
    const ct = chip.querySelector('span'), c = auto.on ? 'Auto mix: ' + text.charAt(0).toLowerCase() + text.slice(1) : '';
    if (ct.textContent !== c) ct.textContent = c;
  }
  const bpmOf = (e) => (e.kind === 'yt' ? knownBpm(e.id) : e.kind === 'pc' ? state.tempo['local:' + e.item.path]?.bpm ?? null : null);
  const liveBpm = () => { const e = auto.live && decks[auto.live].engine; return e?.bpm ? MX.normalizeBpm(e.bpm) : null; };

  // the order select re-arranges Up next by tempo
  function reorder() {
    const tagged = upNext.map((e, i) => ({ id: i, bpm: bpmOf(e) != null ? MX.normalizeBpm(bpmOf(e)) : null }));
    const order = MX.orderByShape(liveBpm(), tagged, auto.shape);
    const copy = upNext.slice(); order.forEach((i, k) => { upNext[k] = copy[i]; });
  }

  // add YouTube songs like the one playing (a PC song is matched to YouTube by its name first)
  async function fill(side, seedId, at) {
    if (typeof side !== 'string') side = null;
    const d = decks[side || auto.live || (decks.A.engine?.playing ? 'A' : decks.B.engine?.playing ? 'B' : decks.A.engine ? 'A' : 'B')];
    let seed = seedId || (d.engine?.kind === 'yt' ? d.key : null);
    if (!seed) seed = [...upNext].reverse().find((e) => e.kind === 'yt')?.id || null;
    auto.busy = true; render();
    try {
      if (!seed && d.engine) {
        const r = await (await fetch('/api/search?q=' + encodeURIComponent(d.title))).json();
        if (Array.isArray(r) && r[0]) { cache[r[0].id] = cache[r[0].id] || r[0]; seed = r[0].id; }
      }
      if (!seed) { toast('Load or add a song first, then fill with songs like it'); return 0; }
      const have = new Set(upNext.filter((e) => e.kind === 'yt').map((e) => e.id).concat(decks.A.key, decks.B.key));
      const list = (await fetchRadio(seed)).map((x) => x.id).filter((id) => !have.has(id)).slice(0, 15);
      if (!list.length) { toast('No more similar songs found'); return 0; }
      await Promise.race([Promise.all(list.map((id) => tempoOf(id))), new Promise((r) => setTimeout(r, 8000))]);
      const tagged = list.map((id) => ({ id, bpm: knownBpm(id) != null ? MX.normalizeBpm(knownBpm(id)) : null }));
      const found = MX.orderByShape(liveBpm(), tagged, auto.shape).map((id) => ({ kind: 'yt', id }));
      if (at != null) upNext.splice(at, 0, ...found); else upNext.push(...found);
      toast(`Added ${list.length} similar songs`);
      return list.length;
    } catch { toast('Couldn’t find similar songs. Check your internet connection.'); return 0; }
    finally { auto.busy = false; render(); }
  }

  /* ---------------- the engine ---------------- */
  async function start(fresh) {
    const playing = decks.A.engine?.playing ? 'A' : decks.B.engine?.playing ? 'B' : null;
    const loaded = playing || (decks.A.engine ? 'A' : decks.B.engine ? 'B' : null);
    if (!upNext.length) { // fill Up next with songs like the one on the decks
      if (!loaded) { toast('Load a song on a deck first. Auto mix then finds songs like it.'); return; }
      auto.on = true; render();
      const added = await fill(loaded);
      if (!auto.on) return;
      if (!added) { auto.on = false; render(); return; }
    }
    auto.on = true; auto.next = null; auto.t = null;
    auto.live = decks.A.engine?.playing ? 'A' : decks.B.engine?.playing ? 'B' : null;
    render();
    if (!fresh && !auto.live && loaded && decks[loaded].engine) { // a song is loaded but paused: it plays first
      decks[loaded].engine.play(); auto.live = loaded; settle(loaded);
    } else if (!auto.live) { // nothing playing: start the first song on deck A
      const side = 'A';
      if (!(await take(side))) return;
      if (!auto.on) return;
      decks[side].engine.play(); auto.live = side; settle(side);
    }
    clearInterval(timer); timer = setInterval(tick, 100);
  }
  // a song picked in the search above Up next: it goes first, songs like it follow, and auto mix runs
  async function startFrom(id) {
    upNext.unshift({ kind: 'yt', id }); render(); UI.renderList();
    await fill(null, id, 1);
    UI.renderList();
    if (!auto.on) await start(true);
  }
  function stop(quiet) {
    clearInterval(timer); timer = 0;
    const wasFading = auto.t && auto.t.fading;
    auto.on = false; auto.next = null; auto.t = null; auto.now = auto.quick = false;
    for (const d of Object.values(decks)) d.auto = null;
    if (wasFading && auto.live) { decks[other(auto.live)].engine?.pause(); settle(auto.live); }
    DJ.applyGains();
    if (!quiet) render(); else status();
  }
  // load the next Up next song on a deck; songs that fail to load are skipped
  async function take(side) {
    while (upNext.length && auto.on) {
      const e = upNext.shift(); render();
      if (await UI.loadEntry(side, e)) return true;
    }
    return false;
  }
  // put the crossfader fully on one side and hand the volume back to the faders
  function settle(side) {
    mixer.x = side === 'A' ? -1 : 1;
    decks.A.auto = decks.B.auto = null;
    DJ.applyGains();
  }

  async function tick() {
    if (!auto.on || !auto.live) return;
    const live = decks[auto.live], idle = decks[other(auto.live)], e = live.engine;
    if (!e) return stop();
    const len = MX.styleLength(auto.style, auto.len);
    const dur = e.duration, t = e.time;
    // a cut (or a song too short to blend) hands over right at the end
    const at = (dur > 0 ? MX.blendStart(dur, len) : null) ?? Math.max(0, dur - 0.3);
    status(at);
    const ended = e.ended || (dur > 0 && !e.playing && t >= dur - 0.5);

    if (auto.t?.fading) { // a transition is running
      const p = (performance.now() - auto.t.started) / (auto.t.len * 1000);
      const g = MX.fadeGains(auto.style, p);
      live.auto = g.out; idle.auto = g.in;
      mixer.x = DM.autoX(auto.live, p);
      DJ.applyGains();
      if (p >= 1 || ended) { e.pause(); auto.live = idle.side; auto.t = null; auto.next = null; settle(idle.side); }
      return;
    }
    // load the next song shortly before the mix point
    if (!auto.next && upNext.length && ((dur > 0 && t >= at - PRELOAD) || ended || auto.now)) { // (a song that can't play counts as ended)
      auto.next = 'loading';
      const ok = await take(idle.side);
      if (!auto.on) return;
      auto.next = ok ? 'ready' : null;
      if (ok) { idle.auto = 0; DJ.applyGains(); }
      return;
    }
    if (auto.next === 'ready' && (t >= at || ended || auto.now)) {
      auto.now = false;
      // PC songs with close tempos are synced; YouTube songs and far tempos just blend
      if (e.kind === 'local' && idle.engine.kind === 'local' && e.bpm && idle.engine.bpm) {
        if (DJ.sync(idle.side) == null) UI.refreshPitch?.(idle.side);
      }
      idle.auto = 0; DJ.applyGains();
      idle.engine.play();
      const fadeLen = ended ? 0.01 : Math.max(0.01, Math.min(len, auto.quick ? 4 : len));
      auto.quick = false;
      auto.t = { fading: true, started: performance.now(), len: fadeLen };
      return;
    }
    if (ended && !auto.next && !upNext.length) { // the last song played out
      stop();
      toast('Auto mix finished: Up next is empty');
    }
  }

  // the user took a song off a deck: stop if it was the playing one, else forget the prepared next song
  function ejected(side) {
    if (!auto.on) return;
    if (side === auto.live) { stop(); toast('Auto mix stopped: its song was removed'); return; }
    if (auto.t) { auto.t = null; settle(auto.live); }
    auto.next = null;
    for (const d of Object.values(decks)) d.auto = null;
    DJ.applyGains();
  }
  // mix into the next Up next song now (the phone remote's Next button), with a short blend
  async function mixNow() {
    if (!upNext.length && auto.next !== 'ready') return false;
    if (!auto.on) { await start(); if (!auto.on) return false; }
    if (auto.t?.fading) return true;
    auto.now = auto.quick = true;
    return true;
  }
  window.LoudboxDJAuto = { render, stop: () => stop(true), start, startFrom, mixNow, ejected, state: auto };
})();
