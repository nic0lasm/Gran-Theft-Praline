// Street lamps that can be shot out: a bullet in the lantern bursts its
// glass with a crack and a shower of shards and sparks, and the lamp is
// dark from then on: no glass, no halo in the night air, no pool of light
// on the ground under it (the shader takes it out: uDead), and no real
// light if it was one. A street with its lamps shot out is darker for the
// police looking for the player at night (darkAt). A blast takes out the
// lamps round it. Lamps come back once the player is far away.

import * as THREE from 'three';
import { GROUND_FX } from '../world/groundDetail.js';
import { rand, dist, clamp } from '../util.js';
import { T } from '../world/grid.js';

const CELL = 16;
const HEAD_Y = 5.8; // centre of a post lantern's glass (bellecour.js lampGeometries)
const R_POST = 0.42, R_WALL = 0.26;
const N_DEAD = 8; // must match uDead[8] in the ground shader
const _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _ax = new THREE.Vector3();

export class LampShots {
  constructor(game) {
    this.game = game;
    this.cells = null;
    this.out = [];
    this.stamp = 0;
    this.checkT = 0;
    this.deadT = 0;
    this.darkT = 0;
    this.dark = 0;
    this.bent = [];
  }

  // Cars into lamp posts: above ~30 km/h the post folds over, the lantern
  // bursts and the car takes the blow and carries on, slowed.
  carHits() {
    const g = this.game, fast = g.peds.fast;
    if (!fast || !fast.length) return;
    for (let i = 0; i < fast.length; i++) {
      const v = fast[i];
      if (v.isBoat || v.def.bike || v.dead) continue;
      const sp = v.speed;
      if (sp < 8.5) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const lead = sp * 0.05 + 0.4, hl = v.halfL + 0.2, hw = v.halfW + 0.2;
      this.ensure();
      const r = hl + lead + 1;
      const x0 = Math.floor((v.x - r) / CELL), x1 = Math.floor((v.x + r) / CELL);
      const z0 = Math.floor((v.z - r) / CELL), z1 = Math.floor((v.z + r) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
        const c = this.cells.get(this.key(cx, cz));
        if (!c) continue;
        for (let j = 0; j < c.length; j++) {
          const l = c[j];
          if (!l.pm || l.wall || l.bend) continue;
          const dx = l.x - v.x, dz = l.z - v.z;
          const along = dx * fx + dz * fz, lat = dx * fz - dz * fx;
          if (along < 0 || along > hl + lead || Math.abs(lat) > hw) continue;
          this.knock(l, v, fx, fz, lat);
        }
      }
    }
  }

  knock(l, v, fx, fz, lat) {
    const g = this.game, sp = v.speed, grid = g.grid;
    // Over it goes, the way the car was going (and a little aside).
    const side = lat >= 0 ? -1 : 1;
    let ax = fx + fz * side * 0.35, az = fz - fx * side * 0.35;
    const n = Math.hypot(ax, az); ax /= n; az /= n;
    l.bend = { a: 0, w: Math.min(3.5, sp * 0.18), ax, az, to: rand.range(1.4, 1.5), done: false };
    this.bent.push(l);
    if (!l.pmOrig) { l.pm.getMatrixAt(l.hi, _m); l.pmOrig = _m.clone(); }
    if (l.cell0 !== undefined) {
      grid.set(grid.ix(l.x), grid.iz(l.z), l.cell0);
      if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(l.x, l.z);
    }
    this.shot(l, null, _v.set(ax, 0, az).clone(), null);
    // The car: a dent in the nose, and slowed hard.
    v.dent(l.x, l.z, Math.min(16, 6 + sp * 0.45), true);
    const k = clamp(1 - 4.5 / sp, 0.45, 0.8);
    const m = v.def.bus ? 11000 : v.def.van ? 2200 : 1400;
    if (!(v.dyn && g.bodies && g.bodies.dyn && g.bodies.dyn.push(v, -v.vx * (1 - k) * m, 0, -v.vz * (1 - k) * m, v.x + fx * v.halfL * 0.8, 0.5, v.z + fz * v.halfL * 0.8))) { v.vx *= k; v.vz *= k; }
    v.lastHitBy = v.driver === 'player' ? 'player' : v.lastHitBy;
    const E = g.effects;
    if (E.metalSparks) E.metalSparks(_v.set(l.x, 0.6, l.z), _ax.set(-fx, 0.3, -fz), 14);
    const dp = dist(l.x, l.z, g.player.x, g.player.z);
    if (dp < 80) {
      const q = 1 - dp / 80;
      g.audio.noiseBurst(0.3, 700, 0.5 * q);
      g.audio.tone(210, 0.6, 0.08 * q, 'triangle', 0, -60);
      g.audio.tone(330, 0.4, 0.05 * q, 'triangle', 0.02, -80);
    }
    if (v === g.player.vehicle) g.cam.shake = Math.max(g.cam.shake || 0, 0.35);
    g.events.emit('lampDown', l);
  }

