// Car radio: four stations of music composed on the fly with WebAudio
// (no audio files), switched with N while driving. Each station has its
// own style; a new song with its own key, chords and tune starts every
// couple of minutes, announced on screen.

import { rand } from '../util.js';

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);
const MAJOR = [0, 2, 4, 5, 7, 9, 11], MINOR = [0, 2, 3, 5, 7, 8, 10];

const TITLES = {
  pop: ['Nuit sur la Saône', 'Fourvière Sunrise', 'Rose Praline', 'Les Quais en été', 'Ma Croix-Rousse', 'Bellecour, je t’aime', 'Le Dernier Métro', 'Sous les platanes'],
  electro: ['Traboule Tunnel', 'Confluence 3000', 'Part-Dieu Rave', 'Canut Machine', 'Funiculaire', 'Périph’ de nuit', 'Gerland Bass', 'Néons sur Rhône'],
  jazz: ['Saint-Jean Swing', 'Blue Ficelle', 'Café des Terreaux', 'Ainay After Hours', 'Quai Pierre-Scize', 'Bouchon Bossa', 'Les Pentes', 'Vieux Lyon Blues'],
  musette: ['La Valse du Gone', 'Guignol Musette', 'Bal à la Guill’', 'Tablier de sapeur', 'Accordéon des quais', 'Le Mâchon', 'Valse aux pralines', 'Gnafron danse'],
};
const ARTISTS = {
  pop: ['Les Gones', 'Mélodie Rhône', 'Jules & Praline', 'Clara Saône'],
  electro: ['DJ Canut', 'Traboule System', 'Mâchon Records', 'Kill the Quenelle'],
  jazz: ['Quartet de Fourvière', 'Big Band du Vieux Lyon', 'Lulu Brasse', 'Trio Pierre-Scize'],
  musette: ['Jojo et son accordéon', 'Les Canuts du Dimanche', 'Mémé Paulette', 'Orchestre Guignol'],
};

export const STATIONS = [
  { name: 'Radio Fourvière', style: 'pop', bpm: 108, beats: 4, gain: 1 },
  { name: 'Canut FM', style: 'electro', bpm: 124, beats: 4, gain: 0.85 },
  { name: 'Jazz à Vienne', style: 'jazz', bpm: 96, beats: 4, gain: 1.8 },
  { name: 'Musette Bouchon', style: 'musette', bpm: 156, beats: 3, gain: 2.6 },
];

export class Radio {
  constructor(game) {
    this.game = game;
    this.station = -1; // -1: off
    this.song = null;
    game.events.on('enterVehicle', (v) => this.enter(v));
    game.events.on('exitVehicle', () => this.exit());
  }

  // Pause menu: silence, then pick up again.
  mute(on) {
    if (!this.bus) return;
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(on ? 0 : this.level(), t, 0.05);
  }

  get ctx() { return this.game.audio.ctx; }

