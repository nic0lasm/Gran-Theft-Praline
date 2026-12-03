// Sculpted bronzes: a figure given as primitives (round cones and
// ellipsoids) blended smoothly into one signed distance field, sampled on a
// grid and meshed by surface nets. The surface comes out continuous, muscle
// flowing into muscle the way a cast reads, instead of balls and sticks.
// Each primitive is only evaluated in its own box (plus its blend radius),
// in blocks it can reach, so a horse and rider at 5 cm costs a few tens of
// milliseconds.
//
// Patina is baked into vertex colours by a caller's paint(p, n, open), where
// `open` is how far the surface sees out along its normal (0 in a fold, 1 on
// a bulge), read off the same field.

import * as THREE from 'three';

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

// A round cone from a (radius ra) to b (radius rb); k is how softly it melts
// into what was there before it.
export const cone = (a, b, ra, rb, k = 0.04) => ({ t: 0, a, b, ra, rb, k });
// An ellipsoid at c with radii r, turned by the Euler angles rot.
export const ell = (c, r, k = 0.04, rot = null) => ({ t: 1, c, r, k, rot });
// Carve a primitive out of what came before it.
export const carve = (p) => ({ ...p, sub: true });

function prep(p) {
  if (p.t === 0) {
    const [ax, ay, az] = p.a, [bx, by, bz] = p.b;
    const dx = bx - ax, dy = by - ay, dz = bz - az, l2 = dx * dx + dy * dy + dz * dz;
    let ra = p.ra, rb = p.rb;
    const L = Math.sqrt(l2);
    // The formula wants the radii to differ by less than the length.
    if (Math.abs(ra - rb) > L * 0.98) { if (ra > rb) rb = ra - L * 0.98; else ra = rb - L * 0.98; }
    const rr = ra - rb;
    p.q = { ax, ay, az, dx, dy, dz, l2, rr, a2: l2 - rr * rr, il2: 1 / l2, r1: ra, r2: rb };
    const R = Math.max(ra, rb);
    p.box = [Math.min(ax, bx) - R, Math.min(ay, by) - R, Math.min(az, bz) - R, Math.max(ax, bx) + R, Math.max(ay, by) + R, Math.max(az, bz) + R];
  } else {
    const m = new THREE.Matrix4();
    if (p.rot) m.makeRotationFromEuler(new THREE.Euler(p.rot[0], p.rot[1], p.rot[2]));
    const e = m.elements; // column-major; the inverse of a rotation is its transpose
    p.q = { cx: p.c[0], cy: p.c[1], cz: p.c[2], m: [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], rx: p.r[0], ry: p.r[1], rz: p.r[2] };
    const R = Math.max(...p.r);
    p.box = [p.c[0] - R, p.c[1] - R, p.c[2] - R, p.c[0] + R, p.c[1] + R, p.c[2] + R];
  }
  return p;
}

function sd(p, x, y, z) {
  const q = p.q;
  if (p.t === 0) {
    const pax = x - q.ax, pay = y - q.ay, paz = z - q.az;
    const yy = pax * q.dx + pay * q.dy + paz * q.dz, zz = yy - q.l2;
    const sx = pax * q.l2 - q.dx * yy, sy = pay * q.l2 - q.dy * yy, sz = paz * q.l2 - q.dz * yy;
    const x2 = sx * sx + sy * sy + sz * sz, y2 = yy * yy * q.l2, z2 = zz * zz * q.l2;
    const k = Math.sign(q.rr) * q.rr * q.rr * x2;
    if (Math.sign(zz) * q.a2 * z2 > k) return Math.sqrt(x2 + z2) * q.il2 - q.r2;
    if (Math.sign(yy) * q.a2 * y2 < k) return Math.sqrt(x2 + y2) * q.il2 - q.r1;
    return (Math.sqrt(x2 * q.a2 * q.il2) + yy * q.rr) * q.il2 - q.r1;
  }
  const dx = x - q.cx, dy = y - q.cy, dz = z - q.cz, m = q.m;
  // Into the ellipsoid's frame (transposed rotation).
  const lx = (m[0] * dx + m[1] * dy + m[2] * dz) / q.rx;
  const ly = (m[3] * dx + m[4] * dy + m[5] * dz) / q.ry;
  const lz = (m[6] * dx + m[7] * dy + m[8] * dz) / q.rz;
  const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
  const k1 = Math.sqrt((lx / q.rx) ** 2 + (ly / q.ry) ** 2 + (lz / q.rz) ** 2);
  return k1 < 1e-9 ? -Math.min(q.rx, q.ry, q.rz) : (k0 * (k0 - 1)) / k1;
}

