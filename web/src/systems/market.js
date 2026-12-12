// The Saint-Antoine – Célestins market (Ville de Lyon): every morning but
// Monday the food market runs along the quai Saint-Antoine, Tuesday to
// Thursday 6 h – 13 h, Friday and Saturday to 13 h 30, Sunday to 14 h;
// on Monday the same quay holds the market of manufactured goods
// (6 h – 13 h 30). Here: a row of stalls on the river side of the quay,
// between the promenade and the plane trees, their striped awnings over
// crates of fruit, vegetables, cheese, fish on ice, flowers and bread;
// stallholders crying their prices, shoppers queueing along the tables
// and going off with a bag. The player can buy (E), hold a stallholder up
// (the till), or drive through a stall, which comes down in a shower of
// produce.

import * as THREE from 'three';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { T, Grid } from '../world/grid.js';
import { dist, rand, makeRng, dampAngle, clamp } from '../util.js';

// One material for everything: each stall is one mesh of vertex-coloured
// parts (no texture, one draw).
export const MARKET_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 });

// Where the market stands: the quay's river side between z −160 and −82.
const Z0 = -170, Z1 = -93, PITCH = 4.2, HALF = 1.5;
const CENTRE = { x: -290, z: -121 };

// Opening hours by game weekday (Monday = 0): [open, close].
const HOURS = [[6, 13.5], [6, 13], [6, 13], [6, 13], [6, 13.5], [6, 13.5], [6, 14]];
const SETUP = 0.6, PACK = 0.7; // hours of setting up before, packing after

// What a stall sells, what the player gets for it.
const FOOD = ['fruit', 'veg', 'cheese', 'flowers', 'fruit', 'bread', 'veg', 'fish', 'spice', 'fruit', 'cheese', 'veg'];
const GOODS = ['clothes', 'clothes', 'bags', 'kitchen', 'clothes', 'bags'];
const SALE = {
  fruit: ['un sac de clémentines', 4, 12], veg: ['des légumes pour la semaine', 6, 8], cheese: ['un saint-marcellin', 5, 10],
  fish: ['deux filets de truite', 9, 10], flowers: ['un bouquet de renoncules', 8, 0], bread: ['une couronne lyonnaise', 3, 12],
  spice: ['une barquette d’olives', 4, 6], clothes: ['un pull en laine', 15, 0], bags: ['un cabas', 10, 0], kitchen: ['un torchon brodé', 5, 0],
};
const AWNINGS = [[0xb8231c, 0xf0ece2], [0x1f4e8c, 0xf0ece2], [0x2e7a3a, 0xf0ece2], [0xd8a52a, 0xf0ece2], [0x9a2a4a, 0xe8e2d4], [0x3a5a2a, 0x3a5a2a], [0xd8d2c0, 0xd8d2c0], [0x24486a, 0xd8d2c0]];
const CLOTH = [0x2e5a2e, 0xe8e4da, 0x7a1e1e, 0x1e3a5a, 0x3a3a3a, 0xc8b490];
const BAGS = [0xb08a5a, 0xf2f0ea, 0x8a6a3a, 0x3a6a3a, 0x2a4a7a];

// --- Geometry: parts from a few templates, transformed and coloured.
let TPL = null;
function templates() {
  if (TPL) return TPL;
  const ball = new THREE.IcosahedronGeometry(1, 0);
  // (round shading on the low-poly ball: the normal is the direction out)
  const bp = ball.attributes.position, bn = ball.attributes.normal;
  for (let i = 0; i < bp.count; i++) { const x = bp.getX(i), y = bp.getY(i), z = bp.getZ(i), l = Math.hypot(x, y, z); bn.setXYZ(i, x / l, y / l, z / l); }
  TPL = {
    box: new THREE.BoxGeometry(1, 1, 1).toNonIndexed(),
    ball,
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10).toNonIndexed(),
    cone: new THREE.ConeGeometry(1, 1, 8).toNonIndexed(),
  };
  return TPL;
}
const _m = new THREE.Matrix4(), _n = new THREE.Matrix3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

class Parts {
  constructor(rng) { this.p = []; this.n = []; this.c = []; this.rng = rng; }
  add(kind, x, y, z, sx, sy, sz, col, rx = 0, ry = 0, rz = 0, jit = 0.06) {
    const t = templates()[kind], P = t.attributes.position.array, N = t.attributes.normal.array;
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    _n.getNormalMatrix(_m);
    const e = _m.elements, ne = _n.elements;
    _c.setHex(col);
    let r = _c.r, gg = _c.g, bb = _c.b;
    if (jit) { const k = 1 + (this.rng() - 0.5) * 2 * jit; r *= k; gg *= k; bb *= k; }
    const p = this.p, n = this.n, c = this.c;
    const e0 = e[0], e1 = e[1], e2 = e[2], e4 = e[4], e5 = e[5], e6 = e[6], e8 = e[8], e9 = e[9], e10 = e[10], e12 = e[12], e13 = e[13], e14 = e[14];
    const n0 = ne[0], n1 = ne[1], n2 = ne[2], n3 = ne[3], n4 = ne[4], n5 = ne[5], n6 = ne[6], n7 = ne[7], n8 = ne[8];
    let j = p.length;
    for (let i = 0; i < P.length; i += 3, j += 3) {
      const px = P[i], py = P[i + 1], pz = P[i + 2];
      p[j] = e0 * px + e4 * py + e8 * pz + e12; p[j + 1] = e1 * px + e5 * py + e9 * pz + e13; p[j + 2] = e2 * px + e6 * py + e10 * pz + e14;
      const nx = N[i], ny = N[i + 1], nz = N[i + 2];
      const ox = n0 * nx + n3 * ny + n6 * nz, oy = n1 * nx + n4 * ny + n7 * nz, oz = n2 * nx + n5 * ny + n8 * nz;
      const l = 1 / (Math.sqrt(ox * ox + oy * oy + oz * oz) || 1);
      n[j] = ox * l; n[j + 1] = oy * l; n[j + 2] = oz * l;
      c[j] = r; c[j + 1] = gg; c[j + 2] = bb;
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.p), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.n), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3));
    g.computeBoundingSphere();
    return g;
  }
}

