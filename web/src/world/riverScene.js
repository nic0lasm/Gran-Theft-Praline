// The Rhône and the Saône: water level, stone quai walls, bridges (stone
// arches, Lafayette's steel arches, suspension footbridges), moored
// péniches, pontoons with their boats, ladders and lifebuoys. Everything
// static is merged by material; the layout (piers, hulls, ladders, docks)
// is returned for the boats and the swimmer.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { deriveNormalMap } from './textures.js';
import { makeRng } from '../util.js';

export const WATER_Y = -4.2;
// Inner walls (the Presqu'île side) and far walls (Guillotière, Vieux Lyon).
export const WALL_IN = 303.2, WALL_OUT = 479.5;
// How far up and down the rivers a boat may go.
export const RIVER_Z = [-800, 900];
export const RIVERS = [
  { id: 'rhone', name: 'le Rhône', side: 1, x0: WALL_IN, x1: WALL_OUT, flow: 0.8, tint: 0x1d3f40 },
  { id: 'saone', name: 'la Saône', side: -1, x0: -WALL_OUT, x1: -WALL_IN, flow: 0.35, tint: 0x2a3d2e },
];

export function riverAt(x, z, margin = 0) {
  if (z < RIVER_Z[0] - 300 || z > RIVER_Z[1] + 300) return null;
  for (const r of RIVERS) if (x > r.x0 + margin && x < r.x1 - margin) return r;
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

// ---- Bridges ------------------------------------------------------------
// Stone bridge with elliptical arches, cutwaters upstream, a balustrade and
// candelabra lamps. Returns the pier footprints and the arch soffit.
function stoneBridge(bag, M, x0, x1, z, width, spans) {
  const L = x1 - x0, pw = 5, deckTop = 0.55, crown = deckTop - 1.25, foot = WATER_Y - 1.6, spring = WATER_Y + 0.5;
  const piers = [];
  for (let k = 1; k < spans; k++) piers.push(x0 + (k * L) / spans);
  const shape = new THREE.Shape();
  shape.moveTo(x0, foot); shape.lineTo(x1, foot); shape.lineTo(x1, deckTop); shape.lineTo(x0, deckTop); shape.closePath();
  const arches = [];
  for (let i = 0; i < spans; i++) {
    const a = i === 0 ? x0 + 0.01 : piers[i - 1] + pw / 2, b = i === spans - 1 ? x1 - 0.01 : piers[i] - pw / 2;
    const cx = (a + b) / 2, rx = (b - a) / 2, ry = crown - spring;
    arches.push({ a, b, cx, rx, ry });
    const h = new THREE.Path();
    h.moveTo(a, foot + 0.1);
    h.lineTo(a, spring);
    for (let s = 1; s <= 24; s++) {
      const t = Math.PI - (s / 24) * Math.PI;
      h.lineTo(cx + Math.cos(t) * rx, spring + Math.sin(t) * ry);
    }
    h.lineTo(b, foot + 0.1);
    h.closePath();
    shape.holes.push(h);
  }
  const body = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
  // UVs in metres for the masonry texture.
  const pos = body.attributes.position, uv = body.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) + pos.getZ(i)) / 4.8, (pos.getY(i) - foot) / 6.6);
  body.translate(0, 0, z - width / 2);
  bag.add(M.bridgeStone, body);
  // Cutwaters (avant-becs) upstream and downstream of each pier, and the
  // voussoir rings drawn as slightly proud bands.
  for (const px of piers) {
    for (const s of [-1, 1]) {
      const cw = new THREE.CylinderGeometry(0.01, pw / 2 * 1.41, spring + 1.6 - foot, 4, 1);
      cw.rotateY(Math.PI / 4);
      cw.scale(1, 1, 1.2);
      bag.add(M.bridgeStone, place(cw, px, (foot + spring + 1.6) / 2, z + s * (width / 2 + 0.2)));
      bag.cyl(M.bridgeStone, px, spring + 1.9, z + s * (width / 2 + 1.4), 0.6, 2.4, 0.9, 4, Math.PI / 4);
    }
  }
  for (const ar of arches) {
    for (const s of [-1, 1]) {
      const pts = [];
      for (let k = 0; k <= 16; k++) { const t = Math.PI - (k / 16) * Math.PI; pts.push(new THREE.Vector3(ar.cx + Math.cos(t) * (ar.rx + 0.3), spring + Math.sin(t) * (ar.ry + 0.3), z + s * (width / 2 + 0.05))); }
      bag.add(M.bridgeTrim, tube(pts, 0.35, 32, 4));
    }
  }
  // Deck: roadway, kerbs, balustrade with balusters, cornice.
  bag.box(M.asphalt, (x0 + x1) / 2, deckTop + 0.02, z, L, 0.06, width - 4.2);
  for (const s of [-1, 1]) {
    bag.box(M.pavement, (x0 + x1) / 2, deckTop + 0.09, z + s * (width / 2 - 1.3), L, 0.18, 2.4);
    bag.box(M.bridgeTrim, (x0 + x1) / 2, deckTop - 0.15, z + s * (width / 2 + 0.15), L, 0.4, 0.5);
    bag.box(M.bridgeTrim, (x0 + x1) / 2, deckTop + 1.05, z + s * (width / 2 - 0.1), L, 0.16, 0.5);
    bag.box(M.bridgeTrim, (x0 + x1) / 2, deckTop + 0.28, z + s * (width / 2 - 0.1), L, 0.16, 0.45);
    for (let bx = x0 + 0.4; bx < x1; bx += 0.55) bag.cyl(M.bridgeTrim, bx, deckTop + 0.66, z + s * (width / 2 - 0.1), 0.1, 0.13, 0.62, 6);
  }
  const lamps = [];
  for (let lx = x0 + 6; lx < x1 - 2; lx += 22) {
    for (const s of [-1, 1]) {
      const lz = z + s * (width / 2 - 0.1);
      bag.cyl(M.iron, lx, deckTop + 1.1 + 2.3, lz, 0.07, 0.12, 4.6, 8);
      bag.cyl(M.iron, lx, deckTop + 1.2, lz, 0.2, 0.26, 0.4, 8);
      for (const o of [-0.45, 0.45]) {
        bag.box(M.iron, lx + o / 2, deckTop + 5.0, lz, Math.abs(o), 0.05, 0.05);
        bag.cyl(M.lampGlass, lx + o, deckTop + 4.75, lz, 0.13, 0.1, 0.42, 6);
        lamps.push(new THREE.Vector3(lx + o, deckTop + 4.75, lz));
      }
      bag.cyl(M.lampGlass, lx, deckTop + 5.25, lz, 0.15, 0.12, 0.46, 6);
      lamps.push(new THREE.Vector3(lx, deckTop + 5.25, lz));
    }
  }
  const soffit = (x) => {
    for (const ar of arches) if (x >= ar.a && x <= ar.b) { const t = (x - ar.cx) / ar.rx; return spring + ar.ry * Math.sqrt(Math.max(0, 1 - t * t)); }
    return WATER_Y - 2;
  };
  return { z, width, x0, x1, deck: deckTop, soffit, piers: piers.map((px) => ({ x0: px - pw / 2 - 0.4, x1: px + pw / 2 + 0.4, z0: z - width / 2 - 3.2, z1: z + width / 2 + 3.2 })), lamps };
}

