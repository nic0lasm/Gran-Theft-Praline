// Spatial chunks for the meshes that span the whole Presqu'île.
//
// Many things in the city are built as one mesh over the whole zone: the
// shop fronts merged together, the buildings' batch, the trees, lamps and
// benches as one InstancedMesh per kind. Their bounds cover a kilometre,
// so the camera never leaves one out: every frame draws all of them, in
// the main view and again in the sun's shadow map (which only covers the
// ~200 m round the player), whatever the camera looks at.
//
// Such a mesh is drawn here as cells of CELL metres instead, under the
// mesh itself (so they move, show and hide with it; in boxes, see
// binTree), each with its own bounds, which three culls per camera and
// per shadow pass. Nothing is
// copied that the GPU would hold twice: a plain mesh's cells share its
// vertex buffers and differ only by a range of one reordered index; an
// InstancedMesh's cells share its geometry and take their instances.
//
// The source keeps everything the game uses (geometry, instances,
// material, `visible`): it is only hidden from the cameras through its
// layer mask, as the batcher does. When the game changes it (a geometry
// rebuilt, instances moved, a different count), its cells are rebuilt; a
// source that keeps changing (moving things) goes back to drawing itself.
// userData.noChunk keeps a mesh out.
//
// An InstancedMesh whose geometry has a lighter version (geometry.userData.
// far: the trees' trunks) draws it in the cells beyond FAR_AT metres of the
// camera.

import * as THREE from 'three';
import { freeAfterUpload } from './release.js';
import { reliefMaxOver } from '../world/relief.js';
import { branchTouched } from './emptyBranches.js';
import { occludersOf, occludersSpan, allOccluded, noneOccluded, occlusionLive } from './occlusion.js';

const SIZES = [96, 128, 192, 256, 384]; // cell sides tried, in metres
// A cell is one more draw call per pass: worth it only for so many
// triangles (the size picked is the smallest whose cells hold that many on
// average; none: the mesh stays whole).
const CELL_TRIS = 8000;
const BIG_TRIS = 60000; // (see cellSize)
const MIN_EXTENT = 180; // a mesh narrower than this is culled well enough as it is
const MIN_INST = 16; // (instanced meshes)
const SCAN_EVERY = 90; // frames between two scans for new meshes
const HOT = 3; // changes within a few seconds: a moving thing, left alone
const FAR_AT = 70, NEAR_AT = 62; // metres to a cell's bounds (hysteresis)
// A plain mesh's far cells leave out their small triangles (every edge
// under SMALL m: mouldings, handles, stickers, the goods in a shop) beyond
// LOD_AT m, where such a triangle covers two or three pixels at most. The
// cell's index holds its large triangles first, so the far version is
// only a shorter draw range over the same buffers.
let SMALL = 0.3, LOD_AT = 85, LOD_NEAR = 76;
export const chunkLod = { on: true };
// Small things far off: an instanced cell of things under CULL_SIZE m
// (largest side of the geometry times the largest instance scale: bins,
// bollards, terrace tables and chairs, planters) is not drawn in the main
// view beyond CULL_K times that size (userData.cullAt, tested in
// occlusion.js; 1 m: 200 m, where it covers five pixels of a 1080p
// screen). Not what glows (lamps, signs: their lights carry far at
// night), nor a source with userData.noCull. A plain source may give its
// cells a distance of its own (userData.cullAt).
const CULL_SIZE = 5, CULL_K = 200, CULL_MIN = 60;
export const chunkCull = { on: true };
// Groups of cells drawn as one (see Chunker.supers): levels of grouping
// (1: 2x2 cells, 2: 4x4 as well).
const SUP_LEVELS = 2;
export const chunkSupers = { on: true };
function glows(mat) {
  for (const m of Array.isArray(mat) ? mat : [mat]) {
    if (!m) continue;
    if (m.emissiveMap || (m.emissive && m.emissive.r + m.emissive.g + m.emissive.b > 0) || m.blending === THREE.AdditiveBlending || m.userData.nightK !== undefined) return true;
  }
  return false;
}
// The same for a small mesh on its own (a car's glass, a kiosk, a sign on a
// pole far across the river): tagged once, at the scan, never under
// CULL_LONE m; not what hangs on a skeleton (a passer-by's bag), nor what
// glows.
const CULL_LONE = 150;
function tagSmall(o) {
  if (o._chTag) return;
  o._chTag = true;
  if (!chunkCull.on || !o.isMesh || o.isInstancedMesh || o.isBatchedMesh || o.isSkinnedMesh || o.userData.chunk || o.userData.cullAt !== undefined || o.userData.noCull || o.frustumCulled === false) return;
  for (let q = o.parent; q; q = q.parent) if (q.isBone || q.isSkinnedMesh) return;
  const g = o.geometry;
  if (!g || !g.attributes.position) return;
  if (!g.boundingBox) {
    if (!g.attributes.position.array.length) return; // (arrays let go)
    g.computeBoundingBox();
  }
  const bb = g.boundingBox;
  if (bb.isEmpty()) return;
  const side = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) * o.matrixWorld.getMaxScaleOnAxis();
  if (!(side > 0) || side >= CULL_SIZE || glows(o.material)) return;
  o.userData.cullAt = Math.max(CULL_LONE, CULL_K * side);
}
function cullAtOf(src, a, list) {
  if (!chunkCull.on || src.userData.noCull) return 0;
  if (src.userData.cullAt) return src.userData.cullAt;
  if (!src.isInstancedMesh || glows(src.material)) return 0;
  const g = src.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const bb = g.boundingBox;
  const side = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z);
  let sc = 0;
  for (const i of list) {
    const o = i * 16;
    sc = Math.max(sc, a[o] * a[o] + a[o + 1] * a[o + 1] + a[o + 2] * a[o + 2], a[o + 4] * a[o + 4] + a[o + 5] * a[o + 5] + a[o + 6] * a[o + 6], a[o + 8] * a[o + 8] + a[o + 9] * a[o + 9] + a[o + 10] * a[o + 10]);
  }
  const size = side * Math.sqrt(sc);
  if (!(size > 0) || size >= CULL_SIZE) return 0;
  return Math.max(CULL_MIN, CULL_K * size);
}

const _box = new THREE.Box3(), _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _s = new THREE.Sphere(), _cam = new THREE.Vector3();

