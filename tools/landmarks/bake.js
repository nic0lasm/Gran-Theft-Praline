// Rebuilds a landmark from the photomesh as a clean textured mesh.
//
// The photomesh tiles around the building are photographed square on from
// its four sides and from above (orthographic views: colour, and depth along
// the view). Each view becomes a heightfield on a regular grid (median
// filtered, which irons out most of the melted look of the photomesh), and
// each part of the surface is kept in the view that sees it most squarely
// (among the views where it is not hidden),
// so every face carries the sharpest picture of it. The pieces are
// simplified (meshoptimizer, absolute error) and written as one GLB: one
// mesh and one JPEG picture per view. Texture coordinates are an affine
// function of the position (orthographic projection), so simplification
// never distorts the picture.
//
// Driven by bake.cjs; see README.md.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';

const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const loader = new GLTFLoader();

// The photomesh tiles in the scene: those of `urls`, loading the missing
// ones and dropping the others.
const loaded = new Map();
export async function loadTiles(urls) {
  const want = new Set(urls);
  for (const [u, o] of loaded) {
    if (want.has(u)) continue;
    scene.remove(o);
    // (an ImageBitmap keeps its memory until closed: past some sixty
    // blocks the page runs out of blob memory otherwise)
    o.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.map?.source?.data?.close?.(); m.material.map?.dispose(); m.material.dispose(); } });
    loaded.delete(u);
  }
  await Promise.all(urls.filter((u) => !loaded.has(u)).map(async (u) => {
    const g = await loader.loadAsync(u);
    g.scene.traverse((m) => {
      if (!m.isMesh) return;
      m.material.side = THREE.DoubleSide;
      if (m.material.map) m.material.map.anisotropy = 8;
    });
    scene.add(g.scene);
    loaded.set(u, g.scene);
  }));
}

// Depth along the view, packed in 24 bits over [near, far]; white = nothing.
const depthMat = new THREE.ShaderMaterial({
  uniforms: { near: { value: 0 }, far: { value: 1 } },
  side: THREE.DoubleSide,
  vertexShader: 'varying float vz; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vz = -mv.z; gl_Position = projectionMatrix * mv; }',
  fragmentShader: 'uniform float near; uniform float far; varying float vz; void main(){ float d = clamp((vz - near) / (far - near), 0.0, 1.0) * 16777214.0; float r = floor(d / 65536.0); float g = floor((d - r * 65536.0) / 256.0); float b = d - r * 65536.0 - g * 256.0; gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0); }',
});

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

// The five views of a landmark (see landmarks.json for the fields).
function views(L) {
  const [cx, cz] = L.centre;
  const nl = Math.hypot(L.north[0], L.north[1]);
  const N = v3(L.north[0] / nl, 0, L.north[1] / nl);
  const E = v3(-N.z, 0, N.x);
  const [he, hn] = L.half;
  const [y0, y1] = L.height;
  const D = 40;
  const out = [];
  for (const [name, d, half, across] of [['S', N, hn, he], ['N', N.clone().negate(), hn, he], ['W', E, he, hn], ['E', E.clone().negate(), he, hn]]) {
    const plane = v3(cx, (y0 + y1) / 2, cz).addScaledVector(d, -half);
    const w = 2 * (across + L.margin), h = y1 - y0;
    out.push({ name, fwd: d.clone(), up: v3(0, 1, 0), origin: plane.clone().addScaledVector(d, -D), w, h,
      near: D - L.front, far: D + L.back, pw: Math.round(w / L.px), ph: Math.round(h / L.px), side: true });
  }
  const top = y1 + 10, w = 2 * (he + L.margin), h = 2 * (hn + L.margin);
  out.push({ name: 'T', fwd: v3(0, -1, 0), up: N.clone(), origin: v3(cx, top, cz), w, h,
    near: 1, far: top - y0 + 1, pw: Math.round(w / L.pxTop), ph: Math.round(h / L.pxTop), side: false });
  for (const v of out) v.right = new THREE.Vector3().crossVectors(v.fwd, v.up).normalize();
  return { views: out, N, E };
}

