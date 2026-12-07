// BC1 (DXT1) block compression of RGBA pixels, with its mip chain, for the
// big atlases the game paints on canvases (shop signs, shop rooms…): a
// canvas uploads as 4 bytes a pixel (plus a third for the mips), BC1 takes
// half a byte, so the GPU holds an eighth. Mips are averaged in linear
// light. Pixels whose alpha is under half become BC1's transparent texel
// (for alphaTest materials). Endpoints: the block's colour box, inset a
// little, its diagonal turned along the colours' covariance (van Waveren,
// "Real-Time DXT Compression"), then the nearest of the four colours per
// texel. Plain functions: they run in a worker (bc1Worker.js).

const S2L = new Float32Array(256);
for (let i = 0; i < 256; i++) { const c = i / 255; S2L[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
const L2S = new Uint8Array(4097);
for (let i = 0; i <= 4096; i++) { const l = i / 4096; L2S[i] = Math.round(255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055)); }

// Half the size (2x2 box, in linear light for sRGB colours; a texel whose
// alpha is cut does not lend its colour).
export function halve(src, w, h, srgb) {
  const W = Math.max(1, w >> 1), H = Math.max(1, h >> 1), out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let dy = 0; dy < 2; dy++) {
        const sy = Math.min(h - 1, y * 2 + dy);
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(w - 1, x * 2 + dx), i = (sy * w + sx) * 4;
          const al = src[i + 3];
          a += al;
          if (al < 8) continue;
          n++;
          if (srgb) { r += S2L[src[i]]; g += S2L[src[i + 1]]; b += S2L[src[i + 2]]; } else { r += src[i]; g += src[i + 1]; b += src[i + 2]; }
        }
      }
      const o = (y * W + x) * 4;
      if (n) {
        if (srgb) { out[o] = L2S[Math.round(r / n * 4096)]; out[o + 1] = L2S[Math.round(g / n * 4096)]; out[o + 2] = L2S[Math.round(b / n * 4096)]; } else { out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; }
      }
      out[o + 3] = a / 4;
    }
  }
  return out;
}

const to565 = (r, g, b) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
const r5 = (c) => { const v = (c >> 11) & 31; return (v << 3) | (v >> 2); };
const g6 = (c) => { const v = (c >> 5) & 63; return (v << 2) | (v >> 4); };
const b5 = (c) => { const v = c & 31; return (v << 3) | (v >> 2); };

