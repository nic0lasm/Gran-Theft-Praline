// Bakes the faces of the bridges of bridges.json from the photomesh.
//
//   node bridges.cjs --tiles <dir with one photomesh tile set per bridge: br-<id>/tiles> [--only wilson,bonaparte] [--out <dir>] [--previews <dir>]
//
// The tile sets come from tools/photomesh (branch feat/web-next): for each
// bridge `node select.mjs --name br-<id> --bbox <its box>` then
// `node reproject.mjs --name br-<id>` (bridges.cjs --boxes prints the boxes).
// bridges.js does the rest; the GLBs land in assets/geo/processed/bridges/
// (then pack.mjs for KTX2 pictures and meshopt geometry).

const http = require('http');
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]] : acc), []));
const HERE = __dirname;
const REPO = path.resolve(HERE, '../..');
const OUT = path.resolve(args.out || path.join(REPO, 'assets/geo/processed/bridges'));
const THREE_DIR = path.join(REPO, 'web/node_modules/three');
// The game frame (farCity.json) is the tools/city frame moved by -166.55, -36.35.
const SLICE = { x: 166.55, z: 36.35 };

const defs = JSON.parse(fs.readFileSync(path.join(HERE, 'bridges.json'), 'utf8'));
const far = JSON.parse(fs.readFileSync(path.join(REPO, 'web/src/world/farCity.json'), 'utf8'));

// The bridge's footprint (farCity.json, from BD TOPO) in the tools frame,
// its axis (principal direction) and extents along and across it.
function frame(name) {
  const b = far.rivers.bridges.find((x) => x.name === name);
  if (!b) throw new Error(`${name}: not in farCity.json`);
  const ring = b.ring.map(([x, z]) => [x + SLICE.x, z + SLICE.z]);
  // (the axis from the deck over the water, long across the river: the
  // whole footprint with its ramps and stairs can lie any way)
  const deck = b.deck.flat().map(([x, z]) => [x + SLICE.x, z + SLICE.z]);
  let cx = 0, cz = 0;
  for (const [x, z] of deck) { cx += x; cz += z; }
  cx /= deck.length; cz /= deck.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const [x, z] of deck) { sxx += (x - cx) ** 2; szz += (z - cz) ** 2; sxz += (x - cx) * (z - cz); }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(a), az = Math.sin(a);
  let l0 = Infinity, l1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (const [x, z] of ring) {
    const l = (x - cx) * ax + (z - cz) * az, w = -(x - cx) * az + (z - cz) * ax;
    l0 = Math.min(l0, l); l1 = Math.max(l1, l); w0 = Math.min(w0, w); w1 = Math.max(w1, w);
  }
  // (across: the deck's width, not the stairs' and ramps')
  w0 = Infinity; w1 = -Infinity;
  for (const [x, z] of deck) { const w = -(x - cx) * az + (z - cz) * ax; w0 = Math.min(w0, w); w1 = Math.max(w1, w); }
  const tf = (r) => r.map(([x, z]) => [x + SLICE.x, z + SLICE.z]);
  return { cx, cz, ax, az, l0, l1, w0, w1, water: far.rivers.water.map(tf), holes: far.rivers.holes.flat().map(tf) };
}

if (args.boxes) {
  for (const [id, d] of Object.entries(defs)) {
    if (id.startsWith('_')) continue;
    const b = far.rivers.bridges.find((x) => x.name === d.name);
    const xs = b.ring.map((p) => p[0] + SLICE.x), zs = b.ring.map((p) => p[1] + SLICE.z);
    console.log(`br-${id} ${[Math.min(...xs) - 12, Math.min(...zs) - 12, Math.max(...xs) + 12, Math.max(...zs) + 12].map((v) => v.toFixed(0)).join(',')}`);
  }
  process.exit(0);
}

