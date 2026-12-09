// Dustcarts: in the morning (and late in the evening) a benne à ordures
// does its round near the player under its amber beacons, two binmen
// riding the steps at the back. It stops by the bins put out on the
// pavement, they jump down, wheel each bin to the lifter, which raises
// and tips it into the hopper with a whine and a clatter, wheel it back,
// hop on, bang the side and off it goes. Traffic queues or goes round.
// Shots scatter the crew; the player can steal the truck.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Ped } from './peds.js';
import { T } from '../world/grid.js';
import { dist, rand, clamp, dampAngle } from '../util.js';

const CREW = [
  { skin: 0xe0ac87, hair: 0x2b1d14, top: 0x3a4048, jacket: 0xc8e000, bottom: 0x2f3338, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hairStyle: 'buzz' },
  { skin: 0x8d5a3b, hair: 0x111111, top: 0x3a4048, jacket: 0xc8e000, bottom: 0x2f3338, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hairStyle: 'buzz', beard: true },
  { skin: 0xc98e6a, hair: 0x4a3426, top: 0x3a4048, jacket: 0xc8e000, bottom: 0x2f3338, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hat: 0x1d2630 },
  { skin: 0x5c3a28, hair: 0x0e0e0e, top: 0x3a4048, jacket: 0xc8e000, bottom: 0x2f3338, shoes: 0x111111, role: 'worker', sleeves: 'long', legs: 'pants', hairStyle: 'buzz' },
];

// A 240 l wheelie bin (one geometry per lid colour, vertex colours, one
// material warmed at the title screen). Its origin is the wheel axle at
// the bottom of its back; z forwards (the lid's lip), y up.
const BD = 0.72, BW = 0.58, BH = 1.0;
export const BIN_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
function tinted(geo, hex, m) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone()).applyMatrix4(m);
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function at(x, y, z, sx, sy, sz, rx = 0, rz = 0) {
  return _m.compose(_p.set(x, y, z), _q.setFromEuler(new THREE.Euler(rx, 0, rz)), _s.set(sx, sy, sz)).clone();
}
const BIN_GEO = new Map();
export function binGeo(lid) {
  if (BIN_GEO.has(lid)) return BIN_GEO.get(lid);
  const body = new THREE.CylinderGeometry(Math.SQRT1_2, 0.62, 1, 4, 1); // (a tapered square tub)
  body.rotateY(Math.PI / 4);
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 12);
  const BODY = 0x4b5056;
  const g = mergeGeometries([
    tinted(body, BODY, at(0, 0.06 + (BH - 0.1) / 2, BD / 2 + 0.02, BW, BH - 0.1, BD)),
    tinted(box, lid, at(0, BH - 0.02, BD / 2 + 0.03, BW + 0.05, 0.05, BD + 0.06)),
    tinted(box, lid, at(0, BH - 0.06, BD + 0.05, BW + 0.04, 0.06, 0.025)),
    tinted(box, 0x2c3035, at(0, BH - 0.06, -0.03, BW - 0.02, 0.035, 0.05)), // (the handle)
    tinted(box, 0x2c3035, at(0, 0.32, 0.02, BW - 0.04, 0.06, 0.08)),
    tinted(cyl, 0x161616, at(BW / 2 - 0.02, 0.1, 0.02, 0.1, 0.05, 0.1, 0, Math.PI / 2)),
    tinted(cyl, 0x161616, at(-BW / 2 + 0.02, 0.1, 0.02, 0.1, 0.05, 0.1, 0, Math.PI / 2)),
    tinted(cyl, 0x8a8f96, at(0, 0.1, 0.02, 0.025, BW + 0.04, 0.025, 0, Math.PI / 2)),
  ]);
  BIN_GEO.set(lid, g);
  return g;
}
const LIDS = [0x4b5056, 0x4b5056, 0x4b5056, 0xe0b400]; // (household waste, and a recycling bin now and then)

// Car-local to world: +x left, +z forwards.
function local(v, lx, lz, out) {
  const s = Math.sin(v.heading), c = Math.cos(v.heading);
  out.x = v.x + c * lx + s * lz; out.z = v.z - s * lx + c * lz;
  return out;
}
const _a = { x: 0, z: 0 }, _b = { x: 0, z: 0 };