// A warm-up copy (same material, same attributes).
export function marketWarmMesh() {
  const P = new Parts(rand);
  P.add('box', 0, 0, 0, 0.1, 0.1, 0.1, 0x888888);
  return new THREE.Mesh(P.geometry(), MARKET_MAT);
}

// Produce in a crate at (x, z) on the table (top at y), tilted to the front.
function crate(P, x, y, z, col, r, n = 3, wood = 0x9a7a4a) {
  const R = P.rng, tilt = 0.22;
  P.add('box', x, y + 0.06, z, 0.5, 0.12, 0.4, wood, tilt);
  P.add('box', x, y + 0.11, z, 0.46, 0.04, 0.36, col, tilt, 0, 0, 0.12);
  const cy = Math.cos(tilt), sy = Math.sin(tilt);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const lx = (i - (n - 1) / 2) * (0.42 / n), lz = (j - (n - 1) / 2) * (0.32 / n);
    P.add('ball', x + lx + (R() - 0.5) * 0.02, y + 0.13 + r * 0.8 - lz * sy, z + lz * cy, r, r * 0.92, r, col, R() * 3, R() * 3, 0, 0.14);
  }
}

function stallParts(S, wrecked, dir) {
  const R = makeRng(S.seed), P = new Parts(R);
  const aw = AWNINGS[S.seed % AWNINGS.length], cloth = CLOTH[(S.seed >> 3) % CLOTH.length];
  if (!wrecked) {
    // Trestle table and its cloth hanging to the ground at the front.
    P.add('box', 0, 0.8, 0, 3.0, 0.04, 1.1, cloth);
    P.add('box', 0, 0.41, 0.56, 3.0, 0.76, 0.02, cloth);
    for (const sx of [-1.3, 1.3]) for (const sz of [-0.45, 0.45]) P.add('box', sx, 0.39, sz, 0.04, 0.78, 0.04, 0x6a6a6a);
    // The frame and the striped awning, higher at the back.
    for (const sx of [-HALF, HALF]) { P.add('box', sx, 1.2, -1.25, 0.04, 2.4, 0.04, 0x8a8a8a); P.add('box', sx, 1.05, 0.75, 0.04, 2.1, 0.04, 0x8a8a8a); }
    const len = Math.hypot(2.3, 0.35), ax = Math.atan2(0.35, 2.3);
    const stripes = 8;
    for (let i = 0; i < stripes; i++) P.add('box', -HALF + (i + 0.5) * (3.1 / stripes) - 0.05, 2.25, -0.25, 3.1 / stripes, 0.015, len, i & 1 ? aw[1] : aw[0], ax, 0, 0, 0.03);
    for (let i = 0; i < stripes; i++) P.add('box', -HALF + (i + 0.5) * (3.1 / stripes) - 0.05, 1.98, 0.92, 3.1 / stripes, 0.2, 0.012, i & 1 ? aw[1] : aw[0], 0, 0, 0, 0.03);
    // Spare crates behind, where the stallholder stands.
    for (let i = 0; i < 3; i++) P.add('box', (R() < 0.5 ? -1 : 1) * R.range(0.8, 1.2), 0.15 + i * 0.3 * (R() < 0.5 ? 1 : 0), -1.6, 0.5, 0.3, 0.4, R() < 0.5 ? 0x9a7a4a : 0x2e6a3a, 0, R.range(-0.2, 0.2));
  }
  // What it sells.
  const goods = S.kind, top = 0.82;
  const items = [];
  const put = (fn) => items.push(fn);
  const cols = [];
  if (goods === 'fruit' || goods === 'veg') {
    const pal = goods === 'fruit'
      ? [[0xf08a1c, 0.042], [0xb8231c, 0.04], [0x8cbf3a, 0.04], [0xc9b84a, 0.042], [0xf2d43a, 0.038], [0x7a5a32, 0.032], [0xf5a023, 0.034], [0x5a1a3a, 0.022]]
      : [[0xd0261c, 0.038], [0x6fa23a, 0.09], [0xe07a1c, 0.03], [0xb59a6a, 0.04], [0x2e5a1e, 0.035], [0x3a1a3a, 0.045], [0xc08a4a, 0.04], [0xeee8d8, 0.08]];
    for (let i = 0; i < 10; i++) {
      const [c, r] = pal[(i + S.seed) % pal.length];
      cols.push(c);
      put(() => crate(P, -1.2 + (i % 5) * 0.6, top, i < 5 ? 0.2 : -0.24, c, r, r > 0.07 ? 2 : 3));
    }
  } else if (goods === 'cheese') {
    const c = [0xe8c66a, 0xf2e2b0, 0xc9a050, 0xd8d8c8, 0xf4f0e2];
    for (let i = 0; i < 6; i++) { cols.push(c[i % 5]); put(() => { const x = -1.2 + i * 0.48; P.add('box', x, top + 0.015, 0.1, 0.42, 0.03, 0.42, 0x9a7a4a); P.add('cyl', x, top + 0.07, 0.1, 0.17, 0.08, 0.17, c[i % 5]); P.add('box', x + 0.1, top + 0.07, 0.1, 0.14, 0.078, 0.02, 0xf6f0d8); }); }
    for (let i = 0; i < 14; i++) put(() => P.add('cyl', -1.3 + (i % 7) * 0.4, top + 0.025, -0.3 + Math.floor(i / 7) * 0.13, 0.04, 0.05, 0.04, i % 3 ? 0xf6f2e8 : 0xd8c890));
  } else if (goods === 'fish') {
    put(() => P.add('box', 0, top + 0.06, 0, 2.8, 0.12, 0.95, 0xe2eef2, 0.2, 0, 0, 0.02));
    for (let i = 0; i < 16; i++) { cols.push(0x9aa4ac); put(() => P.add('ball', -1.25 + (i % 8) * 0.36, top + 0.15 - (Math.floor(i / 8) - 0.5) * 0.1, 0.25 - Math.floor(i / 8) * 0.4, 0.17, 0.03, 0.05, i % 5 === 0 ? 0xe8806a : 0x9aa4ac, 0, 0.3, 0, 0.1)); }
    for (let i = 0; i < 8; i++) put(() => P.add('ball', -1.2 + i * 0.34, top + 0.16, 0.0, 0.03, 0.03, 0.03, 0xf2d43a));
  } else if (goods === 'flowers') {
    const c = [0xd02040, 0xf2d43a, 0xf6f2ee, 0xe878a8, 0x7a3aa8, 0xf08a1c];
    for (let i = 0; i < 12; i++) {
      cols.push(c[i % 6]);
      put(() => {
        const x = -1.3 + (i % 6) * 0.52, z = i < 6 ? 0.25 : -0.2, y = i < 6 ? top : top + 0.08;
        P.add('cyl', x, y + 0.13, z, 0.11, 0.26, 0.11, 0x2e4a2e);
        for (let k = 0; k < 7; k++) P.add('ball', x + R.range(-0.1, 0.1), y + R.range(0.33, 0.48), z + R.range(-0.1, 0.1), 0.045, 0.04, 0.045, c[(i + (k > 4 ? 1 : 0)) % 6], 0, 0, 0, 0.15);
        P.add('box', x, y + 0.29, z, 0.16, 0.08, 0.16, 0x3a6a2a);
      });
    }
  } else if (goods === 'bread') {
    for (let i = 0; i < 12; i++) { cols.push(0xb87a3a); put(() => P.add('ball', -1.25 + (i % 6) * 0.5, top + 0.06, i < 6 ? 0.25 : -0.05, 0.14, 0.07, 0.09, i % 3 ? 0xb87a3a : 0x8a5228, 0, R.range(-0.3, 0.3))); }
    for (let i = 0; i < 9; i++) put(() => P.add('cyl', 0.9 + (i % 3) * 0.08, top + 0.35, -0.38 + Math.floor(i / 3) * 0.06, 0.025, 0.7, 0.025, 0xc89050, R.range(-0.25, 0.25), 0, R.range(-0.2, 0.2)));
    put(() => P.add('cyl', 1.0, top + 0.12, -0.32, 0.17, 0.24, 0.17, 0x7a5a32));
  } else if (goods === 'spice') {
    const c = [0x3a4a1a, 0x5a2a2a, 0xc8302a, 0xe0a01a, 0x8a5a2a, 0x6a8a2a, 0xd86a1a, 0x4a2a1a];
    for (let i = 0; i < 12; i++) { cols.push(c[i % 8]); put(() => { const x = -1.25 + (i % 6) * 0.5, z = i < 6 ? 0.2 : -0.22; P.add('cyl', x, top + 0.05, z, 0.17, 0.1, 0.17, 0xc8b490); if (i % 2) P.add('cone', x, top + 0.17, z, 0.15, 0.16, 0.15, c[i % 8]); else for (let k = 0; k < 6; k++) P.add('ball', x + R.range(-0.09, 0.09), top + 0.12, z + R.range(-0.09, 0.09), 0.035, 0.03, 0.035, c[i % 8]); }); }
  } else if (goods === 'clothes') {
    const c = [0x2a3a5a, 0x8a1e2a, 0x3a3a3a, 0xc8b490, 0x5a6a3a, 0xe8e4da, 0x6a4a8a];
    for (let i = 0; i < 10; i++) { cols.push(c[i % 7]); put(() => { const x = -1.2 + (i % 5) * 0.6, z = i < 5 ? 0.22 : -0.22; for (let k = 0; k < 4; k++) P.add('box', x, top + 0.02 + k * 0.035, z, 0.42, 0.033, 0.32, c[(i + k) % 7], 0, R.range(-0.1, 0.1)); }); }
    if (!wrecked) {
      // A rail of hanging clothes at the side.
      put(() => { P.add('box', 0, 1.75, -0.95, 2.9, 0.03, 0.03, 0x8a8a8a); for (let k = 0; k < 12; k++) P.add('box', -1.3 + k * 0.23, 1.35, -0.95, 0.04, 0.72, 0.42, c[(k * 3) % 7], 0, 1.5708 + R.range(-0.15, 0.15)); });
    }
  } else if (goods === 'bags') {
    const c = [0x5a3a22, 0x161616, 0x8a2a1e, 0xc8a06a, 0x2a2a4a, 0x7a6a5a];
    for (let i = 0; i < 12; i++) { cols.push(c[i % 6]); put(() => { const x = -1.25 + (i % 6) * 0.5, z = i < 6 ? 0.2 : -0.2; P.add('box', x, top + 0.13, z, 0.34, 0.26, 0.12, c[i % 6], 0, R.range(-0.2, 0.2)); P.add('box', x, top + 0.3, z, 0.18, 0.05, 0.015, c[(i + 2) % 6]); }); }
  } else {
    const c = [0xe8e4da, 0x2e5a8a, 0xc8302a, 0xd8c890, 0x5a8a5a, 0x8a6a4a];
    for (let i = 0; i < 12; i++) { cols.push(c[i % 6]); put(() => { const x = -1.25 + (i % 6) * 0.5, z = i < 6 ? 0.2 : -0.2; if (i % 3 === 0) P.add('cyl', x, top + 0.09, z, 0.12, 0.18, 0.12, c[i % 6]); else for (let k = 0; k < 5; k++) P.add('box', x, top + 0.012 + k * 0.022, z, 0.36, 0.02, 0.26, c[(i + k) % 6]); }); }
  }
  S.colors = cols.length ? cols : [0x9a7a4a];
  if (!wrecked) {
    for (const f of items) f();
    // Price cards on sticks, and the scales.
    for (let i = 0; i < 5; i++) P.add('box', -1.2 + i * 0.6, top + 0.3, 0.38, 0.1, 0.07, 0.005, 0xf6f4ee, -0.3, 0, 0, 0.02);
    if (goods !== 'flowers' && goods !== 'clothes' && goods !== 'bags' && goods !== 'kitchen') { P.add('box', 1.15, top + 0.05, -0.38, 0.22, 0.1, 0.2, 0xe8e4e0); P.add('cyl', 1.15, top + 0.12, -0.38, 0.12, 0.012, 0.12, 0xb8bcc0); }
    return P;
  }
  // Down: the table on its side, poles across, the awning on the heap,
  // crates and produce strewn the way the car went (local dir).
  const dx = dir ? dir.x : 0, dz = dir ? dir.z : -1;
  P.add('box', dx * 0.6, 0.3, dz * 0.6, 3.0, 0.04, 1.1, cloth, 0.9 + R.range(-0.2, 0.2), R.range(-0.3, 0.3), R.range(-0.25, 0.25));
  P.add('box', dx * 0.4, 0.05, dz * 0.4, 3.0, 0.02, 0.76, cloth, 0, R.range(-0.4, 0.4));
  for (let i = 0; i < 4; i++) P.add('box', R.range(-1.6, 1.6) + dx, 0.03, R.range(-1.2, 0.8) + dz, 0.04, 0.04, R.range(1.8, 2.3), 0x8a8a8a, 0, R.range(-1.5, 1.5));
  const stripes = 8, sl = R.range(0.5, 0.9);
  for (let i = 0; i < stripes; i++) P.add('box', -HALF + (i + 0.5) * (3.1 / stripes) + dx * 1.2, 0.45 + i * 0.02, dz * 1.2 - 0.3, 3.1 / stripes, 0.015, 2.2, i & 1 ? aw[1] : aw[0], sl, 0, R.range(-0.08, 0.08), 0.03);
  for (let i = 0; i < 9; i++) P.add('box', R.range(-2, 2) + dx * R.range(0.5, 2.5), 0.07, R.range(-1.5, 1.5) + dz * R.range(0.5, 2.5), 0.5, 0.12, 0.4, R() < 0.6 ? 0x9a7a4a : 0x2e6a3a, R.range(-0.3, 0.3), R() * 6, R() < 0.3 ? 1.6 : 0);
  for (let i = 0; i < 70; i++) {
    const c = S.colors[i % S.colors.length], r = R.range(0.03, 0.06), a = R() * 6.283, d = R.range(0, 3.5);
    P.add('ball', Math.sin(a) * d + dx * d * 0.6, r * 0.8, Math.cos(a) * d + dz * d * 0.6, r, r * 0.9, r, c, R() * 3, R() * 3, 0, 0.15);
  }
  return P;
}

