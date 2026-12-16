// The relief of the slopes: the city drawn bent over it.
//
// The game walks and drives on a level grid (y 0). The slopes of the
// Croix-Rousse rise 40 m and more above it: rather than lift the whole game
// into three dimensions, every vertex is drawn raised by the relief under
// it (tools/city/web_relief.py, relief.json: IGN's LiDAR HD ground above the
// level the rest of the city keeps). Walls stay vertical, a street climbs, a
// car on it tilts, a walker's feet stay on it; the grid, the physics and the
// traffic know nothing of it.
//
// How: the vertex shader chunks project_vertex and worldpos_vertex of three
// (every built-in material, its depth and shadow passes included) add
// reliefY(world xz) to the world position, read by hand (texelFetch,
// bilinear) from a float texture given to every material of the ShaderLib
// (reliefMap, reliefBox: x0, z0, 1 / step, on). A material whose geometry
// already stands at its real height (the photomesh blocks and monuments on
// the slopes, the far city, the sky) defines NO_BEND. A shader that is not
// given the texture (custom ShaderMaterials) sees reliefBox.w at 0: no
// bend (lampHalos.js and illuminations.js add it themselves, RELIEF_GLSL).
//
// The camera rises by the relief under the player (or under itself, when
// higher), the aim's rays come back down by as much (cam.reliefY), and the
// frustum tests look at both a bounding sphere and that sphere raised.
//
// This module patches three when it is first imported: main.js imports it
// before anything builds a material.

import * as THREE from 'three';
import data from './relief.json';

const NX = data.nx, NZ = data.nz, STEP = data.step, X0 = data.x0, Z0 = data.z0;
const H = (() => {
  const bin = atob(data.cm);
  const u16 = new Uint16Array(NX * NZ);
  for (let i = 0; i < u16.length; i++) u16[i] = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
  const f = new Float32Array(NX * NZ);
  for (let i = 0; i < f.length; i++) f[i] = u16[i] / 100;
  return f;
})();

// lift: what real heights (tools/city frame, y = NGF - 167.8) lose where the
// relief rises fully (h = g - y0 - w / 2, web_relief.py).
export const RELIEF = { x0: X0, z0: Z0, step: STEP, nx: NX, nz: NZ, max: data.max, y0: data.y0, lift: data.y0 + data.w / 2 };

// The highest relief in coarse cells (C × C samples), for quick tests.
const C = 16, CX = Math.ceil(NX / C), CZ = Math.ceil(NZ / C);
const CMAX = (() => {
  const m = new Float32Array(CX * CZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = ((j / C) | 0) * CX + ((i / C) | 0);
    if (H[j * NX + i] > m[k]) m[k] = H[j * NX + i];
  }
  return m;
})();
// The highest relief over a box of the ground (cells touching it, one more
// sample round for the bilinear reading; the whole grid's when large).
function coarseMax(x0, z0, x1, z1) {
  const s = STEP * C;
  let i0 = Math.floor((x0 - X0 - STEP) / s), i1 = Math.floor((x1 - X0 + STEP) / s);
  let j0 = Math.floor((z0 - Z0 - STEP) / s), j1 = Math.floor((z1 - Z0 + STEP) / s);
  if (i1 < 0 || j1 < 0 || i0 >= CX || j0 >= CZ) return 0;
  i0 = Math.max(0, i0); j0 = Math.max(0, j0); i1 = Math.min(CX - 1, i1); j1 = Math.min(CZ - 1, j1);
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > 64) return data.max;
  let m = 0;
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (CMAX[j * CX + i] > m) m = CMAX[j * CX + i];
  return m;
}

export { coarseMax as reliefMaxOver };

