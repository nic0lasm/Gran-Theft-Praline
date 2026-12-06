// Bakes one block of the slice from the photomesh (driven by blocks.cjs):
// the views of its street runs and from above become pieces as for the
// landmarks (bake.js), merged into one mesh over one texture atlas.
//
// The windows found in the photographs become a second mesh of quads that
// the game lights at night (sliceBlocks.js).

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
    // (sides in multiples of four: the GPU's compressed blocks, pack.mjs)
    const W = Math.ceil(Math.min(MAX, Math.max(...rects.map((r) => Math.ceil(r.w * f) + 4), 2 ** Math.ceil(Math.log2(Math.sqrt(area) * f)))) / 4) * 4;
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

// Windows of the street views (windows.js), found at half the atlas
// resolution: each one a quad laid 4 cm out of the photographed wall, with
// its level k (0…7, picked per window), a lamp hash and the corner of the
// quad (for its glazing bars) in its colour (RGBA). The
// game lights them at night (sliceBlocks.js) and sets its lumignons on their
// sills. Also a preview mask of them.
function findBlockWindows(atlas, pieces, at, f, seed, minY) {
  const W = atlas.width, H = atlas.height, mw = Math.ceil(W / 2), mh = Math.ceil(H / 2);
  const mask = new Uint8Array(mw * mh);
  const src = atlas.getContext('2d').getImageData(0, 0, W, H).data;
  let rnd = seed >>> 0;
  const next = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 4294967296; };
  const pos = [], col = [], idx = [];
  const P = new THREE.Vector3();
  pieces.forEach((p, n) => {
    if (!p.side) return;
    const v = p.view, g = p.shot.g;
    const x0 = Math.floor(at[n].x / 2), y0 = Math.floor(at[n].y / 2);
    const wa = Math.ceil(p.w * f), ha = Math.ceil(p.h * f);
    const w = Math.floor(wa / 2), h = Math.floor(ha / 2);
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
    // Mask pixel (i, j) of this piece -> pixel of its view's picture.
    const sx = (i) => p.x0 + ((x0 + i) * 2 - at[n].x) * (p.w / wa);
    const sy = (j) => p.y0 + ((y0 + j) * 2 - at[n].y) * (p.h / ha);
    const pxw = v.w / v.pw, pxh = v.h / v.ph;
    for (const blob of findWindows(lum, w, h, m)) {
      let i0 = w, i1 = 0, j0 = h, j1 = 0;
      for (const k of blob) { const i = k % w, j = (k - i) / w; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
      // The wall there: median depth of the view's heightfield over the window.
      const ds = [];
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const ci = Math.floor(sx(i + 0.5) / g.s), cj = Math.floor(sy(j + 0.5) / g.s);
        if (ci < 0 || cj < 0 || ci >= g.nx || cj >= g.ny) continue;
        const z = g.grid[cj * g.nx + ci];
        if (!Number.isNaN(z)) ds.push(z);
      }
      if (ds.length < 3) continue;
      ds.sort((a, b) => a - b);
      // Only on a flat front: not on the melted parts of the photomesh,
      // nor on the narrow faces of a rounded corner seen askew.
      if (v.w < 4 || ds[Math.floor(ds.length * 0.9)] - ds[Math.floor(ds.length * 0.1)] > 0.25) continue;
      const d = ds[ds.length >> 1] - 0.04;
      const u0 = -v.w / 2 + sx(i0) * pxw, u1 = -v.w / 2 + sx(i1 + 1) * pxw;
      const t0 = v.h / 2 - sy(j0) * pxh, t1 = v.h / 2 - sy(j1 + 1) * pxh;
      if (v.origin.y + t1 < minY) continue; // (below the cut: the game's ground floor)
      const k = Math.floor(next() * 8), lamp = next();
      const base = pos.length / 3;
      for (const [u, t, cu, cv] of [[u0, t1, 0, 0], [u1, t1, 1, 0], [u1, t0, 1, 1], [u0, t0, 0, 1]]) {
        P.copy(v.origin).addScaledVector(v.right, u).addScaledVector(v.up, t).addScaledVector(v.fwd, d);
        pos.push(P.x, P.y, P.z);
        col.push(k / 7, lamp, cu, cv);
      }
      // (counter-clockwise seen from the street)
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      const level = Math.round((0.3 + (0.7 * k) / 7) * 255);
      for (const kk of blob) mask[(y0 + Math.floor(kk / w)) * mw + x0 + (kk % w)] = level;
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
  return { preview: c, pos, col, idx, count: idx.length / 6 };
}

// The photomesh pictures are soft: local contrast at about half a metre
// (clarity: the reliefs and shadows of the front) and at a couple of pixels
// (sharpen: edges of windows and mouldings), on the luminance only.
function blurLum(L, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += L[j * w + Math.min(w - 1, Math.max(0, i))];
    for (let i = 0; i < w; i++) {
      tmp[j * w + i] = s / (2 * r + 1);
      s += L[j * w + Math.min(w - 1, i + r + 1)] - L[j * w + Math.max(0, i - r)];
    }
  }
  for (let i = 0; i < w; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) s += tmp[Math.min(h - 1, Math.max(0, j)) * w + i];
    for (let j = 0; j < h; j++) {
      out[j * w + i] = s / (2 * r + 1);
      s += tmp[Math.min(h - 1, j + r + 1) * w + i] - tmp[Math.max(0, j - r) * w + i];
    }
  }
  return out;
}
function crisp(canvas, clarity, sharpen) {
  if (!clarity && !sharpen) return;
  const w = canvas.width, h = canvas.height, ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h), d = img.data;
  const L = new Float32Array(w * h), V = new Float32Array(w * h);
  for (let k = 0; k < w * h; k++) {
    L[k] = 0.2126 * d[k * 4] + 0.7152 * d[k * 4 + 1] + 0.0722 * d[k * 4 + 2];
    V[k] = L[k] >= 1 ? 1 : 0; // (not the black around the picture)
  }
  // Blurs of the picture alone (normalised by the blurred coverage).
  const blur = (r, twice) => {
    let a = blurLum(L, w, h, r), b = blurLum(V, w, h, r);
    if (twice) { a = blurLum(a, w, h, r); b = blurLum(b, w, h, r); }
    for (let k = 0; k < w * h; k++) a[k] = b[k] > 0.05 ? a[k] / b[k] : L[k];
    return a;
  };
  const wide = blur(4, true), fine = blur(1, false);
  for (let k = 0; k < w * h; k++) {
    if (!V[k]) continue;
    const add = clarity * (L[k] - wide[k]) + sharpen * (L[k] - fine[k]);
    for (let ch = 0; ch < 3; ch++) d[k * 4 + ch] = Math.max(0, Math.min(255, d[k * 4 + ch] + add));
  }
  ctx.putImageData(img, 0, 0);
}

