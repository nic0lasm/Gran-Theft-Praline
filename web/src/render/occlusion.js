// The far city hidden behind the buildings, for the main view.
//
// From a street the camera sees a few dozen metres of facades and the sky
// above them; three's frustum test still lets through everything in front
// of it up to the far plane: the shop fronts, terraces, lamps and parked
// cars of every street behind, more than a thousand draws a frame (and
// millions of triangles) that the buildings then cover. Here the buildings
// are a height map (cells of CELL m, the lowest roof edge of the block,
// eroded by a cell so that every gap between blocks shows wider than it is)
// and, from the camera, the horizon they make is worked out along rays
// round it: for each ray the steepest rise seen so far at each distance.
// An object whose top stays under the horizon of every ray across it, at a
// distance nearer than itself, cannot be seen and is left out of the main
// view. Shadows, mirrors and the probe draw as before (their cameras see
// other things), so does anything near (NEAR m) or not of the city.
//
// The test sits in three's frustum test (Frustum.intersectsObject), only
// while the renderer draws the main camera's view; the shadow pass that
// three runs inside that render is let through untouched.

import * as THREE from 'three';
import { reliefAt } from '../world/relief.js';
import { mirrorCull, mirrorHidden } from './mirrorCull.js';
import { asked, cellIn, versionOf } from './cellTest.js';

const CELL = 2; // occluder cells, metres
const RAYS = 1024; // rays round the camera (0.35° apart)
const NEAR = 24; // nothing nearer is left out
const MARGIN = 0.5; // m: the horizon must clear an object's top by this
const SHRINK = 0.9; // of the height of a block above its ground (the photographed roofs differ from the plan's a little)

// mirrors: the cameras of the planar mirrors (river, wet ground). Whatever
// shows in such a mirror is seen from the camera too: the ray to the water
// and on to the object lies below the straight ray to the object, so a
// block that stands in the one's way stands in the other's. The same test
// holds for them.
export const occlusion = { on: true, lazy: true, fastAngles: true, angleCheck: null, cullAt: true, camera: null, tested: 0, hidden: 0, mirrors: new Set() };

let H = null, X0 = 0, Z0 = 0, W = 0, D = 0, cullLive = false; // occluder tops (world heights, relief included)
// Steps along a ray: every cell near, then further apart (a cell skipped
// only lowers the horizon). Past the last one the horizon stays as it is
// there: the blocks further out hide nothing more.
const STEPS = (() => {
  const s = [];
  for (let d = 3; d < 500; d += Math.max(2, d * 0.03)) s.push(d);
  return new Float32Array(s);
})();
const K = STEPS.length, INV = STEPS.map((d) => 1 / d);
const COS = new Float32Array(RAYS + 1), SIN = new Float32Array(RAYS + 1);
for (let i = 0; i <= RAYS; i++) { const a = (i / RAYS) * Math.PI * 2; COS[i] = Math.cos(a); SIN[i] = Math.sin(a); }
const HOR = new Float32Array(RAYS * K); // per ray, the steepest rise up to each step
const stamp = new Int32Array(RAYS).fill(-1);
let frame = 0, cx = 0, cy = 0, cz = 0, live = false;

