// Upper facades of the street, straightened. Up close the photomesh walls
// melt: their surface wobbles and the aerial photos smear along it. Seen
// square on from the street, the same photomesh reads well. So each street
// facade near the player is photographed once, square on, by an orthographic
// camera (the photomesh only, from 2 m in front of the wall to 6 m
// behind it), and that picture goes on a flat wall standing on the footprint
// edge, from the cornice of our ground floor up to the eaves. The photomesh
// wall it replaces is cut away (street.js cut raster, up to the eaves, in a
// band along the facade), so roofs and cornices above the eaves stay.
// Pictures are retaken once as the player comes closer (finer tiles), and
// dropped when far away, which gives the photomesh wall back.

import * as THREE from 'three';
import { texture, uv, vec2, vec3, vec4, Fn, If, Discard, uniform } from 'three/tsl';
import { GROUND_FLOOR } from './facades.js';
import { detectWindows, windowMask, windowMeshes, whiteMask, wallTops } from './windows.js';
import { reliefMaterial, detectBalconies, balconyMeshes, balconyBands, DEPTH_PPM } from './balconies.js';

const NEAR = 55; // metres: take the picture within this distance
const SHARPEN = 22; // retake once within this distance, if taken farther
const FAR = 130; // drop beyond this distance
const MAX = 160; // pictures kept at most
const PPM = 36; // pixels per metre, at most
const MAXPX = 2048;
const IN_FRONT = 2, BEHIND = 6;
const CUT_FRONT = 4.5;
const BUILDING = 3; // ground code of the footprints (street.js)

