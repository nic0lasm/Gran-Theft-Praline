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
// (a quad's two triangles, either way round)
const QUAD = [0, 1, 2, 0, 2, 3], QUAD_R = [0, 2, 1, 0, 3, 2];
export class Acc {
  // indexed: four corners per quad and an index (a third less memory for
  // the big meshes, realShops' frames and rooms); else six corners a quad,
  // what the callers that count vertices (panes, shutters, plinths) expect.
  // compact: normals in bytes (and colours too when none passes 1), a third
  // of the floats' memory, for the big meshes nothing reads on the CPU.
  constructor(indexed = false, compact = false) {
    this.p = new Grow(); this.n = new Grow(); this.uv = new Grow(); this.c = new Grow();
    this.ix = indexed ? new Grow() : null;
    this.compact = compact;
  }
  // Corners of q (normal per corner ns, uvs, colour) in the triangle order
  // `order` (six indices into q, two triangles).
  tris(q, ns, uvs, col, order) {
    const c0 = col[0], c1 = col[1], c2 = col[2];
    if (this.ix) {
      const base = this.p.length / 3;
      for (let i = 0; i < 4; i++) {
        const p = q[i], n = ns[i], t = uvs[i];
        this.p.push(p[0], p[1], p[2]);
        this.n.push(n[0], n[1], n[2]);
        this.uv.push(t[0], t[1]);
        this.c.push(c0, c1, c2);
      }
      for (let j = 0; j < 6; j++) this.ix.push(base + order[j]);
      return;
    }
    for (let j = 0; j < 6; j++) {
      const i = order[j], p = q[i], n = ns[i], t = uvs[i];
      this.p.push(p[0], p[1], p[2]);
      this.n.push(n[0], n[1], n[2]);
      this.uv.push(t[0], t[1]);
      this.c.push(c0, c1, c2);
    }
  }
  // Four corners (any winding), the face's normal, their uvs, a colour.
  quad(q, n, uvs, col) {
    const q0 = q[0], q1 = q[1], q2 = q[2];
    const e1x = q1[0] - q0[0], e1y = q1[1] - q0[1], e1z = q1[2] - q0[2];
    const e2x = q2[0] - q0[0], e2y = q2[1] - q0[1], e2z = q2[2] - q0[2];
    const cx = e1y * e2z - e1z * e2y, cy = e1z * e2x - e1x * e2z, cz = e1x * e2y - e1y * e2x;
    const order = cx * n[0] + cy * n[1] + cz * n[2] >= 0 ? QUAD : QUAD_R;
    this.tris(q, [n, n, n, n], uvs, col, order);
  }
  // Convex polygon, fanned.
  poly(pts, n, uvs, col) {
    if (this.ix) {
      const base = this.p.length / 3;
      for (let k = 0; k < pts.length; k++) {
        this.p.push(pts[k].x, pts[k].y, pts[k].z);
        this.n.push(n.x, n.y, n.z);
        this.uv.push(uvs[k][0], uvs[k][1]);
        this.c.push(col[0], col[1], col[2]);
      }
      for (let i = 1; i + 1 < pts.length; i++) this.ix.push(base, base + i, base + i + 1);
      return;
    }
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
    const bytes = (gr, T, k) => {
      const out = new T(gr.length);
      let o = 0;
      const put = (c, n) => { for (let i = 0; i < n; i++) out[o++] = Math.round(c[i] * k); };
      for (const c of gr.full) put(c, c.length);
      put(gr.a, gr.n);
      return out;
    };
    const max = (gr) => { let m = -Infinity; for (const c of [...gr.full, gr.a.subarray(0, gr.n)]) for (let i = 0; i < c.length; i++) if (c[i] > m) m = c[i]; return m; };
    g.setAttribute('normal', this.compact ? new THREE.BufferAttribute(bytes(this.n, Int8Array, 127), 3, true) : new THREE.BufferAttribute(this.n.take(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv.take(), 2));
    const lowColour = this.compact && max(this.c) <= 1;
    g.setAttribute('color', lowColour ? new THREE.BufferAttribute(bytes(this.c, Uint8Array, 255), 3, true) : new THREE.BufferAttribute(this.c.take(), 3));
    if (this.ix) {
      // (written straight into the index array: no float copy in between)
      const n = this.ix.length, big = this.p.length / 3 > 65535;
      g.setIndex(new THREE.BufferAttribute(this.ix.copyTo(big ? new Uint32Array(n) : new Uint16Array(n)), 1));
      this.ix.release();
    }
    this.p.release(); this.n.release(); this.uv.release(); this.c.release();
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
  // (in a worker, painted.js: an offscreen one)
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h);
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
