// The real addresses of the slice (streetPlates.json, from the Base Adresse
// Nationale and the Métropole's street axes, see tools/city/web_plates.py):
//   - each house number on its blue enamel plate: on the keystone of the
//     building's front door, or on the pier of the shop that bears it;
//   - the front door of each building between the shops ("porte d'allée"):
//     a recess cut in the ground-floor wall, stone reveals, a threshold, a
//     moulded surround with its keystone, and a painted wooden or glazed
//     door with its fanlight; beside it the entry phone and, often, the gas
//     and electricity meter boxes set in the wall;
//   - the street-name plates at the corners, on the string course over the
//     shops.
// The stone goes with the shopfronts' frames; the doors and the plates are
// one atlas, one draw call.

import * as THREE from 'three';
import data from './streetPlates.json';
import { makeRng, hashString } from '../util.js';
import { Acc, box, face, frameOf, lin, makeCanvas, Shelf, fitFont, SANS, SERIF, STONE } from './frontKit.js';

const DOOR_TOP = 3.5; // the opening, fanlight included
const RECESS = 0.35;
const NUM_Y = 2.75; // number plates beside the shops, centre height
// Memorial plaques: size, thickness, edge colour, ground, lettering (as
// OpenStreetMap gives their material).
const MEM_Y = 1.95;
const MEMORIAL = {
  stone: { w: 0.78, h: 0.56, t: 0.03, edge: '#d9d2c4', bg: '#ece7dc', ink: '#2b2723', vein: 'rgba(120,110,95,0.10)', font: SERIF },
  wood: { w: 0.72, h: 0.5, t: 0.025, edge: '#4a2f1a', bg: '#6a4426', ink: '#d9b45c', grain: true, font: SERIF },
  metal: { w: 0.56, h: 0.74, t: 0.008, edge: '#2a2d31', bg: '#30353a', ink: '#ece8dc', font: SANS },
  marble: { w: 0.9, h: 0.6, t: 0.03, edge: '#e4e1da', bg: '#f0eee9', ink: '#1f1e1c', vein: 'rgba(105,108,115,0.13)', font: SERIF },
};
const PLATE_H = 0.3, PLATE_Y = 4.33; // street plates on the string course
const ENAMEL = '#1d3d73';

// Spans already taken on a wall: fronts, and the game's own doors.
function spansOn(p, fronts, gameDoors) {
  const tx = p.nz, tz = -p.nx, out = [];
  for (const f of fronts) {
    if (f.nx * p.nx + f.nz * p.nz < 0.99 || Math.abs((f.x - p.x) * p.nx + (f.z - p.z) * p.nz) > 0.3) continue;
    const fu = (f.x - p.x) * tx + (f.z - p.z) * tz;
    out.push({ a: fu - f.w / 2, b: fu + f.w / 2, f });
  }
  for (const d of gameDoors) {
    if (Math.abs((d.x - p.x) * p.nx + (d.z - p.z) * p.nz) > 4) continue;
    const du = (d.x - p.x) * tx + (d.z - p.z) * tz;
    out.push({ a: du - 2.5, b: du + 2.5, f: null });
  }
  return out;
}

// A list (kept as given, pushed to through push) and its items by 16 m
// cells of their (x, z): those within a box, in the list's order.
class Cells {
  constructor(list) { this.list = list; this.cells = new Map(); this.idx = new Map(); for (let i = 0; i < list.length; i++) this.add(list[i], i); }
  key(i, j) { return i * 65536 + j; }
  add(o, i) {
    const k = this.key(Math.floor(o.x / 16), Math.floor(o.z / 16));
    let l = this.cells.get(k);
    if (!l) this.cells.set(k, (l = []));
    l.push(o);
    this.idx.set(o, i);
  }
  push(o) { this.list.push(o); this.add(o, this.list.length - 1); }
  within(x0, z0, x1, z1) {
    const out = [];
    for (let i = Math.floor(x0 / 16); i <= Math.floor(x1 / 16); i++) {
      for (let j = Math.floor(z0 / 16); j <= Math.floor(z1 / 16); j++) { const l = this.cells.get(this.key(i, j)); if (l) for (const o of l) out.push(o); }
    }
    if (out.length > 1) out.sort((a, b) => this.idx.get(a) - this.idx.get(b));
    return out;
  }
}

