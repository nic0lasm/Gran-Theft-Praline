// Blades of grass on the lawns near the camera. Up close the lawn's shading
// (groundDetail.js) reads as felt: here tufts of blades, crossed cards with
// a painted alpha texture, stand on it within a few tens of metres. They are
// cut in chunks of the city grid built when first needed, and the chunks in
// range are copied into one instanced mesh (one draw call), refreshed only
// when the camera enters another chunk. Their normals point up, so they take
// the light of the ground they stand on; no shadows cast, no depth written,
// no new shader but a frost tint (systems/frost.js).

import * as THREE from 'three';
import { GROUND_FX, SUN_LIT_GLSL } from './groundDetail.js';
import { canvas } from './textures.js';

const CHUNK = 12;
const RANGE = { ultra: 22, haute: 14 }; // metres; nothing at 'basse'
const DENSITY = { ultra: 12, haute: 7 }; // tufts per square metre
const MAX = 26000;
const W = 0.42, H = 0.11; // a tuft card, metres

function bladeTexture() {
  const c = canvas(256, 64), x = c.getContext('2d');
  let s = 91;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let i = 0; i < 150; i++) {
    const bx = 4 + r() * 248, h = 64 * (0.4 + 0.6 * r()), lean = (r() - 0.5) * 22, bw = 2 + r() * 2.5;
    const g = 150 + r() * 70, yel = r() < 0.2 ? 1 : 0;
    const top = yel ? `rgb(${g * 0.95},${g * 0.9},${g * 0.45})` : `rgb(${g * 0.66},${g * 0.85},${g * 0.44})`;
    const gr = x.createLinearGradient(0, 64, 0, 64 - h);
    gr.addColorStop(0, `rgb(${g * 0.42},${g * 0.6},${g * 0.27})`);
    gr.addColorStop(1, top);
    x.fillStyle = gr;
    x.beginPath();
    x.moveTo(bx - bw / 2, 64);
    x.quadraticCurveTo(bx + lean * 0.3, 64 - h * 0.6, bx + lean, 64 - h);
    x.quadraticCurveTo(bx + lean * 0.3 + bw * 0.3, 64 - h * 0.6, bx + bw / 2, 64);
    x.fill();
  }
  // The see-through pixels take the blades' mean colour (a canvas stores
  // them black, and the smaller mip levels would darken the blades), the
  // rows are turned over for a data texture (uv.y runs up the blades).
  const src = x.getImageData(0, 0, 256, 64).data, data = new Uint8Array(256 * 64 * 4);
  const mean = [0, 0, 0];
  let n = 0;
  for (let i = 0; i < src.length; i += 4) if (src[i + 3] > 200) { mean[0] += src[i]; mean[1] += src[i + 1]; mean[2] += src[i + 2]; n++; }
  for (let y = 0; y < 64; y++) {
    for (let i = 0; i < 256; i++) {
      const o = (y * 256 + i) * 4, d = ((63 - y) * 256 + i) * 4, a = src[o + 3];
      for (let k = 0; k < 3; k++) data[d + k] = a > 200 ? src[o + k] : mean[k] / n;
      data[d + 3] = a;
    }
  }
  const t = new THREE.DataTexture(data, 256, 64, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

// Three cards crossing at odd angles, a little apart (not an asterisk
// from above), both windings (one-sided material: a double-sided
// one would turn the up normals down on the back faces).
function tuftGeometry() {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  const CARDS = [[0, 0, 0, 1], [1.05, 0.11, 0.07, 0.85], [2.25, -0.09, 0.1, 0.92]];
  for (const [a, ox, oz, wk] of CARDS) {
    const ca = Math.cos(a) * W * wk / 2, sa = Math.sin(a) * W * wk / 2;
    for (let side = 0; side < 2; side++) {
      const b = pos.length / 3;
      for (const [x, z, y, u, v] of [[-ca, -sa, 0, 0, 0], [ca, sa, 0, 1, 0], [ca, sa, H, 1, 1], [-ca, -sa, H, 0, 1]]) {
        pos.push(x + ox, y, z + oz); nor.push(0, 1, 0); uv.push(u, v);
        const k2 = y > 0 ? 1 : 0.8;
        col.push(k2, k2, k2);
      }
      if (side) idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
      else idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// detail: the ground material's uniforms (groundDetail.js): tType holds the
// cell types (grass = 3), tDist the smooth distance to the gravel's edge.
export function buildGrassTufts(world, detail) {
  const g = world.grid;
  const types = detail.tType.value.image.data, dist = detail.tDist.value.image.data;
  const isGrass = (ix, iz) => ix >= 0 && iz >= 0 && ix < g.w && iz < g.h && Math.round(types[(iz * g.w + ix) * 4] / 60) === 3;
  // Signed distance to the gravel (> 0 inside it), filtered as on the GPU.
  const pe = (x, z) => {
    const fx = Math.min(g.w - 1.001, Math.max(0, x - g.minX - 0.5)), fz = Math.min(g.h - 1.001, Math.max(0, z - g.minZ - 0.5));
    const ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz;
    const b = (i, j) => dist[((iz + j) * g.w + ix + i) * 4 + 2];
    const v = (b(0, 0) * (1 - ax) + b(1, 0) * ax) * (1 - az) + (b(0, 1) * (1 - ax) + b(1, 1) * ax) * az;
    return (v / 255 - 0.5) * 16;
  };
  const mat = new THREE.MeshStandardMaterial({ map: bladeTexture(), alphaTest: 0.5, vertexColors: true, roughness: 0.9, metalness: 0 });
  // The blades write no depth and are drawn after the other opaque things:
  // the ambient occlusion, rebuilt from the depth, would otherwise see each
  // card as a wall standing on the lawn and darken it.
  mat.depthWrite = false;
  // Hoarfrost on the blades (systems/frost.js, the lawn's own share w):
  // white needles, thicker towards the tips, which stick out into the cold.
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFrost = GROUND_FX.uFrost;
    shader.uniforms.uFrostS = GROUND_FX.uFrostS;
    shader.uniforms.uSnow = GROUND_FX.uSnow;
    shader.uniforms.uSnowS = GROUND_FX.uSnowS;
    shader.fragmentShader = 'uniform vec4 uFrost; uniform vec4 uFrostS; uniform vec4 uSnow; uniform vec4 uSnowS;\n' + shader.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', SUN_LIT_GLSL)
      .replace('#include <map_fragment>', `#include <map_fragment>
      {
        float fw = uFrost.w;
        if (uFrostS.w != fw) fw = mix(fw, uFrostS.w, gdSunLit());
        if (fw > 0.0) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.68), fw * (0.2 + 0.35 * vMapUv.y));
        // Snow on the lawn (systems/snow.js, cm): the blades' feet buried,
        // only their tips stand out of it, flecked white; gone under 11 cm.
        float sd = uSnow.y;
        if (uSnowS.y != sd) sd = mix(sd, uSnowS.y, gdSunLit());
        if (sd > 0.0) {
          if (vMapUv.y < sd / ${(H * 100).toFixed(1)}) discard;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.8, 0.84), min(0.5, sd * 0.12) * (1.0 - vMapUv.y * 0.5));
        }
      }`);
  };
  const mesh = new THREE.InstancedMesh(tuftGeometry(), mat, MAX);
  mesh.renderOrder = 1;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color());
  mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.visible = false;
  const group = new THREE.Group();
  group.add(mesh);
  world.scene.add(group);

  const cache = new Map();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  // A chunk's tufts at the 'ultra' density; 'haute' keeps a share of them.
  const chunk = (cx, cz) => {
    const key = `${cx},${cz}`;
    let c = cache.get(key);
    if (c) return c;
    let seed = (Math.imul(cx, 73856093) ^ Math.imul(cz, 19349663)) >>> 0 || 1;
    const r = () => { seed = Math.imul(seed ^ (seed >>> 15), 2246822519) >>> 0; seed ^= seed >>> 13; return (seed >>> 0) / 4294967296; };
    const mats = [], cols = [];
    const x0 = cx * CHUNK, z0 = cz * CHUNK;
    for (let iz = g.iz(z0); iz < g.iz(z0 + CHUNK); iz++) {
      for (let ix = g.ix(x0); ix < g.ix(x0 + CHUNK); ix++) {
        if (!isGrass(ix, iz)) continue;
        const near = pe(g.minX + ix + 0.5, g.minZ + iz + 0.5) > -1.6; // the smooth gravel edge may cut the cell
        for (let k = 0; k < DENSITY.ultra; k++) {
          const x = g.minX + ix + r(), z = g.minZ + iz + r(), a = r() * Math.PI, hk = 0.65 + r() * 0.7, wk = 0.8 + r() * 0.4, tone = r(), keep = r();
          if (near && pe(x, z) > -0.12) continue;
          m.compose(p.set(x, 0, z), q.setFromAxisAngle(up, a), s.set(wk, hk, wk));
          mats.push(...m.elements, keep);
          cols.push(0.88 + 0.24 * tone, 0.9 + 0.18 * tone, 0.86 + 0.14 * tone);
        }
      }
    }
    c = { m: new Float32Array(mats), c: new Float32Array(cols), n: cols.length / 3 };
    cache.set(key, c);
    return c;
  };

  let lastKey = '';
  return {
    group,
    update(cam, quality) {
      const R = RANGE[quality] || 0;
      if (!R) { mesh.visible = false; lastKey = ''; return; }
      const ccx = Math.floor(cam.x / CHUNK), ccz = Math.floor(cam.z / CHUNK);
      const key = `${quality},${ccx},${ccz}`;
      mesh.visible = mesh.count > 0 && cam.y < 30;
      if (key === lastKey) return;
      lastKey = key;
      const share = DENSITY[quality] / DENSITY.ultra, rc = Math.ceil(R / CHUNK);
      const im = mesh.instanceMatrix.array, ic = mesh.instanceColor.array;
      // The chunks in range, nearest first (if the cap is reached, the
      // farthest go without).
      const near = [];
      for (let cz = ccz - rc; cz <= ccz + rc; cz++) {
        for (let cx = ccx - rc; cx <= ccx + rc; cx++) {
          const dx = Math.max(0, Math.abs(cx - ccx) - 1) * CHUNK, dz = Math.max(0, Math.abs(cz - ccz) - 1) * CHUNK;
          if (dx * dx + dz * dz <= R * R) near.push([dx * dx + dz * dz + Math.abs(cx - ccx) + Math.abs(cz - ccz), cx, cz]);
        }
      }
      near.sort((a, b) => a[0] - b[0]);
      let n = 0;
      for (const [, cx, cz] of near) {
        const c = chunk(cx, cz);
        for (let i = 0; i < c.n && n < MAX; i++) {
          if (c.m[i * 17 + 16] > share) continue;
          for (let e = 0; e < 16; e++) im[n * 16 + e] = c.m[i * 17 + e];
          ic[n * 3] = c.c[i * 3]; ic[n * 3 + 1] = c.c[i * 3 + 1]; ic[n * 3 + 2] = c.c[i * 3 + 2];
          n++;
        }
        if (n >= MAX) break;
      }
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      mesh.visible = n > 0 && cam.y < 30;
      // Far chunks leave the cache.
      for (const [k, c] of cache) {
        const [cx, cz] = k.split(',').map(Number);
        if (Math.abs(cx - ccx) > rc + 3 || Math.abs(cz - ccz) > rc + 3) cache.delete(k);
      }
    },
  };
}
