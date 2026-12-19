// Waves on the Rhône and the Saône.
//
// The wind raises them. Over a river the sea a wind can build is held by
// its fetch, the stretch of open water it has blown over (the JONSWAP
// growth laws: g·Hs/U² = 0.0016·√(gF/U²), g·Tp/U = 0.286·(gF/U²)^⅓, no
// more than a fully grown sea). Lyon's rivers run north to south between
// their quais: the bise, from the north, has a few hundred metres of the
// Rhône to blow down and lifts a short, quick chop of ten to twenty
// centimetres; a wind across the river has a hundred and stays in ripples,
// and the water under the upwind wall is smooth. The waves are made in the
// moving water: a wind against the current blows harder over it than one
// with it (the Rhône runs south: the vent du sud raises more than the bise
// of the same strength), and the current carries the waves down with it.
// The sea is a few wave trains spread round the wind, from about the peak's
// length down to half of it; it takes a minute or so to build or fall. When
// the wind freshens past 5 or 6 m/s the steepest crests break: white horses
// (their share of the surface after Monahan, a young sea's three times).
//
// The boats make the rest. A hull moving through the water leaves the
// Kelvin wake: on each side a train of short crests, en échelon, running
// out at an angle to its track, whose energy goes at half their speed
// (group velocity). Each moving boat drops packets of that wave on each
// side every few metres; a packet runs out at the angle θ where the crests
// keep pace with the hull (c = V·cos θ, at least 35°16′, the cusp of the
// 19°28′ wedge), at c/2, its height falling off as the cube root of the
// distance run and with age, its crests passing through it at twice its
// speed. The wake is highest round the hump speed, when a hull ploughs
// (Froude number ~0.5), lower once it planes. At the stone quais the
// packets bounce back (some 80 % of their height), slapping and splashing
// on the wall: a busy river is choppy from wall to wall long after the
// boats have gone by.
//
// Everything that floats feels it: the boats ride the surface under their
// hull (heave, and the pitch and roll of a plane through it), so a short
// chop hardly moves a péniche while it tosses a jet-ski, and a speedboat
// at full tilt hops off a big wake or a steep crest; the swimmer rises and
// falls with it; the bodies and debris in the water bob on it. And the
// wind pushes what floats: a boat with its engine stopped drifts downwind
// at a few percent of the wind and turns broadside to it, and flotsam
// drifts at some 3 % of the wind on top of the current.
//
// Drawn: the wind sea in the river's shader from the same wave trains
// (world/water.js), white horses on the crests, cat's paws of ripples in
// the gusts; the wakes painted each frame round the camera into a small
// map of their slopes and heights the shader reads.

import * as THREE from 'three';
import { RIVERS, rayHit, isWater } from '../world/riverScene.js';
import { WATER_FX } from '../world/water.js';
import { T } from '../world/grid.js';
import { clamp, dist } from '../util.js';

const GRAV = 9.81, TAU = Math.PI * 2;
const RHO_A = 1.225, RHO_W = 1000;
// The wind sea: wave trains about the wind (angle off it, length over the
// peak's, share of the energy). Shares sum to 1.
const COMP = [[0, 1, 0.3], [0.3, 0.82, 0.18], [-0.36, 0.88, 0.18], [0.68, 0.6, 0.12], [-0.6, 0.53, 0.12], [0.12, 1.38, 0.1]];
const NC = COMP.length;
// (a wave train's amplitude per metre of Hs: Hs = 4σ, σ² = Σ a²/2)
const FRAC = COMP.map((c) => Math.sqrt(c[2] / 8));
const FCELL = 12; // m: the fetch's cache cells
const FETCH_MAX = 600;
// The boats: wake height at one hull length round the hump speed (m), the
// mass (kg), the draught (m), the share of its side the wind sees.
const HULL = {
  jetski: { h: 0.3, m: 380, draft: 0.25, air: 0.6 },
  semirigide: { h: 0.46, m: 1300, draft: 0.35, air: 0.55 },
  horsbord: { h: 0.55, m: 1600, draft: 0.45, air: 0.6 },
  vedette: { h: 0.75, m: 7500, draft: 0.75, air: 0.7 },
  mouche: { h: 0.45, m: 90000, draft: 1.3, air: 0.75 },
};
const MAXP = 1200; // wake packets at most
const SPAN = 200; // m: the wake map round the camera
const RES = 256;
const SEA_TAU = 45; // s: the sea's build-up / fall

