// The ordinary buildings of the République slice above their ground floor,
// from the Métropole de Lyon 2023 photomesh (Licence Ouverte 2.0), baked
// block by block by tools/landmarks/blocks.cjs: real fronts, cornices,
// balconies, mansards and roofs.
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
// out of the plan by the bake) and the party and courtyard walls.
//
// At night the windows found in the photographs (the GLB's "fenetres"
// mesh: a quad on each, its level k, lamp and corner in its colour) light
// up and go dark one by one like the painted ones (ROOM_FX.uRoomLit).
//
// The GLBs (tools/landmarks/pack.mjs) carry KTX2 textures, which stay
// compressed on the GPU, and meshopt geometry; the Basis transcoder is
// served with the game (public/basis/), never from a CDN.
//
// The fronts of place Bellecour come the same way (tools/landmarks/
// fronts.cjs, bellecourBaked.json): the real ones, photographed above the
// ground floor and laid on the game's square, which is the real one's size
// but not its blocks. There the game's painted fronts stay behind the
// pictures (a few centimetres in, against holes); the window reliefs and
// balconies give way to them further out (frontNear).
//
// ?sansilots: none of it (the slice as before, for comparison).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import plan from './sliceBaked.json';
import bellecour from './bellecourBaked.json';
import { ROOM_FX } from './windowRooms.js';

const FILES = import.meta.glob('../../../assets/geo/processed/tranche/*.glb', { query: '?url', import: 'default', eager: true });
const FRONTS = import.meta.glob('../../../assets/geo/processed/bellecour/*.glb', { query: '?url', import: 'default', eager: true });
const urlIn = (files, id) => Object.entries(files).find(([k]) => k.endsWith(`/${id}.glb`))?.[1];

// tools/city frame -> slice frame (x - 166.55, z - 36.35); the square's
// fronts are baked in the game's frame.
const SLICE = { x: -166.55, z: -36.35 };

const off = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansilots');
const sliceList = off ? [] : plan.blocks.filter((b) => urlIn(FILES, b.id)).map((b) => ({ ...b, url: urlIn(FILES, b.id), at: SLICE }));
const frontList = off ? [] : bellecour.blocks.filter((b) => urlIn(FRONTS, b.id)).map((b) => ({ ...b, buildings: [], url: urlIn(FRONTS, b.id), at: { x: 0, z: 0 } }));
const blocks = [...sliceList, ...frontList];

// Buildings of the baked blocks (the number of their block, from 1), and the
// street walls they photographed.
const blockOf = new Map();
blocks.forEach((b, i) => { for (const n of b.buildings) blockOf.set(n, i + 1); });
export const BAKED = new Set(blockOf.keys());
export const bakedBlock = (name) => blockOf.get(name) || 0;
// Whether anything is photographed (the game's materials then fade).
export const PHOTOS = blocks.length > 0;

// The block (its number, from 1) of the square's photographed front a face
// of a game building stands on: outward normal (nx, nz), its plane (x or z)
// and its stretch [a0, a1] along it; 0 if none.
export function frontNear(nx, nz, plane, a0, a1) {
  for (let i = sliceList.length; i < blocks.length; i++) {
    const b = blocks[i];
    if (Math.abs(nx - b.n[0]) > 0.01 || Math.abs(nz - b.n[1]) > 0.01 || Math.abs(plane - b.plane) > 0.2) continue;
    if (b.pieces.some((p) => Math.min(a1, p.a1) - Math.max(a0, p.a0) > 0.5 * Math.min(a1 - a0, p.a1 - p.a0))) return i + 1;
  }
  return 0;
}
// The real eaves the south side of the square takes (fronts.cjs), for the
// game building whose front on plane z spans [x0, x1]; null if none.
export function frontHeight(plane, x0, x1) {
  const h = bellecour.heights.find((q) => Math.abs(q.plane - plane) < 0.2 && Math.abs(q.a0 - x0) < 0.05 && Math.abs(q.a1 - x1) < 0.05);
  return h ? h.h : null;
}
const wallsOf = new Map();
for (const [name, x0, z0, x1, z1, back = 0] of plan.walls) {
  if (!BAKED.has(name)) continue;
  if (!wallsOf.has(name)) wallsOf.set(name, []);
  wallsOf.get(name).push({ x0, z0, x1, z1, back });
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

// Where the game's buildings hand over to the photographed blocks: a block
// whose nearest point is within NEAR_AT metres of the camera is the game's,
// beyond FAR_AT the photograph's, in between it stays what it was (no
// flicker on a line); the switch is a crossfade of FADE_T seconds. NEAR.fade:
// 0 (the game's) to 1 (the photograph's), per block; updateNear every frame
// (dt left out: at once).
const NEAR_AT = 42, FAR_AT = 52, FADE_T = 0.6;
const N = Math.max(1, blocks.length);
export const NEAR = { fade: { value: new Float32Array(N) } };
const boxes = [], far = new Uint8Array(N);
export function updateNear(pos, dt = Infinity) {
  const f = NEAR.fade.value, step = dt / FADE_T;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (!b) continue;
    const d = b.distanceToPoint(pos);
    if (d > FAR_AT) far[i] = 1;
    else if (d < NEAR_AT) far[i] = 0;
    f[i] = far[i] ? Math.min(1, f[i] + step) : Math.max(0, f[i] - step);
  }
}

