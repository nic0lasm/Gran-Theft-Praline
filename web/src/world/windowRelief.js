// Relief on the painted windows of the upper floors. The facade textures
// (facades.js) paint every window flat; on the walls that face a street the
// stonework round each one is built in 3D over the painting and mapped with
// the same texture, so it carries the very pixels it covers: the sill, the
// moulded surround of the stone fronts or the raised band of the rendered
// walls, the lintel and its keystone, the ledge, consoles and pediment of
// the noble floor, and the louvred shutters folded back against the wall.
// The glass stays on the wall, so it reads set back behind the stone.
//
// The relief is cut in chunks drawn with the building materials (no new
// material, no shader), shown near the camera only, from 'haute' up: further
// away it is lost in the pixels.

import * as THREE from 'three';
import { Grow } from '../util.js';
import { T } from './grid.js';
import { BAY_W, BAYS, FLOOR_H, FLOORS, GROUND_H } from './textures.js';
import { NEAR } from './sliceBlocks.js';
import { reliefAt } from './relief.js';
import { stillTree } from '../render/matrices.js';

const PERIOD = BAY_W * BAYS, TILE = FLOOR_H * FLOORS;
const MAT = [1, 2, 4]; // building material of each facade style
const CHUNK = 96;
const RANGE = { ultra: 110, haute: 75 }; // metres: a 10 cm sill is under a pixel beyond
const ROOFS = 30; // metres over the ground: the highest sills
const AHEAD = 120, BUILD_MS = 2; // built that far ahead of the reach, that long a frame
const PXU = BAY_W / 160, PXV = FLOOR_H / 160; // metres per texture pixel
// (a quad's corners in the world, and its two triangles either way round)
const QX = new Float64Array(4), QY = new Float64Array(4), QZ = new Float64Array(4);
const QUAD = [0, 1, 2, 0, 2, 3], QUAD_R = [0, 2, 1, 0, 3, 2], TRI = [0, 1, 2], TRI_R = [0, 2, 1];