// The inverse of the normal law's tail (Abramowitz-Stegun 26.2.23): the
// height, in standard deviations, above which a share p of the surface is.
function tailZ(p) {
  if (p <= 1e-7) return 99;
  const t = Math.sqrt(-2 * Math.log(Math.min(0.5, p)));
  return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t);
}

// A sea from a wind U (m/s, relative to the water) over a fetch F (m).
export function seaOf(U, F) {
  if (U < 0.3) return { hs: 0, tp: 0.5 };
  const fh = (GRAV * Math.max(1, F)) / (U * U);
  const hs = Math.min(0.0016 * Math.sqrt(fh), 0.243) * U * U / GRAV;
  const tp = Math.min(0.286 * Math.cbrt(fh), 8.13) * U / GRAV;
  return { hs, tp: Math.max(0.35, tp) };
}

// Open water at (x, z): the river's cells, and its outline where the grid
// has a bridge's deck over it (the waves run on under the bridges).
const wet = (grid, x, z) => { const t = grid.type(x, z); return t === T.WATER || (t !== T.BUILD && isWater(x, z)); };

export class Waves {
  constructor(game) {
    this.game = game;
    this.on = true;
    this.fetch = new Map();
    this.fetchA = null; // (the wind's way the cache is for)
    // Per river: the wind making the sea (eased), its trains (two sets, the
    // old fading out when the wind has turned or changed much), Hs and Tp
    // at the reference fetch.
    this.riv = RIVERS.map((r) => ({ r, U: 0, Ue: 0, a: 0, Fref: 300, hs: 0, tp: 1, sets: [], cap: 99 }));
    this.packets = [];
    this.free = [];
    this.hash = new Map();
    this.t = 0;
    this.stats = { packets: 0, bounces: 0, slaps: 0, emitted: 0, hops: 0 };
    this.mapOn = false;
    this.slapT = 0;
    this.bounceT = 0;
  }

  // ---- the wind over the water --------------------------------------------
  // The wind 10 m over the river at (x, z): the roof wind (open water) with
  // its gusts where they are (out.x, out.z, out.u).
  windOver(x, z, out = { x: 0, z: 0, u: 0 }) {
    const w = this.game.wind;
    if (!w || !w.on) { out.x = out.z = out.u = 0; return out; }
    // (wind.at with a height well up, where the street no longer slows it)
    w.at(x, 30, z, out);
    const k = 0.9 / 0.92;
    out.x *= k; out.z *= k; out.u = Math.hypot(out.x, out.z);
    return out;
  }

  // Open water upwind of (x, z): metres to the first wall (cached per cell
  // and per way of the wind, bilinear between cells).
  fetchAt(x, z) {
    const w = this.game.wind;
    const a = w ? w.a : 0;
    if (this.fetchA === null || Math.abs(Math.atan2(Math.sin(a - this.fetchA), Math.cos(a - this.fetchA))) > 0.08) { this.fetch.clear(); this.fetchA = a; }
    const fx = x / FCELL - 0.5, fz = z / FCELL - 0.5, cx = Math.floor(fx), cz = Math.floor(fz), tx = fx - cx, tz = fz - cz;
    const f00 = this.fetchCell(cx, cz), f10 = this.fetchCell(cx + 1, cz), f01 = this.fetchCell(cx, cz + 1), f11 = this.fetchCell(cx + 1, cz + 1);
    return (f00 * (1 - tx) + f10 * tx) * (1 - tz) + (f01 * (1 - tx) + f11 * tx) * tz;
  }
  fetchCell(cx, cz) {
    const key = cx * 100003 + cz;
    let f = this.fetch.get(key);
    if (f !== undefined) return f;
    const dx = Math.cos(this.fetchA), dz = Math.sin(this.fetchA);
    const x = (cx + 0.5) * FCELL, z = (cz + 0.5) * FCELL;
    f = rayHit(x, z, -dx, -dz, FETCH_MAX) || FETCH_MAX;
    f = Math.max(2, f);
    if (this.fetch.size > 30000) this.fetch.clear();
    this.fetch.set(key, f);
    return f;
  }

