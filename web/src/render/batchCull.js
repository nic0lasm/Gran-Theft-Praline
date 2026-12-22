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
//
// The instances are also filed in squares of the ground (CELL metres) with
// the box of their spheres: a square wholly out of the view, or wholly
// behind the blocks, puts aside every instance in it at once, and one
// wholly in view spares them the test against the view's sides. A batch of
// two thousand parked-car parts spread over the city then tests some two
// hundred squares, and only the instances of the few in view. The ones kept
// are taken in their own order (by number), as before: same list, same
// order.

import * as THREE from 'three';
import { writeLods, lodRange } from './batchLod.js';
import { occlusionLive, occludedQ, clearQ, Q } from './occlusion.js';
import { shadowCullLive, shadowOutS, S } from './shadowCull.js';
import { reliefAt } from '../world/relief.js';

const _matrix = new THREE.Matrix4(), _frustum = new THREE.Frustum(), _sphere = new THREE.Sphere();
const _cameraPosition = new THREE.Vector3(), _forward = new THREE.Vector3(), _temp = new THREE.Vector3();
const _range = { start: 0, count: 0 };
const _identity = new THREE.Matrix4();
const SMALL = 64; // instances
const CELL = 64; // metres (squares of the ground for the instances)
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

// The same order from the last frame's (resort): the instances a view drew
// last frame, in the order it drew them, are put back in that order (those
// gone left out, those new after them), then set right by insertion. From
// one frame to the next few change places: some two thousand parked-car
// parts seen from the helicopter took a full merge sort each frame, where
// now a pass over them finds the few out of place. The order wanted is the
// one sortByZ gives: by distance, equal distances by their place in the
// list (a stable sort), which no two instances share, so any sort reaching
// it gives the same list. Past a budget of moves (a camera turned round),
// or with a distance that is not a number, sortByZ itself.
let pos = new Int32Array(0);
export const batchSort = { on: true, check: null, resorted: 0, full: 0 };
function resort(n, far, prev, prevN) {
  if (!batchSort.on || prev === null) return sortByZ(n, far);
  for (let k = 0; k < n; k++) { const i = items[k]; if (i >= pos.length) { const p = new Int32Array(Math.max(i + 1, pos.length * 2)); p.set(pos); pos = p; } pos[i] = k + 1; }
  const a = ord;
  let m = 0;
  for (let j = 0; j < prevN; j++) { const i = prev[j]; if (i < pos.length) { const k = pos[i] - 1; if (k >= 0) { a[m++] = k; pos[i] = 0; } } }
  for (let k = 0; k < n; k++) { const i = items[k]; if (pos[i] !== 0) { a[m++] = k; pos[i] = 0; } }
  // (insertion, a strict order: by distance, then by place in the list)
  let budget = 8 * n + 64;
  for (let j = 1; j < n; j++) {
    const k = a[j], z = zs[k];
    if (z !== z) { batchSort.full++; return sortByZ(n, far); }
    let h = j - 1;
    if (far) { while (h >= 0) { const q = a[h], zq = zs[q]; if (zq < z || (zq === z && q > k)) { a[h + 1] = q; h--; } else break; } }
    else { while (h >= 0) { const q = a[h], zq = zs[q]; if (zq > z || (zq === z && q > k)) { a[h + 1] = q; h--; } else break; } }
    a[h + 1] = k;
    budget -= j - 1 - h;
    if (budget < 0) { batchSort.full++; return sortByZ(n, far); }
  }
  batchSort.resorted++;
  return a;
}

// (batchCells.on = false: every instance tested, as before; comparisons)
export const batchCells = { on: true, sight: true, fastSphere: true, check: false, checked: 0, bad: 0 };

