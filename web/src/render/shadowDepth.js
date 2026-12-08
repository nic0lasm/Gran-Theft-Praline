// A depth material per kind of shadow caster.
//
// three draws the shadow casters with one shared depth material (a caster
// whose material cuts holes, alpha test and the like, gets its own copy).
// Each time the kind of object changes from one draw to the next (plain,
// instanced, with instance colours, batched, skinned), three finds that
// material's program again: its parameters and key are built anew, about
// seventy times a frame, and a fifth of a megabyte of garbage with them.
// Here, during the shadow pass only, each kind of caster gets its own depth
// material, set up exactly like three's, so each keeps its program. The
// programs and the shadows are the same.
//
// It works through the casters' customDepthMaterial, which three reads for
// every draw of the shadow map: an accessor on Object3D that gives back what
// was set (game code sees only that), and the kind's material while the
// shadow map is drawn. It has to be defined before any object is made
// (the constructor's assignment would make a plain property): import this
// module first.

import * as THREE from 'three';

const KINDS = new Map();
let on = false, renderer = null;
export const shadowDepth = { enabled: true }; // (off for comparisons)

function depthOf(kind) {
  let m = KINDS.get(kind);
  if (!m) { m = new THREE.MeshDepthMaterial(); KINDS.set(kind, m); }
  return m;
}

// The cases where three gives the caster a copy of its own (getDepthMaterial).
function ownCopy(m) {
  return (renderer.localClippingEnabled && m.clipShadows === true && Array.isArray(m.clippingPlanes) && m.clippingPlanes.length !== 0) ||
    (m.displacementMap && m.displacementScale !== 0) || (m.alphaMap && m.alphaTest > 0) || (m.map && m.alphaTest > 0) || m.alphaToCoverage === true;
}

function kindOf(o) {
  const mat = o.material;
  if (Array.isArray(mat)) { for (const m of mat) if (ownCopy(m)) return null; } else if (!mat || ownCopy(mat)) return null;
  const geo = o.geometry;
  if (!geo || geo.morphAttributes.position || geo.morphAttributes.normal || geo.morphAttributes.color) return null;
  if (o.isBatchedMesh) return o._colorsTexture !== null ? 'batchColor' : 'batch';
  if (o.isInstancedMesh) return o.morphTexture !== null ? null : o.instanceColor !== null ? 'instColor' : 'inst';
  if (o.isSkinnedMesh) return 'skin';
  return 'mesh';
}

Object.defineProperty(THREE.Object3D.prototype, 'customDepthMaterial', {
  configurable: true,
  get() {
    if (!on || this._depthMat !== undefined || !this.isMesh) return this._depthMat;
    const kind = kindOf(this);
    return kind ? depthOf(kind) : undefined;
  },
  set(v) { this._depthMat = v; },
});

export function installShadowDepth(r) {
  renderer = r;
  const sm = r.shadowMap, render = sm.render;
  sm.render = function (...args) {
    on = shadowDepth.enabled;
    try { return render.apply(this, args); } finally { on = false; }
  };
}