// Pont Lafayette style: stone piers carrying cast-iron arches under a deck.
function steelBridge(bag, M, x0, x1, z, width, spans) {
  const L = x1 - x0, pw = 4.4, deckTop = 0.55, deckBot = deckTop - 0.9, spring = WATER_Y + 1.2, foot = WATER_Y - 1.6;
  const piers = [];
  for (let k = 1; k < spans; k++) piers.push(x0 + (k * L) / spans);
  for (const px of piers) {
    bag.box(M.bridgeStone, px, (foot + spring + 0.4) / 2, z, pw, spring + 0.4 - foot, width + 1);
    for (const s of [-1, 1]) {
      const cw = new THREE.CylinderGeometry(0.01, pw / 2 * 1.41, spring + 0.4 - foot, 4, 1);
      cw.rotateY(Math.PI / 4);
      bag.add(M.bridgeStone, place(cw, px, (foot + spring + 0.4) / 2, z + s * (width / 2 + 0.5)));
    }
  }
  const ends = [x0, ...piers, x1];
  const arches = [];
  for (let i = 0; i < spans; i++) {
    const a = ends[i] + (i === 0 ? 0 : pw / 2), b = ends[i + 1] - (i === spans - 1 ? 0 : pw / 2);
    const cx = (a + b) / 2, rx = (b - a) / 2, ry = deckBot - spring - 0.1;
    arches.push({ a, b, cx, rx, ry });
    for (let r = 0; r < 6; r++) {
      const rz = z - width / 2 + 1 + (r * (width - 2)) / 5;
      const pts = [];
      for (let k = 0; k <= 20; k++) { const t = Math.PI - (k / 20) * Math.PI; pts.push(new THREE.Vector3(cx + Math.cos(t) * rx, spring + Math.sin(t) * ry, rz)); }
      bag.add(M.steel, tube(pts, 0.32, 40, 5));
      // Spandrel posts between the arch and the deck.
      for (let k = 1; k < 10; k++) {
        const t = Math.PI - (k / 10) * Math.PI, ax = cx + Math.cos(t) * rx, ay = spring + Math.sin(t) * ry;
        const hgt = deckBot - ay;
        if (hgt > 0.3) bag.box(M.steel, ax, ay + hgt / 2, rz, 0.18, hgt, 0.18);
      }
    }
  }
  bag.box(M.steel, (x0 + x1) / 2, deckBot + 0.35, z, L, 0.7, width);
  bag.box(M.asphalt, (x0 + x1) / 2, deckTop + 0.02, z, L, 0.06, width - 4.2);
  for (const s of [-1, 1]) {
    bag.box(M.pavement, (x0 + x1) / 2, deckTop + 0.09, z + s * (width / 2 - 1.3), L, 0.18, 2.4);
    bag.box(M.steel, (x0 + x1) / 2, deckTop + 1.1, z + s * (width / 2 - 0.05), L, 0.08, 0.12);
    for (let bx = x0 + 0.3; bx < x1; bx += 0.9) bag.box(M.steel, bx, deckTop + 0.55, z + s * (width / 2 - 0.05), 0.05, 1.1, 0.05);
  }
  const soffit = (x) => {
    for (const ar of arches) if (x >= ar.a && x <= ar.b) { const t = (x - ar.cx) / ar.rx; return spring + ar.ry * Math.sqrt(Math.max(0, 1 - t * t)) - 0.4; }
    return WATER_Y - 2;
  };
  return { z, width, x0, x1, deck: deckTop, soffit, piers: piers.map((px) => ({ x0: px - pw / 2 - 0.4, x1: px + pw / 2 + 0.4, z0: z - width / 2 - 2.6, z1: z + width / 2 + 2.6 })), lamps: [] };
}