// walls: [{ x0, z0, nx, nz, info, tint, segs: [{ s0, s1, top }] }], each a
// straight run of wall along t = (nz, -nx) from (x0, z0), the segments
// measured along it with the height of the wall over them.
// windows: per facade style, the list painted by makeFacade.
export function buildWindowRelief(world, walls, windows) {
  const g = world.grid, dr = world.distRoad;
  const chunks = new Map();
  // (the walls of a photographed block in chunks of their own, hidden
  // while the block is the photograph's: sliceBlocks.js)
  const chunkAt = (x, z, near) => {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), k = `${cx},${cz},${near}`;
    let c = chunks.get(k);
    if (!c) { c = { cx, cz, near, tasks: [], mesh: null }; chunks.set(k, c); }
    return c;
  };
  let count = 0;
  const sills = []; // the window sills on the streets (illuminations.js)
  for (const w of walls) {
    const style = w.info.style, list = windows[style];
    if (!list) continue;
    const tx = w.nz, tz = -w.nx;
    const a0 = w.x0 * tx + w.z0 * tz + w.info.uOff; // texture abscissa of the run's start
    const L = w.segs[w.segs.length - 1].s1;
    // Height of the wall all along [s0, s1], 0 where the run does not cover it.
    const topOver = (s0, s1) => {
      if (s0 < w.segs[0].s0 + 0.05 || s1 > L - 0.05) return 0;
      let top = Infinity, at = s0;
      for (const sg of w.segs) {
        if (sg.s1 <= s0 || sg.s0 >= s1) continue;
        if (sg.s0 > at + 0.05) return 0;
        top = Math.min(top, sg.top);
        at = sg.s1;
      }
      return at >= s1 - 0.05 ? top : 0;
    };
    for (let k = Math.floor(a0 / PERIOD) - 1; k * PERIOD < a0 + L; k++) {
      for (const win of list) {
        const ua = k * PERIOD + win.x0 - a0, ub = k * PERIOD + win.x1 - a0;
        if (ub < 0 || ua > L) continue;
        // Only where the window looks onto a street.
        const sm = (ua + ub) / 2, mx = w.x0 + tx * sm + w.nx * 1.5, mz = w.z0 + tz * sm + w.nz * 1.5;
        if (g.type(mx, mz) === T.BUILD) continue;
        const ix = g.ix(mx), iz = g.iz(mz);
        if (!g.inside(ix, iz) || dr[iz * g.w + ix] > 16) continue;
        const ext = win.leaves && win.leaves.kind === 'bois' ? 0.9 : 0.32;
        const topNear = topOver(ua - 0.32, ub + 0.32), topWide = topOver(ua - ext, ub + ext);
        if (!topNear) continue;
        let c = null;
        for (let j = 0; ; j++) {
          const ya = GROUND_H + j * TILE + win.y0, yb = GROUND_H + j * TILE + win.y1;
          if (yb + 0.45 + 0.55 > topNear) break;
          if (!c) c = chunkAt(w.x0 + tx * sm, w.z0 + tz * sm, w.info.near || 0);
          c.tasks.push([style, w, a0, win, ua, ub, ya, yb, !!(topWide && yb + 0.6 < topWide)]);
          if (!(win.style !== 1 && win.balcony)) sills.push({ x: w.x0 + tx * sm, z: w.z0 + tz * sm, nx: w.nx, nz: w.nz, tx, tz, y: ya, w: ub - ua });
          count++;
        }
      }
    }
  }

  const group = new THREE.Group();
  group.name = 'windowRelief';
  stillTree(group); // (nothing in it moves once in place: matrices.js)
  // The chunks are built when the camera first comes near (most of the
  // city is never seen this close in a game): the first frame builds those
  // in reach at once, then those coming into reach are built ahead, a few
  // milliseconds a frame (BUILD_MS), nearest first.
  const list = [...chunks.values()].filter((c) => c.tasks.length).map((c) => ({ ...c, x0: c.cx * CHUNK, z0: c.cz * CHUNK, at: 0, groups: null, builders: null }));
  chunks.clear();
  const out = { group, windows: count, tris: 0, sills, built: 0, chunks: list.length };
  // (some of a chunk's windows, until `until` (ms clock); true once all are in)
  const work = (c, until) => {
    if (!c.groups) {
      c.groups = MAT.map(() => ({ pos: new Grow(), nor: new Grow(), uv: new Grow(), col: new Grow(), nr: new Grow() }));
      c.builders = new Map();
    }
    const T = c.tasks;
    while (c.at < T.length) {
      const [style, w, a0, win, ua, ub, ya, yb, wide] = T[c.at++];
      let G = c.builders.get(w);
      if (!G || G.G !== c.groups[style]) c.builders.set(w, G = new Builder(c.groups[style], w, a0, w.tint));
      addWindow(G, win, ua, ub, ya, yb, wide);
      if ((c.at & 15) === 0 && performance.now() > until) return false;
    }
    finish(c);
    return true;
  };
  const finish = (c) => {
    const geo = new THREE.BufferGeometry();
    const total = c.groups.reduce((s, G) => s + G.pos.length / 3, 0);
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), uv = new Float32Array(total * 2), col = new Float32Array(total * 3), nr = new Float32Array(total);
    let start = 0;
    c.groups.forEach((G, i) => {
      const n = G.pos.length / 3;
      if (!n) return;
      G.pos.copyTo(pos, start * 3); G.nor.copyTo(nor, start * 3); G.uv.copyTo(uv, start * 2); G.col.copyTo(col, start * 3); G.nr.copyTo(nr, start);
      geo.addGroup(start, n, MAT[i]);
      start += n;
    });
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // (on the photographed blocks: they give way to them further out, sliceBlocks.js)
    if (nr.some((v) => v)) geo.setAttribute('aNear', new THREE.BufferAttribute(nr, 1));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, world.materials);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (geo.attributes.aNear) mesh.customDepthMaterial = world.buildingMesh.customDepthMaterial;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    group.add(mesh);
    c.mesh = mesh;
    c.tasks = c.groups = c.builders = null; // (the building lists let go)
    out.tris += total / 3;
    out.built++;
  };
  let first = true;
  world.scene.add(group);
  // Chunks within reach of the camera (distance to the chunk's square).
  out.update = (cam, quality) => {
    const r = RANGE[quality] || 0, fade = NEAR.fade.value;
    if (!r) { for (const c of list) if (c.mesh) c.mesh.visible = false; return; }
    const ahead = r + AHEAD, until = performance.now() + (first ? 1e9 : BUILD_MS);
    // (the camera's height over the roofs counts too: from a helicopter the
    // sills below lie beyond the reach, not drawn, not built)
    const up = Math.max(0, cam.y - reliefAt(cam.x, cam.z) - ROOFS), up2 = up * up;
    let next = null, nextD = Infinity;
    for (const c of list) {
      const dx = Math.max(c.x0 - cam.x, 0, cam.x - c.x0 - CHUNK), dz = Math.max(c.z0 - cam.z, 0, cam.z - c.z0 - CHUNK);
      const d2 = dx * dx + dz * dz + up2;
      if (!c.mesh) {
        // (in reach unbuilt, the camera having jumped: built now, whole)
        if (d2 < r * r) work(c, Infinity);
        else if (d2 < ahead * ahead && d2 < nextD) { next = c; nextD = d2; }
      }
      if (c.mesh) c.mesh.visible = d2 < r * r && !(c.near && fade[c.near - 1] >= 1);
    }
    first = false;
    if (next) work(next, until);
  };
  return out;
}