function extent(o) {
  const g = o.geometry;
  if (o.isInstancedMesh) {
    if (o.count < MIN_INST) return 0;
    _box.makeEmpty();
    const a = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) _box.expandByPoint(_v.set(a[i * 16 + 12], 0, a[i * 16 + 14]));
  } else {
    if (!g.boundingBox) g.computeBoundingBox();
    _box.copy(g.boundingBox);
  }
  if (_box.isEmpty()) return 0;
  const sx = o.matrixWorld.getMaxScaleOnAxis();
  return Math.max(_box.max.x - _box.min.x, _box.max.z - _box.min.z) * sx;
}

function eligible(o) {
  if (!o.isMesh || o.isBatchedMesh || o.isSkinnedMesh || o.userData.noChunk || o.userData.chunk || o.userData.batch) return false;
  if (o.frustumCulled === false || o.layers.mask === 0) return false;
  const g = o.geometry;
  if (!g || !g.attributes.position || Object.keys(g.morphAttributes).length || o.morphTargetInfluences) return false;
  if (g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (o.isInstancedMesh) {
    if (o.morphTexture) return false;
  } else {
    if ((g.index ? g.index.count : g.attributes.position.count) / 3 < 2 * CELL_TRIS) return false;
    for (const a of Object.values(g.attributes)) if (a.isInstancedBufferAttribute) return false;
    if (Array.isArray(o.material) && !g.groups.length) return false;
  }
  return extent(o) > MIN_EXTENT;
}

let CELL = 96;
const cellOf = (x, z) => (Math.floor(x / CELL) + 512) * 1024 + (Math.floor(z / CELL) + 512);

// The cell side for this mesh (see CELL_TRIS), or 0.
function cellSize(o) {
  const g = o.geometry, pos = g.attributes.position;
  const per = (g.index ? g.index.count : pos.count) / 3;
  const pts = [];
  if (o.isInstancedMesh) {
    const a = o.instanceMatrix.array;
    for (let i = 0; i < o.count; i++) pts.push(a[i * 16 + 12], a[i * 16 + 14]);
  } else {
    // (a sample of the vertices stands for the triangles)
    const step = Math.max(1, Math.floor(pos.count / 20000));
    for (let i = 0; i < pos.count; i += step) pts.push(pos.getX(i), pos.getZ(i));
  }
  const total = o.isInstancedMesh ? per * o.count : per;
  const sc = o.matrixWorld.getMaxScaleOnAxis() || 1;
  // (userData.cellMin: no smaller cells, and cut at that size whatever the
  // count: many like things spread wide, the trees of the woods)
  const min = o.userData.cellMin || 0;
  for (const s of SIZES) {
    if (s < min) continue;
    const set = new Set(), c = s / sc;
    for (let i = 0; i < pts.length; i += 2) set.add((Math.floor(pts[i] / c) + 512) * 1024 + (Math.floor(pts[i + 1] / c) + 512));
    if (set.size >= 2 && (min || total / set.size >= CELL_TRIS)) return c;
    // (the largest size: a mesh spread thin over the whole city, the
    // ground, the kerbs, the Christmas trees at the shop doors, holds
    // fewer per cell, but drawn whole it costs hundreds of thousands of
    // triangles in every view)
    if (s === SIZES[SIZES.length - 1] && set.size >= 2 && total >= BIG_TRIS) return c;
  }
  return 0;
}

// A plain mesh: one index, its triangles sorted by cell (and by material
// group within a cell), and a geometry per cell over the same attributes.
function meshCells(src) {
  const g = src.geometry, pos = g.attributes.position, idx = g.index ? g.index.array : null;
  const nTri = Math.floor((idx ? g.index.count : pos.count) / 3);
  const multi = Array.isArray(src.material);
  const groups = multi ? g.groups : [{ start: 0, count: nTri * 3, materialIndex: 0 }];
  const triKey = new Int32Array(nTri).fill(-1), triGroup = new Uint16Array(nTri);
  // (one material: a second "group" per cell for the small triangles, see SMALL)
  const lod = !multi && !src.userData.noLod;
  const s2 = lod ? (SMALL / (src.matrixWorld.getMaxScaleOnAxis() || 1)) ** 2 : 0;
  const p = pos.array, st = pos.isInterleavedBufferAttribute ? pos.data.stride : pos.itemSize, off = pos.isInterleavedBufferAttribute ? pos.offset : 0;
  const X = (v) => (pos.isInterleavedBufferAttribute || pos.normalized ? pos.getX(v) : p[v * st + off]);
  const Z = (v) => (pos.isInterleavedBufferAttribute || pos.normalized ? pos.getZ(v) : p[v * st + off + 2]);
  const ids = new Map();
  groups.forEach((gr, gi) => {
    const t0 = Math.floor(gr.start / 3), t1 = Math.min(nTri, Math.floor((gr.start + Math.min(gr.count, nTri * 3 - gr.start)) / 3));
    for (let t = t0; t < t1; t++) {
      const a = idx ? idx[t * 3] : t * 3, b = idx ? idx[t * 3 + 1] : t * 3 + 1, c = idx ? idx[t * 3 + 2] : t * 3 + 2;
      const k = cellOf((X(a) + X(b) + X(c)) / 3, (Z(a) + Z(b) + Z(c)) / 3);
      let id = ids.get(k);
      if (id === undefined) { id = ids.size; ids.set(k, id); }
      triKey[t] = id; triGroup[t] = gi;
      if (lod) {
        _v.fromBufferAttribute(pos, a); _w.fromBufferAttribute(pos, b); _u.fromBufferAttribute(pos, c);
        if (_v.distanceToSquared(_w) < s2 && _w.distanceToSquared(_u) < s2 && _u.distanceToSquared(_v) < s2) triGroup[t] = 1;
      }
    }
  });
  const nCells = ids.size;
  if (nCells < 2) return null;
  // (the cells in the order of their groups, see Chunker.supers: a group's
  // cells then lie side by side in the index, one draw range)
  const keyOf = [...ids.keys()], byRank = keyOf.slice().sort(supCmp), rank = new Int32Array(nCells);
  byRank.forEach((k, r) => { rank[ids.get(k)] = r; });
  for (let t = 0; t < nTri; t++) if (triKey[t] >= 0) triKey[t] = rank[triKey[t]];
  // Counting sort by (cell, group).
  const G = lod ? 2 : groups.length, counts = new Uint32Array(nCells * G + 1);
  for (let t = 0; t < nTri; t++) if (triKey[t] >= 0) counts[triKey[t] * G + triGroup[t] + 1]++;
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  const starts = counts.slice();
  const big = pos.count > 65535;
  const out = big ? new Uint32Array(counts[counts.length - 1] * 3) : new Uint16Array(counts[counts.length - 1] * 3);
  for (let t = 0; t < nTri; t++) {
    if (triKey[t] < 0) continue;
    const s = starts[triKey[t] * G + triGroup[t]]++ * 3;
    out[s] = idx ? idx[t * 3] : t * 3; out[s + 1] = idx ? idx[t * 3 + 1] : t * 3 + 1; out[s + 2] = idx ? idx[t * 3 + 2] : t * 3 + 2;
  }
  const index = new THREE.BufferAttribute(out, 1);
  const cells = [];
  for (let c = 0; c < nCells; c++) {
    const a = counts[c * G] * 3, b = counts[(c + 1) * G] * 3;
    if (b <= a) continue;
    const cg = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) cg.setAttribute(name, at);
    cg.setIndex(index);
    if (multi) {
      for (let k = 0; k < G; k++) {
        const s = counts[c * G + k] * 3, e = counts[c * G + k + 1] * 3;
        if (e > s) cg.addGroup(s, e - s, groups[k].materialIndex);
      }
    } else {
      cg.setDrawRange(a, b - a);
      // (the large triangles alone, for the far cell)
      if (lod) {
        // (worth it, and not a mesh of fine triangles that would fall apart)
        const big = counts[c * G + 1] * 3 - a;
        if (big < (b - a) * 0.9 && big > (b - a) * 0.3) cg.userData.lod = { full: b - a, far: big };
      }
    }
    // Bounds of the cell's own vertices.
    _box.makeEmpty();
    for (let i = a; i < b; i++) _box.expandByPoint(_v.fromBufferAttribute(pos, out[i]));
    cg.boundingBox = _box.clone();
    cg.boundingSphere = _box.getBoundingSphere(new THREE.Sphere());
    cg.userData.cellKey = byRank[c];
    cg.userData.full = [a, b];
    cells.push(cg);
  }
  // (one material: what each cell draws far off, all of them one after
  // the other in a second index, for the groups seen from afar)
  if (!multi && cells.some((cg) => cg.userData.lod)) {
    let n = 0;
    for (const cg of cells) { const [a, b] = cg.userData.full; n += cg.userData.lod ? cg.userData.lod.far : b - a; }
    const far = big ? new Uint32Array(n) : new Uint16Array(n);
    let at = 0;
    for (const cg of cells) {
      const [a, b] = cg.userData.full, len = cg.userData.lod ? cg.userData.lod.far : b - a;
      far.set(out.subarray(a, a + len), at);
      cg.userData.far = [at, at + len];
      at += len;
    }
    cells.farIndex = new THREE.BufferAttribute(far, 1);
  }
  return cells;
}

