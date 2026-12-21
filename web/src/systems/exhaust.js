// What comes out of the exhaust pipes. Until now no car breathed: a line
// of cars idling at a red light on a December morning stood as still as
// parked ones.
//
// The white of an exhaust plume is water. Burning a litre of petrol makes
// about a litre of water (a car's exhaust is ~9 % water vapour by mass, a
// diesel's lean idle ~2-3 %), let out warm into the street's air. As the
// jet mixes with the air its temperature and its water go from the pipe's
// to the air's along a straight line (each a weighted mean of the two, by
// the share χ of exhaust gas in the mix: the mixing line). The air can hold
// less water the colder it is, and that curve is bent (Magnus): a straight
// line from the hot wet gas to the cold air can pass above it. Where it
// does, the water the mix cannot hold condenses into tiny droplets, and
// the plume is white; further on, mixed with still more air, the droplets
// evaporate again and it is gone. That is the Schmidt-Appleman criterion of
// aircraft contrails, in the street. So the plume depends on the air: below
// ~10 °C in Lyon's humid winter a warm engine leaves a white wisp that
// thickens and lasts as it gets colder and damper (fog, rain, the end of a
// night), none on a mild dry afternoon; a diesel's lean exhaust carries
// too little water for much of one at idle.
//
// - Mixing: the condensed water a mix holds after the latent heat it gives
//   back (ql / (1 + L/cp · dqs/dT)), and how white a puff of it looks (the
//   optical depth of droplets of a few microns over the puff's width).
//   The time the mix takes to reach a share χ: the jet's dilution
//   χ = (1 + t/t0)^(-3/2), t0 ~0.08 s in still air at idle (a car's plume
//   mixed a hundredfold within about two seconds), quicker in a wind and in
//   the wake of a moving car, which tear it up.
// - Cold engine: in the first minutes the pipe and the silencer are colder
//   than the dew point of the gas (~50 °C): the water condenses on them,
//   gas comes out barely warm and saturated, with droplets of the water
//   that lay in the silencer: a thick white smoke even on a mild day, which
//   thins as the exhaust warms (kept to about a minute of play, like the
//   heater of glazing.js). A parked car is cold again within the hour.
// - Load: more gas the harder the engine works (idle a few litres a second,
//   ten times that flat out), hotter; a diesel's richer under load.
// - Engines: about one car in twelve in Lyon is electric (nothing comes
//   out), one in six a hybrid (its engine stops when it stands warm or
//   creeps along: a taxi rank stays silent), seven taxis in ten are
//   hybrids, a third of the TCL buses run on electricity (trolleybuses and
//   electric ones). Bicycles, boats and the tram have none.
// - The puffs go into the city's air (plumes.js: the wind, the gusts, a
//   wall in the way), a little buoyant from what heat is left in them; at
//   night the tail lights shine red through the plume behind the car,
//   brighter when it brakes.

import * as THREE from 'three';
import { clamp, makeRng } from '../util.js';
import { WEATHER } from './weather.js';
import { reliefAt } from '../world/relief.js';

const P = 99000; // Pa (Lyon, ~200 m)
const es = (T) => 611.2 * Math.exp(17.67 * T / (T + 243.5));
const qs = (T) => { const e = Math.min(es(T), 0.9 * P); return 0.622 * e / (P - 0.378 * e); };
const T0 = 0.076; // s: the jet's mixing time at idle in still air
const TAU_MIN = 0.03; // optical depth of a puff that can just be seen
const PIPE = 0.05; // m: tail pipe
const WARM = 70; // s (real) for a cold exhaust to warm through at idle
// Lyon-Bron mean relative humidity by month (%, Météo-France normals).
const RH_M = [84, 78, 72, 69, 72, 69, 64, 67, 73, 81, 84, 86];
const LOW = [0.9, 1.4, 4.0, 6.6, 10.6, 14.2, 16.4, 16.0, 12.4, 9.2, 4.6, 1.8];
const HIGH = [7.2, 9.0, 13.5, 16.9, 21.0, 25.0, 27.8, 27.3, 22.8, 17.6, 11.4, 7.8];
// The month's mean dew point (°C) from its mean temperature and humidity.
const TD_M = RH_M.map((rh, m) => {
  const t = (LOW[m] + HIGH[m]) / 2, a = Math.log(rh / 100) + 17.67 * t / (t + 243.5);
  return 243.5 * a / (17.67 - a);
});
const W_STEPS = 6, L_STEPS = 4;
const _q = new THREE.Vector3(), _f = new THREE.Vector3();

