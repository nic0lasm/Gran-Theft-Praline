// Shadow casters whose shadow cannot reach the view.
//
// The sun's shadow map covers a square of ground round the player, and
// three draws into it everything inside, also what stands behind the
// camera: half the casters, or more, for shadows nobody sees. Here a
// caster's sphere is swept along the sunlight down to the ground (the
// longest its shadow can fall, the relief under it counted); when that
// whole capsule lies outside one plane of the main camera's frustum, its
// shadow lands out of view and it is left out of the map. The batches
// (people, car parts) are tested instance by instance the same way.
//
// The mirrors and the probe read the same map one frame later: a shadow
// seen only in a reflection, out of the view itself, may be missing there.
//
// The cache (shadowCache): most casters never move (buildings, shop
// fronts, trees, furniture: nine draws in ten of the map). Their depth is
// drawn once into a copy of the map, every caster within the map's square
// (this cull off), and each frame the copy is put back and only the rest
// drawn on top: people, cars, whatever moved. For that the map stays put:
// its centre snapped to SNAP metres, the sun's direction kept until it
// turned by TURN. The static part is drawn again when the centre jumps, the
// sun turned, a cached caster moved (it is drawn each frame from then on:
// `hot`), went away or hid, changed what it draws in place (geometry,
// range, material: drawn over the copy meanwhile), or many new ones came,
// or a texture its depth shader reads changed (shadowWatch: the blocks'
// crossfades).

import * as THREE from 'three';
import { reliefAt } from '../world/relief.js';
import { superPass } from './chunker.js';
import { asked } from './cellTest.js';

// (skinned: the people's avatars tested as well, their sphere set round the
// waist wide enough for any pose, avatar.js; behind the camera their
// shadow falls out of view as anything else's, and their bones are then
// not worked out for the map either; off for comparisons)
export const shadowCull = { on: true, skinned: true, tested: 0, hidden: 0 };
export const shadowCache = { on: true, statics: 0, refreshes: 0, skipped: 0, why: '' };
const SNAP = 16; // m
const TURN = Math.cos((0.25 * Math.PI) / 180);
const STILL = 45; // frames a new caster must stay put before it is cached
const GAP = 0.25, NEW_MAX = 40; // s between two redraws for a caster moved; new casters before one

const _frustum = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere();
let live = false, active = false, dx = 0, dy = -1, dz = 0, sinE = 1;
const MAX_LEN = 400; // m along the light (past the shadow map anyway)

// Once per frame, before the main view (and its shadow map) is drawn.
export function shadowCullFrame(camera, sun) {
  shadowCull.tested = shadowCull.hidden = 0;
  live = false;
  if (sun && sun.castShadow) snapSun(sun);
  if (!shadowCull.on || !sun || !sun.castShadow) return;
  const p = sun.position, t = sun.target.position;
  dx = t.x - p.x; dy = t.y - p.y; dz = t.z - p.z;
  const l = Math.hypot(dx, dy, dz);
  if (!(l > 0)) return;
  dx /= l; dy /= l; dz /= l;
  sinE = -dy;
  if (sinE < 0.03) return; // (a sun on the horizon: shadows without end)
  _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _frustum.setFromProjectionMatrix(_m, camera.coordinateSystem, camera.reversedDepth);
  live = true;
}

// (the same with the sphere in S: x, y, z, r; see occlusion.js Q)
export const S = new Float64Array(4);
export function shadowOutS() { return shadowOut(S[0], S[1], S[2], S[3]); }

// The capsule from (x, y, z) radius r down the light: out of the view?
export function shadowOut(x, y, z, r) {
  // (down to y 0 under the relief's lowest: the ground the shadow may reach)
  const len = Math.min(MAX_LEN, Math.max(0, y + r) / sinE + r);
  const bx = x + dx * len, by = y + dy * len, bz = z + dz * len;
  const planes = _frustum.planes;
  for (let k = 0; k < 6; k++) {
    const pl = planes[k], n = pl.normal;
    if (n.x * x + n.y * y + n.z * z + pl.constant < -r && n.x * bx + n.y * by + n.z * bz + pl.constant < -r) return true;
  }
  return false;
}

