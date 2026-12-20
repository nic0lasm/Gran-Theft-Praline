// Trees: plane trees with a flaking, mottled trunk, limbs that fork at 4 m and
// reach into separate clumps of leaf cards (alpha-tested sprigs of drawn
// leaves). The cards' normals point out of the crown so it lights like a
// soft volume, darker deep inside; leaves glow against the sun and sway in
// the wind.

import * as THREE from 'three';
import { WIND_FX } from '../systems/windFx.js';
import { SNOW_FX, snowOn } from './snowFx.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// A spray of plane-tree leaves: five-lobed, broad, yellow-green on top,
// paler underneath, a few yellowing or darker ones, on short twigs hidden
// in the clumps (long bare twigs read as black spikes on cards turned
// edge-on), with small gaps for the sky to show through.
function leafTexture() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), r = makeRng(11);
  x.clearRect(0, 0, S, S);
  const leaf = (px, py, s, rot, h, l, sat) => {
    x.save(); x.translate(px, py); x.rotate(rot);
    x.beginPath();
    // Five pointed lobes around the petiole.
    for (let i = 0; i <= 10; i++) {
      const a = -Math.PI / 2 + ((i - 5) / 10) * Math.PI * 1.7;
      const rr = i % 2 === 0 ? s : s * (0.48 + r() * 0.08);
      const lobe = i === 4 || i === 6 ? 1.08 : i === 0 || i === 10 ? 0.7 : 1;
      x.lineTo(Math.cos(a) * rr * lobe, Math.sin(a) * rr * lobe);
    }
    x.closePath();
    x.fillStyle = `hsl(${h},${sat}%,${l}%)`; x.fill();
    // Light falls on one half of the blade.
    x.fillStyle = `hsla(${h - 4},${sat + 4}%,${l + 7}%,0.24)`;
    x.beginPath(); x.moveTo(0, 0); x.lineTo(-s * 0.9, -s * 0.4); x.lineTo(-s * 0.2, -s); x.closePath(); x.fill();
    // Veins.
    x.strokeStyle = `hsla(${h},25%,${l + 12}%,0.3)`; x.lineWidth = 1.1;
    for (const a of [-1.1, -0.45, 0, 0.45, 1.1]) { x.beginPath(); x.moveTo(0, s * 0.15); x.lineTo(Math.sin(a) * s * 0.85, -Math.cos(a) * s * 0.85); x.stroke(); }
    x.restore();
  };
  // Clumps of leaves round the middle of the card, leaving holes between
  // them; each on a short twig from the clump's heart.
  for (let cl = 0; cl < 15; cl++) {
    const ca = r() * Math.PI * 2, cd = 20 + Math.sqrt(r()) * 150;
    const cx = S / 2 + Math.cos(ca) * cd, cy = S / 2 + Math.sin(ca) * cd * 0.9;
    x.strokeStyle = 'rgba(96,82,62,0.9)';
    x.lineWidth = 1.5;
    for (let k = 0; k < 4; k++) {
      const a = r() * Math.PI * 2;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 40); x.stroke();
    }
    const n = 22 + Math.floor(r() * 10);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 58;
      const back = r() < 0.16, odd = r();
      // Mostly a plane tree's mid green (a sunlit crown is not lime); now
      // and then a dark, shaded leaf or, rarely, a dull one turning yellow
      // (bright ones read as yellow dots all over the crown).
      const h = back ? 72 + r() * 10 : odd < 0.02 ? 56 + r() * 8 : 78 + r() * 16;
      const l = back ? 50 + r() * 8 : odd < 0.02 ? 36 + r() * 6 : odd < 0.14 ? 20 + r() * 6 : 29 + r() * 11;
      const sat = back ? 22 : odd < 0.02 ? 34 : 30 + r() * 14;
      leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 15 + r() * 14, r() * Math.PI * 2, h, l, sat);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Bare twigs for the winter months: a spray rising from the foot of the
