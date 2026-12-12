// Coarser shapes for the batched cars, scooters and people far from the
// camera (batcher.js, batchCull.js).
//
// A car body or a windscreen is drawn with some thousands of triangles; 50 m
// away it covers a few dozen pixels. Each batched geometry gets simplified
// versions (meshoptimizer: edges collapsed while no point of the surface
// moves more than a set distance), written into the batch's buffers after
// the geometry itself, in the room reserved for it. An instance is drawn
// with the coarsest version whose error, seen from where it stands, stays
// under half a pixel on the screen: the picture does not change, the
// triangles go.

import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as THREE from 'three';

// Errors (metres) of the simplified versions, finest first.
const ERRORS = [0.01, 0.04, 0.1, 0.3];
// Below this many triangles a geometry keeps its single shape.
const MIN_TRIS = 200;
// Pixels of error allowed on the screen.
const MAX_PX = 0.5;

// Where the camera stands and how many pixels a metre covers at 1 m from it
// (set each frame by the renderer, see Graphics.render): k = 0, no LOD.
export const LOD = { eye: new THREE.Vector3(), k: 0 };

export function lodFrame(camera, heightPx) {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) / (camera.zoom || 1);
  LOD.eye.setFromMatrixPosition(camera.matrixWorld);
  LOD.k = camera.isPerspectiveCamera && t > 0 ? heightPx / (2 * t) / MAX_PX : 0;
}

let ready = false;
MeshoptSimplifier.ready.then(() => { ready = true; }).catch(() => { /* no simplifier: everything keeps its full shape */ });

// Geometries waiting for their simplified versions, worked out in a
// worker (lodWorker.js) and written into their batches a few milliseconds
// a frame (lodWork) so that a street filling with cars does not stall a
// frame: until then they are drawn whole.
const queue = [];
export function lodWork(budgetMs = 3) {
  if (!ready || !queue.length) return;
  const t0 = performance.now();
  for (let n = queue.length; n > 0 && queue.length && performance.now() - t0 < budgetMs; n--) {
    const item = queue.shift(), [mesh, gid, geo] = item;
    if (mesh.userData.lodSrc[gid] !== geo || !mesh._geometryInfo[gid].active) continue;
    const c = cache.get(geo);
    if ((c && c.v === geo.attributes.position.version) || !request(geo)) build(mesh, gid, geo);
    else queue.push(item); // (its shapes are on their way)
  }
}