// The order of cells by their groups (SUP_LEVELS), then by themselves.
function supCmp(a, b) {
  const ax = Math.floor(a / 1024), az = a % 1024, bx = Math.floor(b / 1024), bz = b % 1024;
  for (let L = SUP_LEVELS; L >= 0; L--) {
    const d = (ax >> L) - (bx >> L) || (az >> L) - (bz >> L);
    if (d) return d;
  }
  return 0;
}

// An InstancedMesh whose instances changed (moved, shown, recoloured) but
// all stayed in their cells: copied into the cells it has, in place.
// Rebuilding them (new meshes, the old ones disposed) cost tens of
// milliseconds each time, for terraces set out or taken in.
function refreshInstCells(src, kids, cell) {
  if (!kids.length || kids.some((k) => !k.isInstancedMesh || !k.userData.srcIdx)) return false;
  const a = src.instanceMatrix.array, n = src.count;
  let total = 0;
  const prev = CELL;
  CELL = cell;
  try {
    for (const k of kids) {
      if (k.userData.superOf) continue; // (groups: copied below with their cells)
      const list = k.userData.srcIdx, key = k.userData.cellKey;
      total += list.length;
      for (const i of list) if (i >= n || cellOf(a[i * 16 + 12], a[i * 16 + 14]) !== key) return false;
    }
  } finally { CELL = prev; }
  if (total !== n) return false;
  const g = src.geometry;
  cellsVer++; // (the cells' bounds change: see groupOut)
  src._cellsV = (src._cellsV || 0) + 1;
  const instAttrs = Object.entries(g.attributes).filter(([, at]) => at.isInstancedBufferAttribute);
  for (const k of kids) {
    const list = k.userData.srcIdx, ma = k.instanceMatrix.array;
    list.forEach((i, j) => { for (let c = 0; c < 16; c++) ma[j * 16 + c] = a[i * 16 + c]; });
    k.instanceMatrix.needsUpdate = true;
    if (src.instanceColor) {
      if (!k.instanceColor) return false;
      const ca = src.instanceColor.array, s = src.instanceColor.itemSize, ka = k.instanceColor.array;
      list.forEach((i, j) => { for (let c = 0; c < s; c++) ka[j * s + c] = ca[i * s + c]; });
      k.instanceColor.needsUpdate = true;
    }
    for (const [name, at] of instAttrs) {
      const ka = k.geometry.attributes[name];
      if (!ka || k.geometry === g) return false;
      const s = at.itemSize;
      list.forEach((i, j) => { for (let c = 0; c < s; c++) ka.array[j * s + c] = at.array[i * s + c]; });
      ka.needsUpdate = true;
    }
    k.computeBoundingSphere();
    k.computeBoundingBox();
  }
  return true;
}

