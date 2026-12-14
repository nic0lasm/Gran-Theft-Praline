// Where the city stands: the game's zone and place Bellecour, in the game's
// frame (the IGN slice of rue de la République's: the real-city frame of
// tools/city moved by -166.55, -36.35). Mirrors tools/city/web_zone.py,
// which cuts the real data to the same zone.

import far from './farCity.json';

// The grid: the Presqu'île from the north of the Cordeliers down past place
// Bellecour into Ainay, between the Saône and the Rhône, north up the
// Croix-Rousse, and across the Saône Vieux Lyon from Saint-Paul to
// Saint-Georges and the hill of Fourvière above it, across the Rhône its
// left bank from the pont Lafayette down to the pont Gallieni, and south of Ainay
// the rest of the Presqu'île down to place Carnot and the front of the
// station of Perrache (whole metres).
export const ZONE = { minX: -1360, maxX: 730, minZ: -1590, maxZ: 1400 };
// Real-city frame (tools/city) to the game's.
export const CITY = { x: -166.55, z: -36.35 };

// Place Bellecour: the quadrilateral of its gravel and lawns
// (tools/city/web_bellecour_place.py), NW, NE, SE, SW, in the game's frame.
const C = [-112.6, 596.8], U = [0.971, 0.239], V = [-0.239, 0.971];
const QUAD = [[-119.0, -100.9], [156.0, -71.8], [137.1, 91.5], [-163.3, 90.6]];
export const SQUARE = QUAD.map(([u, v]) => ({ x: C[0] + u * U[0] + v * V[0] + CITY.x, z: C[1] + u * U[1] + v * V[1] + CITY.z }));

// A point of the square from its fractions: s from the west side (0) to the
// east side (1), t from the north side (0) to the south side (1); beyond
// 0..1, the same map carried on (the streets round it).
export function squareAt(s, t) {
  const [nw, ne, se, sw] = SQUARE;
  const a = (1 - s) * (1 - t), b = s * (1 - t), c = s * t, d = (1 - s) * t;
  return { x: a * nw.x + b * ne.x + c * se.x + d * sw.x, z: a * nw.z + b * ne.z + c * se.z + d * sw.z };
}

// The square's (s, t) of a point (Newton on the bilinear map).
export function squareST(x, z) {
  const [nw, ne, se, sw] = SQUARE;
  let s = 0.5, t = 0.5;
  for (let k = 0; k < 30; k++) {
    const p = squareAt(s, t);
    const fx = p.x - x, fz = p.z - z;
    const dsx = (1 - t) * (ne.x - nw.x) + t * (se.x - sw.x), dsz = (1 - t) * (ne.z - nw.z) + t * (se.z - sw.z);
    const dtx = (1 - s) * (sw.x - nw.x) + s * (se.x - ne.x), dtz = (1 - s) * (sw.z - nw.z) + s * (se.z - ne.z);
    const det = dsx * dtz - dtx * dsz;
    const a = (fx * dtz - dtx * fz) / det, b = (dsx * fz - fx * dsz) / det;
    s -= a; t -= b;
    if (Math.abs(a) + Math.abs(b) < 1e-8) break;
  }
  return { s, t };
}

// The square's own axes at (s, t): east (along s) and south (along t), unit
// vectors, and the turn (about y, as three's rotation.y) that takes the
// game's +x onto its east axis.
export function squareAxes(s, t) {
  const [nw, ne, se, sw] = SQUARE;
  let ex = (1 - t) * (ne.x - nw.x) + t * (se.x - sw.x), ez = (1 - t) * (ne.z - nw.z) + t * (se.z - sw.z);
  let sx = (1 - s) * (sw.x - nw.x) + s * (se.x - ne.x), sz = (1 - s) * (sw.z - nw.z) + s * (se.z - ne.z);
  const le = Math.hypot(ex, ez), ls = Math.hypot(sx, sz);
  ex /= le; ez /= le; sx /= ls; sz /= ls;
  return { ex, ez, sx, sz, ry: -Math.atan2(ez, ex) };
}

export function inSquare(x, z, m = 0) {
  const { s, t } = squareST(x, z);
  const ms = m / 290, mt = m / 180;
  return s >= ms && s <= 1 - ms && t >= mt && t <= 1 - mt;
}

// ---- The real ground round the zone ----------------------------------------
// The Métropole's spot heights every 8 m (farCity.json, web_far.py), in the
// game's frame: the far banks, the hills. Bilinear; null off the survey.

const TER = far.terrain;
export function terrainAt(x, z) {
  const fx = (x - TER.x0) / TER.step, fz = (z - TER.z0) / TER.step;
  if (fx < 0 || fz < 0 || fx > TER.nx - 1 || fz > TER.nz - 1) return null;
  const i = Math.min(TER.nx - 2, Math.floor(fx)), j = Math.min(TER.nz - 2, Math.floor(fz));
  const tx = fx - i, tz = fz - j, h = TER.h, n = TER.nx;
  const a = h[j * n + i], b = h[j * n + i + 1], c = h[(j + 1) * n + i], d = h[(j + 1) * n + i + 1];
  return ((a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz) / 10;
}
