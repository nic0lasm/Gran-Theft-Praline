// The far city from the photomesh: the hills seen from the playable streets
// (Fourvière first), as they are, instead of a terrain and buildings guessed
// from survey roofs.
//
// The Métropole de Lyon 2023 photomesh (3D Tiles 1.0, Licence Ouverte 2.0)
// is cut into ~150 m blocks, each an external tileset whose root tile is the
// whole block at a coarse level (L0: one mesh, one 1024² picture, ~0.8 to 1.7 m
// of geometric error) and whose first children split it into ~6 finer tiles
// (L1, ~0.4 to 0.8 m). For every block of select.py's list this writes
//   <out>/<id>-0.glb   L0, simplified, picture at 512²
//   <out>/<id>-1.glb   L1 merged into one mesh, pictures in one 1536×1024 atlas
// in the game frame (tools/city frame minus (166.55, 36.35), y = NGF - 167.8),
// and <out>/index.json (boxes). pack.mjs (tools/landmarks) then turns the
// pictures into KTX2 and compresses the geometry.
//
//   node build.mjs --list fourviere.json --raw <cache> --out out/fourviere
//
// Dependencies: package.json here (proj4, meshoptimizer, sharp, gltf-transform).

import fs from 'node:fs';
import path from 'node:path';
import proj4 from 'proj4';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';
import { Document, NodeIO } from '@gltf-transform/core';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const SEL = JSON.parse(fs.readFileSync(args.list, 'utf8'));
const LIST = SEL.blocks;
const RAW = args.raw;
const OUT = args.out;
const ERRT = Number(args.errt || 2), ERR0 = Number(args.err0 || 1), ERR1 = Number(args.err1 || 0.4);
const FLAGS = (args.flags || 'LockBorder,Permissive').split(',');
const TEX0 = Number(args.tex0 || 512), TEX1 = Number(args.tex1 || 512);
fs.mkdirSync(OUT, { recursive: true });

// Frames (tools/photomesh frame.mjs): ECEF -> Lambert-93 -> game.
const L93 = '+proj=lcc +lat_0=46.5 +lon_0=3 +lat_1=49 +lat_2=44 +x_0=700000 +y_0=6600000 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs';
const toGeo = proj4('+proj=geocent +datum=WGS84 +units=m +no_defs', 'EPSG:4326');
const toL93 = proj4('EPSG:4326', L93);
const GEOID = 49.36, ALT = 167.8, E0 = 842498 + 166.55, N0 = 6519809 - 36.35;

// A b3dm with glTF 1.0 (KHR_binary_glTF, CESIUM_RTC) -> { pos (game), uv, idx, jpeg }.
function readB3dm(file) {
  const b = fs.readFileSync(file);
  const ftj = b.readUInt32LE(12), ftb = b.readUInt32LE(16), btj = b.readUInt32LE(20), btb = b.readUInt32LE(24);
  const g = b.subarray(28 + ftj + ftb + btj + btb);
  const cl = g.readUInt32LE(12);
  const js = JSON.parse(g.subarray(20, 20 + cl).toString('utf8'));
  const body = g.subarray(20 + cl);
  const rtc = js.extensions?.CESIUM_RTC?.center ?? [0, 0, 0];
  const view = (acc) => {
    const a = js.accessors[acc], bv = js.bufferViews[a.bufferView];
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    const off = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const stride = a.byteStride || 0;
    const C = a.componentType === 5126 ? Float32Array : a.componentType === 5125 ? Uint32Array : Uint16Array;
    const bytes = C.BYTES_PER_ELEMENT;
    const out = new C(a.count * n);
    const buf = body.buffer.slice(body.byteOffset + off, body.byteOffset + off + (stride || n * bytes) * a.count + 8);
    const dv = new DataView(buf);
    const st = stride || n * bytes;
    for (let i = 0; i < a.count; i++)
      for (let k = 0; k < n; k++) {
        const o = i * st + k * bytes;
        out[i * n + k] = C === Float32Array ? dv.getFloat32(o, true) : C === Uint32Array ? dv.getUint32(o, true) : dv.getUint16(o, true);
      }
    return out;
  };
  const parts = [];
  for (const mesh of Object.values(js.meshes))
    for (const p of mesh.primitives) {
      const P = view(p.attributes.POSITION), T = view(p.attributes.TEXCOORD_0), I = view(p.indices);
      const pos = new Float32Array(P.length);
      for (let i = 0; i < P.length; i += 3) {
        const [lon, lat, h] = toGeo.forward([P[i] + rtc[0], P[i + 1] + rtc[1], P[i + 2] + rtc[2]]);
        const [e, n] = toL93.forward([lon, lat]);
        pos[i] = e - E0; pos[i + 1] = h - GEOID - ALT; pos[i + 2] = -(n - N0);
      }
      const mat = js.materials[p.material];
      const tex = js.textures[mat.values.diffuse];
      const img = js.images[tex.source];
      const bv = js.bufferViews[img.extensions.KHR_binary_glTF.bufferView];
      const jpeg = body.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength);
      parts.push({ pos, uv: T, idx: Uint32Array.from(I), jpeg });
    }
  return parts;
}