function walkTo(p, x, z, dt, near, speed = 1.7) {
  const d = dist(p.x, p.z, x, z);
  if (d < near) { p.speed = 0; return true; }
  p.speed = Math.min(speed, 0.6 + d * 1.5);
  p.heading = dampAngle(p.heading, d < 2.5 ? Math.atan2(x - p.x, z - p.z) : p.steerFree(Math.atan2(x - p.x, z - p.z), true, 1.2), 9, dt);
  if (!p.move(dt, true) && d >= 2.5) p.heading = p.steerFree(p.heading + 1, true);
  return false;
}

// Places a bin: its axle at (x, z), facing h, tipped by a (about the axle).
function placeBin(b, x, y, z, h, a) {
  b.m.position.set(x, y, z);
  b.m.rotation.set(a, h, 0, 'YXZ');
}

// A binman on foot (riding the step is placed by Garbage.carry).
function binmanBrain(p, dt) {
  const g = p.game, R = g.garbage.r, W = p.gw;
  if (!R || !W || R.crew.indexOf(p) < 0) { p.brain = null; p.liftY = 0; return; }
  const v = R.v, side = W.side;
  W.T += dt;
  const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
  if (W.phase === 'ride') { p.speed = 0; p.anim = 'hail'; return; }
  if (W.phase === 'down') {
    p.liftY = Math.max(0, (p.liftY || 0) - dt * 2.2);
    p.speed = 0; p.anim = 'idle';
    if (p.liftY <= 0) { W.phase = 'pick'; W.T = 0; }
    return;
  }
  if (W.phase === 'pick') {
    // (the nearest bin still to empty)
    let best = null, bd = 1e9;
    for (const b of R.bins) if (!b.taken && !b.done) { const d = dist(b.x, b.z, p.x, p.z); if (d < bd) { bd = d; best = b; } }
    if (best) { best.taken = p; W.bin = best; W.phase = 'toBin'; W.T = 0; }
    else { W.phase = 'back'; W.T = 0; }
    return;
  }
  const b = W.bin;
  if (W.phase === 'toBin') {
    // Behind it, at the handle.
    const tx = b.x - Math.sin(b.h) * 0.62, tz = b.z - Math.cos(b.h) * 0.62;
    p.anim = 'walk';
    if (walkTo(p, tx, tz, dt, 0.25) || W.T > 20) {
      // Turned round to face the truck, the bin tipped back on its wheels.
      W.phase = 'pull'; W.T = 0;
    }
    if (p.speed === 0) p.anim = 'idle';
    return;
  }
  if (W.phase === 'pull' || W.phase === 'return') {
    // Wheeling it, tipped back, the axle 0.55 m in front of him.
    let tx, tz;
    if (W.phase === 'pull') { local(v, side * 0.45, -v.halfL - 0.88 - 0.55, _a); tx = _a.x; tz = _a.z; }
    else { tx = b.x0 - Math.sin(b.h0) * 0.55; tz = b.z0 - Math.cos(b.h0) * 0.55; }
    const done = walkTo(p, tx, tz, dt, 0.18, 1.3) || W.T > 20;
    p.anim = 'carry';
    placeBin(b, p.x + Math.sin(p.heading) * 0.55, 0, p.z + Math.cos(p.heading) * 0.55, p.heading, -0.42);
    if (done) {
      if (W.phase === 'pull') {
        W.phase = 'lift'; W.T = 0; b.liftT = 0;
        p.heading = v.heading;
      } else {
        placeBin(b, b.x0, 0, b.z0, b.h0, 0);
        b.x = b.x0; b.z = b.z0; b.h = b.h0;
        b.done = true; b.taken = null; W.bin = null;
        W.phase = 'pick'; W.T = 0;
      }
    }
    return;
  }
  if (W.phase === 'lift') {
    // At the controls beside it: the comb takes it up, tips it over the
    // hopper, shakes it, brings it down.
    p.speed = 0; p.anim = 'atm';
    p.heading = dampAngle(p.heading, v.heading, 6, dt);
    const t = W.T;
    let k, shake = 0;
    if (t < 1.2) k = t / 1.2;
    else if (t < 2.0) { k = 1; shake = Math.sin(t * 40) * 0.05; }
    else k = Math.max(0, 1 - (t - 2.0) / 1.1);
    const e = k * k * (3 - 2 * k), a = 2.35 * e + shake;
    // (turning about its front lip, which rises to the hopper's edge)
    local(v, side * 0.45, -v.halfL - 0.88 + 0.5 * e, _a);
    const ly = BH, lz = BD, ca = Math.cos(a), sa = Math.sin(a);
    // axle = lip + R(a)·(axle − lip), in the bin frame (y, z): (−ly, −lz)
    const oy = ly + (-ly * ca + lz * sa), oz = lz + (-ly * sa - lz * ca);
    const ox = _a.x + fx * oz, oz2 = _a.z + fz * oz;
    placeBin(b, ox, 0.95 * e + oy, oz2, v.heading, a);
    if (t > 0.05 && !b.whine) { b.whine = true; g.garbage.sound('lift', v); }
    if (t > 1.2 && !b.dumped) { b.dumped = true; g.garbage.sound('dump', v); }
    if (t > 3.1) {
      b.whine = b.dumped = false;
      placeBin(b, _a.x - fx * 0.88, 0, _a.z - fz * 0.88, v.heading, 0);
      W.phase = 'return'; W.T = 0;
      // (turned round toward the pavement)
      p.heading = Math.atan2(b.x0 - p.x, b.z0 - p.z);
    }
    return;
  }
  if (W.phase === 'back') {
    local(v, side * 0.95, -v.halfL - 0.5, _a);
    p.anim = 'walk';
    if (walkTo(p, _a.x, _a.z, dt, 0.3) || W.T > 20) {
      W.phase = 'up'; W.T = 0; p.speed = 0;
    }
    if (p.speed === 0) p.anim = 'idle';
    return;
  }
  if (W.phase === 'up') {
    p.speed = 0; p.anim = 'hail';
    p.liftY = Math.min(0.45, (p.liftY || 0) + dt * 2.2);
    if (p.liftY >= 0.45) { W.phase = 'ride'; W.T = 0; }
  }
}

