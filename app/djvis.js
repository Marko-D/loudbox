/* Loudbox DJ screen: visuals that move with the music.
   Sound comes from the PC-song decks directly; for YouTube songs the Windows app listens to the PC's
   sound output (analysed live, never stored), and the browser version pulses on the song's tempo. */
(function () {
  const DJ = window.LoudboxDJ, UI = window.LoudboxDJUI;
  const { decks, mixer } = DJ;
  const BANDS = 48;
  const MODES = ['bars', 'rings', 'particles', 'ribbons'];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let visOn = localStorage.getItem('loudbox-dj-vis') ? localStorage.getItem('loudbox-dj-vis') === 'on' : !reduced;
  let wired = false, canvas = null, g = null, mode = MODES[Math.floor(Math.random() * MODES.length)], nextSwitch = 0;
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
    const c = deckMix(), t = now / 1000;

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
      g.globalAlpha = r.a * (mode === 'rings' ? 1 : 0.45); g.strokeStyle = r.col; g.lineWidth = r.w * d;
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

  function shuffle() {
    const others = MODES.filter((m) => m !== mode);
    mode = others[Math.floor(Math.random() * others.length)];
    nextSwitch = performance.now() + 18000 + Math.random() * 14000;
  }

  /* ---------------- switch, loop ---------------- */
  function wire() {
    const root = UI.root; if (!root) return false;
    canvas = root.querySelector('#dj-vis-canvas'); g = canvas.getContext('2d');
    const box = root.querySelector('.dj-vis'), sw = root.querySelector('#dj-vis-toggle');
    const cs = getComputedStyle(root);
    colA = cs.getPropertyValue('--accent').trim() || colA; colB = cs.getPropertyValue('--deck-b').trim() || colB;
    const apply = () => { sw.setAttribute('aria-checked', String(visOn)); box.hidden = !visOn; if (!visOn) stopLoop(); };
    sw.onclick = () => { visOn = !visOn; localStorage.setItem('loudbox-dj-vis', visOn ? 'on' : 'off'); apply(); };
    root.querySelector('#dj-vis-shuffle').onclick = shuffle;
    apply();
    return true;
  }
  function tick(now) {
    requestAnimationFrame(tick);
    if (!wired) { if (!UI.root) return; wired = wire(); }
    if (!UI.isOpen || !visOn) { if (loop) stopLoop(); return; }
    const d = window.devicePixelRatio || 1, w = Math.round(canvas.clientWidth * d), h = Math.round(canvas.clientHeight * d);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (!nextSwitch) nextSwitch = now + 20000;
    if (now > nextSwitch) shuffle();
    draw(now, listen(now));
  }
  requestAnimationFrame(tick);

  window.LoudboxDJVis = { shuffle, get mode() { return mode; }, get on() { return visOn; }, get listening() { return !!loop; }, bands };
})();
