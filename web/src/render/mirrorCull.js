// What the river mirror draws for nothing.
//
// The river mirror (graphics.js renderWaterReflection) is the whole scene
// seen from under the water, and the water reads it only where the river
// lies: at each point of the water, the mirror's image at that point's own
// place (uWReflMat), nudged by the waves. Seen from a street by the quay
// that is most of the image; from the helicopter, 160 m up, the river is a
// ribbon across the screen and the rest of the mirror (the whole city
// round it, hundreds of draws) is drawn to be read by no one.
//
// Here the river's triangles are drawn into a coarse grid of the mirror's
// image (cells of GX x GY over its normalised coordinates), from the very
// pose the mirror is drawn from, each widened by MARGIN for the waves'
// nudge and a texel of filtering. Whatever is hidden from the water (by a
// bridge, the quays, a boat) counts as seen: the grid only says where no
// water can read at all. An object whose box, raised by the relief under
// it, lands wholly in cells no water reads is left out of the mirror; one
// that reaches behind the mirror's camera is kept. The nudge fades with
// distance (0.045 of the image near, 0.012 past 520 m): the river's large
// triangles are cut smaller near the camera, each grown by the most its
// own nearest point allows.

import * as THREE from 'three';
import { reliefMaxOver } from '../world/relief.js';

const GX = 64, GY = 36;
// (the waves nudge the reading by up to 0.045 of the image, water.js, so
// 0.09 in normalised coordinates, 0.024 from 520 m on; and a texel of the
// half-size image, with some to spare)
const NUDGE_NEAR = 0.09, NUDGE_FAR = 0.024, FADE0 = 40, FADE1 = 520, TEXEL = 0.012;
function margin(d) {
  const t = Math.min(1, Math.max(0, (d - FADE0) / (FADE1 - FADE0)));
  const fade = 1 - t * t * (3 - 2 * t);
  return NUDGE_FAR + (NUDGE_NEAR - NUDGE_FAR) * fade + TEXEL;
}
let MARGIN = 0.1;

export const mirrorCull = { on: true, cam: null, ready: false, tested: 0, hidden: 0, cells: 0 };

const mask = new Uint8Array(GX * GY);
export const __mask = mask; // (benches)
const SAT = new Int32Array((GX + 1) * (GY + 1)); // counts of water cells, summed (x, y)
const M = new THREE.Matrix4();
let me = M.elements, near = 0.1;
const _v = new THREE.Vector3(), _box = new THREE.Box3(), _s = new THREE.Sphere();

// Clip coordinates (x, y, w) of world points.
const P = new Float64Array(9 * 3), Q = new Float64Array(8 * 3);
function clip(out, o, x, y, z) {
  out[o] = me[0] * x + me[4] * y + me[8] * z + me[12];
  out[o + 1] = me[1] * x + me[5] * y + me[9] * z + me[13];
  out[o + 2] = me[3] * x + me[7] * y + me[11] * z + me[15];
}

// Marks the cells under a convex polygon (normalised coordinates xs, ys of
// n corners), grown by MARGIN.
const XS = new Float64Array(8), YS = new Float64Array(8);
function fill(n) {
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) { if (YS[i] < y0) y0 = YS[i]; if (YS[i] > y1) y1 = YS[i]; }
  y0 -= MARGIN; y1 += MARGIN;
  const j0 = Math.max(0, Math.floor((y0 + 1) * 0.5 * GY)), j1 = Math.min(GY - 1, Math.floor((y1 + 1) * 0.5 * GY));
  for (let j = j0; j <= j1; j++) {
    // (the polygon's x span over the row's band, the band grown by MARGIN)
    const a = (j / GY) * 2 - 1 - MARGIN, b = ((j + 1) / GY) * 2 - 1 + MARGIN;
    let x0 = Infinity, x1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const px = XS[i], py = YS[i], k = (i + 1) % n, qx = XS[k], qy = YS[k];
      if (py >= a && py <= b) { if (px < x0) x0 = px; if (px > x1) x1 = px; }
      for (const e of [a, b]) {
        if ((py - e) * (qy - e) < 0) {
          const x = px + ((qx - px) * (e - py)) / (qy - py);
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
        }
      }
    }
    if (!(x0 <= x1)) continue;
    const i0 = Math.max(0, Math.floor((x0 - MARGIN + 1) * 0.5 * GX)), i1 = Math.min(GX - 1, Math.floor((x1 + MARGIN + 1) * 0.5 * GX));
    for (let i = i0; i <= i1; i++) mask[j * GX + i] = 1;
  }
}