export function camera(v) {
  const c = new THREE.OrthographicCamera(-v.w / 2, v.w / 2, v.h / 2, -v.h / 2, v.near, v.far);
  c.position.copy(v.origin);
  c.up.copy(v.up);
  c.lookAt(v.origin.clone().add(v.fwd));
  c.updateProjectionMatrix();
  c.updateMatrixWorld();
  return c;
}

// Colour picture of a view (canvas, top row first) and depth in metres
// along the view (Float32Array, top row first, NaN = nothing).
export function shoot(v) {
  const cam = camera(v);
  renderer.setSize(v.pw, v.ph, false);
  scene.overrideMaterial = null;
  scene.background = new THREE.Color(0, 0, 0);
  renderer.setRenderTarget(null);
  renderer.render(scene, cam);
  const canvas = document.createElement('canvas');
  canvas.width = v.pw; canvas.height = v.ph;
  canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
  const rt = new THREE.WebGLRenderTarget(v.pw, v.ph);
  depthMat.uniforms.near.value = v.near;
  depthMat.uniforms.far.value = v.far;
  scene.overrideMaterial = depthMat;
  scene.background = new THREE.Color(1, 1, 1);
  renderer.setRenderTarget(rt);
  renderer.render(scene, cam);
  const px = new Uint8Array(v.pw * v.ph * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, v.pw, v.ph, px);
  renderer.setRenderTarget(null);
  rt.dispose();
  scene.overrideMaterial = null;
  const depth = new Float32Array(v.pw * v.ph);
  for (let j = 0; j < v.ph; j++) {
    const src = (v.ph - 1 - j) * v.pw; // readPixels rows start at the bottom
    for (let i = 0; i < v.pw; i++) {
      const k = (src + i) * 4;
      const p = px[k] * 65536 + px[k + 1] * 256 + px[k + 2];
      depth[j * v.pw + i] = p >= 16777200 ? NaN : v.near + (p / 16777214) * (v.far - v.near);
    }
  }
  return { canvas, depth };
}

// Gives the picture the colour balance and brightness of `ref` (a median
// colour, sRGB 0-255), in linear light: a shaded side becomes stone in
// daylight like the sunlit one, so the game's own light can play on it.
export function balance(canvas, depth, ref, chroma = 1) {
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const srgb = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const med = [0, 1, 2].map((ch) => {
    const vals = [];
    for (let k = 0; k < depth.length; k += 7) if (!Number.isNaN(depth[k])) vals.push(d[k * 4 + ch]);
    vals.sort((a, b) => a - b);
    return vals[vals.length >> 1] || 1;
  });
  // chroma 1: each channel to the reference (a shaded side loses its blue
  // cast); 0: brightness only (the stone keeps its own colour).
  const gL0 = (0.2126 * lin(ref[0]) + 0.7152 * lin(ref[1]) + 0.0722 * lin(ref[2])) / Math.max(0.2126 * lin(med[0]) + 0.7152 * lin(med[1]) + 0.0722 * lin(med[2]), 1e-4);
  const gain = med.map((m, ch) => gL0 * ((lin(ref[ch]) / Math.max(lin(m), 1e-4)) / gL0) ** chroma);
  // Patches of the side that were in the sun when photographed would come
  // out burnt and yellow at that gain: above the median they are brought
  // down (logarithmically) and lifted with a neutral gain.
  const W = [0.2126, 0.7152, 0.0722];
  const lumOf = (r, g, b) => W[0] * r + W[1] * g + W[2] * b;
  const Lm = Math.max(lumOf(lin(med[0]), lin(med[1]), lin(med[2])), 1e-4);
  const gL = lumOf(lin(ref[0]), lin(ref[1]), lin(ref[2])) / Lm;
  const LIN = Float32Array.from({ length: 256 }, (_, c) => lin(c));
  for (let k = 0; k < d.length; k += 4) {
    const r = LIN[d[k]], g = LIN[d[k + 1]], b = LIN[d[k + 2]], L = lumOf(r, g, b);
    let f = 1, t = 0;
    if (L > Lm) {
      const x = Math.log(L / Lm);
      f = (Lm * (1 + 0.5 * x)) / L;
      t = Math.min(1, x / Math.log(3));
    }
    const c = [r, g, b];
    for (let ch = 0; ch < 3; ch++) d[k + ch] = srgb(Math.min(1, c[ch] * f * (gain[ch] * (1 - t) + gL * t)));
  }
  ctx.putImageData(img, 0, 0);
  return { med, gain };
}

