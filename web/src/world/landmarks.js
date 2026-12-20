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
import { snowOn } from './snowFx.js';
import defs from '../../../tools/landmarks/landmarks.json';
import palaisBourse from '../../../assets/geo/processed/landmarks/palais-bourse.glb?url';
import saintNizier from '../../../assets/geo/processed/landmarks/saint-nizier.glb?url';
import saintBonaventure from '../../../assets/geo/processed/landmarks/saint-bonaventure.glb?url';
import hotelDeVille from '../../../assets/geo/processed/landmarks/hotel-de-ville.glb?url';
import opera from '../../../assets/geo/processed/landmarks/opera.glb?url';
import fontaineBartholdi from '../../../assets/geo/processed/landmarks/fontaine-bartholdi.glb?url';
import basiliqueFourviere from '../../../assets/geo/processed/landmarks/basilique-fourviere.glb?url';
import theatreRomain from '../../../assets/geo/processed/landmarks/theatre-romain.glb?url';
import odeon from '../../../assets/geo/processed/landmarks/odeon.glb?url';
import { RELIEF, reliefAt, noBend } from './relief.js';
import { photoLoader } from './sliceBlocks.js';
import { releaseAfterUpload } from '../render/release.js';
import { stillTree } from '../render/matrices.js';

const URLS = {
  'palais-bourse': palaisBourse, 'saint-nizier': saintNizier, 'saint-bonaventure': saintBonaventure,
  // (place des Terreaux and place de la Comédie)
  'hotel-de-ville': hotelDeVille, opera, 'fontaine-bartholdi': fontaineBartholdi,
  // (on the hill of Fourvière)
  'basilique-fourviere': basiliqueFourviere, 'theatre-romain': theatreRomain, odeon,
};

// (loaded after the title: far from the start)
const LATER = new Set(['basilique-fourviere', 'theatre-romain', 'odeon']);

// tools/city frame -> slice frame (see gtp facades notes: x - 166.55, z - 36.35).
const SLICE = { x: -166.55, z: -36.35 };

// The rectangles of the landmarks in the game frame (centre x, z, unit
// north nx, nz, half widths across and along it): the far photomesh
// (farMesh.js) leaves them to the landmark.
export const LANDMARK_RECTS = Object.entries(defs).filter(([k, d]) => !k.startsWith('_') && URLS[k] && d.centre).map(([, d]) => ({
  x: d.centre[0] + SLICE.x, z: d.centre[1] + SLICE.z, nx: d.north[0], nz: d.north[1], he: d.half[0] + (d.margin || 0), hn: d.half[1] + (d.margin || 0),
}));

// IGN buildings of the slice drawn by a landmark instead.
export const LANDMARK_GLB = new Set(
  Object.entries(defs).filter(([k]) => !k.startsWith('_') && URLS[k]).flatMap(([, d]) => d.hide || []),
);

export async function buildLandmarks(world) {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).has('sansmonuments')) return { group: null, meshes: [] };
  // (KTX2 pictures, which stay compressed on the GPU: some 60 MB for the
  // nine against 500 as JPEG; meshopt geometry: tools/landmarks/pack.mjs)
  const loader = photoLoader(world.renderer);
  const group = new THREE.Group();
  group.name = 'landmarks';
  stillTree(group); // (nothing in it moves once in place: matrices.js)
  group.position.set(SLICE.x, 0, SLICE.z);
  const meshes = [];
  const setUp = (id, gltf) => {
    gltf.scene.name = id;
    // (baked at its real height: the game's ground is level, so down by the
    // ground in front of it)
    gltf.scene.position.y = -(defs[id].ground || 0);
    // (on the slopes the game draws the ground raised by the relief, its real
    // height less RELIEF.lift: so is the landmark, unbent)
    const [cx, cz] = defs[id].centre;
    const steep = reliefAt(cx + SLICE.x, cz + SLICE.z) > 0.5;
    if (steep) gltf.scene.position.y = -RELIEF.lift;
    gltf.scene.traverse((m) => {
      if (!m.isMesh) return;
      if (steep) {
        noBend(m.material);
        m.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
        noBend(m.customDepthMaterial);
      }
      m.castShadow = true;
      m.receiveShadow = true;
      const mat = m.material;
      mat.roughness = 0.92;
      mat.metalness = 0;
      if (mat.map) {
        mat.map.anisotropy = 8;
        mat.emissiveMap = mat.map;
        releaseAfterUpload(mat.map);
      }
      mat.emissive = new THREE.Color(1, 0.8, 0.58);
      mat.emissiveIntensity = 0;
      mat.userData.nightK = 0.2;
      snowOn(mat, 'uSnowRoof', 'roof'); // (snow on the roofs and ledges: systems/snow.js)
      world.nightMaterials.push(mat);
      meshes.push(m);
    });
    group.add(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
  };
  // (loaded together, added in their order; those of the hill of Fourvière,
  // far from the start, after the title, without holding it)
  const all = Object.entries(URLS);
  const loaded = await Promise.all(all.filter(([id]) => !LATER.has(id)).map(([id, url]) => loader.loadAsync(url).then((gltf) => [id, gltf], (e) => {
    console.warn('monument non chargé :', id, e.message);
    return null;
  })));
  for (const l of loaded) if (l) setUp(...l);
  for (const [id, url] of all.filter(([k]) => LATER.has(k))) {
    loader.loadAsync(url).then((gltf) => setUp(id, gltf), (e) => console.warn('monument non chargé :', id, e.message));
  }
  group.updateMatrixWorld(true);
  world.scene.add(group);
  return { group, meshes };
}
