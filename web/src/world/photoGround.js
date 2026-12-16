// Ground floors photographed from the street (tools/facades rdc.py,
// rdc_glb.py): on the walls the plan lists in `rdc` (a sharp street wall of
// a photographed block whose ground floor the Métropole's 360° pictures see
// clearly, cars and passers-by masked out), the block has a third model,
// `<id>-rdc.glb`: a sheet a few centimetres in front of the game's wall
// line, from under the pavement to the top of the ground floor, the real
// shopfronts, carriage doors, shutters and piers on it. It comes and goes
// with the block's far model (sliceBlocks.js), so the street keeps it from
// LOAD_R in.
//
// The game's own ground floor stays behind it (the stone, its windows cut
// out, the shops' rooms: hidden by the sheet). What the game builds proud of
// the wall there (the shopfronts' frames and fascias, signs, flags, blade
// signs, awnings, lamps, crosses, sirens, door surrounds and plates, window
// grilles, downpipes) would stand over the photograph: those materials go
// through hideOnPhotoGround, which drops their fragments in front of such a
// wall, under the top of its ground floor, while the sheet is in. The shops
// themselves (their doors, interiors, hours, people) are the same: only
// their dress gives way to their photograph.
//
// ?sansrdc: none of it (the game's ground floors everywhere, for comparison).

import * as THREE from 'three';
import { shadowWatch } from '../render/shadowCull.js';
import plan from './sliceBaked.json';

const query = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const OFF = query.has('sansrdc') || query.has('sansilots') || query.has('sansphotos');
// (the block of a building, from 1, as sliceBlocks.js numbers them: not imported, it imports this)
const blockOf = new Map();
plan.blocks.forEach((b, i) => { for (const n of b.buildings) blockOf.set(n, i + 1); });
const bakedBlock = (name) => blockOf.get(name) || 0;
// The walls (game frame) with a photographed ground floor, and their blocks.
const WALLS = OFF ? [] : (plan.rdc || []).map(([name, x0, z0, x1, z1]) => {
  const L = Math.hypot(x1 - x0, z1 - z0) || 1, tx = (x1 - x0) / L, tz = (z1 - z0) / L;
  return { name, x0, z0, L, tx, tz, nx: -tz, nz: tx, slot: bakedBlock(name) };
}).filter((w) => w.slot > 0);
// The blocks that have one.
export const RDC_BLOCKS = new Set(WALLS.map((w) => w.slot - 1));
const TOP = (plan.groundH || 4.2) + 1.0; // (the fascias, flags and lamps reach over the cut)
const IN = 0.35, OUT = 2.6; // (from behind the wall line to the end of an awning)

// A grid of 8 m cells over the walls, for the vertex lookups.
const CELL = 8, grid = new Map();
for (const w of WALLS) {
  const xs = [w.x0, w.x0 + w.tx * w.L], zs = [w.z0, w.z0 + w.tz * w.L];
  const ax = Math.floor((Math.min(...xs) - OUT) / CELL), bx = Math.floor((Math.max(...xs) + OUT) / CELL);
  const az = Math.floor((Math.min(...zs) - OUT) / CELL), bz = Math.floor((Math.max(...zs) + OUT) / CELL);
  for (let i = ax; i <= bx; i++) for (let j = az; j <= bz; j++) {
    const k = i * 100003 + j;
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(w);
  }
}
// The block (from 1) whose photographed ground floor a point stands in front of, or 0.
export function photoGroundAt(x, z) {
  const ws = grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL));
  if (!ws) return 0;
  for (const w of ws) {
    const dx = x - w.x0, dz = z - w.z0;
    const u = dx * w.tx + dz * w.tz, d = dx * w.nx + dz * w.nz;
    if (u > -0.15 && u < w.L + 0.15 && d > -IN && d < OUT) return w.slot;
  }
  return 0;
}

// Which blocks' sheets are in (sliceBlocks.js): one byte per block.
const N = Math.max(1, plan.blocks.length);
const bytes = new Uint8Array(N);
const tex = new THREE.DataTexture(bytes, N, 1, THREE.RedFormat, THREE.UnsignedByteType);
tex.minFilter = tex.magFilter = THREE.NearestFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
shadowWatch(tex); // (read by depth shaders: the sun's cached map follows it)
export function setPhotoGround(i, on) {
  const v = on ? 255 : 0;
  if (bytes[i] !== v) { bytes[i] = v; tex.needsUpdate = true; }
}

