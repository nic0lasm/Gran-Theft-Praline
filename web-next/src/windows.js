// Windows of the straightened upper facades (upper.js). The picture of a
// wall is flat: from the pavement its windows read as paint. They are found
// in the picture itself, then opened: the wall is cut out where they are and
// each one gets its depth back, stone reveals, a sill that casts its shadow,
// and at the back the window as photographed, behind a pane that catches the
// sky.
//
// Finding them: a window is darker than the stone around it, and on the
// buildings of the Presqu'île they stand in columns, floor after floor. The
// columns come from the darkness of the whole wall, column by column; the
// floors from the darkness down the columns, against the piers between them,
// with the floor height found by autocorrelation.

import * as THREE from 'three';
import { texture, uv, vec3, float, Fn, smoothstep } from 'three/tsl';

const RES = 12; // detection resolution, pixels per metre
const DEPTH = 0.2; // depth of the reveals

const smooth = (v, k) => {
  k = Math.max(1, Math.round(k));
  const out = new Float32Array(v.length), h = k >> 1;
  let s = 0, n = 0;
  for (let i = -h; i < v.length + h; i++) {
    if (i + h < v.length) { s += v[i + h]; n++; }
    if (i - h - 1 >= 0) { s -= v[i - h - 1]; n--; }
    if (i >= 0 && i < v.length) out[i] = s / n;
  }
  return out;
};
const runs = (v, thr, lo, hi) => {
  const out = [];
  let s = -1;
  for (let i = 0; i <= v.length; i++) {
    const on = i < v.length && v[i] > thr;
    if (on && s < 0) s = i;
    else if (!on && s >= 0) {
      if (i - s >= lo && i - s <= hi) out.push([s, i]);
      s = -1;
    }
  }
  return out;
};
const stats = (v) => {
  let m = 0;
  for (const x of v) m += x;
  m /= v.length;
  let q = 0;
  for (const x of v) q += (x - m) ** 2;
  return [m, Math.sqrt(q / v.length)];
};
// Separable box blur, three passes (about a gaussian of sigma r/√3 · √3).
const blur = (a, w, h, r) => {
  let src = a, tmp = new Float32Array(a.length);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const row = smooth(src.subarray(y * w, y * w + w), 2 * r + 1);
      tmp.set(row, y * w);
    }
    const out = new Float32Array(a.length), col = new Float32Array(h);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) col[y] = tmp[y * w + x];
      const c = smooth(col, 2 * r + 1);
      for (let y = 0; y < h; y++) out[y * w + x] = c[y];
    }
    src = out;
  }
  return src;
};

