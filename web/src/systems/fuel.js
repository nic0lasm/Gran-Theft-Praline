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
const _h = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const POUR_RATE = 5; // per cent of the can a second (20 s of pouring)
// The petrol on the ground and the thin stream from a jerrycan's spout
// (made once, warmed in render/warmup.js).
export const FUEL_MAT = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.06, metalness: 0.1, transparent: true, opacity: 0.85, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
export const STREAM_MAT = new THREE.MeshBasicMaterial({ color: 0xc9a65a, transparent: true, opacity: 0.45, depthWrite: false });

export class FuelLeaks {
  constructor(game) {
    this.game = game;
    this.pts = []; // { x, z, r, v, burn, burnt, age, slot, fireT }
    this.slot = 0;
    this.mesh = null;
    this.leaking = new Set();
    this.pouring = false; // the player tipping a jerrycan this frame
    this.pourLast = null;
    this.matches = []; // lit matches in the air { x, y, z, vx, vy, vz }
    this.stream = null;
    this.smellT = 0; this.glugT = 0;
  }

  // The player's jerrycan, each frame he holds it: held fire pours a trail
  // ahead of his feet (a pool where he stands), the right button tosses a
  // lit match a few metres ahead. Passers-by smell it; a cop who sees it
  // takes him in.
  pourTick(dt, want, match) {
    const g = this.game, pl = g.player, inv = pl.ammo.jerrycan;
    if (match && !this.matchCd) this.toss();
    if (this.matchCd) this.matchCd = Math.max(0, this.matchCd - dt);
    const can = want && inv && inv.clip > 0 && !pl.dead && !pl.swim;
    if (want && inv && inv.clip <= 0 && !this.emptyTold) { this.emptyTold = true; g.hud.toast('Jerrican vide'); }
    if (!can) { this.stopPour(); return; }
    this.pouring = true; this.pourAt = g.time;
    inv.clip = Math.max(0, inv.clip - dt * POUR_RATE);
    if (inv.clip <= 0) this.emptyTold = false;
    // (where the stream lands: half a metre ahead of him)
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    const x = pl.x + fx * 0.62, z = pl.z + fz * 0.62;
    const L = this.pourLast;
    if (!L || L.burnt || L.burn > 0) this.pourLast = this.put(x, z, rand.range(0.2, 0.26), null);
    else {
      const d = dist(L.x, L.z, x, z);
      if (d >= STEP) this.pourLast = this.put(x, z, rand.range(0.18, 0.25), null);
      else if (d < 0.3 && L.r < 0.95) { L.r = Math.min(0.95, L.r + dt * 0.12); this.place(L); }
    }
    // (someone he pours it on: soaked, they run)
    for (const q of g.peds.list) {
      if (q.dead || q.inVehicle || q.removed || Math.abs(q.x - x) > 0.7 || Math.abs(q.z - z) > 0.7) continue;
      if (!(q.soaked > g.time)) {
        q.soaked = g.time + 40;
        if (!q.persistent && !q.brain && !q.managed && !q.cop) { q.releaseActivity(); q.state = 'flee'; q.threat = { x: pl.x, z: pl.z }; q.timer = rand.range(6, 10); }
        if (g.speech) g.speech.say(q, 'jerrySoaked', { force: true });
        g.police.crime(1, pl.x, pl.z, 'assault');
      }
    }
    // The stream from the spout to the ground.
    this.showStream(x, z);
    if ((this.glugT -= dt) <= 0) { this.glugT = rand.range(0.18, 0.3); g.audio.noiseBurst(0.16, rand.range(380, 520), 0.05, 2.5); }
    if ((this.smellT -= dt) <= 0) { this.smellT = 0.8; this.smell(pl); }
  }

  stopPour() {
    this.pouring = false;
    if (this.stream && this.stream.visible) this.stream.visible = false;
  }

