// Close-up detail for the ground: the big ground map (3 px per metre) keeps
// the layout and the road markings, and a world-space detail layer chosen
// per cell (asphalt grain, paving stones, Bellecour gravel, grass) adds
// colour variation and relief near the camera. A signed distance texture
// (walls, curb line) adds grime at the foot of the walls, granite curbs,
// tyre tracks and oil drips, gutters, manholes and drain grates.

import * as THREE from 'three';
import { makeRng } from '../util.js';
import { deriveNormalMap } from './textures.js';

const TILE = 512;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Each tile is a modulator around mid grey (0.5 = no change).
function drawAsphalt(x, ox, oy, r) {
  x.fillStyle = '#808080'; x.fillRect(ox, oy, TILE, TILE);
  for (let k = 0; k < 26000; k++) {
    const v = 90 + Math.floor(r() * 90);
    x.fillStyle = `rgb(${v},${v},${v})`;
    x.fillRect(ox + r() * TILE, oy + r() * TILE, 1 + r() * 2, 1 + r() * 2);
  }
  // Patches and repairs, a few cracks.
  for (let k = 0; k < 10; k++) {
    x.fillStyle = `rgba(${r() < 0.5 ? 40 : 160},${r() < 0.5 ? 40 : 160},${r() < 0.5 ? 40 : 160},0.06)`;
    x.beginPath(); x.ellipse(ox + r() * TILE, oy + r() * TILE, 30 + r() * 90, 20 + r() * 60, r() * 3, 0, Math.PI * 2); x.fill();
  }
  x.strokeStyle = 'rgba(30,30,30,0.5)'; x.lineWidth = 1.2;
  for (let k = 0; k < 6; k++) {
    let px = ox + r() * TILE, py = oy + r() * TILE;
    x.beginPath(); x.moveTo(px, py);
    for (let i = 0; i < 12; i++) { px += (r() - 0.5) * 30; py += (r() - 0.5) * 30; x.lineTo(Math.min(ox + TILE, Math.max(ox, px)), Math.min(oy + TILE, Math.max(oy, py))); }
    x.stroke();
  }
}

function drawPaving(x, ox, oy, r) {
  // Rectangular stone slabs, staggered rows, dark joints.
  x.fillStyle = '#5a5a5a'; x.fillRect(ox, oy, TILE, TILE);
  const rows = 8, h = TILE / rows;
  for (let j = 0; j < rows; j++) {
    const w = TILE / 4;
    const off = (j % 2) * w / 2;
    for (let i = -1; i < 5; i++) {
      const sx = ox + i * w + off, sy = oy + j * h;
      // Each slab its own stone: lighter or darker, warmer or cooler, and
      // now and then a replaced one that has not weathered yet.
      let v = 104 + Math.floor(r() * 44);
      if (r() < 0.05) v += r() < 0.5 ? -26 : 22;
      const warm = (r() - 0.5) * 8;
      x.fillStyle = `rgb(${Math.round(v + warm)},${v - 1},${Math.round(v - 3 - warm)})`;
      const x0 = Math.max(ox, sx + 3), x1 = Math.min(ox + TILE, sx + w - 3);
      if (x1 > x0) x.fillRect(x0, sy + 3, x1 - x0, h - 6);
      for (let k = 0; k < 120; k++) {
        const px = sx + 4 + r() * (w - 8);
        if (px < ox || px > ox + TILE) continue;
        const g = v + (r() - 0.5) * 30;
        x.fillStyle = `rgb(${g},${g},${g})`;
        x.fillRect(px, sy + 4 + r() * (h - 8), 2, 2);
      }
    }
  }
}

