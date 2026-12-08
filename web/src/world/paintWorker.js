// Worker side of painted.js: one painter's result, its canvases as bitmaps.
import { PAINTERS, pack } from './painted.js';

self.onmessage = (e) => {
  const { key, job: [name, ...args] } = e.data;
  try {
    const bitmaps = [];
    const out = pack(PAINTERS[name](...args), bitmaps);
    self.postMessage({ key, out, bitmaps }, bitmaps);
  } catch (err) {
    self.postMessage({ key, error: String(err && err.message || err) });
  }
};