// px: RGBA bytes of the picture, pw × ph, row 0 at the top when topFirst.
// L, H: its size in metres. Returns rectangles in metres from the left and
// bottom of the wall: [s0, s1, v0, v1].
export function detectWindows(px, pw, ph, L, H, topFirst = true) {
  const w = Math.max(8, Math.round(L * RES)), h = Math.max(8, Math.round(H * RES));
  // Downsampled luminance and coverage, row 0 at the top.
  const lum = new Float32Array(w * h), ok = new Uint8Array(w * h);
  {
    const sum = new Float32Array(w * h), n = new Float32Array(w * h), cov = new Float32Array(w * h);
    for (let y = 0; y < ph; y++) {
      const yy = Math.min(h - 1, Math.floor(((topFirst ? y : ph - 1 - y) * h) / ph));
      for (let x = 0; x < pw; x++) {
        const i = (y * pw + x) * 4, j = yy * w + Math.min(w - 1, Math.floor((x * w) / pw));
        n[j]++;
        if (px[i + 3] > 200) {
          sum[j] += px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11;
          cov[j]++;
        }
      }
    }
    for (let j = 0; j < w * h; j++) {
      ok[j] = cov[j] > 0.8 * n[j] ? 1 : 0;
      lum[j] = cov[j] ? sum[j] / cov[j] : 0;
    }
  }
  // Mean luminance of the covered pixels, to fill the holes before blurring.
  let mean = 0, cnt = 0;
  for (let j = 0; j < w * h; j++) if (ok[j]) { mean += lum[j]; cnt++; }
  if (cnt < 0.5 * w * h) return [];
  mean /= cnt;
  for (let j = 0; j < w * h; j++) if (!ok[j]) lum[j] = mean;
  const bl = blur(lum, w, h, Math.round(RES * 0.5));
  // Darkness against the surroundings.
  const d = new Float32Array(w * h);
  for (let j = 0; j < w * h; j++) d[j] = ok[j] ? Math.max(0, bl[j] - lum[j]) / Math.max(bl[j], 20) : 0;

  // Columns.
  const colsRaw = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let y = 0; y < h; y++) if (ok[y * w + x]) { s += d[y * w + x]; n++; }
    colsRaw[x] = n ? s / n : 0;
  }
  const cols = smooth(colsRaw, RES * 0.3);
  const [cm, cs] = stats(cols);
  const C = [];
  for (const r of runs(cols, cm + 0.3 * cs, 0.25 * RES, 2.4 * RES)) {
    const last = C[C.length - 1];
    if (last && r[0] - last[1] < 0.3 * RES && r[1] - last[0] < 2.4 * RES) last[1] = r[1];
    else C.push(r);
  }
  const cols2 = C.filter(([a, b]) => b - a >= 0.5 * RES && a > 0.2 * RES && b < w - 0.2 * RES);
  if (cols2.length < 2) return [];

  // Floors: the columns against the piers between them.
  const inWin = new Uint8Array(w), inPier = new Uint8Array(w);
  for (const [a, b] of cols2) inWin.fill(1, a, b);
  const g = Math.round(0.15 * RES);
  for (let k = 1; k < cols2.length; k++) {
    const a = cols2[k - 1][1] + g, b = cols2[k][0] - g;
    if (b - a >= 2) inPier.fill(1, a, b);
  }
  const prof = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    let sw = 0, nw = 0, sp = 0, np = 0;
    for (let x = 0; x < w; x++) {
      const j = y * w + x;
      if (!ok[j]) continue;
      if (inWin[x]) { sw += d[j]; nw++; } else if (inPier[x]) { sp += d[j]; np++; }
    }
    prof[y] = (nw ? sw / nw : 0) - (np ? sp / np : 0);
  }
  const c = smooth(prof, RES * 0.2);
  const [pm] = stats(c);
  let P = 0, best = -Infinity;
  for (let p = Math.round(2.7 * RES); p <= Math.round(4.6 * RES) && p < h - 4; p++) {
    let r = 0;
    for (let y = 0; y + p < h; y++) r += (c[y] - pm) * (c[y + p] - pm);
    r /= h - p;
    if (r > best) { best = r; P = p; }
  }
  if (!P) return [];
  // Window height: the best band in the profile folded on the floor height.
  const f = new Float32Array(P), fn = new Float32Array(P);
  for (let y = 0; y < h; y++) { f[y % P] += c[y]; fn[y % P]++; }
  let fm = 0;
  for (let i = 0; i < P; i++) { f[i] /= Math.max(1, fn[i]); fm += f[i] / P; }
  let Hw = 0, bestS = -Infinity;
  for (let hw = Math.round(1.2 * RES); hw < Math.min(P - 0.5 * RES, 2.8 * RES); hw++) {
    for (let o = 0; o < P; o++) {
      let s = 0;
      for (let i = 0; i < hw; i++) s += f[(o + i) % P] - fm;
      if (s > bestS) { bestS = s; Hw = hw; }
    }
  }
  if (!Hw || Hw >= h - 2) return [];
  // The strongest floor, then floor by floor up and down.
  const pre = new Float32Array(h + 1);
  for (let y = 0; y < h; y++) pre[y + 1] = pre[y] + c[y];
  const ms = new Float32Array(h - Hw);
  for (let t = 0; t < h - Hw; t++) ms[t] = (pre[t + Hw] - pre[t]) / Hw;
  let t0 = 0;
  for (let t = 1; t < ms.length; t++) if (ms[t] > ms[t0]) t0 = t;
  const top = ms[t0];
  if (top <= 0) return [];
  const R = [[t0, t0 + Hw]];
  for (const sgn of [-1, 1]) {
    let t = t0;
    for (;;) {
      let lo = t + sgn * Math.round(0.7 * P), hi = t + sgn * Math.round(1.3 * P);
      if (lo > hi) [lo, hi] = [hi, lo];
      lo = Math.max(0, lo);
      hi = Math.min(ms.length - 1, hi);
      if (hi < lo) break;
      let k = lo;
      for (let i = lo; i <= hi; i++) if (ms[i] > ms[k]) k = i;
      if (ms[k] < 0.3 * top) break;
      R.push([k, k + Hw]);
      t = k;
    }
  }
  const rows = R.filter(([a, b]) => a > 0.15 * RES && b < h - 0.15 * RES);
  if (rows.length < 2) return [];

  // Each cell on its own: covered, and dark enough.
  const cells = [];
  for (const [y0, y1] of rows) {
    for (const [x0, x1] of cols2) {
      let s = 0, n = 0, all = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { all++; if (ok[y * w + x]) { s += d[y * w + x]; n++; } }
      if (n < 0.95 * all) continue;
      cells.push({ x0, x1, y0, y1, v: s / n });
    }
  }
  if (cells.length < 4) return [];
  const vs = cells.map((q) => q.v).sort((a, b) => a - b);
  const med = vs[vs.length >> 1];
  return cells.filter((q) => q.v > 0.45 * med).map((q) => [q.x0 / RES, q.x1 / RES, H - q.y1 / RES, H - q.y0 / RES]);
}

