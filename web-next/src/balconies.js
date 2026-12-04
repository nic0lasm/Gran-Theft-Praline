// Balconies of the upper facades. In the photomesh a balcony is a melted lump
// standing out of the wall; in the straightened picture (upper.js) it is a
// grey smear across a floor. The relief is measured from a second picture of
// the same wall, its distance out of the wall plane as colour: bands of rows
// standing 0.3 m or more out of the wall, under the cornice and above the
// ground floor, are balconies. Each gets a stone slab on consoles and a
// wrought-iron railing, at the floor of the windows found above it, and its
// smear in the picture gives way to the wall's colour.

import * as THREE from 'three';
import { positionWorld, vec4, uniform, float } from 'three/tsl';

const SPAN = 8; // metres of depth encoded: from BEHIND behind the wall to 2 in front
const BEHIND = 6;
export const DEPTH_PPM = 10;

// Material drawing (distance out of the wall plane + BEHIND) / SPAN in red.
export function reliefMaterial() {
  const origin = uniform(new THREE.Vector3());
  const normal = uniform(new THREE.Vector3(0, 0, 1));
  const mat = new THREE.MeshBasicNodeMaterial();
  const t = positionWorld.sub(origin).dot(normal);
  mat.colorNode = vec4(t.add(BEHIND).div(SPAN).clamp(0, 1), float(0), float(0), float(1));
  mat.side = THREE.DoubleSide;
  return { mat, origin, normal };
}

// px: RGBA of the relief picture, row 0 at the top. rects: windows found,
// [s0, s1, v0, v1] in metres from the bottom left. Returns balconies
// { s0, s1, y, depth } (y: top of the slab, metres from the bottom).
export function detectBalconies(px, pw, ph, L, H, rects) {
  const out = (i) => (px[i * 4] / 255) * SPAN - BEHIND;
  const valid = (i) => px[i * 4 + 3] > 127;
  // The wall plane: the median relief of the picture.
  const all = [];
  for (let i = 0; i < pw * ph; i += 3) if (valid(i)) all.push(out(i));
  if (all.length < 100) return [];
  all.sort((a, b) => a - b);
  const plane = all[Math.floor(all.length * 0.5)];
  const sticks = (i) => valid(i) && out(i) > plane + 0.3;
  // Rows (bottom up) by their share of columns standing out.
  const rowShare = new Float32Array(ph);
  for (let r = 0; r < ph; r++) {
    let n = 0, m = 0;
    for (let c = 0; c < pw; c++) {
      const i = (ph - 1 - r) * pw + c;
      if (!valid(i)) continue;
      m++;
      if (sticks(i)) n++;
    }
    rowShare[r] = m > pw * 0.3 ? n / m : 0;
  }
  // The same with a lower threshold: how far the smear of a balcony reaches.
  const lowShare = new Float32Array(ph);
  for (let r = 0; r < ph; r++) {
    let n = 0, m = 0;
    for (let c = 0; c < pw; c++) {
      const i = (ph - 1 - r) * pw + c;
      if (!valid(i)) continue;
      m++;
      if (out(i) > plane + 0.1) n++;
    }
    lowShare[r] = m > pw * 0.3 ? n / m : 0;
  }
  const mpp = H / ph;
  const bands = [];
  let start = -1, gap = 0;
  for (let r = 0; r <= ph; r++) {
    const on = r < ph && rowShare[r] > 0.3;
    if (on) {
      if (start < 0) start = r;
      gap = 0;
    } else if (start >= 0) {
      gap++;
      if (gap * mpp > 0.15 || r === ph) {
        const end = r - gap + 1;
        const y0 = start * mpp, y1 = end * mpp;
        // Not the cornices: above the ground floor's, under the eaves.
        if (y1 - y0 >= 0.2 && y1 - y0 <= 1.8 && y0 > 0.6 && y1 < H - 0.9) bands.push([start, end]);
        start = -1;
        gap = 0;
      }
    }
  }
  const found = [];
  for (const [r0, r1] of bands) {
    // Columns standing out over the band, in runs.
    const colShare = new Float32Array(pw);
    const depths = [];
    for (let c = 0; c < pw; c++) {
      let n = 0;
      for (let r = r0; r < r1; r++) {
        const i = (ph - 1 - r) * pw + c;
        if (sticks(i)) { n++; depths.push(out(i) - plane); }
      }
      colShare[c] = n / Math.max(1, r1 - r0);
    }
    const mppx = L / pw;
    let c0 = -1, g = 0;
    const runs = [];
    for (let c = 0; c <= pw; c++) {
      const on = c < pw && colShare[c] > 0.35;
      if (on) {
        if (c0 < 0) c0 = c;
        g = 0;
      } else if (c0 >= 0) {
        g++;
        if (g * mppx > 0.8 || c === pw) {
          const c1 = c - g + 1;
          if ((c1 - c0) * mppx >= 1.0) runs.push([c0 * mppx, c1 * mppx]);
          c0 = -1;
          g = 0;
        }
      }
    }
    if (!runs.length) continue;
    depths.sort((a, b) => a - b);
    const depth = Math.min(1.4, Math.max(0.45, depths[Math.floor(depths.length * 0.5)] ?? 0.6));
    const y0 = r0 * mpp, y1 = r1 * mpp;
    let e0 = r0, e1 = r1;
    while (e0 > 0 && lowShare[e0 - 1] > 0.2 && (r0 - e0) * mpp < 1.6) e0--;
    while (e1 < ph && lowShare[e1] > 0.2 && (e1 - r1) * mpp < 0.8) e1++;
    for (const [s0, s1] of runs) {
      // The floor of the French windows over the band, when there are some.
      const sills = rects.filter(([a, b, v0]) => b > s0 && a < s1 && v0 > y0 - 0.4 && v0 < y1 + 0.2).map((r) => r[2]).sort((a, b) => a - b);
      const y = sills.length ? sills[Math.floor(sills.length / 2)] : y0 + 0.15;
      found.push({ s0: Math.max(0, s0 - 0.1), s1: Math.min(L, s1 + 0.1), y, depth, b0: e0 * mpp, b1: e1 * mpp });
    }
  }
  return found;
}

