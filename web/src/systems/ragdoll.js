// Physical bodies (ragdolls): a person shot, knocked down, blown up or run
// over falls under gravity with loose limbs instead of playing a canned
// fall. Fifteen points (pelvis, chest, head, shoulders, elbows, hands,
// hips, knees, feet) integrated with Verlet, held together by distance
// constraints: a rigid trunk, a neck, two-bone arms and legs, with limits
// so knees do not bend backwards and limbs do not fold into the body. They
// collide with the ground and the walls of the grid, slide with friction,
// and go to sleep once still. Each frame the points are turned back into
// the procedural rig's joints (humanoid.js), which the realistic avatar
// copies as usual.

import * as THREE from 'three';
import { ActiveRagdoll } from './activeRagdoll.js';

// Point indices.
const PEL = 0, CHE = 1, HEA = 2, SHL = 3, SHR = 4, ELL = 5, ELR = 6, HAL = 7, HAR = 8;
const HIL = 9, HIR = 10, KNL = 11, KNR = 12, FOL = 13, FOR = 14;
const N = 15;
// Contact radius (m) and mass of each point.
const RAD = [0.13, 0.14, 0.11, 0.07, 0.07, 0.05, 0.05, 0.05, 0.05, 0.09, 0.09, 0.06, 0.06, 0.05, 0.05];
const MASS = [3, 3, 1.2, 1, 1, 0.6, 0.6, 0.4, 0.4, 1.4, 1.4, 1, 1, 0.6, 0.6];
const TRUNK = [PEL, CHE, SHL, SHR, HIL, HIR];
const GRAV = -9.8;
const STEP = 1 / 90;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);

export class Ragdoll {
  // h: the humanoid; grid: for walls; v: initial velocity {x, y, z};
  // spin: angular velocity (rad/s) about a horizontal axis across v.
  constructor(h, grid, v = { x: 0, y: 0, z: 0 }, spin = 0, ground = 0) {
    this.h = h;
    this.grid = grid;
    this.ground = ground;
    this.p = [];
    this.o = []; // previous positions
    h.root.updateMatrixWorld(true);
    const s = h.root.scale.x;
    this.s = s;
    const at = (obj, x, y, z) => obj.localToWorld(new THREE.Vector3(x, y, z));
    // Where the joints are now, so the fall starts from the current pose.
    const pts = [
      at(h.hips, 0, 0, 0), at(h.hips, 0, 0.53, 0), at(h.head, 0, 0.12, 0),
      at(h.armL, 0, 0, 0), at(h.armR, 0, 0, 0), at(h.elbowL, 0, 0, 0), at(h.elbowR, 0, 0, 0),
      at(h.elbowL, 0, -0.29, 0), at(h.elbowR, 0, -0.29, 0),
      at(h.legL, 0, 0, 0), at(h.legR, 0, 0, 0), at(h.kneeL, 0, 0, 0), at(h.kneeR, 0, 0, 0),
      at(h.kneeL, 0, -0.43, 0), at(h.kneeR, 0, -0.43, 0),
    ];
    // Spin axis: horizontal, across the direction of travel.
    const sp = Math.hypot(v.x, v.z);
    const ax = sp > 0.1 ? new THREE.Vector3(v.z / sp, 0, -v.x / sp) : new THREE.Vector3(1, 0, 0);
    const c = pts[PEL].clone().lerp(pts[CHE], 0.5);
    for (let i = 0; i < N; i++) {
      this.p.push(pts[i].clone());
      // Velocity of this point: the body's plus the spin's (w × r).
      const r = _a.subVectors(pts[i], c);
      const w = _b.copy(ax).multiplyScalar(spin).cross(r);
      this.o.push(pts[i].clone().sub(_c.set(v.x + w.x, v.y + w.y, v.z + w.z).multiplyScalar(STEP)));
    }
    // Constraints: [i, j, rest length, stiffness, kind] (kind 1: only
    // pushes apart, a minimum distance).
    this.cons = [];
    const link = (i, j, k = 1, min = false) => this.cons.push([i, j, pts[i].distanceTo(pts[j]), k, min ? 1 : 0]);
    for (let a = 0; a < TRUNK.length; a++) for (let b = a + 1; b < TRUNK.length; b++) link(TRUNK[a], TRUNK[b]);
    link(CHE, HEA); link(SHL, HEA, 0.5); link(SHR, HEA, 0.5);
    link(SHL, ELL); link(ELL, HAL); link(SHR, ELR); link(ELR, HAR);
    link(HIL, KNL); link(KNL, FOL); link(HIR, KNR); link(KNR, FOR);
    // Limits as minimum distances: a hand cannot reach into its shoulder,
    // a foot into its hip, limbs into the trunk.
    const minD = (i, j, d) => this.cons.push([i, j, d * s, 1, 1]);
    minD(SHL, HAL, 0.2); minD(SHR, HAR, 0.2); minD(HIL, FOL, 0.3); minD(HIR, FOR, 0.3);
    minD(HAL, PEL, 0.14); minD(HAR, PEL, 0.14); minD(HAL, CHE, 0.14); minD(HAR, CHE, 0.14);
    minD(KNL, KNR, 0.12); minD(FOL, FOR, 0.12); minD(HEA, PEL, 0.6);
    this.acc = 0;
    this.still = 0;
    this.asleep = false;
    this.t = 0;
  }

