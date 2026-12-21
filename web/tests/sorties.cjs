// Test of the exits: nowhere the game sets the player down may be shut in.
//
// Loads the game (vite on BASE, default http://localhost:5173), starts a new
// game and checks:
//  1. every place listed by safeGround.audit() (start, hospital and police
//     respawns, every shop and building door, traboules, metro, big wheel,
//     river, mission places) is joined to the streets, by its own flood fill
//     of the town's grid (not the game's), from the start point;
//  2. dying, being arrested, going in and out of every door: the player
//     ends up on ground joined to the streets, free round him;
//     (also knocked over on the doorstep or inside, just before the door);
//  3. the watch: put in a courtyard shut in by its block, he is taken out.
//
// usage: node tests/sorties.cjs [out.json]   (from web/, with playwright)
// env: BASE, LOG=1 (page console)
// Exit code 1 on any failure.
const { chromium } = require('playwright');
const fs = require('fs');
const base = process.env.BASE || 'http://localhost:5173';
(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); if (process.env.LOG) console.log('console:', m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  await page.clock.setFixedTime(new Date('2026-12-12T11:00:00'));
  await page.addInitScript(() => {
    localStorage.setItem('gran-theft-praline-quality-v3', 'basse');
    let t = 4242; Math.random = () => { t |= 0; t = (t + 0x6d2b79f5) | 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    // (no drawing: the test is about where the player stands)
    const P = WebGL2RenderingContext.prototype;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) P[k] = function () {};
  });
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready, null, { timeout: 600000, polling: 250 });
  const res = await page.evaluate(async () => {
    const g = window.__gtp, pause = () => new Promise((r) => setTimeout(r, 1));
    g.renderer.setAnimationLoop(null);
    document.getElementById('btn-new').click();
    const step = async (n) => { for (let i = 0; i < n; i++) { if (i % 8 === 0) await pause(); g.update(1 / 60); } };
    await step(60);
    // Fades and the 3.5 s before a respawn: at once.
    g.hud.fade = (d, cb) => { if (cb) cb(); };
    const realTimeout = window.setTimeout;
    const now = (fn) => { window.setTimeout = (f, ms) => (ms >= 1000 ? (f(), 0) : realTimeout(f, ms)); try { fn(); } finally { window.setTimeout = realTimeout; } };
    const G = g.world.grid, w = G.w, n = w * G.h, c = G.cells;
    // 1. Own flood fill from the start (side to side, through free cells).
    const free = (t) => t !== 2 && t !== 3 && t !== 4;
    const mine = new Uint8Array(n), q = new Int32Array(n);
    const s0 = G.iz(g.spawnPoint.z) * w + G.ix(g.spawnPoint.x);
    let h = 0, tl = 0; mine[s0] = 1; q[tl++] = s0;
    while (h < tl) {
      const i = q[h++], x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !mine[j] && free(c[j])) { mine[j] = 1; q[tl++] = j; }
    }
    // joined: the point, or a free cell within 1.5 m of it (a door by its wall), is in the town's streets.
    const joined = (x, z) => {
      for (let oz = -1; oz <= 1; oz++) for (let ox = -1; ox <= 1; ox++) {
        const ix = G.ix(x) + ox, iz = G.iz(z) + oz;
        if (G.inside(ix, iz) && mine[iz * w + ix] && free(c[iz * w + ix])) return true;
      }
      return false;
    };
    const audit = g.safeGround.audit();
    const fails = [];
    for (const a of audit) {
      const own = joined(a.x, a.z);
      if (!a.ok || !own) fails.push({ test: 'audit', ...a, own });
    }
    // 2. The real flows.
    const pl = g.player, dist2 = (o, x, z) => Math.hypot(o.x - x, o.z - z);
    const where = (what) => {
      const ok = joined(pl.x, pl.z) && G.standI(G.ix(pl.x), G.iz(pl.z), 0, true);
      const r = { test: what, x: +pl.x.toFixed(1), z: +pl.z.toFixed(1), ok };
      if (!ok) fails.push(r);
      return r;
    };
    const flows = [];
    pl.health = 0; now(() => g.wasted()); await step(30); flows.push(where('mort → hôpital'));
    g.police.setWanted(2); now(() => g.busted()); await step(30);
    // The garde à vue (custody.js): held inside, then out by each of its ends.
    const K = g.custody;
    if (K && K.C) {
      K.C.ph = 'hearing'; K.C.adj = -200; now(() => K.conclude()); await step(30); flows.push(where('garde à vue → libéré'));
      g.police.setWanted(3); now(() => g.busted()); await step(30);
      K.C.ph = 'hearing'; K.C.adj = 200; now(() => K.conclude()); await step(30);
      if (K.C && K.C.van) { await step(120); K.C.call = { who: 'Lulu', plan: 'lulu' }; now(() => K.outOfVan()); await step(30); flows.push(where('fourgon attaqué → dehors')); }
      else fails.push({ test: 'fourgon cellulaire absent' });
      if (K.C) { now(() => K.court()); await step(30); }
      pl.cuffs = null;
      g.police.setWanted(3); now(() => g.busted()); await step(30);
      K.C.ph = 'hearing'; K.C.adj = 200; now(() => K.conclude()); await step(30);
      if (K.C) { now(() => K.court()); await step(30); }
      flows.push(where('déféré → sortie du tribunal'));
      g.police.setWanted(2); now(() => g.busted()); await step(30);
      if (K.C) { K.C.ph = 'loose'; now(() => g.interiors.leave(true)); await step(30); flows.push(where('évadé du commissariat')); }
      pl.cuffs = null;
    } else flows.push(where('arrêté → commissariat'));
    g.police.setWanted(0);
    let doors = 0;
    for (const s of g.interiors.shops) {
      g.interiors.fading = false;
      pl.x = s.door.x; pl.z = s.door.z;
      // (a night club: open, the entry paid, whatever the hour)
      if (s.club) { s.club.open = true; s.club.stamp = g.nightlife.nightKey(); }
      // (a bank: open whatever the hour)
      if (s.bank || s.jewel || s.clothes) g.interiors.bankOpen = () => true;
      g.interiors.enter(s);
      if (!g.interior) { fails.push({ test: 'entrée', id: s.def.id, label: s.door.label }); continue; }
      await step(2);
      g.interiors.leave(true);
      await step(2);
      doors++;
      const r = where(`sortie ${s.def.id} (${s.door.label || ''})`);
      if (!r.ok) flows.push(r);
    }
    // Knocked over just before the door: his body stays behind, not him.
    const list = g.interiors.shops.filter((s) => !s.club);
    for (let i = 0; i < 60; i += 10) for (const side of ['devant', 'dedans']) {
      const s = list[i];
      g.interiors.fading = false; pl.health = 100;
      pl.x = s.door.x + s.door.nx * 1.4; pl.z = s.door.z + s.door.nz * 1.4;
      await step(2);
      if (side === 'devant') { pl.knockDown({ x: 3, y: 2, z: 1 }, 2); await step(6); }
      g.interiors.enter(s); await step(10);
      if (!g.interior || dist2(pl, s.B.ox, s.B.oz) > 60) fails.push({ test: `renversé devant (${s.door.label || s.def.id})`, x: pl.x, z: pl.z });
      if (side === 'dedans') { pl.knockDown({ x: 3, y: 2, z: 1 }, 2); await step(6); }
      g.interiors.leave(true); await step(10);
      const r = where(`renversé ${side} (${s.door.label || s.def.id})`);
      if (r.ok && dist2(pl, s.door.x, s.door.z) > 12) fails.push(r);
      if (!r.ok) flows.push(r);
    }
    // The building doors burgled at night (burglary.js): one in four, in
    // and out through the flat.
    let flats = 0;
    if (g.burglary) {
      g.sky.time = 23.5; g.sky.lastTime = 23.5;
      const all = g.burglary.doors();
      for (let i = 0; i < all.length; i += 4) {
        const d = all[i], s = d.shop || (d.shop = { door: d, def: { id: 'immeuble', home: true }, real: true });
        g.interiors.fading = false;
        pl.x = d.x; pl.z = d.z;
        g.burglary.enter(s);
        if (!g.interior) { fails.push({ test: 'entrée cambriolage', label: d.label }); continue; }
        await step(2);
        g.interiors.leave(true);
        await step(2);
        flats++;
        const r = where(`sortie cambriolage (${d.label})`);
        if (!r.ok) flows.push(r);
      }
      g.burglary.homes.clear();
      g.sky.time = 11; g.sky.lastTime = 11;
    }
    // 3. The watch: into the biggest courtyard shut in, and wait.
    let best = -1, bestN = 0;
    const seen = new Uint8Array(n);
    for (let s = 0; s < n; s += 7) {
      if (seen[s] || mine[s] || !free(c[s]) || c[s] !== 0) continue;
      let hh = 0, tt = 0; q[tt++] = s; seen[s] = 1;
      while (hh < tt) { const i = q[hh++], x = i % w; for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !seen[j] && !mine[j] && free(c[j])) { seen[j] = 1; q[tt++] = j; } }
      if (tt > bestN && tt < 20000) { bestN = tt; best = s; }
    }
    let watch = null;
    if (best >= 0) {
      const x0 = G.cx(best % w), z0 = G.cz((best / w) | 0);
      pl.x = x0; pl.z = z0; pl.y = 0; pl.vx = pl.vz = 0;
      await step(240);
      watch = { from: { x: +x0.toFixed(1), z: +z0.toFixed(1), cells: bestN }, ...where('enfermé → sorti par la garde') };
    }
    return { reach: G.reachCount, mine: tl, points: audit.length, doors, flats, flows, watch, fails, moves: g.safeGround.moves };
  });
  res.errors = errors;
  if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(res, null, 1));
  console.log(`points ${res.points}, portes ${res.doors}, appartements cambriolés ${res.flats}, cases reliées ${res.mine} (jeu ${res.reach})`);
  for (const f of res.flows) console.log(`${f.ok ? 'ok   ' : 'ÉCHEC'} ${f.test} (${f.x}, ${f.z})`);
  if (res.watch) console.log(`${res.watch.ok ? 'ok   ' : 'ÉCHEC'} garde : cour de ${res.watch.from.cells} m² en (${res.watch.from.x}, ${res.watch.from.z}) → (${res.watch.x}, ${res.watch.z})`);
  for (const f of res.fails) console.log('ÉCHEC', JSON.stringify(f));
  if (res.errors.length) console.log('erreurs de la page :', res.errors.slice(0, 5));
  await browser.close();
  process.exit(res.fails.length || !res.watch ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