// The relief under a point of the game frame, metres (0 off the grid).
export function reliefAt(x, z) {
  const gx = (x - X0) / STEP, gz = (z - Z0) / STEP;
  const i = Math.floor(gx), j = Math.floor(gz);
  if (i < 0 || j < 0 || i >= NX - 1 || j >= NZ - 1) return 0;
  const fx = gx - i, fz = gz - j, k = j * NX + i;
  const a = H[k] + (H[k + 1] - H[k]) * fx, b = H[k + NX] + (H[k + NX + 1] - H[k + NX]) * fx;
  return a + (b - a) * fz;
}

// The relief's slope there (rise per metre along x and z).
export function reliefSlope(x, z) {
  const d = STEP;
  return [(reliefAt(x + d, z) - reliefAt(x - d, z)) / (2 * d), (reliefAt(x, z + d) - reliefAt(x, z - d)) / (2 * d)];
}

// What the slope does to a body that can slide or roll freely on it: the
// game's ground is level (the grid, the physics engine), so gravity's pull
// down the slope is given by hand. A point held to the surface y = h(x, z)
// with no friction gains g ∇h / (1 + |∇h|²) of horizontal speed per second,
// downhill. Written into out ([ax, az], m/s²); returns the slope's size
// (rise per metre), 0 on the level.
const G = 9.81;
export function reliefPull(x, z, out) {
  const d = STEP;
  const sx = (reliefAt(x + d, z) - reliefAt(x - d, z)) / (2 * d);
  const sz = (reliefAt(x, z + d) - reliefAt(x, z - d)) / (2 * d);
  const s2 = sx * sx + sz * sz;
  if (s2 < 1e-6) { out[0] = out[1] = 0; return 0; }
  const k = -G / (1 + s2);
  out[0] = k * sx; out[1] = k * sz;
  return Math.sqrt(s2);
}

const tex = new THREE.DataTexture(H, NX, NZ, THREE.RedFormat, THREE.FloatType);
tex.minFilter = tex.magFilter = THREE.NearestFilter;
tex.generateMipmaps = false;
tex.needsUpdate = true;
// (every built-in material clones its uniforms, and a texture's clone marks
// the source changed: the 4 MB map went to the GPU again for each new
// material. Read-only here: the clones are the texture itself)
tex.clone = function () { return this; };

// Shared by the custom shaders that bend themselves.
export const reliefUniforms = {
  reliefMap: { value: tex },
  reliefBox: { value: new THREE.Vector4(X0, Z0, 1 / STEP, 1) },
};

export const RELIEF_GLSL = /* glsl */ `
uniform sampler2D reliefMap;
uniform vec4 reliefBox;
float reliefY(vec2 p) {
  if (reliefBox.w < 0.5) return 0.0;
  vec2 g = (p - reliefBox.xy) * reliefBox.z;
  ivec2 n = textureSize(reliefMap, 0);
  if (g.x < 0.0 || g.y < 0.0 || g.x >= float(n.x - 1) || g.y >= float(n.y - 1)) return 0.0;
  ivec2 i = ivec2(floor(g));
  vec2 f = g - vec2(i);
  float a = texelFetch(reliefMap, i, 0).r, b = texelFetch(reliefMap, i + ivec2(1, 0), 0).r;
  float c = texelFetch(reliefMap, i + ivec2(0, 1), 0).r, d = texelFetch(reliefMap, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

// Patch the chunks once.
let patched = false;
function patch() {
  if (patched) return;
  patched = true;
  const C = THREE.ShaderChunk;
  // (common is in every built-in vertex and fragment shader; the function
  // is only called from the vertex chunks)
  C.common = C.common + '\n#ifndef RELIEF_DECL\n#define RELIEF_DECL\n' + RELIEF_GLSL + '\n#endif\n';
  const pv = 'mvPosition = modelViewMatrix * mvPosition;';
  if (!C.project_vertex.includes(pv)) throw new Error('relief: project_vertex changed');
  C.project_vertex = C.project_vertex.replace(pv, `#ifdef NO_BEND
	${pv}
#else
	mvPosition = modelMatrix * mvPosition;
	mvPosition.y += reliefY(mvPosition.xz);
	mvPosition = viewMatrix * mvPosition;
