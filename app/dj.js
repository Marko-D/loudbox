/* Loudbox DJ screen. Two decks, a mixer and auto mix.
   PC songs play through Web Audio (EQ, pitch, sync, waveform); YouTube songs play in a visible
   YouTube player on the deck (volume and crossfader only). Uses app.js globals (state, meta, toast…). */
(function () {
  const DM = window.LoudboxDJMath, MX = window.LoudboxMix;

  /* ---------------- audio graph ---------------- */
  let ctx = null, master = null;
  function audio() {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  const PEAKS_PER_SEC = 150;
  const ANALYSIS_RATE = 11025; // the waveform and beat finder need no more; a 40-minute file stays near 200 MB decoded

  // A song from this PC: <audio> → low → mid → high → volume → meter → speakers
  class LocalDeck {
    constructor() {
      const c = audio();
      this.kind = 'local';
      this.el = new Audio();
      this.el.preservesPitch = false; // pitch moves with tempo, like a turntable
      this.src = c.createMediaElementSource(this.el);
      const band = (type, freq) => { const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; if (type === 'peaking') f.Q.value = 0.9; return f; };
      this.low = band('lowshelf', 250); this.mid = band('peaking', 1000); this.high = band('highshelf', 4000);
      this.gain = c.createGain();
      this.meter = c.createAnalyser(); this.meter.fftSize = 1024;
      this.src.connect(this.low); this.low.connect(this.mid); this.mid.connect(this.high);
      this.high.connect(this.gain); this.gain.connect(this.meter); this.meter.connect(master);
      this.buf = new Float32Array(this.meter.fftSize);
      this.cuePoint = 0; this.rate = 1; this.bpm = null; this.phase = 0; this.peaks = null; this.url = null;
    }
    // Decode for the waveform and the beat grid, and check the file plays. Changes nothing on the deck:
    // a file that fails here leaves the current song playing. Analysis runs at a low sample rate to save memory.
    async prepare(bytes) {
      const decoded = await new OfflineAudioContext(1, 1, ANALYSIS_RATE).decodeAudioData(bytes.slice(0));
      const sr = decoded.sampleRate, ch0 = decoded.getChannelData(0);
      let mono = ch0;
      if (decoded.numberOfChannels > 1) {
        const ch1 = decoded.getChannelData(1); mono = new Float32Array(ch0.length);
        for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) / 2;
      }
      const peaks = DM.peaks(mono, Math.max(1, Math.round(sr / PEAKS_PER_SEC)));
      // tempo from up to 60 s in the middle of the song; the beat grid from the same stretch
      const hop = 128, a = Math.max(0, Math.floor(mono.length / 2 - 30 * sr)), b = Math.min(mono.length, a + 60 * sr);
      const env = DM.envelope(mono.subarray(a, b), hop);
      // (always measured: the file is right here, and an exact tempo is what makes sync hold)
      const on = DM.onsets(env), rough = MX.estimateBpm(Array.from(env), hop / sr);
      const bpm = rough ? DM.refineBpm(on, hop / sr, rough) : null;
      const phase = bpm ? ((a / sr) + DM.beatPhase(on, hop / sr, bpm)) % (60 / bpm) : 0;
      const url = URL.createObjectURL(new Blob([bytes]));
      const probe = new Audio();
      try { await new Promise((res, rej) => { probe.onloadedmetadata = res; probe.onerror = () => rej(new Error('cannot play')); probe.src = url; }); }
      catch (e) { URL.revokeObjectURL(url); throw e; }
      finally { probe.removeAttribute('src'); }
      return { peaks, bpm, phase, url };
    }
    // swap the prepared song in
    async commit(p, key) {
      this.pause();
      if (this.url) URL.revokeObjectURL(this.url);
      Object.assign(this, { peaks: p.peaks, bpm: p.bpm, phase: p.phase, url: p.url, cuePoint: 0 });
      if (p.bpm) { state.tempo[key] = { bpm: p.bpm, src: 'file', at: Date.now() }; save(); }
      this.el.src = p.url;
      await new Promise((res) => { this.el.onloadedmetadata = res; this.el.onerror = res; });
      this.setRate(1);
    }
    play() { audio(); return this.el.play().catch(() => {}); }
    pause() { this.el.pause(); }
    get playing() { return !this.el.paused; }
    get ended() { return this.el.ended; }
    get time() { return this.el.currentTime || 0; }
    get duration() { return Number.isFinite(this.el.duration) ? this.el.duration : 0; }
    seek(t) { this.el.currentTime = Math.max(0, Math.min(this.duration || 0, t)); }
    setRate(r) { this.rate = r; this.el.playbackRate = r; }
    setEq(name, v) { this[name].gain.value = DM.eqDb(v); }
    setGain(g) { this.gain.gain.setTargetAtTime(g, audio().currentTime, 0.02); }
    level() {
      this.meter.getFloatTimeDomainData(this.buf);
      let s = 0; for (const v of this.buf) s += v * v;
      return Math.sqrt(s / this.buf.length);
    }
    unload() { this.pause(); this.el.removeAttribute('src'); this.el.load(); if (this.url) URL.revokeObjectURL(this.url); this.url = null; this.peaks = null; }
  }

  // A YouTube song: plays in a visible YouTube player on the deck (volume only)
  class YtDeck {
    constructor(box) {
      this.kind = 'yt'; this.box = box; this.player = null; this.ready = null;
      this.cuePoint = 0; this.rate = 1; this.bpm = null; this.phase = 0; this.peaks = null;
    }
    async load(id) {
      this.bpm = knownBpm(id);
      if (!this.bpm) tempoOf(id).then((b) => { if (this.id === id) this.bpm = b; });
      this.id = id; this.cuePoint = 0; this.failed = false;
      if (typeof YT === 'undefined' || !YT.Player) throw new Error('YouTube isn’t available. Check your internet connection.');
      if (!this.player) {
        const holder = document.createElement('div'); this.box.appendChild(holder);
        this.ready = new Promise((res) => {
          this.player = new YT.Player(holder, {
            width: '100%', height: '100%',
            playerVars: { autoplay: 0, controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1, origin: location.origin },
            events: {
              onReady: () => res(),
              onStateChange: (e) => { if (e.data === 5 || e.data === 1) this.waiting?.res(); },
              onError: () => { this.failed = true; if (this.waiting) this.waiting.rej(); else toast('This YouTube song can’t be played here'); },
            },
          });
        });
      }
      await Promise.race([this.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('YouTube didn’t respond. Try again.')), 15000))]);
      try {
        await new Promise((res, rej) => {
          const timer = setTimeout(() => rej(), 10000);
          this.waiting = { res: () => { clearTimeout(timer); res(); }, rej: () => { clearTimeout(timer); rej(); } };
          this.player.cueVideoById(id);
        });
      } catch { this.failed = true; throw new Error('This YouTube song can’t be played here'); }
      finally { this.waiting = null; }
    }
    play() { this.ready?.then(() => this.player.playVideo()); }
    pause() { this.player?.pauseVideo?.(); }
    get playing() { const s = this.player?.getPlayerState?.(); return s === 1 || s === 3; }
    get ended() { return this.failed || this.player?.getPlayerState?.() === 0; }
    get time() { return this.player?.getCurrentTime?.() || 0; }
    get duration() { return this.player?.getDuration?.() || 0; }
    seek(t) { this.player?.seekTo?.(Math.max(0, t), true); }
    setRate() {} // YouTube can't change speed finely
    setEq() {}
    setGain(g) { this.player?.setVolume?.(Math.round(100 * Math.max(0, Math.min(1, g)))); }
    level() { return null; }
    unload() { try { this.player?.stopVideo(); } catch {} this.id = null; }
  }

  /* ---------------- decks and mixer ---------------- */
  const decks = {
    A: { side: 'A', engine: null, local: null, yt: null, title: '', key: '', fader: 0.9, pitch: 0, eq: { low: 0, mid: 0, high: 0 }, auto: null },
    B: { side: 'B', engine: null, local: null, yt: null, title: '', key: '', fader: 0.9, pitch: 0, eq: { low: 0, mid: 0, high: 0 }, auto: null },
  };
  const mixer = { x: -1, master: 1 }; // crossfader: -1 = A, 1 = B; master: overall volume, set from the phone remote

  function applyGains() {
    const xf = DM.xfadeGains(mixer.x);
    for (const d of Object.values(decks)) {
      if (!d.engine) continue;
      const share = d.auto != null ? d.auto : d.side === 'A' ? xf.a : xf.b; // auto mix sets its own share during a transition
      d.engine.setGain(d.fader * share * mixer.master);
    }
  }

  const BAD_FILE = 'Can’t play that file. Try an MP3, WAV, FLAC, M4A or OGG.';
  // put a prepared PC song on a deck (nothing changes on the deck until the file is known to play)
  async function useLocal(d, bytes, key, title, ytBox) {
    const eng = d.local ||= new LocalDeck();
    let p;
    try { p = await eng.prepare(bytes); } catch { throw new Error(BAD_FILE); }
    if (d.engine && d.engine !== eng) d.engine.pause();
    d.engine = eng;
    await eng.commit(p, key);
    Object.assign(d, { title, key, pitch: 0 });
    applyEq(d); applyGains();
  }
  // load a song from this PC onto a deck
  async function loadLocal(side, item, ytBox) {
    if (!window.loudboxDJ) throw new Error('Songs from this PC need the Loudbox app');
    const r = await window.loudboxDJ.read(item.path);
    if (!r.ok) throw new Error(r.error === 'not found' ? 'File not found. It was moved or deleted.' : r.error === 'too big' ? 'That file is too big (100 MB at most)' : 'Can’t open that file');
    await useLocal(decks[side], r.data, 'local:' + item.path, item.name, ytBox);
  }
  // load a file chosen in the browser version (kept for this session only)
  async function loadFile(side, file, ytBox) {
    if (file.size > 100 * 1024 * 1024) throw new Error('That file is too big (100 MB at most)');
    await useLocal(decks[side], await file.arrayBuffer(), 'file:' + file.name + ':' + file.size, file.name.replace(/\.[^.]+$/, ''), ytBox);
  }
  async function loadYouTube(side, id, ytBox) {
    const d = decks[side], prev = d.engine;
    const eng = d.yt ||= new YtDeck(ytBox());
    if (prev === eng) prev.pause();
    try { await eng.load(id); }
    catch (e) {
      if (prev && prev !== eng) d.engine = prev;                       // the PC song stays on the deck
      else if (prev === eng) { d.engine = null; d.title = ''; d.key = ''; } // the old video was replaced
      throw e;
    }
    if (prev && prev !== eng) prev.pause();
    d.engine = eng;
    Object.assign(d, { title: meta(id).title, key: id, pitch: 0 });
    applyGains();
  }
  function applyEq(d) { for (const k of ['low', 'mid', 'high']) d.engine?.setEq(k, d.eq[k]); }

  function setPitch(side, p) {
    const d = decks[side]; d.pitch = Math.max(-1, Math.min(1, p));
    if (d.engine?.kind === 'local') d.engine.setRate(DM.pitchRate(d.pitch));
  }
  // match this deck's tempo and beat to the other deck
  function sync(side) {
    const d = decks[side], o = decks[side === 'A' ? 'B' : 'A'];
    if (d.engine?.kind !== 'local') return 'YouTube songs can’t change tempo, so they can’t sync';
    if (!o.engine) return 'Load a song on the other deck first';
    const plan = DM.syncPlan(
      { bpm: o.engine.bpm, rate: o.engine.rate, time: o.engine.time, phase: o.engine.phase },
      { bpm: d.engine.bpm, time: d.engine.time, phase: d.engine.phase });
    if (plan.error === 'unknown') return 'The tempo of one of the songs isn’t known yet';
    if (plan.error) return 'The tempos are too far apart to sync (more than 8%)';
    d.pitch = (plan.rate - 1) / DM.PITCH_RANGE;
    d.engine.setRate(plan.rate);
    if (o.engine.kind === 'local' && o.engine.playing) d.engine.seek(plan.seekTo); // beat alignment needs an exact clock on both
    return null;
  }

  // take the song off a deck (the deck is empty and ready for another song)
  function eject(side) {
    const d = decks[side];
    if (!d.engine) return;
    d.engine.unload();
    Object.assign(d, { engine: null, title: '', key: '', pitch: 0, auto: null });
    applyGains();
  }

  function stopAll() {
    for (const d of Object.values(decks)) { d.engine?.pause(); d.auto = null; }
  }

  window.LoudboxDJ = { decks, mixer, applyGains, applyEq, loadLocal, loadFile, loadYouTube, setPitch, sync, eject, stopAll, audio };
})();