// One InstancedMesh over the source's geometry, with the instances of list
// (per-instance attributes of the geometry sliced).
function instMesh(src, list) {
  const g = src.geometry, a = src.instanceMatrix.array;
  const instAttrs = Object.entries(g.attributes).filter(([, at]) => at.isInstancedBufferAttribute);
  let geo = g;
  if (instAttrs.length) {
    geo = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(g.attributes)) {
      if (!at.isInstancedBufferAttribute) { geo.setAttribute(name, at); continue; }
      const s = at.itemSize, arr = new at.array.constructor(list.length * s);
      list.forEach((i, j) => { for (let c = 0; c < s; c++) arr[j * s + c] = at.array[i * s + c]; });
      geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, s, at.normalized, at.meshPerAttribute));
    }
    if (g.index) geo.setIndex(g.index);
    for (const gr of g.groups) geo.addGroup(gr.start, gr.count, gr.materialIndex);
    geo.boundingBox = g.boundingBox; geo.boundingSphere = g.boundingSphere;
    geo.userData.chunkOwned = true;
  }
  const m = new THREE.InstancedMesh(geo, src.material, list.length);
  const ma = m.instanceMatrix.array;
  list.forEach((i, j) => { for (let c = 0; c < 16; c++) ma[j * 16 + c] = a[i * 16 + c]; });
  if (src.instanceColor) {
    const ca = src.instanceColor.array, s = src.instanceColor.itemSize;
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * s), s);
    list.forEach((i, j) => { for (let c = 0; c < s; c++) m.instanceColor.array[j * s + c] = ca[i * s + c]; });
  }
  m.computeBoundingSphere();
  m.computeBoundingBox();
  m.userData.srcIdx = list;
  return m;
}

// An InstancedMesh: its instances by cell, one InstancedMesh per cell over
// the same geometry (per-instance attributes of the geometry sliced).
function instCells(src) {
  const n = src.count, a = src.instanceMatrix.array;
  const byCell = new Map();
  for (let i = 0; i < n; i++) {
    const k = cellOf(a[i * 16 + 12], a[i * 16 + 14]);
    let l = byCell.get(k);
    if (!l) { l = []; byCell.set(k, l); }
    l.push(i);
  }
  if (byCell.size < 2) return null;
  const cells = [];
  for (const [key, list] of byCell) {
    const m = instMesh(src, list);
    m.userData.cellKey = key;
    cells.push(m);
  }
  return cells;
}

// A group of plain cells: one draw range over the cells, side by side in
// the index (see meshCells), and one over what they draw far off.
function plainGroup(src, leaves, farIndex) {
  const range = (k) => {
    let a = Infinity, b = -Infinity, n = 0;
    for (const c of leaves) { const r = c.geometry.userData[k]; if (r[0] < a) a = r[0]; if (r[1] > b) b = r[1]; n += r[1] - r[0]; }
    return n === b - a ? [a, b] : null;
  };
  const geo = (index, r) => {
    const g = new THREE.BufferGeometry();
    for (const [name, at] of Object.entries(leaves[0].geometry.attributes)) g.setAttribute(name, at);
    g.setIndex(index);
    g.setDrawRange(r[0], r[1] - r[0]);
    _box.makeEmpty();
    for (const c of leaves) _box.union(c.geometry.boundingBox);
    g.boundingBox = _box.clone();
    g.boundingSphere = _box.getBoundingSphere(new THREE.Sphere());
    return g;
  };
  const full = range('full');
  if (!full) return null;
  const far = farIndex ? range('far') : null;
  if (farIndex && !far) return null;
  const m = new THREE.Mesh(geo(leaves[0].geometry.index, full), src.material);
  m.userData.geos = { full: m.geometry, far: far ? geo(farIndex, far) : null };
  return m;
}

// Boxes of cells. Each cell is an object of the scene, and three walks
// every one of them in each view, the sun's map and the mirrors included,
// to ask its frustum about it: some four thousand cells a frame on foot,
// nineteen in twenty of them out of sight. Here the cells (and their
// groups) are put in boxes of 2x2, 4x4 and 8x8 cells (BIN_LEVELS), plain
// objects under the source, one inside the other; before each view (and
// the sun's map) a box wholly out of its frustum is hidden for that draw,
// and the renderer skips what is inside without looking. Its sphere holds
// its cells' spheres as three tests them, grown by the highest relief
// under it (groupOut): out of one plane, each cell would have been found
// out of view on its own, so the same cells are drawn. A group comes
// first in its box, before its cells, as installSupers wants.
const BIN_LEVELS = 3; // (>= SUP_LEVELS: each group has a box of its own)
export const chunkBins = { on: true, tested: 0, hidden: 0 }; // (off for comparisons)
const BINS = new Set(); // boxes at the top, under their sources
const cellKey = (k) => (k.isInstancedMesh ? k.userData.cellKey : k.geometry.userData.cellKey);
function binTree(o, kids, sups) {
  // (each node: a cell at level 0, a group at its level; its place at
  // that level)
  const nodes = [];
  for (const k of kids) { const key = cellKey(k); nodes.push({ m: k, L: 0, x: Math.floor(key / 1024), z: key % 1024 }); }
  for (const S of sups) nodes.push({ m: S, L: S.userData.level, x: Math.floor(S.userData.key / 1024), z: S.userData.key % 1024 });
  // (boxes by level and place, made as needed)
  const boxes = new Map();
  const boxOf = (B, x, z) => {
    const id = B * 1e9 + x * 4096 + z;
    let b = boxes.get(id);
    if (!b) {
      b = { B, x, z, head: null, items: [], leaves: [] };
      boxes.set(id, b);
      if (B < BIN_LEVELS) boxOf(B + 1, x >> 1, z >> 1).items.push(b);
    }
    return b;
  };
  for (const n of nodes) {
    // (a group heads the box of its own cells, the box of the same level
    // and place; a cell goes in its box of 2x2)
    if (n.L > 0) boxOf(n.L, n.x, n.z).head = n.m;
    else boxOf(1, n.x >> 1, n.z >> 1).items.push(n);
  }
  for (const n of nodes) if (n.L === 0) for (let B = 1, x = n.x >> 1, z = n.z >> 1; B <= BIN_LEVELS; B++, x >>= 1, z >>= 1) boxOf(B, x, z).leaves.push(n.m);
  // (built from the top: a box of one thing is that thing)
  const make = (b) => {
    const list = [];
    if (b.head) list.push(b.head);
    for (const it of b.items) {
      if (it.m) list.push(it.m);
      else list.push(...make(it));
    }
    if (list.length < 2 || b.leaves.length < 2) return list;
    const box = new THREE.Object3D();
    box.name = (o.name || 'mesh') + ':box';
    box.matrixAutoUpdate = false;
    box.matrixStatic = true; // (see matrices.js)
    box.userData.bin = true;
    box._chSrc = o;
    box.userData.leaves = b.leaves;
    box.userData.boxes = [];
    for (const m of list) { box.add(m); if (m.userData.bin) box.userData.boxes.push(m); }
    return [box];
  };
  const tops = [];
  for (const b of boxes.values()) if (b.B === BIN_LEVELS) tops.push(...make(b));
  // (every cell and group placed once)
  let n = 0;
  const count = (m) => { if (!m.userData.bin) n++; for (const c of m.children) count(c); };
  for (const m of tops) count(m);
  if (n !== nodes.length) {
    console.warn('chunker: ' + (nodes.length - n) + ' cells or groups out of their boxes, ' + (o.name || 'mesh') + ' left without');
    for (const m of tops) m.clear();
    return null;
  }
  return tops;
}

