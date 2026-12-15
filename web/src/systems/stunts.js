// Stunt jumps, as every GTA has them: steel loading ramps left on the
// flat open ground of Lyon (the place Bellecour, the berges du Rhône, the
// quais, the squares), each with its line of flight. Taken fast enough
// (60 km/h and more) square on, the car leaves the lip and the game slows
// down, a camera beside the line follows it through the air; landed on its
// wheels past the mark, the jump counts (« Saut acrobatique réussi »,
// 3 / 12), the first time with a reward, and all of them done pays a
// bonus. Any flight long enough, ramp or not, gets its stunt bonus: the
// distance, the height, the time in the air, the flips (front to back),
// the barrel rolls and the spins, paid if the car comes down on its wheels.
// The ramps are real bodies for the physics: the cars near the player
// (carDynamics.js) roll up them on their suspension and fly off the lip;
// two-wheelers, which keep the light planar model, ride the same profile
// here and fly a ballistic arc. On foot he walks up them.

import * as THREE from 'three';
import { J, L_STATIC } from './physics.js';
import { T } from '../world/grid.js';
import { reliefAt } from '../world/relief.js';
import { clamp, lerp, dist, formatMoney } from '../util.js';

// The ramp: 8 m long, rising 1.75 m on a curve (flat at the toe, about
// 19° at the lip), 4.2 m wide.
export const RAMP = { L: 8, H: 1.75, W: 4.2, P: 1.6 };
const SEG = 6; // convex pieces of the physics shape along the curve
const REWARD = 500, ALL_BONUS = 5000;
const SLOW = 0.32; // the game's speed in the air of a stunt jump

// The jumps: toe of the ramp (x, z), heading of the line of flight (h:
// forward = (sin h, cos h)), the least speed that counts (m/s) and how far
// past the lip the car must come down (m). Places found by a scan of the
// town's grid: flat (no relief), 45 m and more of clear run-up, the ramp
// off the carriageway and away from doors, 40 m and more of open ground
// beyond the lip.
export const JUMPS = [
  { id: 'bellecour', nm: 'place Bellecour', x: -337, z: 491, h: 0.524 },
  { id: 'poncet', nm: 'place Antonin-Poncet', x: -83, z: 693, h: 1.047 },
  { id: 'berges-nord', nm: 'berges du Rhône, quai Général-Sarrail', x: 408, z: -393, h: 0 },
  { id: 'berges-centre', nm: 'berges du Rhône, quai Victor-Augagneur', x: 390, z: 130, h: Math.PI },
  { id: 'berges-sud', nm: 'berges du Rhône, pont de la Guillotière', x: 300, z: 714, h: 5.934 },
  { id: 'saint-antoine', nm: 'quai Saint-Antoine', x: -330, z: -136, h: Math.PI },
  { id: 'carnot', nm: 'place Carnot', x: -588, z: 1273, h: 0.349 },
  { id: 'raspail', nm: 'place Raspail', x: 380, z: 776, h: 5.934 },
  { id: 'liberte', nm: 'cours de la Liberté', x: 556, z: 215, h: 3.491 },
  { id: 'ollier', nm: 'place Ollier', x: 144, z: 1073, h: 2.793 },
  { id: 'constantine', nm: 'rue Constantine', x: -191, z: -523, h: 2.094 },
  { id: 'comedie', nm: 'place de la Comédie', x: 20, z: -549, h: Math.PI },
];
for (const j of JUMPS) {
  j.fx = Math.sin(j.h); j.fz = Math.cos(j.h);
  j.min = j.min || 16.5; j.land = j.land || 15;
  j.lx = j.x + j.fx * RAMP.L; j.lz = j.z + j.fz * RAMP.L; // the lip
}

// Height of the deck s metres up the ramp.
const prof = (s) => (s <= 0 ? 0 : s >= RAMP.L ? RAMP.H : RAMP.H * Math.pow(s / RAMP.L, RAMP.P));
const slopeAt = (s) => (s <= 0 || s >= RAMP.L ? 0 : (RAMP.H * RAMP.P / RAMP.L) * Math.pow(s / RAMP.L, RAMP.P - 1));

