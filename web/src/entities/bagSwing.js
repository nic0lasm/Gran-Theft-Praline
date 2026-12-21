// Bags that hang and swing: a handbag on its shoulder strap, a shop's
// paper bag by its handles.
//
// They were fixed to the body: the paper bag turned with the fist, sticking
// out in front at every swing of the arm, and the handbag stood against
// the hip as if glued there through a run, a stop or a gust. Each is now a
// pendulum hung from where it is held (the fist, the top of the strap on
// the shoulder): its middle a point mass on a string of the bag's length,
// dragged along when the hand or the shoulder moves (its inertia makes it
// lag, swing past and back), pulled down by its weight, damped (the strap
// rubs on the coat, the paper on the leg) and pushed by the air going past
// it (the wind less its own speed, a ≈ c·|u|·u). It does not go into the
// body (the handbag rests against the side, the paper bag beside the leg),
// nor further than a cone round the vertical. The bag is then turned about
// where it is held so that it hangs along the string.
//
// The game's clock (BAGS.now) drives it, so it keeps time when the frame
// rate drops; a jump of the holder (a seat, a door) starts it afresh.

import * as THREE from 'three';

// on: off for comparisons; n: bags simulated in the last frame.
export const BAGS = { on: true, n: 0 };

// Per slot: where it is held (pivot, in the bag's own frame), its middle,
// damping ratio, how far it may swing from the vertical (cos of the cone),
// how far into the body (sin), and the air on it (½ρ·Cd·A/m).
const SLOT = {
  // (a handbag of ~0.8 kg, 19 × 25 cm, strap ~0.5 m to the shoulder)
  side: { pv: [0.037, 0.508, 0], c: [0, 0, 0], zeta: 0.5, cone: Math.cos(0.55), inward: 0.06, cd: 0.04 },
  // (a paper bag of ~1 kg by its cord handles, hanging ~0.2 m under the fist)
  handL: { pv: [0, 0, 0], c: [0, -0.2, 0], zeta: 0.16, cone: Math.cos(0.95), inward: 0.14, cd: 0.06 },
};
const STEP = 1 / 90, G = 9.81;
const _A = new THREE.Vector3(), _d = new THREE.Vector3(), _r0 = new THREE.Vector3(), _pv = new THREE.Vector3();
const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _air = { x: 0, y: 0, z: 0 };

// The place the game's rig or avatar gives the bag in its parent (what
// Avatar.hold sets), and whether this bag can swing there.
function baseOf(h, c, out) {
  const m = c.mesh, par = m.parent, rig = h.avatar;
  if (!par) return false;
  if (rig && (par === rig.backHolder || par === rig.leftHolder)) {
    const P = c.at.av;
    out.set(P[0] * (rig.tpl.mirror ? -1 : 1), P[1], P[2]);
    return true;
  }
  if (par === c.rigParent && c.at.rig) { out.fromArray(c.at.rig); return true; }
  return false;
}

// Back to where it is fixed (far off, sitting, lying, in a seat).
export function settleCarry(h) {
  for (const c of h.carry || []) {
    const S = c.sw;
    if (!S || !S.live) continue;
    S.live = false;
    if (baseOf(h, c, _p)) { c.mesh.position.copy(_p); c.mesh.quaternion.identity(); }
  }
}

