// The real shops of the Presqu'île. OpenStreetMap knows them, and
// tools/city/web_shops.py snaps each one to the wall it opens on
// (osmShops.json, ODbL). Each one gets a front built in 3D, in front
// of the plain stone ground floor painted on the walls:
//   - a stone surround with the glazing set back (modern fronts), or a
//     painted wooden front with pilasters, cornice and base panels (cafés,
//     restaurants, bakers, grocers, chocolatiers…);
//   - a fascia with its real name, or letters straight on the stone;
//   - shop windows with a display of its trade behind the glass, a door;
//   - a striped awning over cafés and restaurants, a blade sign for the
//     pharmacies, tobacconists and hotels, a projecting sign with its name
//     on many of the others.
// The glazing is cut out of the slice's ground-floor walls (the stone round
// it is rebuilt here, see buildSliceGround, with the party walls that cross
// a shop) and set back in the wall, with the shop behind it: floor, ceiling,
// side walls and the trade's display on the back and side walls, lit from
// inside; the glass in front only adds the street's reflection. The doors of
// the buildings between the shops, their numbers and the street plates come
// from entrances.js, the windows of the rest of the ground floor from
// groundWindows.js, the roller shutters, down while a shop is shut, from
// shutters.js, and the cafés' terraces from terraces.js. Eight draw calls for
// the fronts: the ground-floor stone, the frames (vertex colours over a stone
// grain), the rooms (one atlas of window displays), the glass and the signs
// (one atlas of names, the letters on stone cut out by alpha test), the doors
// and plates, the windows' curtains and grilles, the shutters down.

import * as THREE from 'three';
import data from './osmShops.json';
import { makeRng, hashString } from '../util.js';
import { paintDisplay } from './shopfronts.js';
import { BRANDS } from './brands.js';
import { T } from './grid.js';
import { GROUND_H } from './textures.js';
import { PLINTH_W } from './plinth.js';
import { PHOTOS, bakedBlock, photoTint, groundFar } from './sliceBlocks.js';
import { Acc, Shelf, frameOf, box, face, makeCanvas, fitFont, lin, SERIF, SANS, STONE } from './frontKit.js';
import { planEntrances, buildEntrances } from './entrances.js';
import { addDownpipes } from './downpipes.js';
import { buildFootGrime } from './footGrime.js';
import { furnish, FABRIC, PROP } from './shopFurniture.js';
import { buildStreetBoards } from './streetBoards.js';
import { buildIlluminations } from './illuminations.js';
import { buildWindowDecor } from './windowDecor.js';
import { buildDoorStickers } from './doorStickers.js';
import { addAlarms } from './alarms.js';
import { addShopLamps } from './shopLamps.js';
import { CROSS, buildLedSigns } from './ledSigns.js';
import { addShutter, buildShutters } from './shutters.js';
import { buildTerraces } from './terraces.js';
import { CHAINS } from './chains.js';
import { planGroundWindows, buildGroundWindows } from './groundWindows.js';

const DIDONE = "Didot, 'Bodoni 72', 'Bodoni MT', Georgia, serif";
const WOODEN = new Set(['bouchon', 'cafe', 'chocolate', 'bread', 'grocery', 'wine', 'cheese', 'books', 'flowers']);
const AWNING = new Set(['bouchon', 'cafe', 'bread', 'chocolate', 'grocery', 'cheese', 'wine', 'flowers', 'fastfood']);
// Painted wood, the gilt or cream letters that go with it.
const WOODS = [['#1f2a24', '#d9b86a'], ['#23272f', '#e3c47e'], ['#4a1f22', '#e8d3a0'], ['#1c1c1c', '#d9b86a'], ['#3a2a1e', '#efe1b5'],
  ['#2f4a35', '#f1e6c8'], ['#1f3550', '#f0d48a'], ['#5a1e22', '#f3e2b3'], ['#e6dfd0', '#2b2b2b'], ['#6f7f6a', '#f4ecd6']];
// Modern fascia panels and their letters.
const PANELS = [['#151515', '#f4efe6'], ['#f4f2ee', '#1b1b1b'], ['#1f2a44', '#ffffff'], ['#7a1f2b', '#ffffff'], ['#2e3236', '#e8e0cf'],
  ['#ffffff', '#c62828'], ['#0f3b5f', '#ffffff'], ['#e9e2d6', '#3a3a3a']];
const AWNINGS = [['#7a1f2b', '#f3e2b3'], ['#2e5a3a', '#f1ead2'], ['#1f3550', '#f2efe8'], ['#8b1d1d', '#8b1d1d'], ['#3a2418', '#c9a35a'], ['#2b2b2b', '#2b2b2b']];

const SIGN_H = 56; // atlas pixels of a fascia's height (0.5 to 0.6 m)

// The name as it is lettered: font, case, colours, panel or letters on stone.
function lettering(f, rng) {
  // A chain's own (chains.js).
  const ch = CHAINS[f.n];
  if (ch) {
    const fam = ch.font === 'didone' ? DIDONE : ch.font === 'serif' ? SERIF : SANS;
    return {
      bg: ch.bg || null, fg: ch.fg, font: `${ch.italic ? 'italic ' : ''}${ch.weight || 400} #px ${fam}`, panel: !!ch.bg,
      upper: !!ch.upper, lower: !!ch.lower, text: ch.text, spacing: ch.spacing || 0, gilt: !!ch.gilt, chain: true,
    };
  }
  const wooden = f.style === 'bois';
  if (wooden) {
    const [bg, fg] = rng.pick(WOODS);
    return { bg, fg, font: rng() < 0.6 ? `italic bold #px ${SERIF}` : `bold #px ${SERIF}`, upper: rng() < 0.35, panel: true, gilt: fg !== '#2b2b2b' };
  }
  const luxe = f.g === 'jewels' || f.g === 'perfume' || (f.g === 'clothes' && rng() < 0.3);
  if (luxe || rng() < 0.3) {
    // Letters fixed on the stone.
    const fg = rng.pick(['#1b1b1b', '#1b1b1b', '#2e3236', '#9a7a3e']);
    return { bg: null, fg, font: luxe ? `#px ${DIDONE}` : `600 #px ${SANS}`, upper: true, panel: false, spacing: luxe ? 0.18 : 0.08 };
  }
  const [bg, fg] = rng.pick(PANELS);
  return { bg, fg, font: rng() < 0.75 ? `600 #px ${SANS}` : `bold #px ${SERIF}`, upper: rng() < 0.7, panel: true };
}

function paintName(sh, f, L) {
  const g = sh.g, text = L.text || (L.upper ? f.n.toUpperCase() : L.lower ? f.n.toLowerCase() : f.n);
  const size = fitFont(g, text, 1000, L.font, 35);
  const spacing = (L.spacing || 0) * size;
  const tw = g.measureText(text).width + spacing * Math.max(0, text.length - 1);
  const w = Math.ceil(tw + 28);
  const r = sh.take(w, SIGN_H);
  if (L.bg) { g.fillStyle = L.bg; g.fillRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8); }
  g.font = L.font.replace('#', size); g.textBaseline = 'middle'; g.textAlign = 'left';
  const draw = (col, dx, dy) => {
    g.fillStyle = col;
    if (!spacing) g.fillText(text, r.x + 14 + dx, r.y + SIGN_H / 2 + 2 + dy);
    else { let x = r.x + 14 + dx; for (const ch of text) { g.fillText(ch, x, r.y + SIGN_H / 2 + 2 + dy); x += g.measureText(ch).width + spacing; } }
  };
  // Raised letters: a little shadow under them, a lit edge on gilt.
  draw(L.bg ? 'rgba(0,0,0,0.35)' : 'rgba(40,32,24,0.35)', 1.5, 2);
  if (L.gilt) draw('#fff2c4', -0.6, -0.8);
  draw(L.fg, 0, 0);
  return r;
}