// What a mix of exhaust (te °C, water qe kg/kg) into air (ta °C, humidity
// rh) gives, χ from 1 down to 1/2000: the shares between which a puff is
// seen (hi near the pipe, lo where it has evaporated), its thickest
// optical depth and the share there. null when never seen.
export function mixLine(ta, rh, te, qe) {
  const qa = rh * qs(ta);
  let lo = 0, hi = 0, tp = 0, cp = 0;
  for (let k = 0; k <= 96; k++) {
    const chi = Math.pow(10, -3.3 + 3.3 * k / 96);
    const T = ta + chi * (te - ta), qt = qa + chi * (qe - qa);
    const s = qs(T), ds = (qs(T + 0.5) - s) / 0.5;
    const ql = Math.max(0, qt - s) / (1 + 2490 * ds);
    // (droplets of ~4 µm across the puff's width: τ = 3/2 · LWC · L / (ρw r))
    const tau = 469 * ql * Math.min(PIPE / chi, 1.6);
    if (tau > TAU_MIN) { if (!lo) lo = chi; hi = chi; }
    if (tau > tp) { tp = tau; cp = chi; }
  }
  return lo ? { lo, hi, tau: tp, chi: cp } : null;
}
// The time (s, still air at idle) the jet takes to be mixed down to χ.
export const mixTime = (chi) => T0 * (Math.pow(chi, -2 / 3) - 1);

// A vehicle's engine, from its type and a draw of its own.
function powertrain(v) {
  const d = v.def;
  if (!d || v.isBoat || v.isHeli || d.cycle || d.tram || d.skate || d.velov) return null;
  const r = makeRng((v.id * 2654435761) >>> 0)();
  if (d.bus) return r < 0.35 ? 'e' : 'd';
  if (d.bike) return d.moto ? 'p' : r < 0.3 ? 'e' : 'p';
  if (d.van) return d.ambulance && r < 0.1 ? 'h' : 'd';
  if (d.taxi) return r < 0.7 ? 'h' : r < 0.82 ? 'e' : 'd';
  if (d.police) return r < 0.1 ? 'h' : r < 0.45 ? 'd' : 'p';
  return r < 0.08 ? 'e' : r < 0.25 ? 'h' : r < 0.5 ? 'd' : 'p';
}

export class Exhaust {
  constructor(game) {
    this.game = game;
    this.on = true;
    this.forced = null; // tests: { ta, rh }
    this.env = { ta: 8, rh: 0.8, td: 4 };
    this.tab = null; this.tabT = 0;
    this.frame = 0;
    this.stats = { cars: 0, near: 0, smoking: 0, puffs: 0, emitted: 0 };
  }

  reset() { for (const v of this.game.vehicles) if (v.ex) v.ex.acc = 0; }

  // Pinned by a test: { ta (°C), rh (0-1) } (null frees them).
  set(o) { this.forced = o || null; this.tabT = 0; }