function drawGravel(x, ox, oy, r) {
  x.fillStyle = '#808080'; x.fillRect(ox, oy, TILE, TILE);
  for (let k = 0; k < 9000; k++) {
    const v = 95 + Math.floor(r() * 80), s = 1.5 + r() * 3;
    x.fillStyle = `rgb(${v + 8},${v},${v - 6})`;
    x.beginPath(); x.ellipse(ox + r() * TILE, oy + r() * TILE, s, s * (0.6 + r() * 0.4), r() * 3, 0, Math.PI * 2); x.fill();
  }
  // Footprints and raked marks.
  x.strokeStyle = 'rgba(70,60,50,0.12)'; x.lineWidth = 3;
  for (let k = 0; k < 14; k++) {
    const y = oy + r() * TILE;
    x.beginPath(); x.moveTo(ox, y); x.bezierCurveTo(ox + 170, y + (r() - 0.5) * 40, ox + 340, y + (r() - 0.5) * 40, ox + TILE, y); x.stroke();
  }
}

function drawGrass(x, ox, oy, r) {
  x.fillStyle = '#7a8a70'; x.fillRect(ox, oy, TILE, TILE);
  for (let k = 0; k < 16000; k++) {
    const px = ox + r() * TILE, py = oy + r() * TILE;
    const v = 80 + r() * 100;
    x.strokeStyle = `rgb(${v * 0.85},${v * 1.1},${v * 0.7})`;
    x.lineWidth = 1;
    x.beginPath(); x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 4, py - 3 - r() * 6); x.stroke();
  }
}

let SHARED = null;
function atlas() {
  if (SHARED) return SHARED;
  const c = canvas(TILE * 2, TILE * 2), x = c.getContext('2d'), r = makeRng(77);
  drawAsphalt(x, 0, 0, r);
  drawPaving(x, TILE, 0, r);
  drawGravel(x, 0, TILE, r);
  drawGrass(x, TILE, TILE, r);
  const color = new THREE.CanvasTexture(c);
  color.colorSpace = THREE.NoColorSpace;
  color.generateMipmaps = true;
  color.minFilter = THREE.LinearMipmapLinearFilter;
  color.anisotropy = 8;
  const normal = deriveNormalMap(c, 2.2);
  normal.anisotropy = 8;
  SHARED = { color, normal };
  return SHARED;
}

