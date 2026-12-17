// Unpacks packed block GLBs (meshopt + KTX2, pack.mjs) into raw arrays (json) and their atlas (png),
// for tools/facades.  node unpack.mjs <folder of GLBs> <out folder> ilot-001 ilot-002 ...
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import { dequantize } from '@gltf-transform/functions';
import sharp from 'sharp';
const require = createRequire(import.meta.url);
// web/ is an ES module package: the transcoder is loaded from a CommonJS copy.
const here = path.dirname(new URL(import.meta.url).pathname);
const basisDir = path.join(here, '..', '..', 'web', 'public', 'basis');
const cjs = path.join(os.tmpdir(), 'basis_transcoder.cjs');
fs.copyFileSync(path.join(basisDir, 'basis_transcoder.js'), cjs);
const BASIS = require(cjs);
const [src, outDir, ...ids] = process.argv.slice(2);
await MeshoptDecoder.ready;
const basis = await BASIS({ wasmBinary: fs.readFileSync(path.join(basisDir, 'basis_transcoder.wasm')) });
basis.initializeBasis();
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
fs.mkdirSync(outDir, { recursive: true });
for (const id of ids) {
  const doc = await io.read(path.join(src, `${id}.glb`));
  await doc.transform(dequantize());
  const meshes = {};
  for (const node of doc.getRoot().listNodes()) {
    const m = node.getMesh(); if (!m) continue;
    for (const p of m.listPrimitives()) {
      const name = m.getName() || node.getName();
      // (a block's mesh can hold more primitives than its photomesh, the missed walls painted flat
      // (`-facades`) or the game's wall fills: the biggest one is the block)
      if (meshes[name] && meshes[name].index.length >= p.getIndices().getCount()) continue;
      const o = {};
      const M = node.getWorldMatrix();
      for (const a of p.listAttributes()) { const s = p.listSemantics()[p.listAttributes().indexOf(a)]; o[s] = { n: a.getElementSize(), data: Array.from(a.getArray()) }; }
      if (o.POSITION) { const d = o.POSITION.data; for (let i = 0; i < d.length; i += 3) { const x = d[i], y = d[i + 1], z = d[i + 2]; d[i] = M[0] * x + M[4] * y + M[8] * z + M[12]; d[i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; d[i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14]; } }
      o.index = Array.from(p.getIndices().getArray());
      const tex = p.getMaterial()?.getBaseColorTexture();
      if (tex) {
        const k = new basis.KTX2File(new Uint8Array(tex.getImage()));
        const w = k.getWidth(), h = k.getHeight();
        k.startTranscoding();
        const sz = k.getImageTranscodedSizeInBytes(0, 0, 0, 13); // RGBA32
        const dst = new Uint8Array(sz);
        k.transcodeImage(dst, 0, 0, 0, 13, 0, -1, -1);
        k.close(); k.delete();
        await sharp(Buffer.from(dst), { raw: { width: w, height: h, channels: 4 } }).png().toFile(path.join(outDir, `${id}-${name}.png`));
        o.tex = `${id}-${name}.png`;
      }
      meshes[name] = o;
    }
  }
  fs.writeFileSync(path.join(outDir, `${id}.json`), JSON.stringify(meshes));
  console.log(id, Object.entries(meshes).map(([k, v]) => `${k}: ${v.POSITION.data.length / 3} v ${v.index.length / 3} t ${Object.keys(v)}`).join(' | '));
}
