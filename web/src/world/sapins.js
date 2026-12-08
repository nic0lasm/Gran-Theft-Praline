// Christmas at the shop doors. From the 1st of December to Epiphany many
// shops of the Presqu'île stand a fir tree on each side of their door (or
// just one), in a wooden crate, a jute-wrapped root ball or a planter, some
// strung with lights; others hang a festoon of bulbs under their fascia.
//
// The trees are two meshes: the crates and the dark cores (vertex colours),
// and the branches, cards cut out of a painted fir branch; their bulbs and the festoons' go into the illuminations' bulbs
// (illuminations.js), lit on the same evenings.

import * as THREE from 'three';
import { T } from './grid.js';
import { hashString, makeRng, Buckets } from '../util.js';
import { canvas, toTexture } from './textures.js';

const TREE_P = {
  hotel: 0.7, chocolate: 0.5, jewels: 0.45, deco: 0.45, perfume: 0.4, bread: 0.4, bouchon: 0.4, flowers: 0.6, wine: 0.5,
  cheese: 0.5, clothes: 0.28, shoes: 0.28, cafe: 0.25, glasses: 0.25, salon: 0.25, grocery: 0.2, books: 0.3,
};
const FESTOON_P = { chocolate: 0.5, jewels: 0.4, perfume: 0.35, deco: 0.35, bread: 0.35, bouchon: 0.4, cafe: 0.35, clothes: 0.2, shoes: 0.2 };
const WARM = [1.0, 0.78, 0.5];
const MULTI = [[1.0, 0.25, 0.15], [0.3, 0.9, 0.35], [0.35, 0.5, 1.0], [1.0, 0.75, 0.2]];

// Trees out from the 1st of December to Epiphany.
export const treeSeason = (d) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() <= 6);

class Acc {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; }
  // A card: corners in order, uvs, one colour, one normal (both sides lit).
  quad(q, uv, col, n) {
    for (const i of [0, 1, 2, 0, 2, 3]) { this.p.push(...q[i]); this.n.push(...n); this.c.push(...col); this.uv.push(...uv[i]); }
  }
  // Wound to face along its normals (whatever order the corners come in).
  tri(a, b, c, col, nrm) {
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const n = [nrm[0][0] + nrm[1][0] + nrm[2][0], nrm[0][1] + nrm[1][1] + nrm[2][1], nrm[0][2] + nrm[1][2] + nrm[2][2]];
    const order = cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] >= 0 ? [0, 1, 2] : [0, 2, 1];
    const v = [a, b, c];
    for (const k of order) { this.p.push(...v[k]); this.n.push(...nrm[k]); this.c.push(...col[k]); }
  }
}

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

// A fir branch seen from above, painted once: a stem from the trunk (left)
// to the tip (right), side shoots angled forward, short needles all along,
// lighter new growth at the ends. Its alpha cuts the cards' outline.
function branchTexture() {
  const W = 256, H = 128, c = canvas(W, H), g = c.getContext('2d');
  const rng = makeRng(hashString('rameau'));
  const needles = (x0, y0, x1, y1, len, dark) => {
    const n = Math.hypot(x1 - x0, y1 - y0) / 2.2, ax = (x1 - x0), ay = (y1 - y0), l = Math.hypot(ax, ay);
    for (let i = 0; i < n; i++) {
      const t = i / n, x = x0 + ax * t, y = y0 + ay * t, k = len * (1 - t * 0.35);
      for (const sd of [-1, 1]) {
        const a = Math.atan2(ay, ax) + sd * (0.95 + rng() * 0.35);
        const tip = t > 0.82;
        const sh = dark + rng() * 0.12;
        g.strokeStyle = tip ? `rgb(${Math.round(70 + 40 * sh)},${Math.round(112 + 50 * sh)},${Math.round(58 + 25 * sh)})`
          : `rgb(${Math.round(18 + 32 * sh)},${Math.round(50 + 60 * sh)},${Math.round(22 + 20 * sh)})`;
        g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * k * (0.8 + rng() * 0.4), y + Math.sin(a) * k * (0.8 + rng() * 0.4)); g.stroke();
      }
    }
    g.strokeStyle = 'rgb(58,44,30)'; g.lineWidth = 1.4;
    g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    return l;
  };
  // A dense bed of foliage under the shoots, inset from their reach, so the
  // card keeps its cover in the distance (mipmaps thin the needles out).
  g.fillStyle = 'rgb(17,40,19)';
  g.beginPath(); g.moveTo(4, 60);
  for (let x = 20; x <= 236; x += 12) g.lineTo(x, 64 - ((1 - x / W) * 52 + 8) * 0.62 * Math.min(1, x / 40));
  g.lineTo(246, 64);
  for (let x = 236; x >= 20; x -= 12) g.lineTo(x, 64 + ((1 - x / W) * 52 + 8) * 0.62 * Math.min(1, x / 40));
  g.lineTo(4, 68); g.closePath(); g.fill();
  // Side shoots, the main stem over them.
  for (let x = 30; x < 215; x += 15 + rng() * 10) {
    for (const sd of [-1, 1]) {
      const room = (1 - x / W) * 52 + 8, a = sd * (0.6 + rng() * 0.25), L = room / Math.sin(Math.abs(a)) * (0.8 + rng() * 0.25);
      needles(x, 64, x + Math.cos(a) * L, 64 + Math.sin(a) * L, 9, rng() * 0.3);
    }
  }
  needles(0, 64, 250, 64, 11, 0.15);
  const t = toTexture(c, false);
  t.generateMipmaps = true;
  return t;
}

