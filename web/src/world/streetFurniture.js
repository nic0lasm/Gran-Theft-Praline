// Street furniture of the Presqu'île: cast-iron bollards along the curbs,
// Lyon's see-through litter bags on their hoops, bike hoops with bicycles,
// Vélo'v stations, lit advertising panels and Morris columns, parking
// meters, glass recycling bins, road signs, and in front of the right
// shops (read from the shopfront layout) café terraces with bistro tables,
// chairs and parasols, fruit stalls and flower buckets. Benches, traffic
// lights, public toilets and drinking fountains come from real data only,
// as do the video surveillance cameras (on a wall, a lamp post or a mast of
// their own), the metro's dry riser inlets and a measuring station on its
// lamp post.
// When world.realFurniture gives real positions for a category (Grand Lyon,
// OSM: { bins: [{ x, z, ry? }], velov: [{ x, z, capacity? }], ... }), those
// replace the procedural curb scan for that category; world.extraFurniture
// ([{ kind, x, z, ry? }], place Bellecour) adds real items without replacing
// anything.
// Everything is instanced: a handful of draw calls for the whole city.

import * as THREE from 'three';
import { graniteMaterial, graniteUV } from './granite.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { T } from './grid.js';
import { stopSpan } from './bellecourLanes.js';
import { noEntrySigns } from './oneWay.js';
import { zoneSigns, plateWords, drawZoneSigns, drawPlate, SIGN_CELLS } from './zoneEntries.js';
import { BAY_W, SHOP_BAYS } from './textures.js';
import { wasteBinGeometries, BIN_SIZE } from './wasteBins.js';
import { makeRng } from '../util.js';

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

// Geometry part placed in the item's frame (x along the curb, z towards the road).
function P(geo, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
  return g;
}
const box = (w, h, d, x, y, z, ry = 0) => P(new THREE.BoxGeometry(w, h, d), x, y, z, 0, ry);
const cyl = (r0, r1, h, x, y, z, seg = 10, rx = 0, rz = 0) => P(new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, rx, 0, rz);
const merge = (parts) => mergeGeometries(parts.map((g) => { g.deleteAttribute('uv'); return g; }));
const mergeUV = (parts) => mergeGeometries(parts);

// Bicycle (frame and tyres separately, so the frame can take a colour).
function bikeGeos() {
  const frame = [], tyres = [];
  const wheel = (x) => tyres.push(P(new THREE.TorusGeometry(0.33, 0.028, 6, 18), x, 0.36, 0));
  wheel(-0.52); wheel(0.52);
  const tube = (ax, ay, bx, by, r = 0.018) => {
    const len = Math.hypot(bx - ax, by - ay), a = Math.atan2(by - ay, bx - ax);
    frame.push(P(new THREE.CylinderGeometry(r, r, len, 5), (ax + bx) / 2, (ay + by) / 2, 0, 0, 0, a - Math.PI / 2));
  };
  tube(-0.52, 0.36, -0.08, 0.36); tube(-0.08, 0.36, -0.16, 0.86); tube(-0.52, 0.36, -0.16, 0.8);
  tube(-0.16, 0.8, 0.4, 0.8); tube(-0.08, 0.36, 0.4, 0.8); tube(0.52, 0.36, 0.42, 0.92);
  frame.push(box(0.24, 0.05, 0.09, -0.18, 0.9, 0));
  frame.push(P(new THREE.CylinderGeometry(0.014, 0.014, 0.5, 5), 0.42, 0.94, 0, Math.PI / 2));
  frame.push(box(0.36, 0.03, 0.2, 0.56, 0.62, 0));
  return { frame: merge(frame), tyres: merge(tyres) };
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Posters for the panels and columns: Lyon events, and a police appeal.
const POSTERS = [
  { bg: ['#0b1a3a', '#1d3b7a'], title: 'FÊTE DES LUMIÈRES', sub: '5 – 8 DÉCEMBRE', fg: '#ffffff', lights: true },
  { bg: ['#7a0d12', '#1a0a0a'], title: 'NUITS DE FOURVIÈRE', sub: 'THÉÂTRE ANTIQUE · JUIN', fg: '#ffd9a0' },
  { bg: ['#0f2a5a', '#d81e2a'], title: 'DERBY', sub: 'SAMEDI 21 H · STADE', fg: '#ffffff', ball: true },
  { bg: ['#14213d', '#0a0f1f'], title: 'APPEL À TÉMOINS', sub: 'VOLS DE PRALINES · COMPOSEZ LE 17', fg: '#ffffff', praline: true },
];
function posterTex(p) {
  return canvasTex(256, 384, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, p.bg[0]); gr.addColorStop(1, p.bg[1]);
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    if (p.lights) for (let i = 0; i < 40; i++) { const x = Math.random() * w, y = Math.random() * h * 0.6, r = 4 + Math.random() * 18; const rg = g.createRadialGradient(x, y, 0, x, y, r); const c = ['255,214,120', '120,200,255', '255,120,200', '180,255,160'][i % 4]; rg.addColorStop(0, `rgba(${c},0.9)`); rg.addColorStop(1, `rgba(${c},0)`); g.fillStyle = rg; g.fillRect(x - r, y - r, r * 2, r * 2); }
    if (p.ball) { g.fillStyle = '#fff'; g.beginPath(); g.arc(w / 2, h * 0.36, 60, 0, Math.PI * 2); g.fill(); g.fillStyle = '#111'; for (let k = 0; k < 5; k++) { const a = k * 1.256; g.beginPath(); g.arc(w / 2 + Math.cos(a) * 36, h * 0.36 + Math.sin(a) * 36, 12, 0, Math.PI * 2); g.fill(); } }
    if (p.praline) { for (let lv = 0; lv < 6; lv++) for (let i = 0; i < 6 - lv; i++) { g.fillStyle = '#d63a6e'; g.beginPath(); g.arc(w / 2 + (i - (5 - lv) / 2) * 30, h * 0.55 - lv * 25, 14, 0, Math.PI * 2); g.fill(); g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.arc(w / 2 + (i - (5 - lv) / 2) * 30 - 4, h * 0.55 - lv * 25 - 4, 4, 0, Math.PI * 2); g.fill(); } }
    if (!p.lights && !p.ball && !p.praline) { g.strokeStyle = 'rgba(255,217,160,0.5)'; g.lineWidth = 3; for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(w / 2, h * 0.62, 30 + k * 18, Math.PI, 0); g.stroke(); } }
    g.fillStyle = p.fg; g.textAlign = 'center';
    let s = 38; g.font = `bold ${s}px 'Helvetica Neue', Arial, sans-serif`;
    while (g.measureText(p.title).width > w - 24 && s > 14) { s -= 2; g.font = `bold ${s}px 'Helvetica Neue', Arial, sans-serif`; }
    g.fillText(p.title, w / 2, h * 0.8);
    g.font = `16px 'Helvetica Neue', Arial, sans-serif`; g.fillText(p.sub, w / 2, h * 0.88);
  });
}

