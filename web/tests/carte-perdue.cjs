// Test of a graphics card that lets go of the page (src/ui/recover.js).
//
// Loads the game (vite on BASE, default http://localhost:5173), starts a new
// game, moves the player and takes the page's WebGL context away: the game
// must be put aside, the page load itself again, and « Reprendre la partie »
// bring the player back where he was, with his money. Lost again and again,
// it stops loading itself and leaves a button.
//
//   node tests/carte-perdue.cjs          (exit code 1 when something fails)

const { chromium } = require('playwright');
let bad = 0;
const check = (what, ok) => { console.log((ok ? 'ok    ' : 'ÉCHEC ') + what); if (!ok) bad++; };
(async () => {
  const b = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 480, height: 270 } });
  p.on('pageerror', (e) => console.log('pageerror', e.message));
  await p.addInitScript(() => { localStorage.setItem('gran-theft-praline-quality-v3', 'basse'); const P = WebGL2RenderingContext.prototype; for (const k of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements', 'generateMipmap']) P[k] = () => {}; const ge = P.getExtension; P.getExtension = function (n) { return /multi_draw/.test(n) ? null : ge.call(this, n); }; });
  await p.goto((process.env.BASE || 'http://localhost:5173') + '/?bc1', { waitUntil: 'load' });
  const ready = () => p.waitForFunction(() => window.__ready, null, { timeout: 200000, polling: 250 });
  await ready();
  const title = () => p.evaluate(() => { const c = document.getElementById('btn-continue') || [...document.querySelectorAll('button')].find((x) => /Reprendre|Continuer/.test(x.textContent)); return [c && c.id, c && c.textContent, c && c.style.display]; });
  check('page neuve : pas de partie à reprendre', (await title())[2] === 'none');
  await p.evaluate(() => { document.getElementById('btn-new').click(); });
  const st = () => p.evaluate(() => { const g = window.__gtp; return { state: g.state, x: +g.player.x.toFixed(1), z: +g.player.z.toFixed(1), money: g.money, interior: g.interior ? g.interior.def.id : null }; });
  await p.evaluate((n) => { const g = window.__gtp; g.renderer.setAnimationLoop(null); g.money = 4321; g.player.health = 80; for (let i = 0; i < 30; i++) g.update(1 / 60); g.player.x += 60; g.player.z += 30; g.safeGround.land(g.player, 'test'); }, 0);
  const was = await st();
  for (let k = 0; k < 3; k++) {
    const nav = k < 2 ? p.waitForNavigation({ timeout: 60000 }) : null;
    await p.evaluate(() => { const gl = window.__gtp.renderer.getContext(); (gl.getExtension('WEBGL_lose_context')).loseContext(); });
    await p.waitForTimeout(600);
    const said = await p.evaluate(() => { const l = document.getElementById('lost'); return l ? [l.innerText, !!l.querySelector('button')] : ['', false]; });
    check(`perte ${k + 1} : message affiché${nav ? '' : ', avec un bouton, sans rechargement'}`, said[0].length > 0 && said[1] === !nav);
    if (!nav) break;
    await nav; await ready();
    const t = await title();
    check(`perte ${k + 1} : partie proposée au retour`, t[1] === 'Reprendre la partie' && t[2] === 'block');
    if (k === 0) { await p.evaluate((id) => document.getElementById(id).click(), t[0]); await p.waitForTimeout(500); const now = await st(); check('même endroit, même argent', now.state === 'play' && Math.hypot(now.x - was.x, now.z - was.z) < 2 && now.money === was.money); }
  }
  await b.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
