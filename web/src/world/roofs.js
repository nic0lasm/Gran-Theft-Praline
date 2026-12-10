// The real roofs of the slice (sliceRoofs.json, from the Métropole de
// Lyon's 3D survey of the roofs, see tools/city/web_roofs.py). The IGN
// buildings of the slice are prisms cut near the ridge: their walls are cut
// down to the roof that stands on them, their flat top is lowered under it,
// and each surveyed roof pan is laid on, with the walls the survey gives it
// (gables, steps between roofs of different heights).
//
// The survey keeps facets of a square metre and more: no dormer, no chimney.
// Those are added the way the buildings of Lyon have them: dormers in line
// with the window bays of the street fronts, chimney stacks astride the party
// walls where the roof is highest.

import * as THREE from 'three';
import data from './sliceRoofs.json';
import { GROUND_H, FLOOR_H, BAY_W, BAYS, FLOORS } from './textures.js';
import { makeRng } from '../util.js';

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

// The survey's own buildings (S_ names, web_roofs.py): the blocks the
// slice's GLB lacks. Each facet stands on walls raised from the ground along
// the edges whose wall comes down to it (m 0), up to the lower end of the
// edge, with a flat top at its lowest point, under the roof: the same prism
// a GLB building gives, so that the rest applies to it unchanged (the cut,
// the survey's walls above it, the fronts, dormers and stacks). As meshes
// for World.addGlbBuildings.
export function surveyMeshes() {
  const byName = new Map();
  for (const r of data.roofs) {
    const name = data.names[r.b];
    if (!name.startsWith('S_')) continue;
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name).push(r);
  }
  const out = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
  for (const [name, rs] of byName) {
    const pos = [], nor = [];
    // One triangle, wound to face n.
    const tri = (a, b, c, n) => {
      A.fromArray(a); B.fromArray(b); C.fromArray(c);
      N.subVectors(B, A).cross(C.clone().sub(A));
      if (N.x * n[0] + N.y * n[1] + N.z * n[2] < 0) [b, c] = [c, b];
      pos.push(...a, ...b, ...c); nor.push(...n, ...n, ...n);
    };
    for (const r of rs) {
      const ring = [];
      for (let i = 0; i < r.r.length; i += 3) ring.push([r.r[i], r.r[i + 1], r.r[i + 2]]); // x, z, y
      const n = ring.length;
      let area = 0;
      for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
      const s = area > 0 ? 1 : -1;
      const top = Math.min(...ring.map((q) => q[2]));
      let tris;
      try { tris = THREE.ShapeUtils.triangulateShape(ring.map((q) => new THREE.Vector2(q[0], q[1])), []); } catch { continue; }
      for (const [i, j, k] of tris) tri([ring[i][0], top, ring[i][1]], [ring[j][0], top, ring[j][1]], [ring[k][0], top, ring[k][1]], [0, 1, 0]);
      for (let i = 0; i < n; i++) {
        if (r.m[i] !== 0) continue;
        const a = ring[i], b = ring[(i + 1) % n];
        const ex = b[0] - a[0], ez = b[1] - a[1], el = Math.hypot(ex, ez);
        if (el < 0.2) continue;
        const nn = [(ez / el) * s, 0, (-ex / el) * s], h = Math.min(a[2], b[2]);
        tri([a[0], 0, a[1]], [b[0], 0, b[1]], [b[0], h, b[1]], nn);
        tri([a[0], 0, a[1]], [b[0], h, b[1]], [a[0], h, a[1]], nn);
      }
    }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    const m = new THREE.Mesh(g);
    m.name = name;
    m.updateMatrixWorld(true);
    out.push(m);
  }
  return out;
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

// The highest of the pans at (x, z), or -Infinity outside them all.
export function roofHeightAt(pans, x, z) {
  let h = -Infinity;
  for (const p of pans) if (inside(p, x, z)) h = Math.max(h, heightAt(p, x, z));
  return h;
}

// roofHeightAt over many pans (a city's), by 16 m cells of their boxes.
export function roofHeightIndex(pans) {
  const C = 16, cells = new Map();
  for (const p of pans) {
    const i0 = Math.floor(p.x0 / C), i1 = Math.floor(p.x1 / C), j0 = Math.floor(p.z0 / C), j1 = Math.floor(p.z1 / C);
    if (!((i1 - i0 + 1) * (j1 - j0 + 1) <= 4096)) return (x, z) => roofHeightAt(pans, x, z); // (a box beyond reason)
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const k = i * 65536 + j;
        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push(p);
      }
    }
  }
  return (x, z) => roofHeightAt(cells.get(Math.floor(x / C) * 65536 + Math.floor(z / C)) || [], x, z);
}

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

