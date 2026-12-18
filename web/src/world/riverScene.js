// The Rhône and the Saône as they run (farCity.json, the Métropole's
// survey): the water level, the stone quai walls along their real banks,
// the real bridges (deck, piers, balustrades, lamps), moored péniches,
// pontoons with their boats, ladders and lifebuoys. Everything static is
// merged by material; the layout (piers, hulls, ladders, docks) is
// returned for the boats and the swimmer.
//
// Each river has its frame: its centre line resampled every 4 m, oriented
// downstream, with the water's half widths on each side. A point's (u, d):
// u metres down the line, d metres across it, positive on the right bank
// going downstream (the Presqu'île's for the Rhône, Vieux Lyon's for the
// Saône). `inner` is the sign of d on the Presqu'île's side.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { deriveNormalMap } from './textures.js';
import { makeRng } from '../util.js';
import far from './farCity.json';
import { ZONE, terrainAt } from './zone.js';
import { FACED, buildBridgeFaces } from './bridgeFaces.js';
import { BEAMS, buildBeamBridges, beamPierRings, beamSoffit } from './bridgeBeams.js';
import osmStreet from './osmSliceStreet.json';

// The water: 6.6 m under the quais, its real level (the Métropole's 2023
// photomesh: the Rhône and the Saône some 6.4 to 7.3 m under the streets
// at the ends of the bridges, NGF 162.5 to 163).
export const WATER_Y = -6.6;
// The quai's top on the Presqu'île (the street) and its parapet's.
export const QUAI_TOP = 0;
export const PARAPET_TOP = 0.9;

// ---- The rivers' frames ---------------------------------------------------
export function inRing(x, z, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i], [xj, zj] = ring[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
export const WATER_RINGS = far.rivers.water;
const BOXES = far.rivers.water.map((r) => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, x1, z0, z1 };
});
export function isWater(x, z) {
  for (let k = 0; k < far.rivers.water.length; k++) {
    const b = BOXES[k];
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) continue;
    if (inRing(x, z, far.rivers.water[k]) && !far.rivers.holes[k].some((h) => inRing(x, z, h))) return true;
  }
  return false;
}

// Distance from (x, z) along (dx, dz) to the first edge of the water (0 if
// none within 600 m).
const EDGES = [];
for (const ring of [...far.rivers.water, ...far.rivers.holes.flat()]) {
  for (let i = 0; i < ring.length; i++) EDGES.push([...ring[i], ...ring[(i + 1) % ring.length]]);
}
export function rayHit(x, z, dx, dz, max = 600) {
  let best = max;
  for (const [ax, az, bx, bz] of EDGES) {
    const ex = bx - ax, ez = bz - az, den = dx * ez - dz * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - x) * ez - (az - z) * ex) / den, s = ((ax - x) * dz - (az - z) * dx) / den;
    if (t > 1e-4 && t < best && s >= 0 && s <= 1) best = t;
  }
  return best >= max ? 0 : best;
}

function makeFrame(pts) {
  // Resampled every 4 m, smoothed a little.
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], l = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(l / 4));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  out.push(pts[pts.length - 1]);
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 1; i + 1 < out.length; i++) out[i] = [(out[i - 1][0] + out[i][0] * 2 + out[i + 1][0]) / 4, (out[i - 1][1] + out[i][1] * 2 + out[i + 1][1]) / 4];
  }
  const S = [];
  let u = 0;
  for (let i = 0; i < out.length; i++) {
    if (i) u += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
    const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l;
    // (right of the way downstream: d > 0)
    S.push({ x: out[i][0], z: out[i][1], u, tx, tz, nx: -tz, nz: tx });
  }
  // Half widths: out along the normal to the water's edge.
  for (const s of S) {
    s.wr = rayHit(s.x, s.z, s.nx, s.nz);
    s.wl = rayHit(s.x, s.z, -s.nx, -s.nz);
  }
  return S;
}

function frameApi(S) {
  const cache = new Map();
  return {
    S, length: S[S.length - 1].u,
    // The line's point u metres down, with its tangent and normal, and the
    // water's half widths there.
    at(u) {
      let lo = 0, hi = S.length - 2;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S[m].u <= u) lo = m; else hi = m - 1; }
      const k = lo;
      const a = S[k], b = S[k + 1], t = Math.max(0, Math.min(1, (u - a.u) / (b.u - a.u || 1)));
      const mix = (p, q) => p + (q - p) * t;
      return { x: mix(a.x, b.x), z: mix(a.z, b.z), tx: mix(a.tx, b.tx), tz: mix(a.tz, b.tz), nx: mix(a.nx, b.nx), nz: mix(a.nz, b.nz), wl: mix(a.wl, b.wl), wr: mix(a.wr, b.wr), u };
    },
    point(u, d) { const f = this.at(u); return { x: f.x + f.nx * d, z: f.z + f.nz * d, heading: Math.atan2(f.tx, f.tz) }; },
    // A point's (u, d), from the nearest stretch of the line.
    project(x, z) {
      let best = null, bd = Infinity;
      // (near the stretch found last for this 20 m cell)
      const key = Math.floor(x / 20) * 100003 + Math.floor(z / 20);
      let i0 = 0, i1 = S.length - 1;
      const hint = cache.get(key);
      if (hint !== undefined) { i0 = Math.max(0, hint - 20); i1 = Math.min(S.length - 1, hint + 21); }
      for (let i = i0; i + 1 <= i1; i++) {
        const a = S[i], b = S[i + 1], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez || 1;
        const t = Math.max(0, Math.min(1, ((x - a.x) * ex + (z - a.z) * ez) / l2));
        const px = a.x + ex * t, pz = a.z + ez * t, dd = (x - px) ** 2 + (z - pz) ** 2;
        if (dd < bd) { bd = dd; best = { i, t, px, pz }; }
      }
      if (hint === undefined) cache.set(key, best.i);
      const a = S[best.i], b = S[best.i + 1];
      const nx = a.nx + (b.nx - a.nx) * best.t, nz = a.nz + (b.nz - a.nz) * best.t;
      return { u: a.u + (b.u - a.u) * best.t, d: (x - best.px) * nx + (z - best.pz) * nz, wl: a.wl + (b.wl - a.wl) * best.t, wr: a.wr + (b.wr - a.wr) * best.t };
    },
  };
}