  // Hs of the wind sea at (x, z) on river state s (m).
  hsAt(s, x, z) {
    if (s.Ue < 0.3) return 0;
    return seaOf(s.Ue, this.fetchAt(x, z)).hs;
  }

  riverIdx(x) { return x < -200 ? 1 : 0; } // (in the zone the Saône runs west of x −200)

  // ---- the surface ----------------------------------------------------------
  // The water's height over its level at (x, z) (m): the wind sea, the boats'
  // wakes, a little stir of the current.
  height(x, z) {
    const t = this.t;
    let h = 0.012 * (Math.sin(x * 0.21 + t * 0.9) * 0.5 + Math.sin(z * 0.13 - t * 1.3 + x * 0.05) * 0.7);
    if (!this.on) return h;
    const s = this.riv[this.riverIdx(x)];
    if (s.Ue > 0.3 && s.sets.length) {
      const hs = this.hsAt(s, x, z);
      if (hs > 0.002) {
        let e = 0;
        for (const set of s.sets) {
          if (set.w <= 0.001) continue;
          let es = 0;
          for (let i = 0; i < NC; i++) es += FRAC[i] * Math.sin(set.kx[i] * x + set.kz[i] * z - set.ph[i]);
          e += es * set.w;
        }
        h += e * hs;
      }
    }
    if (this.packets.length) h += this.wakeAt(x, z);
    return h;
  }

  // The wakes' height at (x, z).
  wakeAt(x, z) {
    const key = Math.floor(x / 48) * 100003 + Math.floor(z / 48);
    const list = this.hash.get(key);
    if (!list) return 0;
    let h = 0;
    for (const p of list) {
      const rx = x - p.x, rz = z - p.z;
      const s = rx * p.dx + rz * p.dz, l = -rx * p.dz + rz * p.dx;
      const q = (s * s) / (p.w * p.w) + (l * l) / (p.sl * p.sl);
      if (q > 9) continue;
      h += 0.5 * p.amp * Math.exp(-q) * Math.cos(p.k * s + p.psi);
    }
    return h;
  }

