// Writes the walls the web game raises over the cut of the photographed
// buildings (web/src/world/roofs.js emitSurveyWalls: the sides of the real
// roofs, the blind party walls over a lower neighbour), for holes.mjs.
//
//   (cd web && npx vite --port 5173)     # the game's dev server
//   node dump-upper.cjs [--url 'http://127.0.0.1:5173/?sanstrous'] [--out upper-walls.json]
//
// (?sanstrous: the walls whole, not cut at the holes already in the plan)
//
// Game frame, level (the relief of the slopes not added): per wall its
// building, whether it is blind, its outward normal and its polygon.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const URL = args.url || 'http://127.0.0.1:5173/?sanstrous';
const OUT = path.resolve(args.out || path.join(__dirname, 'upper-walls.json'));

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.addInitScript(() => { try { localStorage.setItem('gran-theft-praline-quality-v3', 'basse'); } catch (e) { /* private mode */ } });
  await page.goto(URL);
  await page.waitForFunction(() => window.__ready, null, { timeout: 300000 });
  const walls = await page.evaluate(() => {
    const w = window.__gtp.world;
    const r2 = (v) => Math.round(v * 100) / 100;
    const out = [];
    const keep = (name, blind, poly, n) => out.push({ name, blind, n: [r2(n.x), r2(n.z)], poly: poly.map((v) => [r2(v.x), r2(v.y), r2(v.z)]) });
    // The same walls again, into a batch that only records them (the
    // blind ones land in w.blindWalls, named after their building; the
    // pieces over the holes already in the plan come apart, near 0).
    const fake = new Proxy({}, { get: (t, k) => (k === 'addWall' ? (poly, n, info) => { if (info && 'near' in info) keep(info.name, false, poly, n); } : () => {}) });
    w.addRoofDetail(fake);
    for (const b of w.blindWalls) if (b.near || b.fill) keep(b.name, true, b.poly, b.n);
    return out;
  });
  fs.writeFileSync(OUT, JSON.stringify({ frame: 'game, level (tools/city = game + [166.55, 36.35])', walls }));
  console.log(`${walls.length} walls -> ${OUT}`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
