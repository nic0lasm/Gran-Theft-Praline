// Windows in the ground floor of the slice where neither a shop nor a door
// opens: one under each bay of the floors above (the facade texture's bays),
// as the stone between the shops, the doors and the house numbers allows.
// OpenStreetMap knows the shops, the addresses give the doors; what is left
// of the ground floor is flats, offices, lodges, and was plain stone.
//
// Each window is cut in the wall (buildSliceGround: the opening, from the
// sill up) with stone reveals and a projecting sill, sometimes a moulded
// surround; at the back the painted joinery of a French window with its
// fanlight and glazing bars, the glass (the shops' mirror glass), and behind
// it net curtains, a half curtain on its rod, a dark room or closed inner
// shutters; or a roller shutter down. Most buildings put a wrought-iron grille
// in front of theirs. The stone and the joinery go with the shopfronts'
// frames, the glass with theirs; the curtains, shutters and grilles are one
// small atlas, one draw call.

import * as THREE from 'three';
import { makeRng, hashString, Buckets } from '../util.js';
import { BAY_W } from './textures.js';
import { box, face, frameOf, lin, makeCanvas, Acc, STONE } from './frontKit.js';
import { T } from './grid.js';

const HW = 0.62; // half the opening
const BOT = 0.9, TOP = 3.3; // sill and head
const BACK = -0.3; // the wall's thickness
const AW = 1024, AH = 512;
const R = (x0, y0, x1, y1) => [x0 / AW, 1 - y1 / AH, x1 / AW, 1 - y0 / AH];
const CURTAIN = R(0, 0, 256, 512), BISTRO = R(256, 0, 512, 512), GRILLE = R(512, 0, 768, 512);
const SHUTTERS = R(768, 0, 896, 512), ROLLER = R(896, 0, 1024, 512);
const JOINERY = [['#f2f0ea', 0.45], ['#d9d4c8', 0.15], ['#3c4a44', 0.15], ['#5a3b26', 0.15], ['#2b2e31', 0.1]];

// The windows: [{x, z, nx, nz, w, open, rng, look}], given the street walls
// of the slice (World.reliefWalls), what already stands on them (the fronts
// and the doors: {x, z, nx, nz, w}, the house numbers) and the game's doors.
export function planGroundWindows(world, walls, fronts, doors, numbers, gameDoors) {
  const g = world.grid, dr = world.distRoad, out = [];
  const street = (x, z) => {
    if (g.type(x, z) === T.BUILD) return false;
    const ix = g.ix(x), iz = g.iz(z);
    return g.inside(ix, iz) && dr[iz * g.w + ix] < 14;
  };
  // (what stands near each wall: the whole city's lists in cells)
  const cells = (list) => { const b = new Buckets(); for (const o of list) b.add(o, o.x, o.z); return b; };
  const allFronts = cells(fronts), allDoors = cells(doors), allNumbers = cells(numbers), allGame = cells(gameDoors);
  const wide = (list) => list.reduce((m, o) => Math.max(m, (o.w || 0) / 2), 0) + 2;
  const reachF = wide(fronts), reachD = wide(doors), reachN = wide(numbers);
  for (const w of walls) {
    if (!w.info.glb || !w.segs.length) continue;
    const tx = w.nz, tz = -w.nx;
    let lo = Infinity, hi = -Infinity;
    for (const s of w.segs) { lo = Math.min(lo, s.s0, s.s1); hi = Math.max(hi, s.s0, s.s1); }
    const box = [w.x0 + tx * lo, w.z0 + tz * lo, w.x0 + tx * hi, w.z0 + tz * hi];
    const nearW = (b, m) => b.near(Math.min(box[0], box[2]) - m, Math.min(box[1], box[3]) - m, Math.max(box[0], box[2]) + m, Math.max(box[1], box[3]) + m);
    const fronts = nearW(allFronts, reachF), doors = nearW(allDoors, reachD), numbers = nearW(allNumbers, reachN), gameDoors = nearW(allGame, 8);
    // What stands on this line of wall, along it.
    const spans = [];
    const on = (o, margin, reach = 0.35) => {
      if (o.nx * w.nx + o.nz * w.nz < 0.99 || Math.abs((o.x - w.x0) * w.nx + (o.z - w.z0) * w.nz) > reach) return;
      const u = (o.x - w.x0) * tx + (o.z - w.z0) * tz;
      spans.push([u - (o.w || 0) / 2 - margin, u + (o.w || 0) / 2 + margin]);
    };
    for (const f of fronts) on(f, 0.4);
    for (const d of doors) on(d, 1.0);
    for (const n of numbers) on(n, 0.35);
    for (const d of gameDoors) {
      if (Math.abs((d.x - w.x0) * w.nx + (d.z - w.z0) * w.nz) > 4) continue;
      const u = (d.x - w.x0) * tx + (d.z - w.z0) * tz;
      spans.push([u - 2.5, u + 2.5]);
    }
    const key = `${w.x0.toFixed(1)},${w.z0.toFixed(1)}`;
    const br = makeRng(hashString('rdc' + key));
    const look = {
      grille: br() < 0.7,
      surround: br() < 0.55,
      key: br() < 0.5,
      joinery: lin(pick(br, JOINERY)),
    };
    const base = w.x0 * tx + w.z0 * tz + w.info.uOff;
    for (let k = Math.ceil((lo + base) / BAY_W - 0.5); ; k++) {
      const s = (k + 0.5) * BAY_W - base;
      if (s + HW + 0.3 > hi - 0.5) break;
      if (s - HW - 0.3 < lo + 0.5) continue;
      if (spans.some(([a, b]) => b > s - HW - 0.3 && a < s + HW + 0.3)) continue;
      const x = w.x0 + tx * s, z = w.z0 + tz * s;
      if (!street(x + w.nx * 1.5, z + w.nz * 1.5)) continue;
      const rng = makeRng(hashString('fenetre' + x.toFixed(2) + z.toFixed(2)));
      out.push({
        x, z, nx: w.nx, nz: w.nz, w: 2 * HW + 0.4, rng, look,
        open: { g0: -HW, g1: HW, top: TOP, back: BACK, bot: BOT },
      });
    }
  }
  return out;
}