// --- People.
function vendorBrain(p, dt) {
  const g = p.game, V = p.vend, S = V.stall, pl = g.player;
  if (V.fled) return;
  if (p.state === 'hands' && !V.robbed && !S.wrecked) {
    // Held up: hands up, then the till.
    p.speed = 0; p.anim = 'hands';
    p.heading = p.vh = dampAngle(p.heading, Math.atan2(pl.x - p.x, pl.z - p.z), 6, dt);
    if (dist(p.x, p.z, pl.x, pl.z) < 9) V.heldT += dt;
    if (V.heldT > 1.6) {
      V.robbed = true;
      const d = dist(p.x, p.z, pl.x, pl.z) || 1, k = Math.min(1.2, d * 0.5);
      const sun = g.sky.weekday === 6 || g.sky.weekday === 5;
      g.pickups.dropCash(p.x + (pl.x - p.x) / d * k, p.z + (pl.z - p.z) / d * k, rand.int(sun ? 90 : 50, sun ? 320 : 200));
      if (g.speech) g.speech.say(p, 'marketRobbed', { force: true });
      g.police.crime(2, p.x, p.z, 'robbery');
      g.stats.stallsRobbed = (g.stats.stallsRobbed || 0) + 1;
      g.market.flee(p, pl.x, pl.z);
    }
    return;
  }
  if (V.scared || S.wrecked || p.dead || p.rag || p.fly) { g.market.flee(p, V.tx ?? p.x, V.tz ?? p.z); return; }
  p.speed = 0; p.x = V.x; p.z = V.z;
  p.heading = p.vh = dampAngle(p.heading, S.h, 5, dt);
  V.idleT -= dt;
  if (V.giveT > 0) { V.giveT -= dt; p.anim = 'shake'; }
  else if (V.callT > 0) { V.callT -= dt; p.anim = 'hail'; }
  else if (V.serving) p.anim = V.idleT % 4 < 2.2 ? 'talk' : 'work';
  else if (g.market.phase !== 'open') p.anim = 'work';
  else { if (V.idleT <= 0) { V.idleT = rand.range(4, 9); V.pose = rand.pick(['work', 'work', 'idle', 'look']); } p.anim = V.pose; }
}

