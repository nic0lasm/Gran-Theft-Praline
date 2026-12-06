// Bakes the fronts of place Bellecour from the photomesh and lays them on
// the fronts of the game's square.
//
//   (cd web && npx vite --port 5173)          # the game's dev server
//   node dump-slice.cjs                       # the game's buildings (with the square's boxes)
//   node fronts.cjs --tiles <photomesh tiles around Bellecour> --zone <lyon-reel/bellecour>
//                   [--out out/bellecour] [--plan <bellecourBaked.json>] [--only E,S] [--previews <dir>]
//   node pack.mjs --in out/bellecour --out ../../assets/geo/processed/bellecour
//
// The game's square is the real one's size but not in its place, and its
// blocks are its own, so the real fronts cannot be cut out where they
// stand. Each real side of the square (fronts.json) is found in the survey
// (the 2018 roof facets of the zone: the first wall a ray from the square
// meets), photographed square on by blocks.js like a block of the slice,
// from the top of the ground floor up, and then laid on the matching
// stretch of the game's front (fronts.json `pieces`): along the front, a
// piece of the real one at its real size (at most a tenth wider or
// narrower); across, as far out of the game's wall as it stands out of the
// real one; up, the real eaves on the game's (the east and west fronts are
// 21.2 m high in the game, a little lower or higher in Lyon). The south
// buildings of the game take their real eaves (heights in the plan). Above
// the game's eaves the picture stops: the game's cornice covers the edge
// and its roofs stay.
//
// The game keeps its own painted fronts behind the pictures (they stand a
// few centimetres out of them), so whatever the photomesh lacks shows the
// game's front rather than a hole. One GLB per stretch of the game's front
// (block), each with the picture of its side; windows as for the slice.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');
const sharp = require('sharp');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const HERE = __dirname;
const REPO = path.resolve(HERE, '../..');
const TILES = path.resolve(args.tiles || path.join(REPO, 'assets/geo/processed/photomesh/bellecour/tiles'));
const ZONE = path.resolve(args.zone || path.join(REPO, 'assets/geo/lyon-reel/bellecour'));
const OUT = path.resolve(args.out || path.join(HERE, 'out/bellecour'));
const PLAN = path.resolve(args.plan || path.join(REPO, 'web/src/world/bellecourBaked.json'));
const WALLS = path.resolve(args.walls || path.join(HERE, 'slice-walls.json'));
const THREE_DIR = path.join(REPO, 'web/node_modules/three');
const CFG = JSON.parse(fs.readFileSync(path.join(HERE, 'fronts.json'), 'utf8'));
const GROUND_H = 4.2; // web/src/world/textures.js

// (treeTop: the plane trees in front of the square's fronts reach their
// eaves, so whatever stands out of the wall is laid on it all the way up)
const P0 = {
  maxJump: 4, overlap: 0.12, smooth: 2, planeTol: 0.35, planeR: 10, clutterY: 0, flat: 0, recess: 1.5, step: 0.2, error: 0.03,
  px: 0.07, pxTop: 0.1, front: 2.5, back: 12, margin: 1.5, keep: 1.5, treeCut: 0.7, treeTop: 30,
  chroma: 0.5, jpeg: 0.85,
  cover: 0.6, clarity: 0.35, sharpen: 0.7, target: [166, 158, 146],
};
const SEG = 15; // street walls cut every SEG m (the poor test is per wall)
const CUT = 0.25; // the pictures stop that far above the game's eaves (under its cornice)…
const RAIL = 1.6; // …but for what stands on the wall line (balustrades, parapets), up to that

// ---- The real fronts ------------------------------------------------------

const sq = CFG.square;
const axis = (name) => {
  const neg = name.startsWith('-'), v = sq[name.replace('-', '')];
  return neg ? [-v[0], -v[1]] : v;
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];