// prims: in order; cell: grid step in metres. Returns an indexed
// BufferGeometry with position, normal and (if paint is given) color.
export function sculpt(prims, { cell = 0.025, paint = null, open = 0.1 } = {}) {
  prims = prims.map((p) => prep({ ...p }));
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of prims) {
    if (p.sub) continue;
    for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.box[a]); hi[a] = Math.max(hi[a], p.box[a + 3]); }
  }
  for (let a = 0; a < 3; a++) { lo[a] -= cell * 3; hi[a] += cell * 3; }
  const nx = Math.ceil((hi[0] - lo[0]) / cell) + 1, ny = Math.ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.ceil((hi[2] - lo[2]) / cell) + 1;
  const F = new Float32Array(nx * ny * nz).fill(1e3);
  const at = (i, j, k) => i + nx * (j + ny * k);
  // Each primitive in blocks of B³ voxels: a block whose centre is farther
  // from it than the block's reach plus the blend cannot change the surface.
  const B = 4, reach = B * cell * 0.87;
  for (const p of prims) {
    const m = p.k + cell * 2;
    const i0 = Math.max(0, Math.floor((p.box[0] - m - lo[0]) / cell)), i1 = Math.min(nx - 1, Math.ceil((p.box[3] + m - lo[0]) / cell));
    const j0 = Math.max(0, Math.floor((p.box[1] - m - lo[1]) / cell)), j1 = Math.min(ny - 1, Math.ceil((p.box[4] + m - lo[1]) / cell));
    const k0 = Math.max(0, Math.floor((p.box[2] - m - lo[2]) / cell)), k1 = Math.min(nz - 1, Math.ceil((p.box[5] + m - lo[2]) / cell));
    for (let bk = k0; bk <= k1; bk += B) for (let bj = j0; bj <= j1; bj += B) for (let bi = i0; bi <= i1; bi += B) {
      const ce = sd(p, lo[0] + (bi + B / 2 - 0.5) * cell, lo[1] + (bj + B / 2 - 0.5) * cell, lo[2] + (bk + B / 2 - 0.5) * cell);
      if (ce > reach + m) continue;
      for (let k = bk; k < bk + B && k <= k1; k++) {
        const z = lo[2] + k * cell;
        for (let j = bj; j < bj + B && j <= j1; j++) {
          const y = lo[1] + j * cell;
          let id = at(bi, j, k);
          for (let i = bi; i < bi + B && i <= i1; i++, id++) {
            const f = F[id];
            // Deep inside already: a union keeps it inside.
            if (!p.sub && f < -m) continue;
            const d = sd(p, lo[0] + i * cell, y, z);
            F[id] = p.sub ? -smin(-f, d, p.k) : smin(f, d, p.k);
          }
        }
      }
    }
  }
  // Surface nets: one vertex per cell the surface crosses, at the mean of
  // its edge crossings; one quad per grid edge the surface crosses.
  const V = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const corner = [];
  for (let c = 0; c < 8; c++) corner.push([c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const edges = [];
  for (let c = 0; c < 8; c++) for (let b = 0; b < 3; b++) if (!(c & (1 << b))) edges.push([c, c | (1 << b)]);
  const v = new Float32Array(8), off = corner.map(([a, b, c]) => a + nx * (b + ny * c)), far = cell * 2;
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const id = at(i, j, k);
    // No surface within reach of this corner: nothing crosses the cell.
    if (Math.abs(F[id]) > far) continue;
    let inside = 0;
    for (let c = 0; c < 8; c++) {
      v[c] = F[id + off[c]];
      if (v[c] < 0) inside++;
    }
    if (inside === 0 || inside === 8) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [a, b] of edges) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += corner[a][0] + t * (corner[b][0] - corner[a][0]);
      sy += corner[a][1] + t * (corner[b][1] - corner[a][1]);
      sz += corner[a][2] + t * (corner[b][2] - corner[a][2]);
      n++;
    }
    V[id] = pos.length / 3;
    pos.push(lo[0] + (i + sx / n) * cell, lo[1] + (j + sy / n) * cell, lo[2] + (k + sz / n) * cell);
  }
  const idx = [];
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const fv = F[at(i, j, k)];
    if (Math.abs(fv) > far) continue;
    const f = fv < 0;
    // Along x: the cells round the edge lie in y-z.
    if (i < nx - 1 && j > 0 && k > 0 && f !== F[at(i + 1, j, k)] < 0) quad(V[at(i, j - 1, k - 1)], V[at(i, j, k - 1)], V[at(i, j, k)], V[at(i, j - 1, k)], !f);
    if (j < ny - 1 && i > 0 && k > 0 && f !== F[at(i, j + 1, k)] < 0) quad(V[at(i - 1, j, k - 1)], V[at(i - 1, j, k)], V[at(i, j, k)], V[at(i, j, k - 1)], !f);
    if (k < nz - 1 && i > 0 && j > 0 && f !== F[at(i, j, k + 1)] < 0) quad(V[at(i - 1, j - 1, k)], V[at(i, j - 1, k)], V[at(i, j, k)], V[at(i - 1, j, k)], !f);
  }
  // The field anywhere (trilinear), for normals and openness.
  const field = (x, y, z) => {
    const fx = (x - lo[0]) / cell, fy = (y - lo[1]) / cell, fz = (z - lo[2]) / cell;
    if (fx < 0 || fy < 0 || fz < 0 || fx >= nx - 1 || fy >= ny - 1 || fz >= nz - 1) return 1e3;
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), u = fx - i, w = fy - j, s = fz - k;
    const c = (a, b, d) => F[at(i + a, j + b, k + d)];
    const x00 = c(0, 0, 0) * (1 - u) + c(1, 0, 0) * u, x10 = c(0, 1, 0) * (1 - u) + c(1, 1, 0) * u;
    const x01 = c(0, 0, 1) * (1 - u) + c(1, 0, 1) * u, x11 = c(0, 1, 1) * (1 - u) + c(1, 1, 1) * u;
    return (x00 * (1 - w) + x10 * w) * (1 - s) + (x01 * (1 - w) + x11 * w) * s;
  };
  const nrm = new Float32Array(pos.length), col = paint ? new Float32Array(pos.length) : null;
  const h = cell, P = new THREE.Vector3(), N = new THREE.Vector3();
  for (let q = 0; q < pos.length; q += 3) {
    const x = pos[q], y = pos[q + 1], z = pos[q + 2];
    N.set(field(x + h, y, z) - field(x - h, y, z), field(x, y + h, z) - field(x, y - h, z), field(x, y, z + h) - field(x, y, z - h));
    // Near the grid's edge or where the field was not sampled the gradient
    // is meaningless; the faces' normals will do there.
    if (!(N.lengthSq() > 1e-12) || Math.abs(N.x) > 10 || Math.abs(N.y) > 10 || Math.abs(N.z) > 10) N.set(0, 1, 0);
    N.normalize();
    nrm[q] = N.x; nrm[q + 1] = N.y; nrm[q + 2] = N.z;
    if (col) {
      let o = 0;
      for (const s of [1, 2.5]) o += Math.min(1, Math.max(0, field(x + N.x * open * s, y + N.y * open * s, z + N.z * open * s) / (open * s)));
      P.set(x, y, z);
      const c = paint(P, N, o / 2);
      col[q] = c[0]; col[q + 1] = c[1]; col[q + 2] = c[2];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
