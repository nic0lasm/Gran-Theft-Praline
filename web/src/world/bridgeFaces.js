// The faces of the bridges as the Métropole de Lyon photographed them in
// 2023 (photomesh, Licence Ouverte 2.0): arches, spandrels, cornices and
// piers, baked by tools/landmarks/bridges.cjs with the vaults under the
// arches. Their heights are from the road above (deck-relative): laid
// under the game's own deck, which keeps its kerbs, parapets and lamps
// (riverScene.js), the real hump of the road goes and the arches stand at
// their real height over the real water level (WATER_Y).

import * as THREE from 'three';
import meta from './bridgeFaces.json';
import { photoLoader } from './sliceBlocks.js';
import { releaseAfterUpload } from '../render/release.js';
import { stillTree } from '../render/matrices.js';

const URLS = import.meta.glob('../../../assets/geo/processed/bridges/*.glb', { query: '?url', import: 'default', eager: true });
const urlOf = (id) => URLS[`../../../assets/geo/processed/bridges/${id}.glb`];

// tools/city frame -> the game's.
const SLICE = { x: -166.55, z: -36.35 };

const off = typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansponts');

// The bridges drawn with their photographed faces, by name (farCity.json).
export const FACED = new Map(off ? [] : Object.entries(meta.bridges).filter(([id]) => urlOf(id)).map(([id, b]) => [b.name, { id, ...b }]));

// Is (x, z) (game frame) under the arch of a faced bridge `b`, and how high
// is the intrados there above the deck? (null when over a pier or off the
// bridge)
export function archAt(b, x, z) {
  const f = b.frame, dx = x - SLICE.x - f.cx, dz = z - SLICE.z - f.cz;
  const l = dx * f.ax + dz * f.az;
  return b.spans.some(([l0, l1]) => l > l0 && l < l1) ? l : null;
}

// Loads and lays the faces under each deck: `deckTop(name)` the height of
// the game's deck there. Resolves with the meshes once all are in.
export function buildBridgeFaces(world, deckTop, stone) {
  if (!FACED.size) return Promise.resolve([]);
  const loader = photoLoader(world.renderer);
  const group = new THREE.Group();
  group.name = 'faces des ponts';
  stillTree(group);
  world.scene.add(group);
  return Promise.all([...FACED.values()].map((b) => loader.loadAsync(urlOf(b.id)).then((gltf) => {
    const root = gltf.scene;
    root.name = b.id;
    root.position.set(SLICE.x, deckTop(b.name), SLICE.z);
    const meshes = [];
    root.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const mat = m.material;
      if (/voute/.test(m.name)) {
        // The vaults: the game's bridge stone in the arch's shade.
        const c = mat.color.clone();
        m.material = stone ? stone.clone() : new THREE.MeshStandardMaterial({ roughness: 0.95 });
        m.material.color.copy(c).multiplyScalar(1.25);
        m.material.side = THREE.DoubleSide;
        m.castShadow = false;
      } else {
        mat.roughness = 0.92;
        mat.metalness = 0;
        if (mat.map) {
          mat.map.anisotropy = 8;
          mat.emissiveMap = mat.map;
          releaseAfterUpload(mat.map);
        }
        // (lit at night like the monuments: a warm wash)
        mat.emissive = new THREE.Color(1, 0.8, 0.58);
        mat.emissiveIntensity = 0;
        mat.userData.nightK = 0.12;
        world.nightMaterials.push(mat);
      }
      meshes.push(m);
    });
    group.add(root);
    root.updateMatrixWorld(true);
    return meshes;
  }, (e) => {
    console.warn('pont non chargé :', b.id, e.message);
    return [];
  }))).then((all) => all.flat());
}
