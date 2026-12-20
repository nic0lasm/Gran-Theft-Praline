// The sound of Lyon around the player: recorded beds mixed by what is
// around him and the time of day, and the city's punctual sounds.
//
// Four times a second the city round the listener is sampled (the grid in
// rings of 6 to 60 m: how closed in the street is, water, lawns, squares),
// with the cars moving nearby, the people, the hour, the weather and the
// height above the rivers. From that each bed gets its level:
//   city-day / city-night  the distant hum, always under everything
//   traffic                the carriageway when cars move close
//   street-calm, square    pedestrian streets and squares by day
//   crowd, night-life      many people around; voices at night
//   birds, park            lawns and trees (winter birds in December)
//   river, quay            the Rhône and the Saône, the quays
//   wind, wind-strong      height (Fourvière), open ground, storms
//   rain, rain-roof        rain outside; on the roof in a car or indoors
//   fourviere-*            the hill of Fourvière (recorded there, CC0)
//   terrace, fastfood,     inside: cafés and bars, the fast-food,
//   mall                   the big shops
// Punctual: cars driving past (recorded pass-bys timed to the closest
// approach), the church bells striking the hours at their real places,
// pigeons cooing by their flock, dogs far off at night, a crowd screaming
// when shots ring out, footsteps by ground (steps()).
//
// Cost: the beds stream (an <audio> element each, paused when silent), the
// sampling is a few dozen grid reads, the pass-bys check the awake cars.

import { Bed, Track } from './stream.js';
import { STATIONS, onAir, musicUrl } from '../systems/radio.js';
import { reliefAt } from '../world/relief.js';
import { inSquare } from '../world/zone.js';
import { arand } from './arand.js';

const BEDS = import.meta.glob('../../../assets/audio/beds/*.ogg', { query: '?url', import: 'default', eager: true });
const bedUrl = (n) => BEDS[`../../../assets/audio/beds/${n}.ogg`];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => clamp((v - a) / (b - a), 0, 1);

// Bells: game frame positions (the landmarks' own for the rebuilt ones,
// the others from their real coordinates), pitch (bigger bell = lower).
export const CHURCHES = [
  { name: 'Saint-Nizier', x: -155.6, z: -226.8, rate: 0.82, vol: 1 },
  { name: 'Saint-Bonaventure', x: 103.1, z: -47.0, rate: 0.92, vol: 0.85 },
  { name: 'Notre-Dame de Fourvière', x: -1016.1, z: 60.6, rate: 0.56, vol: 1.6, peal: true },
  { name: 'Saint-Jean', x: -634, z: 241, rate: 0.62, vol: 1.5, peal: true },
  { name: 'Saint-Paul', x: -679, z: -358, rate: 0.98, vol: 0.85 },
  { name: 'Saint-Georges', x: -603, z: 906, rate: 1.06, vol: 0.75 },
  { name: 'Saint-Martin d’Ainay', x: -554, z: 1005, rate: 0.74, vol: 0.9 },
];

const BED_GAIN = {
  'city-day': 0.55, 'city-night': 0.6, traffic: 0.7, 'street-calm': 0.75, square: 0.65, crowd: 0.7,
  'night-life': 0.55, birds: 0.6, park: 0.45, river: 0.8, quay: 0.7, wind: 0.55, 'wind-strong': 0.6,
  rain: 0.8, 'rain-roof': 0.75, 'fourviere-night': 0.75, 'fourviere-day': 0.7, terrace: 0.6, fastfood: 0.6, mall: 0.5,
  supermarket: 0.55, hospital: 0.6, office: 0.55, gym: 0.6, warehouse: 0.7,
};

// Inside: the room's bed and the music its speakers play (a station of the
// radio, quiet, through the ceiling speakers), by interior id.
const ROOMS = [
  [/^club$/, 'crowd', null], // (its music: nightlife.js)
  [/mcdo/, 'fastfood', 'fourviere'], [/starbucks/, 'terrace', 'jazz'],
  [/bouchon|comptoir/, 'terrace', 'musette'], [/tabac/, 'terrace', null],
  [/monoprix/, 'supermarket', 'fourviere'], [/hm|courir|sephora|orange|fnac/, 'mall', 'gones'],
  [/fitness/, 'gym', 'canut'], [/hopital/, 'hospital', null], [/commissariat/, 'office', null],
  [/entrepot/, 'warehouse', null], [/planque|loft|haussmann|studio|arsenal|boulange|pharmacie|pralus|tourisme/, 'none', null],
];
// (the H&M plays pop, not hip-hop)
const SHOP_STATION = { hm: 'fourviere', sephora: 'fourviere' };