// Roof pans into the building batch. Returns the walls the survey gives
// them, for emitSurveyWalls once the whole slice is known.
export function emitRoofs(batch, pans, info, roofTint) {
  const up = new THREE.Vector3(0, 1, 0);
  const specs = [];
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
      else batch.emit(3, P, nrm, info, slopeUv(nrm), tint);
    }
    let area = 0;
    for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; area += a.x * b.z - b.x * a.z; }
    const s = area > 0 ? 1 : -1; // outward side of an edge (x, z) -> (dz, -dx) * s
    for (let i = 0; i < r.length; i++) {
      const w = p.m[i];
      if (w == null) continue;
      const a = r[i], b = r[(i + 1) % r.length];
      const ex = b.x - a.x, ez = b.z - a.z, el = Math.hypot(ex, ez);
      if (el < 0.03) continue; // (short ones too: a jog in a wall left a slit onto the sky)
      specs.push({ a, b, w, nx: (ez / el) * s, nz: (-ex / el) * s, ya: p.flat ? p.f : heightAt(p, a.x, a.z), yb: p.flat ? p.f : heightAt(p, b.x, b.z) });
    }
  }
  return specs;
}

// The walls the survey gives the pans: down to the ground (where the IGN
// wall stands, only above it) or to the lower roof they rise from (down to
// the building's cut, cap, where that roof is not in the slice). walls: the
// building's cut IGN walls [{x0, z0, x1, z1, nx, nz, h}]. ctx: roofAt(x, z)
// the highest roof of the slice there, own(x, z) under this building's
// roofs, built(x, z) on a building, front(poly, n, base) (optional) a wall
// that has windows all the same (the street pictures show them, or a tower
// rises over its podium: podiumTower). A wall standing over another building is
// a blind party wall: pushed to `blind` for plain render (addBlindWalls);
// the others, over a street, a courtyard or the building's own lower roof,
// get the windows of its fronts. split(poly, n), if given, cuts a wall into
// [{ poly, fill }] pieces: a `fill` piece stands where a photographed block
// has a hole (sliceBlocks.js holeSplit) and is pushed with `fill: true` and
// its own crossfade slot (fill.near), or drawn with fill.info.
export function emitSurveyWalls(batch, specs, info, walls, cap, ctx, blind, col, split = null) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  for (const { a, b, w, nx, nz, ya, yb } of specs) {
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, ox = mx + nx * 0.6, oz = mz + nz * 0.6;
    let base = cap;
    if (w !== 0) {
      const below = ctx.roofAt(ox, oz);
      base = below === -Infinity ? cap : Math.min(w, below);
    }
    for (const g of walls) {
      if (g.nx * nx + g.nz * nz < 0.9) continue;
      const gl = Math.hypot(g.x1 - g.x0, g.z1 - g.z0), tx = (g.x1 - g.x0) / gl, tz = (g.z1 - g.z0) / gl;
      const off = (mx - g.x0) * g.nx + (mz - g.z0) * g.nz, along = (mx - g.x0) * tx + (mz - g.z0) * tz;
      if (Math.abs(off) < 0.9 && along > -0.3 && along < gl + 0.3) base = Math.max(base, g.h);
    }
    base = Math.max(base, GROUND_H);
    if (Math.max(ya, yb) - base < 0.05) continue;
    const poly = [V(a.x, base, a.z), V(b.x, base, b.z), V(b.x, Math.max(base, yb), b.z), V(a.x, Math.max(base, ya), a.z)]
      .filter((v, k, arr) => k === 0 || v.distanceToSquared(arr[k - 1]) > 1e-6);
    if (poly.length < 3) continue;
    const n = V(nx, 0, nz);
    const isBlind = !ctx.own(ox, oz) && ctx.built(ox, oz) && !(ctx.front && ctx.front(poly, n, base));
    for (const { poly: p, fill } of (split && split(poly, n)) || [{ poly }]) {
      if (isBlind) blind.push(fill ? { poly: p, n, col: fill.col || col, far: fill.far, fill: true, near: fill.near } : { poly: p, n, col });
      else batch.addWall(p, n, fill ? fill.info : info);
    }
  }
}

