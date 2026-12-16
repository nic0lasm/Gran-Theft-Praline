// The kerbs of the streets as the Métropole surveyed them (kerbs.json,
// tools/city/web_kerbs.py: the PCRS's road limits where they part
// carriageway from pavement). The ground comes in 1 m cells, a staircase
// along every street that slants across the grid: the kerb the ground
// shader draws (groundDetail.js) follows these lines instead, and the cells
// the ground is painted with take their side of them.
//
// kerbField(grid): per cell, the signed distance to the nearest kerb line
// (metres, < 0 on the carriageway) and how much it is to be trusted there
// (1 near a line, fading to 0 by FAR metres from it and past its ends),
// worked out at once.
//
// kerbEdge(grid, T): the kerb the ground is drawn with, per cell (metres,
// < 0 on the carriageway): the surveyed lines where there are some, else
// the cells' own edge smoothed (a blur of their distance that straightens
// the staircase into the street's line and rounds the corners a little).

import kerbs from './kerbs.json';

// Out to where the lines decide (metres), and how far they reach past
// their ends (a kerb lowered at a crossing, the data stopping).
const FAR = 3.5, NEAR = 2.5, PAST = 1.5;

export function kerbField(grid) {
  const W = grid.w, H = grid.h, n = W * H;
  const sd = new Float32Array(n), wt = new Float32Array(n);
  const best = new Float32Array(n).fill(1e9), perp = new Float32Array(n);
  const R = FAR + 0.75;
  for (const fl of kerbs.lines) {
    const m = fl.length / 2;
    let x = fl[0] / 100, z = fl[1] / 100;
    for (let k = 1; k < m; k++) {
      const ax = x, az = z;
      x += fl[2 * k] / 100; z += fl[2 * k + 1] / 100;
      const abx = x - ax, abz = z - az, L2 = abx * abx + abz * abz;
      if (L2 < 1e-6) continue;
      const L = Math.sqrt(L2), first = k === 1, last = k === m - 1;
      // (the line's open ends reach PAST beyond, fading)
      const t0 = first ? -PAST / L : 0, t1 = last ? 1 + PAST / L : 1;
      const ix0 = Math.max(0, Math.floor(Math.min(ax, x) - R - grid.minX)), ix1 = Math.min(W - 1, Math.floor(Math.max(ax, x) + R - grid.minX));
      const iz0 = Math.max(0, Math.floor(Math.min(az, z) - R - grid.minZ)), iz1 = Math.min(H - 1, Math.floor(Math.max(az, z) + R - grid.minZ));
      for (let iz = iz0; iz <= iz1; iz++) {
        const pz = grid.minZ + iz + 0.5 - az;
        for (let ix = ix0; ix <= ix1; ix++) {
          const px = grid.minX + ix + 0.5 - ax;
          const tr = (px * abx + pz * abz) / L2;
          if (tr < t0 || tr > t1) continue;
          const t = Math.max(0, Math.min(1, tr));
          const dx = px - abx * t, dz = pz - abz * t, d2 = dx * dx + dz * dz;
          if (d2 > FAR * FAR) continue;
          const i = iz * W + ix;
          // Past a corner both segments are as near: the one the point
          // stands square to gives the side.
          const cr = abx * pz - abz * px, pp = Math.abs(cr) / (L * Math.sqrt(d2) + 1e-6);
          if (d2 < best[i] - 1e-4 || (d2 < best[i] + 1e-4 && pp > perp[i])) {
            best[i] = d2; perp[i] = pp;
            const d = Math.sqrt(d2);
            // (the carriageway on the line's left: +x of +z)
            sd[i] = cr < 0 ? -d : d;
            const past = tr < 0 ? -tr * L : tr > 1 ? (tr - 1) * L : 0;
            wt[i] = (1 - smooth(NEAR, FAR, d)) * (1 - smooth(0, PAST, past));
          }
        }
      }
    }
  }
  return { sd, w: wt };
}

export function kerbEdge(grid, T) {
  const W = grid.w, H = grid.h, n = W * H;
  const toRoad = grid.distanceField((t) => t === T.ROAD, 9);
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) e[i] = grid.cells[i] === T.ROAD ? -(Math.min(grid.distEdge[i], 9) - 0.5) : toRoad[i] - 0.5;
  const blur = boxBlur(e, W, H, 2, 2);
  const { sd, w } = kerbField(grid);
  for (let i = 0; i < n; i++) {
    // (the blur moves the edge less than a cell: narrow strips stay)
    const b = Math.max(e[i] - 1, Math.min(e[i] + 1, blur[i]));
    e[i] = b + (sd[i] - b) * w[i];
  }
  // A strip of the grid the kerb lines take back whole (a pavement sliver
  // of the raster in the middle of the road, or the reverse) ends just
  // under the edge on its new side with no edge in sight: the road map
  // painted a dark gutter there, the ground shader a curb. Away from any
  // cell of the other side (2 m), it goes well inside its side.
  // (only cells within 2 of the edge can be such; their 5 × 5 round looked at)
  const ghost = [];
  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const i = z * W + x, v = e[i];
      if (v <= -2 || v >= 2) continue;
      const side = v > 0;
      let other = false;
      for (let dz = -2; dz <= 2 && !other; dz++) {
        const zz = z + dz;
        if (zz < 0 || zz >= H) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < W && (e[zz * W + xx] > 0) !== side) { other = true; break; }
        }
      }
      if (!other) ghost.push(i);
    }
  }
  for (const i of ghost) e[i] = e[i] > 0 ? 2 : -2;
  grid.kerbEdge = e;
  return e;
}

// Box blur, `passes` times, of radius r (two passes of 2: about a Gaussian
// of 2 m), by running sums.
function boxBlur(src, W, H, r, passes) {
  let a = src.slice(), b = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let z = 0; z < H; z++) {
      const o = z * W;
      let s = a[o] * (r + 1);
      for (let x = 1; x <= r; x++) s += a[o + Math.min(x, W - 1)];
      for (let x = 0; x < W; x++) {
        b[o + x] = s * k;
        s += a[o + Math.min(x + r + 1, W - 1)] - a[o + Math.max(x - r, 0)];
      }
    }
    // (down the columns, row by row: a running sum per column)
    const sum = new Float32Array(W);
    for (let x = 0; x < W; x++) sum[x] = b[x] * (r + 1);
    for (let z = 1; z <= r; z++) { const o = Math.min(z, H - 1) * W; for (let x = 0; x < W; x++) sum[x] += b[o + x]; }
    for (let z = 0; z < H; z++) {
      const o = z * W, add = Math.min(z + r + 1, H - 1) * W, sub = Math.max(z - r, 0) * W;
      for (let x = 0; x < W; x++) {
        a[o + x] = sum[x] * k;
        sum[x] += b[add + x] - b[sub + x];
      }
    }
  }
  return a;
}

function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
