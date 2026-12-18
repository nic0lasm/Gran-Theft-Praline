// The holes of the photographed blocks: where the photomesh has no wall.
//
// The aircraft did not see every side of every building: where a tall
// building rises over a low neighbour or a narrow courtyard, the photomesh
// can be open there, onto the sky or the inside of the building (the south
// side of the tall building at the corner of place de la Croix-Rousse). The
// game raises its own walls over the cut of each building (roofs.js
// emitSurveyWalls: the sides of its real roof, blind party walls over a
// lower neighbour) but hides them where the block is photographed. Here each
// of those walls (dump-upper.cjs) is looked through, from 1.5 m out to 1.5 m
// in, every 25 cm along it and 50 cm up: a stretch whose columns mostly see
// no photographed surface is a hole. They go to the plan (`holes`, game
// frame: building, x0, z0, x1, z1); the game keeps its wall drawn there at
// any distance (sliceBlocks.js holeSplit). The blind walls on which the
// models' night windows (found in the street pictures) stand go to the plan
// too (`windowed`): fronts after all (sliceBlocks.js windowedWall).
//
// Each model is looked through as the game shows it. On a block with a
// sharp model (`-pres`), a building with a sharp wall is photographed at any
// distance: a stretch open in the sharp model whole is a hole at any
// distance; open only without the parts it shows from afar (`-loin`,
// `-toits-loin`), a hole up close only (plan `near` 1, filled on the
// block's second slot). A building without one is the game's up close: its
// holes are those of the sharp model whole. Other blocks: the far model.
//
// With --curtains <folder>, the walls painted from the view from above only
// (near upright, their picture stretched down them as streaks) are no wall
// either: they leave the models in front of the holes they open, written to
// that folder (README "Curtains").
//
//   node dump-upper.cjs --out upper-walls.json
//   node holes.mjs --walls upper-walls.json --models <photos/<version>> [--only plateau-,vieux-012] [--write 1]
//       [--curtains <folder> --stretch 40 --sky 1.0 --minh 1.5]
//
// Frames: the models are in tools/city's (x - 166.55, z - 36.35 in the
// game's), real heights; the game's walls are level, the relief of the
// slopes added when drawn (relief.json), the blocks moved by their plan `y`
// (or down by RELIEF.lift, unbent, on the slopes).

import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, prune } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const here = path.dirname(new URL(import.meta.url).pathname);
const world = path.join(here, '..', '..', 'web', 'src', 'world');
const PLAN = path.join(world, 'sliceBaked.json');
const plan = JSON.parse(fs.readFileSync(PLAN, 'utf8'));
const MODELS = path.resolve(args.models);
const only = (args.only || '').split(','); // (prefixes, or whole names, separated by commas)
const mine = (id) => only.some((o) => id.startsWith(o));
const OFF = [166.55, 36.35];
const OUT = 1.5, IN = 6, DU = 0.25, DY = 0.5;
const MIN_H = Number(args.minh || 3); // (lower walls are the sides of the roofs: the photomesh rounds them off)
const MIN_A = 3; // (m²: smaller holes are left)
const MISS = Number(args.miss || 0.5); // (a column is open when more than this share of it sees nothing)
const MIN_W = Number(args.minw || 0.5); // (narrower open stretches are left: seams)
const PAD = 0.3; // (a hole's stretch reaches this much past its open columns)
// --curtains <folder>: the walls only the view from above saw (near upright, fewer than STRETCH
// pixels of picture a square metre: the street views give some 200) are no wall either; they are
// taken out of the models in front of the holes they leave, and in front of the walls the game
// draws itself at any distance, and the models are written to that folder.
const CURTAINS = args.curtains ? path.resolve(args.curtains) : null;
const STRETCH = Number(args.stretch || 25), UPRIGHT = 0.35;
const SKY = Number(args.sky || 0.5); // (the sky is looked for this far out of the wall)
const WHOLE = 0.5, GAP = 2; // (curtains: share of a wall open that opens it whole; gaps closed, m)