// Whether a building is a tower on a podium (the one on place de la
// Croix-Rousse): tall, most of its outline standing on a low roof (a wall
// coming down to PODIUM_H at most) rather than on the ground. Its walls over
// that roof are fronts with windows, not blind party walls.
export const PODIUM_H = 6.5;
export function podiumTower(pans) {
  let all = 0, ground = 0, low = 0, top = 0;
  for (const p of pans) {
    top = Math.max(top, p.f);
    const r = p.ring;
    for (let i = 0; i < r.length; i++) {
      const w = p.m[i];
      if (w == null) continue;
      const a = r[i], b = r[(i + 1) % r.length], l = Math.hypot(b.x - a.x, b.z - a.z);
      all += l;
      if (w === 0) ground += l;
      else if (w <= PODIUM_H) low += l;
    }
  }
  return top >= 15 && all >= 40 && ground < 0.4 * all && low > 0.4 * all;
}

// Blind party walls into a stone accumulator (cityDetail.js), as plain
// render in the building's colour (those over a hole of a photographed
// block: `far`, the colour they take as it fades to its photograph).
export function addBlindWalls(acc, list) {
  for (const { poly, n, col, near, far } of list) {
    acc.near = near || 0;
    acc.far = far || null;
    const tx = n.z, tz = -n.x;
    let P = poly.map((v) => [v.x, v.y, v.z]);
    const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
    if ((e1[1] * e2[2] - e1[2] * e2[1]) * n.x + (e1[0] * e2[1] - e1[1] * e2[0]) * n.z < 0) P = P.reverse();
    const uv = (p) => [p[0] * tx + p[2] * tz, p[1]];
    for (let i = 1; i + 1 < P.length; i++) acc.quad(P[0], P[i], P[i + 1], P[i + 1], [n.x, 0, n.z], [uv(P[0]), uv(P[i]), uv(P[i + 1]), uv(P[i + 1])], col);
  }
  acc.near = 0;
  acc.far = null;
}

// Polygon into the building batch, wound to face n.
function face(batch, g, poly, n, info, uvFn, col) {
  const e1 = new THREE.Vector3().subVectors(poly[1], poly[0]), e2 = new THREE.Vector3().subVectors(poly[2], poly[0]);
  if (e1.cross(e2).dot(n) < 0) poly = poly.slice().reverse();
  batch.emitPoly(g, poly, n, info, uvFn, col);
}

// Roof tiles run down the slope of a face with normal n.
const slopeUv = (n) => {
  const l = Math.hypot(n.x, n.z);
  if (l < 0.05) return (v) => [v.x / 4, v.z / 4];
  const dx = n.x / l, dz = n.z / l;
  return (v) => [(v.z * dx - v.x * dz) / 4, (v.x * dx + v.z * dz) / 4];
};