// card (the cards stand on the crown's branches, see twigGeometry) and
// forking four times into the broom of a plane tree's shoots, zigzagging a
// little at each bud, greyer towards the tips; here and there one of the
// seed balls hangs from a long stalk. Strokes stay at least 1.6 texels
// wide, so they come through the alpha cut-off whole, not as dotted lines.
// Each smaller mip level gets its alpha scaled to keep as many texels over
// the cut-off as the full one: far away the crown stays a haze of twigs
// instead of vanishing.
function twigTexture() {
  const S = 512, c = canvas(S, S), x = c.getContext('2d'), r = makeRng(13);
  x.lineCap = 'round'; x.lineJoin = 'round';
  const balls = [];
  const shoot = (px, py, a, len, w, depth) => {
    const nSeg = 2 + (r() < 0.5 ? 1 : 0);
    let cx = px, cy = py;
    // (Dark grey-brown, the fine ends hardly lighter: a bare crown reads as
    // a dark lace against the sky, not a pale haze.)
    x.strokeStyle = `hsl(${26 + r() * 8}, ${8 + r() * 6}%, ${22 + depth * 2 + r() * 5}%)`;
    x.lineWidth = w;
    x.beginPath(); x.moveTo(cx, cy);
    for (let k = 0; k < nSeg; k++) {
      const za = a + (k % 2 ? 1 : -1) * (0.07 + r() * 0.1);
      cx += (Math.cos(za) * len) / nSeg; cy += (Math.sin(za) * len) / nSeg;
      x.lineTo(cx, cy);
    }
    x.stroke();
    if (depth < 4) {
      const n = depth < 1 ? 3 : 2 + (r() < 0.25 ? 1 : 0);
      for (let k = 0; k < n; k++) {
        let na = a + (k - (n - 1) / 2) * (0.3 + r() * 0.2) + (r() - 0.5) * 0.25;
        na += (-Math.PI / 2 - na) * 0.1;
        shoot(cx, cy, na, len * (0.7 + r() * 0.14), Math.max(1.6, w * 0.66), depth + 1);
      }
    } else if (r() < 0.1) balls.push([cx, cy]);
  };
  for (let k = 0; k < 2; k++) shoot(S / 2 + (k - 0.5) * 10, S - 3, -Math.PI / 2 + (k - 0.5) * 0.5 + (r() - 0.5) * 0.2, 112 + r() * 16, 5.5, 0);
  for (const [bx, by] of balls) {
    const sx = bx + (r() - 0.5) * 6, sy = by + 18 + r() * 14;
    x.strokeStyle = 'rgba(78,66,54,1)'; x.lineWidth = 1.6;
    x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx + (r() - 0.5) * 8, (by + sy) / 2, sx, sy); x.stroke();
    x.fillStyle = `hsl(27, 26%, ${19 + r() * 7}%)`;
    x.beginPath(); x.arc(sx, sy + 4, 4.5 + r() * 1.2, 0, Math.PI * 2); x.fill();
    x.fillStyle = 'rgba(150,128,100,0.5)';
    for (let k = 0; k < 6; k++) { const a = r() * Math.PI * 2; x.fillRect(sx + Math.cos(a) * 3.2, sy + 4 + Math.sin(a) * 3.2, 1.5, 1.5); }
  }
  // Each level is drawn down from the plain level above (not from its
  // boosted copy, which would thicken the twigs into blots level after
  // level), then its alpha scaled until it covers a little less than the
  // full level: far crowns thin out into a haze, as real ones do.
  // The levels go up as raw pixels, the faint ones in the twigs' own
  // grey-brown: a canvas keeps no colour under a near-zero alpha (it
  // comes back black or white), which blending (alpha to coverage) shows.
  const raw = (cx, s, k = 1) => {
    const d = cx.getImageData(0, 0, s, s).data, out = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) {
      for (let i = y * s * 4, o = (s - 1 - y) * s * 4, e = i + s * 4; i < e; i += 4, o += 4) {
        const a = d[i + 3], faint = a < 96;
        out[o] = faint ? 68 : d[i]; out[o + 1] = faint ? 61 : d[i + 1]; out[o + 2] = faint ? 55 : d[i + 2];
        out[o + 3] = Math.min(255, a * k);
      }
    }
    return { data: out, width: s, height: s };
  };
  const cover = (data, k) => { let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i] * k > 115) n++; return n / (data.length / 4); };
  const c0 = cover(x.getImageData(0, 0, S, S).data, 1);
  const levels = [raw(x, S)];
  let plain = c, lv = 0;
  for (let s = S / 2; s >= 1; s /= 2) {
    lv++;
    const l = canvas(s, s), lx = l.getContext('2d');
    lx.imageSmoothingQuality = 'high';
    lx.drawImage(plain, 0, 0, s, s);
    plain = l;
    let hi = 1;
    if (s >= 4) {
      const d = lx.getImageData(0, 0, s, s).data, aim = c0 * Math.pow(0.97, lv);
      let lo = 1;
      hi = 8;
      for (let it = 0; it < 12; it++) { const k = (lo + hi) / 2; if (cover(d, k) < aim) lo = k; else hi = k; }
    }
    levels.push(raw(lx, s, hi));
  }
  const t = new THREE.DataTexture(levels[0].data, S, S, THREE.RGBAFormat);
  t.mipmaps = levels;
  t.generateMipmaps = false;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// When the deciduous trees are bare in Lyon (game calendar): from December
// to early April. The evergreens keep their leaves.
export function bareSeason(date) {
  const m = date.getMonth(), d = date.getDate();
  return m === 11 || m <= 2 || (m === 3 && d < 10);
}
// Fallen leaves on the ground (0-1): from mid-October, most in November,
// fewer once swept and rotted, gone by spring.
export function leafLitter(date) {
  const m = date.getMonth(), d = date.getDate();
  if (m === 9) return d < 15 ? 0 : (d - 15) / 16 * 0.6;
  if (m === 10) return 0.6 + 0.4 * d / 30;
  return [0.45, 0.25, 0.1, 0, 0, 0, 0, 0, 0, 0, 1, 0.75][m];
}
const EVERGREEN = new Set(['Pinus', 'Cedrus', 'Taxus', 'Cupressus', 'Picea', 'Abies', 'Arbutus', 'Olea', 'Laurus', 'Eriobotrya']);
export function evergreen(species) {
  const s = String(species || ''), g = s.split(/\s+/)[0];
  return EVERGREEN.has(g) || /Quercus ilex|Quercus suber|Magnolia grandiflora|laurocerasus/.test(s);
}

