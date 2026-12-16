// The ordinary buildings of the Presqu'île above their ground floor, from
// the Métropole de Lyon 2023 photomesh (Licence Ouverte 2.0), baked block
// by block by tools/landmarks/blocks.cjs where they stand: real fronts,
// cornices, balconies, mansards and roofs, place Bellecour's included.
//
// The photomesh was flown, not walked: seen from the pavement its fronts
// are soft and run in places. So the game keeps its own buildings near the
// camera (real shops, doors, numbers, window reliefs, cornices, balconies)
// and hands each block over to its photograph once the block is far, as a
// whole (no building half one, half the other), through a short dithered
// crossfade: the procedural parts that the photomesh draws (`aNear` = the
// block's number: the upper floors of the street walls it photographed
// well, the roofs, dormers, stacks and the reliefs on them) fade out as the
// photographed ones fade in. Ground floors stay the game's everywhere, and
// so do the walls the photomesh missed (narrow streets, trees, glass: left
// out of the plan by the bake) and the party and courtyard walls. Seen
// from afar, a ground floor under a photograph takes the colour of the
// stone photographed above it (groundFar), so the two meet without a seam.
//
// The blocks stream in and out round the camera (LOAD_R, DROP_R): only
// those within a few hundred metres are in memory, the rest of the city is
// the game's own until it comes near.
//
// At night the windows found in the photographs (the GLB's "fenetres"
// mesh: a quad on each, its level k, lamp and corner in its colour) light
// up and go dark one by one like the painted ones (ROOM_FX.uRoomLit).
//
// Where the street photographs of a block's fronts are known (the open
// 360° street pictures of the Métropole, tools/facades), the block has a
// second, sharp model (`pres`: the same mesh, its street fronts on a
// texture of about 2.5 cm a pixel, the fronts the pictures cover well
// rebuilt as straight sheets on the wall lines, `-fronts`, where the
// photomesh folds and tears): such a block stays photographed up close, the
// sharp model taking over from the far one within PRES_R metres.
// The fronts no street picture covered well (pedestrian streets, trees:
// `-loin` in the sharp model, walls without `sharp` in the plan) keep the
// plain rule above on a second slot of the block (N + its number,
// wallNear): the game's own floors up close, the photomesh further out.
//
// The GLBs (tools/landmarks/pack.mjs) carry KTX2 textures, which stay
// compressed on the GPU, and meshopt geometry; the Basis transcoder is
// served with the game (public/basis/), never from a CDN. They are not in
// the game's build: the site serves them beside it (photos/<version>/, in
// a container of their own), the dev server from
// assets/geo/processed/photos/<version>/ (tools/facades/fetch.sh).
//
// ?sansilots: none of it (the game's own buildings everywhere, for comparison);
// ?sansphotos: no sharp models (the photomesh beyond ~50 m only, as before);
// ?sanstrous: the holes of the photographs left open (holeSplit).
//
// Seen from high up (a helicopter, a parachute) or across a river, the city
// reaches far beyond LOAD_R: there the blocks come as light copies of their
// far models (tools/landmarks/haut.mjs: simplified to about a metre, their
// pictures at a fifth, the windows kept), merged by squares of 400 m, one
// draw each (sliceHaut.json), streamed round the camera further out the
// higher it is (hautR). A block's part of a square is hidden while its own
// far model is in, and the game's buildings of a block hand over to it as to
// the far model. ?sanshaut: none (the game's buildings beyond LOAD_R).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { releaseAfterUpload, freeAfterUpload } from '../render/release.js';
import { shadowWatch } from '../render/shadowCull.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import plan from './sliceBaked.json';
import haut from './sliceHaut.json';
import { ROOM_FX } from './windowRooms.js';
import { RELIEF, reliefAt, noBend } from './relief.js';
import { RDC_BLOCKS, setPhotoGround } from './photoGround.js';
import { SHARE, shareMaterial, releaseMaterial } from '../render/sharedMats.js';

const BASE = `${import.meta.env.BASE_URL}photos/${plan.photos}/`;

const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const off = query.has('sansilots');
const sharp = !query.has('sansphotos'); // (?sansphotos: the far models only, as before the street pictures)
const blocks = off ? [] : plan.blocks.map((b, i) => ({ ...b, url: `${BASE}${b.id}.glb`, pres: sharp && b.pres ? `${BASE}${b.id}-pres.glb` : null, rdc: RDC_BLOCKS.has(i) ? `${BASE}${b.id}-rdc.glb` : null }));

// (made from this very plan, or none: their vertices know their blocks by their order in it)
const HAUT = off || query.has('sanshaut') || haut.n !== plan.blocks.length ? [] : haut.cells.map((c) => ({ ...c, url: `${BASE}haut/${c.id}.glb` }));

