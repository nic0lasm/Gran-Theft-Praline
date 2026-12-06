// Writes the walls and footprints of the buildings of the République slice,
// as the web game builds them, for the block bake (blocks.cjs).
//
//   (cd web && npx vite --port 5173)     # the game's dev server
//   node dump-slice.cjs [--url http://127.0.0.1:5173/] [--out slice-walls.json]
//
// Game frame (x east, z south, metres; tools/city frame = game + (166.55, 36.35)).
// Per building: its name (B_ IGN, S_ survey), whether a landmark draws it,
// its block (connected building cells of the game's grid),
// its footprint triangles and its wall feet, each with what lies 1 m out of
// it (another building, a street or a courtyard). Also the procedural
// buildings around place Bellecour (boxes), for the bake of its fronts
// (fronts.cjs).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const URL = args.url || 'http://127.0.0.1:5173/';
const OUT = path.resolve(args.out || path.join(__dirname, 'slice-walls.json'));

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.addInitScript(() => { try { localStorage.setItem('gran-theft-praline-quality-v3', 'basse'); } catch (e) { /* private mode */ } });
  await page.goto(URL);
  await page.waitForFunction(() => window.__ready, null, { timeout: 180000 });
  const data = await page.evaluate(() => {
    const w = window.__gtp.world, g = w.grid;
    const T = { OPEN: 0, ROAD: 1, BUILD: 2 };
    const r2 = (v) => Math.round(v * 100) / 100;
    // Blocks: connected building cells of the game's grid.
    const lab = new Int32Array(g.w * g.h).fill(-1);
    let blocks = 0;
    for (let s = 0; s < g.w * g.h; s++) {
      if (lab[s] >= 0 || g.cells[s] !== T.BUILD) continue;
      const stack = [s];
      lab[s] = blocks;
      while (stack.length) {
        const k = stack.pop(), x = k % g.w, z = (k - x) / g.w;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, zz = z + dz;
          if (xx < 0 || zz < 0 || xx >= g.w || zz >= g.h) continue;
          const kk = zz * g.w + xx;
          if (lab[kk] < 0 && g.cells[kk] === T.BUILD) { lab[kk] = blocks; stack.push(kk); }
        }
      }
      blocks++;
    }
    const blockOf = (tops) => {
      const votes = new Map();
      for (const t of tops) {
        const x = (t[0] + t[2] + t[4]) / 3, z = (t[1] + t[3] + t[5]) / 3, ix = g.ix(x), iz = g.iz(z);
        if (!g.inside(ix, iz)) continue;
        const l = lab[iz * g.w + ix];
        if (l >= 0) votes.set(l, (votes.get(l) || 0) + 1);
      }
      return [...votes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? -1;
    };
    const out = new Map();
    const of = (info) => {
      if (!out.has(info.name)) {
        const tops = w.buildingTops.get(info.name) || [];
        out.set(info.name, { name: info.name, landmark: !!info.landmark, block: blockOf(tops), tops, walls: [] });
      }
      return out.get(info.name);
    };
    for (const e of w.glbBottoms) {
      if (!e.info.name) continue;
      const mx = (e.x0 + e.x1) / 2 + e.nx, mz = (e.z0 + e.z1) / 2 + e.nz;
      const t = g.type(mx, mz);
      const ix = g.ix(mx), iz = g.iz(mz);
      const dr = g.inside(ix, iz) ? w.distRoad[iz * g.w + ix] : 99;
      of(e.info).walls.push({ x0: r2(e.x0), z0: r2(e.z0), x1: r2(e.x1), z1: r2(e.z1), nx: r2(e.nx), nz: r2(e.nz), top: r2(e.top), out: t === T.BUILD ? 'building' : dr < 14 ? 'street' : 'court', dr: r2(dr) });
    }
    for (const [name, tops] of w.buildingTops) if (!out.has(name)) out.set(name, { name, landmark: false, block: blockOf(tops), tops, walls: [] });
    return [...out.values()];
  });
  const boxes = await page.evaluate(() => {
    const w = window.__gtp.world, r2 = (v) => Math.round(v * 100) / 100;
    return {
      plaza: w.plaza, district: w.district,
      blocks: w.blocks.map((b) => ({ x0: r2(b.x0), z0: r2(b.z0), x1: r2(b.x1), z1: r2(b.z1), h: r2(b.h), unit: !!b.unit, front: !!b.info.glb })),
    };
  });
  fs.writeFileSync(OUT, JSON.stringify({ frame: 'game (tools/city = game + [166.55, 36.35])', buildings: data, procedural: boxes }));
  console.log(`${data.length} buildings, ${data.reduce((n, b) => n + b.walls.length, 0)} walls -> ${OUT}`);
  await browser.close();
})();
