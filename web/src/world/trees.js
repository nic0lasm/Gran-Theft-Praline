// Trees: plane trees with a mottled trunk, limbs that fork at 4 m and
// reach into separate clumps of leaf cards (alpha-tested sprigs of drawn
// leaves). The cards' normals point out of the crown so it lights like a
// soft volume, darker deep inside; leaves glow against the sun and sway in
// the wind.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// A sprig of plane-tree leaves: five-lobed, broad, yellow-green on top,
// paler underneath, on thin twigs, with gaps for the sky to show through.
function leafTexture() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), r = makeRng(11);
  x.clearRect(0, 0, S, S);
  x.strokeStyle = 'rgba(92,74,50,0.95)';
  for (let k = 0; k < 7; k++) {
    x.lineWidth = 2 + r() * 2;
    x.beginPath(); x.moveTo(S / 2, S - 6);
    x.quadraticCurveTo(S / 2 + (r() - 0.5) * 240, S * 0.6, 50 + r() * (S - 100), 40 + r() * 260);
    x.stroke();
  }
  const leaf = (px, py, s, rot, h, l, sat) => {
    x.save(); x.translate(px, py); x.rotate(rot);
    x.beginPath();
    // Five pointed lobes around the petiole.
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + ((i - 5) / 10) * Math.PI * 1.7;
      const rr = i % 2 === 0 ? s : s * (0.48 + r() * 0.08);
      const lobe = i === 4 || i === 6 ? 1.08 : i === 0 || i === 10 ? 0.7 : 1;
      x.lineTo(Math.cos(a) * rr * lobe, Math.sin(a) * rr * lobe);
    }
    x.closePath();
    x.fillStyle = `hsl(${h},${sat}%,${l}%)`; x.fill();
    // Light falls on one half of the blade.
    x.fillStyle = `hsla(${h - 6},${sat + 8}%,${l + 12}%,0.45)`;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(-s * 0.9, -s * 0.4); x.lineTo(-s * 0.2, -s); x.closePath(); x.fill();
    // Veins.
    x.strokeStyle = `hsla(${h},25%,${l + 18}%,0.55)`; x.lineWidth = 1.1;
    for (const a of [-1.1, -0.45, 0, 0.45, 1.1]) { x.beginPath(); x.moveTo(0, s * 0.15); x.lineTo(Math.sin(a) * s * 0.85, -Math.cos(a) * s * 0.85); x.stroke(); }
    x.restore();
  };
  // Clumps of leaves, leaving holes between them.
  for (let cl = 0; cl < 9; cl++) {
    const ca = r() * Math.PI * 2, cd = 40 + r() * 150;
    const cx = S / 2 + Math.cos(ca) * cd, cy = S * 0.45 + Math.sin(ca) * cd * 0.9;
    const n = 14 + Math.floor(r() * 10);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 62;
      const back = r() < 0.18;
      leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 16 + r() * 15, r() * Math.PI * 2,
        back ? 66 + r() * 10 : 68 + r() * 20, back ? 56 + r() * 8 : 32 + r() * 20, back ? 28 : 42 + r() * 20);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function barkTexture() {
  const c = canvas(256, 512), x = c.getContext('2d'), r = makeRng(5);
  x.fillStyle = '#b8ad92'; x.fillRect(0, 0, 256, 512);
  // Plane-tree camouflage: flaking plates of olive, cream and grey.
  const cols = ['#8f8a6a', '#cfc7ad', '#a39a7c', '#7a765e', '#bfb894', '#857f64', '#d8d1b8', '#9a9478', '#a8a07e'];
  for (let k = 0; k < 520; k++) {
    x.fillStyle = cols[Math.floor(r() * cols.length)];
    x.beginPath();
    const cx = r() * 256, cy = r() * 512, n = 7 + Math.floor(r() * 5), rad = 5 + r() * 15;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = rad * (0.55 + r() * 0.6);
      x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 1.6);
    }
    x.fill();
    x.strokeStyle = 'rgba(60,55,40,0.18)'; x.lineWidth = 1; x.stroke();
  }
  // Fine grain and grime towards the foot.
  for (let k = 0; k < 6000; k++) { const v = r() < 0.5 ? 0 : 255; x.fillStyle = `rgba(${v},${v},${v},0.05)`; x.fillRect(r() * 256, r() * 512, 1, 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

function branch(x0, y0, z0, x1, y1, z1, r0, r1, seg = 7) {
  const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  g.translate(0, len / 2, 0);
  const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(x0, y0, z0);
  // Bark runs along the limb, a metre per turn of the texture.
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len * 0.5);
  return g;
}

// One tree: the clumps of its crown first, then limbs that reach them.
// A plane tree of the quais: a clean trunk to 4 m, three or four limbs
// spreading up and out, a broad crown of separate clumps with sky between.
function treeShape(seed) {
  const r = makeRng(seed);
  const clumps = [];
  const nL = 3 + Math.floor(r() * 2);
  const limbs = [];
  for (let k = 0; k < nL; k++) {
    const a = (k / nL) * Math.PI * 2 + r() * 0.7;
    const h0 = 3.2 + k * 0.35 + r() * 0.3;
    limbs.push({ a, h0, fork: [Math.cos(a) * (0.7 + r() * 0.5), h0 + 1.2 + r() * 0.8, Math.sin(a) * (0.7 + r() * 0.5)] });
  }
  for (const L of limbs) {
    const n = 2 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const a = L.a + (r() - 0.5) * 1.2, d = 2.2 + r() * 2.0;
      clumps.push({ c: new THREE.Vector3(Math.cos(a) * d, 7.0 + r() * 3.2, Math.sin(a) * d), R: 1.6 + r() * 0.9, from: L.fork });
    }
  }
  clumps.push({ c: new THREE.Vector3((r() - 0.5) * 1.2, 10.4 + r() * 1.0, (r() - 0.5) * 1.2), R: 1.9, from: [0.1, 4.6, 0] });
  return { limbs, clumps, r };
}