  // The air's humidity: the day's dew point (the month's mean, moved with
  // the day's warmth: a mild day is a damper one), so the air is dampest at
  // dawn; near saturation in rain, fog and snow; drier in a dry cold spell.
  humidity(ta) {
    const g = this.game, sk = g.sky, d = sk && sk.date, m = d ? d.getMonth() : 11, h = sk ? sk.time : 12;
    const f = h >= 6 && h <= 15 ? 0.5 - 0.5 * Math.cos(Math.PI * (h - 6) / 9) : 0.5 + 0.5 * Math.cos(Math.PI * ((h < 6 ? h + 24 : h) - 15) / 15);
    const norm = LOW[m] + (HIGH[m] - LOW[m]) * f;
    let td = TD_M[m] + 0.5 * (ta - norm) + 0.8 * WEATHER.overcast;
    if (g.frost) td -= 2 * g.frost.cold;
    const wetAir = Math.max(WEATHER.rain > 0.05 ? 1 : 0, WEATHER.fog, g.snow ? Math.min(1, g.snow.fall * 4) : 0);
    td += (ta - 0.4 - td) * clamp(wetAir, 0, 1);
    td = Math.min(td, ta - 0.6 + 0.4 * clamp(wetAir, 0, 1));
    return { td, rh: clamp(es(td) / es(ta), 0.2, 0.99) };
  }

  // The plume of every state of an engine (fuel, warmth, load) for the
  // air now: kept and remade every two seconds.
  table() {
    const E = this.env, F = this.forced, g = this.game;
    E.ta = F && F.ta !== undefined ? F.ta : g.frost ? g.frost.air() : 10;
    if (F && F.rh !== undefined) { E.rh = F.rh; E.td = NaN; } else { const H = this.humidity(E.ta); E.rh = H.rh; E.td = H.td; }
    const tab = this.tab || (this.tab = [new Array(W_STEPS * L_STEPS), new Array(W_STEPS * L_STEPS)]);
    const qa = E.rh * qs(E.ta);
    for (let fu = 0; fu < 2; fu++) for (let i = 0; i < W_STEPS; i++) for (let j = 0; j < L_STEPS; j++) {
      const w = i / (W_STEPS - 1), load = j / (L_STEPS - 1);
      // The gas at the pipe: from a cold exhaust, cooled on its walls to
      // saturation, spitting the water that lay in the silencer; then
      // carrying off the water the silencer gives back as it dries
      // (bump around half warm); warm and unsaturated once through.
      const te = E.ta + 45 + (15 + 30 * load) * w;
      const lam = fu ? 3.5 - 2.2 * load : 1; // diesel: lean at idle
      const qc = qa + 0.09 / lam + 0.32 * w * (1 - w) + 0.05 * (1 - w);
      const qe = Math.min(qc, qs(te)) + 0.02 * (1 - w) * (1 - w);
      const r = mixLine(E.ta, E.rh, te, qe);
      tab[fu][i * L_STEPS + j] = r ? { thi: mixTime(r.hi), tlo: mixTime(r.lo), tau: r.tau, chi: r.hi, te } : null;
    }
    return tab;
  }

  // The plume for an engine state (bilinear over warmth and load).
  look(fu, w, load, out) {
    const T = this.tab[fu];
    const x = clamp(w, 0, 1) * (W_STEPS - 1), y = clamp(load, 0, 1) * (L_STEPS - 1);
    const i = Math.min(W_STEPS - 2, Math.floor(x)), j = Math.min(L_STEPS - 2, Math.floor(y)), a = x - i, b = y - j;
    let thi = 0, tlo = 0, tau = 0, chi = 0, te = 0, s = 0;
    for (let n = 0; n < 4; n++) {
      const di = n & 1, dj = n >> 1, k = (di ? a : 1 - a) * (dj ? b : 1 - b);
      const c = T[(i + di) * L_STEPS + j + dj];
      if (!c || k <= 0) continue;
      thi += c.thi * k; tlo += c.tlo * k; tau += c.tau * k; chi += c.chi * k; te += c.te * k; s += k;
    }
    if (s < 0.5) return null;
    out.thi = thi / s; out.tlo = tlo / s; out.tau = tau / s; out.chi = chi / s; out.te = te / s;
    return out;
  }

