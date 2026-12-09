// Bakes the ordinary buildings of the République slice from the photomesh,
// block by block (an îlot: buildings standing against each other).
//
//   node dump-slice.cjs                      # walls of the game's slice
//   node blocks.cjs --tiles <photomesh tiles of the slice> [--walls slice-walls.json]
//                   [--out out/presquile] [--plan <sliceBaked.json>] [--only 3,7] [--previews <dir>]
//   node pack.mjs                            # compressed into assets/geo/processed/photos/presquile-1
//
// A new quarter is baked beside the blocks already in the plan:
//   node blocks.cjs ... --names <JSON list of its buildings> --prefix vieux --merge 1
// names its blocks vieux-NNN and adds them to the plan, keeping the others.
//
// Each straight run of street wall of a block is photographed square on
// (orthographic, colour and depth) from the street, and the block from
// above; bake.js turns the pictures into heightfields, keeps each surface
// in the view that faces it best, flattens the walls and stops the street
// views at the top of the game's ground floor (GROUND_H: below it the game
// keeps its own shops, doors and numbers). One GLB per block, one texture
// atlas, and the windows found in the photographs as a mesh of their own
// (lit at night by the game). The plan (which walls of which buildings are baked) goes to
// web/src/world/sliceBaked.json for the game.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const http = require('http');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const HERE = __dirname;
const REPO = path.resolve(HERE, '../..');
const TILES = path.resolve(args.tiles || path.join(REPO, 'assets/geo/processed/photomesh/tranche/tiles'));
const OUT = path.resolve(args.out || path.join(HERE, 'out/presquile')); // (then pack.mjs)
const PLAN = path.resolve(args.plan || path.join(REPO, 'web/src/world/sliceBaked.json'));
const WALLS = path.resolve(args.walls || path.join(HERE, 'slice-walls.json'));
const THREE_DIR = path.join(REPO, 'web/node_modules/three');
const SLICE = [166.55, 36.35]; // game frame -> tools/city frame
const GROUND_H = 4.2; // web/src/world/textures.js
// The survey of the zone (tools/city/web_export.py: mnt.f32, sol.png): the
// ground under each block, and what lies in front of each wall.
const ZONE = args.zone ? path.resolve(args.zone) : null;
const PREFIX = args.prefix || 'ilot'; // block names: <prefix>-NNN
const CHUNK = 90; // blocks wider than this are baked in pieces of whole buildings
const PUBLIC = new Set([1, 2, 5, 6, 7, 12, 13, 15, 16, 17, 19]); // sol codes of open public ground
function survey() {
  if (!ZONE) return null;
  const grid = (name) => JSON.parse(fs.readFileSync(path.join(ZONE, name), 'utf8'));
  const mi = grid('mnt.json'), si = grid('sol.json');
  const mb = fs.readFileSync(path.join(ZONE, 'mnt.f32'));
  const mnt = new Float32Array(mb.buffer, mb.byteOffset, mb.byteLength / 4);
  const sharp = require('sharp');
  // The street trees of the Métropole's inventory (height, metres).
  const trees = JSON.parse(fs.readFileSync(path.join(ZONE, 'arbres.json'), 'utf8')).filter((t) => t.hauteur > 0).map((t) => [t.x, t.z, t.hauteur]);
  return sharp(path.join(ZONE, 'sol.png')).extractChannel(0).raw().toBuffer().then((sol) => ({
    trees,
    ground: (x, z) => {
      const i = Math.floor(x - mi.x0), j = Math.floor(z - mi.z0);
      return mnt[Math.max(0, Math.min(mi.nz - 1, j)) * mi.nx + Math.max(0, Math.min(mi.nx - 1, i))];
    },
    sol: (x, z) => {
      const i = Math.floor(x - si.x0), j = Math.floor(z - si.z0);
      return i < 0 || j < 0 || i >= si.nx || j >= si.nz ? 0 : sol[j * si.nx + i];
    },
  }));
}
const median = (a) => { const s = [...a].sort((p, q) => p - q); return s.length ? s[s.length >> 1] : 0; };

const P = {
  ground: 0, minY: GROUND_H, topMinY: GROUND_H + 1, maxJump: 4, overlap: 0.12, smooth: 2,
  planeTol: 0.35, planeR: 10, clutterY: 0, flat: 0, recess: 1.5, step: 0.2, error: 0.03,
  px: 0.07, pxTop: 0.1, front: 2.5, back: 12, margin: 1.5, keep: 1.5, treeCut: 0.7, treeTop: 10, chroma: 0.5, jpeg: 0.85,
  cover: 0.6, // share of the first floors above the cut a street wall needs on its line (else left to the game)
  clarity: 0.35, sharpen: 0.7, // local contrast of the soft pictures (blocks.js crisp)
  target: [166, 158, 146], // the stone of a sunlit front of the slice (sRGB)
};