const facets = JSON.parse(fs.readFileSync(path.join(ZONE, 'batiments.json'), 'utf8'));
const mntInfo = JSON.parse(fs.readFileSync(path.join(ZONE, 'mnt.json'), 'utf8'));
const mntBuf = fs.readFileSync(path.join(ZONE, 'mnt.f32'));
const mnt = new Float32Array(mntBuf.buffer, mntBuf.byteOffset, mntBuf.byteLength / 4);
const groundAt = ([x, z]) => {
  const i = Math.floor((x - mntInfo.x0) / mntInfo.step), j = Math.floor((z - mntInfo.z0) / mntInfo.step);
  return mnt[Math.max(0, Math.min(mntInfo.nz - 1, j)) * mntInfo.nx + Math.max(0, Math.min(mntInfo.nx - 1, i))];
};
const edges = [];
facets.forEach((f, fi) => f.ring.forEach((p, i) => edges.push([p, f.ring[(i + 1) % f.ring.length], fi])));

// The first facet wall a ray meets: distance and facet.
function cast(o, d) {
  let best = Infinity, who = -1;
  for (const [p, q, fi] of edges) {
    const ex = q[0] - p[0], ez = q[1] - p[1];
    const det = d[0] * -ez + ex * d[1];
    if (Math.abs(det) < 1e-9) continue;
    const wx = p[0] - o[0], wz = p[1] - o[1];
    const t = (wx * -ez + ex * wz) / det, s = (d[0] * wz - d[1] * wx) / det;
    if (t > 0 && t < best && s >= 0 && s <= 1) { best = t; who = fi; }
  }
  return who < 0 ? null : { t: best, f: facets[who] };
}

// One stretch of real front: its line (fitted to where the rays from the
// square meet the walls: s(a) = alpha + beta a out of the middle), its
// eaves along it and the ground in front.
function realRun(S, a0, a1) {
  const out = axis(S.out), al = axis(S.along), C = sq.C;
  const hits = [];
  for (let a = a0; a <= a1 + 1e-6; a += 1) {
    const o = add(add(C, al, a), out, S.from);
    const h = cast(o, out);
    if (h && h.t < 60) hits.push({ a, s: S.from + h.t, f: h.f });
  }
  // Least squares, then again without what stands more than 1.5 m off.
  const fit = (hs) => {
    const n = hs.length, ma = hs.reduce((t, h) => t + h.a, 0) / n, ms = hs.reduce((t, h) => t + h.s, 0) / n;
    let sab = 0, saa = 0;
    for (const h of hs) { sab += (h.a - ma) * (h.s - ms); saa += (h.a - ma) ** 2; }
    const beta = saa ? sab / saa : 0;
    return { alpha: ms - beta * ma, beta };
  };
  // (first about the median: a building standing forward is no wall line)
  const sm = median(hits.map((h) => h.s));
  let L = fit(hits.filter((h) => Math.abs(h.s - sm) < 6));
  const keep = hits.filter((h) => Math.abs(h.s - (L.alpha + L.beta * h.a)) < 1.5);
  L = fit(keep);
  const at = (a) => add(add(C, al, a), out, L.alpha + L.beta * a);
  const lam = Math.hypot(1, L.beta);
  const t = [(al[0] + out[0] * L.beta) / lam, (al[1] + out[1] * L.beta) / lam];
  // Facing the square: perpendicular to t, against `out`.
  let n = [-t[1], t[0]];
  if (dot(n, out) > 0) n = [-n[0], -n[1]];
  const ground = median(keep.map((h) => groundAt(add(at(h.a), n, 3))));
  const eaves = keep.map((h) => ({ a: h.a, y: h.f.y1 - ground }));
  return { a0, a1, at, t, n, lam, L0: at(0), ground, eaves, hits: keep.length, of: hits.length, out };
}

function median(a) {
  const s = [...a].sort((p, q) => p - q);
  return s.length ? s[s.length >> 1] : 0;
}

