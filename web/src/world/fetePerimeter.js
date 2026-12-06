// The security perimeter of the Fête des Lumières 2026 (Lyon Mag, 30
// November 2026): the Presqu'île, from the slopes of the Croix-Rousse down
// to Bellecour, is closed to the public from 18h (17h on Sunday) and
// entered only through checkpoints: anti-ram devices at the entry and exit
// points (71 of them with the parc de la Tête d'Or's), a visual check and a
// bag search at each, waiting pens behind them; no bus runs inside.
//
// What the source leaves out is the game's choice: the perimeter lifts an
// hour after the last show (a guess); each street that leaves the quais or
// the streets south of the square is closed by two staggered rows of concrete
// blocks (the stud-topped ones used at events: walkers weave through, no
// car or scooter can), then a line of crowd barriers ("barrières Vauban")
// with one to three openings where agents search the bags, the municipal
// police standing in the pen between the two. Cars do not enter; those
// already inside leave (traffic.js), and the people at the checkpoints are
// brought in by systems/checkpoints.js.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';
import { canvas, toTexture, deriveNormalMap, noise } from './textures.js';
import { feteDays } from './feteLumieres.js';
import { SQUARE } from './zone.js';

// Checkpoints drawn within this distance of the camera (they stand low,
// between buildings).
const DRAW = 230;

export function perimeterHours(d) {
  if (!feteDays(d)) return null;
  return d.getDate() === 6 ? { from: 17, to: 23 } : { from: 18, to: 24 };
}
export function perimeterActive(d, hour) {
  const h = perimeterHours(d);
  return !!h && hour >= h.from && hour < h.to;
}

// ---- Materials --------------------------------------------------------------

// Cast concrete, a 1.5 m tile: grey with a warm cast, pores, formwork
// marks, rust run from the lifting anchors, grime along the foot (the bottom
// 18 cm of the tile; the top faces take a band higher up).
function concreteMaterial() {
  const W = 512, rng = makeRng(9119);
  const c = canvas(W, W), g = c.getContext('2d');
  g.fillStyle = '#a9a59c'; g.fillRect(0, 0, W, W);
  for (let k = 0; k < 160; k++) {
    const x = rng() * W, y = rng() * W, r = 15 + rng() * 60, v = rng() < 0.5 ? 60 : 230;
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(${v},${v - 4},${v - 10},0.07)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
    g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  noise(g, W, W, rng, 26000, 0.12);
  // Pores and blowholes.
  for (let k = 0; k < 900; k++) {
    const r = 0.6 + rng() * 1.6;
    g.fillStyle = `rgba(45,42,38,${0.25 + rng() * 0.4})`;
    g.beginPath(); g.arc(rng() * W, rng() * W, r, 0, Math.PI * 2); g.fill();
  }
  // Formwork joints, faint.
  g.strokeStyle = 'rgba(70,66,60,0.18)'; g.lineWidth = 1.5;
  for (const x of [W * 0.31, W * 0.79]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + rng() * 4 - 2, W); g.stroke(); }
  // Rust and wet runs down the sides (sides use v from 0 to 0.53).
  for (let k = 0; k < 14; k++) {
    const x = rng() * W, y0 = W * (1 - 0.53), len = W * (0.12 + rng() * 0.3);
    const gr = g.createLinearGradient(0, y0, 0, y0 + len);
    const rust = rng() < 0.4;
    gr.addColorStop(0, rust ? 'rgba(122,74,38,0.28)' : 'rgba(60,58,54,0.18)'); gr.addColorStop(1, 'rgba(60,58,54,0)');
    g.fillStyle = gr; g.fillRect(x, y0, 2 + rng() * 5, len);
  }
  // Grime and splashes at the foot.
  const foot = g.createLinearGradient(0, W, 0, W * 0.86);
  foot.addColorStop(0, 'rgba(48,44,38,0.55)'); foot.addColorStop(1, 'rgba(48,44,38,0)');
  g.fillStyle = foot; g.fillRect(0, W * 0.86, W, W * 0.14);
  const map = toTexture(c);
  return new THREE.MeshStandardMaterial({ map, normalMap: deriveNormalMap(c, 1.4), normalScale: new THREE.Vector2(0.8, 0.8), roughness: 0.93 });
}

