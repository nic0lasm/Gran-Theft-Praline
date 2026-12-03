// The twin pavilions of place Bellecour (Tony Desjardins, 1852): the
// tourist office's in the east, Le Rectangle in the west. One storey of
// dressed stone under a flat roof, round-arched glazed bays between plain
// piers along the fronts, blank end bays, an entablature with a cornice all
// round, as the Métropole's 2023 photographic mesh shows them (seven arches
// on the long front). Footprints and heights are the Métropole's.
//
// Walls are extruded from their elevation with the arches cut out (the
// reveals have the wall's depth); the stone is the dressed stone of the
// slice's ground floors (plinth.js, shared textures), uv in metres. Glazing
// sits in the arches with a dark frame; a pale hall inside shows through.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PLINTH_W } from './plinth.js';
import { GROUND_H } from './textures.js';

const DEPTH = 0.5, BAND = 0.62, CORNICE = 0.16;

let SHARED = null;
function materials(world) {
  if (SHARED) return SHARED;
  const pm = world.materials && world.materials[6];
  const wall = new THREE.MeshStandardMaterial({ map: pm ? pm.map : null, normalMap: pm ? pm.normalMap : null, color: 0xf4e9e0, roughness: 0.82 });
  if (pm) wall.normalScale.set(0.9, 0.9);
  SHARED = {
    wall,
    band: new THREE.MeshStandardMaterial({ color: 0xddd1c0, roughness: 0.8 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x1d2328, metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.62, depthWrite: false }),
    frame: new THREE.MeshStandardMaterial({ color: 0x2b2e30, metalness: 0.4, roughness: 0.5 }),
    hall: new THREE.MeshStandardMaterial({ color: 0xa8a196, roughness: 0.9, side: THREE.BackSide }),
  };
  return SHARED;
}

// Merge consecutive edges that run the same way (rings carry extra points).
function edgesOf(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; area += a.x * c.z - c.x * a.z; }
  const sgn = area > 0 ? 1 : -1;
  const raw = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], c = pts[(i + 1) % pts.length], L = Math.hypot(c.x - a.x, c.z - a.z);
    if (L > 0.05) raw.push({ a, c, L, tx: (c.x - a.x) / L, tz: (c.z - a.z) / L });
  }
  const out = [];
  for (const e of raw) {
    const p = out[out.length - 1];
    if (p && p.tx * e.tx + p.tz * e.tz > 0.995) { p.c = e.c; p.L = Math.hypot(p.c.x - p.a.x, p.c.z - p.a.z); }
    else out.push({ ...e });
  }
  if (out.length > 2) {
    const f = out[0], l = out[out.length - 1];
    if (f.tx * l.tx + f.tz * l.tz > 0.995) { f.a = l.a; f.L = Math.hypot(f.c.x - f.a.x, f.c.z - f.a.z); out.pop(); }
  }
  for (const e of out) {
    e.tx = (e.c.x - e.a.x) / e.L; e.tz = (e.c.z - e.a.z) / e.L;
    e.nx = sgn * e.tz; e.nz = -sgn * e.tx;
  }
  return out;
}

// Local frame of an edge: x along it from `a`, y up, z out of the building.
function frame(e, inset = 0) {
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(e.tx, 0, e.tz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(e.nx, 0, e.nz));
  m.setPosition(e.a.x + e.tx * inset, 0, e.a.z + e.tz * inset);
  return m;
}

// Arch openings along a face of length L: blank end bays, n arches.
function bays(L, n, h) {
  const end = n >= 5 ? 2.4 : 1.6, pier = n >= 5 ? 0.9 : 1.4;
  const a = (L - 2 * end - (n - 1) * pier) / n;
  const spring = Math.min(3.0, h - BAND - 0.15 - a / 2);
  const out = [];
  for (let k = 0; k < n; k++) out.push({ x0: end + k * (a + pier), x1: end + k * (a + pier) + a, y0: 0.35, spring, r: a / 2 });
  return out;
}

function archPath(path, o) {
  path.moveTo(o.x0, o.y0);
  path.lineTo(o.x1, o.y0);
  path.lineTo(o.x1, o.spring);
  path.absarc((o.x0 + o.x1) / 2, o.spring, o.r, 0, Math.PI, false);
  path.lineTo(o.x0, o.y0);
}