// Where each number, door and plate goes, given the fronts (with their
// piers, see buildFront), the game's doors and `extra` numbers and plates
// (those of place Bellecour, bellecourFronts.js). Doors come back with
// their opening (`open`) for buildSliceGround to cut.
export function planEntrances(fronts, gameDoors, extra = {}) {
  const doors = [], numbers = [];
  // (the fronts, game doors, doors and numbers by 16 m cells: thousands of
  // numbers, each looking only at what stands on its own run of wall, in
  // the lists' order; a span further along than its half width beyond the
  // run's ends changes nothing)
  const frontCells = new Cells(fronts), gameCells = new Cells(gameDoors), doorCells = new Cells(doors), numCells = new Cells(numbers);
  let reach = 3;
  for (const f of fronts) reach = Math.max(reach, f.w / 2 + 0.5);
  for (const p of [...data.numbers, ...(extra.numbers || [])]) {
    const tx = p.nz, tz = -p.nx;
    const u0 = Math.min(p.r0, 0) - reach, u1 = Math.max(p.r1, 0) + reach;
    const box = [Math.min(p.x + tx * u0, p.x + tx * u1) - 4, Math.min(p.z + tz * u0, p.z + tz * u1) - 4, Math.max(p.x + tx * u0, p.x + tx * u1) + 4, Math.max(p.z + tz * u0, p.z + tz * u1) + 4];
    const spans = [...spansOn(p, frontCells.within(...box), gameCells.within(...box)), ...spansOn(p, doorCells.within(...box), [])];
    const at = (u, y, d) => ({ x: p.x + tx * u, z: p.z + tz * u, nx: p.nx, nz: p.nz, y, d });
    const inside = spans.find((s) => s.a <= 0 && s.b >= 0);
    if (inside) {
      // A shop's number, on the nearer of its piers.
      const f = inside.f;
      if (!f || !f.pier) continue;
      const u = -inside.a < inside.b ? inside.a + f.pier / 2 : inside.b - f.pier / 2;
      const nx = p.x + tx * u, nz = p.z + tz * u;
      if (numCells.within(nx - 1, nz - 1, nx + 1, nz + 1).some((o) => Math.hypot(o.x - nx, o.z - nz) < 0.25)) continue;
      numCells.push({ ...at(u, NUM_Y, f.dFront + 0.012), n: p.n });
      continue;
    }
    // The free stretch of wall round the point.
    let lo = p.r0 + 0.35, hi = p.r1 - 0.35;
    for (const s of spans) {
      if (s.b <= 0) lo = Math.max(lo, s.b + 0.15);
      else hi = Math.min(hi, s.a - 0.15);
    }
    if (hi - lo >= 2.0) {
      const rng = makeRng(hashString(p.n + p.x.toFixed(1)));
      // A door for people (1.4 m) to a carriage door (2.4 m), as the wall allows.
      const dw = Math.min(2.4, hi - lo - 0.7, 1.4 + rng() * rng() * 1.0), half = dw / 2 + 0.3;
      const c = Math.max(lo + half, Math.min(hi - half, 0));
      const d = { ...at(c, 0, 0), w: dw + 0.6, dw, rng, wall: [p.r0 - c, p.r1 - c], num: p.n };
      d.open = { g0: -dw / 2, g1: dw / 2, top: DOOR_TOP, back: -RECESS };
      doorCells.push(d);
      numCells.push({ ...at(c, DOOR_TOP + 0.17, 0.106), n: p.n });
    } else if (hi - lo >= 0.3) {
      numCells.push({ ...at(Math.max(lo + 0.15, Math.min(hi - 0.15, 0)), NUM_Y, 0.012), n: p.n });
    }
  }
  // The memorial plaques (place Bellecour and the slice): at eye level on
  // the nearest stretch of bare wall wide enough, clear of the shops, the
  // doors and the numbers; one on its post stands a step out from the wall.
  const memorials = [];
  for (const p of extra.memorials || []) {
    const tx = p.nz, tz = -p.nx;
    const spans = [...spansOn(p, fronts, gameDoors), ...spansOn(p, doors, [])];
    for (const n of numbers) {
      if (n.nx * p.nx + n.nz * p.nz < 0.99 || Math.abs((n.x - p.x) * p.nx + (n.z - p.z) * p.nz) > 0.3) continue;
      const nu = (n.x - p.x) * tx + (n.z - p.z) * tz;
      spans.push({ a: nu - 0.3, b: nu + 0.3 });
    }
    spans.sort((a, b) => a.a - b.a);
    const free = [];
    let lo = p.r0 + 0.3;
    for (const sp of spans) {
      if (sp.a - 0.2 > lo) free.push([lo, sp.a - 0.2]);
      lo = Math.max(lo, sp.b + 0.2);
    }
    if (p.r1 - 0.3 > lo) free.push([lo, p.r1 - 0.3]);
    const W = 1.0;
    let best = null;
    for (const [a, b] of free) {
      if (b - a < W) continue;
      const u = Math.max(a + W / 2, Math.min(b - W / 2, 0));
      if (Math.abs(u) <= 10 && (best === null || Math.abs(u) < Math.abs(best))) best = u;
    }
    if (best === null) continue;
    const out = p.pole ? 0.9 : 0;
    memorials.push({ x: p.x + tx * best + p.nx * out, z: p.z + tz * best + p.nz * out, nx: p.nx, nz: p.nz, w: W, t: p.t, m: p.m, pole: p.pole });
  }
  // Street plates stand on the string course, over the shops and doors.
  return { doors, numbers, plates: [...data.plates, ...(extra.plates || [])], fronts, extras: memorials.filter((m) => !m.pole), memorials };
}

