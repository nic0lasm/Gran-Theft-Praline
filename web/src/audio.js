// Synthesized sound: no audio files, everything is built with WebAudio.

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.6;
    this.sqLevel = 0;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    // Noise buffer.
    const len = this.ctx.sampleRate * 1;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // Engine: two detuned saws through a low-pass.
    this.engGain = this.ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = this.ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 600;
    this.engOsc = [this.ctx.createOscillator(), this.ctx.createOscillator()];
    this.engOsc[0].type = 'sawtooth'; this.engOsc[1].type = 'square';
    for (const o of this.engOsc) { o.frequency.value = 40; o.connect(this.engFilter); o.start(); }
    this.engFilter.connect(this.engGain).connect(this.master);
    // Siren: one oscillator, frequency driven per frame.
    this.sirenGain = this.ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc = this.ctx.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 600;
    this.sirenOsc.connect(this.sirenGain).connect(this.master);
    this.sirenOsc.start();
    // City ambience: filtered noise.
    const amb = this.ctx.createBufferSource();
    amb.buffer = this.noise; amb.loop = true;
    const af = this.ctx.createBiquadFilter(); af.type = 'lowpass'; af.frequency.value = 400;
    this.ambGain = this.ctx.createGain(); this.ambGain.gain.value = 0.05;
    amb.connect(af).connect(this.ambGain).connect(this.master);
    amb.start();
    // Water rushing past a hull, or around a swimmer: band-passed noise.
    const wash = this.ctx.createBufferSource();
    wash.buffer = this.noise; wash.loop = true;
    this.washFilter = this.ctx.createBiquadFilter(); this.washFilter.type = 'bandpass'; this.washFilter.frequency.value = 700; this.washFilter.Q.value = 0.7;
    this.washGain = this.ctx.createGain(); this.washGain.gain.value = 0;
    wash.connect(this.washFilter).connect(this.washGain).connect(this.master);
    wash.start();
    // A bare rim grinding on the road: harsh noise high up, a metallic ring
    // at the wheel's turning rate.
    const sc = this.ctx.createBufferSource();
    sc.buffer = this.noise; sc.loop = true;
    this.scFilter = this.ctx.createBiquadFilter(); this.scFilter.type = 'bandpass'; this.scFilter.frequency.value = 2600; this.scFilter.Q.value = 1.6;
    this.scGain = this.ctx.createGain(); this.scGain.gain.value = 0;
    this.scAm = this.ctx.createGain(); this.scAm.gain.value = 0.7;
    const scLfo = this.ctx.createOscillator(); scLfo.frequency.value = 9;
    const scLfoK = this.ctx.createGain(); scLfoK.gain.value = 0.3;
    scLfo.connect(scLfoK).connect(this.scAm.gain);
    this.scLfo = scLfo;
    sc.connect(this.scFilter).connect(this.scAm).connect(this.scGain).connect(this.master);
    sc.start(); scLfo.start();
    // Tyre squeal: noise through two narrow bands that wobble a little
    // (the rubber stick-slipping on the road).
    const sq = this.ctx.createBufferSource();
    sq.buffer = this.noise; sq.loop = true;
    this.sqGain = this.ctx.createGain(); this.sqGain.gain.value = 0;
    this.sqBands = [1150, 1780].map((f) => {
      const b = this.ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 9;
      sq.connect(b).connect(this.sqGain);
      return b;
    });
    const wob = this.ctx.createOscillator(); wob.frequency.value = 11;
    const wobK = this.ctx.createGain(); wobK.gain.value = 70;
    wob.connect(wobK);
    for (const b of this.sqBands) wobK.connect(b.frequency);
    wob.start();
    this.sqGain.connect(this.master);
    sq.start();
  }

  // Tyres sliding (0..1), pitch rising with the speed (0..1).
  tyres(level, speed01 = 0.5) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sqGain.gain.setTargetAtTime(level * 0.5, t, level > this.sqLevel ? 0.03 : 0.08);
    this.sqLevel = level;
    this.sqBands[0].frequency.setTargetAtTime(1000 + speed01 * 350, t, 0.1);
    this.sqBands[1].frequency.setTargetAtTime(1600 + speed01 * 450, t, 0.1);
  }

  // A rim on the road (0..1), its rate with the speed (m/s).
  scrape(level, speed = 10) {
    if (!this.ctx || !this.scGain) return;
    const t = this.ctx.currentTime;
    if (level < 0.001 && !(this.scLevel > 0.001)) return;
    this.scGain.gain.setTargetAtTime(level * 0.22, t, 0.05);
    this.scLevel = level;
    this.scFilter.frequency.setTargetAtTime(1900 + Math.min(40, speed) * 45, t, 0.1);
    this.scLfo.frequency.setTargetAtTime(Math.max(2, speed / 2), t, 0.1);
  }

  // Hull wash (0..1) and its brightness (speed).
  water(level, bright = 0.3) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.washGain.gain.setTargetAtTime(level * 0.16, t, 0.12);
    this.washFilter.frequency.setTargetAtTime(400 + bright * 1600, t, 0.12);
  }

  splash(k = 1) {
    this.noiseBurst(0.5 + k * 0.4, 900, Math.min(0.5, 0.15 + k * 0.2), 0.6);
    this.noiseBurst(0.25, 2600, Math.min(0.25, 0.06 + k * 0.1), 0.6, 'highpass');
  }

  // Rain: band-limited noise, muffled indoors; heavier patter in a car.
  rain(level, muffled) {
    if (!this.ctx) return;
    if (!this.rainGain) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.93;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 450;
      this.rainLP = this.ctx.createBiquadFilter(); this.rainLP.type = 'lowpass'; this.rainLP.frequency.value = 5200;
      this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
      src.connect(hp).connect(this.rainLP).connect(this.rainGain).connect(this.master);
      src.start();
    }
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(level * (muffled ? 0.05 : 0.11), t, 0.4);
    this.rainLP.frequency.setTargetAtTime(muffled ? 700 : 5200, t, 0.3);
  }

  // Thunder: a crack when close, then a long low rumble.
  thunder(near) {
    if (!this.ctx) return;
    if (near > 0.6) this.noiseBurst(0.5, 2200, 0.25 * near, 0.6);
    this.noiseBurst(2.5 + near * 1.5, 160, 0.35 + near * 0.3, 0.5);
    this.noiseBurst(4, 70, 0.3, 0.7);
  }

  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  engine(on, rpm01, load) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (!on && this.sqLevel) this.tyres(0);
    this.engGain.gain.setTargetAtTime(on ? 0.06 + load * 0.05 : 0, t, 0.1);
    const f = 38 + rpm01 * 110;
    this.engOsc[0].frequency.setTargetAtTime(f, t, 0.05);
    this.engOsc[1].frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(300 + rpm01 * 1400, t, 0.05);
  }

  siren(level, time) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sirenGain.gain.setTargetAtTime(level * 0.07, t, 0.15);
    // French two-tone (deux-tons): alternate every 0.6 s.
    this.sirenOsc.frequency.setTargetAtTime(Math.floor(time / 0.6) % 2 ? 435 : 580, t, 0.01);
  }

  // A helicopter overhead (level 0..1, speed 0..1): the blades' thud, a
  // low noise chopped about 19 times a second, over the turbines' whine.
  heli(level, speed01 = 0) {
    if (!this.ctx) return;
    if (!this.heliGain) {
      if (!level) return;
      const c = this.ctx;
      const src = c.createBufferSource(); src.buffer = this.noise; src.loop = true;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260; lp.Q.value = 1.2;
      const chop = c.createGain(); chop.gain.value = 0.35;
      const lfo = c.createOscillator(); lfo.type = 'sawtooth'; lfo.frequency.value = 19;
      const depth = c.createGain(); depth.gain.value = 0.65;
      lfo.connect(depth).connect(chop.gain);
      this.heliGain = c.createGain(); this.heliGain.gain.value = 0;
      src.connect(lp).connect(chop).connect(this.heliGain);
      const whine = c.createOscillator(); whine.type = 'triangle'; whine.frequency.value = 1450;
      const wg = c.createGain(); wg.gain.value = 0.04;
      whine.connect(wg).connect(this.heliGain);
      this.heliGain.connect(this.master);
      src.start(); lfo.start(); whine.start();
      this.heliLfo = lfo;
    }
    const t = this.ctx.currentTime;
    this.heliGain.gain.setTargetAtTime(level * level * 0.5, t, 0.3);
    this.heliLfo.frequency.setTargetAtTime(18.5 + speed01 * 2, t, 0.5);
  }

  // A car alarm (0..1): whoops up, then a fast warble, in 4 s cycles.
  carAlarm(level, time) {
    if (!this.ctx) return;
    if (!this.alarmOsc) {
      if (!level) return;
      const o = this.ctx.createOscillator(); o.type = 'square';
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2400;
      this.alarmGain = this.ctx.createGain(); this.alarmGain.gain.value = 0;
      o.connect(f).connect(this.alarmGain).connect(this.master);
      o.start();
      this.alarmOsc = o;
    }
    const t = this.ctx.currentTime, c = time % 4;
    this.alarmGain.gain.setTargetAtTime(level * 0.05, t, 0.08);
    this.alarmOsc.frequency.setTargetAtTime(c < 2 ? 650 + ((c % 0.5) / 0.5) * 750 : Math.floor(time * 8) % 2 ? 1250 : 900, t, 0.01);
  }

  // A plucked string (Karplus-Strong, rendered once per pitch and kept):
  // the busker's guitar. when: seconds from now, pan -1..1.
  pluck(freq, vol, when = 0, pan = 0) {
    if (!this.ctx) return;
    const key = Math.round(freq);
    this.plucks = this.plucks || new Map();
    let buf = this.plucks.get(key);
    if (!buf) {
      const sr = this.ctx.sampleRate, n = Math.floor(sr * 1.6), N = Math.max(2, Math.round(sr / freq));
      buf = this.ctx.createBuffer(1, n, sr);
      const d = buf.getChannelData(0), ring = new Float32Array(N);
      for (let i = 0; i < N; i++) ring[i] = Math.random() * 2 - 1;
      let j = 0;
      for (let i = 0; i < n; i++) {
        const nx = (j + 1) % N, v = 0.4985 * (ring[j] + ring[nx]);
        d[i] = ring[j]; ring[j] = v; j = nx;
      }
      this.plucks.set(key, buf);
    }
    const t = this.ctx.currentTime + when;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const g = this.ctx.createGain(); g.gain.value = vol;
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); src.connect(g).connect(p).connect(this.master); } else src.connect(g).connect(this.master);
    src.start(t); src.stop(t + 1.6);
  }

  glass() { this.noiseBurst(0.35, 3800, 0.35, 0.6, 'highpass'); this.noiseBurst(0.12, 900, 0.25); }

  noiseBurst(dur, freq, vol, q = 0.8, type = 'lowpass') {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = dur > 0.4;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  tone(freq, dur, vol = 0.1, type = 'sine', when = 0, slide = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq + slide), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  gunshot(kind, distK = 1) {
    const v = 0.5 * distK;
    if (kind === 'shotgun') { this.noiseBurst(0.35, 1200, v * 1.3); this.tone(70, 0.2, v * 0.5, 'sine', 0, -40); }
    else if (kind === 'smg') { this.noiseBurst(0.09, 2500, v * 0.7); }
    else if (kind === 'rifle') { this.noiseBurst(0.13, 2100, v * 0.9); this.tone(90, 0.08, v * 0.35, 'sine', 0, -40); }
    else if (kind === 'sniper') { this.noiseBurst(0.55, 1500, v * 1.5); this.tone(55, 0.35, v * 0.6, 'sine', 0, -30); this.noiseBurst(1.2, 400, v * 0.35, 0.15); }
    else { this.noiseBurst(0.18, 1800, v); this.tone(110, 0.1, v * 0.4, 'sine', 0, -60); }
  }
  // Through a suppressor: no crack, a dull cough and the action clacking
  // (a rifle round still snaps a little).
  suppressed(kind, distK = 1) {
    const v = 0.5 * distK;
    this.noiseBurst(kind === 'sniper' ? 0.12 : 0.07, kind === 'sniper' ? 1100 : 750, v * (kind === 'rifle' || kind === 'sniper' ? 0.42 : 0.3));
    this.noiseBurst(0.02, 3800, v * 0.12, 0.9, 'highpass');
    this.tone(kind === 'smg' ? 1500 : 1150, 0.018, v * 0.06, 'square');
  }
  // A bullet going past the ear: a torn-air hiss that drops in pitch
  // (Doppler) and a supersonic snap, on the side it passed (k: 0..1 near).
  whiz(k = 1, pan = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, d = 0.16 + 0.08 * (1 - k);
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 3.5;
    f.frequency.setValueAtTime(4200, t); f.frequency.exponentialRampToValueAtTime(900, t + d);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * k + 0.06, t + d * 0.35); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    const pn = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (pn) pn.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(f).connect(g);
    (pn ? g.connect(pn) : g).connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + d + 0.05);
    if (k > 0.45) this.noiseBurst(0.025, 5200, 0.22 * k, 0.7, 'highpass');
  }
  // A bullet glancing off stone or steel: the falling whine of a ricochet.
  ricochet(vol = 1) {
    if (!this.ctx || vol < 0.03) return;
    const f0 = 2600 + Math.random() * 1400;
    this.tone(f0, 0.42, 0.05 * vol, 'sine', 0.01, -f0 * 0.62);
    this.tone(f0 * 1.51, 0.3, 0.018 * vol, 'sine', 0.01, -f0 * 0.9);
    this.noiseBurst(0.04, 3000, 0.18 * vol, 0.6, 'highpass');
  }
  punch() { this.noiseBurst(0.08, 300, 0.35); }
  crash(k) { this.noiseBurst(0.3, 500, Math.min(0.6, 0.1 + k * 0.03)); this.noiseBurst(0.15, 3000, Math.min(0.3, k * 0.015), 0.5, 'highpass'); }
  explosion() { this.noiseBurst(1.4, 200, 0.9); this.noiseBurst(0.5, 900, 0.5); }
  // A bicycle bell: two rings.
  bell() { for (const t of [0, 0.16]) { this.tone(2350, 0.45, 0.05, 'sine', t); this.tone(2890, 0.35, 0.025, 'sine', t); this.tone(4700, 0.12, 0.012, 'sine', t); } }
  horn() { this.tone(392, 0.35, 0.08, 'square'); this.tone(330, 0.35, 0.06, 'square'); }
  pickup() { this.tone(880, 0.12, 0.08, 'triangle'); this.tone(1320, 0.18, 0.08, 'triangle', 0.08); }
  cash() { this.tone(1500, 0.06, 0.06, 'square'); this.tone(2000, 0.12, 0.05, 'square', 0.06); }
  door() { this.noiseBurst(0.12, 700, 0.25); }
  // Police radio: a squelch, a click.
  radio() { this.noiseBurst(0.16, 2100, 0.06, 2.5, 'bandpass'); this.tone(1250, 0.05, 0.03, 'square', 0.17); }

  star() { this.tone(660, 0.15, 0.07, 'square'); this.tone(520, 0.2, 0.07, 'square', 0.12); }
  pass() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 0.09, 'triangle', i * 0.13)); }
  fail() { [392, 330, 262].forEach((f, i) => this.tone(f, 0.4, 0.09, 'sawtooth', i * 0.18)); }
  click() { this.tone(1000, 0.03, 0.04, 'square'); }
  // Shops and interiors.
  flush() { this.noiseBurst(1.6, 900, 0.35, 0.6); this.noiseBurst(0.9, 250, 0.3); }
  sizzle(d = 1.2) { this.noiseBurst(d, 5000, 0.12, 0.4, 'highpass'); }
  dryer() { this.noiseBurst(2.2, 1400, 0.22, 0.3); }
  beep() { this.tone(1850, 0.09, 0.06, 'square'); }
  alarm() { for (let i = 0; i < 6; i++) { this.tone(i % 2 ? 1300 : 950, 0.22, 0.09, 'square', i * 0.24); } }
  chime() { this.tone(988, 0.25, 0.07, 'sine'); this.tone(784, 0.4, 0.07, 'sine', 0.22); }
  gulp() { this.tone(220, 0.12, 0.08, 'sine', 0, -80); this.tone(200, 0.12, 0.08, 'sine', 0.2, -80); }
  melody() { [523, 659, 784, 659, 880, 784, 659, 587, 523].forEach((f, i) => this.tone(f, 0.22, 0.07, 'triangle', i * 0.2)); }
  fart() { this.tone(90, 0.5, 0.12, 'sawtooth', 0, -40); }
  // A few murmured syllables under a speech bubble (k: 0..1 loudness by distance).
  babble(female, k = 1) {
    if (!this.ctx || k < 0.05) return;
    const base = female ? 210 : 125, n = 3 + Math.floor(Math.random() * 4);
    let w = 0;
    for (let i = 0; i < n; i++) {
      const f = base * (0.85 + Math.random() * 0.45), d = 0.07 + Math.random() * 0.09;
      this.tone(f, d, 0.035 * k, 'triangle', w, (Math.random() - 0.4) * f * 0.35);
      w += d + 0.02 + Math.random() * 0.05;
    }
  }
}