export function median(a) {
  a.sort((x, y) => x - y);
  return a[a.length >> 1];
}

// Does view o see point p, on a surface it keeps (its filtered heightfield
// there is within 0.5 m of p and is not a skirt seen edge on)?
const rel = new THREE.Vector3();
export function sees(o, shot, p) {
  const { grid, good, s, nx, ny } = shot.g;
  rel.subVectors(p, o.origin);
  const i = Math.floor((rel.dot(o.right) + o.w / 2) / (o.w / o.pw) / s);
  const j = Math.floor((o.h / 2 - rel.dot(o.up)) / (o.h / o.ph) / s);
  if (i < 0 || j < 0 || i >= nx || j >= ny || !good[j * nx + i]) return false;
  return Math.abs(rel.dot(o.fwd) - grid[j * nx + i]) < 0.5;
}

// Heightfield of one view on a regular grid.
export function heightfield(L, v, shot) {
  const s = Math.max(1, Math.round(L.step / (v.w / v.pw)));
  const nx = Math.floor(v.pw / s), ny = Math.floor(v.ph / s);
  const pxw = v.w / v.pw, pxh = v.h / v.ph;
  // Block medians, then a median over the grid (radius L.smooth on the
  // sides, where the photomesh walls wobble, 1 from above).
  const raw = new Float32Array(nx * ny).fill(NaN);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const vals = [];
    for (let b = 0; b < s; b++) for (let a = 0; a < s; a++) {
      const z = shot.depth[(j * s + b) * v.pw + i * s + a];
      if (!Number.isNaN(z)) vals.push(z);
    }
    if (vals.length * 2 > s * s) raw[j * nx + i] = median(vals);
  }
  const grid = new Float32Array(nx * ny).fill(NaN);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (Number.isNaN(raw[j * nx + i])) continue;
    const vals = [];
    const rad = v.side ? L.smooth : 1;
    for (let b = -rad; b <= rad; b++) for (let a = -rad; a <= rad; a++) {
      const ii = i + a, jj = j + b;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const z = raw[jj * nx + ii];
      if (!Number.isNaN(z)) vals.push(z);
    }
    grid[j * nx + i] = median(vals);
  }
  // The photomesh walls undulate by a decimetre or so, which the game's sun
  // turns into blobs: whatever lies within L.planeTol of the broad surface
  // (a separable median over L.planeR cells each way) is laid on it, so
  // walls come out flat and only real reliefs (window reveals, cornices,
  // balconies, buttresses) stand out of them.
  if (v.side && L.planeTol > 0) {
    const R = L.planeR, tmp = new Float32Array(nx * ny).fill(NaN), base = new Float32Array(nx * ny).fill(NaN);
    const vals = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (Number.isNaN(grid[j * nx + i])) continue;
      vals.length = 0;
      for (let a = Math.max(0, i - R); a <= Math.min(nx - 1, i + R); a++) { const z = grid[j * nx + a]; if (!Number.isNaN(z)) vals.push(z); }
      tmp[j * nx + i] = median(vals);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (Number.isNaN(tmp[j * nx + i])) continue;
      vals.length = 0;
      for (let b = Math.max(0, j - R); b <= Math.min(ny - 1, j + R); b++) { const z = tmp[b * nx + i]; if (!Number.isNaN(z)) vals.push(z); }
      base[j * nx + i] = median(vals);
    }
    // Smoothly: half the tolerance and below lies flat, the rest eases out.
    for (let k = 0; k < nx * ny; k++) {
      const d = grid[k] - base[k], t = Math.min(1, Math.max(0, (Math.abs(d) - L.planeTol / 2) / (L.planeTol / 2)));
      if (!Number.isNaN(d)) grid[k] = base[k] + d * t * t * (3 - 2 * t);
    }
  }
  // Side views that stop at L.minY (the top of the game's own ground floor):
  // below L.minY + L.footLift each column comes down from the last wall above
  // it to the game's wall line (v.wallD, the depth of the street wall of the
  // view), so awnings, signs, trees and people in front of the shops do not
  // turn into a sheet at the cut, and the photographed front meets the
  // game's ground floor on a level edge whether it stands in front of it or
  // behind it (a front set back more than 2 m just goes straight down).
  if (v.side && L.minY != null) {
    const lift = L.minY + (L.footLift ?? 0.4);
    for (let i = 0; i < nx; i++) {
      let z = NaN;
      for (let j = 0; j < ny; j++) {
        const k = j * nx + i, y = v.origin.y + v.h / 2 - (j * s + s / 2) * pxh;
        if (y >= lift) { if (!Number.isNaN(grid[k])) z = grid[k]; } else if (!Number.isNaN(z)) grid[k] = v.wallD != null && Math.abs(z - v.wallD) < 2 ? v.wallD : z;
      }
    }
    // That ledge is painted with the stone just above it (the brighter half
    // of a patch 0.3 m high and 0.5 m wide), not with the signs, awnings and
    // shop glass the picture has there, which it would stretch.
    const ctx = shot.canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, v.pw, v.ph), d = img.data;
    const yPix = (y) => Math.max(0, Math.min(v.ph - 1, Math.round((v.origin.y + v.h / 2 - y) / pxh)));
    const a0 = yPix(lift + 0.5), a1 = yPix(lift + 0.2), b0 = yPix(lift + 0.1), half = Math.max(1, Math.round(0.25 / pxw));
    const col = new Float32Array(v.pw * 3), ok = new Uint8Array(v.pw);
    for (let x = 0; x < v.pw; x++) {
      const px = [];
      for (let y = a0; y <= a1; y++) for (let xx = Math.max(0, x - half); xx <= Math.min(v.pw - 1, x + half); xx += 2) {
        const k = y * v.pw + xx;
        if (Number.isNaN(shot.depth[k])) continue;
        px.push([d[k * 4], d[k * 4 + 1], d[k * 4 + 2]]);
      }
      if (px.length < 4) continue;
      const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      px.sort((p, q) => lum(p) - lum(q));
      const top = px.slice(px.length >> 1);
      for (let ch = 0; ch < 3; ch++) col[x * 3 + ch] = top.reduce((sum, c) => sum + c[ch], 0) / top.length;
      ok[x] = 1;
    }
    for (let x = 0; x < v.pw; x++) {
      if (!ok[x]) continue;
      for (let y = b0; y < v.ph; y++) for (let ch = 0; ch < 3; ch++) d[(y * v.pw + x) * 4 + ch] = col[x * 3 + ch];
    }
    ctx.putImageData(img, 0, 0);
  }
  // The ground floor is where the photomesh melts most (shop glass, people,
  // cars) and where the player looks closest: below L.flat each column is
  // reduced to two layers, the front face of its piers and one recess.
  if (v.side && L.flat > 0) {
    const rowY = (j) => v.origin.y + v.h / 2 - (j * s + s / 2) * pxh;
    const ctx = shot.canvas.getContext('2d');
    const img = ctx.getImageData(0, 0, v.pw, v.ph);
    const yPix = (y) => Math.round((v.origin.y + v.h / 2 - y) / pxh);
    for (let i = 0; i < nx; i++) {
      const col = [];
      for (let j = 0; j < ny; j++) {
        const y = rowY(j), z = grid[j * nx + i];
        if (y < L.flat && y > L.ground + 0.3 && !Number.isNaN(z)) col.push(z);
      }
      if (col.length < 4) continue;
      col.sort((p, q) => p - q);
      const plane = col[Math.floor(col.length * 0.15)];
      for (let j = 0; j < ny; j++) {
        const k = j * nx + i, z = grid[k];
        if (rowY(j) >= L.flat || Number.isNaN(z)) continue;
        const r = z - plane;
        grid[k] = r < 0.35 ? plane : plane + Math.min(L.recess, Math.round(r / 0.25) * 0.25);
      }
      // Holes left by what stood in front (cars, people, kiosks) and the
      // foot of the wall down below the pavement: wall at the pier face,
      // painted with the stone just above.
      for (let j = 0; j < ny; j++) {
        const y = rowY(j), k = j * nx + i;
        if (y < L.flat && y > L.ground - 0.5 && Number.isNaN(grid[k])) grid[k] = plane;
      }
      const d = img.data;
      for (let x = i * s; x < (i + 1) * s; x++) {
        let last = -1;
        for (let yy = Math.max(0, yPix(L.flat + 1)); yy < Math.min(v.ph, yPix(L.ground - 0.6)); yy++) {
          const k = yy * v.pw + x;
          if (!Number.isNaN(shot.depth[k])) last = k;
          else if (last >= 0) for (let ch = 0; ch < 4; ch++) d[k * 4 + ch] = d[last * 4 + ch];
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  // Cells this view keeps as a surface: in each direction at least one
  // neighbour close in depth (not the middle of a skirt).
  const lat = s * (v.w / v.pw) * 1.2;
  const near = (k, k2) => Math.abs(grid[k] - grid[k2]) <= lat;
  const good = new Uint8Array(nx * ny);
  for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const k = j * nx + i;
    if (Number.isNaN(grid[k])) continue;
    good[k] = (near(k, k - 1) || near(k, k + 1)) && (near(k, k - nx) || near(k, k + nx)) ? 1 : 0;
  }
  return { grid, good, s, nx, ny };
}

// The triangles of one view, cut to what that view sees best.
export function piece(L, v, shot, all, shots, keep, inside) {
  const mid = new THREE.Vector3();
  const { grid, s, nx, ny } = shot.g;
  const pxw = v.w / v.pw, pxh = v.h / v.ph;
  const pos = new Float32Array(nx * ny * 3), uv = new Float32Array(nx * ny * 2);
  const P = new THREE.Vector3();
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, cx = (i * s + s / 2), cy = (j * s + s / 2);
    P.copy(v.origin).addScaledVector(v.right, -v.w / 2 + cx * pxw).addScaledVector(v.up, v.h / 2 - cy * pxh).addScaledVector(v.fwd, Number.isNaN(grid[k]) ? 0 : grid[k]);
    // (L.minY: the side views stop there, on a level edge)
    if (v.side && L.minY != null && P.y < L.minY) P.y = L.minY;
    pos[k * 3] = P.x; pos[k * 3 + 1] = P.y; pos[k * 3 + 2] = P.z;
    uv[k * 2] = cx / v.pw; uv[k * 2 + 1] = cy / v.ph;
  }
  const lateral = s * pxw;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const index = [];
  const tri = (i0, i1, i2) => {
    const z0 = grid[i0], z1 = grid[i1], z2 = grid[i2];
    if (Number.isNaN(z0) || Number.isNaN(z1) || Number.isNaN(z2)) return;
    a.fromArray(pos, i0 * 3); b.fromArray(pos, i1 * 3); c.fromArray(pos, i2 * 3);
    const ymax = Math.max(a.y, b.y, c.y), ymin = Math.min(a.y, b.y, c.y);
    if (!v.side && ymax < L.ground + 0.2) return; // the pavement is the game's
    if (v.side && L.minY != null && ymax <= L.minY + 1e-3) return; // below: the game's ground floor
    if (!v.side && ymin < L.topMinY) return; // from above: roofs only
    if (![a, b, c].some((p) => keep(p.x, p.z, p.y))) return;
    const jump = Math.max(z0, z1, z2) - Math.min(z0, z1, z2);
    if (jump > L.maxJump) return; // a silhouette, not a surface
    e1.subVectors(b, a); e2.subVectors(c, a);
    n.crossVectors(e1, e2).normalize();
    if (n.dot(v.fwd) > 0) n.negate();
    if (v.side && n.y > 0.6 && ymax < L.ground + 2) return; // pavement, kerbs and steps: the game's
    // A skirt (the side of a projection, seen edge on) stays only where no
    // other view sees that surface: it fills what every view hides, but its
    // picture is stretched.
    const skirt = jump > 1.2 * lateral;
    // (L.topSkirts: from above, no skirt steeper than that ratio of rise to
    // run, the walls; the side views, reaching deep enough (`back`), see the
    // walls of the courtyards. Mansard roofs stay.)
    if (!v.side && L.topSkirts != null && jump > L.topSkirts * lateral) return;
    const mine = -n.dot(v.fwd);
    if (!skirt && mine <= 0.05) return;
    mid.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    // Low down, a skirt standing out of the footprint is a lamp post or a
    // tree seen edge on, not a wall (higher up: the underside of a cornice).
    if (skirt && mid.y < L.clutterY && !inside(mid.x, mid.z)) return;
    // Left to a view that faces it better, if that view does see it and
    // keeps it (from above, only the roofs).
    for (let w = 0; w < all.length; w++) {
      const o = all[w];
      if (o === v || -n.dot(o.fwd) <= mine + L.overlap) continue;
      if (!o.side && mid.y < L.topMinY) continue;
      if (sees(o, shots[w], mid)) return;
    }
    index.push(i0, i1, i2);
  };
  for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const k = j * nx + i;
    // (top-left, bottom-left, top-right) and (top-right, bottom-left, bottom-right) face the camera
    tri(k, k + nx, k + 1);
    tri(k + 1, k + nx, k + nx + 1);
  }
  // Simplify within the error allowed, keeping the cut edges where they are.
  let idx = new Uint32Array(index);
  const before = idx.length / 3;
  if (idx.length) [idx] = MeshoptSimplifier.simplify(idx, pos, 3, 0, L.error, ['ErrorAbsolute', 'LockBorder']);
  // Keep only the vertices still in use.
  const remap = new Int32Array(nx * ny).fill(-1);
  let count = 0;
  for (const i of idx) if (remap[i] < 0) remap[i] = count++;
  const p2 = new Float32Array(count * 3), u2 = new Float32Array(count * 2);
  for (let i = 0; i < nx * ny; i++) {
    const r = remap[i];
    if (r < 0) continue;
    p2.set(pos.subarray(i * 3, i * 3 + 3), r * 3);
    u2.set(uv.subarray(i * 2, i * 2 + 2), r * 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p2, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(u2, 2));
  geo.setIndex(new THREE.BufferAttribute(idx.map((i) => remap[i]), 1));
  geo.computeVertexNormals();
  return { geo, before, after: idx.length / 3 };
}

window.bake = async (L, tiles) => {
  await MeshoptSimplifier.ready;
  await loadTiles(tiles);
  const { views: vs, N, E } = views(L);
  const [cx, cz] = L.centre, [he, hn] = L.half, m = L.keep;
  // Within the building's footprint (when given: its ring, else its
  // rectangle) or less than L.keep from it: the houses built against a
  // church stay the game's own.
  const ring = L.footprint;
  const inRing = (x, z) => {
    let c = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i], [bx, bz] = ring[j];
      if ((az > z) !== (bz > z) && x < ax + ((z - az) * (bx - ax)) / (bz - az)) c = !c;
    }
    return c;
  };
  const nearRing = (x, z, mm) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[j], [bx, bz] = ring[i], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez || 1;
      const u = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2));
      if (Math.hypot(x - ax - u * ex, z - az - u * ez) < mm) return true;
    }
    return false;
  };
  // L.reach {W: 4}: on that side the walls may stand up to that far out of
  // the ring (a front whose upper floors and porch overhang the ground plan).
  const inward = { W: E, E: E.clone().negate(), N: N.clone().negate(), S: N };
  const reach = Object.entries(L.reach || {});
  const reached = (x, z) => reach.some(([side, d]) => {
    for (let t = 0.5; t <= d; t += 0.5) if (inRing(x + inward[side].x * t, z + inward[side].z * t)) return true;
    return false;
  });
  // Within mm of the footprint (ring and reach, or the rectangle).
  const within = (mm) => (ring
    ? (x, z) => inRing(x, z) || reached(x, z) || (mm > 0 && nearRing(x, z, mm))
    : (x, z) => {
      const dx = x - cx, dz = z - cz;
      return Math.abs(dx * E.x + dz * E.z) <= he + mm && Math.abs(dx * N.x + dz * N.z) <= hn + mm;
    });
  // Up to L.keep out for cornices and balconies; near the ground only the
  // footprint itself, give or take a plinth: what stands in front of the
  // walls there (lamp posts, trees, kiosks, awnings) is the street's. An
  // OSM ring is only good to a metre or so, so it keeps its margin.
  const keepHigh = within(m), keepLow = within(ring ? m : 0.3);
  const keep = (x, z, y) => (y < L.clutterY ? keepLow(x, z) : keepHigh(x, z));
  const inside = within(0);
  const shots = vs.map((v) => shoot(v));
  // The sunlit side sets the colour of the stone for all sides.
  const sunny = L.reference || 'S';
  const refShot = shots[vs.findIndex((v) => v.name === sunny)];
  const medOf = (shot) => [0, 1, 2].map((ch) => {
    const d = shot.canvas.getContext('2d').getImageData(0, 0, shot.canvas.width, shot.canvas.height).data, vals = [];
    for (let k = 0; k < shot.depth.length; k += 7) if (!Number.isNaN(shot.depth[k])) vals.push(d[k * 4 + ch]);
    vals.sort((p, q) => p - q);
    return vals[vals.length >> 1];
  });
  const target = medOf(refShot);
  const report = { target, views: [] };
  const root = new THREE.Group();
  root.name = L.id;
  const bals = vs.map((v, i) => (v.side && v.name !== sunny ? balance(shots[i].canvas, shots[i].depth, target) : null));
  for (let i = 0; i < vs.length; i++) shots[i].g = heightfield(L, vs[i], shots[i]);
  for (let i = 0; i < vs.length; i++) {
    const v = vs[i], shot = shots[i], bal = bals[i];
    const { geo, before, after } = piece(L, v, shot, vs, shots, keep, inside);
    const tex = new THREE.CanvasTexture(shot.canvas);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.userData.mimeType = 'image/jpeg';
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, metalness: 0 });
    mat.name = `${L.id}-${v.name}`;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `${L.id}-${v.name}`;
    root.add(mesh);
    report.views.push({ view: v.name, px: [v.pw, v.ph], tris: [before, after], gain: bal && bal.gain.map((g) => +g.toFixed(2)) });
  }
  const glb = await new GLTFExporter().parseAsync(root, { binary: true });
  const bytes = new Uint8Array(glb);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const previews = {};
  for (let i = 0; i < vs.length; i++) previews[vs[i].name] = shots[i].canvas.toDataURL('image/jpeg', 0.85);
  return { glb: btoa(bin), report, previews };
};

window.ready = true;