// Suspension footbridge: stone portals standing in the water by each
// wall, two sagging cables, hangers and a light arched deck.
function footbridge(bag, M, x0, x1, z, width) {
  const L = x1 - x0, tH = 21, pa = x0 + 4, pb = x1 - 4;
  const deckY = (x) => 0.5 + 1.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, (x - x0) / L)));
  for (const px of [pa, pb]) {
    for (const s of [-1, 1]) {
      bag.box(M.bridgeStone, px, (WATER_Y - 1.5 + tH) / 2, z + s * (width / 2 + 0.7), 1.6, tH - WATER_Y + 1.5, 1.4);
      bag.box(M.bridgeTrim, px, tH + 0.35, z + s * (width / 2 + 0.7), 2.0, 0.7, 1.8);
    }
    bag.box(M.bridgeStone, px, tH - 2.5, z, 1.4, 1.6, width + 2.8);
    bag.box(M.bridgeStone, px, 3.4, z, 1.4, 1.2, width + 2.8);
    bag.box(M.bridgeStone, px, (WATER_Y - 1.5 + deckY(px) - 0.3) / 2, z, 2.2, deckY(px) - 0.3 - WATER_Y + 1.5, width + 3.6);
  }
  const N = 40;
  const deckGeo = [];
  for (let i = 0; i < N; i++) {
    const xa = x0 + (i * L) / N, xb = x0 + ((i + 1) * L) / N, ya = deckY(xa), yb = deckY(xb);
    const len = Math.hypot(xb - xa, yb - ya);
    deckGeo.push(place(new THREE.BoxGeometry(len + 0.02, 0.35, width), (xa + xb) / 2, (ya + yb) / 2 - 0.17, z, 0, 0, Math.atan2(yb - ya, xb - xa)));
  }
  bag.add(M.deckWood, mergeGeometries(deckGeo.map((g) => g.toNonIndexed())));
  for (const g of deckGeo) g.dispose();
  for (const s of [-1, 1]) {
    const zc = z + s * (width / 2 + 0.7);
    // Main cable: pylon top → sag near the deck → pylon top, and backstays.
    const pts = [];
    for (let k = 0; k <= 30; k++) {
      const x = pa + ((pb - pa) * k) / 30, t = (x - pa) / (pb - pa);
      pts.push(new THREE.Vector3(x, tH + 0.2 - (tH - deckY(x) - 1.6) * (1 - (2 * t - 1) ** 2), zc));
    }
    bag.add(M.cable, tube(pts, 0.11, 60, 5));
    bag.add(M.cable, tube([new THREE.Vector3(pa, tH + 0.2, zc), new THREE.Vector3(x0 - 0.4, 0.9, zc)], 0.1, 2, 5));
    bag.add(M.cable, tube([new THREE.Vector3(pb, tH + 0.2, zc), new THREE.Vector3(x1 + 0.4, 0.9, zc)], 0.1, 2, 5));
    for (let k = 1; k < 30; k++) {
      const p = pts[k], dy = deckY(p.x) + 1.0;
      if (p.y - dy > 0.2) bag.cyl(M.cable, p.x, (p.y + dy) / 2, z + s * (width / 2 + 0.05), 0.025, 0.025, p.y - dy, 4);
    }
    // Railings.
    for (let i = 0; i < N; i++) {
      const xa = x0 + (i * L) / N, xb = x0 + ((i + 1) * L) / N, ya = deckY(xa) + 1.05, yb = deckY(xb) + 1.05;
      bag.add(M.steel, place(new THREE.BoxGeometry(Math.hypot(xb - xa, yb - ya) + 0.02, 0.07, 0.07), (xa + xb) / 2, (ya + yb) / 2, z + s * (width / 2 - 0.05), 0, 0, Math.atan2(yb - ya, xb - xa)));
      bag.box(M.steel, xa, deckY(xa) + 0.52, z + s * (width / 2 - 0.05), 0.05, 1.05, 0.05);
    }
  }
  const lamps = [];
  for (let lx = x0 + 10; lx < x1 - 5; lx += 16) {
    bag.cyl(M.lampGlass, lx, deckY(lx) + 1.12, z + width / 2 - 0.05, 0.08, 0.08, 0.1, 6);
    bag.cyl(M.lampGlass, lx, deckY(lx) + 1.12, z - width / 2 + 0.05, 0.08, 0.08, 0.1, 6);
    lamps.push(new THREE.Vector3(lx, deckY(lx) + 1.12, z));
  }
  const soffit = (x) => (x < pa + 1 || x > pb - 1 ? WATER_Y - 2 : deckY(x) - 0.35);
  return { z, width, x0, x1, deck: 2, soffit, piers: [pa, pb].map((px) => ({ x0: px - 1.6, x1: px + 1.6, z0: z - width / 2 - 2, z1: z + width / 2 + 2 })), lamps, foot: true };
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
function pontoon(bag, M, side, z0, z1) {
  const xIn = side * WALL_IN, w = 3.2, cx = side * (WALL_IN + w / 2 + 0.25), y = WATER_Y + 0.5;
  bag.box(M.deckWood, cx, y, (z0 + z1) / 2, w, 0.14, z1 - z0);
  for (let z = z0 + 1; z < z1; z += 2.2) bag.box(M.float, cx, y - 0.3, z, w - 0.3, 0.45, 1.8);
  for (let z = z0 + 0.6; z < z1; z += 4) {
    bag.cyl(M.iron, cx + side * (w / 2 - 0.2), y + 0.15, z, 0.07, 0.09, 0.22, 6);
    bag.box(M.white, cx + side * (w / 2 - 0.05), y + 0.05, z, 0.08, 0.15, 3.6);
  }
  // Guide piles keeping it in place, a stair down from the quai.
  for (const z of [z0 + 2, z1 - 2]) bag.cyl(M.steel, cx + side * (w / 2 + 0.35), WATER_Y + 1.3, z, 0.22, 0.22, 6.5, 10);
  const sz0 = z0 + 1, sz1 = z0 + 1 + 9, sy0 = 0.9, sy1 = y + 0.1;
  const len = Math.hypot(sz1 - sz0, sy0 - sy1);
  const ang = Math.atan2(sy0 - sy1, sz1 - sz0);
  const sx = xIn + side * 0.75;
  bag.add(M.steel, place(new THREE.BoxGeometry(1.2, 0.12, len), sx, (sy0 + sy1) / 2, (sz0 + sz1) / 2, 0, ang, 0));
  for (let k = 0; k < 14; k++) {
    const t = (k + 0.5) / 14;
    bag.box(M.deckWood, sx, sy0 + (sy1 - sy0) * t + 0.08, sz0 + (sz1 - sz0) * t, 1.1, 0.05, 0.28);
  }
  for (const o of [-0.58, 0.58]) {
    bag.add(M.steel, place(new THREE.BoxGeometry(0.05, 0.05, len), sx + o, (sy0 + sy1) / 2 + 1.0, (sz0 + sz1) / 2, 0, ang, 0));
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      bag.box(M.steel, sx + o, sy0 + (sy1 - sy0) * t + 0.5, sz0 + (sz1 - sz0) * t, 0.05, 1.0, 0.05);
    }
  }
  return { side, x: cx, z0, z1, y, top: { x: side * (WALL_IN - 2.2), z: z0 + 1 }, stair: { x: sx, z: sz1 + 0.5 } };
}