// The relief of the slopes (web/src/world/relief.js).
const R = JSON.parse(fs.readFileSync(path.join(world, 'relief.json'), 'utf8'));
const RH = (() => {
  const b = Buffer.from(R.cm, 'base64'), f = new Float32Array(R.nx * R.nz);
  for (let i = 0; i < f.length; i++) f[i] = (b[2 * i] | (b[2 * i + 1] << 8)) / 100;
  return f;
})();
const LIFT = R.y0 + R.w / 2;
function reliefAt(x, z) {
  const gx = (x - R.x0) / R.step, gz = (z - R.z0) / R.step, i = Math.floor(gx), j = Math.floor(gz);
  if (i < 0 || j < 0 || i >= R.nx - 1 || j >= R.nz - 1) return 0;
  const fx = gx - i, fz = gz - j, k = j * R.nx + i;
  const a = RH[k] + (RH[k + 1] - RH[k]) * fx, c = RH[k + R.nx] + (RH[k + R.nx + 1] - RH[k + R.nx]) * fx;
  return a + (c - a) * fz;
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });

// The triangles of a model, game frame, level; in 2 m cells of x, z.
async function load(file, steep, by, skip) {
  const doc = await io.read(file);
  doc.setLogger({ debug() {}, info() {}, warn() {}, error() {} });
  await doc.transform(dequantize());
  const T = [], W = [], C = []; // (C: the curtains, [prim, first index, triangle])
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const M = node.getWorldMatrix();
    const win = mesh.getName() === 'fenetres';
    for (const p of mesh.listPrimitives()) {
      const name = p.getMaterial()?.getName() || '';
      if (!win && (name.startsWith('fenetres') || skip(name))) continue;
      const P = p.getAttribute('POSITION').getArray(), I = p.getIndices().getArray();
      const w = (v) => {
        const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2];
        const gx = M[0] * x + M[4] * y + M[8] * z + M[12] - OFF[0], gz = M[2] * x + M[6] * y + M[10] * z + M[14] - OFF[1];
        const wy = M[1] * x + M[5] * y + M[9] * z + M[13];
        return [gx, steep ? wy - LIFT - reliefAt(gx, gz) : wy + by, gz];
      };
      // (the windows found in the pictures: the middle of each quad)
      if (win) {
        for (let t = 0; t < I.length; t += 6) {
          const q = [I[t], I[t + 1], I[t + 2], I[t + 3], I[t + 4], I[t + 5]].map(w);
          let lo = 0, hi = 0;
          for (let a = 1; a < 6; a++) { if (q[a][1] < q[lo][1]) lo = a; if (q[a][1] > q[hi][1]) hi = a; }
          W.push([(q[lo][0] + q[hi][0]) / 2, (q[lo][1] + q[hi][1]) / 2, (q[lo][2] + q[hi][2]) / 2]);
        }
      } else {
        // (the picture's size: the KTX2 header's pixelWidth, pixelHeight)
        const tex = CURTAINS && p.getMaterial()?.getBaseColorTexture(), UV = p.getAttribute('TEXCOORD_0');
        let PW = 0, PH = 0;
        if (tex && UV && !/-(1|fronts|facades)$/.test(name)) {
          const img = tex.getImage(), dv = new DataView(img.buffer, img.byteOffset, img.byteLength);
          PW = dv.getUint32(20, true); PH = dv.getUint32(24, true);
        }
        const uv = PW ? UV.getArray() : null;
        for (let t = 0; t < I.length; t += 3) {
          const tri = [w(I[t]), w(I[t + 1]), w(I[t + 2])];
          if (uv) {
            const [a, b, c] = tri;
            const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
            const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
            const A = Math.hypot(cx, cy, cz) / 2;
            if (A > 1e-4 && Math.abs(cy) / (2 * A) < UPRIGHT) {
              const s = [I[t], I[t + 1], I[t + 2]].map((k) => [uv[2 * k] * PW, uv[2 * k + 1] * PH]);
              const px = Math.abs((s[1][0] - s[0][0]) * (s[2][1] - s[0][1]) - (s[2][0] - s[0][0]) * (s[1][1] - s[0][1])) / 2;
              if (px / A < STRETCH) { C.push([p, t, tri]); continue; }
            }
          }
          T.push(tri);
        }
      }
    }
  }
  const cells = new Map();
  T.forEach((t, k) => {
    const xs = t.map((v) => v[0]), zs = t.map((v) => v[2]);
    for (let i = Math.floor(Math.min(...xs) / 2); i <= Math.floor(Math.max(...xs) / 2); i++) {
      for (let j = Math.floor(Math.min(...zs) / 2); j <= Math.floor(Math.max(...zs) / 2); j++) {
        const key = i * 100003 + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(k);
      }
    }
  });
  return { T, W, C, cells, doc, file };
}

