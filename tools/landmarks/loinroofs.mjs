// The roofs of the buildings a sharp model does not photograph up close.
//
// A block with a sharp model (tools/facades, `-pres.glb`) shows up close the fronts the street
// pictures cover well, and keeps the game's own floors on its other walls (`-loin`, the plan's
// walls without `sharp`). Its roofs, cornices, courtyard backs and the photomesh's torn roof edges
// stayed in the model's main part, drawn at any distance: over a building whose walls are all the
// game's near the camera, the photographed roof floated a storey above the game's walls, its
// edges hanging down them as torn sheets (wide views of the place de la Croix-Rousse).
//
// Here a building is the game's or the photograph's as a whole, as the plain blocks are: the
// photomesh triangles of the main part that stand over a building with no sharp wall (its roof
// facets, sliceRoofs.json, or within NEAR metres of them) go to the `-loin` part, shown from afar
// only; the game draws that building's roof near the camera (web/src/world/world.js). The sharp
// fronts (`-1`, `-fronts`), the painted missed walls (`-facades`) and the night windows are left
// alone; the night windows of such a building go to `fenetres-loin`, faded with it.
//
//   node loinroofs.mjs --in <folder of GLBs> --out <folder> [--only plateau-]
//
// Frame: the models are in the real frame of tools/city; the plan and the roofs in the game's
// (x - 166.55, z - 36.35). The moved part is named `<block>-toits-loin` (its own material).

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const here = path.dirname(new URL(import.meta.url).pathname);
const world = path.join(here, '..', '..', 'web', 'src', 'world');
const IN = path.resolve(args.in), OUT = path.resolve(args.out);
const only = args.only || '';
const NEAR = Number(args.near || 3);
const OFF = [166.55, 36.35];

const plan = JSON.parse(fs.readFileSync(path.join(world, 'sliceBaked.json'), 'utf8'));
const roofs = JSON.parse(fs.readFileSync(path.join(world, 'sliceRoofs.json'), 'utf8'));

// Buildings with a wall the street pictures make sharp (7th field of a plan wall) or a painted one.
const sharp = new Set();
for (const w of plan.walls) if (w[6] === 1) sharp.add(w[0]);
for (const p of plan.painted || []) sharp.add(p[0]);

// The roof facets of each building, game frame.
const facets = new Map();
for (const r of roofs.roofs) {
  const name = roofs.names[r.b];
  const ring = [];
  for (let i = 0; i < r.r.length; i += 3) ring.push([r.r[i], r.r[i + 1]]);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of ring) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  if (!facets.has(name)) facets.set(name, []);
  facets.get(name).push({ ring, x0, z0, x1, z1, top: Number(r.f) });
}

// The building of a block a point stands on (inside one of its facets), else the nearest within NEAR.
// A steep triangle between two buildings (the gable a taller one shows over a lower neighbour) is the
// taller one's: of the buildings within GABLE metres of it, the one with the highest ridge.
const GABLE = 1.0;
function owner(names, x, z, steep = false) {
  if (steep) {
    let top = -Infinity, who = null;
    for (const n of names) {
      for (const f of facets.get(n) || []) {
        if (x < f.x0 - GABLE || x > f.x1 + GABLE || z < f.z0 - GABLE || z > f.z1 + GABLE || f.top <= top) continue;
        if (dist(f.ring, x, z) <= GABLE) { top = f.top; who = n; }
      }
    }
    if (who) return who;
  }
  let best = null, bd = NEAR;
  for (const n of names) {
    for (const f of facets.get(n) || []) {
      if (x < f.x0 - bd || x > f.x1 + bd || z < f.z0 - bd || z > f.z1 + bd) continue;
      const r = f.ring;
      let inside = false;
      for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
        const [xa, za] = r[a], [xb, zb] = r[b];
        if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za) + xa) inside = !inside;
        const ex = xb - xa, ez = zb - za, l2 = ex * ex + ez * ez || 1e-9;
        const t = Math.max(0, Math.min(1, ((x - xa) * ex + (z - za) * ez) / l2));
        const d = Math.hypot(xa + t * ex - x, za + t * ez - z);
        if (d < bd) { bd = d; best = n; }
      }
      if (inside) return n;
    }
  }
  return best;
}

