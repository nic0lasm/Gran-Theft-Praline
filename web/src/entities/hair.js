// Long hair that moves: ponytails and loose hair swing, lift and stream.
//
// The avatars' hair is sculpted in one piece with the head (and its edges
// on alpha cards), skinned to the skull and, where it lies on the back, to
// the spine: it went everywhere the head went as if lacquered. A ponytail
// is a pendulum hung from where it is tied; loose hair a softer one resting
// against the back. Here each is one:
//
//   - At load (rigHair), the hair is found in the head's meshes: what lies
//     behind the neck and below the back of the skull (the scalp itself
//     stays put). Its vertices are given, in part, to one more joint hung
//     under the head at that point, their share growing from nothing at the
//     root to all of it at the tips; the joint carries the swing.
//   - Each frame (HairSim.update), the hair's tip is a point mass on a
//     string of the hair's length from the root, in the world: dragged
//     along when the head moves (the string pulls it; its inertia makes it
//     lag, overshoot and swing back), pulled back towards where the hair
//     rests by its own spring (stiffness for a pendulum of about two thirds
//     of the length: a ponytail swings at ~1.2 Hz, about the cadence of a
//     walk, so it sways from side to side in step), damped (hair rubs on
//     itself and on the air), and pushed by the air going past it: the wind
//     (systems/wind.js, a rotor's wash included) less its own speed,
//     a ≈ c·|u|·u, so that it streams behind a runner and flies sideways
//     in a gust of a storm (~0.3 rad at 9 m/s, ~1 rad at 15).
//   - Where the hair rests follows the head (a ponytail) or the upper back
//     (hair lying on it), and gravity: bent over, lying down, the hair
//     falls towards the ground rather than staying where the head holds it.
//   - It does not go through the body: never further forward than it rests
//     (a ponytail a little, to the neck), nor below the ground.

import * as THREE from 'three';

// Air on the hair: a = CD·|u|·u, ½ρ·Cd·A/m for a ponytail of ~50 g showing
// ~0.02 m² to the air (Cd ~1): 0.24, and a thinner one more.
const CD = 0.3;

