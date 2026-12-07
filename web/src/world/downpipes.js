// Downpipes ("descentes d'eau pluviale") on the street walls of the slice:
// from the gutter behind the roof cornice a swan neck comes down to the
// wall, then a zinc pipe held by collars runs down the facade to a cast-iron
// boot (the "dauphin") that bends out over the pavement. One on each street
// run of a building, near its party wall or its corner, a second on the long
// fronts; always between the windows (and their shutters), clear of the
// shops, the doors, the numbers and the street plates.
//
// The pipes go into the shopfronts' frames (no new material).

import { T } from './grid.js';
import { BAY_W, BAYS, GROUND_H } from './textures.js';
import { lin } from './frontKit.js';
import { hashString, makeRng, Buckets } from '../util.js';

const PERIOD = BAY_W * BAYS;
const R = 0.05, DC = 0.1; // pipe radius, axis out from the wall
const ZINC = ['#8b9094', '#7f8589', '#959a9c'];
const BOOTS = ['#26292a', '#2b2f2d', '#2f3a33', '#3a2f2a'];

// A tube between two points of the wall's frame, its back (against the
// wall) left out: smooth normals, uvs in metres for the grain.
function tube(acc, F, a, b, r, col, sides = 8) {
  const A = F.P(a[0], a[1], a[2]), B = F.P(b[0], b[1], b[2]);
  const ax = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = Math.hypot(...ax);
  ax[0] /= l; ax[1] /= l; ax[2] /= l;
  const e1 = F.T; // along the wall: square to the axis, which stays in the N-up plane
  const e2 = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
  if (e2[0] * F.N[0] + e2[2] * F.N[2] < 0) { e2[0] = -e2[0]; e2[1] = -e2[1]; e2[2] = -e2[2]; }
  const dir = (k) => {
    const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    return [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s];
  };
  for (let k = 0; k < sides; k++) {
    if (Math.sin(((k + 0.5) / sides) * Math.PI * 2) < -0.5) continue; // facing the wall
    const d0 = dir(k), d1 = dir(k + 1);
    const v = (P, d) => [P[0] + d[0] * r, P[1] + d[1] * r, P[2] + d[2] * r];
    const q = [v(A, d0), v(A, d1), v(B, d1), v(B, d0)], n = [d0, d1, d1, d0];
    const u0 = (k / sides) * 0.4, u1 = ((k + 1) / sides) * 0.4, uv = [[u0, 0], [u1, 0], [u1, l], [u0, l]];
    // Wound to face out (as Acc.quad does).
    const p1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], p2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
    const out = (p1[1] * p2[2] - p1[2] * p2[1]) * (d0[0] + d1[0]) + (p1[2] * p2[0] - p1[0] * p2[2]) * (d0[1] + d1[1]) + (p1[0] * p2[1] - p1[1] * p2[0]) * (d0[2] + d1[2]);
    for (const i of out >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) {
      acc.p.push(q[i][0], q[i][1], q[i][2]);
      acc.n.push(n[i][0], n[i][1], n[i][2]);
      acc.uv.push(uv[i][0], uv[i][1]);
      acc.c.push(col[0], col[1], col[2]);
    }
  }
}