// The river's triangles in the world (kept while the mesh stays put).
function trisOf(m) {
  const g = m.geometry, mw = m.matrixWorld.elements;
  let c = m.userData._mirTris;
  if (c && c.g === g && c.v === g.attributes.position.version && c.m.every((x, i) => x === mw[i])) return c.t;
  const pos = g.attributes.position, idx = g.index, n = idx ? idx.count : pos.count, t = new Float64Array(n * 3);
  for (let i = 0; i < n; i++) {
    _v.fromBufferAttribute(pos, idx ? idx.getX(i) : i).applyMatrix4(m.matrixWorld);
    t[i * 3] = _v.x; t[i * 3 + 1] = _v.y; t[i * 3 + 2] = _v.z;
  }
  m.userData._mirTris = { g, v: pos.version, m: mw.slice(), t };
  return t;
}

let cx = 0, cy = 0, cz = 0;
// One triangle of the river into the grid: cut in four while it is large
// for its nearness (its nudge then shrinks with its far parts).
function tri(ax, ay, az, bx, by, bz, qx, qy, qz, depth) {
  const x0 = Math.min(ax, bx, qx), x1 = Math.max(ax, bx, qx), z0 = Math.min(az, bz, qz), z1 = Math.max(az, bz, qz), y0 = Math.min(ay, by, qy), y1 = Math.max(ay, by, qy);
  const dx = Math.max(x0 - cx, 0, cx - x1), dy = Math.max(y0 - cy, 0, cy - y1), dz = Math.max(z0 - cz, 0, cz - z1);
  // (less a little: the mirror's plane lies 2 cm over the water's)
  const d = Math.max(0, Math.sqrt(dx * dx + dy * dy + dz * dz) - 0.1);
  const size = Math.max(x1 - x0, z1 - z0);
  if (depth < 5 && d < FADE1 && size > 20 + 0.25 * d) {
    const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2, nx = (bx + qx) / 2, ny = (by + qy) / 2, nz = (bz + qz) / 2, ox = (qx + ax) / 2, oy = (qy + ay) / 2, oz = (qz + az) / 2;
    tri(ax, ay, az, mx, my, mz, ox, oy, oz, depth + 1);
    tri(mx, my, mz, bx, by, bz, nx, ny, nz, depth + 1);
    tri(ox, oy, oz, nx, ny, nz, qx, qy, qz, depth + 1);
    tri(mx, my, mz, nx, ny, nz, ox, oy, oz, depth + 1);
    return;
  }
  MARGIN = margin(d);
  clip(P, 0, ax, ay, az); clip(P, 3, bx, by, bz); clip(P, 6, qx, qy, qz);
  let behind = 0, left = 0, right = 0, low = 0, high = 0;
  for (let k = 0; k < 3; k++) {
    const x = P[k * 3], y = P[k * 3 + 1], w = P[k * 3 + 2], e = w + MARGIN * Math.abs(w);
    if (w < near) behind++;
    if (x < -e) left++;
    if (x > e) right++;
    if (y < -e) low++;
    if (y > e) high++;
  }
  if (behind === 3) return;
  if (behind === 0 && (left === 3 || right === 3 || low === 3 || high === 3)) return;
  // (cut at w = near: the corners in front, and where the edges cross it)
  let c = 0;
  for (let k = 0; k < 3; k++) {
    const o = k * 3, o2 = ((k + 1) % 3) * 3, wa = P[o + 2], wb = P[o2 + 2];
    if (wa >= near) { XS[c] = P[o] / wa; YS[c] = P[o + 1] / wa; c++; }
    if ((wa >= near) !== (wb >= near)) {
      const f = (near - wa) / (wb - wa);
      XS[c] = (P[o] + (P[o2] - P[o]) * f) / near; YS[c] = (P[o + 1] + (P[o2 + 1] - P[o + 1]) * f) / near; c++;
    }
  }
  if (c >= 3) fill(c);
}