// Geometry: the stone into `frames` (the shopfronts' stone), the rest here.
export function buildEntrances(world, plan, frames) {
  // (4096 wide: 2048 ran past 8192 high with the Croix-Rousse, more than
  // some GPUs take)
  const AW = 4096;
  // (about 3,000 px² a number or plate, and room to spare from the start:
  // each growth of the shelf copies the whole canvas twice)
  const sh = new Shelf(AW, Math.max(2048, Math.ceil((plan.numbers.length + plan.plates.length) * 3000 * 1.15 / AW / 1024) * 1024), 4);
  const g = sh.g;
  // Doors: eight designs, 128 x 280 px for the opening (dw x 3.5 m).
  const designs = [
    ['panels', '#23382c'], ['panels', '#4a1f1f'], ['panels', '#5a3a22'], ['glazed', '#1f2a3a'],
    ['glazed', '#1c1c1c'], ['glazed', '#5a3a22'], ['metal', '#2b2e31'], ['panels', '#3d4a52'],
  ].map(([kind, col]) => {
    const r = sh.take(128, 280);
    paintDoor(g, r, kind, col);
    return r;
  });
  // Entry phones (brushed steel or black) and the doors of the meter boxes.
  const phones = ['#b4b8bb', '#2a2c2e'].map((col) => {
    const r = sh.take(56, 112);
    paintPhone(g, r, col);
    return r;
  });
  const meters = [['gaz', '#e2dac8'], ['elec', '#cdcfca'], ['elec', '#e2dac8'], ['gaz', '#cdcfca']].map(([kind, col]) => {
    const r = sh.take(120, 150);
    paintMeter(g, r, kind, col);
    return { r, col };
  });
  // Professional plates: brass, black glass or clear plexiglass.
  const pros = [];
  const pxr = makeRng(hashString('plaques-pro'));
  for (let i = 0; i < 28; i++) {
    const r = sh.take(96, 64);
    paintProPlate(g, r, pxr, i);
    pros.push(r);
  }
  // Number plates, one per text.
  const numRects = new Map();
  const numRect = (n) => {
    if (!numRects.has(n)) {
      const wide = n.length > 3 ? 72 : n.length > 2 ? 56 : 48;
      const r = sh.take(wide, 36);
      paintNumber(g, r, n);
      numRects.set(n, r);
    }
    return numRects.get(n);
  };
  const plateRects = new Map();
  const plateRect = (t) => {
    if (!plateRects.has(t)) plateRects.set(t, paintPlate(sh, t));
    return plateRects.get(t);
  };
  for (const n of plan.numbers) numRect(n.n);
  for (const p of plan.plates) plateRect(p.t);
  // The memorial plaques, their inscriptions.
  const memRects = (plan.memorials || []).map((m) => {
    const L = MEMORIAL[m.m] || MEMORIAL.stone;
    const r = sh.take(Math.round(L.w * 720), Math.round(L.h * 720));
    paintMemorial(g, r, m.t, L);
    return r;
  });
  const H = Math.ceil(sh.used / 64) * 64;
  const atlas = makeCanvas(AW, H);
  atlas.getContext('2d').drawImage(sh.c, 0, 0);
  const uv = (r) => [r.x / AW, 1 - (r.y + r.h) / H, (r.x + r.w) / AW, 1 - r.y / H];

  const acc = new Acc();
  const stone = lin(STONE), light = lin('#e2dacb');
  // Is [a, b] along door d's wall taken by a shop, another door, or what was
  // put by one already?
  // (fronts, doors and what was put, in 16 m cells: a candidate lies within
  // the reach asked plus half the widest of them, its wall 0.3 m off)
  const C = 16, cells = new Map();
  let halfW = 0;
  const index = (o) => {
    if (Number.isFinite(o.w)) halfW = Math.max(halfW, o.w / 2);
    const k = Math.floor(o.x / C) * 65536 + Math.floor(o.z / C);
    if (!Number.isFinite(k)) return;
    let l = cells.get(k);
    if (!l) cells.set(k, (l = []));
    l.push(o);
  };
  for (const o of plan.fronts) index(o);
  for (const o of plan.doors) index(o);
  for (const o of plan.extras) index(o);
  const takenBy = (o, d, a, b, high) => {
    if (o === d || o.nx * d.nx + o.nz * d.nz < 0.99 || Math.abs((o.x - d.x) * d.nx + (o.z - d.z) * d.nz) > 0.3) return false;
    if (high && o.d === d) return false; // (its own meter boxes stand lower)
    const ou = (o.x - d.x) * d.nz - (o.z - d.z) * d.nx;
    return ou + o.w / 2 > a && ou - o.w / 2 < b;
  };
  const taken = (d, a, b, high = false) => {
    const R = Math.max(Math.abs(a), Math.abs(b)) + halfW + 1.5;
    for (let i = Math.floor((d.x - R) / C); i <= Math.floor((d.x + R) / C); i++) {
      for (let j = Math.floor((d.z - R) / C); j <= Math.floor((d.z + R) / C); j++) {
        const l = cells.get(i * 65536 + j);
        if (l) for (const o of l) if (takenBy(o, d, a, b, high)) return true;
      }
    }
    return false;
  };
  for (const d of plan.doors) {
    const F = frameOf(d), h = d.dw / 2, top = DOOR_TOP, rng = d.rng;
    // Reveals, soffit, threshold.
    box(frames, F, -h - 0.3, -h, 0, top, -RECESS, 0, stone, 'ftb');
    box(frames, F, h, h + 0.3, 0, top, -RECESS, 0, stone, 'ftb');
    box(frames, F, -h, h, top, top + 0.3, -RECESS, 0, stone, 'flrt');
    box(frames, F, -h - 0.05, h + 0.05, 0, 0.1, -RECESS, 0.12, light, 'b');
    // Moulded surround and keystone.
    box(frames, F, -h - 0.28, -h, 0.1, top, 0, 0.06, light, 'b');
    box(frames, F, h, h + 0.28, 0.1, top, 0, 0.06, light, 'b');
    box(frames, F, -h - 0.32, h + 0.32, top, top + 0.34, 0, 0.08, light);
    box(frames, F, -0.13, 0.13, top - 0.06, top + 0.4, 0, 0.1, light);
    // The door itself, at the back of the recess.
    const r = designs[Math.floor(rng() * designs.length)];
    face(acc, F, -h, h, 0, top, -RECESS + 0.001, uv(r));
    // Beside it, the entry phone and, often, the gas and electricity meter
    // boxes set in the wall, where the wall is free.
    const xr = makeRng(hashString('coffret' + d.x.toFixed(2) + d.z.toFixed(2)));
    const free = (a, b) => a > d.wall[0] + 0.15 && b < d.wall[1] - 0.15 && !taken(d, a, b);
    const put = (a, b) => { const o = { x: d.x + F.T[0] * (a + b) / 2, z: d.z + F.T[2] * (a + b) / 2, nx: d.nx, nz: d.nz, w: b - a, d }; plan.extras.push(o); index(o); };
    let side = xr() < 0.6 ? 1 : -1, ph = null;
    for (const sd of [side, -side]) {
      const c = sd * (h + 0.42);
      if (free(c - 0.09, c + 0.09)) { ph = sd; break; }
    }
    if (ph) {
      const c = ph * (h + 0.42), pr = phones[xr() < 0.7 ? 0 : 1];
      box(frames, F, c - 0.075, c + 0.075, 1.2, 1.51, 0, 0.018, lin(pr === phones[0] ? '#9da2a5' : '#232527'), 'b');
      face(acc, F, c - 0.07, c + 0.07, 1.205, 1.505, 0.0185, uv(pr));
      put(c - 0.09, c + 0.09);
      side = -ph;
    }
    if (xr() < 0.65) {
      const n = xr() < 0.35 ? 2 : 1, mw = 0.48, gap = 0.06, span = n * mw + (n - 1) * gap;
      for (const sd of [side, -side]) {
        const a0 = sd > 0 ? h + 0.3 + (ph === sd ? 0.34 : 0.22) : -(h + 0.3 + (ph === sd ? 0.34 : 0.22)) - span;
        if (!free(a0 - 0.05, a0 + span + 0.05)) continue;
        const y0 = 0.28 + xr() * 0.25;
        for (let k = 0; k < n; k++) {
          const a = a0 + k * (mw + gap), m = meters[Math.floor(xr() * meters.length)];
          box(frames, F, a, a + mw, y0, y0 + 0.6, 0, 0.035, lin(m.col).map((v) => v * 0.8), 'b');
          face(acc, F, a + 0.015, a + mw - 0.015, y0 + 0.015, y0 + 0.585, 0.0355, uv(m.r));
        }
        put(a0 - 0.05, a0 + span + 0.05);
        break;
      }
    }
    // Brass plates of the doctors, lawyers and architects upstairs, at eye
    // level on the side away from the entry phone.
    if (xr() < 0.45) {
      const n = 1 + Math.floor(xr() * xr() * 4), pw = 0.3, ph2 = 0.2, gap = 0.035;
      const clear = (a, b) => a > d.wall[0] + 0.15 && b < d.wall[1] - 0.15 && !taken(d, a, b, true);
      for (const sd of ph ? [-ph] : [1, -1]) {
        const c = sd * (h + 0.3 + 0.05 + pw / 2);
        if (!clear(c - pw / 2 - 0.03, c + pw / 2 + 0.03)) continue;
        let y1 = 1.9;
        for (let k = 0; k < n; k++) {
          const r = pros[Math.floor(xr() * pros.length)], y0 = y1 - ph2;
          box(acc, F, c - pw / 2, c + pw / 2, y0, y1, 0, 0.008, [1, 1, 1], 'b', uv({ x: r.x + 1, y: r.y + 1, w: 2, h: 2 }));
          face(acc, F, c - pw / 2, c + pw / 2, y0, y1, 0.0085, uv(r));
          y1 = y0 - gap;
        }
        put(c - pw / 2 - 0.03, c + pw / 2 + 0.03);
        d.pros = n;
        break;
      }
    }
  }
  for (const n of plan.numbers) {
    const F = frameOf(n), r = numRects.get(n.n), w = (0.15 * r.w) / r.h;
    face(acc, F, -w / 2, w / 2, n.y - 0.075, n.y + 0.075, n.d, uv(r));
  }
  for (const p of plan.plates) {
    const r = plateRects.get(p.t), w = Math.min(1.4, (PLATE_H * r.w) / r.h);
    if (p.L < w + 0.6) continue;
    const s = 0.35 + w / 2, F = frameOf({ x: p.x + p.ix * s, z: p.z + p.iz * s, nx: p.nx, nz: p.nz });
    face(acc, F, -w / 2, w / 2, PLATE_Y - PLATE_H / 2, PLATE_Y + PLATE_H / 2, 0.175, uv(r));
  }
  (plan.memorials || []).forEach((m, i) => {
    const L = MEMORIAL[m.m] || MEMORIAL.stone, r = memRects[i], F = frameOf(m);
    const w = L.w / 2, y0 = MEM_Y - L.h / 2, y1 = MEM_Y + L.h / 2;
    let d = 0;
    if (m.pole) {
      // The post, square, painted (front and back: it stands apart).
      const post = lin('#2e3236'), Fb = frameOf({ x: m.x, z: m.z, nx: -m.nx, nz: -m.nz });
      box(frames, F, -0.035, 0.035, 0, y1 - 0.08, 0, 0.035, post, 'b');
      box(frames, Fb, -0.035, 0.035, 0, y1 - 0.08, 0, 0.035, post, 'b');
      // (The plaque's back, seen from the wall.)
      box(frames, Fb, -w - 0.012, w + 0.012, y0 - 0.012, y1 + 0.012, -0.035 - L.t, -0.035, lin(L.edge), 'b');
      d = 0.035;
    }
    // A thin edge round the plaque, its face a hair proud of it.
    box(frames, F, -w - 0.012, w + 0.012, y0 - 0.012, y1 + 0.012, d, d + L.t, lin(L.edge), 'b');
    face(acc, F, -w, w, y0, y1, d + L.t + 0.0015, uv(r));
  });
  const tex = new THREE.CanvasTexture(atlas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45, metalness: 0 });
  const mesh = new THREE.Mesh(acc.geometry(), mat);
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.name = 'entrances';
  return mesh;
}