function tilesAround(dir, cx, cz, r) {
  const ts = JSON.parse(fs.readFileSync(path.join(dir, 'tileset.json'), 'utf8'));
  const out = [];
  const walk = (n) => {
    if (!n.children?.length && n.content && n.geometricError < 1) {
      const b = n.boundingVolume.box;
      const e0 = b[0] - b[3], e1 = b[0] + b[3], s0 = -b[1] - b[7], s1 = -b[1] + b[7];
      if (e1 >= cx - r && e0 <= cx + r && s1 >= cz - r && s0 <= cz + r) out.push(n.content.uri);
    }
    n.children?.forEach(walk);
  };
  walk(ts.root);
  return out;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary' };
let tilesDir = null;
function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let file;
    if (url.startsWith('/three/')) file = path.join(THREE_DIR, url.slice(7));
    else if (url.startsWith('/tiles/')) file = path.join(tilesDir, url.slice(7));
    else file = path.join(HERE, url.slice(1));
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const { chromium } = require('playwright');
  const ids = Object.keys(defs).filter((k) => !k.startsWith('_') && (!args.only || args.only.split(',').includes(k)));
  const server = await serve();
  const port = server.address().port;
  fs.mkdirSync(OUT, { recursive: true });
  if (args.previews) fs.mkdirSync(args.previews, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const reports = {};
  for (const id of ids) {
    const B = { id, margin: 3, front: 4, deep: 15, thick: 1.5, band: 2.5, cut: 0.15, step: 0.1, px: 0.05, planeTol: 0.25, maxJump: 1.5, error: 0.02, curtain: 0.6, landCut: 1.6, minOpen: 1.2, dark: 0.55, smoothArch: 2, minSpan: 4, ...defs[id], ...frame(defs[id].name) };
    tilesDir = path.join(path.resolve(args.tiles), `br-${id}`, 'tiles');
    const r = Math.max(-B.l0, B.l1) + B.margin + 25;
    const tiles = tilesAround(tilesDir, B.cx, B.cz, r).map((u) => '/tiles/' + u);
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    await page.goto(`http://127.0.0.1:${port}/bridges.html`);
    await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
    const t0 = Date.now();
    const res = await page.evaluate(([b, t]) => window.bakeBridge(b, t), [B, tiles]);
    const file = path.join(OUT, `${id}.glb`);
    fs.writeFileSync(file, Buffer.from(res.glb, 'base64'));
    if (args.previews) for (const [v, url] of Object.entries(res.previews)) fs.writeFileSync(path.join(args.previews, `${id}-${v}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${id}: ${tiles.length} tiles, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB ${JSON.stringify(res.report)}`);
    reports[id] = res.report;
    await page.close();
  }
  await browser.close();
  server.close();
  if (args.report) fs.writeFileSync(args.report, JSON.stringify(reports, null, 1));
  // What the game needs (web/src/world/bridgeFaces.js): each bridge's frame
  // and arches; those marked "game": false are left to the game's own
  // stone (their photomesh is too poor).
  const META = path.join(REPO, 'web/src/world/bridgeFaces.json');
  const meta = fs.existsSync(META) ? JSON.parse(fs.readFileSync(META, 'utf8')) : { bridges: {} };
  meta._doc = 'Written by tools/landmarks/bridges.cjs: the bridges whose faces are drawn from the Métropole de Lyon 2023 photomesh (assets/geo/processed/bridges/<id>.glb, heights from the road above). frame: the bridge axis in the tools/city frame (centre, unit axis, extents along and across); spans: its arches over the water [l0, l1] along the axis; water: the real water under the road at the start, middle and end (m); stone: the colour of its lit faces (sRGB); parapet: what stands on its edges (bridges.json: pierre = solid stone parapet, fonte = cast-iron railing on a stone kerb).';
  for (const [id, r] of Object.entries(reports)) {
    if (defs[id].game === false) { delete meta.bridges[id]; continue; }
    meta.bridges[id] = { name: defs[id].name, frame: r.frame, spans: r.spans, water: r.waterRel, stone: r.stone, parapet: defs[id].parapet || 'pierre' };
  }
  meta.bridges = Object.fromEntries(Object.entries(meta.bridges).sort());
  fs.writeFileSync(META, JSON.stringify(meta) + '\n');
})();