// The blocks: top triangles [x0, z0, x1, z1, x2, z2, h] (h: the lowest
// roof edge above the block's ground, game frame, before the relief).
export function setOccluders(tris) {
  const t0 = performance.now();
  if (!tris.length) { H = null; return; }
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const t of tris) for (let k = 0; k < 6; k += 2) { x0 = Math.min(x0, t[k]); x1 = Math.max(x1, t[k]); z0 = Math.min(z0, t[k + 1]); z1 = Math.max(z1, t[k + 1]); }
  X0 = Math.floor(x0 / CELL) * CELL - CELL; Z0 = Math.floor(z0 / CELL) * CELL - CELL;
  W = Math.ceil((x1 - X0) / CELL) + 2; D = Math.ceil((z1 - Z0) / CELL) + 2;
  // Roofs (cell centres inside a triangle).
  const blk = new Float32Array(W * D);
  for (const t of tris) {
    const [ax, az, bx, bz, qx, qz, h] = t;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx, qx) - X0) / CELL)), i1 = Math.min(W - 1, Math.floor((Math.max(ax, bx, qx) - X0) / CELL));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz, qz) - Z0) / CELL)), j1 = Math.min(D - 1, Math.floor((Math.max(az, bz, qz) - Z0) / CELL));
    const area = (bx - ax) * (qz - az) - (qx - ax) * (bz - az);
    if (Math.abs(area) < 1e-6) continue;
    for (let j = j0; j <= j1; j++) {
      const pz = Z0 + (j + 0.5) * CELL;
      for (let i = i0; i <= i1; i++) {
        const px = X0 + (i + 0.5) * CELL;
        const w0 = ((bx - px) * (qz - pz) - (qx - px) * (bz - pz)) / area;
        const w1 = ((qx - px) * (az - pz) - (ax - px) * (qz - pz)) / area;
        if (w0 < -1e-9 || w1 < -1e-9 || w0 + w1 > 1 + 1e-9) continue;
        const k = j * W + i;
        if (h > blk[k]) blk[k] = h;
      }
    }
  }
  // Eroded by a cell (every gap shows wider than it is), then set on the
  // relief (its lowest point in the cell).
  H = new Float32Array(W * D);
  const R = new Float32Array((W + 1) * (D + 1));
  for (let j = 0; j <= D; j++) for (let i = 0; i <= W; i++) R[j * (W + 1) + i] = reliefAt(X0 + i * CELL, Z0 + j * CELL);
  for (let j = 0; j < D; j++) for (let i = 0; i < W; i++) {
    let m = blk[j * W + i];
    if (m > 0) {
      for (let b = -1; b <= 1 && m > 0; b++) for (let a = -1; a <= 1; a++) {
        const ii = i + a, jj = j + b;
        m = Math.min(m, ii < 0 || jj < 0 || ii >= W || jj >= D ? 0 : blk[jj * W + ii]);
      }
    }
    const r = j * (W + 1) + i, g = Math.min(R[r], R[r + 1], R[r + W + 1], R[r + W + 2]);
    H[j * W + i] = g + (m > 0 ? Math.max(0, m * SHRINK - 1) : 0);
  }
  occlusion.buildMs = Math.round(performance.now() - t0);
  occlusion.cells = W * D;
}

// The ray's horizon, worked out the first time a frame asks for it, and
// only as far out as asked (the steps beyond, when a further box asks;
// the same numbers in the same order: the steepest rise so far).
const upto = new Int32Array(RAYS); // steps worked out this frame
const best = new Float64Array(RAYS); // (the steepest rise over them)
function ray(e) {
  if (stamp[e] === frame) return e * K;
  stamp[e] = frame;
  occlusion.rays++;
  upto[e] = 0; best[e] = -Infinity;
  return e * K;
}
// HOR of ray e at step k, the ray worked out up to there.
function hor(e, k) {
  if (stamp[e] !== frame) ray(e);
  if (upto[e] <= k) extend(e, k + (occlusion.lazy ? 16 : K)); // (a few steps ahead: fewer calls)
  return HOR[e * K + k];
}
function extend(e, to) {
  if (to > K) to = K;
  const dx = COS[e] / CELL, dz = SIN[e] / CELL, o = e * K, gx = (cx - X0) / CELL, gz = (cz - Z0) / CELL;
  let m = best[e];
  for (let k = upto[e]; k < to; k++) {
    const s = STEPS[k], fx = gx + dx * s, fz = gz + dz * s;
    if (fx >= 0 && fz >= 0 && fx < W && fz < D) {
      const v = (H[(fz | 0) * W + (fx | 0)] - cy) * INV[k];
      if (v > m) m = v;
    }
    HOR[o + k] = m;
  }
  best[e] = m; upto[e] = to;
}

