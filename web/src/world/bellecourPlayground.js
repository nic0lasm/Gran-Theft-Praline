// The playground of place Bellecour: its two fenced areas (2 to 12 years
// and 2 to 8 years) with their gates and information panels, and each piece
// of equipment where OpenStreetMap puts it, of the kind it names (climbing
// frame, rope pyramid, balance circuits, spring riders, a spring seesaw, a
// small tower with a slide), on its own safety floor (osmBellecourPlace.json
// playground). The fence lines run through the real gates; the look of each
// piece is generic (no maker's model).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { canvas, toTexture, makeSignTexture } from './textures.js';

const C = {
  green: 0x5b8c45, orange: 0xd9782f, yellow: 0xdcb13a, blue: 0x3a6f9e, red: 0xa83a30,
  wood: 0xffffff, white: 0xffffff,
};
const Y = new THREE.Vector3(0, 1, 0);

// A part with a flat vertex colour, ready to merge with the others.
function prep(g, col) {
  g = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  const n = g.attributes.position.count, c = new Float32Array(n * 3), k = new THREE.Color(col);
  for (let i = 0; i < n; i++) { c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// A spring: a helix tube.
class Helix extends THREE.Curve {
  constructor(r, h, turns) { super(); this.r = r; this.h = h; this.turns = turns; }
  getPoint(u, out = new THREE.Vector3()) {
    const a = u * this.turns * Math.PI * 2;
    return out.set(Math.cos(a) * this.r, u * this.h, Math.sin(a) * this.r);
  }
}

// EPDM safety floor: rubber crumbs, speckled.
function crumbTexture() {
  const c = canvas(256, 256), x = c.getContext('2d');
  x.fillStyle = '#9a9a9a';
  x.fillRect(0, 0, 256, 256);
  let s = 7;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 9000; i++) {
    const v = 120 + r() * 110;
    x.fillStyle = r() < 0.08 ? `rgb(${v},${v},${v * 0.95})` : `rgb(${v * 0.75},${v * 0.75},${v * 0.75})`;
    x.fillRect(r() * 256, r() * 256, 1 + r() * 2.5, 1 + r() * 2.5);
  }
  return toTexture(c);
}

// Fence bars: one upright bar per texture width (alpha tested).
function barTexture() {
  const c = canvas(32, 8), x = c.getContext('2d');
  x.clearRect(0, 0, 32, 8);
  x.fillStyle = '#ffffff';
  x.fillRect(13, 0, 6, 8);
  const t = toTexture(c);
  t.anisotropy = 4;
  return t;
}

export function buildPlayground(world, at, play, fountains = []) {
  if (!play || !play.items || !play.items.length || (play.gates || []).length < 4) return null;
  const g = world.grid;
  const M = {
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.05 }),
    wood: new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xa1805a, roughness: 0.85 }),
    rope: new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x3a3230, roughness: 0.9 }),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xc4c8cc, roughness: 0.3, metalness: 0.85 }),
    pad: new THREE.MeshStandardMaterial({ vertexColors: true, map: crumbTexture(), roughness: 0.95 }),
    fence: new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x2e4a3a, roughness: 0.55, metalness: 0.4 }),
    bars: new THREE.MeshStandardMaterial({ vertexColors: true, color: 0x2e4a3a, roughness: 0.55, metalness: 0.4, map: barTexture(), alphaTest: 0.5, side: THREE.DoubleSide }),
  };
  const L = Object.fromEntries(Object.keys(M).map((k) => [k, []]));
  const group = new THREE.Group();
  const solid = (x, z) => { if (g.type(x, z) !== T.BUILD) g.set(g.ix(x), g.iz(z), T.OBST); };

  // ---- The fences ----------------------------------------------------------
  // North and south lines fitted through their gates (s, t of the square,
  // which maps to the game linearly), the ends 1.4 m past the last gates,
  // the two areas parted between their middle gates.
  const tm = play.gates.reduce((a, o) => a + o.t, 0) / play.gates.length;
  const north = play.gates.filter((o) => o.t < tm).sort((a, b) => a.s - b.s);
  const south = play.gates.filter((o) => o.t >= tm).sort((a, b) => a.s - b.s);
  const fit = (list) => {
    const n = list.length, ms = list.reduce((a, o) => a + o.s, 0) / n, mt = list.reduce((a, o) => a + o.t, 0) / n;
    const b = list.reduce((a, o) => a + (o.s - ms) * (o.t - mt), 0) / (list.reduce((a, o) => a + (o.s - ms) ** 2, 0) || 1);
    return (s) => mt + b * (s - ms);
  };
  const fN = fit(north), fS = fit(south), m = 0.0045;
  const pt = (s, f) => at({ s, t: f(s) });
  const NW = pt(north[0].s - m, fN), NE = pt(north[north.length - 1].s + m, fN);
  const SW = pt(south[0].s - m, fS), SE = pt(south[south.length - 1].s + m, fS);
  const lines = [[NW, NE], [SW, SE], [NW, SW], [NE, SE]];
  if (north.length >= 4 && south.length >= 4) {
    const h = Math.floor(north.length / 2), k = Math.floor(south.length / 2);
    lines.push([pt((north[h - 1].s + north[h].s) / 2, fN), pt((south[k - 1].s + south[k].s) / 2, fS)]);
  }
  const gateAt = play.gates.map(at);
  const box = (list, w, h, d, x, y, z, ry, col = C.white) => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.rotateY(ry);
    b.translate(x, y, z);
    list.push(prep(b, col));
  };
  const mid = { x: (NW.x + NE.x + SW.x + SE.x) / 4, z: (NW.z + NE.z + SW.z + SE.z) / 4 };
  for (const [a, b] of lines) {
    const len = Math.hypot(b.x - a.x, b.z - a.z), tx = (b.x - a.x) / len, tz = (b.z - a.z) / len, ry = -Math.atan2(tz, tx);
    // Gaps: the gates on this line, a drinking fountain standing on it.
    const gaps = [];
    for (const q of gateAt) {
      const u = (q.x - a.x) * tx + (q.z - a.z) * tz, d = Math.abs((q.x - a.x) * tz - (q.z - a.z) * tx);
      if (d < 1.5 && u > -0.5 && u < len + 0.5) gaps.push([u - 0.55, u + 0.55, true]);
    }
    for (const q of fountains) {
      const u = (q.x - a.x) * tx + (q.z - a.z) * tz, d = Math.abs((q.x - a.x) * tz - (q.z - a.z) * tx);
      if (d < 1.2 && u > 0 && u < len) gaps.push([u - 0.9, u + 0.9, false]);
    }
    gaps.sort((p, q) => p[0] - q[0]);
    const pieces = [];
    let u0 = 0;
    for (const [g0, g1] of gaps) { if (g0 > u0 + 0.1) pieces.push([u0, Math.min(g0, len)]); u0 = Math.max(u0, g1); }
    if (u0 < len - 0.1) pieces.push([u0, len]);
    const P = (u) => ({ x: a.x + tx * u, z: a.z + tz * u });
    for (const [p0, p1] of pieces) {
      const l = p1 - p0, A = P(p0), B = P(p1), mx = (A.x + B.x) / 2, mz = (A.z + B.z) / 2;
      box(L.fence, l, 0.04, 0.04, mx, 0.97, mz, ry);
      box(L.fence, l, 0.04, 0.04, mx, 0.08, mz, ry);
      const n = Math.max(1, Math.ceil(l / 2.2));
      for (let k = 0; k <= n; k++) { const q = P(p0 + (l * k) / n); box(L.fence, 0.055, 1.02, 0.055, q.x, 0.51, q.z, ry); }
      // The bars: one quad, a bar every 12 cm.
      const quad = new THREE.BufferGeometry();
      quad.setAttribute('position', new THREE.Float32BufferAttribute([A.x, 0.08, A.z, B.x, 0.08, B.z, B.x, 0.97, B.z, A.x, 0.97, A.z], 3));
      quad.setAttribute('normal', new THREE.Float32BufferAttribute([tz, 0, -tx, tz, 0, -tx, tz, 0, -tx, tz, 0, -tx], 3));
      quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, l / 0.12, 0, l / 0.12, 1, 0, 1], 2));
      quad.setIndex([0, 1, 2, 0, 2, 3]);
      L.bars.push(prep(quad, C.white));
      for (let u = p0; u <= p1; u += 0.5) { const q = P(u); solid(q.x, q.z); }
    }
    // The gates: a leaf held open, swung into the area.
    for (const [g0, g1, gate] of gaps) {
      if (!gate) continue;
      const side = tx * (mid.z - a.z) - tz * (mid.x - a.x);
      const H = P(g0), open = ry - 1.2 * Math.sign(side || 1);
      const ox = Math.cos(open), oz = -Math.sin(open);
      box(L.fence, 0.07, 1.1, 0.07, H.x, 0.55, H.z, ry);
      const E = P(g1);
      box(L.fence, 0.07, 1.1, 0.07, E.x, 0.55, E.z, ry);
      for (const y of [0.1, 0.98]) box(L.fence, 1.0, 0.045, 0.045, H.x + ox * 0.52, y, H.z + oz * 0.52, open);
      box(L.fence, 0.045, 0.9, 0.045, H.x + ox * 1.02, 0.54, H.z + oz * 1.02, open);
      const B = { x: H.x + ox * 1.0, z: H.z + oz * 1.0 };
      const quad = new THREE.BufferGeometry();
      quad.setAttribute('position', new THREE.Float32BufferAttribute([H.x, 0.1, H.z, B.x, 0.1, B.z, B.x, 0.97, B.z, H.x, 0.97, H.z], 3));
      quad.setAttribute('normal', new THREE.Float32BufferAttribute([oz, 0, -ox, oz, 0, -ox, oz, 0, -ox, oz, 0, -ox], 3));
      quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1 / 0.12, 0, 1 / 0.12, 1, 0, 1], 2));
      quad.setIndex([0, 1, 2, 0, 2, 3]);
      L.bars.push(prep(quad, C.white));
    }
  }

  // ---- The equipment -------------------------------------------------------
  // Local frames: x along the fences (west to east), z into the square's
  // south, y up.
  const ang = -Math.atan2(NE.z - NW.z, NE.x - NW.x);
  let padY = 0.03;
  const item = (o) => {
    const p = at(o), F = new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(Y, ang), new THREE.Vector3(1, 1, 1));
    const put = (list, geo, col, x, y, z, rx = 0, ry = 0, rz = 0) => {
      geo.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
      geo.applyMatrix4(F);
      list.push(prep(geo, col));
    };
    const toW = (x, z) => new THREE.Vector3(x, 0, z).applyMatrix4(F);
    const k = {
      at: toW,
      geo: put,
      box: (list, w, h, d, x, y, z, col, rx, ry, rz) => put(list, new THREE.BoxGeometry(w, h, d), col, x, y, z, rx, ry, rz),
      cyl: (list, r0, r1, h, x, y, z, col, seg = 10, rx, ry, rz) => put(list, new THREE.CylinderGeometry(r0, r1, h, seg), col, x, y, z, rx, ry, rz),
      ball: (list, r, x, y, z, col) => put(list, new THREE.SphereGeometry(r, 8, 6), col, x, y, z),
      // A rod or a rope from a to b.
      bar: (list, a, b, r, col = C.white, seg = 6) => {
        const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
        const geo = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
        geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(Y, d.normalize()));
        geo.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
        geo.applyMatrix4(F);
        list.push(prep(geo, col));
      },
      spring: (x, z, h) => put(L.steel, new THREE.TubeGeometry(new Helix(0.1, h, 5), 50, 0.022, 5), C.white, x, 0.03, z),
      // The safety floor: a rounded slab, its cells taken from the lawn.
      pad: (w, d, x, z, col, round = false) => {
        const sh = new THREE.Shape();
        if (round) sh.absarc(0, 0, w / 2, 0, Math.PI * 2, false);
        else {
          const r = 0.4, hw = w / 2, hd = d / 2;
          sh.moveTo(-hw + r, -hd); sh.lineTo(hw - r, -hd); sh.quadraticCurveTo(hw, -hd, hw, -hd + r);
          sh.lineTo(hw, hd - r); sh.quadraticCurveTo(hw, hd, hw - r, hd); sh.lineTo(-hw + r, hd);
          sh.quadraticCurveTo(-hw, hd, -hw, hd - r); sh.lineTo(-hw, -hd + r); sh.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
        }
        const geo = new THREE.ExtrudeGeometry(sh, { depth: padY, bevelEnabled: false, curveSegments: round ? 28 : 4 });
        geo.rotateX(-Math.PI / 2);
        padY += 0.004;
        put(L.pad, geo, col, x, 0, z);
        for (let zz = -d / 2; zz <= d / 2; zz += 0.5) {
          for (let xx = -w / 2; xx <= w / 2; xx += 0.5) {
            if (round && xx * xx + zz * zz > (w / 2) ** 2) continue;
            const q = toW(x + xx, z + zz), t = g.type(q.x, q.z);
            if (t === T.GRASS) g.set(g.ix(q.x), g.iz(q.z), T.PLAZA);
          }
        }
      },
      solid: (x0, x1, z0, z1) => {
        for (let zz = z0; zz <= z1; zz += 0.5) for (let xx = x0; xx <= x1; xx += 0.5) { const q = toW(xx, zz); solid(q.x, q.z); }
      },
    };
    return k;
  };

  // Climbing frame (painted wood and metal, 6-12): two towers, a rope
  // bridge, a slide, a ladder, a climbing wall.
  const climbFrame = (k) => {
    k.pad(7.4, 5.6, -0.2, 1.2, 0x6a7a5a);
    for (const [cx, hp, deck] of [[-2, 3.1, 1.5], [1.8, 2.3, 1.0]]) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(L.wood, 0.12, hp, 0.12, cx + sx * 0.65, hp / 2, sz * 0.65, C.wood);
      k.box(L.wood, 1.42, 0.08, 1.42, cx, deck, 0, C.wood);
      k.box(L.paint, 1.3, 0.7, 0.04, cx, deck + 0.42, -0.65, cx < 0 ? C.green : C.yellow);
    }
    k.box(L.paint, 0.04, 0.7, 1.3, -2.65, 1.92, 0, C.orange);
    k.box(L.paint, 1.7, 0.05, 1.05, -2, 2.88, 0.38, C.red, 0.62);
    k.box(L.paint, 1.7, 0.05, 1.05, -2, 2.88, -0.38, C.red, -0.62);
    k.box(L.paint, 1.6, 0.05, 1.6, 1.8, 2.33, 0, C.blue);
    // The rope bridge between the decks.
    for (const z of [-0.5, 0.5]) {
      k.bar(L.rope, [-1.35, 2.1, z], [1.15, 1.6, z], 0.02);
      k.bar(L.rope, [-1.35, 1.5, z], [1.15, 1.0, z], 0.02);
    }
    for (let i = 0; i <= 8; i++) {
      const f = i / 8, x = -1.3 + f * 2.4, y = 1.5 - f * 0.5;
      k.box(L.wood, 0.1, 0.04, 1.0, x, y, 0, C.wood);
      k.bar(L.rope, [x, y, -0.5], [x, y + 0.6, -0.5], 0.012);
      k.bar(L.rope, [x, y, 0.5], [x, y + 0.6, 0.5], 0.012);
    }
    // The slide, from the high deck into the area.
    const sl = Math.hypot(1.25, 2.6), a = Math.atan2(1.25, 2.6);
    k.box(L.steel, 0.5, 0.03, sl, -2, 0.87, 2.0, C.white, a);
    for (const sx of [-0.26, 0.26]) k.box(L.steel, 0.03, 0.22, sl, -2 + sx, 0.97, 2.0, C.white, a);
    k.box(L.steel, 0.5, 0.03, 0.5, -2, 0.25, 3.5, C.white);
    k.box(L.paint, 0.6, 0.5, 0.05, -2, 1.75, 0.66, C.green);
    // The ladder up the west side.
    for (const z of [-0.3, 0.3]) k.bar(L.wood, [-2.85, 0, z], [-2.7, 1.5, z], 0.04, C.wood);
    for (let i = 1; i <= 4; i++) k.bar(L.steel, [-2.85 + i * 0.03, i * 0.3, -0.3], [-2.85 + i * 0.03, i * 0.3, 0.3], 0.02);
    // The climbing wall up the east side, its holds.
    k.box(L.paint, 0.05, 1.2, 1.2, 2.72, 0.55, 0, C.blue, 0, 0, 0.35);
    const holds = [C.yellow, C.red, C.green, C.orange];
    for (let i = 0; i < 9; i++) {
      const y = 0.15 + (i % 3) * 0.35 + 0.05, z = -0.45 + Math.floor(i / 3) * 0.45 + (i % 2) * 0.1;
      k.ball(L.paint, 0.05, 2.95 - y * 0.36, y, z, holds[i % 4]);
    }
    k.solid(-2.8, 2.7, -0.7, 0.7);
  };

  // Rope pyramid (2-12): a steel mast, ropes from its top to a ring of
  // anchors, rope rings and diagonals between them.
  const ropePyramid = (k) => {
    const H = 4.6, R = 3.3, N = 8, a0 = Math.PI / N;
    k.pad(8.4, 8.4, 0, 0, 0x8a5a48, true);
    k.cyl(L.steel, 0.06, 0.08, H, 0, H / 2, 0, C.white, 12);
    const top = [0, H - 0.12, 0];
    const node = (i, y) => {
      const a = a0 + (i / N) * Math.PI * 2, f = (H - 0.12 - y) / (H - 0.27);
      return [Math.cos(a) * R * f, y, Math.sin(a) * R * f];
    };
    for (let i = 0; i < N; i++) {
      const an = node(i, 0.15);
      k.bar(L.rope, top, an, 0.022, C.red);
      k.cyl(L.steel, 0.05, 0.05, 0.3, an[0], 0.15, an[2], C.white, 8);
      k.bar(L.steel, an, node(i + 1, 0.15), 0.035);
    }
    const ys = [0.15, 1.0, 1.85, 2.7, 3.5];
    for (let r = 1; r < ys.length; r++) {
      for (let i = 0; i < N; i++) {
        k.bar(L.rope, node(i, ys[r]), node(i + 1, ys[r]), 0.016, C.red);
        k.bar(L.rope, node(i, ys[r - 1]), node(i + 1, ys[r]), 0.014, C.red);
        k.ball(L.steel, 0.035, ...node(i, ys[r]), C.white);
      }
    }
    k.ball(L.steel, 0.1, 0, H, 0, C.white);
    k.solid(-0.5, 0.5, -0.5, 0.5);
  };

  // Balance circuit: stumps, a beam, a rope traverse (the big one), discs
  // on springs.
  const balance = (k, big) => {
    const s = big ? 1 : 0.72;
    k.pad(8.6 * s, 2.8 * s, 0.2 * s, 0, big ? 0x56708a : 0x6a7a5a);
    for (let j = 0; j < 5; j++) k.cyl(L.wood, 0.16 * s, 0.17 * s, (0.22 + 0.08 * (j % 3)) * s, (-3.4 + j * 0.55) * s, (0.11 + 0.04 * (j % 3)) * s, j % 2 ? 0.25 * s : -0.25 * s, C.wood, 9);
    k.box(L.wood, 2.2 * s, 0.12, 0.14, -0.4 * s, 0.33 * s, 0, C.wood, 0, 0.2);
    for (const x of [-1.3, 0.5]) k.box(L.wood, 0.12, 0.33 * s, 0.12, x * s, 0.165 * s, (x < 0 ? 0.18 : -0.18) * s, C.wood);
    if (big) {
      for (const x of [0.9, 2.8]) k.cyl(L.wood, 0.07, 0.08, 1.75, x, 0.875, 0, C.wood, 8);
      k.bar(L.rope, [0.9, 0.35, 0], [2.8, 0.35, 0], 0.03, C.blue);
      k.bar(L.rope, [0.9, 1.6, 0], [2.8, 1.6, 0], 0.025, C.blue);
    }
    for (let j = 0; j < 3; j++) {
      const x = (big ? 3.3 : 1.1) * s + j * 0.6 * s, z = (j % 2 ? 0.2 : -0.2) * s;
      k.cyl(L.paint, 0.22 * s, 0.22 * s, 0.05, x, 0.28, z, [C.orange, C.yellow, C.green][j], 14);
      k.cyl(L.steel, 0.06, 0.08, 0.25, x, 0.13, z, C.white, 8);
    }
  };

  // A small tower (2-8): a low deck under a roof, a short slide, a ramp.
  const smallTower = (k) => {
    k.pad(5.6, 3.6, 0.2, 0.2, 0x8a5a48);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(L.wood, 0.1, 2.1, 0.1, sx * 0.55, 1.05, sz * 0.55, C.wood);
    k.box(L.wood, 1.2, 0.07, 1.2, 0, 0.9, 0, C.wood);
    k.box(L.paint, 1.3, 0.05, 0.85, 0, 2.05, 0.3, C.yellow, 0.55);
    k.box(L.paint, 1.3, 0.05, 0.85, 0, 2.05, -0.3, C.yellow, -0.55);
    k.box(L.paint, 1.1, 0.55, 0.04, 0, 1.25, -0.55, C.green);
    k.box(L.paint, 0.04, 0.55, 1.1, -0.55, 1.25, 0, C.blue);
    const sl = Math.hypot(0.7, 1.7), a = Math.atan2(0.7, 1.7);
    k.box(L.paint, sl, 0.03, 0.45, 1.4, 0.55, 0, C.red, 0, 0, -a);
    for (const sz of [-0.24, 0.24]) k.box(L.paint, sl, 0.18, 0.03, 1.4, 0.64, sz, C.red, 0, 0, -a);
    const rl = Math.hypot(0.9, 1.6), ra = Math.atan2(0.9, 1.6);
    k.box(L.wood, 0.6, 0.05, rl, 0, 0.45, 1.35, C.wood, ra);
    for (let i = 1; i < 5; i++) k.box(L.wood, 0.6, 0.04, 0.04, 0, 0.9 - i * 0.18 + 0.04, 0.55 + i * 0.32, C.wood);
    k.solid(-0.6, 0.6, -0.6, 0.6);
  };

  // Spring riders: a seat on a coil spring (a bike-like body or a flat
  // star-shaped seat).
  const springRider = (k, star) => {
    k.pad(2.6, 2.6, 0, 0, 0x6a7a5a, true);
    k.cyl(L.steel, 0.25, 0.25, 0.03, 0, 0.015, 0, C.white, 12);
    k.spring(0, 0, 0.42);
    if (star) {
      k.cyl(L.paint, 0.42, 0.42, 0.1, 0, 0.55, 0, C.yellow, 5);
      k.bar(L.steel, [-0.15, 0.6, 0], [-0.15, 0.95, 0], 0.025);
      k.bar(L.steel, [-0.15, 0.95, -0.18], [-0.15, 0.95, 0.18], 0.025);
    } else {
      k.geo(L.paint, new THREE.CapsuleGeometry(0.15, 0.45, 4, 10), C.blue, 0, 0.62, 0, 0, 0, Math.PI / 2);
      k.ball(L.paint, 0.15, 0.34, 0.74, 0, C.blue);
      k.box(L.paint, 0.3, 0.06, 0.24, -0.12, 0.78, 0, C.red);
      k.bar(L.steel, [0.4, 0.75, 0], [0.42, 1.0, 0], 0.025);
      k.bar(L.steel, [0.42, 1.0, -0.2], [0.42, 1.0, 0.2], 0.025);
      for (const z of [-0.18, 0.18]) k.bar(L.steel, [0.05, 0.42, z], [0.25, 0.42, z], 0.02);
    }
  };

  // Spring seesaw for two (balance duo).
  const seesawDuo = (k) => {
    k.pad(3.4, 1.8, 0, 0, 0x56708a);
    k.cyl(L.steel, 0.25, 0.25, 0.03, 0, 0.015, 0, C.white, 12);
    k.spring(0, 0, 0.36);
    k.box(L.paint, 2.3, 0.1, 0.16, 0, 0.48, 0, C.green);
    for (const sx of [-1, 1]) {
      k.box(L.paint, 0.32, 0.06, 0.32, sx * 0.9, 0.56, 0, C.orange);
      k.bar(L.steel, [sx * 0.62, 0.53, 0], [sx * 0.62, 0.85, 0], 0.025);
      k.bar(L.steel, [sx * 0.62, 0.85, -0.16], [sx * 0.62, 0.85, 0.16], 0.025);
    }
  };

  for (const o of play.items) {
    const n = (o.name || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(), k = item(o);
    if (/grimpe/.test(n)) climbFrame(k);
    else if (/cordage/.test(n)) ropePyramid(k);
    else if (/equilibre/.test(n)) balance(k, /4-12/.test(n));
    else if (/duo/.test(n)) seesawDuo(k);
    else if (/ressort/.test(n)) springRider(k, /2ans/.test(n));
    else if (!n) smallTower(k);
  }

  // The information panels by the south gates.
  for (const o of play.panels || []) {
    // Just outside the fence, facing the square's south side.
    const k = item(o);
    for (const x of [-0.42, 0.42]) k.box(L.fence, 0.06, 1.62, 0.06, x, 0.81, 0.4, C.white);
    k.box(L.fence, 0.94, 0.5, 0.03, 0, 1.35, 0.4, C.white);
    const mat = new THREE.MeshStandardMaterial({ map: makeSignTexture(o.name, '#2e4a3a', '#f3f1ec', 512, 256, 'bold 44px system-ui, sans-serif'), roughness: 0.6 });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.45), mat);
    const q = k.at(0, 0.42);
    sign.position.set(q.x, 1.35, q.z);
    sign.rotation.y = ang;
    group.add(sign);
  }

  for (const [key, list] of Object.entries(L)) {
    if (!list.length) continue;
    const mesh = new THREE.Mesh(mergeGeometries(list), M[key]);
    mesh.castShadow = key !== 'pad';
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  world.scene.add(group);
  return { group };
}