// Ear clipping of a simple ring ([x, z] points) into triangles.
function triangulate(ring) {
  const pts = ring.slice();
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; }
  if (area < 0) pts.reverse();
  const cross = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const inside = (p, a, b, c) => cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
  const out = [];
  let guard = 0;
  while (pts.length > 3 && guard++ < 10000) {
    let cut = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
      if (cross(a, b, c) <= 1e-9) continue;
      if (pts.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      out.push([a, b, c]);
      pts.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (pts.length === 3) out.push([pts[0], pts[1], pts[2]]);
  return out;
}

// The block blocks.js bakes for one side: its runs as street walls (cut
// every SEG m), the roof facets behind them as its footprint.
function sideBlock(id, S, runs) {
  const walls = [], counts = [], tops = [];
  for (const R of runs) {
    const n = Math.max(1, Math.ceil((R.a1 - R.a0) / SEG));
    for (let k = 0; k < n; k++) {
      const p = R.at(R.a0 + ((R.a1 - R.a0) * k) / n), q = R.at(R.a0 + ((R.a1 - R.a0) * (k + 1)) / n);
      walls.push([p[0], p[1], q[0], q[1], R.n[0], R.n[1]]);
    }
    counts.push(n);
    for (const f of facets) {
      const ok = f.ring.every((p) => {
        const r = [p[0] - R.L0[0], p[1] - R.L0[1]];
        const a = dot(r, R.t) / R.lam, back = -dot(r, R.n);
        return a > R.a0 - 3 && a < R.a1 + 3 && back > -1 && back < 40;
      });
      if (ok) tops.push(...triangulate(f.ring));
    }
  }
  return { id, tops, walls, counts };
}

function viewsOf(runs, P) {
  const D = 40;
  return runs.map((R, k) => {
    const p = R.at(R.a0), q = R.at(R.a1);
    const cx = (p[0] + q[0]) / 2, cz = (p[1] + q[1]) / 2;
    const top = R.ground + Math.max(...R.eaves.map((e) => e.y)) + 3;
    const y0 = P.minY - 0.6, y1 = top;
    const w = Math.hypot(q[0] - p[0], q[1] - p[1]) + 2 * P.margin, h = y1 - y0;
    return { name: `R${k}`, fwd: [-R.n[0], 0, -R.n[1]], up: [0, 1, 0], origin: [cx + R.n[0] * D, (y0 + y1) / 2, cz + R.n[1] * D],
      w, h, near: D - P.front, far: D + P.back, pw: Math.round(w / P.px), ph: Math.round(h / P.px), side: true, wallD: D };
  });
}

// ---- Tiles, server, page ----------------------------------------------------

let leaves = null;
function tilesAround(x0, x1, z0, z1) {
  if (!leaves) {
    leaves = [];
    const walk = (n) => {
      if (!n.children?.length && n.content && n.geometricError < 1) {
        const b = n.boundingVolume.box;
        leaves.push([b[0] - b[3], b[0] + b[3], -b[1] - b[7], -b[1] + b[7], '/tiles/' + n.content.uri]);
      }
      n.children?.forEach(walk);
    };
    walk(JSON.parse(fs.readFileSync(path.join(TILES, 'tileset.json'), 'utf8')).root);
  }
  return leaves.filter((l) => l[1] >= x0 && l[0] <= x1 && l[3] >= z0 && l[2] <= z1).map((l) => l[4]);
}

function serve() {
  const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let file = null;
    if (url.startsWith('/three/')) file = path.join(THREE_DIR, url.slice(7));
    else if (url.startsWith('/tiles/')) file = path.join(TILES, url.slice(7));
    else file = path.join(HERE, url.slice(1));
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// ---- GLB in and out -----------------------------------------------------------

function readGlb(buf) {
  const jlen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jlen).toString('utf8'));
  const bin = buf.subarray(20 + jlen + 8);
  const acc = (i) => {
    const a = json.accessors[i], v = json.bufferViews[a.bufferView];
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array }[a.componentType];
    const b = bin.subarray(v.byteOffset, v.byteOffset + v.byteLength);
    return new T(b.buffer.slice(b.byteOffset, b.byteOffset + a.count * comps * T.BYTES_PER_ELEMENT));
  };
  const out = {};
  for (const m of json.meshes) {
    const pr = m.primitives[0];
    out[m.name === 'fenetres' ? 'win' : 'wall'] = {
      pos: acc(pr.attributes.POSITION), nor: pr.attributes.NORMAL != null ? acc(pr.attributes.NORMAL) : null,
      uv: pr.attributes.TEXCOORD_0 != null ? acc(pr.attributes.TEXCOORD_0) : null,
      col: pr.attributes.COLOR_0 != null ? acc(pr.attributes.COLOR_0) : null, idx: acc(pr.indices),
    };
  }
  const iv = json.bufferViews[json.images[0].bufferView];
  out.jpeg = Buffer.from(bin.subarray(iv.byteOffset, iv.byteOffset + iv.byteLength));
  return out;
}