// Does the segment from o along d (length 1) hit a triangle of the model?
// (first: the distance to the nearest hit, Infinity when none)
// (upright: only near upright triangles count, the walls, not the roofs a level line of sight
// meets further in where a roof comes down to its eaves)
function hits(m, o, d, len, first = false, upright = false) {
  let best = Infinity;
  const seen = new Set();
  const flat = Math.hypot(d[0], d[2]) * len;
  for (let s = 0; s <= flat + 1e-6; s += 1) {
    const x = o[0] + d[0] * s * len / (flat || 1), z = o[2] + d[2] * s * len / (flat || 1);
    for (const k of m.cells.get(Math.floor(x / 2) * 100003 + Math.floor(z / 2)) || []) {
      if (seen.has(k)) continue;
      seen.add(k);
      const [a, b, c] = m.T[k];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
      const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det, tv = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
      const u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) * inv;
      if (u < 0 || u > 1) continue;
      const q = [tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]];
      const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) * inv;
      if (v < 0 || u + v > 1) continue;
      const t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv;
      if (t >= 0 && t <= len) {
        if (upright) {
          const ny = e1[2] * e2[0] - e1[0] * e2[2], nl = Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], ny, e1[0] * e2[1] - e1[1] * e2[0]);
          if (Math.abs(ny) > 0.6 * nl) continue;
        }
        if (!first) return true;
        best = Math.min(best, t);
      }
    }
  }
  return first ? best : false;
}

// The open columns of a wall in a model: [u, open] along its line.
function columns(m, wall) {
  const [nx, nz] = wall.n, l = Math.hypot(nx, nz) || 1, n = [nx / l, 0, nz / l], tx = n[2], tz = -n[0];
  const P = wall.poly;
  const us = P.map((v) => v[0] * tx + v[2] * tz), lo = Math.min(...us), hi = Math.max(...us);
  const d0 = P[0][0] * n[0] + P[0][2] * n[2];
  const cols = [];
  for (let u = lo + DU / 2; u < hi; u += DU) {
    // (the polygon's span of height at u)
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], ua = us[i], ub = us[(i + 1) % P.length];
      if ((ua - u) * (ub - u) > 0 || ua === ub) continue;
      const y = a[1] + ((b[1] - a[1]) * (u - ua)) / (ub - ua);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (!(y1 - y0 >= MIN_H)) { cols.push([u, false, 0]); continue; }
    let miss = 0, all = 0;
    for (let y = y0 + DY / 2; y < y1; y += DY) {
      const x = tx * u + n[0] * d0, z = tz * u + n[2] * d0;
      const o = [x + n[0] * OUT, y, z + n[2] * OUT];
      all++;
      // Open: nothing on the line of sight through the wall, the sky above
      // the point just out of it (a wall inside a photographed neighbour,
      // higher in the photograph than in the survey, is covered), and the
      // building's photographed roof above the point just in (not a wall
      // standing higher than the photograph).
      if (hits(m, o, [-n[0], 0, -n[2]], OUT + IN, false, !!CURTAINS)) continue;
      if (hits(m, [x + n[0] * SKY, y, z + n[2] * SKY], [0, 1, 0], 300)) continue;
      // (the roof over the point just in is the building's own, as high as
      // the wall: not the roof of a gallery or a porch in front of a front
      // the photograph has further back)
      const up = hits(m, [x - n[0] * 1, y, z - n[2] * 1], [0, 1, 0], 300, true);
      if (!Number.isFinite(up) || y + up < y1 - 1.5) continue;
      miss++;
    }
    cols.push([u, miss / all > MISS, y1 - y0]);
  }
  return { cols, tx, tz, n, d0 };
}

// Buildings with a wall the street pictures make sharp (as loinroofs.mjs).
const sharp = new Set();
for (const w of plan.walls) if (w[6] === 1) sharp.add(w[0]);
for (const p of plan.painted || []) sharp.add(p[0]);