// ---- Look -----------------------------------------------------------------
// One atlas, four bands across: steel tread plate, yellow and black hazard
// stripes, dark painted steel, red and white barrier stripes.
let MAT = null;
function rampMaterial() {
  if (MAT) return MAT;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const x = c.getContext('2d');
  // tread plate: galvanised grey, raised lozenges in staggered rows
  x.fillStyle = '#8d9196'; x.fillRect(0, 0, 128, 128);
  for (let j = 0; j < 16; j++) for (let i = 0; i < 9; i++) {
    const cx = i * 16 + (j % 2 ? 8 : 0), cy = j * 8 + 4, a = j % 2 ? 0.6 : -0.6;
    x.save(); x.translate(cx, cy); x.rotate(a);
    x.fillStyle = '#a9adb2'; x.fillRect(-5, -1.2, 10, 2.4);
    x.fillStyle = '#6a6e73'; x.fillRect(-5, 1.2, 10, 0.9);
    x.restore();
  }
  // wear: dull tyre streaks down the middle
  x.fillStyle = 'rgba(40,40,42,0.18)'; x.fillRect(22, 0, 26, 128); x.fillRect(80, 0, 26, 128);
  // hazard stripes
  x.fillStyle = '#e8b81a'; x.fillRect(128, 0, 128, 128);
  x.fillStyle = '#1a1a1a';
  for (let k = -4; k < 8; k++) { x.beginPath(); x.moveTo(128 + k * 32, 128); x.lineTo(128 + k * 32 + 16, 128); x.lineTo(128 + k * 32 + 16 + 128, 0); x.lineTo(128 + k * 32 + 128, 0); x.closePath(); x.fill(); }
  x.clearRect(256, 0, 256, 128);
  // dark steel, a little rust at the bottom
  const gr = x.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#80868c'); gr.addColorStop(0.75, '#6c7177'); gr.addColorStop(1, '#6a5340');
  x.fillStyle = gr; x.fillRect(256, 0, 128, 128);
  // welded stiffeners down the side plates
  x.fillStyle = 'rgba(40,44,48,0.55)'; for (let k = 0; k < 4; k++) x.fillRect(262 + k * 32, 0, 4, 128);
  // barrier: red and white
  for (let k = 0; k < 4; k++) { x.fillStyle = k % 2 ? '#f2f2ee' : '#c8261e'; x.fillRect(384, k * 32, 128, 32); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  MAT = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.55, roughness: 0.52 });
  return MAT;
}

