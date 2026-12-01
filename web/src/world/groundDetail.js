// Close-up detail for the ground: the big ground map (3 px per metre) keeps
// the layout and the road markings, and a world-space detail layer chosen
// per cell (asphalt grain, paving stones, Bellecour gravel, grass) adds
// colour variation and relief near the camera.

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
      const v = 118 + Math.floor(r() * 30);
      x.fillStyle = `rgb(${v},${v - 2},${v - 5})`;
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

export function applyGroundDetail(material, grid, T) {
  const a = atlas();
  const uniforms = {
    tDetail: { value: a.color },
    tDetailN: { value: a.normal },
    tType: { value: typeTexture(grid, T) },
    uGridMin: { value: new THREE.Vector2(grid.minX, grid.minZ) },
    uGridSize: { value: new THREE.Vector2(grid.w, grid.h) },
  };
  material.userData.detail = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = 'varying vec3 vGWorld;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = `uniform sampler2D tDetail; uniform sampler2D tDetailN; uniform sampler2D tType;
      uniform vec2 uGridMin; uniform vec2 uGridSize; varying vec3 vGWorld;
      vec4 gdSample(sampler2D tex, vec2 w, float k, float scale) {
        vec2 uv = w / scale;
        vec2 tile = vec2(mod(k, 2.0), 1.0 - floor(k / 2.0)); // canvas rows are flipped
        vec2 a = (fract(uv) * 0.96 + 0.02 + tile) * 0.5;
        return textureGrad(tex, a, dFdx(uv) * 0.5, dFdy(uv) * 0.5);
      }
      float gdType() { return floor(texture2D(tType, (vGWorld.xz - uGridMin) / uGridSize).r * 255.0 / 60.0 + 0.5); }
      float gdScale(float k) { return k < 0.5 ? 5.0 : k < 1.5 ? 2.2 : k < 2.5 ? 3.5 : 3.0; }
      ` + shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float gdK = gdType();
        float gdFade = 1.0 - smoothstep(45.0, 140.0, distance(cameraPosition, vGWorld));
        vec3 gdC = gdSample(tDetail, vGWorld.xz, gdK, gdScale(gdK)).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), gdC * 2.0, gdFade * 0.9);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 gdN = gdSample(tDetailN, vGWorld.xz, gdK, gdScale(gdK)).xyz * 2.0 - 1.0;
          gdN.xy *= gdFade;
          vec3 nW = normalize(vec3(gdN.x, gdN.z, -gdN.y));
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = gdK < 0.5 ? 0.82 : gdK < 1.5 ? 0.72 : 0.95;
        roughnessFactor += (gdC.r - 0.5) * 0.3 * gdFade;`);
  };
  material.needsUpdate = true;
}
