// The wind over Lyon.
//
// Lyon lies in the corridor of the Saône and the Rhône, and its winds blow
// along it: the bise from the north, dry and cold under a clear sky, and the
// vent du sud from the south, mild and gusty, that comes ahead of the rain
// and the storms. Between them, calm days of a breeze from anywhere.
//
// The wind at roof height is the weather's (a few metres a second on a calm
// day, 6-9 on a day of bise, 10-13 in a storm). Down in the streets it is
// slowed by the buildings: a narrow street between six-storey fronts keeps a
// third of it, a square, a quay or a bridge most of it. It is gusty: the
// air comes in puffs tens of metres long, carried along at the speed of the
// wind (« frozen turbulence »), up to one and a half to two times the mean
// for a few seconds.
//
// What it moves: the crowns of every tree, bent downwind a little in a
// breeze, a good deal in a storm, each gust rolling across a row of plane
// trees as it comes (the trees' shader, uWindD / uWindPh); the rain, which
// falls slanting with it and gusting; dead leaves and scraps of paper in the
// gutters and on the squares, which skid, hop and fly in the gusts, pile
// against the walls and are blown up behind the cars; the café chairs,
// tables and open parasols of the terraces, over when a gust's push on
// them beats their weight; the umbrellas, held into it and turned inside
// out in a squall; the flag on Bellecour; the leaves shaken out of a crown,
// carried off downwind; and the sound of it in the open.

import * as THREE from 'three';
import { makeRng, clamp, dist } from '../util.js';
import { T } from '../world/grid.js';
import { isWater } from '../world/riverScene.js';
import { reliefAt } from '../world/relief.js';
import { leafLitter } from '../world/trees.js';
import { WIND_FX } from './windFx.js';

