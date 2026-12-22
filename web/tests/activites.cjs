// Test of what there is to do outside the story: each activity started by a
// bot, then cut short by his death or an arrest, or left half way for the
// next one. Each time: nothing throws, and he is back on his feet in a
// street, nothing left on the screen, and the keys move him.
//
// The bot takes short cuts (it is put where it has to go, the opening
// methods are called directly): what is tested is what is left behind.
//
// usage: node tests/activites.cjs [name,name...]   (from web/, with playwright)
// env: BASE (default http://localhost:5173), MIX=n (chained pairs, default 12)
// Exit code 1 on any failure.
const { chromium } = require('playwright');
const base = process.env.BASE || 'http://localhost:5173';

(async () => {
  const browser = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.log('pageerror:', e.message));
  await page.clock.setFixedTime(new Date('2026-12-12T11:00:00'));
  await page.addInitScript(() => {
    localStorage.setItem('gran-theft-praline-quality-v3', 'basse');
    let t = 4242; Math.random = () => { t |= 0; t = (t + 0x6d2b79f5) | 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    // (no drawing: the test is about the rules)
    const P = WebGL2RenderingContext.prototype;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) P[k] = function () {};
  });
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready, null, { timeout: 600000, polling: 250 });

  // ---- The kit, kept in the page -------------------------------------------
  const names = await page.evaluate(async () => {
    const g = window.__gtp, T = window.__act = {}, pl = () => g.player, inp = g.input;
    g.renderer.setAnimationLoop(null);
    document.getElementById('btn-new').click();
    // The waits (3.5 s before a fade) twenty times shorter.
    const timer = window.setTimeout.bind(window);
    window.setTimeout = (f, t, ...a) => timer(f, (t || 0) * 0.05, ...a);
    const wait = (ms) => new Promise((r) => timer(r, ms));
    const errs = [], log = g.logError.bind(g);
    g.logError = (e) => { errs.push(`${e.message} ${(e.stack || '').split('\n')[1] || ''}`.replace(/http:\/\/[^/]*\//, '')); log(e); };
    const step = async (n) => {
      for (let i = 0; i < n; i++) {
        if (i % 10 === 0) await wait(1);
        if (g.retry.open) g.retry.keys(inp); else if (g.phone.open) g.phone.keys(inp);
        // (the mouse let go late by the headless browser: the pause menu)
        if (g.paused && g.pauseReason === 'menu') g.setPaused(false);
        if (!g.paused) { try { g.update(1 / 30); } catch (e) { g.logError(e); } }
        inp.endFrame();
      }
    };
    const until = async (f, max = 900) => { for (let k = 0; k < max; k += 5) { if (f()) return true; await step(5); } return !!f(); };
    const tap = async (k, n = 2) => { inp.pressed.add(k); inp.down.add(k); await step(1); inp.down.delete(k); await step(n); };
    const D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const near = (x, z, r = 0) => {
      const h = pl(), p = g.grid.landing(x + r, z, 12) || { x, z };
      if (h.vehicle) h.exitVehicle(true);
      if (h.rag) h.standUpNow();
      h.x = p.x; h.z = p.z; h.y = 0; h.vx = h.vz = 0;
    };
    const car = async (type = 'sportive') => {
      const h = pl(), V = g.vehicles[0].constructor, v = new V(type, h.x + 3, h.z, 0);
      g.addVehicle(v); v.parked = true;
      h.x = v.x + 1.8; h.z = v.z; h.enterVehicle(v); h.hotwire = null; v.needsWire = false;
      await step(2);
      return v;
    };
    const place = (v, p, h) => {
      if (v.dyn) g.bodies.dyn.demote(v);
      v.x = p.x; v.z = p.z; v.vx = v.vz = 0; v.heading = h;
      if (pl().vehicle === v) { pl().x = p.x; pl().z = p.z; }
    };
    const enter = async (s) => {
      near(s.door.x, s.door.z);
      pl().x = s.door.x + s.door.nx * 0.9; pl().z = s.door.z + s.door.nz * 0.9;
      await step(3); await tap('KeyE'); await wait(60); await step(5);
      if (g.interior !== s) throw new Error(`pas entré : ${s.def.id}`);
    };
    const shop = (id) => g.interiors.shops.find((s) => s.def.id === id);
    const at = (h, d = 15) => { g.sky.time = g.sky.lastTime = h; g.sky.date = new Date(2026, 11, d, 12); };
    const must = (x, what) => { if (!x) throw new Error(what); return x; };
    const stroller = async () => {
      near(-60, 700);
      const free = (p) => !p.dead && !p.cop && !p.inVehicle && !p.persistent && !p.brain && ['wander', 'idle', 'phone', 'chat'].includes(p.state) && D(p, pl()) < 150;
      await until(() => g.peds.list.some(free), 600);
      return must(g.peds.list.find(free), 'personne dans la rue');
    };

    // ---- The activities, each up to its middle ------------------------------
    const A = {
      deal: async () => { const J = g.deals; g.stock.add(6); J.told = true; J.job = null; J.offer(); must(J.job, 'pas d’offre'); J.accept(J.job); near(J.job.spot.x, J.job.spot.z, 6); await step(60); },
      prime: async () => { const J = g.bounty; J.told = true; J.job = null; J.offer(); must(J.job, 'pas d’offre'); J.accept(J.job); near(J.job.spot.x, J.job.spot.z, 40); await step(60); },
      distributeur: async () => { const M = g.atmRaid; M.kits = 1; const a = M.ensure().find((q) => !q.out); near(a.x, a.z); pl().x = a.x; pl().z = a.z; await step(3); await tap('KeyE', 20); M.stop(); },
      pizza: async () => { for (let k = 0; k < 6 && !g.phone.job; k++) g.phone.startJob(); must(g.phone.job, 'pas de commande'); await step(30); },
      nage: async () => { const c = g.river.course[2]; pl().x = c.x; pl().z = c.z; pl().swim = true; pl().y = -3; await step(40); },
      bateau: async () => { const b = must(g.river.boats.find((q) => !q.dead && !q.removed && !q.crewH && q.type !== 'mouche'), 'pas de bateau'); g.river.board(pl(), b); await wait(60); await step(20); },
      parachute: async () => { const c = g.world.bellecourCenter; pl().x = c.x; pl().z = c.z; pl().y = 220; pl().chute = true; g.para.wear(); g.para.bail(pl(), { x: c.x, z: c.z, vx: 5, vz: 0, vy: 0, heading: 0 }); await step(40); },
      rasso: async () => {
        const M = g.carMeet, v = await car();
        g.police.setWanted(0); at(23); M.doneNight = '';
        const s = M.spot(); place(v, { x: s.x + 60, z: s.z }, 0); await step(90);
        must(M.M, 'pas installé'); place(v, s, 0); await step(5); M.horn(); await step(110);
      },
      petanque: async () => {
        const P = g.petanque; P.reset(); at(15); g.breath.temperature = () => 15;
        for (let k = 0; k < 12 && !P.G; k++) { near(-240 + (k % 4) * 25, 480 + Math.floor(k / 4) * 30); await step(2); P.start(); }
        must(P.G, 'pas de terrain'); near(P.G.cx, P.G.cz, 1); P.join(); await step(20);
      },
      roue: async () => { const b = g.attractions.wheel.booth; at(15); near(b.x, b.z); g.attractions.startRide(); await wait(100); await step(30); must(g.attractions.riding, 'pas à bord'); },
      metro: async () => { const s = g.attractions.stations[0]; near(s.entrances[0].x, s.entrances[0].z); g.attractions.openMetro(s); await wait(300); document.querySelector('#shop .items button').click(); await wait(200); await step(20); },
      billard: async () => { at(16); await enter(shop('comptoir')); await step(10); g.pool.menu(g.interiors); await wait(300); [...document.querySelectorAll('#shop .items button')].find((b) => /Momo, 50/.test(b.textContent)).click(); await wait(20); await step(30); must(g.pool.on, 'pas de partie'); },
      club: async () => {
        const s = must(g.interiors.shops.find((q) => q.club), 'pas de club'), dress = g.wardrobe.sloppy;
        at(23.9, 19); near(s.door.x + s.door.nx * 8, s.door.z + s.door.nz * 8); await step(90);
        g.wardrobe.sloppy = () => false;
        try { await enter(s); } finally { g.wardrobe.sloppy = dress; }
        g.nightlife.dance(g.interiors); await step(40);
      },
      cariste: async () => { at(12); const s = shop('entrepot'); await enter(s); s.B.clockedIn = true; s.B.acts.find((a) => /chariot/i.test(typeof a.label === 'string' ? a.label : '')).act(g.interiors); await step(30); },
      poches: async () => { const p = await stroller(); pl().x = p.x - Math.sin(p.heading) * 0.8; pl().z = p.z - Math.cos(p.heading) * 0.8; pl().weapon = 'fists'; g.pickpocket.start(p); await step(20); },
      fouille: async () => { const p = await stroller(); near(p.x, p.z, 1); p.die(null); await step(40); pl().x = p.x + 1; pl().z = p.z; g.loot.start(p); await step(10); },
      plastic: async () => { near(-60, 700); const v = await car('citadine'); pl().exitVehicle(true); pl().giveWeapon('c4', 3); pl().weapon = 'c4'; await step(3); g.charges.startPlant({ kind: 'car', v }); await step(20); },
      allonge: async () => { near(-60, 700); await tap('KeyX', 20); },
      fabrique: async () => { const F = g.fabrique; F.owned = true; F.raid = { T: 200, men: [{}, {}, {}].map(() => ({ down: false })), inside: false, told: false }; await step(10); await enter(F.shop); await step(20); F.raid = null; },
    };

    const home = async () => {
      const h = pl();
      g.god = true; g.custody.abort(); g.police.setWanted(0); g.hud.closeShop();
      if (g.interior) g.interiors.leave(true);
      at(14); g.money = 3000; near(-60, 700); h.health = 100;
      inp.down.clear(); inp.pressed.clear(); inp.buttons = 0;
      await step(5);
    };
    const over = async (how) => {
      const h = pl();
      if (how === 'mort') { g.god = false; h.armor = 0; h.hurt(5000); g.god = true; } else g.busted();
      for (let k = 0; k < 300 && h.dead; k++) { await step(3); await wait(5); }
      const C = g.custody;
      for (let k = 0; k < 1800 && C.C; k++) {
        await step(5);
        if (C.C && C.C.ph === 'cell' && C.C.fetchT > C.C.t + 2) C.C.fetchT = C.C.t + 2;
        if (g.hud.shopOpen) { g.hud.closeShop(); await wait(60); }
      }
      await wait(100); await step(40);
      g.police.setWanted(0);
    };
    // Free: up, in a street, nothing left on the screen, the keys move him.
    const left = async () => {
      const h = pl(), bad = [], shown = (id) => { const e = g.hud.el[id]; return e && e.style.display && e.style.display !== 'none'; };
      await until(() => !h.rag && !h.getup, 300);
      for (const k of ['dead', 'busy', 'cuffed', 'surrender', 'boarding', 'climbCar', 'vault', 'choke', 'stow', 'drag', 'sit', 'wrest', 'sky', 'fish', 'tramRide', 'swim', 'shield', 'prone', 'vehicle', 'pet']) if (h[k]) bad.push(k);
      if (g.interior) bad.push(`dedans ${g.interior.def.id}`);
      if (g.hud.shopOpen) bad.push('menu ouvert');
      if (g.attractions.riding) bad.push('grande roue');
      for (const id of ['progress', 'meter']) if (shown(id)) bad.push(`${id} à l’écran`);
      if (+g.hud.el.fade.style.opacity > 0.01) bad.push('écran noir');
      if (!h.h.root.visible || h.h.root.parent !== g.scene) bad.push('invisible');
      if (!g.grid.reachable(h.x, h.z)) bad.push('hors des rues');
      let far = 0;
      for (let k = 0; k < 4 && far < 1.5; k++) {
        const x = h.x, z = h.z;
        g.cam.yaw += Math.PI / 2;
        inp.down.add('KeyW'); await step(40); inp.down.delete('KeyW');
        far = Math.max(far, Math.hypot(h.x - x, h.z - z));
      }
      if (far < 1.5) bad.push('ne marche pas');
      return bad;
    };
    // One go: the activities named one after the other, then the end.
    T.run = async (list, how) => {
      await home(); errs.length = 0;
      const bad = [];
      for (const k of list) { try { await A[k](); } catch (e) { bad.push(`${k} : ${e.message}`); } if (g.interior && k !== list[list.length - 1]) g.interiors.leave(true); }
      await over(how);
      bad.push(...await left(), ...errs);
      return [...new Set(bad)];
    };
    return Object.keys(A);
  });

  // ---- The goes ----------------------------------------------------------------
  const only = process.argv[2] ? process.argv[2].split(',') : names;
  const plan = [];
  only.forEach((k, i) => { plan.push([[k], 'mort']); if (i % 3 === 0) plan.push([[k], 'arrêt']); });
  const mix = +(process.env.MIX ?? (process.argv[2] ? 0 : 12));
  for (let i = 0; i < mix; i++) plan.push([[names[(i * 7 + 2) % names.length], names[(i * 5 + 11) % names.length]], 'mort']);
  let failed = 0;
  for (const [list, how] of plan) {
    const bad = await page.evaluate(([l, h]) => window.__act.run(l, h), [list, how]);
    if (bad.length) failed++;
    console.log(`${bad.length ? 'NON' : 'oui'} ${list.join(' puis ')}, ${how}${bad.length ? ' : ' + bad.join(' ; ') : ''}`);
  }
  console.log(`${plan.length - failed} / ${plan.length}`);
  await browser.close();
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
