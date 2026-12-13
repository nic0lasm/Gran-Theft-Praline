// A TCL tram: an Alstom Citadis 302 as Lyon runs on its lines (32.4 m, 2.4 m
// wide, five modules: a cab at each end, two short modules hung between,
// one on a bogie in the middle). Pearl-grey body, dark glass, a red line
// along the flank, the destination over the windscreen.
//
// Each module is built once per kind (body, glass, lights) and shared;
// the cab module serves both ends, turned round at the back. The doors'
// leaves are one instanced mesh per tram (16), slid open at the stations.

import * as THREE from 'three';
import { Parts } from '../render/parts.js';
import { makeRng } from '../util.js';

export const TRAM_W = 2.4, FLOOR_Y = 0.36;
// From the front: cab, hung, middle, hung, cab (turned).
export const TRAM_MODS = [
  { kind: 'end', len: 8.7 }, { kind: 'susp', len: 4.9 }, { kind: 'mid', len: 5.2 }, { kind: 'susp', len: 4.9 }, { kind: 'end', len: 8.7, rev: true },
];
export const TRAM_LEN = TRAM_MODS.reduce((a, m) => a + m.len, 0);
// The doors (double, 1.3 m) along each module (local z of their middle).
export const DOORS = { end: [1.35], susp: [0], mid: [] };
export const DOOR_W = 1.3, DOOR_Y0 = 0.38, DOOR_Y1 = 2.42;
const BAND0 = 1.05, BAND1 = 2.45; // the windows' band

export const BODY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.33, metalness: 0.12 });
export const GLASS_MAT = new THREE.MeshStandardMaterial({ color: 0x1c242c, roughness: 0.04, metalness: 0.55, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
export const LIGHT_MAT = new THREE.MeshBasicMaterial({ vertexColors: true });
const DISPLAYS = new Map();

const WHITE = 0xe8eaeb, ROOF = 0xcfd3d6, SKIRT = 0x2b2e32, RED = 0xd0102a, DARK = 0x101316, PILLAR = 0xdfe2e4;

// The flank's half profile (x ≥ 0) below and above the windows.
const LOWER = [[0, 0.3], [1.06, 0.3], [1.16, 0.37], [1.2, 0.58], [1.2, BAND0]];
const UPPER = [[1.195, BAND1], [1.18, 2.88], [1.13, 3.06], [0.99, 3.19], [0.6, 3.27], [0, 3.29]];
const FULL = [...LOWER, [1.2, 1.6], [1.198, 2.1], ...UPPER];
const colAt = (y) => (y < 0.5 ? SKIRT : y > 0.61 && y < 0.71 ? RED : y > 3.0 ? ROOF : WHITE);

// A loft: rings of profile points (both sides, mirrored) along z; each
// ring scaled across (sx), raised (sy) and raked (z set back with height).
function loft(P, profile, rings, colour) {
  const pos = [], nrm = [], col = [], idx = [];
  const c = new THREE.Color();
  const n = profile.length;
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (const r of rings) {
      for (const [x, y] of profile) {
        const yy = y * (r.sy ?? 1);
        pos.push(side * x * (r.sx ?? 1), yy, r.z - (r.rake ? r.rake(yy) : 0));
        c.setHex(colour(y, r)); col.push(c.r, c.g, c.b);
        nrm.push(0, 0, 0);
      }
    }
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let j = 0; j + 1 < n; j++) {
        const a = base + i * n + j, b = a + 1, d = a + n, e = d + 1;
        if (side > 0) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  P.extra.push(g.toNonIndexed());
}

// Parts plus whole geometries (the lofts), merged at the end.
class Kit extends Parts {
  constructor(seed) { super(makeRng(seed)); this.extra = []; }
  geometry() {
    const g = super.geometry();
    if (!this.extra.length) return g;
    const all = [g, ...this.extra];
    let n = 0;
    for (const x of all) n += x.attributes.position.count;
    const out = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'color']) {
      const arr = new Float32Array(n * 3);
      let o = 0;
      for (const x of all) { arr.set(x.attributes[k].array, o); o += x.attributes[k].array.length; }
      out.setAttribute(k, new THREE.BufferAttribute(arr, 3));
    }
    out.computeBoundingSphere();
    return out;
  }
}