// A shopper: a few stalls in a row, a place along the table, served, a
// bag, the next stall.
function shopperBrain(q, dt) {
  const g = q.game, M = g.market, b = q.mk;
  if (!b || M.phase !== 'open' || (b.t += dt) > 240) { M.releaseShopper(q); return; }
  let S = M.stalls[b.list[b.i]];
  while (S && (!S.vendor || S.vendor.vend.fled || S.wrecked)) { M.leaveQueue(q, S); b.i++; S = M.stalls[b.list[b.i]]; }
  if (!S) { M.releaseShopper(q, true); return; }
  if (S.queue.indexOf(q) < 0) S.queue.push(q);
  const i = S.queue.indexOf(q), V = S.vendor.vend;
  // Along the table side by side; a fourth waits behind.
  const lat = i < 3 ? [0.15, -0.85, 1.05][i] : 0.1, back = i < 3 ? 0.62 : 1.5;
  const tx = S.fx + S.nx * back + S.nz * lat, tz = S.fz + S.nz * back - S.nx * lat;
  const d = dist(q.x, q.z, tx, tz);
  if (d > 0.25 && !b.paid) {
    q.speed = 1.3; q.anim = 'walk';
    const want = Math.atan2(tx - q.x, tz - q.z);
    if (d < 3 && g.grid.clearPath(q.x, q.z, tx, tz, 0.25)) {
      q.heading = dampAngle(q.heading, want, 8, dt);
      const k = Math.min(1, 1.3 * dt / d);
      q.x += (tx - q.x) * k; q.z += (tz - q.z) * k; q.moved = true;
    } else {
      q.heading = dampAngle(q.heading, q.steerFree(want, true, 1.2), 8, dt);
      if (!q.move(dt, true)) q.heading = q.steerFree(q.heading + 1, true);
    }
    if ((b.stuckT = d > 0.25 && d >= (b.lastD ?? 99) - 0.002 ? (b.stuckT || 0) + dt : 0) > 6) { M.leaveQueue(q, S); b.i++; b.stuckT = 0; }
    b.lastD = d;
    return;
  }
  q.speed = 0;
  q.heading = dampAngle(q.heading, S.h + Math.PI, 6, dt);
  if (!b.paid) {
    b.lookT -= dt;
    if (b.lookT <= 0) { b.lookT = rand.range(1.5, 3.5); b.pose = rand() < 0.4 ? 'pick' : 'look'; }
    q.anim = V.serving === q ? 'talk' : b.pose;
    if (i === 0 && !V.serving && !V.giveT) { V.serving = q; b.serveT = rand.range(3, 6); if (g.speech && M.near(S, 20)) g.speech.say(S.vendor, 'marketServe', { cd: 6 }); }
    if (V.serving === q && (b.serveT -= dt) <= 0) {
      b.paid = true; V.serving = null; V.giveT = 0.9; b.goT = 0.9;
      M.sold++;
      if (!b.bag && !q.outfit.shopping && !q.outfit.handbag) { q.h.addCarry('handL', rand.pick(BAGS)); b.bag = true; }
    }
    return;
  }
  q.anim = 'shake';
  if ((b.goT -= dt) <= 0) { M.leaveQueue(q, S); b.i++; b.paid = false; b.lookT = 0; if (b.i >= b.list.length) M.releaseShopper(q, true); }
}

