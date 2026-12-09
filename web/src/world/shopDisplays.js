// The window displays of the real shops (realShops.js): one atlas of the
// rooms behind the glass, by trade. It depends on the data alone, so it is
// painted in a worker while the city loads (painted.js, world.displays).

import * as THREE from 'three';
import { makeRng, hashString } from '../util.js';
import { paintDisplay } from './shopfronts.js';
import { makeCanvas } from './frontKit.js';
import { FABRIC, PROP } from './shopFurniture.js';

// Window displays: one 512 x 256 tile per trade (two for the common ones),
// painted at twice the scale of the shopfront textures (4.8 x 2.4 m), and a
// last tile of plain colours for the rooms' floors, walls and ceilings.
export const TILE_W = 512, TILE_H = 256;
const SWATCHES = {
  floor: ['#b5ada1', '#8a6446', '#5a534c', '#c9c5be', '#9d968b'],
  wall: ['#f2efe8', '#e8e0d0', '#d9d4cc', '#cfc6b8', '#efe6d6', '#c9b89a', '#dfe3e2'],
  ceiling: ['#e9e7e2'],
  fabric: FABRIC, // the furniture's (shopFurniture.js)
  prop: PROP,
};
export function displayAtlas(goodsList) {
  const variants = [];
  for (const g of goodsList) for (let v = 0; v < (g.n > 20 ? 2 : 1); v++) variants.push([g.goods, v]);
  const cols = 4, rows = Math.ceil((variants.length + 1) / cols);
  const c = makeCanvas(TILE_W * cols, TILE_H * rows), g = c.getContext('2d');
  const tiles = {};
  variants.forEach(([goods, v], i) => {
    const x = (i % cols) * TILE_W, y = Math.floor(i / cols) * TILE_H;
    paintDisplay(g, goods, x, y, TILE_W, TILE_H, makeRng(hashString(goods) + v * 7919), 2);
    (tiles[goods] = tiles[goods] || []).push({ x, y });
  });
  // Swatches: 64 px squares, each with the light the room's corners keep
  // from it painted in (the room has no occlusion pass of its own, see the
  // glass): a wall darkens towards the back and along the floor and ceiling
  // (the canvas' left is the window, its top the ceiling), a floor or a
  // ceiling towards the back (top) and the side walls. `flat` is a plain
  // spot in the middle for shelves and counters.
  const i0 = variants.length, sx = (i0 % cols) * TILE_W, sy = Math.floor(i0 / cols) * TILE_H;
  const sw = {};
  let k = 0;
  const shadeBand = (x0, y0, x1, y1, a) => {
    const gr = g.createLinearGradient(x0, y0, x1, y1);
    gr.addColorStop(0, `rgba(0,0,0,${a})`); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
  };
  for (const [kind, cs] of Object.entries(SWATCHES)) {
    sw[kind] = cs.map((col) => {
      const x = sx + (k % 8) * 64, y = sy + Math.floor(k / 8) * 64;
      k++;
      g.fillStyle = col; g.fillRect(x, y, 64, 64);
      if (kind === 'fabric') {
        // Folds running down the cloth.
        for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(0,0,0,${0.05 + ((i * 5) % 7) * 0.012})`; g.fillRect(x + 3 + i * 6.5 + ((i * 3) % 4), y, 2 + (i % 3), 64); }
        g.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 5; i++) g.fillRect(x + 6 + i * 12, y, 2, 64);
        return { x: x + 2, y: y + 2, w: 60, h: 60, flat: { x: x + 30, y: y + 30, w: 4, h: 4 } };
      }
      if (kind === 'prop') return { x: x + 2, y: y + 2, w: 60, h: 60, flat: { x: x + 28, y: y + 28, w: 8, h: 8 } };
      if (kind === 'wall') {
        shadeBand(x + 64, 0, x, 0, 0.42); g.fillRect(x, y, 64, 64);
        shadeBand(0, y, 0, y + 12, 0.28); g.fillRect(x, y, 64, 12);
        shadeBand(0, y + 64, 0, y + 50, 0.32); g.fillRect(x, y + 50, 64, 14);
      } else {
        shadeBand(0, y, 0, y + 64, 0.4); g.fillRect(x, y, 64, 64);
        shadeBand(x, 0, x + 12, 0, 0.26); g.fillRect(x, y, 12, 64);
        shadeBand(x + 64, 0, x + 52, 0, 0.26); g.fillRect(x + 52, y, 12, 64);
      }
      return { x: x + 2, y: y + 2, w: 60, h: 60, flat: { x: x + 30, y: y + 44, w: 4, h: 4 } };
    });
  }
  return { c, tiles, sw };
}

// The trades of a list of fronts and how many fronts each has.
export function displayGoods(fronts) {
  const count = {};
  for (const f of fronts) count[f.g] = (count[f.g] || 0) + 1;
  return Object.entries(count).map(([goods, n]) => ({ goods, n }));
}

// The painter (painted.js): the atlas with its canvas as a texture, to cross
// from the worker.
export function paintDisplays(goodsList) {
  const d = displayAtlas(goodsList);
  const tex = new THREE.CanvasTexture(d.c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  return { tex, tiles: d.tiles, sw: d.sw };
}