// The worker: asked once per geometry (and version); false when it cannot
// help (no workers, attributes it cannot take), then the work is done here.
let worker = null, broken = false, nextId = 1;
const asked = new Map(); // job id -> { geo, v }
const askedGeo = new WeakMap(); // geometry -> version asked
const failed = new WeakSet();
function request(geo) {
  if (broken || typeof Worker === 'undefined' || failed.has(geo)) return false;
  const pa = geo.attributes.position, v = pa.version;
  if (askedGeo.get(geo) === v) return true;
  const attrs = {};
  for (const name in geo.attributes) {
    const a = geo.attributes[name];
    if (a.isInterleavedBufferAttribute || !a.array) return false;
    attrs[name] = { array: a.array.slice(), itemSize: a.itemSize, normalized: a.normalized };
  }
  if (Object.keys(geo.morphAttributes).length) return false;
  try {
    if (!worker) {
      worker = new Worker(new URL('./lodWorker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (e) => {
        const job = asked.get(e.data.id);
        if (!job) return;
        asked.delete(e.data.id);
        const { geo: g, v: jv } = job;
        if (askedGeo.get(g) === jv) askedGeo.delete(g);
        if (e.data.error) { failed.add(g); return; } // (then worked out here)
        if (g.attributes.position.version !== jv) return; // (asked again by lodWork if still wanted)
        let src = g;
        if (e.data.welded) {
          src = { attributes: {} };
          for (const name in e.data.welded) {
            const a = e.data.welded[name];
            src.attributes[name] = new THREE.BufferAttribute(a.array, a.itemSize, a.normalized);
          }
        }
        cache.set(g, { v: jv, src, lods: e.data.lods });
      };
      worker.onerror = () => { broken = true; worker = null; asked.clear(); };
    }
    const id = nextId++;
    const transfer = Object.values(attrs).map((a) => a.array.buffer);
    const index = geo.index ? geo.index.array.slice() : null;
    if (index) transfer.push(index.buffer);
    asked.set(id, { geo, v });
    askedGeo.set(geo, v);
    worker.postMessage({ id, attrs, index, errors: ERRORS }, transfer);
    return true;
  } catch (e) {
    broken = true;
    return false;
  }
}

// Room to reserve for a geometry of n vertices (ni indices): its own and
// that of its simplified versions.
export function lodRoom(n, ni) {
  const tris = (ni || n) / 3;
  if (tris < MIN_TRIS) return [n, ni];
  return ni ? [n, Math.ceil(ni * 1.9)] : [Math.ceil(n * 1.9), ni];
}

// (simplified index lists of a geometry, by its shape: shared geometries
// are worked out once)
const cache = new WeakMap();
function simplified(geo) {
  const pa = geo.attributes.position;
  let c = cache.get(geo);
  if (c && c.v === pa.version) return c;
  const src = geo.index ? geo : mergeVertices(geo);
  const p = src.attributes.position, P = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { P[i * 3] = p.getX(i); P[i * 3 + 1] = p.getY(i); P[i * 3 + 2] = p.getZ(i); }
  const I = new Uint32Array(src.index.count);
  for (let i = 0; i < I.length; i++) I[i] = src.index.getX(i);
  const lods = [];
  let last = I.length;
  for (const e of ERRORS) {
    const [idx] = MeshoptSimplifier.simplify(I, P, 3, 0, e, ['ErrorAbsolute']);
    // (kept only when it really saves triangles over the previous one)
    if (idx.length > 0 && idx.length < last * 0.8) { lods.push({ e, idx }); last = idx.length; }
  }
  c = { v: pa.version, src, lods };
  cache.set(geo, c);
  return c;
}

// Geometry gid was just written into the batch from geo: its simplified
// versions go after it, in its reserved room (later, see lodWork);
// geometryInfo.lods lists them.
export function writeLods(mesh, gid, geo) {
  mesh._geometryInfo[gid].lods = null;
  (mesh.userData.lodSrc || (mesh.userData.lodSrc = []))[gid] = geo;
  const n = geo.attributes.position.count, ni = geo.index ? geo.index.count : 0;
  if ((ni || n) / 3 < MIN_TRIS || geo.userData.noLod) return;
  // (a shape already simplified is written at once: only a copy)
  const c = cache.get(geo);
  if (ready && c && c.v === geo.attributes.position.version) build(mesh, gid, geo);
  else queue.push([mesh, gid, geo]);
}

function build(mesh, gid, geo) {
  const info = mesh._geometryInfo[gid];
  const n = geo.attributes.position.count, ni = geo.index ? geo.index.count : 0;
  let c;
  try { c = simplified(geo); } catch (e) { return; }
  if (!c.lods.length) return;
  const bg = mesh.geometry, lods = [];
  if (bg.index) {
    // Indices after the geometry's own, pointing at its vertices.
    const dst = bg.index, base = info.vertexStart;
    let at = info.indexStart + ni;
    const end = info.indexStart + info.reservedIndexCount;
    for (const { e, idx } of c.lods) {
      if (at + idx.length > end) break;
      for (let i = 0; i < idx.length; i++) dst.array[at + i] = base + idx[i];
      lods.push({ e, start: at, count: idx.length });
      at += idx.length;
    }
    if (lods.length) { dst.addUpdateRange(info.indexStart + ni, at - info.indexStart - ni); dst.needsUpdate = true; }
  } else {
    // Triangles spelt out after the geometry's own vertices.
    let at = info.vertexStart + n;
    const end = info.vertexStart + info.reservedVertexCount, from = at;
    for (const { e, idx } of c.lods) {
      if (at + idx.length > end) break;
      for (const name in bg.attributes) {
        const d = bg.attributes[name], s = c.src.attributes[name];
        if (!s) continue;
        const k = d.itemSize;
        for (let i = 0; i < idx.length; i++) for (let j = 0; j < k; j++) d.setComponent(at + i, j, s.getComponent(idx[i], j));
      }
      lods.push({ e, start: at, count: idx.length });
      at += idx.length;
    }
    if (lods.length) {
      for (const name in bg.attributes) {
        const d = bg.attributes[name];
        d.addUpdateRange(from * d.itemSize, (at - from) * d.itemSize);
        d.needsUpdate = true;
      }
    }
  }
  if (lods.length) info.lods = lods;
}

// The draw range for an instance whose bounding sphere is (x, y, z, r).
export function lodRange(info, x, y, z, r, out) {
  out.start = info.start; out.count = info.count;
  const lods = info.lods;
  if (!lods || LOD.k === 0) return out;
  const e = LOD.eye, dx = x - e.x, dy = y - e.y, dz = z - e.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - r;
  for (let i = lods.length - 1; i >= 0; i--) {
    if (d > lods[i].e * LOD.k) { out.start = lods[i].start; out.count = lods[i].count; break; }
  }
  return out;
}

// (for tests: geometries still waiting for their simplified versions)
export const lodPending = () => queue.length;
