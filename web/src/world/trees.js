// Trees: a branching trunk with plane-tree bark, and a crown of leaf cards
// (alpha-tested clusters of drawn leaves) whose normals point out of the
// crown, so it lights like a soft volume. The leaves sway in the wind.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function leafTexture() {
  const c = canvas(256, 256), x = c.getContext('2d'), r = makeRng(11);
  x.clearRect(0, 0, 256, 256);
  // Twigs.
  x.strokeStyle = 'rgba(70,55,35,0.9)';
  x.lineWidth = 2;
  for (let k = 0; k < 6; k++) {
    x.beginPath(); x.moveTo(128, 250);
    x.quadraticCurveTo(128 + (r() - 0.5) * 120, 160, 30 + r() * 196, 20 + r() * 120);
    x.stroke();
  }
  // Leaves: rounded, with a light upper side and a darker underside.
  for (let k = 0; k < 230; k++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 112;
    const px = 128 + Math.cos(a) * d, py = 124 + Math.sin(a) * d * 0.95;
    const s = 9 + r() * 10, rot = r() * Math.PI * 2;
    const l = 28 + r() * 22, h = 85 + r() * 30;
    x.save(); x.translate(px, py); x.rotate(rot);
    x.fillStyle = `hsl(${h},${40 + r() * 20}%,${l}%)`;
    x.beginPath(); x.ellipse(0, 0, s, s * 0.62, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = `hsla(${h},50%,${l + 14}%,0.55)`;
    x.beginPath(); x.ellipse(-s * 0.2, -s * 0.15, s * 0.6, s * 0.3, 0, 0, Math.PI * 2); x.fill();
    x.strokeStyle = `hsla(${h},30%,${l - 10}%,0.6)`; x.lineWidth = 1;
    x.beginPath(); x.moveTo(-s, 0); x.lineTo(s, 0); x.stroke();
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function barkTexture() {
  const c = canvas(128, 256), x = c.getContext('2d'), r = makeRng(5);
  x.fillStyle = '#b9ae94'; x.fillRect(0, 0, 128, 256);
  // Plane-tree camouflage: flaking patches.
  const cols = ['#8f8a6a', '#d9d2bd', '#a39a7c', '#6f6b55', '#c7c09f', '#7f7a60'];
  for (let k = 0; k < 90; k++) {
    x.fillStyle = cols[Math.floor(r() * cols.length)];
    x.beginPath();
    const cx = r() * 128, cy = r() * 256, n = 6 + Math.floor(r() * 4), rad = 6 + r() * 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = rad * (0.6 + r() * 0.6);
      x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr * 1.5);
    }
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function branch(x0, y0, z0, x1, y1, z1, r0, r1) {
  const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const g = new THREE.CylinderGeometry(r1, r0, len, 7, 1);
  g.translate(0, len / 2, 0);
  const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(x0, y0, z0);
  return g;
}

function trunkGeometry(seed) {
  const r = makeRng(seed);
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.2, 0.33, 4.0, 10, 4);
  // Slight lean and a flared base.
  const pos = trunk.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 2;
    const flare = y < 0.5 ? 1 + (0.5 - y) * 0.6 : 1;
    pos.setXYZ(i, pos.getX(i) * flare + y * 0.03, y, pos.getZ(i) * flare);
  }
  trunk.computeVertexNormals();
  parts.push(trunk);
  const top = [0.12, 3.9, 0];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + r() * 0.6;
    const tip = [Math.cos(a) * (1.4 + r() * 0.8), 6.2 + r() * 1.2, Math.sin(a) * (1.4 + r() * 0.8)];
    const start = [top[0], 3.2 + r() * 0.6, top[2]];
    parts.push(branch(...start, ...tip, 0.14, 0.05));
    const mid = [(start[0] + tip[0]) / 2, (start[1] + tip[1]) / 2, (start[2] + tip[2]) / 2];
    const a2 = a + (r() - 0.5) * 1.6;
    parts.push(branch(...mid, mid[0] + Math.cos(a2) * 1.1, mid[1] + 1.0 + r(), mid[2] + Math.sin(a2) * 1.1, 0.06, 0.025));
  }
  parts.push(branch(0.1, 3.8, 0, 0.2, 7.6, 0.1, 0.13, 0.05));
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  return g;
}

// Crown: leaf cards in an ellipsoid, biased to the outer shell.
function foliageGeometry(seed, cards = 110) {
  const r = makeRng(seed);
  const positions = [], normals = [], uvs = [];
  const c = new THREE.Vector3(0, 6.6, 0), R = new THREE.Vector3(3.1, 2.5, 3.1);
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  const v = new THREE.Vector3();
  for (let k = 0; k < cards; k++) {
    // Point in the unit ball, pushed outward.
    let d;
    do { d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (d.lengthSq() > 1 || d.lengthSq() < 0.05);
    d.normalize().multiplyScalar(0.55 + 0.45 * Math.pow(r(), 0.5));
    const p = new THREE.Vector3(c.x + d.x * R.x, c.y + d.y * R.y, c.z + d.z * R.z);
    const n = d.clone().normalize();
    n.y = n.y * 0.8 + 0.25;
    n.normalize();
    const s = 1.3 + r() * 1.0;
    e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
    q.setFromEuler(e);
    const idx = [0, 1, 2, 0, 2, 3];
    for (const i of idx) {
      const [cx, cy, u, w] = corners[i];
      v.set(cx * s, cy * s, 0).applyQuaternion(q).add(p);
      positions.push(v.x, v.y, v.z);
      normals.push(n.x, n.y, n.z);
      uvs.push(u, w);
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
  const foliageMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82, metalness: 0 });
  foliageMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWind = wind;
    shader.vertexShader = 'uniform float uWind;\n' + shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float hh = max(0.0, position.y - 3.5);
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        transformed.x += sin(uWind * 1.3 + ip.x * 0.21 + position.y * 0.7) * 0.035 * hh;
        transformed.z += cos(uWind * 1.1 + ip.z * 0.23 + position.x * 0.6) * 0.03 * hh;
        transformed.y += sin(uWind * 2.3 + position.x * 2.0 + ip.z) * 0.02 * hh;
      #endif`);
  };
  const trunkMat = new THREE.MeshStandardMaterial({ map: barkTexture(), roughness: 0.92 });
  KIT = {
    wind,
    trunkGeos: [trunkGeometry(3), trunkGeometry(8)],
    foliageGeos: [foliageGeometry(21), foliageGeometry(34), foliageGeometry(55)],
    trunkMat,
    foliageMat,
  };
  return KIT;
}