// Once per frame, before the main view is drawn.
export function occlusionFrame(camera) {
  frame++;
  occlusion.camera = camera;
  occlusion.tested = occlusion.hidden = occlusion.rays = 0;
  live = false;
  cx = camera.matrixWorld.elements[12]; cy = camera.matrixWorld.elements[13]; cz = camera.matrixWorld.elements[14];
  // (the distance cut, userData.cullAt, holds even where the horizon is off)
  cullLive = occlusion.cullAt;
  if (!occlusion.on || !H) return;
  const i = Math.floor((cx - X0) / CELL), j = Math.floor((cz - Z0) / CELL);
  if (i < 0 || j < 0 || i >= W || j >= D) return; // (off the city: a room, the title's sky)
  // (a camera pushed into a block would see through its walls)
  if (H[j * W + i] > cy - 0.3) return;
  live = true;
}

const TAU = Math.PI * 2, PER = RAYS / TAU;

// The rays across a box seen from the camera: from the angle of its centre
// and the widest angle of its corners away from it, rays E0..E1 (round the
// circle); false when it spreads over more than 1.2 radians either side.
//
// Thousands of boxes a frame ask for it (some nine thousand from the
// helicopter), five arc tangents each with Math.atan2. Here the angles
// are first taken from a polynomial (fastAtan2, within ATAN_ERR of
// Math.atan2), two arc tangents in all (acrossFast): when the numbers it
// gives leave no doubt about E0, E1 and the 1.2 cut, they are the ones
// Math.atan2 gives; when one of them lies too near an edge (a ray's number
// within the error, 1.2 within it, the centre's angle near ±pi where
// atan2 jumps), they are worked out with Math.atan2 as before. The rays
// asked are the same, so the answers are (proof: occlusion.angleCheck).
let E0 = 0, E1 = 0;
const ATAN_ERR = 1e-6; // radians (the polynomial's own error is under 1e-7)
const A1 = 0.9999999581953056, A3 = -0.33332302827710203, A5 = 0.19973681363450527, A7 = -0.1404013889121165;
const A9 = 0.09967923618976698, A11 = -0.06021912799067552, A13 = 0.02475678069087236, A15 = -0.004831168387509328;
const HALF_PI = Math.PI / 2;
export function fastAtan2(y, x) {
  const ax = Math.abs(x), ay = Math.abs(y);
  const big = ay > ax, t = big ? ax / ay : ay / ax;
  if (!(t === t)) return Math.atan2(y, x); // (0, 0 or infinities)
  const u = t * t;
  let a = t * (A1 + u * (A3 + u * (A5 + u * (A7 + u * (A9 + u * (A11 + u * (A13 + u * A15)))))));
  if (big) a = HALF_PI - a;
  if (x < 0) a = Math.PI - a;
  return y < 0 ? -a : a;
}
function acrossExact(x0, z0, x1, z1) {
  const mx = (x0 + x1) / 2 - cx, mz = (z0 + z1) / 2 - cz, a0 = Math.atan2(mz, mx);
  let spread = 0;
  for (let c = 0; c < 4; c++) {
    const px = (c & 1 ? x1 : x0) - cx, pz = (c & 2 ? z1 : z0) - cz;
    let da = Math.atan2(pz, px) - a0;
    if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU;
    spread = Math.max(spread, Math.abs(da));
  }
  if (spread > 1.2) return false;
  E0 = Math.floor((a0 - spread) * PER); E1 = Math.ceil((a0 + spread) * PER);
  return true;
}
const DE = 3 * ATAN_ERR * PER + 1e-9; // (rays: the error on a0 - spread and a0 + spread)
function across(x0, z0, x1, z1) {
  if (!occlusion.fastAngles) return acrossExact(x0, z0, x1, z1);
  const r = acrossFast(x0, z0, x1, z1);
  if (occlusion.angleCheck) { const f0 = E0, f1 = E1; occlusion.angleCheck(r, f0, f1, acrossExact(x0, z0, x1, z1), E0, E1); }
  return r === 2 ? acrossExact(x0, z0, x1, z1) : r === 1;
}
// 0: spread over 1.2, 1: E0..E1 set, 2: in doubt (Math.atan2 to decide).
// The widest corner is the one whose angle off the centre has the largest
// tangent (cross over dot product): one arc tangent for the four. A corner
// at a right angle or more off the centre (dot product not above 0) puts
// the spread past 1.2 at once.
function acrossFast(x0, z0, x1, z1) {
  const mx = (x0 + x1) / 2 - cx, mz = (z0 + z1) / 2 - cz, a0 = fastAtan2(mz, mx);
  if (!(Math.abs(a0) < Math.PI - 1e-3)) return 2;
  let tan = 0;
  for (let c = 0; c < 4; c++) {
    const px = (c & 1 ? x1 : x0) - cx, pz = (c & 2 ? z1 : z0) - cz;
    if (px === 0 && pz === 0) return 2; // (a corner on the camera: atan2(0, 0))
    const dot = px * mx + pz * mz;
    if (!(dot > 0)) return 0;
    const t = Math.abs(px * mz - pz * mx) / dot;
    if (t > tan) tan = t;
  }
  const spread = fastAtan2(tan, 1);
  if (spread > 1.2 + 2 * ATAN_ERR) return 0;
  if (!(spread < 1.2 - 2 * ATAN_ERR)) return 2;
  const lo = (a0 - spread) * PER, hi = (a0 + spread) * PER;
  const e0 = Math.floor(lo - DE), e1 = Math.ceil(hi + DE);
  if (e0 !== Math.floor(lo + DE) || e1 !== Math.ceil(hi - DE)) return 2;
  E0 = e0; E1 = e1;
  return 1;
}