// The windows' band of one flank: glass between white pillars, open at
// the doors. z0..z1 along the module.
function band(P, G, z0, z1, doors) {
  const cuts = doors.map((d) => [d - DOOR_W / 2 - 0.06, d + DOOR_W / 2 + 0.06]).sort((a, b) => a[0] - b[0]);
  const runs = [];
  let at = z0;
  for (const [a, b] of cuts) { if (a > at) runs.push([at, a]); at = Math.max(at, b); }
  if (z1 > at) runs.push([at, z1]);
  for (const side of [1, -1]) {
    for (const [a, b] of runs) {
      const L = b - a, n = Math.max(1, Math.round(L / 1.45));
      for (let i = 0; i <= n; i++) {
        const z = a + (L * i) / n;
        P.add('box', side * 1.185, (BAND0 + BAND1) / 2, z, 0.05, BAND1 - BAND0, i === 0 || i === n ? 0.14 : 0.1, PILLAR, 0, 0, 0, 0);
      }
      G.add('box', side * 1.19, (BAND0 + BAND1) / 2, (a + b) / 2, 0.012, BAND1 - BAND0 - 0.04, L, 0x000000, 0, 0, 0, 0);
    }
    // Over the doors: the lintel; the doorway's dark frame inside.
    for (const [a, b] of cuts) {
      P.add('box', side * 1.17, (DOOR_Y1 + BAND1) / 2 + 0.01, (a + b) / 2, 0.06, BAND1 - DOOR_Y1 + 0.04, b - a, WHITE, 0, 0, 0, 0);
      P.add('box', side * 1.13, (DOOR_Y0 + DOOR_Y1) / 2, a + 0.03, 0.1, DOOR_Y1 - DOOR_Y0, 0.06, 0x3a3e44, 0, 0, 0, 0);
      P.add('box', side * 1.13, (DOOR_Y0 + DOOR_Y1) / 2, b - 0.03, 0.1, DOOR_Y1 - DOOR_Y0, 0.06, 0x3a3e44, 0, 0, 0, 0);
      P.add('box', side * 1.05, DOOR_Y0 - 0.02, (a + b) / 2, 0.3, 0.04, b - a, 0x55595e, 0, 0, 0, 0); // (the step)
    }
  }
}

// Inside: floor, seats in pairs facing each other, grab poles, ceiling.
function inside(P, Lt, z0, z1, doors) {
  P.add('box', 0, FLOOR_Y - 0.03, (z0 + z1) / 2, 2.28, 0.06, z1 - z0, 0x3d4148, 0, 0, 0, 0.02);
  P.add('box', 0, 2.62, (z0 + z1) / 2, 2.2, 0.04, z1 - z0, 0xd8dadc, 0, 0, 0, 0.02);
  const free = (z) => doors.every((d) => Math.abs(z - d) > DOOR_W / 2 + 0.55);
  for (let z = z0 + 0.6; z < z1 - 0.5; z += 0.95) {
    if (!free(z)) continue;
    for (const side of [1, -1]) {
      const x = side * 0.72, face = Math.floor((z - z0) / 0.95) % 2 ? 1 : -1;
      P.add('box', x, 0.47, z, 0.86, 0.1, 0.46, 0x2c4a7c, 0, 0, 0, 0.04);
      P.add('box', x, 0.78, z - face * 0.22, 0.86, 0.6, 0.08, 0x2c4a7c, 0, 0, 0, 0.04);
      P.add('box', x, 0.22, z, 0.6, 0.3, 0.3, 0x2a2d31, 0, 0, 0, 0);
    }
  }
  for (const d of doors) for (const dz of [-0.75, 0.75]) P.add('cyl', 0, 1.5, d + dz, 0.02, 2.3, 0.02, 0xb8bcc0, 0, 0, 0, 0);
  // (the ceiling's light strips)
  Lt.add('box', 0.55, 2.59, (z0 + z1) / 2, 0.14, 0.02, z1 - z0 - 0.4, 0xfff1da, 0, 0, 0, 0);
  Lt.add('box', -0.55, 2.59, (z0 + z1) / 2, 0.14, 0.02, z1 - z0 - 0.4, 0xfff1da, 0, 0, 0, 0);
}

// The bellows at a module's ends (where it meets the next).
function bellows(P, z, dir) {
  for (let i = 0; i < 3; i++) P.add('box', 0, 1.75, z + dir * (0.05 + i * 0.09), 2.12, 2.95, 0.07, i % 2 ? 0x24272b : 0x33373c, 0, 0, 0, 0);
}