// Cell type → detail tile: 0 asphalt, 1 paving, 2 gravel, 3 grass.
function typeTexture(grid, T) {
  const data = new Uint8Array(grid.w * grid.h * 4);
  for (let i = 0; i < grid.cells.length; i++) {
    const t = grid.cells[i];
    const k = t === T.ROAD ? 0 : t === T.PLAZA ? 2 : t === T.GRASS ? 3 : 1;
    data[i * 4] = k * 60;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, grid.w, grid.h, THREE.RGBAFormat);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

// Signed distances, linearly filtered so they are smooth between cells:
// red = to the nearest building wall (-1..8 m), green = to the curb line
// (negative on the carriageway, positive on the sidewalk, ±8 m).
function distTexture(grid, T) {
  const n = grid.w * grid.h;
  const toRoad = grid.distanceField((t) => t === T.ROAD, 9);
  const data = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const t = grid.cells[i];
    const db = t === T.BUILD || t === T.WATER ? -0.5 : grid.distBuild[i] - 0.5;
    const de = t === T.ROAD ? -(grid.distEdge[i] - 0.5) : toRoad[i] - 0.5;
    data[i * 4] = Math.round(Math.max(0, Math.min(1, (db + 1) / 9)) * 255);
    data[i * 4 + 1] = Math.round(Math.max(0, Math.min(1, 0.5 + de / 16)) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, grid.w, grid.h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// Weather and street lighting shared by every ground material: wetness
// (darker, glossier, puddles with rain ripples), night pools of light under
// the lamps and their reflections on wet ground. Driven by the weather
// system and the sky each frame.
export const GROUND_FX = {
  uWet: { value: 0 },
  uRain: { value: 0 },
  uFxTime: { value: 0 },
  uNight: { value: 0 },
  tLamps: { value: null },
  uLampMin: { value: new THREE.Vector2(0, 0) },
  uLampSize: { value: new THREE.Vector2(1, 1) },
  // Night: strength of the lamp pools and of the light from shop windows on
  // the pavement. The nearest lamps are real lights (render/nightLights.js):
  // their painted pools are taken out here (x, z, weight 0-1).
  uLampK: { value: 1.6 },
  uShopK: { value: 0.9 },
  uLive: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(1e6, 1e6, 0)) },
  // Planar mirror of the street (rendered by the graphics when wet).
  tRefl: { value: null },
  uReflMat: { value: new THREE.Matrix4() },
  uReflOn: { value: 0 },
};
{
  const t = new THREE.DataTexture(new Uint8Array(4), 1, 1, THREE.RGBAFormat);
  t.needsUpdate = true;
  GROUND_FX.tLamps.value = t;
  GROUND_FX.tRefl.value = t;
}

// Lamp map, 1 px per metre over the grid: red = pool of light on the ground,
// green = the lamp head seen from below (sampled along reflected rays),
// blue and alpha = where the nearest street tree stands (see below).
export function buildLampMap(world) {
  const g = world.grid, w = g.w, h = g.h;
  const data = new Uint8Array(w * h * 4);
  const R = 10, B = 2.5;
  for (const l of world.lamps) {
    const cx = l.x - g.minX, cz = l.z - g.minZ;
    for (let z = Math.max(0, Math.floor(cz - R)); z <= Math.min(h - 1, Math.ceil(cz + R)); z++) {
      for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(w - 1, Math.ceil(cx + R)); x++) {
        const d = Math.hypot(x + 0.5 - cx, z + 0.5 - cz);
        const i = (z * w + x) * 4;
        if (d < R) { const k = 1 - d / R; data[i] = Math.min(255, data[i] + 255 * k * k); }
        if (d < B) data[i + 1] = Math.min(255, data[i + 1] + 255 * Math.exp(-(d * d) / 1.1));
      }
    }
  }
  // Blue and alpha: the street tree nearest each metre, as its offset from
  // the texel centre (±2 m in steps of 1/63 m; blue 0 = no tree), for the
  // iron grates round the trunks. Read with texelFetch, never filtered.
  for (let i = 3; i < data.length; i += 4) data[i] = 128;
  const best = new Float32Array(w * h).fill(9);
  for (const t of world.trees || []) {
    const cx = t.x - g.minX, cz = t.z - g.minZ;
    for (let z = Math.max(0, Math.floor(cz - 2)); z <= Math.min(h - 1, Math.ceil(cz + 2)); z++) {
      for (let x = Math.max(0, Math.floor(cx - 2)); x <= Math.min(w - 1, Math.ceil(cx + 2)); x++) {
        const dx = cx - (x + 0.5), dz = cz - (z + 0.5), d = Math.hypot(dx, dz);
        const k = z * w + x;
        if (d < 1.9 && d < best[k]) {
          best[k] = d;
          data[k * 4 + 2] = Math.round(128 + dx * 63);
          data[k * 4 + 3] = Math.round(128 + dz * 63);
        }
      }
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  if (GROUND_FX.tLamps.value) GROUND_FX.tLamps.value.dispose();
  GROUND_FX.tLamps.value = tex;
  GROUND_FX.uLampMin.value.set(g.minX, g.minZ);
  GROUND_FX.uLampSize.value.set(w, h);
}

export function applyGroundDetail(material, grid, T) {
  const a = atlas();
  const uniforms = {
    tDetail: { value: a.color },
    tDetailN: { value: a.normal },
    tType: { value: typeTexture(grid, T) },
    tDist: { value: distTexture(grid, T) },
    uGridMin: { value: new THREE.Vector2(grid.minX, grid.minZ) },
    uGridSize: { value: new THREE.Vector2(grid.w, grid.h) },
  };
  material.userData.detail = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, GROUND_FX);
    shader.vertexShader = 'varying vec3 vGWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform sampler2D tDetail; uniform sampler2D tDetailN; uniform sampler2D tType; uniform sampler2D tDist;
      uniform vec2 uGridMin; uniform vec2 uGridSize; varying vec3 vGWorld;
      uniform float uWet; uniform float uRain; uniform float uFxTime; uniform float uNight;
      uniform sampler2D tLamps; uniform vec2 uLampMin; uniform vec2 uLampSize;
      uniform float uLampK; uniform float uShopK; uniform vec3 uLive[4];
      uniform sampler2D tRefl; uniform mat4 uReflMat; uniform float uReflOn;
      vec4 gdSample(sampler2D tex, vec2 w, float k, float scale) {
        vec2 uv = w / scale;
        vec2 tile = vec2(mod(k, 2.0), 1.0 - floor(k / 2.0)); // canvas rows are flipped
        vec2 a = (fract(uv) * 0.96 + 0.02 + tile) * 0.5;
        return textureGrad(tex, a, dFdx(uv) * 0.5, dFdy(uv) * 0.5);
      }
      // x: metres to the nearest wall, y: metres to the curb line (< 0 on the road).
      vec2 gdDistAt(vec2 w) { vec2 d = texture2D(tDist, (w - uGridMin) / uGridSize).rg; return vec2(d.x * 9.0 - 1.0, (d.y - 0.5) * 16.0); }
      float gdType() { return floor(texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).r * 255.0 / 60.0 + 0.5); }
      float gdScale(float k) { return k < 0.5 ? 5.0 : k < 1.5 ? 2.2 : k < 2.5 ? 3.5 : 3.0; }
      float gdHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float gdNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(gdHash(i), gdHash(i + vec2(1.0, 0.0)), f.x), mix(gdHash(i + vec2(0.0, 1.0)), gdHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      // Rain ripples: expanding rings in two offset grids of cells.
      vec2 gdRipples(vec2 p, float t) {
        vec2 acc = vec2(0.0);
        for (int l = 0; l < 2; l++) {
          vec2 q = p * (l == 0 ? 2.6 : 3.7) + float(l) * 7.31;
          vec2 id = floor(q), f = fract(q) - 0.5;
          float h = gdHash(id + float(l) * 13.7);
          vec2 d = f - (vec2(h, fract(h * 17.13)) - 0.5) * 0.5;
          float ph = fract(t * (0.8 + 0.4 * h) + h * 9.0);
          float r = length(d);
          float x = (r - ph * 0.42) * 40.0;
          acc += d / max(r, 1e-3) * sin(x * 3.0) * exp(-x * x * 0.5) * (1.0 - ph) * (1.0 - ph);
        }
        return acc;
      }
      ` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gdK = gdType();
        float gdFade = 1.0 - smoothstep(45.0, 140.0, distance(cameraPosition, vGWorld));
        vec3 gdC = gdSample(tDetail, vGWorld.xz, gdK, gdScale(gdK)).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), gdC * 2.0, gdFade * 0.9);
        // Wear and grime, near and far: no two metres of street alike.
        vec2 gdD = gdDistAt(vGWorld.xz);
        float gdMacro = gdNoise(vGWorld.xz * 0.045) * 0.5 + gdNoise(vGWorld.xz * 0.16 + 5.0) * 0.3 + gdNoise(vGWorld.xz * 0.7 + 9.0) * 0.2;
        diffuseColor.rgb *= mix(0.84, 1.1, gdMacro) * mix(vec3(1.025, 1.0, 0.955), vec3(0.97, 0.99, 1.03), gdNoise(vGWorld.xz * 0.03 + 21.0));
        float gdRough = 0.0, gdIron = 0.0;
        if (gdK > 0.5 && gdK < 1.5) {
          // Sidewalk: rain-splashed grime along the walls, chewing gum, stains.
          diffuseColor.rgb *= 0.86;
          float base = smoothstep(1.6, 0.05, gdD.x) * (0.55 + 0.45 * gdNoise(vGWorld.xz * 1.3));
          diffuseColor.rgb *= 1.0 - 0.3 * base;
          float gum = step(0.988, gdHash(floor(vGWorld.xz * 7.0))) * gdFade;
          diffuseColor.rgb *= 1.0 - 0.4 * gum;
          float stain = smoothstep(0.7, 0.8, gdNoise(vGWorld.xz * 0.33 + 3.3));
          diffuseColor.rgb *= 1.0 - 0.16 * stain;
          gdRough -= 0.12 * stain;
          // The granite curb: pale, smooth, a dark joint every metre or so.
          float curb = smoothstep(0.38, 0.3, gdD.y) * step(0.0, gdD.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.295, 0.28) * (0.85 + 0.3 * gdMacro) * (fract(dot(vGWorld.xz, vec2(1.0)) / 1.2) < 0.02 ? 0.6 : 1.0), curb * 0.85);
        } else if (gdK < 0.5) {
          float de = -gdD.y; // metres from the curb, on the carriageway
          // Gutter: dirt, a darker band of paving setts along the curb.
          float gut = smoothstep(0.55, 0.15, de);
          diffuseColor.rgb *= 1.0 - 0.22 * gut * (0.6 + 0.4 * gdNoise(vGWorld.xz * 2.1));
          // Tyre tracks polished into the asphalt, oil drips between them.
          float tr = 0.0;
          // (Only the lane along each curb: wider areas are crossings and squares.)
          for (int k = 0; k < 2; k++) tr += 1.0 - smoothstep(0.18, 0.5, abs(de - (1.05 + float(k) * 1.6)));
          tr = min(tr, 1.0) * (0.7 + 0.3 * gdNoise(vGWorld.xz * 0.9 + 2.0));
          diffuseColor.rgb *= (1.06 - 0.24 * tr) * (1.0 + 0.08 * smoothstep(0.6, 1.4, de) * (1.0 - tr));
          gdRough -= 0.14 * tr;
          float oil = (1.0 - smoothstep(0.15, 0.45, abs(de - 1.85))) * smoothstep(0.58, 0.72, gdNoise(vGWorld.xz * vec2(1.4, 1.4) + 41.0));
          diffuseColor.rgb *= 1.0 - 0.3 * oil;
          gdRough -= 0.25 * oil;
          // Manholes, away from the curb.
          vec2 mc = floor(vGWorld.xz / 9.0);
          if (gdHash(mc + 0.37) < 0.5) {
            vec2 mp = (mc + 0.2 + 0.6 * vec2(gdHash(mc + 1.1), gdHash(mc + 2.3))) * 9.0;
            float md = length(vGWorld.xz - mp);
            if (md < 0.4 && -gdDistAt(mp).y > 1.4) {
              vec2 q = vGWorld.xz - mp;
              float pat = step(0.5, fract((q.x + q.y) * 9.0)) * 0.5 + step(0.5, fract((q.x - q.y) * 9.0)) * 0.5;
              vec3 iron = vec3(0.13, 0.125, 0.12) * (0.85 + 0.5 * pat * step(md, 0.3));
              iron *= md > 0.34 ? 0.55 : 1.0;
              diffuseColor.rgb = iron * (0.9 + 0.2 * gdMacro);
              gdIron = 1.0;
            }
          }
          // Drain grates in the gutter every 20 m or so.
          if (de < 0.6 && de > -0.05) {
            vec2 gx = vec2(gdDistAt(vGWorld.xz + vec2(0.5, 0.0)).y - gdDistAt(vGWorld.xz - vec2(0.5, 0.0)).y,
                           gdDistAt(vGWorld.xz + vec2(0.0, 0.5)).y - gdDistAt(vGWorld.xz - vec2(0.0, 0.5)).y);
            if (dot(gx, gx) > 0.01) {
              vec2 tn = normalize(vec2(gx.y, -gx.x));
              float along = dot(vGWorld.xz, tn);
              float slot = fract(along / 21.0);
              if (slot < 0.035 && de > 0.08 && de < 0.5) {
                float bar = step(0.45, fract(along / 0.055));
                diffuseColor.rgb = vec3(0.1, 0.095, 0.09) * (bar > 0.5 ? 1.0 : 0.25);
                gdIron = 1.0;
              }
            }
          }
        }
        // Cast-iron grate round each street tree (sidewalks and squares).
        float gdGrate = 0.0;
        if (gdK > 0.5 && gdK < 2.5 && gdFade > 0.0) {
          vec2 tl = vGWorld.xz - uLampMin;
          if (tl.x >= 0.0 && tl.y >= 0.0 && tl.x < uLampSize.x && tl.y < uLampSize.y) {
            ivec2 ti = ivec2(floor(tl));
            vec4 tv = texelFetch(tLamps, ti, 0);
            if (tv.b > 0.01) {
              vec2 q = tl - (vec2(ti) + 0.5 + (tv.ba * 255.0 - 128.0) / 63.0);
              float r = length(q);
              if (r < 0.8) {
                float ang = atan(q.y, q.x) / 6.2832;
                float slot = step(0.45, fract(ang * 40.0)) * step(0.33, r) * step(r, 0.71) * step(0.03, abs(r - 0.52));
                vec3 iron = vec3(0.11, 0.1, 0.094) * (0.85 + 0.3 * gdMacro);
                iron = mix(iron, vec3(0.22, 0.13, 0.07), 0.35 * smoothstep(0.55, 0.8, gdNoise(q * 9.0 + tl)));
                vec3 soil = vec3(0.15, 0.115, 0.085) * (0.75 + 0.5 * gdNoise(q * 14.0));
                vec3 col = r < 0.3 ? soil : mix(iron, vec3(0.025, 0.022, 0.02), slot);
                col *= r > 0.75 ? 0.75 : 1.0;
                diffuseColor.rgb = col;
                gdGrate = r < 0.3 ? 0.0 : 1.0;
                gdIron = max(gdIron, gdGrate);
              }
            }
          }
        }
        float gdW = uWet * (gdK > 2.5 ? 0.35 : 1.0);
        float gdPud = 0.0;
        vec2 gdRipV = vec2(0.0);
        if (gdK < 2.5 && uWet > 0.3) {
          float n = gdNoise(vGWorld.xz * 0.13) * 0.6 + gdNoise(vGWorld.xz * 0.41 + 11.0) * 0.3 + (gdC.r - 0.5) * 0.35;
          n += 0.22 * smoothstep(0.9, 0.1, abs(gdD.y + 0.3)) * step(gdD.y, 0.0);
          float th = 0.74 - 0.12 * uWet;
          gdPud = smoothstep(th, th + 0.025, n) * smoothstep(0.3, 0.75, uWet);
        }
        diffuseColor.rgb *= mix(1.0, 0.6, gdW) * mix(1.0, 0.6, gdPud);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 gdN = gdSample(tDetailN, vGWorld.xz, gdK, gdScale(gdK)).xyz * 2.0 - 1.0;
          gdN.xy *= gdFade * (1.0 - 0.45 * gdW) * (1.0 - gdPud) * (1.0 - gdGrate);
          vec3 nW = normalize(vec3(gdN.x, gdN.z, -gdN.y));
          if (uRain > 0.01 && gdW > 0.05) {
            vec2 rip = gdRipples(vGWorld.xz, uFxTime) * uRain * gdFade;
            gdRipV = rip * (0.2 + 0.8 * gdPud);
            nW = normalize(nW + vec3(rip.x, 0.0, rip.y) * (0.12 + 0.5 * gdPud) * gdW);
          }
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gdK < 0.5 ? 0.82 : gdK < 1.5 ? 0.72 : 0.95;
        roughnessFactor += (gdC.r - 0.5) * 0.3 * gdFade + gdRough;
        roughnessFactor = mix(roughnessFactor, 0.5, gdIron);
        roughnessFactor = mix(roughnessFactor, gdK > 2.5 ? 0.7 : 0.3 + (gdC.r - 0.5) * 0.2, gdW);
        roughnessFactor = mix(roughnessFactor, uReflOn > 0.5 ? 0.3 : 0.05, gdPud);`)
      .replace('#include <opaque_fragment>', `
        if (uReflOn > 0.5 && gdW > 0.02) {
          // Wet street as a blurred mirror: sharper in puddles, streaked
          // vertically like light on wet asphalt, Fresnel-weighted.
          vec4 rc = uReflMat * vec4(vGWorld, 1.0);
          vec2 ruv = rc.xy / rc.w + gdRipV * 0.015;
          float rb = mix(2.2, 0.2, gdPud);
          float st = mix(0.018, 0.004, gdPud);
          vec3 rcol = texture2D(tRefl, ruv, rb).rgb * 0.36
            + (texture2D(tRefl, ruv + vec2(0.0, st), rb).rgb + texture2D(tRefl, ruv - vec2(0.0, st), rb).rgb) * 0.22
            + (texture2D(tRefl, ruv + vec2(0.0, st * 2.4), rb).rgb + texture2D(tRefl, ruv - vec2(0.0, st * 2.4), rb).rgb) * 0.1;
          float cosT = clamp(normalize(cameraPosition - vGWorld).y, 0.0, 1.0);
          float fr = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
          float edge = smoothstep(0.0, 0.05, ruv.x) * smoothstep(1.0, 0.95, ruv.x) * smoothstep(0.0, 0.05, ruv.y) * smoothstep(1.0, 0.95, ruv.y);
          // Gravel and grass only mirror in their puddles.
          float rk = clamp(fr * gdW * mix(gdK > 1.5 ? 0.25 : 0.75, 1.0, gdPud) * edge, 0.0, 0.92);
          outgoingLight = mix(outgoingLight, rcol, rk);
        }
        #include <opaque_fragment>`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        if (uNight > 0.02) {
          vec2 gdLuv = (vGWorld.xz - uLampMin) / uLampSize;
          vec3 gdLamp = vec3(1.0, 0.74, 0.42);
          // Painted pools (10 m radius), minus those of the lamps that are
          // real lights right now.
          float gdPool = texture2D(tLamps, gdLuv).r;
          for (int i = 0; i < 4; i++) {
            float k = max(0.0, 1.0 - distance(vGWorld.xz, uLive[i].xy) / 10.0);
            gdPool -= uLive[i].z * k * k;
          }
          totalEmissiveRadiance += diffuseColor.rgb * max(gdPool, 0.0) * uNight * gdLamp * uLampK;
          // Lit shop windows spill onto the pavement in front of them (some
          // shops are closed: soft gaps along the street).
          float gdShop = exp(-max(gdD.x, 0.0) / 1.7) * step(-0.2, gdD.x) * smoothstep(0.3, 0.6, gdNoise(vGWorld.xz * 0.22 + 40.0));
          totalEmissiveRadiance += diffuseColor.rgb * gdShop * uNight * uShopK * vec3(1.0, 0.88, 0.7);
          if (gdW > 0.05 && uReflOn < 0.5) {
            // Lamp heads mirrored by the wet ground: follow the reflected
            // view ray up to lamp height; the rougher the surface, the
            // longer the streak (several heights averaged).
            vec3 v = normalize(vGWorld - cameraPosition);
            vec3 r = vec3(v.x, max(-v.y, 0.012), v.z);
            float spread = mix(0.4, 0.1, gdPud);
            float refl = 0.0;
            for (int k = 0; k < 8; k++) {
              float hk = 5.8 * exp(spread * (float(k) - 3.5) / 3.5);
              vec2 hit = vGWorld.xz + r.xz * (hk / r.y);
              refl += texture2D(tLamps, (hit - uLampMin) / uLampSize, 1.5).g;
            }
            float fres = 0.35 + 0.65 * pow(1.0 - r.y, 4.0);
            totalEmissiveRadiance += gdLamp * refl * 0.15 * fres * uNight * gdW * mix(1.4, 3.2, gdPud);
          }
        }`);
  };
  material.needsUpdate = true;
}
