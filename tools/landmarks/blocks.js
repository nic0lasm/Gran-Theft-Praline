// Bakes one block of the slice from the photomesh (driven by blocks.cjs):
// the views of its street runs and from above become pieces as for the
// landmarks (bake.js), merged into one mesh over one texture atlas.
//
// The atlas also gets a night mask (the GLB's emissive texture): the dark
// panes of the photographed windows, each window one grey level that the
// game turns into a lit room or not as the night goes on (sliceBlocks.js).

import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import { loadTiles, shoot, balance, heightfield, piece } from './bake.js';
import { findWindows } from './windows.js';

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

// Shelf packing of the views' used rectangles into one atlas, at most
// MAX wide and high (all pictures scaled down together if they do not fit).
const MAX = 4096;
function pack(rects) {
  const area = rects.reduce((s, r) => s + (r.w + 4) * (r.h + 4), 0);
  for (let f = Math.min(1, Math.sqrt((MAX * MAX * 0.8) / area)); ; f *= 0.9) {
    const W = Math.min(MAX, Math.max(...rects.map((r) => Math.ceil(r.w * f) + 4), 2 ** Math.ceil(Math.log2(Math.sqrt(area) * f))));
    let x = 0, y = 0, shelf = 0;
    const at = [];
    for (const r of [...rects].sort((a, b) => b.h - a.h)) {
      const w = Math.ceil(r.w * f) + 4, h = Math.ceil(r.h * f) + 4;
      if (x + w > W) { x = 0; y += shelf; shelf = 0; }
      at[rects.indexOf(r)] = { x: x + 2, y: y + 2 };
      x += w; shelf = Math.max(shelf, h);
    }
    const H = Math.ceil((y + shelf) / 4) * 4;
    if (H <= MAX) return { f, W, H, at };
  }
}

// Windows of the street views (windows.js), at half the atlas resolution,
// each written as one level 0.3 + 0.7 k / 7 (k = 0…7, picked per window).
function windowMask(atlas, pieces, at, f, seed) {
  const W = atlas.width, H = atlas.height, mw = Math.ceil(W / 2), mh = Math.ceil(H / 2);
  const mask = new Uint8Array(mw * mh);
  const src = atlas.getContext('2d').getImageData(0, 0, W, H).data;
  let rnd = seed >>> 0;
  const next = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 4294967296; };
  let windows = 0;
  pieces.forEach((p, n) => {
    if (!p.side) return;
    const x0 = Math.floor(at[n].x / 2), y0 = Math.floor(at[n].y / 2);
    const w = Math.floor(Math.ceil(p.w * f) / 2), h = Math.floor(Math.ceil(p.h * f) / 2);
    if (w < 4 || h < 4) return;
    const m = (p.metres / f) * 2; // metres per mask pixel
    const lum = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let s = 0;
      for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) {
        const k = (Math.min(H - 1, (y0 + j) * 2 + b) * W + Math.min(W - 1, (x0 + i) * 2 + a)) * 4;
        s += 0.2126 * src[k] + 0.7152 * src[k + 1] + 0.0722 * src[k + 2];
      }
      lum[j * w + i] = s / 4;
    }
    for (const blob of findWindows(lum, w, h, m)) {
      const level = Math.round((0.3 + (0.7 * Math.floor(next() * 8)) / 7) * 255);
      for (const k of blob) mask[(y0 + Math.floor(k / w)) * mw + x0 + (k % w)] = level;
      windows++;
    }
  });
  const c = document.createElement('canvas');
  c.width = mw; c.height = mh;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(mw, mh);
  for (let k = 0; k < mw * mh; k++) {
    img.data[k * 4] = img.data[k * 4 + 1] = img.data[k * 4 + 2] = mask[k];
    img.data[k * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, windows };
}

const blobOf = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// A binary glTF of one mesh: positions, normals, UVs, indices, the atlas
// (JPEG) as base colour and the window mask (PNG) as emissive texture.
async function writeGlb(name, pos, nor, uvs, idx, atlas, mask, P) {
  const images = [
    new Uint8Array(await (await blobOf(atlas, 'image/jpeg', P.jpeg)).arrayBuffer()),
    new Uint8Array(await (await blobOf(mask, 'image/png')).arrayBuffer()),
  ];
  const n = pos.length / 3;
  const I = n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  const parts = [new Float32Array(pos), new Float32Array(nor), new Float32Array(uvs), I, ...images];
  const views = [];
  let off = 0;
  for (const a of parts) {
    const len = a.byteLength;
    views.push({ buffer: 0, byteOffset: off, byteLength: len });
    off += Math.ceil(len / 4) * 4;
  }
  [0, 1, 2].forEach((k) => { views[k].target = 34962; });
  views[3].target = 34963;
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < pos.length; k++) { lo[k % 3] = Math.min(lo[k % 3], pos[k]); hi[k % 3] = Math.max(hi[k % 3], pos[k]); }
  const json = {
    asset: { version: '2.0', generator: 'tools/landmarks/blocks.js' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name }],
    meshes: [{ name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] }],
    materials: [{
      name,
      pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.92 },
      emissiveTexture: { index: 1 },
      emissiveFactor: [0, 0, 0],
    }],
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: 4, mimeType: 'image/jpeg' }, { bufferView: 5, mimeType: 'image/png' }],
    textures: [{ sampler: 0, source: 0 }, { sampler: 0, source: 1 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', min: lo, max: hi },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: 3, componentType: n > 65535 ? 5125 : 5123, count: I.length, type: 'SCALAR' },
    ],
    bufferViews: views,
    buffers: [{ byteLength: off }],
  };
  let text = new TextEncoder().encode(JSON.stringify(json));
  const jlen = Math.ceil(text.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jlen + 8 + off);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jlen, true); dv.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jlen);
  out.set(text, 20);
  const b0 = 20 + jlen;
  dv.setUint32(b0, off, true); dv.setUint32(b0 + 4, 0x004e4942, true);
  parts.forEach((a, k) => out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), b0 + 8 + views[k].byteOffset));
  text = null;
  return out;
}