// Before a view is drawn: the boxes out of its frustum hidden (put back
// after the draw, in finally).
// In the main view (and the mirrors that share its test) a box whose
// cells are all hidden behind the blocks is left out as well, each cell
// asked as occlusion.js would ask it in three's test (occludersOf, kept
// while the cells stay as they were: see groupOut), at once.
const _binFr = new THREE.Frustum(), _binM = new THREE.Matrix4();
export const binOcclusion = { on: true, fast: true, hidden: 0, clear: 0, redo: 0 }; // (off for comparisons)
function boxOccluders(box) {
  const ud = box.userData, e = box.matrixWorld.elements;
  const ver = box._chSrc !== undefined ? box._chSrc._cellsV : cellsVer;
  let K = ud._occK;
  let moved = K === undefined || K[16] !== ver;
  if (!moved) for (let k = 0; k < 16; k++) if (K[k] !== e[k]) { moved = true; break; }
  if (moved) {
    if (K === undefined) K = ud._occK = new Float64Array(17);
    for (let k = 0; k < 16; k++) K[k] = e[k];
    K[16] = ver;
    binOcclusion.redo++;
    ud._occP = occludersOf(ud.leaves);
    ud._occS = occludersSpan(ud._occP);
  }
  return ud._occP;
}
// (a box whose span the horizon leaves clear: no box inside it can be
// hidden either, they are not asked)
function hideBins(fr, hid, camera) {
  const occ = camera && binOcclusion.on && occlusionLive(camera); // (the boxes' cells looked at only when the test runs)
  const fast = binOcclusion.fast;
  const walk = (box, occ) => {
    chunkBins.tested++;
    if (groupOut(fr, box)) { box.visible = false; hid.push(box); chunkBins.hidden++; return; }
    if (occ) {
      const P = boxOccluders(box);
      if (fast && P.length && noneOccluded(box.userData._occS)) { occ = false; binOcclusion.clear++; }
      else if (allOccluded(camera, P, fast ? box.userData.leaves : undefined, fr)) { box.visible = false; hid.push(box); binOcclusion.hidden++; return; }
    }
    const sub = box.userData.boxes;
    for (let i = 0; i < sub.length; i++) walk(sub[i], occ);
  };
  for (const box of BINS) if (box.visible && box.parent && box.parent.visible) walk(box, occ);
}
function showBins(hid) { for (let i = 0; i < hid.length; i++) hid[i].visible = true; hid.length = 0; }
// (a draw inside another one, the sun's map inside the main view's render:
// the boxes the outer one hid are shown for it, then hidden again)
let binHid = null;
function binDraw(fr, draw, camera) {
  const outer = binHid, kept = outer ? outer.slice() : null;
  if (outer) showBins(outer);
  const hid = [];
  hideBins(fr, hid, camera);
  binHid = hid;
  try { return draw(); } finally {
    showBins(hid);
    binHid = outer;
    if (outer) for (const b of kept) { b.visible = false; outer.push(b); }
  }
}

// Each cell's bounds in the world, as chunker.sync measures distances with
// them (plain cells: the geometry's box; instanced: the instances' sphere),
// kept per entry with the source's world matrix and cells' version they were
// worked out for (cells never move on their own: see binTree).
function worldBounds(o, e) {
  const me = o.matrixWorld.elements, n = e.kids.length;
  let c = e.wb;
  if (c && e.wbKids === e.kids && e.wbVer === o._cellsV) {
    const m = e.wbM;
    let same = true;
    for (let k = 0; k < 16; k++) if (m[k] !== me[k]) { same = false; break; }
    if (same) return c;
  }
  if (!c || c.length !== n * 6) c = e.wb = new Float64Array(n * 6);
  for (let i = 0; i < n; i++) {
    const k = e.kids[i], j = i * 6;
    if (!o.isInstancedMesh) {
      const bb = k.geometry.boundingBox;
      if (!bb) continue;
      _box.copy(bb).applyMatrix4(k.matrixWorld);
      c[j] = _box.min.x; c[j + 1] = _box.min.y; c[j + 2] = _box.min.z; c[j + 3] = _box.max.x; c[j + 4] = _box.max.y; c[j + 5] = _box.max.z;
    } else {
      if (!k.boundingSphere) continue;
      _s.copy(k.boundingSphere).applyMatrix4(k.matrixWorld);
      c[j] = _s.center.x; c[j + 1] = _s.center.y; c[j + 2] = _s.center.z; c[j + 3] = _s.radius;
    }
  }
  e.wbM = e.wbM || new Float64Array(16);
  for (let k = 0; k < 16; k++) e.wbM[k] = me[k];
  e.wbKids = e.kids; e.wbVer = o._cellsV;
  return c;
}

export class Chunker {
  constructor(scene) {
    this.scene = scene;
    chunkBins.scene = scene; // (the boxes are hidden only in its views)
    this.enabled = true;
    this.entries = new Map(); // source -> entry
    this.lod = chunkLod; // (tests and benches switch the far LOD off)
    this.frame = 0;
    this.scanAt = 0;
    this.visit = (o) => this.visitOne(o);
    this.onDispose = (ev) => {
      for (const [o, e] of this.entries) if (e.geo === ev.target) { e.frozen = false; this.drop(o, e, false); }
    };
  }

  versions(o) {
    const g = o.geometry;
    if (o.isInstancedMesh) {
      let v = o.instanceMatrix.version * 31 + o.count + (o.instanceColor ? o.instanceColor.version * 7 : 0);
      for (const at of Object.values(g.attributes)) if (at.isInstancedBufferAttribute) v = v * 17 + at.version;
      return v;
    }
    return (g.index ? g.index.version : 0) * 31 + g.attributes.position.version + g.groups.length * 7;
  }