// A Nordmann fir, `h` tall over its foot at (x, y0, z): a dark core cone,
// then tiers of branch cards from the top down, wider and droopier lower.
function fir(core, cards, x, y0, z, h, rng) {
  const R = h * (0.42 + rng() * 0.06), tiers = 5 + Math.round(h * 3.5), SP = 12;
  const dark = [0.006, 0.02, 0.008];
  // The core, so the tree is never see-through.
  const ring = [];
  for (let k = 0; k <= SP; k++) { const a = (k / SP) * Math.PI * 2; ring.push([Math.cos(a), Math.sin(a), a]); }
  const top = [x, y0 + h, z];
  for (let k = 0; k < SP; k++) {
    const a = ring[k], b = ring[k + 1], r = R * 0.55, yb = y0 + 0.12;
    const na = norm([a[0], 0.5, a[1]]), nb = norm([b[0], 0.5, b[1]]);
    core.tri(top, [x + b[0] * r, yb, z + b[1] * r], [x + a[0] * r, yb, z + a[1] * r], [dark, dark, dark], [[0, 1, 0], nb, na]);
  }
  // The branches: per tier, cards from the trunk out and down, each turned
  // a little about its length so the tier is not a smooth cone.
  const rot = rng() * Math.PI * 2;
  for (let i = 0; i < tiers; i++) {
    const t = (i + 1) / tiers;
    const yt = y0 + h * (1 - t * 0.86) + 0.05, r = R * t ** 0.95 + 0.05, droop = r * (0.35 + 0.15 * t);
    const n = Math.max(6, Math.round(7 + 10 * t));
    for (let k = 0; k < n; k++) {
      const a = rot + i * 0.9 + ((k + rng() * 0.5) / n) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const len = r * (0.85 + rng() * 0.3), w = Math.max(0.12, (len * 2 * Math.PI) / n) * 0.95;
      const tilt = (rng() - 0.5) * 0.9, ct = Math.cos(tilt), st = Math.sin(tilt);
      // Across the card: square to the branch, turned by the tilt.
      const side = [-sa * ct, st, ca * ct];
      const root = [x + ca * 0.02, yt, z + sa * 0.02], tip = [x + ca * len, yt - droop, z + sa * len];
      const P = (p, s) => [p[0] + side[0] * s, p[1] + side[1] * s, p[2] + side[2] * s];
      const nUp = norm([ca * 0.45 - side[0] * 0.2, 1, sa * 0.45 - side[2] * 0.2]);
      const shade = 0.75 + 0.35 * t + rng() * 0.15; // the top of the tree catches less light inside
      const col = [shade * 0.86, shade * 1.05, shade * 0.74];
      cards.quad([P(root, -w * 0.25), P(tip, -w / 2), P(tip, w / 2), P(root, w * 0.25)], [[0, 0.25], [1, 0], [1, 1], [0, 0.75]], col, nUp);
    }
  }
  return R;
}