// Dormers on the pans whose eaves look down on a street: in line with the
// window bays of the front below (the facade texture's bays, info.uOff), each
// a stone front with the short attic window of the rusticated texture (group
// 4, with its rooms and night lights), cheeks, and a little gabled roof of the
// pan's tiles or zinc, or a flat top where the pan is too low for the gable.
// Every bay on a mansard, every other bay on a tiled roof, and only on some
// tiled roofs. street(x, z): is that point out in a street. Returns the count.
export function emitDormers(batch, pans, info, roofTint, wallCol, street) {
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const span = BAY_W * BAYS, attic = (FLOORS - 1 + 0.12) / FLOORS;
  let count = 0;
  for (const p of pans) {
    if (p.flat || Math.hypot(p.a, p.b) < 0.45) continue;
    const r = p.ring;
    for (let i = 0; i < r.length; i++) {
      const A = r[i], B = r[(i + 1) % r.length];
      const ex = B.x - A.x, ez = B.z - A.z, L = Math.hypot(ex, ez);
      if (L < 3) continue;
      if (Math.abs(heightAt(p, A.x, A.z) - p.e) > 0.3 || Math.abs(heightAt(p, B.x, B.z) - p.e) > 0.3) continue;
      // The eave's outward normal points down the slope; k: rise a metre in.
      let nx = ez / L, nz = -ex / L;
      if (p.a * nx + p.b * nz > 0) { nx = -nx; nz = -nz; }
      const k = -(p.a * nx + p.b * nz);
      if (k < 0.4) continue;
      const mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      if (!street(mx + nx * 2.5, mz + nz * 2.5)) continue;
      const steep = k > 1.2;
      if (!steep && Math.floor(info.uOff * 7) % 5 >= 3) continue;
      // Along the front as the facade texture counts it (world.js addWall).
      const tx = nz, tz = -nx;
      const uA = A.x * tx + A.z * tz, uB = B.x * tx + B.z * tz;
      const lo = Math.min(uA, uB), hi = Math.max(uA, uB);
      const n = V(nx, 0, nz), t = V(tx, 0, tz);
      const uvW = (y0) => (v) => [(v.x * tx + v.z * tz + info.uOff) / span, attic + (v.y - y0) / (FLOOR_H * FLOORS)];
      const sb = steep ? 0.3 : 0.6, hw = 0.85, Hf = 2.1;
      for (let b = Math.ceil((lo + info.uOff) / BAY_W - 0.5); ; b++) {
        const c = (b + 0.5) * BAY_W - info.uOff;
        if (c > hi - 1.1) break;
        if (c < lo + 1.1 || (!steep && b % 2)) continue;
        const f = (c - uA) / (uB - uA);
        const cx = A.x + ex * f - nx * sb, cz = A.z + ez * f - nz * sb;
        const yF = heightAt(p, cx, cz), yt = yF + Hf;
        let gh = 0.42;
        if (yt + gh > p.f - 0.15) gh = 0;
        if (yt > p.f - 0.15) continue;
        const Dt = Hf / k, Dr = (Hf + gh) / k;
        const pt = (s, d) => [cx + tx * s - nx * d, cz + tz * s - nz * d];
        if (![[-hw - 0.1, 0.05], [hw + 0.1, 0.05], [-hw - 0.1, Dr + 0.1], [hw + 0.1, Dr + 0.1]].every(([s, d]) => { const [x, z] = pt(s, d); return inside(p, x, z); })) continue;
        const [x0, z0] = pt(-hw, 0), [x1, z1] = pt(hw, 0), [kx0, kz0] = pt(-hw, Dt), [kx1, kz1] = pt(hw, Dt), [rx, rz] = pt(0, Dr);
        const base = Math.min(heightAt(p, x0, z0), heightAt(p, x1, z1)) - 0.12;
        const uv = uvW(yF);
        // Front and its pediment.
        face(batch, 4, [V(x0, base, z0), V(x1, base, z1), V(x1, yt, z1), V(x0, yt, z0)], n, info, uv, wallCol);
        if (gh > 0) face(batch, 4, [V(x0, yt, z0), V(x1, yt, z1), V(cx, yt + gh, cz)], n, info, uv, wallCol);
        // Cheeks, painted with the plain wall between two bays.
        const sc = Math.min(1, 1.6 / Dt), u0 = (b + 1) * BAY_W;
        const cheekUv = (v) => [(u0 + (((cx - v.x) * nx + (cz - v.z) * nz) - Dt / 2) * sc) / span, attic + (v.y - yF) / (FLOOR_H * FLOORS)];
        face(batch, 4, [V(x0, base, z0), V(x0, yt, z0), V(kx0, yt, kz0), V(kx0, yt - 0.12, kz0)], V(-tx, 0, -tz), info, cheekUv, wallCol);
        face(batch, 4, [V(x1, base, z1), V(x1, yt, z1), V(kx1, yt, kz1), V(kx1, yt - 0.12, kz1)], t, info, cheekUv, wallCol);
        // Roof.
        const roof = (poly) => {
          const nr = new THREE.Vector3().subVectors(poly[1], poly[0]).cross(new THREE.Vector3().subVectors(poly[2], poly[0])).normalize();
          if (nr.y < 0) nr.negate();
          face(batch, 3, poly, nr, info, slopeUv(nr), roofTint);
        };
        if (gh > 0) {
          roof([V(x0, yt, z0), V(cx, yt + gh, cz), V(rx, yt + gh, rz), V(kx0, yt, kz0)]);
          roof([V(cx, yt + gh, cz), V(x1, yt, z1), V(kx1, yt, kz1), V(rx, yt + gh, rz)]);
        } else roof([V(x0, yt, z0), V(x1, yt, z1), V(kx1, yt, kz1), V(kx0, yt, kz0)]);
        count++;
      }
    }
  }
  return count;
}