let GEO = null;
export function tramGeometries() {
  if (GEO) return GEO;
  GEO = {};
  for (const kind of ['end', 'susp', 'mid']) {
    const len = TRAM_MODS.find((m) => m.kind === kind).len;
    const P = new Kit(31), G = new Parts(makeRng(32)), Lt = new Parts(makeRng(33));
    const zf = len / 2, zb = -len / 2, doors = DOORS[kind];
    const nose = kind === 'end' ? 2.1 : 0;
    // The flanks: lower and upper lofts the module's length (to the nose).
    const plain = (y) => colAt(y);
    loft(P, LOWER, [{ z: zb }, { z: zf - nose }], plain);
    loft(P, UPPER, [{ z: zb }, { z: zf - nose }], plain);
    band(P, G, zb, zf - nose - 0.02, doors);
    inside(P, Lt, zb + 0.1, zf - nose - 0.1, doors);
    if (kind === 'end') {
      // The cab: rings narrowing and raking back towards the windscreen,
      // the band there dark glass (opaque: the driver's cab).
      const rings = [];
      const K = [[0, 1, 1], [0.45, 0.99, 1], [0.95, 0.965, 0.995], [1.45, 0.92, 0.985], [1.8, 0.86, 0.975], [2.1, 0.76, 0.96]];
      for (const [d, sx, sy] of K) {
        const k = d / nose;
        rings.push({ z: zf - nose + d, sx, sy, rake: (y) => Math.max(0, y - 0.9) * 0.32 * k * k, k });
      }
      loft(P, FULL, rings, (y, r) => (y > BAND0 - 0.02 && y < 3.02 && r.k > 0.05 ? DARK : y > BAND0 && y < BAND1 ? DARK : colAt(y)));
      // The face: a flat end, dark above the bumper, white below; the
      // bumper's red line on.
      const F = rings[rings.length - 1];
      const sx = F.sx, zz = F.z;
      for (const [y0, y1, c] of [[0.3, 0.5, SKIRT], [0.5, 0.61, WHITE], [0.61, 0.71, RED], [0.71, 1.04, WHITE]]) {
        P.add('box', 0, (y0 + y1) / 2, zz - F.rake((y0 + y1) / 2) - 0.02, 2.4 * sx * 0.98, y1 - y0, 0.04, c, 0, 0, 0, 0);
      }
      // (the windscreen, raked: one dark panel up to the display)
      const yA = 1.04, yB = 3.0 * F.sy, zA = zz - F.rake(yA), zB = zz - F.rake(yB);
      const tilt = Math.atan2(zA - zB, yB - yA);
      P.add('box', 0, (yA + yB) / 2, (zA + zB) / 2 - 0.02, 2.4 * sx * 0.97, Math.hypot(yB - yA, zA - zB), 0.04, DARK, -tilt, 0, 0, 0);
      P.add('box', 0, 3.13, zB - 0.25, 2.4 * sx * 0.92, 0.25, 0.6, ROOF, 0, 0, 0, 0); // (the roof's front)
      // Lamps: white low and wide, red above them (the back of a tram).
      for (const s of [1, -1]) {
        Lt.add('box', s * 0.78 * sx, 0.84, zz - F.rake(0.84) + 0.005, 0.32, 0.1, 0.02, 0xfffbe8, 0, 0, 0, 0);
        Lt.add('box', s * 0.82 * sx, 0.98, zz - F.rake(0.98) + 0.005, 0.18, 0.06, 0.02, 0xff2010, 0, 0, 0, 0);
      }
      bellows(P, zb, -1);
      // (roof: the air conditioning)
      P.add('box', 0, 3.42, -0.6, 1.5, 0.28, 3.2, 0xb9bdc1, 0, 0, 0, 0.02);
    } else {
      bellows(P, zf, 1);
      bellows(P, zb, -1);
    }
    if (kind === 'mid') {
      // The pantograph, raised to the wire (5.9 m): base, lower arm, upper
      // arm, the head's carbon strip; and the roof gear round it.
      P.add('box', 0, 3.42, 0, 1.6, 0.26, 3.6, 0xb9bdc1, 0, 0, 0, 0.02);
      for (const s of [1, -1]) P.add('cyl', s * 0.55, 3.62, -0.9, 0.06, 0.14, 0.06, 0x8a7a5a, 0, 0, 0, 0);
      const A = [0, 3.62, -0.9], B = [0, 4.75, 0.55], C = [0, 5.82, -0.3];
      const arm = (p, q, w) => {
        const dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dy, dz);
        P.add('box', 0, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2, w, l, 0.05, 0x3a3d41, Math.atan2(dz, dy), 0, 0, 0);
      };
      arm(A, B, 0.6); arm(B, C, 0.12);
      P.add('box', 0, 5.86, -0.3, 1.7, 0.05, 0.1, 0x2a2d31, 0, 0, 0, 0);
    }
    GEO[kind] = { body: P.geometry(), glass: G.geometry(), light: Lt.geometry(), len };
  }
  // A door leaf: white below, glass above (its own instanced mesh).
  const D = new Parts(makeRng(34)), H = DOOR_Y1 - DOOR_Y0;
  D.add('box', 0, 0.475, 0, 0.64, 0.95, 0.04, WHITE, 0, 0, 0, 0);
  D.add('box', 0, 0.28, 0.006, 0.64, 0.1, 0.035, RED, 0, 0, 0, 0);
  D.add('box', 0, (0.95 + H - 0.08) / 2, 0, 0.64, H - 0.08 - 0.95, 0.03, DARK, 0, 0, 0, 0);
  D.add('box', 0, H - 0.04, 0, 0.64, 0.08, 0.04, WHITE, 0, 0, 0, 0);
  D.add('box', 0.3, H / 2, 0.01, 0.04, H, 0.04, PILLAR, 0, 0, 0, 0);
  GEO.door = D.geometry();
  return GEO;
}