// The foot: a crate of slats, a jute bag or a planter; returns its height.
function foot(A, x, z, tx, tz, nx, nz, rng) {
  const kind = rng();
  const s = 0.22, hgt = kind < 0.45 ? 0.42 : kind < 0.75 ? 0.32 : 0.45;
  const col = kind < 0.45 ? [0.52, 0.38, 0.24] : kind < 0.75 ? [0.5, 0.4, 0.27] : rng() < 0.5 ? [0.82, 0.8, 0.76] : [0.16, 0.17, 0.18];
  const top = kind < 0.75 && kind >= 0.45 ? s * 0.75 : s * 1.05; // the bag gathers at the trunk
  const P = (u, y, d, k) => [x + tx * u * k + nx * d * k, y, z + tz * u * k + nz * d * k];
  const sides = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  for (let i = 0; i < 4; i++) {
    const [a1, b1] = sides[i], [a2, b2] = sides[(i + 1) % 4];
    // Corners of this side, square to the wall.
    const ca = [(a1 - b1) * s, (b1 + a1) * s], cb = [(a2 - b2) * s, (b2 + a2) * s];
    const mu = (ca[0] + cb[0]) / 2, md = (ca[1] + cb[1]) / 2;
    const n = norm([tx * mu + nx * md, 0, tz * mu + nz * md]);
    const p0 = P(ca[0], 0, ca[1], 1), p1 = P(cb[0], 0, cb[1], 1), p2 = P(cb[0], hgt, cb[1], top / s), p3 = P(ca[0], hgt, ca[1], top / s);
    const c0 = col.map((v) => v * 0.8), c1 = col;
    A.tri(p0, p1, p2, [c0, c0, c1], [n, n, n]);
    A.tri(p0, p2, p3, [c0, c1, c1], [n, n, n]);
    if (kind < 0.45) { // slats: a dark line of the gaps between them
      for (const y of [0.14, 0.28]) {
        const q0 = P(ca[0] * 1.002, y, ca[1] * 1.002, 1), q1 = P(cb[0] * 1.002, y, cb[1] * 1.002, 1), q2 = P(cb[0] * 1.002, y + 0.012, cb[1] * 1.002, 1), q3 = P(ca[0] * 1.002, y + 0.012, ca[1] * 1.002, 1);
        const g = [0.2, 0.14, 0.09];
        A.tri(q0, q1, q2, [g, g, g], [n, n, n]);
        A.tri(q0, q2, q3, [g, g, g], [n, n, n]);
      }
    }
  }
  // The soil or the bag's neck.
  const soil = kind < 0.45 || kind >= 0.75 ? [0.13, 0.1, 0.08] : col;
  const t0 = P(-top, hgt, -top, 1), t1 = P(top, hgt, -top, 1), t2 = P(top, hgt, top, 1), t3 = P(-top, hgt, top, 1);
  const up = [0, 1, 0];
  A.tri(t0, t2, t1, [soil, soil, soil], [up, up, up]);
  A.tri(t0, t3, t2, [soil, soil, soil], [up, up, up]);
  return hgt;
}