  build(o, mask) {
    cellsVer++;
    o._cellsV = (o._cellsV || 0) + 1;
    CELL = cellSize(o);
    this.lastCell = CELL;
    const cells = CELL ? (o.isInstancedMesh ? instCells(o) : meshCells(o)) : null;
    if (!cells) { o.userData.noChunk = true; return null; }
    this.lastFar = cells.farIndex || null;
    const kids = cells.map((c) => {
      const m = c.isInstancedMesh ? c : new THREE.Mesh(c, o.material);
      this.setUp(o, m, mask);
      const at = cullAtOf(o, o.isInstancedMesh ? o.instanceMatrix.array : null, m.userData.srcIdx);
      if (at) m.userData.cullAt = at;
      return m;
    });
    const sups = this.supers(o, kids, mask, this.lastFar);
    // (each group drawn whole comes just before its own cells: see
    // installSupers; all of them in boxes, see binTree)
    let tops = binTree(o, kids, sups);
    if (!tops) {
      // (as before the boxes: each group just before its own cells)
      tops = [];
      const add = (m) => { tops.push(m); for (const k of m.userData.superOf || []) add(k); };
      for (const m of sups) if (!m.userData.up) add(m);
      for (const m of kids) if (!m.userData.up) add(m);
    }
    for (const m of tops) { o.add(m); if (m.userData.bin) BINS.add(m); }
    for (const m of tops) m.updateMatrixWorld(true);
    const all = kids.concat(sups);
    all.tops = tops;
    return all;
  }

  setUp(o, m, mask) {
    m.name = (o.name || 'mesh') + ':cell';
    m.userData.chunk = true;
    m.userData.noBatch = true;
    m.matrixAutoUpdate = false;
    m.layers.mask = mask;
    m.raycast = () => {}; // (the source answers rays)
    this.copyFlags(o, m);
  }

  // Groups of cells drawn in one go. From high up (the helicopter) or down
  // a long street, a source's cells are often all in sight at once: each
  // is a draw of its own, its matrices and uniforms sent, for a few trees
  // each. Here the cells are gathered two by two along x and z, SUP_LEVELS
  // times over (2x2 cells, then 4x4), and each group holds its cells'
  // instances in one InstancedMesh of its own. A group is drawn instead of
  // its cells only when every one of them would be drawn (installSupers):
  // the same instances with the same geometry, so the same picture. Not in
  // the sun's map (its cache keeps the casters it drew), nor for what is
  // transparent (drawn back to front, one draw at a time).
  supers(o, kids, mask, farIndex) {
    if (!chunkSupers.on || o.userData.noSuper || kids.length < 2 || Array.isArray(o.material)) return [];
    for (const m of [o.material]) if (!m || m.transparent || m.transmission > 0) return [];
    const inst = o.isInstancedMesh, owned = inst && kids[0].geometry.userData.chunkOwned === true;
    const keyOf = (k) => (inst ? k.userData.cellKey : k.geometry.userData.cellKey);
    let nodes = kids.map((k) => { const key = keyOf(k); return { m: k, x: Math.floor(key / 1024), z: key % 1024, leaves: [k] }; });
    const out = [];
    for (let L = 1; L <= SUP_LEVELS && nodes.length > 1; L++) {
      const by = new Map();
      for (const n of nodes) {
        const k = (n.x >> 1) * 1024 + (n.z >> 1);
        let l = by.get(k);
        if (!l) by.set(k, (l = []));
        l.push(n);
      }
      const next = [];
      for (const [k, l] of by) {
        if (l.length < 2) { next.push({ ...l[0], x: l[0].x >> 1, z: l[0].z >> 1 }); continue; }
        const leaves = l.flatMap((n) => n.leaves);
        const S = inst ? instMesh(o, leaves.flatMap((c) => c.userData.srcIdx)) : plainGroup(o, leaves, farIndex);
        if (!S) { for (const n of l) next.push({ ...n, x: n.x >> 1, z: n.z >> 1 }); continue; }
        this.setUp(o, S, mask);
        S.name = (o.name || 'mesh') + ':group';
        S.castShadow = false;
        S.userData.level = L;
        S.userData.key = k;
        S._chSrc = o;
        S.userData.superOf = l.map((n) => n.m);
        S.userData.leaves = leaves;
        S.userData.owned = owned;
        for (const n of l) n.m.userData.up = S;
        out.push(S);
        next.push({ m: S, x: Math.floor(k / 1024), z: k % 1024, leaves });
      }
      nodes = next;
    }
    return out;
  }

  copyFlags(o, m) {
    m.material = o.material;
    m.castShadow = o.castShadow && !m.userData.superOf;
    m.receiveShadow = o.receiveShadow;
    m.renderOrder = o.renderOrder;
    m.customDepthMaterial = o.customDepthMaterial;
    m.customDistanceMaterial = o.customDistanceMaterial;
    if (o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) m.onBeforeRender = (...a) => o.onBeforeRender(...a);
  }

  track(o) {
    const kids = this.build(o, o.layers.mask);
    if (!kids) return;
    const e = { kids, geo: o.geometry, ver: this.versions(o), mask: o.layers.mask, changes: [], cell: this.lastCell, far: this.lastFar };
    this.entries.set(o, e);
    if (o.userData.freeCpu && !o.isInstancedMesh) this.freeCpu(o, e);
    if (!o.geometry.hasEventListener('dispose', this.onDispose)) o.geometry.addEventListener('dispose', this.onDispose);
    o.layers.mask = 0;
    branchTouched(o);
  }

  // userData.freeCpu: a mesh built once and never changed, read by nothing
  // on the CPU (the shop fronts, the buildings): its vertex arrays go once
  // they are on the GPU (sent now, uploader), hundreds of megabytes the
  // page would keep for nothing. Its cells can no longer be rebuilt: the
  // entry stays as it is (no drop, setEnabled leaves it).
  freeCpu(o, e) {
    const g = o.geometry, cellIndex = e.kids[0].geometry.index;
    for (const a of Object.values(g.attributes)) freeAfterUpload(a);
    freeAfterUpload(cellIndex);
    // (the source's own index is never drawn: the cells have theirs)
    if (g.index && g.index !== cellIndex) g.index.array = new g.index.array.constructor(0);
    e.frozen = true;
    if (this.uploader) this.uploader(e.kids[0].geometry);
    // (and the groups' far index)
    const farGeo = e.far && e.kids.find((k) => k.userData.geos && k.userData.geos.far);
    if (farGeo) { freeAfterUpload(e.far); if (this.uploader) this.uploader(farGeo.userData.geos.far); }
  }