function signTex() {
  // Two road signs side by side: no parking (B6a1), no entry (B1), each
  // with its thin white rim.
  return canvasTex(256, 128, (g) => {
    g.clearRect(0, 0, 256, 128);
    g.fillStyle = '#f2f2ee'; g.beginPath(); g.arc(64, 64, 64, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c62828'; g.beginPath(); g.arc(64, 64, 59, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#1e4fa0'; g.beginPath(); g.arc(64, 64, 46, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#c62828'; g.lineWidth = 12; g.beginPath(); g.moveTo(32, 32); g.lineTo(96, 96); g.stroke();
    g.fillStyle = '#f2f2ee'; g.beginPath(); g.arc(192, 64, 64, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c62828'; g.beginPath(); g.arc(192, 64, 59, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#f2f2ee'; g.fillRect(150, 53, 84, 22);
  });
}

// The « sauf vélos » plate (M9v2) under a no-entry sign of a street the
// bicycles may take the other way: SAUF and a bicycle, black on white.
function bikePlateTex() {
  return canvasTex(256, 96, (g, w, h) => {
    g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#141414'; g.lineWidth = 6; g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = '#141414'; g.font = "bold 44px 'Helvetica Neue', Arial, sans-serif"; g.textBaseline = 'middle';
    g.fillText('SAUF', 22, h / 2 + 2);
    // (the bicycle: two wheels, the frame, the bars, the saddle)
    g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
    const y = 62, a = 168, b = 222;
    for (const x of [a, b]) { g.beginPath(); g.arc(x, y, 16, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(a, y); g.lineTo(186, 36); g.lineTo(212, 36); g.lineTo(b, y); g.moveTo(186, 36); g.lineTo(197, y); g.lineTo(212, 36);
    g.moveTo(197, y); g.lineTo(a, y); g.moveTo(181, 28); g.lineTo(193, 28); g.moveTo(212, 36); g.lineTo(208, 24); g.lineTo(217, 22); g.stroke();
  });
}

// Items a car can knock over or snap off (systems/debris.js says how hard
// a blow it takes), with the height of their middle.
const KNOCK = { bin: 0.5, meter: 0.8, sign: 1.2, bike: 0.5, velov: 0.5, hydrant: 0.35, table: 0.4, chair: 0.45, parasol: 1.2, bucket: 0.2, bloom: 0.25, fruit: 0.3, stall: 0.4,
  bollard: 0.5, barrier: 0.5, compost: 0.7, silo: 0.8, stop: 1.3, taxi: 1.3, mupi: 1.3, cabinet: 0.7, totem: 1.15, hoop: 0.25, dock: 0.5, books: 0.9, signal: 1.5, shelter: 1.25 };

// A barrier section is drawn at this length (metres between its posts),
// stretched along its rail to its own (one mesh for them all: fewer objects
// for the views to walk through than one per length).
const BARRIER_LEN = 1.5;

export function buildStreetFurniture(world) {
  const g = world.grid, dr = world.distRoad, rng = makeRng(4242);
  const scene = world.scene;
  const taken = new Set();
  const key = (ix, iz) => iz * g.w + ix;
  const free = (x, z, r) => {
    const i0 = g.ix(x), j0 = g.iz(z), R = Math.ceil(r);
    for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) if (taken.has(key(i, j))) return false;
    return true;
  };
  const solids = new Set();
  // Cells of low furniture the player can vault (benches, blocks, bins, hydrants).
  const lowCells = g.low || (g.low = new Set());
  const low = (x, z) => { if (g.type(x, z) === T.OBST) lowCells.add(key(g.ix(x), g.iz(z))); };
  // (what a solid cell was before: OPEN, or ROAD under a bin standing in
  // the parking lane)
  const solidWas = new Map();
  const take = (x, z, r = 0, solid = false) => {
    const i0 = g.ix(x), j0 = g.iz(z), R = Math.ceil(r);
    for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) taken.add(key(i, j));
    if (solid && g.type(x, z) === T.OPEN) { g.set(i0, j0, T.OBST); solids.add(key(i0, j0)); }
  };
  // A box w x d turned by ry on the ground: its cells taken and made solid
  // (on the pavement, and on the carriageway too where road says so: a bin
  // in a car's place along the kerb); the keys of the cells it made solid.
  const takeBox = (x, z, ry, w, d, road) => {
    const ax = Math.cos(ry), az = -Math.sin(ry), fx = Math.sin(ry), fz = Math.cos(ry), cells = [];
    for (let a = -w / 2 + 0.15; a <= w / 2 - 0.1; a += 0.35) {
      for (let b = -d / 2 + 0.15; b <= d / 2 - 0.1; b += 0.35) {
        const px = x + ax * a + fx * b, pz = z + az * a + fz * b, i = g.ix(px), j = g.iz(pz), k = key(i, j), t = g.type(px, pz);
        taken.add(k);
        if (solids.has(k) || !(t === T.OPEN || (road && t === T.ROAD))) continue;
        g.set(i, j, T.OBST); solids.add(k); solidWas.set(k, t); cells.push(k);
      }
    }
    take(x, z, 1);
    return cells;
  };
  // The street bins ({ x, z, r }: systems/parkedCars.js leaves no car
  // where one stands).
  const bins = [];
  const binCells = new Map(); // solid cell -> its bin
  let binsCleared = 0;
  const binMoves = [0, 0, 0]; // (in place, moved, left overlapping)
  const skipCells = [];
  // (a bin's box clear of what already stands: no solid cell under it, no
  // lamp post nor tree trunk within it)
  const binFits = (x, z, ry, w, d) => {
    const ax = Math.cos(ry), az = -Math.sin(ry), fx = Math.sin(ry), fz = Math.cos(ry);
    for (let a = -w / 2 + 0.1; a <= w / 2 - 0.05; a += 0.3) {
      for (let b = -d / 2 + 0.1; b <= d / 2 - 0.05; b += 0.3) if (solids.has(key(g.ix(x + ax * a + fx * b), g.iz(z + az * a + fz * b)))) return false;
    }
    const r2 = (Math.hypot(w, d) / 2 + 0.2) ** 2;
    for (const l of world.lamps) if ((l.x - x) ** 2 + (l.z - z) ** 2 < r2) return false;
    for (const t of world.trees) if ((t.x - x) ** 2 + (t.z - z) ** 2 < r2) return false;
    // (posts and the like that stand on the carriageway or make no cell solid)
    if (!standing) {
      standing = new Map();
      for (const k of STANDING) for (const it of L[k]) { const c = Math.floor(it.x / 4) * 65536 + Math.floor(it.z / 4); const l = standing.get(c); if (l) l.push(it); else standing.set(c, [it]); }
    }
    for (let a = Math.floor((x - 2) / 4); a <= Math.floor((x + 2) / 4); a++) {
      for (let b = Math.floor((z - 2) / 4); b <= Math.floor((z + 2) / 4); b++) {
        for (const it of standing.get(a * 65536 + b) || []) {
          const dx = it.x - x, dz = it.z - z;
          if (Math.abs(dx * ax + dz * az) < w / 2 + 0.12 && Math.abs(dx * fx + dz * fz) < d / 2 + 0.12) return false;
        }
      }
    }
    return true;
  };
  const STANDING = ['bollard', 'barrier', 'hoop', 'dock', 'totem', 'sign', 'signal', 'meter', 'bin', 'mupi', 'column', 'hydrant', 'cabinet', 'stop', 'taxi', 'shelter', 'bench', 'toilet', 'fountain', 'books', 'block', 'riser', 'camMast'];
  let standing = null;
  const putBin = (kind, x, z, ry, road) => {
    const S = BIN_SIZE[kind], back = S.d / 2 + 0.28, D = S.d + (road ? 0.28 : 0);
    // Where it stands on another thing (the survey and the inventory a little
    // apart, a bollard, a hoop of a rack): moved along the kerb, up to 2 m.
    {
      const ax = Math.cos(ry), az = -Math.sin(ry);
      for (const o of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2, -2]) {
        if (binFits(x + ax * o, z + az * o, ry, S.w, D)) { x += ax * o; z += az * o; binMoves[Math.abs(o) > 0 ? 1 : 0]++; break; }
        if (o === -2) binMoves[2]++;
      }
    }
    const fx = Math.sin(ry), fz = Math.cos(ry);
    const bin = add(L[kind], x, z, ry, { cells: takeBox(x - fx * (road ? 0.14 : 0), z - fz * (road ? 0.14 : 0), ry, S.w, S.d + (road ? 0.28 : 0), road), road });
    bins.push({ x, z, r: Math.hypot(S.w, S.d) / 2 + (road ? 0.3 : 0) });
    for (const c of bin.cells) binCells.set(c, bin);
    if (!road) return;
    bin.guard = add(L.guard, x - fx * back, z - fz * back, ry, { sx: (S.w - 0.12) / 0.76 });
  };
  for (const l of world.lamps) take(l.x, l.z, 1);
  for (const t of world.trees) take(t.x, t.z, 1);
  // Keep the shop doors, the story places and the traboules clear.
  for (const p of Object.values(world.pois)) take(p.x, p.z, 4);
  for (const t of world.traboules) if (t.a) { take(t.a.x, t.a.z, 3); take(t.b.x, t.b.z, 3); } else if (t.x !== undefined) take(t.x, t.z, 3);

  // Items: { x, z, ry, k (scale), color }.
  const L = { bollard: [], barrier: [], bin: [], hoop: [], bike: [], velov: [], dock: [], totem: [], mupi: [], column: [], meter: [], silo: [], compost: [], guard: [], sign: [], table: [], chair: [], parasol: [], stall: [], fruit: [], bucket: [], bloom: [], bench: [], signal: [], toilet: [], fountain: [], shelter: [], stop: [], taxi: [], hydrant: [], cabinet: [], books: [], block: [], camMast: [], camHead: [], camLampHead: [], camWallHead: [], riser: [], counter: [] };
  const add = (list, x, z, ry, extra = {}) => { const it = { x, z, ry, ...extra }; list.push(it); return it; };
  const cams = [];

  // Placers, shared by the curb scan and by real data. ry turns the item's
  // +z axis towards the road.
  const across = (ry) => [Math.cos(ry), -Math.sin(ry)];
  const put = {
    bollard: (x, z, ry) => { add(L.bollard, x, z, ry); take(x, z); },
    // A section of Lyon's pedestrian barrier between two posts, along the
    // item's x axis (ry: from +x towards -z), len metres between them.
    barrier: (x, z, ry, len = 1.3) => { add(L.barrier, x, z, ry, { sx: Math.max(0.5, Math.min(3, len)) / BARRIER_LEN }); take(x, z); },
    bin: (x, z, ry) => { add(L.bin, x, z, ry); take(x, z, 1, true); low(x, z); },
    meter: (x, z, ry) => { add(L.meter, x, z, ry); take(x, z, 1, true); },
    rack: (x, z, ry, n = 5) => {
      // A row of bike hoops across the curb line, some bikes.
      const [tx, tz] = across(ry);
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * 0.9, px = x + tx * o, pz = z + tz * o;
        add(L.hoop, px, pz, ry + Math.PI / 2);
        if (rng() < 0.55) add(L.bike, px + tx * 0.18, pz + tz * 0.18, ry + Math.PI / 2, { color: new THREE.Color().setHSL(rng(), 0.45, 0.25 + rng() * 0.35) });
        take(px, pz, 0, true);
      }
      take(x, z, Math.ceil(n * 0.45));
    },
    velov: (x, z, ry, n = 7, totem = true) => {
      // Vélo'v station: docks along the curb, red bikes, a blue totem.
      const [tx, tz] = across(ry), nx = Math.sin(ry), nz = Math.cos(ry);
      if (totem) add(L.totem, x - tx * ((n + 1) / 2 + 0.7), z - tz * ((n + 1) / 2 + 0.7), ry);
      for (let k = 0; k < n; k++) {
        const o = k - (n - 1) / 2, px = x + tx * o, pz = z + tz * o;
        add(L.dock, px, pz, ry);
        if (rng() < 0.7) add(L.velov, px - nx * 0.55, pz - nz * 0.55, ry + Math.PI / 2);
        take(px, pz, 0, true);
      }
      take(x, z, Math.ceil(n / 2) + 1);
    },
    mupi: (x, z, ry) => { add(L.mupi, x, z, ry + Math.PI / 2, { poster: Math.floor(rng() * POSTERS.length) }); take(x, z, 2, true); },
    column: (x, z) => { add(L.column, x, z, rng() * 6.28, { poster: Math.floor(rng() * POSTERS.length) }); take(x, z, 2, true); },
    // The street bins of the waste collection (wasteBins.js): a compost
    // module, a glass silo, the opening facing ry (a silo of the town's
    // own, turned at random), standing in the parking lane where road.
    // (one in the parking lane: a steel guard hoop on its traffic side, as
    // the Métropole sets them)
    compost: (x, z, ry, road = false) => putBin('compost', x, z, ry, road),
    silo: (x, z, ry, road = false) => putBin('silo', x, z, Number.isFinite(ry) ? ry : rng() * 6.28, road),
    // (kind 0 no parking, 1 no entry, 2 no entry but for bicycles; the
    // no-entry signs only where a one-way street's end has them, see below:
    // the draw kept, the town's other things stay where they were)
    // (3 the entrance of a pedestrian area, 4 of a zone de rencontre, 5 a
    // one-way street, world/zoneEntries.js; solid false: one set by a wall
    // in a lane, which it must not close)
    sign: (x, z, ry, kind = (rng(), 0), extra = {}, solid = true) => { add(L.sign, x, z, ry, { kind, ...extra }); take(x, z, 1, solid); },
    bench: (x, z, ry) => { add(L.bench, x, z, ry); take(x, z, 1, true); low(x, z); },
    signal: (x, z, ry, phase = ((Math.round(ry / (Math.PI / 2)) % 2) + 2) % 2, off = 0) => { add(L.signal, x, z, ry, { phase, off }); take(x, z, 1, true); },
    toilet: (x, z, ry) => { add(L.toilet, x, z, ry); take(x, z, 2, true); },
    // A bus shelter, its open side to the road; a stop's pole alone; a taxi
    // rank's sign; a fire hydrant; a telecom cabinet.
    shelter: (x, z, ry) => { add(L.shelter, x, z, ry, { cx: x + Math.sin(ry) * 1.4, cz: z + Math.cos(ry) * 1.4, poster: Math.floor(rng() * POSTERS.length) }); take(x, z, 2, true); },
    stop: (x, z, ry) => { add(L.stop, x, z, ry); take(x, z, 1, true); },
    taxi: (x, z, ry) => { add(L.taxi, x, z, ry); take(x, z, 1, true); },
    hydrant: (x, z, ry) => { add(L.hydrant, x, z, ry); take(x, z, 0, true); low(x, z); },
    cabinet: (x, z, ry) => { add(L.cabinet, x, z, ry); take(x, z, 1, true); },
    books: (x, z, ry) => { add(L.books, x, z, ry); take(x, z, 1, true); },
    block: (x, z, ry, concrete = false) => { add(L.block, x, z, ry, { concrete }); take(x, z, 1, true); low(x, z); },
    fountain: (x, z, ry) => { add(L.fountain, x, z, ry); take(x, z, 1, true); },
    // A video surveillance camera: on the wall of a building (wallY, its
    // height there, facing ry), clamped to its lamp post under the lantern
    // (onLamp), else on an anthracite mast of its own with c domes round
    // the top.
    // (each one also listed in cams, for the city's video surveillance
    // centre, systems/cctv.js: where its dome hangs, which way a wall one
    // looks, and its head items, to break them)
    camera: (x, z, ry, c = 1, onLamp = false, wallY = 0) => {
      if (wallY) { add(L.camWallHead, x, z, ry, { lift: wallY }); cams.push({ x, z, y: wallY - 0.2, ry, mount: 'wall', heads: [L.camWallHead.at(-1)], y0: wallY }); return; }
      const lp = onLamp && nearestLamp(x, z, 2.5);
      if (lp) {
        const d = Math.hypot(x - lp.x, z - lp.z);
        const r = d > 0.05 ? Math.atan2(x - lp.x, z - lp.z) : ry;
        add(L.camLampHead, lp.x, lp.z, r);
        cams.push({ x: lp.x, z: lp.z, y: 3.85, ry: r, mount: 'lamp', heads: [L.camLampHead.at(-1)], y0: 4.05, lamp: lp });
        return;
      }
      const n = Math.max(1, Math.min(4, c));
      add(L.camMast, x, z, ry);
      const cam = { x, z, y: 5.22, ry, mount: 'mast', heads: [], y0: 5.42 };
      for (let k = 0; k < n; k++) { add(L.camHead, x, z, ry + (k * 2 * Math.PI) / n); cam.heads.push(L.camHead.at(-1)); }
      cams.push(cam);
      take(x, z, 0, true);
    },
    // A dry riser inlet of the metro: the red box on its pedestal.
    riser: (x, z, ry) => { add(L.riser, x, z, ry); take(x, z, 0, true); },
    // A measuring station strapped to its lamp post.
    counter: (x, z, ry) => {
      const lp = nearestLamp(x, z, 2.5);
      if (lp) add(L.counter, lp.x, lp.z, Math.hypot(x - lp.x, z - lp.z) > 0.05 ? Math.atan2(x - lp.x, z - lp.z) : ry);
    },
    // A florist's buckets set out in two rows along its front.
    flowers: (x, z, ry) => {
      const [tx, tz] = across(ry), nx = Math.sin(ry), nz = Math.cos(ry);
      for (let k = 0; k < 14; k++) {
        const o = ((k % 7) - 3) * 0.42, r = Math.floor(k / 7) * 0.45 - 0.2;
        const bx = x + tx * o + nx * r + (rng() - 0.5) * 0.06, bz = z + tz * o + nz * r + (rng() - 0.5) * 0.06;
        add(L.bucket, bx, bz, rng() * 6.28);
        add(L.bloom, bx, bz, rng() * 6.28, { color: new THREE.Color(rng.pick([0xe53935, 0xf06292, 0xfdd835, 0xffffff, 0x8e24aa, 0xff7043, 0xc2185b])) });
      }
      take(x, z, 2, true);
    },
    // A bike on its stand (a repair shop's, set out by its door).
    bike: (x, z, ry) => { add(L.bike, x, z, ry, { color: new THREE.Color().setHSL(rng(), 0.45, 0.25 + rng() * 0.35) }); take(x, z, 0, true); },
    // A table and two chairs inside a glazed café room (on building cells:
    // nothing to take).
    cafeTable: (x, z) => {
      const a = rng() * 6.28, tx = Math.cos(a), tz = -Math.sin(a);
      add(L.table, x, z, rng() * 6.28);
      add(L.chair, x + tx * 0.55, z + tz * 0.55, a + Math.PI / 2 + (rng() - 0.5) * 0.4, { color: rng() < 0.5 ? 0 : 1 });
      add(L.chair, x - tx * 0.55, z - tz * 0.55, a - Math.PI / 2 + (rng() - 0.5) * 0.4, { color: rng() < 0.5 ? 0 : 1 });
    },
  };
  const nearestLamp = (x, z, r) => {
    let best = null, bd = r * r;
    for (const l of world.lamps) { const d = (l.x - x) ** 2 + (l.z - z) ** 2; if (d < bd) { bd = d; best = l; } }
    return best;
  };
  // Facing the road from (x, z): down the distance-to-road gradient.
  const faceRoad = (x, z) => {
    const ix = g.ix(x), iz = g.iz(z);
    if (ix < 1 || iz < 1 || ix >= g.w - 1 || iz >= g.h - 1) return 0;
    const i = iz * g.w + ix;
    const gx = dr[i + 1] - dr[i - 1], gz = dr[i + g.w] - dr[i - g.w];
    return Math.hypot(gx, gz) < 0.1 ? 0 : Math.atan2(-gx, -gz);
  };

  // Real positions (Grand Lyon / OSM), when the city layer provides them:
  // each category given there replaces the procedural scan for it.
  const real = world.realFurniture || {};
  const REAL = {
    bollards: 'bollard', bins: 'bin', meters: 'meter', bikeRacks: 'rack', velov: 'velov', mupi: 'mupi',
    morris: 'column', silos: 'silo', signs: 'sign', benches: 'bench', signals: 'signal', toilets: 'toilet', fountains: 'fountain',
  };
  const fromReal = new Set();
  for (const [cat, kind] of Object.entries(REAL)) {
    const list = real[cat];
    if (!Array.isArray(list)) continue;
    fromReal.add(kind);
    for (const it of list) {
      if (!Number.isFinite(it.x) || !Number.isFinite(it.z)) continue;
      const ry = Number.isFinite(it.ry) ? it.ry : faceRoad(it.x, it.z);
      if (kind === 'rack') put.rack(it.x, it.z, ry, Math.max(1, Math.min(10, Math.round((it.capacity || 10) / 2))));
      else if (kind === 'velov') put.velov(it.x, it.z, ry, Math.max(3, Math.min(20, Math.round((it.capacity || 14) / 2))));
      else put[kind](it.x, it.z, ry);
    }
  }
  const scan = (kind) => !fromReal.has(kind);
  // The « sens interdit » signs at the ends of the real one-way streets
  // (world/oneWay.js), on the pavement by the kerb.
  // (the game's cells come from another survey: where the kerb's line
  // falls a little off their pavement, the nearest pavement cell by the
  // carriageway within 2.5 m)
  const onWalk = (x, z) => {
    if (g.type(x, z) !== T.OPEN) return false;
    const d = dr[g.iz(z) * g.w + g.ix(x)];
    return d >= 0.3 && d <= 2;
  };
  for (const s of noEntrySigns()) {
    let x = s.x, z = s.z;
    if (!onWalk(x, z)) {
      let best = null;
      for (let r = 0.5; r <= 2.5 && !best; r += 0.5) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, px = s.x + Math.sin(a) * r, pz = s.z + Math.cos(a) * r;
          if (onWalk(px, pz)) { best = [px, pz]; break; }
        }
      }
      if (!best) continue;
      [x, z] = best;
    }
    put.sign(x, z, s.ry, s.bikes ? 2 : 1);
  }
  // The signs of the entrances of the pedestrian areas and zones de
  // rencontre, and the « sens unique » ones (world/zoneEntries.js): by the
  // kerb like the no-entry signs, or, in a street paved flat from wall to
  // wall, a little off the wall on the right of the driver coming in.
  const walkable = (t) => t === T.OPEN || t === T.PLAZA;
  const byWall = (s) => {
    // (the walkable cell nearest the wall on that line, the wall within 3
    // cells of it: distBuild counts cells, the photographed blocks' foot a
    // cell or two in from their faces)
    const rx = Math.cos(s.ry), rz = -Math.sin(s.ry);
    let best = null, bd = 3.01;
    // (from a little left of the line, which may fall in a block where the
    // survey's line and the game's walls disagree, to the first wall past
    // the street)
    let seen = false;
    for (let t = -4; t <= 12; t += 0.25) {
      const px = s.x + rx * t, pz = s.z + rz * t;
      // (a pedestrian street may be drawn as carriageway: no kerb in it)
      const ty = g.type(px, pz);
      if (ty === T.BUILD || ty === T.WATER) { if (seen && t > 0) break; seen = false; best = null; bd = 3.01; continue; }
      seen = true;
      if (!walkable(ty) && ty !== T.ROAD) continue;
      const db = g.distB(px, pz);
      if (db > 0 && db < bd && (ty !== T.ROAD || db <= 2.01)) { bd = db; best = [px, pz]; }
    }
    return best;
  };
  // (how many stood, and why the others did not: world.zoneSignStats)
  const zoneStats = world.zoneSignStats = {};
  for (const s of zoneSigns()) {
    let at = null;
    if (s.wall) at = byWall(s);
    else if (onWalk(s.x, s.z)) at = [s.x, s.z];
    else {
      for (let r = 0.5; r <= 2.5 && !at; r += 0.5) {
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2, px = s.x + Math.sin(a) * r, pz = s.z + Math.cos(a) * r;
          if (onWalk(px, pz)) { at = [px, pz]; break; }
        }
      }
    }
    const st = zoneStats[s.kind] || (zoneStats[s.kind] = { set: 0, nowhere: 0, taken: 0, wall: 0, wallMiss: 0 });
    if (s.wall) st.wall++;
    if (!at) {
      st.nowhere++;
      if (s.wall) st.wallMiss++;
      continue;
    }
    if (!free(at[0], at[1], 0)) { st.taken++; continue; }
    st.set++;
    put.sign(at[0], at[1], s.ry, 3 + s.kind, s.plate >= 0 ? { plate: s.plate } : {}, !s.wall);
  }
  // Real items of a place that are not for a whole category (place
  // Bellecour, bellecour.js): [{ kind, x, z, ry? }].
  for (const it of world.extraFurniture || []) {
    const ry = Number.isFinite(it.ry) ? it.ry : faceRoad(it.x, it.z);
    if (it.kind === 'rack') put.rack(it.x, it.z, ry, it.n || 3);
    else if (it.kind === 'velov') put.velov(it.x, it.z, ry, it.n || 10, it.totem !== false);
    else if (it.kind === 'block') put.block(it.x, it.z, ry, !!it.m);
    else if (it.kind === 'camera') put.camera(it.x, it.z, ry, it.c || 1, !!it.lamp, it.wallY || 0);
    else if (it.kind === 'barrier') put.barrier(it.x, it.z, it.ry, it.len);
    // (a former glass silo of the slice's list, given up for the collection's
    // own: its draw and its room kept, nothing stands there)
    // (solid as it was, until the town's own things stand: see below)
    else if (it.kind === 'skip') { rng(); take(it.x, it.z, 0, true); skipCells.push(key(g.ix(it.x), g.iz(it.z))); }
    else if (put[it.kind]) put[it.kind](it.x, it.z, ry);
  }

  // Curb cells: 1 m from the carriageway, with a road direction.
  const curbs = [];
  for (let iz = 2; iz < g.h - 2; iz++) {
    for (let ix = 2; ix < g.w - 2; ix++) {
      const i = iz * g.w + ix;
      if (g.cells[i] !== T.OPEN) continue;
      const d = dr[i];
      if (d < 0.9 || d > 1.1 || g.distBuild[i] < 2.6) continue;
      const gx = dr[i + 1] - dr[i - 1], gz = dr[i + g.w] - dr[i - g.w];
      const l = Math.hypot(gx, gz);
      if (l < 0.5) continue;
      // Facing the road: -gradient; the item's +z points there.
      curbs.push({ x: g.cx(ix), z: g.cz(iz), nx: -gx / l, nz: -gz / l, sw: g.distBuild[i] + 1 });
    }
  }
  // Traffic lights (without real positions): at the corner of the sidewalk,
  // on the right of the cars coming up to a crossing of two wide streets,
  // the lamps towards them. The two streets of a crossing alternate, and
  // each crossing runs its own offset in the cycle.
  // Real lights first (round place Bellecour, bellecourSignals.js): none of
  // the scan's own in their zone, nor its shelters, bins, hoops, panels and
  // the like (the real ones are in world.extraFurniture).
  for (const s of world.extraSignals || []) { add(L.signal, s.x, s.z, s.ry, { phase: s.phase, off: s.off, real: s.n, left: s.left }); take(s.x, s.z, 1, true); }
  const sz = world.realZone, inZone = (x, z) => sz && x > sz.x0 && x < sz.x1 && z > sz.z0 && z < sz.z1;
  // (The slice has its real furniture and lights too, world.extraFurniture
  // and world.extraSignals: no lights, shelters, bins, hoops, panels,
  // bollards and the like of the scan there; its road signs stay.)
  const inSlice = (x, z) => !!world.inSlice?.(x, z);
  if (scan('signal')) {
    const road = (x, z) => g.type(x, z) === T.ROAD;
    const runRoad = (x, z, dx, dz, max) => { let k = 0; while (k < max && road(x + dx * k, z + dz * k)) k++; return k; };
    const junctions = [];
    for (const c of curbs) {
      const dx = -c.nz, dz = c.nx; // travel direction with this curb on the right
      if (Math.abs(dx) < 0.92 && Math.abs(dz) < 0.92) continue; // streets run along the axes
      if (inZone(c.x, c.z) || inSlice(c.x, c.z)) continue;
      // The sidewalk ends just ahead: the crossing street.
      if (road(c.x + dx, c.z + dz) || !road(c.x + dx * 3, c.z + dz * 3)) continue;
      // Both streets wide enough for lights.
      const wA = runRoad(c.x + c.nx, c.z + c.nz, c.nx, c.nz, 30);
      const wB = runRoad(c.x + dx * 3, c.z + dz * 3, dx, dz, 30);
      if (wA < 7 || wB < 6 || wA >= 30) continue;
      if (!free(c.x, c.z, 2)) continue;
      // The crossing's centre, to share a cycle with its other corners.
      const jx = c.x + dx * (2 + wB / 2) + c.nx * Math.min(wA, 12) / 2, jz = c.z + dz * (2 + wB / 2) + c.nz * Math.min(wA, 12) / 2;
      let J = junctions.find((j) => (j.x - jx) ** 2 + (j.z - jz) ** 2 < 22 * 22);
      if (!J) { J = { x: jx, z: jz, ax: Math.abs(dx) > 0.5 ? 'x' : 'z', off: Math.floor(rng() * 52), n: 0 }; junctions.push(J); }
      if (J.n >= 4) continue;
      J.n++;
      const phase = (Math.abs(dx) > 0.5 ? 'x' : 'z') === J.ax ? 0 : 1;
      put.signal(c.x, c.z, Math.atan2(-dx, -dz), phase, J.off);
    }
  }

  // Pedestrian crossings: on the zebra just behind each light, straight
  // across the street whose cars it stops; both ends kept clear. People
  // cross while those cars have red (systems/peds.js).
  const crossings = [];
  L.signal.forEach((s, i) => {
    // One zebra for the poles of a real crossing.
    if (s.real !== undefined && crossings.some((c) => L.signal[c.i].real === s.real)) return;
    const dx = -Math.sin(s.ry), dz = -Math.cos(s.ry); // the cars' way
    const nx = s.left ? -dz : dz, nz = s.left ? dx : -dx; // towards the street
    const ax = s.x - dx * 1.5, az = s.z - dz * 1.5;
    const ta = g.type(ax, az);
    if (ta === T.ROAD || ta === T.BUILD || ta === T.WATER) return;
    let k = 0.5;
    while (k < 4 && g.type(ax + nx * k, az + nz * k) !== T.ROAD) k += 0.5;
    if (k >= 4) return;
    let w = 0;
    while (w < 30 && g.type(ax + nx * (k + w), az + nz * (k + w)) === T.ROAD) w += 0.5;
    // (a real light's street may be narrow: one lane between parked cars)
    if (w >= 30 || w < (s.real !== undefined ? 3 : 5)) return;
    const bx = ax + nx * (k + w + 1), bz = az + nz * (k + w + 1);
    const tb = g.type(bx, bz);
    if (tb === T.ROAD || tb === T.BUILD || tb === T.WATER) return;
    crossings.push({ i, ax, az, bx, bz, w, k, dx, dz, nx, nz, real: s.real !== undefined });
    take(ax, az, 1); take(bx, bz, 1);
  });

  // Bus shelters on the wide sidewalks of the wide streets, ~170 m apart,
  // set back from the curb with their open side to the road.
  {
    const runR = (x, z, dx, dz, max) => { let k = 0; while (k < max && g.type(x + dx * k, z + dz * k) === T.ROAD) k++; return k; };
    for (const c of curbs) {
      if (c.sw < 4.6 || !free(c.x, c.z, 4) || inZone(c.x, c.z) || inSlice(c.x, c.z)) continue;
      const wR = runR(c.x + c.nx, c.z + c.nz, c.nx, c.nz, 40);
      if (wR < 9 || wR >= 40) continue;
      // The sidewalk runs straight here for the shelter's length.
      const tx = c.nz, tz = -c.nx;
      let ok = true;
      for (const k of [-3, -1.5, 1.5, 3]) if (g.type(c.x + tx * k, c.z + tz * k) === T.ROAD || g.type(c.x + tx * k + c.nx, c.z + tz * k + c.nz) !== T.ROAD) ok = false;
      if (!ok || L.shelter.some((o) => (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < 170 * 170)) continue;
      add(L.shelter, c.x - c.nx * 1.4, c.z - c.nz * 1.4, Math.atan2(c.nx, c.nz), { cx: c.x, cz: c.z, poster: Math.floor(rng() * POSTERS.length) });
      take(c.x, c.z, 4);
    }
  }

  const zone = (x, z, f) => Math.sin(x * 0.061 * f + 1.7) * Math.cos(z * 0.047 * f - 0.3) + Math.sin((x + z) * 0.013 * f) * 0.5;
  for (const c of curbs) {
    const ry = Math.atan2(c.nx, c.nz);
    const r = rng();
    if (inSlice(c.x, c.z)) {
      if (r >= 0.068 && r < 0.074 && scan('sign') && free(c.x, c.z, 5)) put.sign(c.x + c.nx * 0.3, c.z + c.nz * 0.3, ry);
      continue;
    }
    // Runs of bollards where the noise says so (near crossings and shops).
    if (scan('bollard') && zone(c.x, c.z, 1) > 0.7 && (g.ix(c.x) + g.iz(c.z)) % 2 === 0 && free(c.x, c.z, 0)) { put.bollard(c.x, c.z, ry); continue; }
    // (Round place Bellecour the real ones stand instead: no signs in the
    // data, those stay, and the meters when it has none.)
    if (r < 0.068 && (r < 0.022 || r >= 0.034 || world.realMeters) && inZone(c.x, c.z)) continue;
    if (r < 0.022) { if (scan('bin') && free(c.x, c.z, 6)) put.bin(c.x, c.z, ry); continue; }
    if (r < 0.034) { if (scan('meter') && free(c.x, c.z, 4)) put.meter(c.x, c.z, ry); continue; }
    if (r < 0.042) { if (scan('rack') && c.sw > 4 && free(c.x, c.z, 4)) put.rack(c.x, c.z, ry); continue; }
    if (r < 0.05) { if (scan('velov') && c.sw > 4 && free(c.x, c.z, 8)) put.velov(c.x, c.z, ry); continue; }
    if (r < 0.056) { if (scan('mupi') && c.sw > 3.6 && free(c.x, c.z, 10)) put.mupi(c.x - c.nx * 0.4, c.z - c.nz * 0.4, ry); continue; }
    if (r < 0.062) { if (scan('column') && c.sw > 4.5 && free(c.x, c.z, 10)) put.column(c.x - c.nx * 1.2, c.z - c.nz * 1.2); continue; }
    if (r < 0.068) {
      if (scan('silo') && c.sw > 3.6 && free(c.x, c.z, 8)) {
        const [tx, tz] = across(ry);
        for (const k of [-0.8, 0.8]) put.silo(c.x + tx * k, c.z + tz * k);
        take(c.x, c.z, 3);
      }
      continue;
    }
    if (r < 0.074) { if (scan('sign') && free(c.x, c.z, 5)) put.sign(c.x + c.nx * 0.3, c.z + c.nz * 0.3, ry); continue; }
  }

  // Café terraces, fruit stalls and flower buckets in front of the shops
  // that sell them, read from where each trade sits on the shopfront texture.
  const layouts = world.shopLayouts || [];
  const W = BAY_W * SHOP_BAYS;
  const lookup = (info, along) => {
    const lay = layouts[Math.floor(info.uOff * 10) % 2 ? 1 : 0];
    if (!lay) return null;
    const t = (along + info.uOff) / W, occ = Math.floor(t), u = t - occ;
    for (const e of lay) if (u >= e.u0 && u <= e.u1) return { e, occ };
    return null;
  };
  for (const b of world.blocks) {
    const sides = [
      { n: [0, -1], a0: b.x0, a1: b.x1, c: b.z0 },
      { n: [0, 1], a0: b.x0, a1: b.x1, c: b.z1 },
      { n: [-1, 0], a0: b.z0, a1: b.z1, c: b.x0 },
      { n: [1, 0], a0: b.z0, a1: b.z1, c: b.x1 },
    ];
    for (const sd of sides) {
      const [nx, nz] = sd.n;
      const tx = nz, tz = -nx; // the texture's u direction
      const done = new Set();
      // Facade point for an 'along' value (nx, nz are ±1 or 0).
      const aOf = (along) => (nx ? -nx * along : nz * along);
      for (let a = sd.a0 + 1; a < sd.a1 - 1; a += 0.5) {
        const fx = nx ? sd.c : a, fz = nx ? a : sd.c;
        const hit = lookup(b.info, fx * tx + fz * tz);
        if (!hit) continue;
        const { e, occ } = hit;
        const terrace = e.kind === 'cafe' || e.kind === 'bouchon';
        const stall = e.kind === 'grocery', flowers = e.kind === 'flowers';
        if (!terrace && !stall && !flowers) continue;
        const id = occ + ':' + e.u0;
        if (done.has(id)) continue;
        done.add(id);
        // Not every shop puts its tables or crates out: breaks the repeat.
        if (rng() > (terrace ? 0.85 : 0.55)) continue;
        // Along the width of this shop, in facade coordinates.
        const s0 = aOf((occ + e.u0) * W - b.info.uOff), s1 = aOf((occ + e.u1) * W - b.info.uOff);
        const lo = Math.max(sd.a0 + 1, Math.min(s0, s1)), hi = Math.min(sd.a1 - 1, Math.max(s0, s1));
        if (hi - lo < 1.5) continue;
        const at = (q, d) => ({ x: (nx ? sd.c : q) + nx * d, z: (nx ? q : sd.c) + nz * d });
        const face = Math.atan2(nx, nz);
        // Sidewalk depth in front of the shop.
        const mid = at((lo + hi) / 2, 1.5);
        if (g.type(mid.x, mid.z) !== T.OPEN) continue;
        const depth = dr[g.iz(mid.z) * g.w + g.ix(mid.x)] + 1.5;
        if (terrace && depth >= 5) {
          // Round bistro tables, two chairs each, sometimes parasols.
          const n = Math.max(1, Math.floor((hi - lo) / 2.4));
          const parasols = depth >= 6 && rng() < 0.6;
          const pc = new THREE.Color(rng.pick([0xf2e6cf, 0x8b1d1d, 0x2f4a35, 0xe8e0d0]));
          for (let k = 0; k < n; k++) {
            const q = lo + ((k + 0.5) * (hi - lo)) / n;
            const p = at(q, 2.3 + rng() * 0.4);
            if (!free(p.x, p.z, 0)) continue;
            add(L.table, p.x, p.z, rng() * 6.28);
            add(L.chair, p.x + tx * 0.55, p.z + tz * 0.55, face + Math.PI / 2 + (rng() - 0.5) * 0.5, { color: rng() < 0.5 ? 0 : 1 });
            add(L.chair, p.x - tx * 0.55, p.z - tz * 0.55, face - Math.PI / 2 + (rng() - 0.5) * 0.5, { color: rng() < 0.5 ? 0 : 1 });
            if (parasols && k % 2 === 0) add(L.parasol, p.x, p.z, 0, { color: pc });
            take(p.x, p.z, 0, true);
          }
        } else if ((stall || flowers) && depth >= 3.5) {
          const q = (lo + hi) / 2 + (rng() - 0.5) * 0.6;
          const p = at(q, 0.75);
          if (!free(p.x, p.z, 0)) continue;
          if (stall) {
            add(L.stall, p.x, p.z, face);
            for (let k = 0; k < 3; k++) add(L.fruit, p.x + tx * (k - 1) * 0.42, p.z + tz * (k - 1) * 0.42, face, { color: new THREE.Color(rng.pick([0xd32f2f, 0x43a047, 0xfb8c00, 0xfdd835, 0x8e24aa])) });
          } else {
            for (let k = 0; k < 4; k++) {
              const bx = p.x + tx * (k - 1.5) * 0.42 + nx * (rng() - 0.5) * 0.2, bz = p.z + tz * (k - 1.5) * 0.42 + nz * (rng() - 0.5) * 0.2;
              add(L.bucket, bx, bz, rng() * 6.28);
              add(L.bloom, bx, bz, rng() * 6.28, { color: new THREE.Color(rng.pick([0xe53935, 0xf06292, 0xfdd835, 0xffffff, 0x8e24aa, 0xff7043])) });
            }
          }
          take(p.x, p.z, 1, true);
        }
      }
    }
  }

  // The street bins of the waste collection, last (world.js
  // planSliceStreet): where the Métropole lists them.
  for (const k of skipCells) if (solids.has(k)) { const ci = k % g.w; g.set(ci, (k - ci) / g.w, T.OPEN); solids.delete(k); }
  for (const b of world.wasteBinsPlan || []) put[b.kind](b.x, b.z, b.ry, b.road);

  // ---- Meshes -------------------------------------------------------------
  // The TCL stop plate (shelters and stop poles).
  const drawTcl = (t2) => {
    t2.fillStyle = '#f4f4f2'; t2.fillRect(0, 0, 128, 160);
    t2.fillStyle = '#d0101e'; t2.fillRect(0, 0, 128, 56);
    t2.fillStyle = '#ffffff'; t2.font = 'bold italic 44px Arial, sans-serif'; t2.textAlign = 'center'; t2.fillText('TCL', 64, 44);
    t2.fillStyle = '#222'; t2.font = 'bold 22px Arial, sans-serif'; t2.fillText('ARRÊT', 64, 88);
    t2.fillStyle = '#d0101e'; for (let k = 0; k < 3; k++) t2.fillRect(14 + k * 36, 108, 28, 28);
    t2.fillStyle = '#fff'; t2.font = 'bold 15px Arial, sans-serif'; ['C3', 'C5', '27'].forEach((l, k) => t2.fillText(l, 28 + k * 36, 128));
  };
  const tclPlate = () => {
    const tc = document.createElement('canvas');
    tc.width = 128; tc.height = 160;
    drawTcl(tc.getContext('2d'));
    const plate = new THREE.CanvasTexture(tc);
    plate.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshStandardMaterial({ map: plate, roughness: 0.5 });
  };
  const iron = new THREE.MeshStandardMaterial({ color: 0x3a3530, roughness: 0.55, metalness: 0.5 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.35, metalness: 0.8 });
  const greenMetal = new THREE.MeshStandardMaterial({ color: 0x2f4a3a, roughness: 0.5, metalness: 0.4 });
  const bag = new THREE.MeshStandardMaterial({ color: 0xdfe6dc, roughness: 0.35, transparent: true, opacity: 0.55, depthWrite: false });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.8 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f0ea, roughness: 0.5 });
  const meshes = [], entries = [];
  const partsOf = new Map(); // item → its instances (one per mesh it is drawn with)
  const inst = (geo, mat, list, opts = {}) => {
    if (!list.length) return null;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      _m.compose(_p.set(it.x, (opts.y || 0) + (it.lift || 0), it.z), _q.setFromEuler(_e.set(0, it.ry, 0)), _s.set((it.k || 1) * (it.sx || 1), it.k || 1, it.k || 1));
      im.setMatrixAt(i, _m);
      const e = { x: it.x, z: it.z, im, i, high: !!opts.high, cells: it.cells, bin: !!opts.bin, it };
      entries.push(e);
      const ps = partsOf.get(it);
      if (ps) ps.push(e); else partsOf.set(it, [e]);
      if (opts.color) im.setColorAt(i, opts.color(it));
    });
    im.castShadow = opts.shadow !== false;
    im.receiveShadow = true;
    if (opts.noAO) im.userData.noAO = true;
    scene.add(im);
    meshes.push(im);
    return im;
  };

  // Bollard: the Lyon post, a ring near the top and a knob (beyond a few
  // dozen metres, the post alone: there are thousands of them).
  {
    const bollardGeo = merge([cyl(0.065, 0.075, 0.95, 0, 0.475, 0, 8), P(new THREE.TorusGeometry(0.075, 0.018, 4, 8), 0, 0.82, 0, Math.PI / 2), P(new THREE.SphereGeometry(0.075, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.95, 0)]);
    bollardGeo.userData.far = merge([cyl(0.07, 0.075, 1.02, 0, 0.51, 0, 5)]);
    // (15 cm wide: a pixel at 100 m, chunker.js)
    const im = inst(bollardGeo, iron, L.bollard);
    // (11,000 of them: cells of 384 m at least, fewer objects to walk through)
    if (im) { im.userData.cullAt = 100; im.userData.cellMin = 384; }
  }
  // Barrier sections: two posts with their knobs, the top rail, a brace
  // across, in the bollards' cast iron (stretched to each length: the posts
  // a little thinner along the rail on the short ones, thicker on the long).
  if (L.barrier.length) {
    const len = BARRIER_LEN, h = len / 2, diag = Math.hypot(len - 0.1, 0.62);
    const geo = merge([
      cyl(0.03, 0.032, 1.0, -h, 0.5, 0, 6), cyl(0.03, 0.032, 1.0, h, 0.5, 0, 6),
      P(new THREE.SphereGeometry(0.04, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), -h, 1.0, 0), P(new THREE.SphereGeometry(0.04, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2), h, 1.0, 0),
      cyl(0.02, 0.02, len, 0, 0.93, 0, 6, 0, Math.PI / 2),
      cyl(0.016, 0.016, diag, 0, 0.58, 0, 5, 0, Math.PI / 2 - Math.atan2(0.62, len - 0.1)),
    ]);
    geo.userData.far = merge([cyl(0.035, 0.035, 1.0, -h, 0.5, 0, 4), cyl(0.035, 0.035, 1.0, h, 0.5, 0, 4), box(len, 0.04, 0.04, 0, 0.93, 0)]);
    const im = inst(geo, iron, L.barrier); // (rails of 4 cm: lost beyond 90 m)
    if (im) { im.userData.cullAt = 90; im.userData.cellMin = 384; }
  }
  // Bin: post, hoop, lid ring, and the see-through bag.
  inst(merge([cyl(0.035, 0.035, 0.95, 0, 0.475, -0.24, 8), P(new THREE.TorusGeometry(0.21, 0.018, 6, 18), 0, 0.88, 0, Math.PI / 2), P(new THREE.TorusGeometry(0.21, 0.025, 6, 18), 0, 0.93, 0, Math.PI / 2)]), greenMetal, L.bin);
  inst(merge([cyl(0.2, 0.17, 0.62, 0, 0.57, 0, 12)]), bag, L.bin, { shadow: false, noAO: true });
  // Bike hoops.
  inst(merge([P(new THREE.TorusGeometry(0.38, 0.025, 6, 12, Math.PI), 0, 0.42, 0), cyl(0.025, 0.025, 0.42, -0.38, 0.21, 0, 6), cyl(0.025, 0.025, 0.42, 0.38, 0.21, 0, 6)]), steel, L.hoop);
  const bk = bikeGeos();
  inst(bk.frame, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0.3 }), L.bike, { color: (it) => it.color });
  inst(bk.tyres, rubber, L.bike);
  // Vélo'v: red and silver bikes, grey docks, a blue totem.
  inst(bk.frame, new THREE.MeshStandardMaterial({ color: 0xd32f2f, roughness: 0.45, metalness: 0.3 }), L.velov);
  inst(bk.tyres, rubber, L.velov);
  inst(merge([box(0.22, 0.95, 0.16, 0, 0.475, 0), box(0.18, 0.12, 0.05, 0, 0.82, 0.09)]), new THREE.MeshStandardMaterial({ color: 0x8a9095, roughness: 0.5, metalness: 0.5 }), L.dock);
  inst(merge([box(0.6, 2.3, 0.14, 0, 1.15, 0)]), new THREE.MeshStandardMaterial({ color: 0x1e4fa0, roughness: 0.5 }), L.totem);
  // Parking meter (the pay-and-display kind of Lyon's streets): an
  // anthracite pillar on its foot, the front with its screen, keypad, card
  // slot and the blue P, a solar panel tilted on top. The front reads the
  // texture, the rest a plain corner of it.
  if (L.meter.length) {
    const mc = document.createElement('canvas');
    mc.width = 64; mc.height = 256;
    const m2 = mc.getContext('2d');
    m2.fillStyle = '#41464b'; m2.fillRect(0, 0, 64, 256);
    for (let k = 0; k < 160; k++) { const v = 55 + Math.floor(rng() * 25); m2.fillStyle = `rgba(${v},${v + 3},${v + 6},0.4)`; m2.fillRect(rng() * 64, rng() * 256, 1 + rng() * 2, 2 + rng() * 6); }
    m2.fillStyle = '#1f5fbf'; m2.fillRect(14, 10, 36, 36);
    m2.fillStyle = '#fff'; m2.font = "bold 30px 'Helvetica Neue', Arial, sans-serif"; m2.textAlign = 'center'; m2.fillText('P', 32, 39);
    m2.fillStyle = '#5c6268'; m2.fillRect(8, 56, 48, 98);
    m2.fillStyle = '#10161a'; m2.fillRect(13, 61, 38, 26);
    m2.fillStyle = '#3b6f5a'; m2.fillRect(15, 63, 34, 22);
    m2.fillStyle = '#c9ced2'; for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) m2.fillRect(16 + c * 11, 94 + r * 11, 8, 8);
    m2.fillStyle = '#111'; m2.fillRect(18, 141, 28, 4);
    m2.fillStyle = '#e9e5da'; m2.fillRect(12, 172, 40, 24);
    m2.fillStyle = '#555'; for (let r = 0; r < 4; r++) m2.fillRect(15, 176 + r * 5, 34 - (r % 2) * 10, 2);
    m2.fillStyle = '#16191c'; m2.fillRect(18, 212, 28, 6);
    m2.fillStyle = '#3a3f44'; m2.fillRect(0, 252, 4, 4);
    const mt = new THREE.CanvasTexture(mc);
    mt.colorSpace = THREE.SRGBColorSpace;
    mt.anisotropy = 4;
    const plainM = (g3) => { const uv = g3.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.02, 0.01); return g3; };
    const front = P(new THREE.PlaneGeometry(0.3, 1.2), 0, 0.85, 0.126);
    inst(mergeUV([front, plainM(box(0.32, 1.5, 0.25, 0, 0.75, 0)), plainM(box(0.36, 0.06, 0.29, 0, 0.03, 0)), plainM(P(new THREE.BoxGeometry(0.34, 0.03, 0.3), 0, 1.53, 0.0, -0.35))]),
      new THREE.MeshStandardMaterial({ map: mt, roughness: 0.5, metalness: 0.45 }), L.meter);
    inst(merge([P(new THREE.BoxGeometry(0.3, 0.012, 0.26), 0, 1.552, 0.0, -0.35)]), new THREE.MeshStandardMaterial({ color: 0x14203a, roughness: 0.15, metalness: 0.6 }), L.meter, { shadow: false });
  }
  // The waste collection's street bins: the compost modules and the glass
  // silos (wasteBins.js), one atlas for both.
  if (L.compost.length || L.silo.length) {
    const wb = wasteBinGeometries();
    for (const kind of ['compost', 'silo']) {
      const im = inst(wb[kind], wb.material, L[kind], { bin: true });
      if (im) { im.userData.cullAt = 170; im.userData.cellMin = 384; }
    }
    const gd = inst(merge([P(new THREE.TorusGeometry(0.38, 0.03, 6, 12, Math.PI), 0, 0.5, 0), cyl(0.03, 0.03, 0.5, -0.38, 0.25, 0, 6), cyl(0.03, 0.03, 0.5, 0.38, 0.25, 0, 6)]), steel, L.guard, { bin: true });
    if (gd) { gd.userData.cullAt = 90; gd.userData.cellMin = 384; }
  }
  // Road signs: pole and the disc (two faces of one texture).
  // (a thousand of them with the no-entry signs: seen to 160 m, in cells
  // of 384 m at least, as the bollards)
  const signCull = (im, d = 160) => { if (im) { im.userData.cullAt = d; im.userData.cellMin = 384; } };
  signCull(inst(merge([cyl(0.03, 0.03, 2.4, 0, 1.2, 0, 6)]), steel, L.sign), 120);
  const st = signTex();
  for (const kind of [0, 1]) {
    const geo = new THREE.CircleGeometry(0.33, 20);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 0.5 + kind * 0.5);
    geo.translate(0, 2.15, 0.035);
    const back = geo.clone().rotateY(Math.PI);
    const of = L.sign.filter((s) => s.kind === kind || (kind === 1 && s.kind === 2));
    signCull(inst(geo, new THREE.MeshStandardMaterial({ map: st, roughness: 0.4, transparent: false }), of));
    signCull(inst(back, new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.5, metalness: 0.5 }), of), 120);
  }
  // (the plate under it, 50 x 19 cm, and its grey back)
  const bikeSigns = L.sign.filter((s) => s.kind === 2);
  if (bikeSigns.length) {
    const plate = new THREE.PlaneGeometry(0.5, 0.1875);
    plate.translate(0, 1.7, 0.035);
    signCull(inst(plate, new THREE.MeshStandardMaterial({ map: bikePlateTex(), roughness: 0.4 }), bikeSigns), 90);
    signCull(inst(plate.clone().rotateY(Math.PI), new THREE.MeshStandardMaterial({ color: 0x8a8f94, roughness: 0.5, metalness: 0.5 }), bikeSigns), 90);
  }
  // The zone and one-way signs (world/zoneEntries.js): square plates of 60
  // cm (50 for the one-way sign), the zone's end on the back of its
  // entrance sign; the plate of the delivery hours under some. Front and
  // back in one mesh, each sign's cell of the atlas given by its instance
  // colour (r: across, g: down; atlasOffset), so that all the zone signs
  // are two meshes and the plates one.
  {
    const atlasOffset = (mat) => {
      mat.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader
          .replace('#include <uv_vertex>', '#include <uv_vertex>\n#ifdef USE_INSTANCING_COLOR\nvMapUv += instanceColor.rg;\n#endif')
          // (the colour itself left white: these have no other colours)
          .replace('#include <color_vertex>', '#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )\nvColor = vec4( 1.0 );\n#endif');
      };
      mat.customProgramCacheKey = () => 'atlasOffset';
      return mat;
    };
    const zt = canvasTex(768, 512, (c) => drawZoneSigns(c));
    // (the first column: the front on the top row, the back under it)
    const faceGeo = (size, y) => {
      const front = new THREE.PlaneGeometry(size, size), back = new THREE.PlaneGeometry(size, size);
      for (const [geo, row] of [[front, 0], [back, 1]]) {
        const uv = geo.attributes.uv;
        for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 3, 1 - (row + 1 - uv.getY(i)) / 2);
        geo.translate(0, y, 0.035);
      }
      back.rotateY(Math.PI);
      return mergeUV([front, back]);
    };
    const zmat = atlasOffset(new THREE.MeshStandardMaterial({ map: zt, roughness: 0.4 }));
    const C = SIGN_CELLS;
    const col = { 3: C.ped[0], 4: C.meet[0], 5: C.one[0] };
    for (const [kinds, size] of [[[3, 4], 0.6], [[5], 0.5]]) {
      const of = L.sign.filter((s) => kinds.includes(s.kind));
      // (no shadow of their own: the pole's is enough, and fewer draws in the
      // sun's passes)
      signCull(inst(faceGeo(size, 2.6 - size / 2), zmat, of, { shadow: false, color: (s) => new THREE.Color(col[s.kind] / 3, 0, 0) }));
    }
    const plated = L.sign.filter((s) => s.plate !== undefined && s.plate >= 0);
    if (plated.length && plateWords.length) {
      // (the plates' words one under the other, each row ending in a strip
      // of the grey of their backs: the back's face maps to that strip of
      // its plate's row)
      const n = plateWords.length, pw = 512, ph = 96, grey = 16;
      const pt = canvasTex(pw, ph * n, (c) => {
        plateWords.forEach((w, i) => { c.save(); c.translate(0, i * ph); drawPlate(c, pw - grey, ph, w); c.fillStyle = '#8a8f94'; c.fillRect(pw - grey, 0, grey, ph); c.restore(); });
      });
      const front = new THREE.PlaneGeometry(0.6, 0.1125), back = new THREE.PlaneGeometry(0.6, 0.1125);
      const uf = front.attributes.uv, ub = back.attributes.uv;
      for (let k = 0; k < uf.count; k++) uf.setXY(k, uf.getX(k) * (pw - grey) / pw, 1 - (1 - uf.getY(k)) / n);
      for (let k = 0; k < ub.count; k++) ub.setXY(k, (pw - grey / 2) / pw, 1 - 0.5 / n);
      for (const geo of [front, back]) geo.translate(0, 1.92, 0.035);
      back.rotateY(Math.PI);
      const geo = mergeUV([front, back]);
      const pmat = atlasOffset(new THREE.MeshStandardMaterial({ map: pt, roughness: 0.4 }));
      signCull(inst(geo, pmat, plated, { shadow: false, color: (s) => new THREE.Color(0, -s.plate / n, 0) }), 90);
    }
  }
  // Advertising panels (lit at night) and Morris columns.
  const mupiFrame = merge([box(1.32, 1.95, 0.22, 0, 1.25, 0), box(0.5, 0.25, 0.3, 0, 0.125, 0)]);
  inst(mupiFrame, greenMetal, L.mupi);
  const colGeo = merge([cyl(0.62, 0.66, 0.5, 0, 0.25, 0, 20), cyl(0.7, 0.7, 0.12, 0, 3.05, 0, 20), P(new THREE.SphereGeometry(0.66, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), 0, 3.1, 0), P(new THREE.SphereGeometry(0.12, 8, 6), 0, 3.82, 0)]);
  inst(colGeo, greenMetal, L.column);
  const night = [];
  POSTERS.forEach((p, k) => {
    const t = posterTex(p);
    const mat = new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.15 });
    mat.userData.nightK = 0.9;
    night.push(mat);
    mat.userData.poster = k;
    const face = new THREE.PlaneGeometry(1.16, 1.74);
    const faces = mergeUV([P(face, 0, 1.27, 0.115), P(face, 0, 1.27, -0.115, 0, Math.PI)]);
    inst(faces, mat, L.mupi.filter((m) => m.poster === k));
    const wrap = new THREE.CylinderGeometry(0.6, 0.6, 2.5, 20, 1, true);
    wrap.translate(0, 1.75, 0);
    const uv = wrap.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * 3);
    t.wrapS = THREE.RepeatWrapping;
    inst(wrap, mat, L.column.filter((m) => m.poster === k));
  });
  for (const m of night) world.nightMaterials.push(m);
  // Terraces: marble-top bistro tables, rattan chairs, parasols.
  inst(merge([cyl(0.32, 0.32, 0.03, 0, 0.73, 0, 18), cyl(0.03, 0.03, 0.7, 0, 0.37, 0, 6), cyl(0.22, 0.24, 0.03, 0, 0.015, 0, 12)]), white, L.table);
  const chairGeo = merge([
    box(0.42, 0.04, 0.42, 0, 0.46, 0), box(0.42, 0.42, 0.04, 0, 0.7, -0.2), box(0.46, 0.05, 0.05, 0, 0.92, -0.21),
    cyl(0.015, 0.015, 0.46, -0.18, 0.23, 0.18, 5), cyl(0.015, 0.015, 0.46, 0.18, 0.23, 0.18, 5),
    cyl(0.015, 0.015, 0.46, -0.18, 0.23, -0.18, 5), cyl(0.015, 0.015, 0.46, 0.18, 0.23, -0.18, 5),
  ]);
  inst(chairGeo, new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.7 }), L.chair.filter((c) => c.color === 0));
  inst(chairGeo, new THREE.MeshStandardMaterial({ color: 0x9b2a2a, roughness: 0.7 }), L.chair.filter((c) => c.color === 1));
  inst(merge([cyl(0.025, 0.025, 2.3, 0, 1.15, 0, 6)]), white, L.parasol);
  inst(merge([P(new THREE.ConeGeometry(1.35, 0.45, 8, 1, true), 0, 2.35, 0), P(new THREE.CylinderGeometry(1.35, 1.35, 0.14, 8, 1, true), 0, 2.06, 0)]), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide }), L.parasol, { color: (it) => it.color });
  // Market stall with crates of fruit; flower buckets.
  inst(merge([box(1.4, 0.06, 0.6, 0, 0.78, 0, 0), box(0.05, 0.78, 0.05, -0.65, 0.39, -0.25), box(0.05, 0.78, 0.05, 0.65, 0.39, -0.25), box(0.05, 0.78, 0.05, -0.65, 0.39, 0.25), box(0.05, 0.78, 0.05, 0.65, 0.39, 0.25)]), new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.8 }), L.stall);
  const fruitGeo = [box(0.4, 0.14, 0.32, 0, 0.88, 0)];
  for (let i = 0; i < 6; i++) fruitGeo.push(P(new THREE.SphereGeometry(0.055, 8, 6), -0.13 + (i % 3) * 0.13, 0.98, -0.07 + Math.floor(i / 3) * 0.14));
  inst(merge(fruitGeo), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), L.fruit, { color: (it) => it.color });
  inst(merge([cyl(0.16, 0.13, 0.36, 0, 0.18, 0, 12)]), new THREE.MeshStandardMaterial({ color: 0xa8b0b4, roughness: 0.35, metalness: 0.7 }), L.bucket);
  const bloomGeo = [];
  for (let i = 0; i < 9; i++) bloomGeo.push(P(new THREE.SphereGeometry(0.06, 6, 5), Math.cos(i * 2.4) * 0.09 * (i % 3), 0.5 + (i % 4) * 0.05, Math.sin(i * 2.4) * 0.09 * (i % 3)));
  for (let i = 0; i < 6; i++) bloomGeo.push(cyl(0.006, 0.006, 0.3, Math.cos(i) * 0.05, 0.38, Math.sin(i) * 0.05, 4));
  inst(merge(bloomGeo), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }), L.bloom, { color: (it) => it.color });

  // Benches: wooden slats on a dark green cast-iron frame.
  const slats = [];
  for (let k = 0; k < 3; k++) slats.push(box(1.8, 0.035, 0.12, 0, 0.45, 0.16 - k * 0.15));
  for (let k = 0; k < 2; k++) slats.push(P(new THREE.BoxGeometry(1.8, 0.12, 0.035), 0, 0.62 + k * 0.16, -0.21 - k * 0.03, -0.2));
  inst(merge(slats), new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 0.75 }), L.bench);
  const legs = [];
  for (const x of [-0.75, 0.75]) { legs.push(box(0.06, 0.45, 0.5, x, 0.225, 0)); legs.push(P(new THREE.BoxGeometry(0.06, 0.45, 0.05), x, 0.65, -0.23, -0.2)); legs.push(box(0.06, 0.05, 0.4, x, 0.62, 0.05)); }
  inst(merge(legs), greenMetal, L.bench);
  // Traffic lights, as in Lyon: the pole, the main head towards the cars
  // (three lamps under round visors), a small repeater at eye level below
  // it, and the pedestrians' head (red and green figures) facing across the
  // street (local -x; its zebra is just behind the pole, local +z).
  const hood = (r, len, x, y, z, seg = 10) => P(new THREE.CylinderGeometry(r, r, len, seg, 1, true, Math.PI / 2, Math.PI), x, y, z + len / 2, Math.PI / 2);
  const rbox = (w, h, d, r, x, y, z) => P(new RoundedBoxGeometry(w, h, d, 1, r), x, y, z);
  inst(merge([cyl(0.055, 0.06, 2.9, 0, 1.45, 0, 8), rbox(0.3, 0.95, 0.24, 0.03, 0, 2.55, 0.05),
    ...[0, 1, 2].map((k) => hood(0.125, 0.17, 0, 2.84 - k * 0.3, 0.168)),
    rbox(0.13, 0.34, 0.1, 0.02, 0, 1.33, 0.1), ...[0, 1, 2].map((k) => hood(0.042, 0.06, 0, 1.43 - k * 0.1, 0.148, 8)),
    rbox(0.16, 0.5, 0.26, 0.025, -0.15, 1.8, 0), box(0.2, 0.03, 0.3, -0.16, 2.06, 0)]),
  new THREE.MeshStandardMaterial({ color: 0x2a2d2f, roughness: 0.55, metalness: 0.4, side: THREE.DoubleSide }), L.signal);
  // Each colour's lenses: the main head's and the repeater's.
  const lamp = (k) => {
    const a = new THREE.CircleGeometry(0.1, 16), b = new THREE.CircleGeometry(0.034, 12);
    a.translate(0, 2.84 - k * 0.3, 0.172); b.translate(0, 1.43 - k * 0.1, 0.152);
    return mergeGeometries([a, b]);
  };
  // Unlit lenses: the instance colour switches each lamp (the emissive of a
  // lit material would ignore it and show all three at once).
  // (red not so bright that the tone curve washes it pink)
  const lights = [[0xff1808, 1.4], [0xffa010, 2], [0x18e07a, 2.2]].map(([c, i], k) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(i) });
    return inst(lamp(k), mat, L.signal, { color: () => new THREE.Color(0, 0, 0), shadow: false });
  });
  // The pedestrians' lenses: the standing figure in red, the walking one in
  // green (one canvas, a figure on each half).
  const figTex = canvasTex(128, 64, (f2) => {
    f2.fillStyle = '#000'; f2.fillRect(0, 0, 128, 64);
    f2.fillStyle = '#fff'; f2.strokeStyle = '#fff'; f2.lineCap = 'round';
    // Standing.
    f2.beginPath(); f2.arc(32, 12, 5, 0, Math.PI * 2); f2.fill();
    f2.fillRect(26, 19, 12, 20); f2.lineWidth = 4;
    f2.beginPath(); f2.moveTo(29, 38); f2.lineTo(29, 56); f2.moveTo(35, 38); f2.lineTo(35, 56); f2.moveTo(25, 21); f2.lineTo(23, 37); f2.moveTo(39, 21); f2.lineTo(41, 37); f2.stroke();
    // Walking.
    f2.beginPath(); f2.arc(98, 12, 5, 0, Math.PI * 2); f2.fill();
    f2.lineWidth = 7; f2.beginPath(); f2.moveTo(97, 20); f2.lineTo(94, 37); f2.stroke();
    f2.lineWidth = 4; f2.beginPath(); f2.moveTo(94, 36); f2.lineTo(86, 56); f2.moveTo(94, 36); f2.lineTo(103, 46); f2.lineTo(104, 57);
    f2.moveTo(97, 22); f2.lineTo(88, 32); f2.moveTo(97, 22); f2.lineTo(106, 31); f2.stroke();
  });
  const pedLights = [[0xff2010, 1.92, 0, 1.4], [0x20f080, 1.68, 0.5, 2]].map(([c, y, u0, i]) => {
    const geo = P(new THREE.PlaneGeometry(0.17, 0.17), -0.234, y, 0, 0, -Math.PI / 2);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setX(i, u0 + uv.getX(i) * 0.5);
    return inst(geo, new THREE.MeshBasicMaterial({ map: figTex, color: new THREE.Color(c).multiplyScalar(i) }), L.signal, { color: () => new THREE.Color(0, 0, 0), shadow: false });
  });
  // Bus shelters: posts, roof and bench in grey metal, glass back and side,
  // a lit advertising panel at one end, the stop's pole with the TCL plate.
  if (L.shelter.length) {
    const metal = new THREE.MeshStandardMaterial({ color: 0x5c6166, roughness: 0.4, metalness: 0.6 });
    const sp = [];
    for (const x of [-1.9, 1.9]) for (const z of [-0.6, 0.5]) sp.push(box(0.07, 2.4, 0.07, x, 1.2, z));
    sp.push(box(4.1, 0.08, 1.5, 0, 2.44, -0.05), box(4.1, 0.16, 0.06, 0, 2.36, 0.68));
    sp.push(box(1.7, 0.05, 0.36, 0.2, 0.47, -0.38), box(0.05, 0.45, 0.3, -0.55, 0.23, -0.4), box(0.05, 0.45, 0.3, 0.95, 0.23, -0.4));
    sp.push(cyl(0.035, 0.035, 2.8, 2.35, 1.4, 0.45, 8));
    inst(merge(sp), metal, L.shelter);
    const glassM = new THREE.MeshStandardMaterial({ color: 0xcfe1e6, roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false });
    inst(merge([box(3.7, 2.0, 0.02, 0, 1.25, -0.6), box(0.02, 2.0, 1.0, 1.9, 1.25, -0.05)]), glassM, L.shelter, { shadow: false });
    inst(merge([box(0.16, 1.8, 1.25, -1.95, 1.25, -0.05)]), metal, L.shelter);
    // The panel's two posters (the same lit poster materials as the panels).
    const adFace = new THREE.PlaneGeometry(1.1, 1.62);
    const adFaces = mergeUV([P(adFace.clone(), -1.95 + 0.085, 1.25, -0.05, 0, Math.PI / 2), P(adFace.clone(), -1.95 - 0.085, 1.25, -0.05, 0, -Math.PI / 2)]);
    for (const mat of night) inst(adFaces, mat, L.shelter.filter((sh) => sh.poster === mat.userData.poster));
    const plateGeo = new THREE.BoxGeometry(0.46, 0.58, 0.04);
    plateGeo.translate(2.35, 2.55, 0.45);
    inst(plateGeo, tclPlate(), L.shelter);
    // People wait on the bench (systems/peds.js sits them down).
    // (s.seat: given up when a car takes the shelter down, systems/debris.js)
    world.benches = (world.benches || []).concat(L.shelter.map((s) => (s.seat = { x: s.x - 0.38 * Math.sin(s.ry) + 0.2 * Math.cos(s.ry), z: s.z - 0.38 * Math.cos(s.ry) - 0.2 * Math.sin(s.ry), ry: s.ry, shelter: s })));
  }
  // A stop's pole alone (the TCL plate across the pavement, for the buses
  // coming) and a taxi rank's (the blue TAXIS sign): one material for both,
  // the TCL plate, the TAXIS sign and the pole's grey on one canvas.
  if (L.stop.length || L.taxi.length) {
    const tc = document.createElement('canvas');
    tc.width = 256; tc.height = 160;
    const t2 = tc.getContext('2d');
    drawTcl(t2);
    t2.save(); t2.translate(128, 0);
    t2.fillStyle = '#f2f2f0'; t2.fillRect(0, 0, 128, 128);
    t2.fillStyle = '#1d4f9c'; t2.fillRect(5, 5, 118, 118);
    t2.fillStyle = '#ffffff'; t2.font = 'bold 34px Arial, sans-serif'; t2.textAlign = 'center'; t2.textBaseline = 'middle'; t2.fillText('TAXIS', 64, 52);
    t2.fillRect(30, 80, 68, 6); t2.font = 'bold 16px Arial, sans-serif'; t2.fillText('STATION', 64, 102);
    t2.fillStyle = '#80868b'; t2.fillRect(0, 128, 128, 32);
    t2.restore();
    const tx = new THREE.CanvasTexture(tc);
    tx.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.45, metalness: 0.35 });
    const uvs = (g3, f) => { const uv = g3.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, ...f(uv.getX(i), uv.getY(i))); return g3; };
    const pole = () => uvs(mergeUV([P(new THREE.CylinderGeometry(0.037, 0.037, 2.8, 8), 0, 1.4, 0), P(new THREE.CylinderGeometry(0.06, 0.06, 0.08, 8), 0, 0.04, 0)]), () => [0.75, 0.1]);
    const plate = uvs(P(new THREE.BoxGeometry(0.04, 0.58, 0.46), 0, 2.55, 0.25), (u, v) => [u * 0.5, v]);
    const panel = uvs(P(new THREE.BoxGeometry(0.03, 0.55, 0.55), 0, 2.42, 0.1), (u, v) => [0.5 + u * 0.5, 0.2 + v * 0.8]);
    inst(mergeUV([pole(), plate]), mat, L.stop);
    inst(mergeUV([pole(), panel]), mat, L.taxi);
  }
  // Video surveillance: the anthracite mast (base plate, hatch, cap) and
  // the camera heads, each a collar round the shaft, an arm out and a white
  // housing under which hangs the smoked dome of the turning camera.
  if (L.camMast.length || L.camLampHead.length || L.camWallHead.length) {
    const anth = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.5, metalness: 0.55 });
    inst(merge([box(0.32, 0.02, 0.32, 0, 0.01, 0), cyl(0.065, 0.095, 5.5, 0, 2.77, 0, 12), box(0.1, 0.32, 0.02, 0, 0.7, 0.082), cyl(0.075, 0.07, 0.06, 0, 5.55, 0, 12)]), anth, L.camMast);
    // (r < 0: a bracket plate against a wall.)
    const head = (r) => merge([r < 0 ? box(0.14, 0.2, 0.02, 0, 0, 0.01) : cyl(r + 0.018, r + 0.018, 0.14, 0, 0, 0, 14), box(0.05, 0.05, 0.4, 0, 0, Math.max(0, r) + 0.2), cyl(0.035, 0.035, 0.08, 0, -0.06, Math.max(0, r) + 0.4, 8),
      cyl(0.105, 0.11, 0.1, 0, -0.15, Math.max(0, r) + 0.4, 18), P(new THREE.TorusGeometry(0.108, 0.01, 4, 18), 0, -0.2, Math.max(0, r) + 0.4, Math.PI / 2)]);
    const dome = P(new THREE.SphereGeometry(0.095, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0, -0.2, 0);
    const housing = new THREE.MeshStandardMaterial({ color: 0xe9eae6, roughness: 0.35, metalness: 0.1 });
    const smoke = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.08, metalness: 0.2 });
    const domeAt = (r) => { const d = dome.clone(); d.translate(0, 0, Math.max(0, r) + 0.4); return merge([d]); };
    // On the mast: the collar just under the cap; on a candelabra: under
    // the lantern's neck, round the shaft.
    inst(head(0.072), housing, L.camHead, { y: 5.42, shadow: false });
    inst(domeAt(0.072), smoke, L.camHead, { y: 5.42, shadow: false });
    inst(head(0.115), housing, L.camLampHead, { y: 4.05, shadow: false, high: true });
    inst(domeAt(0.115), smoke, L.camLampHead, { y: 4.05, shadow: false, high: true });
    inst(head(-1), housing, L.camWallHead, { shadow: false, high: true });
    inst(domeAt(-1), smoke, L.camWallHead, { shadow: false, high: true });
  }
  // Dry riser inlet: a red steel box on a grey pedestal, its door lettered
  // and showing the two inlets behind a small window.
  if (L.riser.length) {
    const rc = document.createElement('canvas');
    rc.width = 128; rc.height = 128;
    const r2 = rc.getContext('2d');
    r2.fillStyle = '#b3201d'; r2.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 220; k++) { const v = rng(); r2.fillStyle = v < 0.5 ? 'rgba(90,10,10,0.18)' : 'rgba(230,120,110,0.12)'; r2.fillRect(rng() * 128, rng() * 128, 1 + rng() * 3, 1 + rng() * 5); }
    r2.strokeStyle = '#7d1311'; r2.lineWidth = 3; r2.strokeRect(6, 6, 116, 116);
    r2.fillStyle = '#f4f1ea'; r2.textAlign = 'center'; r2.font = "bold 17px 'Helvetica Neue', Arial, sans-serif";
    r2.fillText('COLONNE', 64, 30); r2.fillText('SÈCHE', 64, 50);
    r2.fillStyle = '#26282a'; r2.fillRect(22, 62, 84, 44);
    r2.fillStyle = '#8f9497'; for (const cx of [44, 84]) { r2.beginPath(); r2.arc(cx, 84, 13, 0, Math.PI * 2); r2.fill(); }
    r2.fillStyle = '#3a3d40'; for (const cx of [44, 84]) { r2.beginPath(); r2.arc(cx, 84, 7, 0, Math.PI * 2); r2.fill(); }
    r2.fillStyle = '#d8d4ca'; r2.fillRect(108, 58, 5, 18);
    const rt = new THREE.CanvasTexture(rc);
    rt.colorSpace = THREE.SRGBColorSpace;
    rt.anisotropy = 4;
    const plainUV = (g3) => { const uv = g3.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5, 0.97); return g3; };
    const front = P(new THREE.PlaneGeometry(0.5, 0.5), 0, 0.88, 0.141);
    inst(mergeUV([front, plainUV(box(0.54, 0.54, 0.28, 0, 0.88, 0)), plainUV(box(0.58, 0.035, 0.32, 0, 1.165, 0))]), new THREE.MeshStandardMaterial({ map: rt, roughness: 0.5, metalness: 0.35 }), L.riser);
    inst(merge([box(0.3, 0.62, 0.2, 0, 0.31, -0.02), box(0.42, 0.03, 0.3, 0, 0.015, -0.02)]), new THREE.MeshStandardMaterial({ color: 0x6d7072, roughness: 0.6, metalness: 0.4 }), L.riser);
  }
  // Measuring station on a lamp post: a grey box on two straps, a short
  // antenna on top.
  inst(merge([box(0.2, 0.3, 0.12, 0, 3.0, 0.19), cyl(0.142, 0.142, 0.03, 0, 2.9, 0, 12), cyl(0.14, 0.14, 0.03, 0, 3.1, 0, 12), cyl(0.008, 0.008, 0.18, 0.06, 3.24, 0.19, 5)]),
    new THREE.MeshStandardMaterial({ color: 0x9a9d9a, roughness: 0.55, metalness: 0.35 }), L.counter, { shadow: false, high: true });
  // Fire hydrant: the red pillar with its cap and outlets (too low for a
  // shadow worth a draw call).
  if (L.hydrant.length) {
    inst(merge([cyl(0.13, 0.15, 0.08, 0, 0.04, 0, 14), cyl(0.095, 0.1, 0.62, 0, 0.39, 0, 14), cyl(0.11, 0.11, 0.05, 0, 0.7, 0, 14),
      P(new THREE.SphereGeometry(0.1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.72, 0), cyl(0.035, 0.045, 0.08, 0, 0.84, 0, 6),
      cyl(0.045, 0.045, 0.14, 0, 0.5, 0.1, 10, Math.PI / 2), cyl(0.06, 0.06, 0.03, 0, 0.5, 0.18, 10, Math.PI / 2),
      cyl(0.03, 0.03, 0.1, 0.1, 0.55, 0, 8, 0, Math.PI / 2), cyl(0.03, 0.03, 0.1, -0.1, 0.55, 0, 8, 0, Math.PI / 2)]),
    new THREE.MeshStandardMaterial({ color: 0xb81c1a, roughness: 0.45, metalness: 0.25 }), L.hydrant, { shadow: false });
  }
  // Telecom cabinet: a grey metal box on a plinth, its doors to the road,
  // weathered and stickered (lid and plinth read a plain corner of the
  // texture: one mesh).
  if (L.cabinet.length) {
    const cc = document.createElement('canvas');
    cc.width = 128; cc.height = 160;
    const c2 = cc.getContext('2d');
    c2.fillStyle = '#a6a497'; c2.fillRect(0, 0, 128, 160);
    for (let k = 0; k < 500; k++) { const v = 140 + Math.floor(rng() * 40); c2.fillStyle = `rgba(${v},${v},${v - 8},0.35)`; c2.fillRect(rng() * 128, rng() * 160, 1 + rng() * 2, 2 + rng() * 10); }
    c2.fillStyle = 'rgba(70,60,45,0.25)'; for (let k = 0; k < 14; k++) c2.fillRect(rng() * 128, 110 + rng() * 40, 2 + rng() * 6, 50);
    c2.strokeStyle = '#55554e'; c2.lineWidth = 2; c2.strokeRect(8, 8, 54, 144); c2.strokeRect(66, 8, 54, 144);
    c2.fillStyle = '#3d3d38'; c2.fillRect(56, 70, 3, 14); c2.fillRect(70, 70, 3, 14);
    const tags = ['#e8e4d8', '#d8322e', '#2b6cb0', '#f2c230', '#1f1f1f'];
    for (let k = 0; k < 5; k++) { c2.fillStyle = tags[Math.floor(rng() * tags.length)]; c2.save(); c2.translate(12 + rng() * 90, 20 + rng() * 100); c2.rotate((rng() - 0.5) * 0.5); c2.fillRect(0, 0, 10 + rng() * 18, 7 + rng() * 12); c2.restore(); }
    c2.fillStyle = '#7c7b72'; c2.fillRect(0, 0, 6, 6);
    const ct = new THREE.CanvasTexture(cc);
    ct.colorSpace = THREE.SRGBColorSpace;
    const body = P(new THREE.BoxGeometry(1.0, 1.25, 0.42), 0, 0.72, 0);
    const plain = [box(1.06, 0.05, 0.48, 0, 1.37, 0), box(0.96, 0.1, 0.38, 0, 0.05, 0)].map((g3) => {
      const uv = g3.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.015, 0.985);
      return g3;
    });
    inst(mergeUV([body, ...plain]), new THREE.MeshStandardMaterial({ map: ct, roughness: 0.7, metalness: 0.25 }), L.cabinet);
  }
  // Stone blocks barring cars (the benches' stone, or paler concrete).
  inst(graniteUV(P(new RoundedBoxGeometry(1.0, 0.5, 0.5, 2, 0.03), 0, 0.25, 0)), graniteMaterial(), L.block, { color: (it) => new THREE.Color(it.concrete ? 0xe4e2dc : 0xf2efe8) });
  // Book box: a wooden cabinet on a post, books on shelves behind its
  // glass door, a sloping zinc roof (sides, post and roof read plain
  // patches of the texture: one mesh).
  if (L.books.length) {
    const bt = canvasTex(256, 256, (b2) => {
      b2.fillStyle = '#6e4a2c'; b2.fillRect(0, 0, 256, 256);
      b2.fillStyle = '#3f4a44'; b2.fillRect(192, 64, 64, 64);
      // The door: frame, label, shelves of books behind the glass.
      b2.fillStyle = '#5a3a22'; b2.fillRect(0, 0, 160, 256);
      b2.fillStyle = '#2f4a3a'; b2.fillRect(10, 10, 140, 30);
      b2.fillStyle = '#f2efe6'; b2.font = 'bold 15px Arial, sans-serif'; b2.textAlign = 'center'; b2.textBaseline = 'middle'; b2.fillText('BOÎTE À LIVRES', 80, 26);
      b2.fillStyle = '#2a2018'; b2.fillRect(12, 48, 136, 198);
      for (let r = 0; r < 4; r++) {
        const y1 = 48 + (r + 1) * 49.5;
        let x = 14;
        while (x < 144) {
          const w = 5 + rng() * 9, h = 30 + rng() * 14;
          if (rng() < 0.12) { x += w; continue; }
          b2.fillStyle = `hsl(${Math.floor(rng() * 360)},${30 + rng() * 40}%,${25 + rng() * 40}%)`;
          b2.fillRect(x, y1 - 4 - h, Math.min(w, 146 - x), h);
          x += w + 0.5;
        }
        b2.fillStyle = '#6e4a2c'; b2.fillRect(12, y1 - 4, 136, 4);
      }
      // The glass's reflection.
      const gr = b2.createLinearGradient(12, 48, 148, 246);
      gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.04)'); gr.addColorStop(1, 'rgba(255,255,255,0.12)');
      b2.fillStyle = gr; b2.fillRect(12, 48, 136, 198);
      b2.fillStyle = '#c9b48a'; b2.fillRect(140, 140, 5, 22);
    });
    const patch = (g3, u, v) => { const uv = g3.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, u, v); return g3; };
    const front = P(new THREE.PlaneGeometry(0.66, 1.0), 0, 1.25, 0.211);
    { const uv = front.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (160 / 256)); }
    inst(mergeUV([front, patch(box(0.12, 0.75, 0.12, 0, 0.375, 0), 0.9, 0.1), patch(box(0.7, 1.04, 0.42, 0, 1.27, 0), 0.9, 0.1),
      patch(P(new THREE.BoxGeometry(0.82, 0.05, 0.56), 0, 1.83, 0.02, 0.1), 0.875, 0.625)]),
    new THREE.MeshStandardMaterial({ map: bt, roughness: 0.6 }), L.books);
  }
  // Public toilets: a rounded grey-green cabin with a sliding door.
  inst(merge([box(2.4, 2.3, 1.6, 0, 1.15, 0), cyl(0.8, 0.8, 2.3, -1.2, 1.15, 0, 16), cyl(0.8, 0.8, 2.3, 1.2, 1.15, 0, 16), box(3.9, 0.1, 1.8, 0, 2.35, 0)]), new THREE.MeshStandardMaterial({ color: 0x5f6e66, roughness: 0.5, metalness: 0.3 }), L.toilet);
  inst(merge([box(0.95, 1.95, 0.03, 0.3, 0.98, 0.81)]), new THREE.MeshStandardMaterial({ color: 0xb7bcb8, roughness: 0.35, metalness: 0.6 }), L.toilet);
  // Drinking fountains: a cast-iron column over a little basin.
  inst(merge([cyl(0.12, 0.16, 1.0, 0, 0.5, 0, 12), P(new THREE.SphereGeometry(0.14, 12, 8), 0, 1.05, 0), cyl(0.3, 0.26, 0.12, 0, 0.06, 0, 16), box(0.04, 0.04, 0.16, 0, 0.82, 0.12)]), new THREE.MeshStandardMaterial({ color: 0x23402f, roughness: 0.45, metalness: 0.5 }), L.fountain);

  // Zebras and stop lines for the crossings off the main avenues (those get
  // theirs with the road markings) and for the real ones.
  const avenues = (world.roadRects || []).filter((r) => Math.min(r.x1 - r.x0, r.z1 - r.z0) >= 8);
  const stripes = [];
  const cover = world.paintCover;
  for (const c of crossings) {
    const mx = (c.ax + c.bx) / 2, mz = (c.az + c.bz) / 2;
    if (!c.real && avenues.some((r) => mx >= r.x0 && mx <= r.x1 && mz >= r.z0 && mz <= r.z1)) continue;
    // The photographed paint (roadPaint.js) has this crossing's zebra:
    // the game does not paint its own over it.
    if (cover && cover.near(c.ax + c.nx * (c.k + c.w / 2), c.az + c.nz * (c.k + c.w / 2), 2)) continue;
    const ry = Math.atan2(c.dx, c.dz);
    for (let a = c.k + 0.6; a + 0.5 < c.k + c.w - 0.4; a += 1.1) {
      stripes.push({ x: c.ax + c.nx * (a + 0.25), z: c.az + c.nz * (a + 0.25), ry, sx: 0.5, sz: 3.8 });
    }
    // Stop line across the right-hand half, behind the zebra (on a street
    // round Bellecour, across its lanes going the cars' way).
    const half = Math.min(c.w / 2, 5);
    const lx = c.ax - c.dx * 2.9, lz = c.az - c.dz * 2.9;
    const span = stopSpan(world, lx + c.nx * (c.k + c.w / 2), lz + c.nz * (c.k + c.w / 2), c.dx, c.dz);
    if (span && span.length) {
      const m = (span[0] + span[1]) / 2, alongX = Math.abs(c.dx) > Math.abs(c.dz);
      stripes.push({ x: alongX ? lx : m, z: alongX ? m : lz, ry, sx: span[1] - span[0] - 0.6, sz: 0.4 });
    } else if (!span) stripes.push({ x: lx + c.nx * (c.k + half / 2), z: lz + c.nz * (c.k + half / 2), ry, sx: half - 0.3, sz: 0.4 });
  }
  if (stripes.length) {
    const r2 = makeRng(77), cv = document.createElement('canvas');
    cv.width = cv.height = 128;
    const x2 = cv.getContext('2d');
    x2.fillStyle = '#f4f3ee'; x2.fillRect(0, 0, 128, 128);
    for (let k = 0; k < 1100; k++) { const v = 140 + Math.floor(r2() * 100); x2.fillStyle = `rgb(${v},${v},${v - 4})`; x2.fillRect(r2() * 128, r2() * 128, 1 + r2() * 3, 1 + r2() * 2); }
    const worn = new THREE.CanvasTexture(cv);
    worn.colorSpace = THREE.SRGBColorSpace;
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ map: worn, color: 0xd2d2cc, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const im = new THREE.InstancedMesh(geo, mat, stripes.length);
    stripes.forEach((st, i) => {
      _m.compose(_p.set(st.x, 0.018, st.z), _q.setFromEuler(_e.set(0, st.ry, 0)), _s.set(st.sx, 1, st.sz));
      im.setMatrixAt(i, _m);
    });
    im.receiveShadow = true;
    im.userData.noAO = true;
    scene.add(im);
    meshes.push(im);
  }

  // Signal phases: the two directions of a crossing alternate (red 26 s,
  // green 22 s, amber 4 s).
  // State of a signal at a time: 0 red, 1 amber, 2 green.
  const SIG_CYC = 52;
  const signalAt = (s, time) => {
    const u = ((((time % SIG_CYC) + SIG_CYC) % SIG_CYC) + s.phase * 26 + (s.off || 0)) % SIG_CYC;
    return u < 22 ? 2 : u < 26 ? 1 : 0;
  };
  const off = new THREE.Color(0.022, 0.022, 0.022), on = new THREE.Color(1, 1, 1);
  let lastPhase = -1, sigTime = 0;
  const updateSignals = (time) => {
    sigTime = time;
    if (!L.signal.length || !lights[0]) return;
    const ph = Math.floor(time);
    if (ph === lastPhase) return;
    lastPhase = ph;
    L.signal.forEach((s, i) => {
      const st = signalAt(s, time);
      for (let k = 0; k < 3; k++) lights[k].setColorAt(i, k === st ? on : off);
      // The walking figure while the cars have red, but for its last 12 s.
      const u = ((((time % SIG_CYC) + SIG_CYC) % SIG_CYC) + s.phase * 26 + (s.off || 0)) % SIG_CYC, walk = u >= 26 && u < SIG_CYC - 12;
      pedLights[0].setColorAt(i, walk ? off : on);
      pedLights[1].setColorAt(i, walk ? on : off);
    });
    for (const im of lights.concat(pedLights)) im.instanceColor.needsUpdate = true;
  };
  updateSignals(0);

  // What a car can send flying (systems/debris.js): light items, with the
  // height of their middle (cy) and their instances.
  const knockables = Object.entries(KNOCK).flatMap(([kind, cy]) => (L[kind] || []).filter((it) => partsOf.has(it)).map((it) => ({ x: it.x, z: it.z, ry: it.ry || 0, kind, cy, parts: partsOf.get(it), down: false, src: it })));
  const knockOf = new Map(knockables.map((k) => [k.src, k]));
  return {
    meshes,
    items: L,
    // The surveillance cameras (systems/cctv.js), each with the instances
    // of its heads (parts: { im, i }) to tilt one shot down.
    cams: cams.map((c) => ({ ...c, parts: c.heads.flatMap((h) => partsOf.get(h) || []) })),
    update(time) { updateSignals(time); },
    crossings,
    shelters: L.shelter.concat(L.stop),
    // The street bins of the waste collection ({ x, z, r }).
    bins,
    binStats() { return { compost: L.compost.length, silo: L.silo.length, guard: L.guard.length, road: L.compost.concat(L.silo).filter((b) => b.road).length, cleared: binsCleared, moves: binMoves }; },
    // What a traffic light shows now (drivers obey it): 0 red, 1 amber, 2 green.
    // (one knocked down shows nothing: green, as far as drivers care)
    signalState(i) { return L.signal[i].down ? 2 : signalAt(L.signal[i], sigTime); },
    // Seconds before that light changes.
    signalLeft(i) {
      const s = L.signal[i], u = ((((sigTime % SIG_CYC) + SIG_CYC) % SIG_CYC) + s.phase * 26 + (s.off || 0)) % SIG_CYC;
      return u < 22 ? 22 - u : u < 26 ? 26 - u : SIG_CYC - u;
    },
    counts: Object.fromEntries(Object.entries(L).map(([k, v]) => [k, v.length])),
    knockables,
    // The cells only knockable items made solid: the physics engine leaves
    // them out of its walls and gives each item its own shape instead
    // (systems/debris.js), so that a car brushing the cell does not hit a
    // metre-wide block round a post.
    looseCells() {
      const knock = new Set();
      for (const kind of Object.keys(KNOCK)) for (const it of L[kind] || []) { knock.add(key(g.ix(it.x), g.iz(it.z))); for (const c of it.cells || []) knock.add(c); }
      for (const [kind, list] of Object.entries(L)) if (!(kind in KNOCK)) for (const it of list) knock.delete(key(g.ix(it.x), g.iz(it.z)));
      for (const k of knock) if (!solids.has(k)) knock.delete(k);
      return knock;
    },
    // Hide an item that was knocked over (its spot no longer blocks), or put it back.
    setDown(item, down) {
      if (item.down === down) return;
      item.down = down;
      if (item.src) item.src.down = down;
      const zero = new THREE.Matrix4();
      for (const e of item.parts) {
        // (hidden in place, shrunk to nothing: the instance stays in its
        // render cell and the chunker copies it there, chunker.js, instead
        // of cutting the whole mesh again)
        if (down) { e.m0 = new THREE.Matrix4(); e.im.getMatrixAt(e.i, e.m0); e.im.setMatrixAt(e.i, zero.makeScale(0, 0, 0).copyPosition(e.m0)); }
        else if (e.m0) e.im.setMatrixAt(e.i, e.m0);
        e.im.instanceMatrix.needsUpdate = true;
      }
      const ix = g.ix(item.x), iz = g.iz(item.z), k = key(ix, iz);
      // (a bin: every cell of its box, back to what it was)
      const cells = item.src && item.src.cells;
      if (cells) {
        for (const c of cells) {
          const ci = c % g.w, cj = (c - ci) / g.w, was = solidWas.get(c);
          if (down && solids.has(c)) { g.set(ci, cj, was); solids.delete(c); }
          else if (!down && !solids.has(c) && g.cells[c] === was) { g.set(ci, cj, T.OBST); solids.add(c); }
        }
        return;
      }
      if (down && solids.has(k)) { g.set(ix, iz, T.OPEN); solids.delete(k); item.solid = true; }
      else if (!down && item.solid && g.type(item.x, item.z) === T.OPEN) { g.set(ix, iz, T.OBST); solids.add(k); item.solid = false; }
    },
    // A door placed later (interiors) clears the furniture in front of it.
    // A door's way out comes before a street bin: the bins with a solid
    // cell on (x, z) or round it go (interiors.js, burglary.js, before
    // they judge a door's exit).
    clearBinsAt(x, z) {
      const i0 = g.ix(x), j0 = g.iz(z);
      for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
        const b = binCells.get(key(i, j));
        if (b && solids.has(key(i, j))) this.clearAround(b.x, b.z, 0.05, true);
      }
    },
    // (binsOnly: only the street bins of the waste collection and their
    // guards, by any door of the town: a building's, a bank's)
    clearAround(x, z, r = 3, binsOnly = false) {
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (const e of entries) {
        // (Not what hangs overhead: cameras, a measuring box on its post.)
        if (e.high || (binsOnly && !e.bin) || (e.x - x) ** 2 + (e.z - z) ** 2 > r * r) continue;
        if (e.bin) binsCleared++;
        // (a bin's guard hoop goes with it)
        for (const ge of (e.it && e.it.guard && partsOf.get(e.it.guard)) || []) { ge.im.setMatrixAt(ge.i, zero); ge.im.instanceMatrix.needsUpdate = true; }
        // (gone for the physics too: no wall of its own left standing there)
        const kn = knockOf.get(e.it);
        if (kn) kn.off = true;
        e.im.setMatrixAt(e.i, zero);
        e.im.instanceMatrix.needsUpdate = true;
        for (const k of e.cells || [key(g.ix(e.x), g.iz(e.z))]) {
          if (!solids.has(k)) continue;
          const ci = k % g.w;
          g.set(ci, (k - ci) / g.w, solidWas.get(k) ?? T.OPEN); solids.delete(k);
        }
      }
    },
  };
}