function writeGlb(name, wall, win, jpeg) {
  const n = wall.pos.length / 3, nw = win.pos.length / 3;
  const I = n > 65535 ? new Uint32Array(wall.idx) : new Uint16Array(wall.idx);
  const WI = nw > 65535 ? new Uint32Array(win.idx) : new Uint16Array(win.idx);
  const parts = [new Float32Array(wall.pos), new Float32Array(wall.nor), new Float32Array(wall.uv), I, new Uint8Array(jpeg)];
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
    asset: { version: '2.0', generator: 'tools/landmarks/fronts.cjs' },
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
      { bufferView: 0, componentType: 5126, count: n, type: 'VEC3', ...range(wall.pos) },
      { bufferView: 1, componentType: 5126, count: n, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: n, type: 'VEC2' },
      { bufferView: 3, componentType: n > 65535 ? 5125 : 5123, count: I.length, type: 'SCALAR' },
      { bufferView: 5, componentType: 5126, count: nw, type: 'VEC3', ...(nw ? range(win.pos) : {}) },
      { bufferView: 6, componentType: 5126, count: nw, type: 'VEC4' },
      { bufferView: 7, componentType: nw > 65535 ? 5125 : 5123, count: WI.length, type: 'SCALAR' },
    ].slice(0, nw ? 7 : 4),
    bufferViews: views,
    buffers: [{ byteLength: off }],
  };
  const text = Buffer.from(JSON.stringify(json));
  const jlen = Math.ceil(text.length / 4) * 4;
  const out = Buffer.alloc(12 + 8 + jlen + 8 + off);
  out.writeUInt32LE(0x46546c67, 0); out.writeUInt32LE(2, 4); out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(jlen, 12); out.writeUInt32LE(0x4e4f534a, 16);
  out.fill(0x20, 20, 20 + jlen);
  text.copy(out, 20);
  const b0 = 20 + jlen;
  out.writeUInt32LE(off, b0); out.writeUInt32LE(0x004e4942, b0 + 4);
  parts.forEach((a, k) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).copy(out, b0 + 8 + views[k].byteOffset));
  return out;
}

// ---- From the real front to the game's ------------------------------------------

// The game's front buildings of a side (boxes of dump-slice.cjs) along it:
// [a0, a1, h].
function gameFront(S, boxes) {
  const G = S.game;
  const face = (b) => (G.axis === 'z'
    ? (G.n[0] < 0 ? b.x0 : b.x1)
    : (G.n[1] < 0 ? b.z0 : b.z1));
  return boxes.filter((b) => Math.abs(face(b) - G.plane) < 0.2)
    .map((b) => (G.axis === 'z' ? [b.z0, b.z1, b.h, b.unit] : [b.x0, b.x1, b.h, b.unit]))
    .sort((p, q) => p[0] - q[0]);
}