function paintBrand(sh, id) {
  const W = 640, H = 120, c = makeCanvas(W, H);
  BRANDS[id].sign(c.getContext('2d'), W, H);
  const r = sh.take(Math.round(SIGN_H * W / H), SIGN_H);
  sh.g.drawImage(c, r.x, r.y, r.w, r.h);
  // Bleed the edge colours into the padding (mip levels).
  sh.g.drawImage(c, 0, 0, 2, H, r.x - 4, r.y, 4, r.h);
  sh.g.drawImage(c, W - 2, 0, 2, H, r.x + r.w, r.y, 4, r.h);
  return r;
}

// Projecting signs ("enseignes drapeaux") with the shop's own name, on many
// of the small shops: a square or a disc in the front's colours, a fine
// border, the name on one or two lines (or the brand's sign).
const FLAG_P = { bouchon: 0.8, cafe: 0.75, bread: 0.7, grocery: 0.55, chocolate: 0.6, salon: 0.6, books: 0.7, wine: 0.7, cheese: 0.7, flowers: 0.6, fastfood: 0.5, glasses: 0.55, jewels: 0.45, deco: 0.5, listings: 0.5, bank: 0.6 };
const FLAG_PX = 96;
function paintFlag(sh, f, rng) {
  const g = sh.g, L = f.L, disc = !f.L.brand && rng() < 0.3;
  let bg = L.bg, fg = L.fg;
  if (!bg) [bg, fg] = L.chain ? ['#f4f2ee', L.fg] : rng.pick([['#1b1b1b', '#efe8da'], ['#efe8da', '#1b1b1b'], ['#1f2a44', '#efe8da'], ['#7a1f2b', '#f3e2b3']]);
  const r = sh.take(FLAG_PX, FLAG_PX), cx = r.x + FLAG_PX / 2, cy = r.y + FLAG_PX / 2;
  g.save();
  g.beginPath();
  if (disc) g.arc(cx, cy, FLAG_PX / 2 - 1, 0, Math.PI * 2);
  else g.rect(r.x, r.y, FLAG_PX, FLAG_PX);
  g.fillStyle = bg; g.fill();
  if (!disc) { g.fillRect(r.x - 4, r.y - 4, FLAG_PX + 8, FLAG_PX + 8); } // bleed for the mip levels
  g.clip();
  if (L.brand) {
    const W = 640, H = 120, c = makeCanvas(W, H);
    BRANDS[f.b].sign(c.getContext('2d'), W, H);
    const dw = FLAG_PX * 0.92, dh = (dw * H) / W;
    g.drawImage(c, 0, 0, W, H, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    g.strokeStyle = fg; g.lineWidth = 2;
    if (disc) { g.beginPath(); g.arc(cx, cy, FLAG_PX / 2 - 7, 0, Math.PI * 2); g.stroke(); } else g.strokeRect(r.x + 6, r.y + 6, FLAG_PX - 12, FLAG_PX - 12);
    // The name on one or two lines, as large as it fits.
    const text = L.upper ? f.n.toUpperCase() : f.n, words = text.split(/\s+/);
    g.font = (L.font || `600 #px ${SANS}`).replace('#', 30);
    let lines = [text];
    if (words.length > 1) {
      let best = 1e9;
      for (let k = 1; k < words.length; k++) {
        const a = words.slice(0, k).join(' '), b = words.slice(k).join(' ');
        const m = Math.max(g.measureText(a).width, g.measureText(b).width);
        if (m < best) { best = m; lines = [a, b]; }
      }
    }
    if (lines.length > 1 && g.measureText(text).width < g.measureText(lines[0]).width * 1.3) lines = [text];
    const maxW = disc ? FLAG_PX * 0.68 : FLAG_PX * 0.8;
    let size = 30;
    for (; size > 9; size--) {
      g.font = (L.font || `600 #px ${SANS}`).replace('#', size);
      if (Math.max(...lines.map((l) => g.measureText(l).width)) <= maxW && size * 1.15 * lines.length <= FLAG_PX * 0.62) break;
    }
    g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    lines.forEach((l, i) => g.fillText(l, cx, cy + (i - (lines.length - 1) / 2) * size * 1.15 + 1));
  }
  g.restore();
  return { ...r, disc };
}

// Blade signs: a green cross, the tobacconist's "carotte", a hotel's upright.
// A cash machine's face (0.6 x 1.2 m): brushed steel, the bank's band,
// the screen, the keypad and its three coloured keys, the card and cash
// slots.
function paintATM(sh, band) {
  const r = sh.take(64, 128), g = sh.g, { x, y } = r;
  const gr = g.createLinearGradient(x, y, x + 64, y);
  gr.addColorStop(0, '#9da2a6'); gr.addColorStop(0.5, '#c4c8cb'); gr.addColorStop(1, '#8e9397');
  g.fillStyle = gr; g.fillRect(x, y, 64, 128);
  for (let k = 0; k < 128; k += 2) { g.fillStyle = `rgba(255,255,255,${0.03 + ((k * 13) % 7) * 0.006})`; g.fillRect(x, y + k, 64, 1); }
  g.fillStyle = band; g.fillRect(x, y, 64, 16);
  g.fillStyle = '#ffffff'; g.font = `bold 8px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('RETRAIT 24H/24', x + 32, y + 8.5);
  // Screen, sunk under its hood.
  g.fillStyle = '#2a2e31'; g.fillRect(x + 8, y + 22, 48, 34);
  const sc = g.createLinearGradient(x, y + 24, x, y + 54);
  sc.addColorStop(0, '#3d7bd1'); sc.addColorStop(1, '#1c4c9a');
  g.fillStyle = sc; g.fillRect(x + 10, y + 24, 44, 30);
  g.fillStyle = 'rgba(255,255,255,0.85)';
  g.fillRect(x + 16, y + 30, 32, 2); g.fillRect(x + 20, y + 36, 24, 1.5); g.fillRect(x + 12, y + 44, 12, 4); g.fillRect(x + 40, y + 44, 12, 4);
  // Card slot (lit green) and keypad.
  g.fillStyle = '#1b1d1f'; g.fillRect(x + 42, y + 62, 14, 4); g.fillStyle = '#3cff6a'; g.fillRect(x + 42, y + 62, 14, 1.2);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) { g.fillStyle = '#5c6165'; g.fillRect(x + 10 + j * 7, y + 64 + i * 6, 5.5, 4.5); }
  ['#d32f2f', '#f2c12e', '#2e9e4f'].forEach((c, i) => { g.fillStyle = c; g.fillRect(x + 33, y + 64 + i * 6, 6, 4.5); });
  // Cash slot, receipts.
  g.fillStyle = '#1b1d1f'; g.fillRect(x + 12, y + 96, 40, 5); g.fillRect(x + 22, y + 108, 20, 2.5);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, 63, 127);
  return r;
}

function paintBlade(sh, kind) {
  const g = sh.g;
  if (kind === 'croix') {
    const r = sh.take(96, 96), m = 48, a = 30, b = 12;
    g.fillStyle = '#0a7a35';
    g.fillRect(r.x + m - b, r.y + m - a, 2 * b, 2 * a); g.fillRect(r.x + m - a, r.y + m - b, 2 * a, 2 * b);
    g.fillStyle = '#35d06e';
    g.fillRect(r.x + m - b + 3, r.y + m - a + 3, 2 * b - 6, 2 * a - 6); g.fillRect(r.x + m - a + 3, r.y + m - b + 3, 2 * a - 6, 2 * b - 6);
    return r;
  }
  if (kind === 'carotte') {
    const r = sh.take(56, 112);
    g.fillStyle = '#c62828';
    g.beginPath(); g.moveTo(r.x + 28, r.y + 2); g.lineTo(r.x + 54, r.y + 22); g.lineTo(r.x + 54, r.y + 90); g.lineTo(r.x + 28, r.y + 110); g.lineTo(r.x + 2, r.y + 90); g.lineTo(r.x + 2, r.y + 22); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.font = `bold 15px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    [...'TABAC'].forEach((ch, i) => g.fillText(ch, r.x + 28, r.y + 26 + i * 15));
    return r;
  }
  const r = sh.take(48, 176);
  g.fillStyle = '#1f2a44'; g.fillRect(r.x, r.y, r.w, r.h);
  g.strokeStyle = '#c9a35a'; g.lineWidth = 2; g.strokeRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
  g.fillStyle = '#f4efe6'; g.font = `bold 24px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  [...'HÔTEL'].forEach((ch, i) => g.fillText(ch, r.x + 24, r.y + 30 + i * 30));
  return r;
}

// Window displays: one 512 x 256 tile per trade (two for the common ones),
// painted at twice the scale of the shopfront textures (4.8 x 2.4 m), and a
// last tile of plain colours for the rooms' floors, walls and ceilings.
const TILE_W = 512, TILE_H = 256;
const SWATCHES = {
  floor: ['#b5ada1', '#8a6446', '#5a534c', '#c9c5be', '#9d968b'],
  wall: ['#f2efe8', '#e8e0d0', '#d9d4cc', '#cfc6b8', '#efe6d6', '#c9b89a', '#dfe3e2'],
  ceiling: ['#e9e7e2'],
  fabric: FABRIC, // the furniture's (shopFurniture.js)
  prop: PROP,
};
function displayAtlas(goodsList) {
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

// ---- Fronts --------------------------------------------------------------------
// `own`: the fronts of the game's own shops on the slice (see sliceWallAt),
// built the same way, with their brand's sign.
export function buildRealShops(world, doors = [], own = []) {
  const clear = (f) => !doors.some((d) => Math.abs((d.x - f.x) * f.nz - (d.z - f.z) * f.nx) < f.w / 2 + 3.5 && Math.abs((d.x - f.x) * f.nx + (d.z - f.z) * f.nz) < 4)
    && !own.some((o) => Math.abs((o.x - f.x) * f.nz - (o.z - f.z) * f.nx) < (f.w + o.w) / 2 + 0.1 && Math.abs((o.x - f.x) * f.nx + (o.z - f.z) * f.nz) < 1.5);
  const fronts = data.fronts.filter(clear).concat(own.map((o) => ({ ...o, own: true }))).map((f) => {
    const rng = makeRng(hashString(f.n + f.x.toFixed(1)));
    const style = !CHAINS[f.n] && (WOODEN.has(f.g) || (f.g === 'jewels' && rng() < 0.5) || (f.g === 'deco' && rng() < 0.35)) ? 'bois' : 'moderne';
    return { ...f, rng, style };
  });

  // Atlases.
  const count = {};
  for (const f of fronts) count[f.g] = (count[f.g] || 0) + 1;
  const disp = displayAtlas(Object.entries(count).map(([goods, n]) => ({ goods, n })));
  // (about 14 px of atlas height per front at 2048 px wide, signs, flags
  // and cash machines; the atlas is 8192 wide so that it stays within what
  // every GPU takes, 8192 high: 2048 wide it ran to 19,456, which three
  // shrank on the fly, signs blurred, before compress.js could take it)
  const AW = 8192;
  const sh = new Shelf(AW, Math.max(1024, Math.ceil(fronts.length * 3.5 / 256) * 256));
  for (const f of fronts) {
    f.L = f.b && BRANDS[f.b] ? { panel: true, brand: true, bg: BRANDS[f.b].color } : lettering(f, f.rng);
    f.sign = f.L.brand ? paintBrand(sh, f.b) : paintName(sh, f, f.L);
  }
  const blades = { croix: paintBlade(sh, 'croix'), carotte: paintBlade(sh, 'carotte'), hotel: paintBlade(sh, 'hotel') };
  for (const f of fronts) if (f.g === 'bank' && !f.own) f.atm = paintATM(sh, f.L.bg && f.L.bg !== '#ffffff' ? f.L.bg : f.L.fg && f.L.fg !== '#ffffff' ? f.L.fg : '#1f3550');
  for (const f of fronts) {
    const rng = makeRng(hashString('drapeau' + f.n + f.x.toFixed(1)));
    if (f.g === 'pharma' || f.g === 'press' || f.k === 'hotel' || f.w < 3.2) continue;
    if (rng() < (FLAG_P[f.g] ?? 0.35)) f.flag = paintFlag(sh, f, rng);
  }
  const SH = Math.ceil(sh.used / 64) * 64;
  const signCanvas = makeCanvas(AW, SH);
  signCanvas.getContext('2d').drawImage(sh.c, 0, 0);
  const DW = disp.c.width, DH = disp.c.height;
  // Atlas rectangles to uv (canvas textures are flipped: v = 1 - y / h).
  const sUV = (x0, y0, x1, y1) => [x0 / AW, 1 - y1 / SH, x1 / AW, 1 - y0 / SH];
  const dUV = (x0, y0, x1, y1) => [x0 / DW, 1 - y1 / DH, x1 / DW, 1 - y0 / DH];

  const frames = new Acc(), rooms = new Acc(), glass = new Acc(), signs = new Acc(), shut = new Acc(), awn = new Acc();
  for (const f of fronts) buildFront(f, frames, rooms, glass, signs, { sUV, dUV, disp, blades, grid: world.grid, shut, awn });
  // The buildings' own doors, numbers and street plates (entrances.js).
  // (the memorial plaques of the slice too, world.slicePlaques)
  const plan = planEntrances(fronts, doors, { memorials: world.slicePlaques || [] });
  // Windows in the rest of the ground floor (groundWindows.js); the doors'
  // entry phones and meter boxes keep clear of them.
  const walls = world.reliefWalls();
  const wins = planGroundWindows(world, walls, fronts, plan.doors, [...plan.numbers, ...plan.extras], doors);
  plan.fronts = [...plan.fronts, ...wins];
  buildSliceGround(world, [...fronts, ...plan.doors, ...wins]);
  const entrances = buildEntrances(world, plan, frames);
  world.streetDoors = plan.doors; // (people come out of them and go in: peds.js)
  world.atms = fronts.filter((f) => f.atmAt).map((f) => f.atmAt); // (cash machines people use)
  world.awnSpots = fronts.filter((f) => f.awnSpots).flatMap((f) => f.awnSpots.map(([x, z]) => ({ x, z, nx: f.nx, nz: f.nz, f }))); // (shelter from the rain)
  world.memorials = plan.memorials;
  const windows = buildGroundWindows(wins, frames, glass);
  world.groundWindows = wins.length;
  // Downpipes down the street walls, clear of all that (downpipes.js).
  world.downpipes = addDownpipes(world, frames, walls, [...fronts, ...plan.doors, ...plan.extras, ...wins], plan.numbers, plan.plates);
  // Alarm sirens high on a pier (alarms.js).
  world.alarms = addAlarms(frames, fronts, plan.numbers);
  // Gooseneck lamps over the traditional fascias (shopLamps.js).
  world.shopLamps = addShopLamps(frames, fronts, plan.plates);
  // The pharmacies' LED crosses (ledSigns.js).
  world.ledSigns = buildLedSigns(fronts);

  // Materials.
  const grain = stoneGrain();
  const frameMat = new THREE.MeshStandardMaterial({ map: grain, vertexColors: true, roughness: 0.72, metalness: 0 });
  const dispTex = new THREE.CanvasTexture(disp.c);
  dispTex.colorSpace = THREE.SRGBColorSpace; dispTex.anisotropy = 8;
  // The shop is lit inside, day and night (dayGlow, see World.setNight).
  // Little of the daylight reaches the back of a shop and its own lights are
  // far weaker than the sun: from the street it reads darker than the stone
  // around it, as in a photograph.
  const roomMat = new THREE.MeshStandardMaterial({ map: dispTex, emissiveMap: dispTex, vertexColors: true, color: 0x3a3a3a, emissive: 0xfff0dc, emissiveIntensity: 0, roughness: 0.85, metalness: 0 });
  roomMat.userData.nightK = 0.85; roomMat.userData.dayGlow = 0.11;
  // The glass only adds what it mirrors (additive, no colour of its own). It
  // writes depth: the occlusion and haze passes then see the window, not the
  // small room behind it (whose corners would fill with occlusion noise).
  // It mirrors the scene's environment (the city probe round the camera by
  // day) as its own map: three.js would otherwise dim it to the scene's
  // environmentIntensity, tuned for the diffuse fill, and a pane would show
  // a tenth of the street it faces.
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x000000, roughness: 0.04, metalness: 0, envMapIntensity: 1.3, transparent: true, blending: THREE.AdditiveBlending });
  const signTex = new THREE.CanvasTexture(signCanvas);
  signTex.colorSpace = THREE.SRGBColorSpace; signTex.anisotropy = 8;
  const signMat = new THREE.MeshStandardMaterial({ map: signTex, emissiveMap: signTex, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.5, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide });
  signMat.userData.nightK = 0.7;
  world.nightMaterials.push(roomMat, signMat);

  const group = new THREE.Group();
  group.name = 'realShops';
  for (const [acc, mat, shadow] of [[frames, frameMat, true], [rooms, roomMat, false], [glass, glassMat, false], [signs, signMat, false]]) {
    const m = new THREE.Mesh(acc.geometry(), mat);
    m.castShadow = shadow; m.receiveShadow = true;
    if (mat === glassMat) {
      world.shopGlass = { mesh: m, fronts };
      m.onBeforeRender = (r, scene) => {
        glassMat.envMap = scene.environment;
        glassMat.envMapIntensity = Math.min(1.4, scene.environmentIntensity * 2.4);
      };
    }
    m.matrixAutoUpdate = false;
    group.add(m);
  }
  group.add(entrances, windows);
  group.add(world.shopLamps.group);
  group.add(world.ledSigns.group);
  // The street's grime at the foot of the walls (footGrime.js).
  group.add(buildFootGrime(world, walls, fronts, plan.doors));
  // Roller shutters, down while the shop is shut, awnings out while it is
  // open (shutters.js).
  const shutters = buildShutters(world, fronts, shut, awn, frameMat);
  group.add(shutters.mesh, shutters.awnings);
  world.shopHours = shutters;
  world.scene.add(group);
  world.entranceDoors = plan.doors.map((d) => ({ x: d.x, z: d.z, nx: d.nx, nz: d.nz, w: d.dw, pros: d.pros || 0, num: d.num }));
  world.realFronts = fronts.map((f) => ({ x: f.x, z: f.z, nx: f.nx, nz: f.nz, w: f.w, name: f.n, goods: f.g, door: f.e, open: f.open }));
  // The cafés' and restaurants' terraces, out while they trade (terraces.js).
  world.terraces = buildTerraces(world, fronts);
  group.add(world.terraces.group);
  // Their pavement boards, out while they trade (streetBoards.js).
  world.streetBoards = buildStreetBoards(world, fronts, world.terraces.terraces);
  group.add(world.streetBoards.mesh);
  // The Christmas lights across the streets, the shops' fir trees and
  // festoons, the lumignons of the 8th (illuminations.js, sapins.js).
  const onPavement = [...world.streetBoards.boards, ...world.terraces.terraces.flatMap((t) => t.tables)];
  world.illuminations = buildIlluminations(world, walls, fronts, onPavement);
  group.add(world.illuminations.group);
  // Snow and greetings on the shop windows (windowDecor.js), in December.
  const decor = buildWindowDecor(fronts);
  group.add(decor.mesh);
  world.illuminations.seasonal.push(decor.mesh);
  world.windowDecor = decor;
  // Opening hours and the card sticker on the doors (doorStickers.js).
  world.doorStickers = buildDoorStickers(fronts);
  group.add(world.doorStickers.mesh);
  return group;
}

// The plain stone ground floor of the slice (World keeps its wall polygons
// apart from the merged buildings), with the shop windows cut out of it.
// Called at load with no fronts, then again once the fronts are known.
// The wall of the slice behind a pavement point (px, pz) facing roughly
// (nx, nz): where a front `want` metres wide fits on it, as close to the
// point as the run of wall allows. Returns the front's centre on the wall,
// the wall's normal, the width, the point's offset from the centre along
// the wall (e) and its distance from the wall (d); null off the slice.
export function sliceWallAt(world, px, pz, nx, nz, want, avoid = []) {
  let best = null;
  const unit = (n) => { const l = Math.hypot(n.x, n.z) || 1; return [n.x / l, n.z / l]; };
  for (const { poly, n } of world.sliceGround || []) {
    const [ux, uz] = unit(n);
    if (ux * nx + uz * nz < 0.9) continue;
    const d = (px - poly[0].x) * ux + (pz - poly[0].z) * uz;
    if (d < -0.5 || d > 4) continue; // (the grid's buildings can stand a little proud of their walls)
    let lo = Infinity, hi = -Infinity;
    for (const v of poly) { const t = (v.x - px) * uz - (v.z - pz) * ux; lo = Math.min(lo, t); hi = Math.max(hi, t); }
    if (lo > 0.3 || hi < -0.3) continue;
    if (!best || Math.abs(d) < Math.abs(best.d)) best = { d, ux, uz };
  }
  if (!best) return null;
  const { ux, uz, d } = best, tx = uz, tz = -ux;
  const cx = px - ux * d, cz = pz - uz * d;
  // The run of wall in that plane round the point.
  const spans = [];
  for (const { poly, n } of world.sliceGround) {
    const [vx, vz] = unit(n);
    if (vx * ux + vz * uz < 0.99 || Math.abs((poly[0].x - cx) * ux + (poly[0].z - cz) * uz) > 0.3) continue;
    let lo = Infinity, hi = -Infinity;
    for (const v of poly) { const t = (v.x - cx) * tx + (v.z - cz) * tz; lo = Math.min(lo, t); hi = Math.max(hi, t); }
    spans.push([lo, hi]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let run = null;
  for (const [lo, hi] of spans) {
    if (run && lo <= run[1] + 0.3) run[1] = Math.max(run[1], hi);
    else if (!run || run[1] < 0) run = [lo, hi];
  }
  if (!run || run[0] > 0.3 || run[1] < -0.3) return null;
  let a = run[0] + 0.35, b = run[1] - 0.35;
  // Clear of the fronts already on that wall, and of the real shops that
  // will stay (those within 3.5 m of the door give way, see buildRealShops).
  for (const f of [...avoid, ...data.fronts]) {
    if (f.nx * ux + f.nz * uz < 0.99 || Math.abs((f.x - cx) * ux + (f.z - cz) * uz) > 0.3) continue;
    const fu = (f.x - cx) * tx + (f.z - cz) * tz;
    if (!avoid.includes(f) && Math.abs(fu) < f.w / 2 + 3.5) continue;
    if (fu + f.w / 2 <= 0) a = Math.max(a, fu + f.w / 2 + 0.1);
    else if (fu - f.w / 2 >= 0) b = Math.min(b, fu - f.w / 2 - 0.1);
    else return null;
  }
  if (b - a < 2.5 || a > -0.4 || b < 0.4) return null;
  const w = Math.min(want, b - a), mid = Math.max(a + w / 2, Math.min(b - w / 2, 0));
  return { x: cx + tx * mid, z: cz + tz * mid, nx: ux, nz: uz, w, e: -mid, d };
}

export function buildSliceGround(world, fronts) {
  const acc = new Acc(), W = PLINTH_W, nears = [], fars = [];
  // Convex polygon clipped to f(v) >= 0, f linear.
  const clip = (poly, fn) => {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], fa = fn(a), fb = fn(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) out.push(a.clone().lerp(b, fa / (fa - fb)));
    }
    return out;
  };
  const cuts = fronts.filter((f) => f.open);
  // Each opening only touches the walls round it: cuts bucketed by 8 m
  // cells (over the whole Presqu'île, every wall against every opening
  // took seconds).
  const C = 8, bucket = new Map();
  cuts.forEach((f, k) => {
    const { g0, g1, back } = f.open;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const s of [g0, g1]) for (const d of [Math.min(back, 0) - 1, 1]) {
      const x = f.x + s * f.nz + d * f.nx, z = f.z - s * f.nx + d * f.nz;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
    }
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) {
      for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) {
        const key = i * 65536 + j;
        let l = bucket.get(key);
        if (!l) bucket.set(key, (l = []));
        l.push(k);
      }
    }
  });
  const near = (poly) => {
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const v of poly) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); z0 = Math.min(z0, v.z); z1 = Math.max(z1, v.z); }
    const ks = new Set();
    for (let i = Math.floor(x0 / C); i <= Math.floor(x1 / C); i++) {
      for (let j = Math.floor(z0 / C); j <= Math.floor(z1 / C); j++) for (const k of bucket.get(i * 65536 + j) || []) ks.add(k);
    }
    return [...ks].sort((a, b) => a - b).map((k) => cuts[k]);
  };
  for (const { poly, n, info } of world.sliceGround || []) {
    const len = Math.hypot(n.x, n.z) || 1, nx = n.x / len, nz = n.z / len;
    let pieces = [poly];
    for (const f of near(poly)) {
      const sOf = (v) => (v.x - f.x) * f.nz - (v.z - f.z) * f.nx;
      const dOf = (v) => (v.x - f.x) * f.nx + (v.z - f.z) * f.nz;
      const { g0, g1, top, back, bot = 0 } = f.open;
      let lo = Infinity, hi = -Infinity;
      for (const v of poly) { const t = sOf(v); lo = Math.min(lo, t); hi = Math.max(hi, t); }
      if (hi <= g0 || lo >= g1) continue;
      // A wall across the shop (the party wall of two buildings the shop
      // straddles, from the facade back): what of it stands in the room goes.
      if (Math.abs(nx * f.nx + nz * f.nz) < 0.3) {
        let dHi = -Infinity;
        for (const v of poly) dHi = Math.max(dHi, dOf(v));
        if (lo > g0 + 0.02 && hi < g1 - 0.02 && dHi < 0.5 && dHi > back) pieces = pieces.map((pc) => clip(pc, (v) => back - 0.02 - dOf(v))).filter((pc) => pc.length >= 3);
        continue;
      }
      if (nx * f.nx + nz * f.nz < 0.95 || Math.abs(dOf(poly[0])) > 0.35) continue;
      const next = [];
      for (const pc of pieces) {
        next.push(clip(pc, (v) => g0 - sOf(v)), clip(pc, (v) => sOf(v) - g1));
        next.push(clip(clip(clip(pc, (v) => sOf(v) - g0), (v) => g1 - sOf(v)), (v) => v.y - top));
        // (a window: the wall under its sill stays)
        if (bot > 0) next.push(clip(clip(clip(pc, (v) => sOf(v) - g0), (v) => g1 - sOf(v)), (v) => bot - v.y));
      }
      pieces = next.filter((pc) => pc.length >= 3);
    }
    const tx = n.z / len, tz = -n.x / len;
    // (under a photographed block: the colour it takes from afar, groundFar)
    const nb = bakedBlock(info.name), pt = nb ? photoTint(info.name) : null, pm = world.plinthMean;
    const fc = pt && pm ? pt.map((c, k) => Math.min(1.6, c / pm[k])) : info.tint;
    for (const pc of pieces) {
      const uvs = pc.map((v) => [(v.x * tx + v.z * tz + info.uOff) / W, Math.max(0, v.y) / GROUND_H]);
      acc.poly(pc, n, uvs, info.tint);
      for (let k = 0; k < (pc.length - 2) * 3; k++) { nears.push(pt ? nb : 0); fars.push(fc[0], fc[1], fc[2]); }
    }
  }
  const geometry = () => {
    const g = acc.geometry();
    if (nears.some((v) => v)) {
      g.setAttribute('aNear', new THREE.Float32BufferAttribute(nears, 1));
      g.setAttribute('aFar', new THREE.Float32BufferAttribute(fars, 3));
    }
    return g;
  };
  if (world.sliceGroundMesh) {
    world.sliceGroundMesh.geometry.dispose();
    world.sliceGroundMesh.geometry = geometry();
    return world.sliceGroundMesh;
  }
  const mesh = new THREE.Mesh(geometry(), PHOTOS ? groundFar(world.materials[6]) : world.materials[6]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.name = 'sliceGround';
  world.scene.add(mesh);
  world.sliceGroundMesh = mesh;
  return mesh;
}

function stoneGrain() {
  const c = makeCanvas(256, 256), g = c.getContext('2d'), rng = makeRng(77);
  g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) { const v = rng() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${0.03 + rng() * 0.05})`; g.fillRect(rng() * 256, rng() * 256, 1.5, 1.5); }
  for (let i = 0; i < 40; i++) {
    const x = rng() * 256, y = rng() * 256, r = 10 + rng() * 40, gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, `rgba(120,110,100,${0.04 + rng() * 0.05})`); gr.addColorStop(1, 'rgba(120,110,100,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function buildFront(f, frames, rooms, glass, signs, A) {
  const F = frameOf(f), rng = f.rng, w = f.w, h = w / 2;
  const wood = f.style === 'bois';
  const woodCol = wood ? (f.L.bg || rng.pick(WOODS)[0]) : null;
  const C = (hex) => lin(hex);
  const stone = C(STONE), alu = C(rng.pick(['#2e3236', '#2e3236', '#1c1c1c', '#8f9396'])), dark = C('#3a3733');
  const wc = wood ? C(woodCol) : alu, wl = wood ? lin(woodCol).map((v) => Math.min(1, v * 1.35 + 0.02)) : alu;
  // Pier width and where the glazing runs.
  const pier = wood ? 0.3 : Math.min(0.45, w * 0.07 + 0.12);
  f.pier = pier;
  const g0 = -h + pier, g1 = h - pier;
  const top = 3.3, sill = wood ? 0.62 : 0.14;
  // Glass: in the wooden front, or set back 0.25 m into the wall.
  const dGlass = wood ? 0.06 : -0.25, dFront = wood ? 0.15 : 0.22;
  f.dFront = dFront;
  // The door, where the entrance is.
  const dw = Math.min(1.2, (g1 - g0) * 0.35);
  const de = Math.max(g0 + dw / 2 + 0.05, Math.min(g1 - dw / 2 - 0.05, f.e));
  const d0 = de - dw / 2, d1 = de + dw / 2;

  if (wood) {
    // Pilasters with capitals and bases, base panels, fascia, cornice.
    for (const [a, b] of [[-h, -h + pier], [h - pier, h]]) {
      box(frames, F, a, b, 0, top, 0, dFront, wc);
      box(frames, F, a - 0.03, b + 0.03, top - 0.12, top, 0, dFront + 0.04, wl);
      box(frames, F, a - 0.03, b + 0.03, 0, 0.18, 0, dFront + 0.03, wl, 'b');
    }
    for (const [a, b] of [[g0, d0], [d1, g1]]) {
      if (b - a < 0.05) continue;
      box(frames, F, a, b, 0, sill, 0, 0.11, wc, 'b');
      box(frames, F, a + 0.12, b - 0.12, 0.12, sill - 0.1, 0.11, 0.13, wl, 'b');
      box(frames, F, a - 0.02, b + 0.02, sill, sill + 0.05, 0, 0.15, wl);
    }
    box(frames, F, -h, h, top, 4.02, 0, dFront, wc);
    box(frames, F, -h - 0.08, h + 0.08, 4.02, 4.16, 0, dFront + 0.1, wl);
    // Fascia face: the name in the middle, the plain wood each side.
    fascia(signs, F, f, -h + 0.06, h - 0.06, top + 0.05, 3.97, dFront + 0.01, A);
    f.fasc = { u0: -h + 0.06, u1: h - 0.06, v0: top + 0.05, v1: 3.97, d: dFront + 0.01, base: [4.16, dFront + 0.06] };
  } else {
    // Stone surround: two piers and the lintel, the glazing set back.
    for (const [a, b] of [[-h, g0], [g1, h]]) box(frames, F, a, b, 0, top, 0, dFront, stone);
    box(frames, F, -h, h, top, 4.12, 0, dFront, stone);
    box(frames, F, g0, g1, 0, sill, dGlass - 0.02, 0.02, dark, 'b');
    // The reveal: the wall's thickness round the glazing.
    box(frames, F, g0 - 0.3, g0, sill, top, dGlass, 0, stone, 'ftb');
    box(frames, F, g1, g1 + 0.3, sill, top, dGlass, 0, stone, 'ftb');
    box(frames, F, g0, g1, top, top + 0.3, dGlass, 0, stone, 'flrt');
    if (f.L.panel) {
      box(frames, F, -h + 0.25, h - 0.25, top + 0.12, 3.98, dFront, dFront + 0.06, C(f.L.bg || '#151515'), 'f');
      fascia(signs, F, f, -h + 0.25, h - 0.25, top + 0.12, 3.98, dFront + 0.062, A);
    } else {
      // Letters on the stone, raised a little.
      const r = f.sign, asp = r.w / r.h;
      let lh = 0.5, lw = lh * asp;
      if (lw > w - 0.6) { lw = w - 0.6; lh = lw / asp; }
      face(signs, F, -lw / 2, lw / 2, 3.72 - lh / 2, 3.72 + lh / 2, dFront + 0.03, A.sUV(r.x, r.y, r.x + r.w, r.y + r.h));
      f.fasc = { u0: -lw / 2, u1: lw / 2, v0: 3.72 - lh / 2, v1: 3.72 + lh / 2, d: dFront + 0.03, base: [4.02, dFront] };
    }
  }

  // The shop behind the glazing: as deep as the building allows (1.5 to
  // 4.5 m), its trade's display on the back wall.
  const dIn = Math.min(0, dGlass) - 0.01;
  let depth = 1.5;
  for (let k = 1.5; k <= 5.5; k += 0.5) {
    const x = f.x - f.nx * k, z = f.z - f.nz * k;
    let inside = true;
    for (const u of [g0 + 0.3, (g0 + g1) / 2, g1 - 0.3]) if (A.grid.type(x + f.nz * u, z - f.nx * u) !== T.BUILD) inside = false;
    if (!inside) break;
    depth = k - 1;
  }
  depth = Math.max(1.5, Math.min(4.5, depth));
  const dBack = dIn - depth, ceil = top + 0.25;
  f.open = { g0, g1, top, back: dBack };
  const tiles = A.disp.tiles[f.g] || A.disp.tiles.clothes;
  const tile = tiles[Math.floor(rng() * tiles.length)];
  {
    // Back wall: a piece of the display tile with its proportions (4.8 x 2.4 m).
    const bw = g1 - g0, fw = Math.min(1, bw / 4.8), ox = rng() * (1 - fw);
    const x0 = tile.x + ox * TILE_W, x1 = x0 + fw * TILE_W, y0 = tile.y, y1 = tile.y + TILE_H;
    const r = A.dUV(x0 + 2, y0 + 2, x1 - 2, y1 - 2);
    rng(); // (it was mirrored one time in two: the posters' words read backwards)
    face(rooms, F, g0, g1, 0, ceil, dBack, r, [0.95, 0.95, 0.95]);
    // Floor, ceiling and side walls, facing in.
    const sw = (kind) => { const q = rng.pick(A.disp.sw[kind]); return A.dUV(q.x, q.y, q.x + q.w, q.y + q.h); };
    const { P } = F, wallUV = sw('wall'), fl = sw('floor'), ce = sw('ceiling');
    const uvq = (r2) => [[r2[0], r2[1]], [r2[2], r2[1]], [r2[2], r2[3]], [r2[0], r2[3]]];
    rooms.quad([P(g0, 0.02, dIn), P(g1, 0.02, dIn), P(g1, 0.02, dBack), P(g0, 0.02, dBack)], [0, 1, 0], uvq(fl), [0.8, 0.8, 0.8]);
    rooms.quad([P(g0, ceil, dIn), P(g1, ceil, dIn), P(g1, ceil, dBack), P(g0, ceil, dBack)], [0, -1, 0], uvq(ce), [1, 1, 1]);
    // Side walls: stocked like the back one (another piece of the display,
    // seen at a slant from the pavement) or bare, with shelves.
    const stocked = [rng() < 0.8, rng() < 0.8];
    const sideUV = (k) => {
      if (!stocked[k]) return wallUV;
      const t2 = tiles[Math.floor(rng() * tiles.length)], fw2 = Math.min(1, depth / 4.8), x0 = t2.x + rng() * (1 - fw2) * TILE_W;
      return A.dUV(x0 + 2, t2.y + 2, x0 + fw2 * TILE_W - 2, t2.y + TILE_H - 2);
    };
    rooms.quad([P(g0, 0, dIn), P(g0, 0, dBack), P(g0, ceil, dBack), P(g0, ceil, dIn)], F.T, uvq(sideUV(0)), [0.82, 0.82, 0.82]);
    // (The far wall read from inside runs from the back to the glass.)
    rooms.quad([P(g1, 0, dBack), P(g1, 0, dIn), P(g1, ceil, dIn), P(g1, ceil, dBack)], F.L, uvq(sideUV(1)), [0.72, 0.72, 0.72]);
    // Shelves along the bare side walls, a counter at the back.
    const ceilSw = rng.pick(A.disp.sw.ceiling).flat;
    const shelfC = wood ? wc : C(rng.pick(['#f2f2f2', '#2b2b2b', '#c9b89a'])), white = A.dUV(ceilSw.x, ceilSw.y, ceilSw.x + ceilSw.w, ceilSw.y + ceilSw.h);
    if (g1 - g0 > 2.2 && depth > 2) {
      for (const [a, b, k] of [[g0, g0 + 0.4, 0], [g1 - 0.4, g1, 1]]) {
        if (stocked[k]) continue;
        for (const v of [0.6, 1.2, 1.8]) box(rooms, F, a, b, v, v + 0.04, dBack + 0.1, dIn - 0.8, shelfC, '', white);
      }
      const cw = Math.min(1.6, (g1 - g0) * 0.3), cu = (g0 + g1) / 2 + (rng() - 0.5) * (g1 - g0 - cw) * 0.6;
      box(rooms, F, cu - cw / 2, cu + cw / 2, 0, 1.0, dBack + 0.4, dBack + 0.95, shelfC, 'b', white);
    }
  }
  // What stands in the shop (shopFurniture.js).
  if (!f.own) {
    const sw = {
      fabric: (i) => { const q = i === undefined ? A.disp.sw.fabric[Math.floor(frng() * FABRIC.length)] : A.disp.sw.fabric[i]; return A.dUV(q.x + 2, q.y, q.x + q.w - 2, q.y + q.h); },
      prop: (i) => { const q = A.disp.sw.prop[i].flat; return A.dUV(q.x, q.y, q.x + q.w, q.y + q.h); },
    };
    const frng = makeRng(hashString('mobilier' + f.n + f.x.toFixed(1)));
    furnish(f, rooms, F, { g0, g1, d0, d1, dIn, dBack, ceil }, sw, frng);
  }
  // Glass: panes no wider than 2.4 m, then the door; it only adds reflections.
  // (Each pane is kept in f.panes for what goes on the glass, windowDecor.js.)
  f.panes = []; f.paneVi = [];
  f.dGlass = dGlass;
  // (paneVi: each pane's first vertex in the glass mesh, for shotGlass.js)
  const pane = (a, b, v0, v1) => { f.paneVi.push(glass.p.length / 3); face(glass, F, a, b, v0, v1, dGlass, [0, 0, 1, 1]); f.panes.push([a, b, v0, v1]); };
  const runs = [[g0, d0], [d1, g1]].filter(([a, b]) => b - a > 0.3);
  const mull = wood ? 0.07 : 0.05;
  for (const [a, b] of runs) {
    const n = Math.max(1, Math.ceil((b - a) / 2.4));
    for (let i = 0; i < n; i++) {
      const p0 = a + ((b - a) * i) / n, p1 = a + ((b - a) * (i + 1)) / n;
      pane(p0, p1, sill, top);
      if (i > 0) box(frames, F, p0 - mull / 2, p0 + mull / 2, sill, top, dGlass, dGlass + 0.06, wc, 'b');
    }
    // Frame round the run of glass.
    box(frames, F, a, b, top - 0.06, top, dGlass, dGlass + 0.05, wc, 'b');
    box(frames, F, a, b, sill, sill + 0.05, dGlass, dGlass + 0.05, wc);
  }
  // Door: a glazed leaf (a transom over it on wooden fronts), a push bar.
  const dTop = wood ? top - 0.42 : top;
  pane(d0, d1, 0.06, dTop - 0.04);
  box(frames, F, d0 - 0.06, d0, 0, top, dGlass - 0.02, dGlass + 0.08, wc, 'b');
  box(frames, F, d1, d1 + 0.06, 0, top, dGlass - 0.02, dGlass + 0.08, wc, 'b');
  box(frames, F, d0, d1, 0, 0.08, dGlass - 0.02, dGlass + 0.06, wc, 'b');
  box(frames, F, d0, d1, dTop - 0.08, dTop, dGlass, dGlass + 0.07, wc, 'b');
  if (wood) pane(d0 + 0.04, d1 - 0.04, dTop, top - 0.04);
  // A bank's cash machine, set in the glazing beside a pier.
  if (f.atm) {
    const run = [[g0, d0], [d1, g1]].filter(([a, b]) => b - a > 1.0).sort((p, q) => (q[1] - q[0]) - (p[1] - p[0]))[0];
    if (run) {
      const steel = C('#8e9396'), u = run[0] === g0 ? g0 + 0.55 : g1 - 0.55, gd = dGlass + 0.01;
      box(frames, F, u - 0.36, u + 0.36, sill, 2.15, gd, gd + 0.07, steel, 'b');
      face(signs, F, u - 0.3, u + 0.3, 0.72, 1.92, gd + 0.072, A.sUV(f.atm.x, f.atm.y, f.atm.x + f.atm.w, f.atm.y + f.atm.h));
      // Hood over the screen, ledge under the keypad.
      box(frames, F, u - 0.3, u + 0.3, 1.68, 1.71, gd + 0.07, gd + 0.17, steel);
      box(frames, F, u - 0.3, u + 0.3, 1.07, 1.095, gd + 0.07, gd + 0.14, steel);
      // (where someone stands to use it: peds.js)
      const at = F.P(u, 0, gd + 0.55);
      f.atmAt = { x: at[0], z: at[2], nx: f.nx, nz: f.nz };
    }
  }
  const bx = de + dw * 0.3;
  box(frames, F, bx - 0.02, bx + 0.02, 0.85, 1.75, dGlass + 0.04, dGlass + 0.1, C('#b8b8b0'));

  // Awning over the windows of cafés, restaurants and food shops: rolled up
  // into its box while the shop is shut (the cloth and arms go in A.awn,
  // shown only while open, see shutters.js).
  if (AWNING.has(f.g) && !f.b && (wood ? rng() < 0.65 : rng() < 0.3)) {
    const [c1, c2] = rng.pick(AWNINGS).map(C);
    const out = 1.1 + rng() * 0.5, yTop = top + 0.02, yLow = top - 0.55 - rng() * 0.2, val = 0.22;
    const { P } = F, stripe = 0.24, aw = f.own ? frames : A.awn, start = aw.p.length / 3;
    const n = Math.max(1, Math.round((g1 - g0 + 0.2) / stripe));
    for (let i = 0; i < n; i++) {
      const a = g0 - 0.1 + ((g1 - g0 + 0.2) * i) / n, b = g0 - 0.1 + ((g1 - g0 + 0.2) * (i + 1)) / n;
      const col = i % 2 ? c2 : c1, under = col.map((v) => v * 0.55);
      const ln = Math.hypot(out, yTop - yLow), nrm = [(F.N[0] * (yTop - yLow)) / ln, out / ln, (F.N[2] * (yTop - yLow)) / ln];
      aw.quad([P(a, yTop, dFront), P(b, yTop, dFront), P(b, yLow, dFront + out), P(a, yLow, dFront + out)], nrm, [[0, 0], [0.1, 0], [0.1, 0.5], [0, 0.5]], col);
      aw.quad([P(a, yTop, dFront), P(b, yTop, dFront), P(b, yLow, dFront + out), P(a, yLow, dFront + out)], nrm.map((v) => -v), [[0, 0], [0.1, 0], [0.1, 0.5], [0, 0.5]], under);
      aw.quad([P(a, yLow, dFront + out), P(b, yLow, dFront + out), P(b, yLow - val, dFront + out), P(a, yLow - val, dFront + out)], F.N, [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], col);
      aw.quad([P(a, yLow, dFront + out - 0.005), P(b, yLow, dFront + out - 0.005), P(b, yLow - val, dFront + out - 0.005), P(a, yLow - val, dFront + out - 0.005)], F.B, [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1]], under);
    }
    // Side arms.
    for (const a of [g0 - 0.1, g1 + 0.1]) box(aw, F, a - 0.015, a + 0.015, yLow - 0.02, yLow + 0.02, dFront, dFront + out, C('#2b2b2b'));
    if (!f.own) {
      f.awn = [start, aw.p.length / 3];
      // (where people wait out a shower under it: peds.js)
      f.awnSpots = [];
      const ns = Math.max(1, Math.min(4, Math.floor((g1 - g0) / 1.1)));
      for (let k = 0; k < ns; k++) { const p = P(g0 + ((g1 - g0) * (k + 0.5)) / ns, 0, dFront + out * 0.45); f.awnSpots.push([p[0], p[2]]); }
    }
    // The box it rolls into, over the cloth's root.
    box(frames, F, g0 - 0.12, g1 + 0.12, yTop - 0.12, yTop + 0.04, 0, dFront + 0.12, c1.map((v) => v * 0.8));
  }

  // Blade sign, out from the wall at the end of the front.
  const blade = f.g === 'pharma' ? 'croix' : f.g === 'press' ? 'carotte' : f.k === 'hotel' ? 'hotel' : null;
  const projecting = (r, bw, u, v0, dd0) => {
    const bh = bw * (r.h / r.w), { P } = F, uv = A.sUV(r.x, r.y, r.x + r.w, r.y + r.h), dd1 = dd0 + bw;
    // Each face read from its own side: the wall on the left from one
    // side, on the right from the other.
    for (const [n, du, a, b] of [[F.T, 0.012, uv[2], uv[0]], [F.L, -0.012, uv[0], uv[2]]]) {
      signs.quad([P(u + du, v0, dd0), P(u + du, v0, dd1), P(u + du, v0 + bh, dd1), P(u + du, v0 + bh, dd0)], n, [[a, uv[1]], [b, uv[1]], [b, uv[3]], [a, uv[3]]], [1, 1, 1]);
    }
    return bh;
  };
  if (blade === 'croix') {
    // The pharmacy's cross: a metal body square to the wall, its faces of
    // green LEDs drawn by ledSigns.js.
    const { size: S, arm: a, thick: t } = CROSS, u = h - 0.35, v0 = 3.5, dd0 = 0.3, body = C('#3a3d40');
    box(frames, F, u - t / 2, u + t / 2, v0, v0 + S, dd0 + (S - a) / 2, dd0 + (S + a) / 2, body, 'lr');
    box(frames, F, u - t / 2, u + t / 2, v0 + (S - a) / 2, v0 + (S + a) / 2, dd0, dd0 + S, body, 'lr');
    box(frames, F, u - 0.025, u + 0.025, v0 + S / 2 - 0.04, v0 + S / 2 + 0.04, 0, dd0, C('#2b2b2b'));
    box(frames, F, u - 0.06, u + 0.06, v0 + S / 2 - 0.12, v0 + S / 2 + 0.12, 0, 0.03, C('#2b2b2b'));
    f.led = { u, v0, dd0 };
    f.signU = u;
  } else if (blade === 'carotte') {
    // The tobacconist's "carotte": a red spindle, lettered both sides, its
    // edges in the frames.
    const r = A.blades.carotte, bw = 0.45, bh = bw * (r.h / r.w), u = h - 0.35, v0 = 3.5, dd0 = 0.28, t = 0.16;
    const red = C('#b3201f'), { P } = F;
    const out = [[dd0 + bw / 2, v0 + bh], [dd0 + bw, v0 + bh * 0.8], [dd0 + bw, v0 + bh * 0.2], [dd0 + bw / 2, v0], [dd0, v0 + bh * 0.2], [dd0, v0 + bh * 0.8]];
    for (let i = 0; i < 6; i++) {
      const [d0, y0] = out[i], [d1, y1] = out[(i + 1) % 6];
      const ln = Math.hypot(d1 - d0, y1 - y0), nd = -(y1 - y0) / ln, ny = (d1 - d0) / ln; // outward (the outline runs clockwise)
      const nrm = [F.N[0] * nd, ny, F.N[2] * nd];
      frames.quad([P(u - t / 2, y0, d0), P(u + t / 2, y0, d0), P(u + t / 2, y1, d1), P(u - t / 2, y1, d1)], nrm, [[0, 0], [0.1, 0], [0.1, ln], [0, ln]], red);
    }
    const uv = A.sUV(r.x, r.y, r.x + r.w, r.y + r.h);
    for (const [n, du, a, b] of [[F.T, t / 2 + 0.002, uv[2], uv[0]], [F.L, -t / 2 - 0.002, uv[0], uv[2]]]) {
      signs.quad([P(u + du, v0, dd0), P(u + du, v0, dd0 + bw), P(u + du, v0 + bh, dd0 + bw), P(u + du, v0 + bh, dd0)], n, [[a, uv[1]], [b, uv[1]], [b, uv[3]], [a, uv[3]]], [1, 1, 1]);
    }
    box(frames, F, u - 0.02, u + 0.02, v0 + bh * 0.5 - 0.03, v0 + bh * 0.5 + 0.03, 0, dd0, C('#2b2b2b'));
    f.signU = u;
  } else if (blade) {
    const r = A.blades[blade], bw = 0.5;
    const u = h - 0.35, v0 = 4.6, dd0 = 0.7; // (a hotel's clears the balcony)
    const bh = projecting(r, bw, u, v0, dd0);
    box(frames, F, u - 0.02, u + 0.02, v0 + bh * 0.5 - 0.03, v0 + bh * 0.5 + 0.03, 0, dd0, C('#2b2b2b'));
    f.signU = u;
  } else if (f.flag) {
    // The name's own sign, at the end away from the door, hung from an iron
    // bar fixed to the wall.
    const side = f.e > 0 ? -1 : 1, u = side * (h - 0.3), v0 = 3.6, bw = 0.6, dd0 = 0.3;
    const bh = projecting(f.flag, bw, u, v0, dd0), iron = C('#1e1e1e');
    f.signU = u;
    box(frames, F, u - 0.012, u + 0.012, v0 + bh + 0.02, v0 + bh + 0.045, 0, dd0 + bw + 0.04, iron);
    box(frames, F, u - 0.03, u + 0.03, v0 + bh - 0.1, v0 + bh + 0.08, 0, 0.05, iron);
    for (const k of [0.15, 0.85]) box(frames, F, u - 0.006, u + 0.006, v0 + bh, v0 + bh + 0.02, dd0 + bw * k - 0.006, dd0 + bw * k + 0.006, iron);
  }

  // The roller shutter and its rails (the game's own shops have none).
  if (!f.own) addShutter(A.shut, frames, F, f, { g0, g1, top, sill, dGlass, wood, wc });
}

// The fascia's face: the painted name centred, the plain panel either side
// (sampled from the left edge of the name's own rectangle, same colour).
function fascia(signs, F, f, u0, u1, v0, v1, d, A) {
  const r = f.sign, asp = r.w / r.h;
  let lh = (v1 - v0) * 0.92, lw = lh * asp;
  if (lw > u1 - u0 - 0.1) { lw = u1 - u0 - 0.1; lh = lw / asp; }
  const vm = (v0 + v1) / 2;
  face(signs, F, -lw / 2, lw / 2, vm - lh / 2, vm + lh / 2, d, A.sUV(r.x, r.y, r.x + r.w, r.y + r.h));
  const edge = A.sUV(r.x + 1, r.y + 2, r.x + 3, r.y + 4);
  const fill = (a, b, c0, c1) => { if (b - a > 0.005 && c1 - c0 > 0.005) face(signs, F, a, b, c0, c1, d, edge); };
  fill(u0, -lw / 2, v0, v1); fill(lw / 2, u1, v0, v1);
  fill(-lw / 2, lw / 2, v0, vm - lh / 2); fill(-lw / 2, lw / 2, vm + lh / 2, v1);
}