export class Soundscape {
  constructor(game) {
    this.game = game;
    this.beds = null;
    this.senseT = 0;
    this.env = { closed: 0, water: 0, green: 0, plaza: 0, road: 0, traffic: 0, crowd: 0, elev: 0, flee: 0, narrow: 0, metroD: 1e9, metroX: 0, metroZ: 0 };
    this.lastHour = -1;
    this.strikes = [];
    this.pass = new Map(); // car -> voice of its pass-by
    this.cooT = 3; this.dogT = 20;
    this.stepPhase = 0;
    this.lastFlee = 0; this.panicT = 0; this.screamT = 0;
  }

  get audio() { return this.game.audio; }

  ensure() {
    if (this.beds || !this.audio.ctx) return !!this.beds;
    this.beds = {};
    for (const [name, gain] of Object.entries(BED_GAIN)) {
      const url = bedUrl(name);
      if (url) this.beds[name] = new Bed(this.audio, url, this.audio.amb, { gain });
    }
    // The peal of the Angelus: streamed too, placed by hand.
    const pu = bedUrl('peal');
    if (pu) {
      const c = this.audio.ctx;
      this.pealPan = c.createStereoPanner ? c.createStereoPanner() : null;
      const out = this.pealPan || this.audio.amb;
      if (this.pealPan) this.pealPan.connect(this.audio.amb);
      this.peal = new Bed(this.audio, pu, out, { gain: 1, xfade: 4 });
      this.pealLeft = 0;
    }
    const mu = bedUrl('metro');
    if (mu) {
      const c = this.audio.ctx;
      this.metroPan = c.createStereoPanner ? c.createStereoPanner() : null;
      if (this.metroPan) this.metroPan.connect(this.audio.amb);
      this.metro = new Bed(this.audio, mu, this.metroPan || this.audio.amb, { gain: 0.8 });
    }
    this.audio.rainRecorded = !!this.beds.rain;
    return true;
  }

  // ------------------------------------------------------------ sensing

  sense() {
    const g = this.game, a = this.audio, grid = g.grid, e = this.env;
    const x = a.lx, z = a.lz;
    if (grid) {
      let closed = 0, nc = 0, water = 0, green = 0, plaza = 0, road = 0, n = 0;
      const RINGS = [6, 14, 30, 60];
      for (let ri = 0; ri < RINGS.length; ri++) {
        const r = RINGS[ri];
        for (let k = 0; k < 12; k++) {
          const ang = k * Math.PI / 6 + ri * 0.26;
          const t = grid.type(x + Math.cos(ang) * r, z + Math.sin(ang) * r);
          if (ri < 2) { nc++; if (t === 2) closed++; }
          if (t === 3) water = Math.max(water, 1 - r / 75);
          if (ri < 3) { n++; if (t === 6) green++; if (t === 5) plaza++; if (t === 1) road++; }
        }
      }
      e.closed = closed / nc; e.water = water;
      e.green = green / n; e.plaza = plaza / n; e.road = road / n;
      // How narrow: the walls each way along four axes (1 m steps to 10 m);
      // the tightest axis with walls on both sides gives the width.
      let width = 99;
      for (let k = 0; k < 4; k++) {
        const ang = k * Math.PI / 4, cx = Math.cos(ang), cz = Math.sin(ang);
        let d1 = 99, d2 = 99;
        for (let r = 1; r <= 10; r++) {
          if (d1 === 99 && grid.type(x + cx * r, z + cz * r) === 2) d1 = r;
          if (d2 === 99 && grid.type(x - cx * r, z - cz * r) === 2) d2 = r;
          if (d1 < 99 && d2 < 99) break;
        }
        width = Math.min(width, d1 + d2);
      }
      e.narrow = smooth(13, 5, width);
    }
    // The nearest metro mouth (its breath comes up the stairs).
    const st = g.world && g.world.metroStations;
    e.metroD = 1e9;
    if (st) for (const s of st) for (const m of s.entrances) {
      const d = Math.hypot(m.x - x, m.z - z);
      if (d < e.metroD) { e.metroD = d; e.metroX = m.x; e.metroZ = m.z; }
    }
    // Cars moving nearby.
    let tr = 0;
    const cars = g.awake || g.vehicles || [];
    const pl = g.player, own = pl && pl.vehicle;
    for (let i = 0; i < cars.length; i++) {
      const v = cars[i];
      if (!v || v.removed || v === own || v.isBoat || v.isHeli) continue;
      const sp = Math.abs(v.speed || 0);
      if (sp < 1) continue;
      const dx = v.x - x, dz = v.z - z, d2 = dx * dx + dz * dz;
      if (d2 > 6400) continue;
      tr += Math.min(1, sp / 9) / (1 + d2 / 225);
    }
    e.traffic = clamp(tr / 2.2, 0, 1);
    // People around, and how many run away.
    let cr = 0, flee = 0, newFlee = null, newD = 1e9;
    const peds = g.peds && g.peds.list;
    if (peds) {
      for (let i = 0; i < peds.length; i++) {
        const p = peds[i];
        if (!p || p.dead) continue;
        const dx = p.x - x, dz = p.z - z, d2 = dx * dx + dz * dz;
        if (d2 > 900) continue;
        cr += 1 / (1 + d2 / 120);
        if (p.state === 'flee') {
          flee++;
          // (someone who has just started running away: a cry, now and then)
          if (!p._fleeHeard) { p._fleeHeard = true; if (d2 < 625 && (!newFlee || d2 < newD)) { newFlee = p; newD = d2; } }
        } else p._fleeHeard = false;
      }
    }
    if (newFlee && this.screamT <= 0 && !g.interior && arand() < 0.5) {
      this.screamT = 0.8 + arand() * 1.6;
      a.vocal(arand() < 0.7 ? 'scream' : 'oh', newFlee.outfit && newFlee.outfit.female, newFlee.x, newFlee.z, 0.85, newFlee);
    }
    e.crowd = clamp(cr / 6, 0, 1);
    e.flee = flee;
    e.elev = Math.max(0, reliefAt(x, z) || 0);
  }