// Plane-tree bark, a seamless 2 x 2 m tile: jigsaw plates (a warped
// Voronoi) of old grey-brown bark flaking off olive and fresh cream layers,
// a thin shadow along the edge of each plate, fine grain, lichen and grime.
// The colour map and a normal map built from the same height field.
function barkMaps() {
  const S = 512, G = 12, r = makeRng(5);
  // Periodic lattices for the jittered points and the value noise.
  const pts = new Float32Array(G * G * 2), age = new Float32Array(G * G);
  for (let i = 0; i < G * G; i++) { pts[i * 2] = 0.12 + r() * 0.76; pts[i * 2 + 1] = 0.12 + r() * 0.76; age[i] = r(); }
  const N = 64, lat = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) lat[i] = r();
  const sm = (t) => t * t * (3 - 2 * t);
  // Value noise wrapping every `per` lattice units (per divides N).
  const noise = (x, y, per, o = 0) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = sm(x - x0), fy = sm(y - y0);
    const L = (i, j) => lat[((((j % per) + per) % per + o * 7) % N) * N + ((((i % per) + per) % per + o * 13) % N)];
    const a = L(x0, y0), b = L(x0 + 1, y0), c = L(x0, y0 + 1), d = L(x0 + 1, y0 + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
  // Three layers: old grey-brown plates over most of the trunk, olive bark
  // under them, fresh cream where a plate has just fallen. Neighbouring
  // cells of the same layer merge into larger, irregular patches; only a
  // change of layer draws an edge (the lip of the older plate shades the
  // younger bark). Warm tones: the blue skylight in the shade greens them.
  const pal = [
    [[230, 214, 178], [220, 204, 168], [236, 222, 190]],
    [[186, 172, 140], [176, 164, 134], [194, 180, 148]],
    [[184, 170, 152], [172, 160, 144], [194, 180, 162], [164, 154, 140]],
  ];
  const layer = (a) => (a < 0.17 ? 0 : a < 0.45 ? 1 : 2);
  const col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = px / S, v = py / S;
      // Warp the domain so the plate edges wander like a jigsaw.
      const wx = noise(u * 16, v * 16, 16, 1) - 0.5 + 0.5 * (noise(u * 32, v * 32, 32, 2) - 0.5);
      const wy = noise(u * 16, v * 16, 16, 5) - 0.5 + 0.5 * (noise(u * 32, v * 32, 32, 7) - 0.5);
      const gx = u * G + wx * 0.9, gy = v * G + wy * 0.9;
      const cx = Math.floor(gx), cy = Math.floor(gy);
      let f1 = 9, f2 = 9, id = 0, id2 = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const ii = ((cx + i) % G + G) % G, jj = ((cy + j) % G + G) % G, k = jj * G + ii;
          const dx = cx + i + pts[k * 2] - gx, dy = cy + j + pts[k * 2 + 1] - gy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < f1) { f2 = f1; id2 = id; f1 = d; id = k; } else if (d < f2) { f2 = d; id2 = k; }
        }
      }
      const a = age[id], L = layer(a), L2 = layer(age[id2]), e = f2 - f1;
      const tones = pal[L], c = tones[Math.floor(age[(id * 7) % (G * G)] * tones.length)];
      const fine = noise(u * 64, v * 64, 64, 3) * 0.6 + noise(u * 48 + 9.1, v * 48, 48, 4) * 0.4;
      const big = noise(u * 4, v * 4, 4, 6);
      const lichen = Math.max(0, big - 0.62) * 2.6;
      // The younger side of a layer change sits in the older plate's shadow.
      const lip = L2 > L ? Math.min(1, e / 0.07) : 1;
      const k = (0.76 + 0.24 * lip) * (0.92 + 0.16 * fine) * (0.95 + 0.1 * big);
      const o = (py * S + px) * 4;
      col[o] = c[0] * k * (1 - lichen * 0.1);
      col[o + 1] = c[1] * k;
      col[o + 2] = c[2] * k * (1 - lichen * 0.16);
      col[o + 3] = 255;
      // Older layers stand proud, with a soft rounded lip.
      const edge = L2 !== L ? Math.min(1, e / 0.05) : 1;
      hgt[py * S + px] = L * 0.35 - (L2 > L ? (1 - Math.min(1, e / 0.04)) * 0.15 : 0) + (L2 < L ? (edge - 1) * 0.2 : 0) + fine * 0.12;
    }
  }
  return barkTextures(col, hgt, S);
}