// Meshes in the wall frame (x along the wall, y up from its bottom, z out).
export function balconyMeshes(list, rgb) {
  const S = { P: [], N: [], C: [] }, I = { P: [], N: [] };
  const quad = (T, a, b, c, d, n, col) => {
    for (const v of [a, b, c, a, c, d]) { T.P.push(...v); T.N.push(...n); if (col) T.C.push(...col); }
  };
  const box = (T, x0, x1, y0, y1, z0, z1, col, under = col) => {
    quad(T, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);
    quad(T, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    quad(T, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    quad(T, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);
    quad(T, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], under);
  };
  const stone = rgb.map((v) => v * 0.55), under = rgb.map((v) => v * 0.3);
  for (const { s0, s1, y, depth: d } of list) {
    // Slab with a moulded nose, on consoles.
    box(S, s0, s1, y - 0.14, y, 0, d, stone, under);
    box(S, s0 - 0.03, s1 + 0.03, y - 0.1, y - 0.03, d, d + 0.04, stone, under);
    const n = Math.max(2, Math.round((s1 - s0) / 1.4) + 1);
    for (let k = 0; k < n; k++) {
      const x = s0 + 0.12 + ((s1 - s0 - 0.24) * k) / (n - 1);
      box(S, x - 0.08, x + 0.08, y - 0.42, y - 0.14, 0, d * 0.55, stone, under);
      box(S, x - 0.08, x + 0.08, y - 0.24, y - 0.14, d * 0.55, d * 0.85, stone, under);
    }
    // Railing: rails along the front and the sides, bars between, and a
    // band of scrolls (two rings per panel) under the handrail.
    const z = d - 0.06, top = y + 1.0;
    box(I, s0 + 0.02, s1 - 0.02, top - 0.04, top, z - 0.03, z + 0.03);
    box(I, s0 + 0.02, s1 - 0.02, y + 0.06, y + 0.1, z - 0.015, z + 0.015);
    box(I, s0 + 0.02, s1 - 0.02, top - 0.22, top - 0.2, z - 0.012, z + 0.012);
    for (const x of [s0 + 0.04, s1 - 0.04]) {
      box(I, x - 0.02, x + 0.02, top - 0.04, top, 0, z);
      box(I, x - 0.012, x + 0.012, y + 0.06, y + 0.1, 0, z);
      for (let zz = 0.1; zz < z - 0.05; zz += 0.12) box(I, x - 0.008, x + 0.008, y + 0.06, top - 0.04, zz - 0.008, zz + 0.008);
    }
    for (let x = s0 + 0.1; x < s1 - 0.06; x += 0.115) box(I, x - 0.008, x + 0.008, y + 0.1, top - 0.22, z - 0.008, z + 0.008);
    for (let x = s0 + 0.15; x < s1 - 0.1; x += 0.23) {
      const r = 0.08, cy = top - 0.12;
      const seg = 8;
      for (let k = 0; k < seg; k++) {
        const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
        const xa = x + Math.cos(a0) * r, ya = cy + Math.sin(a0) * r * 0.9, xb = x + Math.cos(a1) * r, yb = cy + Math.sin(a1) * r * 0.9;
        const nx = Math.cos((a0 + a1) / 2), ny = Math.sin((a0 + a1) / 2);
        quad(I, [xa, ya, z + 0.008], [xb, yb, z + 0.008], [xb, yb, z - 0.008], [xa, ya, z - 0.008], [nx, ny, 0]);
        quad(I, [xa - nx * 0.016, ya - ny * 0.016, z + 0.008], [xb - nx * 0.016, yb - ny * 0.016, z + 0.008], [xb, yb, z + 0.008], [xa, ya, z + 0.008], [0, 0, 1]);
      }
    }
  }
  const geo = (T, col) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(T.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(T.N, 3));
    if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(T.C, 3));
    return g;
  };
  const stoneMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  stoneMat.emissiveNode = uniform(new THREE.Color(...rgb.map((v) => v * 0.12)));
  const ironMat = new THREE.MeshStandardNodeMaterial({ color: 0x141716, roughness: 0.5, metalness: 0.55, side: THREE.DoubleSide });
  const sg = geo(S, true), ig = geo(I, false);
  const a = new THREE.Mesh(sg, stoneMat), b = new THREE.Mesh(ig, ironMat);
  for (const m of [a, b]) { m.castShadow = true; m.receiveShadow = true; }
  const group = new THREE.Group();
  group.add(a, b);
  group.dispose = () => { sg.dispose(); ig.dispose(); stoneMat.dispose(); ironMat.dispose(); };
  return group;
}

// Mask rows of the picture hidden by a balcony (its smear): [s0, s1, v0, v1].
export function balconyBands(list) {
  // The photomesh droops under a slab: the deeper, the longer the smear.
  return list.map(({ s0, s1, y, depth, b0 = y, b1 = y }) => [s0, s1, Math.min(y - Math.min(1.8, 1.0 + depth), b0 - 0.15), Math.max(y + 1.05, b1 + 0.15)]);
}