// A batch with nothing of its own in a view (its tests, below, have just
// said so) still had its program, its uniforms and its state set for a draw
// of nothing: left out. One time in 31 it goes through all the same (and
// its first few times), so that its program follows the scene's lights and
// is there when something of it walks into view.
const EVERY = 31, FIRST = 8;
export function skipEmptyBatches(renderer) {
  if (renderer.emptyBatches) return;
  const draw = renderer.renderBufferDirect, seen = new WeakMap();
  const st = renderer.emptyBatches = { on: true, left: 0 };
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (object.isBatchedMesh === true && object._multiDrawCount === 0 && st.on) {
      const n = (seen.get(object) || 0) + 1;
      seen.set(object, n);
      if (n > FIRST && n % EVERY !== 0) { st.left++; return; }
    }
    draw.call(renderer, camera, scene, geometry, material, object, group);
  };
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
  // The squares: cell of each instance (-1: none), its place in the
  // square's list; instances moved since (dirty) are filed again before the
  // next test.
  let cellOf = new Int32Array(0), slotOf = new Int32Array(0), dirtyMark = new Uint8Array(0);
  const cells = new Map(), cellList = [], staleList = [];
  let dirty = [], rebuild = true, fileOn = false;
  const forget = (id) => {
    if (id < n) valid[id] = 0;
    if (fileOn && !rebuild && id < dirtyMark.length && !dirtyMark[id]) { dirtyMark[id] = 1; dirty.push(id); } else if (fileOn && id >= dirtyMark.length) rebuild = true;
  };
  const forgetGeometry = (gid) => {
    const info = mesh._instanceInfo;
    for (let i = 0; i < info.length && i < n; i++) if (info[i].geometryIndex === gid) forget(i);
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
  mesh.addInstance = function (gid) { const id = proto.addInstance.call(this, gid); fit(id + 1); forget(id); range(id); return id; };
  mesh.deleteInstance = function (id) { forget(id); return proto.deleteInstance.call(this, id); };
  mesh.setInstanceCount = function (c) { valid.fill(0); rebuild = true; return proto.setInstanceCount.call(this, c); };
  mesh.setGeometrySize = function (v, i) { valid.fill(0); rebuild = true; return proto.setGeometrySize.call(this, v, i); };

  // The instance's bounding sphere in the batch's frame, as three works it out.
  const sphereOf = (i, geometryId) => {
    fit(i + 1);
    const o = i * 4;
    if (!valid[i]) {
      const gi = mesh._geometryInfo[geometryId];
      let bs = gi !== undefined && geometryId < mesh._geometryCount ? gi.boundingSphere : undefined;
      if (bs === null) { mesh.getBoundingSphereAt(geometryId, _sphere); bs = gi.boundingSphere; }
      if (bs && batchCells.fastSphere) {
        // (three's getMatrixAt, then Sphere.applyMatrix4: the same sums in
        // the same order, read straight from the matrices' data)
        const d = mesh._matricesTexture.image.data, b = i * 16, c = bs.center, x = c.x, y = c.y, z = c.z;
        const e0 = d[b], e1 = d[b + 1], e2 = d[b + 2], e3 = d[b + 3], e4 = d[b + 4], e5 = d[b + 5], e6 = d[b + 6], e7 = d[b + 7];
        const e8 = d[b + 8], e9 = d[b + 9], e10 = d[b + 10], e11 = d[b + 11], e12 = d[b + 12], e13 = d[b + 13], e14 = d[b + 14], e15 = d[b + 15];
        const w = 1 / (e3 * x + e7 * y + e11 * z + e15);
        spheres[o] = (e0 * x + e4 * y + e8 * z + e12) * w;
        spheres[o + 1] = (e1 * x + e5 * y + e9 * z + e13) * w;
        spheres[o + 2] = (e2 * x + e6 * y + e10 * z + e14) * w;
        spheres[o + 3] = bs.radius * Math.sqrt(Math.max(e0 * e0 + e1 * e1 + e2 * e2, e4 * e4 + e5 * e5 + e6 * e6, e8 * e8 + e9 * e9 + e10 * e10));
        if (batchCells.check) {
          mesh.getMatrixAt(i, _matrix);
          mesh.getBoundingSphereAt(geometryId, _sphere).applyMatrix4(_matrix);
          const q = _sphere.center;
          batchCells.checked++;
          if (q.x !== spheres[o] || q.y !== spheres[o + 1] || q.z !== spheres[o + 2] || _sphere.radius !== spheres[o + 3]) batchCells.bad++;
        }
      } else {
        mesh.getMatrixAt(i, _matrix);
        mesh.getBoundingSphereAt(geometryId, _sphere).applyMatrix4(_matrix);
        const c = _sphere.center;
        spheres[o] = c.x; spheres[o + 1] = c.y; spheres[o + 2] = c.z; spheres[o + 3] = _sphere.radius;
      }
      const r = spheres[o + 3], sx = spheres[o], sy = spheres[o + 1], sz = spheres[o + 2];
      tops[i] = sy + r + 0.5 + Math.max(reliefAt(sx, sz), reliefAt(sx + r, sz), reliefAt(sx - r, sz), reliefAt(sx, sz + r), reliefAt(sx, sz - r));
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

  // A square's bounds (b: x0, y0, z0, x1, y1, z1, top, lowest top) only grow while
  // instances come in; once some left, they are worked out again from
  // those still there before the next test.
  const unfile = (i) => {
    const k = cellOf[i];
    if (k === -1) return;
    const c = cellList[k], ids = c.ids, at = slotOf[i], last = ids.pop();
    if (last !== i) { ids[at] = last; slotOf[last] = at; }
    cellOf[i] = -1;
    if (!c.stale) { c.stale = true; staleList.push(c); }
  };
  const grow = (c, i) => {
    const o = i * 4, x = spheres[o], y = spheres[o + 1], z = spheres[o + 2], r = spheres[o + 3], b = c.b;
    if (x - r < b[0]) b[0] = x - r;
    if (y - r < b[1]) b[1] = y - r;
    if (z - r < b[2]) b[2] = z - r;
    if (x + r > b[3]) b[3] = x + r;
    if (y + r > b[4]) b[4] = y + r;
    if (z + r > b[5]) b[5] = z + r;
    if (tops[i] > b[6]) b[6] = tops[i];
    if (tops[i] < b[7]) b[7] = tops[i];
  };
  const file = (i) => {
    const info = mesh._instanceInfo[i];
    if (!info || !info.active) return;
    const o = sphereOf(i, info.geometryIndex);
    const key = Math.floor(spheres[o] / CELL) * 65536 + Math.floor(spheres[o + 2] / CELL);
    let c = cells.get(key);
    if (c === undefined) {
      c = { ids: [], b: new Float64Array(8), stale: false, k: cellList.length };
      c.b.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, -Infinity, Infinity]);
      cells.set(key, c); cellList.push(c);
    }
    cellOf[i] = c.k; slotOf[i] = c.ids.length; c.ids.push(i);
    grow(c, i);
  };
  const refile = () => {
    const len = mesh._instanceInfo.length;
    if (rebuild || cellOf.length < len) {
      rebuild = false; fileOn = true;
      const cap2 = Math.max(len, 64);
      if (cellOf.length < cap2) { cellOf = new Int32Array(cap2 * 2); slotOf = new Int32Array(cap2 * 2); dirtyMark = new Uint8Array(cap2 * 2); }
      cellOf.fill(-1); dirtyMark.fill(0); dirty = [];
      cells.clear(); cellList.length = 0; staleList.length = 0;
      for (let i = 0; i < len; i++) file(i);
      return;
    }
    if (dirty.length) {
      for (let k = 0; k < dirty.length; k++) { const i = dirty[k]; dirtyMark[i] = 0; unfile(i); if (i < len) file(i); }
      dirty.length = 0;
    }
    // (only the squares some instance left)
    for (let k = 0; k < staleList.length; k++) {
      const c = staleList[k];
      if (!c.stale) continue;
      c.stale = false;
      c.b.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, -Infinity, Infinity]);
      for (let j = 0; j < c.ids.length; j++) grow(c, c.ids[j]);
    }
    staleList.length = 0;
  };
  // A square against the view's sides: 0 out, 1 across, 2 wholly in.
  const EPS = 1e-3;
  const boxSide = (b) => {
    const planes = _frustum.planes;
    let all = 2;
    for (let k = 0; k < 6; k++) {
      const p = planes[k], nm = p.normal;
      const px = nm.x > 0 ? b[3] + EPS : b[0] - EPS, py = nm.y > 0 ? b[4] + EPS : b[1] - EPS, pz = nm.z > 0 ? b[5] + EPS : b[2] - EPS;
      if (nm.x * px + nm.y * py + nm.z * pz + p.constant < 0) return 0;
      const qx = nm.x > 0 ? b[0] - EPS : b[3] + EPS, qy = nm.y > 0 ? b[1] - EPS : b[4] + EPS, qz = nm.z > 0 ? b[2] - EPS : b[5] + EPS;
      if (nm.x * qx + nm.y * qy + nm.z * qz + p.constant < 0) all = 1;
    }
    return all;
  };
  // The instances worth testing, by number, in `cand` (count returned);
  // inView[i] set for those of squares wholly in view, inSight[i] for those
  // of squares where nothing can be behind the blocks (occlusion.js clearQ:
  // seen from above, most of them).
  let cand = new Int32Array(0), inView = new Uint8Array(0), inSight = new Uint8Array(0), mark = new Uint8Array(0);
  const gather = (occ) => {
    refile();
    const len = mesh._instanceInfo.length;
    if (cand.length < len) { cand = new Int32Array(len * 2); inView = new Uint8Array(len * 2); inSight = new Uint8Array(len * 2); mark = new Uint8Array(len * 2); }
    let m = 0;
    for (let k = 0; k < cellList.length; k++) {
      const c = cellList[k], ids = c.ids, nI = ids.length;
      if (nI === 0) continue;
      const b = c.b, side = boxSide(b);
      if (side === 0) continue;
      let seen = 0;
      if (occ) {
        Q[0] = b[0] - EPS; Q[1] = b[2] - EPS; Q[2] = b[3] + EPS; Q[3] = b[5] + EPS; Q[4] = b[6] + EPS;
        if (occludedQ()) continue;
        if (batchCells.sight) { Q[4] = b[7] - EPS; seen = clearQ() ? 1 : 0; }
      }
      const w = side === 2 ? 1 : 0;
      for (let j = 0; j < nI; j++) { const i = ids[j]; cand[m++] = i; inView[i] = w; inSight[i] = seen; }
    }
    // (in their own order: sorted when few, else read back in one sweep
    // of the numbers, the same list without the sort's cost)
    if (m * 8 < len) cand.subarray(0, m).sort();
    else {
      for (let q = 0; q < m; q++) mark[cand[q]] = 1;
      let k = 0;
      for (let i = 0; i < len; i++) if (mark[i] === 1) { mark[i] = 0; cand[k++] = i; }
    }
    return m;
  };

  let sent = new Uint32Array(0), sentN = -1, sentTex = null, changed = true;
  // (each view's order of the instances it drew last, see resort)
  const lastOrder = new WeakMap();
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
      const useCells = perObjectFrustumCulled && batchCells.on;
      const l = useCells ? gather(occ) : instanceInfo.length;
      for (let q = 0; q < l; q++) {
        const i = useCells ? cand[q] : q;
        const info = instanceInfo[i];
        if (!info.visible || !info.active) continue;
        const geometryId = info.geometryIndex;
        const o = sphereOf(i, geometryId);
        if (perObjectFrustumCulled && !(useCells && inView[i] === 1) && !inside(o)) continue;
        if (test && !(occ && useCells && inSight[i] === 1) && hidden(sh, i, o)) continue;
        const geometryInfo = geometryInfoList[geometryId];
        _temp.set(spheres[o], spheres[o + 1], spheres[o + 2]);
        zs[used] = _temp.sub(_cameraPosition).dot(_forward);
        lodRange(geometryInfo, spheres[o], spheres[o + 1], spheres[o + 2], spheres[o + 3], _range);
        starts[used] = _range.start; counts[used] = _range.count; items[used] = i;
        used++;
      }
      // (by distance, as three sorts them; from this view's last order)
      let st = lastOrder.get(camera);
      if (st === undefined) lastOrder.set(camera, st = { ids: null, n: 0 });
      const sorted = resort(used, material.transparent, st.ids, st.n);
      if (batchSort.check) batchSort.check(sorted, used, material.transparent, zs);
      if (st.ids === null || st.ids.length < used) st.ids = new Int32Array(Math.max(used, 64) * 2);
      for (let k = 0; k < used; k++) st.ids[k] = items[sorted[k]];
      st.n = used;
      for (let k = 0; k < used; k++) {
        const q = sorted[k];
        multiDrawStarts[multiDrawCount] = starts[q] * bytesPerElement;
        multiDrawCounts[multiDrawCount] = counts[q];
        indirectArray[multiDrawCount] = items[q];
        multiDrawCount++;
      }
    } else {
      const useCells = perObjectFrustumCulled && batchCells.on;
      const l = useCells ? gather(occ) : instanceInfo.length;
      for (let q = 0; q < l; q++) {
        const i = useCells ? cand[q] : q;
        const info = instanceInfo[i];
        if (!info.visible || !info.active) continue;
        const geometryId = info.geometryIndex;
        const o = sphereOf(i, geometryId);
        if (perObjectFrustumCulled && !(useCells && inView[i] === 1) && !inside(o)) continue;
        if (test && !(occ && useCells && inSight[i] === 1) && hidden(sh, i, o)) continue;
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
