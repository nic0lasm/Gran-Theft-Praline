// The real roofs of the slice (sliceRoofs.json, from the Métropole de
// Lyon's 3D survey of the roofs, see tools/city/web_roofs.py). The IGN
// buildings of the slice are prisms cut near the ridge: their walls are cut
// down to the roof that stands on them, their flat top is lowered under it,
// and each surveyed roof pan is laid on, with the walls the survey gives it
// (gables, steps between roofs of different heights).

import * as THREE from 'three';
import data from './sliceRoofs.json';
import { GROUND_H, FLOOR_H } from './textures.js';

// Roof pans by building name: ring (x, y, z), plane y = a x + b z + c.
export function loadSliceRoofs() {
  const byName = new Map();
  for (const r of data.roofs) {
    const ring = [];
    for (let i = 0; i < r.r.length; i += 3) ring.push(new THREE.Vector3(r.r[i], r.r[i + 2], r.r[i + 1]));
    // Least-squares plane through the ring.
    let sx = 0, sz = 0, sy = 0, sxx = 0, szz = 0, sxz = 0, sxy = 0, szy = 0;
    const n = ring.length;
    for (const v of ring) { sx += v.x; sz += v.z; sy += v.y; sxx += v.x * v.x; szz += v.z * v.z; sxz += v.x * v.z; sxy += v.x * v.y; szy += v.z * v.y; }
    const mx = sx / n, mz = sz / n, my = sy / n;
    const cxx = sxx / n - mx * mx, czz = szz / n - mz * mz, cxz = sxz / n - mx * mz, cxy = sxy / n - mx * my, czy = szy / n - mz * my;
    const det = cxx * czz - cxz * cxz;
    const a = Math.abs(det) > 1e-6 && !r.p ? (cxy * czz - czy * cxz) / det : 0;
    const b = Math.abs(det) > 1e-6 && !r.p ? (czy * cxx - cxy * cxz) / det : 0;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const v of ring) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
    const pan = { ring, flat: !!r.p, e: r.e, f: r.f, m: r.m, a, b, c: my - a * mx - b * mz, x0, x1, z0, z1 };
    const name = data.names[r.b];
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(pan);
  }
  return byName;
}

const inside = (p, x, z) => {
  if (x < p.x0 || x > p.x1 || z < p.z0 || z > p.z1) return false;
  let c = false;
  const r = p.ring;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if ((r[i].z > z) !== (r[j].z > z) && x < r[i].x + ((z - r[i].z) * (r[j].x - r[i].x)) / (r[j].z - r[i].z)) c = !c;
  }
  return c;
};
const heightAt = (p, x, z) => (p.flat ? p.f : Math.min(p.f, Math.max(p.e, p.a * x + p.b * z + p.c)));

// The height a wall of the building is cut to: the lowest roof along it,
// a little inside. tri: the wall's triangle, n its outward normal.
export function wallCut(pans, tri, n, top) {
  const l = Math.hypot(n.x, n.z) || 1, nx = n.x / l, nz = n.z / l, tx = nz, tz = -nx;
  let lo = Infinity, hi = -Infinity;
  for (const v of tri) { const t = v.x * tx + v.z * tz; lo = Math.min(lo, t); hi = Math.max(hi, t); }
  const o = tri[0], d0 = o.x * nx + o.z * nz;
  let h = Infinity;
  for (let k = 0; k <= 4; k++) {
    const t = lo + ((hi - lo) * (k + 0.5)) / 5;
    for (const back of [0.4, 1.2]) {
      const x = tx * t + nx * (d0 - back), z = tz * t + nz * (d0 - back);
      for (const p of pans) if (inside(p, x, z)) h = Math.min(h, heightAt(p, x, z));
    }
  }
  if (h === Infinity) return null;
  return Math.min(top, Math.max(GROUND_H + FLOOR_H, h));
}

// Roof pans and their walls into the building batch. walls: the building's
// cut walls [{x0, z0, x1, z1, nx, nz, h}] (the IGN wall stands up to h).
export function emitRoofs(batch, pans, info, walls, cap, roofTint) {
  const up = new THREE.Vector3(0, 1, 0);
  for (const p of pans) {
    const r = p.ring;
    const contour = r.map((v) => new THREE.Vector2(v.x, v.z));
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(contour, []); } catch { continue; }
    const tint = p.flat ? [0.5, 0.5, 0.5] : roofTint;
    for (const [i, j, k] of tris) {
      const P = [r[i], r[j], r[k]].map((v) => new THREE.Vector3(v.x, p.flat ? p.f : heightAt(p, v.x, v.z), v.z));
      const nrm = new THREE.Vector3().subVectors(P[1], P[0]).cross(new THREE.Vector3().subVectors(P[2], P[0]));
      if (nrm.lengthSq() < 1e-10) continue;
      if (nrm.y < 0) { P.reverse(); nrm.negate(); }
      nrm.normalize();
      if (p.flat || nrm.y > 0.995) batch.emit(3, P, up, info, (v) => [v.x / 4, v.z / 4], tint);
      else batch.emit(3, P, nrm, info, (() => { const l = Math.hypot(nrm.x, nrm.z) || 1, dx = nrm.x / l, dz = nrm.z / l; return (v) => [(v.z * dx - v.x * dz) / 4, (v.x * dx + v.z * dz) / 4]; })(), tint);
    }
    // Walls the survey gives the pan: down to the ground (where the IGN wall
    // stands, only above it) or to the lower roof it rises from.
    let area = 0;
    for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; area += a.x * b.z - b.x * a.z; }
    const s = area > 0 ? -1 : 1; // outward side of an edge (x, z) -> (dz, -dx) * s
    for (let i = 0; i < r.length; i++) {
      const w = p.m[i];
      if (w == null) continue;
      const a = r[i], b = r[(i + 1) % r.length];
      const ex = b.x - a.x, ez = b.z - a.z, el = Math.hypot(ex, ez);
      if (el < 0.2) continue;
      const nx = (ez / el) * s, nz = (-ex / el) * s;
      let base = w === 0 ? cap : w;
      for (const g of walls) {
        if (g.nx * nx + g.nz * nz < 0.9) continue;
        const gl = Math.hypot(g.x1 - g.x0, g.z1 - g.z0), tx = (g.x1 - g.x0) / gl, tz = (g.z1 - g.z0) / gl;
        const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        const off = (mx - g.x0) * g.nx + (mz - g.z0) * g.nz, along = (mx - g.x0) * tx + (mz - g.z0) * tz;
        if (Math.abs(off) < 0.9 && along > -0.3 && along < gl + 0.3) base = Math.max(base, g.h);
      }
      base = Math.max(base, GROUND_H);
      const ya = p.flat ? p.f : heightAt(p, a.x, a.z), yb = p.flat ? p.f : heightAt(p, b.x, b.z);
      if (Math.max(ya, yb) - base < 0.05) continue;
      const poly = [new THREE.Vector3(a.x, base, a.z), new THREE.Vector3(b.x, base, b.z), new THREE.Vector3(b.x, Math.max(base, yb), b.z), new THREE.Vector3(a.x, Math.max(base, ya), a.z)];
      batch.addWall(poly.filter((v, k, arr) => k === 0 || v.distanceToSquared(arr[k - 1]) > 1e-6), new THREE.Vector3(nx, 0, nz), info);
    }
  }
}
