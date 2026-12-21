// The wind on people and on what they ride (systems/wind.js for the wind).
//
// The wind bends the crowns and blows the litter about; it pushes on the
// people too. What it does to a body in the street is its drag,
// F = ½ρ·Cd·A·u² on the air going past it (the wind less the body's own
// speed): a standing person in a winter coat offers ~0.8 m² of it facing the
// wind, ~0.55 m² side on; an open umbrella held up adds nearly a square metre.
//
//   - Standing or walking, a body leans into it until its weight, shifted
//     over the feet, balances the push: tan θ = F / (m g), so a few degrees
//     in a day of bise (6° at 12 m/s), a good deal more in a storm gust on a
//     bridge or a quay (15° at 20 m/s). The lean follows the gusts a beat
//     late; a gust that comes faster than the body can lean takes it off
//     balance (more than its feet can hold, 40-70 N): a step downwind, a
//     stagger. Past 19-26 m/s in a gust (less with an umbrella) it goes
//     down (Penwarden 1973; Lawson's comfort criteria: 15 m/s disturbs the
//     balance, 20 is dangerous for the frail).
//   - Walking into it costs: in a 10 m/s headwind people walk a fifth
//     slower, at 15 a third; with it at their back a little faster.
//   - On two wheels the push across is held by the tyres only if the rider
//     leans into it (the same balance as a turn): a cyclist on a bridge in
//     a crosswind of 12 m/s leans some 5°, and a gust that the rider has not
//     yet leaned for carries the bike off its line downwind. Along the way
//     it is a headwind's drag or a tailwind's help (rideBike, vehicle.js).
//   - A car, a van, a bus: the push across, high on their flank, rolls
//     the body on its springs and moves them over a little; high-sided
//     ones most. In the physics engine (carDynamics.js) as a force on the
//     body at its centre of pressure, along and across.
//   - Pieces lying in the street (torn panels, chairs knocked over, a
//     bin's lid): dragged along, skidding and tumbling in a storm.

import { makeRng, clamp, dist } from '../util.js';
import { gustK } from './wind.js';

const rnd = makeRng(0x3b1e5a);
const RHO = 1.225; // kg/m³
const Q = 0.5 * RHO;
const GRAV = 9.81;
const NEAR = 70; // m from the camera: the people who feel it (and are seen)
const NEAR_V = 160; // m: the vehicles
const P_M = 72; // kg: a person
const P_CDA_F = 0.8; // m²: a person facing the wind, in a winter coat (Cd ~1.1 on ~0.72 m²)
const P_CDA_S = 0.56; // m²: side on
const UMB_CDA = 0.85; // m²: an open umbrella held up (Cd ~1.2 on ~0.7 m²)
const LEAN_MAX = 0.3; // rad: what a body can lean into
const HERO_M = 80; // kg: the hero, with what he carries
const HERO_HOLD = 85; // N: what his braced legs take without a step
const PIECE_R = 45; // m: pieces dragged round the player
const _w = { x: 0, y: 0, z: 0, u: 0 };
const _f = { f: 0, s: 0, F: 0, hold: 0 };
const _v = { aF: 0, aS: 0, F: 0 };

let SELF = null;

export class WindPush {
  constructor(game) {
    this.game = game;
    this.on = true; // (off: nobody feels it, for A/B renders and tests)
    this.live = false; // a gust of the day can push someone
    this.stats = { lean: 0, staggered: 0, knocked: 0, slowed: 0, bikes: 0, cars: 0, pieces: 0, heroLean: 0, heroDrift: 0 };
    SELF = this;
  }

  reset() {
    for (const k in this.stats) this.stats[k] = 0;
  }

  update(dt) {
    const g = this.game, W = g.wind;
    // (a street gust above ~4 m/s: below it nobody leans)
    this.live = this.on && !!W && W.on && !g.interior && W.U * 0.88 * gustK(W.sig, 1) > 4;
    if (this.live && dt > 0) this.pieces(dt);
  }

  // The push of the wind w on a body heading (s, c) = (sin, cos) and moving
  // along it at v: its forward and side parts (N, _f.f and _f.s; forward
  // positive with the wind at the back, side towards +s = (c, −s)).
  push(w, s, c, v, cdaF, cdaS) {
    const rf = w.x * s + w.z * c - v, rs = w.x * c - w.z * s;
    _f.f = Q * cdaF * rf * Math.abs(rf);
    _f.s = Q * cdaS * rs * Math.abs(rs);
    _f.F = Math.hypot(_f.f, _f.s);
    return _f;
  }

