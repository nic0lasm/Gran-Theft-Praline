// The photographed blocks seen from high up (a helicopter, a parachute):
// light copies of the far models of the blocks (blocks.cjs, pack.mjs),
// merged by squares of the city, for the blocks beyond the few hundred
// metres round the camera where the game streams their far models
// (web/src/world/sliceBlocks.js, LOAD_R). Without them, the city seen from
// the sky beyond that ring is the game's own buildings.
//
// For each square of CELL metres: the far model of each of its blocks,
// simplified (meshopt, ERR metres, its pictures' seams kept), its pictures
// scaled by TEX into one atlas, the whole in one model (one draw); each
// vertex carries the number of its block (_BLOCK, from 0, sliceBaked.json
// order), which the game reads to hide the part of a block whose far model
// is in and to set it at its block's height. Its lit windows come as a
// second mesh ("fenetres"), as in the far models.
//
//   node haut.mjs --photos ../../assets/geo/processed/photos/<version> --out out/haut [--cell 400] [--err 0.9] [--tex 0.18] [--only 0_1,-1_2]
//   node pack.mjs --in out/haut --out ../../assets/geo/processed/photos/<new version>/haut --quality 160
//   cp out/haut/index.json ../../web/src/world/sliceHaut.json
//
// Dependencies: package.json here.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
import { Document, NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const HERE = import.meta.dirname;
const PHOTOS = path.resolve(args.photos);
const OUT = path.resolve(args.out || path.join(HERE, 'out/haut'));
const CELL = Number(args.cell || 400), ERR = Number(args.err || 0.9), TEX = Number(args.tex || 0.18);
const MAX_SIDE = 4096, PAD = 2;
const only = args.only ? new Set(args.only.split(',')) : null;
const plan = JSON.parse(fs.readFileSync(path.join(HERE, '../../web/src/world/sliceBaked.json'), 'utf8'));

// The Basis transcoder of the game (KTX2 pictures back to pixels), as unpack.mjs.
const require = createRequire(import.meta.url);
const basisDir = path.join(HERE, '..', '..', 'web', 'public', 'basis');
const cjs = path.join(os.tmpdir(), 'basis_transcoder.cjs');
fs.copyFileSync(path.join(basisDir, 'basis_transcoder.js'), cjs);
const BASIS = require(cjs);
await MeshoptDecoder.ready;
await MeshoptSimplifier.ready;
const basis = await BASIS({ wasmBinary: fs.readFileSync(path.join(basisDir, 'basis_transcoder.wasm')) });
basis.initializeBasis();
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });

function ktx2Pixels(bytes) {
  const k = new basis.KTX2File(new Uint8Array(bytes));
  const w = k.getWidth(), h = k.getHeight();
  k.startTranscoding();
  const dst = new Uint8Array(k.getImageTranscodedSizeInBytes(0, 0, 0, 13)); // RGBA32
  k.transcodeImage(dst, 0, 0, 0, 13, 0, -1, -1);
  k.close(); k.delete();
  return { data: dst, w, h };
}

// The parts of the far model of a block: { parts: [{ pos, uv, idx, img: { data, w, h } }],
// wins: [{ pos, col, idx }] } (wins: its windows, vertex colours as the game reads them).
async function partsOf(b) {
  const file = path.join(PHOTOS, `${b.id}.glb`);
  const doc = await io.read(file);
  await doc.transform(dequantize());
  const parts = [], wins = [];
  const world = (src, M) => {
    const pos = new Float32Array(src.length);
    for (let i = 0; i < src.length; i += 3) {
      const x = src[i], y = src[i + 1], z = src[i + 2];
      pos[i] = M[0] * x + M[4] * y + M[8] * z + M[12];
      pos[i + 1] = M[1] * x + M[5] * y + M[9] * z + M[13];
      pos[i + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
    }
    return pos;
  };
  const indices = (p, n) => (p.getIndices() ? Uint32Array.from(p.getIndices().getArray()) : Uint32Array.from({ length: n }, (_, i) => i));
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    for (const p of mesh.listPrimitives()) {
      const mat = p.getMaterial(), name = (mat && mat.getName()) || '';
      if (/fenetres/.test(name) || /fenetres/.test(mesh.getName())) {
        // (the windows, lit at night: kept whole, two triangles each; not those of the
        // buildings a sharp model leaves to the game up close, -loin)
        const col = p.getAttribute('COLOR_0');
        if (!col || name === 'fenetres-loin' || col.getElementSize() !== 4) continue;
        const pos = world(p.getAttribute('POSITION').getArray(), M);
        const c = col.getArray(), C = new Uint8Array(c.length);
        for (let q = 0; q < c.length; q++) C[q] = c instanceof Uint8Array ? c[q] : Math.round(Math.min(1, Math.max(0, c[q])) * 255);
        wins.push({ pos, col: C, idx: indices(p, pos.length / 3) });
        continue;
      }
      if (name.endsWith('-facades') && !b.pres) continue; // (as the game: shown only with the sharp model's plan)
      const tex = mat && mat.getBaseColorTexture();
      const uvA = p.getAttribute('TEXCOORD_0');
      if (!tex || !uvA) continue;
      const pos = world(p.getAttribute('POSITION').getArray(), M);
      const idx = indices(p, pos.length / 3);
      parts.push({ pos, uv: Float32Array.from(uvA.getArray()), idx, img: ktx2Pixels(tex.getImage()) });
    }
  }
  return { parts, wins };
}