export function createUpperFacades(gfx, city, street, facades, tiles) {
  const OPENINGS = !new URLSearchParams(location.search).has('plat');
  // ?photobrute: the pictures as taken, without the stone grain.
  const PIERRE = !new URLSearchParams(location.search).has('photobrute');
  const stoneMap = PIERRE ? new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/facade/large_sandstone_blocks_diff.jpg`) : null;
  if (stoneMap) { stoneMap.wrapS = stoneMap.wrapT = THREE.RepeatWrapping; stoneMap.colorSpace = THREE.SRGBColorSpace; stoneMap.anisotropy = 8; }
  const { meta, cut } = street;
  const group = new THREE.Group();
  group.name = 'facades-hautes';
  gfx.scene.add(group);

  // The walls to straighten: street segments with at least 2.5 m above the
  // ground floor's cornice.
  const walls = [];
  for (const sg of facades.list) {
    if (sg.L < 2.5 || !Number.isFinite(sg.eaves)) continue;
    const ga = city.heightAt(sg.ax, sg.az), gb = city.heightAt(sg.bx, sg.bz);
    const y0 = Math.max(ga, gb) + GROUND_FLOOR + 0.32;
    const y1 = sg.eaves;
    if (y1 - y0 < 2.5) continue;
    walls.push({ sg, y0, y1, cx: (sg.ax + sg.bx) / 2, cz: (sg.az + sg.bz) / 2, shot: null, dist: Infinity, cells: null, again: 0, takes: 0 });
  }

  // Cut cells of a wall: a band from 1.6 m inside the footprint to 4.5 m in
  // front of it (the melted walls lean out over the street), short of the corners, up to the eaves; in front of the
  // wall, higher: what hangs there above the eaves is the melted cornice.
  // Several walls may claim one cell. Map cell -> height above the eaves.
  const claims = new Map(); // cell -> Map(wall -> height)
  const cellsOf = (w) => {
    const { sg } = w;
    const cells = new Map();
    for (let s = 0.7; s <= sg.L - 0.7; s += 0.5) {
      for (let t = -1.6; t <= CUT_FRONT; t += 0.4) {
        const x = sg.ax + sg.dx * s + sg.nx * t, z = sg.az + sg.dz * s + sg.nz * t;
        const c = Math.floor((x - meta.x0) / meta.step), r = Math.floor((z - meta.z0) / meta.step);
        if (c < 0 || r < 0 || c >= meta.nx || r >= meta.nz) continue;
        const i = r * meta.nx + c, up = t >= 0.8 ? 2.5 : -0.1;
        // Out in the street, not into the building across.
        if (t > IN_FRONT && street.codes[i] === BUILDING) break;
        cells.set(i, Math.max(cells.get(i) ?? -Infinity, up));
      }
    }
    return cells;
  };
  const toHalf = THREE.DataUtils.toHalfFloat;
  const refresh = (i) => {
    let y = cut.base[i];
    const m = claims.get(i);
    if (m) for (const h of m.values()) y = Math.max(y, h);
    cut.data[i] = toHalf(y);
  };
  const claim = (w) => {
    w.cells ??= cellsOf(w);
    for (const [i, up] of w.cells) {
      if (!claims.has(i)) claims.set(i, new Map());
      claims.get(i).set(w, w.y1 + up);
      refresh(i);
    }
    cut.tex.needsUpdate = true;
  };
  const release = (w) => {
    for (const i of w.cells?.keys() || []) {
      const m = claims.get(i);
      if (!m) continue;
      m.delete(w);
      if (!m.size) claims.delete(i);
      refresh(i);
    }
    cut.tex.needsUpdate = true;
  };

  // The picture: an orthographic camera square on to the wall.
  const cam = new THREE.OrthographicCamera();
  // Its relief, for the balconies (balconies.js).
  const relief = reliefMaterial();
  const D = 30;
  const shoot = (w) => {
    const { sg, y0, y1 } = w;
    const h = y1 - y0;
    const k = Math.min(PPM, MAXPX / sg.L, MAXPX / h);
    const pw = Math.max(16, Math.round(sg.L * k)), ph = Math.max(16, Math.round(h * k));
    let rt = w.shot?.rt;
    if (!rt || rt.width !== pw || rt.height !== ph) {
      rt?.dispose();
      rt = new THREE.RenderTarget(pw, ph, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
      rt.texture.anisotropy = 8;
    }
    cam.left = -sg.L / 2; cam.right = sg.L / 2; cam.top = h / 2; cam.bottom = -h / 2;
    cam.near = D - IN_FRONT; cam.far = D + BEHIND;
    const cy = (y0 + y1) / 2;
    cam.position.set(w.cx + sg.nx * D, cy, w.cz + sg.nz * D);
    cam.up.set(0, 1, 0);
    cam.lookAt(w.cx, cy, w.cz);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const { renderer, scene } = gfx;
    const shown = scene.children.map((c) => c.visible);
    scene.children.forEach((c) => { c.visible = c === tiles.group; });
    const bg = scene.background, fog = scene.fog;
    scene.background = null;
    scene.fog = null;
    const prevTarget = renderer.getRenderTarget();
    const prevClear = renderer.getClearAlpha();
    const prevColor = renderer.getClearColor(new THREE.Color());
    // Tiles out of the player's view are kept but not drawn: draw them too.
    const extra = [];
    for (const t of tiles.activeTiles) {
      const sc = t.engineData?.scene;
      if (sc && !sc.parent) {
        tiles.group.add(sc);
        sc.updateMatrixWorld(true);
        extra.push(sc);
      }
    }
    cut.on.value = 0;
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, cam);
    // From the third take (the one the windows are found in), the relief.
    if (OPENINGS && w.takes >= 2) {
      const rw = Math.max(8, Math.round(sg.L * DEPTH_PPM)), rh = Math.max(8, Math.round(h * DEPTH_PPM));
      if (!w.reliefRt || w.reliefRt.width !== rw || w.reliefRt.height !== rh) {
        w.reliefRt?.dispose();
        w.reliefRt = new THREE.RenderTarget(rw, rh, { depthBuffer: true });
      }
      relief.origin.value.set(w.cx, cy, w.cz);
      relief.normal.value.set(sg.nx, 0, sg.nz);
      scene.overrideMaterial = relief.mat;
      renderer.setRenderTarget(w.reliefRt);
      renderer.clear();
      renderer.render(scene, cam);
      scene.overrideMaterial = null;
    }
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevColor, prevClear);
    cut.on.value = 1;
    for (const sc of extra) tiles.group.remove(sc);
    scene.background = bg;
    scene.fog = fog;
    scene.children.forEach((c, i) => { c.visible = shown[i]; });

    if (!w.shot) {
      const mat = new THREE.MeshBasicNodeMaterial({ fog: true });
      const map = rt.texture;
      // The openings, once found in the picture (windows.js).
      const mask = texture(whiteMask());
      // Holes of the picture (tiles missing) take the wall's colour.
      const fill = uniform(new THREE.Color(0.45, 0.4, 0.33));
      // A light unsharp mask: the photomesh textures are soft.
      const dx = vec2(1 / rt.width, 0), dy = vec2(0, 1 / rt.height);
      mat.colorNode = Fn(() => {
        const c = texture(map, uv());
        If(mask.r.lessThan(0.5), () => { Discard(); });
        If(c.a.lessThan(0.5).and(mask.g.lessThan(0.5)), () => { Discard(); });
        const blur = texture(map, uv().add(dx)).rgb.add(texture(map, uv().sub(dx)).rgb).add(texture(map, uv().add(dy)).rgb).add(texture(map, uv().sub(dy)).rgb).mul(0.25);
        const sharp = c.rgb.add(c.rgb.sub(blur).mul(0.7)).clamp(0, 1);
        // A hole: the mean of the picture around it (its mip levels, over
        // their coverage), else the wall's colour.
        const l5 = texture(map, uv()).level(5), l7 = texture(map, uv()).level(7);
        const around = l5.a.greaterThan(0.25).select(l5.rgb.div(l5.a), l7.a.greaterThan(0.1).select(l7.rgb.div(l7.a), vec3(fill)));
        let wall = sharp;
        if (PIERRE) {
          // The picture's broad colour (its melted detail at half strength)
          // over the grain and joints of cut stone, at its real size.
          const st = texture(stoneMap, uv().mul(vec2(sg.L, h)).div(3.2)).rgb.dot(vec3(0.3, 0.59, 0.11)).div(0.3);
          const low = texture(map, uv()).level(3).rgb;
          wall = low.mul(st.mul(0.45).add(0.55)).add(sharp.sub(low).mul(0.45)).clamp(0, 1);
        }
        // Under a balcony's railing: the wall's own colour, not the smear.
        let plain = vec3(fill);
        if (PIERRE) plain = plain.mul(texture(stoneMap, uv().mul(vec2(sg.L, h)).div(3.2)).rgb.dot(vec3(0.3, 0.59, 0.11)).div(0.3).mul(0.45).add(0.55));
        return vec4(mask.z.greaterThan(0.5).select(plain, c.a.greaterThan(0.5).select(wall, around)), 1);
      })();
      const geo = new THREE.PlaneGeometry(1, 1);
      const mesh = new THREE.Mesh(geo, mat);
      // Plane in the wall: x along the facade, y up, facing the street.
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(sg.dx, 0, sg.dz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(sg.nx, 0, sg.nz));
      m.scale(new THREE.Vector3(sg.L, h, 1));
      m.setPosition(w.cx + sg.nx * 0.02, cy, w.cz + sg.nz * 0.02);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(m);
      mesh.matrixWorldNeedsUpdate = true;
      mesh.visible = false;
      group.add(mesh);
      w.shot = { rt, mesh, mat, mask, fill, maskTex: null, rects: [], win: null };
    } else if (w.shot.rt !== rt) {
      w.shot.rt = rt;
    }
    // Shown, and the photomesh wall cut, from the second take: the first one
    // may miss tiles whose shaders were still compiling.
    w.takes++;
    if (w.takes === 2) {
      w.shot.mesh.visible = true;
      claim(w);
    }
    if (w.takes >= 2) measure(w);
  };
  // The wall's own colour (its brighter half: stone, not windows), for the
  // ground floor's stone below it.
  const measure = async (w) => {
    const rt = w.shot.rt;
    let px;
    try {
      px = await gfx.renderer.readRenderTargetPixelsAsync(rt, 0, 0, rt.width, rt.height);
    } catch (e) {
      console.warn('upper: lecture', e.message);
      return;
    }
    if (!w.shot || w.shot.rt !== rt) return;
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    const lum = [];
    for (let i = 0; i < px.length; i += 16) if (px[i + 3] > 200) lum.push(px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11);
    if (lum.length < 50) return;
    const sorted = Float32Array.from(lum).sort();
    const cut = sorted[Math.floor(sorted.length * 0.5)];
    let r = 0, g = 0, b = 0, n = 0;
    for (let i = 0; i < px.length; i += 16) {
      if (px[i + 3] <= 200 || px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 < cut) continue;
      r += lin(px[i]); g += lin(px[i + 1]); b += lin(px[i + 2]); n++;
    }
    if (n) facades.tint(w.sg, [r / n, g / n, b / n]);
    if (n) openings(w, px, rt, [r / n, g / n, b / n]);
    if (n && w.takes >= 3 && w.reliefRt) await balconies(w, [r / n, g / n, b / n]);
    if (globalThis.__upperLog) console.log('upper tint', w.takes, w.shot.win?.n, Math.round(w.cx), Math.round(w.cz), (r / n).toFixed(3), (g / n).toFixed(3), (b / n).toFixed(3), lum.length);
  };
  // The windows of the wall, opened in its picture, and the holes of the
  // picture filled.
  const openings = (w, px, rt, rgb) => {
    const { sg, y0, y1 } = w;
    const H = y1 - y0;
    const shot = w.shot;
    // A retake where they are not found keeps those found before.
    const found = OPENINGS && w.takes >= 3 ? detectWindows(px, rt.width, rt.height, sg.L, H, true) : [];
    if (found.length) {
      closeWindows(w);
      const win = windowMeshes(found, sg.L, H, rt.texture, rgb);
      // Frame of the wall: from its bottom left corner, on the picture plane.
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(sg.dx, 0, sg.dz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(sg.nx, 0, sg.nz));
      m.setPosition(sg.ax + sg.nx * 0.02, y0, sg.az + sg.nz * 0.02);
      win.matrixAutoUpdate = false;
      win.matrix.copy(m);
      win.matrixWorldNeedsUpdate = true;
      group.add(win);
      shot.win = { group: win, n: found.length };
      shot.rects = found;
      windows += found.length;
    }
    shot.tops = wallTops(px, rt.width, rt.height, H, Math.ceil(sg.L * 2));
    remask(w);
    shot.fill.value.setRGB(rgb[0] * 0.9, rgb[1] * 0.9, rgb[2] * 0.9);
  };
  const remask = (w) => {
    const shot = w.shot;
    const tex = windowMask(shot.rects, w.sg.L, w.y1 - w.y0, shot.tops, balconyBands(shot.balconies?.list || []));
    shot.mask.value = tex;
    shot.maskTex?.dispose();
    shot.maskTex = tex;
  };
  // The balconies of the wall, from its relief picture.
  const balconies = async (w, rgb) => {
    const rrt = w.reliefRt;
    let px;
    try {
      px = await gfx.renderer.readRenderTargetPixelsAsync(rrt, 0, 0, rrt.width, rrt.height);
    } catch {
      return;
    }
    if (!w.shot || w.reliefRt !== rrt) return;
    const { sg, y0, y1 } = w;
    const list = detectBalconies(px, rrt.width, rrt.height, sg.L, y1 - y0, w.shot.rects);
    if (!list.length && w.shot.balconies) return; // keep those found before
    closeBalconies(w);
    if (list.length) {
      const g = balconyMeshes(list, rgb);
      const m = new THREE.Matrix4().makeBasis(new THREE.Vector3(sg.dx, 0, sg.dz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(sg.nx, 0, sg.nz));
      m.setPosition(sg.ax + sg.nx * 0.02, y0, sg.az + sg.nz * 0.02);
      g.matrixAutoUpdate = false;
      g.matrix.copy(m);
      g.matrixWorldNeedsUpdate = true;
      group.add(g);
      w.shot.balconies = { group: g, list };
      balconyCount += list.length;
    }
    remask(w);
  };
  const closeBalconies = (w) => {
    const o = w.shot?.balconies;
    if (!o) return;
    group.remove(o.group);
    o.group.dispose();
    balconyCount -= o.list.length;
    w.shot.balconies = null;
  };
  let balconyCount = 0;
  const closeWindows = (w) => {
    const o = w.shot?.win;
    if (!o) return;
    group.remove(o.group);
    o.group.dispose();
    windows -= o.n;
    w.shot.win = null;
  };
  let windows = 0;
  const drop = (w) => {
    if (!w.shot) return;
    closeWindows(w);
    closeBalconies(w);
    w.reliefRt?.dispose();
    w.reliefRt = null;
    w.shot.maskTex?.dispose();
    group.remove(w.shot.mesh);
    w.shot.mesh.geometry.dispose();
    w.shot.mat.dispose();
    w.shot.rt.dispose();
    w.shot = null;
    w.dist = Infinity;
    if (w.takes >= 2) release(w);
    w.takes = 0;
    w.again = 0;
  };

  // Each frame: one picture at most, the nearest wall that needs one, once
  // the tiles around have arrived.
  const distTo = (w, p) => {
    const { sg } = w;
    const t = Math.min(sg.L, Math.max(0, (p.x - sg.ax) * sg.dx + (p.z - sg.az) * sg.dz));
    return Math.hypot(p.x - (sg.ax + sg.dx * t), p.z - (sg.az + sg.dz * t));
  };
  let shots = 0;
  // Only walls in view get their picture: the tiles there are the finest.
  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), sphere = new THREE.Sphere();
  const inView = (w) => {
    sphere.center.set(w.cx, (w.y0 + w.y1) / 2, w.cz);
    sphere.radius = Math.hypot(w.sg.L, w.y1 - w.y0) * 0.35;
    return frustum.intersectsSphere(sphere);
  };
  const step = (p, budget = 1) => {
    if (tiles.loadProgress < 1) return 0;
    const c = gfx.camera;
    c.updateMatrixWorld();
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    let n = 0;
    const want = [];
    for (const w of walls) {
      const d = distTo(w, p);
      // In front of the wall only: from behind there is nothing to see.
      const front = (p.x - w.cx) * w.sg.nx + (p.z - w.cz) * w.sg.nz > -2;
      if (w.shot && d > FAR) drop(w);
      // Retaken shortly after, then a few seconds later: pictures taken with
      // new materials may miss the tiles whose shaders were compiling.
      else if (w.again && performance.now() > w.again) want.push([-1, w]);
      else if (front && d < NEAR && inView(w) && (!w.shot || (d < SHARPEN && w.dist > SHARPEN * 1.5))) want.push([d, w]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [d, w] of want) {
      if (n >= budget) break;
      shoot(w);
      w.again = w.takes === 1 ? performance.now() + 700 : w.takes === 2 ? performance.now() + 3000 : 0;
      if (d >= 0) w.dist = d;
      n++;
      shots++;
    }
    // Too many pictures: drop the farthest.
    const live = walls.filter((w) => w.shot);
    if (live.length > MAX) {
      live.sort((a, b) => distTo(b, p) - distTo(a, p));
      for (const w of live.slice(0, live.length - MAX)) drop(w);
    }
    return n;
  };

  return {
    group,
    walls: walls.length,
    get live() { return walls.filter((w) => w.shot).length; },
    get shots() { return shots; },
    get windows() { return windows; },
    get balconies() { return balconyCount; },
    update: (p) => step(p, 1),
    // Everything near p at once (headless captures).
    all: (p) => step(p, Infinity),
    // Every picture again (headless captures, after the shaders compiled).
    retake: () => { for (const w of walls) if (w.shot) shoot(w); },
    // Debug: the walls that have a picture.
    debug: () => walls.filter((w) => w.shot).map((w) => ({ x: Math.round(w.cx), z: Math.round(w.cz), L: Math.round(w.sg.L), y0: +w.y0.toFixed(1), y1: +w.y1.toFixed(1), rt: [w.shot.rt.width, w.shot.rt.height], rtObj: w.shot.rt, bal: w.shot.balconies?.list?.map((b) => [b.s0, b.s1, b.y, b.b0, b.b1].map((v) => +v.toFixed(2))), mask: w.shot.maskTex?.image && [w.shot.maskTex.image.width, w.shot.maskTex.image.height, w.shot.maskTex.image.data.filter((v, i) => i % 4 === 2 && v > 0).length] })),
  };
}
