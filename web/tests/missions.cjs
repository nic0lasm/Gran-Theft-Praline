// Test of the story: the ten missions played end to end by a bot, and lost
// once at every step (dead, arrested, too late in turn) to be taken up
// again from the checkpoint (missions.js, ui/retry.js).
//
// The bot takes short cuts (it is put where it has to go, the cars and the
// men are damaged directly): what is tested is the chain of the steps, that
// nothing throws on the way, and what is given back after a failure.
//
// usage: node tests/missions.cjs [from] [to]   (from web/, with playwright)
// env: BASE (default http://localhost:5173), FAIL=0 (never lost)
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
    // (no drawing: the test is about the story)
    const P = WebGL2RenderingContext.prototype;
    for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements']) P[k] = function () {};
  });
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.waitForFunction(() => window.__ready, null, { timeout: 600000, polling: 250 });
  const res = await page.evaluate(async ({ from, to, fail }) => {
    const g = window.__gtp, out = { missions: [], retries: [] };
    g.renderer.setAnimationLoop(null);
    document.getElementById('btn-new').click();
    // The waits (3.5 s before a fade) twenty times shorter.
    const timer = window.setTimeout.bind(window);
    window.setTimeout = (f, t, ...a) => timer(f, (t || 0) * 0.05, ...a);
    const wait = (ms) => new Promise((r) => timer(r, ms));
    const me = () => g.player, errs = new Map();
    const step = async (n) => {
      for (let i = 0; i < n; i++) {
        if (i % 10 === 0) await wait(1);
        try { g.update(1 / 60); } catch (e) { errs.set(e.message, (errs.get(e.message) || 0) + 1); }
        g.input.endFrame();
      }
    };
    const D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const put = (p) => {
      const h = me(), v = h.vehicle;
      if (!v) { h.x = p.x; h.z = p.z; h.y = 0; h.vx = h.vz = 0; if (h.rag) h.standUpNow(); return; }
      const r = g.grid.findNearest(p.x, p.z, (t) => t === 1, 60) || p, q = D(r, p) < 5 ? r : p;
      if (v.dyn) g.bodies.dyn.demote(v);
      v.x = h.x = q.x; v.z = h.z = q.z; v.vx = v.vz = 0;
    };
    const board = (v) => { const h = me(); if (h.vehicle) h.exitVehicle(true); h.x = v.x + 1.8; h.z = v.z; h.enterVehicle(v); h.hotwire = null; v.needsWire = false; };
    const parked = () => g.vehicles.filter((v) => v.parked && !v.def.bike && !v.dead && !v.isBoat && !v.def.van).sort((a, b) => D(a, me()) - D(b, me()))[0];
    const { MISSIONS } = await import('/src/systems/missions.js');
    const god = (on) => { g.god = on; };

    // Lost here, and taken up again.
    const lose = async (id, how) => {
      const h = me(), M = g.missions, S = M.saves.last, k = M.active.step, bad = [];
      if (how === 'mort') { god(false); h.armor = 0; h.hurt(5000); god(true); } else if (how === 'arrêté') g.busted(); else M.fail('Trop tard (essai).');
      if (M.active) bad.push('toujours en cours');
      for (let q = 0; q < 200 && !g.retry.open; q++) { await step(3); await wait(5); }
      if (!g.retry.open) bad.push('rien de proposé');
      else {
        await wait(500);
        g.input.pressed.add('Enter'); g.retry.keys(g.input); g.input.endFrame();
        await wait(60);
        const a = M.active;
        if (!a) bad.push('mission perdue');
        else {
          if (a.step < S.step) bad.push(`étape ${a.step} au lieu de ${S.step}`);
          if (D(h, S) > 4) bad.push(`à ${D(h, S).toFixed(1)} m du point`);
          if (!!S.car !== !!h.vehicle) bad.push('sa voiture');
          if (S.car && S.car.key && a.d[S.car.key] !== h.vehicle) bad.push('la voiture de la mission');
          if (a.step === S.step && g.money !== S.money) bad.push('son argent');
        }
        if (h.dead || g.paused || h.busy || h.cuffed || g.interior || g.custody.C) bad.push('encore pris');
        if (!h.vehicle && !g.grid.reachable(h.x, h.z)) bad.push('hors des rues');
      }
      out.retries.push({ id, k, how, bad });
      await step(20);
    };

    god(true);
    for (let i = from; i < to; i++) {
      const h = me(), def = MISSIONS[i], M = g.missions, done = new Set(), hows = ['mort', 'arrêté', 'trop tard'];
      M.index = i; errs.clear();
      g.police.setWanted(0); if (h.vehicle) h.exitVehicle(true);
      const c = g.world.pois.comptoir; h.x = c.x + c.nx * 2; h.z = c.z + c.nz * 2;
      await step(i === from ? 200 : 20);
      M.start(i);
      let last = -1, same = 0, stuck = null;
      for (let k = 0; k < 900 && M.active && M.active.def === def; k++) {
        const m = M.active, d = m.d, s = m.def.steps[m.step];
        if (m.step !== last) { last = m.step; same = 0; } else same++;
        if (same > 140) { stuck = `étape ${m.step} : ${document.getElementById('objective').textContent}`; break; }
        h.health = 100;
        if (fail && same === 0 && !done.has(m.step) && M.saves.last) { done.add(m.step); await lose(def.id, hows[done.size % 3]); last = -1; continue; }
        if (s.type === 'dialog') { g.input.pressed.add('Enter'); await step(3); }
        else if (s.type === 'steal') { board(d.van || parked()); await step(6); }
        else if (s.type === 'goto') {
          const p = typeof s.where === 'string' ? g.world.pois[s.where] : typeof s.where === 'function' ? s.where(g) : s.where;
          if (same > 6 && h.vehicle && !d.van) h.exitVehicle(true);
          if (d.van && !d.van.dead && h.vehicle !== d.van && (h.vehicle || same > 3)) board(d.van);
          if (p) put(p);
          await step(8);
        } else if (s.type === 'pickup') {
          if (h.vehicle) h.exitVehicle(true);
          const it = Object.values(d).find((o) => o && o.kind && o.active && o.mesh);
          if (it) put(it);
          await step(8);
        } else if (s.type === 'lose') { g.police.setWanted(0); await step(4); }
        else if (def.id === 'm2' && d.clerk) {
          const q = d.clerk, n = g.world.pois.pralus;
          h.weapon = 'pistol'; h.x = q.x + n.nx * 4; h.z = q.z + n.nz * 4; h.heading = Math.atan2(q.x - h.x, q.z - h.z); g.cam.yaw = h.heading + Math.PI;
          g.input.buttons = 4; await step(20); g.input.buttons = 0;
        } else if (def.id === 'm4' && d.scooter) { d.scooter.damage(60); await step(6); }
        else if (def.id === 'm5' && d.van) { g.events.emit('vehicleShot', d.van); d.van.damage(300); await step(6); }
        else if (def.id === 'm6' && d.vans) { const v = d.vans.find((o) => !o.dead); if (v) v.damage(9999); await step(30); }
        else if (def.id === 'm7' && d.guards && !d.alarm) { d.guards[0].damage(500, 'player'); await step(20); }
        else if (def.id === 'm7' && d.acc && !d.caseAt) { if (d.acc.inVehicle) d.car.damage(400); else if (same > 40) put(d.acc); await step(20); }
        else if (def.id === 'm9' && !d.van) { const v = g.vehicles.find((o) => o.type === 'utilitaire' && !o.dead); if (v) { v.paint = 0x1f3d2b; board(v); } await step(6); }
        else if (def.id === 'm10' && d.baron && d.baron.inVehicle) { d.boss.damage(200); await step(10); }
        else if (def.id === 'm10' && d.goons && d.goons.length) { for (const q of d.goons) if (!q.dead) q.damage(500, 'player'); await step(30); }
        else await step(10);
      }
      out.missions.push({ id: def.id, ok: M.index > i && !errs.size && !stuck, stuck, errs: [...errs].map(([m, n]) => `${n}× ${m}`) });
      if (M.active) { M.fail('essai'); M.failed = null; }
    }
    return out;
  }, { from: +(process.argv[2] || 1) - 1, to: +(process.argv[3] || 10), fail: process.env.FAIL !== '0' });
  await browser.close();
  let bad = 0;
  for (const m of res.missions) { if (!m.ok) bad++; console.log(m.ok ? 'ok   ' : 'ÉCHEC', m.id, m.stuck || '', m.errs.join(' | ')); }
  for (const r of res.retries) if (r.bad.length) { bad++; console.log('ÉCHEC reprise', r.id, 'étape', r.k, `(${r.how})`, r.bad.join(', ')); }
  console.log(`missions ${res.missions.length}, reprises ${res.retries.length}, ${bad} en échec`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
