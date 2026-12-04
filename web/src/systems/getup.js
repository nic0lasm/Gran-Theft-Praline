// Getting up after a fall, from the pose the ragdoll left: on the back, sit
// up with the hands behind, tuck the feet in to a squat and rise; on the
// front, push up onto hands and knees, bring one foot forward, kneel, rise.
// The rig (humanoid.js) is animated through a few key poses; the first one
// is the body exactly as it lies, so the fall flows into the getting up.

import * as THREE from 'three';

const J = ['torso', 'head', 'armL', 'elbowL', 'armR', 'elbowR', 'legL', 'kneeL', 'legR', 'kneeR'];
// Key poses: t (s), body offset [x, y, z] and pitch, joint rotations [x, z].
const BACK = [
  { t: 0.65, body: [0, -0.8, -0.5], pitch: -0.25, torso: [0.45, 0], head: [0.25, 0], armL: [0.6, 0.25], elbowL: [-0.2, 0], armR: [0.6, -0.25], elbowR: [-0.2, 0], legL: [-1.4, 0.05], kneeL: [0.7, 0], legR: [-1.25, -0.05], kneeR: [1.5, 0] },
  { t: 1.25, body: [0, -0.43, -0.15], pitch: 0, torso: [0.6, 0], head: [-0.15, 0], armL: [-0.85, 0.15], elbowL: [-0.7, 0], armR: [-0.85, -0.15], elbowR: [-0.7, 0], legL: [-1.5, 0.1], kneeL: [2.0, 0], legR: [-1.35, -0.1], kneeR: [2.1, 0] },
  { t: 1.9 },
];
const FRONT = [
  { t: 0.5, body: [0, 0.16, -0.4], pitch: 1.2, torso: [0, 0], head: [-0.5, 0], armL: [-1.2, 0.12], elbowL: [0, 0], armR: [-1.2, -0.12], elbowR: [0, 0], legL: [-1.2, 0.05], kneeL: [1.57, 0], legR: [-1.2, -0.05], kneeR: [1.57, 0] },
  { t: 1.05, body: [0, -0.4, -0.15], pitch: 0.3, torso: [0.2, 0], head: [0, 0], armL: [-0.6, 0.1], elbowL: [-0.8, 0], armR: [-0.5, -0.1], elbowR: [-0.6, 0], legL: [-1.6, 0.05], kneeL: [1.6, 0], legR: [0.1, 0], kneeR: [1.55, 0] },
  { t: 1.65 },
];
const STAND = { body: [0, 0, 0], pitch: 0, armL: [0, 0.08], armR: [0, -0.08], elbowL: [-0.18, 0], elbowR: [-0.18, 0] };

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
const _v = new THREE.Vector3(), _va = new THREE.Vector3(), _vb = new THREE.Vector3();
const ease = (x) => x * x * (3 - 2 * x);

export class GetUp {
  // h: humanoid as the ragdoll left it; u: getUp() of the ragdoll; ground: y.
  constructor(h, u, ground = 0) {
    this.h = h;
    this.t = 0;
    this.keys = u.faceUp ? BACK : FRONT;
    this.dur = this.keys[this.keys.length - 1].t;
    // Head-to-feet line: the person stands where the feet were, facing
    // along the body (towards the feet on the back, the head on the front).
    const dx = u.pelvis.x - u.head.x, dz = u.pelvis.z - u.head.z, d = Math.hypot(dx, dz) || 1;
    const s = h.root.scale.x;
    this.x = u.pelvis.x + (dx / d) * 0.95 * s;
    this.z = u.pelvis.z + (dz / d) * 0.95 * s;
    this.heading = u.faceUp ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
    const r = h.root;
    // The body's frame relative to the new root, so nothing moves at first.
    const oldQ = r.quaternion.clone(), oldP = r.position.clone();
    r.rotation.order = 'YXZ';
    r.rotation.set(0, this.heading, 0);
    r.position.set(this.x, ground, this.z);
    const qi = r.quaternion.clone().invert();
    h.body.quaternion.copy(qi).multiply(oldQ);
    h.body.position.copy(oldP).sub(r.position).applyQuaternion(qi).multiplyScalar(1 / s);
    h.hips.position.set(0, 0.95, 0);
    h.fall = 0;
    this.start = { bodyQ: h.body.quaternion.clone(), bodyP: h.body.position.clone(), q: {} };
    for (const j of J) this.start.q[j] = h[j].quaternion.clone();
  }

  // Pose at time t; true once standing.
  update(dt) {
    this.t += dt;
    const h = this.h, K = this.keys;
    let i = 0;
    while (i < K.length - 1 && this.t > K[i].t) i++;
    const t0 = i ? K[i - 1].t : 0, k = ease(Math.min(1, (this.t - t0) / (K[i].t - t0)));
    const A = i ? K[i - 1] : null, B = K[i].body ? K[i] : STAND;
    // Body.
    if (A) { _qa.setFromEuler(_e.set(A.pitch, 0, 0)); _va.fromArray(A.body); } else { _qa.copy(this.start.bodyQ); _va.copy(this.start.bodyP); }
    _qb.setFromEuler(_e.set(B.pitch || 0, 0, 0)); _vb.fromArray(B.body || STAND.body);
    h.body.quaternion.slerpQuaternions(_qa, _qb, k);
    h.body.position.lerpVectors(_va, _vb, k);
    for (const j of J) {
      if (A) _qa.setFromEuler(_e.set(...pair(A, j), 'XYZ')); else _qa.copy(this.start.q[j]);
      _qb.setFromEuler(_e.set(...pair(B, j), 'XYZ'));
      h[j].quaternion.slerpQuaternions(_qa, _qb, k);
    }
    return this.t >= this.dur;
  }
}

function pair(K, j) {
  const p = K[j] || STAND[j] || [0, 0];
  return [p[0], 0, p[1]];
}
