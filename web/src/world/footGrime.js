// The foot of the street walls of the slice in the street's dirt: the rain
// splashes back off the pavement, the dust and the dogs do the rest, a
// darker band on the last half metre of stone, uneven and streaked, over the
// bare wall and the stone piers of the shops. One transparent strip, one
// small texture, drawn over the stone without writing depth.

import * as THREE from 'three';
import { T } from './grid.js';
import { makeCanvas } from './frontKit.js';
import { makeRng } from '../util.js';

const H = 0.75, TEX_M = 4; // strip height; metres of wall per texture repeat

function grimeTexture() {
  const W = 512, HP = 96, c = makeCanvas(W, HP), g = c.getContext('2d'), rng = makeRng(4711);
  // Smooth periodic noise along the wall.
  const wave = (n, amp) => {
    const v = Array.from({ length: n }, () => rng());
    return (x) => { const t = (x / W) * n, i = Math.floor(t), f = t - i, s = f * f * (3 - 2 * f); return amp * (v[i % n] * (1 - s) + v[(i + 1) % n] * s); };
  };
  const hN = [wave(5, 0.5), wave(16, 0.3), wave(61, 0.2)], aN = [wave(7, 0.55), wave(29, 0.3), wave(113, 0.15)];
  // Drips: thin streaks reaching higher here and there.
  const drips = new Float32Array(W);
  for (let k = 0; k < 28; k++) {
    const x0 = Math.floor(rng() * W), w = 1 + Math.floor(rng() * 3), up = 0.15 + rng() * 0.35;
    for (let x = x0; x < x0 + w; x++) drips[x % W] = Math.max(drips[x % W], up);
  }
  const img = g.createImageData(W, HP), d = img.data;
  for (let x = 0; x < W; x++) {
    const hh = 0.32 + 0.5 * hN.reduce((s, f) => s + f(x), 0); // how high the splash reaches (share of the strip)
    const a0 = 0.42 + 0.5 * aN.reduce((s, f) => s + f(x), 0);
    for (let y = 0; y < HP; y++) {
      const t = 1 - y / (HP - 1); // height in the strip, 0 at the pavement
      let a = t < hh ? a0 * Math.pow(1 - t / hh, 1.1) : 0;
      const top = hh + drips[x];
      if (drips[x] && t < top) a = Math.max(a, 0.24 * (1 - t / top));
      if (t < 0.05) a += 0.3 * (1 - t / 0.05); // the contact line
      a += (rng() - 0.5) * 0.05 * (a > 0.02);
      const i = (y * W + x) * 4;
      d[i] = 58; d[i + 1] = 52; d[i + 2] = 45; d[i + 3] = Math.max(0, Math.min(255, Math.round(a * 255)));
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// walls: world.reliefWalls(); fronts: the shopfronts (their stone piers get
// the band too); doors: the buildings' doors ({x, z, nx, nz, dw}).
export function buildFootGrime(world, walls, fronts, doors) {
  const g = world.grid, dr = world.distRoad;
  const pos = [], nor = [], uv = [];
  const strip = (x0, z0, nx, nz, u0, u1, d) => {
    if (u1 - u0 < 0.05) return;
    const tx = nz, tz = -nx;
    const P = (u, y) => [x0 + tx * u + nx * d, y, z0 + tz * u + nz * d];
    const a = P(u0, 0), b = P(u1, 0), c = P(u1, H), e = P(u0, H);
    // Texture abscissa from the world position, so the pieces line up.
    const s0 = (a[0] * tx + a[2] * tz) / TEX_M, s1 = (b[0] * tx + b[2] * tz) / TEX_M;
    for (const [p, q] of [[a, [s0, 0]], [b, [s1, 0]], [c, [s1, 1]], [a, [s0, 0]], [c, [s1, 1]], [e, [s0, 1]]]) {
      pos.push(...p); nor.push(nx, 0, nz); uv.push(...q);
    }
  };
  const street = (x, z, nx, nz) => {
    const mx = x + nx * 1.5, mz = z + nz * 1.5;
    if (g.type(mx, mz) === T.BUILD) return false;
    const ix = g.ix(mx), iz = g.iz(mz);
    return g.inside(ix, iz) && dr[iz * g.w + ix] < 14;
  };
  // The bare wall: each street run, less the shops and the door openings.
  const covers = [...fronts.map((f) => ({ x: f.x, z: f.z, nx: f.nx, nz: f.nz, w: f.w })), ...doors.map((d) => ({ x: d.x, z: d.z, nx: d.nx, nz: d.nz, w: d.dw }))];
  // (by 16 m cells: thousands of walls, each looking only at the covers
  // along its own run, in the list's order)
  const cells = new Map();
  let reach = 0.5;
  covers.forEach((o, i) => {
    reach = Math.max(reach, o.w / 2 + 0.5);
    const k = Math.floor(o.x / 16) * 65536 + Math.floor(o.z / 16);
    const l = cells.get(k);
    if (l) l.push(i); else cells.set(k, [i]);
  });
  const along = (w, S, L) => {
    const tx = w.nz, tz = -w.nx, xs = [w.x0 + tx * (S - reach), w.x0 + tx * (L + reach)], zs = [w.z0 + tz * (S - reach), w.z0 + tz * (L + reach)];
    const out = [];
    for (let a = Math.floor((Math.min(...xs) - 1) / 16); a <= Math.floor((Math.max(...xs) + 1) / 16); a++) {
      for (let b = Math.floor((Math.min(...zs) - 1) / 16); b <= Math.floor((Math.max(...zs) + 1) / 16); b++) { const l = cells.get(a * 65536 + b); if (l) for (const i of l) out.push(i); }
    }
    return out.sort((p, q) => p - q).map((i) => covers[i]);
  };
  for (const w of walls) {
    if (!w.info.glb) continue;
    const tx = w.nz, tz = -w.nx, L = w.segs[w.segs.length - 1].s1, S = w.segs[0].s0;
    const cut = [];
    for (const o of along(w, S, L)) {
      if (o.nx * w.nx + o.nz * w.nz < 0.99) continue;
      const dx = o.x - w.x0, dz = o.z - w.z0;
      if (Math.abs(dx * w.nx + dz * w.nz) > 0.4) continue;
      const ou = dx * tx + dz * tz;
      cut.push([ou - o.w / 2, ou + o.w / 2]);
    }
    // Where the wall looks onto a street (in 0.25 m steps), less the cuts.
    let pieces = [], a = null;
    for (let s = S; s < L - 1e-6; s += 0.25) {
      const c = (s + Math.min(L, s + 0.25)) / 2, ok = street(w.x0 + tx * c, w.z0 + tz * c, w.nx, w.nz);
      if (ok && a === null) a = s;
      if (!ok && a !== null) { pieces.push([a, s]); a = null; }
    }
    if (a !== null) pieces.push([a, L]);
    for (const [p, q] of cut) pieces = pieces.flatMap(([u, v]) => (q <= u || p >= v ? [[u, v]] : [[u, p], [q, v]].filter(([x, y]) => y - x > 0.05)));
    for (const [u, v] of pieces) strip(w.x0, w.z0, w.nx, w.nz, u, v, 0.006);
  }
  // The stone piers of the shops (the wooden fronts have their plinths).
  for (const f of fronts) {
    if (f.style === 'bois' || !f.pier || !street(f.x, f.z, f.nx, f.nz)) continue;
    const h = f.w / 2;
    strip(f.x, f.z, f.nx, f.nz, -h, -h + f.pier, f.dFront + 0.004);
    strip(f.x, f.z, f.nx, f.nz, h - f.pier, h, f.dFront + 0.004);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({
    map: grimeTexture(), transparent: true, depthWrite: false, roughness: 0.95, metalness: 0,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'footGrime';
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