const rnd = makeRng(0x5e1d0b);
const RHO = 1.225;
const GRAV = 9.81;
const TAU = Math.PI * 2;
// The gusts: three waves of puffs along and across the wind (m⁻¹), each
// carried downwind at the mean wind speed.
const K1 = TAU / 90, K2 = TAU / 37, K3 = TAU / 17;
// The weather's wind at roof height (m/s: mean, spread) and how gusty
// (turbulence intensity), and the share of days of bise (north) for each.
const STATE = {
  soleil: { u: [2, 3.5], bise: 0.35, biseU: [6, 8.5], sig: 0.3 },
  nuageux: { u: [3.5, 5.5], bise: 0.25, biseU: [5.5, 8], sig: 0.32 },
  pluie: { u: [5, 7.5], bise: 0.15, biseU: [6, 8], sig: 0.35 },
  orage: { u: [10, 13], bise: 0.1, biseU: [9, 11], sig: 0.42 },
  brouillard: { u: [0.4, 1.1], bise: 0, biseU: [1, 1], sig: 0.2 },
  // (a winter high: mostly calm, now and then a cold bise)
  gel: { u: [0.6, 2], bise: 0.25, biseU: [4, 6.5], sig: 0.25 },
  // (snow: mostly a light wind, sometimes the bise driving it across)
  neige: { u: [1.5, 3.5], bise: 0.3, biseU: [5, 7.5], sig: 0.3 },
};
const CELL = 8; // m: the exposure map's cells
const NEAR = 40; // m: litter kept round the player
// What stands free and catches the wind (as downwash.js): the share of its
// box's side it fills, how high on it the wind pushes.
const WINDY = { chair: [0.45, 1], table: [0.32, 1.15], parasol: [0.55, 1.55], bucket: [0.8, 1], bloom: [0.8, 1], fruit: [0.6, 1], wind: [0.9, 1] };
// Litter: dead leaf, scrap of paper, crisp packet. The wind that sets each
// skidding (m/s), what it falls at in still air, how quickly it takes the
// wind's speed in the air (1/s), its size (m).
const LIT = [
  { start: 3.2, term: 1.1, grab: 2.6, sx: [0.07, 0.12], sz: [0.06, 0.1] },
  { start: 4.2, term: 1.6, grab: 1.9, sx: [0.1, 0.2], sz: [0.07, 0.14] },
  { start: 3.6, term: 1.3, grab: 2.2, sx: [0.09, 0.14], sz: [0.06, 0.09] },
];
const _c = new THREE.Color(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _e = new THREE.Euler();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _w = { x: 0, y: 0, z: 0, u: 0 }, _w3 = { x: 0, y: 0, z: 0, u: 0 };


// The gusts' shape at (x, z) for the way (dx, dz) and phases (p1, p2, p3):
// −1..1 (the trees' shader computes the same).
export function gustShape(x, z, dx, dz, p1, p2, p3) {
  const xi = x * dx + z * dz, et = -x * dz + z * dx;
  return 0.55 * Math.sin(K1 * xi + 0.021 * et - p1) + 0.3 * Math.sin(K2 * xi - 0.085 * et + 1.7 - p2) + 0.15 * Math.sin(K3 * xi + 0.12 * et + 4.1 - p3);
}

// The gust factor from the shape: the puffs up to 1 + 2.2 σ, the lulls
// between them shallower (the air never quite stops). (Same in the trees.)
export const gustK = (sig, gs) => Math.max(0.2, 1 + sig * (gs > 0 ? 2.2 : 1.3) * gs);

export class Wind {
  constructor(game) {
    this.game = game;
    this.on = true;
    this.U = 2.5; // m/s at roof height, now
    this.target = 2.5;
    this.a = Math.PI / 2; // the way it blows to (rad, from +x towards +z): +z is south
    this.aT = this.a;
    this.sig = 0.3;
    this.bise = false;
    this.ph = [0, 0, 0];
    this.state = null;
    this.forced = null; // { U, a, sig } for tests
    this.open = new Map(); // exposure of the street by 8 m cell
    this.lit = null;
    this.tipT = 0;
    this.umbT = 0;
    this.here = 0; // the wind at the player (m/s)
    this.stats = { tipped: 0, lifted: 0, kicked: 0, inverted: 0, litter: 0 };
    this.fx = WIND_FX; // (what the trees' shader is given: tests)
  }

  get dx() { return Math.cos(this.a); }
  get dz() { return Math.sin(this.a); }

  // Pinned (tests, the pause menu's weather): roof wind U m/s blowing to
  // the angle a, gustiness sig; null lets the weather lead again.
  set(U, a, sig) { this.forced = U === null || U === undefined ? null : { U, a: a ?? this.a, sig: sig ?? this.sig }; if (this.forced) { this.U = this.target = U; this.a = this.aT = this.forced.a; this.sig = this.forced.sig; } }

  // A new spell of weather: a new wind for it.
  pick(state) {
    const S = STATE[state] || STATE.soleil;
    this.bise = rnd() < S.bise;
    const r = this.bise ? S.biseU : S.u;
    this.target = r[0] + rnd() * (r[1] - r[0]);
    // (the bise from the north, blowing south: +z; the south wind blowing
    // north, a little from the south-west; a calm day's breeze from about
    // anywhere)
    const calm = this.target < 3 && !this.bise;
    this.aT = this.bise ? Math.PI / 2 + (rnd() - 0.5) * 0.4 : calm ? rnd() * TAU : -Math.PI / 2 + 0.15 + (rnd() - 0.5) * 0.45;
    this.sig = S.sig;
  }

  // How open the street is at (x, z): 0 a narrow lane between high fronts,
  // 1 a square, a quay, a bridge (the share of the ground round it that is
  // not built, near and further off).
  exposure(x, z) {
    const g = this.game, grid = g.grid;
    if (!grid) return 0.6;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), key = cx * 100003 + cz;
    let e = this.open.get(key);
    if (e !== undefined) return e;
    const ox = (cx + 0.5) * CELL, oz = (cz + 0.5) * CELL;
    let free = 0, n = 0;
    for (const r of [6, 14, 26]) for (let k = 0; k < 12; k++) {
      const an = (k / 12) * TAU + r * 0.1;
      const t = grid.type(ox + Math.cos(an) * r, oz + Math.sin(an) * r);
      n++; if (t !== T.BUILD) free++;
    }
    e = clamp((free / n - 0.25) / 0.65, 0, 1);
    if (this.open.size > 20000) this.open.clear();
    this.open.set(key, e);
    return e;
  }

  // The wind at (x, y, z) (m/s): out.x, out.y, out.z and its speed out.u.
  // Near the ground the street's share of the roof wind, higher up more of
  // it; the gusts where they are now.
  at(x, y, z, out = _w) {
    const g = this.game;
    if (!this.on || g.interior) { out.x = out.y = out.z = out.u = 0; return out; }
    const dx = this.dx, dz = this.dz;
    const ex = this.exposure(x, z);
    const yr = Math.max(0, y - reliefAt(x, z));
    const street = 0.33 + 0.55 * ex;
    const share = street + (0.92 - street) * clamp(yr / 18, 0, 1);
    const G = gustK(this.sig, gustShape(x, z, dx, dz, this.ph[0], this.ph[1], this.ph[2]));
    const u = this.U * share * G;
    out.x = dx * u; out.z = dz * u;
    // (a gust near the ground lifts what it meets a little)
    out.y = yr < 3 ? Math.max(0, G - 1) * 0.12 * u : 0;
    out.u = Math.hypot(out.x, out.y, out.z);
    return out;
  }

  // The air at (x, y, z): the city's wind and the wash of any rotor near,
  // what carries smoke, flames, gas and canopies (out.x, y, z, u).
  air(x, y, z, out = _w) {
    this.at(x, y, z, out);
    const dw = this.game.downwash;
    if (dw && dw.src && dw.src.length) {
      dw.windAt(x, y, z, _w3);
      out.x += _w3.x; out.y += _w3.y; out.z += _w3.z;
      out.u = Math.hypot(out.x, out.y, out.z);
    }
    return out;
  }

  reset() {
    if (this.lit) { this.lit.n = 0; this.lit.list.length = 0; this.lit.im.count = 0; this.lit.im.visible = false; this.lit.filled = false; }
    this.open.clear();
  }

  // ---- each frame -----------------------------------------------------------
  update(dt) {
    const g = this.game;
    if (dt <= 0) return;
    // The weather's wind, eased in over a minute or two.
    const W = g.weather;
    if (this.forced) { this.U = this.target = this.forced.U; this.a = this.aT = this.forced.a; this.sig = this.forced.sig; }
    else if (W) {
      if (W.state !== this.state) { const first = this.state === null; this.state = W.state; this.pick(W.state); if (first) { this.U = this.target; this.a = this.aT; } }
      this.U += clamp(this.target - this.U, -0.06 * dt, 0.06 * dt);
      let da = this.aT - this.a;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      this.a += clamp(da, -0.01 * dt, 0.01 * dt);
    }
    // (the wind veers a little to and fro)
    const wob = this.forced ? 0 : 0.06 * Math.sin(g.time * 0.031) + 0.03 * Math.sin(g.time * 0.11 + 1.3);
    const a = this.a + wob, dx = Math.cos(a), dz = Math.sin(a);
    // The gusts carried downwind at the mean speed.
    const s = this.U * dt;
    this.ph[0] = (this.ph[0] + K1 * s) % TAU; this.ph[1] = (this.ph[1] + K2 * s) % TAU; this.ph[2] = (this.ph[2] + K3 * s) % TAU;
    const off = !this.on || g.interior;
    WIND_FX.uWindD.value.set(dx, dz, off ? 0 : this.U * 0.8, this.sig);
    WIND_FX.uWindPh.value.set(this.ph[0], this.ph[1], this.ph[2]);
    if (off) { if (this.lit && this.lit.im.visible) this.lit.im.visible = false; this.here = 0; return; }
    const pl = g.player;
    this.here = this.at(pl.x, (pl.y || 0) + 1.2, pl.z, _w).u;
    // The rain falls with it.
    if (W && W.rainMesh && W.rainMesh.visible) {
      const cam = g.camera.position, w = this.at(cam.x, Math.max(cam.y, 2), cam.z, _w);
      W.rainMesh.material.uniforms.uWind.value.set(w.x * 0.85, w.z * 0.85);
    }
    this.litter(dt);
    this.leaves(dt);
    if ((this.tipT -= dt) <= 0) { this.tipT = 0.2; this.standing(); }
    if ((this.umbT -= dt) <= 0) { this.umbT = 0.1; this.umbrellas(0.1); }
    this.flags(dt);
  }

  // ---- the terraces ---------------------------------------------------------
  // What stands free near the player: over, when the gust's push on its
  // middle beats its weight on the edge of its foot (as under a rotor).
  standing() {
    const g = this.game, D = g.debris, pl = g.player;
    if (this.U * 0.88 * 1.9 < 7) return; // (no gust of a day like this can)
    if (!D || !D.hash || !D.engine || !D.engine()) return;
    const R = 45;
    for (let cz = Math.floor((pl.z - R) / CELL); cz <= Math.floor((pl.z + R) / CELL); cz++) for (let cx = Math.floor((pl.x - R) / CELL); cx <= Math.floor((pl.x + R) / CELL); cx++) {
      const l = D.hash.get(cx + ',' + cz);
      if (!l) continue;
      for (const it of l) {
        if (it.down || it.off) continue;
        const Wk = WINDY[it.kind];
        if (!Wk) continue;
        const bx = D.boxOf(it);
        const w = this.at(bx.wx, reliefAt(bx.wx, bx.wz) + bx.cy * Wk[1], bx.wz, _w);
        const uh = Math.hypot(w.x, w.z);
        if (uh < 6) continue;
        const K = D.kindMass ? D.kindMass(it.kind) : 10;
        const A = 2 * bx.hy * 2 * Math.max(bx.hx, bx.hz) * Wk[0];
        const F = 0.5 * RHO * 1.15 * A * uh * uh;
        const tip = F * bx.cy * Wk[1], hold = K * GRAV * Math.min(bx.hx, bx.hz) * 0.9;
        if (tip <= hold) continue;
        const nx = w.x / uh, nz = w.z / uh;
        const v = Math.min(2.5, uh * 0.06), spin = Math.min(5, (tip / hold - 1) * 3 + 1.2);
        if (D.windOver(it, nx * v, 0.25, nz * v, nz * spin, -nx * spin)) { this.stats.tipped++; return; }
      }
    }
  }

  // ---- umbrellas ------------------------------------------------------------
  // Held into the wind (the canopy tipped towards where it comes from), and
  // turned inside out by a squall past what its ribs take (11-16 m/s): a
  // cry, a moment's struggle, then folded away for good.
  umbrellas(dt) {
    const g = this.game, P = g.peds, pl = g.player;
    if (!P || !P.list) return;
    for (const p of P.list) {
      const h = p.h, u = h && h.umbrella;
      if (!u || !u.visible || p.removed || p.dead) { if (h && h.umbTilt) h.umbTilt = null; continue; }
      if (Math.abs(p.x - pl.x) > 70 || Math.abs(p.z - pl.z) > 70) continue;
      const w = this.at(p.x, (p.y || 0) + 2, p.z, _w);
      const hd = p.vh ?? p.heading ?? 0, s = Math.sin(hd), c = Math.cos(hd);
      // (the wind in the body's frame: along its forward and its left)
      const wf = w.x * s + w.z * c, wl = w.x * c - w.z * s;
      const k = clamp(w.u / 30, 0, 0.45);
      const t = h.umbTilt || (h.umbTilt = { x: 0, z: 0 });
      const ux = w.u > 0.5 ? (-wf / w.u) * k : 0, uz = w.u > 0.5 ? (wl / w.u) * k : 0;
      t.x += (ux - t.x) * Math.min(1, dt * 4); t.z += (uz - t.z) * Math.min(1, dt * 4);
      if (p.umbInv) {
        if (g.time > p.umbInv) {
          // (still blowing hard as she fights it: torn from her hand, it
          // sails off downwind, systems/belongings.js; else folded away)
          const away = w.u > p.umbHold - 1 && g.belongings && g.belongings.umbrellaAway(p, w);
          p.umbInv = 0; if (!away) h.setUmbrella(false); p.umbrellaK = 1; h.umbTilt = null;
        }
        continue;
      }
      if (p.umbHold === undefined) p.umbHold = 11 + rnd() * 5;
      if (w.u > p.umbHold) {
        p.umbInv = g.time + 1.6 + rnd() * 1.6;
        if (h.umbrellaInside) h.umbrellaInside(true);
        this.stats.inverted++;
        if (dist(p.x, p.z, pl.x, pl.z) < 30) {
          if (g.speech) g.speech.say(p, 'umbrellaGone', { cd: 6 });
          g.audio.noiseBurst(0.18, 1400, 0.12, 0.5);
        }
        if (h.flinch) h.flinch(w.x / w.u, w.z / w.u, 0.3, 'chest', hd);
      }
    }
  }

  // ---- the flag on Bellecour --------------------------------------------------
  flags(dt) {
    const F = this.game.world && this.game.world.windFlags;
    if (!F || !F.length) return;
    for (const f of F) {
      const w = this.at(f.x, f.y, f.z, _w);
      const uh = Math.hypot(w.x, w.z);
      // (it streams downwind; in a calm it hangs)
      const want = uh > 0.4 ? Math.atan2(-w.z, w.x) : f.mesh.rotation.y;
      let d = want - f.mesh.rotation.y;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      f.mesh.rotation.y += d * Math.min(1, dt * (0.6 + uh * 0.15));
      f.u.value += (uh - f.u.value) * Math.min(1, dt * 2);
      // (the ripples run down it faster the harder it blows)
      f.t.value = (f.t.value + dt * (3 + f.u.value * 0.9)) % 6283.19;
    }
  }

  // ---- leaves shaken out of the crowns --------------------------------------
  // (world/treeFall.js: carried downwind as they fall, and on the ground
  // blown along when it gusts)
  leaves(dt) {
    const TF = this.game.treeFall, L = TF && TF.leaves;
    if (!L || !L.im.count || this.U < 1) return;
    for (let j = 0; j < L.im.count; j++) {
      const p = L.list[j];
      if (!p || p.gone) continue;
      const w = this.at(p.x, p.y, p.z, _w);
      if (p.fly) { const k = Math.min(1, dt * 1.5); p.vx += (w.x - p.vx) * k; p.vz += (w.z - p.vz) * k; }
      else if (w.u > 4.5 && rnd() < dt * (w.u - 4.5) * 0.4) { p.fly = true; p.vy = 0.6 + rnd() * 1.2; p.y = Math.max(p.y, 0.03); p.age = Math.min(p.age, 30); }
    }
  }

  // ---- litter ---------------------------------------------------------------
  initLitter() {
    const g = this.game;
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
    const cap = 140;
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
    im.count = 0; im.frustumCulled = false;
    im.userData.noChunk = true; im.userData.noLod = true; im.userData.noBatch = true; im.userData.noOcclude = true;
    im.castShadow = false; im.receiveShadow = true;
    im.visible = false;
    g.scene.add(im);
    this.lit = { im, cap, list: [], n: 0 };
  }

  // How many scraps lie about round the player (by the season's leaves and
  // the quality).
  litterWanted() {
    const g = this.game;
    const q = g.gfx && g.gfx.quality;
    const base = q === 'basse' ? 0.45 : 1;
    const d = g.sky && g.sky.date;
    const leaves = d ? leafLitter(d) : 0.5;
    return { leaves: Math.round(70 * leaves * base), paper: Math.round(22 * base) };
  }

  spawnLitter(kind, x, z) {
    const L = this.lit, g = this.game;
    let i = L.list.findIndex((o) => o.gone);
    if (i < 0) { if (L.list.length >= L.cap) return null; i = L.list.length; L.list.push(null); }
    const S = LIT[kind];
    const o = {
      i, kind, x, z, y: reliefAt(x, z) + 0.012, vx: 0, vy: 0, vz: 0, fly: false, gone: false, ph: rnd() * TAU,
      sx: S.sx[0] + rnd() * (S.sx[1] - S.sx[0]), sz: S.sz[0] + rnd() * (S.sz[1] - S.sz[0]),
      rx: (rnd() - 0.5) * 0.2, ry: rnd() * TAU, rz: (rnd() - 0.5) * 0.2, spin: 0, curl: 0.15 + rnd() * 0.4,
    };
    L.list[i] = o;
    if (kind === 0) _c.setHSL(0.06 + rnd() * 0.06, 0.35 + rnd() * 0.25, 0.18 + rnd() * 0.16);
    else if (kind === 1) _c.setHSL(0.1, rnd() * 0.12, 0.72 + rnd() * 0.18);
    else _c.setHSL(rnd(), 0.55, 0.35 + rnd() * 0.2);
    L.im.setColorAt(i, _c);
    L.im.instanceColor.needsUpdate = true;
    L.n = Math.max(L.n, i + 1);
    this.stats.litter++;
    return o;
  }

  // A free spot of ground round the player, upwind more often (what blows
  // in comes from there), out of the view when it can (nothing pops in).
  litterSpot(first) {
    const g = this.game, pl = g.player, grid = g.grid;
    const cam = g.camera.position, yaw = g.cam ? g.cam.yaw : 0;
    for (let k = 0; k < 6; k++) {
      const r = first ? 3 + rnd() * (NEAR - 6) : NEAR * (0.6 + rnd() * 0.38);
      let an = rnd() * TAU;
      if (!first && rnd() < 0.6) an = this.a + Math.PI + (rnd() - 0.5) * 1.6;
      const x = pl.x + Math.cos(an) * r, z = pl.z + Math.sin(an) * r;
      const t = grid.type(x, z);
      if (t === T.BUILD || t === T.WATER || t === T.OBST || isWater(x, z)) continue;
      if (!first) {
        const dx = x - cam.x, dz = z - cam.z, dd = Math.hypot(dx, dz);
        if (dd < 25 && -(dx * Math.sin(yaw) + dz * Math.cos(yaw)) > 0.5 * dd) continue;
      }
      return { x, z };
    }
    return null;
  }

  // (lying, it curls a little off the ground: a dry leaf, crumpled paper)
  place(o) {
    if (o.fly) _e.set(o.rx, o.ry, o.rz, 'YXZ'); else _e.set(-Math.PI / 2 + o.rx, o.ry, o.rz, 'YXZ');
    _q.setFromEuler(_e);
    this.lit.im.setMatrixAt(o.i, _m.compose(_p.set(o.x, o.y + (o.fly ? 0 : o.curl * o.sz * 0.25), o.z), _q, _s.set(o.sx, o.sz, 1)));
  }

  litter(dt) {
    const g = this.game, pl = g.player, grid = g.grid;
    if (!grid || pl.sky || (pl.y || 0) > 20) { if (this.lit) this.lit.im.visible = false; return; }
    if (!this.lit) this.initLitter();
    const L = this.lit, want = this.litterWanted();
    // Kept round the player: too far, gone; then topped up.
    let nl = 0, np = 0;
    for (const o of L.list) {
      if (!o || o.gone) continue;
      if (Math.abs(o.x - pl.x) > NEAR + 8 || Math.abs(o.z - pl.z) > NEAR + 8 || o.y < -3) { o.gone = true; L.im.setMatrixAt(o.i, ZERO); continue; }
      if (o.kind === 0) nl++; else np++;
    }
    const first = !L.filled;
    L.filled = true;
    for (let k = 0; k < (first ? 200 : 2) && (nl < want.leaves || np < want.paper); k++) {
      const kind = nl < want.leaves && (np >= want.paper || rnd() < 0.7) ? 0 : rnd() < 0.75 ? 1 : 2;
      const s = this.litterSpot(first);
      if (!s) continue;
      if (!this.spawnLitter(kind, s.x, s.z)) break;
      if (kind === 0) nl++; else np++;
    }
    // The cars going by blow what lies behind and beside them.
    const fast = g.peds.fast || [];
    let any = false;
    for (let j = 0; j < L.n; j++) {
      const o = L.list[j];
      if (!o || o.gone) continue;
      const S = LIT[o.kind];
      const w = this.at(o.x, o.y + 0.2, o.z, _w);
      const gy = reliefAt(o.x, o.z) + 0.012;
      if (!o.fly) {
        let kick = false;
        for (const v of fast) {
          if (v.isBoat || Math.abs(v.x - o.x) > 4 || Math.abs(v.z - o.z) > 4) continue;
          const sp = Math.hypot(v.vx, v.vz);
          if (sp < 6) continue;
          const d = Math.hypot(v.x - o.x, v.z - o.z);
          if (d > v.halfW + 1.6) continue;
          // (the air dragged along by the car, and its wake behind)
          const k = clamp((sp - 6) / 14, 0.2, 1) * (1 - d / (v.halfW + 1.6));
          o.vx = v.vx * (0.4 + 0.3 * rnd()) * k; o.vz = v.vz * (0.4 + 0.3 * rnd()) * k; o.vy = 0.6 + 1.8 * k * rnd();
          o.fly = true; o.spin = 6 + rnd() * 8; kick = true; this.stats.kicked++;
          break;
        }
        if (!kick) {
          const ex = w.u - S.start;
          if (ex <= 0) { if (o.slide) { o.slide = false; } if (!o.placed) { o.placed = true; this.place(o); any = true; } continue; }
          // Skidding along at a share of the wind; a hop now and then, a
          // flight in a gust.
          const f = Math.min(1, dt * 3);
          o.vx += (w.x * 0.35 - o.vx) * f; o.vz += (w.z * 0.35 - o.vz) * f;
          o.slide = true;
          if (rnd() < dt * ex * 0.35) { o.fly = true; o.vy = 0.4 + ex * (0.15 + rnd() * 0.25); o.spin = 4 + rnd() * 6; this.stats.lifted++; }
          else {
            o.ry += (rnd() - 0.5) * ex * dt * 2;
            const nx = o.x + o.vx * dt, nz = o.z + o.vz * dt;
            if (grid.blocked(nx, nz)) { o.vx *= -0.2; o.vz *= -0.2; }
            else { o.x = nx; o.z = nz; o.y = reliefAt(nx, nz) + 0.012; }
          }
        }
      }
      if (o.fly) {
        const k = Math.min(1, dt * S.grab);
        o.vx += (w.x - o.vx) * k; o.vz += (w.z - o.vz) * k;
        // (falling at its own slow speed, held up in a gust's lift; a flutter)
        o.vy += (-S.term + w.y * 1.6 - o.vy) * Math.min(1, dt * 2.2);
        const fl = Math.sin(o.ph + g.time * 3.1);
        const nx = o.x + (o.vx + fl * 0.3) * dt, nz = o.z + (o.vz + Math.cos(o.ph + g.time * 2.3) * 0.25) * dt;
        if (grid.type(nx, nz) === T.BUILD && o.y < 12) { o.vx *= -0.25; o.vz *= -0.25; }
        else { o.x = nx; o.z = nz; }
        o.y += o.vy * dt;
        o.rx += o.spin * dt; o.rz += o.spin * 0.7 * dt; o.ry += o.spin * 0.3 * dt;
        o.spin *= Math.exp(-0.3 * dt);
        if (o.y <= gy) {
          o.y = gy; o.fly = false; o.vy = 0; o.spin = 0;
          o.rx = (rnd() - 0.5) * 0.25; o.rz = (rnd() - 0.5) * 0.25;
          if (isWater(o.x, o.z)) o.gone = true;
        }
      }
      if (o.gone) { L.im.setMatrixAt(j, ZERO); any = true; continue; }
      this.place(o);
      o.placed = true;
      any = true;
    }
    L.im.count = L.n;
    L.im.visible = L.n > 0;
    if (any) L.im.instanceMatrix.needsUpdate = true;
  }
}