// Shared materials and textures.
let white = null;
export function whiteMask() {
  if (!white) {
    white = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1);
    white.needsUpdate = true;
  }
  return white;
}

// The wall's mask, 10 texels a metre: R 0 in the openings (cut out), G 1
// where a hole of the picture is to be filled with the wall's colour (below
// the top of the wall in that column; above, it is sky).
export function windowMask(rects, L, H, tops, bands = []) {
  const K = 10;
  const w = Math.max(1, Math.ceil(L * K)), h = Math.max(1, Math.ceil(H * K));
  const a = new Uint8Array(w * h * 4);
  for (let x = 0; x < w; x++) {
    const top = tops ? tops[Math.min(tops.length - 1, Math.floor((x * tops.length) / w))] : -1;
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      a[i] = 255;
      a[i + 1] = (y + 0.5) / K < top ? 255 : 0;
      a[i + 3] = 255;
    }
  }
  // Blue: smears of balconies (balconies.js), painted with the wall's colour.
  for (const [s0, s1, v0, v1] of bands) {
    for (let y = Math.max(0, Math.round(v0 * K)); y < Math.min(h, Math.round(v1 * K)); y++) {
      for (let x = Math.max(0, Math.round(s0 * K)); x < Math.min(w, Math.round(s1 * K)); x++) a[(y * w + x) * 4 + 2] = 255;
    }
  }
  for (const [s0, s1, v0, v1] of rects) {
    for (let y = Math.round(v0 * K); y < Math.round(v1 * K); y++) {
      for (let x = Math.round(s0 * K); x < Math.round(s1 * K); x++) {
        if (x >= 0 && y >= 0 && x < w && y < h) a[(y * w + x) * 4] = 0;
      }
    }
  }
  const t = new THREE.DataTexture(a, w, h);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