  // ---- each frame -----------------------------------------------------------
  update(dt) {
    const g = this.game;
    this.t = g.time;
    if (dt <= 0) return;
    const wind = g.wind, cam = g.camera.position;
    const wa = wind ? wind.a : 0, dx = Math.cos(wa), dz = Math.sin(wa);
    // The wind sea of each river, at the point of it nearest the camera.
    for (let ri = 0; ri < this.riv.length; ri++) {
      const s = this.riv[ri], r = s.r;
      const q = r.frame.project(cam.x, cam.z), u = clamp(q.u, r.u0, r.u1);
      // (the sea's length from the middle of the river there)
      const f = r.frame.at(u), d = (f.wr - f.wl) / 2;
      const px = f.x + f.nx * d, pz = f.z + f.nz * d;
      // (the wind over the moving water: the current taken off)
      const U10 = this.on && wind && wind.on ? wind.U * 0.9 : 0;
      const rwx = U10 * dx - f.tx * r.flow, rwz = U10 * dz - f.tz * r.flow;
      s.U = U10 > 0.05 ? Math.hypot(rwx, rwz) : 0;
      // (a sea already up when the game starts; then it follows the wind)
      if (!s.init) { s.init = true; s.Ue = s.U; }
      s.Ue += (s.U - s.Ue) * Math.min(1, dt / SEA_TAU);
      if (s.Ue < 0.3 && !(s.sets.length && s.sets[0].w > 0)) { s.hs = 0; continue; }
      const ra = Math.atan2(rwz, rwx);
      s.Fref = this.fetchAt(px, pz);
      const sea = seaOf(Math.max(0.3, s.Ue), s.Fref);
      s.hs = sea.hs; s.tp = sea.tp;
      s.px = px; s.pz = pz;
      // New trains when the wind has turned or the sea's length changed.
      const cur = s.sets[s.sets.length - 1];
      const lp = (GRAV * sea.tp * sea.tp) / TAU;
      if (!cur || Math.abs(Math.atan2(Math.sin(ra - cur.a), Math.cos(ra - cur.a))) > 0.14 || Math.abs(lp / cur.lp - 1) > 0.14) {
        if (s.sets.length >= 2) s.sets.shift();
        s.sets.push(this.trains(ra, lp, f, r.flow, s.sets.length ? 0 : 1, ri));
      }
      for (const set of s.sets) {
        set.w = set === s.sets[s.sets.length - 1] ? Math.min(1, set.w + dt / 8) : Math.max(0, set.w - dt / 8);
        for (let i = 0; i < NC; i++) set.ph[i] = (set.ph[i] + set.om[i] * dt) % TAU;
      }
      if (s.sets.length > 1 && s.sets[0].w <= 0) s.sets.shift();
      // White horses: the share of the surface breaking (Monahan's law for
      // a young, fetch-limited sea), as the height of crest it starts at.
      const Wc = Math.min(0.12, 3 * 3.84e-6 * Math.pow(Math.max(0, s.Ue), 3.41));
      s.cap = tailZ(Wc);
    }
    this.wakes(dt);
    this.uniforms();
  }

  // Six wave trains about the way a (rad) of the wind relative to the water,
  // the peak's length lp; their crests carried along by the current.
  trains(a, lp, f, flow, w, ri) {
    const set = { a, lp, w, kx: [], kz: [], om: [], ph: [], ri };
    for (let i = 0; i < NC; i++) {
      const [da, lk] = COMP[i];
      const k = TAU / (lp * lk), an = a + da;
      const kx = Math.cos(an) * k, kz = Math.sin(an) * k;
      set.kx.push(kx); set.kz.push(kz);
      // ω = √(gk) in the water, plus k·U of the current (Doppler)
      set.om.push(Math.sqrt(GRAV * k) + (kx * f.tx + kz * f.tz) * flow);
      set.ph.push(((i * 2.39996 + ri * 1.3) % TAU));
    }
    return set;
  }