// How far a point stands outside a ring (0 inside).
function dist(r, x, z) {
  let inside = false, d = Infinity;
  for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
    const [xa, za] = r[a], [xb, zb] = r[b];
    if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za) + xa) inside = !inside;
    const ex = xb - xa, ez = zb - za, l2 = ex * ex + ez * ez || 1e-9;
    const t = Math.max(0, Math.min(1, ((x - xa) * ex + (z - za) * ez) / l2));
    d = Math.min(d, Math.hypot(xa + t * ex - x, za + t * ez - z));
  }
  return inside ? 0 : d;
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
fs.mkdirSync(OUT, { recursive: true });
const byId = new Map(plan.blocks.map((b) => [b.id, b]));
let total = 0, files = 0;
for (const f of fs.readdirSync(IN).filter((f) => f.endsWith('-pres.glb') && f.startsWith(only)).sort()) {
  const id = f.slice(0, -9), b = byId.get(id);
  if (!b) continue;
  const names = b.buildings.filter((n) => !sharp.has(n));
  if (!names.length) continue;
  const doc = await io.read(path.join(IN, f));
  doc.setLogger({ debug() {}, info() {}, warn() {}, error() {} });
  await doc.transform(dequantize());
  let moved = 0, area = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    const prims = mesh.listPrimitives();
    // (the main part, and the night windows found on the photomesh: those of such a building too)
    const win = mesh.getName() === 'fenetres';
    const main = prims.find((p) => p.getMaterial()?.getName() === (win ? 'fenetres' : `${id}-0`));
    if (!main || !main.getIndices()) continue;
    const P = main.getAttribute('POSITION').getArray(), I = main.getIndices().getArray();
    const w = (v) => {
      const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
      return [M[0] * x + M[4] * y + M[8] * z + M[12], M[1] * x + M[5] * y + M[9] * z + M[13], M[2] * x + M[6] * y + M[10] * z + M[14]];
    };
    const keep = [], go = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = w(I[t]), c = w(I[t + 1]), d = w(I[t + 2]);
      const cx = (a[0] + c[0] + d[0]) / 3 - OFF[0], cz = (a[2] + c[2] + d[2]) / 3 - OFF[1];
      const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, nl = Math.hypot(nx, ny, nz) || 1e-9;
      const n = owner(b.buildings, cx, cz, !win && Math.abs(ny / nl) < 0.5);
      if (n && !sharp.has(n)) {
        go.push(I[t], I[t + 1], I[t + 2]);
        if (!win) { moved++; area += nl / 2; }
      } else keep.push(I[t], I[t + 1], I[t + 2]);
    }
    if (!go.length) continue;
    // (the moved triangles share the main part's vertices, under a twin of its material: a
    // material of its own, as the game patches each mesh's material once, sliceBlocks.js)
    const mat = main.getMaterial().clone().setName(win ? 'fenetres-loin' : `${id}-toits-loin`);
    const A = (n) => (n > 65535 ? Uint32Array : Uint16Array);
    const idx = doc.createAccessor().setType('SCALAR').setArray(new (A(P.length / 3))(go)).setBuffer(main.getIndices().getBuffer());
    const prim = doc.createPrimitive().setMaterial(mat).setIndices(idx);
    for (const s of main.listSemantics()) prim.setAttribute(s, main.getAttribute(s));
    mesh.addPrimitive(prim);
    if (keep.length) main.getIndices().setArray(new (A(P.length / 3))(keep));
    else main.dispose();
  }
  if (!moved) continue;
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  fs.writeFileSync(path.join(OUT, f), await io.writeBinary(doc));
  total += moved; files++;
  console.log(`${f}: ${moved} triangles over ${names.length} buildings without a sharp wall moved to -loin (${area.toFixed(0)} m²)`);
}
console.log(`${files} models, ${total} triangles moved`);
