// The city round the playable Presqu'île, as it is: the real ground of the
// far banks and the hills (the Métropole's spot heights every 8 m), carried
// on further out by the shape of Fourvière and the Croix-Rousse; every far
// building raised from its surveyed roof (farCity.json, web_far.py), with
// the game's facades; Notre-Dame de Fourvière and the metal tower at their
// real places. Seen from the Presqu'île, it is the city round it.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeRng } from '../util.js';
import far from './farCity.json';
import { terrainAt } from './zone.js';
import { WATER_Y } from './riverScene.js';
import { reliefAt } from './relief.js';
import { farCovered } from './farMesh.js';

const TER = far.terrain;
const TX0 = TER.x0, TZ0 = TER.z0, TX1 = TER.x0 + (TER.nx - 1) * TER.step, TZ1 = TER.z0 + (TER.nz - 1) * TER.step;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Real places (game frame, from their Lambert-93 coordinates).
export const BASILICA = { x: -1016.1, z: 61.8 }, TOWER = { x: -1112.5, z: 26.3 };
// (their ground, from the photomesh: where it stands in for the guessed hill)
const BASILICA_Y = 122.5, TOWER_Y = 116.4;

// The ground beyond the survey: its edge carried out, rising west to the
// plateau of Fourvière and Saint-Just (~118 m above the Presqu'île) and
// north to the Croix-Rousse's (~80 m).
export function outerHeight(x, z) {
  const he = terrainAt(Math.min(TX1, Math.max(TX0, x)), Math.min(TZ1, Math.max(TZ0, z))) ?? 0;
  let h = he;
  if (x < TX0) {
    const plateau = 118 * (0.3 + 0.7 * smooth(-1500, -700, z));
    const w = smooth(0, 200, TX0 - x);
    h = Math.max(h, he + (plateau - he) * w);
  }
  if (z < TZ0) {
    const plateau = 80 * smooth(-1200, -700, x) * (1 - smooth(500, 900, x));
    h = Math.max(h, he + (plateau - he) * smooth(0, 180, TZ0 - z));
  }
  const n = Math.sin(x * 0.013) * Math.cos(z * 0.011) * 5 + Math.sin(x * 0.041 + z * 0.023) * 2;
  return h + n * smooth(0, 200, Math.max(TX0 - x, TZ0 - z, x - TX1, z - TZ1));
}

// How far the far ground comes down (metres, per vertex of the 8 m grid):
// the real height of the nearest playable vertex less the height the game
// draws it at (0 on the level land, the relief on the slopes: relief.js),
// fading out over SETTLE metres from it.
const SETTLE = 90;
function settleField(play, H, nx, nz) {
  const N = nx * nz, d = new Float32Array(N).fill(Infinity), val = new Float32Array(N);
  const queue = [];
  for (let v = 0; v < N; v++) {
    if (!play[v]) continue;
    const x = TX0 + (v % nx) * TER.step, z = TZ0 + Math.floor(v / nx) * TER.step;
    d[v] = 0; val[v] = Math.max(0, H[v] / 10 - reliefAt(x, z)); queue.push(v);
  }
  const step = TER.step, diag = step * Math.SQRT2;
  // (Dial-like relaxation by rounds: a few hundred metres, a dozen cells)
  for (let round = 0; round < 16 && queue.length; round++) {
    const next = [];
    for (const v of queue) {
      const i = v % nx, j = (v - i) / nx;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= nz) continue;
        const w = jj * nx + ii, nd = d[v] + (di && dj ? diag : step);
        if (nd < d[w] && nd < SETTLE) { d[w] = nd; val[w] = val[v]; next.push(w); }
      }
    }
    queue.length = 0;
    for (const w of next) queue.push(w);
  }
  const out = new Float32Array(N);
  for (let v = 0; v < N; v++) if (!play[v] && d[v] < SETTLE) out[v] = val[v] * smooth(SETTLE, 0, d[v]);
  return out;
}

function P(geo, x, y, z, ry = 0, rx = 0, rz = 0) {
  const g = (geo.index ? geo.toNonIndexed() : geo.clone());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
  return g;
}