  // A passer-by (peds.js gait): leans into it, slowed against it, staggers
  // in a gust it was not braced for, goes down in a big one. Returns what
  // the wind leaves of the wanted pace.
  walker(p, dt, want) {
    const g = this.game;
    if (!this.live || p.inVehicle || p.metroY || p.liftY || p.state === 'sit' || (p.y || 0) > 1.5) return this.calm(p);
    const cam = g.camera.position;
    if (Math.abs(p.x - cam.x) > NEAR || Math.abs(p.z - cam.z) > NEAR) return this.calm(p);
    const w = g.wind.at(p.x, (p.y || 0) + 1.1, p.z, _w);
    if (w.u < 3) return this.calm(p);
    const hd = p.vh ?? p.heading ?? 0, s = Math.sin(hd), c = Math.cos(hd);
    const umb = !!(p.h && p.h.umbrella && p.h.umbrella.visible && !p.umbInv);
    const F = this.push(w, s, c, p.vs || 0, P_CDA_F + (umb ? UMB_CDA : 0), P_CDA_S + (umb ? UMB_CDA * 0.6 : 0));
    const W0 = P_M * GRAV;
    // Leaned into it (locomotion.js turnLean eases the body there).
    p.wlP = clamp(-Math.atan(F.f / W0), -LEAN_MAX, LEAN_MAX);
    p.wlR = clamp(Math.atan(F.s / W0), -LEAN_MAX, LEAN_MAX);
    if (Math.abs(p.wlP) + Math.abs(p.wlR) > 0.05) this.stats.lean++;
    // What the lean they have now does not balance (the body gets to it
    // as turnLean eases it there): the feet take a part, past that a step
    // downwind.
    const kL = 1 - Math.exp(-6 * dt);
    p.wlPn = (p.wlPn || 0) + (p.wlP - (p.wlPn || 0)) * kL;
    p.wlRn = (p.wlRn || 0) + (p.wlR - (p.wlRn || 0)) * kL;
    const ubF = F.f + W0 * Math.tan(p.wlPn), ubS = F.s - W0 * Math.tan(p.wlRn);
    const ub = Math.hypot(ubF, ubS);
    if (p.windHold === undefined) { p.windHold = 19 + rnd() * 7; p.windFeet = 40 + rnd() * 30; }
    const story = p.persistent || p.cop || p.swat || p.brain || p.managed || p.ally || p.hostage || p.downed;
    const near = dist(p.x, p.z, g.player.x, g.player.z) < 28;
    if (!story && !p.fly && !p.rag && w.u > p.windHold - (umb ? 4 : 0) && (p.windT || 0) < g.time) {
      // Off their feet, rolled downwind.
      p.windT = g.time + 6;
      const nx = w.x / w.u, nz = w.z / w.u;
      p.fly = { vx: nx * (0.9 + 0.07 * w.u), vz: nz * (0.9 + 0.07 * w.u), vy: 0.35, spin: 0.8 + rnd() };
      p.flyBy = null;
      if (p.releaseActivity) p.releaseActivity();
      if (near && g.speech) g.speech.say(p, 'windDown', { cd: 3 });
      this.stats.knocked++;
      return 1;
    }
    if (ub > p.windFeet && (p.windS || 0) < g.time && !p.fly && !p.rag) {
      // A stagger: carried a step or two the way the gust pushes, the
      // body jerked with it.
      p.windS = g.time + 0.9 + rnd() * 0.8;
      const k = clamp((ub - p.windFeet) / 90, 0, 1);
      // (the unbalanced push back in the world)
      const ux = (ubF * s + ubS * c) / ub, uz = (ubF * c - ubS * s) / ub;
      if (p.h && p.h.flinch) p.h.flinch(ux, uz, 0.2 + 0.45 * k, 'chest', hd);
      const sp = 0.6 + 1.6 * k;
      p.shove = { x: ux * sp, z: uz * sp };
      this.stats.staggered++;
      if (near && g.speech && rnd() < 0.3) g.speech.say(p, 'windGust', { cd: 7 });
    }
    // The pace: slower into it, a little quicker with it.
    if (want <= 0.05) return 1;
    if (F.f < -20) { this.stats.slowed++; return 1 / (1 + -F.f / 240); }
    return F.f > 0 ? 1 + Math.min(0.12, F.f / 700) : 1;
  }

  calm(p) {
    if (p.wlP) p.wlP = p.wlPn = 0;
    if (p.wlR) p.wlR = p.wlRn = 0;
    return 1;
  }

