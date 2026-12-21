// The way each street is driven: the one-way sections of the Métropole's
// road data (tools/city/web_oneway.py, oneWay.json), laid on a map of RES m
// cells over the game's grid.
//
// A cell of a one-way section holds the way of its traffic (one of 32), and
// whether the bicycles (a « double sens cyclable ») and the buses (a bus
// lane against the traffic) may go the other way. Where two sections cross
// at a sharp angle (a junction) the cell is left open both ways. The
// traffic keeps to it (traffic.js wayOk), the parked cars face it
// (parkedCars.js), the « sens interdit » signs stand where it says
// (streetFurniture.js).

import data from './oneWay.json';

const RES = 2;
// Cell bits: the way (0-31) in 0-4, bicycles both ways 5, buses both ways
// 6, one way 7. JUNCTION: two ways meet.
const ONE = 128, BIKES = 32, BUSES = 64, JUNCTION = 255;
// (a section's edge reaches this further than its half width: the cells
// along its kerbs, the parked rows)
const EDGE = 1.0;

// ?sanssens: no one-way street (a comparison).
const OFF = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sanssens');

function decodeLine(flat, o) {
  let x = flat[o] / 100, z = flat[o + 1] / 100;
  const pts = [x, z];
  for (let k = o + 2; k + 1 < flat.length; k += 2) {
    x += flat[k] / 100; z += flat[k + 1] / 100;
    pts.push(x, z);
  }
  return pts;
}

// The map, built once for a grid (grid.oneWay).
export function oneWayOf(grid) {
  if (grid.oneWay !== undefined) return grid.oneWay;
  if (OFF) return (grid.oneWay = null);
  const x0 = grid.minX, z0 = grid.minZ;
  const w = Math.ceil(grid.w / RES), h = Math.ceil(grid.h / RES);
  const a = new Uint8Array(w * h);
  for (const flat of data.ways) {
    const flags = flat[0], half = flat[1] / 10 + EDGE;
    const pts = decodeLine(flat, 2);
    for (let k = 0; k + 3 < pts.length; k += 2) {
      const ax = pts[k], az = pts[k + 1], bx = pts[k + 2], bz = pts[k + 3];
      const L = Math.hypot(bx - ax, bz - az);
      if (L < 0.05) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      const way = Math.round((Math.atan2(ux, uz) / (Math.PI * 2)) * 32) & 31;
      const code = ONE | way | (flags & 1 ? BIKES : 0) | (flags & 2 ? BUSES : 0);
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - half - x0) / RES)), i1 = Math.min(w - 1, Math.floor((Math.max(ax, bx) + half - x0) / RES));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz) - half - z0) / RES)), j1 = Math.min(h - 1, Math.floor((Math.max(az, bz) + half - z0) / RES));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const cx = x0 + (i + 0.5) * RES - ax, cz = z0 + (j + 0.5) * RES - az;
          const t = cx * ux + cz * uz;
          if (t < -RES * 0.5 || t > L + RES * 0.5) continue;
          if (Math.abs(cx * uz - cz * ux) > half) continue;
          const c = j * w + i, o = a[c];
          if (o === 0) { a[c] = code; continue; }
          if (o === JUNCTION) continue;
          // (two ways in one cell: the same street bending, else a junction)
          const d = (((o & 31) - way + 48) & 31) - 16;
          if (Math.abs(d) > 4) a[c] = JUNCTION;
        }
      }
    }
  }
  return (grid.oneWay = { a, w, h, x0, z0 });
}

// The way of a one-way street at (x, z) as a heading (forward = (sin h,
// cos h)), or null off them (and at their junctions).
export function oneWayAt(ow, x, z) {
  if (!ow) return null;
  const i = Math.floor((x - ow.x0) / RES), j = Math.floor((z - ow.z0) / RES);
  if (i < 0 || j < 0 || i >= ow.w || j >= ow.h) return null;
  const c = ow.a[j * ow.w + i];
  if (!(c & ONE) || c === JUNCTION) return null;
  return ((c & 31) / 32) * Math.PI * 2;
}

// Whether a vehicle may go (fx, fz) at (x, z): not against a one-way
// street's traffic (bicycles and buses where they may).
export function wayOk(ow, x, z, fx, fz, bus = false, cycle = false) {
  if (!ow) return true;
  const i = Math.floor((x - ow.x0) / RES), j = Math.floor((z - ow.z0) / RES);
  if (i < 0 || j < 0 || i >= ow.w || j >= ow.h) return true;
  const c = ow.a[j * ow.w + i];
  if (!(c & ONE) || c === JUNCTION) return true;
  if ((cycle && c & BIKES) || (bus && c & BUSES)) return true;
  const h = ((c & 31) / 32) * Math.PI * 2;
  return fx * Math.sin(h) + fz * Math.cos(h) > -0.35 * Math.hypot(fx, fz);
}

// The « sens interdit » signs: [{ x, z, ry, bikes }].
export function noEntrySigns() {
  if (OFF) return [];
  return data.signs.map(([x, z, h, b]) => ({ x: x / 100, z: z / 100, ry: (h / 256) * Math.PI * 2, bikes: !!b }));
}
