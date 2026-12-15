// Faster per-instance culling for the batches (batcher.js).
//
// three's BatchedMesh tests each of its instances against the camera before
// every draw (main view, shadow map, mirrors, probe): for each it reads the
// instance's matrix back out of its texture data, moves the geometry's
// bounding sphere by it, then sorts the visible ones front to back. With
// some 8 000 instances (people, car parts) that is done tens of thousands of
// times a frame, though most instances (parked cars, people standing) have
// not moved. Here each instance's sphere in the world is kept from one test
// to the next and only worked out again when its matrix or geometry
// changes; the test, the sort and the lists handed to the draw are three's
// own (same code, same order), so the same instances are drawn in the same
// order.

import * as THREE from 'three';
import { writeLods, lodRange } from './batchLod.js';
import { occlusionLive, occludedQ, Q } from './occlusion.js';
import { shadowCullLive, shadowOutS, S } from './shadowCull.js';
import { reliefAt } from '../world/relief.js';

const _matrix = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const _cameraPosition = new THREE.Vector3(), _forward = new THREE.Vector3(), _temp = new THREE.Vector3();
const _range = { start: 0, count: 0 };
const _identity = new THREE.Matrix4();
const SMALL = 64; // instances
const RANGES_MAX = 96; // matrices sent one by one, beyond: the whole texture

// The visible instances of a draw, in typed arrays (sorting objects with
// Array.sort made garbage on every draw: half a megabyte a frame, and the
// collector's pauses with it). The sort is a stable merge sort on the
// distance, so the order is the one Array.sort gave.
let cap = 0, zs, starts, counts, items, ord, tmp;
const room = (k) => {
  if (k <= cap) return;
  cap = Math.max(k, cap * 2, 1024);
  const z = new Float64Array(cap), s = new Int32Array(cap), c = new Int32Array(cap), it = new Int32Array(cap);
  zs = z; starts = s; counts = c; items = it; ord = new Int32Array(cap); tmp = new Int32Array(cap);
};
function sortByZ(n, far) {
  let a = ord, b = tmp;
  for (let k = 0; k < n; k++) a[k] = k;
  for (let w = 1; w < n; w *= 2) {
    for (let lo = 0; lo < n; lo += 2 * w) {
      const mid = Math.min(lo + w, n), hi = Math.min(lo + 2 * w, n);
      let i = lo, j = mid, k = lo;
      while (i < mid && j < hi) {
        const zi = zs[a[i]], zj = zs[a[j]];
        // (the right one first only when strictly before: stable)
        if (far ? zj > zi : zj < zi) b[k++] = a[j++]; else b[k++] = a[i++];
      }
      while (i < mid) b[k++] = a[i++];
      while (j < hi) b[k++] = a[j++];
    }
    const t = a; a = b; b = t;
  }
  return a;
}