  // The hero on foot (player.js), before his step: the lean he takes (pl.wlP,
  // pl.wlR for stepMotion), what is left of his pace along the way he goes
  // (mx, mz), and the push that moves him when it beats his braced legs
  // (pl.windDrift, carried after the step by heroDrift).
  hero(pl, dt, mx, mz, moving) {
    const g = this.game;
    if (!this.live || pl.vehicle || pl.dead || pl.rag || pl.swim || pl.sky || pl.climb || (pl.y || 0) > 1.5 || g.cover.active) {
      pl.wlP = pl.wlR = pl.wlPn = pl.wlRn = 0;
      if (pl.windDrift) pl.windDrift = null;
      return 1;
    }
    const w = g.wind.at(pl.x, (pl.y || 0) + 1.1, pl.z, _w);
    const hd = pl.heading || 0, s = Math.sin(hd), c = Math.cos(hd);
    const v = (pl.vx || 0) * s + (pl.vz || 0) * c;
    const F = this.push(w, s, c, v, P_CDA_F, P_CDA_S);
    const W0 = HERO_M * GRAV;
    pl.wlP = clamp(-Math.atan(F.f / W0), -LEAN_MAX, LEAN_MAX);
    pl.wlR = clamp(Math.atan(F.s / W0), -LEAN_MAX, LEAN_MAX);
    this.stats.heroLean = Math.max(Math.abs(pl.wlP), Math.abs(pl.wlR));
    // The push in the world, and what his lean does not balance.
    const Fx = F.f * s + F.s * c, Fz = F.f * c - F.s * s;
    const kL = 1 - Math.exp(-7 * dt);
    pl.wlPn = (pl.wlPn || 0) + (pl.wlP - (pl.wlPn || 0)) * kL;
    pl.wlRn = (pl.wlRn || 0) + (pl.wlR - (pl.wlRn || 0)) * kL;
    const ubF = F.f + W0 * Math.tan(pl.wlPn), ubS = F.s - W0 * Math.tan(pl.wlRn);
    const ub = Math.hypot(ubF, ubS);
    if (ub > HERO_HOLD) {
      const a = (ub - HERO_HOLD) / HERO_M;
      const ux = (ubF * s + ubS * c) / ub, uz = (ubF * c - ubS * s) / ub;
      const d = pl.windDrift || (pl.windDrift = { x: 0, z: 0 });
      d.x += ux * a * dt; d.z += uz * a * dt;
      if (ub > HERO_HOLD * 1.5 && (pl.windS || 0) < g.time && pl.h && pl.h.flinch) {
        pl.windS = g.time + 1.2;
        pl.h.flinch(ux, uz, clamp((ub - HERO_HOLD) / 200, 0.2, 0.6), 'chest', hd);
      }
    }
    // Down in a gust past ~24 m/s (a storm on a bridge).
    if (w.u > 24 && (pl.windT || 0) < g.time && pl.knockDown) {
      pl.windT = g.time + 6;
      if (pl.knockDown({ x: (Fx / (F.F || 1)) * 2, y: 0.4, z: (Fz / (F.F || 1)) * 2 }, 0.8)) this.stats.knocked++;
    }
    if (!moving) return 1;
    // His pace along the way he goes.
    const along = Fx * mx + Fz * mz;
    if (along < -20) return 1 / (1 + -along / 260);
    return along > 0 ? 1 + Math.min(0.1, along / 800) : 1;
  }

  // After his step: the drift the gust gave him, his feet catching up.
  heroDrift(pl, dt) {
    const d = pl.windDrift;
    if (!d) return;
    const g = this.game, nx = pl.x + d.x * dt, nz = pl.z + d.z * dt;
    if (!g.grid.blocked(nx, nz)) { pl.x = nx; pl.z = nz; this.stats.heroDrift += Math.hypot(d.x, d.z) * dt; }
    else { d.x = d.z = 0; }
    const k = Math.exp(-4 * dt);
    d.x *= k; d.z *= k;
    if (Math.hypot(d.x, d.z) < 0.02) pl.windDrift = null;
  }