function bent(m) {
  const one = (q) => !(q && q.defines && 'NO_BEND' in q.defines);
  return Array.isArray(m) ? one(m[0]) : one(m);
}

// For the batches (batchCull.js): is the sun's map being drawn now?
export function shadowCullLive() { return active; }

// An object's sphere in the world, the relief under it added and grown by
// its rise across it (kept while the object's matrix stays).
function casterOut(o) {
  const mw = o.matrixWorld.elements, v = o.isInstancedMesh ? o.instanceMatrix.version : -1;
  let c = o._sc;
  if (!c || c.v !== v || c.m[0] !== mw[0] || c.m[12] !== mw[12] || c.m[13] !== mw[13] || c.m[14] !== mw[14] || c.m[2] !== mw[2] || c.m[10] !== mw[10]) {
    const geo = o.geometry;
    if (o.boundingSphere !== undefined) { if (!o.boundingSphere) o.computeBoundingSphere(); _s.copy(o.boundingSphere); } else { if (!geo.boundingSphere) geo.computeBoundingSphere(); _s.copy(geo.boundingSphere); }
    _s.applyMatrix4(o.matrixWorld);
    const p = _s.center;
    c = o._sc || (o._sc = { m: new Float64Array(16), s: new Float64Array(4), v: 0 });
    c.m.set(mw); c.v = v;
    c.s[0] = p.x; c.s[1] = bent(o.material) ? p.y + reliefAt(p.x, p.z) : p.y; c.s[2] = p.z; c.s[3] = _s.radius * 1.2 + 1;
  }
  S.set(c.s);
  return shadowOutS();
}

// ---- The cache of the static casters --------------------------------------
// Data textures some casters' depth shaders read (a block's crossfade to its
// photograph, what shows from high up): when one changes, the cached
// shadows of those casters are out of date (see shadowWatch).
const watched = new Map(); // texture -> its version when the cache was drawn
export function shadowWatch(tex) { if (tex && !watched.has(tex)) watched.set(tex, -1); }
function watchMoved() {
  for (const [t, v] of watched) if (t.version !== v) return true;
  return false;
}
const C = { turn: 0, outF: -1, sun: null, cx: NaN, cy: 0, cz: NaN, dx: 0, dy: -1, dz: 0, dist: 200, need: true, dirty: false, at: -1e9, rt: null, mode: 0, seen: 0, stillN: 0 };
const snaps = new Map(); // cached caster -> its matrix (and instances) when drawn
const hot = new WeakSet(); // moved once: drawn each frame
// New casters since the last redraw: how long each has stayed put (a car
// just stopped, a door swinging: not cached at once).
const still = new Map();
const now = () => performance.now() / 1000;

// The sun as the sky placed it, its target snapped and its direction kept
// (both change only with a redraw of the cache).
function snapSun(sun) {
  C.sun = sun;
  if (!shadowCache.on) { C.need = true; return; }
  const p = sun.position, t = sun.target.position;
  let dx = p.x - t.x, dy = p.y - t.y, dz = p.z - t.z;
  const l = Math.hypot(dx, dy, dz);
  if (!(l > 0)) return;
  dx /= l; dy /= l; dz /= l;
  const cx = Math.round(t.x / SNAP) * SNAP, cz = Math.round(t.z / SNAP) * SNAP;
  const late = now() - C.at > GAP;
  if (late && !C.dirty && watched.size && watchMoved()) C.dirty = 'fondu';
  if (cx !== C.cx || cz !== C.cz || C.need || ((dx * C.dx + dy * C.dy + dz * C.dz < TURN || C.dirty) && late)) {
    shadowCache.why = cx !== C.cx || cz !== C.cz ? 'centre' : C.need ? 'need' : C.dirty ? C.dirty : 'soleil';
    C.cx = cx; C.cz = cz; C.cy = reliefAt(cx, cz) + (t.y - reliefAt(t.x, t.z));
    C.dx = dx; C.dy = dy; C.dz = dz; C.dist = l;
    C.need = true;
  }
  t.set(C.cx, C.cy, C.cz);
  p.set(C.cx + C.dx * C.dist, C.cy + C.dy * C.dist, C.cz + C.dz * C.dist);
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
}

