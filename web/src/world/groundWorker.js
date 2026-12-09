// Worker side of World.paintGroundOffThread: the ground map's pixels
// (textures.js paintGround), sent back as they are.
import { paintGround } from './textures.js';

self.onmessage = (e) => {
  const { grid, T, px } = e.data;
  try {
    const r = paintGround(grid, T, px);
    self.postMessage(r, [r.data.buffer]);
  } catch (err) {
    self.postMessage({ error: String(err && err.message || err) });
  }
};
