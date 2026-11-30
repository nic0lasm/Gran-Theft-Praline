// Far scenery seen from the Presqu'île: the Fourvière hill with its basilica
// and metal tower, Vieux Lyon and the Saint-Jean cathedral across the Saône,
// the Guillotière bank across the Rhône, and the bridges in line with
// Bellecour (pont Bonaparte, pont de la Guillotière).
// Positions follow the real bearings from Place Bellecour.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';

const TINTS_VIEUX = [[0.98, 0.82, 0.62], [0.95, 0.74, 0.58], [0.99, 0.88, 0.7], [0.92, 0.7, 0.6], [0.97, 0.9, 0.78], [0.9, 0.78, 0.62]];
const TINTS = [[0.98, 0.94, 0.86], [0.95, 0.88, 0.74], [0.9, 0.88, 0.84], [0.96, 0.84, 0.74], [0.93, 0.91, 0.87]];
const ROOFS = [[0.72, 0.42, 0.32], [0.66, 0.38, 0.3], [0.6, 0.62, 0.64]];

function P(geo, x, y, z, ry = 0, rx = 0, rz = 0) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
}

// Height of the Fourvière hill (m) at (x, z): a ridge west of the Saône.
export function hillHeight(x, z) {
  const bank = -470;
  if (x > bank) return -2.5;
  const t = Math.min(1, (bank - x) / 330);
  let h = 132 * (t * t * (3 - 2 * t));
  // The ridge falls off to the north (Saint-Paul) and south (Saint-Georges).
  const zz = (z + 100) / 900;
  h *= Math.max(0.35, 1 - zz * zz * 0.8);
  h += Math.sin(x * 0.013) * Math.cos(z * 0.011) * 6 * t;
  return h - 2.5;
}

function basilica(stone, roofMat, gold) {
  const geos = [], roofs = [], golds = [];
  // Nave and choir (long axis west-east), white stone.
  geos.push(P(new THREE.BoxGeometry(64, 26, 24), 0, 13, 0));
  geos.push(P(new THREE.CylinderGeometry(12, 12, 24, 16, 1, false, 0, Math.PI), -32, 12, 0, Math.PI / 2));
  roofs.push(P(new THREE.CylinderGeometry(0.1, 13.5, 10, 4, 1), 0, 31, 0, Math.PI / 4).applyMatrix4(new THREE.Matrix4().makeScale(2.4, 1, 0.92)));
  // The four octagonal towers with crenellated tops.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 30, z = sz * 13;
      geos.push(P(new THREE.CylinderGeometry(4.6, 5, 46, 8), x, 23, z));
      geos.push(P(new THREE.CylinderGeometry(5.6, 5.6, 2, 8), x, 47, z));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        geos.push(P(new THREE.BoxGeometry(1.4, 2.2, 1.4), x + Math.cos(a) * 5, 49, z + Math.sin(a) * 5));
      }
      roofs.push(P(new THREE.CylinderGeometry(0.5, 4.2, 5, 8), x, 50.5, z));
    }
  }
  // Facade (east) with its portico of columns and a pediment.
  geos.push(P(new THREE.BoxGeometry(4, 18, 22), 34, 9, 0));
  for (let k = 0; k < 4; k++) geos.push(P(new THREE.CylinderGeometry(0.9, 0.9, 12, 10), 37, 6, -7.5 + k * 5));
  geos.push(P(new THREE.BoxGeometry(3, 4, 24), 36, 20, 0));
  // The old chapel's bell tower crowned by the golden Virgin (north side).
  geos.push(P(new THREE.BoxGeometry(7, 34, 7), 10, 17, -22));
  roofs.push(P(new THREE.CylinderGeometry(1, 4.5, 6, 4), 10, 37, -22, Math.PI / 4));
  golds.push(P(new THREE.CylinderGeometry(0.4, 1.0, 4.5, 8), 10, 42, -22));
  golds.push(P(new THREE.SphereGeometry(0.6, 8, 6), 10, 44.8, -22));
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(mergeGeometries(geos), stone));
  grp.add(new THREE.Mesh(mergeGeometries(roofs), roofMat));
  grp.add(new THREE.Mesh(mergeGeometries(golds), gold));
  return grp;
}

