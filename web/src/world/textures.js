// Procedural canvas textures and their shared helpers: building dimensions,
// tiled roofs, the city ground, signs. Facades are painted in facades.js,
// shopfronts in shopfronts.js.

import * as THREE from 'three';
import { makeRng } from '../util.js';

export function canvas(w, h) {
  // (in a worker, painted.js: an offscreen one, kept in memory: they are
  // read back, and sent as bitmaps)
  if (typeof document === 'undefined') {
    const c = new OffscreenCanvas(w, h), get = c.getContext.bind(c);
    c.getContext = (type, o) => get(type, { willReadFrequently: true, ...o });
    return c;
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function toTexture(c, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// Normal map from the luminance of a painted canvas: dark details (glass,
// joints, shadows) read as recessed, light ones (stone, frames) as raised.
export function deriveNormalMap(src, strength = 2.2, invert = false) {
  const w = src.width, h = src.height;
  const sd = src.getContext('2d').getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = (sd[i * 4] * 0.3 + sd[i * 4 + 1] * 0.59 + sd[i * 4 + 2] * 0.11) / 255;
  if (invert) for (let i = 0; i < w * h; i++) lum[i] = 1 - lum[i];
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const L = (x, y) => lum[((y + h) % h) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (L(x + 1, y - 1) + 2 * L(x + 1, y) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x - 1, y) - L(x - 1, y + 1)) * strength;
      const dy = (L(x - 1, y + 1) + 2 * L(x, y + 1) + L(x + 1, y + 1) - L(x - 1, y - 1) - 2 * L(x, y - 1) - L(x + 1, y - 1)) * strength;
      const nx = -dx, ny = dy, nz = 1;
      const l = Math.hypot(nx, ny, nz);
      const o = (y * w + x) * 4;
      d[o] = (nx / l * 0.5 + 0.5) * 255;
      d[o + 1] = (ny / l * 0.5 + 0.5) * 255;
      d[o + 2] = (nz / l * 0.5 + 0.5) * 255;
      d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return toTexture(c, true, false);
}

export function noise(ctx, w, h, rng, amount, alpha = 0.06) {
  for (let i = 0; i < amount; i++) {
    const v = rng() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${alpha * rng()})`;
    ctx.fillRect(rng() * w, rng() * h, 1 + rng() * 3, 1 + rng() * 3);
  }
}

// Facade textures cover BAYS bays x FLOORS floors; shopfronts SHOP_BAYS bays.
export const BAY_W = 3.3;
export const FLOOR_H = 3.2;
export const BAYS = 8; // a facade texture repeats every 26.4 m: wider than most fronts
export const FLOORS = 4;
export const GROUND_H = 4.2;
export const SHOP_BAYS = 12;

export function makeRoof(seed) {
  // 256 px = 4 m: Roman tiles in 16 channels running down the slope (v),
  // staggered courses every 0.5 m. Neutral grey: the vertex tint colours it.
  const rng = makeRng(seed);
  const c = canvas(256, 256);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b9b4ae';
  ctx.fillRect(0, 0, 256, 256);
  for (let col = 0; col < 16; col++) {
    const x = col * 16;
    const gr = ctx.createLinearGradient(x, 0, x + 16, 0);
    gr.addColorStop(0, 'rgba(40,30,25,0.45)'); gr.addColorStop(0.35, 'rgba(255,255,255,0.18)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.08)'); gr.addColorStop(1, 'rgba(40,30,25,0.5)');
    ctx.fillStyle = gr;
    ctx.fillRect(x, 0, 16, 256);
    for (let row = 0; row < 8; row++) {
      const y = row * 32 + (col % 2) * 16;
      ctx.fillStyle = 'rgba(30,22,18,0.4)';
      ctx.fillRect(x + 1, y, 14, 3);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x + 1, y + 3, 14, 2);
      const k = (rng() - 0.5) * 0.18;
      ctx.fillStyle = k > 0 ? `rgba(255,240,220,${k})` : `rgba(20,15,10,${-k})`;
      ctx.fillRect(x, y + 5, 16, 27);
    }
  }
  noise(ctx, 256, 256, rng, 5000, 0.1);
  return { map: toTexture(c), normal: deriveNormalMap(c, 3) };
}

// A city-wide ground texture painted from the occupancy grid.
// Cell types as the ground is painted: a lamp or a tree standing in the
// gravel or the grass (an obstacle cell) keeps the gravel or grass round it.
export function groundCells(grid, T) {
  const c = grid.cells.slice(), w = grid.w, h = grid.h;
  for (let z = 1; z < h - 1; z++) {
    for (let x = 1; x < w - 1; x++) {
      const i = z * w + x;
      if (grid.cells[i] !== T.OBST) continue;
      for (const t of [T.PLAZA, T.GRASS]) {
        const n = (grid.cells[i - 1] === t) + (grid.cells[i + 1] === t) + (grid.cells[i - w] === t) + (grid.cells[i + w] === t);
        if (n >= 2) { c[i] = t; break; }
      }
    }
  }
  // Cells some object reserves without changing the ground under it (the
  // big wheel's base on the gravel): index, type painted.
  if (grid.paintAs) for (const [i, t] of grid.paintAs) if (c[i] === T.OBST) c[i] = t;
  // The carriageway and the pavement part at the kerbs (kerbs.js), not at
  // the cells' staircase.
  if (grid.kerbEdge) kerbCells(c, grid.kerbEdge, T);
  return c;
}

export function makeGroundTexture(grid, T, pxPerM = 3) {
  const { data, W, H } = paintGround(grid, T, pxPerM);
  return groundTexture(data, W, H);
}

// The ground map's pixels (also in a worker, groundWorker.js: `grid` is
// then { cells, distEdge, w, h, paintAs, kerbEdge }), straight into the texture's
// bytes, no canvas: 3 px a metre over the whole playable zone is tens of
// millions of pixels; rows bottom up, as a canvas texture flipped on upload
// would have them.
export function paintGround(grid, T, pxPerM = 3) {
  const W = grid.w * pxPerM, H = grid.h * pxPerM;
  const d = new Uint8ClampedArray(W * H * 4);
  const rng = makeRng(42);
  const colors = {
    [T.OPEN]: [156, 151, 144],
    [T.ROAD]: [84, 83, 81],
    [T.BUILD]: [120, 116, 110],
    [T.WATER]: [60, 80, 80],
    [T.OBST]: [160, 155, 148],
    [T.PLAZA]: [186, 128, 104],
    [T.GRASS]: [86, 118, 62],
  };
  const gw = grid.w;
  const cells = groundCells(grid, T);
  // (the base colours by cell type, flat)
  const base = new Float64Array(256 * 3);
  for (let t = 0; t < 256; t++) { const c = colors[t] || colors[0]; if (c) base.set(c, t * 3); }
  const dist = grid.distEdge, ke = grid.kerbEdge;
  for (let py = 0; py < H; py++) {
    const iz = Math.floor(py / pxPerM), row = iz * gw, fz = iz + (py - iz * pxPerM + 0.5) / pxPerM - 0.5;
    let o = (H - 1 - py) * W * 4;
    // (cell by cell, its pixels in a row: a noise of their own each)
    for (let ix = 0; ix < gw; ix++) {
      const t = cells[row + ix];
      let r0 = base[t * 3], g0 = base[t * 3 + 1], b0 = base[t * 3 + 2], mode = 0;
      const amp = t === T.ROAD ? 14 : 12;
      if (t === T.ROAD) {
        // Curb: darker strip along the edge (at the kerb's line below).
        if (!ke && dist[row + ix] <= 1.01) mode = 1;
        // (Centre lines are painted geometry: see buildRoadMarkings.)
      } else if (t === T.OPEN || t === T.OBST) {
        // Granite slabs, each its own shade (some stained), joints, and a
        // stone curb next to the road.
        // (The slabs themselves are drawn by the ground shader, which also
        // turns ordinary sidewalks into asphalt: here only a faint shading,
        // no 1 m joints that would not match them.)
        const sh = ((Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) >>> 0) % 1000 / 1000;
        const k = (sh - 0.5) * 6;
        r0 += k; g0 += k; b0 += k * 0.95;
        // (The granite curb is drawn by the ground shader: groundDetail.js.)
      } else if (t === T.PLAZA) mode = 2; // gravel
      else if (t === T.GRASS) mode = 3;
      // At the kerb (kerbs.js), pixel by pixel: its side of the line.
      const atKerb = ke && (t === T.ROAD || t === T.OPEN) && Math.abs(ke[row + ix]) < 1.6;
      for (let s = 0; s < pxPerM; s++, o += 4) {
        const n = (rng() - 0.5) * amp;
        let r = r0 + n, g = g0 + n, b = b0 + n;
        if (atKerb) {
          const e = bilinear(ke, gw, grid.h, ix + (s + 0.5) / pxPerM - 0.5, fz);
          if (e < 0) { r = g = b = e > -1 ? 58 : base[T.ROAD * 3] + n; mode = -1; } else if (t === T.ROAD) {
            const sh = ((Math.imul(ix, 73856093) ^ Math.imul(iz, 19349663)) >>> 0) % 1000 / 1000;
            r = base[T.OPEN * 3] + n + (sh - 0.5) * 6; g = base[T.OPEN * 3 + 1] + n + (sh - 0.5) * 6; b = base[T.OPEN * 3 + 2] + n + (sh - 0.5) * 5.7;
            mode = -1;
          } else mode = 0;
        }
        if (mode === 1) r = g = b = 58;
        else if (mode === 2) { const k = (rng() - 0.5) * 24; r += k; g += k * 0.75; b += k * 0.65; } else if (mode === 3) g += (rng() - 0.5) * 25;
        d[o] = r; d[o + 1] = g; d[o + 2] = b; d[o + 3] = 255;
      }
    }
  }
  return { data: d, W, H };
}

// A value of a per-cell map between the cells' centres (x, z in cells, 0
// at the first centre).
function bilinear(a, w, h, x, z) {
  const x0 = Math.max(0, Math.min(w - 2, Math.floor(x))), z0 = Math.max(0, Math.min(h - 2, Math.floor(z)));
  const fx = Math.max(0, Math.min(1, x - x0)), fz = Math.max(0, Math.min(1, z - z0)), i = z0 * w + x0;
  return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fz) + (a[i + w] * (1 - fx) + a[i + w + 1] * fx) * fz;
}

// The cells the ground is painted with take the kerb's side (kerbs.js
// kerbEdge: carriageway or pavement only; the lawns, the gravel, the walls
// stay).
function kerbCells(c, edge, T) {
  for (let i = 0; i < c.length; i++) {
    if (c[i] === T.OPEN && edge[i] < 0) c[i] = T.ROAD;
    else if (c[i] === T.ROAD && edge[i] > 0) c[i] = T.OPEN;
  }
}

export function groundTexture(d, W, H) {
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.userData.bc1 = 'ok'; // (compressed like the canvases, render/compress.js)
  t.needsUpdate = true;
  return t;
}

// Text sign (shop names, traboule plates).
export function makeSignTexture(text, bg = '#7a1f2b', fg = '#fff', w = 512, h = 128, font = 'bold 64px Georgia, serif') {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = fg;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  let size = parseInt(font.match(/(\d+)px/)[1], 10);
  while (ctx.measureText(text).width > w - 40 && size > 12) {
    size -= 2;
    ctx.font = font.replace(/\d+px/, size + 'px');
  }
  ctx.fillText(text, w / 2, h / 2 + 4);
  return toTexture(c, false);
}