  // A vehicle's engine state, made when first met: running traffic is warm,
  // a parked car has stood cold.
  meet(v) {
    const pt = powertrain(v);
    const d = v.def;
    // Where the gas comes out, in the chassis' frame (cars: under the rear
    // bumper on the left; scooters and motorbikes: the silencer's end).
    const loc = d.bike ? (d.moto ? { x: 0.17, y: 0.44, z: -0.68, up: 0.35 } : { x: 0.16, y: 0.36, z: -0.93, up: 0 })
      : { x: d.wid * 0.3, y: 0.33, z: -d.len / 2 - 0.06, up: -0.1 };
    // (engine size: litres a second of gas at idle)
    const q0 = d.bus || d.garbage ? 0.03 : d.van ? 0.009 : d.bike ? (d.moto ? 0.003 : 0.0012) : 0.005;
    const run = !!(v.driver || v.ai || v.engineOn);
    v.ex = { pt, loc, q0, w: run ? 1 : 0, acc: Math.random(), on: false, load: 0, vis: 0 };
    return v.ex;
  }

  update(dt) {
    const g = this.game;
    this.frame++;
    if (!this.on || g.interior) return;
    if ((this.tabT -= dt) <= 0 || !this.tab) { this.tabT = 2; this.table(); }
    const fx = g.effects && g.effects.plumes;
    const C = fx && fx.cloud;
    const cam = g.camera.position;
    g.camera.getWorldDirection(_f);
    const qual = g.gfx ? g.gfx.quality : 'haute';
    const R = qual === 'basse' ? 25 : qual === 'moyenne' ? 35 : qual === 'ultra' ? 55 : 45;
    const rateK = qual === 'basse' ? 0.65 : qual === 'moyenne' ? 0.8 : 1;
    const h = dt * 24 / (g.sky ? g.sky.dayLength : 1440); // game hours
    const wind = g.wind ? g.wind.here || 0 : 1;
    const night = g.sky ? g.sky.night || 0 : 0;
    let budget = C && C.n > 820 ? 0 : 18;
    let cars = 0, near = 0, smoking = 0;
    const o = this._o || (this._o = {});
    for (const v of g.vehicles) {
      const dx = v.x - cam.x, dz = v.z - cam.z;
      if (Math.abs(dx) > 150 || Math.abs(dz) > 150) continue;
      const s = v.ex || this.meet(v);
      if (!s.pt) continue;
      cars++;
      const sp = v.speed || 0;
      const load = clamp(v.throttle || 0, 0, 1) * (v.driver === 'player' ? 1 : 0.7);
      s.load += (load - s.load) * Math.min(1, dt * 4);
      // (engineOn: a car left running at the kerb, a delivery van idling)
      let on = !!(v.driver || v.ai || v.engineOn) && !v.dead && !v.stalled && !(v.burnTimer > 0) && !v.plunge && !(v.def.bike && v.rag);
      // (a hybrid's engine rests while it stands or creeps warm)
      if (on && s.pt === 'h' && s.w > 0.6 && sp < 7 && s.load < 0.55) on = false;
      if (s.pt === 'e') on = false;
      s.on = on;
      // The exhaust warms as the engine runs (quicker under load), cools
      // in game time once it stops.
      if (on) s.w = Math.min(1, s.w + dt * (0.7 + 0.9 * s.load + sp * 0.03) / WARM);
      else s.w = Math.max(0, s.w - h / 0.75);
      s.vis = 0;
      if (!on) continue;
      const d2 = dx * dx + dz * dz;
      if (d2 > R * R) continue;
      // (behind the camera: not drawn)
      if (d2 > 64 && (dx * _f.x + dz * _f.z) < -0.25 * Math.sqrt(d2)) continue;
      near++;
      const c = this.look(s.pt === 'd' ? 1 : 0, s.w, s.load, o);
      if (!c) continue;
      // Torn up quicker in a wind and in the wake of a moving car.
      const mix = 1 / (1 + wind / 8 + sp / 4);
      const thi = c.thi * mix, tlo = c.tlo * mix;
      if (tlo - thi < 0.15 || c.tau < 0.1) continue;
      smoking++;
      s.vis = Math.min(1, 1 - Math.exp(-1.4 * c.tau));
      if (!fx) continue;
      // Puffs: enough to make a continuous plume near, fewer further.
      const Q = s.q0 * (1 + 5 * s.load + 0.08 * sp); // m³/s
      const far = d2 < 400 ? 1 : 0.55;
      s.acc += dt * Math.min(30, 15 + 1.4 * sp + 12 * s.load) * far * rateK;
      while (s.acc >= 1) {
        s.acc -= 1;
        if (budget <= 0) { s.acc = 0; break; }
        budget--;
        this.puff(v, s, c, thi, tlo, Q, sp, night);
      }
    }
    this.stats.cars = cars; this.stats.near = near; this.stats.smoking = smoking;
    this.stats.puffs = C ? C.n : 0;
  }