const AX = Object.fromEntries(far.rivers.axes.map((a) => [a.name, a.pts]));
export const RIVERS = [
  { id: 'rhone', name: 'le Rhône', flow: 0.8, tint: 0x1d3f40, frame: frameApi(makeFrame(AX['le Rhône'])) },
  { id: 'saone', name: 'la Saône', flow: 0.35, tint: 0x2a3d2e, frame: frameApi(makeFrame(AX['la Saône'])) },
];
// The Presqu'île's side (inner) and the stretch of each river boats keep
// to: along the game's zone, a little past it.
for (const r of RIVERS) {
  const F = r.frame, cx = (ZONE.minX + ZONE.maxX) / 2, cz = (ZONE.minZ + ZONE.maxZ) / 2;
  const mid = F.S.reduce((a, q) => ((q.x - cx) ** 2 + (q.z - cz) ** 2 < (a.x - cx) ** 2 + (a.z - cz) ** 2 ? q : a));
  r.inner = Math.sign((cx - mid.x) * mid.nx + (cz - mid.z) * mid.nz) || 1;
  const inZone = F.S.filter((s) => s.x > ZONE.minX - 150 && s.x < ZONE.maxX + 150 && s.z > ZONE.minZ - 150 && s.z < ZONE.maxZ + 150);
  r.u0 = inZone.length ? inZone[0].u : 0;
  r.u1 = inZone.length ? inZone[inZone.length - 1].u : F.length;
  r.side = r.id === 'rhone' ? 1 : -1; // (east, west: for the map and the colours)
}

// The river at a point (its water, margin metres in from the banks), with
// the point's (u, d) in its frame.
export function riverAt(x, z, margin = 0) {
  if (!isWater(x, z)) return null;
  for (const r of RIVERS) {
    const p = r.frame.project(x, z);
    if (p.u < 1 || p.u > r.frame.length - 1) continue;
    if (p.d < p.wr - margin && p.d > -p.wl + margin) return r;
  }
  return null;
}