// Buildings of the baked blocks (the number of their block, from 1), and the
// street walls they photographed.
const blockOf = new Map();
blocks.forEach((b, i) => { for (const n of b.buildings) blockOf.set(n, i + 1); });
export const BAKED = new Set(blockOf.keys());
export const bakedBlock = (name) => blockOf.get(name) || 0;
// Whether anything is photographed (the game's materials then fade).
export const PHOTOS = blocks.length > 0;
// Set by render/warmup.js: makes a block's shaders before it shows.
export const BLOCK_WARM = { fn: null };
// The loader of the photographs (KTX2 workers, meshopt), shared with farMesh.js.
export const PHOTO_LOADER = { gltf: null };
export function photoLoader(renderer) {
  if (PHOTO_LOADER.gltf) return PHOTO_LOADER.gltf;
  const ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`);
  if (renderer) ktx2.detectSupport(renderer);
  // The photographs are ETC1S: BC1 holds them as well as BC7 does, in half
  // the GPU memory (three would pick BC7 first).
  if (ktx2.workerConfig && ktx2.workerConfig.dxtSupported) ktx2.workerConfig.bptcSupported = false;
  PHOTO_LOADER.gltf = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  return PHOTO_LOADER.gltf;
}

// Vieux Lyon (its blocks, vieux-NNN): its houses are rendered in ochres and
// pinks, not dressed stone. The colour photographed just above the ground
// floor of one of them (sRGB, 0..255), [] when none was, null for the
// buildings of the other quarters.
const VIEUX = new Set(plan.blocks.filter((b) => b.id.startsWith('vieux-')).flatMap((b) => b.buildings));
export function vieuxColour(name) {
  return VIEUX.has(name) ? plan.tints[name] || [] : null;
}

// The colour of the stone photographed just above the ground floor of a
// baked building (linear), or null.
export function photoTint(name) {
  const t = plan.tints[name];
  if (!t || !blockOf.has(name)) return null;
  return t.map((c) => new THREE.Color().setRGB(c / 255, 0, 0, THREE.SRGBColorSpace).r);
}
const wallsOf = new Map();
for (const [name, x0, z0, x1, z1, back = 0, sharp = 0] of plan.walls) {
  if (!BAKED.has(name)) continue;
  if (!wallsOf.has(name)) wallsOf.set(name, []);
  wallsOf.get(name).push({ x0, z0, x1, z1, back, sharp: !!sharp });
}
// The street walls the photomesh missed that the street pictures paint flat
// in the sharp model of their block (tools/facades: `facades`): photographed
// at any distance, like a sharp wall.
for (const [name, x0, z0, x1, z1] of plan.painted || []) {
  if (!BAKED.has(name) || !blocks[blockOf.get(name) - 1].pres) continue;
  if (!wallsOf.has(name)) wallsOf.set(name, []);
  wallsOf.get(name).push({ x0, z0, x1, z1, back: 0, sharp: true });
}

// The holes of the photographs: where the aircraft did not see a wall that
// rises over a lower neighbour or a courtyard (the side of a tall building
// over a low one), the photomesh is open onto the sky. The game's own wall
// there (roofs.js emitSurveyWalls: the walls over the building's cut) stays
// drawn at any distance over such a hole, in the hue of the stone
// photographed on that building (tools/landmarks/holes.mjs: plan `holes`,
// [building, x0, z0, x1, z1]: the stretch of its wall line, game frame).
// A hole only the sharp model has up close (`near` 1: what it shows from
// afar only covers it) is filled only up close, on the block's second slot.
// ?sanstrous: none filled (for comparison).
const holesOf = new Map();
for (const [name, x0, z0, x1, z1, near = 0] of query.has('sanstrous') ? [] : plan.holes || []) {
  if (!BAKED.has(name)) continue;
  if (!holesOf.has(name)) holesOf.set(name, []);
  holesOf.get(name).push({ x0, z0, x1, z1, near });
}
// The colour of a wall filling a hole: the hue of the stone photographed on
// its building, as light as the game's own walls (their textures darken it).
function fillTint(name) {
  const t = plan.tints[name];
  if (!t) return null;
  const c = new THREE.Color().setRGB(t[0] / 255, t[1] / 255, t[2] / 255, THREE.SRGBColorSpace);
  const hsl = c.getHSL({}, THREE.SRGBColorSpace);
  c.setHSL(hsl.h, Math.min(0.35, Math.max(0.06, hsl.s * 1.5)), 0.74, THREE.SRGBColorSpace);
  return c.toArray();
}
// The blind walls (roofs.js) on which the street pictures show windows:
// fronts after all, with the windows of the game's fronts (holes.mjs: plan
// `windowed`, [building, x0, z0, x1, z1]). A function telling whether a wall
// polygon (outward normal n) of building `name` is one; null when none is.
const windowedOf = new Map();
for (const [name, x0, z0, x1, z1] of query.has('sanstrous') ? [] : plan.windowed || []) {
  if (!BAKED.has(name)) continue;
  if (!windowedOf.has(name)) windowedOf.set(name, []);
  windowedOf.get(name).push({ x0, z0, x1, z1 });
}
export function windowedWall(name) {
  const ws = windowedOf.get(name);
  if (!ws) return null;
  return (poly, n) => {
    const l = Math.hypot(n.x, n.z) || 1, nx = n.x / l, nz = n.z / l, tx = nz, tz = -nx;
    const d = poly[0].x * nx + poly[0].z * nz;
    let lo = Infinity, hi = -Infinity;
    for (const v of poly) { const u = v.x * tx + v.z * tz; lo = Math.min(lo, u); hi = Math.max(hi, u); }
    return ws.some((h) => {
      if (Math.abs(h.x0 * nx + h.z0 * nz - d) > 0.6 || Math.abs(h.x1 * nx + h.z1 * nz - d) > 0.6) return false;
      const a = h.x0 * tx + h.z0 * tz, b = h.x1 * tx + h.z1 * tz;
      return Math.min(hi, Math.max(a, b)) - Math.max(lo, Math.min(a, b)) > 0.5 * (hi - lo);
    });
  };
}
// The part of a polygon whose abscissa along (tx, tz) lies in [lo, hi].
function clipAlong(poly, tx, tz, lo, hi) {
  let p = poly;
  for (const [s, k] of [[1, lo], [-1, -hi]]) {
    const q = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      const da = s * (a.x * tx + a.z * tz) - k, db = s * (b.x * tx + b.z * tz) - k;
      if (da >= 0) q.push(a);
      if ((da >= 0) !== (db >= 0)) q.push(a.clone().lerp(b, da / (da - db)));
    }
    p = q;
    if (p.length < 3) return null;
  }
  return p;
}
// For the walls of building info.name over its cut: a function cutting a
// wall polygon (outward normal n) into the pieces over a hole ({ fill: {
// col, near, info } }: drawn at any distance, or up close only) and the
// others; null when the building has no hole.
export function holeSplit(info, col) {
  const hs = holesOf.get(info.name);
  if (!hs) return null;
  // (its colour: the game's where the game draws that building, the hue of
  // the photographed stone where the photograph does: tintFar on the slot of
  // its roof)
  const nb = bakedBlock(info.name), far = fillTint(info.name), slot = roofNear(info.name);
  const fills = [0, 1].map((k) => {
    const near = k ? N + nb : 0;
    return { col, far: far ? [...far, slot] : null, near, info: { ...info, near } };
  });
  return (poly, n) => {
    const l = Math.hypot(n.x, n.z) || 1, nx = n.x / l, nz = n.z / l, tx = nz, tz = -nx;
    const d = poly[0].x * nx + poly[0].z * nz;
    const spans = [];
    for (const h of hs) {
      const ex = h.x1 - h.x0, ez = h.z1 - h.z0, hl = Math.hypot(ex, ez) || 1;
      if (Math.abs((ex / hl) * tx + (ez / hl) * tz) < 0.97) continue;
      if (Math.abs(h.x0 * nx + h.z0 * nz - d) > 0.6) continue;
      const a = h.x0 * tx + h.z0 * tz, b = h.x1 * tx + h.z1 * tz;
      spans.push([Math.min(a, b), Math.max(a, b), fills[h.near ? 1 : 0]]);
    }
    if (!spans.length) return null;
    spans.sort((a, b) => a[0] - b[0]);
    const out = [];
    let at = -Infinity;
    for (const [lo, hi, fill] of spans) {
      if (lo > at) { const k = clipAlong(poly, tx, tz, at, lo); if (k) out.push({ poly: k }); }
      const f = hi > Math.max(lo, at) ? clipAlong(poly, tx, tz, Math.max(lo, at), hi) : null;
      if (f) out.push({ poly: f, fill });
      at = Math.max(at, hi);
    }
    const k = clipAlong(poly, tx, tz, at, Infinity);
    if (k) out.push({ poly: k });
    return out;
  };
}

// The photographed street wall of its building this wall triangle (outward
// normal n) lies on, if any: same line within 15 cm, most of its width on
// it. ({ back }: how far behind it the photographed front stands.)
export function bakedWall(name, tri, n) {
  const ws = wallsOf.get(name);
  if (!ws) return null;
  const l = Math.hypot(n.x, n.z) || 1, nx = n.x / l, nz = n.z / l, tx = nz, tz = -nx;
  let lo = Infinity, hi = -Infinity;
  for (const v of tri) { const u = v.x * tx + v.z * tz; lo = Math.min(lo, u); hi = Math.max(hi, u); }
  if (hi - lo < 0.05) return null;
  const d = tri[0].x * nx + tri[0].z * nz;
  return ws.find((w) => {
    const ex = w.x1 - w.x0, ez = w.z1 - w.z0, wl = Math.hypot(ex, ez) || 1;
    if ((ex / wl) * nz - (ez / wl) * nx < 0.98) return false; // (the outward normal of a wall foot is (-ez, ex) / wl)
    if (Math.abs(w.x0 * nx + w.z0 * nz - d) > 0.15) return false;
    const a = w.x0 * tx + w.z0 * tz, b = w.x1 * tx + w.z1 * tz;
    const over = Math.min(hi, Math.max(a, b)) - Math.max(lo, Math.min(a, b));
    return over > 0.6 * (hi - lo);
  }) || null;
}

// The crossfade slot (from 1) of the parts of a photographed wall: its
// block's; on a block with a sharp model, a wall the street pictures did not
// cover (pedestrian streets, trees) takes the block's second slot (N + its
// number), which keeps the plain distance rule below: the game's own floors
// up close, the photograph further out.
export function wallNear(name, wall) {
  const nb = bakedBlock(name);
  return nb && wall && !wall.sharp && blocks[nb - 1].pres ? N + nb : nb;
}

// The crossfade slot of the roof of a baked building (its flat top, real
// roof, dormers, stacks): its block's; on a block with a sharp model, a
// building none of whose walls is sharp is the game's near the camera as a
// whole, roof included, like its walls (second slot): the sharp model keeps
// the photomesh over it for afar only (tools/landmarks/loinroofs.mjs), else
// its roof floated over the game's walls with torn edges hanging down them.
export function roofNear(name) {
  const nb = bakedBlock(name);
  if (!nb || !blocks[nb - 1].pres) return nb;
  return (wallsOf.get(name) || []).some((w) => w.sharp) ? nb : N + nb;
}

// Where the game's buildings hand over to the photographed blocks: a block
// whose nearest point is within NEAR_AT metres of the camera is the game's,
// beyond FAR_AT the photograph's, in between it stays what it was (no
// flicker on a line); the switch is a crossfade of FADE_T seconds. NEAR.fade:
// 0 (the game's) to 1 (the photograph's), per block, also in a one-row
// texture for the shaders (NEAR.tex: a uniform array would not hold the
// blocks of the whole Presqu'île on every GPU); updateNear every frame (dt
// left out: at once).
const NEAR_AT = 42, FAR_AT = 52, FADE_T = 0.6;
const N = Math.max(1, blocks.length);
const fadeBytes = new Uint8Array(2 * N);
const fadeTex = new THREE.DataTexture(fadeBytes, 2 * N, 1, THREE.RedFormat, THREE.UnsignedByteType);
fadeTex.minFilter = fadeTex.magFilter = THREE.NearestFilter;
fadeTex.generateMipmaps = false;
fadeTex.needsUpdate = true;
// On the slopes a block is cut level (the top of the game's ground floor
// where its photomesh begins, tools/landmarks), while the game's ground floor
// climbs with the street: downhill of that level the photomesh holds nothing
// above the game's floor. There the game's own walls stay drawn under the
// cut whatever the distance (NEAR.cut: per slot, the height of the cut in
// the game frame, -1e4 where nothing is kept): a slot shows a level cut while
// the block's far model stands, and its second slot (walls the pictures did
// not cover) in the sharp model too; the sharp fronts follow the street.
const cutBytes = new Float32Array(2 * N).fill(-1e4);
const cutTex = new THREE.DataTexture(cutBytes, 2 * N, 1, THREE.RedFormat, THREE.FloatType);
cutTex.minFilter = cutTex.magFilter = THREE.NearestFilter;
cutTex.generateMipmaps = false;
cutTex.needsUpdate = true;
const steepOf = (b) => reliefAt((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2) > 0.5;
const levelCut = blocks.map((b) => (steepOf(b) ? -(b.y || 0) + plan.groundH - RELIEF.lift : -1e4));
function setCut(i, sharpIn) {
  const a = sharpIn ? -1e4 : levelCut[i], b = levelCut[i];
  if (cutBytes[i] === a && cutBytes[N + i] === b) return;
  cutBytes[i] = a; cutBytes[N + i] = b;
  cutTex.needsUpdate = true;
}
blocks.forEach((b, i) => setCut(i, false));
export const NEAR = { fade: { value: new Float32Array(2 * N) }, tex: { value: fadeTex }, cut: { value: cutTex } };
// The light copies seen from high up (HAUT): per block, whether its part of
// a square shows (255: the square is in, the block's far model is not).
const hautBytes = new Uint8Array(N);
const hautTex = new THREE.DataTexture(hautBytes, N, 1, THREE.RedFormat, THREE.UnsignedByteType);
hautTex.minFilter = hautTex.magFilter = THREE.NearestFilter;
hautTex.generateMipmaps = false;
hautTex.needsUpdate = true;
const HAUT_SHOW = { tex: { value: hautTex } };
// (the sun's map keeps the blocks' shadows: drawn again when these change)
shadowWatch(fadeTex); shadowWatch(cutTex); shadowWatch(hautTex);
// (a block whose square is in: its footprint, for the handover in updateNear)
const hautBoxes = [];
const boxes = [], far = new Uint8Array(2 * N);
let stream = null; // (buildSliceBlocks)
export function updateNear(pos, dt = Infinity) {
  const f = NEAR.fade.value, step = dt / FADE_T;
  let changed = false;
  const to = (k, on) => {
    far[k] = on;
    const v = on ? Math.min(1, f[k] + step) : Math.max(0, f[k] - step);
    if (v !== f[k]) {
      f[k] = v;
      const byte = Math.round(v * 255);
      if (byte !== fadeBytes[k]) { fadeBytes[k] = byte; changed = true; }
    }
  };
  for (let i = 0; i < N; i++) {
    const b = boxes[i] || hautBoxes[i];
    if (!b) {
      to(i, 0); to(N + i, 0);
      continue;
    }
    const d = b.distanceToPoint(pos);
    const by = d > FAR_AT ? 1 : d < NEAR_AT ? 0 : far[N + i];
    // (second slot: the walls of a sharp block that keep the game's floors up close)
    to(N + i, blocks[i].pres ? by : 0);
    to(i, blocks[i].pres ? 1 : by);
  }
  if (changed) fadeTex.needsUpdate = true;
  if (stream) stream.update(pos, dt);
}

// The crossfade on a material: 'near' drops the fragments of the parts of a
// block (aNear) as it fades to its photograph, 'far' (the photograph of
// block i) the others; 'farv' the same as 'far' for the slot each vertex
// gives (aSlot: the material is shared by the photographs of many blocks,
// render/sharedMats.js). One noise for all, so the dither patterns fit into
// each other.
export function fadeNear(mat, mode, i = 0) {
  // (three's own key is the source of onBeforeCompile: keep the one of the
  // patch underneath, or every faded material would share one program)
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null;
  const index = { value: i };
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uNearTex = NEAR.tex;
    shader.uniforms.uNearI = index;
    const near = mode === 'near', byVertex = mode === 'farv';
    if (byVertex) {
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute float aSlot;\nflat varying float vSlot;\nvoid main() {\n  vSlot = aSlot;');
    }
    if (near) {
      shader.uniforms.uNearCut = NEAR.cut;
      // (vNearY: the height of the point in the game frame, bent by the relief: view space back to world)
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute float aNear;\nvarying float vNear;\nvarying float vNearY;\nvoid main() {\n  vNear = aNear;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vNearY = (transpose(mat3(viewMatrix)) * (mvPosition.xyz - viewMatrix[3].xyz)).y;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform sampler2D uNearTex;\n${byVertex ? 'flat varying float vSlot;\n' : 'uniform int uNearI;\n'}${near ? 'uniform sampler2D uNearCut;\nvarying float vNear;\nvarying float vNearY;\n' : ''}void main() {
        {
          float nd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          ${near ? 'int nb = int(vNear + 0.5) - 1;\n          if (nb >= 0 && texelFetch(uNearTex, ivec2(nb, 0), 0).r > nd && vNearY > texelFetch(uNearCut, ivec2(nb, 0), 0).r) discard;' : `if (texelFetch(uNearTex, ivec2(${byVertex ? 'int(vSlot + 0.5)' : 'uNearI'}, 0), 0).r <= nd) discard;`}
        }`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : prevSrc) + `|near-${mode}`; };
  mat.needsUpdate = true;
  return mat;
}