// A bark tile's colour map, and its normal map from the height field.
function barkTextures(col, hgt, S, slope = 1.6) {
  const nrm = new Uint8ClampedArray(S * S * 4), H = (x, y) => hgt[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * slope, dy = (H(x, y + 1) - H(x, y - 1)) * slope;
      const l = Math.hypot(dx, dy, 1), o = (y * S + x) * 4;
      // Canvas rows run down, uv.y runs up the trunk: flip the y slope.
      nrm[o] = (-dx / l * 0.5 + 0.5) * 255; nrm[o + 1] = (dy / l * 0.5 + 0.5) * 255; nrm[o + 2] = (1 / l * 0.5 + 0.5) * 255; nrm[o + 3] = 255;
    }
  }
  const tex = (data, srgb) => {
    const c = canvas(S, S);
    c.getContext('2d').putImageData(new ImageData(data, S, S), 0, 0);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return t;
  };
  return { map: tex(col, true), normalMap: tex(nrm, false) };
}

// Periodic value noise over a 64 x 64 lattice (wrapping every `per` units).
function periodicNoise(seed) {
  const N = 64, r = makeRng(seed), lat = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) lat[i] = r();
  const sm = (t) => t * t * (3 - 2 * t);
  return (x, y, per, o = 0) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = sm(x - x0), fy = sm(y - y0);
    const L = (i, j) => lat[((((j % per) + per) % per + o * 7) % N) * N + ((((i % per) + per) % per + o * 13) % N)];
    const a = L(x0, y0), b = L(x0 + 1, y0), c = L(x0, y0 + 1), d = L(x0 + 1, y0 + 1);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  };
}

// Furrowed bark (limes, oaks, chestnuts, ashes, maples), a seamless 2 x 2 m
// tile: long narrow ridges, a few centimetres wide, splitting and joining
// round deep dark fissures (a Voronoi stretched up the trunk), rough on top,
// grey-brown, lichen in patches. Each genus tints it (instance colour).
function furrowedBarkMaps() {
  const S = 512, GX = 40, GY = 4, AN = 7, r = makeRng(17), noise = periodicNoise(23);
  const pts = new Float32Array(GX * GY * 2), shade = new Float32Array(GX * GY);
  for (let i = 0; i < GX * GY; i++) { pts[i * 2] = 0.12 + r() * 0.76; pts[i * 2 + 1] = 0.12 + r() * 0.76; shade[i] = r(); }
  const col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
  const sx = GX / GY / AN, TOP = [150, 140, 126], DEEP = [66, 58, 50], LICHEN = [150, 158, 128];
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = px / S, v = py / S;
      const gx = u * GX + (noise(u * 8, v * 8, 8, 1) - 0.5) * 0.8, gy = v * GY + (noise(u * 8, v * 8, 8, 2) - 0.5) * 0.5;
      const cx = Math.floor(gx), cy = Math.floor(gy);
      let f1 = 9, f2 = 9, id = 0;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const ii = ((cx + i) % GX + GX) % GX, jj = ((cy + j) % GY + GY) % GY, k = jj * GX + ii;
          const dx = cx + i + pts[k * 2] - gx, dy = (cy + j + pts[k * 2 + 1] - gy) * sx;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < f1) { f2 = f1; f1 = d; id = k; } else if (d < f2) f2 = d;
        }
      }
      const ridge = Math.min(1, Math.max(0, (f2 - f1 - 0.02) / 0.85));
      const fine = noise(u * 64, v * 64, 64, 5) * 0.6 + noise(u * 48 + 9.1, v * 48, 48, 6) * 0.4;
      const rough = noise(u * 96, v * 32, 32, 11), big = noise(u * 4, v * 4, 4, 7);
      const h = Math.sqrt(ridge) * (0.7 + 0.3 * rough);
      const k = (0.9 + 0.15 * shade[id]) * (0.88 + 0.2 * fine) * (0.93 + 0.14 * big);
      const lichen = Math.max(0, big - 0.6) * 2.2 * h * 0.35;
      const o = (py * S + px) * 4;
      for (let c = 0; c < 3; c++) col[o + c] = (DEEP[c] * (1 - h) + TOP[c] * k * h) * (1 - lichen) + LICHEN[c] * lichen;
      col[o + 3] = 255;
      hgt[py * S + px] = h * 0.9 + fine * 0.1;
    }
  }
  return barkTextures(col, hgt, S, 2.2);
}

// Smooth bark (cherries, beeches, hornbeams), the same tile: faint bands
// round the trunk, darker streaks running down, and for the cherries the
// horizontal lenticels. Neutral grey-brown, tinted per genus.
function smoothBarkMaps() {
  const S = 512, noise = periodicNoise(31), base = [150, 136, 126], lc = [176, 160, 140];
  const col = new Uint8ClampedArray(S * S * 4), hgt = new Float32Array(S * S);
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const u = px / S, v = py / S;
      const band = noise(u * 2, v * 20, 2, 8), streak = noise(u * 80, v * 24, 80, 12);
      const fine = noise(u * 64, v * 64, 64, 5);
      const len = noise(u * 40, v * 240, 40, 10) > 0.86 ? 1 : 0;
      const k = (0.8 + 0.35 * band) * (0.92 + 0.14 * streak) * (0.95 + 0.1 * fine);
      const o = (py * S + px) * 4;
      for (let c = 0; c < 3; c++) col[o + c] = len ? lc[c] * (0.9 + 0.2 * fine) : base[c] * k;
      col[o + 3] = 255;
      hgt[py * S + px] = band * 0.15 + streak * 0.1 + len * 0.25;
    }
  }
  return barkTextures(col, hgt, S, 1.2);
}

