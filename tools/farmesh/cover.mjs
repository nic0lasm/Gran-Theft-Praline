// Where the far photomesh covers the ground: an 8 m grid (game frame) over
// the top tiles of an out/<name> folder of build.mjs, a cell set when a
// triangle of a top tile seen from above covers its centre; written into
// index.json (`cover`: x0, z0, step, nx, nz, base64 bits, row by row). The
// game's far city (farCity.js) leaves those cells to the photographs.
//
//   node cover.mjs --dir out/fourviere

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const DIR = args.dir, STEP = 8;
const index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
let X0 = Infinity, Z0 = Infinity, X1 = -Infinity, Z1 = -Infinity;
for (const t of index.tops) { X0 = Math.min(X0, t.box[0]); Z0 = Math.min(Z0, t.box[1]); X1 = Math.max(X1, t.box[2]); Z1 = Math.max(Z1, t.box[3]); }
X0 = Math.floor(X0 / STEP) * STEP; Z0 = Math.floor(Z0 / STEP) * STEP;
const nx = Math.ceil((X1 - X0) / STEP), nz = Math.ceil((Z1 - Z0) / STEP);
const bits = new Uint8Array(nx * nz);
const io = new NodeIO();
for (const t of index.tops) {
  const doc = await io.read(path.join(DIR, `${t.id}.glb`));
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
      for (let k = 0; k < I.length; k += 3) {
        const ax = P[I[k] * 3], az = P[I[k] * 3 + 2], bx = P[I[k + 1] * 3], bz = P[I[k + 1] * 3 + 2], cx = P[I[k + 2] * 3], cz = P[I[k + 2] * 3 + 2];
        const d = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
        if (Math.abs(d) < 1e-6) continue;
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - X0) / STEP)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - X0) / STEP));
        const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - Z0) / STEP)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - Z0) / STEP));
        for (let j = j0; j <= j1; j++)
          for (let i = i0; i <= i1; i++) {
            const px = X0 + (i + 0.5) * STEP, pz = Z0 + (j + 0.5) * STEP;
            const u = ((px - ax) * (cz - az) - (pz - az) * (cx - ax)) / d;
            const v = ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / d;
            if (u >= 0 && v >= 0 && u + v <= 1) bits[j * nx + i] = 1;
          }
      }
    }
}
const packed = new Uint8Array(Math.ceil(bits.length / 8));
bits.forEach((b, i) => { if (b) packed[i >> 3] |= 1 << (i & 7); });
index.cover = { x0: X0, z0: Z0, step: STEP, nx, nz, bits: Buffer.from(packed).toString('base64') };
fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(index));
console.log(`cover ${nx} x ${nz}, ${bits.reduce((a, b) => a + b, 0)} cells`);