function basilica(stone, roofMat, gold) {
  const geos = [], roofs = [], golds = [];
  // Nave and choir (long axis west-east), white stone.
  geos.push(P(new THREE.BoxGeometry(64, 26, 24), 0, 13, 0));
  geos.push(P(new THREE.CylinderGeometry(12, 12, 24, 16, 1, false, 0, Math.PI), -32, 12, 0, Math.PI / 2));
  roofs.push(P(new THREE.CylinderGeometry(0.1, 13.5, 10, 4, 1), 0, 31, 0, Math.PI / 4).applyMatrix4(new THREE.Matrix4().makeScale(2.4, 1, 0.92)));
  // The four octagonal towers with crenellated tops.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * 30, z = sz * 13;
      geos.push(P(new THREE.CylinderGeometry(4.6, 5, 46, 8), x, 23, z));
      geos.push(P(new THREE.CylinderGeometry(5.6, 5.6, 2, 8), x, 47, z));
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        geos.push(P(new THREE.BoxGeometry(1.4, 2.2, 1.4), x + Math.cos(a) * 5, 49, z + Math.sin(a) * 5));
      }
      roofs.push(P(new THREE.CylinderGeometry(0.5, 4.2, 5, 8), x, 50.5, z));
    }
  }
  // Facade (east) with its portico of columns and a pediment.
  geos.push(P(new THREE.BoxGeometry(4, 18, 22), 34, 9, 0));
  for (let k = 0; k < 4; k++) geos.push(P(new THREE.CylinderGeometry(0.9, 0.9, 12, 10), 37, 6, -7.5 + k * 5));
  geos.push(P(new THREE.BoxGeometry(3, 4, 24), 36, 20, 0));
  // The old chapel's bell tower crowned by the golden Virgin (north side).
  geos.push(P(new THREE.BoxGeometry(7, 34, 7), 10, 17, -22));
  roofs.push(P(new THREE.CylinderGeometry(1, 4.5, 6, 4), 10, 37, -22, Math.PI / 4));
  golds.push(P(new THREE.CylinderGeometry(0.4, 1.0, 4.5, 8), 10, 42, -22));
  golds.push(P(new THREE.SphereGeometry(0.6, 8, 6), 10, 44.8, -22));
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(mergeGeometries(geos), stone));
  grp.add(new THREE.Mesh(mergeGeometries(roofs), roofMat));
  grp.add(new THREE.Mesh(mergeGeometries(golds), gold));
  return grp;
}

// The "tour métallique": a slim lattice pyramid with an antenna.
function metalTower(mat) {
  const geos = [];
  const H = 86, B = 8;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const len = Math.hypot(H, B * 1.2);
    geos.push(P(new THREE.CylinderGeometry(0.35, 0.6, len, 5), sx * B / 2, H / 2, sz * B / 2, 0, -sz * Math.atan2(B / 2, H), sx * Math.atan2(B / 2, H)));
  }
  for (let y = 6; y < H; y += 7) {
    const w = B * (1 - y / H) + 0.6;
    geos.push(P(new THREE.BoxGeometry(w, 0.3, 0.3), 0, y, w / 2), P(new THREE.BoxGeometry(w, 0.3, 0.3), 0, y, -w / 2));
    geos.push(P(new THREE.BoxGeometry(0.3, 0.3, w), w / 2, y, 0), P(new THREE.BoxGeometry(0.3, 0.3, w), -w / 2, y, 0));
  }
  geos.push(P(new THREE.BoxGeometry(3.2, 3, 3.2), 0, 62, 0));
  geos.push(P(new THREE.CylinderGeometry(0.2, 0.35, 22, 5), 0, H + 10, 0));
  return new THREE.Mesh(mergeGeometries(geos), mat);
}


// Woods, gardens and built-up patches on the far ground.
const woods = (x, z) => Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.017) + Math.sin(x * 0.053 - z * 0.041) * 0.6 + Math.sin(z * 0.09 + x * 0.02) * 0.3;
const K_COL = [new THREE.Color(0x77736c), new THREE.Color(0x8a8276), new THREE.Color(0x52663c), new THREE.Color(0x3c4a44)];

