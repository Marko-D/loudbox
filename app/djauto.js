/* Loudbox DJ screen: auto mix. The decks take turns through the "Up next" list,
   blending with the chosen mix style; PC songs with close tempos are synced first. */
(function () {
  const DJ = window.LoudboxDJ, DM = window.LoudboxDJMath, MX = window.LoudboxMix, UI = window.LoudboxDJUI;
  const { decks, mixer } = DJ;
  const upNext = UI.upNext;
  const PRELOAD = 5; // seconds before the mix point that the next song loads
  const other = (s) => (s === 'A' ? 'B' : 'A');
  const auto = { on: false, style: state.mix.style === 'off' ? 'crossfade' : state.mix.style, shape: 'same', live: null, next: null, t: null, busy: false };
  let timer = 0;

  const SHAPES = [['same', 'Same tempo'], ['build', 'Build up'], ['wind', 'Wind down'], ['peak', 'Peak']];
  const styleName = (k) => (k === 'off' ? 'Straight cut' : MX.STYLES[k].label);

  /* ---------------- the bar ---------------- */
  function render() {
    const bar = UI.root?.querySelector('#dj-auto'); if (!bar) return;
    if (!bar.dataset.built) {
      bar.dataset.built = '1';
      bar.innerHTML = `
        <button class="dj-switch" id="dj-auto-on" role="switch" aria-checked="false"><i></i>Auto mix</button>
        <label class="dj-sel"><span>Style</span><select id="dj-auto-style">${Object.keys(MX.STYLES).map((k) => `<option value="${k}">${styleName(k)}</option>`).join('')}</select></label>
        <label class="dj-sel"><span>Order</span><select id="dj-auto-shape">${SHAPES.map(([k, t]) => `<option value="${k}">${t}</option>`).join('')}</select></label>
        <button class="dj-mini" id="dj-auto-fill" title="Add songs like the one playing">Fill with similar songs</button>
        <span class="dj-upnext" id="dj-upnext"></span>
        <button class="dj-mini ghost" id="dj-auto-clear">Clear</button>`;
      bar.querySelector('#dj-auto-on').onclick = () => (auto.on ? stop() : start());
      bar.querySelector('#dj-auto-style').onchange = (e) => { auto.style = e.target.value; };
      bar.querySelector('#dj-auto-shape').onchange = (e) => { auto.shape = e.target.value; reorder(); render(); };
      bar.querySelector('#dj-auto-fill').onclick = fill;
      bar.querySelector('#dj-auto-clear').onclick = () => { upNext.length = 0; render(); };
    }
    bar.querySelector('#dj-auto-on').setAttribute('aria-checked', String(auto.on));
    bar.querySelector('#dj-auto-style').value = auto.style;
    bar.querySelector('#dj-auto-shape').value = auto.shape;
    const n = upNext.length;
    bar.querySelector('#dj-upnext').textContent = n ? `Up next: ${n} song${n > 1 ? 's' : ''}` : 'Up next is empty';
    bar.querySelector('#dj-upnext').title = upNext.map(label).join('\n');
    bar.querySelector('#dj-auto-clear').hidden = !n;
    const fillBtn = bar.querySelector('#dj-auto-fill');
    fillBtn.disabled = auto.busy; fillBtn.textContent = auto.busy ? 'Finding songs…' : 'Fill with similar songs';
  }
  const label = (e) => (e.kind === 'yt' ? meta(e.id).title : e.kind === 'pc' ? e.item.name : e.file.name);
  const bpmOf = (e) => (e.kind === 'yt' ? knownBpm(e.id) : e.kind === 'pc' ? state.tempo['local:' + e.item.path]?.bpm ?? null : null);
  const liveBpm = () => { const e = auto.live && decks[auto.live].engine; return e?.bpm ? MX.normalizeBpm(e.bpm) : null; };

  // the order select re-arranges Up next by tempo
  function reorder() {
    const tagged = upNext.map((e, i) => ({ id: i, bpm: bpmOf(e) != null ? MX.normalizeBpm(bpmOf(e)) : null }));
    const order = MX.orderByShape(liveBpm(), tagged, auto.shape);
    const copy = upNext.slice(); order.forEach((i, k) => { upNext[k] = copy[i]; });
  }

  // add YouTube songs like the one playing (a PC song is matched to YouTube by its name first)
  async function fill() {
    const d = decks[auto.live || (decks.A.engine ? 'A' : 'B')];
    let seed = d.engine?.kind === 'yt' ? d.key : null;
    if (!seed) seed = [...upNext].reverse().find((e) => e.kind === 'yt')?.id || null;
    auto.busy = true; render();
    try {
      if (!seed && d.engine) {
        const r = await (await fetch('/api/search?q=' + encodeURIComponent(d.title))).json();
        if (Array.isArray(r) && r[0]) { cache[r[0].id] = cache[r[0].id] || r[0]; seed = r[0].id; }
      }
      if (!seed) { toast('Load or add a song first, then fill with songs like it'); return; }
      const have = new Set(upNext.filter((e) => e.kind === 'yt').map((e) => e.id).concat(decks.A.key, decks.B.key));
      const list = (await fetchRadio(seed)).map((x) => x.id).filter((id) => !have.has(id)).slice(0, 15);
      if (!list.length) { toast('No more similar songs found'); return; }
      await Promise.race([Promise.all(list.map((id) => tempoOf(id))), new Promise((r) => setTimeout(r, 8000))]);
      const tagged = list.map((id) => ({ id, bpm: knownBpm(id) != null ? MX.normalizeBpm(knownBpm(id)) : null }));
      MX.orderByShape(liveBpm(), tagged, auto.shape).forEach((id) => upNext.push({ kind: 'yt', id }));
      toast(`Added ${list.length} similar songs`);
    } catch { toast('Couldn’t find similar songs. Check your internet connection.'); }
    finally { auto.busy = false; render(); }
  }

  /* ---------------- the engine ---------------- */
  async function start() {
    if (!upNext.length && !(decks.A.engine?.playing || decks.B.engine?.playing)) { toast('Add songs to Up next first'); return; }
    auto.on = true; auto.next = null; auto.t = null;
    auto.live = decks.A.engine?.playing ? 'A' : decks.B.engine?.playing ? 'B' : null;
    render();
    if (!auto.live) { // nothing playing: start the first song on deck A
      const side = 'A';
      if (!(await take(side))) return;
      if (!auto.on) return;
      decks[side].engine.play(); auto.live = side; settle(side);
    }
    clearInterval(timer); timer = setInterval(tick, 100);
  }
  function stop(quiet) {
    clearInterval(timer); timer = 0;
    const wasFading = auto.t && auto.t.fading;
    auto.on = false; auto.next = null; auto.t = null;
    for (const d of Object.values(decks)) d.auto = null;
    if (wasFading && auto.live) { decks[other(auto.live)].engine?.pause(); settle(auto.live); }
    DJ.applyGains();
    if (!quiet) render();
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
    const len = MX.styleLength(auto.style, state.mix.len);
    const dur = e.duration, t = e.time;
    // a cut (or a song too short to blend) hands over right at the end
    const at = (dur > 0 ? MX.blendStart(dur, len) : null) ?? Math.max(0, dur - 0.3);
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
    if (!auto.next && upNext.length && ((dur > 0 && t >= at - PRELOAD) || ended)) { // (a song that can't play counts as ended)
      auto.next = 'loading';
      const ok = await take(idle.side);
      if (!auto.on) return;
      auto.next = ok ? 'ready' : null;
      if (ok) { idle.auto = 0; DJ.applyGains(); }
      return;
    }
    if (auto.next === 'ready' && (t >= at || ended)) {
      // PC songs with close tempos are synced; YouTube songs and far tempos just blend
      if (e.kind === 'local' && idle.engine.kind === 'local' && e.bpm && idle.engine.bpm) {
        if (DJ.sync(idle.side) == null) UI.refreshPitch?.(idle.side);
      }
      idle.auto = 0; DJ.applyGains();
      idle.engine.play();
      const fadeLen = ended ? 0.01 : Math.max(0.01, len);
      auto.t = { fading: true, started: performance.now(), len: fadeLen };
      return;
    }
    if (ended && !auto.next && !upNext.length) { // the last song played out
      stop();
      toast('Auto mix finished: Up next is empty');
    }
  }

  window.LoudboxDJAuto = { render, stop: () => stop(true), start, state: auto };
})();