// Hidden behind the blocks: the box x0..x1, z0..z1 up to `top` (world).
// (the same with the box in Q: x0, z0, x1, z1, top. Called thousands of
// times a frame, with numbers passed in a typed array rather than as
// arguments, which the engine would box one by one)
export const Q = new Float64Array(5);
export function occludedQ() { return occluded(Q[0], Q[1], Q[2], Q[3], Q[4]); }

export function occluded(x0, z0, x1, z1, top) {
  // Nearest and furthest distances on the ground plan.
  const nx = Math.max(x0 - cx, 0, cx - x1), nz = Math.max(z0 - cz, 0, cz - z1);
  const dmin = Math.sqrt(nx * nx + nz * nz);
  if (dmin < NEAR) return false;
  const fx = Math.max(Math.abs(x0 - cx), Math.abs(x1 - cx)), fz = Math.max(Math.abs(z0 - cz), Math.abs(z1 - cz));
  const dmax = Math.sqrt(fx * fx + fz * fz);
  const rise = top - cy;
  const slope = rise > 0 ? rise / dmin : rise / dmax;
  // The last step clear of the box (and of the cell it falls in).
  const lim = dmin - CELL * 1.5;
  let k = -1, lo = 0, hi = K - 1;
  if (lim > STEPS[K - 1]) k = K - 1, lo = K;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (STEPS[m] < lim) { k = m; lo = m + 1; } else hi = m - 1; }
  if (k < 0) return false;
  // The rays across the box: from the angles of its corners.
  if (!across(x0, z0, x1, z1)) return false;
  const e0 = E0, e1 = E1;
  const need = slope + MARGIN / dmin;
  // (the rays e0..e1 round the circle, each worked out once a frame)
  for (let n = e1 - e0, r = ((e0 % RAYS) + RAYS) % RAYS; n >= 0; n--) {
    if (hor(r, k) <= need) return false;
    if (++r === RAYS) r = 0;
  }
  return true;
}

