// Windows of a photographed front (blocks.js): pixels clearly darker than
// the stone around them (box mean over `radius` metres), closed over the
// glazing bars, in blobs the size and shape of a window or a French window.
// lum: luminance (0-255) of a w x h picture, m: metres per pixel.
// Returns the blobs as lists of pixel indices.

function boxMean(src, valid, w, h, r) {
  // Summed-area tables of the values and of the valid pixels.
  const S = new Float64Array((w + 1) * (h + 1)), C = new Float64Array((w + 1) * (h + 1));
  for (let j = 0; j < h; j++) {
    let s = 0, c = 0;
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      if (valid[k]) { s += src[k]; c++; }
      S[(j + 1) * (w + 1) + i + 1] = S[j * (w + 1) + i + 1] + s;
      C[(j + 1) * (w + 1) + i + 1] = C[j * (w + 1) + i + 1] + c;
    }
  }
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x0 = Math.max(0, i - r), x1 = Math.min(w, i + r + 1), y0 = Math.max(0, j - r), y1 = Math.min(h, j + r + 1);
    const at = (T, x, y) => T[y * (w + 1) + x];
    const s = at(S, x1, y1) - at(S, x0, y1) - at(S, x1, y0) + at(S, x0, y0);
    const c = at(C, x1, y1) - at(C, x0, y1) - at(C, x1, y0) + at(C, x0, y0);
    out[j * w + i] = c ? s / c : 0;
  }
  return out;
}

function morph(src, w, h, r, dilate) {
  const tmp = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let v = dilate ? 0 : 1;
    for (let a = -r; a <= r; a++) {
      const ii = i + a;
      const s = ii < 0 || ii >= w ? (dilate ? 0 : 1) : src[j * w + ii];
      if (dilate ? s : !s) { v = dilate ? 1 : 0; break; }
    }
    tmp[j * w + i] = v;
  }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    let v = dilate ? 0 : 1;
    for (let b = -r; b <= r; b++) {
      const jj = j + b;
      const s = jj < 0 || jj >= h ? (dilate ? 0 : 1) : tmp[jj * w + i];
      if (dilate ? s : !s) { v = dilate ? 1 : 0; break; }
    }
    out[j * w + i] = v;
  }
  return out;
}

export function findWindows(lum, w, h, m, o = {}) {
  const ratio = o.ratio ?? 0.8, radius = o.radius ?? 1.2;
  const valid = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) valid[k] = lum[k] > 8 ? 1 : 0; // (not the black around the picture)
  const loc = boxMean(lum, valid, w, h, Math.max(2, Math.round(radius / m)));
  let dark = new Uint8Array(w * h);
  for (let k = 0; k < w * h; k++) dark[k] = valid[k] && lum[k] < ratio * loc[k] ? 1 : 0;
  // Closing (glazing bars, frames), then opening (specks).
  dark = morph(morph(dark, w, h, 1, true), w, h, 1, false);
  dark = morph(morph(dark, w, h, 1, false), w, h, 1, true);
  const seen = new Uint8Array(w * h), blobs = [], stack = [];
  for (let s0 = 0; s0 < w * h; s0++) {
    if (!dark[s0] || seen[s0]) continue;
    const blob = [];
    stack.push(s0); seen[s0] = 1;
    let x0 = w, x1 = 0, y0 = h, y1 = 0;
    while (stack.length) {
      const k = stack.pop(), i = k % w, j = (k - i) / w;
      blob.push(k);
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (j < y0) y0 = j; if (j > y1) y1 = j;
      if (i > 0 && dark[k - 1] && !seen[k - 1]) { seen[k - 1] = 1; stack.push(k - 1); }
      if (i + 1 < w && dark[k + 1] && !seen[k + 1]) { seen[k + 1] = 1; stack.push(k + 1); }
      if (j > 0 && dark[k - w] && !seen[k - w]) { seen[k - w] = 1; stack.push(k - w); }
      if (j + 1 < h && dark[k + w] && !seen[k + w]) { seen[k + w] = 1; stack.push(k + w); }
    }
    const bw = (x1 - x0 + 1) * m, bh = (y1 - y0 + 1) * m, fill = blob.length / ((x1 - x0 + 1) * (y1 - y0 + 1));
    if (bw < 0.45 || bw > 3.5 || bh < 0.8 || bh > 3.8 || bh < 0.6 * bw || fill < 0.45) continue;
    blobs.push(blob);
  }
  return blobs;
}