function pick(rng, weighted) {
  let r = rng();
  for (const [v, p] of weighted) { if ((r -= p) < 0) return v; }
  return weighted[weighted.length - 1][0];
}

// The windows' stone and joinery into the frames, their panes into the
// glass; returns the mesh of their curtains, shutters and grilles.
export function buildGroundWindows(wins, frames, glass) {
  const acc = new Acc();
  const stone = lin(STONE), light = lin('#e2dacb'), dark = [0.03, 0.028, 0.026], iron = [0.07, 0.07, 0.075];
  for (const win of wins) {
    const F = frameOf(win), rng = win.rng, L = win.look, jc = L.joinery;
    // Reveals, soffit, the reveal's floor and the projecting sill.
    box(frames, F, -HW - 0.3, -HW, BOT, TOP, BACK, 0, stone, 'ftb');
    box(frames, F, HW, HW + 0.3, BOT, TOP, BACK, 0, stone, 'ftb');
    box(frames, F, -HW, HW, TOP, TOP + 0.3, BACK, 0, stone, 'flrt');
    box(frames, F, -HW, HW, BOT - 0.05, BOT, BACK, 0, stone, 'flrb');
    box(frames, F, -HW - 0.1, HW + 0.1, BOT - 0.12, BOT, 0, 0.08, light);
    if (L.surround) {
      box(frames, F, -HW - 0.2, -HW, BOT, TOP, 0, 0.035, light, 'b');
      box(frames, F, HW, HW + 0.2, BOT, TOP, 0, 0.035, light, 'b');
      box(frames, F, -HW - 0.2, HW + 0.2, TOP, TOP + 0.2, 0, 0.045, light);
      if (L.key) box(frames, F, -0.11, 0.11, TOP - 0.04, TOP + 0.28, 0, 0.07, light);
    }
    const r = rng(), fill = r < 0.4 ? 'net' : r < 0.55 ? 'bistro' : r < 0.8 ? 'dark' : r < 0.9 ? 'shutters' : 'roller';
    if (fill === 'roller') {
      // The roller shutter down in the reveal, in front of the window.
      face(acc, F, -HW, HW, BOT, TOP, -0.08, ROLLER, [0.78, 0.79, 0.8]);
    } else {
      // French window: frame, transom under the fanlight, meeting stiles,
      // glazing bars; the glass, and what is behind it.
      const j0 = -0.24, j1 = -0.15, fw = 0.065, yt = TOP - 0.62;
      box(frames, F, -HW, -HW + fw, BOT, TOP, j0, j1, jc, 'lb');
      box(frames, F, HW - fw, HW, BOT, TOP, j0, j1, jc, 'rb');
      box(frames, F, -HW + fw, HW - fw, TOP - fw, TOP, j0, j1, jc, 'lrt');
      box(frames, F, -HW + fw, HW - fw, BOT, BOT + 0.1, j0, j1, jc, 'lrb');
      box(frames, F, -HW + fw, HW - fw, yt - 0.035, yt + 0.035, j0, j1 + 0.01, jc, 'lr');
      box(frames, F, -0.045, 0.045, BOT + 0.1, yt - 0.035, j0, j1 + 0.01, jc, 'tb');
      for (const t of [1 / 3, 2 / 3]) {
        const y = BOT + 0.1 + (yt - BOT - 0.1) * t;
        box(frames, F, -HW + fw, HW - fw, y - 0.014, y + 0.014, j0, -0.17, jc, 'lr');
      }
      box(frames, F, -0.02, 0.02, yt + 0.035, TOP - fw, j0, -0.17, jc, 'tb');
      face(glass, F, -HW, HW, BOT, TOP, -0.19, [0, 0, 1, 1]);
      if (fill === 'dark') face(frames, F, -HW, HW, BOT, TOP, -0.29, [0, 0, 0.3, 0.3], dark);
      else {
        const tint = fill === 'shutters' ? lin(rng() < 0.5 ? '#e7e1d4' : '#9a8f7c') : [1, 1, 1];
        face(acc, F, -HW, HW, BOT, TOP, -0.28, fill === 'net' ? CURTAIN : fill === 'bistro' ? BISTRO : SHUTTERS, tint);
      }
    }
    if (L.grille) face(acc, F, -HW, HW, BOT + 0.02, TOP - 0.02, -0.05, GRILLE, iron);
  }
  const tex = new THREE.CanvasTexture(paintAtlas());
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: 0.8, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(acc.geometry(), mat);
  mesh.name = 'groundWindows';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function paintAtlas() {
  const c = makeCanvas(AW, AH), g = c.getContext('2d'), rng = makeRng(907);
  g.clearRect(0, 0, AW, AH);
  // Folds of a hanging cloth across [x0, x0 + w], shading what is painted.
  const folds = (x0, y0, w, h, n, k) => {
    const ph = rng() * 6;
    for (let x = 0; x < w; x++) {
      const s = Math.sin((x / w) * Math.PI * 2 * n + ph) + 0.4 * Math.sin((x / w) * Math.PI * 2 * n * 2.3 + ph * 2);
      g.fillStyle = s > 0 ? `rgba(255,255,255,${s * k})` : `rgba(40,30,20,${-s * k})`;
      g.fillRect(x0 + x, y0, 1, h);
    }
  };
  // Net curtains, the room faint behind them, lace along the foot.
  g.fillStyle = '#d9d4ca'; g.fillRect(0, 0, 256, 512);
  const dim = g.createLinearGradient(0, 0, 0, 512);
  dim.addColorStop(0, 'rgba(60,50,40,0.18)'); dim.addColorStop(0.6, 'rgba(60,50,40,0.05)'); dim.addColorStop(1, 'rgba(60,50,40,0.12)');
  g.fillStyle = dim; g.fillRect(0, 0, 256, 512);
  folds(0, 0, 256, 512, 7, 0.08);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  for (let x = 4; x < 256; x += 16) {
    g.beginPath(); g.arc(x + 4, 470, 6, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(x + 12, 488, 4, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(0, 455, 256, 3);
  // Half curtain on its brass rod, the dark room over it.
  const room = g.createLinearGradient(0, 0, 0, 260);
  room.addColorStop(0, '#191714'); room.addColorStop(1, '#2a241e');
  g.fillStyle = room; g.fillRect(256, 0, 256, 260);
  g.fillStyle = '#e8e1d2'; g.fillRect(256, 260, 256, 252);
  folds(256, 260, 256, 252, 9, 0.12);
  g.fillStyle = '#8a6a32'; g.fillRect(256, 252, 256, 9);
  g.fillStyle = 'rgba(255,240,200,0.5)'; g.fillRect(256, 253, 256, 2);
  // Wrought-iron grille: frame, bars, a rail low down with scrolls under it.
  g.fillStyle = '#fff'; g.strokeStyle = '#fff';
  g.fillRect(512, 0, 256, 12); g.fillRect(512, 500, 256, 12); g.fillRect(512, 0, 12, 512); g.fillRect(756, 0, 12, 512);
  g.fillRect(512, 392, 256, 10);
  for (let x = 512 + 30; x < 756; x += 28) g.fillRect(x - 4, 0, 8, 512);
  g.lineWidth = 6;
  for (let x = 512 + 30; x + 28 < 760; x += 28) {
    g.beginPath(); g.arc(x + 14, 428, 11, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.arc(x + 14, 472, 11, 0, Math.PI * 2); g.stroke();
  }
  for (let x = 512 + 30; x < 756; x += 28) { g.beginPath(); g.moveTo(x - 8, 30); g.lineTo(x, 12); g.lineTo(x + 8, 30); g.fill(); }
  // Closed inner shutters: two leaves of three raised panels (white, tinted).
  g.fillStyle = '#f4f1ea'; g.fillRect(768, 0, 128, 512);
  for (const lx of [768, 832]) {
    for (let p = 0; p < 3; p++) {
      const y0 = 14 + p * 166, x0 = lx + 10;
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x0, y0, 44, 150);
      g.fillStyle = '#f7f4ee'; g.fillRect(x0 + 3, y0 + 3, 38, 144);
      g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(x0, y0, 44, 2); g.fillRect(x0, y0, 2, 150);
    }
  }
  g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(830, 0, 4, 512);
  // Roller shutter: pressed steel slats, a little dust.
  for (let y = 0; y < 512; y += 12) {
    const sl = g.createLinearGradient(0, y, 0, y + 12);
    sl.addColorStop(0, '#c9ccce'); sl.addColorStop(0.5, '#e6e8ea'); sl.addColorStop(0.85, '#aeb2b5'); sl.addColorStop(1, '#6d7275');
    g.fillStyle = sl; g.fillRect(896, y, 128, 12);
  }
  const dust = g.createLinearGradient(0, 0, 0, 512);
  dust.addColorStop(0, 'rgba(90,80,70,0)'); dust.addColorStop(1, 'rgba(90,80,70,0.22)');
  g.fillStyle = dust; g.fillRect(896, 0, 128, 512);
  return c;
}