// Box-projected UVs in metres (tile 1.5 m): sides take the height as v from
// the foot, top faces a band clear of the foot's grime.
function concreteUV(geo) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    if (ay >= ax && ay >= az) uv.setXY(i, x / 1.5 + 0.3, 0.25 + (z + 0.4) / 1.5);
    else if (ax >= az) uv.setXY(i, z / 1.5 + 0.6, y / 1.5);
    else uv.setXY(i, x / 1.5, y / 1.5);
  }
  return geo;
}

// A concrete block L long, 0.8 m wide and high, one stud every 0.8 m or so.
function blockGeometry(L) {
  const body = concreteUV(new RoundedBoxGeometry(L, 0.8, 0.8, 1, 0.05).translate(0, 0.4, 0));
  const parts = [body];
  const n = Math.max(1, Math.round(L / 0.9));
  for (let i = 0; i < n; i++) {
    const s = new THREE.CylinderGeometry(0.17, 0.18, 0.07, 10, 1).translate(-L / 2 + (L * (i + 0.5)) / n, 0.835, 0);
    parts.push(concreteUV(s.toNonIndexed()));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

// A crowd barrier: 2 m by 1.1 m of galvanised tube, vertical bars, two flat
// feet across.
function barrierGeometry() {
  const parts = [];
  const tube = (x0, y0, z0, x1, y1, z1, r, seg) => {
    const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1);
    const len = a.distanceTo(b);
    const geo = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    geo.applyQuaternion(q);
    geo.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    parts.push(geo);
  };
  const H0 = 0.16, H1 = 1.1;
  tube(-0.98, H1, 0, 0.98, H1, 0, 0.019, 7); // top rail
  tube(-0.98, H0, 0, 0.98, H0, 0, 0.019, 7); // bottom rail
  for (const x of [-0.98, 0.98]) tube(x, 0.02, 0, x, H1 + 0.02, 0, 0.019, 7); // end posts down to the feet
  for (let i = 1; i <= 13; i++) { const x = -0.98 + (1.96 * i) / 14; tube(x, H0, 0, x, H1, 0, 0.008, 4); }
  for (const x of [-0.86, 0.86]) parts.push(new THREE.BoxGeometry(0.05, 0.03, 0.72).translate(x, 0.015, 0)); // feet
  // A hook at one end.
  tube(0.98, H1 - 0.05, 0, 1.04, H1 - 0.05, 0, 0.012, 5);
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

// A folding table, its length along local z: white top, steel trestles.
function tableGeometry() {
  const top = new RoundedBoxGeometry(0.72, 0.045, 1.8, 2, 0.015).translate(0, 0.74, 0).toNonIndexed();
  const legs = [];
  for (const z of [-0.7, 0.7]) for (const x of [-0.3, 0.3]) legs.push(new THREE.CylinderGeometry(0.015, 0.015, 0.73, 5, 1, true).translate(x, 0.365, z).toNonIndexed());
  for (const z of [-0.7, 0.7]) legs.push(new THREE.CylinderGeometry(0.012, 0.012, 0.6, 5, 1, true).rotateZ(Math.PI / 2).translate(0, 0.2, z).toNonIndexed());
  return { top: mergeGeometries([top]), legs: mergeGeometries(legs) };
}

// The notice on the barriers, the same at each opening (the wording is the
// game's). Bottom strip of the texture left blank for the back of the sheet.
function noticeTexture() {
  const c = canvas(512, 256), g = c.getContext('2d');
  g.fillStyle = '#f7f6f2'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#c8102e'; g.fillRect(0, 0, 512, 56);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = 'bold 34px Helvetica, Arial, sans-serif';
  g.fillText('FÊTE DES LUMIÈRES', 256, 30);
  g.fillStyle = '#1b1b1b';
  g.font = 'bold 40px Helvetica, Arial, sans-serif';
  g.fillText('CONTRÔLE VISUEL', 256, 98);
  g.fillText('DES SACS', 256, 142);
  g.font = '22px Helvetica, Arial, sans-serif';
  g.fillText('Merci de présenter vos sacs ouverts', 256, 182);
  // Wear: creases and the rain's grey.
  const rng = makeRng(31);
  noise(g, 512, 200, rng, 1500, 0.05);
  g.fillStyle = '#f7f6f2'; g.fillRect(0, 208, 512, 48);
  return toTexture(c, false);
}

// ---- Layout -------------------------------------------------------------------

// The perimeter: the Presqu'île's streets clear of the quais (QUAI m from the
// water: their roads and pavements stay open) and north of the streets
// leaving the square's south side (SOUTH m past its south side).
const QUAI = 34, SOUTH = 28;

function perimeterMask(world, T) {
  const g = world.grid, [, , se, sw] = SQUARE;
  const dw = g.distanceField((t) => t === T.WATER, 80);
  const ex = se.x - sw.x, ez = se.z - sw.z, el = Math.hypot(ex, ez), nx = ez / el, nz = -ex / el;
  // (n points out of the square, southwards)
  const south = (x, z) => (x - sw.x) * nx + (z - sw.z) * nz;
  const free = (t) => t !== T.BUILD && t !== T.WATER && t !== T.OBST;
  const inMask = (ix, iz, slack = 0) => {
    if (!g.inside(ix, iz)) return false;
    const i = iz * g.w + ix;
    return !world.offLand[i] && dw[i] > QUAI - slack && south(g.cx(ix), g.cz(iz)) < SOUTH + slack;
  };
  return { dw, south, free, inMask, n: { x: nx, z: nz } };
}

// The streets that cross the perimeter's edge: the runs of street cells on
// its edge, cut every 36 m, each with the way in (towards the water's
// distance growing, or north of the south line).
function crossings(world, T, M) {
  const g = world.grid, out = [];
  const edge = new Uint8Array(g.w * g.h);
  for (let iz = 1; iz < g.h - 1; iz++) {
    for (let ix = 1; ix < g.w - 1; ix++) {
      const i = iz * g.w + ix;
      if (!M.free(g.cells[i]) || !M.inMask(ix, iz)) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = i + dz * g.w + dx;
        if (M.free(g.cells[j]) && !M.inMask(ix + dx, iz + dz) && !world.offLand[j]) { edge[i] = 1; break; }
      }
    }
  }
  const seen = new Uint8Array(g.w * g.h);
  for (let i0 = 0; i0 < edge.length; i0++) {
    if (!edge[i0] || seen[i0]) continue;
    const cells = [], stack = [i0];
    seen[i0] = 1;
    while (stack.length) {
      const i = stack.pop();
      cells.push(i);
      const ix = i % g.w, iz = (i / g.w) | 0;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const j = (iz + dz) * g.w + ix + dx;
        if (j >= 0 && j < edge.length && edge[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (cells.length < 5) continue;
    // Principal axis of the run, chunks of 36 m along it.
    const P = cells.map((i) => ({ x: g.cx(i % g.w), z: g.cz((i / g.w) | 0), i }));
    let cx = 0, cz = 0;
    for (const p of P) { cx += p.x; cz += p.z; }
    cx /= P.length; cz /= P.length;
    let sxx = 0, szz = 0, sxz = 0;
    for (const p of P) { sxx += (p.x - cx) ** 2; szz += (p.z - cz) ** 2; sxz += (p.x - cx) * (p.z - cz); }
    const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ux = Math.cos(ang), uz = Math.sin(ang);
    P.sort((a, b) => (a.x - cx) * ux + (a.z - cz) * uz - ((b.x - cx) * ux + (b.z - cz) * uz));
    const l0 = (P[0].x - cx) * ux + (P[0].z - cz) * uz, l1 = (P[P.length - 1].x - cx) * ux + (P[P.length - 1].z - cz) * uz;
    const parts = Math.max(1, Math.ceil((l1 - l0) / 36));
    for (let k = 0; k < parts; k++) {
      const a = l0 + ((l1 - l0) * k) / parts, b = l0 + ((l1 - l0) * (k + 1)) / parts + 0.01;
      const Q = P.filter((p) => { const l = (p.x - cx) * ux + (p.z - cz) * uz; return l >= a && l < b; });
      if (Q.length < 4) continue;
      let qx = 0, qz = 0;
      for (const p of Q) { qx += p.x; qz += p.z; }
      qx /= Q.length; qz /= Q.length;
      // The way in: whichever normal leads into the mask.
      let ix = -uz, iz = ux;
      const score = (sx, sz) => { let n = 0; for (const d of [2, 4, 6, 8]) if (M.inMask(g.ix(qx + sx * d), g.iz(qz + sz * d))) n++; return n; };
      if (score(-ix, -iz) > score(ix, iz)) { ix = -ix; iz = -iz; }
      const walk = !Q.some((p) => g.cells[p.i] === T.ROAD);
      out.push({ x: qx, z: qz, ux, uz, ix, iz, walk });
    }
  }
  return out;
}

export function buildPerimeter(world, T) {
  const g = world.grid;
  const M = perimeterMask(world, T);
  const free = (t) => t !== T.BUILD && t !== T.WATER;
  const group = new THREE.Group();
  group.name = 'fete-perimeter';
  const blocks = { 3: [], 2: [], 1: [] }, barriers = [], tables = [], notices = [];
  const saved = [], taken = new Set();
  const take = (x, z) => {
    const ix = g.ix(x), iz = g.iz(z);
    if (!g.inside(ix, iz)) return;
    const i = iz * g.w + ix, t = g.cells[i];
    if (!free(t) || t === T.OBST || taken.has(i)) return;
    taken.add(i); saved.push([i, t]);
  };
  // A box's cells: every half metre over it.
  const takeBox = (p, ux, uz, ix, iz, lu, lk) => {
    for (let a = -lu / 2 + 0.25; a < lu / 2; a += 0.5) for (let b = -lk / 2 + 0.25; b < lk / 2; b += 0.5) take(p.x + ux * a + ix * b, p.z + uz * a + iz * b);
  };
  const entries = [];
  for (const c of crossings(world, T, M)) {
    // u across the street (m from its middle), k into the perimeter from the
    // outer row (1 m inside the edge).
    const world2 = (u, k) => ({ x: c.x + c.ux * u + c.ix * (k + 1), z: c.z + c.uz * u + c.iz * (k + 1) });
    const type = (u, k) => { const p = world2(u + 0.5, k); return g.type(p.x, p.z); };
    let lo = -Infinity, hi = Infinity, ok = true;
    for (const k of [0, 2, 5, 6, 7]) {
      if (!free(type(0, k)) && !free(type(-1, k))) { ok = false; break; }
      let a = 0, b = 0, sa = 0, sb = 0;
      while (free(type(a - 1, k)) && sa < 8 && a > -30) { a--; if (type(a, k) !== T.ROAD) sa++; }
      while (free(type(b + 1, k)) && sb < 8 && b < 30) { b++; if (type(b, k) !== T.ROAD) sb++; }
      lo = Math.max(lo, a); hi = Math.min(hi, b + 1);
    }
    if (!ok || hi - lo < 6) continue;
    const out = { x: -c.ix, z: -c.iz };
    const yaw = Math.atan2(out.x, out.z);
    const ux = c.ux, uz = c.uz;
    const putBlock = (a, n, k) => {
      const p = world2(a + n / 2, k);
      blocks[n].push({ x: p.x, z: p.z, yaw, e: entries.length });
      takeBox(p, ux, uz, c.ix, c.iz, n, 0.8);
    };
    // Two staggered rows of blocks: a one-metre gap every four, the second
    // row's gaps halfway between the first's.
    const rows = [new Set(), new Set()];
    const row = (k, first, r) => {
      let a = lo;
      if (first) { putBlock(a, 2, k); for (let i = 0; i < 2; i++) r.add(a + i); a += 2; }
      for (;;) {
        const left = hi - a;
        if (left >= 3) { putBlock(a, 3, k); for (let i = 0; i < 3; i++) r.add(a + i); a += 4; }
        else if (left === 2) { putBlock(a, 2, k); r.add(a); r.add(a + 1); break; }
        else break;
      }
    };
    row(0, false, rows[0]);
    row(2, true, rows[1]);
    // Never a gap straight through both rows.
    for (let iu = lo; iu < hi; iu++) if (!rows[0].has(iu) && !rows[1].has(iu)) putBlock(iu, 1, 2);
    // The barrier line and its openings.
    const span = hi - lo, n = c.walk ? 2 : span < 14 ? 1 : span < 24 ? 2 : 3;
    const openings = [];
    for (let i = 0; i < n; i++) openings.push(Math.min(hi - 3, Math.max(lo + 1, lo + Math.round((span * (i + 0.5)) / n))));
    let s0 = lo;
    const segs = [];
    for (const oc of openings) { if (oc - 1 > s0) segs.push([s0, oc - 1]); s0 = oc + 1; }
    if (hi > s0) segs.push([s0, hi]);
    for (const [a, b] of segs) {
      const len = b - a, m = Math.max(1, Math.round(len / 2));
      for (let j = 0; j < m; j++) {
        const p = world2(a + (len * (j + 0.5)) / m, 5);
        barriers.push({ x: p.x, z: p.z, yaw, sx: len / m / 2, e: entries.length });
        takeBox(p, ux, uz, c.ix, c.iz, len / m, 0.6);
      }
    }
    const posts = [];
    for (const oc of openings) {
      // The notice on the barrier just before the opening (or after it).
      const nu = oc - 1 - 1 >= lo ? oc - 2 : oc + 2;
      const np = world2(nu, 5);
      notices.push({ x: np.x + out.x * 0.04, z: np.z + out.z * 0.04, yaw, e: entries.length });
      const tp = world2(oc + 1.5, 6.5);
      tables.push({ x: tp.x, z: tp.z, yaw, e: entries.length });
      takeBox(tp, ux, uz, c.ix, c.iz, 1, 2);
      const ap = world2(oc + 2.6, 6.5), vp = world2(oc + 0.35, 6.5), qp = world2(oc, 3.2);
      posts.push({
        kind: 'guard', x: ap.x, z: ap.z, h: Math.atan2(-ux, -uz),
        visitor: { x: vp.x, z: vp.z, h: Math.atan2(ux, uz) }, queue: { x: qp.x, z: qp.z },
        gate: world2(oc, 5),
      });
    }
    // The municipal police, in the pen between the blocks and the barriers.
    const mid = (lo + hi) / 2;
    const cops = span > 22 ? [mid - 4, mid + 4] : [mid + 1.5];
    for (const u of cops) { const p = world2(u, 3.5); posts.push({ kind: 'cop', x: p.x, z: p.z, h: yaw }); }
    const cp = world2(mid, 3.5);
    entries.push({ x: cp.x, z: cp.z, posts, inward: { x: c.ix, z: c.iz }, walk: !!c.walk });
  }

  // ---- Meshes ----
  const concrete = concreteMaterial();
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  const tint = new THREE.Color(), rng = makeRng(7171);
  // All the checkpoints' instances are kept; only those of the checkpoints
  // near the camera are drawn (see cull).
  const meshes = [];
  const instanced = (geo, mat, list, colour) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    mesh.count = list.length;
    const items = list.map((o, i) => {
      q.setFromAxisAngle(up, o.yaw + (o.jit || 0));
      const m = new THREE.Matrix4().compose(new THREE.Vector3(o.x, 0, o.z), q, o.sx ? new THREE.Vector3(o.sx, 1, 1) : one);
      mesh.setMatrixAt(i, m);
      const c = colour ? colour(i).clone() : null;
      if (c) mesh.setColorAt(i, c);
      return { e: o.e, m, c };
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // spread along the whole Presqu'île
    group.add(mesh);
    meshes.push({ mesh, items });
    return mesh;
  };
  let nearKey = '';
  const cull = (cx, cz) => {
    const near = entries.map((e) => (e.x - cx) ** 2 + (e.z - cz) ** 2 < DRAW * DRAW);
    const key = near.map((b) => (b ? 1 : 0)).join('');
    if (key === nearKey) return;
    nearKey = key;
    for (const { mesh, items } of meshes) {
      let n = 0;
      for (const it of items) {
        if (!near[it.e]) continue;
        mesh.setMatrixAt(n, it.m);
        if (it.c) mesh.setColorAt(n, it.c);
        n++;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };
  // Blocks from different casts: a little paler, warmer, dirtier.
  const blockTint = () => { const v = 0.86 + rng() * 0.16; return tint.setRGB(v, v * (0.98 + rng() * 0.03), v * (0.95 + rng() * 0.05)); };
  for (const n of [3, 2, 1]) {
    for (const b of blocks[n]) b.jit = (rng() - 0.5) * 0.04;
    instanced(blockGeometry(n * 0.9), concrete, blocks[n], blockTint);
  }
  const steel = new THREE.MeshStandardMaterial({ color: 0xa9aeb0, metalness: 0.75, roughness: 0.42 });
  instanced(barrierGeometry(), steel, barriers);
  const tg = tableGeometry();
  instanced(tg.top, new THREE.MeshStandardMaterial({ color: 0xeeeeea, roughness: 0.55 }), tables);
  instanced(tg.legs, steel, tables);
  // Notices: front printed, back blank (the texture's bottom strip).
  const front = new THREE.PlaneGeometry(1.6, 0.62).translate(0, 0.66, 0.012);
  const fuv = front.attributes.uv;
  for (let i = 0; i < fuv.count; i++) fuv.setY(i, 208 / 256 + fuv.getY(i) * (1 - 208 / 256));
  const back = new THREE.PlaneGeometry(1.6, 0.62).rotateY(Math.PI).translate(0, 0.66, 0.006);
  const buv = back.attributes.uv;
  for (let i = 0; i < buv.count; i++) buv.setXY(i, 0.5, 0.05);
  const sheet = instanced(mergeGeometries([front, back]), new THREE.MeshStandardMaterial({ map: noticeTexture(), roughness: 0.7 }), notices);
  sheet.castShadow = false;

  const block = (on) => { for (const [i, t] of saved) g.cells[i] = on ? T.OBST : t; };
  // The ground under them stays what it was (textures.js, groundCells).
  g.paintAs = (g.paintAs || []).concat(saved);
  // Reserved while the city is laid out (nothing else is put there); the
  // first update frees it when the perimeter is not up.
  block(true);
  world.scene.add(group);

  const state = {
    group, entries, active: true,
    counts: { entries: entries.length, blocks: blocks[3].length + blocks[2].length + blocks[1].length, barriers: barriers.length },
    // Inside the perimeter, with the stubs of street before the outer rows.
    inside(x, z) { return M.inMask(g.ix(x), g.iz(z), 2); },
    // The nearest checkpoint, within r.
    near(x, z, r) {
      let best = null, bd = r * r;
      for (const e of entries) { const d = (e.x - x) ** 2 + (e.z - z) ** 2; if (d < bd) { bd = d; best = e; } }
      return best;
    },
    update(dt, time, night, cam) {
      const sky = world.sky;
      const on = sky ? perimeterActive(sky.date, sky.time) : false;
      if (on && cam) cull(cam.position.x, cam.position.z);
      if (on === state.active) return;
      state.active = on;
      group.visible = on;
      block(on);
    },
  };
  return state;
}