// Off for comparisons; n: hair simulated in the last frame; air: the wind
// at a point (x, y, z, out {x, y, z}), set by the game (systems/wind.js air).
// now: the game's clock (s), set by the game: the hair keeps moving while
// the body's animation clock stands (thrown through the air, a ragdoll).
export const HAIR = { on: true, n: 0, air: null, cd: CD, now: 0 };

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _a = new THREE.Vector3();
const _m = new THREE.Matrix4(), _inv = new THREE.Matrix4();
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// At template build, scene posed as bound and inside its container (world
// matrices up to date). cp(o): a bone's position in container space; inv:
// container world → container space. Returns the template's hair or null.
export function rigHair(scene, bones, byName, inv, cp, info, index) {
  const head = byName.Bip01_Head, neck = byName.Bip01_Neck, spine = byName.Bip01_Spine2 || byName.Bip01_Spine1;
  if (!head || !neck || !spine) return null;
  const meshes = [];
  scene.traverse((o) => { if (o.isSkinnedMesh) meshes.push(o); });
  const sk0 = meshes[0] && meshes[0].skeleton;
  if (!sk0 || meshes.some((m) => m.skeleton.bones.length !== sk0.bones.length)) return null;
  const hp = cp(head), nk = cp(neck);
  const rootY = hp.y + 0.02, backZ = nk.z - 0.045;
  const anchorC = new THREE.Vector3(hp.x, rootY, nk.z - 0.06);
  // Which skeleton slots are the spine's and the neck's (hair lying on the back).
  const spineSet = new Set(sk0.bones.map((b, i) => (/Spine|Neck|Clavicle/.test(b.name) ? i : -1)).filter((i) => i >= 0));
  // Pass 1: the hair's vertices, their depth below the root.
  const found = [];
  let deep = 0, n = 0, back = 0;
  const cen = new THREE.Vector3();
  let cw = 0;
  for (const o of meshes) {
    if (!/head|opacity/i.test(o.material.name || '')) continue;
    const P = o.geometry.attributes.position, J = o.geometry.attributes.skinIndex, W = o.geometry.attributes.skinWeight;
    if (!P || !J || !W) continue;
    const list = [];
    for (let i = 0; i < P.count; i++) {
      o.getVertexPosition(i, _v);
      _v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (_v.z >= backZ || _v.y >= rootY) continue;
      const s = rootY - _v.y;
      list.push(i, s);
      deep = Math.max(deep, s);
      const w = smooth(0, 0.24, s);
      cen.addScaledVector(_v, w * w); cw += w * w;
      n++;
      for (let c = 0; c < 4; c++) if (spineSet.has(J.getComponent(i, c))) back += W.getComponent(i, c);
    }
    if (list.length) found.push({ o, list });
  }
  // (short hair, a bun: nothing hangs)
  if (n < 40 || deep < 0.12 || cw <= 0) return null;
  cen.divideScalar(cw);
  // Hair lying loose on the back (skinned mostly to the spine) or hanging
  // from the head (a ponytail).
  const beta = Math.min(1, back / n), loose = beta > 0.7;
  // The joint: at the root, under the head for a ponytail, under the upper
  // back for loose hair (which goes with the shoulders when the head turns).
  const par = loose ? spine : head;
  const hj = new THREE.Object3D();
  hj.name = 'HairSwing';
  par.updateWorldMatrix(true, false);
  _w.copy(anchorC).applyMatrix4(_inv.copy(inv).invert());
  hj.position.copy(par.worldToLocal(_w));
  par.add(hj);
  hj.updateMatrixWorld(true);
  const hi = sk0.bones.indexOf(par);
  if (hi < 0) { par.remove(hj); return null; }
  const ji = sk0.bones.length;
  for (const o of meshes) {
    const sk = o.skeleton;
    const invJ = new THREE.Matrix4().makeTranslation(-hj.position.x, -hj.position.y, -hj.position.z).multiply(sk.boneInverses[hi]);
    o.bind(new THREE.Skeleton(sk.bones.concat(hj), sk.boneInverses.concat(invJ)), o.bindMatrix);
  }
  // Pass 2: the vertices' share given to the joint (loose hair: from the
  // shoulders down, the rest held by the head and the back).
  const s0 = loose ? 0.08 : 0, s1 = loose ? Math.max(0.2, deep) : 0.24;
  for (const { o, list } of found) {
    const J = o.geometry.attributes.skinIndex, W = o.geometry.attributes.skinWeight;
    for (let k = 0; k < list.length; k += 2) {
      const i = list[k], w = smooth(s0, s1, list[k + 1]);
      if (w <= 0.002) continue;
      let lo = 0;
      for (let c = 1; c < 4; c++) if (W.getComponent(i, c) < W.getComponent(i, lo)) lo = c;
      let sum = 0;
      for (let c = 0; c < 4; c++) if (c !== lo) sum += W.getComponent(i, c);
      const f = sum > 0 ? (1 - w) / sum : 0;
      for (let c = 0; c < 4; c++) if (c !== lo) W.setComponent(i, c, W.getComponent(i, c) * f);
      J.setComponent(i, lo, ji);
      W.setComponent(i, lo, w);
    }
    J.needsUpdate = W.needsUpdate = true;
  }
  const dirC = cen.clone().sub(anchorC);
  const L = Math.max(0.12, deep);
  dirC.normalize();
  const pathTo = (b) => { const p = []; for (let o = b; o && o.isBone; o = o.parent) p.unshift(index.get(o)); return p; };
  return {
    ji, anchorC, dirC, L, beta, loose,
    headPath: pathTo(head), spinePath: pathTo(spine),
    headRest: info[index.get(head)].rest.clone(), spineRest: info[index.get(spine)].rest.clone(),
    // Loose hair: a sheet lying on the back and the shoulders, which hold
    // it; stiffer, well damped, it lifts and shifts rather than swings,
    // takes less of the air (strands together) and no room ahead of it.
    w0: Math.sqrt(9.81 / (0.7 * L)) * (loose ? 1.6 : 1.15),
    zeta: loose ? 0.55 : 0.18,
    fwd: loose ? 0.03 : 0.15,
    cone: Math.cos(loose ? 0.5 : 1.22),
    cd: loose ? 0.45 : 1,
  };
}

const _Mc = new THREE.Matrix4(), _Ms = new THREE.Matrix4(), _Ml = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
const _qH = new THREE.Quaternion(), _qS = new THREE.Quaternion(), _q = new THREE.Quaternion(), _qW = new THREE.Quaternion();
const _pos = new THREE.Vector3(), _scl = new THREE.Vector3();
const _A = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3(), _gr = new THREE.Vector3(), _d = new THREE.Vector3();
const _air = { x: 0, y: 0, z: 0, u: 0 };
const _down = new THREE.Vector3(0, -1, 0), _ahead = new THREE.Vector3(0, 0, 1);
const STEP = 1 / 90;
const LAMBDA = 0.85; // how far gravity takes the hair from where the head holds it

