// Street lamps that can be shot out: a bullet in the lantern bursts its
// glass with a crack and a shower of shards and sparks, and the lamp is
// dark from then on: no glass, no halo in the night air, no pool of light
// on the ground under it (the shader takes it out: uDead), and no real
// light if it was one. A street with its lamps shot out is darker for the
// police looking for the player at night (darkAt). A blast takes out the
// lamps round it. Lamps come back once the player is far away.

import * as THREE from 'three';
import { GROUND_FX } from '../world/groundDetail.js';
import { rand, dist } from '../util.js';

const CELL = 16;
const HEAD_Y = 5.8; // centre of a post lantern's glass (bellecour.js lampGeometries)
const R_POST = 0.42, R_WALL = 0.26;
const N_DEAD = 8; // must match uDead[8] in the ground shader
const _m = new THREE.Matrix4(), _v = new THREE.Vector3();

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