// The grid for a mirror camera at its pose (after mirrorPose), from the
// river's meshes.
export function setMirrorMask(cam, meshes) {
  mirrorCull.cam = cam;
  mirrorCull.ready = false;
  if (!mirrorCull.on || !meshes) return;
  M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
  me = M.elements;
  near = cam.near;
  mask.fill(0);
  cx = cam.position.x; cy = cam.position.y; cz = cam.position.z;
  for (const m of meshes) {
    const T = trisOf(m);
    for (let t = 0; t < T.length; t += 9) tri(T[t], T[t + 1], T[t + 2], T[t + 3], T[t + 4], T[t + 5], T[t + 6], T[t + 7], T[t + 8], 0);
  }
  let cells = 0;
  for (let j = 0; j < GY; j++) {
    let row = 0;
    for (let i = 0; i < GX; i++) {
      row += mask[j * GX + i];
      SAT[(j + 1) * (GX + 1) + i + 1] = SAT[j * (GX + 1) + i + 1] + row;
    }
    cells += row;
  }
  mirrorCull.cells = cells;
  mirrorCull.ready = true;
}

// Whether no water reads where the object lands in the mirror.
export function mirrorHidden(o) {
  mirrorCull.tested++;
  const mw = o.matrixWorld.elements;
  let c = o._mir;
  if (!(c && c.v === (o.isInstancedMesh ? o.instanceMatrix.version : -1) && c.m[0] === mw[0] && c.m[5] === mw[5] && c.m[10] === mw[10] && c.m[12] === mw[12] && c.m[13] === mw[13] && c.m[14] === mw[14] && c.m[2] === mw[2] && c.m[8] === mw[8])) {
    const geo = o.geometry;
    const bb = o.isInstancedMesh ? (o.boundingBox || (o.computeBoundingBox(), o.boundingBox)) : geo && (geo.boundingBox || (geo.attributes.position && geo.attributes.position.array.length ? (geo.computeBoundingBox(), geo.boundingBox) : null));
    if (bb && !bb.isEmpty()) _box.copy(bb).applyMatrix4(o.matrixWorld);
    else {
      if (o.boundingSphere) _s.copy(o.boundingSphere);
      else if (geo && (geo.boundingSphere || geo.attributes.position)) { if (!geo.boundingSphere) geo.computeBoundingSphere(); _s.copy(geo.boundingSphere); }
      else return false;
      _s.applyMatrix4(o.matrixWorld);
      _box.min.set(_s.center.x - _s.radius, _s.center.y - _s.radius, _s.center.z - _s.radius);
      _box.max.set(_s.center.x + _s.radius, _s.center.y + _s.radius, _s.center.z + _s.radius);
    }
    if (!isFinite(_box.min.x) || !isFinite(_box.max.y)) return false;
    c = o._mir || (o._mir = { m: new Float64Array(16), b: new Float64Array(6), v: 0 });
    c.m.set(mw);
    c.v = o.isInstancedMesh ? o.instanceMatrix.version : -1;
    const b = c.b;
    // (the relief only lifts: the top raised by the most it rises there)
    b[0] = _box.min.x; b[1] = _box.min.y; b[2] = _box.min.z;
    b[3] = _box.max.x; b[4] = _box.max.y + reliefMaxOver(_box.min.x, _box.min.z, _box.max.x, _box.max.z) + 0.5; b[5] = _box.max.z;
  }
  const b = c.b;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let k = 0; k < 8; k++) {
    clip(Q, 0, k & 1 ? b[3] : b[0], k & 2 ? b[4] : b[1], k & 4 ? b[5] : b[2]);
    const w = Q[2];
    if (w < near) return false;
    const x = Q[0] / w, y = Q[1] / w;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return false; // (out of the image: three's own test)
  const i0 = Math.max(0, Math.floor((x0 + 1) * 0.5 * GX)), i1 = Math.min(GX - 1, Math.floor((x1 + 1) * 0.5 * GX));
  const j0 = Math.max(0, Math.floor((y0 + 1) * 0.5 * GY)), j1 = Math.min(GY - 1, Math.floor((y1 + 1) * 0.5 * GY));
  const W = GX + 1;
  const n = SAT[(j1 + 1) * W + i1 + 1] - SAT[j0 * W + i1 + 1] - SAT[(j1 + 1) * W + i0] + SAT[j0 * W + i0];
  if (n > 0) return false;
  mirrorCull.hidden++;
  return true;
}