// ---- Painting --------------------------------------------------------------------
function shade(hex, k) {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return `#${c.getHexString()}`;
}

// A door of the opening's full height: fanlight over two leaves.
function paintDoor(g, r, kind, col) {
  const { x, y, w, h } = r;
  const fan = Math.round(h * 0.19), leafY = y + fan, leafH = h - fan;
  // Fanlight: dark glass behind an iron grille, in a wooden or metal frame.
  g.fillStyle = kind === 'metal' ? '#2b2e31' : col; g.fillRect(x, y, w, fan);
  const gl = g.createLinearGradient(x, y, x, y + fan);
  gl.addColorStop(0, '#5d6a76'); gl.addColorStop(1, '#1b2128');
  g.fillStyle = gl; g.fillRect(x + 5, y + 5, w - 10, fan - 9);
  g.strokeStyle = '#151515'; g.lineWidth = 2;
  if (kind === 'metal') { for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(x + (w * k) / 4, y + 5); g.lineTo(x + (w * k) / 4, y + fan - 4); g.stroke(); } }
  else {
    // A sunburst of bars from the middle of the transom.
    for (let k = 0; k <= 8; k++) { const a = Math.PI * (k / 8); g.beginPath(); g.moveTo(x + w / 2, y + fan - 4); g.lineTo(x + w / 2 - Math.cos(a) * w * 0.5, y + fan - 4 - Math.sin(a) * (fan - 8)); g.stroke(); }
    g.beginPath(); g.arc(x + w / 2, y + fan - 4, fan * 0.35, Math.PI, 0); g.stroke();
  }
  g.fillStyle = shade(col, 0.6); g.fillRect(x, y + fan - 4, w, 4);
  // Leaves.
  const lw = w / 2;
  for (let i = 0; i < 2; i++) {
    const lx = x + i * lw;
    g.fillStyle = col; g.fillRect(lx, leafY, lw, leafH);
    const panel = (px, py, pw, ph) => {
      g.fillStyle = shade(col, 0.72); g.fillRect(px, py, pw, ph);
      g.fillStyle = shade(col, 1.25); g.fillRect(px + 3, py + 3, pw - 6, ph - 6);
      g.fillStyle = col; g.fillRect(px + 6, py + 6, pw - 12, ph - 12);
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(px + 6, py + 6, pw - 12, 3);
    };
    if (kind === 'panels') {
      panel(lx + 8, leafY + 10, lw - 16, leafH * 0.42);
      panel(lx + 8, leafY + 18 + leafH * 0.42, lw - 16, leafH * 0.2);
      panel(lx + 8, leafY + 26 + leafH * 0.62, lw - 16, leafH * 0.3);
    } else {
      // Glazed upper half behind wrought iron, a panel below.
      const gy = leafY + 10, gh = leafH * 0.5;
      g.fillStyle = shade(col, 0.72); g.fillRect(lx + 7, gy - 1, lw - 14, gh + 2);
      const gg = g.createLinearGradient(lx, gy, lx + lw, gy + gh);
      gg.addColorStop(0, '#59646f'); gg.addColorStop(1, '#151a20');
      g.fillStyle = gg; g.fillRect(lx + 9, gy + 1, lw - 18, gh - 2);
      g.strokeStyle = kind === 'metal' ? '#3a3e42' : '#121212'; g.lineWidth = 1.5;
      if (kind === 'metal') { g.strokeRect(lx + 9, gy + 1, lw - 18, gh - 2); }
      else {
        for (let k = lx + 14; k < lx + lw - 10; k += 9) { g.beginPath(); g.moveTo(k, gy + 2); g.lineTo(k, gy + gh - 2); g.stroke(); }
        for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(lx + lw / 2, gy + gh * (0.25 + k * 0.25), 7, 0, Math.PI * 2); g.stroke(); }
      }
      if (kind === 'metal') { g.fillStyle = gg; g.fillRect(lx + 9, gy + gh + 8, lw - 18, leafH - gh - 28); }
      else panel(lx + 8, gy + gh + 8, lw - 16, leafH - gh - 28);
    }
    // Kick plate shadow, the meeting rail.
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(lx, leafY + leafH - 6, lw, 6);
  }
  g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x + lw - 1, leafY, 2, leafH);
  // Knob, digicode by the frame.
  g.fillStyle = '#c9a35a'; g.beginPath(); g.arc(x + lw + 6, leafY + leafH * 0.5, 3, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#9aa0a4'; g.fillRect(x + w - 14, leafY + leafH * 0.45, 9, 14);
  g.fillStyle = '#2a2e31'; g.fillRect(x + w - 12, leafY + leafH * 0.45 + 2, 5, 9);
  // Frame edges in shadow (the recess).
  g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x, y, w, 3); g.fillRect(x, y, 3, h); g.fillRect(x + w - 3, y, 3, h);
}

