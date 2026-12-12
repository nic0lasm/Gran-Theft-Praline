// Compresses the blocks baked by blocks.cjs for the web game: the atlas
// becomes KTX2 (Basis Universal ETC1S), which stays compressed on the GPU
// (a decoded JPEG atlas of a block takes 15 to 20 MB of video memory, the
// slice over a gigabyte), and the geometry gets meshopt compression.
//
//   node pack.mjs [--in out/presquile] [--out ../../assets/geo/processed/photos/presquile-1] [--only 23,25] [--quality 200]
//
// Dependencies: package.json here (the same as tools/photomesh).

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { meshopt, prune } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { ktx2 } from 'ktx2-encoder/gltf-transform';
import sharp from 'sharp';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const HERE = import.meta.dirname;
const IN = path.resolve(args.in || path.join(HERE, 'out/presquile'));
const OUT = path.resolve(args.out || path.join(HERE, '../../assets/geo/processed/photos/presquile-1'));
const quality = Number(args.quality) || 200;
const only = args.only ? new Set(args.only.split(',').map((s) => (/^\d+$/.test(s) ? `ilot-${s.padStart(3, '0')}.glb` : `${s}.glb`))) : null;

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
// (block-compressed textures need sides in multiples of 4 on the GPU, or
// WebGL refuses them and the model draws black: the landmarks' views are
// of any size, so stretched to the next multiple; the UVs do not move)
const imageDecoder = async (buf) => {
  const meta = await sharp(buf).metadata();
  const w4 = Math.ceil(meta.width / 4) * 4, h4 = Math.ceil(meta.height / 4) * 4;
  let img = sharp(buf);
  if (w4 !== meta.width || h4 !== meta.height) img = img.resize(w4, h4, { fit: 'fill', kernel: 'lanczos3' });
  const { data, info } = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
fs.mkdirSync(OUT, { recursive: true });
const log = console.log;
for (const f of fs.readdirSync(IN).filter((f) => f.endsWith('.glb') && (!only || only.has(f))).sort()) {
  const t0 = Date.now();
  const doc = await io.read(path.join(IN, f));
  doc.setLogger({ debug() {}, info() {}, warn() {}, error() {} });
  console.log = () => {}; // (the encoder prints every mip level)
  await doc.transform(ktx2({
    isUASTC: false, qualityLevel: quality, compressionLevel: 2, generateMipmap: true,
    isSetKTX2SRGBTransferFunc: true, imageDecoder, slots: /^baseColorTexture$/,
  }));
  console.log = log;
  await doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const out = await io.writeBinary(doc);
  fs.writeFileSync(path.join(OUT, f), out);
  console.log(`${f}: ${(fs.statSync(path.join(IN, f)).size / 1e6).toFixed(2)} MB -> ${(out.byteLength / 1e6).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