// Nothing in the box x0..x1, z0..z1 whose top is at least `low` (world) can
// be hidden: occluded() would answer false for every box inside it, each
// of which looks along one of these rays at least (the one through its
// centre), at no further step, with no lower need. (The same with Q: x0,
// z0, x1, z1, low. For the batches: their instances in a square of the
// ground asked once, batchCull.js.)
export function clearQ() { return clear(Q[0], Q[1], Q[2], Q[3], Q[4]); }
function clear(x0, z0, x1, z1, low) {
  const nx = Math.max(x0 - cx, 0, cx - x1), nz = Math.max(z0 - cz, 0, cz - z1);
  const dmin = Math.max(NEAR, Math.sqrt(nx * nx + nz * nz));
  const fx = Math.max(Math.abs(x0 - cx), Math.abs(x1 - cx)), fz = Math.max(Math.abs(z0 - cz), Math.abs(z1 - cz));
  const dmax = Math.sqrt(fx * fx + fz * fz);
  // (every box inside: its step at most this one, its need at least `need`)
  const lim = dmax - CELL * 1.5;
  let k = -1, lo = 0, hi = K - 1;
  if (lim > STEPS[K - 1]) k = K - 1, lo = K;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (STEPS[m] < lim) { k = m; lo = m + 1; } else hi = m - 1; }
  if (k < 0) return true; // (none of them reaches a step: none hidden)
  const rise = low - cy;
  const need = (rise < 0 ? rise / dmin : 0) + MARGIN / dmax - 1e-9;
  if (!across(x0, z0, x1, z1)) return false;
  const e0 = E0, e1 = E1;
  for (let e = e0; e <= e1; e++) {
    const r = ((e % RAYS) + RAYS) % RAYS;
    if (hor(r, k) > need) return false;
  }
  return true;
}

// An object of the scene: its world bounds (kept while its matrix stays),
// raised by the relief unless its material stands at its real height.
const _box = new THREE.Box3(), _s = new THREE.Sphere();
function bentTop(o, x0, z0, x1, z1, y1) {
  const m = o.material, flat = Array.isArray(m) ? m[0] && m[0].defines && 'NO_BEND' in m[0].defines : m && m.defines && 'NO_BEND' in m.defines;
  if (flat) return y1;
  return y1 + Math.max(reliefAt(x0, z0), reliefAt(x1, z0), reliefAt(x0, z1), reliefAt(x1, z1), reliefAt((x0 + x1) / 2, (z0 + z1) / 2)) + 0.5;
}
// userData.cullAt (metres): not drawn in the main view beyond that distance
// of its box (small things far off: chunker.js sets it on their cells).
// Only here, in the views: in the sun's map they stay as they are (the
// shadow cache, shadowCull.js, would redraw itself at each change).
function tooFar(o) {
  const d = o.userData.cullAt;
  if (!d || !cullLive) return false;
  const dx = Math.max(Q[0] - cx, 0, cx - Q[2]), dz = Math.max(Q[1] - cz, 0, cz - Q[3]);
  return dx * dx + dz * dz > d * d;
}
function objectHidden(o) {
  if (o.userData.noOcclude) return false;
  const b = occBox(o);
  Q.set(b);
  if (tooFar(o)) return true;
  return live && occludedQ();
}
// The box the test above takes for an object: x0, z0, x1, z1, top (kept
// while its matrix and instances stay).
function occBox(o) {
  const mw = o.matrixWorld.elements;
  let c = o._occ;
  if (c && c.v === (o.isInstancedMesh ? o.instanceMatrix.version : -1) && c.m[0] === mw[0] && c.m[12] === mw[12] && c.m[13] === mw[13] && c.m[14] === mw[14] && c.m[2] === mw[2] && c.m[10] === mw[10]) return c.b;
  c = o._occ || (o._occ = { m: new Float64Array(16), b: new Float64Array(5), v: 0 });
  c.m.set(mw);
  c.v = o.isInstancedMesh ? o.instanceMatrix.version : -1;
  c.b.set(boxOf(o));
  return c.b;
}
const _q = new Float64Array(5); // (what boxOf hands back)
function boxOf(o) {
  // Boxes for what has them (cells, instanced meshes), else the sphere.
  const geo = o.geometry;
  const bb = o.isInstancedMesh ? (o.boundingBox || (o.computeBoundingBox(), o.boundingBox)) : geo.boundingBox;
  if (bb && !bb.isEmpty()) _box.copy(bb).applyMatrix4(o.matrixWorld);
  else {
    if (o.boundingSphere !== undefined && o.boundingSphere) _s.copy(o.boundingSphere); else { if (!geo.boundingSphere) geo.computeBoundingSphere(); _s.copy(geo.boundingSphere); }
    _s.applyMatrix4(o.matrixWorld);
    _box.min.set(_s.center.x - _s.radius, _s.center.y - _s.radius, _s.center.z - _s.radius);
    _box.max.set(_s.center.x + _s.radius, _s.center.y + _s.radius, _s.center.z + _s.radius);
  }
  const b = _box, q = _q;
  q[0] = b.min.x; q[1] = b.min.z; q[2] = b.max.x; q[3] = b.max.z;
  q[4] = bentTop(o, b.min.x, b.min.z, b.max.x, b.max.z, b.max.y);
  return q;
}

