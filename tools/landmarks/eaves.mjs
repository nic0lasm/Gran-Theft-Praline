// Trims the photomesh blocks over the street: what the bake kept of the lanes themselves.
//
// The blocks are heightfields of views from the aircraft. Over a lane a few metres wide it saw the
// eaves of both sides nearly touch, and down in it a few storeys' worth of ledges: the simplified
// mesh keeps shelves and steps that stand out over the street, metres off the walls. From the
// street they hang overhead as dark torn steps against the sky (narrow lanes of the Vieux Lyon).
// Real eaves stand out some half a metre (génoises, avant-toits); a level piece further out than
// SHELF metres from every surveyed building (batiments.json, the Métropole's roof survey), or a
// steep one further out than STEP that does not face the street, over a lane (another building
// within LANE metres across it; the fronts of squares keep what stands out of them, a church's
// galleries and pinnacles), is not a building: it is dropped, where the ground map (sol.png)
// has a street, a pavement, a square or steps under it (the roof survey misses a few buildings and
// courtyard roofs: what stands over a building or a courtyard cell is kept). The fronts rebuilt on
// the wall lines (`-fronts`), the painted missed walls (`-facades`) and the night windows are left
// alone.
//
//   node eaves.mjs --in <folder of GLBs> --out <folder> --zone <presqu-ile export> [--only vieux-]
//
// Frame: the blocks are in the real frame of tools/city (x east, z south), like batiments.json.

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const IN = path.resolve(args.in), OUT = path.resolve(args.out), ZONE = path.resolve(args.zone);
const only = args.only || 'vieux-';
const SHELF = Number(args.shelf || 0.6), STEP = Number(args.step || 0.5), FAR = Number(args.far || 3), LANE = Number(args.lane || 9);
const KEEP = /-(fronts|facades)$|^fenetres$/;

// The surveyed buildings, bucketed by 16 m cells.
const CELL = 16;
const grid = new Map();
const key = (i, j) => `${i},${j}`;
for (const b of JSON.parse(fs.readFileSync(path.join(ZONE, 'batiments.json'), 'utf8'))) {
  const r = b.ring;
  if (!r || r.length < 3) continue;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of r) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  const e = { r, x0, z0, x1, z1 };
  for (let i = Math.floor((x0 - FAR) / CELL); i <= Math.floor((x1 + FAR) / CELL); i++) {
    for (let j = Math.floor((z0 - FAR) / CELL); j <= Math.floor((z1 + FAR) / CELL); j++) {
      const k = key(i, j);
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(e);
    }
  }
}

// The ground map: 1 m cells, codes of tools/city/web_export.py.
const SOL = JSON.parse(fs.readFileSync(path.join(ZONE, 'sol.json'), 'utf8'));
const sol = await sharp(path.join(ZONE, 'sol.png')).extractChannel(0).raw().toBuffer();
const OPEN = new Set(['road', 'sidewalk', 'gravel', 'pedestrian', 'tram', 'quay', 'steps', 'bus', 'cycle', 'bridge', 'footbridge', 'bridge_sidewalk'].map((k) => SOL.codes[k]));
function street(x, z) {
  const i = Math.floor((x - SOL.x0) / SOL.step), j = Math.floor((z - SOL.z0) / SOL.step);
  return i >= 0 && j >= 0 && i < SOL.nx && j < SOL.nz && OPEN.has(sol[j * SOL.nx + i]);
}

// Whether a building stands within LANE metres of a point in the direction (dx, dz): across a lane.
const BUILDING = SOL.codes.building;
function across(x, z, dx, dz) {
  for (let t = 1; t <= LANE; t += 0.5) {
    const i = Math.floor((x + dx * t - SOL.x0) / SOL.step), j = Math.floor((z + dz * t - SOL.z0) / SOL.step);
    if (i >= 0 && j >= 0 && i < SOL.nx && j < SOL.nz && sol[j * SOL.nx + i] === BUILDING) return true;
  }
  return false;
}

// How far a point stands outside every building (0 inside one), up to STEP.
const away = [0, 0]; // (unit direction from the nearest building edge to the point, set by outside)
function outside(x, z) {
  const near = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || [];
  let best = FAR + 1;
  for (const e of near) {
    if (x < e.x0 - best || x > e.x1 + best || z < e.z0 - best || z > e.z1 + best) continue;
    const r = e.r;
    let inside = false;
    for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
      const [xa, za] = r[a], [xb, zb] = r[b];
      if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za) + xa) inside = !inside;
      const ex = xb - xa, ez = zb - za, l2 = ex * ex + ez * ez || 1e-9;
      const t = Math.max(0, Math.min(1, ((x - xa) * ex + (z - za) * ez) / l2));
      const px = xa + t * ex, pz = za + t * ez, d = Math.hypot(px - x, pz - z);
      if (d < best) { best = d; away[0] = (x - px) / (d || 1); away[1] = (z - pz) / (d || 1); }
    }
    if (inside) return 0;
  }
  return best;
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
fs.mkdirSync(OUT, { recursive: true });
let total = 0;
const dump = {};
for (const f of fs.readdirSync(IN).filter((f) => f.endsWith('.glb') && f.startsWith(only)).sort()) {
  const doc = await io.read(path.join(IN, f));
  doc.setLogger({ debug() {}, info() {}, warn() {}, error() {} });
  await doc.transform(dequantize());
  let dropped = 0, area = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() || mesh.getName();
      if (KEEP.test(name) || !prim.getIndices()) continue;
      const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
      const w = (v) => {
        const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
        return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
      };
      const keep = [];
      for (let t = 0; t < I.length; t += 3) {
        const a = w(I[t]), b = w(I[t + 1]), c = w(I[t + 2]);
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1e-9;
        const cx = (a[0] + b[0] + c[0]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
        // (level pieces: shelves and eaves; steep ones: the risers between them, which face the
        // building they hang from; a steep piece facing the street is a front standing out of the
        // roof survey, such as a church's gable, unless it stands out by FAR metres)
        let d = street(cx, cz) ? outside(cx, cz) : 0;
        if (d > Math.min(SHELF, STEP) && !across(cx, cz, away[0], away[1])) d = 0;
        const level = Math.abs(ny / nl) > 0.5, facing = (nx * away[0] + nz * away[1]) / nl;
        if (d > (level ? SHELF : facing < 0.2 ? STEP : FAR)) { dropped++; area += nl / 2; if (args.dump) (dump[f] ||= []).push([+cx.toFixed(2), +cz.toFixed(2), +((a[1] + b[1] + c[1]) / 3).toFixed(1), +(nl / 2).toFixed(2), level ? 1 : 0, +facing.toFixed(2), +d.toFixed(2)]); continue; }
        keep.push(I[t], I[t + 1], I[t + 2]);
      }
      if (keep.length < I.length) {
        const A = I.constructor === Uint32Array || I.length > 65535 ? Uint32Array : I.constructor;
        prim.getIndices().setArray(new A(keep));
      }
    }
  }
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.writeFileSync(path.join(OUT, f), await io.writeBinary(doc));
  total += dropped;
  console.log(`${f}: ${dropped} triangles over the street dropped (${area.toFixed(0)} m²)`);
}
console.log(`${total} triangles dropped`);
if (args.dump) fs.writeFileSync(args.dump, JSON.stringify(dump));
