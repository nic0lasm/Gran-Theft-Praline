// Gooseneck lamps ("cols de cygne") over the names of the traditional
// fronts: a thin iron arm rises from the cornice, curls out over the
// pavement and holds a small shade that looks back down at the fascia. By
// day only the ironwork; from dusk the shades glow and wash the name and
// the stone round it with warm light.
//
// The arms and shades go into the shopfronts' frames; the glow is one
// Points draw (illuminations.js) and the wash one additive mesh.

import * as THREE from 'three';
import { box, frameOf, lin, makeCanvas } from './frontKit.js';
import { points, pointsMaterial } from './illuminations.js';
import { hashString, makeRng } from '../util.js';

const WARM = [1.0, 0.8, 0.52];
const IRON = ['#1c1d1d', '#1c1d1d', '#23262a', '#2b241d'];
const litHour = (h) => h >= 15 || h < 1 || (h >= 6 && h < 8.5);

// A tube from a to b in the front's (u, v, d) frame, its axis in the v-d
// plane, radius r0 at a and r1 at b; the outside only.
function tube(acc, F, a, b, r0, r1, col, sides = 6) {
  const A = F.P(...a), B = F.P(...b);
  const ax = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = Math.hypot(...ax);
  for (let i = 0; i < 3; i++) ax[i] /= l;
  const e1 = F.T;
  const e2 = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
  const dir = (k) => {
    const t = (k / sides) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
    return [e1[0] * c + e2[0] * s, e1[1] * c + e2[1] * s, e1[2] * c + e2[2] * s];
  };
  for (let k = 0; k < sides; k++) {
    const d0 = dir(k), d1 = dir(k + 1), dm = dir(k + 0.5);
    const at = (P, d, r) => [P[0] + d[0] * r, P[1] + d[1] * r, P[2] + d[2] * r];
    acc.quad([at(A, d0, r0), at(A, d1, r0), at(B, d1, r1), at(B, d0, r1)], dm, [[0, 0], [0.1, 0], [0.1, l], [0, l]], col);
  }
}

function washTexture() {
  // Brightest just under the shade, spreading and fading as it falls; nothing
  // at the quad's edges.
  const N = 64, c = makeCanvas(N, N), g = c.getContext('2d'), img = g.createImageData(N, N);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = (i + 0.5) / N, v = (j + 0.5) / N;
      const spread = 0.16 + 0.22 * v;
      const ix = Math.exp(-(((u - 0.5) / spread) ** 2));
      const iy = ss(0, 0.12, v) * Math.exp(-(((v - 0.12) / 0.6) ** 2));
      const e = ss(0, 0.1, u) * ss(0, 0.1, 1 - u) * ss(0, 0.08, 1 - v);
      const k = Math.round(255 * ix * iy * e), o = (j * N + i) * 4;
      img.data[o] = img.data[o + 1] = img.data[o + 2] = k; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// plates: the street plates (entrances.js), kept clear of.
export function addShopLamps(frames, fronts, plates) {
  const glowPos = [], glowCol = [], glowSeed = [];
  const wash = { p: [], uv: [] };
  let n = 0;
  for (const f of fronts) {
    if (f.own || !f.fasc) continue;
    const wood = f.style === 'bois';
    const rng = makeRng(hashString('col-de-cygne' + f.n + f.x.toFixed(1)));
    if (rng() > (wood ? 0.7 : 0.45)) continue;
    const F = frameOf(f), { u0, u1, v0, v1, d } = f.fasc, [vb, db] = f.fasc.base;
    const k = Math.max(1, Math.min(4, Math.round((u1 - u0) / 1.7)));
    const col = f.L.gilt && rng() < 0.4 ? lin('#6b5530') : lin(IRON[Math.floor(rng() * IRON.length)]);
    for (let i = 0; i < k; i++) {
      const u = u0 + ((i + 0.5) * (u1 - u0)) / k;
      const x = f.x + F.T[0] * u, z = f.z + F.T[2] * u;
      if (plates.some((p) => p.nx * f.nx + p.nz * f.nz > 0.9 && Math.hypot(p.x - x, p.z - z) < 2.0)) continue;
      // The arm: up off the cornice (or the stone band), out, over.
      const path = [[vb, db], [vb + 0.1, db + 0.04], [vb + 0.18, db + 0.17], [vb + 0.19, db + 0.32], [vb + 0.15, db + 0.42]];
      if (!wood) box(frames, F, u - 0.035, u + 0.035, vb - 0.06, vb + 0.02, db, db + 0.015, col);
      for (let j = 0; j + 1 < path.length; j++) tube(frames, F, [u, ...path[j]], [u, ...path[j + 1]], 0.011, 0.011, col, 5);
      // The shade, looking back down at the name.
      const A = [vb + 0.15, db + 0.42], T = [(v0 + v1) / 2 + 0.1, d];
      let dv = T[0] - A[0], dd = T[1] - A[1];
      const l = Math.hypot(dv, dd); dv /= l; dd /= l;
      const B = [A[0] + dv * 0.15, A[1] + dd * 0.15];
      tube(frames, F, [u, A[0] - dv * 0.02, A[1] - dd * 0.02], [u, ...B], 0.025, 0.07, col, 8);
      const g = F.P(u, B[0] + dv * 0.01, B[1] + dd * 0.01);
      glowPos.push(...g); glowCol.push(...WARM); glowSeed.push(rng());
      // Its light on the fascia.
      const a = Math.max(u0 - 0.3, u - 0.9), b = Math.min(u1 + 0.3, u + 0.9), y0 = v0 - 0.25, y1 = v1 + 0.12, dw = d + 0.004;
      const q = [F.P(a, y0, dw), F.P(b, y0, dw), F.P(b, y1, dw), F.P(a, y1, dw)];
      const ua = 0.5 + (a - u) / 1.8, ub = 0.5 + (b - u) / 1.8;
      for (const m of [0, 1, 2, 0, 2, 3]) { wash.p.push(...q[m]); wash.uv.push([ua, ub, ub, ua][m], [0, 0, 1, 1][m]); }
      n++;
    }
  }
  const group = new THREE.Group();
  group.name = 'shopLamps';
  const glowMat = pointsMaterial(0.2, 0, 0, 0.7);
  const glow = points(glowPos, glowCol, glowSeed, glowMat);
  glow.visible = false;
  group.add(glow);
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wash.p, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(wash.uv, 2));
  const washMat = new THREE.MeshBasicMaterial({
    map: washTexture(), color: new THREE.Color(...WARM), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: true, fog: false,
  });
  const washMesh = new THREE.Mesh(wg, washMat);
  washMesh.visible = false;
  washMesh.renderOrder = 4;
  washMesh.userData.noBatch = true;
  washMesh.userData.noAO = true;
  group.add(washMesh);
  return {
    group, lamps: n,
    update(hour, night, time) {
      const k = litHour(hour) ? Math.min(1, night * 1.6) : 0;
      glow.visible = washMesh.visible = k > 0.02;
      if (!glow.visible) return;
      glowMat.uniforms.uK.value = k;
      glowMat.uniforms.uTime.value = time;
      washMat.color.setRGB(WARM[0] * 0.42 * k, WARM[1] * 0.42 * k, WARM[2] * 0.42 * k);
    },
  };
}