// The chunker's cells, asked by their numbers (cellTest.js): the same box,
// distance and answer of the frame, kept side by side instead of on the
// objects, worked out again when the cell's source moved or changed.
let nCap = 4096;
let BX = new Float64Array(nCap * 6); // the box above (occBox), then userData.cullAt
let BV = new Int32Array(nCap).fill(-1); // the version it is of
let AF = new Int32Array(nCap).fill(-1), AR = new Uint8Array(nCap); // the frame it was last asked in, its answer
function grow(i) {
  if (i < nCap) return;
  while (i >= nCap) nCap *= 2;
  const b = new Float64Array(nCap * 6), v = new Int32Array(nCap).fill(-1), f = new Int32Array(nCap).fill(-1), r = new Uint8Array(nCap);
  b.set(BX); v.set(BV); f.set(AF); r.set(AR);
  BX = b; BV = v; AF = f; AR = r;
}
function cellBox(i, o) {
  grow(i);
  const v = versionOf(i);
  if (BV[i] !== v) {
    BX.set(boxOf(o), i * 6);
    BX[i * 6 + 5] = o.userData.cullAt || 0;
    BV[i] = v; AF[i] = -1;
  }
  return i * 6;
}
function cellHidden(i, o) {
  const a = cellBox(i, o);
  const d = BX[a + 5];
  if (d > 0 && cullLive) {
    const dx = Math.max(BX[a] - cx, 0, cx - BX[a + 2]), dz = Math.max(BX[a + 1] - cz, 0, cz - BX[a + 3]);
    if (dx * dx + dz * dz > d * d) return true;
  }
  if (!live) return false;
  // (already asked this frame by its box)
  if (AF[i] === frame) return AR[i] === 1;
  return occluded(BX[a], BX[a + 1], BX[a + 2], BX[a + 3], BX[a + 4]);
}

// A box of cells hidden as one (chunker.js: its cells in userData.leaves),
// in the main view: every one of them hidden for this camera (false
// whenever the test would not run for it). Each cell's answer is kept for
// the frame: the boxes nest, a cell is asked again by the box inside, and
// on its own after. A cell out of the view's frustum (fr) counts as hidden
// too, without asking the horizon: it would be left out of the view first,
// before this test, so nothing in the set would be drawn either way. (The
// boxes reach round the view's sides: some two cells in three asked here
// lay out of view, behind the camera even, each of them worked out along
// the rays there.)
export const binFrustum = { on: true, out: 0 }; // (off for comparisons)
export function allOccluded(camera, box, fr) {
  if (!live || !(camera === occlusion.camera || occlusion.mirrors.has(camera))) return false;
  const ud = box.userData, list = ud.leaves, byFr = binFrustum.on;
  // (the cells' numbers: they last as long as the box)
  const ids = ud.leafIds || (ud.leafIds = Int32Array.from(list, (k) => k._ni));
  for (let j = 0; j < ids.length; j++) {
    const i = ids[j], o = list[j], a = cellBox(i, o);
    if (AF[i] === frame) {
      if (AR[i] === 0 && !(byFr && !cellIn(fr, i, o))) return false;
      continue;
    }
    if (byFr && !cellIn(fr, i, o)) { binFrustum.out++; continue; }
    const r = occluded(BX[a], BX[a + 1], BX[a + 2], BX[a + 3], BX[a + 4]);
    AF[i] = frame; AR[i] = r ? 1 : 0;
    if (!r) return false;
  }
  return true;
}
// None of the cells of box number i (nor of any box inside it) can be
// hidden this frame (see clear): the boxes inside need not be asked. Asked
// from their ground box and lowest top together, kept under the box's own
// number while the cells stay as they were.
export function noneOccluded(i, box) {
  if (!live) return false;
  grow(i);
  const v = versionOf(i), a = i * 6;
  if (BV[i] !== v) {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, low = Infinity;
    for (const o of box.userData.leaves) {
      const c = cellBox(o._ni, o);
      x0 = Math.min(x0, BX[c]); z0 = Math.min(z0, BX[c + 1]); x1 = Math.max(x1, BX[c + 2]); z1 = Math.max(z1, BX[c + 3]);
      low = Math.min(low, BX[c + 4]);
    }
    BX[a] = x0; BX[a + 1] = z0; BX[a + 2] = x1; BX[a + 3] = z1; BX[a + 4] = low;
    BV[i] = v;
  }
  return clear(BX[a], BX[a + 1], BX[a + 2], BX[a + 3], BX[a + 4]);
}

