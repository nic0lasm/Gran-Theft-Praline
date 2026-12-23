// node unpack.mjs <out> <model.glb>...
// Decodes the photographed blocks (KTX2 textures, meshopt geometry) for rectify.py:
// <out>/<name>-<k>.png for each texture, <out>/<name>.json for the geometry in the real frame.
// Needs: npm install three @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';

const RGBA32 = 13; // cTFRGBA32 of the basis transcoder
const require = createRequire(import.meta.url);
const basisDir = path.dirname(require.resolve('three/examples/jsm/libs/basis/basis_transcoder.js'));
// the transcoder is a CommonJS file inside an ES package: load it from a .cjs copy
const copy = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'basis-')), 'basis_transcoder.cjs');
fs.copyFileSync(path.join(basisDir, 'basis_transcoder.js'), copy);
const basis = await require(copy)({ wasmBinary: fs.readFileSync(path.join(basisDir, 'basis_transcoder.wasm')) });
basis.initializeBasis();
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

async function writeTexture(texture, file) {
  const ktx = new basis.KTX2File(new Uint8Array(texture.getImage()));
  const [width, height] = [ktx.getWidth(), ktx.getHeight()];
  ktx.startTranscoding();
  const pixels = new Uint8Array(ktx.getImageTranscodedSizeInBytes(0, 0, 0, RGBA32));
  ktx.transcodeImage(pixels, 0, 0, 0, RGBA32, 0, -1, -1);
  ktx.close();
  ktx.delete();
  await sharp(pixels, { raw: { width, height, channels: 4 } }).removeAlpha().png({ compressionLevel: 3 }).toFile(file);
  return [width, height];
}

function values(accessor) {
  if (!accessor) return null;
  const out = [];
  for (let i = 0; i < accessor.getCount(); i++) out.push(...accessor.getElement(i, []));
  return out;
}

function toWorld(p, m) {
  const out = [];
  for (let i = 0; i < p.length; i += 3) {
    for (let k = 0; k < 3; k++) out.push(m[k] * p[i] + m[4 + k] * p[i + 1] + m[8 + k] * p[i + 2] + m[12 + k]);
  }
  return out;
}

const [out, ...files] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
for (const file of files) {
  const name = path.basename(file, '.glb');
  const doc = await io.read(file);
  await doc.transform(dequantize());
  const textures = doc.getRoot().listTextures();
  const texs = [];
  for (const [k, t] of textures.entries()) texs.push(await writeTexture(t, path.join(out, `${name}-${k}.png`)));
  const prims = [];
  for (const node of doc.getRoot().listNodes()) {
    for (const p of node.getMesh()?.listPrimitives() ?? []) {
      const material = p.getMaterial();
      const base = material?.getBaseColorTexture();
      prims.push({
        node: node.getName(),
        mat: material?.getName() ?? '',
        tex: base ? textures.indexOf(base) : -1,
        P: toWorld(values(p.getAttribute('POSITION')), node.getWorldMatrix()),
        UV: values(p.getAttribute('TEXCOORD_0')),
        I: [...p.getIndices().getArray()],
      });
    }
  }
  fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ texs, prims }));
  console.log(name, JSON.stringify(texs), prims.length);
}