const walls = JSON.parse(fs.readFileSync(path.resolve(args.walls), 'utf8')).walls;
const byName = new Map();
for (const w of walls) {
  if (!byName.has(w.name)) byName.set(w.name, []);
  byName.get(w.name).push(w);
}
// The windows the pictures show on a wall (within 1.5 m of its plane, over
// its stretch and its height), per 100 m².
function windows(m, wall) {
  const [nx, nz] = wall.n, l = Math.hypot(nx, nz) || 1, n = [nx / l, nz / l], tx = n[1], tz = -n[0];
  const P = wall.poly, us = P.map((v) => v[0] * tx + v[2] * tz), ys = P.map((v) => v[1]);
  const lo = Math.min(...us), hi = Math.max(...us), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const d0 = P[0][0] * n[0] + P[0][2] * n[1];
  let k = 0;
  for (const [x, y, z] of m.W) {
    if (Math.abs(x * n[0] + z * n[1] - d0) > 1.5 || y < y0 || y > y1) continue;
    const u = x * tx + z * tz;
    if (u >= lo && u <= hi) k++;
  }
  // (the area: the polygon's, along u and up)
  let a = 0;
  for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; a += us[i] * ys[j] - us[j] * ys[i]; }
  return { k, area: Math.abs(a) / 2 };
}