export class Garbage {
  constructor(game) {
    this.game = game;
    this.r = null;
    this.bins = []; // every bin out on a pavement
    this.cd = rand.range(40, 90);
  }

  reset() {
    if (this.r) this.end(this.r, true);
    for (const b of this.bins) b.m.removeFromParent();
    this.bins = [];
    this.r = null;
    this.cd = rand.range(40, 90);
  }

  // Rounds in the morning, and late in the evening in the centre.
  hours() {
    const h = this.game.sky.time;
    return h >= 5.5 && h < 12.5 || h >= 19.5 && h < 23;
  }

  update(dt) {
    const g = this.game;
    this.tidy();
    if (this.r) { this.tick(this.r, dt); return; }
    if ((this.cd -= dt) > 0) return;
    this.cd = rand.range(20, 40);
    if (g.interior || g.police.wanted > 0 || !this.hours()) return;
    if (this.start()) this.cd = rand.range(150, 300);
  }

  // A dustcart in the traffic, 70-130 m off, out of sight.
  start() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 20; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(70, 130);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      if (grid.type(x, z) !== T.ROAD || grid.distE(x, z) < 3) continue;
      if (g.traffic.inView({ x, z }, r)) continue;
      const v = g.traffic.spawnTraffic(x, z, 'benne');
      if (!v) continue;
      v.ai.cruise = rand.range(4.2, 5.2);
      v.siren = true; // (the amber beacons)
      v.dustcart = true;
      const crew = [];
      for (const side of [1, -1]) {
        const p = new Ped(g, v.x, v.z, { outfit: { ...rand.pick(CREW) }, persistent: true, name: 'Éboueur' });
        p.gw = { side, phase: 'ride', T: 0, bin: null, hp0: p.health };
        p.brain = binmanBrain; p.liftY = 0.45;
        g.peds.list.push(p);
        crew.push(p);
      }
      this.r = { v, crew, bins: [], hold: false, holdT: 0, planD: 12, last: { x: v.x, z: v.z }, t: 0, nextAt: rand.range(10, 25) };
      this.carry();
      return true;
    }
    return false;
  }

  // The crew on the steps, after the truck has moved this frame.
  carry() {
    const R = this.r;
    if (!R) return;
    const v = R.v;
    for (const p of R.crew) {
      if (p.removed || !p.gw || p.brain !== binmanBrain) continue;
      const ph = p.gw.phase;
      if (ph !== 'ride' && ph !== 'up' && ph !== 'down') continue;
      local(v, p.gw.side * 0.95, -v.halfL - (ph === 'ride' ? 0.2 : 0.3 + 0.2 * (1 - (p.liftY || 0) / 0.45)), _b);
      p.x = _b.x; p.z = _b.z;
      p.heading = p.vh = v.heading;
      p.sync();
    }
  }

  tick(R, dt) {
    const g = this.game, pl = g.player, v = R.v;
    R.t += dt;
    // Over: the truck gone, taken, wrecked; past the end of the round.
    if (v.removed || v.dead || !v.driver || v.driver.dead || pl.vehicle === v || (v.ai && v.ai.mode !== 'cruise' && v.ai.mode !== 'stop')) { this.end(R, v.removed); return; }
    if (dist(v.x, v.z, pl.x, pl.z) > 160) { this.end(R, true); return; }
    // Trouble: shots near, a binman hurt or knocked down.
    const shot = g.weapons.lastShotT !== undefined && g.time - g.weapons.lastShotT < 0.5 && dist(v.x, v.z, pl.x, pl.z) < 60;
    let hurt = false;
    for (const p of R.crew) if (p.removed || p.dead || p.rag || p.fly || p.brain !== binmanBrain || p.health < p.gw.hp0) { hurt = true; break; }
    if (shot || hurt || g.police.wanted > 0 && dist(v.x, v.z, pl.x, pl.z) < 40) { this.scatter(R); return; }
    const ai = v.ai;
    if (R.hold) {
      R.holdT += dt;
      ai.garbHold = true;
      let riding = 0;
      for (const p of R.crew) if (p.gw.phase === 'ride') riding++;
      let left = 0;
      for (const b of R.bins) if (!b.done) left++;
      if (left === 0 && riding === R.crew.length || R.holdT > 70) {
        // Two thumps on the side: off.
        R.hold = false; ai.garbHold = false;
        for (const b of R.bins) { b.done = true; b.taken = null; }
        R.bins = [];
        R.planD = rand.range(14, 30);
        R.last.x = v.x; R.last.z = v.z;
        if (dist(v.x, v.z, pl.x, pl.z) < 45) { this.sound('bang', v); if (g.speech && rand() < 0.5) g.speech.say(R.crew[0], 'binmenGo', { cd: 20 }); }
      }
      return;
    }
    ai.garbHold = false;
    // Bins ahead: put out on the pavement on the right, 22-30 m on.
    const moved = dist(v.x, v.z, R.last.x, R.last.z);
    if (!R.bins.length && moved > R.planD) this.plan(R);
    if (R.bins.length) {
      // Pull up with them by the back.
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      let cx = 0, cz = 0;
      for (const b of R.bins) { cx += b.x; cz += b.z; }
      cx /= R.bins.length; cz /= R.bins.length;
      const al = (cx - v.x) * fx + (cz - v.z) * fz, lat = Math.abs((cx - v.x) * fz - (cz - v.z) * fx);
      if (lat > 10 || al < -v.halfL - 6) { R.bins = []; R.last.x = v.x; R.last.z = v.z; R.planD = rand.range(8, 16); return; } // (it turned off)
      ai.garbAhead = al + v.halfL - 1.4;
      if (al < -v.halfL + 1.6 && v.speed < 1.2) {
        R.hold = true; R.holdT = 0; ai.garbAhead = null;
        for (const p of R.crew) if (p.gw.phase === 'ride') { p.gw.phase = 'down'; p.gw.T = 0; }
        if (dist(v.x, v.z, pl.x, pl.z) < 45) this.sound('brake', v);
      }
    } else ai.garbAhead = null;
  }

  // One to three bins on the kerb ahead on the right, set out where
  // nobody is looking.
  plan(R) {
    const g = this.game, grid = g.grid, v = R.v;
    const fx = Math.sin(v.heading), fz = Math.cos(v.heading), rx = -fz, rz = fx;
    const d = rand.range(22, 30);
    const x = v.x + fx * d, z = v.z + fz * d;
    if (grid.type(x, z) !== T.ROAD) { R.planD += 4; return; }
    // (out across the lane to the first cell off the road)
    let k = 1.5;
    while (k < 9 && grid.type(x + rx * k, z + rz * k) === T.ROAD) k += 0.25;
    if (k >= 9) { R.planD += 4; return; }
    const n = rand() < 0.25 ? 1 : rand() < 0.6 ? 2 : 3, out = [];
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * 0.78;
      const bx = x + rx * (k + 0.45) + fx * o, bz = z + rz * (k + 0.45) + fz * o;
      if (grid.blocked(bx, bz) || grid.type(bx, bz) === T.ROAD || grid.type(bx, bz) === T.WATER) { R.planD += 3; return; }
      const dp = dist(bx, bz, g.player.x, g.player.z);
      if (dp < 14 || g.traffic.inView({ x: bx, z: bz }, dp)) { R.planD += 5; return; }
      out.push([bx, bz]);
    }
    // (the handles to the road)
    const h = Math.atan2(rx, rz);
    for (const [bx, bz] of out) {
      const m = new THREE.Mesh(binGeo(rand.pick(LIDS)), BIN_MAT);
      m.castShadow = true;
      g.scene.add(m);
      const b = { m, x: bx, z: bz, h: h + rand.range(-0.15, 0.15), taken: null, done: false };
      b.x0 = b.x; b.z0 = b.z; b.h0 = b.h;
      placeBin(b, b.x, 0, b.z, b.h, 0);
      R.bins.push(b);
      this.bins.push(b);
    }
  }

  sound(kind, v) {
    const g = this.game, a = g.audio, pl = g.player;
    const d = dist(v.x, v.z, pl.x, pl.z);
    if (d > 70) return;
    const k = Math.max(0, 1 - d / 70);
    if (kind === 'lift') { a.tone(95, 1.2, 0.05 * k, 'sawtooth', 0, 40); a.tone(190, 1.2, 0.02 * k, 'square', 0, 60); }
    else if (kind === 'dump') { a.noiseBurst(0.6, 380, 0.3 * k); a.noiseBurst(0.25, 1400, 0.12 * k, 0.8, 'highpass'); if (d < 12) g.cam.shake && g.cam.shake(0.05); }
    else if (kind === 'bang') { a.noiseBurst(0.08, 260, 0.35 * k); a.noiseBurst(0.08, 260, 0.35 * k); setTimeout(() => a.noiseBurst(0.08, 240, 0.32 * k), 260); }
    else if (kind === 'brake') a.noiseBurst(0.5, 3200, 0.05 * k, 0.8, 'highpass');
  }

  // Shots, blood: the binmen run for it (and leave the bins where they are).
  scatter(R) {
    const g = this.game, pl = g.player;
    for (const p of R.crew) {
      if (p.removed) continue;
      this.drop(p);
      if (!p.dead && !p.rag) { p.state = 'flee'; p.threat = { x: pl.x, z: pl.z }; p.timer = rand.range(6, 12); }
    }
    this.end(R, false);
  }

  // A binman let go: down off the step, the bin he had set down.
  drop(p) {
    const W = p.gw;
    if (W && W.bin) { const b = W.bin; placeBin(b, b.m.position.x, 0, b.m.position.z, b.m.rotation.y, 0); b.x = b.m.position.x; b.z = b.m.position.z; b.taken = null; b.done = true; }
    p.brain = null; p.gw = null; p.persistent = false; p.liftY = 0;
  }

  end(R, removePeds) {
    const g = this.game, v = R.v;
    for (const p of R.crew) {
      if (p.removed) continue;
      if (removePeds) { this.drop(p); p.remove(); continue; }
      if (p.brain === binmanBrain) { this.drop(p); p.state = 'wander'; p.timer = rand.range(2, 5); }
      if (g.player.vehicle === v && g.speech) g.speech.say(p, 'binmenHey', { force: true });
    }
    for (const b of R.bins) { b.done = true; b.taken = null; }
    if (v && v.ai) { v.ai.garbHold = false; v.ai.garbAhead = null; if (v.ai.mode === 'cruise') v.ai.cruise = rand.range(9, 11); }
    if (v && g.player.vehicle === v) v.siren = false;
    this.r = null;
  }

  // Bins left far behind go (unseen).
  tidy() {
    const g = this.game, pl = g.player;
    for (let i = this.bins.length - 1; i >= 0; i--) {
      const b = this.bins[i];
      if (b.taken) continue;
      const d = dist(b.m.position.x, b.m.position.z, pl.x, pl.z);
      if (d > 140 || (b.done && d > 50 && !g.traffic.inView({ x: b.m.position.x, z: b.m.position.z }, d))) {
        b.m.removeFromParent();
        this.bins.splice(i, 1);
      }
    }
  }
}