// Simplified to ERR metres, the pictures' seams held (uv weight).
function simplify(part) {
  const { pos, uv, idx } = part;
  if (idx.length < 300) return part;
  const scale = MeshoptSimplifier.getScale(pos, 3);
  const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [0.5, 0.5], null, 0, ERR / scale, ['Permissive']);
  // (only the vertices still used)
  const map = new Int32Array(pos.length / 3).fill(-1);
  let n = 0;
  for (const v of out) if (map[v] < 0) map[v] = n++;
  const P = new Float32Array(n * 3), T = new Float32Array(n * 2), I = new Uint32Array(out.length);
  for (let v = 0; v < map.length; v++) {
    const k = map[v];
    if (k < 0) continue;
    P[k * 3] = pos[v * 3]; P[k * 3 + 1] = pos[v * 3 + 1]; P[k * 3 + 2] = pos[v * 3 + 2];
    T[k * 2] = uv[v * 2]; T[k * 2 + 1] = uv[v * 2 + 1];
  }
  for (let q = 0; q < out.length; q++) I[q] = map[out[q]];
  return { pos: P, uv: T, idx: I, img: part.img };
}

// Shelf packing of rectangles (w, h, PAD included) into the narrowest square-ish atlas.
function packRects(rects, side) {
  const order = rects.map((r, i) => i).sort((a, b) => rects[b].h - rects[a].h);
  let x = 0, y = 0, row = 0;
  const at = [];
  for (const i of order) {
    const r = rects[i];
    if (x + r.w > side) { x = 0; y += row; row = 0; }
    at[i] = { x, y };
    x += r.w; row = Math.max(row, r.h);
  }
  return { at, h: y + row };
}