let installed = false;
export function installOcclusion(renderer) {
  if (installed) return;
  installed = true;
  let active = false, mirror = false;
  const F = THREE.Frustum.prototype, orig = F.intersectsObject;
  F.intersectsObject = function (object) {
    // (a cell of the chunker, asked by its number: cellTest.js)
    const i = asked;
    if (i >= 0 ? !cellIn(this, i, object) : !orig.call(this, object)) return false;
    // (the river mirror: where no water reads it, see mirrorCull.js)
    if (mirror && (i >= 0 || (!object.isBatchedMesh && !object.isSkinnedMesh)) && mirrorHidden(object)) return false;
    if (i >= 0) {
      if (!active) return true;
      occlusion.tested++;
      if (cellHidden(i, object)) { occlusion.hidden++; return false; }
      return true;
    }
    if (!active || object.isBatchedMesh || object.isSkinnedMesh) return true;
    occlusion.tested++;
    if (objectHidden(object)) { occlusion.hidden++; return false; }
    return true;
  };
  const render = renderer.render;
  renderer.render = function (scene, camera) {
    const was = active, wasM = mirror;
    active = (live || cullLive) && (camera === occlusion.camera || occlusion.mirrors.has(camera));
    mirror = mirrorCull.on && mirrorCull.ready && camera === mirrorCull.cam;
    try { return render.call(this, scene, camera); } finally { active = was; mirror = wasM; }
  };
  const sm = renderer.shadowMap, shadows = sm.render;
  sm.render = function (...a) {
    const was = active, wasM = mirror;
    active = false; mirror = false;
    try { return shadows.apply(this, a); } finally { active = was; mirror = wasM; }
  };
}

// For the batches' own per-instance test (batchCull.js): is the main view
// being drawn, with the horizon worked out?
export function occlusionLive(camera) { return live && (camera === occlusion.camera || occlusion.mirrors.has(camera)); }

// (benches: the occluders along a ray from the camera)
export function occlusionProbe(angle, n = 40) {
  const out = [];
  const dx = Math.cos(angle), dz = Math.sin(angle);
  for (let k = 0; k < Math.min(n, K); k++) {
    const s = STEPS[k], i = Math.floor((cx + dx * s - X0) / CELL), j = Math.floor((cz + dz * s - Z0) / CELL);
    out.push([+s.toFixed(1), i >= 0 && j >= 0 && i < W && j < D ? +H[j * W + i].toFixed(1) : null]);
  }
  return { live, cx, cy, cz, out };
}

// (benches: the test set up for any camera)
occlusion.frameFor = occlusionFrame;

// (proofs: the box a cell is asked by, and the one worked out afresh)
export function cellBoxes(o) {
  const a = cellBox(o._ni, o);
  return { kept: Array.from(BX.subarray(a, a + 6)), now: [...boxOf(o), o.userData.cullAt || 0] };
}