// Sutherland–Hodgman of a polygon of vertices (objects with .v, a function
// value) against f(v) <= c; new vertices interpolate every attribute.
function clip(poly, f, c, lerp) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const fa = f(a), fb = f(b), ia = fa <= c, ib = fb <= c;
    if (ia) out.push(a);
    if (ia !== ib) out.push(lerp(a, b, (c - fa) / (fb - fa)));
  }
  return out;
}

// Lays the baked side (real frame) on the game's blocks of that side.
function layOut(S, runs, raw, blds) {
  const G = S.game, gt = G.axis === 'z' ? [0, 1] : [1, 0], gn = G.n;
  const handed = (t, n) => Math.sign(t[0] * n[1] - t[1] * n[0]);
  const runOf = (a) => runs.reduce((best, R) => (a >= R.a0 - 6 && a <= R.a1 + 6 && (!best || Math.abs(a - (R.a0 + R.a1) / 2) < Math.abs(a - (best.a0 + best.a1) / 2)) ? R : best), null);
  const blocks = new Map();
  for (const pc of S.pieces) {
    const R = runOf((pc.real[0] + pc.real[1]) / 2);
    if (handed(R.t, R.n) !== handed(gt, gn)) throw new Error(`side ${S.id}: the real and the game's fronts turn opposite ways`);
    const [g0, g1] = pc.game, [r0, r1] = pc.real, s = (g1 - g0) / (r1 - r0);
    if (Math.abs(s - 1) > 0.11) console.log(`  warning: piece ${pc.block} ${g0}…${g1} stretched ×${s.toFixed(2)}`);
    // Real place of a point: along (a, the square's axis) and out of the
    // real wall line (o, towards the square).
    const real = (x, z) => { const r = [x - R.L0[0], z - R.L0[1]]; return { a: dot(r, R.t) / R.lam, o: dot(r, R.n) }; };
    const eave = median(R.eaves.filter((e) => e.a >= r0 && e.a <= r1).map((e) => e.y));
    // The game's buildings under the piece, with the height of their eaves:
    // the south ones take the real ones, the units keep theirs and the
    // picture is scaled to them.
    const under = blds.filter(([b0, b1]) => Math.min(b1, g1) - Math.max(b0, g0) > 0.5);
    const unit = S.unitH != null;
    const k = unit ? (S.unitH - GROUND_H) / (eave - GROUND_H) : 1;
    if (!blocks.has(pc.block)) blocks.set(pc.block, { id: pc.block, side: S.id, pieces: [], pos: [], nor: [], uv: [], idx: [], wpos: [], wcol: [], widx: [], lo: Infinity, hi: -Infinity });
    const B = blocks.get(pc.block);
    B.lo = Math.min(B.lo, g0); B.hi = Math.max(B.hi, g1);
    // How far out of the game's wall the picture is pushed, so that the
    // game's painted front behind it never shows through the stone (only
    // through what the photomesh lacks): the wall of the piece a little out
    // of the game's line.
    const os = [];
    for (let i = 0; i < raw.wall.pos.length; i += 3) {
      const q = real(raw.wall.pos[i], raw.wall.pos[i + 2]), y = raw.wall.pos[i + 1] - R.ground;
      if (q.a >= r0 && q.a <= r1 && y > GROUND_H + 1 && y < eave - 1) os.push(q.o);
    }
    os.sort((p, q) => p - q);
    const push = Math.max(0, Math.min(1, 0.06 - (os.length ? os[Math.floor(os.length * 0.1)] : 0)));
    const toGame = (x, y, z) => {
      const q = real(x, z), ag = g0 + (q.a - r0) * s, o = q.o + push;
      const yy = GROUND_H + (y - R.ground - GROUND_H) * k;
      return G.axis === 'z' ? [G.plane + gn[0] * o, yy, ag] : [ag, yy, G.plane + gn[1] * o];
    };
    const normal = (nx, ny, nz) => {
      const ta = (nx * R.t[0] + nz * R.t[1]) / s, na = nx * R.n[0] + nz * R.n[1], ya = ny / k;
      const v = [gt[0] * ta + gn[0] * na, ya, gt[1] * ta + gn[1] * na], l = Math.hypot(...v) || 1;
      return v.map((c) => c / l);
    };
    // Each game building under the piece: the stretch of the piece over it,
    // cut at its eaves.
    for (const [b0, b1, bh] of under) {
      const ga = Math.max(b0, g0), gb = Math.min(b1, g1);
      const ra = r0 + (ga - g0) / s, rb = r0 + (gb - g0) / s;
      const top = (unit ? S.unitH : bh) + CUT;
      B.pieces.push({ a0: +ga.toFixed(2), a1: +gb.toFixed(2), real: [+ra.toFixed(1), +rb.toFixed(1)], push: +push.toFixed(2) });
      const W = raw.wall, base = new Map();
      const V = (i) => ({ x: W.pos[i * 3], y: W.pos[i * 3 + 1], z: W.pos[i * 3 + 2], nx: W.nor[i * 3], ny: W.nor[i * 3 + 1], nz: W.nor[i * 3 + 2], u: W.uv[i * 2], v: W.uv[i * 2 + 1], i });
      const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, z: p.z + (q.z - p.z) * t, nx: p.nx + (q.nx - p.nx) * t, ny: p.ny + (q.ny - p.ny) * t, nz: p.nz + (q.nz - p.nz) * t, u: p.u + (q.u - p.u) * t, v: p.v + (q.v - p.v) * t });
      const fa = (p) => real(p.x, p.z).a, fy = (p) => GROUND_H + (p.y - R.ground - GROUND_H) * k;
      const emit = (p) => {
        if (p.i != null && base.has(p.i)) return base.get(p.i);
        const g = toGame(p.x, p.y, p.z), nn = normal(p.nx, p.ny, p.nz), id = B.pos.length / 3;
        B.pos.push(...g); B.nor.push(...nn); B.uv.push(p.u, p.v);
        if (p.i != null) base.set(p.i, id);
        return id;
      };
      for (let t = 0; t < W.idx.length; t += 3) {
        let poly = [V(W.idx[t]), V(W.idx[t + 1]), V(W.idx[t + 2])];
        const as = poly.map(fa), ys = poly.map(fy);
        if (Math.max(...as) < ra || Math.min(...as) > rb || Math.min(...ys) > top) continue;
        if (Math.min(...as) < ra) poly = clip(poly, (p) => -fa(p), -ra, lerp);
        if (poly.length >= 3 && Math.max(...poly.map(fa)) > rb) poly = clip(poly, fa, rb, lerp);
        // Above the eaves only the balustrade on the wall line (the game's
        // roof stands behind it).
        const fo = (p) => real(p.x, p.z).o;
        const rail = Math.min(...poly.map(fo)) > -0.8;
        const lid = rail ? top + RAIL - CUT : top;
        if (Math.min(...ys) > lid) continue;
        if (poly.length >= 3 && Math.max(...poly.map(fy)) > lid) poly = clip(poly, fy, lid, lerp);
        if (poly.length < 3) continue;
        const ids = poly.map(emit);
        for (let j = 1; j + 1 < ids.length; j++) B.idx.push(ids[0], ids[j], ids[j + 1]);
      }
      // The windows whose middle is on this stretch, under the eaves.
      const Wn = raw.win;
      if (Wn) for (let q = 0; q < Wn.idx.length; q += 6) {
        const vs = [Wn.idx[q], Wn.idx[q + 1], Wn.idx[q + 2], Wn.idx[q + 5]];
        const uniq = [...new Set(vs)];
        const mx = uniq.reduce((t, i) => t + Wn.pos[i * 3], 0) / uniq.length, mz = uniq.reduce((t, i) => t + Wn.pos[i * 3 + 2], 0) / uniq.length;
        const a = real(mx, mz).a;
        if (a < ra || a > rb) continue;
        if (Math.max(...uniq.map((i) => GROUND_H + (Wn.pos[i * 3 + 1] - R.ground - GROUND_H) * k)) > top - 0.6) continue;
        const map = new Map();
        for (const i of uniq) {
          map.set(i, B.wpos.length / 3);
          B.wpos.push(...toGame(Wn.pos[i * 3], Wn.pos[i * 3 + 1], Wn.pos[i * 3 + 2]));
          B.wcol.push(Wn.col[i * 4], Wn.col[i * 4 + 1], Wn.col[i * 4 + 2], Wn.col[i * 4 + 3]);
        }
        for (let j = 0; j < 6; j++) B.widx.push(map.get(Wn.idx[q + j]));
      }
    }
  }
  return [...blocks.values()];
}