// The crossfade on a material: 'near' drops the fragments of the parts of a
// block (aNear) as it fades to its photograph, 'far' (the photograph of
// block i) the others. One noise for both, so the two dither patterns fit
// into each other.
export function fadeNear(mat, mode, i = 0) {
  // (three's own key is the source of onBeforeCompile: keep the one of the
  // patch underneath, or every faded material would share one program)
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null;
  const index = { value: i };
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uNearFade = NEAR.fade;
    shader.uniforms.uNearI = index;
    const near = mode === 'near';
    if (near) {
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'attribute float aNear;\nvarying float vNear;\nvoid main() {\n  vNear = aNear;');
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform float uNearFade[${N}];\nuniform int uNearI;\n${near ? 'varying float vNear;\n' : ''}void main() {
        {
          float nd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          ${near ? 'int nb = int(vNear + 0.5) - 1;\n          if (nb >= 0 && uNearFade[nb] > nd) discard;' : 'if (uNearFade[uNearI] <= nd) discard;'}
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

// Each block joins the city as soon as it has loaded, and the world waits for
// them at most `wait` ms: a block that fails (no texture decoder where a page
// forbids its workers, a missing file) leaves the game's own buildings there.
export async function buildSliceBlocks(world, wait = 20000) {
  if (!blocks.length) return { group: null, meshes: [] };
  const ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`);
  if (world.renderer) ktx2.detectSupport(world.renderer);
  const loader = new GLTFLoader().setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  const group = new THREE.Group();
  group.name = 'sliceBlocks';
  world.scene.add(group);
  const meshes = [];
  const one = async (b, i) => {
    const gltf = await loader.loadAsync(b.url);
    gltf.scene.name = b.id;
    gltf.scene.position.set(b.at.x, 0, b.at.z);
    const winMat = fadeNear(windowMaterial(), 'far', i), depth = fadeDepth('far', i);
    world.nightMaterials.push(winMat);
    gltf.scene.traverse((m) => {
      if (!m.isMesh) return;
      if (m.name === 'fenetres' || m.material.name === 'fenetres') {
        m.material = winMat;
        m.renderOrder = 2;
        return;
      }
      m.castShadow = true;
      m.receiveShadow = true;
      m.customDepthMaterial = depth;
      const mat = fadeNear(m.material, 'far', i);
      mat.roughness = 0.92;
      mat.metalness = 0;
      if (mat.map) mat.map.anisotropy = 8;
      meshes.push(m);
    });
    group.add(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
    // Only now may the block take over from the game's buildings (updateNear).
    boxes[i] = new THREE.Box3().setFromObject(gltf.scene);
  };
  const all = Promise.all(blocks.map((b, i) => one(b, i).catch((e) => {
    console.warn(`Îlot ${b.id} non chargé :`, e && e.message ? e.message : e);
  }))).then(() => ktx2.dispose());
  await Promise.race([all, new Promise((r) => setTimeout(r, wait))]);
  return { group, meshes };
}