export class Market {
  constructor(game) {
    this.game = game;
    this.stalls = null; // the row's places, found once
    this.phase = 'closed';
    this.shoppers = [];
    this.sold = 0;
    this.buildT = 0; this.upT = 0; this.vendT = 0; this.shopT = 0; this.callT = 4; this.recruitT = 1; this.removeT = 0;
    this.box = null;
  }

  // The places along the quay: the table's front on the edge of the
  // grass, facing the promenade and the road, clear of trees and lamps.
  places() {
    if (this.stalls) return this.stalls;
    const g = this.game, G = g.grid, W = g.world, out = [];
    const edge = (z) => {
      let road = null;
      for (let x = -268; x > -335; x -= 0.25) {
        const t = G.type(x, z);
        if (t === T.ROAD) road = x;
        else if (road !== null && t === T.GRASS) return { road, grass: x };
        else if (road !== null && t !== T.OPEN) return null;
      }
      return null;
    };
    // The grass edge is a staircase of 1 m cells: a line fitted over 16 m
    // round each place gives the quay's true line.
    const pts = [];
    for (let z = Z0 - 8; z <= Z1 + 8; z += 1) { const e = edge(z); if (e && e.road - e.grass >= 3) pts.push([z, e.grass]); }
    let n = 0;
    for (let z = Z0; z <= Z1; z += PITCH) {
      let k = 0, sz = 0, sx = 0, szz = 0, szx = 0;
      for (const [pz, px] of pts) if (Math.abs(pz - z) <= 8) { k++; sz += pz; sx += px; szz += pz * pz; szx += pz * px; }
      if (k < 10 || !edge(z)) continue;
      const den = k * szz - sz * sz, b = den ? (k * szx - sz * sx) / den : 0, a = (sx - b * sz) / k;
      const gx = a + b * z, l = Math.hypot(1, b);
      // Facing out of the grass (towards the road), square to its line.
      const nx = 1 / l, nz = -b / l;
      const x = gx + 0.05 - nx * 0.55, cz = z - nz * 0.55;
      const vx = x - nx * 1.0, vz = cz - nz * 1.0;
      if (nearAny(W.trees, x, cz, 1.7) || nearAny(W.trees, vx, vz, 1.0) || nearAny(W.lamps, x, cz, 1.8) || nearAny(W.benches, x, cz, 2.2)) continue;
      let ok = true;
      for (let j = -1; j <= 1 && ok; j++) { const t = G.type(x + nz * j * 1.4, cz - nx * j * 1.4); if (t !== T.GRASS && t !== T.OPEN) ok = false; }
      if (!ok) continue;
      const h = Math.atan2(nx, nz);
      out.push({
        i: out.length, x, z: cz, h, nx, nz, fx: x + nx * 0.55, fz: cz + nz * 0.55,
        seed: (hashSeed(n++) >>> 0), kind: null, mesh: null, wrecked: false, vendor: null, queue: [], cells: null, took: false,
      });
    }
    this.stalls = out;
    if (out.length) {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (const s of out) { x0 = Math.min(x0, s.x); x1 = Math.max(x1, s.x); z0 = Math.min(z0, s.z); z1 = Math.max(z1, s.z); }
      this.box = { x0: x0 - 6, x1: x1 + 6, z0: z0 - 6, z1: z1 + 6 };
    }
    return out;
  }

  hours() {
    const sk = this.game.sky, wd = sk.weekday ?? 1;
    return HOURS[wd] || HOURS[1];
  }

  phaseNow() {
    const h = this.game.sky.time ?? 12, [o, c] = this.hours();
    if (h >= o && h < c) return 'open';
    if (h >= o - SETUP && h < o) return 'setup';
    if (h >= c && h < c + PACK) return 'pack';
    return 'closed';
  }

  near(S, r) { const pl = this.game.player; return Math.abs(S.x - pl.x) + Math.abs(S.z - pl.z) < r; }

  // --- Stalls.
  build(S) {
    S.kind = (this.game.sky.weekday ?? 1) === 0 ? GOODS[S.i % GOODS.length] : FOOD[S.i % FOOD.length];
    S.wrecked = false; S.took = false;
    const m = new THREE.Mesh(stallParts(S, false).geometry(), MARKET_MAT);
    m.position.set(S.x, 0, S.z); m.rotation.y = S.h;
    m.castShadow = true; m.receiveShadow = true;
    m.updateMatrix(); m.matrixAutoUpdate = false;
    this.game.scene.add(m);
    S.mesh = m;
    this.paint(S, true);
  }

