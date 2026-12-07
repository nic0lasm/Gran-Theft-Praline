// Building blocks shared by the shopfronts of the slice (realShops.js) and
// its doors and plates (entrances.js): a geometry accumulator, the frame of
// a front on its wall, boxes and faces in that frame, canvases and a shelf
// packer for the atlases.

import * as THREE from 'three';
import { Grow } from '../util.js';

export const SERIF = "Georgia, 'Times New Roman', serif";
export const SANS = "'Helvetica Neue', Helvetica, Arial, sans-serif";
export const STONE = '#d6cdbd';

export const lin = (hex) => new THREE.Color(hex).toArray();

// ---- Geometry ------------------------------------------------------------------
export class Acc {
  constructor() { this.p = new Grow(); this.n = new Grow(); this.uv = new Grow(); this.c = new Grow(); }
  // Four corners (any winding), the face's normal, their uvs, a colour.
  quad(q, n, uvs, col) {
    const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]];
    const e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    const order = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
    for (const i of order) {
      this.p.push(q[i][0], q[i][1], q[i][2]);
      this.n.push(n[0], n[1], n[2]);
      this.uv.push(uvs[i][0], uvs[i][1]);
      this.c.push(col[0], col[1], col[2]);
    }
  }
  // Convex polygon, fanned.
  poly(pts, n, uvs, col) {
    for (let i = 1; i + 1 < pts.length; i++) {
      for (const k of [0, i, i + 1]) {
        this.p.push(pts[k].x, pts[k].y, pts[k].z);
        this.n.push(n.x, n.y, n.z);
        this.uv.push(uvs[k][0], uvs[k][1]);
        this.c.push(col[0], col[1], col[2]);
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p.take(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.n.take(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.take(), 2));
    g.setAttribute('color', new THREE.BufferAttribute(this.c.take(), 3));
    g.computeBoundingSphere();
    return g;
  }
}

// A front's own frame: u along the wall (tangent nz, -nx), v up, d out.
export function frameOf(f) {
  const tx = f.nz, tz = -f.nx;
  const P = (u, v, d) => [f.x + tx * u + f.nx * d, v, f.z + tz * u + f.nz * d];
  const N = [f.nx, 0, f.nz], T = [tx, 0, tz];
  return { P, N, T, B: [-f.nx, 0, -f.nz], L: [-tx, 0, -tz], U: [0, 1, 0], D: [0, -1, 0] };
}

// Box against the wall (no back face), uvs in metres for the stone grain,
// or all on one atlas rectangle (fixed: [a0, b0, a1, b1]).
export function box(acc, F, u0, u1, v0, v1, d0, d1, col, skip = '', fixed = null) {
  const q = fixed && [[fixed[0], fixed[1]], [fixed[2], fixed[1]], [fixed[2], fixed[3]], [fixed[0], fixed[3]]];
  const out = fixed ? { quad: (pts, n, _uv, c) => acc.quad(pts, n, q, c) } : acc;
  const { P } = F, s = 1 / 1.6;
  if (!skip.includes('f')) out.quad([P(u0, v0, d1), P(u1, v0, d1), P(u1, v1, d1), P(u0, v1, d1)], F.N, [[u0 * s, v0 * s], [u1 * s, v0 * s], [u1 * s, v1 * s], [u0 * s, v1 * s]], col);
  if (!skip.includes('l')) out.quad([P(u0, v0, d0), P(u0, v0, d1), P(u0, v1, d1), P(u0, v1, d0)], F.L, [[d0 * s, v0 * s], [d1 * s, v0 * s], [d1 * s, v1 * s], [d0 * s, v1 * s]], col);
  if (!skip.includes('r')) out.quad([P(u1, v0, d1), P(u1, v0, d0), P(u1, v1, d0), P(u1, v1, d1)], F.T, [[d1 * s, v0 * s], [d0 * s, v0 * s], [d0 * s, v1 * s], [d1 * s, v1 * s]], col);
  if (!skip.includes('t')) out.quad([P(u0, v1, d1), P(u1, v1, d1), P(u1, v1, d0), P(u0, v1, d0)], F.U, [[u0 * s, d1 * s], [u1 * s, d1 * s], [u1 * s, d0 * s], [u0 * s, d0 * s]], col);
  if (!skip.includes('b')) out.quad([P(u0, v0, d0), P(u1, v0, d0), P(u1, v0, d1), P(u0, v0, d1)], F.D, [[u0 * s, d0 * s], [u1 * s, d0 * s], [u1 * s, d1 * s], [u0 * s, d1 * s]], col);
}

// Flat quad facing out, mapped to an atlas rectangle [a0, b0, a1, b1] (uv).
export function face(acc, F, u0, u1, v0, v1, d, r, col = [1, 1, 1], n = F.N) {
  const { P } = F;
  acc.quad([P(u0, v0, d), P(u1, v0, d), P(u1, v1, d), P(u0, v1, d)], n, [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]], col);
}

// ---- Atlases -------------------------------------------------------------------
export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Shelf packer: rectangles in rows on a canvas 2048 wide. The canvas grows
// when a row would fall off its bottom (what is painted stays; the context
// is kept, its state reset, so paint after taking).
export class Shelf {
  constructor(w, h, pad = 6) { this.c = makeCanvas(w, h); this.g = this.c.getContext('2d'); this.w = w; this.x = 0; this.y = 0; this.row = 0; this.pad = pad; }
  take(w, h) {
    const p = this.pad;
    if (this.x + w + 2 * p > this.w) { this.x = 0; this.y += this.row; this.row = 0; }
    if (this.y + h + 2 * p > this.c.height) {
      const old = makeCanvas(this.w, this.c.height);
      old.getContext('2d').drawImage(this.c, 0, 0);
      // (by a quarter at least: every growth copies the whole canvas)
      this.c.height = Math.ceil(Math.max(this.y + h + 2 * p, this.c.height * 1.25) / 1024) * 1024;
      this.g.drawImage(old, 0, 0);
    }
    const r = { x: this.x + p, y: this.y + p, w, h };
    this.x += w + 2 * p; this.row = Math.max(this.row, h + 2 * p);
    return r;
  }
  get used() { return this.y + this.row; }
}

export function fitFont(g, text, maxW, tpl, size, min = 12) {
  let s = size;
  g.font = tpl.replace('#', s);
  while (g.measureText(text).width > maxW && s > min) { s -= 1; g.font = tpl.replace('#', s); }
  return s;
}