const UVW = Number(args.uvw || 0);
function simplify(pos, idx, err, uv) {
  if (UVW && uv) {
    const scale = MeshoptSimplifier.getScale(pos, 3);
    const [out] = MeshoptSimplifier.simplifyWithAttributes(idx, pos, 3, uv, 2, [UVW, UVW], null, 0, err / scale, FLAGS);
    return out;
  }
  // Absolute error: scale = extent of the mesh.
  let lo = Infinity, hi = -Infinity;
  for (const v of pos) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const scale = MeshoptSimplifier.getScale(pos, 3);
  const [out] = MeshoptSimplifier.simplify(idx, pos, 3, 0, err / scale, FLAGS);
  return out;
}

// Packs vertices referenced by idx (drops unused ones).
function compact(pos, uv, idx) {
  const map = new Int32Array(pos.length / 3).fill(-1);
  let n = 0;
  for (const i of idx) if (map[i] < 0) map[i] = n++;
  const P = new Float32Array(n * 3), T = new Float32Array(n * 2), I = new Uint32Array(idx.length);
  for (let v = 0; v < map.length; v++) {
    const m = map[v];
    if (m < 0) continue;
    P.set(pos.subarray(v * 3, v * 3 + 3), m * 3);
    T.set(uv.subarray(v * 2, v * 2 + 2), m * 2);
  }
  for (let k = 0; k < idx.length; k++) I[k] = map[idx[k]];
  return { pos: P, uv: T, idx: I };
}

async function writeGlb(file, pos, uv, idx, jpeg) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const tex = doc.createTexture('photo').setImage(jpeg).setMimeType('image/jpeg');
  const mat = doc.createMaterial('photo').setBaseColorTexture(tex).setMetallicFactor(0).setRoughnessFactor(1);
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(pos).setBuffer(buf))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uv).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(idx).setBuffer(buf))
    .setMaterial(mat);
  const mesh = doc.createMesh(path.basename(file, '.glb')).addPrimitive(prim);
  doc.createScene().addChild(doc.createNode(path.basename(file, '.glb')).setMesh(mesh));
  fs.writeFileSync(file, await new NodeIO().writeBinary(doc));
}

// The game's own ground (web/src/world/sliceStreet.json: every 1 m cell of
// its grid but the far banks, 'x'): blocks wholly over it are left out,
// blocks are made only for the top tiles within TOP_R of it and their L1
// only within L1_R (the camera never leaves it by much).
const TOP_R = Number(args.topr || 780), L1_R = Number(args.l1r || 300);
const G = args.street ? JSON.parse(fs.readFileSync(args.street, 'utf8')).ground : null;
const S8 = 8;
const own = G && (() => {
  const nx = Math.ceil(G.w / S8), nz = Math.ceil(G.h / S8);
  const all = new Uint16Array(nx * nz), cnt = new Uint16Array(nx * nz);
  G.rows.forEach((row, j) => {
    let i = 0;
    for (const [, code, n] of row.matchAll(/([a-z])(\d+)/g)) {
      for (let k = 0; k < +n; k++, i++) {
        const c = Math.floor(j / S8) * nx + Math.floor(i / S8);
        cnt[c]++;
        if (code !== 'x') all[c]++;
      }
    }
  });
  return { nx, nz, all, cnt };
})();
// distance from a box to the nearest 8 m cell with any game ground; whether a box is all game ground
const playDist = (box) => {
  if (!own) return 0;
  let best = Infinity;
  for (let c = 0; c < own.all.length; c++) {
    if (!own.all[c]) continue;
    const x = G.x0 + ((c % own.nx) + 0.5) * S8, z = G.z0 + (Math.floor(c / own.nx) + 0.5) * S8;
    const d = Math.hypot(Math.max(box[0] - x, 0, x - box[2]), Math.max(box[1] - z, 0, z - box[3]));
    if (d < best) best = d;
  }
  return best;
};
const allGame = (box) => {
  if (!own) return false;
  for (let z = box[1] + 4; z < box[3]; z += 8)
    for (let x = box[0] + 4; x < box[2]; x += 8) {
      const i = Math.floor((x - G.x0) / S8), j = Math.floor((z - G.z0) / S8);
      if (i < 0 || j < 0 || i >= own.nx || j >= own.nz) return false;
      const c = j * own.nx + i;
      if (own.all[c] < own.cnt[c] * 0.98) return false;
    }
  return true;
};