  // Posts falling: about their foot, faster as they go, a bounce on the
  // road at the end.
  fall(dt) {
    for (let i = 0; i < this.bent.length; i++) {
      const l = this.bent[i], b = l.bend;
      if (!b || b.done) continue;
      b.w += (2 + Math.sin(b.a) * 9) * dt;
      b.a += b.w * dt;
      if (b.a >= b.to) {
        b.a = b.to;
        if (b.w > 1.2) {
          b.w *= -0.25;
          const g = this.game, dp = dist(l.x, l.z, g.player.x, g.player.z);
          if (dp < 70) g.audio.tone(160, 0.35, 0.07 * (1 - dp / 70), 'triangle', 0, -50);
        } else b.done = true;
      }
      _ax.set(b.az, 0, -b.ax);
      _m.makeRotationAxis(_ax, b.a).setPosition(l.x, 0, l.z);
      l.pm.setMatrixAt(l.hi, _m);
      l.pm.instanceMatrix.needsUpdate = true;
    }
  }

  index() {
    const lamps = this.game.world.lamps || [];
    this.cells = new Map();
    lamps.forEach((l, i) => {
      l.idx = i;
      const k = this.key(Math.floor(l.x / CELL), Math.floor(l.z / CELL));
      let c = this.cells.get(k);
      if (!c) { c = []; this.cells.set(k, c); }
      c.push(l);
    });
    this.count = lamps.length;
  }

  key(cx, cz) { return (cx + 2048) * 4096 + (cz + 2048); }

  ensure() {
    if (!this.cells || this.count !== (this.game.world.lamps || []).length) this.index();
  }