// The same in the shadow maps: what casts a shadow is what is drawn.
export function fadeDepth(mode, i = 0) {
  return fadeNear(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), mode, i);
}

// The squares seen from high up (HAUT): each vertex knows its block
// (_block, from 0); its triangle is thrown out of view (behind the far
// plane: never rasterised) when the block's part must not show
// (HAUT_SHOW), and dithered with the block's crossfade like a far model.
function hautMaterial(mat) {
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null;
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uNearTex = NEAR.tex;
    shader.uniforms.uHautTex = HAUT_SHOW.tex;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `attribute float _block;\nuniform sampler2D uNearTex;\nuniform sampler2D uHautTex;\nvarying float vHautFade;\nvoid main() {
        int hb = int(_block + 0.5);
        float hautOn = texelFetch(uHautTex, ivec2(hb, 0), 0).r;
        vHautFade = texelFetch(uNearTex, ivec2(hb, 0), 0).r;`)
      .replace('#include <project_vertex>', '#include <project_vertex>\n  if (hautOn < 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `varying float vHautFade;\nvoid main() {
        {
          float nd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          if (vHautFade <= nd) discard;
        }`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : prevSrc) + '|haut'; };
  mat.needsUpdate = true;
  return mat;
}

// The windows: glass by day (black, it only adds the reflections of the sky
// and the sun to the photographed pane), lit rooms at night: of the eight
// levels k the upper ones first, about half of them in the evening
// (ROOM_FX.uRoomLit falls through the night), each window its own lamp.
function windowMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x000000, roughness: 0.08, metalness: 0, flatShading: true,
    emissive: new THREE.Color(1, 0.86, 0.66), emissiveIntensity: 0, vertexColors: true,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
  });
  mat.userData.nightK = 0.65;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoomLit = ROOM_FX.uRoomLit;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRoomLit;')
      .replace('#include <color_fragment>', '') // (the colours are the window's level and lamp)
      .replace('#include <emissivemap_fragment>', `
        {
          // vColor: level, lamp, corner of the quad (u across, v up).
          float wk = floor(vColor.r * 7.0 + 0.5), wh = vColor.g;
          vec2 wuv = vColor.ba;
          vec3 lamp = wh < 0.4 ? vec3(1.0, 0.8, 0.52) : wh < 0.65 ? vec3(1.0, 0.92, 0.8) : wh < 0.85 ? vec3(0.78, 0.88, 1.1) : vec3(1.1, 0.72, 0.42);
          // The frame, the two leaves of a French window and their bars.
          float fx = abs(wuv.x - 0.5), fy = fract(wuv.y * 3.0);
          float bars = smoothstep(0.012, 0.03, fx) * smoothstep(0.0, 0.07, wuv.x) * smoothstep(1.0, 0.93, wuv.x)
            * smoothstep(0.0, 0.05, wuv.y) * smoothstep(1.0, 0.95, wuv.y)
            * (0.3 + 0.7 * smoothstep(0.0, 0.035, fy) * smoothstep(1.0, 0.965, fy));
          // The room: brighter under its ceiling light; curtains drawn on
          // the sides of some.
          float room = 0.4 + 0.6 * wuv.y;
          float curt = fract(wh * 13.7) < 0.5 ? mix(1.0, 0.3, smoothstep(0.26, 0.42, fx)) : 1.0;
          totalEmissiveRadiance *= lamp * (0.45 + 0.45 * fract(wh * 7.31)) * bars * room * curt
            * step(1.0 - 0.45 * uRoomLit, (wk + 0.5) / 8.0);
        }`);
  };
  return mat;
}

// The block of each vertex (aSlot) of a photographed mesh whose material
// is shared with other blocks' (fadeNear 'farv').
function slotted(m, slot) {
  const n = m.geometry.attributes.position.count;
  m.geometry.setAttribute('aSlot', new THREE.BufferAttribute(new Uint16Array(n).fill(slot), 1));
}
// The windows and the shadow casters of all the blocks: one material each
// (flat or on the slopes), the block read per vertex. Kept for the game.
const SHARED_FAR = new Map();
function sharedFar(world, kind, steep) {
  const k = kind + (steep ? '-steep' : '');
  let m = SHARED_FAR.get(k);
  if (m) return m;
  m = kind === 'win' ? fadeNear(windowMaterial(), 'farv') : kind === 'hautWin' ? hautMaterial(windowMaterial()) : fadeDepth('farv');
  if (steep || kind === 'hautWin') noBend(m);
  m.userData.keep = true;
  if (kind !== 'depth') world.nightMaterials.push(m);
  SHARED_FAR.set(k, m);
  return m;
}

// The walls that fill the holes of the photographs (holeSplit) take the
// colour of the stone photographed on their building as it fades to its
// photograph: aTint, that colour and the crossfade slot (from 1, 0: none).
// For the stone of cityDetail.js.
export function tintFar(mat) {
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null;
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uNearTex = NEAR.tex;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute vec4 aTint;\nuniform sampler2D uNearTex;\nvoid main() {')
      .replace('#include <color_vertex>', `#include <color_vertex>
        {
          int nb = int(aTint.w + 0.5) - 1;
          if (nb >= 0) vColor.rgb = mix(vColor.rgb, aTint.rgb, texelFetch(uNearTex, ivec2(nb, 0), 0).r);
        }`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : prevSrc) + '|tint-far'; };
  mat.needsUpdate = true;
  return mat;
}

// A ground floor under a photographed block, seen from afar, takes the
// colour of the stone photographed above it: its vertex colour moves from
// the game's (color) to aFar as the block fades to its photograph (aNear:
// its block). For the materials of the game's ground floors.
export function groundFar(mat) {
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null;
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uNearTex = NEAR.tex;
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'attribute float aNear;\nattribute vec3 aFar;\nuniform sampler2D uNearTex;\nvoid main() {')
      .replace('#include <color_vertex>', `#include <color_vertex>
        {
          int nb = int(aNear + 0.5) - 1;
          if (nb >= 0) vColor.rgb = mix(vColor.rgb, aFar, texelFetch(uNearTex, ivec2(nb, 0), 0).r);
        }`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : prevSrc) + '|ground-far'; };
  mat.needsUpdate = true;
  return mat;
}

// The blocks within LOAD_R metres of the camera (nearest point of their
// footprint) are loaded, nearest first, a few at a time; beyond DROP_R they
// are let go (geometry, textures). A block that fails to load (no texture
// decoder where a page forbids its workers, a missing file) leaves the
// game's own buildings there. The world waits at most `wait` ms for the
// blocks round `from` (the start).
const LOAD_R = 420, DROP_R = 540, AT_ONCE = 3, PRES_R = 110, PRES_DROP = 160;
// The squares seen from high up (HAUT) within hautR(h) metres of the camera,
// h metres above the ground: STREET_R at the height of a walker (across the
// rivers, down the quays), much further from a helicopter; let go HAUT_DROP
// further out; one at a time, once the start's blocks are in.
const STREET_R = 1000, HAUT_MAX = 2800, HAUT_DROP = 400;
const hautR = (h) => Math.min(HAUT_MAX, STREET_R + Math.max(0, h - 20) * 14);
// (onPart: the share of the start's blocks in, for the loading bar)
export async function buildSliceBlocks(world, wait = 6000, from = { x: 0, z: 0 }, onPart = null) {
  if (!blocks.length) return { group: null, meshes: [] };
  const loader = photoLoader(world.renderer);
  const group = new THREE.Group();
  group.name = 'sliceBlocks';
  world.scene.add(group);
  const meshes = [];
  const state = new Uint8Array(N); // 0 out, 1 loading, 2 in, 3 failed
  const scenes = [];
  // The squares seen from high up: 0 out, 1 loading, 2 in, 3 failed.
  const hautState = new Uint8Array(HAUT.length), hautScenes = [];
  const hautOf = new Int32Array(N).fill(-1);
  HAUT.forEach((c, k) => c.blocks.forEach((i) => { hautOf[i] = k; }));
  let hautLoading = 0, ready = false;
  // Whether block i's part of its square shows: its square in, its far model not.
  const hautShow = (i) => {
    const k = hautOf[i], on = k >= 0 && hautState[k] === 2 && state[i] !== 2 ? 255 : 0;
    if (hautBytes[i] !== on) { hautBytes[i] = on; hautTex.needsUpdate = true; }
  };
  const dist2 = (b, p) => {
    const [x0, z0, x1, z1] = b.box;
    const dx = Math.max(x0 - p.x, 0, p.x - x1), dz = Math.max(z0 - p.z, 0, p.z - z1);
    return dx * dx + dz * dz;
  };
  let loading = 0, last = { x: from.x, z: from.z, y: 0 }, timer = 0;
  // A loaded model of block i, set up for the game (shadows, crossfade, lit windows).
  const setUp = (sc, i, b) => {
    sc.name = b.id;
    sc.position.set(-166.55, b.y || 0, -36.35); // (tools/city frame -> the game's)
    // On the slopes (relief.js) the game draws the ground raised by the relief,
    // its real height less RELIEF.lift: so is the block, unbent.
    const steep = reliefAt((b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2) > 0.5;
    if (steep) sc.position.y = -RELIEF.lift;
    // (one material for the windows of every block, and one for their shadows:
    // render/sharedMats.js; ?sanspartage: one each, as before)
    let winMat, winLoin = null, depth;
    if (SHARE) {
      winMat = sharedFar(world, 'win', steep);
      depth = sharedFar(world, 'depth', steep);
    } else {
      winMat = fadeNear(windowMaterial(), 'far', i); depth = fadeDepth('far', i);
      if (steep) { noBend(winMat); noBend(depth); }
      world.nightMaterials.push(winMat);
      sc.userData.night = winMat;
    }
    // (the windows of the buildings a sharp model leaves to the game up close, loinroofs.mjs: with them)
    sc.traverse((m) => {
      if (!m.isMesh) return;
      // (a block is small and culled on its own: not cut into cells by the
      // chunker, which cost 10 to 18 ms on the frame a block came in)
      m.userData.noChunk = true;
      if (m.material.name === 'fenetres-loin') {
        if (SHARE) {
          m.material.dispose();
          m.material = winMat;
          slotted(m, N + i);
        } else {
          if (!winLoin) {
            winLoin = fadeNear(windowMaterial(), 'far', N + i);
            if (steep) noBend(winLoin);
            world.nightMaterials.push(winLoin);
            sc.userData.nightLoin = winLoin;
          }
          m.material = winLoin;
        }
        m.renderOrder = 2;
        return;
      }
      if (m.name === 'fenetres' || m.material.name === 'fenetres') {
        if (SHARE) { m.material.dispose(); slotted(m, i); }
        m.material = winMat;
        m.renderOrder = 2;
        return;
      }
      m.castShadow = true;
      m.receiveShadow = true;
      // (the missed walls painted flat stand for the game's walls only where the plan says so:
      // not with ?sansphotos)
      if (m.material.name.endsWith('-facades') && !blocks[i].pres) { m.visible = false; return; }
      // (fronts of a sharp model no street picture covered: shown from afar only)
      const loin = m.material.name.endsWith('-loin');
      let mat;
      if (SHARE) {
        slotted(m, loin ? N + i : i);
        m.customDepthMaterial = depth;
        mat = fadeNear(m.material, 'farv');
        if (steep) noBend(mat);
      } else {
        m.customDepthMaterial = loin ? fadeDepth('far', N + i) : depth;
        mat = fadeNear(m.material, 'far', loin ? N + i : i);
        if (steep) { noBend(mat); noBend(m.customDepthMaterial); }
      }
      mat.roughness = 0.92;
      mat.metalness = 0;
      // (seen from the pavement, looking up under set-back storeys and cornices, the photomesh
      // shows its back faces: drawn, they close what would be holes onto the sky)
      mat.side = THREE.DoubleSide;
      // (sent now, its copy let go: render/release.js)
      if (mat.map) { mat.map.anisotropy = 8; releaseAfterUpload(mat.map); if (world.renderer) world.renderer.initTexture(mat.map); }
      shareMaterial(m);
      meshes.push(m);
    });
  };
  // In the scene, its shaders made first (render/warmup.js: the first block
  // of a kind froze the frame it showed in). False when let go meanwhile.
  const show = async (sc, still, into = group) => {
    if (BLOCK_WARM.fn) { try { await BLOCK_WARM.fn(sc); } catch (e) { /* made at its first draw */ } }
    if (!still()) { release(sc); return false; }
    into.add(sc);
    sc.updateMatrixWorld(true);
    return true;
  };
  const release = (sc) => {
    if (sc.parent) sc.parent.remove(sc);
    sc.traverse((m) => {
      if (!m.isMesh) return;
      m.geometry.dispose();
      const k = meshes.indexOf(m);
      if (k >= 0) meshes.splice(k, 1);
      releaseMaterial(m);
    });
    for (const night of [sc.userData.night, sc.userData.nightLoin]) {
      if (!night) continue;
      const k = world.nightMaterials.indexOf(night);
      if (k >= 0) world.nightMaterials.splice(k, 1);
      night.dispose();
    }
  };
  const one = async (i) => {
    const b = blocks[i];
    state[i] = 1; loading++;
    try {
      const gltf = await loader.loadAsync(b.url);
      if (state[i] !== 1) return; // (let go meanwhile)
      setUp(gltf.scene, i, b);
      if (!await show(gltf.scene, () => state[i] === 1)) return;
      scenes[i] = gltf.scene;
      if (sharpScenes[i]) gltf.scene.visible = false;
      state[i] = 2;
      if (b.rdc) oneRdc(i);
      hautShow(i);
      // Only now may the block take over from the game's buildings (updateNear).
      boxes[i] = new THREE.Box3().setFromObject(gltf.scene);
    } catch (e) {
      state[i] = 3;
      console.warn(`Îlot ${b.id} non chargé :`, e && e.message ? e.message : e);
    } finally {
      loading--;
    }
  };
  // The photographed ground floors of a block (photoGround.js): with its far
  // model, a sheet over the game's ground floor on the walls the street
  // pictures saw clearly; what the game builds proud of those walls gives way.
  const rdcScenes = [];
  const oneRdc = async (i) => {
    const b = blocks[i];
    try {
      const gltf = await loader.loadAsync(b.rdc);
      if (state[i] !== 2) return;
      const sc = gltf.scene;
      sc.name = `${b.id}-rdc`;
      sc.position.set(-166.55, b.y || 0, -36.35);
      sc.traverse((m) => {
        if (!m.isMesh) return;
        m.userData.noChunk = true;
        m.castShadow = false;
        m.receiveShadow = true;
        const mat = m.material;
        mat.roughness = 0.9;
        mat.metalness = 0;
        if (mat.map) { mat.map.anisotropy = 8; releaseAfterUpload(mat.map); if (world.renderer) world.renderer.initTexture(mat.map); }
        shareMaterial(m);
      });
      if (!await show(sc, () => state[i] === 2)) return;
      rdcScenes[i] = sc;
      setPhotoGround(i, true);
    } catch (e) {
      console.warn(`Îlot ${b.id} (rez-de-chaussée photographié) non chargé :`, e && e.message ? e.message : e);
    }
  };
  const dropRdc = (i) => {
    setPhotoGround(i, false);
    const sc = rdcScenes[i];
    if (!sc) return;
    release(sc);
    rdcScenes[i] = null;
  };
  // The sharp model of a block near the camera: loaded once the far one is
  // in, shown in its place (the same mesh: nothing moves), let go further out.
  const sharpScenes = [], sharpState = new Uint8Array(N); // 0 out, 1 loading, 2 in, 3 failed
  const oneSharp = async (i) => {
    const b = blocks[i];
    sharpState[i] = 1; loading++;
    try {
      const gltf = await loader.loadAsync(b.pres);
      if (sharpState[i] !== 1) return;
      setUp(gltf.scene, i, b);
      if (!await show(gltf.scene, () => sharpState[i] === 1)) return;
      sharpScenes[i] = gltf.scene;
      if (scenes[i]) scenes[i].visible = false;
      sharpState[i] = 2;
      setCut(i, true);
    } catch (e) {
      sharpState[i] = 3;
      console.warn(`Îlot ${b.id} (photos de rue) non chargé :`, e && e.message ? e.message : e);
    } finally {
      loading--;
    }
  };
  const dropSharp = (i) => {
    sharpState[i] = 0;
    setCut(i, false);
    const sc = sharpScenes[i];
    if (!sc) return;
    release(sc);
    sharpScenes[i] = null;
    if (scenes[i]) scenes[i].visible = true;
  };
  const drop = (i) => {
    const sc = scenes[i];
    state[i] = 0;
    boxes[i] = null;
    hautShow(i);
    dropSharp(i);
    dropRdc(i);
    if (!sc) return;
    release(sc);
    scenes[i] = null;
  };
  // A square seen from high up, set up for the game: its vertices in the
  // game frame at their blocks' heights (the relief added where the far
  // models are bent by it), lit like them, its windows lit at night.
  // (a group of their own: the city probe and the street mirrors leave it out, game.js)
  const hautGroup = new THREE.Group();
  hautGroup.name = 'sliceHaut';
  world.scene.add(hautGroup);
  const hautY = blocks.map((b) => (steepOf(b) ? -RELIEF.lift : b.y || 0));
  const hautSteep = blocks.map((b) => steepOf(b));
  const setUpHaut = (src, k) => {
    const sc = new THREE.Group();
    sc.name = HAUT[k].id;
    src.updateMatrixWorld(true);
    const v = new THREE.Vector3(), list = [];
    src.traverse((m) => { if (m.isMesh) list.push(m); });
    for (const m of list) {
      const g = m.geometry, p = g.attributes.position, bl = g.attributes._block;
      const pos = new Float32Array(p.count * 3);
      for (let q = 0; q < p.count; q++) {
        v.fromBufferAttribute(p, q).applyMatrix4(m.matrixWorld);
        const i = Math.round(bl.getX(q)), x = v.x - 166.55, z = v.z - 36.35;
        pos[q * 3] = x; pos[q * 3 + 2] = z;
        pos[q * 3 + 1] = v.y + hautY[i] + (hautSteep[i] ? 0 : reliefAt(x, z));
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      for (const name of ['uv', 'color', '_block']) if (g.attributes[name]) geo.setAttribute(name, g.attributes[name]);
      geo.setIndex(g.index);
      g.dispose();
      const win = m.material.name === 'fenetres' || m.name === 'fenetres';
      let mat;
      if (win && SHARE) {
        m.material.dispose();
        mat = sharedFar(world, 'hautWin', false);
      } else if (win) {
        m.material.dispose();
        mat = hautMaterial(windowMaterial());
        world.nightMaterials.push(mat);
        sc.userData.night = mat;
      } else {
        geo.computeVertexNormals();
        // (a vertex left only on triangles the simplification flattened has no normal: up, not black)
        const nm = geo.attributes.normal.array;
        for (let q = 0; q < nm.length; q += 3) if (!(Math.abs(nm[q]) + Math.abs(nm[q + 1]) + Math.abs(nm[q + 2]) > 1e-6)) { nm[q] = 0; nm[q + 1] = 1; nm[q + 2] = 0; }
        mat = hautMaterial(m.material);
        mat.roughness = 0.92;
        mat.metalness = 0;
        mat.side = THREE.DoubleSide;
        // (sent at its first draw: a square behind the camera or out of the fog takes no video memory)
        if (mat.map) { mat.map.anisotropy = 4; releaseAfterUpload(mat.map); }
      }
      if (!mat.userData.keep) noBend(mat);
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      // (its arrays let go once on the GPU: nothing reads them, ~2 MB a square)
      for (const a of Object.values(geo.attributes)) freeAfterUpload(a);
      freeAfterUpload(geo.index);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = m.name;
      mesh.userData.noChunk = true;
      mesh.userData.noCull = true;
      if (win) mesh.renderOrder = 2;
      else shareMaterial(mesh);
      sc.add(mesh);
    }
    return sc;
  };
  const oneHaut = async (k) => {
    const c = HAUT[k];
    hautState[k] = 1; hautLoading++;
    try {
      const gltf = await loader.loadAsync(c.url);
      if (hautState[k] !== 1) return;
      const sc = setUpHaut(gltf.scene, k);
      if (!await show(sc, () => hautState[k] === 1, hautGroup)) return;
      hautScenes[k] = sc;
      hautState[k] = 2;
      for (const i of c.blocks) {
        const [x0, z0, x1, z1] = blocks[i].box;
        hautBoxes[i] = new THREE.Box3(new THREE.Vector3(x0, -20, z0), new THREE.Vector3(x1, 120, z1));
        hautShow(i);
      }
    } catch (e) {
      hautState[k] = 3;
      console.warn(`Carré ${c.id} non chargé :`, e && e.message ? e.message : e);
    } finally {
      hautLoading--;
    }
  };
  const dropHaut = (k) => {
    hautState[k] = 0;
    for (const i of HAUT[k].blocks) { hautBoxes[i] = null; hautShow(i); }
    const sc = hautScenes[k];
    if (!sc) return;
    release(sc);
    hautScenes[k] = null;
  };
  const cellD2 = (c, p) => {
    const [x0, z0, x1, z1] = c.box;
    const dx = Math.max(x0 - p.x, 0, p.x - x1), dz = Math.max(z0 - p.z, 0, p.z - z1);
    return dx * dx + dz * dz;
  };
  // Starts the nearest blocks in reach; lets go of the far ones.
  const pump = (p) => {
    // One queue, nearest first: the far models within LOAD_R and the sharp
    // ones within PRES_R (once their far model is in), so the sharp blocks
    // round the camera come before the far ones of distant blocks.
    const want = [];
    for (let i = 0; i < N; i++) {
      const d = dist2(blocks[i], p);
      if (state[i] === 2 && d > DROP_R * DROP_R) drop(i);
      else if (state[i] === 0 && d < LOAD_R * LOAD_R) want.push([d, i, false]);
      if (!blocks[i].pres) continue;
      if (sharpState[i] === 2 && d > PRES_DROP * PRES_DROP) dropSharp(i);
      else if (sharpState[i] === 0 && state[i] === 2 && d < PRES_R * PRES_R) want.push([d, i, true]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, i, sharpOne] of want) {
      if (loading >= AT_ONCE) break;
      (sharpOne ? oneSharp(i) : one(i)).then(() => pump(last));
    }
    // The squares seen from high up: after the blocks, one at a time.
    if (!ready || !HAUT.length) return;
    const R = hautR((p.y || 0) - reliefAt(p.x, p.z)), RD = R + HAUT_DROP;
    let best = -1, bestD = Infinity;
    for (let k = 0; k < HAUT.length; k++) {
      const d = cellD2(HAUT[k], p);
      if (hautState[k] === 2 && d > RD * RD) dropHaut(k);
      else if (hautState[k] === 0 && d < R * R && d < bestD) { best = k; bestD = d; }
    }
    if (best >= 0 && hautLoading === 0 && loading < AT_ONCE) oneHaut(best).then(() => pump(last));
  };
  stream = {
    update(pos, dt) {
      last = { x: pos.x, z: pos.z, y: pos.y };
      timer -= Number.isFinite(dt) ? dt : 1;
      if (timer > 0) return;
      timer = 0.5;
      pump(last);
    },
  };
  // The start: the blocks round it, before the city shows.
  pump(from);
  const first = [];
  for (let i = 0; i < N; i++) if (dist2(blocks[i], from) < 250 * 250) first.push(i);
  const t0 = performance.now();
  while (performance.now() - t0 < wait && first.some((i) => state[i] < 2)) {
    if (onPart) onPart(Math.max(first.filter((i) => state[i] >= 2).length / first.length, (performance.now() - t0) / wait));
    await new Promise((r) => setTimeout(r, 100));
  }
  ready = true;
  return {
    group, hautGroup, meshes, count: N,
    loaded: () => state.reduce((n, s) => n + (s === 2), 0),
    sharp: () => sharpState.reduce((n, s) => n + (s === 2), 0),
    haut: () => hautState.reduce((n, s) => n + (s === 2), 0),
    rdc: () => rdcScenes.reduce((n, s) => n + !!s, 0),
  };
}