// The pieces round one window: its glass spans [ua, ub] along the wall and
// [ya, yb] in height. `wide`: room on the wall for open shutters.
function addWindow(G, win, ua, ub, ya, yb, wide) {
  const um = (ua + ub) / 2;
  const stone = win.style !== 1;
  // Sill, unless a balcony runs under the window (stone fronts).
  const sill = !(stone && win.balcony);
  if (sill) G.box(ua - 0.19, ub + 0.19, ya - 0.1, ya, 0, 0.1, 'flrtb');
  // Surround: moulded stone, 5 cm proud; the band of a rendered wall, 2.5 cm.
  const sw = stone ? 8 * PXU : 9 * PXU, out = stone ? 0.05 : 0.025;
  const ledge = win.pediment != null;
  const yh = yb + (ledge ? 0.12 : 10 * PXV), y0 = sill ? ya : ya - 2 * PXV;
  G.box(ua - sw, ua, y0, yh, 0, out, sill ? 'flr' : 'flrb');
  G.box(ub, ub + sw, y0, yh, 0, out, sill ? 'flr' : 'flrb');
  G.box(ua, ub, yb, yh, 0, out, 'fb');
  if (ledge) {
    // Noble floor: a ledge on two consoles, a pediment over it.
    const y1 = yb + 10 * PXV, x0 = ua - 13 * PXU, x1 = ub + 13 * PXU;
    G.box(x0 - PXU, x1 + PXU, y1 - 4 * PXV, y1, 0, 0.12, 'flrtb');
    for (const cu of [ua - 9 * PXU, ub + 4 * PXU]) G.box(cu, cu + 5 * PXU, y1 - 16 * PXV, y1 - 4 * PXV, 0, 0.1, 'flrb');
    const rise = win.pediment === 'tri' ? 9 * PXV : 7 * PXV, n = win.pediment === 'tri' ? 2 : 8;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const s = i / n, u = x0 + (x1 - x0) * s;
      pts.push([u, y1 + (win.pediment === 'tri' ? rise * (1 - Math.abs(2 * s - 1)) : rise * 4 * s * (1 - s))]);
    }
    G.gable(pts, y1, 0, 0.07);
  } else if (win.lintel) {
    // Lintel and keystone.
    const y1 = yb + 10 * PXV;
    G.box(ua - 10 * PXU, ub + 10 * PXU, y1, y1 + 6 * PXV, 0, 0.07, 'flrb');
    G.trapezoid(um, 5 * PXU, 8 * PXU, yb, y1 + 6 * PXV, 0, 0.09);
  }
  // Louvred shutters folded back against the wall.
  if (wide && win.leaves && win.leaves.kind === 'bois' && win.closed !== 1) {
    const lw = (ub - ua) / 2;
    const yt = yb + 2 * PXV;
    G.box(ua - 9 * PXU - lw, ua - 11 * PXU, ya, yt, 0.01, 0.045, 'flrtb');
    if (win.closed === 0) G.box(ub + 11 * PXU, ub + 9 * PXU + lw, ya, yt, 0.01, 0.045, 'flrtb');
  }
}

// Triangles in a wall's frame: u along the wall, y up, d out from it. The
// texture is the wall's own: each face shows the pixels of the painting it
// stands on, its sides those of its front's edge, folded back.
class Builder {
  constructor(G, w, a0, tint) {
    this.G = G; this.w = w; this.a0 = a0; this.tint = tint;
    this.tx = w.nz; this.tz = -w.nx;
  }

  P(u, y, d) { const w = this.w; return [w.x0 + this.tx * u + w.nx * d, y, w.z0 + this.tz * u + w.nz * d]; }

  // Three or four corners [u, y, d], their texture points [u, y], an outward hint.
  quad(c, t, hint) {
    const w = this.w, m = c.length;
    for (let k = 0; k < m; k++) {
      const u = c[k][0], d = c[k][2];
      QX[k] = w.x0 + this.tx * u + w.nx * d; QY[k] = c[k][1]; QZ[k] = w.z0 + this.tz * u + w.nz * d;
    }
    const e1x = QX[1] - QX[0], e1y = QY[1] - QY[0], e1z = QZ[1] - QZ[0];
    const e2x = QX[2] - QX[0], e2y = QY[2] - QY[0], e2z = QZ[2] - QZ[0];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    let order = m === 4 ? QUAD : TRI;
    if (nx * hint[0] + ny * hint[1] + nz * hint[2] < 0) { order = m === 4 ? QUAD_R : TRI_R; nx = -nx; ny = -ny; nz = -nz; }
    const G = this.G, a0 = this.a0, tint = this.tint, near = (w.info && w.info.near) || 0;
    for (let j = 0; j < order.length; j++) {
      const i = order[j];
      G.pos.push(QX[i], QY[i], QZ[i]);
      G.nor.push(nx, ny, nz);
      G.uv.push((a0 + t[i][0]) / PERIOD, (t[i][1] - GROUND_H) / TILE);
      G.col.push(tint[0], tint[1], tint[2]);
      G.nr.push(near);
    }
  }

