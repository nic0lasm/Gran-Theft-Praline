// Public benches of the Presqu'île: rounded wooden slats (seat and curved
// back) screwed on dark cast-iron side frames with armrests, and the
// backless stone blocks of the squares. Front is +z.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

const LEN = 1.8;
const PLANKS = 14; // planks across the wood texture (weathered_brown_planks)

const place = (g, x, y, z, rx = 0, ry = 0, rz = 0) => {
  g = g.index ? g.toNonIndexed() : g;
  g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz);
  g.translate(x, y, z);
  return g;
};

export function benchGeometries() {
  // Slats: one plank of the texture each, the grain along the bench.
  const wood = [];
  let k = 0;
  const slat = (w, t, y, z, rx) => {
    const g = new RoundedBoxGeometry(LEN, t, w, 2, Math.min(t, w) * 0.35);
    const uv = g.attributes.uv, pos = g.attributes.position;
    const row = k++ % PLANKS;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) / LEN + 0.5) * 1.8 + row * 0.37, (row + 0.12 + 0.76 * (pos.getZ(i) / w + 0.5)) / PLANKS);
    wood.push(place(g, 0, y, z, rx));
  };
  // Seat, tilted a little back.
  for (let i = 0; i < 4; i++) slat(0.075, 0.034, 0.445 - i * 0.012, 0.19 - i * 0.092, -0.12);
  // Back, following the curve of the frame.
  for (let i = 0; i < 3; i++) slat(0.085, 0.03, 0.6 + i * 0.105, -0.175 - i * 0.03, -0.28 - i * 0.04);

  // Cast-iron frames at both ends and in the middle.
  const iron = [];
  const bar = (len, w, d, x, y, z, rx) => iron.push(place(new RoundedBoxGeometry(w, len, d, 1, Math.min(w, d) * 0.3), x, y, z, rx));
  for (const x of [-0.78, 0, 0.78]) {
    const arm = x !== 0;
    bar(0.45, 0.045, 0.05, x, 0.215, 0.2, 0.08); // front leg
    bar(0.46, 0.045, 0.05, x, 0.22, -0.17, -0.12); // rear leg
    bar(0.42, 0.04, 0.045, x, 0.405, 0.02, Math.PI / 2 - 0.12); // seat rail
    bar(0.42, 0.04, 0.045, x, 0.7, -0.22, -0.32); // back post
    if (arm) {
      bar(0.42, 0.05, 0.06, x * 1.03, 0.64, 0.03, Math.PI / 2); // armrest
      bar(0.22, 0.04, 0.04, x * 1.03, 0.53, 0.2, 0.08); // armrest support
      iron.push(place(new THREE.SphereGeometry(0.035, 8, 6), x * 1.03, 0.64, 0.25));
    }
    bar(0.04, 0.06, 0.1, x, 0.02, 0.21); // feet
    bar(0.04, 0.06, 0.1, x, 0.02, -0.2);
  }
  for (const g of iron) g.deleteAttribute('uv');

  // The backless stone benches of the squares: a dressed block.
  const stone = new RoundedBoxGeometry(1.9, 0.44, 0.5, 2, 0.035);
  {
    const uv = stone.attributes.uv, pos = stone.attributes.position, nor = stone.attributes.normal;
    // Planar mapping in metres, by the dominant axis of each normal.
    for (let i = 0; i < uv.count; i++) {
      const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i));
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (ay > ax && ay > Math.abs(nor.getZ(i))) uv.setXY(i, x / 2.4, z / 2.4);
      else if (ax > Math.abs(nor.getZ(i))) uv.setXY(i, z / 2.4, y / 2.4);
      else uv.setXY(i, x / 2.4, y / 2.4);
    }
  }
  return { wood: mergeGeometries(wood), iron: mergeGeometries(iron), stone: place(stone, 0, 0.22, 0) };
}

export function benchMaterials(base) {
  const loader = new THREE.TextureLoader();
  const load = (name, srgb) => {
    const t = loader.load(`${base}textures/wood/${name}`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const wood = new THREE.MeshStandardMaterial({
    map: load('weathered_brown_planks_diff.jpg', true),
    normalMap: load('weathered_brown_planks_nor_gl.jpg', false),
    color: 0xc8b8a4, // weathered towards grey
    roughness: 0.8,
  });
  const iron = new THREE.MeshStandardMaterial({ color: 0x1f2a25, roughness: 0.42, metalness: 0.65 });
  // Pale bush-hammered stone: the fine grain of the asphalt texture as relief.
  const grain = loader.load(`${base}textures/ground/asphalt_02_nor.jpg`);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.repeat.set(3, 3);
  const stone = new THREE.MeshStandardMaterial({ color: 0x8f8a82, normalMap: grain, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.82 });
  return { wood, iron, stone };
}
