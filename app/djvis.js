/* Loudbox DJ screen: visuals that move with the music.
   Sound comes from the PC-song decks directly; for YouTube songs the Windows app listens to the PC's
   sound output (analysed live, never stored), and the browser version pulses on the song's tempo. */
(function () {
  const DJ = window.LoudboxDJ, UI = window.LoudboxDJUI;
  const { decks, mixer } = DJ;
  const BANDS = 48;
  const MODES = ['bars', 'rings', 'particles', 'ribbons', 'tunnel', 'stars', 'hills', 'blocks'];
  const NAMES = { bars: 'Bars', rings: 'Rings', particles: 'Sparks', ribbons: 'Ribbons', tunnel: 'Tunnel', stars: 'Stars', hills: 'Hills', blocks: 'Blocks' };
  // the style picked on the left: 'auto' changes it every 20 to 30 seconds
  let choice = localStorage.getItem('loudbox-dj-vis-style') || 'auto';
  if (choice !== 'auto' && !MODES.includes(choice)) choice = 'auto';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visOn = localStorage.getItem('loudbox-dj-vis') ? localStorage.getItem('loudbox-dj-vis') === 'on' : !reduced;
  let pop = null, inlineCanvas = null, box = null; // pop: the visuals' own window, when they are open in one
  let wired = false, canvas = null, g = null, mode = choice === 'auto' ? MODES[Math.floor(Math.random() * MODES.length)] : choice, nextSwitch = 0;
  let lastNow = 0, tunnelPos = 0;
  const stars = [], peaks = new Float32Array(BANDS);
  const bands = new Float32Array(BANDS), bins = new Uint8Array(1024);
  let bassAvg = 0.1, lastKick = 0, kick = 0;
  const particles = [], rings = [];
  const noise = new Float32Array(BANDS).map(() => Math.random());

  /* ---------------- listening to the PC's sound (Windows app, for YouTube decks) ---------------- */
  let loop = null, loopStarting = false, loopFailed = false, loopIdleSince = 0;
  async function startLoop() {
    if (loop || loopStarting || loopFailed || !window.loudboxWin) return;
    loopStarting = true;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      stream.getVideoTracks().forEach((t) => t.stop());
      if (!stream.getAudioTracks().length) { stream.getTracks().forEach((t) => t.stop()); loopFailed = true; return; }
      const ctx = DJ.audio(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
      an.fftSize = 2048; an.smoothingTimeConstant = 0.7; an.minDecibels = -85; an.maxDecibels = -22;
      src.connect(an); // analysed only; never sent to the speakers (that would echo)
      loop = { stream, src, an };
    } catch { loopFailed = true; } finally { loopStarting = false; }
  }
  function stopLoop() {
    if (!loop) return;
    try { loop.src.disconnect(); } catch {}
    loop.stream.getTracks().forEach((t) => t.stop());
    loop = null;
  }

  /* ---------------- the sound, as 48 bands from low to high ---------------- */
  // log-spaced bands over an analyser's bins (about 40 Hz to 14 kHz)
  function addBands(an, weight) {
    const n = an.frequencyBinCount, view = bins.subarray(0, n);
    an.getByteFrequencyData(view);
    const hz = an.context.sampleRate / an.fftSize;
    for (let i = 0; i < BANDS; i++) {
      const f0 = 40 * Math.pow(350, i / BANDS), f1 = 40 * Math.pow(350, (i + 1) / BANDS);
      const a = Math.max(1, Math.floor(f0 / hz)), b = Math.min(n, Math.max(a + 1, Math.ceil(f1 / hz)));
      let m = 0; for (let k = a; k < b; k++) if (view[k] > m) m = view[k];
      bands[i] = Math.max(bands[i], (m / 255) * weight);
    }
  }
  const share = (side) => { const x = (mixer.x + 1) / 2; return decks[side].fader * (side === 'A' ? Math.cos(x * Math.PI / 2) : Math.sin(x * Math.PI / 2)); };
  function listen(now) {
    bands.fill(0);
    const playing = ['A', 'B'].filter((s) => decks[s].engine?.playing);
    const ytPlaying = playing.some((s) => decks[s].engine.kind === 'yt');
    if (ytPlaying && window.loudboxWin && !loopFailed) { startLoop(); loopIdleSince = 0; }
    else if (loop && !loopIdleSince) loopIdleSince = now;
    if (loop && loopIdleSince && now - loopIdleSince > 5000) stopLoop();

    if (loop && ytPlaying) addBands(loop.an, 1);          // the PC's sound: everything that plays
    else {
      for (const s of playing) {
        const e = decks[s].engine;
        if (e.kind === 'local') addBands(e.meter, 1);        // the deck's own sound, after its volume and EQ
        else {                                               // no sound to read: pulse on the song's tempo
          const bpm = e.bpm || 120, ph = ((e.time * bpm) / 60) % 1, env = Math.exp(-ph * 5), w = Math.min(1, share(s) * 1.4);
          for (let i = 0; i < BANDS; i++) {
            noise[i] += (Math.random() - 0.5) * 0.18; noise[i] = Math.max(0.15, Math.min(1, noise[i]));
            const tilt = 1 - i / BANDS * 0.55, punch = i < 8 ? env : 0.45 + env * 0.4;
            bands[i] = Math.max(bands[i], noise[i] * tilt * punch * 0.85 * w);
          }
        }
      }
    }
    // the kick: low bands jumping above their recent level
    let bass = 0; for (let i = 0; i < 6; i++) bass += bands[i]; bass /= 6;
    bassAvg += (bass - bassAvg) * 0.04;
    kick *= 0.88;
    if (bass > 0.3 && bass > bassAvg * 1.22 && now - lastKick > 230) { lastKick = now; kick = 1; onKick(bass); }
    return bass;
  }

  /* ---------------- drawing ---------------- */
  // the band level at a fractional position (0..1), blended between neighbours so lines flow
  const bandAt = (u) => { const p = Math.max(0, Math.min(BANDS - 1.001, u * (BANDS - 1))), i = Math.floor(p), f = p - i; return bands[i] * (1 - f) + bands[i + 1] * f; };
  let colA = '#ff7a3d', colB = '#b69cff';
  const hex = (c) => { const m = c.replace('#', ''); return [0, 2, 4].map((i) => parseInt(m.length === 3 ? m[i / 2] + m[i / 2] : m.slice(i, i + 2), 16)); };
  const mix = (t) => { const a = hex(colA), b = hex(colB); return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`; };
  const deckMix = () => (mixer.x + 1) / 2; // 0 = all deck A's colour, 1 = deck B's

  function onKick(bass) {
    const W = canvas.width, H = canvas.height, c = deckMix();
    rings.push({ r: H * 0.12, a: 0.9, w: 2 + bass * 4, col: mix(Math.random() * 0.4 + c * 0.6) });
    if (mode === 'particles') {
      const x = W * (0.2 + Math.random() * 0.6), n = 18 + Math.round(bass * 30);
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2, sp = (1 + Math.random() * 4) * (W / 900);
        particles.push({ x, y: H / 2, vx: Math.cos(ang) * sp * 1.6, vy: Math.sin(ang) * sp, life: 1, r: 1 + Math.random() * 3 * (W / 1200) * 2, col: mix(Math.random()) });
      }
    }
  }

  function draw(now, bass) {
    const W = canvas.width, H = canvas.height, d = window.devicePixelRatio || 1;
    g.globalCompositeOperation = 'source-over';
    g.fillStyle = 'rgba(11,10,19,0.3)'; g.fillRect(0, 0, W, H);   // trails
    const c = deckMix(), t = now / 1000, dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0.016;
    lastNow = now;

    if (mode === 'bars') {
      const n = BANDS, bw = W / (n * 2);
      for (let i = 0; i < n; i++) {
        const h = Math.max(2 * d, bands[i] * H * 0.86), y = (H - h) / 2;
        g.fillStyle = mix(Math.min(1, c * 0.6 + (i / n) * 0.5));
        g.globalAlpha = 0.55 + bands[i] * 0.45;
        g.fillRect(W / 2 + i * bw + 1, y, bw - 2, h);
        g.fillRect(W / 2 - (i + 1) * bw + 1, y, bw - 2, h);
      }
    } else if (mode === 'rings') {
      const cx = W / 2, cy = H / 2, base = H * 0.2 + bass * H * 0.1, n = BANDS * 2;
      g.lineWidth = 3 * d; g.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const b = bands[i % BANDS], ang = (i / n) * Math.PI * 2 + t * 0.15;
        const r2 = base + 3 * d + b * H * 0.42;
        g.strokeStyle = mix((i / n + c) % 1); g.globalAlpha = 0.4 + b * 0.6;
        g.beginPath(); g.moveTo(cx + Math.cos(ang) * base, cy + Math.sin(ang) * base); g.lineTo(cx + Math.cos(ang) * r2, cy + Math.sin(ang) * r2); g.stroke();
      }
    } else if (mode === 'particles') {
      g.globalAlpha = 0.5; g.strokeStyle = mix(c); g.lineWidth = 1.5 * d; g.beginPath();
      for (let x = 0; x <= W; x += 6 * d) {
        const b = bandAt(x / W);
        const y = H / 2 + Math.sin(x / (40 * d) + t * 3) * b * H * 0.22;
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
      if (bass > 0.2 && Math.random() < bass * 0.5) onKickSpark(W, H);
    } else if (mode === 'tunnel') {
      // hexagons rushing towards you, faster on loud bass
      tunnelPos += dt * (0.18 + bass * 0.9);
      const cx = W / 2, cy = H / 2, R = Math.hypot(W, H) * 0.6, n = 12;
      for (let k = 0; k < n; k++) {
        const p = (tunnelPos + k / n) % 1, z = p * p * p, r = 4 * d + z * R, b = bands[(k * 4) % BANDS];
        const rot = t * 0.25 + (1 - p) * 1.4;
        g.strokeStyle = mix((k / n + c * 0.5) % 1); g.globalAlpha = Math.min(1, p * 1.6) * (0.35 + b * 0.65); g.lineWidth = (1 + z * 4 + b * 3) * d;
        g.beginPath();
        for (let j = 0; j <= 6; j++) { const a = rot + (j / 6) * Math.PI * 2, x = cx + Math.cos(a) * r * 1.35, y = cy + Math.sin(a) * r; j ? g.lineTo(x, y) : g.moveTo(x, y); }
        g.stroke();
      }
    } else if (mode === 'stars') {
      // flying through stars; the bass is the throttle
      while (stars.length < 240) stars.push({ x: (Math.random() - 0.5) * 2, y: (Math.random() - 0.5) * 2, z: Math.random() * 0.9 + 0.1, col: Math.random() });
      const cx = W / 2, cy = H / 2, f = Math.min(W, H) * 0.9, sp = dt * (0.12 + bass * 1.6);
      for (const st of stars) {
        const x0 = cx + (st.x / st.z) * f, y0 = cy + (st.y / st.z) * f;
        st.z -= sp;
        if (st.z <= 0.02) { st.x = (Math.random() - 0.5) * 2; st.y = (Math.random() - 0.5) * 2; st.z = 1; st.col = Math.random(); continue; }
        const x1 = cx + (st.x / st.z) * f, y1 = cy + (st.y / st.z) * f;
        if (x1 < 0 || x1 > W || y1 < 0 || y1 > H) { st.z = 1; continue; }
        g.strokeStyle = mix(st.col * 0.6 + c * 0.4); g.globalAlpha = Math.min(1, (1 - st.z) * 1.5); g.lineWidth = (1 - st.z) * 3 * d + 0.5 * d;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
    } else if (mode === 'hills') {
      // three ranges of hills scrolling past, each one a slice of the sound
      for (let k = 2; k >= 0; k--) {
        const off = t * (0.04 + (2 - k) * 0.05), base = H * (0.95 - k * 0.12);
        g.fillStyle = mix([0.15, 0.55, 0.95][k] * 0.6 + c * 0.4); g.globalAlpha = 0.28 + (2 - k) * 0.18;
        g.beginPath(); g.moveTo(0, H);
        for (let x = 0; x <= W; x += 6 * d) {
          const u = ((x / W) * 0.5 + off + k * 0.3) % 1, b = bandAt(Math.abs(u * 2 - 1) * 0.7 + k * 0.1);
          g.lineTo(x, base - (0.12 + b * 0.75) * H * (0.55 + k * 0.2) * (0.75 + 0.25 * Math.sin(x / (90 * d) + k + off * 9)));
        }
        g.lineTo(W, H); g.closePath(); g.fill();
      }
    } else if (mode === 'blocks') {
      // a wall of lights: each column is a slice of the sound, with a dot that holds the peak
      const cols = Math.max(12, Math.round(W / (26 * d))), rows = Math.max(6, Math.round(H / (14 * d))), cw = W / cols, rh = H / rows;
      for (let i = 0; i < cols; i++) {
        const u = Math.abs(i / (cols - 1) * 2 - 1), b = bandAt(u), lit = Math.round(b * rows), pi = Math.floor(u * (BANDS - 1));
        peaks[pi] = Math.max(b, peaks[pi] - dt * 0.35);
        g.fillStyle = mix(Math.min(1, u * 0.7 + c * 0.3));
        for (let r = 0; r < lit; r++) { g.globalAlpha = 0.35 + (r / rows) * 0.65; g.fillRect(i * cw + 2 * d, H - (r + 1) * rh + 2 * d, cw - 4 * d, rh - 4 * d); }
        const pr = Math.min(rows - 1, Math.round(peaks[pi] * rows));
        if (pr > lit) { g.globalAlpha = 0.9; g.fillRect(i * cw + 2 * d, H - (pr + 1) * rh + 2 * d, cw - 4 * d, rh - 4 * d); }
      }
    } else { // ribbons
      for (let k = 0; k < 3; k++) {
        g.strokeStyle = mix([0, 0.5, 1][k] * 0.7 + c * 0.3); g.globalAlpha = 0.65; g.lineWidth = (1.5 + k) * d;
        g.beginPath();
        for (let x = 0; x <= W; x += 5 * d) {
          const b = bandAt(Math.min(1, (x / W) * 0.8 + k * 0.08));
          const y = H / 2 + Math.sin(x / ((60 + k * 25) * d) + t * (1.2 + k * 0.5)) * (H * 0.08 + b * H * 0.32) * (k % 2 ? -1 : 1);
          x ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
      }
    }
    // shared: kick rings and particles (these glow: overlapping light adds up)
    g.globalCompositeOperation = 'lighter';
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.r += H * 0.025; r.a *= 0.93;
      if (r.a < 0.03) { rings.splice(i, 1); continue; }
      g.globalAlpha = r.a * (mode === 'rings' ? 1 : ['tunnel', 'stars', 'blocks', 'hills'].includes(mode) ? 0.2 : 0.45); g.strokeStyle = r.col; g.lineWidth = r.w * d;
      g.beginPath(); g.arc(W / 2, H / 2, r.r, 0, Math.PI * 2); g.stroke();
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.x += p.vx * d; p.y += p.vy * d; p.vy += 0.03 * d; p.life *= 0.965;
      if (p.life < 0.04 || p.x < 0 || p.x > W || p.y < 0 || p.y > H) { particles.splice(i, 1); continue; }
      g.globalAlpha = p.life; g.fillStyle = p.col; g.beginPath(); g.arc(p.x, p.y, p.r * d, 0, Math.PI * 2); g.fill();
    }
    if (particles.length > 600) particles.splice(0, particles.length - 600);
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  function onKickSpark(W, H) {
    particles.push({ x: Math.random() * W, y: H / 2, vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 2, life: 0.8, r: 1 + Math.random() * 1.5, col: mix(Math.random()) });
  }

  function setMode(m) { if (m === mode) return; mode = m; stars.length = 0; particles.length = 0; peaks.fill(0); if (g) { g.globalAlpha = 1; g.fillStyle = '#0b0a13'; g.fillRect(0, 0, canvas.width, canvas.height); } }
  function pick(k) {
    choice = k; localStorage.setItem('loudbox-dj-vis-style', k);
    if (k !== 'auto') setMode(k); else nextSwitch = performance.now() + 18000 + Math.random() * 14000;
    renderPicker();
  }
  function shuffle() {
    const others = MODES.filter((m) => m !== mode);
    setMode(others[Math.floor(Math.random() * others.length)]);
    if (choice !== 'auto') { choice = mode; localStorage.setItem('loudbox-dj-vis-style', mode); }
    renderPicker();
    nextSwitch = performance.now() + 18000 + Math.random() * 14000;
  }

  /* ---------------- switch, loop ---------------- */
  const ICONS = {
    auto: '<path d="M3 11c3-6 6-6 9 0s6 6 9 0" fill="none"/><path d="M20 3l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
    bars: '<path d="M4 9v6M8 6v12M12 3v18M16 6v12M20 9v6"/>',
    rings: '<circle cx="12" cy="12" r="4" fill="none"/><circle cx="12" cy="12" r="9" fill="none" opacity=".5"/>',
    particles: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    ribbons: '<path d="M2 9c4-5 8 5 12 0s6-2 8 0M2 15c4 5 8-5 12 0s6 2 8 0" fill="none"/>',
    tunnel: '<path d="M12 2l8.7 5v10L12 22l-8.7-5V7z" fill="none"/><path d="M12 8l3.5 2v4L12 16l-3.5-2v-4z" fill="none"/>',
    stars: '<path d="M12 12 4 4M12 12l8-8M12 12l-8 8M12 12l8 8M12 12V2M12 12v10" opacity=".85"/>',
    hills: '<path d="M2 19l6-9 4 5 3-3 7 7z" fill="none"/>',
    blocks: '<path d="M4 20h3v-6H4zM10.5 20h3V6h-3zM17 20h3V10h-3z" fill="none"/>',
  };
  let picker = null, applyOn = null;
  function buildPicker() {
    const card = UI.root?.querySelector('#dj-auto');
    if (!card || !card.dataset.built) return;
    picker = document.createElement('div');
    picker.className = 'dj-group dj-vispick';
    picker.innerHTML = '<div class="dj-ghead"><span class="dj-glabel" id="dj-l-vis">Visuals</span></div>'
      + '<div class="dj-tiles dj-tiles-order" role="radiogroup" aria-labelledby="dj-l-vis">'
      + ['auto', ...MODES].map((k) => '<button class="dj-tile' + (k === 'auto' ? ' dj-vis-auto' : '') + '" role="radio" data-vis="' + k + '"'
        + (k === 'auto' ? ' title="Changes style every 20 to 30 seconds"' : '') + '>'
        + '<svg class="dj-spark dj-vis-ico" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[k] + '</svg><b>' + (k === 'auto' ? 'Change by itself' : NAMES[k]) + '</b></button>').join('')
      + '</div>';
    picker.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-vis]'); if (!b) return;
      if (!visOn) { visOn = true; localStorage.setItem('loudbox-dj-vis', 'on'); applyOn?.(); }
      pick(b.dataset.vis);
    });
    const fill = card.querySelector('#dj-auto-fill');
    card.insertBefore(picker, fill && fill.parentNode === card ? fill : null);
    // the Visuals switch sits on the right of this section's heading, like the Auto mix switch
    const vt = UI.root.querySelector('#dj-vis-toggle');
    if (vt) { vt.setAttribute('aria-label', 'Visuals'); picker.querySelector('.dj-ghead').appendChild(vt); }
    picker.classList.toggle('is-off', !visOn);
    renderPicker();
  }
  function renderPicker() {
    if (!picker) return;
    picker.querySelectorAll('[data-vis]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.vis === choice)));
  }

  function wire() {
    const root = UI.root; if (!root) return false;
    canvas = inlineCanvas = root.querySelector('#dj-vis-canvas'); g = canvas.getContext('2d');
    box = root.querySelector('.dj-vis'); const sw = root.querySelector('#dj-vis-toggle');
    const cs = getComputedStyle(root);
    colA = cs.getPropertyValue('--accent').trim() || colA; colB = cs.getPropertyValue('--deck-b').trim() || colB;
    const apply = () => {
      if (!visOn) closePop();
      sw.setAttribute('aria-checked', String(visOn)); box.hidden = !visOn || !!pop;
      if (!visOn) { stopLoop(); if (document.fullscreenElement === box) document.exitFullscreen().catch(() => {}); }
      if (picker) picker.classList.toggle('is-off', !visOn);
    };
    applyOn = apply;
    sw.onclick = () => { visOn = !visOn; localStorage.setItem('loudbox-dj-vis', visOn ? 'on' : 'off'); apply(); };
    root.querySelector('#dj-vis-shuffle').onclick = shuffle;
    const fs = root.querySelector('#dj-vis-full');
    const full = () => (document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen()).catch(() => {});
    fs.onclick = full; canvas.ondblclick = full;
    root.querySelector('#dj-vis-pop').onclick = openPop;
    document.addEventListener('fullscreenchange', () => {
      const on = document.fullscreenElement === box;
      fs.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); fs.title = on ? 'Leave full screen (Esc)' : 'Full screen';
      fs.classList.toggle('is-on', on);
    });
    apply();
    return true;
  }
  /* ---------------- the visuals in their own window ---------------- */
  function openPop() {
    if (pop && !pop.closed) { pop.focus(); return; }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    const w = window.open('', 'loudbox-visuals', 'width=960,height=540');
    if (!w) return;
    pop = w;
    const doc = w.document;
    doc.title = 'Loudbox DJ visuals';
    doc.body.replaceChildren();
    // in the Windows app the window has Loudbox's own dark title bar: the logo and name, then Windows' buttons on the right
    const bar = !!window.loudboxWin;
    const css = doc.createElement('style');
    css.textContent = 'html,body{margin:0;height:100%;background:#0b0a13;overflow:hidden;color:#f1edf9}'
      + 'body{display:flex;flex-direction:column}'
      + '.hd{flex:none;height:40px;display:flex;align-items:center;gap:9px;padding:0 14px;background:#100e1a;-webkit-app-region:drag;app-region:drag;user-select:none;'
      + 'font:800 15px "Bricolage Grotesque","Segoe UI Variable Display","Segoe UI",system-ui,sans-serif;letter-spacing:-0.02em}'
      + '.hd img{width:20px;height:20px}.hd b{color:#b69cff;font-weight:inherit}.hd small{font:500 13px "Figtree","Segoe UI",system-ui,sans-serif;color:#9c93b8;letter-spacing:0;margin-left:2px}'
      + 'canvas{display:block;flex:1;min-height:0;width:100%;cursor:pointer}'
      + ':fullscreen .hd{display:none}';
    doc.head.appendChild(css);
    const fonts = doc.createElement('link'); fonts.rel = 'stylesheet';
    fonts.href = 'https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,800&family=Figtree:wght@500&display=swap';
    doc.head.appendChild(fonts);
    if (bar) {
      const hd = doc.createElement('header'); hd.className = 'hd';
      hd.innerHTML = '<img src="' + location.origin + '/dj-icon.svg" alt=""><span>loudbox<b>dj</b></span><small>Visuals</small>';
      doc.body.appendChild(hd);
    }
    const c = doc.createElement('canvas');
    c.title = 'Double-click for full screen';
    c.ondblclick = () => (doc.fullscreenElement ? doc.exitFullscreen() : doc.documentElement.requestFullscreen()).catch(() => {});
    doc.body.appendChild(c);
    canvas = c; g = c.getContext('2d'); g.fillStyle = '#0b0a13'; g.fillRect(0, 0, c.width, c.height);
    stars.length = 0; particles.length = 0;
    if (applyOn) applyOn(); // the strip in the mixer steps aside while the window is open
  }
  // back into the mixer, when that window is closed (or the visuals are switched off)
  function closePop() {
    if (!pop) return;
    const w = pop; pop = null;
    if (!w.closed) w.close();
    canvas = inlineCanvas; g = canvas.getContext('2d');
    stars.length = 0; particles.length = 0;
    if (applyOn) applyOn();
  }
  addEventListener('pagehide', () => { if (pop && !pop.closed) pop.close(); });

  function tick(now) {
    requestAnimationFrame(tick);
    if (!wired) { if (!UI.root) return; wired = wire(); }
    if (UI.isOpen && !picker) buildPicker();
    if (pop && pop.closed) closePop();
    if (!UI.isOpen || !visOn) { if (pop) closePop(); if (loop) stopLoop(); return; }
    const d = (pop ? pop.devicePixelRatio : window.devicePixelRatio) || 1, w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (!nextSwitch) nextSwitch = now + 20000;
    if (choice === 'auto' && now > nextSwitch) shuffle();
    if (!picker) buildPicker();
    draw(now, listen(now));
  }
  requestAnimationFrame(tick);

  window.LoudboxDJVis = { shuffle, pick, MODES, get choice() { return choice; }, get mode() { return mode; }, get on() { return visOn; }, get listening() { return !!loop; }, get detached() { return !!pop; }, openPop, closePop, bands };
})();