function branch(x0, y0, z0, x1, y1, z1, r0, r1, seg = 7) {
  const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1);
  g.translate(0, len / 2, 0);
  const dir = new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize();
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
  g.translate(x0, y0, z0);
  // Bark runs along the limb, about as long as one turn of the texture.
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len * 1.6);
  return g;
}

// One tree: the clumps of its crown first, then limbs that reach them.
// A plane tree of the quais: a clean trunk to 4 m, three or four limbs
// spreading up and out, a broad crown of separate clumps with sky between.
function treeShape(seed) {
  const r = makeRng(seed);
  const clumps = [];
  const nL = 3 + Math.floor(r() * 2);
  const limbs = [];
  for (let k = 0; k < nL; k++) {
    const a = (k / nL) * Math.PI * 2 + r() * 0.7;
    const h0 = 3.2 + k * 0.35 + r() * 0.3;
    limbs.push({ a, h0, fork: [Math.cos(a) * (0.7 + r() * 0.5), h0 + 1.2 + r() * 0.8, Math.sin(a) * (0.7 + r() * 0.5)] });
  }
  for (const L of limbs) {
    const n = 2 + Math.floor(r() * 2);
    for (let k = 0; k < n; k++) {
      const a = L.a + (r() - 0.5) * 1.2, d = 2.2 + r() * 2.0;
      clumps.push({ c: new THREE.Vector3(Math.cos(a) * d, 7.0 + r() * 3.2, Math.sin(a) * d), R: 1.6 + r() * 0.9, from: L.fork });
    }
  }
  clumps.push({ c: new THREE.Vector3((r() - 0.5) * 1.2, 10.4 + r() * 1.0, (r() - 0.5) * 1.2), R: 1.9, from: [0.1, 4.6, 0] });
  // An inner layer: the crown reads as one mass from below, not a ring of
  // separate balls round a hollow.
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + r(), d = 1.0 + r() * 0.8;
    clumps.push({ c: new THREE.Vector3(Math.cos(a) * d, 7.8 + r() * 1.6, Math.sin(a) * d), R: 1.5 + r() * 0.4, from: limbs[k % nL].fork, inner: true });
  }
  return { limbs, clumps, r };
}

// (far: the same tree for beyond FAR_AT metres, render/chunker.js: four
// sides to the limbs, no twigs, no end caps; the same random draws, so the
// limbs stand where the near ones do)
function trunkGeometry(shape, far = false) {
  const { limbs, clumps, r } = shape;
  const parts = [];
  const limb = (x0, y0, z0, x1, y1, z1, r0, r1, seg) => {
    const g = far ? new THREE.CylinderGeometry(r1, r0, 1, 4, 1, true) : null;
    if (!far) return branch(x0, y0, z0, x1, y1, z1, r0, r1, seg);
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    g.scale(1, len, 1);
    g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0).normalize()));
    g.translate(x0, y0, z0);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len * 1.6);
    return g;
  };
  // As thick as Lyon's street trees: their girth at 1.3 m is about 0.078
  // times their height (median of 3,600 trees of the Métropole inventory),
  // 0.94 m for this 12 m model.
  const trunk = far ? new THREE.CylinderGeometry(0.11, 0.165, 4.6, 6, 2, true) : new THREE.CylinderGeometry(0.11, 0.165, 4.6, 12, 6);
  const pos = trunk.attributes.position, uv = trunk.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) + 2.3;
    const flare = y < 0.6 ? 1 + (0.6 - y) * 0.7 : 1;
    const bulge = 1 + 0.06 * Math.sin(y * 2.1 + pos.getX(i) * 9);
    pos.setXYZ(i, pos.getX(i) * flare * bulge + y * 0.025, y, pos.getZ(i) * flare * bulge);
    uv.setY(i, uv.getY(i) * 5.4);
  }
  trunk.computeVertexNormals();
  // Vertex colour: rain splash and soil darken the foot of the trunk, with
  // a greener (mossy) side.
  const vc = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), g = Math.min(1, Math.max(0, y / 1.4)), foot = 0.74 + 0.26 * g * g * (3 - 2 * g);
    const moss = Math.max(0, pos.getZ(i)) / 0.17 * (1 - g) * 0.06;
    vc[i * 3] = foot * (1 - moss); vc[i * 3 + 1] = foot; vc[i * 3 + 2] = foot * (1 - moss * 1.6);
  }
  trunk.setAttribute('color', new THREE.BufferAttribute(vc, 3));
  parts.push(trunk);
  for (const L of limbs) parts.push(limb(Math.cos(L.a) * 0.04 + 0.09, L.h0, Math.sin(L.a) * 0.04, ...L.fork, 0.095, 0.07, 8));
  for (const C of clumps) {
    const f = C.from;
    const mid = [(f[0] + C.c.x) / 2 + (r() - 0.5) * 0.6, (f[1] + C.c.y) / 2 + 0.3, (f[2] + C.c.z) / 2 + (r() - 0.5) * 0.6];
    parts.push(limb(...f, ...mid, 0.07, 0.05, 7));
    parts.push(limb(...mid, C.c.x * 0.92, C.c.y - 0.4, C.c.z * 0.92, 0.05, 0.025, 7));
    for (let k = 0; k < 3; k++) {
      const a = r() * Math.PI * 2, y = (r() - 0.3) * C.R * 0.6;
      if (!far) parts.push(branch(C.c.x * 0.92, C.c.y - 0.4, C.c.z * 0.92, C.c.x + Math.cos(a) * C.R * 0.55, C.c.y + y, C.c.z + Math.sin(a) * C.R * 0.55, 0.025, 0.012, 5));
    }
  }
  for (const p of parts) if (!p.attributes.color) p.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.attributes.position.count * 3).fill(1), 3));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
}