  // A new push (a car, a blast) on a body already down.
  kick(v, spin = 0) {
    this.asleep = false;
    this.still = 0;
    const c = _d.copy(this.p[PEL]).lerp(this.p[CHE], 0.5);
    const sp = Math.hypot(v.x, v.z);
    const ax = sp > 0.1 ? _c.set(v.z / sp, 0, -v.x / sp) : _c.set(1, 0, 0);
    for (let i = 0; i < N; i++) {
      const r = _a.subVectors(this.p[i], c);
      const w = _b.copy(ax).multiplyScalar(spin).cross(r);
      this.o[i].x -= (v.x + w.x) * STEP; this.o[i].y -= (v.y + w.y) * STEP; this.o[i].z -= (v.z + w.z) * STEP;
    }
  }

  // Centre of the pelvis (where the person "is").
  get x() { return this.p[PEL].x; }
  get z() { return this.p[PEL].z; }

  update(dt) {
    this.t += dt;
    if (this.asleep && this.posed) return; // lying still: the last pose holds
    if (!this.asleep) {
      this.acc = Math.min(this.acc + dt, STEP * 6);
      while (this.acc >= STEP) { this.acc -= STEP; this.step(); }
    }
    this.pose();
    this.posed = this.asleep;
  }

  step() {
    const p = this.p, o = this.o, grid = this.grid, g0 = this.ground;
    let move = 0;
    for (let i = 0; i < N; i++) {
      const a = p[i], b = o[i];
      const vx = (a.x - b.x) * 0.995, vy = (a.y - b.y) * 0.995, vz = (a.z - b.z) * 0.995;
      b.copy(a);
      a.x += vx; a.y += vy + GRAV * STEP * STEP; a.z += vz;
      move += vx * vx + vy * vy + vz * vz;
    }
    for (let it = 0; it < 8; it++) {
      for (const c of this.cons) {
        const a = p[c[0]], b = p[c[1]];
        const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
        if (c[4] && d >= c[2]) continue;
        const diff = ((d - c[2]) / d) * c[3];
        const ma = MASS[c[0]], mb = MASS[c[1]], wa = mb / (ma + mb), wb = ma / (ma + mb);
        a.x += dx * diff * wa; a.y += dy * diff * wa; a.z += dz * diff * wa;
        b.x -= dx * diff * wb; b.y -= dy * diff * wb; b.z -= dz * diff * wb;
      }
      this.limits();
      // Ground and walls.
      for (let i = 0; i < N; i++) {
        const a = p[i], b = o[i], r = RAD[i];
        if (a.y < g0 + r) { a.y = g0 + r; if (b.y < a.y) b.y = a.y; } // no bounce to speak of
        if (grid && grid.blocked(a.x, a.z) && !grid.blocked(b.x, b.z)) {
          // Back out of the wall along the axis that crossed into it, with
          // a little rebound.
          const bx = grid.blocked(a.x, b.z), bz = grid.blocked(b.x, a.z);
          if (bx || !bz) { const t = a.x; a.x = b.x; b.x = a.x + (t - a.x) * 0.3; }
          if (bz || !bx) { const t = a.z; a.z = b.z; b.z = a.z + (t - a.z) * 0.3; }
        }
      }
    }
    // Sliding friction on the ground (about 0.6 g).
    for (let i = 0; i < N; i++) {
      const a = p[i], b = o[i];
      if (a.y > g0 + RAD[i] + 0.01) continue;
      const vx = a.x - b.x, vz = a.z - b.z, v = Math.hypot(vx, vz);
      if (v < 1e-7) continue;
      const k = Math.max(0, v - 6 * STEP * STEP) / v;
      b.x = a.x - vx * k; b.z = a.z - vz * k;
    }
    // Asleep once nearly still for half a second (or after 8 s).
    if (move < 2e-6 * N) this.still += STEP; else this.still = 0;
    if (this.still > 0.5 || this.t > 8) this.asleep = true;
  }

