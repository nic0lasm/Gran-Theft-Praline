// The decks of the road bridges one walks on: their top is drawn by the
// ground's own shader (carriageway, kerbs, footways and road paint where
// the Métropole's survey has them, sliceStreet.json 'd'/'f' cells), not
// left a plain slab of asphalt (riverScene.js keeps the slab under it).
//
// Their footways are what the Métropole de Lyon's road heritage survey
// gives (patrimoine de voirie, chaussées et trottoirs, 2024, Licence
// Ouverte 2.0): poured asphalt everywhere but on pont Maréchal-Juin (both
// footways) and on pont de la Feuillée's upstream (north) one, in exposed
// aggregate concrete (béton désactivé).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import far from './farCity.json';
import { inRing } from './riverScene.js';

const CONCRETE = { 'pont Maréchal Juin': 'all', 'pont de la Feuillée': 'north' };

// Per cell of the grid: 1 an asphalt footway of a bridge deck, 2 a concrete
// one (groundDetail.js typeTexture, green 255 / 128).
export function deckPaving(world, T) {
  const g = world.grid, out = new Uint8Array(g.w * g.h);
  for (const b of far.rivers.bridges) {
    if (!b.name || /^passerelle/.test(b.name)) continue;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity, cz = 0;
    for (const [x, z] of b.ring) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); cz += z; }
    cz /= b.ring.length;
    const conc = CONCRETE[b.name];
    for (let iz = Math.max(0, g.iz(z0)); iz <= Math.min(g.h - 1, g.iz(z1)); iz++) {
      for (let ix = Math.max(0, g.ix(x0)); ix <= Math.min(g.w - 1, g.ix(x1)); ix++) {
        const i = iz * g.w + ix;
        if (!world.deckCells[i] || g.cells[i] === T.ROAD) continue;
        const x = g.minX + ix + 0.5, z = g.minZ + iz + 0.5;
        if (!inRing(x, z, b.ring)) continue;
        out[i] = conc === 'all' || (conc === 'north' && z < cz) ? 2 : 1;
      }
    }
  }
  return out;
}

// The decks' tops (riverScene.js) as one mesh in the ground's material, but
// for its holes: the ground opens over the water where these lie.
export function buildDeckTops(world) {
  const tops = world.river && world.river.deckTops;
  if (!tops || !tops.length) return null;
  const g = world.grid, base = world.groundMaterial;
  const geo = mergeGeometries(tops, false);
  for (const t of tops) t.dispose();
  const pos = geo.attributes.position, uv = new Float32Array(pos.count * 2);
  // (the ground mesh's own uv: the painted map over the grid)
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = (pos.getX(i) - g.minX) / g.w; uv[i * 2 + 1] = (g.minZ + g.h - pos.getZ(i)) / g.h; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const mat = new THREE.MeshStandardMaterial({ roughness: base.roughness });
  // (the ground's map as it is swapped for the full one, world.js)
  Object.defineProperty(mat, 'map', { get: () => base.map, set: () => {} });
  mat.userData.detail = base.userData.detail;
  mat.onBeforeCompile = (shader, r) => {
    base.onBeforeCompile(shader, r);
    shader.fragmentShader = shader.fragmentShader.replace(/if \(texture2D\(tType, \(vGWorld\.xz - uGridMin\) \/ uGridSize\)\.b > 0\.5\) discard;/, '');
    // (a deck has its own ice and frost: frost.js, bridges freeze first)
    shader.fragmentShader = '#define GD_DECK\n' + shader.fragmentShader;
  };
  mat.customProgramCacheKey = () => 'deck-top';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'tabliers';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  world.scene.add(mesh);
  return mesh;
}