export function fastCulling(mesh) {
  const proto = THREE.BatchedMesh.prototype;
  // (tops: the sphere's top in the world, the relief under it added, for
  // the occlusion of the main view, occlusion.js)
  let n = 0, spheres = new Float64Array(0), valid = new Uint8Array(0), tops = new Float64Array(0);
  const fit = (count) => {
    if (count <= n) return;
    count = Math.max(count, n * 2, 64); // (by doubling: one instance at a time was quadratic)
    const s = new Float64Array(count * 4), v = new Uint8Array(count), t = new Float64Array(count);
    s.set(spheres); v.set(valid); t.set(tops);
    spheres = s; valid = v; tops = t; n = count;
  };
  const forget = (id) => { if (id < n) valid[id] = 0; };
  const forgetGeometry = (gid) => {
    const info = mesh._instanceInfo;
    for (let i = 0; i < info.length && i < n; i++) if (info[i].geometryIndex === gid) valid[i] = 0;
  };
  // Only the matrices that changed go up to the GPU (three sends the whole
  // texture at each change: 2 MB a frame for a dozen moving cars in batches
  // of a thousand parked ones). Ranges are kept only once the texture went
  // up whole, and dropped for a whole send when too many moved.
  let mTex = null, mWhole = true, mN = 0;
  const wentUp = () => { mWhole = false; mN = 0; };
  const range = (id) => {
    const t = mesh._matricesTexture;
    if (t !== mTex) { mTex = t; mWhole = true; mN = 0; t.onUpdate = wentUp; }
    if (mWhole) return;
    if (++mN > RANGES_MAX || mN * 4 > mesh._instanceInfo.length) { t.clearUpdateRanges(); mWhole = true; return; }
    t.addUpdateRange(id * 16, 16);
  };
  mesh.setMatrixAt = function (id, m) { forget(id); proto.setMatrixAt.call(this, id, m); range(id); return this; };
  mesh.setGeometryIdAt = function (id, gid) { forget(id); return proto.setGeometryIdAt.call(this, id, gid); };
  // (each geometry written in, addGeometry included, is followed by its
  // simplified versions, batchLod.js)
  mesh.setGeometryAt = function (gid, geo) { forgetGeometry(gid); const r = proto.setGeometryAt.call(this, gid, geo); writeLods(this, gid, geo); return r; };
  mesh.addInstance = function (gid) { const id = proto.addInstance.call(this, gid); fit(id + 1); valid[id] = 0; range(id); return id; };
  mesh.deleteInstance = function (id) { forget(id); return proto.deleteInstance.call(this, id); };
  mesh.setInstanceCount = function (c) { valid.fill(0); return proto.setInstanceCount.call(this, c); };
  mesh.setGeometrySize = function (v, i) { valid.fill(0); return proto.setGeometrySize.call(this, v, i); };

  // The instance's bounding sphere in the batch's frame, as three works it out.
  const sphereOf = (i, geometryId) => {
    fit(i + 1);
    const o = i * 4;
    if (!valid[i]) {
      mesh.getMatrixAt(i, _matrix);
      mesh.getBoundingSphereAt(geometryId, _sphere).applyMatrix4(_matrix);
      const c = _sphere.center, r = _sphere.radius;
      spheres[o] = c.x; spheres[o + 1] = c.y; spheres[o + 2] = c.z; spheres[o + 3] = r;
      tops[i] = c.y + r + 0.5 + Math.max(reliefAt(c.x, c.z), reliefAt(c.x + r, c.z), reliefAt(c.x - r, c.z), reliefAt(c.x, c.z + r), reliefAt(c.x, c.z - r));
      valid[i] = 1;
    }
    return o;
  };
  const inside = (o) => {
    const planes = _frustum.planes, x = spheres[o], y = spheres[o + 1], z = spheres[o + 2], neg = -spheres[o + 3];
    for (let k = 0; k < 6; k++) {
      const p = planes[k], nm = p.normal;
      if (nm.x * x + nm.y * y + nm.z * z + p.constant < neg) return false;
    }
    return true;
  };

  let sent = new Uint32Array(0), sentN = -1, sentTex = null, changed = true;
  // (in the sun's map: its shadow falls out of view; in the main view:
  // behind the blocks. The numbers go through Q and S, not as arguments.)
  const hidden = (sh, i, o) => {
    const r = spheres[o + 3];
    if (sh) { S[0] = spheres[o]; S[1] = tops[i] - r; S[2] = spheres[o + 2]; S[3] = r * 1.2 + 1; return shadowOutS(); }
    Q[0] = spheres[o] - r; Q[1] = spheres[o + 2] - r; Q[2] = spheres[o] + r; Q[3] = spheres[o + 2] + r; Q[4] = tops[i];
    return occludedQ();
  };
  mesh._updateDrawParameters = function (camera, geometry, material, drawFormat = 'multiDraw') {
    if (camera.isArrayCamera || drawFormat !== 'multiDraw' || material.wireframe) return proto._updateDrawParameters.call(this, camera, geometry, material, drawFormat);
    if (!this._visibilityChanged && !this.perObjectFrustumCulled && !this.sortObjects) return;
    const index = geometry.getIndex();
    const bytesPerElement = index === null ? 1 : index.array.BYTES_PER_ELEMENT;
    const instanceInfo = this._instanceInfo, geometryInfoList = this._geometryInfo;
    const multiDrawStarts = this._multiDrawStarts, multiDrawCounts = this._multiDrawCounts;
    // (a small batch draws all its instances, unsorted unless see-through:
    // the same list for every camera then, and its texture is not sent again)
    const small = instanceInfo.length <= SMALL;
    const perObjectFrustumCulled = this.perObjectFrustumCulled && !small;
    const sortObjects = this.sortObjects && (!small || material.transparent);
    const indirectTexture = this._indirectTexture, indirectArray = indirectTexture.image.data;
    if (perObjectFrustumCulled) {
      _matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
      _frustum.setFromProjectionMatrix(_matrix, camera.coordinateSystem, camera.reversedDepth);
    }
    let multiDrawCount = 0;
    // (behind the blocks, in the main view: the batch stands in the world's frame)
    const occ = !small && occlusionLive(camera) && this.matrixWorld.equals(_identity);
    // (in the sun's map: those whose shadow falls out of view, shadowCull.js)
    const sh = !small && !occ && shadowCullLive() && this.matrixWorld.equals(_identity);
    const test = sh || occ;
    if (sortObjects) {
      _matrix.copy(this.matrixWorld).invert();
      _cameraPosition.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(_matrix);
      _forward.set(0, 0, -1).transformDirection(camera.matrixWorld).transformDirection(_matrix);
      let used = 0;
      room(instanceInfo.length);
      for (let i = 0, l = instanceInfo.length; i < l; i++) {
        const info = instanceInfo[i];
        if (!info.visible || !info.active) continue;
        const geometryId = info.geometryIndex;
        const o = sphereOf(i, geometryId);
        if (perObjectFrustumCulled && !inside(o)) continue;
        if (test && hidden(sh, i, o)) continue;
        const geometryInfo = geometryInfoList[geometryId];
        _temp.set(spheres[o], spheres[o + 1], spheres[o + 2]);
        zs[used] = _temp.sub(_cameraPosition).dot(_forward);
        lodRange(geometryInfo, spheres[o], spheres[o + 1], spheres[o + 2], spheres[o + 3], _range);
        starts[used] = _range.start; counts[used] = _range.count; items[used] = i;
        used++;
      }
      const sorted = sortByZ(used, material.transparent);
      for (let k = 0; k < used; k++) {
        const q = sorted[k];
        multiDrawStarts[multiDrawCount] = starts[q] * bytesPerElement;
        multiDrawCounts[multiDrawCount] = counts[q];
        indirectArray[multiDrawCount] = items[q];
        multiDrawCount++;
      }
    } else {
      for (let i = 0, l = instanceInfo.length; i < l; i++) {
        const info = instanceInfo[i];
        if (!info.visible || !info.active) continue;
        const geometryId = info.geometryIndex;
        const o = sphereOf(i, geometryId);
        if (perObjectFrustumCulled && !inside(o)) continue;
        if (test && hidden(sh, i, o)) continue;
        const geometryInfo = geometryInfoList[geometryId];
        lodRange(geometryInfo, spheres[o], spheres[o + 1], spheres[o + 2], spheres[o + 3], _range);
        multiDrawStarts[multiDrawCount] = _range.start * bytesPerElement;
        multiDrawCounts[multiDrawCount] = _range.count;
        indirectArray[multiDrawCount] = i;
        multiDrawCount++;
      }
    }
    // The list goes up to the GPU only when it differs from the last one
    // sent (each upload is a call of its own: some ninety a frame went up
    // unchanged, the small batches' in every pass).
    if (sentTex !== indirectTexture || sentN !== multiDrawCount) changed = true;
    else {
      changed = false;
      for (let k = 0; k < multiDrawCount; k++) if (sent[k] !== indirectArray[k]) { changed = true; break; }
    }
    if (changed) {
      if (sent.length < indirectArray.length) sent = new Uint32Array(indirectArray.length);
      sent.set(indirectArray.subarray(0, multiDrawCount));
      sentTex = indirectTexture; sentN = multiDrawCount;
      indirectTexture.needsUpdate = true;
    }
    this._multiDrawCount = multiDrawCount;
    this._mergedDrawCount = 0;
    this._multiDrawBytesPerElement = bytesPerElement;
    this._visibilityChanged = false;
  };
}