// fronts: the real fronts (realShops.js) with their open {g0, g1, top} and
// dFront; others: things already on the pavement ({x, z}).
export function buildSapins(world, fronts, others) {
  const g = world.grid, A = new Acc(), C = new Acc(), bulbs = { p: [], c: [], s: [], z: [] }, trees = [];
  const walk = (x, z) => { const t = g.type(x, z); return t === T.OPEN || t === T.PLAZA; };
  // (each list by 16 m cells: what is within r lies in the box round)
  const cells = new Map();
  const bucketsOf = (list) => {
    let b = cells.get(list);
    if (!b) { b = new Buckets(16); for (const o of list) b.add(o, o.x, o.z); cells.set(list, b); }
    return b;
  };
  const near = (list, x, z, r) => !!list && bucketsOf(list).near(x - r, z - r, x + r, z + r).some((o) => Math.hypot(o.x - x, o.z - z) < r);
  const pipes = world.downpipes || [], doors = world.entranceDoors || [];
  const rngB = makeRng(hashString('sapin-ampoules'));
  const bulb = (p, col, size = 0.75) => { bulbs.p.push(...p); bulbs.c.push(...col); bulbs.s.push(rngB()); bulbs.z.push(size); };
  for (const f of fronts) {
    if (f.own || !f.open) continue;
    const rng = makeRng(hashString('sapin' + f.n + f.x.toFixed(1)));
    const tx = f.nz, tz = -f.nx;
    const P = (u, d) => [f.x + tx * u + f.nx * d, f.z + tz * u + f.nz * d];
    if (rng() < (TREE_P[f.g] ?? 0.08)) {
      const pair = rng() < 0.6, h = 1.15 + rng() * 0.6, lit = rng() < 0.55, multi = rng() < 0.2;
      const sides = pair ? [-1, 1] : [rng() < 0.5 ? -1 : 1];
      for (const sd of sides) {
        const u = f.e + sd * (0.85 + rng() * 0.15), d = 0.45;
        if (Math.abs(u) > f.w / 2 - 0.15) continue;
        const [x, z] = P(u, d);
        let reach = 0;
        for (let k = 0.5; k <= 5; k += 0.5) { const [a, b] = P(u, k); if (!walk(a, b)) break; reach = k; }
        if (reach < 2 || !walk(x, z) || near(others, x, z, 1.0) || near(world.trees, x, z, 1.2) || near(world.lamps, x, z, 0.8)
          || near(doors, x, z, 1.1) || near(pipes, x, z, 0.6) || near(trees, x, z, 1.1)) continue;
        const trng = makeRng(hashString('arbre' + x.toFixed(2) + z.toFixed(2)));
        const fh = foot(A, x, z, tx, tz, f.nx, f.nz, trng);
        const R = fir(A, C, x, fh - 0.04, z, h, trng);
        trees.push({ x, z });
        bucketsOf(trees).add(trees[trees.length - 1], x, z);
        if (lit) {
          // A spiral of bulbs round the tree, 1.5 turns a metre.
          const n = Math.round(h * 38);
          for (let i = 0; i < n; i++) {
            const t = (i + 0.5) / n, y = fh + 0.1 + t * (h - 0.25), a = t * h * 1.5 * Math.PI * 2 + i * 0.4;
            const r = R * (1 - t * 0.92) * 0.92 + 0.03;
            bulb([x + Math.cos(a) * r, y, z + Math.sin(a) * r], multi ? MULTI[i % 4] : WARM);
          }
        }
      }
    }
    // A festoon under the fascia: hooks every 0.8 m, bulbs every 12 cm.
    if (rng() < (FESTOON_P[f.g] ?? 0.08)) {
      const { g0, g1, top } = f.open, d = (f.dFront || 0.2) + 0.03;
      const n = Math.max(1, Math.round((g1 - g0) / 0.8)), L = (g1 - g0) / n;
      const col = rng() < 0.15 ? null : WARM;
      let i = 0;
      for (let k = 0; k < n; k++) {
        for (let s = 0; s < L; s += 0.12, i++) {
          const t = s / L, u = g0 + k * L + s, y = top - 0.06 - 0.14 * 4 * t * (1 - t);
          const [x, z] = P(u, d);
          bulb([x, y, z], col || MULTI[i % 4], 0.6);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(A.p, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(A.n, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(A.c, 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  const solid = new THREE.Mesh(geo, mat);
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(C.p, 3));
  cg.setAttribute('normal', new THREE.Float32BufferAttribute(C.n, 3));
  cg.setAttribute('color', new THREE.Float32BufferAttribute(C.c, 3));
  cg.setAttribute('uv', new THREE.Float32BufferAttribute(C.uv, 2));
  const cmat = new THREE.MeshStandardMaterial({ map: branchTexture(), vertexColors: true, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  const branches = new THREE.Mesh(cg, cmat);
  const mesh = new THREE.Group();
  mesh.add(solid, branches);
  for (const m of [solid, branches]) { m.castShadow = true; m.receiveShadow = true; }
  mesh.name = 'sapins';
  // While the trees are out they stand in the way.
  let out = false;
  const setOut = (on) => {
    if (on === out) return;
    out = on;
    mesh.visible = on;
    for (const t of trees) {
      const ix = g.ix(t.x), iz = g.iz(t.z), ty = g.typeI(ix, iz);
      if (on && (ty === T.OPEN || ty === T.PLAZA)) { t.under = ty; g.set(ix, iz, T.OBST); }
      else if (!on && t.under !== undefined && ty === T.OBST) { g.set(ix, iz, t.under); t.under = undefined; }
    }
  };
  mesh.visible = false;
  return { mesh, trees, bulbs, setOut, tris: (A.p.length + C.p.length) / 9 };
}
