// How high the buildings really stand, cell by cell: the tops of the
// city's buildings (their roofs as the GLB and the roof survey give them,
// the great monuments' too) rasterised on 2 m cells, in decimetres, while
// world.js reads the buildings (addGlbBuildings). The grid knows where a
// building stands (T.BUILD), not how high: what flies over the city (a
// helicopter, a wreck coming down, a parachute) asks here.
//
// top(x, z): the height of the roof over (x, z) where the world's grid
// has a building, 0 elsewhere. A building cell the raster missed (a sliver
// between two footprints, a courtyard the grid fills) takes the highest
// roof round it, else DEFAULT.

import { T } from './grid.js';

const S = 2; // metres per cell
const DEFAULT = 18; // (a Lyon building of five storeys and its roof)

export class RoofTops {
  constructor(grid) {
    this.grid = grid;
    this.x0 = grid.minX; this.z0 = grid.minZ;
    this.nx = Math.ceil(grid.w / S); this.nz = Math.ceil(grid.h / S);
    this.h = new Uint16Array(this.nx * this.nz);
  }

  put(i, j, y) {
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz || !(y > 0)) return;
    const k = j * this.nx + i, v = Math.min(65535, Math.round(y * 10));
    if (v > this.h[k]) this.h[k] = v;
  }

  // An upward face of a building (a, b, c: {x, y, z}); at: the height over
  // a point when the face is not the roof drawn (a real roof's pans), else
  // the face's own plane.
  tri(a, b, c, at = null) {
    const ax = (a.x - this.x0) / S, az = (a.z - this.z0) / S, bx = (b.x - this.x0) / S, bz = (b.z - this.z0) / S, cx = (c.x - this.x0) / S, cz = (c.z - this.z0) / S;
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    // (its corners always count: a face smaller than a cell still marks it)
    for (const v of [a, b, c]) this.put(Math.floor((v.x - this.x0) / S), Math.floor((v.z - this.z0) / S), at ? at(v.x, v.z) : v.y);
    if (Math.abs(d) < 1e-9) return;
    const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx))), i1 = Math.min(this.nx - 1, Math.ceil(Math.max(ax, bx, cx)));
    const j0 = Math.max(0, Math.floor(Math.min(az, bz, cz))), j1 = Math.min(this.nz - 1, Math.ceil(Math.max(az, bz, cz)));
    for (let j = j0; j <= j1; j++) {
      const pz = j + 0.5;
      for (let i = i0; i <= i1; i++) {
        const px = i + 0.5;
        const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d;
        const l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d;
        const l3 = 1 - l1 - l2;
        if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
        this.put(i, j, at ? at(this.x0 + px * S, this.z0 + pz * S) : l1 * a.y + l2 * b.y + l3 * c.y);
      }
    }
  }

  // The raster's own value (metres, 0: none).
  raw(x, z) {
    const i = Math.floor((x - this.x0) / S), j = Math.floor((z - this.z0) / S);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return 0;
    return this.h[j * this.nx + i] / 10;
  }

  top(x, z) {
    if (this.grid.type(x, z) !== T.BUILD) return 0;
    const i = Math.floor((x - this.x0) / S), j = Math.floor((z - this.z0) / S);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) return DEFAULT;
    const v = this.h[j * this.nx + i];
    if (v) return v / 10;
    let m = 0;
    for (let r = 1; r <= 3 && !m; r++) {
      for (let jj = Math.max(0, j - r); jj <= Math.min(this.nz - 1, j + r); jj++) {
        for (let ii = Math.max(0, i - r); ii <= Math.min(this.nx - 1, i + r); ii++) m = Math.max(m, this.h[jj * this.nx + ii]);
      }
    }
    return m ? m / 10 : DEFAULT;
  }
}
