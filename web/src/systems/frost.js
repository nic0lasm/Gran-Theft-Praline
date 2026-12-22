// Frost and ice on Lyon's streets. December nights under a clear sky go
// below zero more often than not (Lyon-Bron: about twelve days of frost in
// December), and what was wet freezes: the film of water left by the rain
// turns into black ice, the puddles into plates of ice, and a clear, calm
// night lays hoarfrost on the lawns, the pavements and the bridges.
//
// - Air: the month's mean low at dawn and high mid-afternoon (Météo-France
//   normals, Lyon-Bron 1991-2020), each day a few degrees off them (a day's
//   own weather, from its date: some nights are mild, some hard), colder
//   under a clear night sky, milder under clouds, a few degrees colder still
//   in a spell of « gel » (dry cold under a high, the weather's own state).
// - Surfaces lose heat to a clear night sky and fall below the air: a lawn
//   (grass blades insulated from the soil) 4-6 °C on a calm clear night,
//   the road 1-3 °C (the ground under it gives heat back), a bridge deck in
//   between (air above and below it, no ground under it: bridges freeze
//   first). Clouds and fog take most of it away, wind stirs it back up. By
//   day a low December sun warms the dark asphalt above the air. Each
//   follows its target with an hour or so of lag.
// - Ice: below 0 °C the water lying on the ground freezes: the thin film in
//   a quarter of an hour, a puddle a couple of centimetres deep in a few
//   hours; above it they thaw again. Frozen water does not dry. Rain
//   falling on a frozen street freezes as it lands (pluie verglaçante).
// - Hoarfrost: water vapour freezing straight onto a surface below the
//   frost point (humid Lyon winter nights: about 1.5 °C under the air), so
//   on clear nights and in freezing fog; gone in the morning sun.
// - Grip: a car tyre on asphalt holds 0.9 dry; on black ice ~0.15-0.25, on
//   a frozen puddle's smooth plate 0.07 near 0 °C (wet ice is the
//   slipperiest) to ~0.2 at -10 °C, on hoarfrost ~0.4 (road friction
//   surveys, PIARC). A shoe holds the same ice a little less well. These
//   are read per wheel (surfaces.js) and under each foot: people walking
//   on ice need a friction of ~0.17 at 1.4 m/s (the heel strike, more the
//   longer the stride), ~0.3 running, so they shorten their steps and slow
//   down, and still slip; a slip ends on the ground one time in three
//   walking, most of the time running (peds.js gait, player.js).
// - Car glass (systems/glazing.js): a parked car's windows look at the sky
//   through no ground and no insulation, thin glass over a cold cabin:
//   on a clear calm night they fall 4-5 °C under the air, below the road, so
//   the windscreens are white on mornings when the street is not (frost
//   on the glass at +2 or +3 °C of air). Sunlit, the dark cabin behind
//   them warms them fast.
// - Drawn (groundDetail.js uFrost, uFrostB on the bridge decks, grassTufts):
//   the frozen puddles milky with cracks and bubbles, no rain ripples on
//   ice, hoarfrost whitening the lawns and dusting the pavements (less on
//   the carriageway, which traffic keeps clearer).

import { clamp, makeRng } from '../util.js';
import { WEATHER } from './weather.js';
import { GROUND_FX } from '../world/groundDetail.js';
import { isWater } from '../world/riverScene.js';

const rnd = makeRng(0x1ce5a7);
// Lyon's mean daily low and high by month (°C, Météo-France normals,
// Lyon-Bron 1991-2020, rounded).
const LOW = [0.9, 1.4, 4.0, 6.6, 10.6, 14.2, 16.4, 16.0, 12.4, 9.2, 4.6, 1.8];
const HIGH = [7.2, 9.0, 13.5, 16.9, 21.0, 25.0, 27.8, 27.3, 22.8, 17.6, 11.4, 7.8];
const DAY_SD = 3.2; // °C: how far a day's own weather takes it off the normals
const TAU = 55; // s (real) for a surface to follow its target: ~75 game minutes
const DEW = 1.5; // °C under the air: the frost point of a humid winter night

