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
    // decode for the waveform and the beat grid, then play from a blob URL
    async load(bytes, key) {
      const c = audio();
      const decoded = await c.decodeAudioData(bytes.slice(0));
      const sr = decoded.sampleRate, ch0 = decoded.getChannelData(0);
      let mono = ch0;
      if (decoded.numberOfChannels > 1) {
        const ch1 = decoded.getChannelData(1); mono = new Float32Array(ch0.length);
        for (let i = 0; i < ch0.length; i++) mono[i] = (ch0[i] + ch1[i]) / 2;
      }
      this.peaks = DM.peaks(mono, Math.round(sr / PEAKS_PER_SEC));
      // tempo from up to 60 s in the middle of the song; the beat grid from the same stretch
      const hop = 512, a = Math.max(0, Math.floor(mono.length / 2 - 30 * sr)), b = Math.min(mono.length, a + 60 * sr);
      const env = DM.envelope(mono.subarray(a, b), hop);
      // (always measured: the file is right here, and an exact tempo is what makes sync hold)
      const on = DM.onsets(env), rough = MX.estimateBpm(Array.from(env), hop / sr);
      this.bpm = rough ? DM.refineBpm(on, hop / sr, rough) : null;
      this.phase = 0;
      if (this.bpm) {
        this.phase = ((a / sr) + DM.beatPhase(on, hop / sr, this.bpm)) % (60 / this.bpm);
        state.tempo[key] = { bpm: this.bpm, src: 'file', at: Date.now() }; save();
      }
      if (this.url) URL.revokeObjectURL(this.url);
      this.url = URL.createObjectURL(new Blob([bytes]));
      this.el.src = this.url;
      await new Promise((res, rej) => { this.el.onloadedmetadata = res; this.el.onerror = () => rej(new Error('cannot play')); });
      this.cuePoint = 0; this.setRate(1);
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
    load(id) {
      this.bpm = knownBpm(id);
      if (!this.bpm) tempoOf(id).then((b) => { if (this.id === id) this.bpm = b; });
      this.id = id; this.cuePoint = 0;
      if (!this.player) {
        const holder = document.createElement('div'); this.box.appendChild(holder);
        this.ready = new Promise((res) => {
          this.player = new YT.Player(holder, {
            width: '100%', height: '100%', videoId: id,
            playerVars: { autoplay: 0, controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1, origin: location.origin },
            events: { onReady: () => res(), onError: () => toast('This YouTube song can’t be played here') },
          });
        });
        return this.ready;
      }
      return this.ready.then(() => this.player.cueVideoById(id));
    }
    play() { this.ready?.then(() => this.player.playVideo()); }
    pause() { this.player?.pauseVideo?.(); }
    get playing() { const s = this.player?.getPlayerState?.(); return s === 1 || s === 3; }
    get ended() { return this.player?.getPlayerState?.() === 0; }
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
  const mixer = { x: -1 }; // crossfader: -1 = A, 1 = B

  function applyGains() {
    const xf = DM.xfadeGains(mixer.x);
    for (const d of Object.values(decks)) {
      if (!d.engine) continue;
      const share = d.auto != null ? d.auto : d.side === 'A' ? xf.a : xf.b; // auto mix sets its own share during a transition
      d.engine.setGain(d.fader * share);
    }
  }

  function useEngine(d, kind, ytBox) {
    if (d.engine && d.engine.kind !== kind) d.engine.unload();
    if (kind === 'local') d.engine = d.local ||= new LocalDeck();
    else d.engine = d.yt ||= new YtDeck(ytBox());
    return d.engine;
  }

  // load a song from this PC onto a deck
  async function loadLocal(side, item, ytBox) {
    const d = decks[side];
    if (!window.loudboxDJ) throw new Error('Songs from this PC need the Loudbox app');
    const r = await window.loudboxDJ.read(item.path);
    if (!r.ok) throw new Error(r.error === 'not found' ? 'File not found. It was moved or deleted.' : r.error === 'too big' ? 'That file is too big' : 'Can’t open that file');
    const eng = useEngine(d, 'local', ytBox);
    eng.pause();
    try { await eng.load(r.data, 'local:' + item.path); }
    catch { if (!eng.url) d.engine = null; throw new Error('Can’t play that file. Try an MP3, WAV, FLAC, M4A or OGG.'); } // a song already on the deck stays
    Object.assign(d, { title: item.name, key: 'local:' + item.path, pitch: 0 });
    applyEq(d); applyGains();
  }
  // load a file chosen in the browser version (kept for this session only)
  async function loadFile(side, file, ytBox) {
    const d = decks[side];
    const eng = useEngine(d, 'local', ytBox);
    eng.pause();
    const key = 'file:' + file.name + ':' + file.size;
    try { await eng.load(await file.arrayBuffer(), key); }
    catch { if (!eng.url) d.engine = null; throw new Error('Can’t play that file. Try an MP3, WAV, FLAC, M4A or OGG.'); } // a song already on the deck stays
    Object.assign(d, { title: file.name.replace(/\.[^.]+$/, ''), key, pitch: 0 });
    applyEq(d); applyGains();
  }
  async function loadYouTube(side, id, ytBox) {
    const d = decks[side];
    const eng = useEngine(d, 'yt', ytBox);
    await eng.load(id);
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

  function stopAll() {
    for (const d of Object.values(decks)) { d.engine?.pause(); d.auto = null; }
  }

  window.LoudboxDJ = { decks, mixer, applyGains, applyEq, loadLocal, loadFile, loadYouTube, setPitch, sync, stopAll, audio };
})();
