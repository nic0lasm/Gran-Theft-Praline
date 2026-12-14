// Dogs on a lead: now and then someone strolling near the player walks a
// dog (small, medium or large, in a few coats). The dog trots at the
// owner's side, stops to sniff (the owner waits), wags, barks at a gun or
// a fight, and runs off when its owner is hurt or taken away. The lead is a
// line that sags when slack.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, dist, rand, dampAngle, wrapAngle } from '../util.js';
import { CALM } from './peds.js';

const COATS = [
  { body: 0x8a5a2b, belly: 0xd9bc8c, ear: 0x6a4220 }, // fawn
  { body: 0x1d1b1a, belly: 0x3b3430, ear: 0x161414 }, // black
  { body: 0xe6e0d3, belly: 0xf3f0e8, ear: 0x7a5434 }, // white, brown ears
  { body: 0xc89c5f, belly: 0xe8d2a6, ear: 0xb0844c }, // golden
  { body: 0x55585e, belly: 0x9a9da2, ear: 0x3d4045 }, // grey
  { body: 0x4a2f1c, belly: 0x8a6a4a, ear: 0x3a2414 }, // chocolate
  { body: 0x9c6a34, belly: 0xc4955a, ear: 0x1d1712, collar: 0x1b2a4a }, // police Malinois
];
const K9 = 6;
const SIZES = [0.55, 0.75, 0.95, 1.08];

const MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
export const LEAD = new THREE.LineBasicMaterial({ color: 0x1a1a1a });

const sph = new THREE.SphereGeometry(1, 12, 9);
function part(geo, hex, x, y, z, sx, sy, sz, rx = 0) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), new THREE.Vector3(sx, sy, sz)));
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const cyl = new THREE.CylinderGeometry(1, 1, 1, 8);

// Geometries per coat (shared by every dog of that coat). Dog space: z
// forwards, y up, shoulder height about 0.55 m at size 1.
const GEOS = new Map();
function geos(ci) {
  if (GEOS.has(ci)) return GEOS.get(ci);
  const C = COATS[ci];
  const body = mergeGeometries([
    part(sph, C.body, 0, 0.5, -0.02, 0.15, 0.15, 0.31),
    part(sph, C.body, 0, 0.51, 0.19, 0.145, 0.165, 0.15),
    part(sph, C.belly, 0, 0.43, 0.06, 0.11, 0.08, 0.24),
    part(sph, C.body, 0, 0.6, 0.29, 0.085, 0.13, 0.09, -0.6),
    part(sph, C.body, 0, 0.49, -0.27, 0.12, 0.12, 0.1),
  ]);
  const head = mergeGeometries([
    part(sph, C.body, 0, 0.03, 0.04, 0.085, 0.085, 0.1),
    part(sph, C.belly, 0, -0.01, 0.15, 0.048, 0.048, 0.085),
    part(sph, 0x101010, 0, 0.005, 0.228, 0.02, 0.017, 0.015),
    part(sph, 0x0b0b0b, 0.042, 0.05, 0.11, 0.012, 0.012, 0.008),
    part(sph, 0x0b0b0b, -0.042, 0.05, 0.11, 0.012, 0.012, 0.008),
    part(sph, C.ear, 0.075, 0.03, 0.01, 0.02, 0.075, 0.045, 0.1),
    part(sph, C.ear, -0.075, 0.03, 0.01, 0.02, 0.075, 0.045, 0.1),
    // collar
    part(new THREE.TorusGeometry(1, 0.18, 6, 14), C.collar ?? 0xb3261e, 0, -0.06, -0.06, 0.075, 0.075, 0.075, Math.PI / 2 + 0.5),
  ]);
  const upper = mergeGeometries([part(cyl, C.body, 0, -0.11, 0, 0.045, 0.22, 0.05), part(sph, C.body, 0, 0, 0, 0.055, 0.06, 0.06)]);
  const lower = mergeGeometries([part(cyl, C.body, 0, -0.12, 0, 0.028, 0.24, 0.03), part(sph, C.belly, 0, -0.235, 0.02, 0.035, 0.022, 0.05)]);
  const tail = mergeGeometries([part(new THREE.CylinderGeometry(0.4, 1, 1, 6), C.body, 0, 0.13, 0, 0.025, 0.26, 0.025)]);
  const out = { body, head, upper, lower, tail };
  for (const g of Object.values(out)) g.userData.shared = true;
  GEOS.set(ci, out);
  return out;
}