  // ---- wakes ----------------------------------------------------------------
  // A boat moving through the water drops a packet on each side.
  emitFrom(b, dt) {
    if (!this.on || b.dead || b.air > 0 || b.isHeli) return;
    const hull = HULL[b.type];
    if (!hull) return;
    const fl = this.game.river ? this.game.river.flowAt(b.x, b.z) : { x: 0, z: 0 };
    const vx = b.vx - fl.x, vz = b.vz - fl.z, V = Math.hypot(vx, vz);
    if (V < 1.2) { b.wakeP = 0; return; }
    const L = b.def.len;
    const every = clamp(4 / (0.7 * V), 0.2, 0.6);
    b.wakeP = (b.wakeP || 0) - dt;
    if (b.wakeP > 0) return;
    b.wakeP = every;
    const Fr = V / Math.sqrt(GRAV * L);
    const fk = Fr < 0.35 ? 0.86 * (Fr / 0.35) ** 2 : 0.55 + 0.45 * Math.exp(-(((Fr - 0.55) / 0.35) ** 2));
    const H0 = hull.h * fk * (b.def.bike ? 0.8 : 1);
    if (H0 < 0.02) return;
    // The crests that keep pace with the hull: at the cusp c = V cos 35°16′;
    // the longest that a short hull raises are some 2.5 lengths.
    const cCusp = 0.8165 * V;
    const lam = Math.min((TAU * cCusp * cCusp) / GRAV, 2.5 * L, 34);
    const c = Math.sqrt((GRAV * lam) / TAU), th = Math.acos(Math.min(0.8165, c / V));
    const k = TAU / lam, om = k * c;
    const hx = vx / V, hz = vz / V; // the track (in the water)
    const spacing = every * V * Math.hypot(1 - 0.5 * Math.cos(th) * Math.cos(th), 0.5 * Math.cos(th) * Math.sin(th));
    const t = this.t;
    for (const side of [1, -1]) {
      // (rotate the track by θ to the side: +1 to starboard)
      const cs = Math.cos(th), sn = Math.sin(th) * side;
      const dx = hx * cs + hz * sn, dz = -hx * sn + hz * cs;
      const rx = hz * side, rz = -hx * side; // (the side's normal, outward)
      const x = b.x + rx * b.halfW + hx * b.halfL * 0.2, z = b.z + rz * b.halfW + hz * b.halfL * 0.2;
      const p = this.free.pop() || {};
      p.x = x; p.z = z; p.dx = dx; p.dz = dz; p.k = k; p.om = om; p.cg = c / 2;
      p.H0 = H0; p.H = H0; p.L = L; p.run = b.halfW; p.age = 0; p.w = 0.7 * lam; p.sp = spacing; p.sl0 = Math.max(1.2, 0.8 * spacing); p.sl = p.sl0;
      // (the crests stand still round the hull: φ = k(P·d) − ωt + φ0)
      p.phi0 = -k * (b.x * dx + b.z * dz) + om * t;
      p.psi = 0; p.amp = H0; p.fx = fl.x; p.fz = fl.z; p.fchk = 5; p.src = b; p.bounce = 0; p.chk = 0; p.slapped = false;
      if (this.packets.length >= MAXP) {
        // (the weakest goes)
        let wi = 0, wh = Infinity;
        for (let i = 0; i < this.packets.length; i += 3) if (this.packets[i].H < wh) { wh = this.packets[i].H; wi = i; }
        this.free.push(this.packets[wi]);
        this.packets[wi] = p;
      } else this.packets.push(p);
      this.stats.emitted++;
    }
  }