// Top of the picture's wall in each column (metres from its bottom, -1
// where the column is empty): px RGBA, row 0 at the top.
export function wallTops(px, pw, ph, H, n) {
  const tops = new Float32Array(n).fill(-1);
  for (let k = 0; k < n; k++) {
    let best = ph;
    for (const f of [0.25, 0.5, 0.75]) {
      const x = Math.min(pw - 1, Math.floor(((k + f) * pw) / n));
      for (let y = 0; y < best; y++) {
        if (px[(y * pw + x) * 4 + 3] > 200) { best = y; break; }
      }
    }
    if (best < ph) tops[k] = H * (1 - best / ph);
  }
  return tops;
}

// The openings of one wall: reveals and sills (stone, lit, in the wall's
// colour) and the window at the back (the picture, glossy). The geometry is
// in the wall's frame: x along it, y up from its bottom, z out to the street,
// the picture plane at z = 0.
export function windowMeshes(rects, L, H, map, rgb) {
  const mk = () => ({ P: [], N: [], C: [] });
  const S = mk(), J = mk(); // stone; joinery and ironwork
  const quad = (T, a, b, cc, d, n, col) => {
    for (const v of [a, b, cc, a, cc, d]) { T.P.push(...v); T.N.push(...n); T.C.push(...col); }
  };
  const stone = rgb.map((v) => v * 0.4), under = rgb.map((v) => v * 0.25);
  const box = (T, x0, x1, y0, y1, z0, z1, col, bottom = col) => {
    quad(T, [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col);
    quad(T, [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    quad(T, [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col);
    quad(T, [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col);
    quad(T, [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], bottom);
  };
  // Painted wood, a little shaded towards the inside; wrought iron.
  const paint = [0.62, 0.6, 0.56], iron = [0.025, 0.025, 0.028];
  const B = [], BU = [], BL = [];
  for (const [s0, s1, v0, v1] of rects) {
    const z = -DEPTH;
    const w = s1 - s0, h = v1 - v0;
    // Reveals, facing into the opening.
    quad(S, [s0, v0, 0], [s0, v0, z], [s0, v1, z], [s0, v1, 0], [1, 0, 0], stone);
    quad(S, [s1, v0, z], [s1, v0, 0], [s1, v1, 0], [s1, v1, z], [-1, 0, 0], stone);
    quad(S, [s0, v1, 0], [s0, v1, z], [s1, v1, z], [s1, v1, 0], [0, -1, 0], under);
    quad(S, [s0, v0, z], [s0, v0, 0], [s1, v0, 0], [s1, v0, z], [0, 1, 0], stone);
    // Sill, standing out of the wall.
    box(S, s0 - 0.08, s1 + 0.08, v0 - 0.08, v0, -0.02, 0.1, stone, under);
    // The window: a frame, two casements meeting in the middle, glazing
    // bars, a fanlight on the tall ones.
    const zf = z + 0.075, t = 0.07;
    box(J, s0, s0 + t, v0, v1, z, zf, paint);
    box(J, s1 - t, s1, v0, v1, z, zf, paint);
    box(J, s0, s1, v1 - t, v1, z, zf, paint);
    box(J, s0, s1, v0, v0 + 0.09, z, zf, paint);
    let top = v1 - t;
    if (h > 1.9) {
      top = v1 - Math.min(0.55, h * 0.22);
      box(J, s0, s1, top - 0.03, top + 0.04, z, zf, paint);
    }
    const two = w > 0.75;
    if (two) box(J, (s0 + s1) / 2 - 0.045, (s0 + s1) / 2 + 0.045, v0, top, z, zf + 0.01, paint);
    const n = Math.max(1, Math.round((top - v0) / 0.55));
    for (let k = 1; k < n; k++) {
      const y = v0 + 0.09 + ((top - v0 - 0.09) * k) / n;
      box(J, s0 + t, s1 - t, y - 0.016, y + 0.016, z + 0.01, zf - 0.02, paint);
    }
    // French windows: the wrought-iron guard across their lower part.
    if (h > 1.8) {
      const g0 = v0 + 0.06, g1 = v0 + 0.95, zr = 0.03, zr1 = 0.07;
      box(J, s0 - 0.02, s1 + 0.02, g1 - 0.035, g1, zr, zr1 + 0.01, iron);
      box(J, s0 - 0.02, s1 + 0.02, g0, g0 + 0.03, zr, zr1, iron);
      box(J, s0 - 0.02, s1 + 0.02, g0 + 0.2, g0 + 0.22, zr, zr1, iron);
      const bars = Math.max(3, Math.round(w / 0.11));
      for (let k = 0; k <= bars; k++) {
        const x = s0 + (w * k) / bars;
        box(J, x - 0.009, x + 0.009, g0, g1, zr + 0.01, zr1 - 0.01, iron);
      }
    }
    // The window at the back, its picture.
    const u0 = s0 / L, u1 = s1 / L, w0 = v0 / H, w1 = v1 / H;
    for (const [x, y, u, v, a, b] of [[s0, v0, u0, w0, 0, 0], [s1, v0, u1, w0, 1, 0], [s1, v1, u1, w1, 1, 1], [s0, v0, u0, w0, 0, 0], [s1, v1, u1, w1, 1, 1], [s0, v1, u0, w1, 0, 1]]) {
      B.push(x, y, z);
      BU.push(u, v);
      BL.push(a, b);
    }
  }
  const P = S.P, N = S.N, Cl = S.C;
  const joinGeo = new THREE.BufferGeometry();
  joinGeo.setAttribute('position', new THREE.Float32BufferAttribute(J.P, 3));
  joinGeo.setAttribute('normal', new THREE.Float32BufferAttribute(J.N, 3));
  joinGeo.setAttribute('color', new THREE.Float32BufferAttribute(J.C, 3));
  const stoneGeo = new THREE.BufferGeometry();
  stoneGeo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  stoneGeo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  stoneGeo.setAttribute('color', new THREE.Float32BufferAttribute(Cl, 3));
  const backGeo = new THREE.BufferGeometry();
  backGeo.setAttribute('position', new THREE.Float32BufferAttribute(B, 3));
  backGeo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(B.length).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  backGeo.setAttribute('uv', new THREE.Float32BufferAttribute(BU, 2));
  backGeo.setAttribute('uv1', new THREE.Float32BufferAttribute(BL, 2));

  const stoneMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  // Like the ground floor's stone: a share of its own colour, the light of
  // the photographed wall around being baked.
  stoneMat.emissiveNode = vec3(...rgb).mul(0.12);
  const backMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.06, metalness: 0.25 });
  backMat.colorNode = Fn(() => {
    const c = texture(map, uv()).rgb;
    // Darker at the head of the opening, under the lintel.
    const q = uv(1);
    const ao = float(1).sub(smoothstep(0.7, 1.0, q.y).mul(0.35)).sub(float(1).sub(smoothstep(0.0, 0.12, q.x)).mul(0.15)).sub(smoothstep(0.88, 1.0, q.x).mul(0.15));
    return c.mul(ao);
  })();
  backMat.colorNode = backMat.colorNode.mul(0.32);
  backMat.emissiveNode = texture(map, uv()).rgb.mul(0.3);
  const stoneMesh = new THREE.Mesh(stoneGeo, stoneMat);
  stoneMesh.castShadow = true;
  stoneMesh.receiveShadow = true;
  const backMesh = new THREE.Mesh(backGeo, backMat);
  backMesh.receiveShadow = true;
  const joinMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.1 });
  const joinMesh = new THREE.Mesh(joinGeo, joinMat);
  joinMesh.castShadow = true;
  joinMesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(stoneMesh, backMesh, joinMesh);
  group.dispose = () => {
    stoneGeo.dispose();
    joinGeo.dispose();
    joinMat.dispose();
    backGeo.dispose();
    stoneMat.dispose();
    backMat.dispose();
  };
  return group;
}