// Container-space matrix of the bone at the end of `path` (rig.bones).
function boneC(rig, path, out) {
  out.copy(rig.tpl.rootParentM);
  for (const i of path) {
    const b = rig.bones[i];
    _Ml.compose(b.position, b.quaternion, _one);
    out.multiply(_Ml);
  }
  return out;
}

export class HairSim {
  constructor(rig, H) {
    this.H = H;
    this.j = rig.skeleton.bones[H.ji];
    this.P = new THREE.Vector3();
    this.V = new THREE.Vector3();
    this.A0 = new THREE.Vector3();
    this.live = false;
    this.ph = ((HAIR.seq = (HAIR.seq || 0) + 1) * 37.1) % 100;
    this.dev = 0; // (angle off where it rests, for tests)
  }

  // After the pose is final, before drawing.
  update(rig, h) {
    const H = this.H, j = this.j;
    const dt = this.t0 === undefined ? 0 : Math.min(0.1, Math.max(0, HAIR.now - this.t0));
    this.t0 = HAIR.now;
    if (!HAIR.on || !j) { if (j) j.quaternion.identity(); this.live = false; return; }
    HAIR.n++;
    // World frame of the container (the person's root, the avatar's turn).
    h.root.updateWorldMatrix(true, false);
    rig.container.updateMatrix();
    _m.multiplyMatrices(h.root.matrixWorld, rig.container.matrix);
    _m.decompose(_pos, _qW, _scl);
    // The head and the upper back now, in container space.
    boneC(rig, H.headPath, _Mc);
    _Mc.decompose(_v, _qH, _scl);
    boneC(rig, H.spinePath, _Ms);
    _Ms.decompose(_v, _qS, _scl);
    // (the root: on the joint's parent)
    _A.copy(j.position).applyMatrix4(H.loose ? _Ms : _Mc).applyMatrix4(_m);
    // (turned since bound: the head's, the back's)
    _qH.multiply(_q.copy(H.headRest).invert());
    _qS.multiply(_q.copy(H.spineRest).invert());
    // Where the hair rests: with the head, or with the back; then gravity.
    const b = H.beta;
    _e.copy(H.dirC).applyQuaternion(_qH).multiplyScalar(1 - b);
    _e.addScaledVector(_d.copy(H.dirC).applyQuaternion(_qS), b);
    _gr.copy(_down).applyQuaternion(_qH).multiplyScalar(1 - b).addScaledVector(_d.copy(_down).applyQuaternion(_qS), b);
    // (to the world)
    _e.applyQuaternion(_qW).normalize();
    _gr.applyQuaternion(_qW).normalize();
    _e.addScaledVector(_down, LAMBDA).addScaledVector(_gr, -LAMBDA).normalize();
    // The body's front (the hair stays behind it).
    _f.copy(_ahead).applyQuaternion(_qS).applyQuaternion(_qW).normalize();
    const L = H.L, A = _A;
    // (first seen, or moved at once: a teleport, a seat)
    if (!this.live || A.distanceToSquared(this.A0) > 2.25) {
      this.P.copy(A).addScaledVector(_e, L);
      this.V.set(0, 0, 0);
      this.A0.copy(A);
      this.live = true;
    }
    // (drawn twice in a frame, or the game paused: as it was)
    if (dt <= 0) { this.apply(); return; }
    const floorY = h.root.matrixWorld.elements[13] + 0.03;
    // The wind at the hair (once a frame).
    let wx = 0, wy = 0, wz = 0;
    if (HAIR.air) {
      HAIR.air(A.x, A.y, A.z, _air);
      // The street's air is not smooth at the scale of a head: eddies off
      // the body and the walls make the hair flutter (2-4 Hz, a quarter of
      // the wind across it, half as much along).
      const u = Math.hypot(_air.x, _air.z);
      if (u > 0.5) {
        const t = HAIR.now + this.ph, ex = (Math.sin(t * 13.1) + Math.sin(t * 21.7 + 1.3)) * 0.125 * u;
        const ea = (Math.sin(t * 17.3 + 2.1) + Math.sin(t * 9.7)) * 0.0625;
        wx = _air.x * (1 + ea) - (_air.z / u) * ex; wz = _air.z * (1 + ea) + (_air.x / u) * ex;
      } else { wx = _air.x; wz = _air.z; }
      wy = _air.y;
    }
    const vAx = (A.x - this.A0.x) / dt, vAy = (A.y - this.A0.y) / dt, vAz = (A.z - this.A0.z) / dt;
    const n = Math.min(6, Math.ceil(dt / STEP)), hS = dt / n;
    const k = H.w0 * H.w0 * L, c = 2 * H.zeta * H.w0;
    const P = this.P, V = this.V;
    for (let s = 1; s <= n; s++) {
      const t = s / n;
      const ax0 = this.A0.x + (A.x - this.A0.x) * t, ay0 = this.A0.y + (A.y - this.A0.y) * t, az0 = this.A0.z + (A.z - this.A0.z) * t;
      _d.set(P.x - ax0, P.y - ay0, P.z - az0).divideScalar(L);
      // spring to rest, damping (relative to the root), the air
      const rx = V.x - vAx, ry = V.y - vAy, rz = V.z - vAz;
      const ux = wx - V.x, uy = wy - V.y, uz = wz - V.z, um = Math.hypot(ux, uy, uz) * HAIR.cd * H.cd;
      V.x += (k * (_e.x - _d.x) - c * rx + um * ux) * hS;
      V.y += (k * (_e.y - _d.y) - c * ry + um * uy) * hS;
      V.z += (k * (_e.z - _d.z) - c * rz + um * uz) * hS;
      P.addScaledVector(V, hS);
      // On its string from the root.
      _d.set(P.x - ax0, P.y - ay0, P.z - az0);
      let l = _d.length();
      if (l < 1e-6) { _d.copy(_e); l = 1; }
      _d.divideScalar(l);
      // Not through the body: no further forward than it rests (a little).
      const ahead = (_d.x - _e.x) * _f.x + (_d.y - _e.y) * _f.y + (_d.z - _e.z) * _f.z;
      if (ahead > H.fwd) { _d.addScaledVector(_f, H.fwd - ahead).normalize(); }
      // Not more than ~70° from where it rests.
      const cs = _d.dot(_e);
      if (cs < H.cone) {
        // (onto the cone's edge, on the side where it went)
        _d.addScaledVector(_e, -cs);
        const lp = _d.length();
        if (lp < 1e-4) _d.copy(_f).addScaledVector(_e, -_f.dot(_e)).negate().normalize(); else _d.divideScalar(lp);
        _d.multiplyScalar(Math.sqrt(1 - H.cone * H.cone)).addScaledVector(_e, H.cone);
      }
      P.set(ax0 + _d.x * L, ay0 + _d.y * L, az0 + _d.z * L);
      if (P.y < floorY) { P.y = floorY; _d.set(P.x - ax0, P.y - ay0, P.z - az0).normalize(); P.set(ax0 + _d.x * L, ay0 + _d.y * L, az0 + _d.z * L); }
      // Speed: what is left once the string and the body took theirs.
      const rx2 = V.x - vAx, ry2 = V.y - vAy, rz2 = V.z - vAz;
      const rad = rx2 * _d.x + ry2 * _d.y + rz2 * _d.z;
      V.x -= rad * _d.x; V.y -= rad * _d.y; V.z -= rad * _d.z;
      const fa = (V.x - vAx) * _f.x + (V.y - vAy) * _f.y + (V.z - vAz) * _f.z;
      if (ahead > H.fwd && fa > 0) { V.x -= fa * _f.x * 0.8; V.y -= fa * _f.y * 0.8; V.z -= fa * _f.z * 0.8; }
    }
    this.A0.copy(A);
    _d.copy(P).sub(A).normalize();
    this.dev = Math.acos(Math.min(1, _d.dot(_e)));
    this.apply();
  }

  // The joint turned so that the hair, bound along dirC, points at the tip.
  apply() {
    const H = this.H, j = this.j;
    // Hair direction now (world) → the parent bone's frame: the world to
    // the container (_qW⁻¹), then out of the bone's container rotation
    // (turned since bound × its rotation when bound).
    const qT = H.loose ? _qS : _qH, rest = H.loose ? H.spineRest : H.headRest;
    _d.copy(this.P).sub(this.A0).normalize();
    _d.applyQuaternion(_q.copy(_qW).invert());
    _d.applyQuaternion(_q.copy(qT).multiply(rest).invert());
    _v.copy(H.dirC).applyQuaternion(_q.copy(rest).invert());
    j.quaternion.setFromUnitVectors(_v, _d);
  }
}
