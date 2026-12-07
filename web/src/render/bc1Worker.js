// Worker side of compress.js: pixels of an image (bitmap or raw RGBA) to a
// BC1 mip chain, one job at a time.
import { encodeChain } from './bc1.js';

self.onmessage = (e) => {
  const { id, bitmap, rgba, width, height, srgb, cutAlpha, flip } = e.data;
  try {
    let px = rgba;
    if (bitmap) {
      const c = new OffscreenCanvas(width, height), g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(bitmap, 0, 0, width, height); // (resampled to whole blocks if need be)
      bitmap.close();
      px = new Uint8Array(g.getImageData(0, 0, width, height).data.buffer);
    }
    const mips = encodeChain(px, width, height, { srgb, cutAlpha, flip });
    self.postMessage({ id, mips }, mips.map((m) => m.data.buffer));
  } catch (err) {
    self.postMessage({ id, error: String(err && err.message || err) });
  }
};