  near(x, z, r) {
    this.ensure();
    const out = [];
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const c = this.cells.get(this.key(cx, cz));
      if (c) for (const l of c) if ((l.x - x) ** 2 + (l.z - z) ** 2 < r * r) out.push(l);
    }
    return out;
  }

  // First lantern along the ray, within maxD: { dist, point, kind 'lamp', target }.
  rayHit(o, d, maxD) {
    if (this.game.interior) return null;
    this.ensure();
    // Only the stretch of the ray at lantern height is worth walking.
    let t0 = 0, t1 = maxD;
    const lo = 4.4, hi = 6.4;
    if (Math.abs(d.y) > 1e-4) {
      const a = (lo - o.y) / d.y, b = (hi - o.y) / d.y;
      t0 = Math.max(0, Math.min(a, b)); t1 = Math.min(maxD, Math.max(a, b));
    } else if (o.y < lo || o.y > hi) return null;
    if (t1 <= t0) return null;
    const st = ++this.stamp;
    let best = null, bestT = maxD;
    for (let t = t0; t <= t1 + CELL * 0.5; t += CELL * 0.5) {
      const tt = Math.min(t, t1);
      const cx = Math.floor((o.x + d.x * tt) / CELL), cz = Math.floor((o.z + d.z * tt) / CELL);
      for (let ix = cx - 1; ix <= cx + 1; ix++) for (let iz = cz - 1; iz <= cz + 1; iz++) {
        const c = this.cells.get(this.key(ix, iz));
        if (!c || c.st === st) continue;
        c.st = st;
        for (const l of c) {
          if (l.out) continue;
          const r = l.wall ? R_WALL : R_POST;
          const ex = l.x - o.x, ey = (l.y ?? HEAD_Y) - o.y, ez = l.z - o.z;
          const tc = ex * d.x + ey * d.y + ez * d.z;
          if (tc < 0 || tc > bestT + r) continue;
          const m2 = ex * ex + ey * ey + ez * ez - tc * tc;
          if (m2 > r * r) continue;
          const th = tc - Math.sqrt(r * r - m2);
          if (th >= 0 && th < bestT) { bestT = th; best = l; }
        }
      }
      if (tt >= t1) break;
    }
    if (!best) return null;
    return { dist: bestT, point: o.clone().addScaledVector(d, bestT), kind: 'lamp', target: best };
  }

  // A lantern burst by a bullet or a blast.
  shot(l, point, dir, from) {
    if (!l || l.out) return;
    const g = this.game;
    l.out = true;
    this.out.push(l);
    const y = l.y ?? HEAD_Y;
    // Its glass goes (the lantern's frame stays, empty).
    if (l.hm) {
      if (!l.hmOrig) { l.hm.getMatrixAt(l.hi, _m); l.hmOrig = _m.clone(); }
      _m.makeScale(0, 0, 0).setPosition(l.hmOrig.elements[12], l.hmOrig.elements[13], l.hmOrig.elements[14]);
      l.hm.setMatrixAt(l.hi, _m);
      l.hm.instanceMatrix.needsUpdate = true;
    }
    this.halo(l, false);
    if (g.nightLights) g.nightLights.drop(l);
    this.deadT = 0;
    // Shards raining down round the post, and a burst of sparks at night
    // (the bulb shorting out), with a pop and the tinkle of glass.
    const E = g.effects;
    if (!E.frag) E.initDebris();
    const dx = dir ? dir.x : 0, dz = dir ? dir.z : 0;
    for (let k = 0; k < 26; k++) E.piece(E.glassFrag, l.x + rand.range(-0.2, 0.2), y + rand.range(-0.25, 0.25), l.z + rand.range(-0.2, 0.2), dx * 0.4, dz * 0.4, 0, 0, 1.5, null, rand.range(0.02, 0.07), 0.006);
    const night = g.sky ? g.sky.night : 0;
    if (E.metalSparks) E.metalSparks(_v.set(l.x, y, l.z), dir || _v.clone().set(0, 0, 1), night > 0.04 ? 22 : 6);
    const dp = dist(l.x, l.z, g.player.x, g.player.z);
    if (dp < 70) {
      g.audio.glass();
      if (g.audio.tone && night > 0.04) g.audio.tone(140, 0.18, 0.06, 'sawtooth', 0, -90);
    }
    if (from === 'player') g.police.crime(1, l.x, l.z, 'vandalism');
    g.events.emit('lampShot', l);
  }

  // A blast puts out the lamps round it.
  blast(x, z, r, from) {
    for (const l of this.near(x, z, r)) {
      if (l.out) continue;
      const dd = dist(l.x, l.z, x, z);
      if (dd < r * (0.6 + rand() * 0.4)) this.shot(l, null, _v.set(l.x - x, 0, l.z - z).normalize().clone(), from);
    }
  }

  halo(l, on) {
    const H = this.game.lampHalos && this.game.lampHalos.mesh;
    if (!H || l.idx == null || l.idx >= H.count) return;
    H.getMatrixAt(l.idx, _m);
    const e = _m.elements;
    // (the billboard takes only the translation: sent deep underground)
    if (on) { if (e[13] < -1000) e[13] = l.haloY ?? HEAD_Y; } else if (e[13] > -1000) { l.haloY = e[13]; e[13] = -1e4; }
    H.setMatrixAt(l.idx, _m);
    H.instanceMatrix.needsUpdate = true;
  }

  restore(l) {
    l.out = false;
    if (l.bend) {
      l.bend = null;
      if (l.pmOrig) { l.pm.setMatrixAt(l.hi, l.pmOrig); l.pm.instanceMatrix.needsUpdate = true; }
      const g = this.game, grid = g.grid;
      grid.set(grid.ix(l.x), grid.iz(l.z), T.OBST);
      if (g.bodies && g.bodies.dropStaticsAt) g.bodies.dropStaticsAt(l.x, l.z);
      const i = this.bent.indexOf(l);
      if (i >= 0) this.bent.splice(i, 1);
    }
    if (l.hm && l.hmOrig) { l.hm.setMatrixAt(l.hi, l.hmOrig); l.hm.instanceMatrix.needsUpdate = true; }
    this.halo(l, true);
  }

  // 0-1: how dark the street is round (x, z) for lamps put out (a lamp out
  // within 12 m and none lit nearer).
  darkAt(x, z) {
    if (!this.out.length) return 0;
    let out = Infinity, lit = Infinity;
    for (const l of this.near(x, z, 12)) {
      const d = (l.x - x) ** 2 + (l.z - z) ** 2;
      if (l.out) out = Math.min(out, d); else lit = Math.min(lit, d);
    }
    if (out === Infinity) return 0;
    if (lit === Infinity) return 1;
    return lit > out ? 0.5 : 0;
  }

  update(dt) {
    const g = this.game;
    if (!g.interior) this.carHits();
    if (this.bent.length) this.fall(dt);
    if (!this.out.length) {
      if (this.deadOn) this.clearDead();
      this.dark = 0;
      return;
    }
    const pl = g.player;
    if ((this.darkT -= dt) <= 0) { this.darkT = 0.3; this.dark = this.darkAt(pl.x, pl.z); }
    // The ground shader's dead pools: the lamps out nearest the camera.
    if ((this.deadT -= dt) <= 0) {
      this.deadT = 0.5;
      const cam = g.camera.position;
      const list = this.out.slice().sort((a, b) => ((a.x - cam.x) ** 2 + (a.z - cam.z) ** 2) - ((b.x - cam.x) ** 2 + (b.z - cam.z) ** 2));
      const U = GROUND_FX.uDead.value;
      for (let i = 0; i < N_DEAD; i++) {
        const l = list[i];
        if (l) U[i].set(l.x, l.z, 1); else U[i].set(1e6, 1e6, 0);
      }
      GROUND_FX.uDeadN.value = Math.min(N_DEAD, list.length);
      this.deadOn = true;
    }
    if ((this.checkT -= dt) > 0) return;
    this.checkT = 2;
    for (let i = this.out.length - 1; i >= 0; i--) {
      const l = this.out[i];
      if (dist(l.x, l.z, pl.x, pl.z) < 160) continue;
      this.restore(l);
      this.out.splice(i, 1);
      this.deadT = 0;
    }
  }

  clearDead() {
    for (const u of GROUND_FX.uDead.value) u.set(1e6, 1e6, 0);
    GROUND_FX.uDeadN.value = 0;
    this.deadOn = false;
  }

  reset() {
    for (const l of this.out) this.restore(l);
    this.out = [];
    this.clearDead();
    this.dark = 0;
  }
}
