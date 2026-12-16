// Relief on the real buildings of the République slice (IGN walls), as
// cityDetail.js gives the procedural blocks: the roof cornice along the top
// of each street wall, the string course over the shops and, on the
// dressed-stone fronts, the balconies of the noble floor with their corbels
// and wrought-iron railings.
//
// The walls come as triangles; addGlbBuildings (world.js) keeps the bottom
// edge of each wall (with the height of its top) and the level top edges,
// each oriented along the facade (outward normal to its right when seen from
// above). Edges meeting end to start belong to the same ring of walls: the
// relief turns the corner there with a mitre, and stops square elsewhere.

import { T } from './grid.js';
import { FLOOR_H, GROUND_H } from './textures.js';
import { photoGroundAt } from './photoGround.js';

// Wall edge of a GLB triangle, or null. p: 3 vectors, n: outward normal.
export function wallEdge(p, n) {
  if (Math.abs(n.y) > 0.2) return null;
  const ys = p.map((v) => v.y), lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo < 3) return null;
  const len = Math.hypot(n.x, n.z);
  const tx = n.z / len, tz = -n.x / len;
  const edge = (a, b, y, top) => {
    if (Math.hypot(b.x - a.x, b.z - a.z) < 0.15) return null;
    if ((b.x - a.x) * tx + (b.z - a.z) * tz < 0) [a, b] = [b, a];
    return { x0: a.x, z0: a.z, x1: b.x, z1: b.z, y, top, nx: n.x / len, nz: n.z / len };
  };
  const low = p.filter((v) => v.y < lo + 0.5), high = p.filter((v) => v.y > hi - 0.25);
  if (low.length === 2 && lo < 3) return { bottom: edge(low[0], low[1], lo, hi) };
  if (high.length === 2) return { top: edge(high[0], high[1], (high[0].y + high[1].y) / 2, hi) };
  return null;
}

const key = (x, z, y = 0) => `${Math.round(x * 20)},${Math.round(z * 20)},${Math.round(y * 5)}`;