// (its place, its instances, and what it draws: a geometry swapped, its
// range or vertices changed, another material)
function snapOf(o, r) {
  const e = o.matrixWorld.elements, g = o.geometry, ix = g.index, m = o.material;
  r[0] = e[0]; r[1] = e[2]; r[2] = e[5]; r[3] = e[10]; r[4] = e[12]; r[5] = e[13]; r[6] = e[14];
  r[7] = o.isInstancedMesh ? o.instanceMatrix.version * 65536 + o.count : -1;
  r[8] = g.id; r[9] = g.drawRange.start; r[10] = g.drawRange.count;
  r[11] = (ix ? ix.version : -1) * 65536 + (g.attributes.position ? g.attributes.position.version : -1);
  r[12] = Array.isArray(m) ? -1 : m.id;
  return r;
}
function same(o, r) {
  const e = o.matrixWorld.elements, g = o.geometry;
  if (r[4] !== e[12] || r[5] !== e[13] || r[6] !== e[14] || r[0] !== e[0] || r[1] !== e[2] || r[2] !== e[5] || r[3] !== e[10] ||
    r[7] !== (o.isInstancedMesh ? o.instanceMatrix.version * 65536 + o.count : -1) || r[8] !== g.id) return false;
  const ix = g.index, m = o.material;
  return r[9] === g.drawRange.start && r[10] === g.drawRange.count &&
    r[11] === (ix ? ix.version : -1) * 65536 + (g.attributes.position ? g.attributes.position.version : -1) &&
    r[12] === (Array.isArray(m) ? -1 : m.id);
}

function placed(o, r) {
  const e = o.matrixWorld.elements;
  return r[4] === e[12] && r[5] === e[13] && r[6] === e[14] && r[0] === e[0] && r[1] === e[2] && r[2] === e[5] && r[3] === e[10] &&
    r[7] === (o.isInstancedMesh ? o.instanceMatrix.version * 65536 + o.count : -1);
}

// While the sun's map is drawn: false to leave the object out (cached, or
// not for the cache), true to go on with the usual tests.
function cacheTest(object) {
  if (C.mode === 1) {
    if (object.isBatchedMesh || object.isSkinnedMesh || hot.has(object) || object.userData.shadowLive) return false;
    // (one that came into the map's square with the move: cached; one
    // seen since the last redraw: once it has stayed put a while)
    const w = still.get(object);
    return !w || (w.n >= STILL && same(object, w.r));
  }
  const r = snaps.get(object);
  if (r) {
    C.seen++;
    if (same(object, r)) return false;
    // (moved: drawn each frame from now on; in place but drawn otherwise,
    // a far version of a cell, a door's shape: drawn over the copy until
    // the copy is drawn again)
    if (placed(object, r)) { if (!C.dirty) C.dirty = 'change'; } else { hot.add(object); snaps.delete(object); C.dirty = 'bouge'; }
  }
  return true;
}

function cacheTarget(renderer, map) {
  const w = map.width, h = map.height;
  if (C.rt && (C.rt.width !== w || C.rt.height !== h)) { C.rt.dispose(); C.rt = null; }
  if (!C.rt) {
    const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    dt.format = THREE.DepthFormat;
    C.rt = new THREE.WebGLRenderTarget(w, h, { format: THREE.RedFormat, depthTexture: dt, depthBuffer: true }); // (its colour is not used: one byte a point)
    renderer.initRenderTarget(C.rt);
  }
  return C.rt;
}

