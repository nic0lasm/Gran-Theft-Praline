// Car radio: six stations of real music (Kevin MacLeod, incompetech.com,
// CC BY 4.0: assets/audio/README.md), switched with N while driving or
// from the phone (earphones on foot). A station is on the air all the time:
// its programme is a fixed loop of its tracks against the clock, so tuning
// in lands in the middle of a song, as on a real radio. Tracks stream (an
// <audio> element at a time), through a small car-speaker colour when it
// plays in the car.

import { rand } from '../util.js';
import { Track } from '../audio/stream.js';
import MUSIC from '../audio/music.json';

const URLS = import.meta.glob('../../../assets/audio/music/**/*.ogg', { query: '?url', import: 'default', eager: true });
export const musicUrl = (file) => URLS[`../../../assets/audio/music/${file}`];

const GAP = 1.5; // (seconds of air between two songs)

export const STATIONS = MUSIC.stations.map((s, i) => {
  // A programme order per station, the same for everyone.
  const order = s.tracks.slice();
  let seed = 7 + i * 13;
  for (let k = order.length - 1; k > 0; k--) { seed = (seed * 9301 + 49297) % 233280; const j = seed % (k + 1); [order[k], order[j]] = [order[j], order[k]]; }
  const total = order.reduce((n, t) => n + t.dur + GAP, 0);
  return { ...s, order, total, shift: (i * 977) % total, bpm: order[0] ? order[0].bpm || 100 : 100 };
});

// What a station plays at clock time t (seconds): the track and how far in.
export function onAir(st, t) {
  let p = (t + st.shift) % st.total;
  for (const tr of st.order) {
    if (p < tr.dur + GAP) return { track: tr, offset: Math.max(0, p - GAP) };
    p -= tr.dur + GAP;
  }
  return { track: st.order[0], offset: 0 };
}

const clock = () => performance.now() / 1000;

export class Radio {
  constructor(game, street = false) {
    this.game = game;
    this.station = -1; // -1: off
    this.headphones = false;
    if (street) return;
    game.events.on('enterVehicle', (v) => this.enter(v));
    game.events.on('exitVehicle', () => this.exit());
  }

  get audio() { return this.game.audio; }
  get ctx() { return this.game.audio.ctx; }

  ensureBus() {
    const c = this.ctx;
    if (!c) return false;
    if (!this.bus) {
      // gain → car speaker (a little less bass and air) → music bus
      this.bus = c.createGain(); this.bus.gain.value = 0;
      this.hp = c.createBiquadFilter(); this.hp.type = 'highpass'; this.hp.frequency.value = 20;
      this.lp = c.createBiquadFilter(); this.lp.type = 'lowpass'; this.lp.frequency.value = 20000;
      this.bus.connect(this.hp).connect(this.lp).connect(this.audio.musicBus);
      this.track = new Track(this.audio, this.bus);
    }
    return true;
  }

  // Pause menu: silence, then pick up again.
  mute(on) {
    if (!this.bus) return;
    const t = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(on ? 0 : this.level(), t, 0.05);
  }

  // Getting into a car: the radio comes on (not in police cars, on bikes
  // or boats).
  enter(v) {
    this.headphones = false;
    if (v.def.bike || v.police || v.isBoat || v.isHeli) { this.tune(-1, false); return; }
    this.tune(this.lastStation ?? Math.floor(rand() * STATIONS.length), true);
  }

  // Out of the car the music stops, unless it plays in the phone's earphones.
  exit() { if (!this.headphones) this.tune(-1, false); }

  level() { return this.station < 0 ? 0 : 0.8 * STATIONS[this.station].gain; }

  next() {
    const n = this.station + 1;
    this.tune(n >= STATIONS.length ? -1 : n, true);
  }

  // The station's card (the HUD's radio banner when it has one).
  announce(station, song) {
    const hud = this.game.hud;
    if (hud.radio) hud.radio(station, song);
    else hud.toast(song ? `${station} — ${song}` : station);
  }

  tune(i, announce) {
    if (!this.ensureBus()) { this.station = i; return; }
    const t = this.ctx.currentTime;
    this.station = i;
    if (i >= 0) this.lastStation = i;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setTargetAtTime(this.level(), t, i >= 0 ? 0.05 : 0.12);
    // Car speaker or earphones.
    const inCar = !this.headphones;
    this.hp.frequency.setTargetAtTime(inCar ? 110 : 20, t, 0.05);
    this.lp.frequency.setTargetAtTime(inCar ? 9500 : 20000, t, 0.05);
    if (i < 0) { this.track.stop(0.4); if (announce) this.announce('Radio éteinte', ''); return; }
    // Static between stations.
    this.audio.uiDo(() => this.audio.noiseBurst(0.22, 2400, 0.06, 0.5, 'bandpass'));
    this.play(announce, 0.35);
  }

  // Start what the station has on the air now; chain the next song.
  play(announce, fade = 0.35) {
    const st = STATIONS[this.station];
    if (!st) return;
    const { track, offset } = onAir(st, clock());
    const url = musicUrl(track.file);
    if (!url) return;
    const me = this.station;
    this.track.play(url, offset, fade, () => { if (this.station === me) setTimeout(() => { if (this.station === me) this.play(true, 0.05); }, GAP * 1000); });
    this.now = track;
    if (announce) this.announce(st.name, `Kevin MacLeod · « ${track.title} »`);
  }