// pts: the footprint [{x, z}…]; h: height to the top of the cornice.
// blank(e): whether a face has no arches (where an annexe stands against
// it). Returns the meshes, for the tourist office's burnt state to dress.
export function buildArcadePavilion(world, pts, h, { blank = () => false, archesLong = 7, archesShort = 3 } = {}) {
  const M = materials(world);
  const edges = edgesOf(pts);
  const longest = Math.max(...edges.map((e) => e.L));
  const wallH = h - BAND;
  const walls = [], bands = [], glass = [], frames = [];
  for (const e of edges) {
    const isLong = e.L > longest * 0.7;
    // Long faces run the full length, the others stop inside them.
    const inset = isLong ? 0 : DEPTH, L = e.L - 2 * inset;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0); shape.lineTo(L, 0); shape.lineTo(L, wallH); shape.lineTo(0, wallH); shape.lineTo(0, 0);
    const openings = blank(e) || L < 6 ? [] : bays(L, isLong ? archesLong : archesShort, h);
    for (const o of openings) { const hole = new THREE.Path(); archPath(hole, o); shape.holes.push(hole); }
    const wg = new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: false, curveSegments: 10 });
    wg.translate(0, 0, -DEPTH);
    // uv in metres on the dressed stone (one repeat = PLINTH_W by GROUND_H).
    const p = wg.attributes.position, n = wg.attributes.normal, uv = wg.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const along = Math.abs(n.getX(i)) > 0.5 ? p.getZ(i) : p.getX(i);
      uv.setXY(i, (along + inset + e.a.x * 0.37 + e.a.z * 0.61) / PLINTH_W, Math.min(p.getY(i), GROUND_H - 0.02) / GROUND_H);
    }
    wg.applyMatrix4(frame(e, inset));
    walls.push(wg);
    // The entablature: a frieze flush with the wall, the cornice out.
    const fr = new THREE.BoxGeometry(L, BAND - CORNICE, DEPTH + 0.04);
    fr.translate(L / 2, wallH + (BAND - CORNICE) / 2, -DEPTH / 2 + 0.02);
    fr.applyMatrix4(frame(e, inset));
    bands.push(fr);
    const co = new THREE.BoxGeometry(L + (isLong ? 0.5 : -0.5), CORNICE, DEPTH + 0.25);
    co.translate(L / 2, h - CORNICE / 2, -DEPTH / 2 + 0.125);
    co.applyMatrix4(frame(e, inset));
    bands.push(co);
    // Glazing set back in each arch, its frame: a mullion and a transom at
    // the springing.
    for (const o of openings) {
      const gs = new THREE.Shape();
      archPath(gs, o);
      const gg = new THREE.ShapeGeometry(gs, 10);
      gg.translate(0, 0, -0.3);
      gg.applyMatrix4(frame(e, inset));
      glass.push(gg);
      const cx = (o.x0 + o.x1) / 2;
      const bars = [
        [cx, (o.y0 + o.spring + o.r) / 2, 0.07, o.spring + o.r - o.y0],
        [cx, o.spring, o.x1 - o.x0, 0.08],
        [cx, o.y0 + 0.05, o.x1 - o.x0, 0.1],
      ];
      for (const [bx, by, bw, bh] of bars) {
        const b = new THREE.BoxGeometry(bw, bh, 0.06);
        b.translate(bx, by, -0.28);
        b.applyMatrix4(frame(e, inset));
        frames.push(b);
      }
    }
  }
  const grp = new THREE.Group();
  const mesh = (list, mat, shadow = true) => {
    const m = new THREE.Mesh(mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g))), mat);
    m.castShadow = shadow;
    m.receiveShadow = true;
    grp.add(m);
    return m;
  };
  // The roof, a flat slab inside the cornice; the hall inside.
  const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.z)));
  const roof = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: false });
  roof.rotateX(-Math.PI / 2);
  roof.translate(0, h - 0.25, 0);
  bands.push(roof);
  const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length, cz = pts.reduce((s, q) => s + q.z, 0) / pts.length;
  const inner = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map((q) => {
    const dx = q.x - cx, dz = q.z - cz, l = Math.hypot(dx, dz) || 1, k = (l - DEPTH - 0.1) / l;
    return new THREE.Vector2(cx + dx * k, -(cz + dz * k));
  })), { depth: wallH - 0.1, bevelEnabled: false });
  inner.rotateX(-Math.PI / 2);
  inner.translate(0, 0.05, 0);
  const out = {
    group: grp,
    walls: mesh(walls, M.wall),
    bands: mesh(bands, M.band),
    frames: mesh(frames, M.frame),
    hall: mesh([inner], M.hall, false),
    glass: glass.length ? mesh(glass, M.glass, false) : null,
    mats: M,
  };
  if (out.glass) out.glass.renderOrder = 2;
  world.scene.add(grp);
  return out;
}
