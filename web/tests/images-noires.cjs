// Test of black frames: no frame of the game may come out black.
//
// The scene is drawn in half floats (largest value 65504). A colour past it
// is infinity, and infinity minus infinity is NaN; the bloom blurred one
// such pixel over the screen and the grade turned it black: a glint of the
// sun on a car, a window or chrome blacked out the frame
// (render/hdrGuard.js). Loads the game (vite on BASE, default
// http://localhost:5173) with real drawing (software WebGL) and checks:
//  1. a hot pixel: a speck drawn at infinity, then at NaN, in front of the
//     camera: the frame must keep its light (not black, not washed white);
//  2. a glint: a clear-coated, a glass-like and a chrome plane lit by the
//     sun at a grazing angle, seen at the mirror angle: no infinity nor NaN
//     in the scene;
//  3. the play run (on foot, driving, wanted, police helicopter, the left
//     bank, the south): every few frames, the scene drawn and the bloom's
//     input hold no infinity nor NaN, and the frame on screen is not black
//     (its light collapsing against the frames before it).
//
// usage: node tests/images-noires.cjs [out.json]   (from web/, with playwright)
// env: BASE, QS (?sansphotos; '' for every street picture, ~9 GB), QUALITY (ultra; haute too), W/H (400×225), PHASES
// (walk,drive,combat,heli,rivegauche,sud), FRAMES (length factor, 0.5),
// EVERY (check one frame in, 2), ONE=1 (one browser for every phase), LOG=1.
// Exit code 1 on any failure, 2 if the software renderer lost its WebGL
// context on the way (out of memory: run again).
const { chromium } = require('playwright');
const fs = require('fs');
const base = process.env.BASE || 'http://localhost:5173';
const W = +(process.env.W || 400), H = +(process.env.H || 225);
const out = process.argv[2];
(async () => {
  // A browser with the game loaded, a new game started and the readings
  // hooked in. (One per phase of the run: the software renderer's memory
  // grows with the town it has seen.)
  const open = async () => {
    const browser = await chromium.launch({ channel: 'chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); if (process.env.LOG) console.log('console:', m.text().slice(0, 300)); });
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    await page.clock.setFixedTime(new Date('2026-12-11T11:00:00'));
    await page.addInitScript((q) => {
      localStorage.setItem('gran-theft-praline-quality-v3', q);
      let t = 31337; Math.random = () => { t |= 0; t = (t + 0x6d2b79f5) | 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r; return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
    }, process.env.QUALITY || 'ultra');
    // (?sansphotos: the street pictures' sharp models left out, else the software
    // renderer runs out of memory on the way, ~9 GB, and loses its context)
    await page.goto(base + '/' + (process.env.QS ?? '?sansphotos'), { waitUntil: 'load' });
    await page.waitForFunction(() => window.__ready, null, { timeout: 600000, polling: 250 });

    // ---- In the page: drawing, readings, checks ------------------------------
    await page.evaluate(async () => {
      const g = window.__gtp, R = g.renderer, gl = R.getContext();
      // (the software renderer's own memory can run out: the context is lost,
      // every frame black until it is back, and the game's released pixels
      // cannot be uploaded again: not a frame of the game's own making)
      window.__lost = 0;
      R.domElement.addEventListener('webglcontextlost', () => { window.__lost++; });
      g.renderer.setAnimationLoop(null);
      document.getElementById('btn-new').click();
      g.gfx.software = false; // (draw every frame, as on a GPU)
      // (three as the game loaded it: the same module, not a second copy)
      const THREE = window.__THREE || (window.__THREE = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/deps\/three\.js(\?|$)/.test(n)) || '/node_modules/.vite/deps/three.js'));
      const Y = [0.2126, 0.7152, 0.0722];
      // Bad values (infinity, NaN) and the mean light of a half float target.
      const scan = (rt) => {
        const w = rt.width, h = rt.height, half = rt.texture.type === THREE.HalfFloatType;
        const buf = half ? new Uint16Array(w * h * 4) : new Uint8Array(w * h * 4);
        R.readRenderTargetPixels(rt, 0, 0, w, h, buf);
        let nan = 0, inf = 0, s = 0, n = 0, mx = 0;
        for (let i = 0; i < buf.length; i += 4) {
          let l = 0, bad = false;
          for (let c = 0; c < 3; c++) {
            const v = buf[i + c];
            if (half) {
              if ((v & 0x7c00) === 0x7c00) { if (v & 0x3ff) nan++; else inf++; bad = true; } else { const x = THREE.DataUtils.fromHalfFloat(v); l += Y[c] * x; if (x > mx) mx = x; }
            } else l += (Y[c] * v) / 255;
          }
          if (!bad) { s += l; n++; }
        }
        return { nan, inf, mean: n ? s / n : 0, max: Math.round(mx) };
      };
      // The frame on screen: mean light and share of black pixels.
      const screen = () => {
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let s = 0, dark = 0, white = 0;
        for (let i = 0; i < px.length; i += 4) {
          const l = (Y[0] * px[i] + Y[1] * px[i + 1] + Y[2] * px[i + 2]) / 255;
          s += l; if (l < 0.02) dark++; if (l > 0.97) white++;
        }
        const n = w * h;
        return { mean: +(s / n).toFixed(4), dark: +(dark / n).toFixed(3), white: +(white / n).toFixed(3) };
      };
      // Readings hooked on the post passes (the scene's target, the bloom's
      // input) and on the last pass (the screen), for the frames checked.
      const T = (window.__nt = { on: false, scene: null, bloom: null, screen: null });
      const hook = () => {
        const C = g.gfx.composer;
        if (!C) return;
        for (const p of C.passes) {
          if (p.__nt) continue;
          p.__nt = 1;
          const f = p.render;
          const isScene = p === C.passes[0], isBloom = p === g.gfx.bloom;
          p.render = function (r, wb, rb, dt, mask) {
            if (T.on && isBloom) T.bloom = scan(rb);
            const res = f.call(this, r, wb, rb, dt, mask);
            if (T.on && isScene) T.scene = scan(rb);
            if (T.on && this.renderToScreen) T.screen = screen();
            return res;
          };
        }
      };
      // pre: called between the update and the drawing (a camera put by hand).
      window.__frame = (check, pre) => {
        hook();
        T.on = !!check; T.scene = T.bloom = T.screen = null;
        g.update(1 / 60);
        if (pre) pre();
        g.gfx.render(1 / 60, g.sky.night, g.interior ? (g.interior.B.lightsOff ? 'dark' : true) : false);
        if (check && !T.screen) T.screen = screen(); // (no composer: drawn straight on the canvas)
        T.on = false;
        return check ? { scene: T.scene, bloom: T.bloom, screen: T.screen, lost: window.__lost || (gl.isContextLost() ? 1 : 0) } : null;
      };
      window.__frames = async (n) => { for (let i = 0; i < n; i++) { if (i % 8 === 0) await new Promise((r) => setTimeout(r, 1)); window.__frame(false); } };
      await window.__frames(90);
    });
    return { browser, page };
  };
  const errors = [];
  let { browser, page } = await open();

  const fails = [], lost = [];
  const result = { W, H, quality: process.env.QUALITY || 'ultra', hot: {}, glint: [], phases: {} };

  // ---- 1. A hot pixel -------------------------------------------------------
  result.hot = await page.evaluate(async () => {
    const g = window.__gtp, THREE = window.__THREE, out = {};
    for (const mode of ['aucun', 'inf', 'nan']) {
      let m = null;
      if (mode !== 'aucun') {
        // (uZero: 0 the compiler cannot see, so the NaN is made on the GPU)
        const col = mode === 'inf' ? 'vec4(vec3(1e30 / (uZero + 1e-30) * 1e9), 1.0)' : 'vec4(vec3(sqrt(uZero - 1.0)), 1.0)';
        m = new THREE.Mesh(new THREE.PlaneGeometry(0.012, 0.012), new THREE.ShaderMaterial({
          uniforms: { uZero: { value: 0 } },
          vertexShader: 'void main(){ gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
          fragmentShader: 'uniform float uZero; void main(){ gl_FragColor = ' + col + '; }',
        }));
        const cam = g.camera;
        m.position.copy(cam.position).add(new THREE.Vector3(0.03, 0.02, -1).applyQuaternion(cam.quaternion));
        m.quaternion.copy(cam.quaternion);
        m.frustumCulled = false;
        g.scene.add(m);
        m.updateMatrixWorld(true);
      }
      let r = null;
      for (let i = 0; i < 4; i++) r = window.__frame(i === 3);
      out[mode] = r;
      if (m) { g.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
      await window.__frames(4);
    }
    return out;
  });
  const ref = result.hot.aucun.screen;
  for (const mode of ['inf', 'nan']) {
    const s = result.hot[mode].screen;
    const ok = s.mean > ref.mean * 0.6 && s.mean < ref.mean * 1.6 && s.dark < Math.max(0.2, ref.dark * 2);
    console.log(`pixel chaud ${mode} : écran ${s.mean} (sans : ${ref.mean}), noir ${s.dark}, ${ok ? 'OK' : 'ÉCHEC'}`);
    if (!ok) fails.push(`pixel chaud ${mode} : écran ${JSON.stringify(s)} contre ${JSON.stringify(ref)}`);
  }

  // ---- 2. A glint of the sun ----------------------------------------------
  // A smooth surface lit and seen at a grazing angle (a car's flank, a window
  // down the street) reflects the sun at its sharpest: the GGX peak.
  result.glint = await page.evaluate(async () => {
    const g = window.__gtp, THREE = window.__THREE, out = [];
    const cam = g.camera;
    const dir = g.sky.uniforms.sunDir.value.clone().normalize(); // towards the sun
    const mats = {
      vernis: new THREE.MeshPhysicalMaterial({ color: 0x7a1010, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 }),
      vitre: new THREE.MeshStandardMaterial({ color: 0x9fb4bf, roughness: 0.05, metalness: 0.2 }),
      chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 1 }),
    };
    const save = { p: cam.position.clone(), q: cam.quaternion.clone(), fov: cam.fov };
    // (any direction square to the sun's)
    const perp = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    if (perp.lengthSq() < 0.5) perp.set(1, 0, 0);
    const c = new THREE.Vector3(g.player.x, 70, g.player.z); // (high up: nothing shades it)
    for (const [name, mat] of Object.entries(mats)) {
      let worst = { nan: 0, inf: 0, max: 0 };
      for (const inc of [80, 85, 88]) { // the sun's angle off the surface's normal
        const a = (inc * Math.PI) / 180;
        const N = dir.clone().multiplyScalar(Math.cos(a)).addScaledVector(perp, Math.sin(a)).normalize();
        const plane = new THREE.Mesh(new THREE.PlaneGeometry(30, 30), mat);
        plane.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), N);
        plane.position.copy(c);
        g.scene.add(plane);
        plane.updateMatrixWorld(true);
        // the sun's light bounced off it: R = reflect(-dir, N)
        const R = dir.clone().negate().addScaledVector(N, 2 * dir.dot(N)).normalize();
        const steps = [0, 0.002, -0.002, 0.005];
        for (let i = 0; i < 3 + steps.length; i++) {
          const k = steps[Math.max(0, i - 3)];
          const f = window.__frame(i >= 3, () => {
            const r = R.clone().addScaledVector(perp, k).normalize();
            cam.position.copy(c).addScaledVector(r, 40);
            cam.fov = 4; cam.updateProjectionMatrix();
            cam.lookAt(c); cam.updateMatrixWorld(true);
          });
          if (f && f.scene) { worst.nan += f.scene.nan; worst.inf += f.scene.inf; worst.max = Math.max(worst.max, f.scene.max); }
        }
        g.scene.remove(plane);
        plane.geometry.dispose();
      }
      out.push({ name, ...worst });
    }
    cam.position.copy(save.p); cam.quaternion.copy(save.q); cam.fov = save.fov; cam.updateProjectionMatrix();
    await window.__frames(8);
    return out;
  });
  for (const r of result.glint) {
    const ok = r.nan === 0 && r.inf === 0;
    console.log(`reflet ${r.name} : ${r.inf} infinis, ${r.nan} NaN, max ${r.max}, ${ok ? 'OK' : 'ÉCHEC'}`);
    if (!ok) fails.push(`reflet ${r.name} : ${r.inf} infinis, ${r.nan} NaN dans la scène`);
  }

  // ---- 3. The play run --------------------------------------------------------
  const phases = (process.env.PHASES || 'walk,drive,combat,heli,rivegauche,sud').split(',');
  const K = +(process.env.FRAMES || 0.5), EVERY = +(process.env.EVERY || 2);
  for (const ph of phases) {
    const t0 = Date.now();
    if (ph !== phases[0] && !process.env.ONE) { await browser.close(); ({ browser, page } = await open()); }
    const r = await page.evaluate(async ({ ph, K, EVERY }) => {
      const g = window.__gtp, input = g.input, pl = () => g.player;
      const checks = [];
      let n = 0;
      const step = async (rec = true) => {
        if (++n % 8 === 0) await new Promise((r) => setTimeout(r, 1));
        const f = window.__frame(rec && n % EVERY === 0);
        if (f) checks.push({ i: n, at: [Math.round(pl().x), Math.round(pl().z)], ...f });
      };
      const tele = (x, z) => {
        const gr = g.world.grid, i = gr.navIndexNear(x, z);
        if (i >= 0) { x = gr.minX + ((i % gr.nw) + 0.5) * gr.navS; z = gr.minZ + (Math.floor(i / gr.nw) + 0.5) * gr.navS; }
        const p = pl(); if (p.vehicle) p.exitVehicle(true);
        p.x = x; p.z = z; if (p.root) p.root.position.set(x, p.root.position.y, z);
      };
      const info = {};
      if (ph === 'walk') {
        input.down.add('KeyW');
        for (let i = 0; i < 600 * K; i++) { if (i % 200 === 100) { input.down.delete('KeyW'); input.down.add('KeyA'); } if (i % 200 === 130) { input.down.delete('KeyA'); input.down.add('KeyW'); } await step(); }
        input.down.clear();
      } else if (ph === 'drive') {
        const p = pl(), V = g.vehicles[0].constructor, gr = g.world.grid;
        const B = g.scene.getObjectByName('bartholdi-bassin');
        const tx = B ? B.position.x : -60, tz = B ? B.position.z - 40 : -700;
        let path = null;
        for (const [ax, az] of [[tx, tz], [-150, -400], [-150, -300], [-100, 200]]) { path = gr.findPath(p.x, p.z, ax, az, 2000000, 1.3); if (path && path.length > 3) break; }
        if (!path || path.length < 4) return { err: 'pas de chemin' };
        const pts = path.map((q) => (Array.isArray(q) ? { x: q[0], z: q[1] } : q));
        const s0 = pts[0], s1 = pts[1];
        const v = new V('berline', s0.x, s0.z, Math.atan2(s1.x - s0.x, s1.z - s0.z));
        g.addVehicle(v);
        p.enterVehicle(v);
        for (let i = 0; i < 30; i++) await step(false);
        let k = 1;
        for (let i = 0; i < 1800 * K; i++) {
          while (k < pts.length - 1 && Math.hypot(pts[k].x - v.x, pts[k].z - v.z) < 9) k++;
          const tgt = pts[k];
          const fw = new g.camera.position.constructor(0, 0, 1).applyQuaternion(v.mesh.quaternion);
          const dx = tgt.x - v.x, dz = tgt.z - v.z;
          const ang = Math.atan2(fw.z * dx - fw.x * dz, fw.x * dx + fw.z * dz);
          for (const key of ['KeyA', 'KeyD', 'KeyW', 'KeyS']) input.down.delete(key);
          const spd = Math.hypot(v.vx || 0, v.vz || 0) || Math.abs(v.speed || 0);
          if (Math.abs(ang) > 0.08) input.down.add(ang > 0 ? 'KeyA' : 'KeyD');
          if (spd < (Math.abs(ang) > 0.5 ? 6 : 14)) input.down.add('KeyW');
          else if (spd > 16) input.down.add('KeyS');
          await step();
          if (k >= pts.length - 1 && Math.hypot(pts[k].x - v.x, pts[k].z - v.z) < 12) break;
        }
        input.down.clear();
        info.driven = Math.round(Math.hypot(v.x - s0.x, v.z - s0.z));
      } else if (ph === 'combat') {
        const p = pl(); if (p.vehicle) { p.exitVehicle(true); for (let i = 0; i < 30; i++) await step(false); }
        g.police.setWanted(3, p.x, p.z);
        for (let i = 0; i < 900 * K; i++) { if (i % 300 === 0) g.police.setWanted(3, p.x, p.z); await step(); }
        g.police.setWanted(0, p.x, p.z);
        if (g.police.clear) g.police.clear();
      } else if (ph === 'heli') {
        const p = pl(); if (p.vehicle) { p.exitVehicle(true); for (let i = 0; i < 30; i++) await step(false); }
        const Hs = g.helis; Hs.update(1 / 60); const h = Hs.list[0];
        if (!h) return { err: 'pas d’hélicoptère' };
        p.x = h.x + 3; p.z = h.z; for (let i = 0; i < 5; i++) await step(false);
        Hs.board(p, h); for (let i = 0; i < 5; i++) await step(false);
        const A = [-470, 1300], B = [-200, -700], m = Math.round(1500 * K), hd = Math.atan2(B[0] - A[0], B[1] - A[1]);
        const put = (t) => { h.engine = true; h.rotorK = 1; h.landed = false; h.x = A[0] + (B[0] - A[0]) * t; h.z = A[1] + (B[1] - A[1]) * t; h.y = 160; h.vy = 0; h.heading = hd; h.vx = ((B[0] - A[0]) / m) * 60; h.vz = ((B[1] - A[1]) / m) * 60; };
        for (let i = 0; i < 60; i++) { put(0); await step(false); }
        for (let i = 0; i < m; i++) { put(i / m); await step(); }
        info.inHeli = p.vehicle === h;
        if (p.vehicle) { p.exitVehicle(true); }
      } else {
        const at = { rivegauche: [398, 281], sud: [-480, 1150], vieux: [-860, 300], plateau: [-310, -1340], fourviere: [-990, 125] }[ph];
        if (!at) return { err: 'phase inconnue' };
        tele(at[0], at[1]);
        for (let i = 0; i < 200; i++) await step(false);
        input.down.add('KeyW');
        for (let i = 0; i < 480 * K; i++) { if (i % 160 === 80) { input.down.delete('KeyW'); input.down.add('KeyD'); } if (i % 160 === 110) { input.down.delete('KeyD'); input.down.add('KeyW'); } await step(); }
        input.down.clear();
      }
      return { checks, info };
    }, { ph, K, EVERY });
    if (r.err) { fails.push(`${ph} : ${r.err}`); console.log(ph, r.err); continue; }
    // Black: the light collapses against the frames before (or the frame is
    // all but black); bad values: anywhere in the scene or the bloom's input.
    const bad = [];
    const means = [];
    // (the loss is told a few frames late: the black frames just before it are its own)
    const lostAt = (r.checks.find((c) => c.lost) || {}).i ?? null;
    for (const c of r.checks) {
      if (lostAt !== null && c.i >= lostAt - 60) break;
      const s = c.screen;
      const prev = means.slice(-12).sort((a, b) => a - b);
      const med = prev.length ? prev[prev.length >> 1] : s.mean;
      const black = (s.dark > 0.85 && s.mean < 0.03) || (prev.length >= 4 && s.mean < med * 0.35 && s.dark > 0.4);
      const nan = (c.scene ? c.scene.nan + c.scene.inf : 0) + (c.bloom ? c.bloom.nan + c.bloom.inf : 0);
      if (black || nan) bad.push({ i: c.i, at: c.at, screen: s, med: +med.toFixed(4), scene: c.scene && { nan: c.scene.nan, inf: c.scene.inf }, bloom: c.bloom && { nan: c.bloom.nan, inf: c.bloom.inf }, black });
      means.push(s.mean);
    }
    const sorted = means.slice().sort((a, b) => a - b);
    if (lostAt !== null) { lost.push(`${ph} (image ${lostAt})`); console.log(`${ph} : contexte WebGL perdu à l'image ${lostAt} (mémoire du rendu logiciel), la suite n'est pas vérifiée`); }
    result.phases[ph] = { lostAt, checked: r.checks.length, s: Math.round((Date.now() - t0) / 1000), info: r.info, minMean: sorted[0], medMean: sorted[sorted.length >> 1], bad: bad.slice(0, 30), nBad: bad.length };
    console.log(`${ph} : ${r.checks.length} images vérifiées en ${result.phases[ph].s} s, lumière min ${sorted[0]} méd ${sorted[sorted.length >> 1]}, ${bad.length} mauvaises${bad.length ? ' ' + JSON.stringify(bad.slice(0, 3)) : ''}`);
    if (bad.length) fails.push(`${ph} : ${bad.length} images noires ou à valeurs NaN/infinies (première ${JSON.stringify(bad[0])})`);
  }

  result.errors = errors.slice(0, 20);
  result.fails = fails;
  result.lost = lost;
  if (out) fs.writeFileSync(out, JSON.stringify(result, null, 1));
  console.log(fails.length ? `ÉCHEC (${fails.length})\n- ${fails.join('\n- ')}` : lost.length ? `NON CONCLUANT : contexte WebGL perdu (${lost.join(', ')}), relancer` : 'OK : aucune image noire');
  await browser.close();
  // (2: the software renderer lost its context, nothing to say on the game)
  process.exit(fails.length ? 1 : lost.length ? 2 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