  clear(o, e) {
    cellsVer++;
    o._cellsV = (o._cellsV || 0) + 1;
    for (const m of e.kids.tops || []) { o.remove(m); BINS.delete(m); }
    for (const k of e.kids) {
      if (k.parent) k.parent.remove(k);
      if (k.isInstancedMesh) { k.dispose(); if (k.geometry.userData.chunkOwned) k.geometry.dispose(); }
      // (a plain cell's geometry shares the source's buffers: it is let go
      // without dispose, which would delete them on the GPU)
    }
    e.kids = [];
  }

  drop(o, e, keepOut = true) {
    if (e.frozen) return;
    this.clear(o, e);
    o.layers.mask = e.mask;
    branchTouched(o);
    this.entries.delete(o);
    if (keepOut) o.userData.noChunk = true;
  }

  // (a mesh found not eligible is looked at again only once its geometry,
  // instances or layers change: the scan walks some 35,000 objects every
  // second and a half, 14 ms at once when each was weighed again)
  scan() { this.scene.traverse(this.visit); }

  // A slice of the scene each frame (its top-level children in turn: all
  // of them every SCAN_EVERY frames), instead of the whole at once.
  scanSome() {
    const ch = this.scene.children;
    const per = Math.ceil(ch.length / SCAN_EVERY);
    for (let k = 0; k < per && ch.length; k++) {
      if (this.scanAt >= ch.length) this.scanAt = 0;
      ch[this.scanAt++].traverse(this.visit);
    }
  }

  visitOne(o) {
    if (!o.isMesh) return;
    const g = o.geometry;
    const key = (g && g.attributes.position ? g.attributes.position.version : -1) + (o.isInstancedMesh ? o.instanceMatrix.version * 7 + o.count * 131 : 0) + o.layers.mask * 3 + (o.userData.noChunk ? 1e9 : 0);
    if (o._chGeo === g && o._chKey === key) return;
    if (!this.entries.has(o) && eligible(o)) this.track(o);
    else { tagSmall(o); o._chGeo = g; o._chKey = key; }
  }

  // Once per frame, after the scene's matrices were updated.
  sync(camera) {
    if (!this.enabled) return;
    if (camera) _cam.setFromMatrixPosition(camera.matrixWorld);
    if (this.frame++ === 0) this.scan(); else this.scanSome();
    const now = this.frame;
    for (const [o, e] of this.entries) {
      if (o.geometry !== e.geo) { e.frozen = false; this.drop(o, e, false); continue; }
      const v = this.versions(o);
      if (v !== e.ver && !e.frozen && !(o.isInstancedMesh && refreshInstCells(o, e.kids, e.cell))) {
        e.ver = v;
        e.changes = e.changes.filter((f) => now - f < 300);
        e.changes.push(now);
        if (e.changes.length >= HOT) { this.drop(o, e); continue; }
        this.clear(o, e);
        const kids = this.build(o, e.mask);
        if (!kids) { this.drop(o, e); continue; }
        e.kids = kids;
        e.cell = this.lastCell;
        e.far = this.lastFar;
      } else e.ver = v;
      for (const k of e.kids) if (k.material !== o.material || k.castShadow !== (o.castShadow && !k.userData.superOf) || k.receiveShadow !== o.receiveShadow) this.copyFlags(o, k);
      // (the cells' bounds in the world, worked out again only when the
      // source moved: the same numbers as each frame before)
      const wb = camera ? worldBounds(o, e) : null;
      // Far plain cells: their large triangles only.
      if (camera && !o.isInstancedMesh) {
        const lodOn = chunkLod.on;
        for (let i = 0; i < e.kids.length; i++) {
          const k = e.kids[i], L = k.geometry.userData.lod;
          if (!L) continue;
          const j = i * 6;
          _box.min.set(wb[j], wb[j + 1], wb[j + 2]); _box.max.set(wb[j + 3], wb[j + 4], wb[j + 5]);
          const d = _box.distanceToPoint(_cam), dr = k.geometry.drawRange, isFar = dr.count === L.far;
          if (!isFar && d > LOD_AT && lodOn) dr.count = L.far;
          else if (isFar && (d < LOD_NEAR || !lodOn)) dr.count = L.full;
        }
        // (a group draws its cells' triangles far off only when they all
        // do, all of them when none does)
        for (const k of e.kids) {
          const ud = k.userData;
          if (!ud.geos) continue;
          let far = 0, near = 0;
          for (const c of ud.leaves) {
            const L = c.geometry.userData.lod;
            if (!L) continue;
            if (c.geometry.drawRange.count === L.far) far++; else near++;
          }
          ud.mixed = far > 0 && (near > 0 || !ud.geos.far);
          const want = far > 0 ? ud.geos.far : ud.geos.full;
          if (!ud.mixed && k.geometry !== want) k.geometry = want;
        }
      }
      // The lighter geometry in the far cells.
      const far = camera && o.isInstancedMesh && o.geometry.userData.far;
      if (far) {
        for (let i = 0; i < e.kids.length; i++) {
          const k = e.kids[i];
          if (k.geometry.userData.chunkOwned || k.userData.superOf) continue; // (its own per-instance attributes; groups below)
          const j = i * 6;
          _s.center.set(wb[j], wb[j + 1], wb[j + 2]); _s.radius = wb[j + 3];
          const d = _s.center.distanceTo(_cam) - _s.radius, isFar = k.geometry === far;
          if (!isFar && d > FAR_AT) k.geometry = far;
          else if (isFar && d < NEAR_AT) k.geometry = o.geometry;
        }
      }
      // (a group stands for its cells only while they all draw the same
      // geometry)
      if (far) for (const k of e.kids) {
        const ud = k.userData;
        if (!ud.superOf || ud.owned) continue;
        const gl = ud.leaves[0].geometry;
        let same = true;
        for (const c of ud.leaves) if (c.geometry !== gl) { same = false; break; }
        ud.mixed = !same;
        if (same && k.geometry !== gl) k.geometry = gl;
      }
    }
  }

  setEnabled(on) {
    this.enabled = on;
    if (!on) for (const [o, e] of [...this.entries]) this.drop(o, e, false); // (frozen ones stay: freeCpu)
  }