  // The table is an obstacle on the grid (people walk round it).
  paint(S, on) {
    const G = this.game.grid;
    if (on) {
      S.cells = [];
      const cs = Math.cos(S.h), sn = Math.sin(S.h);
      for (let a = -1.55; a <= 1.56; a += 0.4) for (let b = -0.5; b <= 0.56; b += 0.35) {
        // local (a across, b forward) → world: across = (cos h, −sin h), forward = (sin h, cos h)
        const x = S.x + a * cs + b * sn, z = S.z - a * sn + b * cs;
        const ix = G.ix(x), iz = G.iz(z);
        if (!G.inside(ix, iz)) continue;
        const i = iz * G.w + ix, t = G.cells[i];
        if (Grid.blocks(t) || S.cells.some((c) => c[0] === i)) continue;
        S.cells.push([i, t]);
        G.cells[i] = T.OBST;
      }
    } else if (S.cells) {
      for (const [i, t] of S.cells) if (G.cells[i] === T.OBST) G.cells[i] = t;
      S.cells = null;
    }
    const B = this.game.bodies;
    if (B && B.dropStaticsAt) B.dropStaticsAt(S.x, S.z);
  }

  unbuild(S) {
    if (S.vendor) this.dropVendor(S);
    for (const q of S.queue.slice()) this.releaseShopper(q);
    S.queue.length = 0;
    if (S.mesh) { S.mesh.removeFromParent(); S.mesh.geometry.dispose(); S.mesh = null; }
    this.paint(S, false);
    S.wrecked = false;
  }

  // --- Stallholders.
  spawnVendor(S) {
    const g = this.game;
    const o = { ...randomOutfit(), handbag: null, shopping: null, bag: null, matchLook: true };
    o.sleeves = 'long'; o.legs = 'pants';
    if (rand() < 0.5) o.hat = rand.pick([0x2a2a2a, 0x3a4a5a, 0x5a2020, 0x4a3a28]);
    o.jacket = rand.pick([0x2b2b2b, 0x3a3226, 0x26303c, 0x2e4a2e, 0x5a2a1e]);
    const off = rand.range(-0.7, 0.7), cs = Math.cos(S.h), sn = Math.sin(S.h);
    const vx = S.x + off * cs - 1.0 * sn, vz = S.z - off * sn - 1.0 * cs;
    const p = new Ped(g, vx, vz, { outfit: o, persistent: true, name: 'Marchand' });
    p.heading = p.vh = S.h; p.brain = vendorBrain;
    p.vend = { stall: S, x: vx, z: vz, scared: false, fled: false, robbed: false, heldT: 0, serving: null, giveT: 0, callT: 0, idleT: 0, pose: 'work' };
    g.peds.list.push(p);
    S.vendor = p;
  }

  dropVendor(S) {
    const p = S.vendor;
    S.vendor = null;
    if (!p) return;
    if (p.vend && p.vend.fled) return; // (the one who ran is an ordinary passer-by now)
    if (!p.removed) { p.remove(); const i = this.game.peds.list.indexOf(p); if (i >= 0) this.game.peds.list.splice(i, 1); }
  }

  flee(p, x, z) {
    const V = p.vend;
    if (!V || V.fled) return;
    V.fled = true; V.serving = null;
    const S = V.stall;
    p.brain = null; p.persistent = false;
    if (!p.dead && !p.rag) { p.state = 'flee'; p.threat = { x, z }; p.timer = rand.range(8, 12); }
    for (const q of S.queue.slice()) this.releaseShopper(q);
  }

  // --- Shoppers.
  addShopper(q, from) {
    const S0 = from;
    const list = [S0.i];
    const step = rand() < 0.5 ? 1 : -1, n = rand.int(1, 3);
    for (let k = 1; k <= n; k++) { const j = S0.i + step * k * rand.int(1, 2); if (this.stalls[j]) list.push(j); }
    q.releaseActivity && q.releaseActivity();
    q.brain = shopperBrain;
    q.mk = { list, i: 0, t: 0, paid: false, serveT: 0, goT: 0, lookT: 0, pose: 'look', bag: false };
    this.shoppers.push(q);
  }

  leaveQueue(q, S) {
    if (!S) return;
    const i = S.queue.indexOf(q);
    if (i >= 0) S.queue.splice(i, 1);
    if (S.vendor && S.vendor.vend && S.vendor.vend.serving === q) S.vendor.vend.serving = null;
  }

  releaseShopper(q, done) {
    const b = q.mk;
    if (b) for (const j of b.list) this.leaveQueue(q, this.stalls[j]);
    const i = this.shoppers.indexOf(q);
    if (i >= 0) this.shoppers.splice(i, 1);
    if (q.brain === shopperBrain) {
      q.brain = null; q.mk = null;
      if (q.mkOwn) q.persistent = false;
      if (!q.dead && !q.rag && q.state !== 'flee') { q.state = 'wander'; q.timer = rand.range(2, 5); if (done) q.heading += rand.range(1.8, 2.6); }
    }
  }

  // Walkers near the stalls stop to shop now and then; more come along
  // the promenade (spawned out of sight) while the market is busy.
  recruit() {
    const g = this.game, B = this.box, max = g.gfx && g.gfx.quality === 'basse' ? 8 : 16;
    if (this.shoppers.length >= max) return;
    for (const q of g.peds.list) {
      if (q.dead || q.cop || q.inVehicle || q.persistent || q.brain || q.managed || q.state !== 'wander' || q.jogger) continue;
      if (q.x < B.x0 || q.x > B.x1 || q.z < B.z0 || q.z > B.z1) continue;
      if ((q.mkT || 0) > g.time) continue;
      q.mkT = g.time + 120;
      if (rand() > 0.45) continue;
      const S = this.nearestOpen(q.x, q.z, 14);
      if (S) { this.addShopper(q, S); return; }
    }
  }

  spawnShopper() {
    const g = this.game, pl = g.player, st = this.stalls;
    for (let k = 0; k < 6; k++) {
      const S = st[Math.floor(rand() * st.length)];
      if (!S.vendor || S.vendor.vend.fled || S.wrecked) continue;
      const x = S.fx + S.nx * rand.range(1.8, 3.2) + S.nz * rand.range(-1.5, 1.5), z = S.fz + S.nz * rand.range(1.8, 3.2) - S.nx * rand.range(-1.5, 1.5);
      const d = dist(x, z, pl.x, pl.z);
      if (d < 25 || (d < 70 && g.traffic.inView({ x, z }, d))) continue;
      if (g.grid.blocked(x, z) || g.grid.isRoad(x, z)) continue;
      const o = { ...randomOutfit(), shopping: null };
      const q = new Ped(g, x, z, { outfit: o, persistent: true });
      q.heading = q.vh = rand() * 6.28;
      q.mkOwn = true;
      g.peds.list.push(q);
      this.addShopper(q, S);
      return true;
    }
    return false;
  }

