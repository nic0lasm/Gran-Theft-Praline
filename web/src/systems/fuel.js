// Petrol from a holed tank: a car shot low in its back half may start to
// leak, leaving a wet trail on the road (and a pool where it stands). A
// flame, a blast or a bullet striking sparks on the trail lights it: the
// fire runs along the trail at a few metres a second, sets alight whoever
// stands in it, and when it reaches the car the car burns, then blows up.

import * as THREE from 'three';
import { rand, dist } from '../util.js';

const CAP = 520;
const STEP = 0.34; // metres between two drops of the trail
const RUN = 0.8; // how far the flame jumps from a burning drop
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();
const FLAT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);

export class FuelLeaks {
  constructor(game) {
    this.game = game;
    this.pts = []; // { x, z, r, v, burn, burnt, age, slot, fireT }
    this.slot = 0;
    this.mesh = null;
    this.leaking = new Set();
  }

  init() {
    const geo = new THREE.CircleGeometry(0.5, 14);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
    const m = new THREE.InstancedMesh(geo, mat, CAP);
    m.count = 0; m.frustumCulled = false; m.receiveShadow = true;
    m.userData.noBatch = true; m.userData.noChunk = true;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP * 3), 3);
    this.game.scene.add(m);
    this.mesh = m;
  }

  // A shot into the car: maybe the tank (low, back half).
  shot(v, point) {
    if (v.dead || v.isBoat || v.def.bike || v.def.cycle || v.leakT > 0) return;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
    const lz = (point.x - v.x) * fx + (point.z - v.z) * fz;
    if (lz > -v.halfL * 0.15 || point.y - (v.y || 0) > v.def.hgt * 0.45) return;
    if (rand() > 0.4) return;
    v.leakT = rand.range(35, 60);
    v.leakLast = null;
    this.leaking.add(v);
    const g = this.game;
    if (v === g.player.vehicle) g.hud.toast('Réservoir percé : l’essence fuit');
  }

  put(x, z, r, v) {
    if (!this.mesh) this.init();
    const i = this.slot; this.slot = (this.slot + 1) % CAP;
    // (the oldest drop gives its slot)
    const old = this.pts.findIndex((p) => p.slot === i);
    if (old >= 0) this.pts.splice(old, 1);
    const p = { x, z, r, v, burn: 0, burnt: false, age: 0, slot: i, fireT: 0 };
    this.pts.push(p);
    this.place(p);
    this.mesh.count = Math.max(this.mesh.count, i + 1);
    return p;
  }

  place(p) {
    _p.set(p.x, 0.014 + (p.slot % 7) * 0.0006, p.z);
    _q.copy(FLAT);
    _s.set(p.r * 2, p.r * 2, 1);
    this.mesh.setMatrixAt(p.slot, _m.compose(_p, _q, _s));
    // (petrol: a dark rainbow sheen; burnt: soot)
    if (p.burnt) _c.setRGB(0.02, 0.018, 0.016); else _c.setRGB(0.07, 0.065, 0.075);
    this.mesh.setColorAt(p.slot, _c);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }

  // Light the fuel within r of (x, z).
  igniteAt(x, z, r = 1, from = null) {
    let any = false;
    for (const p of this.pts) {
      if (p.burn > 0 || p.burnt) continue;
      if (Math.abs(p.x - x) > r + p.r || Math.abs(p.z - z) > r + p.r || dist(p.x, p.z, x, z) > r + p.r * 0.6) continue;
      this.light(p, from);
      any = true;
    }
    return any;
  }

  light(p, from) {
    p.burn = rand.range(5, 8) * (this.game.weather && this.game.weather.rain > 0.4 ? 0.5 : 1);
    p.age = 0; p.from = from;
  }

  // A bullet on the road: sparks may light a trail it strikes.
  spark(point, from) {
    if (!this.pts.length || point.y > 0.35) return;
    for (const p of this.pts) {
      if (p.burn > 0 || p.burnt) continue;
      if (dist(p.x, p.z, point.x, point.z) < p.r + 0.25 && rand() < 0.6) { this.light(p, from); return; }
    }
  }

  update(dt) {
    const g = this.game;
    if (!this.leaking.size && !this.pts.length) return;
    // Leaking cars: a drop every STEP metres, a growing pool when stopped.
    for (const v of this.leaking) {
      if (v.removed || !g.vehicles.includes(v) || v.dead) { this.leaking.delete(v); continue; }
      v.leakT -= dt;
      if (v.leakT <= 0) { this.leaking.delete(v); continue; }
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const x = v.x - fx * v.halfL * 0.55, z = v.z - fz * v.halfL * 0.55;
      const L = v.leakLast;
      if (!L) { v.leakLast = this.put(x, z, rand.range(0.16, 0.24), v); continue; }
      const d = dist(L.x, L.z, x, z);
      if (d >= STEP) v.leakLast = this.put(x, z, rand.range(0.14, 0.22) * (v.speed > 8 ? 0.8 : 1), v);
      else if (d < 0.3 && L.r < 1.1 && !L.burnt && !(L.burn > 0)) { L.r = Math.min(1.1, L.r + dt * 0.06); this.place(L); }
    }
    // The flames: each burning drop lights its neighbours, burns people
    // in it and, near the car that leaked it, the car.
    const pl = g.player;
    const near = Math.abs;
    for (let i = this.pts.length - 1; i >= 0; i--) {
      const p = this.pts[i];
      if (!(p.burn > 0)) continue;
      p.age += dt; p.burn -= dt;
      if (p.burn <= 0) { p.burn = 0; p.burnt = true; this.place(p); continue; }
      const dp = near(p.x - pl.x) + near(p.z - pl.z);
      p.fireT -= dt;
      if (p.fireT <= 0 && dp < 120) {
        p.fireT = rand.range(0.09, 0.2) / Math.max(0.6, p.r * 2);
        g.effects.fire(new THREE.Vector3(p.x + rand.range(-p.r, p.r) * 0.6, 0.12 + rand() * 0.25, p.z + rand.range(-p.r, p.r) * 0.6));
        if (rand() < 0.06) g.effects.smoke(new THREE.Vector3(p.x, 1.2, p.z), 0.1, 1.2);
      }
      if (p.age > 0.06 && !p.spread) {
        p.spread = true;
        for (const q of this.pts) if (!(q.burn > 0) && !q.burnt && near(q.x - p.x) < RUN + q.r && near(q.z - p.z) < RUN + q.r && dist(q.x, q.z, p.x, p.z) < RUN + q.r * 0.5) this.light(q, p.from);
      }
      for (const v of g.vehicles) {
        if (v.dead || v.burnTimer || near(v.x - p.x) > 4 || near(v.z - p.z) > 4) continue;
        if (v.contains(p.x, p.z, 0.6 + p.r)) { v.burnTimer = rand.range(2, 3.5); if (p.from === 'player') v.lastHitBy = 'player'; }
      }
      for (const q of g.peds.list) {
        if (q.dead || q.inVehicle || q.removed || near(q.x - p.x) > p.r + 0.3 || near(q.z - p.z) > p.r + 0.3) continue;
        if (!q.burnT) q.burnFrom = p.from;
        q.burnT = Math.max(q.burnT || 0, 3);
      }
      if (!pl.vehicle && near(pl.x - p.x) < p.r + 0.25 && near(pl.z - p.z) < p.r + 0.25) pl.burnT = Math.max(pl.burnT || 0, 1.2);
    }
    // Fires and blazes nearby light the fuel.
    if (g.combat && g.combat.fires.length) for (const f of g.combat.fires) this.igniteAt(f.x, f.z, f.r * 0.8, f.from);
    // Burning cars light the pool under them.
    for (const v of this.leaking) if (v.burnTimer > 0 && v.leakLast && !v.leakLast.burnt) this.light(v.leakLast, v.lastHitBy || null);
    // Far away and dry: the old drops fade (their slots are reused).
    if (this.pts.length > CAP * 0.9) {
      for (let i = 0; i < 8 && this.pts.length; i++) {
        const p = this.pts[0];
        _m.makeScale(0, 0, 0); this.mesh.setMatrixAt(p.slot, _m); this.pts.shift();
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  reset() {
    this.pts = []; this.leaking.clear(); this.slot = 0;
    if (this.mesh) this.mesh.count = 0;
  }
}
