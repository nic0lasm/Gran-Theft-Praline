// The dressed stone of the slice's ground floors (realShops.js cuts the shop
// windows out of it): what a passer-by sees at arm's length, so it is
// painted finer than the rest (160 px a metre) on a shorter repeat.
//
// A course of grey, hard Villebois stone at the foot, as on most Lyon
// buildings, then courses of cream limestone with rusticated horizontal
// joints. Every block has its own shade, grain and pits; some were replaced
// (paler), some joints were pointed again in cement. Soot gathers under the
// string course at the top and in the joints, rain draws streaks down.
// Returns the colour and normal maps; the roughness is the material's.

import { canvas, toTexture, deriveNormalMap, GROUND_H } from './textures.js';
import { makeRng } from '../util.js';

export const PLINTH_W = 13.2; // metres covered by one repeat of the texture
const S = 160; // pixels a metre
const W = Math.round(PLINTH_W * S), H = Math.round(GROUND_H * S);

// Tileable value noise in [-1, 1] on a wrapping lattice of `cell` pixels.
function tileNoise(cell, rng) {
  const nx = Math.round(W / cell), ny = Math.max(1, Math.round(H / cell)), lat = new Float32Array(nx * ny), out = new Float32Array(W * H);
  const cx = W / nx, cy = H / ny;
  for (let i = 0; i < lat.length; i++) lat[i] = rng() * 2 - 1;
  for (let y = 0; y < H; y++) {
    const fy = y / cy, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty);
    const r0 = (iy % ny) * nx, r1 = ((iy + 1) % ny) * nx;
    for (let x = 0; x < W; x++) {
      const fx = x / cx, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx);
      const c0 = ix % nx, c1 = (ix + 1) % nx;
      const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * sx;
      const b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * sx;
      out[y * W + x] = a + (b - a) * sy;
    }
  }
  return out;
}