// The ramp's mesh in its own frame (toe at the origin, up along +z).
let GEO = null;
function rampGeometry() {
  if (GEO) return GEO;
  const { L, H, W } = RAMP, hw = W / 2;
  const pos = [], uv = [], idx = [];
  const band = (b, u) => (b + clamp(u, 0, 1)) / 4; // atlas band b, u across it
  const quad = (a, b, c, d, ua, ub, uc, ud) => {
    const n = pos.length / 3;
    pos.push(...a, ...b, ...c, ...d); uv.push(...ua, ...ub, ...uc, ...ud);
    idx.push(n, n + 2, n + 1, n, n + 3, n + 2);
  };
  const N = 16;
  // the deck, in strips up the curve (tread plate, the last 0.35 m hazard)
  for (let i = 0; i < N; i++) {
    const s0 = (i / N) * L, s1 = ((i + 1) / N) * L;
    const y0 = prof(s0) + 0.02, y1 = prof(s1) + 0.02;
    const haz = s0 >= L - 0.4;
    const b = haz ? 1 : 0;
    const v0 = s0 / 2, v1 = s1 / 2; // (tread repeats every 2 m along)
    quad([-hw, y0, s0], [hw, y0, s0], [hw, y1, s1], [-hw, y1, s1],
      [band(b, 0), v0], [band(b, 1), v0], [band(b, 1), v1], [band(b, 0), v1]);
  }
  // sides: dark plates under the curve
  for (const sx of [-1, 1]) {
    for (let i = 0; i < N; i++) {
      const s0 = (i / N) * L, s1 = ((i + 1) / N) * L;
      const y0 = prof(s0), y1 = prof(s1);
      const a = [sx * hw, 0, s0], b = [sx * hw, 0, s1], c = [sx * hw, y1, s1], d = [sx * hw, y0, s0];
      if (sx > 0) quad(a, b, c, d, [band(2, 0), 0], [band(2, 1), 0], [band(2, 1), y1], [band(2, 0), y0]);
      else quad(b, a, d, c, [band(2, 1), 0], [band(2, 0), 0], [band(2, 0), y0], [band(2, 1), y1]);
    }
    // a hazard band along the top edge of each side
    const t = 0.12;
    for (let i = 0; i < N; i++) {
      const s0 = (i / N) * L, s1 = ((i + 1) / N) * L;
      const y0 = prof(s0) + 0.025, y1 = prof(s1) + 0.025;
      const a = [sx * (hw + 0.005), y0 - t, s0], b = [sx * (hw + 0.005), y1 - t, s1], c = [sx * (hw + 0.005), y1, s1], d = [sx * (hw + 0.005), y0, s0];
      const u0 = s0 / 1.2, u1 = s1 / 1.2;
      if (sx > 0) quad(a, b, c, d, [band(1, 0.2), u0], [band(1, 0.2), u1], [band(1, 0.8), u1], [band(1, 0.8), u0]);
      else quad(b, a, d, c, [band(1, 0.2), u1], [band(1, 0.2), u0], [band(1, 0.8), u0], [band(1, 0.8), u1]);
    }
  }
  // the back: a vertical plate under the lip, hazard stripes on it
  quad([hw, 0, L], [-hw, 0, L], [-hw, H + 0.02, L], [hw, H + 0.02, L], [band(1, 0), 0], [band(1, 1), 0], [band(1, 1), 0.6], [band(1, 0), 0.6]);
  // two cross braces behind, seen through nothing (closed box): a foot plate
  quad([-hw - 0.1, 0.01, L], [hw + 0.1, 0.01, L], [hw + 0.1, 0.01, L + 0.35], [-hw - 0.1, 0.01, L + 0.35], [band(2, 0), 0], [band(2, 1), 0], [band(2, 1), 0.2], [band(2, 0), 0.2]);
  // the toe: a thin wedge plate lying on the ground
  quad([-hw, 0.005, -0.25], [hw, 0.005, -0.25], [hw, 0.025, 0], [-hw, 0.025, 0], [band(0, 0), 0], [band(0, 1), 0], [band(0, 1), 0.12], [band(0, 0), 0.12]);
  // red and white barriers (1.0 m high, 1.2 m long) at both sides of the toe
  const box = (cx, cz, sx2, sy, sz2, b) => {
    const x0 = cx - sx2, x1 = cx + sx2, z0 = cz - sz2, z1 = cz + sz2;
    quad([x0, 0, z0], [x1, 0, z0], [x1, sy, z0], [x0, sy, z0], [band(b, 0), 0], [band(b, 1), 0], [band(b, 1), 1], [band(b, 0), 1]);
    quad([x1, 0, z1], [x0, 0, z1], [x0, sy, z1], [x1, sy, z1], [band(b, 0), 0], [band(b, 1), 0], [band(b, 1), 1], [band(b, 0), 1]);
    quad([x0, 0, z1], [x0, 0, z0], [x0, sy, z0], [x0, sy, z1], [band(b, 0), 0], [band(b, 1), 0], [band(b, 1), 1], [band(b, 0), 1]);
    quad([x1, 0, z0], [x1, 0, z1], [x1, sy, z1], [x1, sy, z0], [band(b, 0), 0], [band(b, 1), 0], [band(b, 1), 1], [band(b, 0), 1]);
    quad([x0, sy, z0], [x1, sy, z0], [x1, sy, z1], [x0, sy, z1], [band(b, 0), 0], [band(b, 1), 0], [band(b, 1), 0.1], [band(b, 0), 0.1]);
  };
  for (const sx of [-1, 1]) box(sx * (hw + 0.9), -1.2, 0.2, 1.0, 0.6, 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  GEO = geo;
  return geo;
}

const _q = new THREE.Quaternion(), _w = new THREE.Vector3(), _e = new THREE.Euler(), _up = new THREE.Vector3();

export class Stunts {
  constructor(game) {
    this.game = game;
    this.group = null;
    this.bodies = new Map(); // jump → Jolt body id
    this.done = new Set();
    this.best = { d: 0, h: 0, t: 0 };
    this.air = null; // the flight under way
    this.slow = 1; // the game's speed asked for (combat.timeScale)
    this.cine = null; // the camera beside a stunt jump
    this.told = false;
    this.allPaid = false;
    this.stats = { tries: 0, landed: 0, failed: 0, bonus: 0 };
  }

  reset() {
    this.air = null; this.cine = null; this.slow = 1;
    const pv = this.game.player && this.game.player.vehicle;
    if (pv && pv.stAir) this.groundBike(pv);
  }

  load(d) {
    this.reset();
    this.done = new Set((d && d.done) || []);
    this.best = Object.assign({ d: 0, h: 0, t: 0 }, (d && d.best) || {});
    this.told = !!(d && d.told);
    this.allPaid = !!(d && d.allPaid);
  }

  store() { return { done: [...this.done], best: this.best, told: this.told, allPaid: this.allPaid }; }

  // ---- The ramps in the world ----------------------------------------------
  ensureMeshes() {
    if (this.group) return;
    const g = this.game;
    this.group = new THREE.Group();
    this.group.name = 'tremplins';
    const geo = rampGeometry(), mat = rampMaterial();
    for (const j of JUMPS) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(j.x, reliefAt(j.x, j.z), j.z);
      m.rotation.y = j.h;
      m.castShadow = true; m.receiveShadow = true;
      m.userData.noBatch = true;
      m.matrixAutoUpdate = false; m.updateMatrix();
      j.mesh = m;
      this.group.add(m);
    }
    g.scene.add(this.group);
  }

  // The physics shape: the curve in SEG convex slices (the compound is
  // concave along its length, as the curve is).
  shape() {
    if (this.shp) return this.shp;
    const Jl = J(), { L, W } = RAMP, hw = W / 2;
    const cs = new Jl.StaticCompoundShapeSettings();
    const q0 = Jl.Quat.prototype.sIdentity();
    const tmp = [];
    for (let i = 0; i < SEG; i++) {
      const s0 = (i / SEG) * L, s1 = ((i + 1) / SEG) * L, y0 = prof(s0), y1 = prof(s1);
      const hs = new Jl.ConvexHullShapeSettings();
      const pts = [[-hw, 0, s0], [hw, 0, s0], [-hw, 0, s1], [hw, 0, s1], [-hw, y1, s1], [hw, y1, s1]];
      if (y0 > 0.01) pts.push([-hw, y0, s0], [hw, y0, s0]);
      for (const [x, y, z] of pts) { const v = new Jl.Vec3(x, y, z); hs.mPoints.push_back(v); tmp.push(v); }
      hs.mMaxConvexRadius = 0.02;
      const at = new Jl.Vec3(0, 0, 0); tmp.push(at);
      cs.AddShape(at, q0, hs, 0);
    }
    cs.AddRef();
    const sh = cs.Create().Get();
    sh.AddRef();
    cs.Release();
    for (const t of tmp) Jl.destroy(t);
    this.shp = sh;
    return sh;
  }

  addBody(j) {
    const Jl = J(), w = this.game.bodies;
    const hh = j.h / 2;
    const at = new Jl.RVec3(j.x, 0, j.z), rot = new Jl.Quat(0, Math.sin(hh), 0, Math.cos(hh));
    const s = new Jl.BodyCreationSettings(this.shape(), at, rot, Jl.EMotionType_Static, L_STATIC);
    s.mFriction = 0.95;
    s.mRestitution = 0.02;
    const body = w.bi.CreateBody(s);
    Jl.destroy(s); Jl.destroy(at); Jl.destroy(rot);
    if (!body || !Jl.getPointer(body)) return;
    const id = body.GetID();
    w.bi.AddBody(id, Jl.EActivation_DontActivate);
    this.bodies.set(j, new Jl.BodyID(id.GetIndexAndSequenceNumber()));
  }

  dropBody(j) {
    const id = this.bodies.get(j);
    if (!id) return;
    const w = this.game.bodies;
    w.bi.RemoveBody(id); w.bi.DestroyBody(id); J().destroy(id);
    this.bodies.delete(j);
  }

  // The deck's height at a point (0 off every ramp), and the ramp.
  rampAt(x, z, pad = 0) {
    for (const j of JUMPS) {
      const dx = x - j.x, dz = z - j.z;
      if (dx * dx + dz * dz > 100) continue;
      const u = dx * j.fx + dz * j.fz, w = dx * j.fz - dz * j.fx;
      if (u < 0 || u > RAMP.L || Math.abs(w) > RAMP.W / 2 + pad) continue;
      return { j, u, w, y: prof(u) };
    }
    return null;
  }

  // Where he stands on foot: on a deck (stepping up the toe), or 0.
  floorAt(x, z, y) {
    if (this.game.interior) return 0;
    const r = this.rampAt(x, z);
    if (!r) return 0;
    return r.y <= y + 0.45 ? r.y : -r.y; // (negative: the side of the ramp, a wall)
  }

  // ---- Each frame -------------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player;
    if (g.interior) { this.dropAll(); if (this.group) this.group.visible = false; return; }
    this.ensureMeshes();
    this.group.visible = true;
    const px = pl.vehicle ? pl.vehicle.x : pl.x, pz = pl.vehicle ? pl.vehicle.z : pl.z;
    // Draw distance: the ramps within 450 m; physics within 140 m.
    if ((this.scanT = (this.scanT || 0) - dt) <= 0) {
      this.scanT = 0.5;
      for (const j of JUMPS) {
        const d = dist(px, pz, j.x, j.z);
        j.mesh.visible = d < 450;
        if (g.bodies.ready && !g.bodies.broken) {
          if (d < 140 && !this.bodies.has(j)) this.addBody(j);
          else if (d > 200 && this.bodies.has(j)) this.dropBody(j);
        }
        if (!this.told && d < 45 && pl.vehicle && !pl.vehicle.isBoat && !pl.vehicle.isHeli && g.time > 20) {
          this.told = true;
          g.hud.toast('Un tremplin ! Prends-le bien en face, lancé à plus de 60 km/h : c’est un saut acrobatique. Retombe sur tes roues au-delà de la marque pour le réussir.');
        }
      }
    }
    const v = pl.vehicle;
    if (v && v.def.bike && !v.isBoat && !v.dyn && !v.dead) this.bike(v, dt);
    else if (this.bikeV && this.bikeV !== v) this.groundBike(this.bikeV);
    this.flight(v, dt);
    // The game's speed: slowed in the air of a stunt jump, back after.
    const want = this.air && this.air.jump && this.air.slow ? SLOW : 1;
    this.slow = want < this.slow ? want : Math.min(1, this.slow + dt * 2.5 / Math.max(0.3, this.slow));
  }

  dropAll() {
    for (const j of [...this.bodies.keys()]) this.dropBody(j);
    if (this.air) { this.air = null; this.cine = null; this.slow = 1; }
  }

  // Two-wheelers ride the deck's profile, then fly a ballistic arc.
  bike(v, dt) {
    this.bikeV = v;
    const r = this.rampAt(v.x, v.z);
    const surf = r ? r.y : 0;
    const y0 = v.y || 0;
    if (v.stAir) {
      v.vyA -= 9.81 * dt;
      v.y = y0 + v.vyA * dt;
      if (v.y <= surf) {
        // Down: the wheels take it.
        const hard = -v.vyA;
        v.y = surf; v.stAir = false; v.vyA = 0;
        if (hard > 7.5) { v.damage((hard - 7.5) * 12); if (v.speed > 3) { v.vx *= 0.85; v.vz *= 0.85; } this.game.cam.shake = Math.max(this.game.cam.shake || 0, 0.25); }
        v.landHard = hard;
      }
    } else {
      // On the deck or the ground: the wheels follow it; off the lip, into the air.
      const climb = dt > 0 ? (surf - y0) / dt : 0;
      if (surf < y0 - 0.12) { v.stAir = true; v.vyA = Math.max(0, v.lastClimb || 0); v.y = y0; }
      else { v.y = surf; v.lastClimb = climb; }
    }
    if (v.y > 0.001 || v.stAir) {
      // The bike's pitch: the deck's slope, or the arc's.
      const sp = Math.max(1, Math.abs(v.forwardSpeed));
      const pitch = v.stAir ? Math.atan2(v.vyA, sp) * 0.8 : r ? Math.atan(slopeAt(r.u) * Math.sign(v.vx * r.j.fx + v.vz * r.j.fz)) : 0;
      v.q = v.q || new THREE.Quaternion();
      _e.set(-pitch, v.heading, 0, 'YXZ');
      v.q.setFromEuler(_e);
      v.sync();
    } else if (v.q) { v.q = null; v.y = 0; v.sync(); }
  }

  groundBike(v) {
    v.stAir = false; v.vyA = 0; v.y = 0;
    if (v.q && !v.dyn && !v.plunge) { v.q = null; v.sync(); }
    if (this.bikeV === v) this.bikeV = null;
  }

  // Is the player's vehicle off the ground?
  airborne(v) {
    if (v.stAir) return true;
    const r = v.dyn;
    if (!r || r.prop || !r.wheels) return false;
    if ((v.y || 0) < 0.35) return false;
    for (const o of r.wheels) if (o.contact) return false;
    return true;
  }

  // The flight: from the moment the wheels leave the ground to the
  // landing, then the verdict.
  flight(v, dt) {
    const g = this.game, pl = g.player;
    const A = this.air;
    if (!v || v.isBoat || v.isHeli || pl.dead || v.plunge) {
      if (A) { this.air = null; this.cine = null; }
      return;
    }
    if (A && A.v !== v) { this.air = null; this.cine = null; return; }
    const up = this.airborne(v);
    if (!A) {
      if (!up) { this.offT = 0; return; }
      // (a bump of a few hundredths is not a flight)
      this.offT = (this.offT || 0) + dt;
      if (this.offT < 0.08) return;
      this.takeOff(v);
      return;
    }
    if (A.st === 'air') {
      A.t += dt;
      A.hMax = Math.max(A.hMax, v.y || 0);
      // rotations, in the car's own frame
      const r = v.dyn;
      if (r && r.body && v.q) {
        const av = r.body.GetAngularVelocity();
        _w.set(av.GetX(), av.GetY(), av.GetZ()).applyQuaternion(_q.copy(v.q).invert());
        A.rx += _w.x * dt; A.ry += _w.y * dt; A.rz += _w.z * dt;
      }
      if (A.jump && this.cine) this.cine.t += dt;
      // hit something in the air (a wall, a car): a stunt no more
      if (v.joltImpact > 6 || (r && r.vel && Math.hypot(r.vel.x, r.vel.z) < A.sp0 * 0.45 && A.t > 0.2)) A.crash = true;
      if (!up && A.t > 0.05) {
        A.st = 'land'; A.landT = 0;
        A.lx = v.x; A.lz = v.z;
        A.slow = false;
      } else if (A.t > 12) { this.air = null; this.cine = null; }
      return;
    }
    // Landed: a moment to see it settle on its wheels.
    A.landT += dt;
    if (this.cine) this.cine.t += dt;
    if (A.landT < 0.7) return;
    this.verdict(v, A);
    this.air = null;
    this.cine = null;
  }

  takeOff(v) {
    const g = this.game;
    const sp = Math.hypot(v.vx, v.vz);
    const A = { v, st: 'air', t: this.offT || 0, x0: v.x, z0: v.z, hMax: v.y || 0, rx: 0, ry: 0, rz: 0, sp0: sp, jump: null, slow: false, crash: false };
    // Off the lip of a stunt ramp, square on and fast enough?
    for (const j of JUMPS) {
      const dx = v.x - j.x, dz = v.z - j.z;
      if (dx * dx + dz * dz > 400) continue;
      const u = dx * j.fx + dz * j.fz, w = dx * j.fz - dz * j.fx;
      if (u < RAMP.L - 2.5 || u > RAMP.L + 5 || Math.abs(w) > RAMP.W / 2 + 1.4) continue;
      const along = (v.vx * j.fx + v.vz * j.fz) / (sp || 1);
      if (along < 0.85) continue;
      A.jump = j;
      A.fast = sp >= j.min;
      if (A.fast) { A.slow = true; this.startCine(v, j, sp); }
      this.stats.tries++;
      break;
    }
    this.air = A;
  }

  // The camera of a stunt jump: beside the line of flight, a little ahead of
  // the middle, on the side where the view is clear.
  startCine(v, j, sp) {
    const g = this.game, G = g.grid;
    // range of the flight on flat ground (lip at H, launch at ~19°)
    const a = Math.atan(RAMP.H * RAMP.P / RAMP.L), vy = sp * Math.sin(a), vh = sp * Math.cos(a);
    const tf = (vy + Math.sqrt(vy * vy + 2 * 9.81 * RAMP.H)) / 9.81, range = vh * tf;
    const mx = j.lx + j.fx * range * 0.55, mz = j.lz + j.fz * range * 0.55;
    let best = null;
    for (const side of [1, -1]) {
      for (const off of [13, 10, 7]) {
        const cx = mx + j.fz * side * off, cz = mz - j.fx * side * off;
        const t = G.type(cx, cz);
        if (t === T.BUILD || t === T.WATER) continue;
        if (!G.lineOfSight(cx, cz, j.lx, j.lz) || !G.lineOfSight(cx, cz, mx + j.fx * range * 0.45, mz + j.fz * range * 0.45)) continue;
        best = { x: cx, z: cz }; break;
      }
      if (best) break;
    }
    if (!best) return;
    this.cine = { x: best.x, y: 1.4 + RAMP.H * 0.6, z: best.z, t: 0, v };
  }

  // CameraRig: true when this frame's view is the stunt camera.
  camera(cam, dt) {
    const C = this.cine;
    if (!C || !C.v || C.v.removed) return false;
    const v = C.v, ty = (v.y || 0) + 0.7;
    cam.position.set(C.x, C.y, C.z);
    cam.lookAt(v.x, ty, v.z);
    const d = Math.hypot(v.x - C.x, v.z - C.z);
    const fov = clamp(2 * Math.atan(5.5 / Math.max(4, d)) * 180 / Math.PI, 28, 64);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    return true;
  }

  verdict(v, A) {
    const g = this.game;
    const d = Math.hypot(A.lx - A.x0, A.lz - A.z0);
    _up.set(0, 1, 0);
    if (v.q) _up.applyQuaternion(v.q);
    const upright = !v.dead && _up.y > 0.6 && !A.crash;
    const flips = Math.floor(Math.abs(A.rx) / (Math.PI * 2) + 0.15), rolls = Math.floor(Math.abs(A.rz) / (Math.PI * 2) + 0.15), spins = Math.floor(Math.abs(A.ry) / (Math.PI * 2) + 0.12);
    const flight = { d, h: A.hMax, t: A.t, flips, rolls, spins, upright };
    this.last = flight;
    // The stunt bonus, for any real flight on its wheels.
    let bonus = 0, label = '';
    if (A.t >= 0.9 && d >= 14) {
      if (upright) {
        bonus = Math.round((20 + d * 3 + A.hMax * 15 + flips * 200 + rolls * 150 + spins * 100) / 10) * 10;
        const tricks = [];
        if (flips) tricks.push(flips > 1 ? `${flips} saltos` : 'salto');
        if (rolls) tricks.push(rolls > 1 ? `${rolls} tonneaux` : 'tonneau');
        if (spins) tricks.push(spins > 1 ? `${spins} × 360°` : '360°');
        label = `${Math.round(d)} m · ${A.hMax.toFixed(1).replace('.', ',')} m de haut · ${A.t.toFixed(1).replace('.', ',')} s en l’air${tricks.length ? ' · ' + tricks.join(', ') : ''}`;
        this.best.d = Math.max(this.best.d, Math.round(d)); this.best.h = Math.max(this.best.h, +A.hMax.toFixed(1)); this.best.t = Math.max(this.best.t, +A.t.toFixed(1));
        this.stats.bonus += bonus;
      } else label = 'Retombé sur le toit : pas de prime';
    }
    const j = A.jump;
    if (j && A.fast) {
      // Past the mark, in line, on its wheels.
      const u = (A.lx - j.lx) * j.fx + (A.lz - j.lz) * j.fz, w = Math.abs((A.lx - j.lx) * j.fz - (A.lz - j.lz) * j.fx);
      const ok = upright && u >= j.land && w < 7;
      const n0 = this.done.size;
      if (ok) {
        this.stats.landed++;
        const first = !this.done.has(j.id);
        this.done.add(j.id);
        let pay = first ? REWARD : 0;
        let sub = `${j.nm[0].toUpperCase() + j.nm.slice(1)} · ${this.done.size} / ${JUMPS.length}` + (first ? ` · ${formatMoney(REWARD)}` : ' · déjà réussi');
        if (this.done.size === JUMPS.length && !this.allPaid && n0 < JUMPS.length) {
          this.allPaid = true; pay += ALL_BONUS;
          setTimeout(() => g.hud.toast(`Les ${JUMPS.length} sauts acrobatiques de Lyon : prime de cascadeur, ${formatMoney(ALL_BONUS)}.`), 3200);
        }
        if (bonus) { pay += bonus; sub += ` · cascade ${formatMoney(bonus)}`; }
        if (pay) g.addMoney(pay);
        g.hud.big('SAUT ACROBATIQUE RÉUSSI', sub, 3.2);
        if (g.audio && g.audio.tone) { g.audio.tone(660, 0.12, 0.08, 'triangle'); setTimeout(() => g.audio.tone(990, 0.2, 0.08, 'triangle'), 120); }
        this.film(v, 'jump');
      } else {
        this.stats.failed++;
        g.hud.big('SAUT ACROBATIQUE RATÉ', !upright ? 'Il faut retomber sur ses roues' : u < j.land ? 'Pas assez loin : prends plus d’élan' : 'Trop de travers', 2.6);
        if (bonus) { g.addMoney(bonus); g.hud.toast(`Cascade : ${label}. ${formatMoney(bonus)}`); }
      }
      return;
    }
    if (bonus) {
      g.addMoney(bonus);
      const big = bonus >= 600 ? 'CASCADE DE MALADE' : bonus >= 250 ? 'CASCADE DE FOU' : 'BELLE CASCADE';
      g.hud.big(big, `${label} · ${formatMoney(bonus)}`, 2.6);
      if (bonus >= 250) this.film(v, 'jump');
    } else if (label) g.hud.toast(label);
  }

  // A passer-by near the landing gets it on the phone (viral.js).
  film(v, kind) {
    const g = this.game;
    if (!g.viral) return;
    for (const p of g.peds.list) {
      if (p.dead || p.inVehicle || p.cop || p.removed) continue;
      if (dist(p.x, p.z, v.x, v.z) < 40 && g.grid.lineOfSight(p.x, p.z, v.x, v.z)) { g.viral.filmed(kind, v.x, v.z); return; }
    }
  }

  // The map: the ramps not done yet, within 300 m (done ones, grey).
  drawMinimap(dot) {
    const pl = this.game.player, px = pl.vehicle ? pl.vehicle.x : pl.x, pz = pl.vehicle ? pl.vehicle.z : pl.z;
    for (const j of JUMPS) {
      if (Math.abs(j.x - px) > 300 || Math.abs(j.z - pz) > 300) continue;
      dot(j.x + j.fx * 4, j.z + j.fz * 4, 3.2, this.done.has(j.id) ? '#8a8a8a' : '#f2b81a', '#141414');
    }
  }
}