const holes = (plan.holes || []).filter((h) => !plan.blocks.some((b) => mine(b.id) && b.buildings.includes(h[0])));
// The blind walls on which the pictures show windows: fronts after all
// (plan `windowed`; the tower over its podium on place de la Croix-Rousse).
const windowed = (plan.windowed || []).filter((h) => !plan.blocks.some((b) => mine(b.id) && b.buildings.includes(h[0])));
const WIN_K = 4, WIN_D = 2.5; // (at least, and per 100 m²)
let found = 0, area = 0, curtains = 0;
for (const b of plan.blocks) {
  if (!mine(b.id)) continue;
  const ws = b.buildings.flatMap((n) => byName.get(n) || []);
  if (!ws.length) continue;
  const steep = reliefAt((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2) > 0.5;
  // The block as the game shows it near and far: the sharp model without
  // its parts shown from afar only (the buildings with a sharp wall stay
  // photographed up close, the others are the game's), the sharp model
  // whole (between ~50 m and PRES_DROP) and the far model.
  const far = path.join(MODELS, `${b.id}.glb`), pres = path.join(MODELS, `${b.id}-pres.glb`);
  const farM = fs.existsSync(far) ? await load(far, steep, b.y || 0, () => false) : null;
  const sharpB = b.pres && fs.existsSync(pres);
  const presNear = sharpB ? await load(pres, steep, b.y || 0, (name) => name.endsWith('-loin')) : null;
  const presAll = sharpB ? await load(pres, steep, b.y || 0, () => false) : null;
  if (!farM && !presAll) continue;
  let here = 0;
  const spans = []; // (this block's holes: line, stretch along it, heights)
  for (const w of ws) {
    if (w.blind) {
      const m = presAll || farM;
      const { k, area: wa } = windows(m, w);
      if (k >= WIN_K && (100 * k) / wa >= WIN_D) {
        const us = w.poly.map((v) => [v[0], v[2]]);
        const [nx, nz] = w.n, l = Math.hypot(nx, nz) || 1, tx = nz / l, tz = -nx / l;
        const sorted = us.map((q) => [q[0] * tx + q[1] * tz, q]).sort((a, b) => a[0] - b[0]);
        const r = (v) => Math.round(v * 100) / 100;
        windowed.push([w.name, r(sorted[0][1][0]), r(sorted[0][1][1]), r(sorted.at(-1)[1][0]), r(sorted.at(-1)[1][1])]);
        if (args.verbose) console.log(`  ${w.name} blind with ${k} windows (${((100 * k) / wa).toFixed(1)} per 100 m²): a front`);
      }
    }
    // Per column: 0 closed, 1 open at any distance, 2 open up close only
    // (in the sharp model without its parts shown from afar, which cover it).
    let kinds;
    if (!sharpB) kinds = columns(farM, w).cols.map((c) => (c[1] ? 1 : 0));
    else if (!sharp.has(w.name)) kinds = columns(presAll, w).cols.map((c) => (c[1] ? 1 : 0));
    else {
      const all = columns(presAll, w).cols;
      kinds = columns(presNear, w).cols.map((c, k) => (!c[1] ? 0 : all[k][1] ? 1 : 2));
    }
    const { cols, tx, tz, n, d0 } = columns(farM || presAll, w);
    // (curtains: a wall mostly open is open whole, the curtain's few holding
    // strips with it; and so are the short gaps between two open stretches)
    if (CURTAINS) {
      const tall = cols.map((c) => c[2] >= MIN_H);
      const nTall = tall.filter(Boolean).length, nOpen = kinds.filter((k, i) => k && tall[i]).length;
      if (nTall && nOpen >= WHOLE * nTall) {
        const kind = kinds.filter(Boolean).sort((a, b) => a - b)[0];
        kinds = kinds.map((k, i) => (tall[i] ? k || kind : k));
      }
      for (let i = 0; i < kinds.length;) {
        if (kinds[i]) { i++; continue; }
        let e = i;
        while (e < kinds.length && !kinds[e]) e++;
        if (i > 0 && e < kinds.length && (e - i) * DU <= GAP) for (let k = i; k < e; k++) kinds[k] = Math.min(kinds[i - 1], kinds[e]);
        i = e;
      }
    }
    // Open stretches of one kind, MIN_W wide and MIN_A m² at least.
    for (let k = 0; k < cols.length;) {
      const kind = kinds[k];
      if (!kind) { k++; continue; }
      let e = k, a = 0;
      while (e < cols.length && kinds[e] === kind) { a += cols[e][2] * DU; e++; }
      const u0 = cols[k][0] - DU / 2, u1 = cols[e - 1][0] + DU / 2;
      if (u1 - u0 >= MIN_W && a >= MIN_A) {
        const p = (u) => [Math.round((tx * u + n[0] * d0) * 100) / 100, Math.round((tz * u + n[2] * d0) * 100) / 100];
        holes.push(kind === 2 ? [w.name, ...p(u0 - PAD), ...p(u1 + PAD), 1] : [w.name, ...p(u0 - PAD), ...p(u1 + PAD)]);
        const ys = w.poly.map((v) => v[1]);
        spans.push({ n, d0, tx, tz, u0: u0 - PAD, u1: u1 + PAD, y0: Math.min(...ys), y1: Math.max(...ys) });
        here++; area += a;
        if (args.verbose) console.log(`  ${w.name} ${w.blind ? 'blind' : 'wall'} n ${w.n} ${(u1 - u0).toFixed(1)} m wide, ${(a / (u1 - u0)).toFixed(1)} m high, at ${p(u0)} .. ${p(u1)}${kind === 2 ? ', up close only' : ''}`);
      }
      k = e;
    }
  }
  if (here) console.log(`${b.id}: ${here} holes`);
  found += here;
  // The curtains in front of the holes leave the models: within REACH of the wall's line (either
  // side: they hang out of it, or stand just in), over its stretch and its heights.
  if (CURTAINS) {
    const REACH = 2.5;
    for (const m of [farM, presAll]) {
      if (!m || !m.C.length) continue;
      const gone = new Map(); // prim -> Set of first indices
      for (const [prim, t, tri] of m.C) {
        const cx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3, cy = (tri[0][1] + tri[1][1] + tri[2][1]) / 3, cz = (tri[0][2] + tri[1][2] + tri[2][2]) / 3;
        const hit = spans.some((h) => {
          const d = cx * h.n[0] + cz * h.n[2] - h.d0, u = cx * h.tx + cz * h.tz;
          return Math.abs(d) <= REACH && u >= h.u0 && u <= h.u1 && cy >= h.y0 - 1.5 && cy <= h.y1 + 1.5;
        });
        if (!hit) continue;
        if (!gone.has(prim)) gone.set(prim, new Set());
        gone.get(prim).add(t);
      }
      if (!gone.size) continue;
      let k = 0;
      for (const [prim, ts] of gone) {
        const I = prim.getIndices().getArray(), keep = [];
        for (let t = 0; t < I.length; t += 3) if (!ts.has(t)) keep.push(I[t], I[t + 1], I[t + 2]);
        k += ts.size;
        const A = prim.getAttribute('POSITION').getCount() > 65535 ? Uint32Array : Uint16Array;
        if (keep.length) prim.getIndices().setArray(new A(keep));
        else prim.dispose();
      }
      await m.doc.transform(prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
      fs.mkdirSync(CURTAINS, { recursive: true });
      fs.writeFileSync(path.join(CURTAINS, path.basename(m.file)), await io.writeBinary(m.doc));
      curtains += k;
      if (args.verbose) console.log(`  ${path.basename(m.file)}: ${k} curtain triangles out`);
    }
  }
}
console.log(`${found} holes, ${area.toFixed(0)} m² of wall; ${windowed.length} blind walls with windows${CURTAINS ? `; ${curtains} curtain triangles out` : ''}`);
if (args.write) {
  plan.holes = holes;
  plan.windowed = windowed;
  const out = args.out ? path.resolve(args.out) : PLAN;
  fs.writeFileSync(out, JSON.stringify(plan));
  console.log(`-> ${out} (${holes.length} holes)`);
}