// One person's bags, after the pose of the frame. root: the person's
// world position (h.root), now: the game's clock, air(x, y, z, out): the
// wind there.
export function swingCarry(h, now, air) {
  for (const c of h.carry || []) {
    const D = SLOT[c.slot];
    if (!D) continue;
    const m = c.mesh;
    if (!BAGS.on || !m.visible || !baseOf(h, c, _p)) { if (c.sw && c.sw.live) { c.sw.live = false; if (baseOf(h, c, _p)) { m.position.copy(_p); m.quaternion.identity(); } } continue; }
    const S = c.sw || (c.sw = { P: new THREE.Vector3(), V: new THREE.Vector3(), A0: new THREE.Vector3(), base: new THREE.Vector3(), par: null, t0: 0, live: false, dev: 0 });
    BAGS.n++;
    const par = m.parent;
    par.updateWorldMatrix(true, false);
    // The pivot in the parent's frame, and in the world.
    _s.copy(m.scale);
    S.base.copy(_p);
    _pv.fromArray(D.pv).multiply(_s).add(S.base);
    _A.copy(_pv).applyMatrix4(par.matrixWorld);
    // The bag's length, its hanging direction when unturned (parent frame).
    _r0.fromArray(D.c).sub(_d.fromArray(D.pv)).multiply(_s);
    const L = _r0.length() * par.matrixWorld.getMaxScaleOnAxis();
    _r0.normalize();
    const dt = S.live ? Math.min(0.1, Math.max(0, now - S.t0)) : 0;
    S.t0 = now;
    if (!S.live || S.par !== par || _A.distanceToSquared(S.A0) > 1) {
      // (first seen, or moved at once: hanging straight down, still)
      S.P.set(_A.x, _A.y - L, _A.z);
      S.V.set(0, 0, 0);
      S.A0.copy(_A);
      S.par = par;
      S.live = true;
    }
    if (dt > 0) {
      // Which way the body is (the bag stays out of it): from the pivot
      // towards the person's axis, level.
      const R = h.root.matrixWorld.elements;
      let ix = R[12] - _A.x, iz = R[14] - _A.z;
      const il = Math.hypot(ix, iz) || 1;
      ix /= il; iz /= il;
      let wx = 0, wy = 0, wz = 0;
      if (air) { air(_A.x, _A.y - L, _A.z, _air); wx = _air.x; wy = _air.y; wz = _air.z; }
      const vAx = (_A.x - S.A0.x) / dt, vAy = (_A.y - S.A0.y) / dt, vAz = (_A.z - S.A0.z) / dt;
      const w0 = Math.sqrt(G / Math.max(0.08, L)), cdamp = 2 * D.zeta * w0;
      const n = Math.min(6, Math.ceil(dt / STEP)), hS = dt / n, P = S.P, V = S.V;
      const floorY = R[13] + 0.04;
      for (let s = 1; s <= n; s++) {
        const t = s / n;
        const ax0 = S.A0.x + (_A.x - S.A0.x) * t, ay0 = S.A0.y + (_A.y - S.A0.y) * t, az0 = S.A0.z + (_A.z - S.A0.z) * t;
        const rx = V.x - vAx, ry = V.y - vAy, rz = V.z - vAz;
        const ux = wx - V.x, uy = wy - V.y, uz = wz - V.z, um = Math.hypot(ux, uy, uz) * D.cd;
        V.x += (-cdamp * rx + um * ux) * hS;
        V.y += (-G - cdamp * ry + um * uy) * hS;
        V.z += (-cdamp * rz + um * uz) * hS;
        P.addScaledVector(V, hS);
        // On its string from the pivot.
        _d.set(P.x - ax0, P.y - ay0, P.z - az0);
        let l = _d.length();
        if (l < 1e-6) { _d.set(0, -1, 0); l = 1; }
        _d.divideScalar(l);
        // Not into the body.
        const inn = _d.x * ix + _d.z * iz;
        if (inn > D.inward) { _d.x -= (inn - D.inward) * ix; _d.z -= (inn - D.inward) * iz; _d.normalize(); }
        // Within its cone round the vertical.
        if (-_d.y < D.cone) {
          const hl = Math.hypot(_d.x, _d.z) || 1, sn = Math.sqrt(1 - D.cone * D.cone);
          _d.set(_d.x / hl * sn, -D.cone, _d.z / hl * sn);
        }
        P.set(ax0 + _d.x * L, ay0 + _d.y * L, az0 + _d.z * L);
        if (P.y < floorY) P.y = floorY;
        // Speed: what is left once the string took its share.
        const rx2 = V.x - vAx, ry2 = V.y - vAy, rz2 = V.z - vAz;
        const rad = rx2 * _d.x + ry2 * _d.y + rz2 * _d.z;
        V.x -= rad * _d.x; V.y -= rad * _d.y; V.z -= rad * _d.z;
      }
      S.A0.copy(_A);
    }
    // Turned about the pivot so that it hangs along the string: the world
    // direction into the parent's frame, from its unturned direction.
    _d.copy(S.P).sub(_A).normalize();
    S.dev = Math.acos(Math.min(1, -_d.y));
    par.matrixWorld.decompose(_p, _qi, _s);
    _d.applyQuaternion(_qi.invert());
    _q.setFromUnitVectors(_r0, _d);
    m.quaternion.copy(_q);
    // (the pivot stays put: position = pivot − q·(pivot − origin))
    _d.fromArray(D.pv).multiply(m.scale).applyQuaternion(_q);
    m.position.copy(_pv).sub(_d);
  }
}
