// Prams: by day, now and then a parent strolling near the player pushes a
// pram (carrycot, hood, two big wheels at the back, a handlebar). The pram
// rolls ahead of their hands and swings round behind them on the turns;
// passers-by lean over it now and then (« qu'il est mignon ! ») and the
// parent stops a moment. Bump into it on foot: a telling-off. A car that
// clips it knocks it aside: the parent runs to it, kneels, finds the baby
// fine, and walks off pushing it. A parent hurt or taken away leaves it
// standing where it stopped.

import * as THREE from 'three';
import { dist, rand, dampAngle, wrapAngle } from '../util.js';
import { CALM } from './peds.js';

// One material for every pram (vertex colours), warmed in render/warmup.js.
export const PRAM_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
const FABRICS = [0x1f2a44, 0x55595f, 0xb3a385, 0x2f4a3a, 0x1b1b1d, 0x6e2b33];
const FRAMES = [0x1c1c1c, 0x8f959b];

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
function part(geo, hex, x, y, z, sx, sy, sz, rx = 0, rz = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(_m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, 0, rz)), _s.set(sx, sy, sz)));
  if (g.attributes.uv) g.deleteAttribute('uv');
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Pram space: z the way it rolls, y up, the handlebar at the back (−z).
const GEOS = new Map();
export function pramGeo(fi = 0, ri = 0) {
  const key = fi * 10 + ri;
  if (GEOS.has(key)) return GEOS.get(key);
  const F = FABRICS[fi], R = FRAMES[ri], T = 0x141414;
  const box = new THREE.BoxGeometry(1, 1, 1), cyl = new THREE.CylinderGeometry(1, 1, 1, 10), tube = new THREE.CylinderGeometry(1, 1, 1, 6);
  const hood = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true, 0, Math.PI);
  const sph = new THREE.SphereGeometry(1, 12, 8);
  const P = [];
  // Wheels: big at the back, smaller at the front, with grey hubs.
  for (const sx of [-1, 1]) {
    P.push(part(cyl, T, sx * 0.27, 0.15, -0.3, 0.15, 0.035, 0.15, 0, Math.PI / 2));
    P.push(part(cyl, 0x9a9ea3, sx * 0.29, 0.15, -0.3, 0.05, 0.02, 0.05, 0, Math.PI / 2));
    P.push(part(cyl, T, sx * 0.24, 0.11, 0.3, 0.11, 0.03, 0.11, 0, Math.PI / 2));
    P.push(part(cyl, 0x9a9ea3, sx * 0.26, 0.11, 0.3, 0.04, 0.02, 0.04, 0, Math.PI / 2));
    // Frame: a side rail axle to axle, the push bar's legs up to the handle.
    P.push(part(tube, R, sx * 0.22, 0.3, 0, 0.014, 0.66, 0.014, Math.PI / 2 - 0.25));
    P.push(part(tube, R, sx * 0.22, 0.62, -0.44, 0.014, 0.82, 0.014, -0.5));
    P.push(part(tube, R, sx * 0.22, 0.22, 0.24, 0.012, 0.22, 0.012, 0.35));
  }
  // Axles and the handlebar (foam grip).
  P.push(part(tube, R, 0, 0.15, -0.3, 0.012, 0.56, 0.012, 0, Math.PI / 2));
  P.push(part(tube, R, 0, 0.11, 0.3, 0.012, 0.5, 0.012, 0, Math.PI / 2));
  P.push(part(tube, T, 0, 0.98, -0.64, 0.019, 0.5, 0.019, 0, Math.PI / 2));
  // Basket under the cot.
  P.push(part(box, 0x232323, 0, 0.27, -0.02, 0.36, 0.1, 0.42));
  // The carrycot: a rounded tub, its rim, the apron over the front.
  P.push(part(sph, F, 0, 0.62, 0.02, 0.2, 0.14, 0.33));
  P.push(part(box, F, 0, 0.66, 0.02, 0.42, 0.14, 0.68));
  P.push(part(box, R === FRAMES[1] ? 0x6d7177 : 0x222222, 0, 0.735, 0.02, 0.44, 0.02, 0.7));
  P.push(part(box, F, 0, 0.75, 0.17, 0.4, 0.03, 0.36, -0.06));
  // A blanket and a little face in the opening under the hood.
  P.push(part(box, 0xe9e2d6, 0, 0.745, -0.07, 0.34, 0.02, 0.16));
  P.push(part(sph, 0xe8bfa0, 0, 0.76, -0.16, 0.055, 0.045, 0.06));
  // The hood, up over the back half.
  P.push(part(hood, F, 0, 0.74, -0.17, 0.215, 0.36, 0.215, 0, Math.PI / 2));
  P.push(part(sph, F, 0, 0.74, -0.35, 0.215, 0.215, 0.04));
  const geo = mergeAll(P);
  GEOS.set(key, geo);
  return geo;
}