// The map and its copy are depth alone. Their colour, which three gives
// every target, is never read, yet on a Mac each pass over the map read it
// and wrote it back whole (64 MB each way at 4096): no draw goes to it. And
// what the map held is dropped before the copy covers it, or it is read
// back too, for nothing.
const depthOnly = new WeakSet();
function noColour(renderer, rt) {
  if (depthOnly.has(rt)) return;
  depthOnly.add(rt);
  rt.addEventListener('dispose', () => depthOnly.delete(rt));
  const gl = renderer.getContext();
  renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(rt).__webglFramebuffer);
  gl.drawBuffers([gl.NONE]); // (kept with the target; three sets it only once, before)
  renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
}
const _depth = [36096]; // (gl.DEPTH_ATTACHMENT)
function restore(renderer, map) {
  const gl = renderer.getContext();
  renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, renderer.properties.get(map).__webglFramebuffer);
  gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, _depth);
  renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
  renderer.copyTextureToTexture(C.rt.depthTexture, map.depthTexture);
}

// ---- Out of the map's square, as last time ----------------------------------
// Between two redraws of the cache the map stays put (its centre snapped,
// the sun's direction kept), so a caster found out of its frustum stays out
// for as long as it stays where it is: some nine hundred tests a frame on
// foot (cells, shop fronts, props of the quarter outside the square), each
// moving the bounding sphere into the world and, as it fails, raising it
// by the relief under it (relief.js) to find it out again. Here, in the
// frames drawn over the copy, such a caster keeps its answer with the
// numbers it was worked out from (its world matrix, its sphere, the
// frustum's planes): while they are all the same, the answer is the same
// (proof: outMemo.check runs three's test as well and compares).
export const outMemo = { on: true, kept: 0, check: null };
let outTurn = 0, outFr = null;
const outPl = new Float64Array(24);
// (the frustum this frame's map is drawn with: a new turn when it changed)
function outFrustum(fr) {
  const pl = fr.planes;
  let same = fr === outFr;
  for (let k = 0; k < 6 && same; k++) { const p = pl[k], n = p.normal, o = k * 4; if (outPl[o] !== n.x || outPl[o + 1] !== n.y || outPl[o + 2] !== n.z || outPl[o + 3] !== p.constant) same = false; }
  if (same) return;
  outTurn++; outFr = fr;
  for (let k = 0; k < 6; k++) { const p = pl[k], n = p.normal, o = k * 4; outPl[o] = n.x; outPl[o + 1] = n.y; outPl[o + 2] = n.z; outPl[o + 3] = p.constant; }
}
function boundsOf(o) { return o.boundingSphere !== undefined ? o.boundingSphere : o.geometry.boundingSphere; }
// (kept beside the objects, not on them: a property added to thousands of
// meshes gives them new shapes in the engine, and every read of them
// elsewhere slows down)
const outKeptOf = new WeakMap(); // object -> { r: matrix, sphere, turn; b: the sphere object }
function outKept(o) {
  const k = outKeptOf.get(o);
  if (k === undefined) return false;
  const r = k.r;
  if (r[20] !== outTurn) return false;
  const bs = boundsOf(o);
  if (bs === null || bs !== k.b) return false;
  const c = bs.center;
  if (r[16] !== c.x || r[17] !== c.y || r[18] !== c.z || r[19] !== bs.radius) return false;
  const e = o.matrixWorld.elements;
  for (let q = 0; q < 16; q++) if (r[q] !== e[q]) return false;
  return true;
}
function outKeep(o) {
  const bs = boundsOf(o);
  if (!bs) return;
  let k = outKeptOf.get(o);
  if (k === undefined) outKeptOf.set(o, k = { r: new Float64Array(21), b: null });
  const r = k.r, e = o.matrixWorld.elements, c = bs.center;
  for (let q = 0; q < 16; q++) r[q] = e[q];
  r[16] = c.x; r[17] = c.y; r[18] = c.z; r[19] = bs.radius; r[20] = outTurn;
  k.b = bs;
}

