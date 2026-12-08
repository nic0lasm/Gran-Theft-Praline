// The real steps of the Croix-Rousse slopes (tools/city/web_steps.py, from
// the Métropole's road survey): the montées and passages climb in flights of
// stone steps where the relief (relief.js) only draws a smooth ramp. Each
// step is a stone block over the ramp: its tread level at the ramp's height
// under its upper edge, its riser down into the ramp below. The game still
// walks the ramp (its feet sink a few centimetres into a tread at most).
//
// The blocks are given in the bent world: each vertex is lowered by the
// relief under it, so that the bend (relief.js) lays it back level.
import * as THREE from 'three';
import data from './steps.json';
import { reliefAt } from './relief.js';

export function buildSteps(scene) {
  const P = data.pts, N = data.n, T = data.top;
  if (!N.length) return null;
  const pos = [], nor = [], col = [];
  const put = (x, y, z, nx, ny, nz, c) => {
    pos.push(x, y - reliefAt(x, z), z); nor.push(nx, ny, nz); col.push(c, c, c * 0.97);
  };
  // a triangle facing along (nx, ny, nz), whichever order its corners come in
  const tri = (A, B, C, nx, ny, nz, c) => {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    const d = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
    for (const V of d >= 0 ? [A, B, C] : [A, C, B]) put(V[0], V[1], V[2], nx, ny, nz, c);
  };
  let o = 0;
  for (let s = 0; s < N.length; s++) {
    const n = N[s];
    const xs = [], zs = [];
    for (let k = 0; k < n; k++) { xs.push(P[o + 2 * k]); zs.push(P[o + 2 * k + 1]); }
    o += 2 * n;
    const top = T[s] / 100 + 0.015;
    let low = Infinity, cx = 0, cz = 0;
    for (let k = 0; k < n; k++) { low = Math.min(low, reliefAt(xs[k], zs[k])); cx += xs[k] / n; cz += zs[k] / n; }
    low -= 0.25;
    // a little worn: each block its own shade of the stone
    const c = 0.86 + 0.14 * (((s * 2654435761) >>> 0) % 1000) / 1000;
    for (let k = 1; k < n - 1; k++) tri([xs[0], top, zs[0]], [xs[k], top, zs[k]], [xs[k + 1], top, zs[k + 1]], 0, 1, 0, c);
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      const ex = xs[j] - xs[k], ez = zs[j] - zs[k], l = Math.hypot(ex, ez) || 1;
      let nx = ez / l, nz = -ex / l;
      if (nx * ((xs[k] + xs[j]) / 2 - cx) + nz * ((zs[k] + zs[j]) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
      const cs = c * 0.9;
      tri([xs[k], top, zs[k]], [xs[j], top, zs[j]], [xs[j], low, zs[j]], nx, 0, nz, cs);
      tri([xs[k], top, zs[k]], [xs[j], low, zs[j]], [xs[k], low, zs[k]], nx, 0, nz, cs);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  const m = new THREE.MeshStandardMaterial({ color: 0xa39d92, roughness: 0.88, vertexColors: true });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'steps';
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.noBendCut = true; // (already laid for the bend)
  scene.add(mesh);
  return mesh;
}