  nearestOpen(x, z, r) {
    let best = null, bd = r;
    for (const S of this.stalls) {
      if (!S.vendor || S.vendor.vend.fled || S.wrecked || S.queue.length >= 4) continue;
      const d = dist(x, z, S.fx, S.fz);
      if (d < bd) { bd = d; best = S; }
    }
    return best;
  }

  scare(x, z) {
    if (!this.stalls) return;
    for (const S of this.stalls) {
      if (dist(S.x, S.z, x, z) > 35) continue;
      if (S.vendor && S.vendor.vend && !S.vendor.vend.fled) { S.vendor.vend.scared = true; S.vendor.vend.tx = x; S.vendor.vend.tz = z; }
      for (const q of S.queue.slice()) { this.releaseShopper(q); if (!q.dead) { q.state = 'flee'; q.threat = { x, z }; q.timer = rand.range(5, 9); } }
    }
  }

  // A car through the stall: down it comes.
  wreck(S, v, fx, fz) {
    const g = this.game, sp = v.speed;
    S.wrecked = true;
    // (the car's way in the stall's own frame: across = (cos h, −sin h))
    const cs = Math.cos(S.h), sn = Math.sin(S.h);
    const dir = { x: fx * cs - fz * sn, z: fx * sn + fz * cs };
    const geo = stallParts(S, true, dir).geometry();
    S.mesh.geometry.dispose(); S.mesh.geometry = geo;
    this.paint(S, false);
    const E = g.effects;
    if (!E.frag) E.initDebris();
    const col = new THREE.Color();
    for (let i = 0; i < 22; i++) E.piece(E.frag, S.x, 0.9, S.z, fx, fz, v.vx * 0.4, v.vz * 0.4, Math.min(14, sp * 0.8), col.setHex(i < 6 ? 0x9a7a4a : S.colors[i % S.colors.length]), rand.range(0.04, 0.09), i < 6 ? 0.02 : 0);
    if (E.puff) for (let i = 0; i < 3; i++) E.puff(S.x + rand.range(-1, 1), 0.4, S.z + rand.range(-1, 1), fx * 0.6, 0.4, fz * 0.6, 0.6, 2.2, 1.4, 0.35);
    // The car: slowed, a dent in the nose.
    const k = clamp(1 - 3.5 / Math.max(sp, 0.1), 0.5, 0.85);
    const m = v.def.bus ? 11000 : v.def.van ? 2200 : 1400;
    if (!(v.dyn && g.bodies && g.bodies.dyn && g.bodies.dyn.push(v, -v.vx * (1 - k) * m, 0, -v.vz * (1 - k) * m, v.x + fx * v.halfL * 0.8, 0.5, v.z + fz * v.halfL * 0.8))) { v.vx *= k; v.vz *= k; }
    if (!v.def.bike) v.dent(v.x + fx * v.halfL, v.z + fz * v.halfL, Math.min(10, 3 + sp * 0.3), true);
    const dp = dist(S.x, S.z, g.player.x, g.player.z);
    if (dp < 80 && g.audio.ctx) {
      const q = 1 - dp / 80;
      g.audio.noiseBurst(0.45, 900, 0.55 * q);
      g.audio.noiseBurst(0.25, 2600, 0.3 * q, 1.5, 'bandpass');
      g.audio.tone(140, 0.35, 0.07 * q, 'triangle', 0, -40);
    }
    if (S.vendor && S.vendor.vend && !S.vendor.vend.fled) {
      if (g.speech) g.speech.say(S.vendor, 'marketWreck', { force: true });
      this.flee(S.vendor, v.x, v.z);
    }
    for (const q of S.queue.slice()) { this.releaseShopper(q); if (!q.dead) { q.state = 'flee'; q.threat = { x: v.x, z: v.z }; q.timer = rand.range(5, 9); } }
    if (v === g.player.vehicle) {
      g.cam.shake = Math.max(g.cam.shake || 0, 0.3);
      g.stats.stallsWrecked = (g.stats.stallsWrecked || 0) + 1;
      g.police.crime(1, S.x, S.z, 'vandalism');
    }
    g.events.emit('stallWrecked', S);
  }

  carHits() {
    const g = this.game, fast = g.peds.fast, B = this.box;
    if (!fast || !fast.length) return;
    for (let i = 0; i < fast.length; i++) {
      const v = fast[i];
      if (v.isBoat || v.isHeli || v.dead || v.removed) continue;
      if (v.x < B.x0 || v.x > B.x1 || v.z < B.z0 || v.z > B.z1) continue;
      const sp = v.speed;
      if (sp < 4.5) continue;
      const fx = Math.sin(v.heading), fz = Math.cos(v.heading);
      const reach = v.halfL + sp * 0.05 + 0.4, hw = v.halfW;
      for (const S of this.stalls) {
        if (!S.mesh || S.wrecked) continue;
        if (Math.abs(S.x - v.x) > 5 || Math.abs(S.z - v.z) > 5) continue;
        // The car's nose (and its middle) against the table, in the
        // stall's frame.
        const cs = Math.cos(S.h), sn = Math.sin(S.h);
        let hit = false;
        for (let k = 0; k <= 2 && !hit; k++) {
          const px = v.x + fx * reach * (k / 2) - S.x, pz = v.z + fz * reach * (k / 2) - S.z;
          const a = px * cs - pz * sn, b = px * sn + pz * cs;
          if (Math.abs(a) < HALF + hw * 0.8 && b > -0.7 - hw * 0.8 && b < 0.7 + hw * 0.8) hit = true;
        }
        if (hit) this.wreck(S, v, fx, fz);
      }
    }
  }

  reset() {
    if (this.stalls) for (const S of this.stalls) this.unbuild(S);
    for (const q of this.shoppers.slice()) this.releaseShopper(q);
    this.phase = 'closed';
  }

