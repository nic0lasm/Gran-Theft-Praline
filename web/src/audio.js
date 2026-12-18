// Game sound. Recorded sounds (assets/audio, free licences, see
// assets/audio/README.md) when they are loaded, WebAudio synthesis
// otherwise and for what has no recording.
//
// Mix: every sound goes to a bus, the buses to a master with a limiter.
//   world  = sfx + ambience: muffled in a car or indoors, ducked by blasts
//   own    = the player's own car, voice-like ui: never muffled
//   music  = car radio, score, title theme
//   ui     = menu, phone, money
// A shared convolution reverb (a street: early reflections off the fronts
// and a long tail) is fed by positional sounds, more where the street is
// narrow (soundscape.js sets the send).
//
// Positional sounds: play(group, { x, z }) uses the listener set each frame
// by listen() (player position, camera yaw): distance law, pan, air
// absorption, sound delay at 343 m/s for far shots and blasts.

import { Bank } from './audio/bank.js';
import { arand } from './audio/arand.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
// What play() returns for a loaded sound nobody would hear (too far, too
// many voices): truthy, so callers skip their synthesised stand-in.
const SILENT = Object.freeze({ src: null, g: null, pan: null, lp: null, send: null, vol: 0, dead: true, stop() {} });

// A street-like impulse response: two walls throwing slaps back, then a
// diffuse tail (built once, stereo, decorrelated).
function streetIR(ctx, secs = 1.6, slap = 0.028) {
  const sr = ctx.sampleRate, n = Math.floor(sr * secs);
  const ir = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    // Early reflections: a few taps between the fronts.
    for (let k = 1; k <= 7; k++) {
      const t = Math.floor(sr * (slap * k * (1 + (ch ? 0.07 : -0.05) + arand() * 0.04)));
      if (t < n) d[t] += (ch === k % 2 ? 0.55 : 0.4) * Math.pow(0.72, k);
    }
    // Late tail: noise under an exponential decay, darker with time.
    let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, env = Math.exp(-6.9 * t / secs) * Math.min(1, t / 0.02);
      const k = 0.35 + 0.6 * Math.exp(-t * 3);
      lp += k * ((arand() * 2 - 1) - lp);
      d[i] += lp * env * 0.32;
    }
  }
  return ir;
}

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null; // (sfx bus: older code connects its nodes here)
    this.volume = 0.6;
    this.musicVolume = 0.7;
    this.sqLevel = 0;
    // Listener.
    this.lx = 0; this.lz = 0; this.ly = 1.6; this.lyaw = 0;
    this.voices = [];
    this.maxVoices = 40;
    this.revSend = 0.25;
    this.out = null; // where synthesized helpers send (null: sfx)
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC({ latencyHint: 'interactive' });
    const gain = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
    // Master and its limiter.
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -9; this.limiter.knee.value = 8; this.limiter.ratio.value = 10;
    this.limiter.attack.value = 0.004; this.limiter.release.value = 0.22;
    this.limiter.connect(c.destination);
    this.main = gain(this.volume, this.limiter);
    this.musicBus = gain(this.musicVolume, this.main);
    this.ui = gain(0.9, this.main);
    this.own = gain(1, this.main);
    // World: sfx and ambience, through the muffle filter and the duck.
    this.duck = gain(1, this.main);
    this.worldLP = c.createBiquadFilter(); this.worldLP.type = 'lowpass'; this.worldLP.frequency.value = 20000; this.worldLP.Q.value = 0.5;
    this.worldLP.connect(this.duck);
    this.world = gain(1, this.worldLP);
    this.sfx = gain(1, this.world);
    this.amb = gain(1, this.world);
    this.master = this.sfx;
    // Reverb.
    // Two rooms for the echo, mixed by where he stands: the street between
    // its fronts, and the tight one (a lane two metres wide, a covered
    // passage, a stair well) with quick flutter between close walls.
    this.rev = c.createConvolver();
    this.rev.buffer = streetIR(c);
    this.revTight = c.createConvolver();
    this.revTight.buffer = streetIR(c, 0.75, 0.0075);
    this.revIn = gain(1, null);
    this.revWide = gain(1, this.rev);
    this.revNarrow = gain(0, this.revTight);
    this.revIn.connect(this.revWide); this.revIn.connect(this.revNarrow);
    this.revOut = gain(0.55, this.world);
    this.rev.connect(this.revOut); this.revTight.connect(this.revOut);
    // Noise buffer.
    const len = c.sampleRate * 1;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = arand() * 2 - 1;
    // Engine: two detuned saws through a low-pass (until the recorded
    // engine loops are in: vehicles.js).
    this.engGain = gain(0, this.own);
    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 600;
    this.engOsc = [c.createOscillator(), c.createOscillator()];
    this.engOsc[0].type = 'sawtooth'; this.engOsc[1].type = 'square';
    for (const o of this.engOsc) { o.frequency.value = 40; o.connect(this.engFilter); o.start(); }
    this.engFilter.connect(this.engGain);
    // Siren: one oscillator, frequency driven per frame.
    this.sirenGain = gain(0, this.sfx);
    this.sirenOsc = c.createOscillator();
    this.sirenOsc.type = 'triangle';
    this.sirenOsc.frequency.value = 600;
    this.sirenOsc.connect(this.sirenGain);
    this.sirenOsc.start();
    // Water rushing past a hull, or around a swimmer: band-passed noise.
    const wash = c.createBufferSource();
    wash.buffer = this.noise; wash.loop = true;
    this.washFilter = c.createBiquadFilter(); this.washFilter.type = 'bandpass'; this.washFilter.frequency.value = 700; this.washFilter.Q.value = 0.7;
    this.washGain = gain(0, this.own);
    wash.connect(this.washFilter).connect(this.washGain);
    wash.start();
    // Air rushing past a body in free fall, or the canopy's flutter: low
    // roaring noise, beaten by a fast tremolo under the wing.
    const wind = c.createBufferSource();
    wind.buffer = this.noise; wind.loop = true; wind.playbackRate.value = 0.71;
    this.windFilter = c.createBiquadFilter(); this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.9;
    this.windAm = gain(1);
    this.windGain = gain(0, this.own);
    const windLfo = c.createOscillator(); windLfo.frequency.value = 13;
    this.windLfoK = gain(0);
    windLfo.connect(this.windLfoK).connect(this.windAm.gain);
    wind.connect(this.windFilter).connect(this.windAm).connect(this.windGain);
    wind.start(); windLfo.start();
    // A bare rim grinding on the road: harsh noise high up, a metallic ring
    // at the wheel's turning rate.
    const sc = c.createBufferSource();
    sc.buffer = this.noise; sc.loop = true;
    this.scFilter = c.createBiquadFilter(); this.scFilter.type = 'bandpass'; this.scFilter.frequency.value = 2600; this.scFilter.Q.value = 1.6;
    this.scGain = gain(0, this.own);
    this.scAm = gain(0.7);
    const scLfo = c.createOscillator(); scLfo.frequency.value = 9;
    const scLfoK = gain(0.3);
    scLfo.connect(scLfoK).connect(this.scAm.gain);
    this.scLfo = scLfo;
    sc.connect(this.scFilter).connect(this.scAm).connect(this.scGain);
    sc.start(); scLfo.start();
    // Tyre squeal: noise through two narrow bands that wobble a little
    // (the rubber stick-slipping on the road).
    const sq = c.createBufferSource();
    sq.buffer = this.noise; sq.loop = true;
    this.sqGain = gain(0, this.own);
    this.sqBands = [1150, 1780].map((f) => {
      const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 9;
      sq.connect(b).connect(this.sqGain);
      return b;
    });
    const wob = c.createOscillator(); wob.frequency.value = 11;
    const wobK = gain(70);
    wob.connect(wobK);
    for (const b of this.sqBands) wobK.connect(b.frequency);
    wob.start();
    sq.start();
    // Recorded sounds: the sprite decoded while the city loaded (preload).
    this.bank = new Bank(c);
    this.bank.load().then(() => { this.bankReady = true; });
    if (this.onStart) this.onStart(c);
  }

  // ---------------------------------------------------------------- mix

  // The listener: where the player is and where the camera looks
  // (forward = (−sin yaw, −cos yaw)).
  listen(x, y, z, yaw) { this.lx = x; this.ly = y; this.lz = z; this.lyaw = yaw; }

  // Muffle the world: 0 (open air) .. 1 (closed car or room). Smoothed.
  muffle(k, t = 0.25) {
    if (!this.ctx) return;
    const f = 20000 * Math.pow(650 / 20000, clamp(k, 0, 1));
    this.worldLP.frequency.setTargetAtTime(f, this.ctx.currentTime, t);
  }

  // A blast or a nearby shot pushes the rest of the world down for a moment.
  duckFor(depth = 0.5, secs = 0.6) {
    if (!this.ctx) return;
    const g = this.duck.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(Math.min(g.value, 1), t);
    g.linearRampToValueAtTime(1 - depth, t + 0.015);
    g.setTargetAtTime(1, t + 0.06, secs / 3);
  }

  // send: how much of each sound goes to the echo; ret: its level; tight:
  // 0 (street) .. 1 (narrow lane, passage).
  setReverb(send, ret, tight = 0) {
    if (!this.ctx) return;
    this.revSend = send;
    const t = this.ctx.currentTime;
    if (ret !== undefined) this.revOut.gain.setTargetAtTime(ret, t, 0.5);
    this.revWide.gain.setTargetAtTime(1 - 0.7 * tight, t, 0.4);
    this.revNarrow.gain.setTargetAtTime(tight * 1.3, t, 0.4);
  }

  // Where a sound at (x, z) lands: gain by distance (ref m at full level,
  // 1/d beyond, 0 past max), pan from the camera's right, how dark (air).
  place(x, z, ref = 3, max = 150) {
    const dx = x - this.lx, dz = z - this.lz, d = Math.hypot(dx, dz);
    if (d > max) return null;
    let g = d <= ref ? 1 : ref / (ref + (d - ref) * 1.1);
    g *= 1 - Math.pow(d / max, 3); // (smooth to 0 at max)
    const c = Math.cos(this.lyaw), s = Math.sin(this.lyaw);
    const right = d > 0.01 ? (dx * c - dz * s) / d : 0;
    const front = d > 0.01 ? (-dx * s - dz * c) / d : 1;
    const pan = right * clamp(d / 2.5, 0, 1) * 0.85;
    return { d, g, pan, front };
  }

  // Play a recorded one-shot. Returns a handle, SILENT (loaded but out of
  // earshot or crowded out: nothing to play, no fallback either) or null
  // (not loaded: the caller falls back to synthesis). Options:
  //   x, z      position (none: plain stereo, centred)
  //   vol       level; rate, vary: playback rate and its random spread
  //   ref, max  distance law; delay: true to wait for the sound to travel
  //   bus       'sfx' | 'amb' | 'own' | 'ui'; rev: reverb send multiplier
  //   loop      keep looping (stop it with handle.stop())
  //   offset    where to start (0..1 of the sound); dur: how long to play
  //   lp        lowpass cutoff (Hz)
  play(group, o = {}) {
    if (!this.ctx || !this.bank) return null;
    const buf = this.bank.get(group);
    if (!buf) return null;
    let p = null, vol = o.vol ?? 1;
    if (o.x !== undefined) {
      p = this.place(o.x, o.z, o.ref ?? 3, o.max ?? 150);
      if (!p) return SILENT;
      vol *= p.g;
      if (vol < 0.004 && !o.loop) return SILENT;
    }
    // Voice cap: drop the quietest of the old ones.
    if (this.voices.length >= this.maxVoices) {
      let qi = 0;
      for (let i = 1; i < this.voices.length; i++) if (this.voices[i].vol < this.voices[qi].vol) qi = i;
      if (this.voices[qi].vol > vol && !o.force && !o.loop) return SILENT;
      this.voices[qi].stop();
    }
    const c = this.ctx, t = c.currentTime + (o.at || 0) + (o.delay && p ? p.d / 343 : 0);
    const src = c.createBufferSource();
    src.buffer = buf;
    src.loop = !!o.loop;
    const rate = (o.rate ?? 1) * (1 + (arand() * 2 - 1) * (o.vary ?? 0.05));
    src.playbackRate.value = rate;
    const g = c.createGain();
    g.gain.value = vol;
    let node = src;
    let lp = null;
    // Air absorption and behind-the-head darkening (only when it shows).
    if ((p && (p.d > 25 || p.front < -0.3)) || o.lp) {
      lp = c.createBiquadFilter(); lp.type = 'lowpass';
      const air = p ? clamp(16000 * Math.pow(0.5, Math.max(0, p.d - 25) / 70) * (p.front < -0.3 ? 0.6 : 1), 900, 16000) : 16000;
      lp.frequency.value = o.lp ? Math.min(o.lp, air) : air;
      node.connect(lp); node = lp;
    }
    node.connect(g);
    let pan = null;
    if (p && c.createStereoPanner) { pan = c.createStereoPanner(); pan.pan.value = p.pan; g.connect(pan); }
    const bus = o.bus === 'amb' ? this.amb : o.bus === 'own' ? this.own : o.bus === 'ui' ? this.ui : o.bus === 'music' ? this.musicBus : this.sfx;
    (pan || g).connect(bus);
    let send = null;
    const rs = (o.rev ?? 1) * this.revSend * (p ? Math.min(1, 0.4 + p.d / 40) : 0.5);
    if (rs > 0.01 && bus !== this.ui && bus !== this.own) { send = c.createGain(); send.gain.value = rs; (pan || g).connect(send).connect(this.revIn); }
    if (o.dur) src.start(t, o.offset ? o.offset * buf.duration : 0, o.dur);
    else src.start(t, o.offset ? o.offset * buf.duration : 0);
    const v = { src, g, pan, lp, send, vol, x: o.x, z: o.z, ref: o.ref ?? 3, max: o.max ?? 150, base: o.vol ?? 1, dead: false };
    v.stop = (fade = 0.03) => {
      if (v.dead) return;
      v.dead = true;
      const now = c.currentTime;
      g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, fade);
      try { src.stop(now + fade * 5); } catch (e) { /* already stopped */ }
      const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1);
    };
    src.onended = () => { v.dead = true; const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1); };
    this.voices.push(v);
    return v;
  }

  // Move a looping positional voice (cars, helicopters) and set its level
  // and rate.
  move(v, x, z, vol, rate) {
    if (!v || v.dead) return;
    const p = this.place(x, z, v.ref, v.max), t = this.ctx.currentTime;
    const k = p ? p.g : 0;
    v.vol = (vol ?? v.base) * k;
    v.g.gain.setTargetAtTime(v.vol, t, 0.05);
    if (v.pan && p) v.pan.pan.setTargetAtTime(p.pan, t, 0.05);
    if (v.lp && p) v.lp.frequency.setTargetAtTime(clamp(16000 * Math.pow(0.5, Math.max(0, p.d - 25) / 70) * (p.front < -0.3 ? 0.6 : 1), 900, 16000), t, 0.1);
    if (rate) v.src.playbackRate.setTargetAtTime(rate, t, 0.05);
  }

  // ------------------------------------------------- continuous effects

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

  // A fire engine's monitor (0..1): the roar of the stream, the hiss where it lands.
  hose(level) {
    if (!this.ctx || (!level && !this.hoseOn)) return;
    if (!this.hoseGain) {
      const c = this.ctx, src = c.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      this.hoseFilter = c.createBiquadFilter(); this.hoseFilter.type = 'bandpass'; this.hoseFilter.frequency.value = 1100; this.hoseFilter.Q.value = 0.55;
      this.hoseGain = c.createGain(); this.hoseGain.gain.value = 0;
      src.connect(this.hoseFilter).connect(this.hoseGain).connect(this.own);
      src.start();
    }
    this.hoseOn = level > 0.002;
    const t = this.ctx.currentTime;
    this.hoseGain.gain.setTargetAtTime(level * 0.2, t, 0.08);
    this.hoseFilter.frequency.setTargetAtTime(900 + level * 500, t, 0.1);
  }

  // A broken hydrant's column of water (0..1, by how near): a low roar and
  // the hiss of what comes down round it.
  geyser(level) {
    if (!this.ctx || (!level && !this.geyserOn)) return;
    if (!this.geyserGain) {
      const c = this.ctx, src = c.createBufferSource();
      src.buffer = this.noise; src.loop = true;
      this.geyserFilter = c.createBiquadFilter(); this.geyserFilter.type = 'bandpass'; this.geyserFilter.frequency.value = 520; this.geyserFilter.Q.value = 0.35;
      this.geyserHiss = c.createBiquadFilter(); this.geyserHiss.type = 'highpass'; this.geyserHiss.frequency.value = 3200;
      this.geyserGain = c.createGain(); this.geyserGain.gain.value = 0;
      this.geyserHissGain = c.createGain(); this.geyserHissGain.gain.value = 0;
      src.connect(this.geyserFilter).connect(this.geyserGain).connect(this.own);
      src.connect(this.geyserHiss).connect(this.geyserHissGain).connect(this.own);
      src.start();
    }
    this.geyserOn = level > 0.002;
    const t = this.ctx.currentTime;
    this.geyserGain.gain.setTargetAtTime(level * 0.26, t, 0.12);
    this.geyserHissGain.gain.setTargetAtTime(level * 0.07, t, 0.12);
  }

  // The blast under a helicopter's rotor (0..1): a roar of air round the
  // head, beaten by the blades (strength: how hard the machine blows).
  rotorWash(level, strength = 0.5) {
    if (!this.ctx || (!level && !this.rwOn)) return;
    if (!this.rwGain) {
      const c = this.ctx, src = c.createBufferSource();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.81;
      this.rwFilter = c.createBiquadFilter(); this.rwFilter.type = 'lowpass'; this.rwFilter.frequency.value = 420; this.rwFilter.Q.value = 0.5;
      this.rwGain = c.createGain(); this.rwGain.gain.value = 0;
      // (the beat of the blades: ~4 Hz of swell on the roar)
      const lfo = c.createOscillator(); lfo.frequency.value = 4.3;
      this.rwLfoK = c.createGain(); this.rwLfoK.gain.value = 0;
      lfo.connect(this.rwLfoK).connect(this.rwGain.gain);
      src.connect(this.rwFilter).connect(this.rwGain).connect(this.own);
      src.start(); lfo.start();
    }
    this.rwOn = level > 0.002;
    const t = this.ctx.currentTime;
    this.rwGain.gain.setTargetAtTime(level * 0.32, t, 0.15);
    this.rwLfoK.gain.setTargetAtTime(level * 0.1, t, 0.15);
    this.rwFilter.frequency.setTargetAtTime(260 + 700 * level * (0.5 + 0.5 * strength), t, 0.2);
  }

  // Wind of a fall (0..1), its brightness (speed), the flutter of a canopy (0..1).
  wind(level, bright = 0.5, flutter = 0) {
    if (!this.ctx || !this.windGain) return;
    if (!level && !this.windOn) return;
    this.windOn = level > 0;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(level * 0.35, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(300 + bright * 2400, t, 0.2);
    this.windLfoK.gain.setTargetAtTime(flutter * 0.45, t, 0.2);
  }

  splash(k = 1) {
    if (this.play('splash', { vol: Math.min(1, 0.35 + k * 0.4), rate: k > 1 ? 0.85 : 1.1 })) return;
    this.noiseBurst(0.5 + k * 0.4, 900, Math.min(0.5, 0.15 + k * 0.2), 0.6);
    this.noiseBurst(0.25, 2600, Math.min(0.25, 0.06 + k * 0.1), 0.6, 'highpass');
  }

  // Rain: the soundscape plays the recorded beds; this synth stays as the
  // fallback until they stream.
  rain(level, muffled) {
    if (!this.ctx) return;
    this.rainLevel = level; this.rainMuffled = muffled;
    if (this.rainRecorded) level = 0;
    if (!this.rainGain) {
      if (!level) return;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = 0.93;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 450;
      this.rainLP = this.ctx.createBiquadFilter(); this.rainLP.type = 'lowpass'; this.rainLP.frequency.value = 5200;
      this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
      src.connect(hp).connect(this.rainLP).connect(this.rainGain).connect(this.amb);
      src.start();
    }
    const t = this.ctx.currentTime;
    this.rainGain.gain.setTargetAtTime(level * (muffled ? 0.05 : 0.11), t, 0.4);
    this.rainLP.frequency.setTargetAtTime(muffled ? 700 : 5200, t, 0.3);
  }

  // Thunder: a crack when close, then a long low rumble.
  thunder(near) {
    if (!this.ctx) return;
    if (this.play('thunder', { vol: 0.5 + near * 0.5, rate: 1.1 - near * 0.25, bus: 'amb', at: (1 - near) * 2.5, rev: 0.6 })) return;
    if (near > 0.6) this.noiseBurst(0.5, 2200, 0.25 * near, 0.6);
    this.noiseBurst(2.5 + near * 1.5, 160, 0.35 + near * 0.3, 0.5);
    this.noiseBurst(4, 70, 0.3, 0.7);
  }

  setVolume(v) { this.volume = v; if (this.main) this.main.gain.value = v; }
  setMusicVolume(v) { this.musicVolume = v; if (this.musicBus) this.musicBus.gain.value = v; }

  // The player's engine: two recorded loops (idle, held high) crossfaded and
  // pitched with the revs; the synth for bikes and until they are loaded.
  // kind: 'car' | 'bike' | 'bus'.
  engine(on, rpm01, load, kind = 'car') {
    if (!this.ctx) return;
    this.engOn = on; this.engRpm = rpm01; this.engLoad = load;
    const t = this.ctx.currentTime;
    if (!on && this.sqLevel) this.tyres(0);
    const rec = kind !== 'bike' && this.bank && this.bank.has('engine-idle') && this.bank.has('engine-high');
    if (rec && on && !this.engV) {
      this.engV = [this.play(kind === 'bus' ? 'engine-bus' : 'engine-idle', { loop: true, vol: 0, bus: 'own', vary: 0 }), this.play('engine-high', { loop: true, vol: 0, bus: 'own', vary: 0 })];
      if (!this.engV[0] || !this.engV[1]) { for (const v of this.engV) if (v) v.stop(); this.engV = null; }
    }
    if (this.engV) {
      const [lo, hi] = this.engV;
      if (!on || !rec) { lo.stop(0.15); hi.stop(0.15); this.engV = null; }
      else {
        const k = clamp((rpm01 - 0.18) / 0.5, 0, 1), loud = 0.32 + 0.3 * load + 0.15 * rpm01;
        lo.vol = loud * (1 - k) * 1.1; hi.vol = loud * k * 0.75;
        lo.g.gain.setTargetAtTime(lo.vol, t, 0.06);
        hi.g.gain.setTargetAtTime(hi.vol, t, 0.06);
        lo.src.playbackRate.setTargetAtTime(0.85 + rpm01 * 1.1, t, 0.05);
        hi.src.playbackRate.setTargetAtTime(0.62 + rpm01 * 0.75 + load * 0.05, t, 0.05);
      }
    }
    this.engRecorded = !!this.engV;
    const synth = on && !this.engRecorded;
    this.engGain.gain.setTargetAtTime(synth ? 0.06 + load * 0.05 : 0, t, 0.1);
    const f = 38 + rpm01 * 110;
    this.engOsc[0].frequency.setTargetAtTime(f, t, 0.05);
    this.engOsc[1].frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(300 + rpm01 * 1400, t, 0.05);
  }

  // The nearest siren (level by distance, from police.js), panned toward
  // the car that carries it when x, z are given.
  siren(level, time, x, z) {
    if (!this.ctx) return;
    this.sirenLevel = level;
    const t = this.ctx.currentTime;
    if (!this.sirenPan && this.ctx.createStereoPanner) {
      this.sirenPan = this.ctx.createStereoPanner();
      this.sirenGain.disconnect(); this.sirenGain.connect(this.sirenPan).connect(this.sfx);
    }
    if (this.sirenPan) {
      const p = x !== undefined && level > 0 ? this.place(x, z, 3, 400) : null;
      this.sirenPan.pan.setTargetAtTime(p ? p.pan : 0, t, 0.1);
    }
    this.sirenGain.gain.setTargetAtTime(level * 0.07, t, 0.15);
    // French two-tone (deux-tons): alternate every 0.6 s.
    this.sirenOsc.frequency.setTargetAtTime(Math.floor(time / 0.6) % 2 ? 435 : 580, t, 0.01);
  }

  // A helicopter overhead (level 0..1, speed 0..1): the recorded rotor loop
  // when it is in, else the blades' thud, a low noise chopped about 19
  // times a second, over the turbines' whine.
  heli(level, speed01 = 0) {
    if (!this.ctx) return;
    if (this.bank && this.bank.has('heli-loop')) {
      if (!this.heliV || this.heliV.dead) { if (!level) return; this.heliV = this.play('heli-loop', { loop: true, vol: 0, vary: 0, bus: 'sfx' }); }
      if (this.heliV) {
        const t = this.ctx.currentTime;
        this.heliV.vol = level * level * 0.9;
        this.heliV.g.gain.setTargetAtTime(this.heliV.vol, t, 0.3);
        this.heliV.src.playbackRate.setTargetAtTime(0.95 + speed01 * 0.1, t, 0.5);
        if (!level) { this.heliV.stop(0.5); this.heliV = null; }
      }
      if (this.heliGain) this.heliGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
      return;
    }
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
      this.heliGain.connect(this.sfx);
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
      o.connect(f).connect(this.alarmGain).connect(this.sfx);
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
      for (let i = 0; i < N; i++) ring[i] = arand() * 2 - 1;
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
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); src.connect(g).connect(p).connect(this.sfx); } else src.connect(g).connect(this.sfx);
    src.start(t); src.stop(t + 1.6);
  }

  // ------------------------------------------------------- one-shots

  glass(x, z) {
    if (this.play('glass', { x, z, vol: 0.8, ref: 4 })) return;
    this.noiseBurst(0.35, 3800, 0.35, 0.6, 'highpass'); this.noiseBurst(0.12, 900, 0.25);
  }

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
    src.connect(f).connect(g).connect(this.out || this.sfx);
    src.start(t, arand() * 0.5);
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
    o.connect(g).connect(this.out || this.sfx);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // Interface sounds go to the ui bus (not muffled, not reverberated).
  uiDo(fn) { const o = this.out; this.out = this.ui; try { fn(); } finally { this.out = o; } }

  // A shot. kind: pistol | smg | rifle | shotgun | sniper. distK: older
  // callers' loudness by distance (1 = the player's own gun); x, z place
  // it (other shooters): far shots come late, dark, with a long tail.
  gunshot(kind, distK = 1, x, z) {
    const own = x === undefined;
    const k = kind === 'shotgun' ? 'shotgun' : kind === 'sniper' ? 'sniper' : kind === 'rifle' ? 'rifle' : kind === 'smg' ? 'smg' : 'pistol';
    const loud = { pistol: 1, smg: 0.85, rifle: 1.1, shotgun: 1.25, sniper: 1.35 }[k];
    let ok;
    if (own) ok = this.play(`gun-${k}`, { vol: 0.85 * loud * distK, rev: 1.6, vary: 0.04 });
    else {
      const p = this.place(x, z, 4, 400);
      const far = p && p.d > 70;
      ok = this.play(far && this.bank && this.bank.has('gun-far') ? 'gun-far' : `gun-${k}`, { x, z, vol: loud * (far ? 2.2 : 0.95), ref: 4, max: 400, delay: true, rev: far ? 2.2 : 1.6 });
      if (!p) return;
    }
    if (ok) { if (own || (ok.vol > 0.35)) this.duckFor(own ? 0.35 : 0.2, 0.4); return; }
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
    if (this.play('gun-suppressed', { vol: (kind === 'rifle' || kind === 'sniper' ? 0.8 : 0.6) * distK, rate: kind === 'sniper' ? 0.85 : kind === 'smg' ? 1.12 : 1, rev: 0.6 })) {
      this.tone(kind === 'smg' ? 1500 : 1150, 0.018, v * 0.06, 'square');
      return;
    }
    this.noiseBurst(kind === 'sniper' ? 0.12 : 0.07, kind === 'sniper' ? 1100 : 750, v * (kind === 'rifle' || kind === 'sniper' ? 0.42 : 0.3));
    this.noiseBurst(0.02, 3800, v * 0.12, 0.9, 'highpass');
    this.tone(kind === 'smg' ? 1500 : 1150, 0.018, v * 0.06, 'square');
  }
  // A spent case ringing on the ground, a moment after the shot.
  casing(kind) {
    if (kind === 'shotgun') this.play('shell-shotgun', { vol: 0.25, at: 0.35 + arand() * 0.2 });
    else this.play('shell', { vol: 0.18, at: 0.3 + arand() * 0.25, rate: kind === 'rifle' || kind === 'sniper' ? 0.85 : 1.1 });
  }
  reload() { if (!this.play('reload', { vol: 0.45, bus: 'own' })) this.door(); }
  dryFire() { if (!this.play('dryfire', { vol: 0.4, bus: 'own' })) this.tone(1200, 0.02, 0.05, 'square'); }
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
    (pn ? g.connect(pn) : g).connect(this.own);
    src.start(t, arand() * 0.5); src.stop(t + d + 0.05);
    if (k > 0.45) this.noiseBurst(0.025, 5200, 0.22 * k, 0.7, 'highpass');
  }
  // A bullet glancing off stone or steel: the falling whine of a ricochet.
  ricochet(vol = 1, x, z) {
    if (!this.ctx || vol < 0.03) return;
    if (this.play('ricochet', { x, z, vol: 0.55 * vol, ref: 5, vary: 0.12 })) return;
    const f0 = 2600 + arand() * 1400;
    this.tone(f0, 0.42, 0.05 * vol, 'sine', 0.01, -f0 * 0.62);
    this.tone(f0 * 1.51, 0.3, 0.018 * vol, 'sine', 0.01, -f0 * 0.9);
    this.noiseBurst(0.04, 3000, 0.18 * vol, 0.6, 'highpass');
  }
  // A bullet hitting something: 'stone' | 'metal' | 'glass' | 'flesh' | 'wood'.
  impact(kind, x, z, vol = 1) {
    if (this.play(`hit-${kind}`, { x, z, vol: 0.6 * vol, ref: 3, max: 90, vary: 0.1 })) return true;
    if (kind === 'metal') this.tone(1800 + arand() * 900, 0.12, 0.04 * vol, 'triangle');
    else if (kind === 'glass') this.glass(x, z);
    else if (kind === 'flesh') this.noiseBurst(0.06, 420, 0.18 * vol);
    else this.noiseBurst(0.05, 1600, 0.12 * vol, 0.7);
    return false;
  }
  punch(x, z) { if (!this.play('punch', { x, z, vol: 0.75, ref: 3, vary: 0.08 })) this.noiseBurst(0.08, 300, 0.35); }
  bodyFall(x, z, vol = 1) { this.play('bodyfall', { x, z, vol: 0.6 * vol, ref: 3, max: 50 }); }
  crash(k, x, z) {
    const big = k > 12;
    if (this.play(big ? 'crash-big' : 'crash', { x, z, vol: Math.min(1, 0.25 + k * 0.035), ref: 5, max: 160, vary: 0.08 })) { if (big) this.duckFor(0.25, 0.4); return; }
    this.noiseBurst(0.3, 500, Math.min(0.6, 0.1 + k * 0.03)); this.noiseBurst(0.15, 3000, Math.min(0.3, k * 0.015), 0.5, 'highpass');
  }
  explosion(x, z) {
    if (this.play('blast', { x, z, vol: 1, ref: 12, max: 900, delay: true, rev: 2.5, vary: 0.08, force: true })) {
      const p = x === undefined ? { d: 0 } : this.place(x, z, 12, 900);
      this.duckFor(p ? clamp(0.75 - p.d / 300, 0.15, 0.75) : 0.3, 1.4);
      return;
    }
    this.noiseBurst(1.4, 200, 0.9); this.noiseBurst(0.5, 900, 0.5);
  }
  // A bicycle bell: two rings.
  bell() { for (const t of [0, 0.16]) { this.tone(2350, 0.45, 0.05, 'sine', t); this.tone(2890, 0.35, 0.025, 'sine', t); this.tone(4700, 0.12, 0.012, 'sine', t); } }
  horn(x, z) {
    if (this.play('horn', { x, z, vol: 0.55, ref: 6, max: 160, vary: 0.04 })) return;
    this.tone(392, 0.35, 0.08, 'square'); this.tone(330, 0.35, 0.06, 'square');
  }
  pickup() { this.uiDo(() => { this.tone(880, 0.12, 0.08, 'triangle'); this.tone(1320, 0.18, 0.08, 'triangle', 0.08); }); }
  cash() { if (!this.play('cash', { vol: 0.45, bus: 'ui', vary: 0.02 })) this.uiDo(() => { this.tone(1500, 0.06, 0.06, 'square'); this.tone(2000, 0.12, 0.05, 'square', 0.06); }); }
  door(x, z) { if (!this.play('door', { x, z, vol: 0.6, ref: 3, max: 40 })) this.noiseBurst(0.12, 700, 0.25); }
  carDoor(open, x, z) { if (!this.play(open ? 'cardoor-open' : 'cardoor-close', { x, z, vol: 0.7, ref: 3, max: 45 })) this.door(x, z); }
  shopBell(x, z) { this.play('shopbell', { x, z, vol: 0.5, ref: 3, max: 20 }); }
  // Police radio: a squelch, a click, a scrap of the scanner.
  radio() {
    this.noiseBurst(0.16, 2100, 0.06, 2.5, 'bandpass'); this.tone(1250, 0.05, 0.03, 'square', 0.17);
    this.play('copradio', { vol: 0.32, bus: 'own', at: 0.12, vary: 0.02, lp: 3200, rev: 0 });
  }

  star() { this.uiDo(() => { this.tone(660, 0.15, 0.07, 'square'); this.tone(520, 0.2, 0.07, 'square', 0.12); }); }
  pass() { this.uiDo(() => [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 0.09, 'triangle', i * 0.13))); }
  fail() { this.uiDo(() => [392, 330, 262].forEach((f, i) => this.tone(f, 0.4, 0.09, 'sawtooth', i * 0.18))); }
  click() { this.uiDo(() => this.tone(1000, 0.03, 0.04, 'square')); }
  // Shops and interiors.
  flush() { this.noiseBurst(1.6, 900, 0.35, 0.6); this.noiseBurst(0.9, 250, 0.3); }
  sizzle(d = 1.2) { this.noiseBurst(d, 5000, 0.12, 0.4, 'highpass'); }
  dryer() { this.noiseBurst(2.2, 1400, 0.22, 0.3); }
  beep() { this.uiDo(() => this.tone(1850, 0.09, 0.06, 'square')); }
  alarm() { for (let i = 0; i < 6; i++) { this.tone(i % 2 ? 1300 : 950, 0.22, 0.09, 'square', i * 0.24); } }
  chime() { this.uiDo(() => { this.tone(988, 0.25, 0.07, 'sine'); this.tone(784, 0.4, 0.07, 'sine', 0.22); }); }
  gulp() { this.tone(220, 0.12, 0.08, 'sine', 0, -80); this.tone(200, 0.12, 0.08, 'sine', 0.2, -80); }
  melody() { this.uiDo(() => [523, 659, 784, 659, 880, 784, 659, 587, 523].forEach((f, i) => this.tone(f, 0.22, 0.07, 'triangle', i * 0.2))); }
  fart() { this.tone(90, 0.5, 0.12, 'sawtooth', 0, -40); }
  // A few murmured syllables under a speech bubble (k: 0..1 loudness by distance).
  // A person's voice at (x, z): 'hurt' (a blow, a moan), 'scream', 'oh'
  // (surprise, fear), 'hey' (anger, a call), 'laugh', 'cough', 'talk' (a
  // murmur of French under a caption). who (optional) keeps its own pitch
  // and is not heard twice at once. Returns false when nothing could play.
  vocal(kind, female, x, z, vol = 1, who = null) {
    if (!this.ctx || !this.bank) return false;
    const now = this.ctx.currentTime;
    if (who) {
      if ((who._vocT || 0) > now) return true;
      if (!who._vocR) who._vocR = 0.93 + arand() * 0.14;
    }
    const f = !!female;
    const grp = {
      hurt: f ? 'hurt-f' : 'hurt-m', scream: f ? 'scream-f' : 'scream-m', oh: f ? 'hurt-f' : 'oh-m',
      hey: f ? 'talk-f' : 'hey-m', laugh: f ? 'laugh-f' : 'laugh-m', cough: 'cough', talk: f ? 'talk-f' : 'talk-m',
    }[kind];
    if (!grp || !this.bank.has(grp)) return false;
    const rate = (who ? who._vocR : 1) * (kind === 'cough' && f ? 1.15 : 1);
    const o = { x, z, vol: vol * (kind === 'scream' ? 0.9 : kind === 'talk' ? 0.4 : 0.6), rate, vary: 0.03, ref: kind === 'scream' ? 6 : 3, max: kind === 'scream' ? 120 : 45 };
    if (kind === 'talk') {
      // (a piece of a phrase, never the same words twice: a murmur)
      o.offset = arand() * 0.5; o.dur = 0.5 + arand() * 0.7; o.lp = 2600;
    }
    if (kind === 'hey' && f) { o.offset = 0; o.dur = 0.45; }
    const v = this.play(grp, o);
    if (v && who) who._vocT = now + (o.dur || (v.src && v.src.buffer ? v.src.buffer.duration / rate : 0.5));
    return !!v;
  }

  babble(female, k = 1) {
    if (!this.ctx || k < 0.05) return;
    const base = female ? 210 : 125, n = 3 + Math.floor(arand() * 4);
    let w = 0;
    for (let i = 0; i < n; i++) {
      const f = base * (0.85 + arand() * 0.45), d = 0.07 + arand() * 0.09;
      this.tone(f, d, 0.035 * k, 'triangle', w, (arand() - 0.4) * f * 0.35);
      w += d + 0.02 + arand() * 0.05;
    }
  }
}
