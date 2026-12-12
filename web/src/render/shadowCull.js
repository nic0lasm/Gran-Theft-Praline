// Shadow casters whose shadow cannot reach the view.
//
// The sun's shadow map covers a square of ground round the player, and
// three draws into it everything inside, also what stands behind the
// camera: half the casters, or more, for shadows nobody sees. Here a
// caster's sphere is swept along the sunlight down to the ground (the
// longest its shadow can fall, the relief under it counted); when that
// whole capsule lies outside one plane of the main camera's frustum, its
// shadow lands out of view and it is left out of the map. The batches
// (people, car parts) are tested instance by instance the same way.
//
// The mirrors and the probe read the same map one frame later: a shadow
// seen only in a reflection, out of the view itself, may be missing there.

import * as THREE from 'three';
import { reliefAt } from '../world/relief.js';

export const shadowCull = { on: true, tested: 0, hidden: 0 };

const _frustum = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere();
let live = false, active = false, dx = 0, dy = -1, dz = 0, sinE = 1;
const MAX_LEN = 400; // m along the light (past the shadow map anyway)

// Once per frame, before the main view (and its shadow map) is drawn.
export function shadowCullFrame(camera, sun) {
  shadowCull.tested = shadowCull.hidden = 0;
  live = false;
  if (!shadowCull.on || !sun || !sun.castShadow) return;
  const p = sun.position, t = sun.target.position;
  dx = t.x - p.x; dy = t.y - p.y; dz = t.z - p.z;
  const l = Math.hypot(dx, dy, dz);
  if (!(l > 0)) return;
  dx /= l; dy /= l; dz /= l;
  sinE = -dy;
  if (sinE < 0.03) return; // (a sun on the horizon: shadows without end)
  _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_m, camera.coordinateSystem, camera.reversedDepth);
  live = true;
}

// (the same with the sphere in S: x, y, z, r; see occlusion.js Q)
export const S = new Float64Array(4);
export function shadowOutS() { return shadowOut(S[0], S[1], S[2], S[3]); }

// The capsule from (x, y, z) radius r down the light: out of the view?
export function shadowOut(x, y, z, r) {
  // (down to y 0 under the relief's lowest: the ground the shadow may reach)
  const len = Math.min(MAX_LEN, Math.max(0, y + r) / sinE + r);
  const bx = x + dx * len, by = y + dy * len, bz = z + dz * len;
  const planes = _frustum.planes;
  for (let k = 0; k < 6; k++) {
    const pl = planes[k], n = pl.normal;
    if (n.x * x + n.y * y + n.z * z + pl.constant < -r && n.x * bx + n.y * by + n.z * bz + pl.constant < -r) return true;
  }
  return false;
}

function bent(m) {
  const one = (q) => !(q && q.defines && 'NO_BEND' in q.defines);
  return Array.isArray(m) ? one(m[0]) : one(m);
}

// For the batches (batchCull.js): is the sun's map being drawn now?
export function shadowCullLive() { return active; }

// An object's sphere in the world, the relief under it added and grown by
// its rise across it (kept while the object's matrix stays).
function casterOut(o) {
  const mw = o.matrixWorld.elements, v = o.isInstancedMesh ? o.instanceMatrix.version : -1;
  let c = o._sc;
  if (!c || c.v !== v || c.m[0] !== mw[0] || c.m[12] !== mw[12] || c.m[13] !== mw[13] || c.m[14] !== mw[14] || c.m[2] !== mw[2] || c.m[10] !== mw[10]) {
    const geo = o.geometry;
    if (o.boundingSphere !== undefined) { if (!o.boundingSphere) o.computeBoundingSphere(); _s.copy(o.boundingSphere); } else { if (!geo.boundingSphere) geo.computeBoundingSphere(); _s.copy(geo.boundingSphere); }
    _s.applyMatrix4(o.matrixWorld);
    const p = _s.center;
    c = o._sc || (o._sc = { m: new Float64Array(16), s: new Float64Array(4), v: 0 });
    c.m.set(mw); c.v = v;
    c.s[0] = p.x; c.s[1] = bent(o.material) ? p.y + reliefAt(p.x, p.z) : p.y; c.s[2] = p.z; c.s[3] = _s.radius * 1.2 + 1;
  }
  S.set(c.s);
  return shadowOutS();
}

let installed = false;
export function installShadowCull(renderer) {
  if (installed) return;
  installed = true;
  const F = THREE.Frustum.prototype, orig = F.intersectsObject;
  F.intersectsObject = function (object) {
    if (!orig.call(this, object)) return false;
    if (!active || object.isBatchedMesh || object.isSkinnedMesh || object.userData.noOcclude) return true;
    shadowCull.tested++;
    if (casterOut(object)) { shadowCull.hidden++; return false; }
    return true;
  };
  const sm = renderer.shadowMap, render = sm.render;
  sm.render = function (...a) {
    // (a mirror's render leaves the map as it is: only the main view's draws it)
    if (!this.enabled || (!this.autoUpdate && !this.needsUpdate)) return render.apply(this, a);
    const was = active;
    active = live;
    try { return render.apply(this, a); } finally { active = was; live = false; }
  };
}
