// The city: the photomesh for the picture (3d-tiles-renderer, Apache 2.0) and
// the real city data for the game (ground raster and building footprints from
// the city pipeline, tools/city/web_export.py).

import * as THREE from 'three/webgpu';
import { TilesRenderer } from '3d-tiles-renderer';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { QUALITY } from './render.js';

import mntUrl from '../../assets/geo/lyon-reel/bellecour/mnt.f32?url';
import mntMetaUrl from '../../assets/geo/lyon-reel/bellecour/mnt.json?url';
import buildingsUrl from '../../assets/geo/lyon-reel/bellecour/batiments.json?url';

export async function loadCityData() {
  const [mnt, mntMeta, buildings] = await Promise.all([
    fetch(mntUrl).then((r) => r.arrayBuffer()),
    fetch(mntMetaUrl).then((r) => r.json()),
    fetch(buildingsUrl).then((r) => r.json()),
  ]);
  const heights = new Float32Array(mnt);
  const { x0, z0, step, nx, nz } = mntMeta;
  // Bilinear ground height in the game frame (cell centres).
  const heightAt = (x, z) => {
    const fx = Math.min(Math.max((x - x0) / step - 0.5, 0), nx - 1.001);
    const fz = Math.min(Math.max((z - z0) / step - 0.5, 0), nz - 1.001);
    const c = Math.floor(fx), r = Math.floor(fz), u = fx - c, v = fz - r;
    const h = (rr, cc) => heights[rr * nx + cc];
    return (h(r, c) * (1 - u) + h(r, c + 1) * u) * (1 - v) + (h(r + 1, c) * (1 - u) + h(r + 1, c + 1) * u) * v;
  };
  return { heights, ground: mntMeta, buildings, heightAt };
}

export function createTiles(gfx, url) {
  const tiles = new TilesRenderer(url);
  tiles.group.rotation.x = -Math.PI / 2; // tileset frame is z-up (east, north, up)
  tiles.group.updateMatrixWorld(true);
  tiles.downloadQueue.maxJobs = 12;
  tiles.parseQueue.maxJobs = 2;
  // Compressed tiles (tools/photomesh/compress.mjs): KTX2 textures stay
  // compressed on the GPU (about 4 times less memory than a JPEG once
  // decoded) and meshopt geometry. The Basis transcoder is served from the
  // build (public/basis/), never from a CDN. Plain JPEG tiles load as before.
  const ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(gfx.renderer);
  // A glTF loader of our own rather than GLTFExtensionsPlugin: the plugins
  // bundle imports WebGLRenderer, which the WebGPU build of three lacks.
  const gltf = new GLTFLoader(tiles.manager).setKTX2Loader(ktx2).setMeshoptDecoder(MeshoptDecoder);
  tiles.manager.addHandler(/\.(gltf|glb)$/g, gltf);
  tiles.setCamera(gfx.camera);
  tiles.setResolutionFromRenderer(gfx.camera, gfx.renderer);
  const maxAniso = gfx.renderer.getMaxAnisotropy?.() ?? 8;
  tiles.addEventListener('load-model', ({ scene }) => {
    scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material;
      if (m.map) {
        m.map.anisotropy = Math.min(8, maxAniso);
        m.map.colorSpace = THREE.SRGBColorSpace;
      }
      // The photomesh casts on our own ground, trees and cars (its baked
      // light already has its own shadows: it receives none).
      o.castShadow = gfx.quality !== 'basse';
      o.receiveShadow = false;
    });
  });
  gfx.scene.add(tiles.group);

  const apply = () => {
    const q = QUALITY[gfx.quality];
    tiles.errorTarget = q.errorTarget;
    tiles.lruCache.minBytesSize = q.cacheMB[0] * 2 ** 20;
    tiles.lruCache.maxBytesSize = q.cacheMB[1] * 2 ** 20;
  };
  apply();

  return {
    tiles,
    applyQuality: apply,
    // Raise the error target with speed so driving does not flood the network.
    update(speed = 0) {
      const base = QUALITY[gfx.quality].errorTarget;
      tiles.errorTarget = base * (1 + Math.min(speed, 30) / 15);
      tiles.setResolutionFromRenderer(gfx.camera, gfx.renderer);
      gfx.camera.updateMatrixWorld();
      tiles.update();
    },
  };
}
