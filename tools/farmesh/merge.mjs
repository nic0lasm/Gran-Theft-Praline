// Merges the top tiles that never give way to their blocks (farther than
// TOP_R from the game's ground, build.mjs: `blocks` empty) into a few big
// models, one per CELL m square: one draw each instead of one per tile
// (the game pays per draw more than per triangle out there). Their pictures
// go in one atlas (512 px each). Run after cover.mjs (which reads every top).
//
// Each top tile that does give way to its blocks also gets their L0 merged
// into one model (<top>-m.glb), drawn while none of them needs its L1.
//
//   node merge.mjs --dir out/ring [--cell 800]

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { Document, NodeIO } from '@gltf-transform/core';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const DIR = args.dir, CELL = Number(args.cell || 800), TEX = 512;
const index = JSON.parse(fs.readFileSync(path.join(DIR, 'index.json'), 'utf8'));
const io = new NodeIO();
const groups = new Map();
for (const t of index.far ? [] : index.tops) {
  if (t.blocks.length) continue;
  const cx = Math.floor((t.box[0] + t.box[2]) / 2 / CELL), cz = Math.floor((t.box[1] + t.box[3]) / 2 / CELL);
  const k = `${cx}_${cz}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(t);
}
// Merges the models of `list` ({file, box}) into <id>.glb, pictures in one atlas.
async function mergeInto(id, list) {
  const n = list.length, COLS = Math.ceil(Math.sqrt(n)), ROWS = Math.ceil(n / COLS);
  const parts = [], comps = [];
  const box = [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity];
  for (let t = 0; t < n; t++) {
    const doc = await io.read(path.join(DIR, `${list[t].file}.glb`));
    const prim = doc.getRoot().listMeshes()[0].listPrimitives()[0];
    const pos = prim.getAttribute('POSITION').getArray(), uv = Float32Array.from(prim.getAttribute('TEXCOORD_0').getArray());
    const idx = prim.getIndices().getArray();
    const c = t % COLS, r = Math.floor(t / COLS);
    for (let i = 0; i < uv.length; i += 2) {
      uv[i] = (c + Math.min(0.999, Math.max(0.001, uv[i]))) / COLS;
      uv[i + 1] = (r + Math.min(0.999, Math.max(0.001, uv[i + 1]))) / ROWS;
    }
    parts.push({ pos, uv, idx });
    const img = prim.getMaterial().getBaseColorTexture().getImage();
    comps.push({ input: await sharp(img).resize(TEX, TEX).toBuffer(), left: c * TEX, top: r * TEX });
    const b = list[t].box;
    box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]); box[2] = Math.max(box[2], b[2]);
    box[3] = Math.max(box[3], b[3]); box[4] = Math.min(box[4], b[4]); box[5] = Math.max(box[5], b[5]);
  }
  const nv = parts.reduce((s, p) => s + p.pos.length / 3, 0), ni = parts.reduce((s, p) => s + p.idx.length, 0);
  const P = new Float32Array(nv * 3), T = new Float32Array(nv * 2), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const p of parts) {
    P.set(p.pos, ov * 3); T.set(p.uv, ov * 2);
    for (let q = 0; q < p.idx.length; q++) I[oi + q] = p.idx[q] + ov;
    ov += p.pos.length / 3; oi += p.idx.length;
  }
  const atlas = await sharp({ create: { width: COLS * TEX, height: ROWS * TEX, channels: 3, background: { r: 128, g: 128, b: 128 } } })
    .composite(comps).jpeg({ quality: 90 }).toBuffer();
  const doc = new Document();
  const buf = doc.createBuffer();
  const tex = doc.createTexture('photo').setImage(atlas).setMimeType('image/jpeg');
  const mat = doc.createMaterial('photo').setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(1);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(T).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(I).setBuffer(buf))
    .setMaterial(mat);
  doc.createScene().addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(prim)));
  fs.writeFileSync(path.join(DIR, `${id}.glb`), await io.writeBinary(doc));
  console.log(`${id}: ${n} tiles, ${(I.length / 3 / 1000).toFixed(0)}k triangles, atlas ${COLS * TEX}x${ROWS * TEX}`);
  return box;
}
const far = index.far || []; // (already merged: a second run only makes the -m models)
if (!index.far) for (const [k, list] of groups) {
  const id = `g${k}`;
  const box = await mergeInto(id, list.map((t) => ({ file: t.id, box: t.box })));
  for (const t of list) fs.rmSync(path.join(DIR, `${t.id}.glb`));
  far.push({ id, box });
}
index.tops = index.tops.filter((t) => t.blocks.length);
// Each top tile with blocks also gets their L0 merged (<top>-m.glb): drawn
// instead of them while none of its blocks is near enough for its L1.
const blockBox = new Map(index.blocks.map((b) => [b.id, b.box]));
for (const t of index.tops) {
  const list = t.blocks.filter((b) => blockBox.has(b)).map((b) => ({ file: `${b}-0`, box: blockBox.get(b) }));
  if (!list.length) continue;
  await mergeInto(`${t.id}-m`, list);
  t.mid = true;
}
index.far = far;
fs.writeFileSync(path.join(DIR, 'index.json'), JSON.stringify(index));
console.log(`${far.length} far groups; ${index.tops.length} tops left`);