// The parameters of a block: cut at the top of the game's ground floor above
// the real ground in front of it (the game's ground is level, y 0: the GLB
// is moved down by it, plan `y`).
const pOf = (B) => ({ ...P, ground: B.ground || 0, minY: (B.ground || 0) + GROUND_H, topMinY: (B.ground || 0) + GROUND_H + 1, });

// ---- Plan: blocks and runs --------------------------------------------------

function plan(S) {
  let raw = JSON.parse(fs.readFileSync(WALLS, 'utf8')).buildings;
  if (args.names) {
    const keep = new Set(JSON.parse(fs.readFileSync(path.resolve(args.names), 'utf8')));
    raw = raw.filter((b) => keep.has(b.name));
  }
  const tf = (x, z) => [x + SLICE[0], z + SLICE[1]];
  const blds = raw.filter((b) => !b.landmark && b.tops.length).map((b) => ({
    name: b.name,
    block: b.block,
    tops: b.tops.map((t) => [tf(t[0], t[1]), tf(t[2], t[3]), tf(t[4], t[5])]),
    walls: b.walls.map((w) => {
      const [x0, z0] = tf(w.x0, w.z0), [x1, z1] = tf(w.x1, w.z1);
      const o = { ...w, x0, z0, x1, z1, game: [w.x0, w.z0, w.x1, w.z1] };
      if (S) {
        // A wall the game takes for a courtyard's (far from any carriageway)
        // that faces a square, a pedestrian street or a park is a front too.
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, at = (k) => S.sol(mx + w.nx * k, mz + w.nz * k);
        if (o.out === 'court' && (PUBLIC.has(at(1.5)) || PUBLIC.has(at(3)))) o.out = 'street';
        o.ground = S.ground(mx + w.nx * 3, mz + w.nz * 3);
      }
      return o;
    }),
  }));
  // Big blocks are baked in pieces of whole buildings (by the CHUNK cell of
  // each building's centre), so that no atlas has to shrink its pictures.
  const centre = (b) => { const p = b.tops.flat(); return [p.reduce((s, q) => s + q[0], 0) / p.length, p.reduce((s, q) => s + q[1], 0) / p.length]; };
  const extent = new Map();
  for (const b of blds) {
    const e = extent.get(b.block) || [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of b.tops.flat()) { e[0] = Math.min(e[0], x); e[1] = Math.min(e[1], z); e[2] = Math.max(e[2], x); e[3] = Math.max(e[3], z); }
    extent.set(b.block, e);
  }
  for (const b of blds) {
    const e = extent.get(b.block);
    b.piece = b.block;
    if (b.block < 0 || Math.max(e[2] - e[0], e[3] - e[1]) <= CHUNK * 1.3) continue;
    const [cx, cz] = centre(b), nx = Math.ceil((e[2] - e[0]) / CHUNK), nz = Math.ceil((e[3] - e[1]) / CHUNK);
    const i = Math.min(nx - 1, Math.floor(((cx - e[0]) / (e[2] - e[0])) * nx)), j = Math.min(nz - 1, Math.floor(((cz - e[1]) / (e[3] - e[1])) * nz));
    b.piece = `${b.block}-${i}-${j}`;
  }
  // Spatial index of footprint triangles.
  const cell = 10, idx = new Map();
  const key = (x, z) => `${Math.floor(x / cell)},${Math.floor(z / cell)}`;
  blds.forEach((b, bi) => b.tops.forEach((t) => {
    const xs = t.map((p) => p[0]), zs = t.map((p) => p[1]);
    for (let cx = Math.floor(Math.min(...xs) / cell); cx <= Math.floor(Math.max(...xs) / cell); cx++) {
      for (let cz = Math.floor(Math.min(...zs) / cell); cz <= Math.floor(Math.max(...zs) / cell); cz++) {
        const k = `${cx},${cz}`;
        if (!idx.has(k)) idx.set(k, []);
        idx.get(k).push([bi, t]);
      }
    }
  }));
  const inTri = (x, z, [a, b, c]) => {
    const s = (p, q) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (x - p[0]);
    const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a);
    return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
  };
  const whose = (x, z) => (idx.get(key(x, z)) || []).find(([, t]) => inTri(x, z, t))?.[0];
  // Blocks: the connected building cells of the game's grid (dump-slice.cjs).
  const groups = new Map();
  blds.forEach((b, bi) => {
    const r = b.block >= 0 ? b.piece : `alone-${bi}`;
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(bi);
  });
  const blocks = [];
  for (const members of groups.values()) {
    const walls = members.flatMap((bi) => blds[bi].walls.filter((w) => w.out === 'street').map((w) => ({ ...w, b: blds[bi].name })));
    if (!walls.length) continue;
    // Runs: street walls end to end, facing the same way on the same line.
    const n = walls.length, ru = walls.map((_, i) => i);
    const rf = (i) => (ru[i] === i ? i : (ru[i] = rf(ru[i])));
    const ends = (w) => [[w.x0, w.z0], [w.x1, w.z1]];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = walls[i], b = walls[j];
      if (a.nx * b.nx + a.nz * b.nz < Math.cos((10 * Math.PI) / 180)) continue;
      if (Math.abs((a.x0 * a.nx + a.z0 * a.nz) - (b.x0 * a.nx + b.z0 * a.nz)) > 0.6) continue;
      const touch = ends(a).some((p) => ends(b).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.6));
      if (touch) ru[rf(i)] = rf(j);
    }
    const runs = new Map();
    walls.forEach((w, i) => {
      const r = rf(i);
      if (!runs.has(r)) runs.set(r, []);
      runs.get(r).push(w);
    });
    const xs = members.flatMap((bi) => blds[bi].tops.flat().map((p) => p[0]));
    const zs = members.flatMap((bi) => blds[bi].tops.flat().map((p) => p[1]));
    const gs = walls.map((w) => w.ground).filter((g) => g != null);
    blocks.push({
      ground: gs.length ? Math.round(median(gs) * 100) / 100 : 0,
      buildings: members.map((bi) => blds[bi].name),
      tops: members.flatMap((bi) => blds[bi].tops),
      bbox: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)],
      runs: [...runs.values()].map((ws) => {
        let nx = 0, nz = 0;
        for (const w of ws) { const l = Math.hypot(w.x1 - w.x0, w.z1 - w.z0); nx += w.nx * l; nz += w.nz * l; }
        const nl = Math.hypot(nx, nz);
        nx /= nl; nz /= nl;
        // The tallest street tree in front of the run (2 to 14 m out): what
        // the photomesh shows of it below that height is laid on the wall.
        let treeTop = P.treeTop;
        if (S) for (const w of ws) {
          const ex = w.x1 - w.x0, ez = w.z1 - w.z0, l2 = ex * ex + ez * ez || 1;
          for (const [tx, tz, th] of S.trees) {
            if (Math.abs(tx - w.x0) > 60 || Math.abs(tz - w.z0) > 60) continue;
            const u = ((tx - w.x0) * ex + (tz - w.z0) * ez) / l2, out = (tx - w.x0) * nx + (tz - w.z0) * nz;
            if (u > -0.1 && u < 1.1 && out > 2 && out < 14) treeTop = Math.max(treeTop, Math.min(30, th + 2));
          }
        }
        return { nx, nz, walls: ws, top: Math.max(...ws.map((w) => w.top)), treeTop };
      }),
    });
  }
  blocks.sort((a, b) => a.bbox[1] - b.bbox[1] || a.bbox[0] - b.bbox[0]);
  blocks.forEach((b, i) => { b.id = `${PREFIX}-${String(i).padStart(3, '0')}`; });
  return blocks;
}