#endif`);
  const wv = 'worldPosition = modelMatrix * worldPosition;';
  if (!C.worldpos_vertex.includes(wv)) throw new Error('relief: worldpos_vertex changed');
  C.worldpos_vertex = C.worldpos_vertex.replace(wv, `${wv}
	#ifndef NO_BEND
	worldPosition.y += reliefY(worldPosition.xz);
	#endif`);
  // Every built-in material gets the texture (the same one: see tex.clone).
  for (const lib of Object.values(THREE.ShaderLib)) {
    if (!lib.uniforms) continue;
    lib.uniforms.reliefMap = { value: tex };
    lib.uniforms.reliefBox = { value: new THREE.Vector4(X0, Z0, 1 / STEP, 1) };
  }
  // Frustum tests: a sphere, or that sphere raised by the relief under it
  // (grown a little: the relief varies across it).
  const F = THREE.Frustum.prototype, orig = F.intersectsSphere;
  const s2 = new THREE.Sphere();
  F.intersectsSphere = function (sphere) {
    if (orig.call(this, sphere)) return true;
    const c = sphere.center, r = sphere.radius;
    // (most culled things stand where the relief is nil, or lie far out of
    // view whatever it lifts them by: the highest relief round them first)
    const top = coarseMax(c.x - r, c.z - r, c.x + r, c.z + r);
    if (top < 0.05) return false;
    for (const pl of this.planes) if (pl.distanceToPoint(c) + (pl.normal.y + 1) * top * 0.5 + r + 1 < 0) return false;
    const h = Math.max(reliefAt(c.x, c.z), reliefAt(c.x + r, c.z), reliefAt(c.x - r, c.z), reliefAt(c.x, c.z + r), reliefAt(c.x, c.z - r));
    if (h < 0.05) return false;
    s2.center.set(c.x, c.y + h * 0.5, c.z);
    s2.radius = r + h * 0.5 + 1;
    return orig.call(this, s2);
  };
}
patch();

// A material (or every material of an object) left unbent: its geometry
// stands at its real height already.
export function noBend(target) {
  const one = (m) => {
    if (!m || (m.defines && 'NO_BEND' in m.defines)) return;
    m.defines = { ...(m.defines || {}), NO_BEND: '' };
    m.needsUpdate = true;
  };
  if (target.isMaterial) one(target);
  else target.traverse?.((o) => { if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(one); });
}

// Whether the relief rises anywhere over a box of the game frame.
export function reliefOver(x0, z0, x1, z1) {
  if (x1 < X0 || z1 < Z0 || x0 > X0 + (NX - 1) * STEP || z0 > Z0 + (NZ - 1) * STEP) return false;
  const i0 = Math.max(0, Math.floor((x0 - X0) / STEP)), i1 = Math.min(NX - 1, Math.ceil((x1 - X0) / STEP));
  const j0 = Math.max(0, Math.floor((z0 - Z0) / STEP)), j1 = Math.min(NZ - 1, Math.ceil((z1 - Z0) / STEP));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (H[j * NX + i] > 0.02) return true;
  return false;
}