  wakes(dt) {
    const g = this.game, P = this.packets, grid = g.grid, river = g.river, t = this.t;

    this.hash.clear();
    if (!P.length) { this.stats.packets = 0; return; }
    const cam = g.camera.position;
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += dt;
      // (carried by its group speed and the current, looked up at each check)
      const step = p.cg * dt;
      p.x += p.dx * step + (p.fx || 0) * dt; p.z += p.dz * step + (p.fz || 0) * dt;
      p.run += step;
      p.H = p.H0 * Math.pow(Math.max(1, p.run / p.L), -1 / 3) * Math.exp(-p.age / 120) * Math.pow(0.8, p.bounce);
      p.sl = p.sl0 + 0.1 * p.run;
      // (the packets of an arm overlap as they spread: each carries its
      // share, so that their sum is the wake's height)
      p.amp = p.H * Math.min(1, p.sp / (1.7725 * p.sl));
      // (its crests pass through it at the phase speed)
      p.psi = ((p.k * (p.x * p.dx + p.z * p.dz) - p.om * t + p.phi0) % TAU + TAU) % TAU;
      if (p.H < 0.012 || p.age > 180 || (p.chk <= 0 && Math.abs(p.x - cam.x) + Math.abs(p.z - cam.z) > 700)) { P[i] = P[P.length - 1]; P.pop(); this.free.push(p); continue; }
      // At the wall: back off it.
      if ((p.chk -= dt) <= 0 && grid) {
        p.chk = 0.1;
        if (river && (p.fchk = (p.fchk || 0) - 1) < 0) { p.fchk = 5; const fl = river.flowAt(p.x, p.z); p.fx = fl.x; p.fz = fl.z; }
        if (!wet(grid, p.x, p.z)) this.bounceOff(p, grid, cam);
        else p.slapped = false;
      }
      // (into the hash cells its envelope covers)
      const ext = 3 * Math.max(p.w, p.sl);
      const x0 = Math.floor((p.x - ext) / 48), x1 = Math.floor((p.x + ext) / 48), z0 = Math.floor((p.z - ext) / 48), z1 = Math.floor((p.z + ext) / 48);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const key = cx * 100003 + cz;
        let l = this.hash.get(key);
        if (!l) { l = []; this.hash.set(key, l); }
        l.push(p);
      }
    }
    this.stats.packets = P.length;
  }

  // A packet reaching the stone: it bounces back into the river (the wall's
  // normal from the water round it), slapping the wall.
  bounceOff(p, grid, cam) {
    let nx = 0, nz = 0;
    for (let ox = -3; ox <= 3; ox += 1.5) for (let oz = -3; oz <= 3; oz += 1.5) {
      if (wet(grid, p.x + ox, p.z + oz)) { nx += ox; nz += oz; }
    }
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-3) { p.H0 = 0; return; } // (on land: done)
    nx /= nl; nz /= nl;
    const dn = p.dx * nx + p.dz * nz;
    if (dn >= 0) return; // (already going back out)
    p.dx -= 2 * dn * nx; p.dz -= 2 * dn * nz;
    p.bounce++;
    this.stats.bounces++;
    // (moved back onto the water)
    p.x += nx * 1.5; p.z += nz * 1.5;
    // The slap on the wall, where one can see it.
    if (p.slapped || p.H < 0.05) return;
    p.slapped = true;
    const g = this.game, river = g.river, dc = dist(p.x, p.z, cam.x, cam.z);
    if (!river || dc > 140) return;
    this.stats.slaps++;
    const wx = p.x - nx * 1.6, wz = p.z - nz * 1.6;
    const k = Math.min(1, p.H / 0.35);
    river.foam.emit(wx, wz, { size: 1 + k * 2.5, grow: 0.6 + k, life: 2 + 3 * k, alpha: 0.35 + 0.4 * k, heading: Math.atan2(nx, nz), stretch: 2.2 });
    if (p.H > 0.16 && dc < 90 && (this.slapT -= 1) < 0) {
      this.slapT = 3;
      if (river.spray && Math.random() < 0.5) river.splash(wx, wz, 0.25 + 0.6 * k);
    }
  }

  // The player's boat, crossing a steep slope of the water at speed: up in
  // the air (the wake or crest it hits rises under the bow faster than the
  // hull can follow).
  hop(b, dt) {
    b.hopCd = Math.max(0, (b.hopCd || 0) - dt);
    if (b.air > 0 || b.hopCd > 0 || b.speed < 8) return;
    const fx = b.fwdX, fz = b.fwdZ, bx = b.x + fx * b.halfL, bz = b.z + fz * b.halfL;
    const h0 = this.height(bx, bz), h1 = this.height(bx + fx * 0.8, bz + fz * 0.8);
    const rise = ((h1 - h0) / 0.8) * b.forwardSpeed;
    const big = b.def.big ? 99 : b.def.len > 8 ? 3.6 : 2.6;
    if (rise > big) {
      b.air = 1; b.vy = Math.min(4.5, 0.55 * rise);
      b.hopCd = 0.6;
      this.stats.hops++;
    }
  }

  // ---- what floats ----------------------------------------------------------
  // The boat's surface: heave, pitch and roll of the plane fitted through the
  // water under its hull (a hull longer than the waves rides them out).
  hullPose(b, out) {
    const fx = b.fwdX, fz = b.fwdZ, rx = Math.cos(b.heading), rz = -Math.sin(b.heading);
    const L = b.halfL, W = b.halfW;
    let sum = 0, sx = 0, sxx = 0;
    for (const f of [-1, -0.5, 0, 0.5, 1]) {
      const h = this.height(b.x + fx * L * f, b.z + fz * L * f);
      sum += h; sx += h * f * L; sxx += f * f * L * L;
    }
    const hp = this.height(b.x + rx * W, b.z + rz * W), hm = this.height(b.x - rx * W, b.z - rz * W);
    out.h = (sum + hp + hm) / 7;
    out.pitch = Math.atan(sx / sxx);
    out.roll = Math.atan((hp - hm) / (2 * W)); // (starboard up: +, as the hull's roll)
    return out;
  }

  // The wind's drift of a boat whose hull holds against it (m/s, x and z,
  // in the water): where the push of the air on its side matches the water's
  // on its hull below, less once it moves (its keel bites).
  drift(b, out) {
    const hull = HULL[b.type];
    const w = this.windOver(b.x, b.z, _w);
    if (!hull || w.u < 0.2) { out.x = out.z = 0; out.u = 0; return out; }
    const Aa = b.def.len * b.def.hgt * hull.air, Aw = b.def.len * hull.draft;
    const k = Math.sqrt((RHO_A * Aa) / (RHO_W * 1.0 * Aw)) / (1 + Math.abs(b.forwardSpeed || 0) / 3);
    out.x = w.x * k; out.z = w.z * k; out.u = w.u;
    out.wx = w.x; out.wz = w.z;
    return out;
  }

  // ---- drawn ----------------------------------------------------------------
  uniforms() {
    const fx = WATER_FX, g = this.game, cam = g.camera.position;
    const near = this.riverIdx(cam.x), s = this.riv[near];
    const arr = fx.uWW.value;
    let j = 0;
    for (const set of s.sets) {
      for (let i = 0; i < NC && j < 12; i++, j++) arr[j].set(set.kx[i], set.kz[i], set.ph[i], FRAC[i] * set.w);
    }
    for (; j < 12; j++) arr[j].set(0, 0, 0, 0);
    // (Hs at the camera's river, the other's at its own nearest point)
    const hsR = this.riv[0].Ue > 0.3 ? this.riv[0].hs : 0, hsS = this.riv[1] && this.riv[1].Ue > 0.3 ? this.riv[1].hs : 0;
    // (the ripples: a near-glassy river in a calm, rough in a blow; the
    // streaks of foam from about 7 m/s: w over 0.95)
    fx.uWSea.value.set(this.on ? hsR : 0, this.on ? hsS : 0, s.cap, this.on ? 0.3 + 0.9 * clamp((s.Ue - 0.5) / 7, 0, 1.2) : 1);
    this.drawWakes();
  }

  // The wakes round the camera into the map the water reads: each packet a
  // quad adding its slopes and height.
  drawWakes() {
    const g = this.game, gfx = g.gfx, fx = WATER_FX;
    const P = this.packets;
    const show = this.on && P.length && gfx && gfx.renderer && (gfx.waterInView || g.player.swim) && !g.interior;
    if (!show) {
      if (this.mapOn) { this.mapOn = false; fx.uWakeBox.value.w = 0; }
      return;
    }
    if (!this.wm) this.makeMap();
    const M = this.wm, cam = g.camera.position;
    // (centred ahead of the camera, snapped to the map's texels)
    const dir = g.camera.getWorldDirection(_v3);
    const ahead = Math.min(70, 0.35 * SPAN);
    const tx = SPAN / RES;
    const cx = Math.round((cam.x + dir.x * ahead) / tx) * tx, cz = Math.round((cam.z + dir.z * ahead) / tx) * tx;
    const x0 = cx - SPAN / 2, z0 = cz - SPAN / 2;
    let n = 0;
    const A = M.a.array, B = M.b.array;
    for (const p of P) {
      const ext = 2.6 * Math.max(p.w, p.sl);
      if (p.x + ext < x0 || p.x - ext > x0 + SPAN || p.z + ext < z0 || p.z - ext > z0 + SPAN) continue;
      A[n * 4] = p.x; A[n * 4 + 1] = p.z; A[n * 4 + 2] = p.dx; A[n * 4 + 3] = p.dz;
      B[n * 4] = p.k; B[n * 4 + 1] = p.amp; B[n * 4 + 2] = p.w; B[n * 4 + 3] = p.sl;
      M.c.array[n] = p.psi;
      n++;
    }
    M.geo.instanceCount = n;
    M.a.needsUpdate = M.b.needsUpdate = M.c.needsUpdate = true;
    M.a.clearUpdateRanges(); M.a.addUpdateRange(0, n * 4);
    M.b.clearUpdateRanges(); M.b.addUpdateRange(0, n * 4);
    M.c.clearUpdateRanges(); M.c.addUpdateRange(0, n);
    M.cam.left = x0; M.cam.right = x0 + SPAN; M.cam.top = -z0; M.cam.bottom = -(z0 + SPAN);
    M.cam.updateProjectionMatrix();
    const r = gfx.renderer, prev = r.getRenderTarget(), ac = r.autoClear, cc = r.getClearColor(_c), ca = r.getClearAlpha();
    r.setRenderTarget(M.rt);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    if (n) r.render(M.scene, M.cam);
    r.setRenderTarget(prev);
    r.setClearColor(cc, ca);
    r.autoClear = ac;
    fx.tWake.value = M.rt.texture;
    fx.uWakeBox.value.set(x0, z0, 1 / SPAN, n ? 1 : 0);
    this.mapOn = !!n;
  }

  makeMap() {
    const rt = new THREE.WebGLRenderTarget(RES, RES, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const b = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const c = new THREE.InstancedBufferAttribute(new Float32Array(MAXP), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', a); geo.setAttribute('iB', b); geo.setAttribute('iC', c);
    const mat = new THREE.ShaderMaterial({
      vertexShader: `attribute vec4 iA; attribute vec4 iB; attribute float iC;
        varying vec2 vL; varying vec4 vB; varying float vPsi; varying vec2 vD;
        void main() {
          float ex = 2.6 * iB.z, ey = 2.6 * iB.w;
          vec2 d = iA.zw, n = vec2(-d.y, d.x);
          vec2 l = vec2(position.x * ex, position.y * ey);
          vec2 w = iA.xy + d * l.x + n * l.y;
          vL = l; vB = iB; vPsi = iC; vD = d;
          gl_Position = projectionMatrix * viewMatrix * vec4(w.x, 0.0, w.y, 1.0);
        }`,
      fragmentShader: `varying vec2 vL; varying vec4 vB; varying float vPsi; varying vec2 vD;
        void main() {
          float s = vL.x, l = vL.y, w = vB.z, sl = vB.w;
          float env = exp(-(s * s) / (w * w) - (l * l) / (sl * sl));
          float th = vB.x * s + vPsi, a = 0.5 * vB.y;
          float eta = a * env * cos(th);
          float ds = a * env * (-vB.x * sin(th) - 2.0 * s / (w * w) * cos(th));
          float dl = a * env * (-2.0 * l / (sl * sl)) * cos(th);
          vec2 n = vec2(-vD.y, vD.x);
          vec2 slope = vD * ds + n * dl;
          gl_FragColor = vec4(slope, eta, 0.0);
        }`,
      transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    geo.instanceCount = 0;
    const scene = new THREE.Scene();
    scene.add(mesh);
    // (looking straight down: x east, up the map −z)
    const cam = new THREE.OrthographicCamera(0, SPAN, 0, -SPAN, -10, 10);
    cam.rotation.set(-Math.PI / 2, 0, 0);
    cam.updateMatrixWorld();
    this.wm = { rt, mesh, geo, scene, cam, a, b, c };
  }

  reset() {
    for (const p of this.packets) this.free.push(p);
    this.packets.length = 0;
    this.hash.clear();
    for (const s of this.riv) { s.sets.length = 0; s.init = false; }
  }
}

const _w = { x: 0, z: 0, u: 0 };
const _v3 = new THREE.Vector3();
const _c = new THREE.Color();