// An entry phone: camera, speaker grille, the residents' name cards with
// their buttons, a keypad.
// A professional plate: the trade, a name, the floor. The names are made up.
const PRO = ['Docteur', 'Cabinet médical', 'Avocat au barreau', "Cabinet d'avocats", 'Notaire', 'Architecte DPLG', 'Expert-comptable',
  'Kinésithérapeute', 'Ostéopathe D.O.', 'Chirurgien-dentiste', 'Psychologue', 'Orthophoniste', 'Huissier de justice', 'Pédicure-podologue'];
const NAMES = ['Dumoulin', 'Perrin', 'Girardet', 'Vial', 'Chabert', 'Guillot', 'Bonnet', 'Roux', 'Fayolle', 'Mathieu', 'Rivoire', 'Thévenet',
  'Brunel', 'Charrier', 'Lacroix', 'Morel', 'Pélissier', 'Rambaud', 'Sauzet', 'Tissot'];
function paintProPlate(g, r, rng, i) {
  const { x, y, w, h } = r;
  const kind = i % 4 === 3 ? 'glass' : i % 7 === 5 ? 'plexi' : 'brass';
  if (kind === 'brass') {
    const gr = g.createLinearGradient(x, y, x + w, y + h);
    gr.addColorStop(0, '#d8b765'); gr.addColorStop(0.45, '#b8913f'); gr.addColorStop(0.55, '#c9a452'); gr.addColorStop(1, '#8f6b2a');
    g.fillStyle = gr;
  } else g.fillStyle = kind === 'glass' ? '#141414' : '#f2f2ee';
  g.fillRect(x, y, w, h);
  g.strokeStyle = kind === 'brass' ? '#7a5a22' : kind === 'glass' ? '#3a3a3a' : '#bdbdb8'; g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  // Screws.
  g.fillStyle = kind === 'brass' ? '#6f5320' : '#8a8a86';
  for (const [sx, sy] of [[5, 5], [w - 5, 5], [5, h - 5], [w - 5, h - 5]]) { g.beginPath(); g.arc(x + sx, y + sy, 1.6, 0, Math.PI * 2); g.fill(); }
  const ink = kind === 'brass' ? '#1f1608' : kind === 'glass' ? '#d9b86a' : '#1b1b1b';
  const pro = PRO[Math.floor(rng() * PRO.length)], name = `${'ABCDFGJLMNPRSV'[Math.floor(rng() * 14)]}. ${NAMES[Math.floor(rng() * NAMES.length)]}`;
  const floor = ['Rez-de-chaussée', '1er étage', '2e étage', '3e étage', '4e étage'][Math.floor(rng() * 5)];
  g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold 13px ${SERIF}`; g.fillText(name.toUpperCase(), x + w / 2, y + 17, w - 12);
  g.font = `italic 10px ${SERIF}`; g.fillText(pro, x + w / 2, y + 33, w - 12);
  g.font = `9px ${SANS}`; g.fillText(floor, x + w / 2, y + 47, w - 12);
  if (rng() < 0.5) { g.font = `8px ${SANS}`; g.fillText('sur rendez-vous', x + w / 2, y + 57, w - 12); }
}

function paintPhone(g, r, col) {
  const { x, y, w, h } = r, dark = col === '#2a2c2e';
  const gr = g.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, shade(col, 1.1)); gr.addColorStop(0.5, col); gr.addColorStop(1, shade(col, 0.82));
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  for (let k = 0; k < h; k += 2) { g.fillStyle = `rgba(255,255,255,${0.02 + ((k * 7) % 5) * 0.008})`; g.fillRect(x, y + k, w, 1); } // brushed
  g.strokeStyle = shade(col, 0.55); g.lineWidth = 1; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  g.fillStyle = '#0b0d0f'; g.beginPath(); g.arc(x + w / 2, y + 10, 4.5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#3d5a7a'; g.beginPath(); g.arc(x + w / 2 - 1.2, y + 8.8, 1.4, 0, Math.PI * 2); g.fill();
  g.fillStyle = dark ? '#55595d' : '#4b4f53';
  for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) g.fillRect(x + w / 2 - 9.5 + j * 4.5, y + 19 + i * 4, 2, 2);
  for (let i = 0; i < 4; i++) {
    g.fillStyle = '#ebe6d8'; g.fillRect(x + 6, y + 34 + i * 8, w - 22, 6);
    g.fillStyle = '#3a3a3a'; g.fillRect(x + 8, y + 36.2 + i * 8, (w - 28) * (0.45 + ((i * 37) % 5) / 10), 1.4);
    g.fillStyle = dark ? '#6c7074' : '#868b8f'; g.beginPath(); g.arc(x + w - 10, y + 37 + i * 8, 2.6, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 3; j++) {
      g.fillStyle = dark ? '#3e4246' : '#8a8f92'; g.fillRect(x + 11 + j * 12, y + 70 + i * 9, 10, 7);
      g.fillStyle = dark ? '#d4d8db' : '#222426'; g.fillRect(x + 15 + j * 12, y + 72.5 + i * 9, 2, 2);
    }
  }
  g.fillStyle = '#16181a'; g.fillRect(x + w / 2 - 9, y + h - 4, 18, 2.5); // badge reader
}

// The door of a meter box ("coffret"): composite, a moulded edge, louvres,
// a lock and its label (the yellow GAZ, or the electrical hazard).
function paintMeter(g, r, kind, col) {
  const { x, y, w, h } = r;
  g.fillStyle = shade(col, 0.8); g.fillRect(x, y, w, h);
  g.fillStyle = col; g.fillRect(x + 4, y + 4, w - 8, h - 8);
  g.strokeStyle = shade(col, 1.06); g.lineWidth = 2; g.strokeRect(x + 9, y + 9, w - 18, h - 18);
  g.strokeStyle = shade(col, 0.88); g.lineWidth = 1; g.strokeRect(x + 11, y + 11, w - 22, h - 22);
  g.fillStyle = shade(col, 0.58);
  for (let k = 0; k < 5; k++) g.fillRect(x + 20, y + h - 36 + k * 5, w - 40, 2);
  g.fillStyle = '#3a3936'; g.beginPath(); g.arc(x + w - 22, y + h / 2, 5, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#8d8a84'; g.beginPath(); g.moveTo(x + w - 22, y + h / 2 - 2.5); g.lineTo(x + w - 19.8, y + h / 2 + 1.5); g.lineTo(x + w - 24.2, y + h / 2 + 1.5); g.fill();
  g.textAlign = 'left'; g.textBaseline = 'middle';
  if (kind === 'gaz') {
    g.fillStyle = '#f2c200'; g.fillRect(x + 18, y + 18, 46, 19);
    g.fillStyle = '#1b1b1b'; g.font = `bold 14px ${SANS}`; g.fillText('GAZ', x + 25, y + 28);
  } else {
    const cx = x + 32, cy = y + 30;
    g.fillStyle = '#f2c200'; g.strokeStyle = '#1b1b1b'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, cy - 13); g.lineTo(cx + 14, cy + 11); g.lineTo(cx - 14, cy + 11); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#1b1b1b'; g.beginPath(); g.moveTo(cx + 2, cy - 7); g.lineTo(cx - 4, cy + 2); g.lineTo(cx, cy + 2); g.lineTo(cx - 3, cy + 9); g.lineTo(cx + 4, cy - 1); g.lineTo(cx, cy - 1); g.closePath(); g.fill();
  }
  // The street's grime on its lower half, a few scuffs.
  const gr = g.createLinearGradient(0, y + h * 0.5, 0, y + h);
  gr.addColorStop(0, 'rgba(70,58,46,0)'); gr.addColorStop(1, 'rgba(70,58,46,0.3)');
  g.fillStyle = gr; g.fillRect(x + 4, y + 4, w - 8, h - 8);
  for (let k = 0; k < 5; k++) { g.fillStyle = 'rgba(60,50,40,0.18)'; g.fillRect(x + 14 + ((k * 37) % (w - 30)), y + h * (0.55 + ((k * 13) % 7) / 20), 10 + (k % 3) * 6, 2); }
}

// Blue enamel, a white border, white figures.
function enamel(g, r, round = 5) {
  g.fillStyle = '#f4f4f0';
  g.beginPath(); g.roundRect(r.x, r.y, r.w, r.h, round); g.fill();
  g.fillStyle = ENAMEL;
  g.beginPath(); g.roundRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, round - 1); g.fill();
  g.strokeStyle = '#f4f4f0'; g.lineWidth = 1.2;
  g.beginPath(); g.roundRect(r.x + 4.5, r.y + 4.5, r.w - 9, r.h - 9, round - 2); g.stroke();
}

function paintNumber(g, r, n) {
  enamel(g, r, 5);
  const [num, suf] = n.split(' ');
  g.fillStyle = '#f7f7f2'; g.textBaseline = 'middle'; g.textAlign = 'center';
  g.font = `bold 22px ${SANS}`;
  const nw = g.measureText(num).width;
  if (suf) {
    g.font = `bold 11px ${SANS}`;
    const sw = g.measureText(suf).width;
    g.font = `bold 22px ${SANS}`;
    g.fillText(num, r.x + r.w / 2 - sw / 2 - 1, r.y + r.h / 2 + 1);
    g.font = `bold 11px ${SANS}`; g.textAlign = 'left';
    g.fillText(suf, r.x + r.w / 2 + nw / 2 - sw / 2 + 1, r.y + r.h / 2 + 4);
  } else g.fillText(num, r.x + r.w / 2, r.y + r.h / 2 + 1);
}

// "RUE" over "DE LA RÉPUBLIQUE": the kind of street small, the name big.
const KINDS = ['Petit Passage', 'Passage', 'Rue', 'Place', 'Quai', 'Impasse', 'Pont', 'Cours', 'Montée', 'Avenue', 'Boulevard', 'Square'];
function paintPlate(sh, t) {
  const g = sh.g;
  const kind = KINDS.find((k) => t.startsWith(k + ' '));
  const name = (kind ? t.slice(kind.length + 1) : t).toUpperCase(), top = kind ? kind.toUpperCase() : '';
  const H = 48, tplName = `bold #px ${SANS}`;
  const size = fitFont(g, name, 420, tplName, 19, 12);
  const w = Math.ceil(Math.max(g.measureText(name).width, 40) + 26);
  const r = sh.take(w, H);
  enamel(g, r, 6);
  g.fillStyle = '#f7f7f2'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (top) {
    g.font = `bold 10px ${SANS}`; g.fillText(top, r.x + w / 2, r.y + 14);
    g.font = tplName.replace('#', size); g.fillText(name, r.x + w / 2, r.y + 31);
  } else { g.font = tplName.replace('#', size); g.fillText(name, r.x + w / 2, r.y + H / 2 + 1); }
  return r;
}

