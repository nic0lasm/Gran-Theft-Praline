// Bakes the landmarks of landmarks.json from the photomesh tiles.
//
//   node bake.cjs --tiles <dir of tileset.json> [--only palais-bourse] [--out <dir>] [--osm <osm.json>]
//
// <dir> is the output of tools/photomesh (select.mjs + reproject.mjs, branch
// feat/web-next): glTF 2 tiles already in the tools/city frame. The finest
// tiles around each landmark are loaded in headless Chromium (Playwright),
// bake.js does the rest and the GLB lands in assets/geo/processed/landmarks/.
// --previews <dir> also writes the five pictures of each landmark there.
// --defs <file> reads the landmarks from another file than landmarks.json.

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const HERE = __dirname;
const REPO = path.resolve(HERE, '../..');
const TILES = path.resolve(args.tiles || path.join(REPO, 'assets/geo/processed/photomesh/monuments/tiles'));
const OUT = path.resolve(args.out || path.join(REPO, 'assets/geo/processed/landmarks'));
const THREE_DIR = path.join(REPO, 'web/node_modules/three');

// A landmark with an `osm` name takes its footprint ring from the
// Presqu'île OSM export of tools/city (objets with an emprise; ODbL, read at
// bake time and never copied into the repo).
const OSM = args.osm || path.join(REPO, 'assets/geo/lyon-reel/presqu-ile/osm.json');
function footprint(name) {
  if (!fs.existsSync(OSM)) throw new Error(`no OSM export at ${OSM} (--osm)`);
  let found = null;
  const walk = (o) => {
    if (found || !o || typeof o !== 'object') return;
    if (o.nom === name && Array.isArray(o.emprise)) { found = o.emprise; return; }
    for (const v of Object.values(o)) walk(v);
  };
  walk(JSON.parse(fs.readFileSync(OSM, 'utf8')));
  if (!found) throw new Error(`${name}: not in ${OSM}`);
  return found;
}

// Leaf tiles (finest level) whose box meets [x0, x1] x [z0, z1].
function tilesAround(x0, x1, z0, z1) {
  const ts = JSON.parse(fs.readFileSync(path.join(TILES, 'tileset.json'), 'utf8'));
  const out = [];
  const walk = (n) => {
    if (!n.children?.length && n.content && n.geometricError < 1) {
      const b = n.boundingVolume.box; // east, north, up
      const e0 = b[0] - b[3], e1 = b[0] + b[3], s0 = -b[1] - b[7], s1 = -b[1] + b[7];
      if (e1 >= x0 && e0 <= x1 && s1 >= z0 && s0 <= z1) out.push('/tiles/' + n.content.uri);
    }
    n.children?.forEach(walk);
  };
  walk(ts.root);
  return out;
}

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm' };
function serve() {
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
  const all = JSON.parse(fs.readFileSync(args.defs || path.join(HERE, 'landmarks.json'), 'utf8'));
  const ids = Object.keys(all).filter((k) => !k.startsWith('_') && (!args.only || args.only.split(',').includes(k)));
  const server = await serve();
  const port = server.address().port;
  fs.mkdirSync(OUT, { recursive: true });
  if (args.previews) fs.mkdirSync(args.previews, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const id of ids) {
    const L = { id, ground: 0, maxJump: 4, overlap: 0.12, smooth: 2, planeTol: 0.35, planeR: 10, clutterY: 8, ...all[id] };
    if (L.osm) L.footprint = footprint(L.osm);
    // A fountain's footprint is its basin (`basin`: superellipse half axes
    // and power along the landmark's east and north axes): poles, masts and
    // their skirts standing round it stay out.
    if (!L.footprint && L.basin) {
      const [a, b] = L.basin.half, p = L.basin.power, n = L.north, e = [-n[1], n[0]], ring = [];
      for (let k = 0; k < 96; k++) {
        const t = (k / 96) * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t);
        const u = a * Math.sign(c) * Math.abs(c) ** (2 / p), v = b * Math.sign(s) * Math.abs(s) ** (2 / p);
        ring.push([L.centre[0] + u * e[0] + v * n[0], L.centre[1] + u * e[1] + v * n[1]]);
      }
      L.footprint = ring;
    }
    const r = Math.hypot(L.half[0], L.half[1]) + L.margin + L.front + 2;
    const tiles = tilesAround(L.centre[0] - r, L.centre[0] + r, L.centre[1] - r, L.centre[1] + r);
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    page.on('pageerror', (e) => console.log('page error:', e.message));
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('page:', m.text()); });
    await page.goto(`http://127.0.0.1:${port}/bake.html`);
    await page.waitForFunction(() => window.ready, null, { timeout: 60000 });
    const t0 = Date.now();
    const res = await page.evaluate(([l, t]) => window.bake(l, t), [L, tiles]);
    const file = path.join(OUT, `${id}.glb`);
    fs.writeFileSync(file, Buffer.from(res.glb, 'base64'));
    if (args.previews) for (const [v, url] of Object.entries(res.previews)) fs.writeFileSync(path.join(args.previews, `${id}-${v}.jpg`), Buffer.from(url.split(',')[1], 'base64'));
    console.log(`${id}: ${tiles.length} tiles, ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(fs.statSync(file).size / 1e6).toFixed(2)} MB`);
    console.log(JSON.stringify(res.report));
    await page.close();
  }
  await browser.close();
  server.close();
})();