  // ------------------------------------------------------------- update

  update(dt) {
    const g = this.game, a = this.audio;
    if (!a.ctx || g.state !== 'play') { if (this.beds) for (const b of Object.values(this.beds)) { b.level(0); b.update(dt); } if (this.shopId) this.shopMusic(null); return; }
    if (!this.ensure()) return;
    const pl = g.player;
    this.screamT -= dt;
    if ((this.senseT -= dt) <= 0) { this.senseT = 0.25; this.sense(); }
    const e = this.env, sky = g.sky, w = g.weather || {};
    const night = sky ? sky.night : 0, h = sky ? sky.time : 12;
    const indoor = !!g.interior;
    const car = pl && pl.vehicle && !pl.vehicle.def.bike && !pl.vehicle.isBoat && !pl.vehicle.def.cycle;
    const rain = w.rain || 0;
    const B = this.beds;
    const set = (n, v) => { if (B[n]) B[n].level(v); };
    if (indoor) {
      // Inside: the room's own sound; the street comes through the walls.
      const room = this.room(), kind = room.bed;
      for (const n of Object.keys(B)) set(n, 0);
      if (kind !== 'none') set(kind, kind === 'terrace' ? 0.9 : 0.8);
      this.shopMusic(room.music);
      set(night > 0.5 ? 'city-night' : 'city-day', 0.25);
      set('rain-roof', rain * 0.9);
      a.muffle(0.8);
      a.setReverb(0.12, 0.25, 0.4);
    } else {
      const day = 1 - night;
      const lateNight = h >= 1 && h < 6;
      // Height: the hill of Fourvière (relief), the far west.
      const hill = smooth(18, 45, e.elev) * (a.lx < -820 ? 1 : 0);
      const highWind = smooth(25, 90, e.elev);
      set('city-day', (0.75 - 0.3 * hill) * day);
      set('city-night', (0.8 - 0.3 * hill) * night);
      const traffic = clamp(e.traffic * (0.6 + 0.6 * e.road) + e.road * 0.25 * (lateNight ? 0.3 : 1), 0, 1);
      set('traffic', traffic * (1 - hill * 0.5));
      // Pedestrian streets and squares: voices, steps, bikes, by day.
      const calm = clamp(1 - e.traffic * 1.5, 0, 1) * (1 - e.water * 0.7) * (1 - hill);
      set('street-calm', calm * day * (0.4 + 0.5 * e.closed) * (1 - rain * 0.6));
      set('square', calm * day * clamp(e.plaza * 2.5, 0, 1) * (1 - rain * 0.7));
      set('crowd', clamp(e.crowd * 1.1 - 0.1, 0, 1) * (1 - rain * 0.5));
      set('night-life', night * clamp(e.crowd * 1.4, 0, 1) * (h > 19 || h < 2 ? 1 : 0.3) * (1 - rain * 0.7));
      // Lawns, trees: December birds by day, more at dawn.
      const dawn = smooth(7, 8.5, h) * (1 - smooth(10, 12, h));
      const birdK = day * (1 - rain * 0.8) * (0.6 + 0.6 * dawn);
      set('birds', clamp(e.green * 3 + e.plaza * 0.6, 0, 1) * birdK);
      set('park', clamp(e.green * 2.5, 0, 1) * day * 0.6 * (1 - rain));
      // The rivers.
      set('river', e.water * 0.9);
      set('quay', smooth(0.3, 0.8, e.water) * 0.7);
      // Wind: up the hill, out in the open, in storms.
      const open = 1 - e.closed;
      const storm = (w.state === 'orage' ? 0.6 : 0) + rain * 0.25 + (w.overcast || 0) * 0.15;
      // (the street's wind where the player stands, its gusts heard as they
      // come through: systems/wind.js)
      const W = g.wind;
      if (W && W.on) {
        const u = W.here || 0;
        set('wind', clamp(highWind * 0.8 + smooth(1.5, 9, u) * 0.85 + e.water * 0.1, 0, 1));
        set('wind-strong', clamp(highWind * 0.5 + smooth(7, 16, u), 0, 1));
      } else {
        set('wind', clamp(highWind * 0.8 + open * 0.15 + storm * 0.6 + e.water * 0.2, 0, 1));
        set('wind-strong', clamp(highWind * 0.5 + storm - 0.4, 0, 1));
      }
      set('rain', rain * (car ? 0.25 : 1));
      set('rain-roof', car ? rain : 0);
      set('fourviere-day', hill * day);
      set('fourviere-night', hill * night);
      for (const n of ['terrace', 'fastfood', 'mall', 'supermarket', 'hospital', 'office', 'gym', 'warehouse']) set(n, 0);
      if (this.shopId) this.shopMusic(null);
      // In a closed car the city comes muffled.
      a.muffle(car ? 0.55 : 0);
      // The street's echo: more between close fronts, little in the open.
      a.setReverb(0.12 + 0.4 * e.closed + 0.25 * e.narrow, 0.35 + 0.35 * e.closed + 0.15 * e.narrow, e.narrow);
      this.passBys(dt, car);
      this.bells(dt, h);
      this.critters(dt, night, h);
      this.panic(dt);
    }
    for (const b of Object.values(B)) b.update(dt);
    if (this.peal) this.updatePeal(dt);
    if (this.metro) {
      const p = !g.interior && e.metroD < 30 && a.place(e.metroX, e.metroZ, 3, 30);
      this.metro.level(p ? p.g * smooth(26, 6, e.metroD) : 0);
      if (this.metroPan && p) this.metroPan.pan.setTargetAtTime(p.pan, a.ctx.currentTime, 0.3);
      this.metro.update(dt);
    }
  }

