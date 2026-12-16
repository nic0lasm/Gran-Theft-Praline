// Puts the ground floors of an earlier bake back beside the new ones of a
// block painted again (tools/facades rdc_mark.py RDC_MERGE): one
// <id>-rdc.glb per block, which holds the new sheets and, from the earlier
// version's, the quads of the walls the list names (game frame), those no
// new sheet covers.
//
//   node rdcmerge.mjs --old <photos/lyon-32> --new <packed new -rdc.glb> --walls <list.json> --out <folder>
//
// Both models packed (pack.mjs: KTX2 atlas, meshopt): the atlases are kept as
// they are, the few quads are written plain.

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, mergeDocuments, prune, unpartition } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const OLD = path.resolve(args.old), NEW = path.resolve(args.new), OUT = path.resolve(args.out);
const walls = JSON.parse(fs.readFileSync(args.walls, 'utf8'));
const OX = 166.55, OZ = 36.35; // tools/city frame = game + (OX, OZ)
const NEAR = 0.3;

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
fs.mkdirSync(OUT, { recursive: true });

// (a triangle stays when its centre lies on one of the walls: within NEAR of
// the line, between its ends)
const onWall = (x, z, list) => list.some(([x0, z0, x1, z1]) => {
  const dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz);
  if (L < 0.1) return false;
  const t = ((x - x0) * dx + (z - z0) * dz) / L, d = Math.abs((x - x0) * dz - (z - z0) * dx) / L;
  return d < NEAR && t > -NEAR && t < L + NEAR;
});

for (const [bid, list] of Object.entries(walls)) {
  const fNew = path.join(NEW, `${bid}-rdc.glb`), fOld = path.join(OLD, `${bid}-rdc.glb`);
  if (!fs.existsSync(fNew)) continue;
  if (!list.length || !fs.existsSync(fOld)) {
    fs.copyFileSync(fNew, path.join(OUT, `${bid}-rdc.glb`));
    continue;
  }
  const doc = await io.read(fNew), old = await io.read(fOld);
  let kept = 0, dropped = 0;
  // (positions are quantized: the node's world matrix brings them back to metres)
  for (const node of old.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
      const n = idx ? idx.getCount() : pos.getCount();
      const tri = [], a = [0, 0, 0];
      for (let t = 0; t < n; t += 3) {
        let x = 0, z = 0;
        for (let k = 0; k < 3; k++) {
          pos.getElement(idx ? idx.getScalar(t + k) : t + k, a);
          x += (m[0] * a[0] + m[4] * a[1] + m[8] * a[2] + m[12]) / 3;
          z += (m[2] * a[0] + m[6] * a[1] + m[10] * a[2] + m[14]) / 3;
        }
        if (onWall(x - OX, z - OZ, list)) {
          for (let k = 0; k < 3; k++) tri.push(idx ? idx.getScalar(t + k) : t + k);
          kept++;
        } else dropped++;
      }
      prim.setIndices(old.createAccessor().setType('SCALAR').setArray(new Uint32Array(tri)).setBuffer(old.getRoot().listBuffers()[0]));
    }
  }
  const map = mergeDocuments(doc, old);
  // (the loader shows the default scene: the earlier sheets' nodes go there)
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
  for (const s of old.getRoot().listScenes()) {
    const moved = map.get(s);
    for (const node of moved.listChildren()) scene.addChild(node);
    moved.dispose();
  }
  // (a few quads: stored plain, the earlier version's quantization undone)
  await doc.transform(dequantize(), unpartition(), prune());
  for (const e of doc.getRoot().listExtensionsUsed()) {
    if (e.extensionName === 'EXT_meshopt_compression' || e.extensionName === 'KHR_mesh_quantization') e.dispose();
  }
  fs.writeFileSync(path.join(OUT, `${bid}-rdc.glb`), await io.writeBinary(doc));
  console.log(`${bid}: ${list.length} earlier walls, ${kept} triangles kept, ${dropped} left out`);
}