  update() {}
}

// Music from other cars: now and then a car stopped or crawling near the
// player plays its radio loud, windows down: one of the stations' songs,
// heard through the bodywork (a low-pass that opens as he comes close),
// placed left or right; the driver nods along to its tempo. One at a time.
const STREET_STATIONS = ['gones', 'gones', 'canut', 'canut', 'fourviere'];
export class StreetRadio extends Radio {
  constructor(game) {
    super(game, true);
    this.car = null;
    this.scanT = 8;
  }

  ensureBus() {
    const c = this.ctx;
    if (!c) return false;
    if (!this.bus) {
      this.bus = c.createGain(); this.bus.gain.value = 0;
      this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 500; this.tone.Q.value = 0.9;
      this.pan = c.createStereoPanner ? c.createStereoPanner() : null;
      this.bus.connect(this.tone);
      (this.pan ? this.tone.connect(this.pan) : this.tone).connect(this.audio.sfx);
      this.track = new Track(this.audio, this.bus);
    }
    return true;
  }

  mute(on) { if (on) this.stop(); }

  // A car of a car meet (systems/carMeet.js): its boot open on the sound
  // system, no one at the wheel, the owner beside it nodding to the beat.
  playAt(v, who) {
    if (!this.ensureBus()) return;
    if (this.car) this.stop();
    const st = STATIONS.find((s) => s.id === 'gones') || STATIONS[0];
    const tr = st.tracks[(v.id * 7) % st.tracks.length], url = musicUrl(tr.file);
    if (!url) return;
    this.car = v; v.boom = true; this.dr = who; this.meetCar = true;
    this.gain = st.gain * 1.2;
    this.track.play(url, 0, 0.5);
    this.bpm = tr.bpm || 100;
    this.left = 600;
  }

  stop() {
    if (this.dr && this.dr.h) this.dr.h.boomBpm = 0;
    if (this.car) this.car.boom = false;
    this.car = null; this.dr = null; this.meetCar = false;
    if (this.track) this.track.stop(0.6);
    if (this.bus) { const t = this.ctx.currentTime; this.bus.gain.cancelScheduledValues(t); this.bus.gain.setTargetAtTime(0, t, 0.15); }
  }

  pick() {
    const g = this.game, pl = g.player;
    let best = null, bd = 26;
    for (const v of g.vehicles) {
      if (!v.ai || v.police || v.mission || v.parked || v.dead || v.def.bike || v.def.bus || v.def.cycle || v === pl.vehicle) continue;
      const dr = v.driver;
      if (!dr || dr === 'player' || dr.dead || !dr.h || v.ai.mode !== 'cruise' || v.speed > 9) continue;
      const d = Math.abs(v.x - pl.x) + Math.abs(v.z - pl.z);
      if (d < bd && d > 4) { bd = d; best = v; }
    }
    return best;
  }

  update(dt) {
    const g = this.game, pl = g.player, ctx = this.ctx;
    if (!ctx) return;
    if (g.interior || g.paused) { if (this.car) this.stop(); return; }
    if (!this.car) {
      this.scanT -= dt;
      if (this.scanT > 0) return;
      this.scanT = rand.range(5, 10);
      if (rand() > 0.3 || (g.sky && g.sky.time > 1 && g.sky.time < 7)) return;
      const v = this.pick();
      if (!v || !this.ensureBus()) return;
      const st = STATIONS.find((s) => s.id === rand.pick(STREET_STATIONS)) || STATIONS[0];
      const tr = rand.pick(st.tracks), url = musicUrl(tr.file);
      if (!url) return;
      this.car = v; v.boom = true; this.dr = v.driver;
      this.gain = st.gain;
      this.track.play(url, rand.range(0, Math.max(0, tr.dur - 80)), 0.5);
      this.bpm = tr.bpm || 100;
      this.left = rand.range(40, 80);
      return;
    }
    const v = this.car;
    const d = Math.hypot(v.x - pl.x, v.z - pl.z);
    this.left -= dt;
    if (v.removed || v.dead || (!this.meetCar && v.driver !== this.dr) || !this.dr || this.dr.dead || this.dr.removed || d > 45 || this.left <= 0 || (v.ai && v.ai.mode === 'panic')) { this.stop(); this.scanT = rand.range(10, 20); return; }
    // Loud and muffled: louder, brighter as he comes close; dimmer under
    // his own radio.
    const inCar = !!pl.vehicle;
    let vol = Math.min(1, Math.max(0, 1 - (d - 3) / 38)) ** 1.6 * 1.3 * this.gain;
    if (inCar && g.radio && g.radio.station >= 0) vol *= 0.5;
    const t = ctx.currentTime;
    this.bus.gain.setTargetAtTime(vol, t, 0.2);
    this.tone.frequency.setTargetAtTime(300 + Math.max(0, 1 - d / 12) * 1100, t, 0.2);
    if (this.pan) {
      const p = this.audio.place(v.x, v.z, 3, 60);
      if (p) this.pan.pan.setTargetAtTime(p.pan, t, 0.1);
    }
    // The driver nods to the beat.
    this.dr.h.boomBpm = this.bpm;
  }
}