// The destination over the windscreen: the line's badge and the terminus,
// in amber LEDs.
export function displayMaterial(text) {
  let m = DISPLAYS.get(text);
  if (m) return m;
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#050505'; x.fillRect(0, 0, 512, 64);
  x.fillStyle = '#ffb21e'; x.font = 'bold 40px Arial, sans-serif'; x.textBaseline = 'middle';
  x.fillText('T1', 14, 34);
  x.font = `bold ${text.length > 14 ? 32 : 38}px Arial, sans-serif`;
  x.fillText(text, 90, 34);
  // (the dots of the LEDs)
  x.fillStyle = 'rgba(0,0,0,0.45)';
  for (let i = 0; i < 512; i += 4) x.fillRect(i, 0, 1, 64);
  for (let j = 0; j < 64; j += 4) x.fillRect(0, j, 512, 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  m = new THREE.MeshBasicMaterial({ map: tex });
  DISPLAYS.set(text, m);
  return m;
}

// One tram: a group per module (body, glass, lights), the door leaves,
// the destination on both cabs. Not in the scene yet.
export function buildTram(dest) {
  const G = tramGeometries();
  const mods = TRAM_MODS.map((d) => {
    const g = G[d.kind];
    const o = new THREE.Group();
    const body = new THREE.Mesh(g.body, BODY_MAT);
    body.castShadow = body.receiveShadow = true;
    const glass = new THREE.Mesh(g.glass, GLASS_MAT);
    glass.renderOrder = 2;
    const light = new THREE.Mesh(g.light, LIGHT_MAT);
    o.add(body, glass, light);
    if (d.kind === 'end') {
      const disp = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.2), displayMaterial(dest));
      // (on the raked windscreen, its top: see the cab's rings)
      disp.position.set(0, 2.74, d.len / 2 - (2.74 - 0.9) * 0.32 + 0.035);
      disp.rotation.x = -0.31;
      o.add(disp);
      o.userData.disp = disp;
    }
    o.matrixAutoUpdate = false;
    return { ...d, obj: o, body };
  });
  let n = 0;
  for (const d of TRAM_MODS) n += DOORS[d.kind].length * 4;
  const doors = new THREE.InstancedMesh(G.door, BODY_MAT, n);
  doors.castShadow = false;
  doors.frustumCulled = false;
  return { mods, doors };
}

// Destination change (at the terminus, or a new run).
export function setDestination(t, dest) {
  for (const m of t.mods) if (m.obj.userData.disp) m.obj.userData.disp.material = displayMaterial(dest);
}