// The views of a block: one per run (from the street) and one from above.
function viewsOf(B) {
  const D = 40, out = [], P = pOf(B);
  B.runs.forEach((r, k) => {
    const rx = -r.nz, rz = r.nx; // right = fwd x up, fwd = -n
    let u0 = Infinity, u1 = -Infinity, d = 0, L = 0;
    for (const w of r.walls) {
      for (const [x, z] of [[w.x0, w.z0], [w.x1, w.z1]]) { const u = x * rx + z * rz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); }
      const l = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
      d += ((w.x0 + w.x1) / 2 * r.nx + (w.z0 + w.z1) / 2 * r.nz) * l; L += l;
    }
    d /= L;
    const um = (u0 + u1) / 2, y0 = P.minY - 0.6, y1 = Math.max(r.top + 8, y0 + 1); // (a low shed under the cut: an empty view)
    const cx = r.nx * d + rx * um, cz = r.nz * d + rz * um;
    const w = u1 - u0 + 2 * P.margin, h = y1 - y0;
    out.push({ name: `R${k}`, fwd: [-r.nx, 0, -r.nz], up: [0, 1, 0], origin: [cx + r.nx * D, (y0 + y1) / 2, cz + r.nz * D],
      w, h, near: D - P.front, far: D + P.back, pw: Math.round(w / P.px), ph: Math.round(h / P.px), side: true, wallD: D, treeTop: r.treeTop });
  });
  const [x0, z0, x1, z1] = B.bbox, top = Math.max(...B.runs.map((r) => r.top)) + 20, m = P.margin;
  const w = x1 - x0 + 2 * m, h = z1 - z0 + 2 * m;
  out.push({ name: 'T', fwd: [0, -1, 0], up: [0, 0, -1], origin: [(x0 + x1) / 2, top, (z0 + z1) / 2], w, h,
    near: 1, far: top + 2, pw: Math.round(w / P.pxTop), ph: Math.round(h / P.pxTop), side: false });
  return out;
}