// walls: world.reliefWalls(); spans: fronts and doors ({x, z, nx, nz, w});
// numbers and plates as planned by entrances.js. Returns where the pipes are.
export function addDownpipes(world, acc, walls, spans, numbers, plates) {
  const g = world.grid, dr = world.distRoad, windows = world.facadeWindows || [];
  // Things on the walls a pipe keeps clear of: [x, z, nx, nz, half width].
  // Down by the pavement the shops, the doors and the numbers (where a shop
  // fills the wall the pipe goes into the top of its front, as the real
  // ones are boxed in); up on the string course the street plates.
  const low = [], high = [];
  for (const s of spans) low.push([s.x, s.z, s.nx, s.nz, s.w / 2 + 0.18]);
  for (const n of numbers) low.push([n.x, n.z, n.nx, n.nz, 0.3]);
  for (const p of plates) {
    const s = 0.35 + 0.75;
    high.push([p.x + p.ix * s, p.z + p.iz * s, p.nx, p.nz, 0.95]);
  }
  const blocked = (keep, x, z, nx, nz) => keep.some(([kx, kz, knx, knz, h]) => {
    if (knx * nx + knz * nz < 0.85) return false;
    const dx = x - kx, dz = z - kz;
    return Math.abs(dx * knx + dz * knz) < 0.6 && Math.abs(dx * knz - dz * knx) < h;
  });
  // (kept in cells: per wall only what stands near it)
  const cells = (list) => { const b = new Buckets(); for (const k of list) b.add(k, k[0], k[1]); return b; };
  const lowB = cells(low), highB = cells(high);
  const reach = low.concat(high).reduce((m, k) => Math.max(m, k[4]), 0) + 1;
  const placed = new Buckets();
  // One pipe in 6 m along a line of fronts at most.
  const near = (x, z, nx, nz) => placed.near(x - 6, z - 6, x + 6, z + 6).some((o) => o.nx * nx + o.nz * nz > 0.85 && Math.abs((x - o.x) * nx + (z - o.z) * nz) < 0.6 && Math.hypot(x - o.x, z - o.z) < 6);
  const out = [];
  for (const w of walls) {
    if (!w.info.glb) continue;
    const list = windows[w.info.style] || [];
    const tx = w.nz, tz = -w.nx;
    const a0 = w.x0 * tx + w.z0 * tz + w.info.uOff;
    const L = w.segs[w.segs.length - 1].s1;
    if (L < 5) continue;
    const xa = w.x0, za = w.z0, xb = w.x0 + tx * L, zb = w.z0 + tz * L;
    const box = [Math.min(xa, xb) - reach, Math.min(za, zb) - reach, Math.max(xa, xb) + reach, Math.max(za, zb) + reach];
    const lowW = lowB.near(...box), highW = highB.near(...box);
    const topAt = (s) => { const sg = w.segs.find((q) => q.s0 <= s && q.s1 >= s); return sg ? sg.top : 0; };
    // Clear of every window and its folded shutters, on all floors.
    const clearOfWindows = (s) => list.every((win) => {
      const ext = (win.leaves && win.leaves.kind === 'bois' ? 0.9 : 0.32) + R + 0.06;
      const lo = win.x0 - ext, span = win.x1 + ext - lo;
      return ((((s + a0 - lo) % PERIOD) + PERIOD) % PERIOD) >= span;
    });
    const street = (s) => {
      const mx = w.x0 + tx * s + w.nx * 1.5, mz = w.z0 + tz * s + w.nz * 1.5;
      if (g.type(mx, mz) === T.BUILD) return false;
      const ix = g.ix(mx), iz = g.iz(mz);
      return g.inside(ix, iz) && dr[iz * g.w + ix] < 14;
    };
    const rng = makeRng(hashString('descente' + w.x0.toFixed(1) + w.z0.toFixed(1)));
    const ends = rng() < 0.5 ? [0, 1] : [1, 0];
    const n = L >= 16 ? 2 : 1;
    for (const e of ends.slice(0, n)) {
      // From the end inwards, the first place clear of everything, or else
      // the first clear of the windows and plates.
      let best = null;
      for (let k = 0; k < 40; k++) {
        const s = e ? L - 0.3 - k * 0.1 : 0.3 + k * 0.1;
        if (s < 0.3 || s > L - 0.3) continue;
        const top = topAt(s);
        if (top < GROUND_H + 3 || !street(s)) break;
        const x = w.x0 + tx * s, z = w.z0 + tz * s;
        if (!clearOfWindows(s) || blocked(highW, x, z, w.nx, w.nz) || near(x, z, w.nx, w.nz)) continue;
        const full = !blocked(lowW, x, z, w.nx, w.nz);
        if (full || !best) best = { x, z, nx: w.nx, nz: w.nz, top, full, tint: w.tint };
        if (full) break;
      }
      if (!best) continue;
      pipe(acc, best, rng);
      out.push(best);
      placed.add(best, best.x, best.z);
    }
  }
  return out;
}

function pipe(acc, f, rng) {
  const tx = f.nz, tz = -f.nx;
  const F = {
    P: (u, v, d) => [f.x + tx * u + f.nx * d, v, f.z + tz * u + f.nz * d],
    T: [tx, 0, tz], N: [f.nx, 0, f.nz],
  };
  // Zinc, or painted the colour of the wall it runs down.
  const zinc = f.tint && rng() < 0.25 ? f.tint.map((v) => v * 0.55) : lin(rng.pick(ZINC));
  const boot = lin(rng.pick(BOOTS));
  const yTop = f.top - 0.52, yWall = yTop - 0.4, yBoot = f.full ? 1.85 : 3.9;
  // Swan neck from under the cornice to the wall.
  tube(acc, F, [0, yTop + 0.02, 0.34], [0, yTop - 0.06, 0.34], R * 1.25, zinc);
  tube(acc, F, [0, yTop - 0.06, 0.34], [0, yWall, DC], R, zinc);
  // The run down the wall, its collars every two metres.
  tube(acc, F, [0, yWall, DC], [0, yBoot, DC], R, zinc);
  for (let y = yWall - 0.35; y > yBoot + 0.4; y -= 2.0) tube(acc, F, [0, y - 0.025, DC], [0, y + 0.025, DC], R + 0.012, zinc, 6);
  if (!f.full) return; // into the top of the shopfront
  // The cast-iron boot: a socket, the shaft, its foot bent out to the gutter.
  tube(acc, F, [0, yBoot - 0.02, DC], [0, yBoot + 0.07, DC], R + 0.022, boot);
  tube(acc, F, [0, yBoot, DC], [0, 0.32, DC], R + 0.012, boot);
  tube(acc, F, [0, 0.32, DC], [0, 0.14, DC + 0.07], R + 0.012, boot);
  tube(acc, F, [0, 0.14, DC + 0.07], [0, 0.03, DC + 0.22], R + 0.012, boot);
}