fs.mkdirSync(OUT, { recursive: true });
const groups = new Map();
plan.blocks.forEach((b, i) => {
  const k = `${Math.floor((b.box[0] + b.box[2]) / 2 / CELL)}_${Math.floor((b.box[1] + b.box[3]) / 2 / CELL)}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(i);
});
// (n: the number of blocks of the plan they were made from: the game checks it, _BLOCK being
// their order there; rerun after any new bake of the blocks)
const index = { cell: CELL, err: ERR, tex: TEX, n: plan.blocks.length, cells: [] };
const old = fs.existsSync(path.join(OUT, 'index.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'index.json'), 'utf8')) : null;
let allTris = 0, allIn = 0;
for (const [k, list] of [...groups].sort()) {
  if (only && !only.has(k)) {
    const kept = old && old.cells.find((c) => c.id === `haut-${k}`);
    if (kept) index.cells.push(kept);
    continue;
  }
  const t0 = Date.now();
  const parts = [], wins = [];
  let trisIn = 0;
  for (const i of list) {
    const b = plan.blocks[i];
    let got;
    try { got = await partsOf(b); } catch (e) { console.warn(`${b.id}: ${e.message}`); continue; }
    for (const p of got.parts) { trisIn += p.idx.length / 3; parts.push({ ...simplify(p), block: i }); }
    for (const w of got.wins) wins.push({ ...w, block: i });
  }
  if (!parts.length) continue;
  // The pictures, scaled, in one atlas (the scale lowered until it fits).
  let scale = TEX, rects, packed, side;
  for (;;) {
    rects = parts.map((p) => ({ w: Math.max(4, Math.round(p.img.w * scale)) + 2 * PAD, h: Math.max(4, Math.round(p.img.h * scale)) + 2 * PAD }));
    const area = rects.reduce((s, r) => s + r.w * r.h, 0);
    side = Math.min(MAX_SIDE, Math.ceil(Math.max(Math.sqrt(area * 1.15), ...rects.map((r) => r.w)) / 4) * 4);
    packed = packRects(rects, side);
    if (packed.h <= MAX_SIDE && rects.every((r) => r.w <= side)) break;
    scale *= 0.85;
  }
  const W = side, H = Math.ceil(packed.h / 4) * 4;
  const comps = [];
  for (let t = 0; t < parts.length; t++) {
    const p = parts[t], r = rects[t], a = packed.at[t];
    const w = r.w - 2 * PAD, h = r.h - 2 * PAD;
    const img = await sharp(Buffer.from(p.img.data), { raw: { width: p.img.w, height: p.img.h, channels: 4 } })
      .resize(w, h, { fit: 'fill', kernel: 'lanczos3' })
      .extend({ top: PAD, bottom: PAD, left: PAD, right: PAD, extendWith: 'copy' })
      .removeAlpha().png().toBuffer();
    comps.push({ input: img, left: a.x, top: a.y });
    // (uv into the atlas; glTF uv: v down from the top of the picture)
    for (let q = 0; q < p.uv.length; q += 2) {
      p.uv[q] = (a.x + PAD + Math.min(1, Math.max(0, p.uv[q])) * w) / W;
      p.uv[q + 1] = (a.y + PAD + Math.min(1, Math.max(0, p.uv[q + 1])) * h) / H;
    }
  }
  const atlas = await sharp({ create: { width: W, height: H, channels: 3, background: { r: 120, g: 118, b: 112 } } })
    .composite(comps).jpeg({ quality: 92 }).toBuffer();
  const nv = parts.reduce((s, p) => s + p.pos.length / 3, 0), ni = parts.reduce((s, p) => s + p.idx.length, 0);
  const P = new Float32Array(nv * 3), T = new Float32Array(nv * 2), B = new Uint16Array(nv), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  const box = [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity];
  for (const p of parts) {
    const n = p.pos.length / 3;
    P.set(p.pos, ov * 3); T.set(p.uv, ov * 2); B.fill(p.block, ov, ov + n);
    for (let q = 0; q < p.idx.length; q++) I[oi + q] = p.idx[q] + ov;
    ov += n; oi += p.idx.length;
    const b = plan.blocks[p.block].box;
    box[0] = Math.min(box[0], b[0]); box[1] = Math.min(box[1], b[1]); box[2] = Math.max(box[2], b[2]); box[3] = Math.max(box[3], b[3]);
    for (let v = 1; v < p.pos.length; v += 3) { box[4] = Math.min(box[4], p.pos[v]); box[5] = Math.max(box[5], p.pos[v]); }
  }
  const doc = new Document();
  const buf = doc.createBuffer();
  const id = `haut-${k}`;
  const tex = doc.createTexture(id).setImage(atlas).setMimeType('image/jpeg');
  const mat = doc.createMaterial(id).setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(1);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(P).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(T).setBuffer(buf))
    .setAttribute('_BLOCK', doc.createAccessor().setType('SCALAR').setArray(B).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(I).setBuffer(buf))
    .setMaterial(mat);
  const scene = doc.createScene().addChild(doc.createNode(id).setMesh(doc.createMesh(id).addPrimitive(prim)));
  // The windows: a second mesh, as in the far models ("fenetres").
  if (wins.length) {
    const wv = wins.reduce((s, w) => s + w.pos.length / 3, 0), wi = wins.reduce((s, w) => s + w.idx.length, 0);
    const WP = new Float32Array(wv * 3), WC = new Uint8Array(wv * 4), WB = new Uint16Array(wv), WI = new Uint32Array(wi);
    let v0 = 0, i0 = 0;
    for (const w of wins) {
      const n = w.pos.length / 3;
      WP.set(w.pos, v0 * 3); WC.set(w.col, v0 * 4); WB.fill(w.block, v0, v0 + n);
      for (let q = 0; q < w.idx.length; q++) WI[i0 + q] = w.idx[q] + v0;
      v0 += n; i0 += w.idx.length;
    }
    const wmat = doc.createMaterial('fenetres').setMetallicFactor(0).setRoughnessFactor(0.1);
    const wprim = doc.createPrimitive()
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(WP).setBuffer(buf))
      .setAttribute('COLOR_0', doc.createAccessor().setType('VEC4').setArray(WC).setNormalized(true).setBuffer(buf))
      .setAttribute('_BLOCK', doc.createAccessor().setType('SCALAR').setArray(WB).setBuffer(buf))
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(WI).setBuffer(buf))
      .setMaterial(wmat);
    scene.addChild(doc.createNode('fenetres').setMesh(doc.createMesh('fenetres').addPrimitive(wprim)));
  }
  fs.writeFileSync(path.join(OUT, `${id}.glb`), await io.writeBinary(doc));
  allTris += I.length / 3; allIn += trisIn;
  index.cells.push({ id, box: box.map((v) => Math.round(v * 10) / 10), blocks: list, tris: I.length / 3 });
  console.log(`${id}: ${list.length} blocks, ${(trisIn / 1000).toFixed(0)}k -> ${(I.length / 3 / 1000).toFixed(1)}k triangles, ${wins.reduce((s, w) => s + w.idx.length / 3, 0)} window triangles, atlas ${W}x${H} (x${scale.toFixed(2)}), ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
index.cells.sort((a, b) => (a.id < b.id ? -1 : 1));
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index));
console.log(`${index.cells.length} squares, ${(allIn / 1e6).toFixed(2)} M -> ${(allTris / 1e6).toFixed(2)} M triangles`);