window.bakeBlock = async (B, views, tiles, P) => {
  await MeshoptSimplifier.ready;
  await loadTiles(tiles);
  const vs = views.map((v) => {
    const o = { ...v, fwd: v3(v.fwd), up: v3(v.up), origin: v3(v.origin) };
    o.right = new THREE.Vector3().crossVectors(o.fwd, o.up).normalize();
    return o;
  });
  // The footprint of the block (its buildings' ground plans), and up to
  // P.keep in front of its street walls (cornices, balconies, oriels).
  const tops = B.tops, walls = B.walls;
  const inTri = (x, z, [a, b, c]) => {
    const s = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const inside = (x, z) => tops.some((t) => inTri(x, z, t));
  const front = (x, z) => walls.some(([x0, z0, x1, z1, nx, nz]) => {
    const ex = x1 - x0, ez = z1 - z0, l2 = ex * ex + ez * ez || 1;
    const u = ((x - x0) * ex + (z - z0) * ez) / l2;
    const out = (x - x0) * nx + (z - z0) * nz;
    return u > -0.05 && u < 1.05 && out > -0.5 && out < P.keep;
  });
  const keep = (x, z) => inside(x, z) || front(x, z);
  const shots = vs.map((v) => shoot(v));
  const L = { ...P, id: B.id };
  vs.forEach((v, i) => { if (v.side) balance(shots[i].canvas, shots[i].depth, P.target, P.chroma); });
  for (let i = 0; i < vs.length; i++) shots[i].g = heightfield(L, vs[i], shots[i]);
  const pieces = [];
  for (let i = 0; i < vs.length; i++) {
    const { geo } = piece(L, vs[i], shots[i], vs, shots, keep, inside);
    if (!geo.index || !geo.index.count) continue;
    // The part of the picture in use.
    const uv = geo.attributes.uv.array, pw = vs[i].pw, ph = vs[i].ph;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = 0; k < uv.length; k += 2) {
      x0 = Math.min(x0, uv[k] * pw); x1 = Math.max(x1, uv[k] * pw);
      y0 = Math.min(y0, uv[k + 1] * ph); y1 = Math.max(y1, uv[k + 1] * ph);
    }
    x0 = Math.max(0, Math.floor(x0) - 1); y0 = Math.max(0, Math.floor(y0) - 1);
    x1 = Math.min(pw, Math.ceil(x1) + 1); y1 = Math.min(ph, Math.ceil(y1) + 1);
    pieces.push({ geo, shot: shots[i], pw, ph, x0, y0, w: x1 - x0, h: y1 - y0, side: vs[i].side, metres: vs[i].w / pw });
  }
  if (!pieces.length) return null;
  const { f, W, H, at } = pack(pieces);
  const atlas = document.createElement('canvas');
  atlas.width = W; atlas.height = H;
  const ctx = atlas.getContext('2d');
  ctx.fillStyle = '#8a8378';
  ctx.fillRect(0, 0, W, H);
  const pos = [], nor = [], uvs = [], idx = [];
  pieces.forEach((p, n) => {
    const a = at[n], w = Math.ceil(p.w * f), h = Math.ceil(p.h * f);
    // 2 px of the picture's own edge around it (no bleeding of the neighbours).
    ctx.drawImage(p.shot.canvas, p.x0, p.y0, p.w, p.h, a.x - 2, a.y - 2, w + 4, h + 4);
    ctx.drawImage(p.shot.canvas, p.x0, p.y0, p.w, p.h, a.x, a.y, w, h);
    const base = pos.length / 3;
    const g = p.geo, ps = g.attributes.position.array, ns = g.attributes.normal.array, us = g.attributes.uv.array;
    for (let k = 0; k < ps.length; k++) pos.push(ps[k]);
    for (let k = 0; k < ns.length; k++) nor.push(ns[k]);
    for (let k = 0; k < us.length; k += 2) {
      uvs.push((a.x + (us[k] * p.pw - p.x0) * (w / p.w)) / W, (a.y + (us[k + 1] * p.ph - p.y0) * (h / p.h)) / H);
    }
    for (const i of g.index.array) idx.push(base + i);
  });
  let seed = 0;
  for (const ch of B.id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const mask = windowMask(atlas, pieces, at, f, seed);
  const glb = await writeGlb(B.id, pos, nor, uvs, idx, atlas, mask.canvas, P);
  let bin = '';
  for (let i = 0; i < glb.length; i += 0x8000) bin += String.fromCharCode.apply(null, glb.subarray(i, i + 0x8000));
  return {
    glb: btoa(bin), atlas: atlas.toDataURL('image/jpeg', 0.7), mask: mask.canvas.toDataURL('image/png'),
    windows: mask.windows, tris: idx.length / 3, size: [W, H],
  };
};

window.ready = true;