let installed = false;
export function installShadowCull(renderer) {
  if (installed) return;
  installed = true;
  const F = THREE.Frustum.prototype, orig = F.intersectsObject;
  F.intersectsObject = function (object) {
    if (C.mode && !cacheTest(object)) return false;
    if (C.mode === 2 && outMemo.on && asked < 0) { // (a cell's own test is as short: cellTest.js)
      if (outFr !== this || C.outF !== C.turn) { outFrustum(this); C.outF = C.turn; }
      if (outKept(object)) {
        outMemo.kept++;
        if (outMemo.check) outMemo.check(orig.call(this, object), object);
        return false;
      }
      if (!orig.call(this, object)) { outKeep(object); return false; }
    } else if (!orig.call(this, object)) return false;
    if (C.mode === 1) { snaps.set(object, snapOf(object, new Float64Array(13))); return true; }
    // (in the map's square and not cached: new since the last redraw?
    // counted once it has stayed put a while)
    if (C.mode === 2 && !object.isBatchedMesh && !object.isSkinnedMesh && !hot.has(object) && !object.userData.shadowLive) {
      let w = still.get(object);
      if (!w) still.set(object, w = { r: snapOf(object, new Float64Array(13)), n: 0 });
      else if (same(object, w.r)) w.n++; else { snapOf(object, w.r); w.n = 0; }
      if (w.n >= STILL) C.stillN++;
    }
    if (!active || object.isBatchedMesh || (object.isSkinnedMesh && !shadowCull.skinned) || object.userData.noOcclude) return true;
    shadowCull.tested++;
    if (casterOut(object)) { shadowCull.hidden++; return false; }
    return true;
  };
  const sm = renderer.shadowMap, render = sm.render;
  sm.render = function (...a) {
    // (a mirror's render leaves the map as it is: only the main view's draws it)
    if (!this.enabled || (!this.autoUpdate && !this.needsUpdate)) return render.apply(this, a);
    const was = active, sun = C.sun, lights = a[0];
    if (!shadowCache.on || !sun || !sun.shadow.autoUpdate || !lights || lights.length !== 1 || lights[0] !== sun) {
      // (the post passes' quads: no lights, nothing to do with the cache)
      if (lights && lights.includes(sun)) C.need = true;
      active = live;
      superPass();
      try { return render.apply(this, a); } finally { active = was; live = false; }
    }
    try {
      if (C.need || !sun.shadow.map || !C.rt) {
        // The static casters alone, all of them in the map's square.
        const scene = a[1], off = [];
        // (casters drawn without a frustum test, people's and cars' parts
        // among them, would stay in the copy: out of this pass)
        scene.traverseVisible((o) => { if (o.castShadow && !o.frustumCulled && (o.isMesh || o.isLine || o.isPoints)) { off.push(o); o.castShadow = false; } });
        snaps.clear();
        C.mode = 1; active = false;
        superPass();
        try { render.apply(this, a); } finally { for (const o of off) o.castShadow = true; C.mode = 0; }
        renderer.copyTextureToTexture(sun.shadow.map.depthTexture, cacheTarget(renderer, sun.shadow.map).depthTexture);
        noColour(renderer, sun.shadow.map); noColour(renderer, C.rt);
        C.need = false; C.dirty = false; C.at = now();
        for (const t of watched.keys()) watched.set(t, t.version);
        still.clear();
        shadowCache.refreshes++;
        shadowCache.statics = snaps.size;
      } else {
        restore(renderer, sun.shadow.map);
      }
      // The rest on top of the copy, the map not cleared.
      C.turn++;
      C.mode = 2; C.seen = 0; C.stillN = 0; active = live;
      this.needsUpdate = true;
      const clear = renderer.clear;
      renderer.clear = () => {};
      superPass();
      try { render.apply(this, a); } finally { renderer.clear = clear; C.mode = 0; }
      shadowCache.skipped = C.seen;
      if (C.seen < snaps.size) C.dirty = 'parti'; else if (C.stillN > NEW_MAX) C.dirty = 'nouveaux';
    } finally { active = was; live = false; }
  };
}