await MeshoptSimplifier.ready;
const blockId = (d) => d.replace(/^Tile-/, '').replace(/-1-1$/, '').replace(/[^0-9-]/g, '');
const newBox = () => [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity];
const growBox = (box, pos) => {
  for (let i = 0; i < pos.length; i += 3) {
    box[0] = Math.min(box[0], pos[i]); box[2] = Math.max(box[2], pos[i]);
    box[1] = Math.min(box[1], pos[i + 2]); box[3] = Math.max(box[3], pos[i + 2]);
    box[4] = Math.min(box[4], pos[i + 1]); box[5] = Math.max(box[5], pos[i + 1]);
  }
};
const round = (box) => box.map((v) => Math.round(v * 10) / 10);
// ---- top tiles (pyramid level 8), drawn whole when far
const tops = [];
let trisT = 0;
for (const t of SEL.tops) {
  const id = 't' + path.basename(t.uri, '.b3dm').replace(/[^0-9]/g, '');
  const parts = readB3dm(path.join(RAW, t.uri));
  if (!parts.length) continue;
  const box = newBox();
  const { pos, uv, idx, jpeg } = parts[0];
  growBox(box, pos);
  const s = compact(pos, uv, simplify(pos, idx, ERRT, uv));
  const pic = await sharp(jpeg).resize(TEX0, TEX0).jpeg({ quality: 90 }).toBuffer();
  await writeGlb(path.join(OUT, `${id}.glb`), s.pos, s.uv, s.idx, pic);
  trisT += s.idx.length / 3;
  tops.push({ id, box: round(box), blocks: playDist(box) < TOP_R ? t.blocks.map(blockId) : [] });
}
const wantBlocks = new Set(tops.flatMap((t) => t.blocks));
const index = [];
let tris0 = 0, tris1 = 0;
let skipped = 0, noL1 = 0;
for (const blk of LIST) {
  const id = blockId(blk.id);
  if (!wantBlocks.has(id)) continue;
  // ---- L0
  const p0 = readB3dm(path.join(RAW, blk.l0));
  if (!p0.length) continue;
  const box = [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity];
  const grow = (pos) => {
    for (let i = 0; i < pos.length; i += 3) {
      box[0] = Math.min(box[0], pos[i]); box[2] = Math.max(box[2], pos[i]);
      box[1] = Math.min(box[1], pos[i + 2]); box[3] = Math.max(box[3], pos[i + 2]);
      box[4] = Math.min(box[4], pos[i + 1]); box[5] = Math.max(box[5], pos[i + 1]);
    }
  };
  {
    const { pos, uv, idx, jpeg } = p0[0];
    grow(pos);
    if (allGame(box)) { skipped++; continue; }
    const s = compact(pos, uv, simplify(pos, idx, ERR0, uv));
    const pic = await sharp(jpeg).resize(TEX0, TEX0).jpeg({ quality: 90 }).toBuffer();
    await writeGlb(path.join(OUT, `${id}-0.glb`), s.pos, s.uv, s.idx, pic);
    tris0 += s.idx.length / 3;
  }
  // ---- L1: tiles merged, pictures in a COLS x ROWS atlas
  const fine = playDist(box) < L1_R;
  if (!fine) noL1++;
  const tiles = fine ? blk.l1.flatMap((f) => readB3dm(path.join(RAW, f))) : [];
  if (tiles.length) {
    const COLS = Math.min(3, tiles.length), ROWS = Math.ceil(tiles.length / COLS);
    const comps = [];
    let nv = 0, ni = 0;
    const done = [];
    for (let t = 0; t < tiles.length; t++) {
      const { pos, uv, idx, jpeg } = tiles[t];
      grow(pos);
      const s = compact(pos, uv, simplify(pos, idx, ERR1, uv));
      const c = t % COLS, r = Math.floor(t / COLS);
      for (let i = 0; i < s.uv.length; i += 2) {
        s.uv[i] = (c + Math.min(0.999, Math.max(0.001, s.uv[i]))) / COLS;
        s.uv[i + 1] = (r + Math.min(0.999, Math.max(0.001, s.uv[i + 1]))) / ROWS;
      }
      done.push(s); nv += s.pos.length / 3; ni += s.idx.length;
      comps.push({ input: await sharp(jpeg).resize(TEX1, TEX1).toBuffer(), left: c * TEX1, top: r * TEX1 });
    }
    const P = new Float32Array(nv * 3), T = new Float32Array(nv * 2), I = new Uint32Array(ni);
    let ov = 0, oi = 0;
    for (const s of done) {
      P.set(s.pos, ov * 3); T.set(s.uv, ov * 2);
      for (let k = 0; k < s.idx.length; k++) I[oi + k] = s.idx[k] + ov;
      ov += s.pos.length / 3; oi += s.idx.length;
    }
    const atlas = await sharp({ create: { width: COLS * TEX1, height: ROWS * TEX1, channels: 3, background: { r: 128, g: 128, b: 128 } } })
      .composite(comps).jpeg({ quality: 90 }).toBuffer();
    await writeGlb(path.join(OUT, `${id}-1.glb`), P, T, I, atlas);
    tris1 += I.length / 3;
  }
  index.push({ id, box: round(box), l1: tiles.length > 0 });
  if (index.length % 10 === 0) console.log(`${index.length}/${LIST.length}`);
}
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify({
  credit: 'Métropole de Lyon, photomaillage 2023 (Licence Ouverte 2.0)', tops, blocks: index,
}));
console.log(`${skipped} blocks all over the game's ground, ${noL1} without L1`);
console.log(`${tops.length} tops ${(trisT / 1e3).toFixed(0)}k, ${index.length} blocks, L0 ${(tris0 / 1e3).toFixed(0)}k triangles, L1 ${(tris1 / 1e3).toFixed(0)}k`);
