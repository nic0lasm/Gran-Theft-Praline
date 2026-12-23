// Runs in the browser page of export.mjs: builds place Bellecour with the web game's own code
// (web/src/world/bellecour.js) in an empty world and hands back its triangles.

import * as THREE from 'three';
import { buildBellecour } from 'web/world/bellecour.js';
import { makePlinth } from 'web/world/plinth.js';
import { graniteMaterial, graniteUV } from 'web/world/granite.js';
import { CITY } from 'web/world/zone.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const none = () => {};
const maps = new Map(); // texture -> index
const materials = [];
const materialOf = new Map();

// Letters cut out of a plate (gilt name of the king, inscriptions): drawn on the marble behind them.
const MARBLE = '#dedbd6';
function cutOut(m) {
  const a = m.alphaMap.image, c = document.createElement('canvas');
  c.width = a.width; c.height = a.height;
  const x = c.getContext('2d');
  x.drawImage(a, 0, 0);
  const d = x.getImageData(0, 0, c.width, c.height), ink = m.color.getStyle().match(/\d+/g).map(Number);
  const back = new THREE.Color(MARBLE).getStyle().match(/\d+/g).map(Number);
  for (let i = 0; i < d.data.length; i += 4) { const k = d.data[i + 1] / 255; for (let j = 0; j < 3; j++) d.data[i + j] = back[j] + (ink[j] - back[j]) * k; d.data[i + 3] = 255; }
  x.putImageData(d, 0, 0);
  m.map = new THREE.CanvasTexture(c);
  m.color.set(0xffffff);
  m.alphaTest = 0;
  m.metalness = 0;
}

function describe(m) {
  if (!materialOf.has(m)) {
    if (!m.map && m.alphaMap) cutOut(m);
    if (m.map && !maps.has(m.map)) maps.set(m.map, maps.size);
    materialOf.set(m, materials.length);
    materials.push({
      color: m.color.toArray(), rough: m.roughness, metal: m.metalness, opacity: m.opacity, side: m.side,
      map: m.map ? maps.get(m.map) : -1, vertex: !!m.vertexColors, cut: m.alphaTest,
      lamp: !!m.userData.lamp || m.userData.nightK !== undefined, emissive: m.emissive.toArray(),
    });
  }
  return materialOf.get(m);
}

// One mesh in the frame `to` (default: the city's), as plain arrays.
function dump(geometry, material, matrix, part) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  g.applyMatrix4(matrix);
  if (matrix.determinant() < 0) throw new Error('mirrored mesh');
  if (!g.attributes.normal) g.computeVertexNormals();
  const a = g.attributes, list = (x) => (x ? Array.from(x.array) : null);
  return { part, material: describe(material), P: list(a.position), N: list(a.normal), T: list(a.uv), C: material.vertexColors ? list(a.color) : null };
}

window.build = (date) => {
  const grid = new Proxy({ cells: new Uint8Array(1), paintAs: [], w: 1, h: 1, inside: () => false, type: () => 0, ix: () => 0, iz: () => 0 },
    { get: (o, k) => (k in o ? o[k] : none) });
  const lists = {};
  const plinth = makePlinth(6);
  const stone = plinth.isMaterial ? plinth : new THREE.MeshStandardMaterial({ map: plinth.map || plinth.texture || null });
  const world = {
    scene: new THREE.Scene(), grid, sky: { date: new Date(date), time: 14, weekday: 3 }, sights: [], nightMaterials: [], placeNames: [],
    materials: Array(8).fill(stone),
    addTrees: (l) => { lists.trees = l; }, addLamps: (l) => { lists.lamps = l; }, addBenches: (l) => { lists.benches = l; },
  };
  const out = buildBellecour(world);
  world.nightMaterials.forEach((m) => { m.userData.lamp = true; });
  out.wheel.bulbMat.userData.lamp = true;
  world.scene.updateMatrixWorld(true);
  const city = new THREE.Matrix4().makeTranslation(-CITY.x, 0, -CITY.z);
  const hub = new THREE.Matrix4().copy(out.wheel.wheel.matrixWorld);
  const toHub = hub.clone().invert();
  const cabins = new Set(), meshes = [];
  const m = new THREE.Matrix4(), one = new THREE.Matrix4();
  let ncab = 0;
  world.scene.traverse((o) => {
    if (!o.isMesh || !o.geometry.attributes.position || !o.geometry.attributes.position.count) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    let spins = false;
    for (let p = o; p; p = p.parent) spins = spins || p === out.wheel.wheel;
    if (spins) {
      meshes.push(dump(o.geometry, o.material, m.multiplyMatrices(toHub, o.matrixWorld), 'wheel-rotor'));
    } else if (o.isInstancedMesh && o.count === out.wheel.gondolas.length && o.parent === out.wheel.wheel.parent) {
      cabins.add(o); ncab = o.count;
      meshes.push(dump(o.geometry, o.material, one.identity(), 'wheel-cabin'));
    } else if (o.isInstancedMesh) {
      for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, one); meshes.push(dump(o.geometry, o.material, m.multiplyMatrices(city, o.matrixWorld).multiply(one), 'square')); }
    } else {
      meshes.push(dump(o.geometry, o.material, m.multiplyMatrices(city, o.matrixWorld), 'square'));
    }
  });
  // The stone bench (a slab over a narrower plinth) and the block that bars cars: world.js, streetFurniture.js.
  const slab = new RoundedBoxGeometry(2.0, 0.1, 0.52, 2, 0.014).translate(0, 0.45, 0);
  const base = new THREE.BoxGeometry(1.84, 0.4, 0.4).translate(0, 0.2, 0);
  const flat = (g) => (g.index ? g.toNonIndexed() : g);
  meshes.push(dump(graniteUV(mergeGeometries([flat(slab), flat(base)])), graniteMaterial(), one.identity(), 'bench-stone'));
  meshes.push(dump(graniteUV(flat(new RoundedBoxGeometry(1.0, 0.5, 0.5, 2, 0.03).translate(0, 0.25, 0))), graniteMaterial(), one.identity(), 'block-stone'));

  const centre = new THREE.Vector3().setFromMatrixPosition(hub);
  const moved = (l) => (l || []).map((o) => ({ ...o, x: o.x - CITY.x, z: o.z - CITY.z }));
  window.result = {
    date, materials, meshes, maps: [...maps.keys()].map((t) => t.image.toDataURL ? t.image.toDataURL('image/png') : null),
    wheel: { x: centre.x - CITY.x, y: centre.y, z: centre.z - CITY.z, radius: out.wheel.R, cabins: ncab },
    trees: moved(lists.trees), lamps: moved(lists.lamps), benches: moved(lists.benches), furniture: moved(world.extraFurniture),
  };
  return { meshes: meshes.length, materials: materials.length, maps: maps.size };
};