function trunkGeometry(shape) {
  const { limbs, clumps, r } = shape;
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.26, 0.38, 4.6, 12, 6);
  const pos = trunk.attributes.position, uv = trunk.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 2.3;
    const flare = y < 0.6 ? 1 + (0.6 - y) * 0.7 : 1;
    const bulge = 1 + 0.06 * Math.sin(y * 2.1 + pos.getX(i) * 9);
    pos.setXYZ(i, pos.getX(i) * flare * bulge + y * 0.025, y, pos.getZ(i) * flare * bulge);
    uv.setY(i, uv.getY(i) * 2.3);
  }
  trunk.computeVertexNormals();
  parts.push(trunk);
  for (const L of limbs) parts.push(branch(Math.cos(L.a) * 0.08 + 0.08, L.h0, Math.sin(L.a) * 0.08, ...L.fork, 0.23, 0.16, 8));
  for (const C of clumps) {
    const f = C.from;
    const mid = [(f[0] + C.c.x) / 2 + (r() - 0.5) * 0.6, (f[1] + C.c.y) / 2 + 0.3, (f[2] + C.c.z) / 2 + (r() - 0.5) * 0.6];
    parts.push(branch(...f, ...mid, 0.16, 0.11));
    parts.push(branch(...mid, C.c.x * 0.92, C.c.y - 0.4, C.c.z * 0.92, 0.11, 0.05));
    for (let k = 0; k < 3; k++) {
      const a = r() * Math.PI * 2;
      parts.push(branch(C.c.x * 0.92, C.c.y - 0.4, C.c.z * 0.92, C.c.x + Math.cos(a) * C.R * 0.8, C.c.y + (r() - 0.2) * C.R, C.c.z + Math.sin(a) * C.R * 0.8, 0.045, 0.015, 5));
    }
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

// Crown: leaf cards in each clump, biased to its outer shell. The normals
// point out of the crown, so it lights like a soft volume, and their LENGTH
// carries how deep in the crown the card sits (the shader turns it into
// ambient occlusion; plain geometries keep unit normals and full light).
function foliageGeometry(shape, perClump = 17) {
  const { clumps, r } = shape;
  const positions = [], normals = [], uvs = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  const v = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (const C of clumps) centre.add(C.c);
  centre.divideScalar(clumps.length);
  let maxD = 0;
  for (const C of clumps) maxD = Math.max(maxD, C.c.distanceTo(centre) + C.R);
  const yMin = Math.min(...clumps.map((C) => C.c.y - C.R)), yMax = Math.max(...clumps.map((C) => C.c.y + C.R));
  for (const C of clumps) {
    for (let k = 0; k < perClump; k++) {
      let d;
      do { d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (d.lengthSq() > 1 || d.lengthSq() < 0.05);
      d.normalize().multiplyScalar(0.5 + 0.5 * Math.pow(r(), 0.5));
      const p = new THREE.Vector3(C.c.x + d.x * C.R, C.c.y + d.y * C.R * 0.8, C.c.z + d.z * C.R);
      const out = p.clone().sub(centre).normalize();
      const n = d.clone().normalize().multiplyScalar(0.55).add(out.multiplyScalar(0.45));
      n.y = n.y * 0.8 + 0.25;
      n.normalize();
      const outer = p.distanceTo(centre) / maxD;
      const up = (p.y - yMin) / (yMax - yMin);
      const ao = Math.min(1, (0.5 + 0.5 * Math.pow(outer, 1.3)) * (0.78 + 0.22 * up) + 0.08);
      n.multiplyScalar(ao);
      const s = 1.5 + r() * 1.1;
      e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
      q.setFromEuler(e);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [cx, cy, u, w] = corners[i];
        v.set(cx * s, cy * s, 0).applyQuaternion(q).add(p);
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(u, w);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

let KIT = null;
export function treeKit() {
  if (KIT) return KIT;
  const wind = { value: 0 };
  const foliageMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = 'uniform float uWind;\nvarying float vLeafAO;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vLeafAO = clamp(length(normal), 0.0, 1.0);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float hh = max(0.0, position.y - 4.0);
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        transformed.x += sin(uWind * 1.3 + ip.x * 0.21 + position.y * 0.7) * 0.03 * hh;
        transformed.z += cos(uWind * 1.1 + ip.z * 0.23 + position.x * 0.6) * 0.026 * hh;
        transformed.y += sin(uWind * 2.3 + position.x * 2.0 + ip.z) * 0.018 * hh;
      #endif`);
    shader.fragmentShader = 'varying float vLeafAO;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vLeafAO;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if NUM_DIR_LIGHTS > 0
        // Leaves glow when the sun is behind them.
        {
          vec3 toCam = normalize(vViewPosition);
          float back = pow(clamp(dot(-toCam, directionalLights[0].direction), 0.0, 1.0), 4.0);
          totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * back * 0.45 * (0.4 + 0.6 * vLeafAO);
        }
      #endif`);
  };
  foliageMat.customProgramCacheKey = () => 'plane-leaves';
  const trunkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.9 });
  const shapes = [101, 202, 303].map((sd) => treeShape(sd));
  KIT = {
    wind,
    // Trunk i goes with crown i: the limbs reach into the clumps.
    trunkGeos: shapes.map((sh) => trunkGeometry(sh)),
    foliageGeos: shapes.map((sh) => foliageGeometry(sh)),
    trunkMat,
    foliageMat,
  };
  return KIT;
}