  // One puff out of v's pipe, already mixed to where it starts to show.
  puff(v, s, c, thi, tlo, Q, sp, night) {
    const g = this.game, L = s.loc;
    // The pipe's end in the world: chassis (suspension) then the body.
    _q.set(L.x, L.y, L.z);
    if (v.chassis) _q.applyQuaternion(v.chassis.quaternion).add(v.chassis.position);
    _q.applyQuaternion(v.mesh.quaternion).add(v.mesh.position);
    // (the jet's axis: backwards, the pipe's tilt)
    const hd = v.heading, bx = -Math.sin(hd), bz = -Math.cos(hd);
    const u0 = Math.min(18, Q / (Math.PI * PIPE * PIPE / 4));
    // How far the gas has gone when it whitens: the jet (x² = 12 u0 d t),
    // and the car's own way meanwhile (the wake keeps half its speed).
    const jx = Math.min(1.4, Math.sqrt(12 * u0 * PIPE * thi)) + 0.45 * sp * thi;
    const j = Math.random();
    const x = _q.x + bx * jx + (Math.random() - 0.5) * 0.06;
    const z = _q.z + bz * jx + (Math.random() - 0.5) * 0.06;
    const y = _q.y + reliefAt(_q.x, _q.z) + L.up * jx + (Math.random() - 0.5) * 0.04;
    // (left with the jet's last push and the wake's drift)
    const uj = Math.min(3, 0.35 * u0 * Math.sqrt(PIPE / Math.max(PIPE, jx))) + 0.4;
    const vx = v.vx * 0.55 + bx * uj, vz = v.vz * 0.55 + bz * uj;
    const life = (tlo - thi) * (0.8 + 0.4 * j);
    // (as wide as the jet where it whitens, as the mix where it is gone)
    const s0 = clamp(PIPE / c.chi * 0.7, 0.08, 0.45), s1 = clamp(0.6 + 0.9 * life, 0.7, 2.8) * (s.q0 > 0.008 ? 1.3 : s.q0 < 0.002 ? 0.7 : 1);
    const a0 = Math.min(0.42, 0.75 * (1 - Math.exp(-1.2 * c.tau))) * (0.75 + 0.25 * Math.random());
    // What heat is left lifts it a little (g·χ·ΔT/T).
    const b0 = 9.81 * c.chi * (c.te - this.env.ta) / (273 + this.env.ta) * 0.6;
    // At night the tail lights shine through it, red, brighter braking.
    const tl = v.tailMat ? v.tailMat.emissiveIntensity : 0;
    const glow = night > 0.2 && tl > 0.2 ? -Math.min(0.7, 0.2 * tl) * night : 0;
    g.effects.plumes.emit(x, y, z, {
      // (white droplets: the smoke's colour 1 is a grey card, albedo ~0.18;
      // a cloud of water droplets scatters nearly all it gets)
      vx, vy: L.up * uj + 0.05, vz, life, s0, s1, a0, r: 1.55, g: 1.58, b: 1.63,
      b0, tau: 0.6, kh: 3.2, fp: 1.25, glow,
    });
    this.stats.emitted++;
  }
}