// A memorial plaque: its ground (stone with faint veins, varnished wood
// grain, or painted metal), a ruled border and the inscription in lines
// that fill it.
function paintMemorial(g, r, text, L) {
  const { x, y, w, h } = r;
  g.fillStyle = L.bg; g.fillRect(x, y, w, h);
  const rng = makeRng(hashString(text));
  if (L.vein) {
    g.strokeStyle = L.vein; g.lineWidth = 1.5;
    for (let k = 0; k < 9; k++) {
      g.beginPath(); let px = x + rng() * w, py = y;
      g.moveTo(px, py);
      while (py < y + h) { px += (rng() - 0.5) * 30; py += 20 + rng() * 30; g.lineTo(px, py); }
      g.stroke();
    }
  }
  if (L.grain) {
    for (let k = 0; k < 70; k++) {
      const yy = y + rng() * h, a = 0.05 + rng() * 0.1;
      g.fillStyle = rng() < 0.5 ? `rgba(40,22,10,${a})` : `rgba(150,100,60,${a})`;
      g.fillRect(x, yy, w, 1 + rng() * 3);
    }
  }
  const m = Math.round(w * 0.05);
  g.strokeStyle = L.ink; g.globalAlpha = 0.75; g.lineWidth = 2;
  g.strokeRect(x + m, y + m, w - 2 * m, h - 2 * m);
  g.globalAlpha = 1;
  // The largest size whose lines fit inside the border.
  const W = w - 4 * m, Hh = h - 4 * m, words = text.split(/\s+/);
  let size = 40, lines = [];
  for (; size >= 10; size -= 1) {
    g.font = `${size}px ${L.font}`;
    lines = [];
    let line = '';
    for (const wd of words) {
      const t = line ? `${line} ${wd}` : wd;
      if (g.measureText(t).width > W && line) { lines.push(line); line = wd; } else line = t;
    }
    if (line) lines.push(line);
    if (lines.length * size * 1.3 <= Hh && lines.every((l) => g.measureText(l).width <= W)) break;
  }
  g.fillStyle = L.ink; g.textAlign = 'center'; g.textBaseline = 'middle';
  const top = y + h / 2 - ((lines.length - 1) * size * 1.3) / 2;
  lines.forEach((l, i) => g.fillText(l, x + w / 2, top + i * size * 1.3));
  g.textAlign = 'left'; g.textBaseline = 'alphabetic';
}