// edges: [{x0, z0, x1, z1, y, top, nx, nz, info}] for the whole slice.
export function addGlbDetail(world, stone, iron, bottoms, tops) {
  const g = world.grid, dr = world.distRoad;
  const facing = (e) => {
    const mx = (e.x0 + e.x1) / 2 + e.nx * 1.5, mz = (e.z0 + e.z1) / 2 + e.nz * 1.5;
    if (g.type(mx, mz) === T.BUILD) return false;
    const ix = g.ix(mx), iz = g.iz(mz);
    return g.inside(ix, iz) && dr[iz * g.w + ix] < 14;
  };
  const street = bottoms.filter(facing);
  const roofs = tops.filter((e) => facing(e) && e.y > GROUND_H + 3);
  const tintOf = (e) => e.info.tint.map((v) => Math.min(1, v * 1.04));

  // Cornice at the eaves: a deep moulding and a thinner cap.
  band(stone, roofs, (e) => key(e.x0, e.z0, e.y), (e) => key(e.x1, e.z1, e.y), 0.45, (e) => [e.y - 0.5, e.y - 0.12], tintOf);
  band(stone, roofs, (e) => key(e.x0, e.z0, e.y), (e) => key(e.x1, e.z1, e.y), 0.6, (e) => [e.y - 0.12, e.y + 0.02], tintOf);
  // String course over the shops.
  const sk = (e) => key(e.x0, e.z0), ek = (e) => key(e.x1, e.z1);
  // (on the photographed blocks too, near and far: it covers the seam; not
  // over a photographed ground floor, photoGround.js, whose sheet runs up
  // over the cut and shows the real moulding there, if any)
  const sheet = (e) => {
    const mx = (e.x0 + e.x1) / 2 + e.nx * 0.3, mz = (e.z0 + e.z1) / 2 + e.nz * 0.3;
    return photoGroundAt(mx, mz) > 0;
  };
  band(stone, street.filter((e) => !sheet(e)), sk, ek, 0.16, () => [GROUND_H + 0.02, GROUND_H + 0.28], tintOf, 0, 0, false);

  // Balconies on the stone fronts: the floor over the shops and every
  // fourth one from it, and the one below that (as painted, facades.js).
  const stoneFronts = street.filter((e) => e.info.style !== 1);
  for (let k = 0; k < 12; k++) {
    if (!(k % 4 === 0 || k % 4 === 3)) continue;
    const base = GROUND_H + k * FLOOR_H + 0.7;
    const here = stoneFronts.filter((e) => base + 1.6 <= e.top - 0.5);
    if (!here.length) break;
    const runs = band(stone, here, sk, ek, 0.62, () => [base - 0.14, base], tintOf, 0.35, 1.5);
    for (const r of runs) {
      const { e, a, b, free0, free1 } = r;
      const col = tintOf(e);
      stone.near = iron.near = e.info.near || 0;
      // Corbels under the slab, one a bay.
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
      for (let s = 0.4; s < L - 0.2; s += 3.3) {
        const cx = a[0] + dx * s, cz = a[1] + dz * s;
        orientedBox(stone, cx - dx * 0.09, cz - dz * 0.09, cx + dx * 0.09, cz + dz * 0.09, e.nx, e.nz, 0, 0.5, base - 0.42, base - 0.14, col);
      }
      // Railing along the front of the slab, returns at the free ends.
      const y0 = base, y1 = base + 0.95;
      const o0 = r.o0, o1 = r.o1;
      iron.quad([o0[0], y0, o0[1]], [o1[0], y0, o1[1]], [o1[0], y1, o1[1]], [o0[0], y1, o0[1]], [e.nx, 0, e.nz], [[r.u0, 0], [r.u0 + Math.hypot(o1[0] - o0[0], o1[1] - o0[1]), 0], [r.u0 + Math.hypot(o1[0] - o0[0], o1[1] - o0[1]), 1], [r.u0, 1]]);
      if (free0) iron.quad([a[0], y0, a[1]], [o0[0], y0, o0[1]], [o0[0], y1, o0[1]], [a[0], y1, a[1]], [-dx, 0, -dz], [[0, 0], [0.6, 0], [0.6, 1], [0, 1]]);
      if (free1) iron.quad([o1[0], y0, o1[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [o1[0], y1, o1[1]], [dx, 0, dz], [[0, 0], [0.6, 0], [0.6, 1], [0, 1]]);
    }
  }
  stone.near = iron.near = 0;
}

// A slab `out` metres proud of each wall, between the heights yr(e), joined
// with a mitre to the wall it meets end to start (same heights), squared off
// with an end face elsewhere. `inset` pulls the free ends back along the
// wall; runs shorter than `minLen` once inset are dropped. Returns, for each
// slab, its wall line (a, b), its outer line (o0, o1) and which ends are free.
// (fades: the slabs of the parts the photographed blocks draw further out
// give way to them, acc.near)
function band(acc, edges, startKey, endKey, out, yr, colOf, inset = 0, minLen = 0, fades = true) {
  const byStart = new Map();
  for (const e of edges) {
    const k = startKey(e);
    if (!byStart.has(k)) byStart.set(k, []);
    byStart.get(k).push(e);
  }
  const sameY = (p, q) => { const a = yr(p), b = yr(q); return Math.abs(a[0] - b[0]) < 0.05 && Math.abs(a[1] - b[1]) < 0.05; };
  const nextOf = new Map(), prevOf = new Map();
  for (const e of edges) {
    for (const f of byStart.get(endKey(e)) || []) {
      if (f === e || prevOf.has(f) || !sameY(e, f)) continue;
      if (1 + e.nx * f.nx + e.nz * f.nz < 0.3) continue; // too sharp a turn
      nextOf.set(e, f); prevOf.set(f, e);
      break;
    }
  }
  const mitre = (x, z, n1, n2) => {
    const k = out / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [x + (n1[0] + n2[0]) * k, z + (n1[1] + n2[1]) * k];
  };
  const runs = [];
  const u = new Map();
  for (const e of edges) {
    const prev = prevOf.get(e), next = nextOf.get(e);
    const L = Math.hypot(e.x1 - e.x0, e.z1 - e.z0);
    const dx = (e.x1 - e.x0) / L, dz = (e.z1 - e.z0) / L;
    const s0 = prev ? 0 : inset, s1 = next ? L : L - inset;
    if (s1 - s0 < 0.2) continue;
    if (!prev && !next && s1 - s0 < minLen) continue;
    const a = [e.x0 + dx * s0, e.z0 + dz * s0], b = [e.x0 + dx * s1, e.z0 + dz * s1];
    const n = [e.nx, e.nz];
    const o0 = prev ? mitre(e.x0, e.z0, [prev.nx, prev.nz], n) : [a[0] + n[0] * out, a[1] + n[1] * out];
    const o1 = next ? mitre(e.x1, e.z1, n, [next.nx, next.nz]) : [b[0] + n[0] * out, b[1] + n[1] * out];
    const [y0, y1] = yr(e), col = colOf(e);
    const S = 0.5;
    acc.near = (fades && e.info.near) || 0;
    // Front, top and soffit, in metres along the wall for the stone grain.
    const u0 = u.get(e) ?? 0, ul = u0 + (s1 - s0);
    acc.quad([o0[0], y0, o0[1]], [o1[0], y0, o1[1]], [o1[0], y1, o1[1]], [o0[0], y1, o0[1]], [n[0], 0, n[1]], [[u0 * S, y0 * S], [ul * S, y0 * S], [ul * S, y1 * S], [u0 * S, y1 * S]], col);
    acc.quad([a[0], y1, a[1]], [o0[0], y1, o0[1]], [o1[0], y1, o1[1]], [b[0], y1, b[1]], [0, 1, 0], [[u0 * S, 0], [u0 * S, out * S], [ul * S, out * S], [ul * S, 0]], col);
    acc.quad([o0[0], y0, o0[1]], [a[0], y0, a[1]], [b[0], y0, b[1]], [o1[0], y0, o1[1]], [0, -1, 0], [[u0 * S, out * S], [u0 * S, 0], [ul * S, 0], [ul * S, out * S]], col);
    if (!prev) acc.quad([a[0], y0, a[1]], [o0[0], y0, o0[1]], [o0[0], y1, o0[1]], [a[0], y1, a[1]], [-dx, 0, -dz], [[0, y0 * S], [out * S, y0 * S], [out * S, y1 * S], [0, y1 * S]], col);
    if (!next) acc.quad([o1[0], y0, o1[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [o1[0], y1, o1[1]], [dx, 0, dz], [[0, y0 * S], [out * S, y0 * S], [out * S, y1 * S], [0, y1 * S]], col);
    if (next) u.set(next, ul);
    runs.push({ e, a, b, o0, o1, u0, free0: !prev, free1: !next });
  }
  acc.near = 0;
  return runs;
}

// Box along a wall: from (x0, z0) to (x1, z1) on the wall line, d0..d1
// out along the normal (nx, nz), y0..y1 high. The face against the wall is left out.
function orientedBox(acc, x0, z0, x1, z1, nx, nz, d0, d1, y0, y1, col) {
  const P = (x, z, d, y) => [x + nx * d, y, z + nz * d];
  const L = Math.hypot(x1 - x0, z1 - z0), dx = (x1 - x0) / L, dz = (z1 - z0) / L;
  const uv = [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]];
  acc.quad(P(x0, z0, d1, y0), P(x1, z1, d1, y0), P(x1, z1, d1, y1), P(x0, z0, d1, y1), [nx, 0, nz], uv, col);
  acc.quad(P(x0, z0, d0, y1), P(x0, z0, d1, y1), P(x1, z1, d1, y1), P(x1, z1, d0, y1), [0, 1, 0], uv, col);
  acc.quad(P(x0, z0, d1, y0), P(x0, z0, d0, y0), P(x1, z1, d0, y0), P(x1, z1, d1, y0), [0, -1, 0], uv, col);
  acc.quad(P(x0, z0, d0, y0), P(x0, z0, d1, y0), P(x0, z0, d1, y1), P(x0, z0, d0, y1), [-dx, 0, -dz], uv, col);
  acc.quad(P(x1, z1, d1, y0), P(x1, z1, d0, y0), P(x1, z1, d0, y1), P(x1, z1, d1, y1), [dx, 0, dz], uv, col);
}