// Leaf tiles (finest level) whose box meets [x0, x1] x [z0, z1].
let leaves = null;
function tilesAround(x0, x1, z0, z1) {
  if (!leaves) {
    leaves = [];
    const walk = (n) => {
      if (!n.children?.length && n.content && n.geometricError < 1) {
        const b = n.boundingVolume.box; // east, north, up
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

(async () => {
  const blocks = plan(await survey());
  const only = args.only ? new Set(args.only.split(',').map((s) => `${PREFIX}-${s.padStart(3, '0')}`)) : null;
  console.log(`${blocks.length} blocks, ${blocks.reduce((n, b) => n + b.runs.length, 0)} runs`);
  if (args.dry) {
    for (const B of blocks) console.log(B.id, B.buildings.length, 'buildings', B.runs.length, 'runs', B.bbox.map((v) => Math.round(v)).join(','), 'ground', B.ground, 'trees', B.runs.map((r) => Math.round(r.treeTop)).join(','));
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  if (args.previews) fs.mkdirSync(args.previews, { recursive: true });
  const server = await serve();
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  // A fresh page every dozen blocks, which no leak survives.
  let page = null, used = 0;
  const fresh = async () => {
    if (page) await page.close();
    page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error') console.log('page:', m.text()); });
    await page.goto(`http://127.0.0.1:${server.address().port}/blocks.html`);
    await page.waitForFunction(() => window.ready && window.bakeBlock, null, { timeout: 60000 });
    used = 0;
  };
  const baked = [];
  for (const B of blocks) {
    if ((only && !only.has(B.id)) || (args.resume && fs.existsSync(path.join(OUT, `${B.id}.json`)))) {
      if (fs.existsSync(path.join(OUT, `${B.id}.glb`))) {
        const side = path.join(OUT, `${B.id}.json`);
        const saved = fs.existsSync(side) ? JSON.parse(fs.readFileSync(side, 'utf8')) : {};
        B.tints = saved.tints || {};
        B.runs.forEach((r, k) => { r.setback = saved.setbacks?.[k] ?? 0; r.poor = saved.poor?.[k] || []; });
        baked.push(B);
      }
      continue;
    }
    const views = viewsOf(B);
    const r = 60;
    const tiles = tilesAround(B.bbox[0] - r, B.bbox[2] + r, B.bbox[1] - r, B.bbox[3] + r);
    if (!page || used++ >= 12) await fresh();
    const t0 = Date.now();
    const res = await page.evaluate(([b, v, t, p]) => window.bakeBlock(b, v, t, p), [
      { id: B.id, tops: B.tops, walls: B.runs.flatMap((r) => r.walls.map((w) => [w.x0, w.z0, w.x1, w.z1, w.nx, w.nz])), counts: B.runs.map((r) => r.walls.length) }, views, tiles, pOf(B)]);
    if (!res) {
      console.log(`${B.id}: nothing kept`);
      for (const ext of ['glb', 'json']) fs.rmSync(path.join(OUT, `${B.id}.${ext}`), { force: true });
      continue;
    }
    fs.writeFileSync(path.join(OUT, `${B.id}.glb`), Buffer.from(res.glb, 'base64'));
    if (args.previews) {
      fs.writeFileSync(path.join(args.previews, `${B.id}.jpg`), Buffer.from(res.atlas.split(',')[1], 'base64'));
      fs.writeFileSync(path.join(args.previews, `${B.id}-nuit.png`), Buffer.from(res.mask.split(',')[1], 'base64'));
    }
    console.log(`${B.id}: ${B.buildings.length} buildings, ${B.runs.length} runs, ${tiles.length} tiles, ${res.tris} tris, atlas ${res.size.join('x')}, ${res.windows} windows, ${(fs.statSync(path.join(OUT, `${B.id}.glb`)).size / 1e6).toFixed(2)} MB, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    // The stone of each building's street fronts: its runs' colours,
    // weighted by the length of its walls in them.
    B.runs.forEach((r, k) => { r.setback = res.setbacks[k] ?? 0; r.poor = (res.poor[k] || []).map((c) => c != null); });
    const npoor = res.poor.flat().filter((c) => c != null).length;
    if (npoor) console.log(`  ${npoor} poor walls left to the game: ${res.poor.flatMap((p, k) => p.map((c, i) => (c != null ? `R${k}.${i} ${c}` : null))).filter(Boolean).join(', ')}`);
    B.tints = {};
    const acc = {};
    B.runs.forEach((r, k) => {
      const c = res.colours[k];
      if (!c) return;
      for (const w of r.walls) {
        const l = Math.hypot(w.x1 - w.x0, w.z1 - w.z0), a = (acc[w.b] = acc[w.b] || [0, 0, 0, 0]);
        a[0] += c[0] * l; a[1] += c[1] * l; a[2] += c[2] * l; a[3] += l;
      }
    });
    for (const [b, a] of Object.entries(acc)) if (a[3] > 0) B.tints[b] = [0, 1, 2].map((ch) => Math.round(a[ch] / a[3]));
    // (the measures of each street wall, game frame: run, length, cover, lumps, windows per 100 m2)
    const flat = B.runs.flatMap((r) => r.walls);
    const metrics = res.metrics.map((m, k) => [...m, ...flat[k].game.map((x) => Math.round(x * 10) / 10)]);
    fs.writeFileSync(path.join(OUT, `${B.id}.json`), JSON.stringify({ tints: B.tints, setbacks: B.runs.map((r) => r.setback), poor: B.runs.map((r) => r.poor || []), metrics }));
    baked.push(B);
  }
  await browser.close();
  server.close();
  // For the game: the baked blocks and the street walls they draw (game frame).
  const r2 = (v) => Math.round(v * 100) / 100;
  const made = {
    blocks: baked.map((B) => ({
      id: B.id, buildings: B.buildings, y: r2(-(B.ground || 0)),
      // (its footprint's box, game frame: where it stands for the streaming)
      box: [r2(B.bbox[0] - SLICE[0]), r2(B.bbox[1] - SLICE[1]), r2(B.bbox[2] - SLICE[0]), r2(B.bbox[3] - SLICE[1])],
    })),
    tints: Object.assign({}, ...baked.map((B) => B.tints || {})),
    walls: baked.flatMap((B) => B.runs.flatMap((r) => r.walls.filter((w, i) => !r.poor?.[i]).map((w) => [w.b, ...w.game.map(r2), r2(Math.max(0, Math.min(3, r.setback || 0)))]))),
  };
  let out = {
    _doc: 'Written by tools/landmarks/blocks.cjs: blocks of the slice drawn from the photomesh above the ground floor, the colour of the stone of their buildings just above it (sRGB), and the street walls (building, x0, z0, x1, z1 in the game frame, how far behind them the photographed front stands) whose upper floors they replace.',
    groundH: GROUND_H,
    ...made,
  };
  if (args.merge && fs.existsSync(PLAN)) {
    // (the other quarters' blocks stay as they are)
    const old = JSON.parse(fs.readFileSync(PLAN, 'utf8'));
    const mine = new Set(made.blocks.flatMap((B) => B.buildings));
    const others = old.blocks.filter((B) => !B.id.startsWith(PREFIX + '-'));
    const gone = new Set(old.blocks.filter((B) => B.id.startsWith(PREFIX + '-')).flatMap((B) => B.buildings));
    out = {
      ...old,
      blocks: [...others, ...made.blocks],
      tints: { ...Object.fromEntries(Object.entries(old.tints).filter(([b]) => !gone.has(b) && !mine.has(b))), ...made.tints },
      walls: [...old.walls.filter((w) => !gone.has(w[0]) && !mine.has(w[0])), ...made.walls],
      painted: (old.painted || []).filter((w) => !gone.has(w[0]) && !mine.has(w[0])),
    };
  }
  fs.writeFileSync(PLAN, JSON.stringify(out));
  console.log(`plan: ${baked.length} blocks -> ${PLAN}`);
})();