export function buildFarCity(world, batch) {
  const scene = world.scene, rng = makeRng(99);
  const col = new THREE.Color();

  // ---- The surveyed ground (off the playable land) ----------------------
  const n = TER.nx, H = TER.h, K = TER.k;
  const pos = new Float32Array(n * TER.nz * 3), cols = new Float32Array(n * TER.nz * 3);
  const play = new Uint8Array(n * TER.nz);
  for (let j = 0; j < TER.nz; j++) {
    for (let i = 0; i < n; i++) {
      const v = j * n + i, x = TX0 + i * TER.step, z = TZ0 + j * TER.step;
      play[v] = world.isPlayLand(x, z) ? 1 : 0;
      let h = H[v] / 10;
      if (K[v] === 3) h = WATER_Y - 1.2;
      else h = Math.max(h, WATER_Y + 0.6);
      if (play[v]) h = reliefAt(x, z) - 0.6; // (under the street)
      pos[v * 3] = x; pos[v * 3 + 1] = h; pos[v * 3 + 2] = z;
      col.copy(K_COL[K[v]]);
      const w = woods(x, z);
      if (K[v] === 2) col.offsetHSL(0.01 * w, 0, 0.03 * w);
      else col.multiplyScalar(0.92 + 0.08 * w);
      cols[v * 3] = col.r; cols[v * 3 + 1] = col.g; cols[v * 3 + 2] = col.b;
    }
  }
  // The game's land is level: where it was raised (the foot of the slopes of
  // Fourvière and the Croix-Rousse, a few metres up), the ground round it
  // comes down by as much and climbs back to its real height over SETTLE
  // metres, and so do the far buildings on it: the slopes rise from the
  // game's streets instead of from a bank.
  const settle = settleField(play, H, n, TER.nz);
  for (let v = 0; v < play.length; v++) if (!play[v] && K[v] !== 3) pos[v * 3 + 1] = Math.max(WATER_Y + 0.6, pos[v * 3 + 1] - settle[v]);
  // The game draws every vertex raised by the relief under it (relief.js):
  // what stands at its own height is given less by as much.
  for (let v = 0; v < play.length; v++) pos[v * 3 + 1] -= reliefAt(pos[v * 3], pos[v * 3 + 2]);
  const settleAt = (x, z) => {
    const fx = Math.min(n - 1.001, Math.max(0, (x - TX0) / TER.step)), fz = Math.min(TER.nz - 1.001, Math.max(0, (z - TZ0) / TER.step));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, a = j * n + i;
    return (settle[a] * (1 - tx) + settle[a + 1] * tx) * (1 - tz) + (settle[a + n] * (1 - tx) + settle[a + n + 1] * tx) * tz;
  };
  const idx = [];
  for (let j = 0; j + 1 < TER.nz; j++) {
    for (let i = 0; i + 1 < n; i++) {
      const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
      if (play[a] && play[b] && play[c] && play[d]) continue;
      if (K[a] === 3 && K[b] === 3 && K[c] === 3 && K[d] === 3) continue;
      // (under the far photographs, farMesh.js: theirs)
      if (farCovered(pos[a * 3], pos[a * 3 + 2]) && farCovered(pos[d * 3], pos[d * 3 + 2])
        && farCovered(pos[b * 3], pos[b * 3 + 2]) && farCovered(pos[c * 3], pos[c * 3 + 2])) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  const tg = new THREE.BufferGeometry();
  tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  tg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  tg.setIndex(idx);
  tg.computeVertexNormals();
  const groundMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const ground = new THREE.Mesh(tg, groundMat);
  ground.receiveShadow = true;
  scene.add(ground);

  // ---- Further out: the hills -------------------------------------------
  const S = 40, ox0 = -2600, ox1 = 2000, oz0 = -2600, oz1 = 3400;
  const og = new THREE.PlaneGeometry(ox1 - ox0, oz1 - oz0, (ox1 - ox0) / S, (oz1 - oz0) / S);
  og.rotateX(-Math.PI / 2).translate((ox0 + ox1) / 2, 0, (oz0 + oz1) / 2);
  const op = og.attributes.position, oc = new Float32Array(op.count * 3);
  for (let i = 0; i < op.count; i++) {
    const x = op.getX(i), z = op.getZ(i);
    const inside = x > TX0 + S && x < TX1 - S && z > TZ0 + S && z < TZ1 - S;
    const h = outerHeight(x, z) - (inside || (x >= TX0 && x <= TX1 && z >= TZ0 && z <= TZ1) ? 1.5 : 0);
    op.setY(i, (inside ? -30 : h) - reliefAt(x, z));
    const w = woods(x, z), slope = Math.abs(outerHeight(x - 20, z) - outerHeight(x + 20, z)) / 40;
    const wood = Math.min(1, Math.max(0, w * 0.6 + slope * 1.4));
    col.setHSL(0.25 + w * 0.015, 0.3 + wood * 0.08, 0.13 + (1 - wood) * 0.07);
    if (w < -0.4) col.lerp(K_COL[1], 0.6);
    oc[i * 3] = col.r; oc[i * 3 + 1] = col.g; oc[i * 3 + 2] = col.b;
  }
  og.setAttribute('color', new THREE.BufferAttribute(oc, 3));
  og.computeVertexNormals();
  {
    // (under the far photographs, farMesh.js: theirs)
    const oi = og.index.array, keep = [];
    for (let k = 0; k < oi.length; k += 3) {
      if ([oi[k], oi[k + 1], oi[k + 2]].every((v) => farCovered(op.getX(v), op.getZ(v)))) continue;
      keep.push(oi[k], oi[k + 1], oi[k + 2]);
    }
    og.setIndex(keep);
  }
  const outer = new THREE.Mesh(og, groundMat);
  outer.receiveShadow = true;
  scene.add(outer);

  // ---- Trees on the slopes and in the far gardens ------------------------
  // (two crowns: the rounder one for the few trees within reach of the
  // streets one can walk, a 20-facet one for the thousands beyond, where a
  // crown is a few pixels: 320k triangles a frame down to under 100k)
  const crownGeo = (detail) => {
    const treeGeo = new THREE.IcosahedronGeometry(5, detail);
    const tp = treeGeo.attributes.position, tr = makeRng(7), seen = new Map();
    for (let i = 0; i < tp.count; i++) {
      const key = `${tp.getX(i).toFixed(2)},${tp.getY(i).toFixed(2)},${tp.getZ(i).toFixed(2)}`;
      if (!seen.has(key)) seen.set(key, 0.82 + tr() * 0.32);
      const k = seen.get(key);
      tp.setXYZ(i, tp.getX(i) * k, tp.getY(i) * k * (tp.getY(i) < 0 ? 0.6 : 1), tp.getZ(i) * k);
    }
    treeGeo.deleteAttribute('normal'); treeGeo.deleteAttribute('uv');
    // (shaded smooth: twenty flat facets read as a rock)
    const crown = mergeVertices(treeGeo);
    crown.computeVertexNormals();
    return crown;
  };
  const MAX_TREES = 4000;
  const treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  const trees = new THREE.InstancedMesh(crownGeo(1), treeMat, MAX_TREES);
  const treesFar = new THREE.InstancedMesh(crownGeo(0), treeMat, MAX_TREES);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  let nt = 0, nNear = 0, nf = 0;
  const nearPlay = (x, z) => {
    for (const r of [40, 80, 130, 190]) for (let a = 0; a < 8; a++) if (world.isPlayLand(x + Math.sin(a * 0.785) * r, z + Math.cos(a * 0.785) * r)) return true;
    return false;
  };
  const plant = (x, z, h) => {
    if (farCovered(x, z, 6)) return; // (the photographed hill has its own)
    const k = rng.range(0.6, 1.5);
    q.setFromAxisAngle(up, rng() * Math.PI * 2);
    m.compose(new THREE.Vector3(x, h + 2.5 * k, z), q, new THREE.Vector3(k, k * rng.range(0.75, 1.05), k));
    col.setHSL(0.21 + rng() * 0.09, 0.3 + rng() * 0.15, 0.16 + rng() * 0.1);
    nt++;
    if (nearPlay(x, z)) { trees.setMatrixAt(nNear, m); trees.setColorAt(nNear++, col); }
    else { treesFar.setMatrixAt(nf, m); treesFar.setColorAt(nf++, col); }
  };
  // (the survey's green: parks and the wooded balmes)
  for (let v = 0; v < K.length && nt < MAX_TREES * 0.6; v++) {
    if (K[v] !== 2 || play[v] || rng() > 0.35) continue;
    plant(pos[v * 3] + rng.range(-3, 3), pos[v * 3 + 2] + rng.range(-3, 3), pos[v * 3 + 1]); // (pos: relief taken off)
  }
  for (let i = 0; i < 30000 && nt < MAX_TREES; i++) {
    const x = rng.range(-2200, TX0 + 40), z = rng.range(-1400, 2400);
    const h = outerHeight(x, z);
    if (h < 15) continue;
    const slope = Math.abs(outerHeight(x - 6, z) - outerHeight(x + 6, z)) / 12;
    if (rng() > woods(x, z) * 0.6 + slope * 1.4 + 0.1) continue;
    plant(x, z, h - reliefAt(x, z));
  }
  trees.count = nNear; treesFar.count = nf;
  scene.add(trees, treesFar);

  // ---- The far buildings, from their surveyed roofs ----------------------
  // Facets sharing an edge are one building (one tint); walls only where a
  // facet's edge is not shared, from the ground to the eaves.
  const rows = far.buildings;
  const key = (a, b) => `${a[0]},${a[1]}|${b[0]},${b[1]}`;
  const edges = new Map(), parent = rows.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const rings = rows.map((r) => {
    const pts = [];
    for (let k = 1; k + 2 < r.length; k += 3) pts.push([r[k], r[k + 1], r[k + 2]]);
    return pts;
  });
  rings.forEach((pts, i) => {
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      edges.set(key(a, b), i);
    }
  });
  rings.forEach((pts, i) => {
    for (let k = 0; k < pts.length; k++) {
      const j = edges.get(key(pts[(k + 1) % pts.length], pts[k]));
      if (j !== undefined) parent[find(i)] = find(j);
    }
  });
  const TINTS = [[0.98, 0.94, 0.86], [0.95, 0.88, 0.74], [0.9, 0.88, 0.84], [0.96, 0.84, 0.74], [0.93, 0.91, 0.87], [0.98, 0.82, 0.62], [0.95, 0.74, 0.58], [0.99, 0.88, 0.7]];
  const ROOFS = [[0.72, 0.42, 0.32], [0.66, 0.38, 0.3], [0.6, 0.62, 0.64], [0.55, 0.56, 0.58]];
  const infos = new Map();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3();
  rings.forEach((pts, i) => {
    // (under the far photographs, farMesh.js: theirs)
    if (farCovered(pts[0][0] / 10, pts[0][1] / 10, 2)) return;
    const root = find(i);
    if (!infos.has(root)) {
      const r = makeRng(root + 11);
      infos.set(root, { style: r() < 0.45 ? 0 : 1, tint: r.pick(TINTS), roof: r.pick(ROOFS), uOff: r() * 20, y0: rows[root][0] / 10, far: true });
    }
    // (less the relief the game raises them by, relief.js, vertex by vertex)
    const down = settleAt(pts[0][0] / 10, pts[0][1] / 10) + reliefAt(pts[0][0] / 10, pts[0][1] / 10);
    // (the relief taken off vertex by vertex is added when the triangles are
    // written, info.bend: the facade's storeys are laid out on the upright
    // building, else on a slope its shopfront ran down tens of metres)
    const r0 = reliefAt(pts[0][0] / 10, pts[0][1] / 10);
    const info = { ...infos.get(root), y0: rows[i][0] / 10 - down, bend: (x, z) => r0 - reliefAt(x, z) };
    const g = info.y0 - 0.6;
    const P3 = pts.map(([x, z, y]) => V(x / 10, y / 10 - down, z / 10));
    // Roof: triangulated in plan, facing up.
    const p2 = P3.map((p) => new THREE.Vector2(p.x, p.z));
    const ccw = !THREE.ShapeUtils.isClockWise(p2);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(p2, [])) {
      const tri = ccw ? [P3[a], P3[c], P3[b]] : [P3[a], P3[b], P3[c]];
      nn.crossVectors(e1.subVectors(tri[1], tri[0]), e2.subVectors(tri[2], tri[0])).normalize();
      if (nn.y < 0) { tri.reverse(); nn.negate(); }
      if (!Number.isFinite(nn.y)) continue;
      batch.addTriangle(tri, nn.clone(), info);
    }
    // Walls on the outer edges, facing out.
    for (let k = 0; k < P3.length; k++) {
      const a = pts[k], b = pts[(k + 1) % pts.length];
      if (edges.has(key(b, a))) continue;
      const A = P3[k], B = P3[(k + 1) % P3.length];
      const ex = B.x - A.x, ez = B.z - A.z, l = Math.hypot(ex, ez);
      if (l < 0.3) continue;
      // (out: right of a→b when the ring runs counter-clockwise in x, z)
      let nx = ez / l, nz = -ex / l;
      if (!ccw) { nx = -nx; nz = -nz; }
      const n3 = new THREE.Vector3(nx, 0, nz);
      const a0 = V(A.x, g, A.z), b0 = V(B.x, g, B.z);
      const quad = [a0, b0, B, A];
      // winding: counter-clockwise seen from outside
      nn.crossVectors(e1.subVectors(quad[1], quad[0]), e2.subVectors(quad[2], quad[0]));
      if (nn.dot(n3) < 0) quad.reverse();
      batch.addTriangle([quad[0], quad[1], quad[2]], n3, info);
      batch.addTriangle([quad[0], quad[2], quad[3]], n3, info);
    }
  });

  // ---- Notre-Dame de Fourvière and the metal tower -----------------------
  const white = new THREE.MeshStandardMaterial({ color: 0xf2eee4, roughness: 0.6 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x8c9196, roughness: 0.5, metalness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xe0b84a, metalness: 1, roughness: 0.25, emissive: 0x8a6a10, emissiveIntensity: 0 });
  gold.userData.nightK = 1.6;
  world.nightMaterials.push(gold);
  const bas = basilica(white, grey, gold);
  const photoHill = farCovered(BASILICA.x, BASILICA.z, 40);
  bas.position.set(BASILICA.x, photoHill ? BASILICA_Y : outerHeight(BASILICA.x, BASILICA.z) - 1, BASILICA.z);
  bas.rotation.y = -0.25;
  if (!photoHill) scene.add(bas); // (photographed: the real one, farMesh.js)
  // Floodlit at night, as every evening in Lyon.
  const flood = new THREE.SpotLight(0xfff0d8, 0, 320, 0.35, 0.6, 1.2);
  flood.position.set(BASILICA.x + 180, bas.position.y + 40, BASILICA.z + 60);
  flood.target.position.set(BASILICA.x, bas.position.y + 25, BASILICA.z);
  scene.add(flood, flood.target);
  const tower = metalTower(new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.7, roughness: 0.4 }));
  // (its lattice is too fine for the photomesh, farMesh.js leaves it to this one)
  tower.position.set(TOWER.x, farCovered(TOWER.x, TOWER.z, 20) ? TOWER_Y : outerHeight(TOWER.x, TOWER.z) - 1, TOWER.z);
  scene.add(tower);
  const towerLight = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  towerLight.position.set(tower.position.x, tower.position.y + 98, tower.position.z);
  scene.add(towerLight);
  return {
    update(night) { flood.intensity = night * 2400; towerLight.visible = night > 0.3; },
    settleAt,
  };
}