  // Knees bend forwards only; heads stay on the front side of the chest
  // plane (no broken necks).
  limits() {
    const p = this.p;
    const up = _a.subVectors(p[CHE], p[PEL]).normalize();
    const right = _b.subVectors(p[SHR], p[SHL]);
    const fwd = _c.crossVectors(right, up).normalize(); // x × y = z
    for (const [hi, kn, fo] of [[HIL, KNL, FOL], [HIR, KNR, FOR]]) {
      const mx = (p[hi].x + p[fo].x) / 2, my = (p[hi].y + p[fo].y) / 2, mz = (p[hi].z + p[fo].z) / 2;
      const d = (p[kn].x - mx) * fwd.x + (p[kn].y - my) * fwd.y + (p[kn].z - mz) * fwd.z;
      if (d < 0) { p[kn].x -= fwd.x * d; p[kn].y -= fwd.y * d; p[kn].z -= fwd.z * d; }
    }
    const hd = _d.subVectors(p[HEA], p[CHE]);
    const back = hd.dot(fwd);
    if (back < -0.06 * this.s) { const k = -0.06 * this.s - back; p[HEA].addScaledVector(fwd, k); }
  }

  // Points → the rig: root at the trunk's frame, limbs aimed at their
  // points (the rig's limbs hang along -y at rest).
  pose() {
    const h = this.h, p = this.p, s = this.s;
    const Y = _a.subVectors(p[CHE], p[PEL]).normalize();
    const X = _b.subVectors(p[SHR], p[SHL]);
    X.addScaledVector(Y, -X.dot(Y)).normalize();
    const Z = _c.crossVectors(X, Y);
    _m.makeBasis(X, Y, Z);
    _q.setFromRotationMatrix(_m);
    const r = h.root;
    r.quaternion.copy(_q);
    // Hips sit 0.95 above the root (rig units).
    r.position.copy(p[PEL]).sub(_d.set(0, 0.95 * s, 0).applyQuaternion(_q));
    h.body.rotation.set(0, 0, 0); h.body.position.set(0, 0, 0);
    h.hips.rotation.set(0, 0, 0); h.hips.position.set(0, 0.95, 0);
    h.torso.rotation.set(0, 0, 0);
    h.fall = 0;
    _qi.copy(_q).invert();
    const aim = (joint, child, from, to, rest) => {
      // Direction in the joint parent's frame (the hips, or the upper limb).
      _d.subVectors(p[to], p[from]).normalize().applyQuaternion(_qi);
      joint.quaternion.setFromUnitVectors(rest, _d);
      if (child) {
        _q2.copy(joint.quaternion).invert();
        return _q2;
      }
      return null;
    };
    const limb = (j1, j2, a, b, c) => {
      _d.subVectors(p[b], p[a]).normalize().applyQuaternion(_qi);
      j1.quaternion.setFromUnitVectors(DOWN, _d);
      _q2.copy(j1.quaternion).invert();
      _d.subVectors(p[c], p[b]).normalize().applyQuaternion(_qi).applyQuaternion(_q2);
      j2.quaternion.setFromUnitVectors(DOWN, _d);
    };
    limb(h.armL, h.elbowL, SHL, ELL, HAL);
    limb(h.armR, h.elbowR, SHR, ELR, HAR);
    limb(h.legL, h.kneeL, HIL, KNL, FOL);
    limb(h.legR, h.kneeR, HIR, KNR, FOR);
    aim(h.head, false, CHE, HEA, UP);
  }

  // Where to stand up, and how the body lies.
  getUp() {
    const p = this.p;
    return { x: (p[FOL].x + p[FOR].x) / 2, z: (p[FOL].z + p[FOR].z) / 2, head: p[HEA].clone(), pelvis: p[PEL].clone(), faceUp: _a.subVectors(p[SHR], p[SHL]).cross(_b.subVectors(p[CHE], p[PEL])).y > 0 };
  }

  hit() {}
  dispose() {}
}

// A body for a fall: the physical one (Jolt) once loaded, else the points.
// opts.alive: a conscious person, who tries to break the fall.
export function makeRagdoll(game, h, v, spin, ground = 0, opts = {}) {
  const w = game.bodies;
  if (w && w.ready) {
    try { return new ActiveRagdoll(w, h, v, spin, ground, opts); } catch (e) { console.warn('ragdoll', e); }
  }
  return new Ragdoll(h, game.grid, v, spin, ground);
}
