// The city's canvas textures that depend on a seed alone (the facades, the
// plinth, the roof tiles) are painted in workers while the main thread
// loads and lays out the city, then sent back as bitmaps with their texture
// settings and redrawn onto canvases here: the same pixels and the same
// textures as painting them in place, about a second of the loading off
// the main thread. Painted in place where workers or OffscreenCanvas are
// missing, or if a worker fails.

import * as THREE from 'three';
import { makeFacade } from './facades.js';
import { makePlinth } from './plinth.js';
import { makeRoof } from './textures.js';
import { paintDisplays } from './shopDisplays.js';

export const PAINTERS = { facade: makeFacade, plinth: makePlinth, roof: makeRoof, displays: paintDisplays };

const TEX_KEYS = ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'colorSpace', 'flipY', 'generateMipmaps', 'premultiplyAlpha', 'unpackAlignment', 'rotation', 'name'];

// A painter's result with its textures as references to bitmaps (worker side).
export function pack(v, bitmaps, seen = new Map()) {
  if (v && v.isTexture) {
    const img = v.image;
    let i = seen.get(img);
    if (i === undefined) { i = bitmaps.length; seen.set(img, i); bitmaps.push(img.transferToImageBitmap()); }
    const o = { $tex: i, w: img.width, h: img.height, repeat: v.repeat.toArray(), offset: v.offset.toArray(), center: v.center.toArray(), userData: v.userData };
    for (const k of TEX_KEYS) o[k] = v[k];
    return o;
  }
  if (Array.isArray(v)) return v.map((x) => pack(x, bitmaps, seen));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const o = {};
    for (const k in v) o[k] = pack(v[k], bitmaps, seen);
    return o;
  }
  return v;
}

// The same, back to canvases and textures (main thread).
function unpack(v, bitmaps, canvases) {
  if (v && v.$tex !== undefined) {
    let c = canvases[v.$tex];
    if (!c) {
      c = canvases[v.$tex] = document.createElement('canvas');
      c.width = v.w; c.height = v.h;
      c.getContext('2d').drawImage(bitmaps[v.$tex], 0, 0);
      bitmaps[v.$tex].close();
    }
    const t = new THREE.CanvasTexture(c);
    for (const k of TEX_KEYS) t[k] = v[k];
    t.repeat.fromArray(v.repeat); t.offset.fromArray(v.offset); t.center.fromArray(v.center);
    t.userData = v.userData;
    t.needsUpdate = true;
    return t;
  }
  if (Array.isArray(v)) return v.map((x) => unpack(x, bitmaps, canvases));
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    const o = {};
    for (const k in v) o[k] = unpack(v[k], bitmaps, canvases);
    return o;
  }
  return v;
}

const inPlace = (jobs) => Object.fromEntries(Object.entries(jobs).map(([k, [name, ...args]]) => [k, PAINTERS[name](...args)]));

// jobs: { key: [painter, ...args] } -> a promise of { key: result }.
export function paintOffThread(jobs) {
  const keys = Object.keys(jobs);
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined' || !keys.length) return Promise.resolve(inPlace(jobs));
  // (a few workers, the jobs dealt round them in the order given)
  const n = Math.max(1, Math.min(3, (navigator.hardwareConcurrency || 2) - 1, keys.length));
  const workers = [];
  const settle = Promise.all(keys.map((key, j) => {
    const w = workers[j % n] || (workers[j % n] = new Worker(new URL('./paintWorker.js', import.meta.url), { type: 'module' }));
    return new Promise((resolve, reject) => {
      const onMsg = (e) => {
        if (e.data.key !== key) return;
        w.removeEventListener('message', onMsg);
        if (e.data.error) reject(new Error(e.data.error));
        else resolve([key, unpack(e.data.out, e.data.bitmaps, [])]);
      };
      w.addEventListener('message', onMsg);
      w.addEventListener('error', (e) => reject(e.error || new Error(e.message || 'paint worker')), { once: true });
      w.postMessage({ key, job: jobs[key] });
    });
  }));
  return settle.then((pairs) => Object.fromEntries(pairs), (err) => {
    console.warn('painting in place:', err && err.message);
    return inPlace(jobs);
  }).finally(() => { for (const w of workers) w.terminate(); });
}