function buildDog(ci, size) {
  const G = geos(ci);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  root.scale.setScalar(size);
  const mesh = (g, parent) => { const m = new THREE.Mesh(g, MAT); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  mesh(G.body, body);
  const head = new THREE.Group();
  head.position.set(0, 0.7, 0.35);
  mesh(G.head, head);
  body.add(head);
  const tail = new THREE.Group();
  tail.position.set(0, 0.55, -0.34);
  tail.rotation.x = -0.6;
  mesh(G.tail, tail);
  body.add(tail);
  const legs = [];
  for (const [x, z, front] of [[0.08, 0.2, 1], [-0.08, 0.2, 1], [0.08, -0.24, 0], [-0.08, -0.24, 0]]) {
    const hip = new THREE.Group();
    hip.position.set(x, 0.48, z);
    mesh(G.upper, hip);
    const knee = new THREE.Group();
    knee.position.y = -0.22;
    mesh(G.lower, knee);
    hip.add(knee);
    body.add(hip);
    legs.push({ hip, knee, front });
  }
  return { root, body, head, tail, legs };
}

export class DogSystem {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.spawnT = 2;
  }

  // A stroller near the player who could have a dog.
  pickOwner() {
    const g = this.game, pl = g.player;
    const max = g.gfx && g.gfx.quality === 'basse' ? 3 : 6;
    if (g.interior) return null;
    const c = [];
    let pets = 0;
    for (const d of this.list) if (!d.k9) pets++;
    if (pets >= max) return null;
    for (const p of g.peds.list) {
      if (p.dog || p.cop || p.jogger || p.persistent || p.brain || p.inVehicle || p.dead || p.rag || p.state !== 'wander') continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d > 30 && d < 75) c.push(p);
    }
    return c.length ? rand.pick(c) : null;
  }

  add(owner) {
    const g = this.game;
    const m = buildDog(rand.int(0, K9 - 1), rand.pick(SIZES));
    const side = rand() < 0.5 ? 1 : -1;
    const dog = {
      ...m, owner, side, x: owner.x - Math.sin(owner.heading) * 0.8, z: owner.z - Math.cos(owner.heading) * 0.8, heading: owner.heading, speed: 0, phase: 0,
      sniffT: rand.range(6, 14), sniff: 0, barkT: 0, barkCd: 0, loose: false, fleeT: 0, wag: rand(), lookT: 0, size: m.root.scale.x,
    };
    owner.dog = dog;
    owner.walkSpeed = rand.range(0.95, 1.2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    dog.lead = new THREE.Line(geo, LEAD);
    dog.lead.frustumCulled = false;
    g.scene.add(m.root, dog.lead);
    this.list.push(dog);
    return dog;
  }

  // A police dog with a cop off the van, from two stars: off the lead,
  // it runs the player down by scent (no sight needed under 35 m), bites
  // and drags him to the ground, then holds him barking until the cops
  // arrive. A car outruns it; a punch in the face sends it back a moment.
  addK9(cop) {
    const g = this.game;
    if (this.list.filter((d) => d.k9).length >= 2) return null;
    const m = buildDog(K9, 1.08);
    const dog = {
      ...m, owner: cop, k9: true, side: 1, x: cop.x, z: cop.z, heading: cop.heading, speed: 0, phase: 0,
      sniffT: 1e9, sniff: 0, barkT: 0, barkCd: 0, loose: false, fleeT: 0, wag: 0, lookT: 0, size: 1.08, biteCd: 0, holdT: 0, backT: 0,
    };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12 * 3), 3));
    dog.lead = new THREE.Line(geo, LEAD); dog.lead.visible = false;
    cop.dog = dog;
    g.scene.add(m.root, dog.lead);
    this.list.push(dog);
    this.bark(dog, 3);
    return dog;
  }

  // Hit by a bullet: a yelp, and it bolts, limping, out of the fight.
  shot(dog, from) {
    const g = this.game;
    if (dog.loose) return;
    dog.loose = true; dog.fleeT = 12; dog.holdT = 0; dog.limp = true;
    g.audio.tone(1500, 0.45, 0.12, 'sine', 0, 600);
    g.effects.blood(new THREE.Vector3(dog.x, 0.5, dog.z));
    if (from === 'player') g.police.crime(2, dog.x, dog.z, 'cop');
  }

  k9(dog, dt) {
    const g = this.game, pl = g.player, pol = g.police, o = dog.owner;
    const handler = o && !o.dead && !o.removed && !o.inVehicle ? o : null;
    const hunt = pol.wanted > 0 && !pl.dead && !g.interior && !pl.hidden;
    const dp = dist(dog.x, dog.z, pl.x, pl.z);
    dog.biteCd -= dt; dog.backT -= dt;
    let tx, tz, want = 0;
    if (dog.loose) {
      dog.fleeT -= dt;
      const a = Math.atan2(dog.x - pl.x, dog.z - pl.z);
      tx = dog.x + Math.sin(a) * 5; tz = dog.z + Math.cos(a) * 5; want = dog.limp ? 3.2 : 5;
    } else if (handler === null && o && o.inVehicle && dist(dog.x, dog.z, o.inVehicle.x, o.inVehicle.z) < 4) {
      // Back in the van.
      this.remove(dog);
      return;
    } else if (!hunt || (!handler && dp > 40)) {
      // Back to the handler (or away, with no one to go back to).
      const van = o && !o.dead && o.inVehicle;
      if (van) { tx = van.x; tz = van.z; want = 5; }
      else if (handler) { tx = handler.x; tz = handler.z; const e = dist(dog.x, dog.z, tx, tz); want = e > 1.5 ? clamp(e * 1.5, 1.5, 5) : 0; }
      else { const a = Math.atan2(dog.x - pl.x, dog.z - pl.z); tx = dog.x + Math.sin(a) * 5; tz = dog.z + Math.cos(a) * 5; want = 3; dog.loose = true; dog.fleeT = 1; }
    } else if (dog.holdT > 0) {
      // On him: worrying at the arm, pinning him down.
      dog.holdT -= dt;
      // (at his arm, wherever the fall left him)
      // (beside his chest, on its side of him, gripping the arm)
      const T = _a, Pv = _b;
      let px = 0, pz = 1;
      if (pl.rag && pl.rag.axis) { pl.rag.axis(Pv, T); const l = Math.hypot(T.x - Pv.x, T.z - Pv.z); if (l > 0.05) { px = -(T.z - Pv.z) / l; pz = (T.x - Pv.x) / l; } }
      else T.set(pl.x, 0, pl.z);
      if ((dog.x - T.x) * px + (dog.z - T.z) * pz < 0) { px = -px; pz = -pz; }
      tx = T.x; tz = T.z; want = 0;
      const gx = T.x + px * 0.6, gz = T.z + pz * 0.6;
      dog.x += (gx - dog.x) * Math.min(1, dt * 5);
      dog.z += (gz - dog.z) * Math.min(1, dt * 5);
      dog.heading = dampAngle(dog.heading, Math.atan2(T.x - dog.x, T.z - dog.z), 6, dt);
      if (rand() < dt * 4) this.bark(dog, 1);
      if (pl.rag && pl.rag.alive && rand() < dt * 0.8) pl.hurt(2);
    } else {
      // The punch that lands on its nose.
      if (pl.punchT > 0 && dp < 1.7 && !pl.vehicle && Math.abs(wrapAngle(Math.atan2(dog.x - pl.x, dog.z - pl.z) - pl.heading)) < 0.9 && dog.backT <= 0) {
        dog.backT = 2.5; dog.biteCd = 3.5;
        g.audio.tone(1300, 0.3, 0.1, 'sine', 0, 650);
      }
      const near = dp < 35 || pol.seen;
      const goal = pl.vehicle ? pl.vehicle : near ? pl : pol.lastSeen || pl;
      tx = goal.x; tz = goal.z;
      const e = dist(dog.x, dog.z, tx, tz);
      if (dog.backT > 0) { const a = Math.atan2(dog.x - pl.x, dog.z - pl.z); tx = dog.x + Math.sin(a) * 4; tz = dog.z + Math.cos(a) * 4; want = 3.5; }
      else if (dog.biteCd > 0 || pl.vehicle || pl.rag || pl.getup || pl.cuffed || pl.surrender) {
        // Circling just out of reach, barking.
        want = e > 2.4 ? clamp(e * 1.4, 2, 8) : 0;
        if (e < 6 && rand() < dt * 2) this.bark(dog, rand.int(1, 3));
      } else {
        want = e > 1.1 ? 8.4 : 0;
        if (rand() < dt * 0.6) this.bark(dog, 2);
        if (dp < 1.05 && !pl.swim && !pl.climb && !pl.sky) {
          // The bite.
          const hx = Math.sin(dog.heading), hz = Math.cos(dog.heading);
          pl.hurt(9);
          g.audio.tone(240, 0.25, 0.14, 'sawtooth', 0, -90);
          if (g.cam) g.cam.shake = Math.max(g.cam.shake || 0, 0.25);
          if (pl.knockDown({ x: hx * 2.4, y: 0.6, z: hz * 2.4 }, 0.6)) dog.holdT = rand.range(2.2, 3.2);
          dog.biteCd = rand.range(4, 6);
          g.events.emit('k9Bite', dog);
        }
      }
    }
    // Run there, round walls and parked cars.
    const tgt = Math.atan2(tx - dog.x, tz - dog.z);
    if (want > 0.05) dog.heading = dampAngle(dog.heading, tgt, want > 4 ? 9 : 5, dt);
    dog.speed += (want - dog.speed) * Math.min(1, dt * (want > dog.speed ? 3 : 7));
    const step = dog.speed * dt;
    if (step > 0) {
      let moved = false;
      for (const off of [0, 0.6, -0.6, 1.2, -1.2]) {
        const hh = dog.heading + off, nx = dog.x + Math.sin(hh) * step, nz = dog.z + Math.cos(hh) * step;
        if (!g.grid.blocked(nx, nz)) { dog.x = nx; dog.z = nz; if (off) dog.heading = dampAngle(dog.heading, hh, 6, dt); moved = true; break; }
      }
      if (!moved) dog.speed *= 0.5;
    }
    dog.barkCd -= dt; dog.barkT = Math.max(0, dog.barkT - dt);
    this.pose(dog, dt, tgt);
    if (dog.holdT > 0) dog.head.rotation.x = 0.35 + Math.sin(g.time * 22) * 0.12;
  }

  remove(dog) {
    dog.root.removeFromParent();
    dog.lead.removeFromParent();
    dog.lead.geometry.dispose();
    const o = dog.owner;
    if (o && o.dog === dog) o.dog = null;
    if (o && o.dogWait) { o.dogWait = false; if (o.state === 'idle') o.state = 'wander'; }
    this.list.splice(this.list.indexOf(dog), 1);
  }

  bark(dog, n = 2) {
    const g = this.game, d = dist(dog.x, dog.z, g.player.x, g.player.z);
    if (d > 45 || dog.barkCd > 0) return;
    dog.barkCd = 0.9 + n * 0.25; dog.barkT = 0.25 * n;
    const v = 0.11 * clamp(1 - d / 45, 0.1, 1), f = 620 / dog.size;
    for (let i = 0; i < n; i++) {
      g.audio.tone(f, 0.12, v, 'sawtooth', i * 0.24, -f * 0.45);
      g.audio.tone(f * 0.5, 0.1, v * 0.7, 'square', i * 0.24, -f * 0.2);
    }
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if ((this.spawnT -= dt) <= 0) {
      this.spawnT = rand.range(3, 7);
      const o = this.pickOwner();
      if (o) this.add(o);
    }
    // Something alarming nearby: a gun out, shots, a fight, a fast car.
    const w = g.weapons, gun = !pl.vehicle && pl.weapon !== 'fists' && g.input && g.input.aiming && g.input.aiming();
    for (let i = this.list.length - 1; i >= 0; i--) {
      const dog = this.list[i], o = dog.owner;
      const dp = dist(dog.x, dog.z, pl.x, pl.z);
      if (dp > 120 || (dog.loose && dog.fleeT <= 0 && dp > 45)) { this.remove(dog); continue; }
      if (dog.k9) { dog.root.visible = !g.interior; this.k9(dog, dt); continue; }
      dog.root.visible = dog.lead.visible = !g.interior;
      dog.barkCd -= dt; dog.barkT = Math.max(0, dog.barkT - dt);
      // Off the lead: the owner is gone, down, in a car, or panicking far off.
      if (!dog.loose && (!o || o.removed || o.dead || o.rag || o.inVehicle || dist(o.x, o.z, dog.x, dog.z) > 4)) {
        dog.loose = true; dog.fleeT = rand.range(6, 10); dog.lead.visible = false;
        if (o && o.dog === dog) o.dog = null;
        this.bark(dog, 3);
      }
      if (dp < 16 && (gun || (w && w.lastShotT !== undefined && g.time - w.lastShotT < 0.3) || (pl.punchT > 0 && dp < 8))) {
        if (rand() < dt * 3) this.bark(dog, rand.int(2, 3));
      }
      let tx, tz, want;
      if (dog.loose) {
        dog.fleeT -= dt;
        // Away from the player.
        const a = Math.atan2(dog.x - pl.x, dog.z - pl.z);
        tx = dog.x + Math.sin(a) * 5; tz = dog.z + Math.cos(a) * 5;
        want = dog.fleeT > 0 ? 5.5 : 2;
      } else {
        const oh = o.vh ?? o.heading, fx = Math.sin(oh), fz = Math.cos(oh), rx = Math.cos(oh), rz = -Math.sin(oh);
        const os = o.vs ?? o.speed ?? 0;
        // Sniffing: the dog stops, the owner waits for it.
        if (CALM.has(o.state) && os > 0.3) dog.sniffT -= dt;
        if (dog.sniffT <= 0 && dog.sniff <= 0 && o.state === 'wander') {
          dog.sniff = rand.range(2, 4.5); dog.sniffT = rand.range(9, 20);
          o.state = 'idle'; o.dogWait = true;
        }
        if (dog.sniff > 0) {
          dog.sniff -= dt;
          if (dog.sniff <= 0 && o.dogWait && o.state === 'idle') { o.state = 'wander'; o.dogWait = false; }
          tx = dog.x; tz = dog.z; want = 0;
        } else {
          // A little ahead of the owner, to one side.
          tx = o.x + fx * 0.7 + rx * dog.side * 0.55; tz = o.z + fz * 0.7 + rz * dog.side * 0.55;
          if (g.grid.blocked(tx, tz)) { tx = o.x - fx * 0.6; tz = o.z - fz * 0.6; }
          const e = dist(dog.x, dog.z, tx, tz);
          want = clamp(os + e * 1.6, 0, 4.5);
          if (e < 0.15) want = 0;
        }
        if (!CALM.has(o.state) && o.state !== 'idle') { want = Math.max(want, os); dog.sniff = 0; o.dogWait = false; }
      }
      const tgt = Math.atan2(tx - dog.x, tz - dog.z);
      if (want > 0.05) dog.heading = dampAngle(dog.heading, tgt, want > 2 ? 7 : 4, dt);
      else if (!dog.loose && o) dog.heading = dampAngle(dog.heading, o.vh ?? o.heading, 1.5, dt);
      dog.speed += (want - dog.speed) * Math.min(1, dt * 5);
      const nx = dog.x + Math.sin(dog.heading) * dog.speed * dt, nz = dog.z + Math.cos(dog.heading) * dog.speed * dt;
      if (!g.grid.blocked(nx, nz)) { dog.x = nx; dog.z = nz; } else dog.heading += dt * 3;
      // The lead holds it: never more than 1.9 m from the hand.
      if (!dog.loose) {
        const d = dist(dog.x, dog.z, o.x, o.z);
        if (d > 1.9) { dog.x = o.x + (dog.x - o.x) * 1.9 / d; dog.z = o.z + (dog.z - o.z) * 1.9 / d; }
      }
      // Out of the way of the player and of fast cars.
      const pd = dist(dog.x, dog.z, pl.x, pl.z);
      if (pd < 0.55 && !pl.vehicle) { dog.x = pl.x + (dog.x - pl.x) * 0.55 / (pd || 1); dog.z = pl.z + (dog.z - pl.z) * 0.55 / (pd || 1); }
      for (const v of g.peds.fast || []) {
        if (Math.abs(v.x - dog.x) > 4 || Math.abs(v.z - dog.z) > 4 || !v.contains(dog.x, dog.z, 0.3)) continue;
        // Brushed by a car: a yelp and a leap aside, then away.
        const side = (dog.x - v.x) * Math.cos(v.heading) - (dog.z - v.z) * Math.sin(v.heading) >= 0 ? 1 : -1;
        dog.x += Math.cos(v.heading) * side * 1.2; dog.z -= Math.sin(v.heading) * side * 1.2;
        g.audio.tone(1400 / dog.size, 0.25, 0.08, 'sine', 0, 700);
        dog.loose = true; dog.fleeT = 8; dog.lead.visible = false;
        if (o && o.dog === dog) o.dog = null;
      }
      this.pose(dog, dt, tgt);
    }
  }

  pose(dog, dt, tgt) {
    const sp = dog.speed, s = dog.size;
    dog.phase += dt * (sp > 2.2 ? 9 : 6.5) * Math.min(1.5, sp / (s * 1.1)) + (sp < 0.05 ? 0 : 0);
    const A = clamp(sp * 0.3, 0, 0.62), ph = dog.phase;
    for (let k = 0; k < 4; k++) {
      const L = dog.legs[k];
      // Trot: diagonal pairs together.
      const off = k === 0 || k === 3 ? 0 : Math.PI;
      const sw = Math.sin(ph + off) * A, lift = Math.max(0, Math.cos(ph + off)) * A;
      if (L.front) { L.hip.rotation.x = -sw * 0.9 - 0.05; L.knee.rotation.x = lift * 1.1; }
      else { L.hip.rotation.x = -sw + 0.25; L.knee.rotation.x = -0.3 - lift * 0.9; }
    }
    dog.body.position.y = Math.abs(Math.sin(ph)) * A * 0.03;
    // Head: down to the ground when sniffing, up when barking, looking about.
    dog.lookT -= dt;
    if (dog.lookT <= 0) { dog.lookT = rand.range(1, 3); dog.look = rand.range(-0.5, 0.5); }
    const hx = dog.sniff > 0 ? 0.85 + Math.sin(performance.now() * 0.02) * 0.05 : dog.barkT > 0 ? -0.35 : 0.05;
    dog.head.rotation.x += (hx - dog.head.rotation.x) * Math.min(1, dt * 6);
    const hy = sp < 0.3 && dog.sniff <= 0 ? dog.look : 0;
    dog.head.rotation.y += (hy - dog.head.rotation.y) * Math.min(1, dt * 3);
    // Tail: wagging, low and still when running away.
    dog.wag += dt * (dog.loose ? 3 : 11);
    dog.tail.rotation.y = Math.sin(dog.wag) * (dog.loose ? 0.1 : 0.55);
    dog.tail.rotation.x = dog.loose ? 0.4 : -0.7;
    dog.root.position.set(dog.x, 0, dog.z);
    dog.root.rotation.set(0, dog.heading, 0);
    if (dog.lead.visible) this.leash(dog);
  }

  // The lead from the owner's right hand to the collar, sagging when slack.
  leash(dog) {
    const o = dog.owner, h = o.h;
    const a = _a, b = _b;
    if (h && h.elbowR) { h.elbowR.updateWorldMatrix(true, false); a.set(0, -0.27, 0.02).applyMatrix4(h.elbowR.matrixWorld); }
    else a.set(o.x, 0.85, o.z);
    dog.head.updateWorldMatrix(true, false);
    b.set(0, -0.06, -0.06).applyMatrix4(dog.head.matrixWorld);
    const len = 2.1, d = a.distanceTo(b), sag = Math.sqrt(Math.max(0, len * len - d * d)) * 0.45;
    const pos = dog.lead.geometry.attributes.position;
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      pos.setXYZ(i, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t - sag * 4 * t * (1 - t), a.z + (b.z - a.z) * t);
    }
    pos.needsUpdate = true;
  }
}
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