  ensureBus() {
    const ctx = this.ctx;
    if (!ctx) return false;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = 0;
      this.tone = ctx.createBiquadFilter();
      this.tone.type = 'lowpass';
      this.tone.frequency.value = 7000;
      this.bus.connect(this.tone).connect(this.game.audio.master);
    }
    return true;
  }

  // Getting into a car: the radio comes on (not in police cars or scooters).
  enter(v) {
    this.headphones = false;
    if (v.def.bike || v.police) { this.tune(-1, false); return; }
    this.tune(this.lastStation ?? Math.floor(rand() * STATIONS.length), true);
  }

  // Out of the car the music stops, unless it plays in the phone's earphones.
  exit() { if (!this.headphones) this.tune(-1, false); }

  level() { return this.station < 0 ? 0 : 0.8 * STATIONS[this.station].gain; }

  next() {
    const n = this.station + 1;
    this.tune(n >= STATIONS.length ? -1 : n, true);
  }

  tune(i, announce) {
    if (!this.ensureBus()) { this.station = i; return; }
    const t = this.ctx.currentTime;
    this.station = i;
    if (i >= 0) this.lastStation = i;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(this.level(), t, i >= 0 ? 0.05 : 0.12);
    if (i < 0) { if (announce) this.game.hud.toast('Radio éteinte'); return; }
    // Static between stations.
    this.noise(t, 0.18, 0.08, 'bandpass', 2400, 0.5, this.game.audio.master);
    this.newSong(t + 0.2, announce);
  }

  newSong(t, announce) {
    const st = STATIONS[this.station];
    const minor = st.style === 'electro' || (st.style === 'pop' && rand() < 0.3);
    const scale = minor ? MINOR : MAJOR;
    const root = 45 + Math.floor(rand() * 7); // A2..D#3
    const prog = {
      pop: [[0, 4, 5, 3], [0, 5, 3, 4], [5, 3, 0, 4]],
      electro: [[0, 5, 2, 6], [0, 0, 5, 6], [0, 3, 5, 4]],
      jazz: [[1, 4, 0, 5], [0, 5, 1, 4], [2, 5, 1, 4]],
      musette: [[0, 0, 4, 4, 4, 4, 0, 0], [0, 3, 4, 0], [0, 4, 0, 4]],
    }[st.style];
    const chords = rand.pick(prog);
    // A tune: one bar of rhythm and notes, varied per bar.
    const steps = st.beats * 4;
    const tune = [];
    for (let s = 0; s < steps * 2; s++) {
      const on = st.style === 'musette' ? s % 2 === 0 && rand() < 0.8 : st.style === 'electro' ? rand() < 0.45 : s % 2 === 0 && rand() < 0.55;
      tune.push(on ? Math.floor(rand() * 8) : null);
    }
    this.song = { root, scale, chords, tune, bar: 0, step: 0, next: t, bars: 0, maxBars: 40 + Math.floor(rand() * 24), style: st.style, swing: st.style === 'jazz' ? 0.33 : 0 };
    if (announce) {
      const title = rand.pick(TITLES[st.style]), artist = rand.pick(ARTISTS[st.style]);
      this.game.hud.toast(`${st.name} — ${artist}, « ${title} »`);
    }
  }

  // Note helpers: everything goes through the radio bus.
  osc(type, f, t, dur, vol, o = {}) {
    const ctx = this.ctx;
    const g = ctx.createGain();
    const a = o.attack ?? 0.005, r = o.release ?? dur;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + r);
    let node = g;
    if (o.cutoff) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(o.cutoff, t); lp.Q.value = o.q ?? 1;
      if (o.sweep) lp.frequency.exponentialRampToValueAtTime(o.sweep, t + a + r);
      g.connect(lp); node = lp;
    }
    node.connect(o.out || this.bus);
    for (const det of o.detune || [0]) {
      const os = ctx.createOscillator(); os.type = type; os.frequency.setValueAtTime(f, t); os.detune.value = det;
      if (o.slideTo) os.frequency.exponentialRampToValueAtTime(o.slideTo, t + Math.min(dur, 0.12));
      if (o.vibrato) {
        const lfo = ctx.createOscillator(), lg = ctx.createGain();
        lfo.frequency.value = 5.5; lg.gain.value = f * 0.008;
        lfo.connect(lg).connect(os.frequency); lfo.start(t); lfo.stop(t + a + r + 0.05);
      }
      os.connect(g); os.start(t); os.stop(t + a + r + 0.05);
    }
  }

  noise(t, dur, vol, type, freq, q = 0.8, out = null) {
    const ctx = this.ctx, a = this.game.audio;
    const src = ctx.createBufferSource(); src.buffer = a.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out || this.bus);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  }

  kick(t, v = 1) { this.osc('sine', 130, t, 0.22, 0.5 * v, { slideTo: 42, release: 0.25 }); }
  snare(t, v = 1) { this.noise(t, 0.16, 0.22 * v, 'bandpass', 1800, 0.7); this.osc('triangle', 190, t, 0.08, 0.12 * v); }
  hat(t, v = 1, open = false) { this.noise(t, open ? 0.18 : 0.045, 0.09 * v, 'highpass', 7000, 0.7); }

  update() {
    const ctx = this.ctx, s = this.song;
    if (!ctx || this.station < 0 || !s) return;
    const st = STATIONS[this.station];
    const stepDur = 60 / st.bpm / 4;
    const steps = st.beats * 4;
    // Don't let a long pause queue up a burst of notes.
    if (s.next < ctx.currentTime - 0.2) s.next = ctx.currentTime + 0.05;
    while (s.next < ctx.currentTime + 0.18) {
      const swing = s.swing && s.step % 2 === 1 ? stepDur * s.swing : 0;
      this.playStep(s, st, s.next + swing, stepDur);
      s.next += stepDur;
      s.step++;
      if (s.step >= steps) {
        s.step = 0; s.bar++; s.bars++;
        if (s.bars >= s.maxBars) this.newSong(s.next, true);
      }
      if (this.song !== s) break;
    }
  }

  note(s, degree, octave = 0) {
    const sc = s.scale, d = ((degree % 7) + 7) % 7, o = Math.floor(degree / 7);
    return s.root + sc[d] + 12 * (o + octave);
  }

  playStep(s, st, t, sd) {
    const step = s.step, beat = step / 4, chordIdx = s.chords[s.bar % s.chords.length];
    const c = (k, oct) => midi(this.note(s, chordIdx + k, oct));
    const half = s.bar % 2;
    const tn = s.tune[half * st.beats * 4 + step];
    const fills = s.bar % 8 === 7;
    switch (s.style) {
      case 'pop': {
        if (step === 0 || step === 8 || (step === 10 && half)) this.kick(t);
        if (step === 4 || step === 12) this.snare(t);
        if (step % 2 === 0) this.hat(t, step % 4 === 2 ? 1 : 0.6);
        if (step % 2 === 0) this.osc('triangle', c(0, -1), t, sd * 1.8, 0.16, { cutoff: 900 });
        if (step === 0) for (const k of [0, 2, 4]) this.osc('sawtooth', c(k, 1), t, sd * 14, 0.025, { attack: 0.08, cutoff: 1800, detune: [-6, 6] });
        if (tn !== null && step % 2 === 0) this.osc('square', midi(this.note(s, tn, 2)), t, sd * 1.6, 0.04, { cutoff: 2600 });
        if (fills && step >= 12) this.snare(t, 0.6);
        break;
      }
      case 'electro': {
        if (step % 4 === 0) this.kick(t, 1.1);
        if (step === 4 || step === 12) { this.noise(t, 0.12, 0.2, 'bandpass', 1200, 0.6); this.noise(t + 0.012, 0.1, 0.15, 'bandpass', 1500, 0.6); }
        if (step % 4 === 2) this.hat(t, 1, true); else this.hat(t, 0.45);
        if (step % 2 === 1 || step % 4 === 2) this.osc('sawtooth', c(0, -1), t, sd * 0.9, 0.14, { cutoff: 300 + 900 * ((s.bar % 4) / 4), sweep: 200, q: 6 });
        if (step === 0 || step === 6 || step === 10) for (const k of [0, 2, 4]) this.osc('sawtooth', c(k, 1), t, sd * 1.4, 0.03, { cutoff: 2200, detune: [-9, 9] });
        if (s.bars >= 4) {
          const arp = [0, 2, 4, 7][step % 4];
          this.osc('square', c(arp, 2), t, sd * 0.8, tn !== null ? 0.035 : 0.018, { cutoff: 3200 });
        }
        break;
      }
      case 'jazz': {
        // Ride, brushes, walking bass, comping on the off-beats.
        if (step % 4 === 0 || step % 4 === 2) this.noise(t, 0.3, step % 4 === 0 ? 0.05 : 0.035, 'highpass', 5200, 1.2);
        if (step === 4 || step === 12) this.noise(t, 0.12, 0.06, 'bandpass', 2500, 0.5);
        if (step % 4 === 0) {
          const walk = [0, 2, 4, 5][beat] ?? 0;
          this.osc('triangle', c(walk, -1), t, sd * 3.5, 0.2, { cutoff: 700 });
        }
        if (step === 6 || step === 14 || (step === 0 && half)) for (const k of [0, 2, 4, 6]) this.osc('triangle', c(k, 1), t, sd * 2.5, 0.03, { release: sd * 3 });
        if (tn !== null && step % 2 === 0 && s.bars % 8 >= 4) this.osc('sine', midi(this.note(s, tn, 2)), t, sd * 2, 0.06, { vibrato: true });
        break;
      }
      case 'musette': {
        // Oom-pah-pah: bass on the first beat, chords on two and three.
        if (step === 0) this.osc('triangle', c(0, -1), t, sd * 3, 0.2, { cutoff: 800 });
        if (step === 4 || step === 8) for (const k of [0, 2, 4]) this.osc('sawtooth', c(k, 1), t, sd * 1.5, 0.022, { cutoff: 1600, detune: [-8, 8] });
        if (tn !== null && step % 2 === 0) this.osc('sawtooth', midi(this.note(s, tn, 2)), t, sd * 1.8, 0.035, { cutoff: 2400, detune: [-12, 12], vibrato: true, attack: 0.02 });
        if (step === 0) this.noise(t, 0.05, 0.03, 'highpass', 6000);
        break;
      }
    }
  }
}