// Ashlar quai wall: courses of pale limestone, a dark wet band with algae
// at the waterline, rust and rain streaks under the parapet. The canvas
// covers 4.8 m of wall over its whole height (bottom → top).
export function quaiWallTextures(height) {
  const W = 512, H = 640;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  const rng = makeRng(77);
  const ppm = W / 4.8, ppy = H / height;
  x.fillStyle = '#8f877a';
  x.fillRect(0, 0, W, H);
  // Courses from the top (coping) down.
  let y = 0;
  let row = 0;
  while (y < H) {
    const ch = (row === 0 ? 0.32 : rng.range(0.42, 0.52)) * ppy;
    let bx = -rng.range(0, 1.2) * ppm;
    while (bx < W) {
      const bw = (row === 0 ? 1.6 : rng.range(0.8, 1.5)) * ppm;
      const l = rng.range(0.74, 0.9);
      const r = 205 * l, gg = 196 * l, b = 178 * l;
      x.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
      x.fillRect(bx + 2, y + 2, bw - 3, ch - 3);
      // Tooling marks and pits.
      for (let k = 0; k < 6; k++) {
        x.fillStyle = `rgba(60,55,48,${rng.range(0.04, 0.12)})`;
        x.fillRect(bx + rng() * bw, y + rng() * ch, rng.range(2, 9), rng.range(1, 3));
      }
      // Wrap around for a seamless tile.
      if (bx + bw > W) { x.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`; x.fillRect(bx + 2 - W, y + 2, bw - 3, ch - 3); }
      bx += bw;
    }
    y += ch;
    row++;
  }
  // Rain streaks from the top, rust under the rings.
  for (let i = 0; i < 26; i++) {
    const sx = rng() * W, len = rng.range(0.2, 0.75) * H, wd = rng.range(3, 14);
    const gr = x.createLinearGradient(0, 0, 0, len);
    const rust = rng() < 0.2;
    gr.addColorStop(0, rust ? 'rgba(110,60,30,0.35)' : 'rgba(40,38,34,0.28)');
    gr.addColorStop(1, 'rgba(40,38,34,0)');
    x.fillStyle = gr;
    x.fillRect(sx, 0, wd, len);
  }
  // Waterline: wet stone, green algae, then the dark submerged part.
  const wl = H - 1.5 * ppy; // water level sits 1.5 m above the bottom
  const band = x.createLinearGradient(0, wl - 1.3 * ppy, 0, H);
  band.addColorStop(0, 'rgba(30,36,28,0)');
  band.addColorStop(0.35, 'rgba(34,44,30,0.55)');
  band.addColorStop(0.62, 'rgba(48,70,38,0.85)');
  band.addColorStop(1, 'rgba(18,24,18,0.95)');
  x.fillStyle = band;
  x.fillRect(0, wl - 1.3 * ppy, W, H);
  for (let i = 0; i < 90; i++) {
    x.fillStyle = `rgba(${rng.range(40, 70) | 0},${rng.range(70, 100) | 0},${rng.range(30, 50) | 0},${rng.range(0.2, 0.5)})`;
    const px = rng() * W, py = wl - rng.range(-0.2, 0.9) * ppy;
    x.fillRect(px, py, rng.range(4, 20), rng.range(2, 18));
  }
  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping; map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const normal = deriveNormalMap(c, 3);
  normal.wrapT = THREE.ClampToEdgeWrapping;
  return { map, normal };
}

// ---- Geometry helpers -------------------------------------------------
class Bag {
  constructor() { this.m = new Map(); }
  add(mat, geo) { if (!this.m.has(mat)) this.m.set(mat, []); this.m.get(mat).push(geo.index ? geo.toNonIndexed() : geo); }
  box(mat, x, y, z, w, h, d, ry = 0, rx = 0, rz = 0) { this.add(mat, place(new THREE.BoxGeometry(w, h, d), x, y, z, ry, rx, rz)); }
  cyl(mat, x, y, z, r0, r1, h, seg = 8, ry = 0, rx = 0, rz = 0) { this.add(mat, place(new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, ry, rx, rz)); }
  build(scene, opts = {}) {
    const out = [];
    for (const [mat, geos] of this.m) {
      const g = mergeGeometries(geos.map(stripAttrs), false);
      for (const q of geos) q.dispose();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = !!opts.cast && !mat.transparent;
      mesh.receiveShadow = true;
      scene.add(mesh);
      out.push(mesh);
    }
    return out;
  }
}

function stripAttrs(g) {
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') g.deleteAttribute(k);
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
  return g;
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _v = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1);
function place(geo, x, y, z, ry = 0, rx = 0, rz = 0) {
  _e.set(rx, ry, rz);
  geo.applyMatrix4(_m.compose(_v.set(x, y, z), _q.setFromEuler(_e), _one));
  return geo;
}

// A tube along points (cables, arch ribs, rails).
function tube(points, r, seg = 24, radial = 6) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, radial, false);
}


// ---- Péniches ----------------------------------------------------------
// A converted barge: black hull with a coloured sheer strake, a long deck
// house with lit windows, a wheelhouse aft, plants, deckchairs, a parasol,
// bicycles and lifebuoys. Returns its footprint (oriented box).
function peniche(bag, M, cx, cz, len, wid, heading, rng, bar) {
  const parts = [];
  const add = (mat, geo) => parts.push([mat, geo]);
  const top = WATER_Y + 1.05;
  // Hull: plan outline with a raked, rounded bow, extruded down.
  // Plan in the shape's (x, y) with y = −z, so that rotating by −90° about
  // x stands it up with the bow towards +z and the caps facing up/down.
  const s = new THREE.Shape();
  const hl = len / 2, hw = wid / 2;
  s.moveTo(-hw, hl - 0.6);
  s.quadraticCurveTo(-hw, hl, -hw + 0.6, hl);
  s.lineTo(hw - 0.6, hl);
  s.quadraticCurveTo(hw, hl, hw, hl - 0.6);
  s.lineTo(hw, -hl + 3);
  s.quadraticCurveTo(hw, -hl, 0, -hl - 0.2);
  s.quadraticCurveTo(-hw, -hl, -hw, -hl + 3);
  s.closePath();
  const hull = new THREE.ExtrudeGeometry(s, { depth: 2.4, bevelEnabled: false, curveSegments: 6 });
  hull.rotateX(-Math.PI / 2);
  hull.translate(0, top - 2.4, 0);
  add(M.hull, hull);
  const strake = new THREE.ExtrudeGeometry(s, { depth: 0.28, bevelEnabled: false, curveSegments: 6 });
  strake.rotateX(-Math.PI / 2);
  strake.scale(1.015, 1, 1.01);
  strake.translate(0, top - 0.34, 0);
  add(rng.pick(M.strakes), strake);
  const deck = new THREE.ShapeGeometry(s, 6);
  deck.rotateX(-Math.PI / 2);
  deck.translate(0, top + 0.01, 0);
  add(M.deckWood, deck);
  // Deck house.
  const dhL = len * 0.56, dhZ = -len * 0.06, dhH = 2.1;
  const houseMat = rng.pick(M.houses);
  add(houseMat, place(new THREE.BoxGeometry(wid - 1.1, dhH, dhL), 0, top + dhH / 2, dhZ));
  add(M.roofTop, place(new THREE.BoxGeometry(wid - 0.9, 0.12, dhL + 0.2), 0, top + dhH + 0.06, dhZ));
  for (let k = 0; k < Math.floor(dhL / 1.9); k++) {
    const wz = dhZ - dhL / 2 + 1.1 + k * 1.9;
    for (const sd of [-1, 1]) add(M.pWindow, place(new THREE.BoxGeometry(0.05, 0.85, 1.2), sd * (wid / 2 - 0.53), top + 1.25, wz));
  }
  add(M.pWindow, place(new THREE.BoxGeometry(wid - 2, 0.85, 0.05), 0, top + 1.25, dhZ + dhL / 2 + 0.01));
  // Wheelhouse aft.
  const whZ = -hl + 2.2;
  add(houseMat, place(new THREE.BoxGeometry(2.6, 2.2, 2.4), 0, top + 1.1 + 0.5, whZ));
  add(M.roofTop, place(new THREE.BoxGeometry(2.9, 0.12, 2.7), 0, top + 2.86, whZ));
  for (const sd of [-1, 1]) add(M.pWindow, place(new THREE.BoxGeometry(0.05, 0.7, 1.8), sd * 1.31, top + 2.2, whZ));
  add(M.pWindow, place(new THREE.BoxGeometry(2.2, 0.7, 0.05), 0, top + 2.2, whZ + 1.21));
  // Mast and flag.
  add(M.white, place(new THREE.CylinderGeometry(0.04, 0.05, 2.4, 5), 0, top + 4.1, whZ - 0.6));
  add(rng.pick(M.strakes), place(new THREE.BoxGeometry(0.02, 0.45, 0.7), 0, top + 5.0, whZ - 0.95));
  // Roof garden: planters with shrubs, deckchairs, a parasol.
  for (let k = 0; k < 4; k++) {
    const pz = dhZ - dhL / 2 + 1 + rng() * (dhL - 2), px = rng.range(-hw + 1, hw - 1);
    add(M.planter, place(new THREE.BoxGeometry(0.6, 0.45, 0.6), px, top + dhH + 0.35, pz));
    add(M.leaves, place(new THREE.IcosahedronGeometry(rng.range(0.35, 0.6), 0), px, top + dhH + 0.85, pz));
  }
  for (let k = 0; k < 3; k++) {
    const pz = dhZ + rng.range(-dhL / 3, dhL / 3), px = rng.range(-hw + 1.2, hw - 1.2);
    add(rng.pick(M.fabrics), place(new THREE.BoxGeometry(0.55, 0.06, 1.5), px, top + dhH + 0.5, pz, 0, 0.35, 0));
  }
  const parX = rng.range(-0.6, 0.6), parZ = dhZ + rng.range(-1, 1);
  add(M.white, place(new THREE.CylinderGeometry(0.03, 0.03, 2.2, 5), parX, top + dhH + 1.2, parZ));
  add(rng.pick(M.fabrics), place(new THREE.ConeGeometry(1.4, 0.45, 8), parX, top + dhH + 2.3, parZ));
  // Bow deck: bench, bikes leaning on the house, lifebuoys.
  const bowZ = dhZ + dhL / 2 + 1.6;
  if (bar) {
    // Bar barge: tables and stools on the bow, a string of bulbs.
    for (let k = 0; k < 4; k++) {
      const tz = bowZ + 0.4 + (k >> 1) * 1.5, tx = (k & 1 ? 1 : -1) * (hw - 1.3);
      add(M.iron, place(new THREE.CylinderGeometry(0.35, 0.35, 0.04, 10), tx, top + 1.0, tz));
      add(M.iron, place(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 5), tx, top + 0.5, tz));
    }
    const bulbs = [];
    for (let k = 0; k <= 12; k++) { const t = k / 12; bulbs.push(new THREE.Vector3(0, top + dhH + 1.4 - 0.5 * Math.sin(Math.PI * t), dhZ + dhL / 2 + t * (hl - 1.2 - dhL / 2 - dhZ))); }
    add(M.cable, tube(bulbs, 0.015, 24, 3));
    for (const b of bulbs) add(M.bulb, place(new THREE.SphereGeometry(0.07, 6, 4), b.x, b.y - 0.1, b.z));
  } else {
    add(M.deckWood, place(new THREE.BoxGeometry(1.8, 0.45, 0.5), 0, top + 0.25, bowZ + 1));
  }
  for (const sd of [-1, 1]) {
    add(M.buoyRed, place(new THREE.TorusGeometry(0.32, 0.08, 6, 12), sd * (wid / 2 - 0.56), top + 1.3, dhZ - dhL / 2 + 0.6, Math.PI / 2));
    add(M.white, place(new THREE.TorusGeometry(0.32, 0.081, 6, 12, Math.PI / 2), sd * (wid / 2 - 0.56), top + 1.3, dhZ - dhL / 2 + 0.6, Math.PI / 2));
  }
  if (rng() < 0.6) {
    const bz = dhZ - dhL / 4;
    const bike = [];
    for (const o of [-0.5, 0.5]) bike.push(place(new THREE.TorusGeometry(0.32, 0.025, 4, 14), 0, top + 0.34, bz + o, Math.PI / 2));
    bike.push(place(new THREE.BoxGeometry(0.03, 0.03, 1.0), 0, top + 0.6, bz, 0, 0.2, 0));
    for (const g of bike) add(M.iron, place(g, wid / 2 - 0.65, 0, 0));
  }
  // Tyres as fenders on the wall side.
  for (let k = 0; k < 4; k++) add(M.tyre, place(new THREE.TorusGeometry(0.32, 0.12, 6, 10), -hw - 0.05, top - 0.5, -hl + 3 + k * (len - 6) / 3, Math.PI / 2, 0, Math.PI / 2));
  // Into the bag, posed.
  const mtx = new THREE.Matrix4().compose(_v.set(cx, 0, cz), _q.setFromEuler(_e.set(0, heading, 0)), _one);
  for (const [mat, g] of parts) bag.add(mat, g.applyMatrix4(mtx));
  return { x: cx, z: cz, heading, halfL: hl + 0.3, halfW: hw + 0.2, kind: 'peniche' };
}


// ---- Pontoons, ladders, lifebuoys ---------------------------------------
// Built in a local frame: x across the river (0 at the wall, + into the
// water), z along the bank; posed at the wall's point with its heading.
function posed(bag, local, x, z, ry) {
  const mtx = new THREE.Matrix4().compose(_v.set(x, 0, z), _q.setFromEuler(_e.set(0, ry, 0)), _one);
  for (const [mat, g] of local.m) for (const q of g) bag.add(mat, q.clone().applyMatrix4(mtx));
}
const local = (lx, lz, x, z, ry) => ({ x: x + Math.cos(ry) * lx + Math.sin(ry) * lz, z: z - Math.sin(ry) * lx + Math.cos(ry) * lz });

function pontoon(bag, M, wall, len) {
  const L = new Bag(), w = 3.2, cx = w / 2 + 0.25, y = WATER_Y + 0.5, z0 = -len / 2, z1 = len / 2;
  L.box(M.deckWood, cx, y, 0, w, 0.14, len);
  for (let z = z0 + 1; z < z1; z += 2.2) L.box(M.float, cx, y - 0.3, z, w - 0.3, 0.45, 1.8);
  for (let z = z0 + 0.6; z < z1; z += 4) {
    L.cyl(M.iron, cx + w / 2 - 0.2, y + 0.15, z, 0.07, 0.09, 0.22, 6);
    L.box(M.white, cx + w / 2 - 0.05, y + 0.05, z, 0.08, 0.15, 3.6);
  }
  for (const z of [z0 + 2, z1 - 2]) L.cyl(M.steel, cx + w / 2 + 0.35, WATER_Y + 1.3, z, 0.22, 0.22, 6.5, 10);
  // A stair down from the quai, along the wall.
  const sz0 = z0 + 1, sz1 = z0 + 10, sy0 = PARAPET_TOP, sy1 = y + 0.1, sx = 0.75;
  const slen = Math.hypot(sz1 - sz0, sy0 - sy1), ang = Math.atan2(sy0 - sy1, sz1 - sz0);
  L.add(M.steel, place(new THREE.BoxGeometry(1.2, 0.12, slen), sx, (sy0 + sy1) / 2, (sz0 + sz1) / 2, 0, ang, 0));
  for (let k = 0; k < 14; k++) {
    const t = (k + 0.5) / 14;
    L.box(M.deckWood, sx, sy0 + (sy1 - sy0) * t + 0.08, sz0 + (sz1 - sz0) * t, 1.1, 0.05, 0.28);
  }
  for (const o of [-0.58, 0.58]) {
    L.add(M.steel, place(new THREE.BoxGeometry(0.05, 0.05, slen), sx + o, (sy0 + sy1) / 2 + 1.0, (sz0 + sz1) / 2, 0, ang, 0));
    for (let k = 0; k <= 4; k++) { const t = k / 4; L.box(M.steel, sx + o, sy0 + (sy1 - sy0) * t + 0.5, sz0 + (sz1 - sz0) * t, 0.05, 1.0, 0.05); }
  }
  posed(bag, L, wall.x, wall.z, wall.ry);
  const at = (lx, lz) => local(lx, lz, wall.x, wall.z, wall.ry);
  return { ...at(cx, 0), ry: wall.ry, len, w, y, wall, top: at(-2.2, z0 + 1), stair: at(sx, sz1 + 0.5), u: wall.u, river: wall.river };
}

function ladder(bag, M, wall) {
  const L = new Bag(), x = 0.18;
  for (const o of [-0.22, 0.22]) {
    L.box(M.steel, x, (WATER_Y - 0.8 + 1.0) / 2, o, 0.05, 1.8 - WATER_Y, 0.05);
    L.add(M.steel, tube([new THREE.Vector3(x, PARAPET_TOP, o), new THREE.Vector3(x - 0.2, 1.55, o), new THREE.Vector3(x - 0.7, 1.35, o), new THREE.Vector3(x - 0.8, 0.95, o)], 0.025, 8, 4));
  }
  for (let y = WATER_Y - 0.6; y < 0.85; y += 0.3) L.box(M.steel, x, y, 0, 0.04, 0.04, 0.44);
  L.cyl(M.iron, -1.6, 0.6, 1.2, 0.05, 0.05, 1.2, 6);
  L.add(M.buoyRed, place(new THREE.TorusGeometry(0.3, 0.075, 6, 12), -1.6, 1.05, 1.28, 0));
  posed(bag, L, wall.x, wall.z, wall.ry);
  const at = (lx, lz) => local(lx, lz, wall.x, wall.z, wall.ry);
  return { ...at(0.6, 0), ry: wall.ry, top: at(-1.6, 0), u: wall.u, river: wall.river };
}


// ---- Materials -----------------------------------------------------------
function materials(world) {
  const tex = quaiWallTextures(6.6);
  const stoneTex = tex.map.clone(); stoneTex.wrapT = THREE.RepeatWrapping; stoneTex.needsUpdate = true;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...o });
  const lampGlass = std(0xfff1c8, { emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.3 });
  lampGlass.userData.nightK = 3.2;
  const pWindow = std(0x2c3238, { emissive: 0xffc27a, emissiveIntensity: 0, roughness: 0.15, metalness: 0.4 });
  pWindow.userData.nightK = 1.4;
  const bulb = std(0xfff4d8, { emissive: 0xffd28a, emissiveIntensity: 0 });
  bulb.userData.nightK = 3.5;
  world.nightMaterials.push(lampGlass, pWindow, bulb);
  return {
    wallTex: tex,
    bridgeStone: std(0xd8cdb6, { map: stoneTex, normalMap: tex.normal, roughness: 0.92 }),
    bridgeTrim: std(0xcfc3aa, { roughness: 0.85 }),
    asphalt: std(0x3a3c40, { roughness: 0.9 }),
    pavement: std(0x9c968a, { roughness: 0.9 }),
    iron: std(0x1d2124, { roughness: 0.5, metalness: 0.6 }),
    steel: std(0x3b5a4c, { roughness: 0.55, metalness: 0.5 }),
    cable: std(0x2a2d30, { roughness: 0.4, metalness: 0.7 }),
    lampGlass, pWindow, bulb,
    deckWood: std(0x7a5a3e, { roughness: 0.85 }),
    hull: std(0x16191c, { roughness: 0.6, metalness: 0.2 }),
    strakes: [0x9b1b1b, 0x1d4d7a, 0x2f6b3a, 0xd8a21c, 0xe8e2d4].map((c) => std(c, { roughness: 0.5 })),
    houses: [0xe9e2d0, 0x5a7d8c, 0x7a4e3a, 0xcfd8d2, 0x2f4f45, 0xb85c38].map((c) => std(c, { roughness: 0.7 })),
    roofTop: std(0x55514a, { roughness: 0.9 }),
    white: std(0xf2f2ee, { roughness: 0.5 }),
    planter: std(0x6b4a30, { roughness: 0.9 }),
    leaves: std(0x3f6b2e, { roughness: 0.95, flatShading: true }),
    fabrics: [0xd84a3a, 0xf0c63c, 0x2f7fb8, 0xf2efe6, 0x3a9a6a].map((c) => std(c, { roughness: 0.9 })),
    buoyRed: std(0xd8341f, { roughness: 0.6 }),
    tyre: std(0x141414, { roughness: 0.95 }),
    float: std(0xe8e8e2, { roughness: 0.7 }),
  };
}

// ---- Scene -----------------------------------------------------------------
// Ground at a bank: the street on the playable land, the survey's elsewhere
// (never under the water's edge).
function bankTop(world, x, z) {
  if (world.isPlayLand(x, z)) return QUAI_TOP;
  const h = terrainAt(x, z);
  return Math.max(WATER_Y + 0.8, h ?? QUAI_TOP);
}

// The water's edge from a point of the river, out along (nx, nz): the last
// point in the water, to 5 cm.
function edgeFrom(x, z, nx, nz) {
  const d = Math.max(0, rayHit(x, z, nx, nz) - 0.05);
  return { x: x + nx * d, z: z + nz * d, d };
}

// A point on a bank: the river r's wall at u, on the side `side` (+1 right
// going downstream), with the way into the water and the heading of a
// local frame posed there (local +x into the water).
export function wallPoint(r, u, side) {
  const f = r.frame.at(u);
  const e = edgeFrom(f.x, f.z, f.nx * side, f.nz * side);
  const wx = -f.nx * side, wz = -f.nz * side;
  return { x: e.x, z: e.z, wx, wz, ry: Math.atan2(-wz, wx), u, side, river: r.id };
}

// u of the river r's centre line nearest the point.
function uNear(r, x, z) { return r.frame.project(x, z).u; }

// The main axis of a ring (principal component) and its extents along it.
function ringAxes(ring) {
  let cx = 0, cz = 0;
  for (const [x, z] of ring) { cx += x; cz += z; }
  cx /= ring.length; cz /= ring.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const [x, z] of ring) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(a), az = Math.sin(a);
  let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (const [x, z] of ring) {
    const l = (x - cx) * ax + (z - cz) * az, w = -(x - cx) * az + (z - cz) * ax;
    l0 = Math.min(l0, l); l1 = Math.max(l1, l); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
  }
  return { cx, cz, ax, az, l0, l1, w0, w1 };
}

// A slab over a ring: top at each vertex's top(x, z), `thick` deep.
// (topOut: the top goes there, alone, for the ground's own shading: world.js)
function slab(bag, mat, sideMat, ring, top, thick, topOut = null) {
  const pts = ring.map(([x, z]) => new THREE.Vector2(x, z));
  if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
  const ys = pts.map((p) => top(p.x, p.y));
  const pos = [], up = topOut ? [] : pos;
  for (const [a, b, c] of tris) {
    // (counter-clockwise in x, z is clockwise seen from above: y up faces need a, c, b)
    up.push(pts[a].x, ys[a], pts[a].y, pts[c].x, ys[c], pts[c].y, pts[b].x, ys[b], pts[b].y);
    pos.push(pts[a].x, ys[a] - thick, pts[a].y, pts[b].x, ys[b] - thick, pts[b].y, pts[c].x, ys[c] - thick, pts[c].y);
  }
  if (topOut) {
    const t = new THREE.BufferGeometry();
    t.setAttribute('position', new THREE.Float32BufferAttribute(up, 3));
    t.setAttribute('normal', new THREE.Float32BufferAttribute(up.map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));
    topOut.push(t);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < pos.length / 3; i++) { uv[i * 2] = pos[i * 3] / 4; uv[i * 2 + 1] = pos[i * 3 + 2] / 4; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  bag.add(mat, g);
  const side = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], ya = ys[i], yb = ys[(i + 1) % pts.length];
    const l = a.distanceTo(b);
    side.push(quad([a.x, ya, a.y], [b.x, yb, b.y], [b.x, yb - thick, b.y], [a.x, ya - thick, a.y], l));
  }
  // (none for a bridge whose photographed faces stand there: bridgeFaces.js)
  if (sideMat) bag.add(sideMat, mergeGeometries(side, false));
}

// A vertical quad a (top start), b (top end), c (bottom end), d (bottom
// start), facing to the left of a→b seen from above... the side that makes
// a, b, c counter-clockwise; u along in metres / 4.8, v by height / 6.6.
function quad(a, b, c, d, len, v0 = WATER_Y - 1.5, vh = 6.6) {
  const g = new THREE.BufferGeometry();
  const P = [a, d, c, a, c, b];
  const pos = [], uv = [];
  for (const p of P) {
    pos.push(p[0], p[1], p[2]);
    const along = p === a || p === d ? 0 : len;
    uv.push(along / 4.8, (p[1] - v0) / vh);
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

// The parapet of a rebuilt bridge (bridgeBeams.json): a steel railing on a
// kerb (garde-corps), a solid concrete parapet (beton), or nothing more than
// its truss (treillis). One piece l long at x, y, z turned ry, (dx, dz) its
// run.
const railMats = new Map();
function railing(bag, small, beam, x, y, z, l, ry, dx, dz) {
  if (beam.parapet === 'treillis') return;
  if (!railMats.has(beam.id)) {
    const c = (v) => new THREE.Color().setRGB(...v.map((k) => k / 255), THREE.SRGBColorSpace);
    railMats.set(beam.id, {
      kerb: new THREE.MeshStandardMaterial({ color: c(beam.edgeColour), roughness: 0.9 }),
      rail: new THREE.MeshStandardMaterial({ color: c(beam.rail), roughness: 0.5, metalness: 0.4 }),
    });
  }
  const m = railMats.get(beam.id);
  if (beam.parapet === 'beton') {
    bag.box(m.kerb, x, y + 0.5, z, 0.4, 1.0, l + 0.02, ry);
    bag.box(m.kerb, x, y + 1.03, z, 0.5, 0.08, l + 0.02, ry);
    return;
  }
  bag.box(m.kerb, x, y + 0.12, z, 0.35, 0.24, l + 0.02, ry);
  small.box(m.rail, x, y + 1.05, z, 0.1, 0.06, l, ry);
  small.box(m.rail, x, y + 0.32, z, 0.06, 0.05, l, ry);
  const posts = Math.max(1, Math.round(l / 2.0)), bars = Math.max(1, Math.round(l / 0.13));
  for (let q = 0; q < posts; q++) {
    const f = q / posts - 0.5;
    small.box(m.rail, x + dx * f, y + 0.66, z + dz * f, 0.08, 0.8, 0.08, ry);
  }
  for (let q = 0; q < bars; q++) {
    const f = (q + 0.5) / bars - 0.5;
    small.box(m.rail, x + dx * f, y + 0.68, z + dz * f, 0.025, 0.7, 0.025, ry);
  }
}

// The bridges within reach of the game (their decks over the zone's rivers).
const NEAR = { x0: ZONE.minX - 450, x1: ZONE.maxX + 450, z0: ZONE.minZ - 450, z1: ZONE.maxZ + 450 };
const near = (x, z) => x > NEAR.x0 && x < NEAR.x1 && z > NEAR.z0 && z < NEAR.z1;

export function buildRiverScene(world) {
  const scene = world.scene, rng = makeRng(4242);
  const M = materials(world);
  const bag = new Bag(), small = new Bag();
  const R = far.rivers;
  const bridgeRings = R.bridges.map((b) => b.ring);
  const onBridge = (x, z) => bridgeRings.some((r) => inRing(x, z, r));

  // Quai walls along every edge of the water, facing it, from below the
  // waterline up to the bank; the parapet on top, but where a bridge lands.
  const walls = [], copings = [];
  const parapet = [];
  for (const ring of [...R.water, ...R.holes.flat()]) {
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[(i + 1) % ring.length];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.05 || (!near(ax, az) && !near(bx, bz))) continue;
      // Which side is the water?
      const mx = (ax + bx) / 2, mz = (az + bz) / 2, nx = -(bz - az) / len, nz = (bx - ax) / len;
      const left = isWater(mx + nx * 0.6, mz + nz * 0.6);
      const ox = left ? -nx : nx, oz = left ? -nz : nz; // out of the water, onto the bank
      // Pieces of at most 12 m, each topped at its bank.
      const n = Math.max(1, Math.ceil(len / 12));
      for (let k = 0; k < n; k++) {
        const t0 = k / n, t1 = (k + 1) / n;
        const p = [ax + (bx - ax) * t0, az + (bz - az) * t0], q = [ax + (bx - ax) * t1, az + (bz - az) * t1];
        const ya = bankTop(world, p[0] + ox * 1.5, p[1] + oz * 1.5), yb = bankTop(world, q[0] + ox * 1.5, q[1] + oz * 1.5);
        const bot = WATER_Y - 1.5;
        // Facing the water: a, b along so that the normal points to it.
        const [A, B, ya2, yb2] = left ? [p, q, ya, yb] : [q, p, yb, ya];
        walls.push(quad([A[0], ya2, A[1]], [B[0], yb2, B[1]], [B[0], bot, B[1]], [A[0], bot, A[1]], len / n));
        // The parapet, on the bank (not where a bridge lands).
        const cx = (p[0] + q[0]) / 2 + ox * 0.3, cz = (p[1] + q[1]) / 2 + oz * 0.3;
        if (onBridge(cx + ox * 0.5, cz + oz * 0.5)) continue;
        const y = (ya + yb) / 2, ry = Math.atan2(q[0] - p[0], q[1] - p[1]);
        parapet.push({ x: cx, z: cz, y, l: len / n, ry });
      }
    }
  }
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xd2c9b6, map: M.wallTex.map, normalMap: M.wallTex.normal, roughness: 0.92 });
  const wallMesh = new THREE.Mesh(mergeGeometries(walls, false), wallMat);
  wallMesh.receiveShadow = true;
  scene.add(wallMesh);
  for (const p of parapet) {
    bag.box(M.bridgeTrim, p.x, p.y + 0.45, p.z, 0.6, 0.9, p.l + 0.04, p.ry);
    copings.push(p);
  }
  for (const p of copings) small.box(M.bridgeTrim, p.x, p.y + 0.94, p.z, 0.78, 0.12, p.l + 0.04, p.ry);

  // The bridges: the deck over their whole footprint (the street's level
  // on the land, the bank's beyond), balustrades along their length, the
  // piers in the water, lamps.
  const bridges = [];
  const deckTops = [];
  const deckY = new Map();
  // (one stone per photographed bridge, the colour of its lit faces)
  const stones = new Map();
  const parapetStone = (face) => {
    if (!face.stone) return M.bridgeTrim;
    if (!stones.has(face.id)) {
      const [r, g, bl] = face.stone.map((v) => Math.min(255, v * 1.08) / 255);
      stones.set(face.id, new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(r, g, bl, THREE.SRGBColorSpace), roughness: 0.9 }));
    }
    return stones.get(face.id);
  };
  for (const b of R.bridges) {
    const A = ringAxes(b.ring);
    if (!near(A.cx, A.cz)) continue;
    const foot = /^passerelle/.test(b.name);
    // (a deck one walks on, the Saône's since Vieux Lyon is playable: flush
    // with the street, a hair under the ground where that runs onto it)
    const play = b.ring.some(([x, z]) => world.isPlayDeck(x * 0.98 + A.cx * 0.02, z * 0.98 + A.cz * 0.02)) || world.isPlayDeck(A.cx, A.cz);
    const top = (x, z) => {
      if (play) return -0.03;
      if (isWater(x, z)) return 0.25;
      return world.isPlayLand(x, z) || !terrainAt(x, z) ? 0.25 : Math.max(0.25, terrainAt(x, z) + 0.15);
    };
    const face = FACED.get(b.name), beam = BEAMS.get(b.name), faced = !!face || !!beam;
    const realLamps = play && osmStreet.lamps.filter((o) => inRing(o.x, o.z, b.ring)).length >= (A.l1 - A.l0) / 32;
    if (faced) deckY.set(b.name, top(A.cx, A.cz));
    // (a road bridge one walks on: its top is the ground's, carriageway,
    // kerbs and footways where the Métropole's survey has them, world.js)
    slab(bag, foot ? M.deckWood : M.asphalt, faced ? null : M.bridgeStone, b.ring, top, faced ? 0.4 : foot ? 0.8 : 1.3, play && !foot ? deckTops : null);
    // Balustrades on the long sides.
    for (let i = 0; i < b.ring.length; i++) {
      const [ax, az] = b.ring[i], [bx, bz] = b.ring[(i + 1) % b.ring.length];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 6 || Math.abs(((bx - ax) * A.ax + (bz - az) * A.az) / l) < 0.85) continue;
      const n = Math.max(1, Math.ceil(l / 10));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const y = top(x, z), ry = Math.atan2(bx - ax, bz - az);
        if (beam) {
          railing(bag, small, beam, x, y, z, l / n, ry, (bx - ax) / n, (bz - az) / n);
        } else if (face && !foot && face.parapet === 'fonte') {
          // A cast-iron railing on a stone kerb (the real one's, see
          // bridges.json): posts every 2.5 m, a cornice rail, balusters.
          const kerb = parapetStone(face);
          bag.box(kerb, x, y + 0.15, z, 0.4, 0.3, l / n + 0.02, ry);
          small.box(M.iron, x, y + 1.02, z, 0.16, 0.08, l / n, ry);
          small.box(M.iron, x, y + 0.38, z, 0.06, 0.06, l / n, ry);
          const dx = (bx - ax) / n, dz = (bz - az) / n;
          const posts = Math.max(1, Math.round(l / n / 2.5)), bars = Math.max(1, Math.round(l / n / 0.16));
          for (let q = 0; q < posts; q++) {
            const f = q / posts - 0.5;
            small.box(M.iron, x + dx * f, y + 0.66, z + dz * f, 0.14, 0.72, 0.14, ry);
          }
          for (let q = 0; q < bars; q++) {
            const f = (q + 0.5) / bars - 0.5;
            small.box(M.iron, x + dx * f, y + 0.68, z + dz * f, 0.03, 0.62, 0.03, ry);
          }
        } else if (face && !foot) {
          // A stone parapet in the colour of the bridge's photographed
          // faces, with its coping.
          const st = parapetStone(face);
          bag.box(st, x, y + 0.48, z, 0.42, 0.96, l / n + 0.02, ry);
          bag.box(st, x, y + 1.01, z, 0.54, 0.1, l / n + 0.02, ry);
        } else if (foot) {
          // Hand rail, foot rail and thin balusters (one sees through them).
          small.box(M.steel, x, y + 1.05, z, 0.08, 0.08, l / n, ry);
          small.box(M.steel, x, y + 0.12, z, 0.05, 0.06, l / n, ry);
          const bars = Math.max(1, Math.round(l / n / 0.13)), dx = (bx - ax) / n, dz = (bz - az) / n;
          for (let q = 0; q < bars; q++) {
            const f = (q + 0.5) / bars - 0.5;
            small.box(M.steel, x + dx * f, y + 0.58, z + dz * f, 0.02, 0.9, 0.02, ry);
          }
        } else {
          bag.box(M.bridgeTrim, x, y + 0.5, z, 0.45, 1.0, l / n + 0.02, ry);
        }
      }
      // Lamps every 30 m (none where the real ones stand, OpenStreetMap's,
      // drawn with the streets' lamps: world.js).
      if (!foot && !realLamps) {
        for (let s = 12; s < l - 6; s += 30) {
          const t = s / l, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = top(x, z);
          small.cyl(M.iron, x, y + 3.4, z, 0.07, 0.11, 5.6, 8);
          small.box(M.lampGlass, x, y + 6.4, z, 0.36, 0.5, 0.36);
          small.cyl(M.iron, x, y + 6.75, z, 0.02, 0.3, 0.2, 6);
        }
      }
    }
    // Which river, and where along it.
    let river = null, bu = 0, bw = 0;
    for (const deck of b.deck) {
      for (const r of RIVERS) {
        const c = ringAxes(deck);
        if (riverAt(c.cx, c.cz) !== r) continue;
        river = r;
        const us = deck.map(([x, z]) => uNear(r, x, z));
        bu = (Math.min(...us) + Math.max(...us)) / 2;
        bw = Math.max(...us) - Math.min(...us);
      }
    }
    bridges.push({ name: b.name, river: river && river.id, u: bu, width: bw, ring: b.ring, deck: b.deck, soffit: beam ? top(A.cx, A.cz) - beamSoffit(beam) : foot ? -0.55 : -1.05 });
  }
  // The piers: from the river bed to the deck's underside.
  const piers = [];
  for (const ring of R.piers) {
    const A = ringAxes(ring);
    if (!near(A.cx, A.cz)) continue;
    const r = riverAt(A.cx, A.cz) || RIVERS.reduce((a, q) => (Math.abs(q.frame.project(A.cx, A.cz).d) < Math.abs(a.frame.project(A.cx, A.cz).d) ? q : a));
    const pts = ring.map(([x, z]) => new THREE.Vector2(x, -z));
    const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 1, bevelEnabled: false });
    geo.rotateX(-Math.PI / 2);
    // (under a bridge with photographed faces the pier above the water is
    // the photograph's: a plinth at the waterline only)
    const underFaced = R.bridges.some((b) => (FACED.has(b.name) || BEAMS.has(b.name)) && inRing(A.cx, A.cz, b.ring));
    geo.scale(1, (underFaced ? WATER_Y + 0.5 : -1.0) - (WATER_Y - 2), 1);
    geo.translate(0, WATER_Y - 2, 0);
    // (uv in metres for the stone)
    const pos = geo.attributes.position, uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + pos.getZ(i)) / 4.8, (pos.getY(i) - (WATER_Y - 1.5)) / 6.6);
    bag.add(M.bridgeStone, geo);
    piers.push(hullBox(ring, A, r));
  }
  // (and those of the rebuilt bridges, drawn by bridgeBeams.js)
  for (const ring of beamPierRings()) {
    const A = ringAxes(ring);
    if (!near(A.cx, A.cz)) continue;
    const r = riverAt(A.cx, A.cz);
    if (r) piers.push(hullBox(ring, A, r));
  }
  // A pier as an oriented box for the hulls: long along the current.
  function hullBox(ring, A, r) {
    const f = r.frame.at(r.frame.project(A.cx, A.cz).u);
    let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
    for (const [x, z] of ring) {
      const l = (x - A.cx) * f.tx + (z - A.cz) * f.tz, w = (x - A.cx) * f.nx + (z - A.cz) * f.nz;
      l0 = Math.min(l0, l); l1 = Math.max(l1, l); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
    }
    const cx = A.cx + f.tx * (l0 + l1) / 2 + f.nx * (w0 + w1) / 2, cz = A.cz + f.tz * (l0 + l1) / 2 + f.nz * (w0 + w1) / 2;
    return { x: cx, z: cz, halfL: (l1 - l0) / 2, halfW: (w1 - w0) / 2, heading: Math.atan2(f.tx, f.tz), river: r.id, u: r.frame.project(cx, cz).u, ring };
  }

  // Docks: the boat hire by Bellecour on the Saône, a public landing by the
  // Hôtel-Dieu and the river police on the Rhône (Presqu'île side).
  const busy = [];
  const clear = (r, u, half) => !bridges.some((b) => b.river === r.id && Math.abs(b.u - u) < b.width / 2 + half + 6) &&
    !piers.some((p) => p.river === r.id && Math.abs(p.u - u) < half + 6);
  const free = (r, u, side, half) => clear(r, u, half) && !busy.some((q) => q.river === r.id && q.side === side && Math.abs(q.u - u) < q.half + half + 4);
  const zU = (r, z) => { let best = r.u0, bd = Infinity; for (const s of r.frame.S) if (s.u >= r.u0 && s.u <= r.u1 && Math.abs(s.z - z) < bd) { bd = Math.abs(s.z - z); best = s.u; } return best; };
  const dockAt = (id, name, r, z, len) => {
    let u = zU(r, z);
    for (let k = 0; k < 40 && !free(r, u, r.inner, len / 2 + 3); k++) u += (k % 2 ? -1 : 1) * k * 4;
    const wall = wallPoint(r, u, r.inner);
    busy.push({ river: r.id, side: r.inner, u, half: len / 2 + 3 });
    const p = pontoon(bag, M, wall, len);
    return { id, name, ...p, halfW: 1.7, halfL: len / 2, heading: wall.ry };
  };
  const [RH, SA] = RIVERS;
  const docks = [
    dockAt('location', 'Les Canotiers de Bellecour', SA, 520, 36),
    dockAt('hoteldieu', 'Port de l’Hôtel-Dieu', RH, 420, 30),
    dockAt('police', 'Brigade fluviale', RH, -230, 28),
  ];

  // Moored péniches along both banks, many of them bars on the Rhône's left
  // bank (the Berges), clear of the bridges and docks.
  const obstacles = [];
  for (const r of RIVERS) {
    for (const side of [1, -1]) {
      const inner = side === r.inner;
      for (let u = r.u0 + rng.range(20, 80); u < r.u1 - 20;) {
        const len = rng.range(28, 38), wid = rng.range(4.6, 5.4);
        const gap = inner ? rng.range(40, 140) : rng.range(14, 60);
        if (free(r, u, side, len / 2 + 2) && rng() < (inner ? 0.6 : 0.8)) {
          const w = wallPoint(r, u, side);
          const cx = w.x + w.wx * (wid / 2 + 0.45), cz = w.z + w.wz * (wid / 2 + 0.45);
          // (the hull's −x local side against the wall)
          obstacles.push({ ...peniche(bag, M, cx, cz, len, wid, w.ry, rng, r.id === 'rhone' && !inner && rng() < 0.7), river: r.id, u });
          busy.push({ river: r.id, side, u, half: len / 2 + 2 });
        }
        u += len + gap;
      }
    }
  }
  // Ladders on the Presqu'île's walls, every 47 m or so where free.
  const ladders = [];
  for (const r of RIVERS) {
    for (let u = r.u0 + 10; u < r.u1 - 10; u += 47) {
      if (!free(r, u, r.inner, 3)) continue;
      const w = wallPoint(r, u, r.inner);
      if (!world.isPlayLand(w.x - w.wx * 2, w.z - w.wz * 2)) continue;
      ladders.push(ladder(small, M, w));
    }
  }
  bag.build(scene, { cast: true });
  small.build(scene, { cast: false });
  // The photographed faces of the bridges, laid under their decks (loaded
  // after, without holding the start).
  const faces = buildBridgeFaces(world, (name) => deckY.get(name) ?? 0, M.bridgeStone);
  // (and those rebuilt from their real structure, bridgeBeams.js)
  buildBeamBridges(world, (name) => deckY.get(name) ?? 0, WATER_Y);
  return { bridges, piers, obstacles, docks, ladders, materials: M, wallTex: M.wallTex, faces, deckTops };
}

// ---- The water ---------------------------------------------------------------
// The rivers' surface (their real outlines) at WATER_Y, and a map for the
// shader: R the distance to the bank (0..30 m), G 1 on the Saône.
export function waterGeometry() {
  const geos = [];
  far.rivers.water.forEach((ring, k) => {
    const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    for (const h of far.rivers.holes[k]) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    g.translate(0, WATER_Y, 0);
    geos.push(g);
  });
  return mergeGeometries(geos, false);
}

export function waterMap() {
  const PX = 3, x0 = NEAR.x0 - 300, z0 = NEAR.z0 - 300, w = Math.ceil((NEAR.x1 + 300 - x0) / PX), h = Math.ceil((NEAR.z1 + 300 - z0) / PX);
  const inside = new Uint8Array(w * h), saone = new Uint8Array(w * h);
  const sa = RIVERS[1];
  // Rasterise each ring by scanlines.
  const fill = (ring, out, val) => {
    for (let j = 0; j < h; j++) {
      const z = z0 + (j + 0.5) * PX, xs = [];
      for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
        const [xi, zi] = ring[i], [xk, zk] = ring[k];
        if ((zi > z) !== (zk > z)) xs.push(xi + ((z - zi) * (xk - xi)) / (zk - zi));
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i0 = Math.max(0, Math.ceil((xs[q] - x0) / PX - 0.5)), i1 = Math.min(w - 1, Math.floor((xs[q + 1] - x0) / PX - 0.5));
        for (let i = i0; i <= i1; i++) out[j * w + i] = val;
      }
    }
  };
  far.rivers.water.forEach((ring, k) => {
    fill(ring, inside, 1);
    for (const hole of far.rivers.holes[k]) fill(hole, inside, 0);
    const mid = sa.frame.S[Math.floor(sa.frame.S.length / 2)];
    if (inRing(mid.x, mid.z, ring)) fill(ring, saone, 1);
  });
  // Distance to the bank (chamfer, in pixels).
  const D = new Float32Array(w * h);
  for (let i = 0; i < D.length; i++) D[i] = inside[i] ? 1e4 : 0;
  const s2 = Math.SQRT2;
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const k = j * w + i;
    if (!D[k]) continue;
    let v = D[k];
    if (i > 0) v = Math.min(v, D[k - 1] + 1);
    if (j > 0) { v = Math.min(v, D[k - w] + 1); if (i > 0) v = Math.min(v, D[k - w - 1] + s2); if (i < w - 1) v = Math.min(v, D[k - w + 1] + s2); }
    D[k] = v;
  }
  for (let j = h - 1; j >= 0; j--) for (let i = w - 1; i >= 0; i--) {
    const k = j * w + i;
    if (!D[k]) continue;
    let v = D[k];
    if (i < w - 1) v = Math.min(v, D[k + 1] + 1);
    if (j < h - 1) { v = Math.min(v, D[k + w] + 1); if (i < w - 1) v = Math.min(v, D[k + w + 1] + s2); if (i > 0) v = Math.min(v, D[k + w - 1] + s2); }
    D[k] = v;
  }
  const data = new Uint8Array(w * h * 4);
  for (let k = 0; k < w * h; k++) {
    data[k * 4] = Math.min(255, Math.round(((D[k] - 0.5) * PX / 30) * 255));
    data[k * 4 + 1] = saone[k] * 255;
    data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { tex, box: new THREE.Vector4(x0, z0, 1 / (w * PX), 1 / (h * PX)) };
}