// The bend moves vertices only: a long flat triangle (the ground, a kerb, a
// road marking) would cut through the slope between its corners. The flat
// meshes over the relief are cut into triangles no longer than EDGE metres
// (longest edge split at its middle, every attribute interpolated), where
// the relief rises under them.
const EDGE = 3;
const _b = new THREE.Box3();
export function bendFlatMeshes(root) {
  let cut = 0, added = 0;
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.isBatchedMesh || o.userData.noBendCut) return;
    const g = o.geometry;
    if (!g || !g.attributes.position || Object.keys(g.morphAttributes).length) return;
    if (Object.values(g.attributes).some((a) => a.isInterleavedBufferAttribute || a.isInstancedBufferAttribute)) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some((m) => m && m.defines && 'NO_BEND' in m.defines)) return;
    o.updateWorldMatrix(true, false);
    if (!g.boundingBox) g.computeBoundingBox();
    _b.copy(g.boundingBox).applyMatrix4(o.matrixWorld);
    if (_b.max.y - _b.min.y > 4) return; // (not flat: walls stay as they are)
    if (Math.max(_b.max.x - _b.min.x, _b.max.z - _b.min.z) < EDGE) return;
    if (!reliefOver(_b.min.x, _b.min.z, _b.max.x, _b.max.z)) return;
    const before = (g.index ? g.index.count : g.attributes.position.count) / 3;
    const ng = cutGeometry(g, o.matrixWorld);
    if (!ng) return;
    o.geometry = ng;
    g.dispose();
    cut++;
    added += (ng.attributes.position.count / 3) - before;
  });
  return { cut, added };
}

function cutGeometry(g, mw) {
  const src = g.index ? g.toNonIndexed() : g;
  const names = Object.keys(src.attributes);
  const A = names.map((n) => src.attributes[n]);
  const pos = src.attributes.position, nTri = pos.count / 3;
  const groups = g.groups.length ? g.groups : [{ start: 0, count: (g.index ? g.index.count : pos.count), materialIndex: 0 }];
  const out = names.map(() => []);
  const newGroups = [];
  const P = new THREE.Vector3();
  let any = false;
  // a vertex: the values of every attribute
  const vert = (k) => A.map((a) => { const v = new Array(a.itemSize); for (let c = 0; c < a.itemSize; c++) v[c] = a.getComponent(k, c); return v; });
  const mid = (u, v) => u.map((x, n) => x.map((y, c) => (y + v[n][c]) / 2));
  const wxz = (v) => { P.set(v[0][0], v[0][1], v[0][2]).applyMatrix4(mw); return [P.x, P.z]; };
  const emit = (t) => { for (const v of t) for (let n = 0; n < names.length; n++) for (const c of v[n]) out[n].push(c); };
  const split = (t, depth) => {
    const w = t.map(wxz);
    const l = [0, 1, 2].map((e) => Math.hypot(w[e][0] - w[(e + 1) % 3][0], w[e][1] - w[(e + 1) % 3][1]));
    const e = l[0] >= l[1] && l[0] >= l[2] ? 0 : l[1] >= l[2] ? 1 : 2;
    if (l[e] <= EDGE || depth > 14) { emit(t); return 1; }
    const xs = w.map((p) => p[0]), zs = w.map((p) => p[1]);
    if (!reliefOver(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs))) { emit(t); return 1; }
    any = true;
    const a = t[e], b = t[(e + 1) % 3], c = t[(e + 2) % 3], m = mid(a, b);
    return split([a, m, c], depth + 1) + split([m, b, c], depth + 1);
  };
  for (const gr of groups) {
    const t0 = Math.floor(gr.start / 3), t1 = Math.min(nTri, Math.floor((gr.start + gr.count) / 3));
    let n = 0;
    const start = out[0].length / A[0].itemSize;
    for (let t = t0; t < t1; t++) n += split([vert(3 * t), vert(3 * t + 1), vert(3 * t + 2)], 0);
    newGroups.push({ start, count: n * 3, materialIndex: gr.materialIndex });
  }
  if (!any) { if (src !== g) src.dispose(); return null; }
  const ng = new THREE.BufferGeometry();
  names.forEach((name, n) => {
    const a = A[n];
    // (normalized attributes were read as floats: kept as floats)
    const arr = a.normalized ? new Float32Array(out[n]) : new a.array.constructor(out[n]);
    ng.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize, false));
  });
  if (g.groups.length) for (const gr of newGroups) ng.addGroup(gr.start, gr.count, gr.materialIndex);
  ng.computeBoundingBox();
  ng.computeBoundingSphere();
  ng.userData = { ...g.userData };
  if (src !== g) src.dispose();
  return ng;
}
