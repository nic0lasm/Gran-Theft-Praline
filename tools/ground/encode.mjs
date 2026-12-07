// PNG atlases of bake.py -> KTX2 (Basis Universal UASTC, Zstandard), with
// their mips, in assets/textures/ground/ (Git LFS), where the web game
// imports them. Run from the repository root after bake.py:
//   (cd tools/ground && npm install) && node tools/ground/encode.mjs
import fs from 'node:fs';
import path from 'node:path';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

const imageDecoder = async (buf) => {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};

const here = path.dirname(new URL(import.meta.url).pathname);
const out = path.resolve(here, '../../assets/textures/ground');
fs.mkdirSync(out, { recursive: true });
for (const [name, srgb] of [['sol-couleur', false], ['sol-relief', false]]) {
  const png = fs.readFileSync(path.join(here, 'out', name + '.png'));
  const ktx = await encodeToKTX2(new Uint8Array(png), {
    isUASTC: true, enableRDO: true, rdoQualityLevel: 2.5, needSupercompression: true,
    generateMipmap: true, isSetKTX2SRGBTransferFunc: srgb, isPerceptual: srgb, imageDecoder,
  });
  fs.writeFileSync(path.join(out, name + '.ktx2'), ktx);
  console.log(name, (ktx.length / 1e6).toFixed(2), 'MB');
}
fs.copyFileSync(path.join(here, 'out', 'ground.json'), path.join(out, 'ground.json'));