function mergeAll(parts) {
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

const HAND = 0.42; // from the parent's hips to the handlebar
const BODY = 0.6; // from the handlebar to the pram's middle
const MAX = 3;

export class Prams {
  constructor(game) {
    this.game = game;
    this.list = []; // { mesh, owner, x, z, heading, vx, vz, tip, loose, cooT, coo }
    this.spawnT = 4;
  }

  reset() {
    for (const P of this.list.slice()) this.remove(P);
    this.spawnT = 4;
  }

  season() {
    const g = this.game, h = g.sky.time;
    return h > 8.5 && h < 19.5 && !(g.weather && g.weather.rain > 0.35);
  }

  // A parent out for a walk, 30–75 m off: nobody with their hands full.
  pickParent() {
    const g = this.game, pl = g.player;
    const c = [];
    for (const p of g.peds.list) {
      if (p.pram || p.dog || p.cop || p.jogger || p.persistent || p.brain || p.managed || p.inVehicle || p.dead || p.rag || p.fly || p.state !== 'wander') continue;
      if (p.couple || p.leader || p.followers || p.cup || p.outfit.shopping || (p.h.carry && p.h.carry.length) || (p.h.umbrella && p.h.umbrella.visible)) continue;
      if (p.outfit.role && p.outfit.role !== 'player') continue;
      const d = dist(p.x, p.z, pl.x, pl.z);
      if (d > 30 && d < 75) c.push(p);
    }
    return c.length ? rand.pick(c) : null;
  }

  add(o) {
    const g = this.game;
    const mesh = new THREE.Mesh(pramGeo(rand.int(0, FABRICS.length - 1), rand() < 0.65 ? 0 : 1), PRAM_MAT);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.userData.noBatch = true; mesh.userData.noChunk = true;
    const h = o.vh ?? o.heading;
    const P = { mesh, owner: o, parent: o, heading: h, x: 0, z: 0, vx: 0, vz: 0, tip: 0, loose: false, cooT: rand.range(3, 8), coo: 0, bumpCd: 0 };
    this.place(P, o);
    o.pram = P; o.h.pushPram = true;
    o.walkSpeed = rand.range(0.95, 1.15);
    g.scene.add(mesh);
    this.list.push(P);
    return P;
  }

  remove(P) {
    const i = this.list.indexOf(P);
    if (i >= 0) this.list.splice(i, 1);
    P.mesh.removeFromParent();
    this.let(P);
  }

  // The parent lets go (hurt, taken away, gone).
  let(P) {
    const o = P.owner;
    if (o) { if (o.pram === P) o.pram = null; o.h.pushPram = false; }
    P.owner = null; P.loose = true;
  }

  // In front of the parent's hands, along its own heading.
  place(P, o) {
    const oh = o.vh ?? o.heading;
    const hx = o.x + Math.sin(oh) * HAND, hz = o.z + Math.cos(oh) * HAND;
    P.x = hx + Math.sin(P.heading) * BODY; P.z = hz + Math.cos(P.heading) * BODY;
  }

  update(dt) {
    const g = this.game, pl = g.player;
    if ((this.spawnT -= dt) <= 0) {
      this.spawnT = rand.range(6, 12);
      const max = g.gfx && g.gfx.quality === 'basse' ? 1 : MAX;
      if (this.list.length < max && this.season() && rand() < 0.45) { const o = this.pickParent(); if (o) this.add(o); }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const P = this.list[i], o = P.owner;
      const dp = Math.abs(P.x - pl.x) + Math.abs(P.z - pl.z);
      if (dp > 160 || (o && o.removed) || (!o && !P.knock && dp > 70)) { this.remove(P); continue; }
      P.mesh.visible = !g.interior;
      // Let go: the parent down, in a car, fleeing far, or simply too far.
      if (o && !P.knock && !o.pramAt && (o.dead || o.rag || o.fly || o.inVehicle || dist(o.x, o.z, P.x, P.z) > 2.6)) this.let(P);
      if (P.knock) this.knocked(P, dt);
      else if (P.owner) this.push(P, dt);
      else if (P.vx || P.vz) this.roll(P, dt);
      if (dp < 40) this.contact(P, dt);
      P.mesh.position.set(P.x, (P.owner ? P.owner.h.root.position.y : 0), P.z);
      P.mesh.rotation.set(0, P.heading, 0);
      if (P.tip) P.mesh.rotateZ(P.tip);
    }
  }

  push(P, dt) {
    const o = P.owner, g = this.game;
    const os = o.vs ?? o.speed ?? 0, oh = o.vh ?? o.heading;
    // Steered by the bar: its heading follows the parent's, a beat late,
    // never more than half a right angle off (it does not fold back).
    if (os > 0.05) P.heading = dampAngle(P.heading, oh, 2 + os * 3, dt);
    else if (CALM.has(o.state)) P.heading = dampAngle(P.heading, oh, 1, dt);
    const off = wrapAngle(P.heading - oh);
    if (Math.abs(off) > 0.8) P.heading = oh + Math.sign(off) * 0.8;
    const px = P.x, pz = P.z;
    this.place(P, o);
    P.vx = (P.x - px) / Math.max(dt, 1e-3); P.vz = (P.z - pz) / Math.max(dt, 1e-3);
    // In the rain they hurry; no umbrella with both hands on the bar.
    if (o.h.umbrella && o.h.umbrella.visible) o.h.setUmbrella(false);
    // A passer-by leans over the cot now and then, the parent waits.
    if ((P.cooT -= dt) <= 0) {
      P.cooT = rand.range(2, 4);
      if (o.state === 'wander' && rand() < 0.16) {
        const q = g.peds.list.find((p) => p !== o && !p.cop && !p.brain && !p.persistent && !p.inVehicle && !p.dead && p.state === 'wander' && Math.abs(p.x - P.x) < 3 && Math.abs(p.z - P.z) < 3);
        if (q) {
          q.releaseActivity && q.releaseActivity();
          q.state = 'watch'; q.timer = 2.6; q.faceP = P; q.speed = 0;
          o.state = 'idle'; o.timer = 2.8; o.speed = 0;
          if (g.speech) { g.speech.say(q, 'pramCoo', { cd: 8 }); P.thanks = 1.3; P.thankBy = o; }
        }
      }
    }
    if (P.thanks > 0 && (P.thanks -= dt) <= 0 && g.speech && P.thankBy === o) g.speech.say(o, 'pramThanks', { cd: 8 });
  }

  // Let go while moving: it rolls on and stops.
  roll(P, dt) {
    const g = this.game, k = Math.exp(-2.2 * dt);
    P.vx *= k; P.vz *= k;
    const nx = P.x + P.vx * dt, nz = P.z + P.vz * dt;
    if (!g.grid.blocked(nx, nz)) { P.x = nx; P.z = nz; } else { P.vx = P.vz = 0; }
    if (Math.hypot(P.vx, P.vz) < 0.05) P.vx = P.vz = 0;
  }

  // Knocked by a car: it skids aside and tips; the parent comes for it.
  knocked(P, dt) {
    const g = this.game, K = P.knock;
    K.t += dt;
    if (K.t < 1.2) {
      this.roll(P, dt);
      P.tip += (K.side * 1.35 - P.tip) * Math.min(1, dt * 7);
      P.heading += K.spin * dt * Math.max(0, 1 - K.t);
    }
    // (the parent, even if they let go to jump clear, comes back for it)
    const o = P.parent;
    if (!o || o.dead || o.rag || o.fly || o.removed || o.inVehicle || o.cuffed || dist(o.x, o.z, P.x, P.z) > 18 || (o.brain && o.brain !== pramBrain)) {
      if (K.t > 1.2 && !(o && o.brain === pramBrain && !o.dead && !o.rag)) { P.knock = null; if (P.owner) this.let(P); if (o && o.brain === pramBrain) { o.brain = null; o.persistent = false; o.state = 'wander'; } }
      return;
    }
    if (o.brain !== pramBrain && o.releaseActivity) o.releaseActivity();
    // (the parent runs back, kneels, rights it)
    o.brain = pramBrain; o.persistent = true; o.pramAt = P;
    if (K.t > 1.2 && K.done) {
      P.tip = 0; P.knock = null; P.vx = P.vz = 0;
      o.brain = null; o.persistent = false; o.pramAt = null;
      o.state = 'wander'; o.timer = rand.range(4, 8); o.walkSpeed = rand.range(1.1, 1.3); o.anim = 'walk';
      if (dist(o.x, o.z, P.x, P.z) < 2.4) { P.owner = o; P.loose = false; o.pram = P; o.h.pushPram = true; o.vh = o.heading = P.heading; }
      else this.let(P);
    }
  }

  // The player walking into it (it gives a little), a car clipping it.
  contact(P, dt) {
    const g = this.game, pl = g.player;
    P.bumpCd = Math.max(0, P.bumpCd - dt);
    if (!pl.vehicle && !P.knock) {
      const dx = pl.x - P.x, dz = pl.z - P.z, d = Math.hypot(dx, dz);
      if (d < 0.62 && d > 0.01) {
        pl.x = P.x + dx * 0.62 / d; pl.z = P.z + dz * 0.62 / d;
        if (!P.bumpCd && pl.speed > 1.2 && P.owner && g.speech) { P.bumpCd = 6; g.speech.say(P.owner, 'pramBump', { cd: 6, force: true }); }
      }
    }
    if (P.knock) return;
    for (const v of g.peds.fast || []) {
      if (Math.abs(v.x - P.x) > 4 || Math.abs(v.z - P.z) > 4 || !v.contains(P.x, P.z, 0.35)) continue;
      const side = (P.x - v.x) * Math.cos(v.heading) - (P.z - v.z) * Math.sin(v.heading) >= 0 ? 1 : -1;
      const s = Math.min(6, v.speed * 0.45);
      P.vx = Math.sin(v.heading) * s + Math.cos(v.heading) * side * 2.2;
      P.vz = Math.cos(v.heading) * s - Math.sin(v.heading) * side * 2.2;
      P.knock = { t: 0, side, spin: side * 3, done: false };
      g.audio.noiseBurst(0.25, 700, 0.25, 0.8);
      if (P.owner && g.speech) g.speech.say(P.owner, 'pramHit', { cd: 1, force: true });
      if (g.peds.spectate) g.peds.spectate(P.x, P.z, 25, 3);
      if (v === pl.vehicle) g.police.crime(3, P.x, P.z, 'assault');
      break;
    }
  }
}

// The parent after a car clipped the pram: to it, down on a knee a few
// seconds, a look inside, up and away.
function pramBrain(p, dt) {
  const g = p.game, P = p.pramAt;
  if (!P || !P.knock) { p.brain = null; p.persistent = false; p.state = 'wander'; return; }
  const K = P.knock;
  const d = dist(p.x, p.z, P.x, P.z);
  if (!K.at) {
    const face = Math.atan2(P.x - p.x, P.z - p.z);
    if (d > 0.95 && (K.runT = (K.runT || 0) + dt) < 8) {
      p.speed = d > 2.5 ? 3.6 : 1.8; p.anim = d > 2.5 ? 'run' : 'walk';
      p.heading = dampAngle(p.heading, p.steerFree(face, true, 1), 9, dt);
      p.move(dt, true);
      return;
    }
    K.at = K.t; p.heading = p.vh = face;
  }
  p.speed = 0; p.anim = 'measure';
  if (!K.said && K.t - K.at > 2.2) { K.said = true; if (g.speech) g.speech.say(p, 'pramOk', { cd: 1, force: true }); }
  if (K.t - K.at > 3.6) {
    K.done = true;
    // (stood back up behind the bar, facing the way it points now)
    p.heading = p.vh = P.heading;
    const bx = P.x - Math.sin(P.heading) * (BODY + HAND), bz = P.z - Math.cos(P.heading) * (BODY + HAND);
    if (!g.grid.blocked(bx, bz)) { p.x = bx; p.z = bz; }
  }
}
