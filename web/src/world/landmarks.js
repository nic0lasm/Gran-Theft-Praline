// The great buildings of the slice rebuilt from the Métropole de Lyon 2023
// photomesh (Licence Ouverte 2.0) by tools/landmarks: real walls, roofs and
// pictures in place of the IGN prism and the facade textures of ordinary
// buildings. Each one hides its IGN building (landmarks.json `hide`): that
// building still fills the grid (collisions) and lends its wall feet to
// wallAt (plaques, numbers), but draws nothing and gets no procedural
// windows, cornices, balconies, shops or roof detail.
//
// At night the stone is lit like Lyon lights its monuments: a warm wash
// over the whole front (world.nightMaterials).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import defs from '../../../tools/landmarks/landmarks.json';
import palaisBourse from '../../../assets/geo/processed/landmarks/palais-bourse.glb?url';
import saintNizier from '../../../assets/geo/processed/landmarks/saint-nizier.glb?url';
import saintBonaventure from '../../../assets/geo/processed/landmarks/saint-bonaventure.glb?url';
import hotelDeVille from '../../../assets/geo/processed/landmarks/hotel-de-ville.glb?url';
import opera from '../../../assets/geo/processed/landmarks/opera.glb?url';
import fontaineBartholdi from '../../../assets/geo/processed/landmarks/fontaine-bartholdi.glb?url';

const URLS = {
  'palais-bourse': palaisBourse, 'saint-nizier': saintNizier, 'saint-bonaventure': saintBonaventure,
  // (place des Terreaux and place de la Comédie)
  'hotel-de-ville': hotelDeVille, opera, 'fontaine-bartholdi': fontaineBartholdi,
};

// tools/city frame -> slice frame (see gtp facades notes: x - 166.55, z - 36.35).
const SLICE = { x: -166.55, z: -36.35 };

// IGN buildings of the slice drawn by a landmark instead.
export const LANDMARK_GLB = new Set(
  Object.entries(defs).filter(([k]) => !k.startsWith('_') && URLS[k]).flatMap(([, d]) => d.hide || []),
);

export async function buildLandmarks(world) {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansmonuments')) return { group: null, meshes: [] };
  const loader = new GLTFLoader();
  const group = new THREE.Group();
  group.name = 'landmarks';
  group.position.set(SLICE.x, 0, SLICE.z);
  const meshes = [];
  // (loaded together, added in their order)
  const loaded = await Promise.all(Object.entries(URLS).map(([id, url]) => loader.loadAsync(url).then((gltf) => [id, gltf])));
  for (const [id, gltf] of loaded) {
    gltf.scene.name = id;
    // (baked at its real height: the game's ground is level, so down by the
    // ground in front of it)
    gltf.scene.position.y = -(defs[id].ground || 0);
    gltf.scene.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      const mat = m.material;
      mat.roughness = 0.92;
      mat.metalness = 0;
      if (mat.map) {
        mat.map.anisotropy = 8;
        mat.emissiveMap = mat.map;
      }
      mat.emissive = new THREE.Color(1, 0.8, 0.58);
      mat.emissiveIntensity = 0;
      mat.userData.nightK = 0.2;
      world.nightMaterials.push(mat);
      meshes.push(m);
    });
    group.add(gltf.scene);
  }
  group.updateMatrixWorld(true);
  world.scene.add(group);
  return { group, meshes };
}