  stats() {
    let cells = 0;
    for (const e of this.entries.values()) cells += e.kids.length;
    return { meshes: this.entries.size, cells };
  }
}

// The groups' test, in three's frustum test (installed over the others, so
// a cell is asked exactly what it would be on its own). A group comes
// just before its cells in the scene: it draws when every cell under it
// passes (the answers are kept for the cells' own turn, a moment later),
// and its cells (and smaller groups) then stand aside for that render.
// The sun's map never sees the groups (castShadow off): its cells answer
// there as ever.
// (The cells' answers are kept per render: each render, and each of the
// sun map's two draws when its cache is redrawn, starts a new turn. Kept
// from the cache's own draw, the cells answered "yes" in the draw over it
// without asking the cache, which then took them for gone and redrew
// itself every quarter second.)
let tok = 0;
export function superPass() { tok++; }

// A group wholly out of a frustum: every cell under it is out too, asked
// once for the group instead of once per cell (in every view, the sun's
// map included, whose cells are otherwise each asked in turn: some three
// thousand a frame on foot). The group's sphere encloses its cells'
// spheres as three tests them, grown by the highest relief under it (the
// relief's own test lifts a sphere by at most that, relief.js): out of
// one plane, each cell is out of it whatever three would ask, so the same
// cells are drawn.
let cellsVer = 0; // (any cell built, dropped or its instances moved)
const _gs = new THREE.Sphere(), _ls = new THREE.Sphere();
export const groupCull = { on: true, redo: 0 }; // (off for comparisons; redo: bounds worked out again)
function groupOut(fr, a) {
  const ud = a.userData;
  if (ud._oT === tok && ud._oF === fr) return ud._oV;
  const e = a.matrixWorld.elements;
  // (worked out again when its own source's cells changed, or it moved;
  // groups made before sources kept a version: any cell anywhere)
  const ver = a._chSrc !== undefined ? a._chSrc._cellsV : cellsVer;
  let U = ud._U;
  let moved = U === undefined || U[4] !== ver;
  if (!moved) for (let k = 0; k < 16; k++) if (U[8 + k] !== e[k]) { moved = true; break; }
  if (moved) {
    groupCull.redo++;
    const L = ud.leaves;
    for (let i = 0; i < L.length; i++) {
      const c = L[i];
      if (c.boundingSphere !== undefined) { if (c.boundingSphere === null) c.computeBoundingSphere(); _ls.copy(c.boundingSphere); } else { if (c.geometry.boundingSphere === null) c.geometry.computeBoundingSphere(); _ls.copy(c.geometry.boundingSphere); }
      _ls.applyMatrix4(c.matrixWorld);
      if (i === 0) _gs.copy(_ls); else _gs.union(_ls);
    }
    const p = _gs.center, r = _gs.radius;
    if (U === undefined) U = ud._U = new Float64Array(24);
    U[0] = p.x; U[1] = p.y; U[2] = p.z; U[3] = r + Math.max(0, reliefMaxOver(p.x - r, p.z - r, p.x + r, p.z + r)) + 1;
    U[4] = ver;
    for (let k = 0; k < 16; k++) U[8 + k] = e[k];
  }
  let out = false;
  const planes = fr.planes;
  for (let k = 0; k < 6; k++) { const pl = planes[k], n = pl.normal; if (n.x * U[0] + n.y * U[1] + n.z * U[2] + pl.constant < -U[3]) { out = true; break; } }
  ud._oT = tok; ud._oF = fr; ud._oV = out;
  return out;
}
let supersInstalled = false;
export function installSupers(renderer) {
  if (supersInstalled) return;
  supersInstalled = true;
  const F = THREE.Frustum.prototype, inner = F.intersectsObject;
  const openAt = [], openFr = [], openOk = [];
  if (renderer) {
    const render = renderer.render;
    renderer.render = function (scene, camera) {
      tok++;
      if (!chunkBins.on || !BINS.size || scene !== chunkBins.scene || !camera.isCamera || camera.isArrayCamera) return render.call(this, scene, camera);
      // (the frustum three will take, worked out the same way)
      if (camera.parent === null && camera.matrixWorldAutoUpdate === true) camera.updateMatrixWorld();
      _binM.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      _binFr.setFromProjectionMatrix(_binM, this.coordinateSystem, camera.reversedDepth);
      tok++; // (groupOut keeps its answers per turn and frustum object: this one is reused)
      return binDraw(_binFr, () => { tok++; return render.call(this, scene, camera); }, camera);
    };
    // The sun's map: its light's frustum (one light: the sun).
    const sm = renderer.shadowMap, shadows = sm.render;
    sm.render = function (lights, scene, camera) {
      const l = lights && lights.length === 1 ? lights[0] : null;
      if (!chunkBins.on || !BINS.size || scene !== chunkBins.scene || !l || !l.isDirectionalLight || !l.shadow || !this.enabled || (!this.autoUpdate && !this.needsUpdate)) return shadows.call(this, lights, scene, camera);
      l.shadow.updateMatrices(l);
      tok++;
      return binDraw(l.shadow.getFrustum(), () => { tok++; return shadows.call(this, lights, scene, camera); });
    };
  }
  const leaf = (fr, c) => {
    if (c._supT === tok && c._supF === fr) return c._supV;
    const v = inner.call(fr, c);
    c._supT = tok; c._supF = fr; c._supV = v;
    return v;
  };
  F.intersectsObject = function (o) {
    const ud = o.userData, up = ud.up;
    if (up === undefined && ud.superOf === undefined) return inner.call(this, o);
    if (up !== undefined) {
      for (let a = up; a; a = a.userData.up) { const L = a.userData.level; if (openAt[L] === a && openFr[L] === this && openOk[L]) return false; }
      if (groupCull.on) for (let a = up; a; a = a.userData.up) if (groupOut(this, a)) return false;
    } else tok++; // (a group at the top: the start of its cells' turn)
    const leaves = ud.leaves;
    if (leaves && groupCull.on && groupOut(this, o)) { const L = ud.level; openAt[L] = o; openFr[L] = this; openOk[L] = false; return false; }
    if (!leaves) return leaf(this, o);
    let ok = chunkSupers.on && !ud.mixed;
    if (ok) for (let i = 0; i < leaves.length; i++) if (!leaf(this, leaves[i])) { ok = false; break; }
    const L = ud.level;
    openAt[L] = o; openFr[L] = this; openOk[L] = ok;
    return ok;
  };
}