// A day's offset from the normals (°C), from its date: the sum of three
// hashes (bell-shaped), DAY_SD wide.
function dayOff(d) {
  const n = d.getFullYear() * 372 + d.getMonth() * 31 + d.getDate();
  let s = 0;
  for (let k = 0; k < 3; k++) {
    let h = Math.imul(n + k * 7919, 2654435761) >>> 0;
    h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
    s += (h >>> 0) / 4294967296;
  }
  return (s - 1.5) / 0.5 * DAY_SD;
}

// The ground shader's integer hash noise (groundDetail.js gdPNoise, the
// same bits as puddles.js): where the black ice lies in patches.
function phash(ix, iz) {
  let h = (Math.imul(ix + 32768, 1597334677) ^ Math.imul(iz + 32768, 3812015801)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; h = Math.imul(h, 3266489917) >>> 0; h ^= h >>> 16;
  return (h >>> 8) / 16777216;
}
function pnoise(px, pz) {
  const ix = Math.floor(px), iz = Math.floor(pz);
  let fx = px - ix, fz = pz - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = phash(ix, iz), b = phash(ix + 1, iz), c = phash(ix, iz + 1), d = phash(ix + 1, iz + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
const smooth = (e0, e1, x) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

// Where the film of water lies thick enough to make a patch of black ice
// (the low spots, the gutter side), as the shader draws it (gdBlack).
export function blackPatch(x, z) {
  return smooth(0.38, 0.58, pnoise(x * 0.23 + 5.0, z * 0.23 + 5.0) * 0.7 + pnoise(x * 0.9 + 17.0, z * 0.9 + 17.0) * 0.3);
}

// Friction of ice (car tyre or shoe): wet ice near 0 °C is the slipperiest,
// colder ice holds better.
const muIce = (t) => 0.07 + 0.013 * clamp(-t, 0, 10);
// Hoarfrost: the crystals roll under a tyre's tread (~0.4 on the road, a
// frosted lawn ~0.28); a sole's rubber bites through them better.
const rimeMu = (kind, foot) => (kind === 3 ? (foot ? 0.4 : 0.28) : foot ? 0.5 : 0.4);

// One kind of place's state: its surface temperatures (°C) and what lies
// frozen on it (0-1: the share of the film, of the puddles frozen; the
// hoarfrost on the paving and on the lawns; a parked car's glass and the
// hoarfrost on it).
const site = () => ({ road: 5, grass: 5, film: 0, pud: 0, rime: 0, rimeG: 0, glass: 5, rimeV: 0 });

export class Frost {
  constructor(game) {
    this.game = game;
    this.ta = 5; // air (°C)
    // In the shade (most December streets: a sun 20° up is hidden behind
    // five storeys all day), in the sun, on the bridge decks.
    this.sh = site(); this.lt = site(); this.dk = site();
    this.cold = 0; // the « gel » spell (0-1)
    this.forced = null; // tests: { ta } or { road, grass, deck }
    this.test = null; // tests: rectangles of ice (at())
    this.icy = 0;
    this.on = false;
    this.told = 0;
    this.warmed = false;
    this.split = false;
    this.water = new Map();
    this.sunDir = { x: 0, y: -1, z: 0 };
    this.lit = new Map(); // 2 m cells: in the sun (1) or not (0), for the sun as it was
    this.litKey = '';
    this.stats = { slips: 0, falls: 0, feet: 0, rays: 0 };
  }

  // (the shade's, which most of the street is: phone.js, tests)
  get road() { return this.sh.road; }
  get grass() { return this.sh.grass; }
  get deck() { return this.dk.road; }
  get film() { return this.sh.film; }
  get pud() { return this.sh.pud; }
  get rime() { return this.sh.rime; }
  get rimeG() { return this.sh.rimeG; }
  get rimeB() { return this.dk.rime; }

  // Air temperature now (°C).
  air() { return this.ta; }

  airTarget() {
    const g = this.game, sk = g.sky, d = sk.date, m = d ? d.getMonth() : 11, h = sk.time;
    const W = g.weather;
    // (coldest at 6 h, warmest at 15 h; past 15 h it heads for tomorrow's low)
    const f = h >= 6 && h <= 15 ? 0.5 - 0.5 * Math.cos(Math.PI * (h - 6) / 9) : 0.5 + 0.5 * Math.cos(Math.PI * ((h < 6 ? h + 24 : h) - 15) / 15);
    let off = 0;
    if (d) {
      off = dayOff(d);
      // (from 15 h on it heads for tomorrow's; till 6 h some of yesterday's
      // is left)
      if (h > 15 || h < 6) {
        const t = new Date(d.getTime()); t.setDate(t.getDate() + (h > 15 ? 1 : -1));
        off += (dayOff(t) - off) * (h > 15 ? 1 - f : f);
      }
    }
    const oc = W ? W.overcast : 0, night = sk.night ?? 0;
    // A clear night colder, a cloudy one milder; a sunny day a little warmer.
    const sky = night * (1.6 * oc - 1.0) + (1 - night) * 0.8 * (1 - oc);
    return LOW[m] + (HIGH[m] - LOW[m]) * f + off * (1 - 0.3 * f) + sky - 1.5 * WEATHER.rain - 5 * this.cold;
  }

  // Each surface's target: the air, less what it radiates to a clear night
  // sky, plus what the sun gives it by day where it reaches (less in a
  // wind, which carries the warmth off).
  targets(ta, env) {
    const g = this.game, sk = g.sky, oc = WEATHER.overcast, fog = WEATHER.fog;
    const wind = g.wind ? g.wind.here || 0 : 2;
    const clear = (1 - 0.9 * oc) * (1 - 0.8 * fog) / (1 + Math.max(0, wind - 1) / 2.5);
    const night = env ? env.night : sk.night ?? 0;
    let sun = 0;
    if (env) sun = env.sun;
    else if (sk.sun && sk.sun.intensity > 0) {
      const p = sk.sun.position, t = sk.sun.target.position, l = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) || 1;
      sun = Math.max(0, (p.y - t.y) / l);
    }
    const gain = 9 * sun * (1 - 0.85 * oc) * (1 - 0.8 * fog) / (1 + wind / 5);
    // (the radiative loss shrinks as the day comes; the diffuse light of
    // the sky gives the shade a little)
    const loss = clear * (0.25 + 0.75 * night), diff = 0.6 * sun;
    // (third: a parked car's glass, 4.4 °C under the air on a clear calm
    // night, nearly a lawn's; in the sun the dark cabin behind it makes a
    // greenhouse)
    return {
      sh: [ta - 2.2 * loss + diff, ta - 5.2 * loss + diff * 0.5, ta - 4.4 * loss + diff * 0.4],
      lt: [ta - 2.2 * loss + gain, ta - 5.2 * loss + gain * 0.45, ta - 4.4 * loss + gain * 0.9],
      dk: [ta - 3.4 * loss + gain * 0.55, ta - 5.2 * loss + gain * 0.45, ta - 4.4 * loss + gain * 0.9],
    };
  }

  // Pinned by a test: temperatures held ({ ta, road, grass, deck, glass }),
  // frozen shares ({ film, pud, rime, rimeG, rimeV }), in the sun and the
  // shade alike. (The glass follows the road's pin unless given its own.)
  set(o) {
    this.forced = o || null;
    for (const S of [this.sh, this.lt, this.dk]) {
      if (!o) break;
      if (o.road !== undefined) { S.road = S === this.dk ? o.deck ?? o.road - 1 : o.road; S.grass = o.grass ?? o.road - 2; S.glass = o.glass ?? o.road - 1.5; }
      else if (o.glass !== undefined) S.glass = o.glass;
      if (o.film !== undefined) S.film = o.film;
      if (o.pud !== undefined) S.pud = o.pud;
      if (o.rime !== undefined) { S.rime = o.rime; S.rimeG = o.rimeG ?? o.rime; S.rimeV = o.rimeV ?? o.rime; }
      else if (o.rimeV !== undefined) S.rimeV = o.rimeV;
    }
    if (o && o.ta !== undefined) this.ta = o.ta;
    this.publish();
  }

  // The night behind the game's first frame: run the last hours so the
  // morning finds what the night left (frost, ice), not a bare street.
  warm() {
    const g = this.game, sk = g.sky;
    if (!sk || !g.weather) return;
    this.warmed = true;
    this.cold = g.weather.state === 'gel' ? 1 : 0;
    const t0 = sk.time, n0 = sk.night, env = { night: 0, sun: 0 };
    // (from 14 hours back, every 10 game minutes; the day's light and the
    // sun's height at noon from the month: ~20° in December)
    const m = sk.date ? sk.date.getMonth() : 11, len = [9, 10.3, 11.8, 13.4, 14.8, 15.6, 15.2, 14, 12.4, 10.9, 9.5, 8.7][m], noon = 12.7;
    const top = Math.sin((90 - 45.76 + 23.44 * Math.sin((m - 2.7) / 12 * 2 * Math.PI)) * Math.PI / 180);
    for (let k = 84; k >= 0; k--) {
      let h = t0 - k / 6;
      if (h < 0) h += 24;
      sk.time = h;
      const u = (h - noon) / (len / 2);
      env.sun = Math.abs(u) < 1 ? top * Math.cos(u * Math.PI / 2) : 0;
      env.night = sk.night = clamp(1 - (env.sun + 0.03) / 0.1, 0, 1);
      this.step(10 * 60 * sk.dayLength / 86400, true, env);
    }
    sk.time = t0; sk.night = n0;
  }

  update(dt) {
    const g = this.game;
    if (!g.sky || !g.weather) return;
    if (!this.warmed) this.warm();
    this.step(dt, false);
    // The sun's way: where it reaches the ground (sunlit()) is kept for it.
    const sk = g.sky, sun = sk.sun;
    let sx = 0, sy = -1, sz = 0;
    if (sun && sun.intensity > 0) {
      const p = sun.position, t = sun.target.position, l = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) || 1;
      sx = (p.x - t.x) / l; sy = (p.y - t.y) / l; sz = (p.z - t.z) / l;
    }
    const D = this.sunDir;
    if (Math.abs(sx - D.x) + Math.abs(sy - D.y) + Math.abs(sz - D.z) > 0.01) { D.x = sx; D.y = sy; D.z = sz; this.lit.clear(); }
    if (!this.on) return;
    // The first freeze of a spell, said once.
    if (g.hud && g.state === 'play' && !g.interior) {
      const ice = Math.max(this.sh.film * WEATHER.wet, this.sh.pud * smooth(0.3, 0.75, WEATHER.wet));
      if (ice > 0.4 && this.told < 1) { this.told = 1; g.hud.toast(WEATHER.rain > 0.15 ? 'Pluie verglaçante : la pluie gèle en touchant le sol.' : 'Verglas sur Lyon : les flaques ont gelé, la chaussée et les trottoirs glissent.'); }
      else if (ice < 0.05 && this.told === 1 && this.sh.road > 1) { this.told = 0; g.hud.toast('Le verglas fond.'); }
    }
  }

  // The state that holds at (x, z): a bridge deck, in the sun, in the shade.
  siteAt(x, z) { return this.deck(x, z) ? this.dk : this.split && this.sunlit(x, z) ? this.lt : this.sh; }

  // Over a river (a bridge deck)? The rivers' outlines are long rings:
  // the answer is kept per 2 m cell (it never changes).
  deck(x, z) {
    const key = Math.floor(x / 2) * 65536 + Math.floor(z / 2);
    let v = this.water.get(key);
    if (v === undefined) {
      if (this.water.size > 200000) this.water.clear();
      v = isWater(Math.floor(x / 2) * 2 + 1, Math.floor(z / 2) * 2 + 1);
      this.water.set(key, v);
    }
    return v;
  }

  // Is (x, z) in the sun now? A ray towards it over the buildings' real
  // heights (roofTops.js), 2 m steps out to 90 m; kept per 2 m cell until
  // the sun has moved.
  sunlit(x, z) {
    const D = this.sunDir;
    if (D.y < 0.03) return 0;
    const ix = Math.floor(x / 2), iz = Math.floor(z / 2), key = ix * 65536 + iz;
    let v = this.lit.get(key);
    if (v !== undefined) return v;
    const tops = this.game.world && this.game.world.roofTops;
    v = 1;
    if (tops) {
      const h = Math.hypot(D.x, D.z) || 1e-6, ux = D.x / h, uz = D.z / h, rise = D.y / h;
      const cx = ix * 2 + 1, cz = iz * 2 + 1;
      // (2 m steps near the cell, 4 m further: no building is thinner)
      for (let d = 2; d <= 90; d += d < 20 ? 2 : 4) {
        const y = 0.3 + d * rise;
        if (y > 60) break;
        if (tops.top(cx + ux * d, cz + uz * d) > y) { v = 0; break; }
      }
      this.stats.rays++;
    }
    if (this.lit.size > 40000) this.lit.clear();
    this.lit.set(key, v);
    return v;
  }

  step(dt, quiet, env) {
    const g = this.game, W = g.weather;
    const gel = W.state === 'gel' ? 1 : 0;
    this.cold += (gel - this.cold) * Math.min(1, dt / 120);
    const F = this.forced;
    if (F && F.ta !== undefined) this.ta = F.ta;
    else this.ta += (this.airTarget() - this.ta) * Math.min(1, dt / 20);
    const T = F && (F.road !== undefined || F.glass !== undefined) ? null : this.targets(this.ta, env), k = Math.min(1, dt / TAU);
    // (thin glass follows its target faster than the ground)
    const kg = Math.min(1, dt / (TAU * 0.6));
    // Water freezes and thaws (rates per real second at the game's day
    // length: a film in ~15 game minutes at -2 °C, a puddle in ~3 hours).
    const s = 1080 / g.sky.dayLength;
    const fz = (v, t, a, b) => (t < 0 ? Math.min(1, v + dt * s * a * Math.min(4, -t)) : Math.max(0, v - dt * s * b * Math.min(4, t)));
    // Hoarfrost: below 0 °C and below the frost point; freezing fog lays it
    // faster (rime on everything). A thaw takes it away in an hour or two.
    const rim = (v, t) => {
      const dep = Math.min(t, this.ta - DEW);
      if (dep < 0 && t < 0) return Math.min(1, v + dt * s * 0.006 * Math.min(4, -dep) * (1 + 2.5 * WEATHER.fog) * (1 - 0.8 * WEATHER.rain));
      return Math.max(0, v - dt * s * (t > 0 ? 0.006 * Math.min(4, t) + 0.002 : 0.0015));
    };
    for (const key of ['sh', 'lt', 'dk']) {
      const S = this[key];
      if (T) { S.road += (T[key][0] - S.road) * k; S.grass += (T[key][1] - S.grass) * k; S.glass += (T[key][2] - S.glass) * kg; }
      if (!(F && F.film !== undefined)) S.film = fz(S.film, S.road, 0.045, 0.03);
      if (!(F && F.pud !== undefined)) S.pud = fz(S.pud, S.road + 0.6, 0.0042, 0.006);
      if (!(F && F.rime !== undefined)) { S.rime = rim(S.rime, S.road); S.rimeG = rim(S.rimeG, S.grass); }
      // (glass: smooth and cold, it gathers hoarfrost faster than paving)
      if (!(F && (F.rime !== undefined || F.rimeV !== undefined))) { const r = rim(S.rimeV, S.glass); S.rimeV = r > S.rimeV ? Math.min(1, S.rimeV + (r - S.rimeV) * 1.6) : r; }
    }
    // Frozen water does not dry away (weather.js keeps it while it is ice).
    W.frozen = this.sh.film;
    // (how icy the roads are on the whole: drivers slow down, traffic.js)
    const wet = WEATHER.wet, sh = this.sh;
    this.icy = Math.max(sh.film * smooth(0.06, 0.3, wet), sh.pud * smooth(0.3, 0.75, wet) * 0.6, sh.rime * 0.5);
    let on = !!this.test;
    for (const S of [this.sh, this.lt, this.dk]) on = on || S.film > 0.01 || S.pud > 0.01 || S.rime > 0.01 || S.rimeG > 0.01;
    this.on = on;
    // (sun and shade only differ once the sun has worked on one: until
    // then no ray need be cast for the wheels and the feet)
    const sh2 = this.sh, lt = this.lt;
    this.split = Math.abs(sh2.film - lt.film) + Math.abs(sh2.pud - lt.pud) + Math.abs(sh2.rime - lt.rime) + Math.abs(sh2.rimeG - lt.rimeG) > 0.01;
    if (!quiet) this.publish();
  }

  publish() {
    const wet = WEATHER.wet, fw = smooth(0.06, 0.3, wet), fill = smooth(0.3, 0.75, wet);
    // (film ice: x; puddles: y; hoarfrost on the paving: z; on the lawns: w)
    const put = (u, S) => u.value.set(S.film * fw, S.pud * fill, S.rime, S.rimeG);
    put(GROUND_FX.uFrost, this.sh);
    put(GROUND_FX.uFrostS, this.lt);
    put(GROUND_FX.uFrostB, this.dk);
  }

  // Ice and frost at (x, z): { mu } the friction they leave on top of mu0
  // (what the ground holds there without them, a tyre or a shoe), and what
  // makes it (black, plate, rime: 0-1).
  at(x, z, mu0, kind, out, foot = false) {
    const o = out || { mu: mu0, black: 0, plate: 0, rime: 0, t: 0 };
    o.mu = mu0; o.black = o.plate = o.rime = 0; o.t = this.road; o.snow = o.cover = o.pack = o.slush = 0;
    if (!this.on || this.game.interior) return o;
    const sn = this.game.snow;
    // (laid by a test: rectangles { x0, x1, z0, z1, black, plate, rime, t })
    if (this.test) {
      for (const r of this.test) {
        if (x < r.x0 || x > r.x1 || z < r.z0 || z > r.z1) continue;
        const t = r.t ?? -2;
        let mu = mu0;
        o.t = t;
        if (r.black) { o.black = r.black; mu += (muIce(t) + 0.08 - mu) * r.black; }
        if (r.plate) { o.plate = r.plate; mu += (muIce(t) - mu) * r.plate; }
        if (r.rime) { o.rime = r.rime; const mr = rimeMu(kind, foot); if (mu > mr) mu += (mr - mu) * r.rime; }
        o.mu = mu;
        if (sn && sn.on) sn.at(x, z, kind, foot, o);
        return o;
      }
    }
    const pz = this.game.puddles;
    const deck = kind !== 3 && this.deck(x, z);
    const S = deck ? this.dk : this.split && this.sunlit(x, z) ? this.lt : this.sh;
    const t = kind === 3 ? S.grass : S.road;
    o.t = t;
    const wet = WEATHER.wet;
    const film = S.film;
    let mu = mu0;
    if (kind !== 3 && kind !== 2 && film > 0.02 && wet > 0.06) {
      // Black ice: the film frozen, thicker in its patches.
      const b = film * smooth(0.06, 0.3, wet) * (0.35 + 0.65 * blackPatch(x, z));
      o.black = b;
      mu += (muIce(t) + 0.08 - mu) * b;
    }
    if (S.pud > 0.02 && wet > 0.3 && pz) {
      // A frozen puddle: a smooth plate of ice.
      const d = pz.pudDepth(x, z);
      if (d > 0.0015) {
        const p = S.pud * smooth(0.0015, 0.006, d);
        o.plate = p;
        mu += (muIce(t) - mu) * p;
      }
    }
    let rime = kind === 3 ? S.rimeG : S.rime;
    // (on the carriageway the traffic keeps the lanes clear of it, the
    // gutters hold it: as the ground shader draws it)
    if (rime > 0.02 && kind === 0 && pz && pz.kind(x, z) === 0) rime *= 0.3 + 0.7 * smooth(-1.2, 0, pz.kerb(x, z));
    if (rime > 0.02) {
      // Hoarfrost: the crystals roll under the tread, the sole.
      o.rime = rime;
      const mr = rimeMu(kind, foot);
      if (mu > mr) mu += (mr - mu) * rime;
    }
    o.mu = mu;
    // Snow over it (snow.js): its own grip, over what lies under it.
    if (sn && sn.on) sn.at(x, z, kind, foot, o);
    return o;
  }

  // The weather's own frost, not one laid for a test: the player keeps his
  // car and his feet under him (the others slip as they will).
  get mild() { return !this.forced && !this.test && !(this.game.snow && this.game.snow.forced); }

  // Someone on foot (o: the player or a ped, with x, z): the friction under
  // the feet (sampled a few times a second), and each step's chance of
  // slipping at speed sp asking acc (m/s²) of the ground. Returns 0, or 1 a
  // slip caught (a stagger), 2 a slip that ends on the ground.
  feet(o, sp, acc, dt) {
    const F = o.ice || (o.ice = { mu: 0.8, t: 0, ph: rnd(), d: { mu: 0.8, black: 0, plate: 0, rime: 0, t: 0, snow: 0, cover: 0, pack: 0, slush: 0 } });
    if ((F.t -= dt) <= 0) {
      F.t = 0.12 + 0.1 * rnd();
      const pz = this.game.puddles;
      const k = pz ? pz.kind(o.x, o.z) : 1;
      this.at(o.x, o.z, k === 3 ? 0.55 : k === 2 ? 0.6 : 0.8, k < 0 ? 1 : k, F.d, true);
      F.mu = o === this.game.player && this.mild ? Math.max(0.52, F.d.mu) : F.d.mu;
    }
    if (F.mu > 0.5 || sp < 0.3) return 0;
    // (a step every ~0.55 s at a walk, ~0.33 s at a run)
    F.ph += dt * (1.6 + 0.25 * Math.min(sp, 7));
    if (F.ph < 1) return 0;
    F.ph -= 1;
    const p = slipChance(sp, acc, F.mu);
    if (!p || rnd() > p) return 0;
    this.stats.slips++;
    // (one slip in three ends on the ground at a walk, most of them at a run)
    const down = rnd() < 0.2 + 0.12 * Math.min(sp, 5.5);
    if (down) this.stats.falls++;
    return down ? 2 : 1;
  }

  // The walking pace someone careful keeps on this ground (m/s): short,
  // flat steps that ask no more than it holds.
  careful(o) {
    const mu = o.ice ? o.ice.mu : 0.8;
    // (and through deep snow, wading: snow.js)
    const sn = this.game.snow, wade = sn && o.ice && o.ice.d.snow > 2 ? 1.4 * sn.wade(o.ice.d.snow) : Infinity;
    return Math.min(wade, mu > 0.45 ? Infinity : Math.max(0.45, (mu - 0.02) / 0.09 * 0.9));
  }
}

// Friction a step needs (required coefficient of friction, gait studies):
// ~0.16 at a normal walk (heel strike), less with short careful steps, ~0.35
// at a run, plus what turning or braking asks of the ground.
export function needMu(sp, acc) {
  return 0.03 + 0.09 * Math.min(sp, 5) + 0.8 * Math.max(0, acc) / 9.81;
}

// One step on ground holding mu: the chance it slips.
export function slipChance(sp, acc, mu) {
  const need = needMu(sp, acc);
  if (need <= mu) return 0;
  return clamp((need - mu) / need * 0.4, 0, 0.6);
}