const blobOf = (canvas, type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

// A binary glTF of two meshes: the block (positions, normals, UVs, indices,
// the atlas as a JPEG base colour) and its windows ("fenetres": positions,
// colours, indices).
async function writeGlb(name, pos, nor, uvs, idx, atlas, win, P) {
  const jpeg = new Uint8Array(await (await blobOf(atlas, 'image/jpeg', P.jpeg)).arrayBuffer());
  const n = pos.length / 3, nw = win.pos.length / 3;
  const I = n > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  const WI = nw > 65535 ? new Uint32Array(win.idx) : new Uint16Array(win.idx);
  const parts = [new Float32Array(pos), new Float32Array(nor), new Float32Array(uvs), I, jpeg];
  if (nw) parts.push(new Float32Array(win.pos), new Float32Array(win.col), WI);
  const views = [];
  let off = 0;
  for (const a of parts) {
    views.push({ buffer: 0, byteOffset: off, byteLength: a.byteLength });
    off += Math.ceil(a.byteLength / 4) * 4;
  }
  for (const k of [0, 1, 2, 5, 6]) if (views[k]) views[k].target = 34962;
  for (const k of [3, 7]) if (views[k]) views[k].target = 34963;
  const range = (a) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < a.length; k++) { lo[k % 3] = Math.min(lo[k % 3], a[k]); hi[k % 3] = Math.max(hi[k % 3], a[k]); }
    return { min: lo, max: hi };
  };
  const json = {
    asset: { version: '2.0', generator: 'tools/landmarks/blocks.js' },
    scene: 0,
    scenes: [{ nodes: nw ? [0, 1] : [0] }],
    nodes: [{ mesh: 0, name }, { mesh: 1, name: 'fenetres' }].slice(0, nw ? 2 : 1),
    meshes: [
      { name, primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material: 0 }] },
      { name: 'fenetres', primitives: [{ attributes: { POSITION: 4, COLOR_0: 5 }, indices: 6, material: 1 }] },
    ].slice(0, nw ? 2 : 1),
    materials: [
      { name, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0, roughnessFactor: 0.92 } },
      { name: 'fenetres', pbrMetallicRoughness: { baseColorFactor: [0, 0, 0, 1], metallicFactor: 0, roughnessFactor: 1 } },
    ].slice(0, nw ? 2 : 1),
    samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }],
    images: [{ bufferView: 4, mimeType: 'image/jpeg' }],
    textures: [{ sampler: 0, source: 0 }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', ...range(pos) },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: 3, componentType: n > 65535 ? 5125 : 5123, count: I.length, type: 'SCALAR' },
      { bufferView: 5, componentType: 5126, count: nw, type: 'VEC3', ...range(win.pos) },
      { bufferView: 6, componentType: 5126, count: nw, type: 'VEC4' },
      { bufferView: 7, componentType: nw > 65535 ? 5125 : 5123, count: WI.length, type: 'SCALAR' },
    ].slice(0, nw ? 7 : 4),
    bufferViews: views,
    buffers: [{ byteLength: off }],
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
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
  vs.forEach((v, i) => {
    if (!v.side) return;
    balance(shots[i].canvas, shots[i].depth, P.target, P.chroma);
    crisp(shots[i].canvas, P.clarity, P.sharpen);
  });
  // The colour of the stone of each street view just above the cut (sRGB),
  // for the game's ground floor under it: pixels on the wall line (not the
  // trees in front), the brighter half (not the windows).
  const colours = vs.map((v, i) => {
    if (!v.side) return null;
    const d = shots[i].canvas.getContext('2d').getImageData(0, 0, v.pw, v.ph).data, dep = shots[i].depth;
    const pxh = v.h / v.ph, row = (y) => Math.round((v.origin.y + v.h / 2 - y) / pxh);
    const px = [];
    for (let y = row(P.minY + 3.5); y <= row(P.minY + 0.6); y++) {
      if (y < 0 || y >= v.ph) continue;
      for (let x = 0; x < v.pw; x += 2) {
        const k = y * v.pw + x;
        if (Number.isNaN(dep[k]) || Math.abs(dep[k] - v.wallD) > 1) continue;
        px.push([d[k * 4], d[k * 4 + 1], d[k * 4 + 2]]);
      }
    }
    if (px.length < 50) return null;
    const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    px.sort((a, b) => lum(a) - lum(b));
    const mid = px.slice(Math.floor(px.length * 0.45), Math.floor(px.length * 0.85));
    return [0, 1, 2].map((ch) => Math.round(mid.reduce((s, c) => s + c[ch], 0) / mid.length));
  });
  for (let i = 0; i < vs.length; i++) shots[i].g = heightfield(L, vs[i], shots[i]);
  // Where the photomesh is poor (narrow streets the aircraft did not see
  // into, trees, glass): a street wall whose first floors above the cut are
  // not mostly there, on the wall line, is left to the game's own front
  // (its columns emptied here, and left out of the plan): ragged melted
  // stone would look worse up close than the painted front.
  let first = 0;
  const M = [];
  const poor = vs.map((v, i) => {
    if (!v.side) return [];
    const ws = walls.slice(first, first + B.counts[i]);
    first += B.counts[i];
    const g = shots[i].g, pxw = v.w / v.pw, pxh = v.h / v.ph;
    const top = v.origin.y + v.h / 2 - 8;
    const yA = P.minY + 0.6, yB = Math.max(yA + 2, Math.min(P.minY + 8.6, top - 1.5));
    const jA = Math.max(0, Math.floor((v.origin.y + v.h / 2 - yB) / pxh / g.s)), jB = Math.min(g.ny - 1, Math.floor((v.origin.y + v.h / 2 - yA) / pxh / g.s));
    const u = (x, z) => (x - v.origin.x) * v.right.x + (z - v.origin.z) * v.right.z + v.w / 2;
    const ends = ws.flatMap(([x0, z0, x1, z1]) => [u(x0, z0), u(x1, z1)]);
    const lo = Math.min(...ends), hi = Math.max(...ends);
    // The windows of the band in the picture (half resolution), by their
    // centre across the view (metres): a front the aircraft saw well shows
    // rows of them, a melted one hardly any.
    const p0 = Math.max(0, Math.floor((v.origin.y + v.h / 2 - yB) / pxh)), p1 = Math.min(v.ph, Math.ceil((v.origin.y + v.h / 2 - yA) / pxh));
    const w2 = Math.floor(v.pw / 2), h2 = Math.floor((p1 - p0) / 2);
    const winU = [];
    if (w2 > 4 && h2 > 4) {
      const d = shots[i].canvas.getContext('2d').getImageData(0, p0, w2 * 2, h2 * 2).data, lum = new Float32Array(w2 * h2);
      for (let j = 0; j < h2; j++) for (let i2 = 0; i2 < w2; i2++) {
        let t = 0;
        for (let bb = 0; bb < 2; bb++) for (let aa = 0; aa < 2; aa++) {
          const k = ((j * 2 + bb) * w2 * 2 + i2 * 2 + aa) * 4;
          t += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
        }
        lum[j * w2 + i2] = t / 4;
      }
      for (const blob of findWindows(lum, w2, h2, pxw * 2)) winU.push((blob.reduce((t, k) => t + (k % w2), 0) / blob.length + 0.5) * pxw * 2);
    }
    return ws.map(([x0, z0, x1, z1]) => {
      const a = Math.min(u(x0, z0), u(x1, z1)), b = Math.max(u(x0, z0), u(x1, z1));
      const iA = Math.max(0, Math.floor(a / pxw / g.s)), iB = Math.min(g.nx - 1, Math.floor(b / pxw / g.s));
      let ok = 0, all = 0;
      const zs = [];
      for (let j = jA; j <= jB; j++) for (let i2 = iA; i2 <= iB; i2++) {
        const z = g.grid[j * g.nx + i2];
        all++;
        if (!Number.isNaN(z) && z - v.wallD > -1.2 && z - v.wallD < 3.2) { ok++; zs.push(z); }
      }
      const cover = all ? ok / all : 0;
      // Lumps: how much of the front stands more than 0.6 m off its median
      // plane (balconies are thin; a melted front bulges).
      zs.sort((p, q) => p - q);
      const zm = zs.length ? zs[zs.length >> 1] : 0;
      const rough = zs.length ? zs.filter((z) => Math.abs(z - zm) > 0.6).length / zs.length : 1;
      // Windows per 100 m2 of the band.
      const dens = (100 * winU.filter((x) => x >= a && x <= b).length) / Math.max(1, (b - a) * (yB - yA));
      M.push([i, Math.round((b - a) * 10) / 10, Math.round(cover * 100) / 100, Math.round(rough * 100) / 100, Math.round(dens * 10) / 10]);
      const poorWall = cover < P.cover || (P.rough != null && rough > P.rough) || (P.dens != null && b - a > P.densMin && dens < P.dens);
      if (!poorWall) return null;
      // (the wall and half a metre past its ends; at the ends of the run,
      // the margins of the view too)
      const cA = a <= lo + 0.01 ? 0 : Math.max(0, Math.floor((a - 0.5) / pxw / g.s));
      const cB = b >= hi - 0.01 ? g.nx - 1 : Math.min(g.nx - 1, Math.floor((b + 0.5) / pxw / g.s));
      for (let j = 0; j < g.ny; j++) for (let i2 = cA; i2 <= cB; i2++) g.grid[j * g.nx + i2] = NaN;
      return Math.round(cover * 100) / 100;
    });
  });
  // How far behind the game's wall line the photographed front stands, just
  // above the cut (90th percentile over the run, metres; the game puts the
  // shaded painted front behind it further in).
  const setbacks = vs.map((v, i) => {
    if (!v.side) return null;
    const g = shots[i].g, pxh = v.h / v.ph;
    const j = Math.floor((v.origin.y + v.h / 2 - (P.minY + (P.footLift ?? 0.4) + 0.3)) / pxh / g.s);
    if (j < 0 || j >= g.ny) return null;
    const ds = [];
    for (let i2 = 0; i2 < g.nx; i2++) { const z = g.grid[j * g.nx + i2]; if (!Number.isNaN(z)) ds.push(z - v.wallD); }
    if (ds.length < 5) return null;
    ds.sort((a, b) => a - b);
    return Math.round(ds[Math.floor(ds.length * 0.9)] * 100) / 100;
  });
  // Street trees in front of the first floors: whatever stands more than
  // P.treeCut in front of the wall line below P.minY + P.treeTop is laid on
  // the wall line, a picture on the stone rather than a grey sheet hanging
  // over the pavement (the game has its own trees there).
  if (P.treeCut > 0) vs.forEach((v, i) => {
    if (!v.side) return;
    const g = shots[i].g, pxh = v.h / v.ph;
    for (let j = 0; j < g.ny; j++) {
      if (v.origin.y + v.h / 2 - (j + 0.5) * g.s * pxh > P.minY + (v.treeTop ?? P.treeTop)) continue;
      for (let i2 = 0; i2 < g.nx; i2++) { const k = j * g.nx + i2; if (g.grid[k] < v.wallD - P.treeCut) g.grid[k] = v.wallD; }
    }
  });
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
    pieces.push({ geo, shot: shots[i], pw, ph, x0, y0, w: x1 - x0, h: y1 - y0, side: vs[i].side, view: vs[i], metres: vs[i].w / pw });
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
  const win = findBlockWindows(atlas, pieces, at, f, seed, P.minY);
  const glb = await writeGlb(B.id, pos, nor, uvs, idx, atlas, win, P);
  let bin = '';
  for (let i = 0; i < glb.length; i += 0x8000) bin += String.fromCharCode.apply(null, glb.subarray(i, i + 0x8000));
  return {
    glb: btoa(bin), atlas: atlas.toDataURL('image/jpeg', 0.7), mask: win.preview.toDataURL('image/png'),
    windows: win.count, tris: idx.length / 3, size: [W, H], colours, setbacks, poor, metrics: M,
  };
};

window.ready = true;