  roomId() { const i = this.game.interior; return String((i && i.def && i.def.id) || '').toLowerCase(); }

  room() {
    const id = this.roomId();
    for (const [re, bed, music] of ROOMS) if (re.test(id)) return { bed, music: SHOP_STATION[id] || music };
    return { bed: 'mall', music: null };
  }

  // The shop's music: what that station has on the air now, low and dull.
  shopMusic(want) {
    const a = this.audio, c = a.ctx;
    const radioOn = this.game.radio && this.game.radio.station >= 0;
    const id = want && !radioOn ? want : null;
    if (id === this.shopId) return;
    this.shopId = id;
    if (!this.shopTrack) {
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 5200;
      hp.connect(lp).connect(a.amb);
      this.shopTrack = new Track(a, hp);
      this.shopTrack.vol = 0.2;
    }
    if (!id) { this.shopTrack.stop(0.6); return; }
    const st = STATIONS.find((x) => x.id === id);
    if (!st) return;
    const play = () => {
      if (this.shopId !== id) return;
      const { track, offset } = onAir(st, performance.now() / 1000);
      const url = musicUrl(track.file);
      if (url) this.shopTrack.play(url, offset, 1.2, play);
    };
    play();
  }

  // Cars passing close: the recorded drive-by, started so that its loudest
  // moment falls when the car is nearest, then panned along with it.
  passBys(dt, inCar) {
    const g = this.game, a = this.audio, x = a.lx, z = a.lz;
    const cars = g.awake || [];
    const own = g.player && g.player.vehicle;
    for (const [v, s] of this.pass) {
      if (s.voice.dead || v.removed || a.ctx.currentTime > s.end) { this.pass.delete(v); continue; }
      a.move(s.voice, v.x, v.z, s.vol);
    }
    if (this.pass.size >= 4) return;
    for (let i = 0; i < cars.length; i++) {
      const v = cars[i];
      if (!v || v.removed || v === own || v.isBoat || v.isHeli || this.pass.has(v) || v.dead) continue;
      const sp = Math.abs(v.speed || 0);
      if (sp < 6) continue;
      const dx = v.x - x, dz = v.z - z;
      if (dx * dx + dz * dz > 1600) continue;
      const vx = v.vx, vz = v.vz;
      const vv = vx * vx + vz * vz;
      if (vv < 1) continue;
      const tca = -(dx * vx + dz * vz) / vv;
      if (tca < 0.4 || tca > 1.6) continue;
      const cx = dx + vx * tca, cz = dz + vz * tca, miss = Math.hypot(cx, cz);
      if (miss > 9) continue;
      if (v._passT && g.time - v._passT < 8) continue;
      v._passT = g.time;
      if (v.def && v.def.cycle) continue;
      const bike = v.def && v.def.bike;
      const grp = bike ? 'pass-scooter' : 'pass-car';
      const buf = a.bank && a.bank.get(grp);
      if (!buf) return;
      const peak = buf._peak ?? (buf._peak = peakTime(buf));
      const vol = clamp(0.35 + sp / 25, 0.3, 1) * (1 - miss / 14) * (inCar ? 0.6 : 1);
      // (rate with the speed: a recorded car at ~50 km/h)
      const rate = clamp(0.85 + sp / 40, 0.85, 1.25);
      const offset = Math.max(0, peak - tca * rate);
      const voice = a.play(grp, { x: v.x, z: v.z, vol, ref: 6, max: 60, rate, vary: 0.03, offset: offset / buf.duration, rev: 0.5 });
      if (voice) this.pass.set(v, { voice, vol, end: a.ctx.currentTime + (buf.duration - offset) / rate });
      if (this.pass.size >= 4) return;
    }
  }