// Crown: leaf cards in each clump, biased to its outer shell. The normals
// point out of the crown, so it lights like a soft volume, and their LENGTH
// carries how deep in the crown the card sits (the shader turns it into
// ambient occlusion; plain geometries keep unit normals and full light).
function foliageGeometry(shape, perClump = 21, grow = 1) {
  const { clumps, r } = shape;
  const positions = [], normals = [], uvs = [];
  const q = new THREE.Quaternion(), e = new THREE.Euler();
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  const v = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (const C of clumps) centre.add(C.c);
  centre.divideScalar(clumps.length);
  let maxD = 0;
  for (const C of clumps) maxD = Math.max(maxD, C.c.distanceTo(centre) + C.R);
  const yMin = Math.min(...clumps.map((C) => C.c.y - C.R)), yMax = Math.max(...clumps.map((C) => C.c.y + C.R));
  for (const C of clumps) {
    const nC = C.inner ? Math.round(perClump * 0.6) : perClump;
    for (let k = 0; k < nC; k++) {
      let d;
      do { d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (d.lengthSq() > 1 || d.lengthSq() < 0.05);
      d.normalize().multiplyScalar(0.5 + 0.5 * Math.pow(r(), 0.5));
      const p = new THREE.Vector3(C.c.x + d.x * C.R, C.c.y + d.y * C.R * 0.8, C.c.z + d.z * C.R);
      const out = p.clone().sub(centre).normalize();
      const n = d.clone().normalize().multiplyScalar(0.55).add(out.multiplyScalar(0.45));
      n.y = n.y * 0.8 + 0.25;
      n.normalize();
      const outer = p.distanceTo(centre) / maxD;
      const up = (p.y - yMin) / (yMax - yMin);
      const ao = Math.min(1, (0.5 + 0.5 * Math.pow(outer, 1.3)) * (0.78 + 0.22 * up) + 0.08);
      n.multiplyScalar(ao);
      const s = (1.6 + r() * 1.2) * grow;
      e.set(r() * Math.PI, r() * Math.PI, r() * Math.PI);
      q.setFromEuler(e);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [cx, cy, u, w] = corners[i];
        v.set(cx * s, cy * s, 0).applyQuaternion(q).add(p);
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(u, w);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

// The winter crown: the twig cards stand on the ends of the crown's
// branches, their foot near the hub of each clump (where trunkGeometry's
// branches reach) and their sprays rising outward, each turned a random
// way about its own axis, so the crown reads as brooms of shoots, not as
// asterisks floating round the limbs. Normals as in foliageGeometry.
function twigGeometry(shape, seed, perClump = 18, grow = 1) {
  const { clumps } = shape, r = makeRng(seed);
  const positions = [], normals = [], uvs = [];
  const corners = [[-0.5, 0, 0, 0], [0.5, 0, 1, 0], [0.5, 1, 1, 1], [-0.5, 1, 0, 1]];
  const v = new THREE.Vector3(), side = new THREE.Vector3(), any = new THREE.Vector3();
  const centre = new THREE.Vector3();
  for (const C of clumps) centre.add(C.c);
  centre.divideScalar(clumps.length);
  let maxD = 0;
  for (const C of clumps) maxD = Math.max(maxD, C.c.distanceTo(centre) + C.R);
  const yMin = Math.min(...clumps.map((C) => C.c.y - C.R)), yMax = Math.max(...clumps.map((C) => C.c.y + C.R));
  for (const C of clumps) {
    const hub = new THREE.Vector3(C.c.x * 0.92, C.c.y - 0.4, C.c.z * 0.92);
    const nC = C.inner ? Math.round(perClump * 0.6) : perClump;
    for (let k = 0; k < nC; k++) {
      let d;
      do { d = new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1); } while (d.lengthSq() > 1 || d.lengthSq() < 0.05);
      d.normalize();
      d.y = d.y * 0.7 + 0.45;
      d.normalize();
      const s = (1.3 + r() * 0.9) * grow;
      const base = hub.clone().addScaledVector(d, C.R * (0.1 + 0.4 * r()));
      const p = base.clone().addScaledVector(d, s * 0.5);
      any.set(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1);
      side.crossVectors(d, any).normalize();
      const out = p.clone().sub(centre).normalize();
      const n = d.clone().multiplyScalar(0.55).add(out.multiplyScalar(0.45));
      n.y = n.y * 0.8 + 0.25;
      n.normalize();
      const outer = Math.min(1, p.distanceTo(centre) / maxD);
      const up = Math.min(1, Math.max(0, (p.y - yMin) / (yMax - yMin)));
      n.multiplyScalar(Math.min(1, (0.5 + 0.5 * Math.pow(outer, 1.3)) * (0.78 + 0.22 * up) + 0.08));
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [cx, cy, u, w] = corners[i];
        v.copy(base).addScaledVector(side, cx * s).addScaledVector(d, cy * s);
        positions.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        uvs.push(u, w);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeBoundingSphere();
  return g;
}

// Which bark a genus wears (treeKit().trunkMats), and its tint.
const SMOOTH = new Set(['Prunus', 'Fagus', 'Carpinus', 'Betula', 'Malus', 'Pyrus', 'Sorbus']);
const BARK_TINT = {
  Tilia: [1.0, 0.96, 0.9], Quercus: [0.94, 0.92, 0.9], Aesculus: [1.02, 0.95, 0.88], Fraxinus: [1.12, 1.1, 1.04], Acer: [1.05, 1.0, 0.94],
  Prunus: [0.74, 0.52, 0.46], Fagus: [1.12, 1.12, 1.14], Carpinus: [1.05, 1.05, 1.06], Betula: [1.6, 1.6, 1.58],
};
export function barkOf(genus) {
  if (!genus || genus === 'Platanus') return { bark: 0, tint: null };
  return { bark: SMOOTH.has(genus) ? 2 : 1, tint: BARK_TINT[genus] || [1, 1, 1] };
}

// The wind of the street (systems/wind.js), in a tree's vertex shader
// (crown and the limbs under it): this tree's gust (the same puffs as the
// game's, rolling downwind across the trees), the tree bent downwind above
// the fork as the square of it, swinging a little about that. hh: height
// above the fork (model metres), ip: the tree's foot. Leaves wU (m/s).
const WIND_BEND = `
        float wXi = ip.x * uWindD.x + ip.z * uWindD.y, wEt = -ip.x * uWindD.y + ip.z * uWindD.x;
        float wG = 0.55 * sin(0.06981 * wXi + 0.021 * wEt - uWindPh.x) + 0.3 * sin(0.16982 * wXi - 0.085 * wEt + 1.7 - uWindPh.y)
          + 0.15 * sin(0.36960 * wXi + 0.12 * wEt + 4.1 - uWindPh.z);
        float wU = uWindD.z * max(0.2, 1.0 + uWindD.w * (wG > 0.0 ? 2.2 : 1.3) * wG);
        float wBend = 0.0022 * wU * wU * (1.0 + 0.16 * sin(uWind * 2.4 + ip.x * 0.37 + ip.z * 0.29)) * hh * hh / 64.0;
        mat3 wIm = mat3(instanceMatrix);
        transformed += (transpose(wIm) * vec3(uWindD.x, 0.0, uWindD.y)) * wBend
          / vec3(dot(wIm[0], wIm[0]), dot(wIm[1], wIm[1]), dot(wIm[2], wIm[2]));
`;

let KIT = null;
const withFar = (g, far) => { g.userData.far = far; return g; };

export function treeKit() {
  if (KIT) return KIT;
  const wind = { value: 0 };
  // Leaves and, in winter, bare twigs: the same cards and shader; only the
  // leaves glow when the sun is behind them (uLeafGlow).
  const foliageMat = new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.78, metalness: 0 });
  // (Alpha to coverage: on the multisampled target a twig finer than a
  // pixel covers a share of its samples instead of breaking into dots;
  // the shadows keep a plain cut.)
  const twigMat = new THREE.MeshStandardMaterial({ map: twigTexture(), alphaTest: 0.45, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
  const cardShader = (glow) => (shader) => {
    shader.uniforms.uWind = wind;
    shader.uniforms.uWindD = WIND_FX.uWindD;
    shader.uniforms.uWindPh = WIND_FX.uWindPh;
    shader.uniforms.uLeafGlow = { value: glow };
    shader.uniforms.uSnowTree = SNOW_FX.uSnowTree;
    shader.vertexShader = 'uniform float uWind;\nuniform vec4 uWindD;\nuniform vec3 uWindPh;\nvarying float vLeafAO;\n' + shader.vertexShader
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vLeafAO = clamp(length(normal), 0.0, 1.0);')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float hh = max(0.0, position.y - 4.0);
        vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
        ${WIND_BEND}
        float wFl = clamp(0.3 + wU / 6.0, 0.3, 2.5);
        transformed.x += sin(uWind * 1.3 + ip.x * 0.21 + position.y * 0.7) * 0.03 * hh * wFl;
        transformed.z += cos(uWind * 1.1 + ip.z * 0.23 + position.x * 0.6) * 0.026 * hh * wFl;
        transformed.y += sin(uWind * 2.3 + position.x * 2.0 + ip.z) * 0.018 * hh * wFl;
      #endif`);
    shader.fragmentShader = 'uniform float uLeafGlow;\nuniform float uSnowTree;\nvarying float vLeafAO;\n' + shader.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      diffuseColor.rgb *= vLeafAO;
      // Snow caught on the twigs and the leaves (systems/snow.js): a white
      // lace, thicker on the outer cards (more open to the sky).
      if (uSnowTree > 0.0) {
        float snh = fract(sin(dot(floor(vMapUv * 23.0), vec2(12.9898, 78.233))) * 43758.5453);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.8, 0.84) * (0.6 + 0.4 * vLeafAO), uSnowTree * (0.25 + 0.45 * snh) * (0.5 + 0.5 * vLeafAO));
      }`)
      // A card seen edge-on smears its leaves into long streaks: it fades
      // out (its true facing comes from the screen-space derivatives).
      .replace('#include <alphatest_fragment>', `{
        vec3 cardN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
        diffuseColor.a *= smoothstep(0.1, 0.4, abs(dot(cardN, normalize(vViewPosition))));
      }
      #ifdef ALPHA_TO_COVERAGE
        // (twigs: a card turned nearly edge-on fades out entirely, it would
        // mirror the sky at grazing angles)
        diffuseColor.a *= smoothstep(0.25, 0.55, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));
        // (and the lace is denser: coverage counts each sample, not the pixel)
        diffuseColor.a = min(1.0, diffuseColor.a * 2.2);
        if (diffuseColor.a < 0.03) discard;
      #else
        #include <alphatest_fragment>
      #endif`)
      // Bark twigs are dull: no sky mirrored in them.
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
      #ifdef ALPHA_TO_COVERAGE
        reflectedLight.indirectSpecular *= 0.0;
        reflectedLight.directSpecular *= 0.3;
      #endif`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      #if NUM_DIR_LIGHTS > 0
        // Leaves glow when the sun is behind them.
        {
          vec3 toCam = normalize(vViewPosition);
          float back = pow(clamp(dot(-toCam, directionalLights[0].direction), 0.0, 1.0), 4.0);
          totalEmissiveRadiance += diffuseColor.rgb * directionalLights[0].color * back * 0.45 * uLeafGlow * (0.4 + 0.6 * vLeafAO);
        }
      #endif`);
  };
  foliageMat.onBeforeCompile = cardShader(1);
  twigMat.onBeforeCompile = cardShader(0);
  foliageMat.customProgramCacheKey = twigMat.customProgramCacheKey = () => 'plane-leaves';
  // The barks: 0 plane tree (the default), 1 furrowed, 2 smooth (barkOf).
  const trunkMats = [barkMaps(), furrowedBarkMaps(), smoothBarkMaps()].map((bark, i) =>
    new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(1.2, 1.2), roughness: i === 2 ? 0.7 : 0.88, vertexColors: true }));
  // (the limbs go with the crown in the wind; the trunk below the fork stands)
  for (const m of trunkMats) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = wind; shader.uniforms.uWindD = WIND_FX.uWindD; shader.uniforms.uWindPh = WIND_FX.uWindPh;
      shader.vertexShader = 'uniform float uWind;\nuniform vec4 uWindD;\nuniform vec3 uWindPh;\n' + shader.vertexShader
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float hh = max(0.0, position.y - 4.0);
          if (hh > 0.0) {
            vec3 ip = vec3(instanceMatrix[3][0], 0.0, instanceMatrix[3][2]);
            ${WIND_BEND}
          }
        #endif`);
    };
    m.customProgramCacheKey = () => 'tree-bark-wind';
    // (snow along the tops of the limbs: systems/snow.js)
    snowOn(m, 'uSnowTree * 5.0', 'tree');
  }
  const seeds = [101, 202, 303], shapes = seeds.map((sd) => treeShape(sd));
  // (each trunk with its far version, drawn beyond some distance: chunker.js)
  const trunkGeos = shapes.map((sh) => trunkGeometry(sh));
  trunkGeos.forEach((g, i) => { g.userData.far = trunkGeometry(treeShape(seeds[i]), true); });
  KIT = {
    wind,
    // Trunk i goes with crown i: the limbs reach into the clumps.
    trunkGeos,
    // (and each crown too: beyond FAR_AT m, a third of the cards, half as
    // large again, the same cover in a few pixels)
    foliageGeos: shapes.map((sh) => withFar(foliageGeometry(sh), foliageGeometry(sh, 8, 1.5))),
    twigGeos: shapes.map((sh, i) => withFar(twigGeometry(sh, 707 + i), twigGeometry(sh, 707 + i, 7, 1.5))),
    trunkMats,
    foliageMat,
    twigMat,
  };
  return KIT;
}