// The geometry's vertices tagged with the block of the photographed ground
// floor they stand in front of (aRdc, 0: none). Its positions must be in the
// game frame (the meshes of the ground floors are built in place).
export function tagPhotoGround(g) {
  if (!g || !g.attributes.position || g.attributes.aRdc) return;
  const p = g.attributes.position, n = p.count, a = new Float32Array(n);
  let any = false;
  if (WALLS.length) {
    // (where it stands only: the height is the fragment's, or a quad half under the top would lose a triangle)
    for (let i = 0; i < n; i++) {
      const s = photoGroundAt(p.getX(i), p.getZ(i));
      if (s) { a[i] = s; any = true; }
    }
    // (a piece that runs past the wall's end, a fascia or an awning, goes whole: its triangles take
    // the block of any of their corners, twice over, or half of it would stand cut on a diagonal)
    if (any) {
      const ix = g.index ? g.index.array : null, nt = ix ? ix.length : n;
      for (let pass = 0; pass < 2; pass++) {
        const was = a.slice(); // (one step per pass, whatever the triangles' order)
        for (let t = 0; t + 2 < nt; t += 3) {
          const i0 = ix ? ix[t] : t, i1 = ix ? ix[t + 1] : t + 1, i2 = ix ? ix[t + 2] : t + 2;
          const s = was[i0] || was[i1] || was[i2];
          if (s) { a[i0] = a[i0] || s; a[i1] = a[i1] || s; a[i2] = a[i2] || s; }
        }
      }
    }
  }
  g.setAttribute('aRdc', new THREE.BufferAttribute(any ? a : new Float32Array(n), 1));
}

// The material drops its fragments in front of a photographed ground floor
// whose sheet is in, under its top.
export function hideOnPhotoGround(mat) {
  if (!WALLS.length || mat.userData.photoGround) return mat;
  mat.userData.photoGround = true;
  const prev = mat.onBeforeCompile, prevSrc = prev ? prev.toString() : '';
  const prevKey = Object.prototype.hasOwnProperty.call(mat, 'customProgramCacheKey') ? mat.customProgramCacheKey : null;
  mat.onBeforeCompile = function (shader, renderer) {
    if (prev) prev.call(this, shader, renderer);
    shader.uniforms.uRdcTex = { value: tex };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', `attribute float aRdc;\nflat varying float vRdc;\nvarying float vRdcY;\nvoid main() {`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vRdc = aRdc;
  vec4 rdcP = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  rdcP = instanceMatrix * rdcP;
#endif
  vRdcY = (modelMatrix * rdcP).y;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform sampler2D uRdcTex;\nflat varying float vRdc;\nvarying float vRdcY;\nvoid main() {
  if (vRdc > 0.5 && vRdcY < ${TOP.toFixed(2)} && texelFetch(uRdcTex, ivec2(int(vRdc + 0.5) - 1, 0), 0).r > 0.5) discard;`);
  };
  mat.customProgramCacheKey = function () { return (prevKey ? prevKey.call(this) : prevSrc) + '|photo-ground'; };
  mat.needsUpdate = true;
  return mat;
}

// Every mesh under `root`: its geometry tagged, its material(s) patched.
export function photoGroundMeshes(root) {
  if (!WALLS.length || !root) return;
  root.traverse((m) => {
    if (!m.isMesh) return;
    if (m.isInstancedMesh) {
      // (per instance, from where it stands; its geometry may be shared: a copy of its attributes)
      if (m.geometry.attributes.aRdc) return;
      const n = m.count, a = new Float32Array(Math.max(1, m.instanceMatrix.count)), e = m.instanceMatrix.array;
      let any = false;
      for (let i = 0; i < n; i++) {
        const s = photoGroundAt(e[i * 16 + 12], e[i * 16 + 14]);
        if (s) { a[i] = s; any = true; }
      }
      if (!any) return;
      m.geometry = m.geometry.clone();
      m.geometry.setAttribute('aRdc', new THREE.InstancedBufferAttribute(a, 1));
    } else tagPhotoGround(m.geometry);
    if (m.customDepthMaterial) hideOnPhotoGround(m.customDepthMaterial);
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) hideOnPhotoGround(mat);
  });
}
export const PHOTO_GROUND = WALLS.length > 0;
