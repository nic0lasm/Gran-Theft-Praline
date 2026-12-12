// GPU memory: the big textures the game paints or loads uncompressed (the
// shop signs atlas, the shop rooms, the building entrances, the ground map,
// the photographed monuments) are turned into BC1 blocks in a worker
// (bc1.js) and swapped in, once ready, for the original in every material
// that uses it. A canvas texture costs 4 bytes a pixel (5.3 with its
// mips); BC1, 0.67 with them. Looks the same from the street: these are
// photographs, flat colours and lettering, not normal maps (left alone, as
// are the small textures, those redrawn while playing, and those whose
// alpha blends).
//
// Only where the GPU reads BC1 in sRGB (desktop GPUs: WebGL's s3tc and
// s3tc_srgb extensions) and not on software rendering.

import * as THREE from 'three';
import { releaseAfterUpload } from './release.js';

const MIN_PIXELS = 1 << 20; // under a megapixel the gain is small
const COLOR_SLOTS = ['map', 'emissiveMap'];
const OTHER_SLOTS = ['normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'bumpMap', 'displacementMap', 'alphaMap', 'lightMap', 'specularMap', 'envMap', 'clearcoatNormalMap'];

let worker = null, nextId = 1;
const jobs = new Map();

function post(msg, transfer) {
  if (!worker) {
    worker = new Worker(new URL('./bc1Worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = (e) => {
      const j = jobs.get(e.data.id);
      if (!j) return;
      jobs.delete(e.data.id);
      if (e.data.error) j.reject(new Error(e.data.error)); else j.resolve(e.data.mips);
    };
  }
  const id = nextId++;
  return new Promise((resolve, reject) => {
    jobs.set(id, { resolve, reject });
    worker.postMessage({ ...msg, id }, transfer);
  });
}

export function canCompress(renderer, software) {
  if (software || typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return false;
  const ex = renderer.extensions;
  return ex.has('WEBGL_compressed_texture_s3tc') && ex.has('WEBGL_compressed_texture_s3tc_srgb');
}

// The textures worth it, with what their materials ask of them.
function candidates(scene, maxSize) {
  const found = new Map(); // texture -> { cut, bad }
  const seenMat = new Set();
  scene.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      if (seenMat.has(m)) continue;
      seenMat.add(m);
      for (const k of COLOR_SLOTS.concat(OTHER_SLOTS)) {
        const t = m[k];
        if (!t || !t.isTexture) continue;
        let e = found.get(t);
        if (!e) { e = { cut: false, bad: false }; found.set(t, e); }
        if (!COLOR_SLOTS.includes(k)) e.bad = true;
        if (m.transparent && !m.alphaTest && m.blending === THREE.NormalBlending) e.bad = true; // (alpha blends)
        if (m.alphaTest > 0) e.cut = true;
      }
    }
  });
  const out = [];
  for (const [t, e] of found) {
    const im = t.image;
    // (a data texture painted once, opting in: the ground map, textures.js)
    const data = t.isDataTexture && t.userData.bc1 === 'ok' && im && (im.data instanceof Uint8Array || im.data instanceof Uint8ClampedArray) && t.format === THREE.RGBAFormat && !t.flipY;
    if (data) {
      if (!e.bad && !t.userData.noCompress && im.width * im.height >= MIN_PIXELS && im.width <= maxSize && im.height <= maxSize) out.push({ t, cut: e.cut });
      continue;
    }
    if (e.bad || t.isCompressedTexture || t.isDataTexture || t.isRenderTargetTexture || t.isVideoTexture || t.isCubeTexture || t.isData3DTexture || t.isDataArrayTexture) continue;
    if (!im || !(im instanceof HTMLCanvasElement || (typeof ImageBitmap !== 'undefined' && im instanceof ImageBitmap) || im instanceof HTMLImageElement)) continue;
    const w = im.width, h = im.height;
    if (w * h < MIN_PIXELS || w > maxSize || h > maxSize) continue;
    if (t.userData.noCompress || t.wrapS === THREE.MirroredRepeatWrapping) continue;
    out.push({ t, cut: e.cut });
  }
  return out;
}

// The materials using each texture in a colour slot, found in one walk
// through the scene (a walk for each texture swapped made a hitch each).
function users(scene) {
  const by = new Map(), seen = new Set();
  scene.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) {
      if (seen.has(m)) continue;
      seen.add(m);
      for (const k of COLOR_SLOTS) {
        const t = m[k];
        if (!t || !t.isTexture) continue;
        let l = by.get(t);
        if (!l) by.set(t, l = []);
        l.push([m, k]);
      }
    }
  });
  return by;
}

function swap(by, from, to) {
  for (const [m, k] of by.get(from) || []) if (m[k] === from) m[k] = to;
}

// Compresses them one after the other in the background; resolves with
// the bytes saved (estimated) once all are swapped in.
export async function compressScene(scene, renderer) {
  const list = candidates(scene, renderer.capabilities.maxTextureSize);
  const by = users(scene);
  const swapped = new Map();
  let saved = 0;
  for (const { t, cut } of list) {
    // (BC1 wants sides in whole blocks: a photograph 1825 px high is
    // resampled to 1824, which nothing can see; the canvases already are)
    const im = t.image, w = Math.max(4, Math.round(im.width / 4) * 4), h = Math.max(4, Math.round(im.height / 4) * 4), v = t.version;
    try {
      // (a data texture's rows run bottom up already: no flip)
      const src = t.isDataTexture ? new ImageData(im.data instanceof Uint8ClampedArray ? im.data : new Uint8ClampedArray(im.data.buffer, im.data.byteOffset, im.data.byteLength), im.width, im.height) : im;
      const bitmap = await createImageBitmap(src, { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const srgb = t.colorSpace === THREE.SRGBColorSpace;
      const mips = await post({ bitmap, width: w, height: h, srgb, cutAlpha: cut, flip: t.flipY }, [bitmap]);
      if (t.version !== v) continue; // (redrawn meanwhile: it lives, leave it)
      const ct = new THREE.CompressedTexture(mips, w, h, THREE.RGBA_S3TC_DXT1_Format);
      ct.colorSpace = t.colorSpace;
      ct.wrapS = t.wrapS; ct.wrapT = t.wrapT;
      ct.magFilter = t.magFilter;
      ct.minFilter = t.generateMipmaps || t.minFilter !== THREE.LinearFilter ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      ct.anisotropy = t.anisotropy;
      ct.offset.copy(t.offset); ct.repeat.copy(t.repeat); ct.center.copy(t.center); ct.rotation = t.rotation;
      ct.matrixAutoUpdate = t.matrixAutoUpdate; ct.matrix.copy(t.matrix);
      ct.channel = t.channel;
      ct.name = t.name;
      ct.userData = { ...t.userData, bc1: true };
      ct.needsUpdate = true;
      releaseAfterUpload(ct); // (its blocks, once on the GPU: render/release.js)
      swap(by, t, ct);
      swapped.set(t, ct);
      t.dispose();
      saved += im.width * im.height * 4 * 4 / 3 - mips.reduce((s, m) => s + (m.data ? m.data.byteLength : 0), 0);
    } catch (e) {
      console.warn('Compression de texture abandonnée :', e && e.message ? e.message : e);
    }
  }
  // (materials made since the first walk: one more walk for them all)
  if (swapped.size) {
    scene.traverse((o) => {
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) for (const k of COLOR_SLOTS) { const to = m[k] && swapped.get(m[k]); if (to) m[k] = to; }
    });
  }
  return saved;
}