  showStream(x, z) {
    const g = this.game, pl = g.player;
    if (!this.stream) {
      this.stream = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.009, 1, 5, 1, true), STREAM_MAT);
      this.stream.frustumCulled = false; this.stream.userData.noBatch = true; this.stream.userData.noChunk = true;
      g.scene.add(this.stream);
    }
    // (the spout: the front top corner of the can in his hand)
    const gun = pl.h.gun;
    gun.updateWorldMatrix(true, false);
    _h.set(0, -0.04, 0.15).applyMatrix4(gun.matrixWorld);
    const top = _h.y, bot = (pl.y || 0) + 0.01;
    const len = Math.max(0.05, top - bot);
    const s = this.stream;
    s.position.set((_h.x + x) * 0.5, (top + bot) * 0.5, (_h.z + z) * 0.5);
    _p.set(x - _h.x, bot - top, z - _h.z).normalize();
    s.quaternion.setFromUnitVectors(_up, _p.negate());
    s.scale.set(1, Math.hypot(x - _h.x, len, z - _h.z), 1);
    s.visible = true;
  }

  // Passers-by within 7 m smell the petrol; a cop who sees him at it
  // wants to know why.
  smell(pl) {
    const g = this.game;
    for (const q of g.peds.list) {
      if (q.dead || q.inVehicle || q.removed || q.rag || q.fly || q.smelt) continue;
      const d = Math.abs(q.x - pl.x) + Math.abs(q.z - pl.z);
      if (d > 9) continue;
      q.smelt = true;
      if (q.cop) { if (g.grid.lineOfSight(q.x, q.z, pl.x, pl.z)) g.police.crime(2, pl.x, pl.z, 'arson'); continue; }
      if (q.persistent || q.brain || q.managed) continue;
      if (g.speech) g.speech.say(q, 'jerrySmell', { cd: 4 });
      if (rand() < 0.5) { q.releaseActivity(); q.state = 'flee'; q.threat = { x: pl.x, z: pl.z }; q.timer = rand.range(4, 7); }
      return;
    }
  }

  // A lit match tossed underarm ahead of him: wherever it lands on petrol,
  // the petrol goes up.
  toss() {
    const g = this.game, pl = g.player;
    this.matchCd = 0.9;
    const fx = Math.sin(pl.heading), fz = Math.cos(pl.heading);
    this.matches.push({ x: pl.x + fx * 0.4, y: (pl.y || 0) + 1.2, z: pl.z + fz * 0.4, vx: fx * 5.2, vy: 2.8, vz: fz * 5.2, t: 0 });
    pl.gest = 'boule'; pl.gestT = 0.5;
    g.audio.noiseBurst(0.12, 2400, 0.08, 1.5, 'highpass');
    if (g.hud && !this.matchTold) { this.matchTold = true; g.hud.toast('Une allumette : l’essence au sol s’enflamme (reculez d’abord)'); }
  }

  tickMatches(dt) {
    const g = this.game;
    for (let i = this.matches.length - 1; i >= 0; i--) {
      const m = this.matches[i];
      m.t += dt; m.vy -= 9.8 * dt;
      m.x += m.vx * dt; m.y += m.vy * dt; m.z += m.vz * dt;
      if ((m.fx = (m.fx || 0) - dt) <= 0) { m.fx = 0.05; g.effects.sparks(_p.set(m.x, m.y, m.z), 0xffb040, 1); }
      if (m.y > 0.02 && m.t < 3) continue;
      this.matches.splice(i, 1);
      if (!this.igniteAt(m.x, m.z, 0.45, 'player')) g.effects.sparks(_p.set(m.x, 0.05, m.z), 0xffa030, 3);
    }
  }

  init() {
    const geo = new THREE.CircleGeometry(0.5, 14);
    const m = new THREE.InstancedMesh(geo, FUEL_MAT, CAP);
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
    if (this.matches.length) this.tickMatches(dt);
    if (this.pouring && g.time - this.pourAt > 0.12) this.stopPour();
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
        g.effects.fire(new THREE.Vector3(p.x + rand.range(-p.r, p.r) * 0.6, 0.12 + rand() * 0.25, p.z + rand.range(-p.r, p.r) * 0.6), 1.2);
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
        // (someone soaked in petrol goes up from further off)
        const rq = p.r + (q.soaked > g.time ? 1.1 : 0.3);
        if (q.dead || q.inVehicle || q.removed || near(q.x - p.x) > rq || near(q.z - p.z) > rq) continue;
        if (!q.burnT) q.burnFrom = p.from;
        q.burnT = Math.max(q.burnT || 0, 3);
      }
      if (!pl.vehicle && near(pl.x - p.x) < p.r + 0.25 && near(pl.z - p.z) < p.r + 0.25 && dist(pl.x, pl.z, p.x, p.z) < p.r + 0.25) pl.burnT = Math.max(pl.burnT || 0, 1.2);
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
    this.matches = []; this.pourLast = null; this.stopPour();
    if (this.mesh) this.mesh.count = 0;
  }
}