// One level: w, h multiples of 4 or smaller than 4 (padded by clamping).
export function encodeBC1(src, w, h, cutAlpha) {
  const bw = Math.ceil(w / 4), bh = Math.ceil(h / 4);
  const out = new Uint8Array(bw * bh * 8), dv = new DataView(out.buffer);
  const R = new Uint8Array(16), G = new Uint8Array(16), B = new Uint8Array(16), A = new Uint8Array(16);
  const pr = new Int32Array(4), pg = new Int32Array(4), pb = new Int32Array(4);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      let minR = 255, minG = 255, minB = 255, maxR = 0, maxG = 0, maxB = 0, cut = false, opaque = 0;
      let sr = 0, sg = 0, sb = 0;
      for (let k = 0; k < 16; k++) {
        const x = Math.min(w - 1, bx * 4 + (k & 3)), y = Math.min(h - 1, by * 4 + (k >> 2)), i = (y * w + x) * 4;
        const r = src[i], g = src[i + 1], b = src[i + 2], a = src[i + 3];
        R[k] = r; G[k] = g; B[k] = b; A[k] = a;
        if (cutAlpha && a < 128) { cut = true; continue; }
        opaque++;
        sr += r; sg += g; sb += b;
        if (r < minR) minR = r; if (r > maxR) maxR = r;
        if (g < minG) minG = g; if (g > maxG) maxG = g;
        if (b < minB) minB = b; if (b > maxB) maxB = b;
      }
      const o = (by * bw + bx) * 8;
      if (!opaque) { dv.setUint16(o, 0, true); dv.setUint16(o + 2, 0xffff, true); dv.setUint32(o + 4, 0xffffffff, true); continue; }
      // The box diagonal along the colours' covariance with green.
      const mr = sr / opaque, mg = sg / opaque, mb = sb / opaque;
      let crg = 0, cbg = 0;
      for (let k = 0; k < 16; k++) {
        if (cutAlpha && A[k] < 128) continue;
        const dg = G[k] - mg;
        crg += (R[k] - mr) * dg; cbg += (B[k] - mb) * dg;
      }
      if (crg < 0) { const t = minR; minR = maxR; maxR = t; }
      if (cbg < 0) { const t = minB; minB = maxB; maxB = t; }
      // Inset by a sixteenth of the range.
      const ir = (maxR - minR) >> 4, ig = (maxG - minG) >> 4, ib = (maxB - minB) >> 4;
      const c0r = Math.max(0, Math.min(255, maxR - ir)), c0g = Math.max(0, Math.min(255, maxG - ig)), c0b = Math.max(0, Math.min(255, maxB - ib));
      const c1r = Math.max(0, Math.min(255, minR + ir)), c1g = Math.max(0, Math.min(255, minG + ig)), c1b = Math.max(0, Math.min(255, minB + ib));
      let c0 = to565(c0r, c0g, c0b), c1 = to565(c1r, c1g, c1b);
      // Four colours (c0 > c1), or three and transparent (c0 <= c1).
      if (cut) { if (c0 > c1) { const t = c0; c0 = c1; c1 = t; } } else if (c0 < c1) { const t = c0; c0 = c1; c1 = t; }
      const four = c0 > c1;
      pr[0] = r5(c0); pg[0] = g6(c0); pb[0] = b5(c0);
      pr[1] = r5(c1); pg[1] = g6(c1); pb[1] = b5(c1);
      if (four) {
        pr[2] = (2 * pr[0] + pr[1]) / 3 | 0; pg[2] = (2 * pg[0] + pg[1]) / 3 | 0; pb[2] = (2 * pb[0] + pb[1]) / 3 | 0;
        pr[3] = (pr[0] + 2 * pr[1]) / 3 | 0; pg[3] = (pg[0] + 2 * pg[1]) / 3 | 0; pb[3] = (pb[0] + 2 * pb[1]) / 3 | 0;
      } else {
        pr[2] = (pr[0] + pr[1]) >> 1; pg[2] = (pg[0] + pg[1]) >> 1; pb[2] = (pb[0] + pb[1]) >> 1;
      }
      const n = four ? 4 : 3;
      let bits = 0;
      for (let k = 15; k >= 0; k--) {
        let best = 0;
        if (cut && A[k] < 128) best = 3;
        else {
          let bd = Infinity;
          for (let c = 0; c < n; c++) {
            const dr = R[k] - pr[c], dg = G[k] - pg[c], db = B[k] - pb[c];
            const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
            if (d < bd) { bd = d; best = c; }
          }
        }
        bits = (bits << 2) | best;
      }
      dv.setUint16(o, c0, true); dv.setUint16(o + 2, c1, true); dv.setUint32(o + 4, bits >>> 0, true);
    }
  }
  return out;
}

// The whole chain, from rows given top to bottom (flipped here, in place:
// WebGL textures start at the bottom row, as three uploads canvases).
export function encodeChain(rgba, w, h, { srgb = true, cutAlpha = false, flip = true } = {}) {
  let src = rgba;
  if (flip) {
    // (in place: the atlases are big)
    const row = w * 4, tmp = new Uint8Array(row);
    for (let y = 0; y < h >> 1; y++) {
      const a = y * row, b = (h - 1 - y) * row;
      tmp.set(src.subarray(a, a + row)); src.copyWithin(a, b, b + row); src.set(tmp, b);
    }
  }
  const mips = [];
  let cw = w, ch = h;
  for (;;) {
    mips.push({ data: encodeBC1(src, cw, ch, cutAlpha), width: cw, height: ch });
    if (cw === 1 && ch === 1) break;
    src = halve(src, cw, ch, srgb);
    cw = Math.max(1, cw >> 1); ch = Math.max(1, ch >> 1);
  }
  return mips;
}
