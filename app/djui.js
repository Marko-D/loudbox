/* Loudbox DJ screen: layout, controls, waveforms and the song picker.
   The deck engines and mixer live in dj.js (window.LoudboxDJ). */
(function () {
  const DJ = window.LoudboxDJ, DM = window.LoudboxDJMath;
  const { decks, mixer } = DJ;
  const SIDES = ['A', 'B'];
  const other = (s) => (s === 'A' ? 'B' : 'A');
  let root = null, isOpen = false, raf = 0, pickSide = 'A', pickTab = 'search';
  const sessionFiles = []; // browser version: files picked this session
  const upNext = [];       // auto mix list: {kind:'yt', id} | {kind:'pc', item} | {kind:'file', file}
  const $$ = (sel, el = root) => el.querySelector(sel);
  const field = (side, f) => root.querySelector(`[data-side="${side}"] [data-f="${f}"], [data-f="${f}"][data-side="${side}"]`);

  const SVG = {
    play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
    pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>',
    close: '<svg viewBox="0 0 24 24"><path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg>',
  };

  const knob = (side, band, label) => `<div class="dj-knob-wrap"><div class="dj-knob" role="slider" tabindex="0" data-side="${side}" data-band="${band}"
      aria-label="Deck ${side} ${label}" aria-valuemin="-1" aria-valuemax="1" aria-valuenow="0" title="Drag up or down. Double-click to reset."><i></i></div><small>${label}</small></div>`;

  function deckHtml(s) {
    return `<div class="dj-deck" data-side="${s}" data-drop="${s}">
      <div class="dj-pitch"><output data-f="pitchv">0.0%</output>
        <div class="dj-vf"><input type="range" class="dj-vfader" data-ctl="pitch" data-side="${s}" min="-1" max="1" step="0.005" value="0" aria-label="Deck ${s} tempo" title="Tempo ±8%. Double-click to reset."></div>
        <small>Tempo</small></div>
      <div class="dj-stage">
        <div class="dj-platter" data-f="platter" title="Drag to nudge"><div class="dj-label"><span>${s}</span></div></div>
        <div class="dj-video" data-f="video" hidden></div>
        <button class="dj-stage-eject" data-act="eject" data-side="${s}" data-f="eject" aria-label="Remove the song from deck ${s}" title="Remove the song from this deck" hidden><svg viewBox="0 0 24 24"><path d="m6.4 5 5.6 5.6L17.6 5 19 6.4 13.4 12l5.6 5.6-1.4 1.4-5.6-5.6L6.4 19 5 17.6l5.6-5.6L5 6.4z"/></svg></button>
        <button class="dj-load" data-act="load" data-side="${s}">Load a song</button>
      </div>
    </div>`;
  }
  const channel = (s) => `<div class="dj-ch" data-side="${s}">
      ${knob(s, 'high', 'High')}${knob(s, 'mid', 'Mid')}${knob(s, 'low', 'Low')}
      <div class="dj-vol"><div class="dj-meter"><i data-f="meter"></i></div>
        <div class="dj-vf"><input type="range" class="dj-vfader" data-ctl="fader" data-side="${s}" min="0" max="1" step="0.01" value="${decks[s].fader}" aria-label="Deck ${s} volume"></div></div>
      <small>Volume</small></div>`;
  const transport = (s) => `<div class="dj-tr" data-side="${s}">
      <button class="dj-btn" data-act="sync" data-side="${s}" title="Match the other deck's tempo and beat">Sync</button>
      <button class="dj-btn dj-play" data-act="play" data-side="${s}" aria-label="Play deck ${s}">${SVG.play}</button>
      <button class="dj-btn" data-act="cue" data-side="${s}" title="Paused: set the cue point here. Playing: go back to it.">Cue</button></div>`;

  function build() {
    root = document.createElement('section');
    root.id = 'dj'; root.className = 'dj'; root.hidden = true;
    root.setAttribute('aria-label', 'Loudbox DJ');
    root.innerHTML = `
      <div class="dj-head">
        <button class="dj-icon" id="dj-close" aria-label="Close Loudbox DJ" title="Close (Esc)">${SVG.close}</button>
        <img class="dj-logo" src="dj-icon.svg" alt="">
        <h2 aria-label="Loudbox DJ">loudbox<span>dj</span></h2>
        <span class="dj-status" id="dj-status" hidden><i></i><span></span></span>
        <button class="dj-toggle" id="dj-vis-toggle" role="switch" aria-checked="false" title="Show or hide visuals that move with the music"><i></i>Visuals</button>
      </div>
      <section class="dj-card dj-auto" id="dj-auto" aria-label="Auto mix"></section>
      <div class="dj-waves" hidden></div><!-- the waveform strip is gone (each deck card shows its song's waveform); kept empty and hidden because the layout rules key off it -->
      <div class="dj-vis" hidden>
        <canvas id="dj-vis-canvas" aria-hidden="true"></canvas>
        <div class="dj-vis-tools"><button class="dj-vis-btn" id="dj-vis-pop" aria-label="Open in its own window" title="Open in its own window: drag it to another screen. Close that window to bring the visuals back"><svg viewBox="0 0 24 24"><path d="M14 3h7v7h-2V6.4l-7.3 7.3-1.4-1.4L17.6 5H14zM5 5h6v2H6v11h11v-5h2v7H4V5z"/></svg></button><button class="dj-vis-btn" id="dj-vis-full" aria-label="Full screen" title="Full screen"><svg viewBox="0 0 24 24"><path class="ico-in" d="M4 4h6v2H6v4H4zm10 0h6v6h-2V6h-4zM4 14h2v4h4v2H4zm14 0h2v6h-6v-2h4z"/><path class="ico-out" d="M8 4h2v6H4V8h4zm6 0h2v4h4v2h-6zM4 14h6v6H8v-4H4zm10 0h6v2h-4v4h-2z"/></svg></button><button class="dj-vis-btn" id="dj-vis-shuffle" aria-label="Change the visuals" title="Change the visuals"><svg viewBox="0 0 24 24"><path d="M17 3l4 4-4 4V8h-2.6l-2.2 3-1.2-1.7L12.4 6H17zM3 6h4.6l8 11H17v-3l4 4-4 4v-3h-2.6l-8-11H3zm0 11h4l2.2-3 1.2 1.71-2.8 3.8-1.2-1.7L8.6 19H3z"/></svg></button></div>
      </div>
      <div class="dj-info">${SIDES.map((s) => `<div class="dj-track" data-side="${s}" data-drop="${s}">
          <canvas class="dj-cardwave" data-side="${s}" aria-hidden="true" hidden></canvas>
          <span class="dj-letter" aria-hidden="true">${s}</span>
          <div class="dj-meta"><span class="dj-name" data-f="name">Empty deck</span><span class="dj-artist" data-f="artist">Drag a song here, or press Load a song</span></div>
          <div class="dj-read">
            <div class="dj-ro dj-ro-bpm"><b data-f="bpm"></b><small data-f="bpmlabel">BPM</small></div>
            <div class="dj-ro"><b data-f="left"></b><small data-f="total"></small></div>
          </div>
          <div class="dj-seek" data-side="${s}" role="slider" tabindex="-1" aria-label="Deck ${s} position" aria-valuemin="0" aria-valuemax="0" aria-valuenow="0" title="Drag to move through the song"><i></i><b></b></div></div>`).join('')}</div>
      <div class="dj-console">
      <div class="dj-body">${deckHtml('A')}<div class="dj-mixer">${channel('A')}${channel('B')}</div>${deckHtml('B')}</div>
      <div class="dj-transport">${transport('A')}
        <div class="dj-xf"><input type="range" id="dj-xf" min="-1" max="1" step="0.01" value="${mixer.x}" aria-label="Crossfader: deck A to deck B" title="Double-click to centre"><div class="dj-xf-labels"><span>A</span><span>B</span></div></div>
        ${transport('B')}</div>
      </div>
      <aside class="dj-side">
        <section class="dj-card dj-queue" aria-labelledby="dj-side-title">
        <div class="dj-side-head"><h3 id="dj-side-title">Up next</h3><span class="dj-side-n" id="dj-side-n"></span>
          <button class="dj-mini ghost" id="dj-side-clear">Clear</button></div>
        <div class="dj-qs" id="dj-qs">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10.5 3a7.5 7.5 0 0 1 5.9 12.1l4.8 4.8-1.4 1.4-4.8-4.8A7.5 7.5 0 1 1 10.5 3zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z"/></svg>
          <input id="dj-qs-input" type="search" placeholder="Start a mix from a song" aria-label="Search for a song to start a mix from" aria-controls="dj-qs-list" autocomplete="off" spellcheck="false">
          <div class="dj-qs-list" id="dj-qs-list" role="listbox" aria-label="Songs" hidden></div>
        </div>
        <div class="dj-side-tools" id="dj-side-tools"><button class="dj-mini" data-act="add-next">Add songs…</button></div>
        <ol class="dj-next" id="dj-next" aria-label="Up next. Drag a song onto deck A or B."></ol>
        </section>
      </aside>
      <div class="dj-picker" id="dj-picker" hidden>
        <div class="dj-pk" role="dialog" aria-modal="true" aria-labelledby="dj-pk-title">
          <div class="dj-pk-head"><h3 id="dj-pk-title">Load a song</h3><button class="dj-icon" data-act="pk-close" aria-label="Close">${SVG.close}</button></div>
          <div class="dj-tabs" role="tablist">
            <button role="tab" data-tab="search">Search</button><button role="tab" data-tab="library">Library</button><button role="tab" data-tab="pc">This PC</button>
          </div>
          <div class="dj-pk-body" id="dj-pk-body"></div>
        </div>
      </div>`;
    document.body.appendChild(root);
    wire(); wireList(); renderList();
  }

  /* ---------------- controls ---------------- */
  function setKnob(el, v) {
    v = Math.max(-1, Math.min(1, Math.round(v * 100) / 100));
    el.setAttribute('aria-valuenow', v);
    el.setAttribute('aria-valuetext', `${DM.eqDb(v) > 0 ? '+' : ''}${DM.eqDb(v).toFixed(1)} dB`);
    el.style.setProperty('--v', v);
    const d = decks[el.dataset.side]; d.eq[el.dataset.band] = v; DJ.applyEq(d);
  }
  function setPitchUi(side, p) {
    DJ.setPitch(side, p);
    const inp = root.querySelector(`[data-ctl="pitch"][data-side="${side}"]`); inp.value = decks[side].pitch;
  }

  async function act(name, side) {
    const d = decks[side], e = d.engine;
    if (name === 'load') return openPicker(side);
    if (!e) return toast(`Load a song on deck ${side} first`);
    if (name === 'eject') { window.LoudboxDJAuto?.ejected(side); DJ.eject(side); setPitchUi(side, 0); return; }
    if (name === 'play') {
      if (e.playing) e.pause();
      else {
        // the crossfader shouldn't silently swallow the song you just started
        const x = d.auto == null ? DM.playXfade(mixer.x, side, !!decks[other(side)].engine?.playing) : null;
        if (typeof x === 'number') { mixer.x = x; DJ.applyGains(); toast(`Crossfader moved to deck ${side}`); }
        else if (x === 'muted') toast(`Deck ${side} is muted by the crossfader. Slide it toward ${side} to hear it.`);
        e.play();
      }
    }
    if (name === 'cue') { if (e.playing) { e.pause(); e.seek(e.cuePoint); } else { e.cuePoint = e.time; toast(`Cue point set on deck ${side}`); } }
    if (name === 'sync') { const msg = DJ.sync(side); if (msg) toast(msg); else { setPitchUi(side, d.pitch); toast(`Deck ${side} synced to deck ${other(side)}`); } }
  }

  function wire() {
    $$('#dj-close').onclick = close;
    root.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (b) {
        if (b.dataset.act === 'pk-close') return closePicker();
        if (b.dataset.act === 'add-next') return openPicker(decks.A.engine && !decks.B.engine ? 'B' : 'A');
        return act(b.dataset.act, b.dataset.side);
      }
      const tab = ev.target.closest('[data-tab]'); if (tab) { pickTab = tab.dataset.tab; renderPicker(); return; }
      if (ev.target.id === 'dj-picker') closePicker(); // click outside the dialog
    });
    root.addEventListener('input', (ev) => {
      const t = ev.target;
      if (t.dataset.ctl === 'pitch') DJ.setPitch(t.dataset.side, Number(t.value));
      if (t.dataset.ctl === 'fader') { decks[t.dataset.side].fader = Number(t.value); DJ.applyGains(); }
      if (t.id === 'dj-xf') { mixer.x = Number(t.value); DJ.applyGains(); }
    });
    root.addEventListener('dblclick', (ev) => {
      const t = ev.target;
      if (t.dataset.ctl === 'pitch') setPitchUi(t.dataset.side, 0);
      if (t.id === 'dj-xf') { t.value = 0; mixer.x = 0; DJ.applyGains(); }
      const k = t.closest('.dj-knob'); if (k) setKnob(k, 0);
    });
    // knobs: drag up/down, arrow keys
    root.querySelectorAll('.dj-knob').forEach((k) => {
      setKnob(k, 0);
      k.addEventListener('pointerdown', (ev) => {
        k.setPointerCapture(ev.pointerId);
        const y0 = ev.clientY, v0 = Number(k.getAttribute('aria-valuenow'));
        const move = (e2) => setKnob(k, v0 + (y0 - e2.clientY) / 120);
        const up = () => { k.removeEventListener('pointermove', move); k.removeEventListener('pointerup', up); };
        k.addEventListener('pointermove', move); k.addEventListener('pointerup', up);
      });
      k.addEventListener('keydown', (ev) => {
        const step = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[ev.key];
        if (step) { ev.preventDefault(); setKnob(k, Number(k.getAttribute('aria-valuenow')) + step); }
      });
    });
    // platters: drag to nudge a PC song forwards or back
    SIDES.forEach((s) => {
      const p = field(s, 'platter');
      p.addEventListener('pointerdown', (ev) => {
        const e = decks[s].engine; if (e?.kind !== 'local') return;
        p.setPointerCapture(ev.pointerId); let x = ev.clientX;
        const move = (e2) => { e.seek(e.time + (e2.clientX - x) * 0.004); x = e2.clientX; };
        const up = () => { p.removeEventListener('pointermove', move); p.removeEventListener('pointerup', up); };
        p.addEventListener('pointermove', move); p.addEventListener('pointerup', up);
      });
      // position line: drag the dial, or click the line, to move through the song; arrow keys step 5 seconds
      const sk = root.querySelector(`.dj-seek[data-side="${s}"]`);
      let lastSeek = 0;
      const at = (ev) => { const r = sk.getBoundingClientRect(); return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)); };
      const go = (p, now) => {
        const e = decks[s].engine; if (!e?.duration) return;
        sk.style.setProperty('--p', p);
        // a YouTube player falls behind if asked to jump on every mouse move, so moves are spaced out; the release always lands
        if (now || e.kind === 'local' || performance.now() - lastSeek > 150) { e.seek(p * e.duration); lastSeek = performance.now(); }
      };
      sk.addEventListener('pointerdown', (ev) => {
        if (!decks[s].engine?.duration || ev.button !== 0) return;
        ev.preventDefault(); sk.setPointerCapture(ev.pointerId); seeking[s] = true; sk.classList.add('is-drag'); go(at(ev));
      });
      sk.addEventListener('pointermove', (ev) => { if (seeking[s]) go(at(ev)); });
      const end = (ev) => { if (!seeking[s]) return; go(at(ev), true); seeking[s] = false; sk.classList.remove('is-drag'); };
      sk.addEventListener('pointerup', end); sk.addEventListener('pointercancel', () => { seeking[s] = false; sk.classList.remove('is-drag'); });
      sk.addEventListener('keydown', (ev) => {
        const e = decks[s].engine; if (!e?.duration) return;
        const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[ev.key];
        const to = ev.key === 'Home' ? 0 : ev.key === 'End' ? e.duration - 1 : step != null ? e.time + step : null;
        if (to == null) return;
        ev.preventDefault(); e.seek(Math.max(0, Math.min(e.duration - 0.5, to)));
      });
    });
    window.addEventListener('resize', () => { if (isOpen) sizeCanvases(); });
    // while the DJ screen is open, the normal player's shortcuts are off; Esc closes
    window.addEventListener('keydown', (ev) => {
      if (!isOpen) return;
      if (ev.key === 'Escape' && document.fullscreenElement) return;
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); return $$('#dj-picker').hidden ? close() : closePicker(); }
    }, true);
    // the normal player's shortcuts (handled on window/document) are off while this screen is open;
    // keys inside the screen still reach its own controls first
    root.addEventListener('keydown', (ev) => { if (!/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) ev.stopPropagation(); });
    document.addEventListener('keydown', (ev) => { if (isOpen && !ev.target.closest?.('.titlebar, #dj') && !/^(INPUT|TEXTAREA|SELECT)$/.test(ev.target.tagName)) ev.stopImmediatePropagation(); }, true);
  }

  /* ---------------- song picker ---------------- */
  function openPicker(side) {
    pickSide = side;
    $$('#dj-pk-title').textContent = `Load a song on deck ${side}`;
    $$('#dj-picker').hidden = false;
    renderPicker();
  }
  function closePicker() { $$('#dj-picker').hidden = true; }

  const row = (attrs, title, sub, extra = '') => `<div class="dj-row" ${attrs}>
      <div class="dj-row-t"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</div>${extra}
      <button class="dj-mini" data-to="A">Deck A</button><button class="dj-mini" data-to="B">Deck B</button>
      <button class="dj-mini ghost" data-to="next" title="Add to the auto mix list">Add to auto mix</button></div>`;
  const songSub = (id) => [meta(id).author, bpmText(id)].filter(Boolean).join(', ');

  async function renderPicker() {
    root.querySelectorAll('[data-tab]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === pickTab)));
    const body = $$('#dj-pk-body');
    if (pickTab === 'search') {
      body.innerHTML = `<form class="dj-search" id="dj-search"><input type="search" placeholder="Search songs or artists" aria-label="Search songs or artists" value="${esc(body.dataset.q || '')}"><button class="dj-mini">Search</button></form><div class="dj-list" id="dj-results">${body.dataset.q ? '' : '<p class="dj-empty">Search YouTube for a song to load on a deck.</p>'}</div>`;
      const form = $$('#dj-search', body);
      form.onsubmit = async (ev) => {
        ev.preventDefault();
        const q = form.querySelector('input').value.trim(); if (!q) return;
        body.dataset.q = q;
        const out = $$('#dj-results', body); out.innerHTML = '<p class="dj-empty">Searching…</p>';
        try {
          const r = await (await fetch('/api/search?q=' + encodeURIComponent(q))).json();
          if (!Array.isArray(r) || !r.length) { out.innerHTML = '<p class="dj-empty">No songs found. Try other words.</p>'; return; }
          r.forEach((x) => { if (!state.songs[x.id]) cache[x.id] = x; });
          out.innerHTML = r.map((x) => row(`data-kind="yt" data-id="${x.id}"`, x.title, songSub(x.id))).join('');
        } catch { out.innerHTML = '<p class="dj-empty">Search didn’t work. Check your internet connection.</p>'; }
      };
      if (body.dataset.q) form.requestSubmit();
      setTimeout(() => form.querySelector('input').focus(), 0);
    } else if (pickTab === 'library') {
      const songs = Object.values(state.songs).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      body.innerHTML = `<div class="dj-list">${songs.length ? songs.map((x) => row(`data-kind="yt" data-id="${x.id}"`, x.title, songSub(x.id))).join('') : '<p class="dj-empty">Your library is empty. Save songs with the + button to see them here.</p>'}</div>`;
    } else {
      const desktop = !!window.loudboxDJ;
      const items = desktop ? await window.loudboxDJ.list() : sessionFiles;
      body.innerHTML = `<div class="dj-pc-add">${desktop
        ? '<button class="dj-mini" id="dj-add-files">Add songs from this PC…</button><small>MP3, WAV, FLAC, M4A, AAC, OGG or Opus</small>' + (items.length ? '<button class="dj-mini dj-pc-all" id="dj-pc-all" title="Add every song in this list to Up next">Add all to auto mix</button><button class="dj-mini ghost dj-pc-clear" id="dj-pc-clear" title="Empty this list (the files stay on your PC)">Clear all</button>' : '')
        : '<label class="dj-mini">Choose songs from this PC…<input type="file" id="dj-file" accept="audio/*,.flac,.opus" multiple hidden></label><small>In the browser version, chosen songs are kept until you close the page.</small>' + (items.length ? '<button class="dj-mini dj-pc-all" id="dj-pc-all" title="Add every song in this list to Up next">Add all to auto mix</button><button class="dj-mini ghost dj-pc-clear" id="dj-pc-clear" title="Empty this list">Clear all</button>' : '')}</div>
        <div class="dj-list">${items.length ? items.map((x, i) => desktop
          ? row(`data-kind="pc" data-path="${esc(x.path)}"`, x.name, [bpmText('local:' + x.path), x.path].filter(Boolean).join(', '),
            `<button class="dj-mini ghost" data-remove="${esc(x.path)}" title="Remove from this list (the file stays on your PC)">Remove</button>`)
          : row(`data-kind="file" data-i="${i}"`, x.name.replace(/\.[^.]+$/, ''), '')).join('')
          : '<p class="dj-empty">No songs from this PC yet. Add some to load them on a deck.</p>'}</div>`;
      const add = $$('#dj-add-files', body);
      if (add) add.onclick = async () => { const got = await window.loudboxDJ.pick(); if (got.length) toast(`Added ${got.length} song${got.length > 1 ? 's' : ''}`); renderPicker(); };
      const all = $$('#dj-pc-all', body);
      if (all) all.onclick = () => {
        // every song in the list goes to Up next, in list order; songs already there aren't added twice
        const have = new Set(upNext.map((e) => e.kind === 'pc' ? 'pc:' + e.item.path.toLowerCase() : e.kind === 'file' ? e.file : e.kind + ':' + e.id));
        let n = 0;
        items.forEach((x) => {
          const e = desktop ? { kind: 'pc', item: { path: x.path, name: x.name } } : { kind: 'file', file: x };
          const k = desktop ? 'pc:' + x.path.toLowerCase() : x;
          if (have.has(k)) return;
          have.add(k); upNext.push(e); n++;
        });
        toast(n ? `Added ${n} song${n > 1 ? 's' : ''} to auto mix` : 'All these songs are already in Up next');
        window.LoudboxDJAuto?.render(); renderList();
      };
      const clr = $$('#dj-pc-clear', body);
      if (clr) clr.onclick = async () => {
        const n = items.length;
        if (!confirm(`Remove all ${n} song${n > 1 ? 's' : ''} from this list? The files stay on your PC.`)) return;
        if (desktop) await window.loudboxDJ.clear(); else sessionFiles.length = 0;
        toast(`Cleared ${n} song${n > 1 ? 's' : ''} from the list`);
        renderPicker();
      };
      const fileIn = $$('#dj-file', body);
      if (fileIn) fileIn.onchange = () => { sessionFiles.push(...fileIn.files); renderPicker(); };
    }
    body.onclick = (ev) => {
      const rm = ev.target.closest('[data-remove]');
      if (rm) { window.loudboxDJ.remove(rm.dataset.remove).then(renderPicker); return; }
      const b = ev.target.closest('[data-to]'); if (!b) return;
      const entry = entryFromRow(b.closest('.dj-row'));
      if (b.dataset.to === 'next') { upNext.push(entry); toast('Added to auto mix'); window.LoudboxDJAuto?.render(); return; }
      closePicker();
      loadEntry(b.dataset.to, entry);
    };
  }
  function entryFromRow(r) {
    if (r.dataset.kind === 'yt') return { kind: 'yt', id: r.dataset.id };
    if (r.dataset.kind === 'pc') return { kind: 'pc', item: { path: r.dataset.path, name: r.querySelector('b').textContent } };
    return { kind: 'file', file: sessionFiles[Number(r.dataset.i)] };
  }
  // load a song (from any source) on a deck
  async function loadEntry(side, entry) {
    const btn = root.querySelector(`.dj-load[data-side="${side}"]`);
    btn.textContent = 'Loading…'; btn.disabled = true;
    const ytBox = () => field(side, 'video');
    try {
      if (entry.kind === 'yt') await DJ.loadYouTube(side, entry.id, ytBox);
      else if (entry.kind === 'pc') await DJ.loadLocal(side, entry.item, ytBox);
      else await DJ.loadFile(side, entry.file, ytBox);
      setPitchUi(side, 0);
      return true;
    } catch (e) {
      toast(e.message || 'Can’t load that song');
      if (/not found/i.test(e.message || '') && !$$('#dj-picker').hidden) renderPicker();
      return false;
    } finally { btn.disabled = false; btn.textContent = 'Load a song'; }
  }

  /* ---------------- Up next list (drag onto a deck, or up and down to reorder) ---------------- */
  const DRAG = 'application/x-loudbox-next';
  const entryTitle = (e) => (e.kind === 'yt' ? meta(e.id).title : e.kind === 'pc' ? e.item.name : e.file.name.replace(/\.[^.]+$/, ''));
  const entryBpm = (e) => (e.kind === 'yt' ? knownBpm(e.id) : e.kind === 'pc' ? state.tempo['local:' + e.item.path]?.bpm ?? null : null);
  function renderList() {
    if (!root) return;
    const n = upNext.length, ol = $$('#dj-next');
    $$('#dj-side-n').textContent = n ? n + (n > 1 ? ' songs' : ' song') : '';
    $$('#dj-side-clear').hidden = !n;
    ol.innerHTML = n ? upNext.map((e, i) => {
      const bpm = entryBpm(e);
      const sub = [e.kind === 'yt' ? 'YouTube' : 'This PC', bpm ? Math.round(bpm) + ' BPM' : ''].filter(Boolean).join(', ');
      return '<li class="dj-nx" draggable="true" data-i="' + i + '" title="Drag onto deck A or B">'
        + '<span class="dj-grip" aria-hidden="true"></span>'
        + '<div class="dj-row-t"><b>' + esc(entryTitle(e)) + '</b><small>' + esc(sub) + '</small></div>'
        + '<button class="dj-mini dj-to" data-load="A" aria-label="Load on deck A">A</button>'
        + '<button class="dj-mini dj-to" data-load="B" aria-label="Load on deck B">B</button>'
        + '<button class="dj-x" data-del aria-label="Remove from Up next">' + SVG.close + '</button></li>';
    }).join('') : '<li class="dj-empty">No songs yet. Press <b>Fill with similar songs</b>, or <b>Add songs…</b>. Then drag a song onto deck A or B, or let auto mix play them from the top.</li>';
  }
  const listChanged = () => { window.LoudboxDJAuto?.render(); renderList(); };
  function takeEntry(i, side) {
    const [entry] = upNext.splice(i, 1); if (!entry) return;
    listChanged();
    loadEntry(side, entry);
  }
  // search above Up next: pick a song and auto mix starts from it, with songs like it after
  function wireQuickSearch() {
    const box = $$('#dj-qs'), input = $$('#dj-qs-input'), list = $$('#dj-qs-list');
    let timer = 0, seq = 0, results = [];
    const hide = () => { list.hidden = true; };
    const show = (html) => { list.innerHTML = html; list.hidden = false; };
    const pick = (id) => {
      if (!id) return;
      input.value = ''; hide(); results = [];
      toast('Starting a mix from ' + (cache[id]?.title || state.songs[id]?.title || 'this song'));
      window.LoudboxDJAuto?.startFrom(id);
    };
    async function search(q) {
      const my = ++seq;
      show('<p class="dj-empty">Searching…</p>');
      try {
        const r = await (await fetch('/api/search?q=' + encodeURIComponent(q))).json();
        if (my !== seq) return;
        if (!Array.isArray(r) || !r.length) { show('<p class="dj-empty">No songs found. Try other words.</p>'); return; }
        r.forEach((x) => { if (!state.songs[x.id]) cache[x.id] = x; });
        results = r.slice(0, 6);
        show(results.map((x) => '<button class="dj-qs-item" role="option" data-id="' + x.id + '"><b>' + esc(x.title) + '</b><small>' + esc((x.author || 'YouTube') + (x.duration ? ', ' + x.duration : '')) + '</small></button>').join(''));
      } catch { if (my === seq) show('<p class="dj-empty">Search didn’t work. Check your internet connection.</p>'); }
    }
    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length < 2) { seq++; hide(); return; }
      timer = setTimeout(() => search(q), 350);
    });
    input.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') { ev.stopPropagation(); if (!list.hidden) hide(); else input.blur(); }
      else if (ev.key === 'Enter') { ev.preventDefault(); if (results[0]) pick(results[0].id); else if (input.value.trim().length > 1) { clearTimeout(timer); search(input.value.trim()); } }
      else if (ev.key === 'ArrowDown' && !list.hidden) { ev.preventDefault(); list.querySelector('.dj-qs-item')?.focus(); }
    });
    list.addEventListener('keydown', (ev) => {
      const items = [...list.querySelectorAll('.dj-qs-item')], i = items.indexOf(document.activeElement);
      if (ev.key === 'ArrowDown') { ev.preventDefault(); items[Math.min(i + 1, items.length - 1)]?.focus(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); (i > 0 ? items[i - 1] : input).focus(); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); hide(); input.focus(); }
    });
    list.addEventListener('click', (ev) => pick(ev.target.closest('.dj-qs-item')?.dataset.id));
    input.addEventListener('focus', () => { if (results.length && input.value.trim()) list.hidden = false; });
    document.addEventListener('pointerdown', (ev) => { if (!box.contains(ev.target)) hide(); });
  }
  function wireList() {
    wireQuickSearch();
    const ol = $$('#dj-next');
    $$('#dj-side-clear').onclick = () => { upNext.length = 0; listChanged(); };
    ol.addEventListener('click', (ev) => {
      const li = ev.target.closest('.dj-nx'); if (!li) return;
      const i = Number(li.dataset.i), b = ev.target.closest('[data-load]');
      if (b) return takeEntry(i, b.dataset.load);
      if (ev.target.closest('[data-del]')) { upNext.splice(i, 1); listChanged(); }
    });
    ol.addEventListener('dragstart', (ev) => {
      const li = ev.target.closest('.dj-nx'); if (!li) return;
      ev.dataTransfer.setData(DRAG, li.dataset.i); ev.dataTransfer.effectAllowed = 'move';
      li.classList.add('dragging'); root.classList.add('dj-dragging');
    });
    const clear = () => {
      root.classList.remove('dj-dragging');
      root.querySelectorAll('.drop-on, .dragging, .drop-before').forEach((el) => el.classList.remove('drop-on', 'dragging', 'drop-before'));
    };
    ol.addEventListener('dragend', clear);
    root.addEventListener('dragover', (ev) => {
      if (!ev.dataTransfer.types.includes(DRAG)) return;
      const zone = ev.target.closest('[data-drop]'), row = ev.target.closest('.dj-nx');
      if (!zone && !row) return;
      ev.preventDefault(); ev.dataTransfer.dropEffect = 'move';
      root.querySelectorAll('.drop-on, .drop-before').forEach((el) => el.classList.remove('drop-on', 'drop-before'));
      if (zone) root.querySelectorAll('[data-drop="' + zone.dataset.drop + '"]').forEach((el) => el.classList.add('drop-on'));
      else row.classList.add('drop-before');
    });
    root.addEventListener('drop', (ev) => {
      if (!ev.dataTransfer.types.includes(DRAG)) return;
      ev.preventDefault();
      const i = Number(ev.dataTransfer.getData(DRAG)), zone = ev.target.closest('[data-drop]'), row = ev.target.closest('.dj-nx');
      clear();
      if (zone) return takeEntry(i, zone.dataset.drop);
      if (row) { // move the song to just before the row it was dropped on
        const to = Number(row.dataset.i); if (to === i) return;
        const [e] = upNext.splice(i, 1); upNext.splice(to > i ? to - 1 : to, 0, e);
        listChanged();
      }
    });
  }

  /* ---------------- drawing ---------------- */
  const dpr = () => window.devicePixelRatio || 1;
  const seeking = { A: false, B: false };
  function sizeCanvases() {
    root.querySelectorAll('canvas').forEach((c) => { c.width = Math.max(1, Math.round(c.clientWidth * dpr())); c.height = Math.max(1, Math.round(c.clientHeight * dpr())); });
  }
  const css = (name) => getComputedStyle(root).getPropertyValue(name).trim();

  function splitTitle(t) {
    const clean = String(t || '').replace(/\s*[([][^)\]]*\b(official|lyrics?|video|audio|visuali[sz]er|4k|hd|hq|mv|clip)\b[^)\]]*[)\]]/gi, '').trim();
    const m = clean.match(/^(.+?)\s+[-–—]\s+(.+)$/);
    return m ? { artist: m[1].trim(), song: m[2].trim() } : { artist: '', song: clean || String(t || '') };
  }
  // the song's waveform, faint behind its deck card (songs from this PC only: YouTube keeps its sound to itself)
  function drawCardWave(c, d, color) {
    const e = d.engine, show = !!(e && e.kind === 'local' && e.peaks && e.duration);
    if (c.hidden === show) c.hidden = !show;
    if (!show) return;
    const w = Math.max(1, Math.round(c.clientWidth * dpr())), h = Math.max(1, Math.round(c.clientHeight * dpr()));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d'), step = 3 * dpr(), n = Math.floor(w / step);
    if (e._cwN !== n || e._cwFor !== e.peaks) {
      const per = e.peaks.length / n; e._cw = new Float32Array(n);
      for (let x = 0; x < n; x++) { let m = 0; for (let i = Math.floor(x * per); i < Math.floor((x + 1) * per); i++) if (e.peaks[i] > m) m = e.peaks[i]; e._cw[x] = m; }
      e._cwN = n; e._cwFor = e.peaks;
    }
    g.clearRect(0, 0, w, h); g.fillStyle = color;
    const played = (e.time / e.duration) * n, bw = Math.max(1, step - 1 * dpr());
    for (let x = 0; x < n; x++) {
      const bh = Math.max(1 * dpr(), Math.min(1, e._cw[x]) * h * 0.8);
      g.globalAlpha = x < played ? 0.22 : 0.09; // faint, so the words on the card stay easy to read
      g.fillRect(x * step, (h - bh) / 2, bw, bh);
    }
    g.globalAlpha = 1;
  }
  const mmss = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function frame() {
    if (!isOpen) return;
    for (const s of SIDES) {
      const d = decks[s], e = d.engine, color = css(s === 'A' ? '--deck-a' : '--deck-b');
      drawCardWave(root.querySelector(`.dj-cardwave[data-side="${s}"]`), d, color);
      const parts = e ? splitTitle(d.title) : null;
      const nameEl = field(s, 'name'), name = parts ? parts.song : 'Empty deck';
      if (nameEl.textContent !== name) { nameEl.textContent = name; nameEl.title = e ? d.title : ''; } // full title on hover
      const where = e ? (e.kind === 'yt' ? 'YouTube' : 'this PC') : '';
      const artist = !e ? 'Drag a song here, or press Load a song' : parts.artist ? `${parts.artist}, from ${where}` : `From ${where}`;
      if (field(s, 'artist').textContent !== artist) field(s, 'artist').textContent = artist;
      const bpm = e?.bpm ? e.bpm * (e.kind === 'local' ? e.rate : 1) : null;
      const bpmEl = field(s, 'bpm');
      bpmEl.textContent = bpm ? bpm.toFixed(1) : '–';
      field(s, 'bpmlabel').textContent = bpm ? 'BPM' : 'BPM unknown';
      bpmEl.classList.toggle('is-unknown', !bpm);
      field(s, 'left').textContent = e?.duration ? `−${mmss(e.duration - e.time)}` : '–';
      field(s, 'total').textContent = e?.duration ? `of ${mmss(e.duration)}` : '';
      const sk = root.querySelector(`.dj-seek[data-side="${s}"]`), dur = e?.duration || 0;
      if (!seeking[s]) sk.style.setProperty('--p', dur ? Math.min(1, e.time / dur) : 0);
      sk.tabIndex = dur ? 0 : -1;
      sk.setAttribute('aria-valuemax', String(Math.round(dur))); sk.setAttribute('aria-valuenow', String(Math.round(e?.time || 0)));
      sk.setAttribute('aria-valuetext', dur ? `${mmss(e.time)} of ${mmss(dur)}` : 'No song');
      const card = root.querySelector(`.dj-track[data-side="${s}"]`);
      card.classList.toggle('is-playing', !!e?.playing); card.classList.toggle('is-empty', !e);
      field(s, 'eject').hidden = !e;
      field(s, 'pitchv').textContent = `${d.pitch >= 0 ? '+' : '−'}${Math.abs(d.pitch * DM.PITCH_RANGE * 100).toFixed(1)}%`;
      const yt = e?.kind === 'yt';
      field(s, 'video').hidden = !yt; field(s, 'platter').hidden = yt;
      root.querySelector(`.dj-deck[data-side="${s}"]`).classList.toggle('is-yt', yt);
      root.querySelectorAll(`[data-side="${s}"][data-ctl="pitch"], .dj-knob[data-side="${s}"], [data-act="sync"][data-side="${s}"]`).forEach((el) => {
        el.toggleAttribute('disabled', yt); el.classList.toggle('off', yt);
        // say why: YouTube's player only changes speed in 5% jumps and keeps its sound to itself
        if (yt && !el.dataset.tip) { el.dataset.tip = el.title || ' '; el.title = 'Not available for YouTube songs: YouTube\'s player doesn\'t allow fine tempo or EQ. Volume and the crossfader work.'; }
        else if (!yt && el.dataset.tip) { el.title = el.dataset.tip.trim(); delete el.dataset.tip; }
        if (el.classList.contains('dj-knob')) el.tabIndex = yt ? -1 : 0;
      });
      if (!yt && e) field(s, 'platter').style.setProperty('--turn', `${(e.time * 200) % 360}deg`); // 33⅓ rpm
      const lvl = e?.level?.(); field(s, 'meter').style.setProperty('--lvl', lvl == null ? 0 : Math.min(1, lvl * 2.2));
      const play = root.querySelector(`[data-act="play"][data-side="${s}"]`), on = !!e?.playing;
      if (play.dataset.on !== String(on)) { play.dataset.on = String(on); play.innerHTML = on ? SVG.pause : SVG.play; play.setAttribute('aria-label', `${on ? 'Pause' : 'Play'} deck ${s}`); }
    }
    const xf = $$('#dj-xf'); if (Number(xf.value) !== mixer.x && document.activeElement !== xf) xf.value = mixer.x;
    raf = requestAnimationFrame(frame);
  }

  /* ---------------- open / close ---------------- */
  function open() {
    if (!root) build();
    if (typeof finishBlend === 'function') finishBlend();
    if (typeof player !== 'undefined' && player && isPlaying) player.pauseVideo(); // the DJ screen takes over the speakers
    closeMenu?.();
    root.hidden = false; isOpen = true;
    document.body.classList.add('dj-open');
    document.querySelectorAll('.nav-dj').forEach((b) => b.setAttribute('aria-pressed', 'true'));
    DJ.audio();
    sizeCanvases();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
    window.LoudboxDJAuto?.render();
    $$('#dj-close').focus();
  }
  function close() {
    if (!root || !isOpen) return;
    window.LoudboxDJAuto?.stop();
    DJ.stopAll();
    closePicker();
    root.hidden = true; isOpen = false;
    document.body.classList.remove('dj-open');
    document.querySelectorAll('.nav-dj').forEach((b) => b.setAttribute('aria-pressed', 'false'));
    cancelAnimationFrame(raf);
    [...document.querySelectorAll('.nav-dj')].find((b) => b.offsetParent)?.focus(); // the one showing: side menu, or the bottom menu on narrow windows
  }
  const toggle = () => (isOpen ? close() : open());

  const refreshPitch = (side) => { root.querySelector(`[data-ctl="pitch"][data-side="${side}"]`).value = decks[side].pitch; };
  /* ---------------- phone remote while the DJ is open ----------------
     The phone shows the deck you hear (see LoudboxDJMath.remoteLead) and its buttons drive the decks. */
  const held = new Set(); // decks the phone paused, so Play resumes the same ones
  const asSong = (e) => (e.kind === 'yt' ? { id: e.id, title: meta(e.id).title, author: meta(e.id).author }
    : { id: null, title: entryTitle(e), author: 'From this PC' });
  function lead() {
    const A = window.LoudboxDJAuto?.state;
    const info = (d) => ({ loaded: !!d.engine, playing: !!d.engine?.playing });
    const side = DM.remoteLead({ live: A?.on ? A.live : null, x: mixer.x, A: info(decks.A), B: info(decks.B) });
    return side ? decks[side] : null;
  }
  function remoteState() {
    const d = lead(), e = d?.engine;
    return {
      dj: true,
      song: e ? (e.kind === 'yt' ? asSong({ kind: 'yt', id: d.key }) : { id: null, title: d.title, author: 'From this PC' }) : null,
      playing: !!(decks.A.engine?.playing || decks.B.engine?.playing),
      t: e ? e.time : 0,
      dur: e ? e.duration : 0,
      volume: Math.round(mixer.master * 100),
      upNext: upNext.slice(0, 20).map(asSong),
    };
  }
  function playSide(side) {
    const d = decks[side];
    if (!d.engine || d.engine.playing) return;
    if (d.auto == null) {
      const x = DM.playXfade(mixer.x, side, !!decks[other(side)].engine?.playing);
      if (typeof x === 'number') { mixer.x = x; DJ.applyGains(); }
    }
    d.engine.play();
  }
  function remotePlay() {
    const back = [...held].filter((s) => decks[s].engine); held.clear();
    if (back.length) return back.forEach(playSide);
    const d = lead();
    if (d) return playSide(d.side);
    if (upNext.length) window.LoudboxDJAuto?.start(true);
  }
  function remotePause() {
    held.clear();
    for (const d of Object.values(decks)) if (d.engine?.playing) { held.add(d.side); d.engine.pause(); }
  }
  const listsChanged = () => { window.LoudboxDJAuto?.render(); renderList(); };
  function remoteCommand(c) {
    const anyPlaying = decks.A.engine?.playing || decks.B.engine?.playing;
    switch (c.type) {
      case 'toggle': return anyPlaying ? remotePause() : remotePlay();
      case 'play': return anyPlaying ? undefined : remotePlay();
      case 'pause': return remotePause();
      case 'next': held.clear(); return window.LoudboxDJAuto?.mixNow().then((ok) => { if (!ok) toast('Up next is empty'); });
      case 'prev': { const d = lead(); return d?.engine?.seek(0); }
      case 'seek': { const d = lead(); return d?.engine?.seek(c.t); }
      case 'volume': mixer.master = c.v / 100; return DJ.applyGains();
      case 'playNow': held.clear(); upNext.unshift({ kind: 'yt', id: c.song.id }); listsChanged(); return window.LoudboxDJAuto?.mixNow();
      case 'playNext': upNext.unshift({ kind: 'yt', id: c.song.id }); return listsChanged();
      case 'addToQueue': upNext.push({ kind: 'yt', id: c.song.id }); return listsChanged();
    }
  }

  window.LoudboxDJUI = { open, close, toggle, loadEntry, upNext, refreshPitch, renderList, remote: { state: remoteState, command: remoteCommand }, get isOpen() { return isOpen; }, get root() { return root; } };
  document.querySelectorAll('.nav-dj').forEach((b) => b.addEventListener('click', toggle));
})();