  // ---- vehicles ----------------------------------------------------------------
  // What a vehicle offers the wind: its mass (kg), its drag area facing it
  // and side on (m²), how high the push acts (m above the ground).
  areaOf(v) {
    if (v.windA) return v.windA;
    const d = v.def, L = d.len || 4.3, Wd = d.wid || 1.8, H = d.hgt || 1.45;
    let m, af, as, h;
    if (d.bike) {
      // (rider and machine: the rider is most of it)
      m = d.skate ? 78 : d.cycle ? (d.scoot ? 86 : 92) : d.moto ? 285 : 200;
      af = d.skate ? 0.6 : d.cycle ? 0.5 : 0.62;
      as = (d.skate ? 0.55 : 0.5) + 0.3 * L * H * (d.cycle ? 0.35 : 0.6);
      h = 1.05;
    } else {
      m = v.dyn && v.dyn.mass ? v.dyn.mass : d.garbage ? 15000 : d.bus ? 12500 : d.armored ? 9000 : d.van ? 2600 : 1300;
      af = Wd * H * (d.van ? 0.5 : 0.3);
      as = L * H * (d.van ? 0.7 : 0.55);
      h = H * 0.55;
    }
    return (v.windA = { m, af, as, h });
  }

  // The wind's pull on a vehicle moving at vF along (fx, fz) and vS across
  // (sx, sz) beyond the drag of still air that vehicle.js already takes:
  // accelerations along and across (m/s²).
  vehicle(v, vF, vS, fx, fz, sx, sz) {
    _v.aF = _v.aS = _v.F = 0;
    const g = this.game;
    if (!this.live || v.isBoat || v.def.tram || v.q || v.plunge) return _v;
    const cam = g.camera.position;
    if (Math.abs(v.x - cam.x) > NEAR_V || Math.abs(v.z - cam.z) > NEAR_V) return _v;
    const A = this.areaOf(v);
    const w = g.wind.at(v.x, (v.y || 0) + A.h, v.z, _w);
    if (w.u < 3) return _v;
    const rf = w.x * fx + w.z * fz - vF, rs = w.x * sx + w.z * sz - vS;
    _v.aF = (Q * A.af * (rf * Math.abs(rf) + vF * Math.abs(vF))) / A.m;
    _v.aS = (Q * A.as * (rs * Math.abs(rs) + vS * Math.abs(vS))) / A.m;
    _v.F = Math.abs(_v.aS) * A.m;
    if (Math.abs(_v.aS) > 0.3) this.stats[v.def.bike ? 'bikes' : 'cars']++;
    return _v;
  }

  // ---- pieces lying about ------------------------------------------------------
  // The drag on what lies loose in the engine (debris.js) round the player:
  // a push a little above its middle, so that it tips and tumbles too.
  pieces(dt) {
    const g = this.game, b = g.bodies, D = g.debris, pl = g.player;
    if (!b || !b.ready || b.broken || !b.bi || !D || !D.held || !D.held.length) return;
    if (g.wind.U * 0.88 * gustK(g.wind.sig, 1) < 7) return;
    for (const rec of D.held) {
      const pc = rec.d.piece;
      if (!pc || rec.d.held || rec.d.it.light) continue; // (the light things: systems/belongings.js)
      const p = pc.position;
      if (Math.abs(p.x - pl.x) > PIECE_R || Math.abs(p.z - pl.z) > PIECE_R) continue;
      const w = g.wind.at(p.x, p.y, p.z, _w);
      if (w.u < 6) continue;
      const vel = b.bi.GetLinearVelocity(rec.id);
      const rx = w.x - vel.GetX(), ry = w.y - vel.GetY(), rz = w.z - vel.GetZ(), ru = Math.hypot(rx, ry, rz);
      const bx = rec.d.it && D.boxOf ? D.boxOf(rec.d.it) : null;
      // (what it shows the wind: about one face of its box)
      const A = bx ? 2 * bx.hy * (bx.hx + bx.hz) : 0.8 * rec.r * rec.r;
      const F = Q * 1.1 * A * ru;
      const J = F * dt;
      b.tmpV.Set(rx * J, ry * J, rz * J);
      b.tmpR.Set(p.x, p.y + (bx ? bx.hy * 0.5 : rec.r * 0.4), p.z);
      b.bi.AddImpulse(rec.id, b.tmpV, b.tmpR);
      // (woken only when the push beats what holds it lying: friction)
      if (F * ru > (rec.m || 10) * GRAV * 0.55) { b.bi.ActivateBody(rec.id); D.awake.add(rec); this.stats.pieces++; }
    }
  }
}

// For vehicle.js (no game there): the wind's pull on a vehicle.
export function vehicleAir(v, vF, vS, fx, fz, sx, sz) {
  if (!SELF) { _v.aF = _v.aS = _v.F = 0; return _v; }
  return SELF.vehicle(v, vF, vS, fx, fz, sx, sz);
}