// The "tour métallique": a slim lattice pyramid with an antenna.
function metalTower(mat) {
  const geos = [];
  const H = 86, B = 8;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const len = Math.hypot(H, B * 1.2);
    geos.push(P(new THREE.CylinderGeometry(0.35, 0.6, len, 5), sx * B / 2, H / 2, sz * B / 2, 0, -sz * Math.atan2(B / 2, H), sx * Math.atan2(B / 2, H)));
  }
  for (let y = 6; y < H; y += 7) {
    const w = B * (1 - y / H) + 0.6;
    geos.push(P(new THREE.BoxGeometry(w, 0.3, 0.3), 0, y, w / 2), P(new THREE.BoxGeometry(w, 0.3, 0.3), 0, y, -w / 2));
    geos.push(P(new THREE.BoxGeometry(0.3, 0.3, w), w / 2, y, 0), P(new THREE.BoxGeometry(0.3, 0.3, w), -w / 2, y, 0));
  }
  geos.push(P(new THREE.BoxGeometry(3.2, 3, 3.2), 0, 62, 0));
  geos.push(P(new THREE.CylinderGeometry(0.2, 0.35, 22, 5), 0, H + 10, 0));
  return new THREE.Mesh(mergeGeometries(geos), mat);
}

function cathedralSaintJean(stone, roofMat) {
  const geos = [], roofs = [];
  geos.push(P(new THREE.BoxGeometry(70, 24, 26), -35, 12, 0));
  roofs.push(P(new THREE.CylinderGeometry(0.1, 13.5, 8, 4), -35, 28, 0, Math.PI / 4).applyMatrix4(new THREE.Matrix4().makeScale(2.6, 1, 1)));
  // Gothic west front: two square towers framing a rose window.
  geos.push(P(new THREE.BoxGeometry(5, 36, 30), 1, 18, 0));
  for (const sz of [-1, 1]) geos.push(P(new THREE.BoxGeometry(8, 40, 8), 1, 20, sz * 11));
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(mergeGeometries(geos), stone), new THREE.Mesh(mergeGeometries(roofs), roofMat));
  const rose = new THREE.Mesh(new THREE.CircleGeometry(4.2, 24), new THREE.MeshStandardMaterial({ color: 0x3a3550, roughness: 0.4, emissive: 0x6a4a9a, emissiveIntensity: 0 }));
  rose.material.userData.nightK = 0.8;
  rose.position.set(3.6, 24, 0);
  rose.rotation.y = Math.PI / 2;
  grp.add(rose);
  grp.userData.rose = rose.material;
  return grp;
}

// A masonry bridge across a river, in line with Bellecour.
function bridge(x0, x1, z, width, stone) {
  const geos = [];
  const len = Math.abs(x1 - x0), cx = (x0 + x1) / 2;
  geos.push(P(new THREE.BoxGeometry(len, 1.2, width), cx, -0.1, z));
  for (const s of [-1, 1]) geos.push(P(new THREE.BoxGeometry(len, 1.0, 0.5), cx, 0.95, z + s * (width / 2 - 0.25)));
  const spans = Math.max(3, Math.round(len / 40));
  for (let k = 1; k < spans; k++) {
    const px = Math.min(x0, x1) + (k * len) / spans;
    geos.push(P(new THREE.BoxGeometry(5, 8, width + 1.5), px, -4.5, z));
  }
  const m = new THREE.Mesh(mergeGeometries(geos), stone);
  m.receiveShadow = true;
  return m;
}