function ladder(bag, M, side, z) {
  const x = side * (WALL_IN + 0.18);
  for (const o of [-0.22, 0.22]) {
    bag.box(M.steel, x, (WATER_Y - 0.8 + 1.0) / 2, z + o, 0.05, 1.8 - WATER_Y, 0.05);
    // Hoops over the parapet.
    bag.add(M.steel, tube([new THREE.Vector3(x, 0.9, z + o), new THREE.Vector3(x - side * 0.2, 1.55, z + o), new THREE.Vector3(x - side * 0.7, 1.35, z + o), new THREE.Vector3(x - side * 0.8, 0.95, z + o)], 0.025, 8, 4));
  }
  for (let y = WATER_Y - 0.6; y < 0.85; y += 0.3) bag.box(M.steel, x, y, z, 0.04, 0.04, 0.44);
  // Lifebuoy on a post next to it.
  const px = side * (WALL_IN - 1.6);
  bag.cyl(M.iron, px, 0.6, z + 1.2, 0.05, 0.05, 1.2, 6);
  bag.add(M.buoyRed, place(new THREE.TorusGeometry(0.3, 0.075, 6, 12), px, 1.05, z + 1.2 + 0.08, 0));
  return { side, x: side * (WALL_IN + 0.6), z, top: { x: side * (WALL_IN - 1.6), z } };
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
export function buildRiverScene(world) {
  const scene = world.scene, rng = makeRng(4242);
  const M = materials(world);
  const bag = new Bag(), small = new Bag();
  // Far quai walls (Guillotière and Vieux Lyon), facing the water.
  for (const r of RIVERS) {
    const x = r.side > 0 ? WALL_OUT : -WALL_OUT, top = r.side > 0 ? -0.5 : -2.3;
    const h = top - (WATER_Y - 1.5);
    const geo = new THREE.PlaneGeometry(2600, h);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2600 / 4.8, uv.getY(i) * (h / 6.6));
    geo.rotateY(r.side > 0 ? -Math.PI / 2 : Math.PI / 2);
    geo.translate(x, (top + WATER_Y - 1.5) / 2, 0);
    const wall = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xcfc6b4, map: M.wallTex.map, normalMap: M.wallTex.normal, roughness: 0.92 }));
    wall.receiveShadow = true;
    scene.add(wall);
    bag.box(M.bridgeTrim, x + r.side * 0.4, top + 0.45, 0, 0.6, 0.9, 2600);
  }
  // Bridges, north to south.
  const bridges = [];
  const zb = (world.district.BARRE[0] + world.district.BARRE[1]) / 2;
  const R = [WALL_IN, WALL_OUT], S = [-WALL_OUT, -WALL_IN];
  bridges.push({ name: 'pont Lafayette', river: 'rhone', ...steelBridge(bag, M, ...R, -388, 18, 3) });
  bridges.push({ name: 'pont Wilson', river: 'rhone', ...stoneBridge(bag, M, ...R, -4, 20, 5) });
  bridges.push({ name: 'pont de la Guillotière', river: 'rhone', ...stoneBridge(bag, M, ...R, zb, 20, 5) });
  bridges.push({ name: 'pont de l’Université', river: 'rhone', ...stoneBridge(bag, M, ...R, 800, 18, 5) });
  bridges.push({ name: 'passerelle Saint-Vincent', river: 'saone', ...footbridge(bag, M, ...S, -520, 3.4) });
  bridges.push({ name: 'passerelle du Palais de Justice', river: 'saone', ...footbridge(bag, M, ...S, -140, 4) });
  bridges.push({ name: 'pont Bonaparte', river: 'saone', ...stoneBridge(bag, M, ...S, zb, 16, 5) });
  bridges.push({ name: 'passerelle Saint-Georges', river: 'saone', ...footbridge(bag, M, ...S, 720, 3.6) });
  // Moored péniches: along the Presqu'île and, many of them bars, on the
  // Berges du Rhône opposite.
  const obstacles = [];
  const moor = (side, zc, len, far, bar) => {
    const wid = rng.range(4.6, 5.4);
    const wallX = far ? (side > 0 ? WALL_OUT : -WALL_OUT) : side * WALL_IN;
    const inward = far ? -side : side; // from the wall towards mid-river
    const cx = wallX + inward * (wid / 2 + 0.45);
    // The hull's left side (−x local) against the wall.
    const heading = inward > 0 ? 0 : Math.PI;
    obstacles.push(peniche(bag, M, cx, zc, len, wid, heading, rng, bar));
  };
  for (const [z, l] of [[60, 32], [112, 30], [262, 34], [470, 30], [556, 36], [-120, 30], [-300, 32]]) moor(1, z, l, false, rng() < 0.3);
  for (const [z, l] of [[-300, 30], [-232, 32], [60, 30], [124, 34], [204, 30], [520, 32], [600, 34]]) moor(-1, z, l, false, false);
  for (const z of [-330, -262, -190, -96, 48, 120, 192, 262, 470, 548, 626]) moor(1, z, rng.range(28, 38), true, rng() < 0.7);
  for (const z of [-360, 150, 230, 560]) moor(-1, z, rng.range(28, 34), true, false);
  // Pontoons: boat hire by Bellecour on the Saône, a public landing and the
  // river police on the Rhône.
  const docks = [
    { id: 'location', name: 'Les Canotiers de Bellecour', ...pontoon(bag, M, -1, 312, 348) },
    { id: 'hoteldieu', name: 'Port de l’Hôtel-Dieu', ...pontoon(bag, M, 1, 160, 190) },
    { id: 'police', name: 'Brigade fluviale', ...pontoon(bag, M, 1, -250, -222) },
  ];
  // Ladders on the inner walls, clear of bridges, barges and pontoons.
  const ladders = [];
  for (const side of [1, -1]) {
    for (let z = -395; z < 640; z += 47) {
      const busy = bridges.some((b) => Math.abs(b.z - z) < b.width / 2 + 8) ||
        obstacles.some((o) => Math.abs(o.x - side * WALL_IN) < 8 && Math.abs(o.z - z) < o.halfL + 2) ||
        docks.some((d) => d.side === side && z > d.z0 - 4 && z < d.z1 + 4);
      if (!busy) ladders.push(ladder(small, M, side, z));
    }
  }
  bag.build(scene, { cast: true });
  small.build(scene, { cast: false });
  const piers = bridges.flatMap((b) => b.piers.map((p) => ({ ...p, bridge: b })));
  return { bridges, piers, obstacles, docks, ladders, materials: M, wallTex: M.wallTex };
}