  update(dt) {
    const g = this.game, pl = g.player;
    const st = this.places();
    if (!st.length) return;
    const phase = g.interior ? this.phase : this.phaseNow();
    this.phase = phase;
    const dc = dist(pl.x, pl.z, CENTRE.x, CENTRE.z);
    const want = phase !== 'closed' && dc < 330;
    // Up: a stall a frame (unseen, or seen from far); down when it is over.
    let busy = false;
    if (want) {
      this.buildT += dt;
      if ((this.upT -= dt) <= 0) for (const S of st) {
        if (S.mesh) continue;
        const d = dist(S.x, S.z, pl.x, pl.z);
        if (d > 90 || !g.traffic.inView(S, d) || this.buildT > 20) { this.build(S); busy = true; this.upT = 0.12; break; }
      }
    } else if (st.some((S) => S.mesh)) {
      this.buildT = 0;
      if (dc > 330) { for (const S of st) if (S.mesh) this.unbuild(S); }
      else if ((this.removeT -= dt) <= 0) {
        this.removeT = 0.3;
        for (const S of st) {
          if (!S.mesh) continue;
          const d = dist(S.x, S.z, pl.x, pl.z);
          if (d > 120 || !g.traffic.inView(S, d)) { this.unbuild(S); break; }
        }
      }
      return;
    } else return;
    if (g.interior) return;
    // Stallholders behind the built stalls within 110 m.
    if ((this.vendT -= dt) <= 0 && !busy) {
      this.vendT = 0.3;
      for (const S of st) {
        const d = dist(S.x, S.z, pl.x, pl.z);
        if (S.vendor && (S.vendor.removed || (S.vendor.vend && S.vendor.vend.fled))) { if (S.vendor.removed) S.vendor = null; continue; }
        if (S.vendor && d > 140) { this.dropVendor(S); break; }
        if (!S.vendor && S.mesh && !S.wrecked && !S.took && d < 110 && (d > 45 || !g.traffic.inView(S, d) || this.buildT > 25)) { this.spawnVendor(S); S.took = true; busy = true; break; }
      }
    }
    if (dc < 200) this.carHits();
    // Shoppers.
    for (let i = this.shoppers.length - 1; i >= 0; i--) {
      const q = this.shoppers[i];
      if (q.removed || q.dead || q.brain !== shopperBrain) { this.shoppers.splice(i, 1); if (q.mk) for (const j of q.mk.list) this.leaveQueue(q, st[j]); }
    }
    if (phase === 'open') {
      if ((this.recruitT -= dt) <= 0) { this.recruitT = 1; this.recruit(); }
      const target = g.gfx && g.gfx.quality === 'basse' ? 5 : g.gfx && g.gfx.quality === 'haute' ? 8 : 11;
      if ((this.shopT -= dt) <= 0) {
        this.shopT = 0.45;
        let own = 0;
        for (const q of this.shoppers) if (q.mkOwn) own++;
        if (own < target && dc < 150 && !busy) this.spawnShopper();
      }
    } else if (this.shoppers.length) for (const q of this.shoppers.slice()) this.releaseShopper(q);
    // Shots near: everyone runs.
    if (g.time - (g.weapons.lastShotT ?? -99) < 0.3 && dc < 120) this.scare(pl.x, pl.z);
    // The cries.
    if ((this.callT -= dt) <= 0) {
      this.callT = rand.range(3, 7);
      let best = null, bd = 26;
      for (const S of st) {
        const V = S.vendor && S.vendor.vend;
        if (!V || V.fled || V.serving || S.wrecked) continue;
        const d = dist(S.x, S.z, pl.x, pl.z) + rand() * 8;
        if (d < bd) { bd = d; best = S; }
      }
      if (best && g.speech && g.speech.say(best.vendor, phase === 'open' ? 'market_' + best.kind : 'marketPack', { cd: 10 })) best.vendor.vend.callT = 1.2;
    }
    this.playerShop();
  }

  // The player at a table: E buys (or, nobody behind it, helps himself).
  playerShop() {
    const g = this.game, pl = g.player;
    if (pl.vehicle || pl.dead || this.phase === 'closed') return;
    let S = null, bd = 1.5;
    for (const s of this.stalls) {
      if (!s.mesh || s.wrecked) continue;
      const fx = s.fx + s.nx * 0.45, fz = s.fz + s.nz * 0.45;
      const d = Math.abs(fx - pl.x) + Math.abs(fz - pl.z);
      if (d < bd) { bd = d; S = s; }
    }
    if (!S) return;
    const [what, price, heal] = SALE[S.kind] || SALE.fruit;
    const V = S.vendor && S.vendor.vend;
    if (V && !V.fled && !S.vendor.dead) {
      if (this.phase !== 'open') { if (!g.hud.helpLocked) g.hud.help('Le marché remballe.'); return; }
      if (!g.hud.helpLocked) g.hud.help(`E : acheter ${what} (${price} €${heal && pl.health < 100 ? `, +${heal} santé` : ''})`);
      if (g.input.hit('KeyE')) {
        if (g.money < price) { g.hud.toast('Pas assez d’argent.'); return; }
        g.addMoney(-price); V.giveT = 0.9;
        if (heal) pl.health = Math.min(100, pl.health + heal);
        g.hud.toast(`Vous achetez ${what}.${heal ? ` (+${heal} santé)` : ''}`);
        if (g.speech) g.speech.say(S.vendor, 'marketThanks', { force: true });
        g.stats.marketBuys = (g.stats.marketBuys || 0) + 1;
      }
    } else if (!S.vendor || V.fled) {
      if (S.helped) return;
      if (!g.hud.helpLocked) g.hud.help('E : se servir (personne derrière l’étal)');
      if (g.input.hit('KeyE')) {
        S.helped = true;
        pl.health = Math.min(100, pl.health + 5);
        g.hud.toast(`Vous prenez ${what}, sans payer.`);
      }
    }
  }
}

function hashSeed(n) {
  let h = 2166136261 ^ (n * 374761393);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function nearAny(list, x, z, r) {
  if (!list) return false;
  for (const o of list) if (Math.abs(o.x - x) < r && Math.abs(o.z - z) < r) return true;
  return false;
}