export function buildBackdrop(world, batch) {
  const scene = world.scene, rng = makeRng(99);
  const info = (tints, style) => ({ style: style ?? (rng() < 0.4 ? 0 : 1), tint: rng.pick(tints), roof: rng.pick(ROOFS), uOff: rng() * 20 });
  // East bank (Guillotière): a continuous front along the Rhône.
  for (let z = -900; z < 900; z += rng.range(14, 22)) {
    const w = rng.range(12, 20);
    batch.addBox(500, z, 520 + rng.range(5, 20), z + w, rng.range(16, 30), info(TINTS), -2.5);
    if (rng() < 0.7) batch.addBox(545, z, 575, z + w, rng.range(18, 34), info(TINTS), -2.5);
  }
  // West bank (Vieux Lyon): narrow, tall Renaissance houses in ochres and
  // pinks, then houses climbing the hill in steps.
  for (let z = -900; z < 900; z += rng.range(8, 13)) {
    const w = rng.range(7, 12);
    if (Math.abs(z - 70) < 45) continue; // the cathedral square
    batch.addBox(-505 - rng.range(4, 12), z, -486, z + w, rng.range(15, 24), info(TINTS_VIEUX, 1), -2.5);
    for (let k = 0; k < 6; k++) {
      const x = -540 - k * 32 - rng.range(0, 10);
      if (rng() < 0.35) continue;
      const base = hillHeight(x, z);
      batch.addBox(x - rng.range(8, 14), z, x, z + w * rng.range(0.8, 1.3), base + rng.range(9, 16), info(TINTS_VIEUX, 1), base - 4);
    }
  }
  // The hill itself.
  const hw = 1100, hd = 2000;
  const hill = new THREE.PlaneGeometry(hw, hd, 110, 160);
  hill.rotateX(-Math.PI / 2);
  hill.translate(-480 - hw / 2, 0, 0);
  const pos = hill.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = hillHeight(x, z);
    pos.setY(i, h);
    const n = Math.sin(x * 0.05) * Math.cos(z * 0.07) + Math.sin(x * 0.17 + z * 0.13) * 0.5;
    col.setHSL(0.24 + n * 0.02, 0.32, 0.22 + n * 0.04 + (h > 120 ? 0.03 : 0));
    cols[i * 3] = col.r; cols[i * 3 + 1] = col.g; cols[i * 3 + 2] = col.b;
  }
  hill.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  hill.computeVertexNormals();
  const hillMesh = new THREE.Mesh(hill, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  hillMesh.receiveShadow = true;
  scene.add(hillMesh);
  // Trees on the slopes: dark rounded blobs.
  const treeGeo = new THREE.IcosahedronGeometry(5, 1);
  const trees = new THREE.InstancedMesh(treeGeo, new THREE.MeshStandardMaterial({ color: 0x3f5a2c, roughness: 1, flatShading: true }), 1400);
  const m = new THREE.Matrix4();
  let n = 0;
  for (let i = 0; i < 6000 && n < 1400; i++) {
    const x = rng.range(-1300, -560), z = rng.range(-900, 900);
    const h = hillHeight(x, z);
    if (h < 15 || rng() < 0.35) continue;
    const k = rng.range(0.7, 1.6);
    m.compose(new THREE.Vector3(x, h + 2, z), new THREE.Quaternion(), new THREE.Vector3(k, k * 0.8, k));
    trees.setMatrixAt(n, m);
    trees.setColorAt(n++, col.setHSL(0.22 + rng() * 0.07, 0.35, 0.2 + rng() * 0.1));
  }
  trees.count = n;
  scene.add(trees);
  // Notre-Dame de Fourvière, the metal tower, Saint-Jean.
  const white = new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x8c9196, roughness: 0.5, metalness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe0b84a, metalness: 1, roughness: 0.25, emissive: 0x8a6a10, emissiveIntensity: 0 });
  gold.userData.nightK = 1.6;
  world.nightMaterials.push(gold);
  const bas = basilica(white, grey, gold);
  const bx = -854, bz = -93;
  bas.position.set(bx, hillHeight(bx, bz) - 1, bz);
  bas.rotation.y = -0.25;
  scene.add(bas);
  // Floodlit at night, as every evening in Lyon.
  const flood = new THREE.SpotLight(0xfff0d8, 0, 260, 0.35, 0.6, 1.2);
  flood.position.set(bx + 160, bas.position.y + 40, bz + 40);
  flood.target.position.set(bx, bas.position.y + 25, bz);
  scene.add(flood, flood.target);
  const tower = metalTower(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.7, roughness: 0.4 }));
  tower.position.set(-964, hillHeight(-964, -194) - 1, -194);
  scene.add(tower);
  const towerLight = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  towerLight.position.set(tower.position.x, tower.position.y + 98, tower.position.z);
  scene.add(towerLight);
  const sj = cathedralSaintJean(new THREE.MeshStandardMaterial({ color: 0xd8cbb0, roughness: 0.85 }), new THREE.MeshStandardMaterial({ color: 0x6d6a66, roughness: 0.7 }));
  sj.position.set(-500, -2.5, 70);
  sj.rotation.y = 0;
  scene.add(sj);
  world.nightMaterials.push(sj.userData.rose);
  // Banks.
  const bankMat = new THREE.MeshStandardMaterial({ color: 0x9c9686, roughness: 1 });
  const east = new THREE.Mesh(new THREE.BoxGeometry(240, 2, 2600), bankMat);
  east.position.set(600, -1.5, 0);
  scene.add(east);
  // Bridges in line with Bellecour (deck at street level; closed for works).
  const stone = new THREE.MeshStandardMaterial({ color: 0xc9bea6, roughness: 0.9 });
  const zb = (world.district.BARRE[0] + world.district.BARRE[1]) / 2;
  const q = world.quai.outer + 1;
  scene.add(bridge(-q, -486, zb, 16, stone), bridge(q, 500, zb, 20, stone));
  return {
    bridgesZ: zb,
    update(night) { flood.intensity = night * 1800; towerLight.visible = night > 0.3; },
  };
}