// ---- Run ------------------------------------------------------------------------

(async () => {
  const dump = JSON.parse(fs.readFileSync(WALLS, 'utf8')).procedural;
  if (!dump) throw new Error(`${WALLS} has no procedural boxes: run dump-slice.cjs again`);
  const only = args.only ? new Set(args.only.split(',')) : null;
  fs.mkdirSync(OUT, { recursive: true });
  if (args.previews) fs.mkdirSync(args.previews, { recursive: true });
  const prevPlan = fs.existsSync(PLAN) ? JSON.parse(fs.readFileSync(PLAN, 'utf8')) : { blocks: [], heights: [] };
  const plan = { blocks: [], heights: [] };
  const server = await serve();
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const [id, S0] of Object.entries(CFG.sides)) {
    const S = { ...S0, id };
    const blds = gameFront(S, dump.blocks);
    const units = blds.filter((b) => b[3]);
    if (units.length) S.unitH = units[0][2];
    const runs = S.real.map(([a0, a1]) => realRun(S, a0, a1));
    for (const R of runs) console.log(`${id} ${R.a0}…${R.a1}: ${R.hits}/${R.of} rays on the line, ground ${R.ground.toFixed(2)}, eaves ${median(R.eaves.map((e) => e.y)).toFixed(1)} m`);
    if (only && !only.has(id)) {
      plan.blocks.push(...prevPlan.blocks.filter((b) => b.side === id));
      plan.heights.push(...prevPlan.heights.filter((h) => h.side === id));
      continue;
    }
    const ground = median(runs.map((R) => R.ground));
    const P = { ...P0, ground, minY: ground + GROUND_H, topMinY: ground + GROUND_H + 1 };
    const views = viewsOf(runs, P);
    const block = sideBlock(`bellecour-${id}`, S, runs);
    const xs = block.walls.flatMap((w) => [w[0], w[2]]), zs = block.walls.flatMap((w) => [w[1], w[3]]);
    const r = 60;
    const tiles = tilesAround(Math.min(...xs) - r, Math.max(...xs) + r, Math.min(...zs) - r, Math.max(...zs) + r);
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.log('page:', m.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/blocks.html`);
    await page.waitForFunction(() => window.ready && window.bakeBlock, null, { timeout: 60000 });
    const t0 = Date.now();
    const res = await page.evaluate(([b, v, t, p]) => window.bakeBlock(b, v, t, p), [block, views, tiles, P]);
    await page.close();
    if (!res) { console.log(`${id}: nothing kept`); continue; }
    const rawFile = path.join(`${OUT}-raw`, `${id}.glb`);
    fs.mkdirSync(`${OUT}-raw`, { recursive: true });
    fs.writeFileSync(rawFile, Buffer.from(res.glb, 'base64'));
    if (args.previews) fs.writeFileSync(path.join(args.previews, `${id}.jpg`), Buffer.from(res.atlas.split(',')[1], 'base64'));
    const npoor = res.poor.flat().filter((c) => c != null).length;
    console.log(`${id}: ${tiles.length} tiles, ${res.tris} tris, atlas ${res.size.join('x')}, ${res.windows} windows, ${npoor} poor walls, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    console.log(`  metrics (run, length, cover, lumps, windows/100 m2): ${res.metrics.map((m) => m.join(' ')).join(' | ')}`);
    const raw = readGlb(fs.readFileSync(rawFile));
    // The atlas padded to multiples of four (compressed GPU textures need
    // them), its texture coordinates scaled to match.
    const meta = await sharp(raw.jpeg).metadata();
    const W4 = Math.ceil(meta.width / 4) * 4, H4 = Math.ceil(meta.height / 4) * 4;
    if (W4 !== meta.width || H4 !== meta.height) {
      raw.jpeg = await sharp(raw.jpeg).extend({ right: W4 - meta.width, bottom: H4 - meta.height, background: '#8a8378' }).jpeg({ quality: Math.round(P.jpeg * 100) }).toBuffer();
      for (let i = 0; i < raw.wall.uv.length; i += 2) { raw.wall.uv[i] *= meta.width / W4; raw.wall.uv[i + 1] *= meta.height / H4; }
    }
    // The south buildings take the real eaves over them (the picture is
    // cut at them).
    if (!S.unitH) {
      for (const b of blds) {
        const [b0, b1] = b;
        const over = (q) => Math.min(b1, q.game[1]) - Math.max(b0, q.game[0]);
        const pc = S.pieces.reduce((best, q) => (over(q) > (best ? over(best) : 0.5) ? q : best), null);
        if (!pc) continue;
        const s = (pc.game[1] - pc.game[0]) / (pc.real[1] - pc.real[0]);
        const ra = pc.real[0] + (b0 - pc.game[0]) / s, rb = pc.real[0] + (b1 - pc.game[0]) / s;
        const R = runs.find((q) => (ra + rb) / 2 >= q.a0 - 6 && (ra + rb) / 2 <= q.a1 + 6);
        const ys = R ? R.eaves.filter((e) => e.a >= ra && e.a <= rb).map((e) => e.y) : [];
        if (!ys.length) continue;
        b[2] = +median(ys).toFixed(1);
        plan.heights.push({ side: id, axis: S.game.axis, plane: S.game.plane, a0: b0, a1: b1, h: b[2] });
      }
    }
    const blocks = layOut(S, runs, raw, blds);
    for (const B of blocks) {
      const file = `bellecour-${B.id}`;
      fs.writeFileSync(path.join(OUT, `${file}.glb`), writeGlb(file, { pos: B.pos, nor: B.nor, uv: B.uv, idx: B.idx }, { pos: B.wpos, col: B.wcol, idx: B.widx }, raw.jpeg));
      console.log(`  ${file}: ${B.idx.length / 3} tris, ${B.widx.length / 6} windows, ${B.lo}…${B.hi}`);
      plan.blocks.push({ id: file, side: id, axis: S.game.axis, plane: S.game.plane, n: S.game.n, span: [B.lo, B.hi], pieces: B.pieces });
    }
  }
  await browser.close();
  server.close();
  fs.writeFileSync(PLAN, JSON.stringify({
    _doc: 'Written by tools/landmarks/fronts.cjs: the fronts of place Bellecour drawn from the photomesh above the ground floor, one GLB per stretch of the game\'s front (block: its side, the plane and outward normal of its walls, its span along x or z), the real stretch laid on each game building of it (pieces: real along the square\'s axis, push: how far out of the game\'s wall), and the real eaves the south buildings take (heights).',
    groundH: GROUND_H,
    ...plan,
  }, null, 1));
  console.log(`plan: ${plan.blocks.length} blocks, ${plan.heights.length} heights -> ${PLAN}`);
})();