  // The hours: the nearest churches strike them (8 h to 20 h, a church a
  // few seconds after another); the Angelus peal rings at noon and at 7 pm
  // from Saint-Jean and Fourvière.
  bells(dt, h) {
    const a = this.audio, hour = Math.floor(h);
    if (this.lastHour < 0) this.lastHour = hour;
    if (hour !== this.lastHour) {
      this.lastHour = hour;
      if (hour >= 8 && hour <= 20) {
        const near = CHURCHES.map((c) => ({ c, d: Math.hypot(c.x - a.lx, c.z - a.lz) / c.vol })).sort((p, q) => p.d - q.d).slice(0, 2);
        const n = hour % 12 || 12;
        near.forEach(({ c }, i) => {
          for (let k = 0; k < n; k++) this.strikes.push({ c, at: i * 5.5 + k * 1.9 });
        });
      }
      if ((hour === 12 || hour === 19)) this.pealLeft = 70;
    }
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      if ((s.at -= dt) > 0) continue;
      this.strikes.splice(i, 1);
      a.play('bell', { x: s.c.x, z: s.c.z, vol: 1.2 * s.c.vol, ref: 60, max: 1800, rate: s.c.rate, vary: 0.01, delay: true, bus: 'amb', rev: 1.5 });
    }
  }

  updatePeal(dt) {
    const a = this.audio;
    let best = null, bd = 1e9;
    for (const c of CHURCHES) if (c.peal) { const d = Math.hypot(c.x - a.lx, c.z - a.lz); if (d < bd) { bd = d; best = c; } }
    const p = best && a.place(best.x, best.z, 80, 2200);
    this.pealLeft = Math.max(0, this.pealLeft - dt);
    const fade = clamp(this.pealLeft / 6, 0, 1) * clamp((70 - this.pealLeft) / 3, 0, 1);
    this.peal.level(p && !this.game.interior ? p.g * 1.1 * fade : 0);
    if (this.pealPan && p) this.pealPan.pan.setTargetAtTime(p.pan, a.ctx.currentTime, 0.3);
    this.peal.update(dt);
  }

  // Pigeons cooing by their flock, dogs barking far off at night.
  critters(dt, night, h) {
    const g = this.game, a = this.audio;
    if ((this.cooT -= dt) <= 0) {
      this.cooT = 1.5 + arand() * 4;
      const fl = g.pigeons && g.pigeons.flocks;
      if (fl && night < 0.7) {
        let best = null, bd = 400;
        for (const f of fl) {
          if (f.mode !== 'ground' || !f.birds.length) continue;
          const b = f.birds[0], d = (b.x - a.lx) ** 2 + (b.z - a.lz) ** 2;
          if (d < bd) { bd = d; best = b; }
        }
        if (best) a.play('pigeon', { x: best.x + (arand() - 0.5) * 3, z: best.z + (arand() - 0.5) * 3, vol: 0.4, ref: 2, max: 30, vary: 0.08, bus: 'amb' });
      }
    }
    if ((this.dogT -= dt) <= 0) {
      this.dogT = 12 + arand() * 30;
      if (night > 0.6 || h < 7) {
        const ang = arand() * Math.PI * 2, r = 120 + arand() * 200;
        a.play('dog-far', { x: a.lx + Math.cos(ang) * r, z: a.lz + Math.sin(ang) * r, vol: 1.6, ref: 30, max: 500, bus: 'amb', rev: 2 });
      }
    }
  }

  // Shots and the crowd runs screaming.
  panic(dt) {
    const e = this.env, a = this.audio;
    this.panicT -= dt;
    if (e.flee >= 4 && e.flee > this.lastFlee + 2 && this.panicT <= 0) {
      this.panicT = 12;
      const ang = arand() * Math.PI * 2;
      a.play('panic', { x: a.lx + Math.cos(ang) * 10, z: a.lz + Math.sin(ang) * 10, vol: clamp(e.flee / 10, 0.3, 0.8), ref: 8, max: 80 });
    }
    this.lastFlee = e.flee;
  }

  // ----------------------------------------------------------- footsteps

  // The player's steps, by what is underfoot (called each frame on foot).
  // phase: the gait phase (two steps a cycle of 2π), speed m/s.
  steps(phase, speed, x, z, floor) {
    const a = this.audio;
    if (!a.bank || speed < 0.4) { this.stepPhase = phase; return; }
    const k = Math.floor(phase / Math.PI);
    if (k === Math.floor(this.stepPhase / Math.PI)) { this.stepPhase = phase; return; }
    this.stepPhase = phase;
    const run = speed > 3.2;
    const surf = floor || this.surface(x, z);
    const wet = (this.game.weather && this.game.weather.wet) || 0;
    // (in snow: a muffled crunch, the snow packing under the sole: snow.js)
    const pl = this.game.player, I = !floor && pl && pl.ice && pl.ice.d;
    if (I && I.cover > 0.5 && !this.game.interior) {
      a.play('step-gravel', { vol: (run ? 0.3 : 0.2) * (I.slush > 0.5 ? 0.7 : 1), bus: 'own', rate: (I.slush > 0.5 ? 0.9 : 0.62) + 0.08 * arand(), vary: 0.05, rev: 0, dur: 0.16 });
      return;
    }
    const grp = surf === 'stone' && wet > 0.5 && arand() < 0.35 ? 'step-wet' : `step-${surf}`;
    a.play(a.bank.has(grp) ? grp : 'step-stone', {
      vol: (run ? 0.42 : 0.26) * (surf === 'grass' ? 0.8 : 1), bus: 'own', rate: run ? 1.05 : 0.95, vary: 0.07, rev: 0,
    });
  }

  // Floors indoors: boards at home, tiles and stone in shops and bars.
  floorOf() { return /planque|loft|haussmann|studio|bouchon|comptoir/.test(this.roomId()) ? 'wood' : 'stone'; }

  surface(x, z) {
    const g = this.game;
    if (g.interior) return 'wood';
    const t = g.grid ? g.grid.type(x, z) : 0;
    if (t === 6) return 'grass';
    // (Bellecour's red gravel: the square's own ground, inside its kerbs)
    if (t === 5 && inSquare(x, z, 6)) return 'gravel';
    return 'stone';
  }
}

function peakTime(buf) {
  const d = buf.getChannelData(0), step = 256;
  let best = 0, bi = 0;
  for (let i = 0; i < d.length; i += step) {
    let s = 0;
    for (let j = i; j < Math.min(d.length, i + step); j++) s += d[j] * d[j];
    if (s > best) { best = s; bi = i; }
  }
  return bi / buf.sampleRate;
}