  tri(c, t, hint) { this.quad(c, t, hint); }

  // Box against the wall; faces: f front, l/r the ends at u0/u1, t/b top and bottom.
  box(u0, u1, y0, y1, d0, d1, faces) {
    const N = [this.w.nx, 0, this.w.nz], Tn = [this.tx, 0, this.tz];
    const su = Math.min(1, (u1 - u0) / (d1 - d0)), sy = Math.min(1, (y1 - y0) / (d1 - d0));
    const fu = (d) => (d - d0) * su, fy = (d) => (d - d0) * sy;
    if (faces.includes('f')) this.quad([[u0, y0, d1], [u1, y0, d1], [u1, y1, d1], [u0, y1, d1]], [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], N);
    if (faces.includes('l')) this.quad([[u0, y0, d0], [u0, y0, d1], [u0, y1, d1], [u0, y1, d0]], [[u0, y0], [u0 + fu(d1), y0], [u0 + fu(d1), y1], [u0, y1]], Tn.map((v) => -v));
    if (faces.includes('r')) this.quad([[u1, y0, d0], [u1, y0, d1], [u1, y1, d1], [u1, y1, d0]], [[u1, y0], [u1 - fu(d1), y0], [u1 - fu(d1), y1], [u1, y1]], Tn);
    if (faces.includes('t')) this.quad([[u0, y1, d0], [u1, y1, d0], [u1, y1, d1], [u0, y1, d1]], [[u0, y1], [u1, y1], [u1, y1 - fy(d1)], [u0, y1 - fy(d1)]], [0, 1, 0]);
    if (faces.includes('b')) this.quad([[u0, y0, d0], [u1, y0, d0], [u1, y0, d1], [u0, y0, d1]], [[u0, y0], [u1, y0], [u1, y0 + fy(d1)], [u0, y0 + fy(d1)]], [0, -1, 0]);
  }

  // Keystone: wider at the top (half widths hb at y0, ht at y1).
  trapezoid(um, hb, ht, y0, y1, d0, d1) {
    const N = [this.w.nx, 0, this.w.nz], Tn = [this.tx, 0, this.tz];
    const c = [[um - hb, y0], [um + hb, y0], [um + ht, y1], [um - ht, y1]];
    this.quad(c.map(([u, y]) => [u, y, d1]), c, N);
    const k = (ht - hb) * 0.5;
    this.quad([[um - hb, y0, d0], [um - hb, y0, d1], [um - ht, y1, d1], [um - ht, y1, d0]], [[um - hb, y0], [um - hb + k, y0], [um - ht + k, y1], [um - ht, y1]], Tn.map((v) => -v));
    this.quad([[um + hb, y0, d0], [um + hb, y0, d1], [um + ht, y1, d1], [um + ht, y1, d0]], [[um + hb, y0], [um + hb - k, y0], [um + ht - k, y1], [um + ht, y1]], Tn);
    this.quad([[um - hb, y0, d0], [um + hb, y0, d0], [um + hb, y0, d1], [um - hb, y0, d1]], [[um - hb, y0], [um + hb, y0], [um + hb, y0 + 0.05], [um - hb, y0 + 0.05]], [0, -1, 0]);
  }

  // Pediment: the outline pts [[u, y]] from one end of the base y0 to the other.
  gable(pts, y0, d0, d1) {
    const N = [this.w.nx, 0, this.w.nz];
    const um = (pts[0][0] + pts[pts.length - 1][0]) / 2;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ua, ya] = pts[i], [ub, yb] = pts[i + 1];
      // Front: a fan from the middle of the base.
      this.tri([[um, y0, d1], [ua, ya, d1], [ub, yb, d1]], [[um, y0], [ua, ya], [ub, yb]], N);
      // Its sloping top.
      const du = ub - ua, dy = yb - ya, l = Math.hypot(du, dy);
      const hint = [(-dy * this.tx) / l, du / l, (-dy * this.tz) / l];
      this.quad([[ua, ya, d0], [ub, yb, d0], [ub, yb, d1], [ua, ya, d1]], [[ua, ya], [ub, yb], [ub, yb - 0.05], [ua, ya - 0.05]], hint);
    }
  }
}