export function makePlinth(seed) {
  const rng = makeRng(seed);
  // Courses, from the foot (heights in metres): the Villebois course, then
  // seven of limestone up to the string course.
  const foot = 0.5, n = 7, ch = (GROUND_H - foot) / n;
  const rows = [{ y0: 0, y1: foot, grey: true }];
  for (let k = 0; k < n; k++) rows.push({ y0: foot + k * ch, y1: foot + (k + 1) * ch, grey: false });
  // Blocks of each course: joints wrapping round the repeat, stretcher bond.
  for (const r of rows) {
    const lens = [];
    let sum = 0;
    const lo = r.grey ? 0.9 : 0.7, hi = r.grey ? 1.6 : 1.35;
    while (sum < PLINTH_W - hi) { const l = lo + rng() * (hi - lo); lens.push(l); sum += l; }
    const rest = PLINTH_W - sum; // the last block takes what is left, split with the first
    lens.push(rest);
    const start = rng() * W;
    r.joints = [];
    let x = start;
    for (const l of lens) { r.joints.push(x % W); x += l * S; }
    r.joints.sort((a, b) => a - b);
    r.blocks = r.joints.map(() => {
      const repl = rng() < 0.05;
      return {
        tone: repl ? 1.05 : 0.96 + rng() * 0.07,
        warm: (rng() - 0.5) * 0.05, // > 0 yellower, < 0 greyer
        pits: 0.6 + rng() * 0.8,
        repl,
      };
    });
    r.cement = r.joints.map(() => rng() < 0.12);
  }
  const rowOf = (h) => { for (let i = rows.length - 1; i >= 0; i--) if (h >= rows[i].y0) return i; return 0; };

  const big = tileNoise(96, rng), mid = tileNoise(24, rng), fine = tileNoise(6, rng), grain = tileNoise(2, rng);
  // Rain streaks: columns washed darker from some height down.
  const streaks = [];
  for (let i = 0; i < 26; i++) streaks.push({ x: rng() * W, w: 3 + rng() * 14, top: GROUND_H - rng() * 0.6, len: 0.6 + rng() * 2.6, a: 0.04 + rng() * 0.07 });
  const streak = new Float32Array(W);
  const col = new Float32Array(W * H * 3), hgt = new Float32Array(W * H);
  const LIME = [240, 233, 219], GREY = [150, 154, 156];
  for (let py = 0; py < H; py++) {
    const h = (1 - (py + 0.5) / H) * GROUND_H; // metres above the foot
    const ri = rowOf(h), r = rows[ri];
    // Distance to the course's horizontal joints, in pixels.
    const dTop = (r.y1 - h) * S, dBot = (h - r.y0) * S;
    // Streak strength along this line.
    streak.fill(0);
    for (const s of streaks) {
      if (h > s.top || h < s.top - s.len) continue;
      const f = s.a * (1 - (s.top - h) / s.len);
      for (let x = Math.floor(s.x - s.w); x <= s.x + s.w; x++) {
        const t = Math.abs(x - s.x) / s.w;
        if (t < 1) streak[((x % W) + W) % W] += f * (1 - t * t);
      }
    }
    // Soot under the string course, and dust at the foot.
    const soot = Math.max(0, (h - (GROUND_H - 0.7)) / 0.7) ** 1.6 * 0.13;
    const dust = Math.max(0, 1 - h / 0.35) * 0.08;
    const nj = r.joints.length;
    let bj = -1; // the block left of the first joint is the last one, wrapped
    for (let px = 0; px < W; px++) {
      while (bj + 1 < nj && px >= r.joints[bj + 1]) bj++;
      const bi = bj < 0 ? nj - 1 : bj, b = r.blocks[bi];
      // Distance to the nearest vertical joint of the course.
      const jl = r.joints[bi], jr = r.joints[(bi + 1) % nj];
      const dl = ((px - jl) % W + W) % W, dr = ((jr - px) % W + W) % W;
      const dv = Math.min(dl, dr), cement = dl < dr ? r.cement[bi] : r.cement[(bi + 1) % nj];
      const i = py * W + px;
      // Relief: the block face, its arrised edges, the rusticated groove
      // (horizontal joints, 3 cm wide) and the fine vertical joints.
      const dh = Math.min(dTop, dBot);
      let z = 0.5 + 0.012 * big[i] + 0.006 * mid[i] + 0.012 * fine[i] + 0.01 * grain[i];
      let joint = 0;
      if (dh < 2.5) { z = 0.3 + 0.08 * (dh / 2.5); joint = 1; } // groove floor
      else if (dh < 5) z -= 0.12 * (1 - (dh - 2.5) / 2.5) ** 2; // chamfer into it
      if (dv < 0.8) { z = Math.min(z, 0.4); joint = Math.max(joint, 0.8); }
      else if (dv < 3) z -= 0.05 * (1 - (dv - 0.8) / 2.2) ** 2;
      // Colour.
      const base = r.grey ? GREY : LIME;
      let k = b.tone * (1 + 0.035 * big[i] + 0.025 * mid[i] + 0.03 * fine[i] + 0.035 * grain[i]);
      let wr = b.warm;
      if (r.grey) {
        // Villebois: crinoid specks, darker and lighter.
        const sp = grain[i] * fine[(i * 7) % (W * H)];
        k *= 1 + (sp > 0.45 ? 0.08 : sp < -0.45 ? -0.07 : 0);
      } else if (!b.repl) {
        // Pits of the limestone, worn wider by the weather.
        const pv = fine[(i * 13 + 5) % (W * H)] * grain[i];
        if (pv > 0.62 / b.pits) { k *= 0.84; z -= 0.04; }
      }
      // Drafted margin: the edges of each face dressed smoother, a shade paler.
      const edge = Math.min(dh, dv);
      if (edge > 3 && edge < 7) k *= 1.015;
      // Joints hold the soot; cement pointing is grey and flat.
      if (joint) {
        if (cement && dv < 2) { k = 0.8; wr = -0.06; z = 0.46; }
        else k *= 1 - 0.3 * joint;
      }
      k *= 1 - soot * (0.6 + 0.4 * Math.max(0, mid[i])) - dust - streak[px];
      const o = i * 3;
      col[o] = base[0] * k * (1 + wr);
      col[o + 1] = base[1] * k * (1 + wr * 0.4);
      col[o + 2] = base[2] * k * (1 - wr * 0.8);
      hgt[i] = z;
    }
  }
  const c = canvas(W, H), hc = canvas(W, H);
  const g = c.getContext('2d'), hx = hc.getContext('2d');
  const cd = g.createImageData(W, H), hd = hx.createImageData(W, H);
  for (let i = 0; i < W * H; i++) {
    const o = i * 4;
    cd.data[o] = Math.min(255, col[i * 3]); cd.data[o + 1] = Math.min(255, col[i * 3 + 1]); cd.data[o + 2] = Math.min(255, col[i * 3 + 2]); cd.data[o + 3] = 255;
    const v = Math.max(0, Math.min(255, Math.round(hgt[i] * 255)));
    hd.data[o] = hd.data[o + 1] = hd.data[o + 2] = v; hd.data[o + 3] = 255;
  }
  g.putImageData(cd, 0, 0); hx.putImageData(hd, 0, 0);
  return { map: toTexture(c), normal: deriveNormalMap(hc, 2.6) };
}