// Chimney stacks astride the party walls of a building (walls whose outside
// is another building: built(x, z)), one a wall, where the roof is highest
// along it. placed: the stacks so far, so that the neighbour on the other
// side of the wall does not get one too.
export function findStacks(pans, walls, info, built, placed) {
  const rng = makeRng(Math.floor(Math.abs(info.uOff) * 1e4));
  const roofAt = (x, z) => roofHeightAt(pans, x, z);
  const own = (x, z) => roofAt(x, z) > -Infinity;
  for (const w of walls) {
    const L = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
    if (L < 3) continue;
    const tx = (w.x1 - w.x0) / L, tz = (w.z1 - w.z0) / L;
    if (![0.25, 0.5, 0.75].every((f) => { const x = w.x0 + tx * L * f + w.nx * 1.2, z = w.z0 + tz * L * f + w.nz * 1.2; return built(x, z) && !own(x, z); })) continue;
    // The highest point of the roof along the wall, a little inside.
    let best = -Infinity, s = 0;
    for (let u = 0.8; u <= L - 0.8; u += 0.5) {
      const h = roofAt(w.x0 + tx * u - w.nx * 0.45, w.z0 + tz * u - w.nz * 0.45);
      if (h > best + 0.05) { best = h; s = u; }
    }
    if (best === -Infinity) continue;
    const hl = Math.min((L - 0.4) / 2, 0.45 + rng() * 0.75);
    s = Math.min(L - hl - 0.2, Math.max(hl + 0.2, s));
    const x = w.x0 + tx * s, z = w.z0 + tz * s;
    if (placed.some((q) => Math.hypot(q.x - x, q.z - z) < 3)) continue;
    let lo = Infinity, top = -Infinity;
    for (const d of [-hl, 0, hl]) {
      const h = roofAt(x + tx * d - w.nx * 0.45, z + tz * d - w.nz * 0.45);
      if (h === -Infinity) continue;
      lo = Math.min(lo, h); top = Math.max(top, h);
    }
    if (lo === Infinity) continue;
    const brick = rng() < 0.3;
    const col = brick ? [0.62, 0.42, 0.36] : info.tint.map((v) => v * (0.9 + rng() * 0.08));
    placed.push({ x, z, tx, tz, nx: w.nx, nz: w.nz, hl, hd: 0.3, y0: lo - 0.6, y1: top + 0.9 + rng() * 0.8, col, pots: Math.max(1, Math.floor((hl * 2) / 0.42)) });
  }
}

// The stacks into a stone accumulator (cityDetail.js): the stack, a cap
// and a row of terracotta pots.
export function addStacks(acc, stacks) {
  const quad = (pts, n, col) => {
    const [a, b, c] = pts;
    const cr = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) pts = pts.slice().reverse();
    const uvs = pts.map((p) => [(p[0] * n[2] - p[2] * n[0] + (n[1] ? p[2] : 0)) * 0.5, (n[1] ? p[0] : p[1]) * 0.5]);
    acc.quad(pts[0], pts[1], pts[2], pts[3], n, uvs, col);
  };
  const box = (q, hl, hd, y0, y1, col) => {
    const P = (s, d, y) => [q.x + q.tx * s + q.nx * d, y, q.z + q.tz * s + q.nz * d];
    quad([P(-hl, hd, y0), P(hl, hd, y0), P(hl, hd, y1), P(-hl, hd, y1)], [q.nx, 0, q.nz], col);
    quad([P(-hl, -hd, y0), P(hl, -hd, y0), P(hl, -hd, y1), P(-hl, -hd, y1)], [-q.nx, 0, -q.nz], col);
    quad([P(hl, -hd, y0), P(hl, hd, y0), P(hl, hd, y1), P(hl, -hd, y1)], [q.tx, 0, q.tz], col);
    quad([P(-hl, -hd, y0), P(-hl, hd, y0), P(-hl, hd, y1), P(-hl, -hd, y1)], [-q.tx, 0, -q.tz], col);
    quad([P(-hl, -hd, y1), P(hl, -hd, y1), P(hl, hd, y1), P(-hl, hd, y1)], [0, 1, 0], col);
  };
  const capCol = (c) => c.map((v) => Math.min(1, v * 1.08));
  for (const q of stacks) {
    acc.near = q.near || 0; // (Acc in cityDetail.js: the block, sliceBlocks.js)
    box(q, q.hl, q.hd, q.y0, q.y1, q.col);
    box(q, q.hl + 0.06, q.hd + 0.06, q.y1, q.y1 + 0.1, capCol(q.col));
    for (let k = 0; k < q.pots; k++) {
      const s = -q.hl + ((k + 0.5) * 2 * q.hl) / q.pots;
      const h = 0.3 + ((k * 7 + q.pots) % 3) * 0.06;
      box({ ...q, x: q.x + q.tx * s, z: q.z + q.tz * s }, 0.08, 0.08, q.y1 + 0.1, q.y1 + 0.1 + h, [0.7, 0.42, 0.32]);
    }
  }
  acc.near = 0;
}
