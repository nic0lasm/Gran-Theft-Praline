// People: rounded bodies (lathe torso, capsule limbs with elbows and knees,
// a face with eyes, brows, nose, mouth and ears, several hairstyles and
// clothes), coloured per vertex so that every person shares one material.
// One mesh per bone, animated by a procedural walk/run/aim/fall rig.
// Up close, a realistic avatar (avatar.js) takes over the drawing: its
// skeleton copies this rig's pose and the simple body is hidden.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rand, clamp, lerp } from '../util.js';
import { pickAvatar, LOOK, updateAvatar, releaseAvatar } from './avatar.js';
import { TINTS } from '../systems/gunMods.js';

// One material for everybody: colours live in the vertices.
// A per-vertex roughness (aRough) lets skin, hair, eyes, leather and cloth
// catch the light differently while sharing that one material.
export const BODY_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0 });
BODY_MAT.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aRough;\nvarying float vRough;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRough = aRough;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vRough;')
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough > 0.01 ? vRough : roughness;');
};
BODY_MAT.customProgramCacheKey = () => 'human-rough';
// Roughness by colour while a person is being built (default: cloth).
let ROUGH = new Map();

let DELIVERY_GEO = null;
const GONE = []; // geometries of removed people, disposed a few per frame

export function disposeSome(budgetMs = 1.5) {
  const t0 = performance.now();
  while (GONE.length && performance.now() - t0 < budgetMs) GONE.pop().dispose();
}
let PARCEL_GEO = null, PARCEL_MAT = null;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const _c = new THREE.Color();

// Base shapes, built once.
const BASE = {
  sphere: new THREE.SphereGeometry(1, 16, 12),
  sphereLo: new THREE.SphereGeometry(1, 10, 8),
  tiny: new THREE.SphereGeometry(1, 7, 5),
  cap: new THREE.SphereGeometry(1, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
  capBack: new THREE.SphereGeometry(1, 16, 10, Math.PI * 0.15, Math.PI * 1.7, 0, Math.PI * 0.62),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 14),
  cone: new THREE.CylinderGeometry(0.55, 1, 1, 16, 1, true),
  box: new THREE.BoxGeometry(1, 1, 1),
  ico: new THREE.SphereGeometry(1, 6, 5),
  torus: new THREE.TorusGeometry(1, 0.22, 6, 18),
};
for (const k of Object.keys(BASE)) { BASE[k].deleteAttribute('uv'); }

function lathe(points, segs = 16, phiStart = 0, phiLength = Math.PI * 2) {
  const g = new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segs, phiStart, phiLength);
  g.deleteAttribute('uv');
  return g;
}

// A part: base geometry, colour, position, rotation, scale. Parts keep the
// shape's index (a sphere is 221 shared vertices, not 1,152 flat ones), and
// mergeParts joins them with the indices offset.

const _nm = new THREE.Matrix3();
function part(geo, color, px = 0, py = 0, pz = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
  // Transformed straight into new arrays (cloning the attributes, then
  // applyMatrix4 went through every vertex three times: a hundred parts per
  // person made each passer-by walking into view cost several ms).
  const f = geo;
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _m.compose(_p.set(px, py, pz), _q, _s.set(sx, sy, sz));
  _nm.getNormalMatrix(_m);
  const e = _m.elements, ne = _nm.elements;
  const sp = f.attributes.position.array, n = f.attributes.position.count;
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) {
    const x = sp[i], y = sp[i + 1], z = sp[i + 2];
    pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (f.attributes.normal) {
    const sn = f.attributes.normal.array, nor = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) {
      const x = sn[i], y = sn[i + 1], z = sn[i + 2];
      const ox = ne[0] * x + ne[3] * y + ne[6] * z, oy = ne[1] * x + ne[4] * y + ne[7] * z, oz = ne[2] * x + ne[5] * y + ne[8] * z;
      const l = Math.hypot(ox, oy, oz) || 1;
      nor[i] = ox / l; nor[i + 1] = oy / l; nor[i + 2] = oz / l;
    }
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  }
  _c.set(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i += 3) { col[i] = _c.r; col[i + 1] = _c.g; col[i + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aRough', new THREE.BufferAttribute(new Float32Array(n).fill(ROUGH.get(color) ?? 0.84), 1));
  if (f.index) g.setIndex(new THREE.BufferAttribute(f.index.array, 1)); // (shared, read only: mergeParts copies it)
  return g;
}

// Concatenates non-indexed parts that share the same plain Float32 attributes
// (mergeGeometries copies component by component, a fifth of a spawn).
function mergeParts(parts) {
  const names = Object.keys(parts[0].attributes);
  const fast = parts.every((p) => Object.keys(p.attributes).length === names.length &&
    names.every((k) => p.attributes[k] && p.attributes[k].array instanceof Float32Array && !p.attributes[k].isInterleavedBufferAttribute && p.attributes[k].itemSize === parts[0].attributes[k].itemSize && !p.attributes[k].normalized));
  if (!fast) return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)));
  const out = new THREE.BufferGeometry();
  let verts = 0, idx = 0;
  for (const p of parts) { const n = p.attributes.position.count; verts += n; idx += p.index ? p.index.count : n; }
  for (const k of names) {
    const arr = new Float32Array(verts * parts[0].attributes[k].itemSize);
    let o = 0;
    for (const p of parts) { arr.set(p.attributes[k].array, o); o += p.attributes[k].array.length; }
    out.setAttribute(k, new THREE.BufferAttribute(arr, parts[0].attributes[k].itemSize));
  }
  const index = verts > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  let o = 0, base = 0;
  for (const p of parts) {
    const n = p.attributes.position.count;
    if (p.index) { const a = p.index.array; for (let i = 0; i < a.length; i++) index[o++] = a[i] + base; }
    else for (let i = 0; i < n; i++) index[o++] = base + i;
    base += n;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

// Tapered limb from y=0 down to y=-len with rounded ends. prof: [[t, r]]
// with t from 0 (top) to 1 (bottom).
const taperCache = new Map();
function taper(len, prof, color, px = 0, py = 0, pz = 0) {
  const k = `${len}|${prof.join(';')}`;
  let g = taperCache.get(k);
  if (!g) {
    const rt = prof[0][1], rb = prof[prof.length - 1][1], pts = [];
    for (let i = 0; i <= 3; i++) { const a = (i / 3) * Math.PI / 2; pts.push([Math.sin(a) * rb, -len + rb - rb * Math.cos(a)]); }
    for (let i = prof.length - 2; i >= 1; i--) { const [t, r] = prof[i]; pts.push([r, -rt - t * (len - rt - rb)]); }
    for (let i = 0; i <= 3; i++) { const a = Math.PI / 2 + (i / 3) * Math.PI / 2; pts.push([Math.sin(a) * rt, -rt - rt * Math.cos(a)]); }
    g = lathe(pts, 12);
    taperCache.set(k, g);
  }
  return part(g, color, px, py, pz);
}

// Open tapered tube from y=y0 down to y0-len (sleeves, shorts legs).
const tubeCache = new Map();
function tube(len, rTop, rBot, color, y0 = 0) {
  const k = `${len}|${rTop}|${rBot}`;
  let g = tubeCache.get(k);
  if (!g) { g = new THREE.CylinderGeometry(rTop, rBot, len, 12, 1, true); g.deleteAttribute('uv'); tubeCache.set(k, g); }
  return part(g, color, 0, y0 - len / 2, 0);
}

// Small capsule (fingers), centred, along y.
const fingerCache = new Map();
function finger(r, len) {
  const k = `${r}|${len}`;
  let g = fingerCache.get(k);
  if (!g) { g = new THREE.CapsuleGeometry(r, len, 1, 5); g.deleteAttribute('uv'); fingerCache.set(k, g); }
  return g;
}

// Capsule from y=0 down to y=-len, radius r.
const capCache = new Map();
function limbPart(len, r, color, flatZ = 1) {
  const k = `${len}|${r}`;
  let g = capCache.get(k);
  if (!g) {
    g = new THREE.CapsuleGeometry(r, Math.max(0.01, len - 2 * r), 4, 12);
    g.deleteAttribute('uv');
    capCache.set(k, g);
  }
  return part(g, color, 0, -len / 2, 0, 1, 1, flatZ);
}

function mesh(parts) {
  const m = new THREE.Mesh(mergeParts(parts.filter(Boolean)), BODY_MAT);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.procBody = true;
  // (one shape per passer-by, built and dropped as the crowd moves: not
  // worth simplifying for the far view, see render/batchLod.js)
  m.geometry.userData.noLod = true;
  for (const p of parts) p && p.dispose();
  return m;
}

const SKIN = [0xf1c9a5, 0xe0ac87, 0xc68c64, 0x8d5a3b, 0x5d3a26, 0xf5d6bd, 0xd9a27e, 0xb07850];
const HAIR = [0x2b1d14, 0x4a2f1c, 0x8a6a3c, 0xc9a86a, 0x151515, 0x777777, 0x6b3a1e, 0xb8b2a8];
const TOPS = [0x2e4a7a, 0x7a2e2e, 0x3d6b45, 0xd0c8b8, 0x222222, 0x8a6aa8, 0xc98a2e, 0x4f8fa8, 0xa83f6b, 0x666e73, 0xf0ede6, 0x1f3b4d, 0xb5651d];
const JACKETS = [0x1b1f2a, 0x3b2f2a, 0x5b4a3a, 0x24364f, 0x4a4f3a, 0x111111, 0x7a6a58, 0x8a2f2f];
const BOTTOMS = [0x1f2a44, 0x2b2b2b, 0x4a3f35, 0x6b6f75, 0x334455, 0x8a7a60, 0x2a3550, 0xc8b48a];
const SHOES = [0x111111, 0xf0f0f0, 0x5d4037, 0x2a2a2a, 0x8a2f2f, 0x1f3b6b];
const EYES = [0x4a3020, 0x5a3a22, 0x3b2a1a, 0x4f6f8f, 0x5d7a4a, 0x6b5a3a];

export function randomOutfit() {
  const female = rand() < 0.5;
  const legs = female ? rand.pick(['pants', 'pants', 'skirt', 'shorts']) : rand.pick(['pants', 'pants', 'pants', 'shorts']);
  return {
    female,
    skin: rand.pick(SKIN), hair: rand.pick(HAIR), top: rand.pick(TOPS), bottom: rand.pick(BOTTOMS),
    shoes: rand.pick(SHOES),
    hat: rand() < 0.1 ? rand.pick(TOPS) : null,
    hairStyle: female ? rand.pick(['long', 'long', 'ponytail', 'bun', 'short', 'curly']) : rand.pick(['short', 'short', 'short', 'buzz', 'bald', 'long', 'curly']),
    beard: !female && rand() < 0.3,
    stubble: !female && rand() < 0.35,
    eyes: rand.pick(EYES),
    lipstick: female && rand() < 0.35 ? rand.pick([0xa8323f, 0x8a2a3a, 0xc0505a]) : null,
    neck: rand.pick(['crew', 'crew', 'vneck', 'collar']),
    sleeves: rand() < 0.45 ? 'short' : 'long',
    jacket: rand() < 0.4 ? rand.pick(JACKETS) : null,
    legs,
    bag: rand() < 0.2 ? rand.pick(JACKETS) : null,
    // (a handbag on the shoulder, a shop's paper bag in the left hand)
    handbag: female && rand() < 0.38 ? rand.pick([0x141414, 0x5a3a22, 0x8a5a34, 0x5a1a22, 0xc8b8a0, 0x2a2a3a]) : null,
    shopping: rand() < 0.11 ? rand.pick([0xb08a5a, 0xf2f0ea, 0x161616, 0xc8b090, 0x9a2a2a]) : null,
    build: rand.range(0.94, 1.06),
  };
}

export const PLAYER_OUTFIT = { role: 'player', skin: 0xd09a78, hair: 0x3c2a1f, top: 0xa8c8e8, bottom: 0x3a4a6a, shoes: 0x333333, hat: null, hairStyle: 'short', sleeves: 'long', hood: false, neck: 'collar', stubble: true, legs: 'pants' };
export const COP_OUTFIT = { skin: 0xe0ac87, hair: 0x2b1d14, top: 0x1d2d5c, bottom: 0x16203f, shoes: 0x111111, hat: 0x0f1834, cop: true, hairStyle: 'buzz', sleeves: 'long', legs: 'pants' };

function shade(hex, k) {
  _c.set(hex);
  _c.multiplyScalar(k);
  return _c.getHex();
}

// The right arm of someone feeding birds, over one throw (t in [0, 2.6) s):
// a hand in the bag at the belly, a little wind-up, a flick out and down.
const _feed = { a: 0, z: 0, e: 0, lean: 0 };
const smooth = (k) => { k = k < 0 ? 0 : k > 1 ? 1 : k; return k * k * (3 - 2 * k); };
function feedArm(t) {
  let a = -0.2, z = -0.2, e = -1.3, lean = 0;
  if (t > 1.7 && t < 2.08) { const k = smooth((t - 1.7) / 0.38); a = -0.2 + 0.1 * k; z = -0.2 - 0.15 * k; e = -1.3 - 0.2 * k; }
  else if (t >= 2.08 && t < 2.28) { const k = smooth((t - 2.08) / 0.2); a = -0.1 - 0.85 * k; z = -0.35 + 0.65 * k; e = -1.5 + 1.25 * k; lean = 0.08 * k; }
  else if (t >= 2.28) { const k = smooth((t - 2.28) / 0.32); a = -0.95 + 0.75 * k; z = 0.3 - 0.5 * k; e = -0.25 - 1.05 * k; lean = 0.08 * (1 - k); }
  else a += Math.sin(t * 9) * 0.04; // rummaging in the bag
  _feed.a = a; _feed.z = z; _feed.e = e; _feed.lean = lean;
  return _feed;
}

// The pool stroke (state 'cue'): the forearm's swing from the elbow for a
// stroke progress k (0..0.75 slow practice strokes, then back, then through).
// Positive = back. pool.js moves the cue with the same curve.
export function cueSwing(k) {
  k = Math.max(0, Math.min(1, k));
  if (k < 0.75) return 0.16 * Math.sin((k / 0.75) * Math.PI * 4) * Math.min(1, k * 8);
  if (k < 0.86) { const u = (k - 0.75) / 0.11; return 0.42 * u * u * (3 - 2 * u); }
  const u = (k - 0.86) / 0.14; return 0.42 - 0.8 * Math.min(1, u * 1.6);
}

export class Humanoid {
  constructor(outfit, scale = 1) {
    const o = { hairStyle: 'short', sleeves: 'long', legs: 'pants', ...outfit };
    this.outfit = outfit;
    // The avatar this person wears up close; from afar the simple body
    // takes its colours so the swap goes unnoticed.
    const avatarName = o.avatar !== undefined ? o.avatar : pickAvatar(o, rand()); // (a set one: someone coming back, systems/bootBodies.js)
    if (avatarName && LOOK[avatarName]) Object.assign(o, LOOK[avatarName], { bag: outfit.bag ?? null });
    const F = !!o.female;
    const root = new THREE.Group();
    root._stillF = 0; // (from the start: matrices.js stillAt)
    const body = new THREE.Group(); // tilts when falling
    root.add(body);
    const skin = o.skin, top = o.top, bot = o.bottom, hairC = o.hair;
    const coat = o.jacket ?? null;
    const sleeveC = coat ?? top;

    // Hips at y=0.95.
    const hips = new THREE.Group();
    hips.position.y = 0.95;
    body.add(hips);

    // Roughness per colour for this person: skin, hair, eyes, leather.
    const shiny = o.shoes === 0x111111 || o.shoes === 0x5d4037 || o.shoes === 0x2a2a2a || o.shoes === 0x8a2f2f;
    ROUGH = new Map([[skin, 0.58], [hairC, 0.5], [0xf4f1ea, 0.12], [0x0a0a0a, 0.1], [o.eyes ?? 0x4a3020, 0.15], [o.shoes, shiny ? 0.35 : 0.75], [0xb8a46a, 0.3], [0xd9c36a, 0.3]]);
    const skinD = shade(skin, 0.93);

    // Torso: lathe, elliptical section. Narrow waist, chest, sloping
    // shoulders that the arms blend into.
    const sw = F ? 0.88 : 1;
    const torsoProfile = F
      ? [[0.0, -0.02], [0.15, -0.02], [0.155, 0.06], [0.13, 0.2], [0.148, 0.33], [0.158, 0.43], [0.162, 0.5], [0.148, 0.55], [0.11, 0.59], [0.06, 0.615], [0.0, 0.62]]
      : [[0.0, -0.02], [0.155, -0.02], [0.16, 0.08], [0.152, 0.2], [0.168, 0.32], [0.185, 0.43], [0.192, 0.5], [0.178, 0.555], [0.13, 0.595], [0.07, 0.625], [0.0, 0.635]];
    const torsoParts = [part(lathe(torsoProfile, 20), top, 0, 0.02, 0, 1, 1, 0.62)];
    // Neckline.
    const neckC = shade(top, 0.82);
    if (o.neck === 'collar') {
      for (const sx of [-1, 1]) torsoParts.push(part(BASE.box, top, sx * 0.035, 0.625, 0.06, 0.04, 0.01, 0.034, 0.5, sx * 0.5, sx * 0.35));
      torsoParts.push(part(BASE.box, neckC, 0, 0.45, 0.112, 0.006, 0.28, 0.004));
      for (let i = 0; i < 4; i++) torsoParts.push(part(BASE.sphereLo, 0xe8e4da, 0, 0.56 - i * 0.075, 0.114, 0.006, 0.006, 0.003));
    } else if (o.neck === 'vneck') {
      torsoParts.push(part(BASE.box, skinD, 0, 0.585, 0.082, 0.05, 0.05, 0.01, 0, 0, Math.PI / 4));
      torsoParts.push(part(BASE.torus, neckC, 0, 0.615, 0.0, 0.058, 0.07, 0.04, Math.PI / 2, 0, 0));
    } else {
      torsoParts.push(part(BASE.torus, neckC, 0, 0.618, 0.0, 0.058, 0.07, 0.035, Math.PI / 2, 0, 0));
    }
    if (coat) {
      // Open jacket: a shell with a gap in front where the top shows,
      // lapels, pockets and a hem below the belt.
      const shell = [[0.172, -0.13], ...torsoProfile.slice(1).map(([r, y]) => [r ? r + 0.016 : 0, y])];
      torsoParts.push(part(lathe(shell, 20, 0.32, Math.PI * 2 - 0.64), coat, 0, 0.02, -0.004, 1, 1, 0.64));
      for (const sx of [-1, 1]) {
        torsoParts.push(part(BASE.box, shade(coat, 0.9), sx * 0.062, 0.5, 0.108, 0.055, 0.13, 0.006, -0.3, 0, sx * 0.3));
        torsoParts.push(part(BASE.box, shade(coat, 0.85), sx * 0.11, 0.08, 0.095, 0.07, 0.006, 0.02, 0, sx * -0.5, 0));
      }
    }
    if (o.hood) {
      torsoParts.push(part(BASE.sphereLo, shade(top, 0.9), 0, 0.6, -0.08, 0.13, 0.08, 0.09));
      torsoParts.push(part(BASE.box, 0xf0f0f0, -0.035, 0.42, 0.108, 0.008, 0.16, 0.008));
      torsoParts.push(part(BASE.box, 0xf0f0f0, 0.035, 0.42, 0.108, 0.008, 0.16, 0.008));
      torsoParts.push(part(BASE.box, shade(top, 0.85), 0, 0.2, 0.1, 0.2, 0.1, 0.012));
    }
    // Neck and the hollow of the throat.
    torsoParts.push(part(BASE.cyl, skin, 0, 0.665, 0.005, 0.047, 0.11, 0.05));
    torsoParts.push(part(BASE.sphereLo, skin, 0, 0.625, 0.0, 0.06, 0.03, 0.05));
    // Pelvis, belt with a buckle, fly and back pockets.
    torsoParts.push(part(BASE.sphere, bot, 0, 0.0, 0, F ? 0.17 : 0.16, 0.11, 0.105));
    const beltC = o.cop ? 0x111111 : shade(bot, 0.6);
    torsoParts.push(part(BASE.cyl, beltC, 0, 0.06, 0, 0.158, 0.04, 0.1));
    if (o.legs !== 'skirt') {
      torsoParts.push(part(BASE.box, 0xb8a46a, 0, 0.06, 0.1, 0.03, 0.026, 0.008));
      torsoParts.push(part(BASE.box, shade(bot, 0.75), 0, -0.02, 0.104, 0.005, 0.07, 0.004));
      for (const sx of [-1, 1]) torsoParts.push(part(BASE.box, shade(bot, 0.85), sx * 0.07, -0.02, -0.098, 0.07, 0.07, 0.008));
    }
    if (o.legs === 'skirt') torsoParts.push(part(BASE.cone, bot, 0, -0.14, 0, 0.24, 0.3, 0.16));
    if (o.cop) {
      torsoParts.push(part(BASE.box, 0xd9c36a, 0.08, 0.44, 0.112, 0.05, 0.06, 0.01));
      torsoParts.push(part(BASE.box, 0xd8d8d8, -0.12, 0.47, 0.1, 0.06, 0.02, 0.01));
      torsoParts.push(part(BASE.box, 0x111111, 0.15, 0.02, 0.05, 0.05, 0.12, 0.09));
    }
    if (o.bag) {
      // Backpack and its two straps over the shoulders.
      torsoParts.push(part(BASE.box, o.bag, 0, 0.32, -0.16, 0.24, 0.3, 0.1));
      torsoParts.push(part(BASE.box, shade(o.bag, 0.8), 0, 0.24, -0.215, 0.18, 0.12, 0.02));
      for (const sx of [-1, 1]) {
        torsoParts.push(part(BASE.box, shade(o.bag, 0.85), sx * 0.09, 0.45, 0.108, 0.042, 0.2, 0.012, 0.2, 0, sx * 0.08));
        torsoParts.push(part(BASE.box, shade(o.bag, 0.85), sx * 0.1, 0.565, -0.01, 0.042, 0.02, 0.23));
      }
    }
    const torso = mesh(torsoParts);
    torso.scale.x = sw;
    hips.add(torso);

    // Head.
    const head = new THREE.Group();
    head.position.y = 0.66;
    hips.add(head);
    const lip = o.lipstick ?? shade(skin, 0.72);
    const hp = [
      // Cranium, jaw, cheeks and chin.
      part(BASE.sphere, skin, 0, 0.135, 0, 0.105, 0.125, 0.115),
      part(BASE.sphere, skin, 0, 0.075, 0.02, 0.085, 0.075, 0.09),
      // Ears.
      part(BASE.sphereLo, skinD, -0.103, 0.125, -0.005, 0.014, 0.03, 0.022),
      part(BASE.sphereLo, skinD, 0.103, 0.125, -0.005, 0.014, 0.03, 0.022),
    ];
    if (o.mannequin) hp.length = 2; // faceless
    else {
      // Nose: bridge, tip and wings.
      hp.push(part(BASE.tiny, skinD, 0, 0.132, 0.106, 0.011, 0.03, 0.013));
      hp.push(part(BASE.sphereLo, skinD, 0, 0.108, 0.117, 0.016, 0.015, 0.016));
      for (const sx of [-1, 1]) hp.push(part(BASE.tiny, skinD, sx * 0.012, 0.104, 0.108, 0.01, 0.009, 0.009));
      // Lips and the line of the mouth.
      hp.push(part(BASE.tiny, lip, 0, 0.084, 0.104, 0.022, 0.006, 0.009));
      hp.push(part(BASE.tiny, shade(lip, 1.08), 0, 0.074, 0.103, 0.019, 0.007, 0.009));
      hp.push(part(BASE.box, shade(skin, 0.45), 0, 0.0795, 0.1105, 0.026, 0.0022, 0.002));
      for (const sx of [-1, 1]) {
        // Eye: white, iris, pupil, upper lid; brow in two strokes.
        hp.push(part(BASE.tiny, 0xf4f1ea, sx * 0.037, 0.146, 0.093, 0.02, 0.0135, 0.011));
        hp.push(part(BASE.tiny, o.eyes ?? 0x4a3020, sx * 0.037, 0.146, 0.1025, 0.0095, 0.0095, 0.003));
        hp.push(part(BASE.tiny, 0x0a0a0a, sx * 0.037, 0.146, 0.1047, 0.0045, 0.0045, 0.0015));
        // Upper lash line (thicker on women).
        hp.push(part(BASE.box, 0x1a1410, sx * 0.038, 0.1555, 0.1005, 0.032, F ? 0.0035 : 0.0022, 0.004, 0, 0, -sx * 0.12));
        const bw = F ? 0.006 : 0.009;
        hp.push(part(BASE.box, hairC, sx * 0.027, 0.169, 0.104, 0.022, bw, 0.01, 0, 0, sx * 0.08));
        hp.push(part(BASE.box, hairC, sx * 0.05, 0.166, 0.099, 0.022, bw * 0.8, 0.01, 0, sx * 0.3, -sx * 0.3));
      }
      if (o.stubble && !o.beard) hp.push(part(BASE.sphere, shade(skin, 0.78), 0, 0.072, 0.024, 0.087, 0.07, 0.088));
    }
    const hs = o.hairStyle;
    if (hs !== 'bald' && !o.hat && !o.cop) {
      const k = hs === 'buzz' ? 1.02 : 1.1;
      hp.push(part(BASE.cap, hairC, 0, 0.13, -0.008, 0.105 * k, 0.13 * k, 0.118 * k, -0.25, 0, 0));
      if (hs !== 'buzz' && hs !== 'curly') hp.push(part(BASE.capBack, hairC, 0, 0.14, -0.012, 0.112, 0.135, 0.12, 0, Math.PI, 0));
      if (hs === 'short' || hs === 'long' || hs === 'ponytail') {
        // Fringe in a few locks, swept to one side.
        for (let i = 0; i < 5; i++) {
          const x = -0.06 + i * 0.03;
          hp.push(part(BASE.tiny, shade(hairC, 0.94 + (i % 2) * 0.1), x, 0.205 - Math.abs(x) * 0.25, 0.082 - Math.abs(x) * 0.25, 0.03, 0.02, 0.03, 0.3, 0, -0.5));
        }
      }
      if (hs === 'long') {
        hp.push(part(BASE.sphere, hairC, 0, 0.04, -0.075, 0.115, 0.16, 0.06));
        hp.push(part(BASE.sphere, hairC, -0.09, 0.07, -0.02, 0.035, 0.11, 0.06));
        hp.push(part(BASE.sphere, hairC, 0.09, 0.07, -0.02, 0.035, 0.11, 0.06));
        for (let i = 0; i < 6; i++) hp.push(part(BASE.tiny, shade(hairC, 0.88 + (i % 3) * 0.08), -0.07 + i * 0.028, -0.02 - (i % 2) * 0.02, -0.07, 0.02, 0.08, 0.025));
      }
      if (hs === 'ponytail') {
        hp.push(part(BASE.cyl, shade(hairC, 0.5), 0, 0.17, -0.125, 0.022, 0.02, 0.022, 0.9, 0, 0));
        hp.push(part(BASE.sphere, hairC, 0, 0.09, -0.15, 0.035, 0.1, 0.035, 0.3, 0, 0));
      }
      if (hs === 'bun') hp.push(part(BASE.sphere, hairC, 0, 0.225, -0.09, 0.05, 0.045, 0.05));
      if (hs === 'curly') {
        // Tight curls: small blobs all over the crown.
        for (let i = 0; i < 26; i++) {
          const a = i * 2.39996, yN = 1 - (i / 25) * 0.9, r = Math.sqrt(1 - yN * yN);
          const x = Math.cos(a) * r, z = Math.sin(a) * r;
          if (z > 0.55 && yN < 0.6) continue; // keep the face clear
          hp.push(part(BASE.ico, shade(hairC, 0.9 + (i % 3) * 0.07), x * 0.112, 0.13 + yN * 0.12, z * 0.118 - 0.01, 0.034, 0.034, 0.034));
        }
      }
    }
    if (o.beard) {
      hp.push(part(BASE.sphere, hairC, 0, 0.065, 0.03, 0.09, 0.07, 0.085));
      hp.push(part(BASE.sphere, hairC, 0, 0.04, 0.07, 0.04, 0.035, 0.03));
      // Mouth back in front of the beard.
      hp.push(part(BASE.box, lip, 0, 0.082, 0.114, 0.034, 0.008, 0.01));
    }
    if (o.hat || o.cop) {
      const hc = o.hat || 0x0f1834;
      hp.push(part(BASE.cap, hc, 0, 0.14, -0.004, 0.118, 0.12, 0.128, -0.15, 0, 0));
      hp.push(part(BASE.cyl, hc, 0, 0.17, 0, 0.118, 0.05, 0.126));
      hp.push(part(BASE.box, o.cop ? 0x111111 : shade(hc, 0.8), 0, 0.165, 0.13, 0.13, 0.015, 0.09, 0.12, 0, 0));
      if (o.cop) hp.push(part(BASE.box, 0xd9c36a, 0, 0.2, 0.122, 0.03, 0.03, 0.01));
    }
    const headMesh = mesh(hp);
    head.add(headMesh);

    // Limbs. Each joint is a group; meshes hang along -y. Tapered shapes:
    // deltoid, biceps, forearm narrowing to the wrist, calf, ankle.
    const k = F ? 0.86 : 1;
    const watch = rand() < 0.4 ? -1 : 0, watchC = rand() < 0.5 ? 0x1a1a1a : 0xb8a46a;
    const sockC = rand() < 0.5 ? 0xf0f0f0 : 0x222222;
    const arm = (side) => {
      const sh = new THREE.Group();
      sh.position.set(side * (F ? 0.172 : 0.19), 0.53, 0);
      const shortS = o.sleeves === 'short' && !coat;
      const ua = [part(BASE.sphere, sleeveC, 0, -0.02, 0, 0.058 * k, 0.05, 0.06 * k)];
      ua.push(taper(0.3, [[0, 0.056 * k], [0.3, 0.053 * k], [0.65, 0.046 * k], [1, 0.041 * k]], shortS ? skin : sleeveC));
      if (shortS) {
        ua.push(tube(0.15, 0.062 * k, 0.057 * k, top));
        ua.push(tube(0.014, 0.058 * k, 0.058 * k, shade(top, 0.88), -0.138));
      }
      if (o.cop) ua.push(part(BASE.box, 0xd9c36a, side * 0.05, -0.08, 0, 0.005, 0.05, 0.05));
      sh.add(mesh(ua));
      const el = new THREE.Group();
      el.position.y = -0.28;
      sh.add(el);
      const foreC = shortS ? skin : sleeveC;
      const fa = [taper(0.25, [[0, 0.042 * k], [0.22, 0.045 * k], [0.6, 0.036 * k], [1, 0.028 * k]], foreC)];
      if (foreC !== skin) fa.push(part(BASE.cyl, shade(foreC, 0.85), 0, -0.225, 0, 0.036 * k, 0.03, 0.036 * k));
      else if (side === watch) fa.push(part(BASE.cyl, watchC, 0, -0.235, 0, 0.031 * k, 0.014, 0.031 * k));
      // Hand: palm facing the thigh, four fingers slightly curled, thumb.
      fa.push(part(BASE.sphereLo, skin, 0, -0.285, 0.004, 0.021 * k, 0.04, 0.04 * k));
      const fg = finger(0.0085 * k, 0.045);
      [0.026, 0.009, -0.009, -0.025].forEach((z, i) => {
        const len = [0.92, 1, 0.96, 0.8][i];
        fa.push(part(fg, skin, side * -0.006, -0.335 + (1 - len) * 0.02, z * k, 1, len, 1, 0, 0, -side * 0.28));
      });
      fa.push(part(fg, skin, side * -0.012, -0.29, 0.036 * k, 1.1, 0.85, 1.1, -0.6, 0, -side * 0.35));
      el.add(mesh(fa));
      hips.add(sh);
      return [sh, el];
    };
    const leg = (side) => {
      const hp2 = new THREE.Group();
      hp2.position.set(side * (F ? 0.092 : 0.09), -0.04, 0);
      const pants = o.legs === 'pants';
      const thighC = o.legs === 'skirt' ? skin : bot;
      const shorts = o.legs === 'shorts';
      const th = [taper(0.46, [[0, 0.086 * k], [0.3, 0.079 * k], [0.7, 0.063 * k], [1, 0.055 * k]], shorts ? skin : thighC)];
      if (shorts) {
        th.push(tube(0.3, 0.092 * k, 0.074 * k, bot));
        th.push(tube(0.016, 0.075 * k, 0.074 * k, shade(bot, 0.85), -0.29));
      }
      if (pants) th.push(part(BASE.box, shade(bot, 0.82), side * 0.07 * k, -0.22, 0, 0.004, 0.42, 0.01));
      hp2.add(mesh(th));
      const kn = new THREE.Group();
      kn.position.y = -0.43;
      hp2.add(kn);
      const sp = pants
        ? [taper(0.42, [[0, 0.058 * k], [0.5, 0.055 * k], [1, 0.054 * k]], bot), part(BASE.cyl, shade(bot, 0.85), 0, -0.37, 0, 0.058 * k, 0.03, 0.06 * k)]
        : [taper(0.42, [[0, 0.052 * k], [0.25, 0.058 * k], [0.55, 0.047 * k], [1, 0.036 * k]], skin)];
      if (!pants) sp.push(part(BASE.cyl, sockC, 0, -0.385, 0, 0.04 * k, 0.04, 0.042 * k)); // socks
      // Shoe: rounded upper, sole, laces on sneakers.
      const sneaker = o.shoes === 0xf0f0f0 || o.shoes === 0x1f3b6b || o.shoes === 0xf2f2f2;
      sp.push(part(BASE.sphere, o.shoes, 0, -0.402, 0.04, 0.054, 0.046, 0.12));
      sp.push(part(BASE.box, sneaker ? 0xf4f4f0 : shade(o.shoes, o.shoes === 0x111111 ? 2.2 : 0.7), 0, -0.44, 0.035, 0.1, 0.022, 0.245));
      if (sneaker) {
        sp.push(part(BASE.box, o.shoes === 0xf0f0f0 || o.shoes === 0xf2f2f2 ? 0xc8c8c8 : 0xf0f0f0, 0, -0.367, 0.085, 0.03, 0.006, 0.06, 0.45, 0, 0));
        sp.push(part(BASE.box, shade(o.shoes, 0.75), 0, -0.41, -0.07, 0.07, 0.04, 0.02));
      }
      kn.add(mesh(sp));
      hips.add(hp2);
      return [hp2, kn];
    };
    [this.armL, this.elbowL] = arm(-1);
    [this.armR, this.elbowR] = arm(1);
    [this.legL, this.kneeL] = leg(-1);
    [this.legR, this.kneeR] = leg(1);

    // Pistol in the right hand (hidden unless armed), pointing along the forearm.
    this.gun = gunMesh();
    this.gun.position.set(0, -0.3, 0.03);
    this.gun.visible = false;
    this.elbowR.add(this.gun);

    root.scale.setScalar(scale * (o.build || 1) * (F ? 0.95 : 1));
    this.root = root;
    this.body = body;
    this.hips = hips;
    this.head = head;
    this.torso = torso;
    this.phase = rand() * 10;
    this.breath = rand() * 10;
    this.fall = 0; // 0 standing → 1 lying
    this.avatarName = avatarName;
    this.avatarK = 1 / root.scale.x; // the avatar keeps its own height
    this.avatar = null;
    this.hero = o.role === 'player';
    this.procMeshes = [];
    root.traverse((m) => { if (m.userData.procBody) this.procMeshes.push(m); });
    // What they carry, as meshes of their own that the avatar moves onto
    // its bones (the backpack is in the rig's torso already: the avatar
    // only gets a copy).
    this.carry = [];
    if (o.bag) this.carry.push(carryItem('back', o.bag, null));
    if (o.handbag) this.carry.push(carryItem('side', o.handbag, torso));
    if (o.shopping) this.carry.push(carryItem('handL', o.shopping, this.elbowL));
  }

  // Something more to carry (a busker's guitar on the torso, a case in
  // the left hand).
  addCarry(slot, col) {
    const c = carryItem(slot, col, slot === 'handL' ? this.elbowL : this.torso);
    this.carry.push(c);
    if (this.avatar) this.avatar.hold(true);
    return c;
  }

  // Bags out of sight (in a car's seat), or back.
  hideCarry(on) {
    if (!!this.carryHidden === on) return;
    this.carryHidden = on;
    for (const c of this.carry) c.mesh.visible = !on && !!c.mesh.parent;
  }

  // A blow: the upper body is jolted the way the force goes (nx, nz world
  // direction, k 0..1), and springs back; facing: the body's heading.
  flinch(nx, nz, k, part = 'chest', facing = 0) {
    const c = Math.cos(facing), sn = Math.sin(facing);
    this.hit = { t: 0, lx: nx * c - nz * sn, lz: nx * sn + nz * c, k: Math.min(1.2, k), part };
  }

  // How strong the flinch is now (fast in, slow out).
  hitAmount() {
    const h = this.hit;
    if (!h) return 0;
    const t = h.t;
    return h.k * (t < 0.06 ? t / 0.06 : Math.exp(-(t - 0.06) * 6));
  }

  // Keep the avatar on while something else poses the rig (a ragdoll).
  touch() { if (this.avatarName) updateAvatar(this); }

  // The simple body, hidden while the avatar is worn.
  // A full-face helmet (scooter and motorbike riders): a painted shell and a
  // dark visor, on the head (or the realistic body's skull, avatar.js hold).
  setHelmet(on, color = 0x111214) {
    if (on && !this.helmet) {
      const H = helmetGeo();
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.22, metalness: 0.25 });
      const g = new THREE.Group();
      const shell = new THREE.Mesh(H.shell, mat), visor = new THREE.Mesh(H.visor, HELMET_VISOR);
      shell.castShadow = true;
      g.add(shell, visor);
      g.position.set(0, 0.085, 0.01);
      // (over a cap: a size up, so that the cap stays inside)
      if (this.outfit && (this.outfit.hat || this.outfit.cop)) g.scale.set(1.12, 1.18, 1.12);
      this.head.add(g);
      this.helmet = g;
      if (this.avatar) this.avatar.hold(true);
    }
    if (this.helmet) this.helmet.visible = on;
    this.helmetOn = on;
    this.syncGear();
  }

  // Guns carried on the body, not in the hand: a long gun slung across the
  // back ('long' | 'sniper' | null) and a pistol in a holster on the right
  // hip (true/false). Shared geometries; the avatar moves them onto its own
  // bones (AvatarRig.hold).
  setSlung(long, side) {
    if (long && !this.slung) {
      const m = new THREE.Mesh(gunGeo('long'), BODY_MAT);
      m.castShadow = true; m.userData.shared = true;
      this.slung = m;
      this.torso.add(m);
      m.position.set(0, 0.3, -0.13); m.rotation.set(Math.PI, 0, 0.62);
      if (this.avatar) this.avatar.hold(true);
    }
    if (side && !this.holster) {
      const m = new THREE.Mesh(holsterGeo(), BODY_MAT);
      m.castShadow = true; m.userData.shared = true;
      this.holster = m;
      this.hips.add(m);
      m.position.set(0.19, -0.02, -0.02);
      if (this.avatar) this.avatar.hold(true);
    }
    if (this.slung) {
      this.slung.visible = !!long;
      if (long && this.slungKind !== long) { this.slung.geometry = gunGeo(long); this.slungKind = long; }
    }
    if (this.holster) this.holster.visible = !!side;
  }

  // A black knit balaclava with an eye slit (the player's, K).
  setMask(on) {
    if (on && !this.mask) {
      const m = new THREE.Mesh(maskGeo(), MASK_MAT);
      m.castShadow = true; m.userData.shared = true;
      m.position.set(0, 0.085, 0.01);
      this.head.add(m);
      this.mask = m;
      if (this.avatar) this.avatar.hold(true);
    }
    if (this.mask) this.mask.visible = on;
    this.maskOn = on;
    this.syncGear();
  }

  // A hat and sunglasses (the hero's, entities/clothes.js gearGroup): on the
  // skull like the balaclava; off under a helmet, the glasses off under the
  // balaclava.
  setGear(group) {
    if (this.gear) this.gear.removeFromParent();
    this.gear = group;
    if (group) {
      group.position.set(0, 0.085, 0.01);
      this.head.add(group);
      if (this.avatar) this.avatar.hold(true);
    }
    this.syncGear();
  }

  syncGear() {
    const g = this.gear;
    if (!g) return;
    g.visible = !this.helmetOn;
    for (const m of g.children) if (m.userData.slot === 'glasses') m.visible = !this.maskOn;
  }

  showBody(on) {
    for (const m of this.procMeshes) m.visible = on;
  }

  // The geometries go a few per frame (disposeSome): a whole street of
  // people leaving at once (a door into a shop) freed hundreds of buffers in
  // one frame.
  dispose() {
    releaseAvatar(this);
    this.root.traverse((m) => { if (m.isMesh && m.geometry !== GUN_GEO && !m.userData.shared) GONE.push(m.geometry); });
  }

  // A food-delivery rider's insulated box on the back (no brand).
  setDeliveryBag(color) {
    if (!this.delivery) {
      const g = DELIVERY_GEO || (DELIVERY_GEO = (() => { const b = new THREE.BoxGeometry(0.4, 0.42, 0.27); b.userData.shared = true; return b; })());
      const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
      m.userData.shared = true;
      m.castShadow = true;
      m.position.set(0, 0.36, -0.26);
      this.torso.add(m);
      this.delivery = m;
    }
    this.delivery.visible = true;
  }

  // A cardboard parcel held in front in both hands (state 'carry').
  setParcel(on) {
    if (!this.parcel && on) {
      const g = PARCEL_GEO || (PARCEL_GEO = (() => { const b = new THREE.BoxGeometry(0.44, 0.3, 0.34); b.userData.shared = true; return b; })());
      const m = new THREE.Mesh(g, PARCEL_MAT || (PARCEL_MAT = new THREE.MeshStandardMaterial({ color: 0xa47d52, roughness: 0.9 })));
      m.userData.shared = true;
      m.castShadow = true;
      m.position.set(0, 0.12, 0.36);
      this.torso.add(m);
      this.parcel = m;
    }
    if (this.parcel) this.parcel.visible = !!on;
  }

  // Umbrella held in the left hand, canopy kept level over the head.
  setUmbrella(on) {
    if (!on) { if (this.umbrella) this.umbrella.visible = false; return; }
    if (!this.umbrella) {
      const color = rand.pick(UMB_COLORS);
      const m = new THREE.Mesh(umbrellaGeo(color), UMB_MAT);
      m.userData.shared = true;
      m.userData.umbColor = color;
      m.castShadow = true;
      m.position.set(-0.17, 0.19, 0.34);
      this.hips.add(m);
      this.umbrella = m;
    }
    this.umbrellaInside(false);
    this.umbrella.visible = true;
  }

  // Turned inside out by a squall (systems/wind.js), or set right.
  umbrellaInside(on) {
    const m = this.umbrella;
    if (!m || !!m.userData.inside === on) return;
    m.userData.inside = on;
    m.geometry = umbrellaGeo(m.userData.umbColor ?? UMB_COLORS[0], on);
  }

  // Swap what the right hand holds: 'pistol' | 'smg' | 'long' | 'sniper' | 'grenade' | 'molotov'.
  setGun(kind) {
    if (this.gunKind === kind) return;
    this.gunKind = kind;
    this.gun.geometry = gunGeo(kind);
  }

  // speed m/s; state: 'idle' | 'walk' | 'run' | 'aim' | 'hands' | 'dead' | 'punch' | 'phone' | 'sit' | 'work' | 'crouch'
  // | 'lift' (dumbbell curls) | 'box' (jabs) | 'bench' (bench press, lying) | 'pullup' (hanging from a bar)
  animate(dt, speed, state, punchT = 0) {
    // Read by the avatar (motion capture clips): what the game plays now.
    this.animState = state; this.animSpeed = speed; this.animClock = (this.animClock || 0) + dt;
    if (this.hit && (this.hit.t += dt) > 0.8) this.hit = null;
    if (this.land && (this.land.t += dt) > 0.45) this.land = null;
    const run = speed > 3.2;
    this.phase += dt * (run ? 11 : 7.5) * Math.min(1.4, Math.max(speed, 0.0) / (run ? 5.5 : 1.5));
    this.breath += dt * 1.6;
    const s = Math.sin(this.phase), c = Math.cos(this.phase);
    const amp = speed < 0.1 ? 0 : run ? 0.85 : 0.5;
    if (state === 'dead' || state === 'bench') this.fall = Math.min(1, this.fall + dt * 3);
    else this.fall = Math.max(0, this.fall - dt * 3);
    this.body.rotation.x = -this.fall * Math.PI / 2;
    this.body.position.y = this.fall * 0.15;
    // Legs: hip swing, knee flex during the swing phase.
    this.legL.rotation.x = s * amp;
    this.legR.rotation.x = -s * amp;
    const kf = run ? 1.5 : 0.9;
    this.kneeL.rotation.x = amp ? 0.08 + Math.max(0, -c) * amp * kf : 0.03;
    this.kneeR.rotation.x = amp ? 0.08 + Math.max(0, c) * amp * kf : 0.03;
    this.legL.rotation.z = this.legR.rotation.z = 0;
    this.hips.position.y = 0.95 + Math.abs(c) * amp * 0.05 - (amp ? 0.02 : 0);
    this.hips.rotation.x = run ? 0.14 : 0; this.hips.rotation.z = 0;
    this.hips.rotation.y = s * amp * 0.12;
    this.torso.rotation.y = -s * amp * 0.1;
    this.head.rotation.y = s * amp * 0.06;
    this.head.rotation.x = 0;
    this.torso.scale.y = 1 + (amp ? 0 : Math.sin(this.breath) * 0.006);
    this.torso.rotation.x = 0; this.torso.rotation.z = 0;
    let al = -s * amp * 0.75, ar = s * amp * 0.75, alz = 0.08, arz = -0.08;
    let el = -(0.18 + (run ? 0.95 : 0.25) * (amp ? 1 : 0.4)), er = el;
    if (this.drunkK > 0.01 && (state === 'walk' || state === 'idle')) {
      // Drunk: rolling, slumped, arms loose.
      const ph = this.animClock * 1.55 + (this.drunkPh || 0), k = this.drunkK;
      this.torso.rotation.z = 0.16 * k * Math.sin(ph); this.torso.rotation.x = 0.1 * k;
      this.head.rotation.z = -0.1 * k * Math.sin(ph + 0.6); this.head.rotation.x = 0.12 * k;
      alz += 0.15 * k; arz -= 0.15 * k;
    }
    if (state === 'escorted') { al = ar = 0.45; alz = 0.32; arz = -0.32; el = er = -0.75; this.head.rotation.x = 0.18; } // cuffed behind the back, walked off
    if (state === 'aim') { ar = -Math.PI / 2; arz = 0; er = 0; al = -Math.PI / 2.15; alz = 0.62; el = -0.3; } // two-handed grip: the left hand comes under the right
    if (state === 'aim' && this.shield) { al = -1.15; alz = 0.95; el = -1.25; } // the left arm locked round a hostage's chest
    else if (state === 'guard') {
      // Fists up before the face, elbows in, chin down.
      al = -1.0; ar = -1.0; el = er = -2.05; alz = 0.6; arz = -0.6;
      this.head.rotation.x = 0.12;
      this.legL.rotation.x += -0.15; this.legR.rotation.x += 0.12; this.kneeL.rotation.x += 0.15; this.kneeR.rotation.x += 0.15;
    }
    else if (state === 'reload') {
      // Gun held low in front, the left hand down to the belt for a fresh
      // magazine, up into the grip, a slap; eyes on the gun.
      const k = Math.min(1, Math.max(0, punchT));
      ar = -0.55; er = -1.0; arz = 0.05;
      if (k < 0.3) { const u = k / 0.3; al = -0.6 + 0.8 * u; el = -1.3 + 1.0 * u; alz = 0.35 - 0.25 * u; }
      else if (k < 0.7) { const u = (k - 0.3) / 0.4, e = u * u * (3 - 2 * u); al = 0.2 - 0.85 * e; el = -0.3 - 0.95 * e; alz = 0.1 + 0.45 * e; }
      else { const u = (k - 0.7) / 0.3; al = -0.65 + Math.sin(u * Math.PI) * 0.15; el = -1.25; alz = 0.55; }
      this.head.rotation.x = 0.35; this.torso.rotation.y = -0.15;
    }
    else if (state === 'hands') { al = ar = Math.PI * 0.92; alz = 0.3; arz = -0.3; el = er = -0.5; }
    else if (state === 'choke') {
      // Arm round the neck in front, the other hand locking it.
      al = -1.2; ar = -1.5; alz = -0.35; arz = 0.55; el = -1.1; er = -0.7;
      this.torso.rotation.x = 0.12; this.head.rotation.x = 0.15;
    } else if (state === 'choked') {
      // Clawing at the arm round the neck, sagging as it goes on.
      const k = this.chokeK || 0, w = Math.sin((this.animClock || 0) * 14) * 0.2 * (1 - k);
      al = -1.05 + w; ar = -1.05 - w; alz = -0.2; arz = 0.2; el = er = -2.35;
      this.torso.rotation.x = -0.15 - 0.1 * k; this.head.rotation.x = -0.3;
      if (k > 0.75) { al = ar = -0.3; el = er = -0.2; }
    }
    else if (state === 'carry') { al = ar = -1.0; el = er = -1.15; alz = 0.14; arz = -0.14; }
    else if (state === 'give') {
      // Something handed over at arm's length, chest high (a street deal:
      // the box one way, the notes the other): the right hand out, a nod
      // forward, the left hand low by the hip.
      ar = -1.2; er = -0.42; arz = 0.1; al = -0.12; el = -0.35; alz = 0.08;
      this.torso.rotation.x = 0.08; this.head.rotation.x = 0.16;
    }
    else if (state === 'drag' || state === 'dragIdle' || state === 'dragAim') {
      // Hauling a body by the arms, walking backwards: bent over it, knees
      // bent, both hands low in front; the stride runs the other way.
      this.legL.rotation.x = -s * amp * 0.7 - 0.25; this.legR.rotation.x = s * amp * 0.7 - 0.25;
      this.kneeL.rotation.x += 0.4; this.kneeR.rotation.x += 0.4;
      this.hips.position.y = 0.84; this.hips.rotation.x = 0.15;
      this.torso.rotation.x = 0.6; this.head.rotation.x = -0.35;
      al = ar = -0.2; el = er = -0.25; alz = 0.16; arz = -0.16;
      // (a hurt colleague hauled by the collar: the other hand fires one-handed)
      if (state === 'dragAim') { al = -0.3; alz = 0.08; el = -0.15; ar = -1.45; arz = -0.05; er = 0; this.torso.rotation.x = 0.5; this.head.rotation.x = -0.2; }
    }
    else if (state === 'atm') {
      // At a cash machine: the right hand on the keypad, tapping; the left
      // low, holding the card or the wallet.
      const tap = Math.max(0, Math.sin(performance.now() * 0.012)) * 0.07;
      ar = -0.95 + tap; er = -1.2 - tap; arz = 0.12; al = -0.3; el = -0.7; alz = 0.08;
    }
    else if (state === 'pocket') {
      // A hand slipped into someone's pocket from behind: leaning in a
      // little, the right hand low and forward, fingers working.
      const f = Math.sin(performance.now() * 0.009) * 0.05;
      this.torso.rotation.x = 0.16; this.head.rotation.x = 0.3;
      ar = -0.62 + f; er = -0.45 - f; arz = 0.22; al = 0.05; el = -0.25; alz = 0.08;
    }
    else if (state === 'fist') { const f = Math.max(0, Math.sin((this.animClock || 0) * 6.3)); ar = -2.5 - 0.35 * f; arz = 0.18; er = -0.55 + 0.4 * f; this.head.rotation.x = -0.12; } // a fist raised, punched up with the chant
    else if (state === 'hail') { ar = -2.65 + Math.sin((this.animClock || 0) * 7) * 0.12; arz = 0.3; er = -0.3; }
    else if (state === 'pick') {
      // Bent down for something on the ground, one hand reaching it.
      this.hips.position.y = 0.66; this.hips.rotation.x = 0.2;
      this.legL.rotation.x = -0.95; this.kneeL.rotation.x = 1.55;
      this.legR.rotation.x = -0.6; this.kneeR.rotation.x = 1.3;
      this.torso.rotation.x = 0.75;
      ar = -0.95; arz = -0.1; er = -0.15; al = -0.35; alz = 0.25; el = -0.9;
      this.head.rotation.x = 0.2;
    }
    else if (state === 'stomp') {
      // A kick stamped down on someone on the ground: the knee comes up,
      // the boot drives down, then back; arms out for balance.
      const k = Math.min(1, punchT);
      const up = k < 0.42 ? Math.sin((k / 0.42) * Math.PI / 2) : k < 0.6 ? 1 - (k - 0.42) / 0.18 : 0;
      const back = k < 0.6 ? 0 : (k - 0.6) / 0.4;
      this.legR.rotation.x = -1.25 * up - 0.45 * (1 - up) * (1 - back);
      this.kneeR.rotation.x = 1.7 * up + 0.15;
      this.legL.rotation.x = 0.12; this.kneeL.rotation.x = 0.2 + 0.15 * up;
      this.hips.position.y = 0.93 - 0.05 * (1 - up) * (1 - back);
      this.torso.rotation.x = -0.18 * up + 0.22 * (1 - up) * (1 - back);
      al = -0.45; alz = 0.55 + 0.2 * up; el = -0.5; ar = -0.35; arz = -0.6 - 0.2 * up; er = -0.5;
      this.head.rotation.x = 0.45;
    }
    else if (state === 'punch') { const k = Math.sin(Math.min(1, punchT) * Math.PI); ar = -Math.PI / 2 * k - 0.2; er = -(1 - k) * 1.6; al = -0.5; el = -1.8; }
    else if (state === 'smash') {
      // A blow brought down on a display case (the gun butt, or the fist):
      // the right arm up high, then down hard with the body behind it, a
      // moment on the glass, back up; the left arm out for balance.
      const k = Math.min(1, punchT);
      let a, e2, lean;
      if (k < 0.45) { const u = k / 0.45, s = u * u * (3 - 2 * u); a = -0.3 - 2.4 * s; e2 = -0.4 - 0.9 * s; lean = -0.12 * s; }
      else if (k < 0.58) { const u = (k - 0.45) / 0.13, s = u * u; a = -2.7 + 2.2 * s; e2 = -1.3 + 1.2 * s; lean = -0.12 + 0.52 * s; }
      else if (k < 0.75) { a = -0.5; e2 = -0.1; lean = 0.4; }
      else { const u = (k - 0.75) / 0.25, s = u * u * (3 - 2 * u); a = -0.5 + 0.2 * s; e2 = -0.1 - 0.3 * s; lean = 0.4 * (1 - s); }
      ar = a; er = e2; arz = 0.1; al = -0.35; el = -0.6; alz = 0.4;
      // (the lean in the hips: an avatar's spine follows them)
      this.hips.rotation.x = lean * 0.75; this.torso.rotation.x = lean * 0.25; this.head.rotation.x = 0.25 + lean * 0.3;
      // (the legs kept under him: the hips' lean taken back off the thighs)
      this.legL.rotation.x = -0.22 - lean * 0.75; this.kneeL.rotation.x = 0.3; this.legR.rotation.x = 0.12 - lean * 0.75;
    }
    else if (state === 'cue') {
      // Down on a pool shot: bent low over the cue (the lean in the hips,
      // legs kept under him), the left arm out along the cloth as the
      // bridge, the right forearm hanging from the elbow and swinging the
      // cue; punchT: practice strokes up to 0.75, back, then through.
      const lean = 0.95, sw = cueSwing(punchT);
      this.hips.rotation.x = lean * 0.75; this.torso.rotation.x = lean * 0.25;
      this.hips.position.y = 0.91;
      this.legL.rotation.x = -0.28 - lean * 0.75; this.kneeL.rotation.x = 0.38;
      this.legR.rotation.x = 0.16 - lean * 0.75; this.kneeR.rotation.x = 0.06;
      this.legL.rotation.z = 0.06; this.legR.rotation.z = -0.1;
      al = -1.8; el = -0.14; alz = -0.16;
      ar = 0.5; arz = -0.2; er = -1.5 + sw;
      this.torso.rotation.y = -0.12;
      this.head.rotation.x = -0.78;
    }
    else if (state === 'swing') {
      // Two-handed swing (bat, stick): wind up over the shoulder, sweep across.
      const k = Math.min(1, punchT), wind = k < 0.32, u = wind ? k / 0.32 : (k - 0.32) / 0.68;
      const e = wind ? u * u * (3 - 2 * u) : 1 - (1 - u) * (1 - u);
      // Wind-up: elbows bent, the bat up behind the head. Strike: the
      // arms straighten and the shoulders turn through, bat level.
      if (wind) {
        this.torso.rotation.y = 0.95 * e;
        ar = -0.7 - 1.1 * e; er = -0.5 - 1.3 * e; arz = 0.15;
        al = -0.7 - 1.0 * e; el = -0.7 - 1.1 * e; alz = 0.55;
      } else {
        this.torso.rotation.y = 0.95 - 1.95 * e;
        const x = Math.min(1, e * 1.6); // the elbows open first
        ar = -1.8 + 0.4 * e; er = -1.8 + 1.7 * x; arz = 0.15 + 0.25 * e;
        al = -1.7 + 0.45 * e; el = -1.8 + 1.6 * x; alz = 0.55;
      }
      this.legL.rotation.x = -0.25; this.legR.rotation.x = 0.2; this.kneeL.rotation.x = 0.25;
    } else if (state === 'stab') {
      // Knife: short forward thrust from the hip.
      const k = Math.sin(Math.min(1, punchT) * Math.PI);
      ar = -0.5 - 0.9 * k; er = -1.5 * (1 - k) - 0.1; arz = -0.05;
      al = -0.6; el = -1.6; alz = 0.25;
      this.torso.rotation.y = -0.35 * k;
    }
    else if (state === 'phone') { ar = -0.35; arz = -0.35; er = -2.4; }
    else if (state === 'cup') {
      // A coffee carried along, the forearm level, up to the lips for a sip
      // now and then (sipK 0..1).
      const k = this.sipK || 0;
      ar = -0.2 - 0.85 * k; arz = -0.05 - 1.1 * k; er = -1.35 - 1.15 * k;
      this.head.rotation.x = -0.15 * k;
    }
    else if (state === 'pour') {
      // Petrol from a jerrycan: the arm out and down, the can tipped forward
      // (the gun mesh turned in the hand), the left hand steadying its base.
      ar = -0.55; arz = -0.1; er = -0.15;
      al = -0.5; alz = 0.45; el = -0.55;
      this.torso.rotation.x = 0.16; this.head.rotation.x = 0.32;
    }
    else if (state === 'smoke') {
      // A cigarette: the hand up to the lips now and then (smokeK 0..1), the
      // other arm folded under the elbow.
      const k = this.smokeK || 0;
      ar = -0.3 - 0.75 * k; arz = 0.05 - 1.15 * k; er = -1.2 - 1.3 * k;
      al = -0.3; alz = 0.4; el = -1.45;
      this.head.rotation.x = -0.12 * k;
    }
    else if (state === 'photo') { ar = -1.25; arz = 0.12; er = -0.55; al = -0.9; alz = -0.25; el = -1.3; this.head.rotation.x = 0.08; }
    else if (state === 'guitar') {
      // Playing: the left hand up the neck out to the side, the right
      // strumming over the sound hole; a nod to the beat.
      const st = Math.sin(this.animClock * 13);
      al = -0.75; alz = -0.5; el = -0.65;
      ar = -0.05 + 0.08 * st; arz = -0.3; er = -1.25 - 0.15 * st;
      this.head.rotation.x = 0.18 + 0.05 * Math.sin(this.animClock * 6.5);
    }
    else if (state === 'fish') {
      // A rod (systems/fishing.js): the right hand on the grip in front of
      // the belly, the left on the reel; raised against a fish, swung back
      // over the shoulder to cast, a fish held up in both hands.
      const P = this.fishPose || {}, up = P.up || 0, k = P.cast || 0;
      ar = -0.3 - 0.35 * up; er = -0.85 - 0.2 * up; arz = -0.1;
      al = -0.45 - 0.3 * up; el = -1.05; alz = 0.42;
      if (P.reel) { const sp = P.spin || 0; el += Math.sin(sp) * 0.22; al += Math.cos(sp) * 0.1; }
      if (k > 0) { ar = lerp(ar, -2.7, k); er = lerp(er, -0.7, k); al = lerp(al, -1.9, k); el = lerp(el, -1.2, k); alz = lerp(alz, 0.3, k); }
      if (P.show) { ar = al = -1.1; er = el = -0.6; alz = 0.32; arz = -0.32; }
      this.torso.rotation.y = (P.lean || 0) * 0.22;
      this.torso.rotation.x = -0.1 * up + 0.06 * k;
      this.head.rotation.x = 0.16 - 0.1 * up;
    }
    else if (state === 'selfie') { ar = -1.7; arz = 0.6; er = -0.1; al = 0.05; el = -0.3; this.head.rotation.x = -0.04; }
    else if (state === 'talk') {
      // Conversation: hands move with the words, a nod now and then.
      const t = this.breath * 2.2;
      ar = -0.35 + Math.sin(t) * 0.25; er = -1.2 + Math.sin(t * 1.7) * 0.35; arz = -0.15;
      al = -0.15 + Math.sin(t * 0.8 + 1) * 0.15; el = -0.6 + Math.cos(t * 1.3) * 0.3;
      this.head.rotation.x = Math.max(0, Math.sin(t * 0.9)) * 0.12;
      this.head.rotation.y = Math.sin(t * 0.5) * 0.15;
    } else if (state === 'look') {
      // Window shopping: hands behind the back, head tilted.
      al = ar = 0.4; alz = 0.22; arz = -0.22; el = er = -0.15;
      this.head.rotation.x = 0.12;
      this.head.rotation.y = Math.sin(this.breath * 0.4) * 0.35;
    }
    else if (state === 'dead') { al = -2.8; ar = -2.6; el = er = -0.2; this.legL.rotation.x = 0.1; this.legR.rotation.x = -0.15; this.kneeL.rotation.x = 0.2; this.kneeR.rotation.x = 0.05; }
    else if (state === 'lift') {
      // Alternate dumbbell curls, elbows tucked.
      const t = performance.now() * 0.0035;
      al = ar = -0.12; alz = 0.12; arz = -0.12;
      el = -0.25 - (Math.sin(t) * 0.5 + 0.5) * 2.0; er = -0.25 - (Math.sin(t + Math.PI) * 0.5 + 0.5) * 2.0;
    } else if (state === 'box') {
      // Guard up, quick alternating jabs.
      const t = performance.now() * 0.009;
      const kl = Math.max(0, Math.sin(t)) ** 2, kr = Math.max(0, -Math.sin(t)) ** 2;
      al = -1.1 - kl * 0.45; el = -2.0 + kl * 1.9; alz = 0.18;
      ar = -1.1 - kr * 0.45; er = -2.0 + kr * 1.9; arz = -0.18;
      this.torso.rotation.y = (kl - kr) * 0.25;
      this.hips.position.y = 0.92 + Math.abs(Math.sin(t * 0.5)) * 0.03;
      this.legL.rotation.x = -0.25; this.legR.rotation.x = 0.2; this.kneeL.rotation.x = 0.3; this.kneeR.rotation.x = 0.25;
    } else if (state === 'bench') {
      // Lying on the back, pressing the bar straight up.
      const k = Math.sin(performance.now() * 0.003) * 0.5 + 0.5;
      al = ar = -Math.PI / 2 + 0.05; alz = 0.25; arz = -0.25;
      el = er = -1.7 * (1 - k);
      // Lying: thighs along the bench, shins hanging to the floor.
      this.legL.rotation.x = this.legR.rotation.x = 0.35; this.kneeL.rotation.x = this.kneeR.rotation.x = 1.25;
      this.legL.rotation.z = 0.12; this.legR.rotation.z = -0.12;
    } else if (state === 'pullup') {
      const k = Math.sin(performance.now() * 0.0028) * 0.5 + 0.5;
      al = ar = Math.PI * 0.95; alz = 0.35; arz = -0.35; el = er = -0.2 - k * 1.6;
      this.hips.position.y = 0.95 + k * 0.45;
      this.legL.rotation.x = this.legR.rotation.x = 0.1; this.kneeL.rotation.x = this.kneeR.rotation.x = 0.6;
    }
    if (state === 'jump') {
      // In the air: one knee drawn up, the other leg trailing, arms out for balance.
      this.legL.rotation.x = -0.85; this.kneeL.rotation.x = 1.25;
      this.legR.rotation.x = 0.3; this.kneeR.rotation.x = 0.7;
      this.hips.rotation.x = 0.1; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.hips.position.y = 0.95;
      al = -0.75; alz = 0.45; el = -0.6; ar = 0.35; arz = -0.4; er = -0.5;
    }
    if (state === 'drive') {
      // Seated at the wheel: legs forward, hands on the rim, turning with it.
      const st = this.steer || 0;
      this.hips.position.y = 0.5; this.hips.rotation.x = 0; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      // Thrown forward under braking, back when it pulls, out of the turn.
      this.torso.rotation.x = -0.12 - clamp((this.lonG || 0) * 0.008, -0.12, 0.14);
      this.torso.rotation.z = clamp(-(this.latG || 0) * 0.016, -0.16, 0.16);
      // Thighs a little down, shins down to the floor (0.43 and 0.45 long):
      // where the floor is close under the seat (a low car), the legs reach
      // forward more and the knees bend less.
      let tilt = 0.25, knee = 0.9;
      const drop = this.seatDrop;
      if (drop != null && drop < 0.52) {
        tilt = clamp(0.25 * drop / 0.52, 0.02, 0.25);
        const th = Math.asin(clamp((drop - 0.43 * Math.sin(tilt)) / 0.45, 0, 1));
        knee = clamp(th - tilt, 0.05, 0.9);
      }
      this.legL.rotation.x = this.legR.rotation.x = -Math.PI / 2 + tilt;
      this.kneeL.rotation.x = this.kneeR.rotation.x = knee;
      // Hands at ten to two on the rim, carried round as the wheel turns
      // (it turns ~5× the road wheels; + is left, anticlockwise to the driver).
      {
        const th = clamp(st * 5.2, -1.1, 1.1), R = 0.17, k = 1 / 0.55;
        const dL = 2.7, dR = 0.44; // rim angles from the driver's right, anticlockwise
        const uL = R * (Math.cos(dL + th) - Math.cos(dL)), vL = R * (Math.sin(dL + th) - Math.sin(dL));
        const uR = R * (Math.cos(dR + th) - Math.cos(dR)), vR = R * (Math.sin(dR + th) - Math.sin(dR));
        al = -1.05 - vL * k; alz = -0.18 + uL * k;
        ar = -1.05 - vR * k; arz = 0.18 + uR * k;
        el = er = -0.55;
      }
      this.head.rotation.y = st * 0.4;
      if (this.passenger) {
        // The passenger: no wheel to hold, the hands in the lap, the head
        // turning now and then to the window.
        al = ar = -0.62; alz = 0.12; arz = -0.12; el = er = -0.95;
        this.head.rotation.y = 0.35 * Math.sin((this.animClock || 0) * 0.23) * Math.sin((this.animClock || 0) * 0.07);
      }
      const rv = this.revK || 0;
      if (rv > 0.01) {
        // Reversing: torso and head turned round over the right shoulder.
        this.torso.rotation.y = -0.45 * rv;
        this.head.rotation.y = st * 0.4 * (1 - rv) - 1.05 * rv;
        this.head.rotation.x = -0.05 * rv;
      }
      if (this.braceK > 0.01) {
        // Bracing for a crash: pressed back into the seat, head against the
        // rest, chin tucked, the face turned a little away.
        const b = this.braceK;
        this.torso.rotation.x += (0.08 - this.torso.rotation.x) * b;
        this.head.rotation.y *= 1 - b; this.head.rotation.y -= 0.3 * b;
        this.head.rotation.x = 0.12 * b;
      }
      if (this.boomBpm > 0 && !this.drivePhone) {
        // Music on loud: the head nods on the beat, the shoulders with it.
        const b = Math.sin(this.animClock * Math.PI * this.boomBpm / 60);
        this.head.rotation.x += 0.12 * b * b - 0.03;
        this.torso.rotation.x += 0.02 * b;
      }
      if (this.hotwireK > 0.01) {
        // Hotwiring: bent down under the steering column, both hands at the
        // wires, the head down to see them (a twitch as they touch).
        const k = this.hotwireK, w = Math.sin(this.animClock * 11) * 0.07;
        this.torso.rotation.x += 0.42 * k; this.torso.rotation.z *= 1 - k;
        this.head.rotation.x = 0.5 * k; this.head.rotation.y *= 1 - k;
        al += (-0.62 - al) * k; alz += (-0.06 - alz) * k; el += (-1.4 + w - el) * k;
        ar += (-0.66 - ar) * k; arz += (0.08 - arz) * k; er += (-1.3 - w - er) * k;
      }
      if (this.drivePhone === 'ear') { ar = -0.35; arz = -0.35; er = -2.4; }
      else if (this.drivePhone === 'text') { ar = -0.75; arz = 0.25; er = -1.45; this.head.rotation.x = 0.4; }
      if (this.gestT > 0) {
        // Hooted at: a fist shaken out of the window, or the right hand
        // thrown up off the wheel, a look back over the shoulder.
        this.gestT -= dt;
        const e = Math.min(1, this.gestT * 3), w = Math.sin(this.animClock * 17) * 0.18 * e;
        if (this.gestK === 'fist') { al = -1.65 * e + al * (1 - e); alz = -0.95 * e + alz * (1 - e); el = -1.3 * e + w; this.head.rotation.y = 0.55 * e; }
        else { ar = -1.45 * e + ar * (1 - e); arz = 0.35 * e + arz * (1 - e); er = -1.2 * e + w; this.head.rotation.y = 0.35 * e; }
      }
      if (this.handsUp) {
        // Held up at gunpoint: both hands up by the head, under the roof.
        al = ar = -2.15; alz = -0.5; arz = 0.5; el = er = -1.05;
        this.head.rotation.y = 0.35;
      }
      if (this.driveAim != null) {
        // Shooting from the seat: the body turns to the window, the gun arm out.
        // (the arms hang from the hips: raised level, the arm's own z turn
        // swings it round to the aim)
        const a = this.driveAim;
        this.torso.rotation.y = clamp(a * 0.4, -0.5, 0.5);
        this.head.rotation.y = clamp(a - this.torso.rotation.y, -0.9, 0.9);
        ar = -Math.PI / 2; arz = clamp(-a, -1.7, 1.7); er = 0;
      }
    } else if (state === 'ride' || state === 'pillion') {
      // Astride a scooter: feet on the floor, hands on the grips (the
      // passenger holds the grab rail behind).
      const st = this.steer || 0, rider = state === 'ride';
      // The rider leans the whole upper body towards the bars (arms and head
      // hang from the hips); the thighs are turned back by the same angle.
      const lean = rider ? 0.3 : 0;
      this.hips.position.y = 0.5; this.hips.rotation.x = lean; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.torso.rotation.x = rider ? 0 : 0.05;
      this.legL.rotation.x = this.legR.rotation.x = -Math.PI / 2 + (rider ? 0.3 : 0.5) - lean;
      this.kneeL.rotation.x = this.kneeR.rotation.x = rider ? 1.3 : 1.5;
      this.legL.rotation.z = rider ? 0.1 : 0.2; this.legR.rotation.z = rider ? -0.1 : -0.2;
      if (rider) {
        al = -1.1 - st * 0.3; ar = -1.1 + st * 0.3; alz = 0.18; arz = -0.18; el = er = -0.25;
        this.head.rotation.y = st * 0.35;
        this.head.rotation.x = -lean;
        if (this.driveAim != null) {
          const a = this.driveAim;
          this.torso.rotation.y = clamp(a * 0.4, -0.5, 0.5);
          this.head.rotation.y = clamp(a - this.torso.rotation.y, -0.9, 0.9);
          ar = -Math.PI / 2 - lean; arz = clamp(-a, -1.7, 1.7); er = 0;
        }
      } else {
        al = ar = 0.25; alz = 0.3; arz = -0.3; el = er = -0.2;
      }
    } else if (state === 'cuffed') {
      // On both knees, hands laced behind the head (punchT: how far down).
      const k = punchT || 0;
      this.hips.position.y = 0.95 - 0.44 * k; this.hips.rotation.x = 0; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.torso.rotation.x = 0.05;
      this.legL.rotation.x = this.legR.rotation.x = -0.05 * k;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 1.5 * k;
      this.legL.rotation.z = -0.06; this.legR.rotation.z = 0.06;
      al = ar = 2.95; alz = 0.45; arz = -0.45; el = er = -2.25;
      this.head.rotation.x = 0.2;
    } else if (state === 'skate') {
      // Across a skateboard, left foot forward: hips turned side-on to the
      // way it goes, knees soft, arms out a little, the head looking ahead.
      // Pushing (skatePush), the body turns to face the way, the back foot
      // comes off and pushes along the road (skatePh); stopped, it stays
      // down (scootDown); an ollie (ollieK) tucks the knees up.
      const st = this.steer || 0, d = this.scootDown || 0, pk = Math.max(this.skatePush || 0, d), ph = (this.skatePh || 0) * Math.PI * 2, ok = this.ollieK || 0;
      const side = -1.35 * (1 - pk) - 0.3 * pk;
      this.hips.rotation.y = side; this.torso.rotation.y = 0.15 * (1 - pk);
      this.head.rotation.y = -side * 0.85 - 0.12; this.head.rotation.x = 0.08;
      this.hips.position.y = 0.87 - 0.05 * pk - 0.08 * ok;
      this.hips.rotation.x = 0.05 + 0.1 * pk; this.torso.rotation.x = 0.08 + 0.12 * pk;
      this.torso.rotation.z = -st * 0.3 * (1 - pk);
      // (side-on: the feet apart along the board)
      const swing = (1 - d) * Math.sin(ph), lift = (1 - d) * Math.max(0, -Math.cos(ph));
      // (the rig's legL hangs at −x: turned side-on it is the back foot,
      // the one that pushes)
      this.legL.rotation.z = -0.2 * (1 - pk) + 0.1 * pk; this.legR.rotation.z = 0.2 * (1 - pk) - 0.02 * pk;
      this.legR.rotation.x = -0.3 * (1 - pk) - 0.15 * pk - 0.5 * ok; this.kneeR.rotation.x = 0.55 * (1 - pk) + 0.5 * pk + 1.0 * ok;
      this.legL.rotation.x = -0.3 * (1 - pk) + pk * (0.05 + 0.32 * swing) - 0.5 * ok; this.kneeL.rotation.x = 0.55 * (1 - pk) + pk * (0.1 + 0.35 * lift) + 1.0 * ok;
      al = -0.15 - 0.25 * pk * swing; ar = 0.1 + 0.25 * pk * swing; alz = 0.55 * (1 - pk) + 0.15; arz = -0.55 * (1 - pk) - 0.15; el = er = -0.3;
      if (ok > 0) { alz += 0.4 * ok; arz -= 0.4 * ok; }
    } else if (state === 'scoot') {
      // Standing on a kick scooter's deck: the left foot ahead of the right,
      // knees soft, leaning a little into the bars, hands on the grips;
      // stopped, the right foot comes down to the road (scootDown).
      const st = this.steer || 0, d = this.scootDown || 0;
      this.hips.position.y = 0.9 - 0.06 * d; this.hips.rotation.x = 0.06; this.hips.rotation.y = 0.12 * (1 - d); this.torso.rotation.y = -0.12 * (1 - d);
      this.torso.rotation.x = 0.06;
      this.legL.rotation.x = -0.16 - 0.1 * d; this.kneeL.rotation.x = 0.2 + 0.12 * d;
      this.legR.rotation.x = 0.16 - 0.1 * d; this.kneeR.rotation.x = 0.2 - 0.12 * d;
      this.legL.rotation.z = 0.02; this.legR.rotation.z = -0.02 - 0.3 * d;
      al = -0.72 - st * 0.3; ar = -0.72 + st * 0.3; alz = 0.3; arz = -0.3; el = er = -0.5;
      this.head.rotation.y = st * 0.3; this.head.rotation.x = -0.05;
      if (this.driveAim != null) {
        const a = this.driveAim;
        this.torso.rotation.y = clamp(a * 0.4, -0.5, 0.5);
        this.head.rotation.y = clamp(a - this.torso.rotation.y, -0.9, 0.9);
        ar = -Math.PI / 2; arz = clamp(-a, -1.7, 1.7); er = 0;
      }
    } else if (state === 'pedal') {
      // On a bicycle: legs set by the bike (Vehicle.pedalPose), the body
      // leant over the bars, hands on the grips.
      const P = this.pedal || { lean: 0.36, l: [-1.2, 1.2], r: [-1.2, 1.2], down: 0 }, st = this.steer || 0, lean = P.lean;
      this.hips.position.y = 0.5; this.hips.rotation.x = lean; this.hips.rotation.y = 0; this.torso.rotation.y = 0; this.torso.rotation.x = 0;
      this.legL.rotation.x = P.l[0]; this.kneeL.rotation.x = P.l[1];
      this.legR.rotation.x = P.r[0]; this.kneeR.rotation.x = P.r[1];
      this.legL.rotation.z = -0.05; this.legR.rotation.z = 0.05 + 0.22 * P.down;
      al = -1.0 - st * 0.3; ar = -1.0 + st * 0.3; alz = 0.22; arz = -0.22; el = er = -0.4;
      this.head.rotation.y = st * 0.3 + P.down * 0.25;
      this.head.rotation.x = -lean * 0.8;
      if (this.driveAim != null) {
        const a = this.driveAim;
        this.torso.rotation.y = clamp(a * 0.4, -0.5, 0.5);
        this.head.rotation.y = clamp(a - this.torso.rotation.y, -0.9, 0.9);
        ar = -Math.PI / 2 - lean; arz = clamp(-a, -1.7, 1.7); er = 0;
      }
    } else if (state === 'sitGround') {
      // Sat on the pavement against a wall: one leg out, the other knee up
      // with an arm on it, the head low; asking (askK), a hand held out.
      const k = this.askK || 0;
      this.hips.position.y = 0.13; this.hips.rotation.x = -0.05; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.torso.rotation.x = -0.14 + 0.12 * k;
      this.legL.rotation.x = -1.42; this.kneeL.rotation.x = 0.12;
      this.legR.rotation.x = -2.2; this.kneeR.rotation.x = 2.25;
      this.legL.rotation.z = 0.08; this.legR.rotation.z = -0.12;
      ar = -0.5; arz = -0.15; er = -1.15;
      al = -0.15 - 1.0 * k; alz = 0.2 - 0.05 * k; el = -0.35 - 0.2 * k;
      this.head.rotation.x = 0.32 - 0.35 * k;
    } else if (state === 'sit' || state === 'sitFeed') {
      this.hips.position.y = 0.5; this.hips.rotation.x = 0; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.legL.rotation.x = this.legR.rotation.x = -Math.PI / 2 + 0.1;
      this.kneeL.rotation.x = this.kneeR.rotation.x = Math.PI / 2 - 0.1;
      al = ar = -0.5; alz = 0.12; arz = -0.12; el = er = -0.9;
      if (state === 'sitFeed') {
        const f = feedArm(this.feedC || 0);
        ar = f.a; arz = f.z; er = f.e;
        al = -0.35; alz = 0.2; el = -1.0; // the bag held in the lap
        this.torso.rotation.x = 0.1 + f.lean; this.head.rotation.x = 0.28;
      }
    } else if (state === 'feed') {
      // Standing, throwing bread: the left hand holds the bag at the belly,
      // the right one dips into it and flicks the crumbs out.
      const f = feedArm(this.feedC || 0);
      ar = f.a; arz = f.z; er = f.e;
      al = -0.2; alz = 0.25; el = -1.35;
      this.torso.rotation.x = 0.08 + f.lean; this.head.rotation.x = 0.3;
    } else if (state === 'work') {
      const w = Math.sin(this.phase * 0.7 + performance.now() * 0.006) * 0.25;
      al = -0.6 + w; ar = -0.6 - w; alz = 0.2; arz = -0.2; el = er = -0.9;
      this.head.rotation.x = 0.35;
    } else if (state === 'cover') {
      // Crouched behind cover, weapon held close; a shuffle when sliding.
      const sh = speed > 0.2 ? Math.sin(this.phase * 1.4) * 0.25 : 0;
      this.hips.position.y = 0.6;
      this.hips.rotation.x = 0.35; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.torso.rotation.x = 0.2;
      this.legL.rotation.x = -1.25 + sh; this.legR.rotation.x = -0.95 - sh;
      this.kneeL.rotation.x = 2.05; this.kneeR.rotation.x = 1.75;
      ar = -0.95; arz = -0.05; er = -1.15;
      al = -0.85; alz = 0.5; el = -1.35;
      this.head.rotation.x = -0.1;
      if (this.blind != null) {
        // Blind fire: the gun arm up over the cover (0) or out round its end
        // (±1, +1 = to the left), the head kept down.
        if (this.blind === 0) { ar = -2.45; arz = 0; er = -0.2; this.torso.rotation.x = 0.3; }
        else { ar = -Math.PI / 2; arz = -this.blind * 0.95; er = 0; this.torso.rotation.y = this.blind * 0.25; }
        this.head.rotation.x = 0.3;
        this.head.rotation.y = -(this.blind || 0) * 0.3;
      }
    } else if (state === 'vault') {
      // Over an obstacle: the left hand on it, the legs swung across together,
      // the body tipped sideways (punchT = progress).
      const k = Math.sin(Math.PI * Math.min(1, punchT || 0));
      this.hips.rotation.z = 0.5 * k; this.torso.rotation.z = -0.25 * k;
      this.hips.rotation.x = 0.1; this.torso.rotation.x = 0.35 * k;
      this.legL.rotation.x = this.legR.rotation.x = -1.25 * k - 0.1;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 0.5 + 0.6 * k;
      this.legL.rotation.z = this.legR.rotation.z = -0.25 * k;
      al = -0.4; alz = 0.15 + 0.5 * k; el = -0.05;
      ar = -0.9; arz = -0.9 * k - 0.1; er = -0.3;
    } else if (state === 'mourn') {
      // On both knees by someone who lies there: bent over them, a hand on
      // them, the other at the face, the shoulders heaving.
      const t = this.animClock || 0, sob = Math.max(0, Math.sin(t * 7.5)) * (0.5 + 0.5 * Math.sin(t * 0.9));
      this.hips.position.y = 0.44;
      this.hips.rotation.x = 0.1; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.legL.rotation.x = this.legR.rotation.x = -0.25; this.kneeL.rotation.x = this.kneeR.rotation.x = 1.85;
      this.legL.rotation.z = this.legR.rotation.z = 0;
      this.torso.rotation.x = 0.6 + sob * 0.06;
      this.head.rotation.x = 0.45 + sob * 0.08;
      al = -0.95; alz = 0.1; el = -0.1;
      ar = -1.75 - sob * 0.06; arz = 0.35; er = -2.2;
    } else if (state === 'kiss') {
      // A kiss: leaning in, the head tilted, the arms round the other.
      const k = Math.min(1, (this.kissK = this.lastState === 'kiss' ? (this.kissK || 0) + dt * 2.5 : 0)), e = k * k * (3 - 2 * k);
      this.torso.rotation.x = 0.16 * e; this.head.rotation.x = (this.kissUp ? 0.02 : 0.22) * e; this.head.rotation.z = 0.22 * e;
      if (this.kissUp) { al = ar = -1.55 * e; alz = 0.08 + 0.1 * e; arz = -0.08 - 0.1 * e; el = er = -0.25 - 1.25 * e; } // (arms round the neck)
      else { al = ar = -0.5 * e; alz = 0.08 + 0.22 * e; arz = -0.08 - 0.22 * e; el = er = -0.25 - 0.95 * e; } // (hands at the waist)
    } else if (state === 'dance') {
      // Dancing on the beat (danceBeat: the music's beat count, set by the
      // club; else ~124 bpm of its own). Knees and head on every beat, the
      // hips swaying over two; the arms by style: 0 elbows pumping, 1 hands
      // up, 2 side steps, 3 twist and point, 4 the DJ (hands on the decks,
      // one to the headphones now and then).
      const b = this.danceBeat != null ? this.danceBeat : (this.animClock || 0) * 2.07 + (this.dancePh || 0);
      const beat = Math.abs(Math.sin(Math.PI * b)), sw = Math.sin(Math.PI * b * 0.5), up = Math.max(0, Math.sin(Math.PI * b));
      const st = this.danceStyle || 0;
      this.hips.position.y = 0.95 - 0.055 * beat;
      this.legL.rotation.x = this.legR.rotation.x = -0.06 - 0.1 * beat;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 0.1 + 0.2 * beat;
      this.hips.rotation.z = 0.07 * sw; this.torso.rotation.z = -0.06 * sw;
      this.hips.rotation.y = 0.12 * sw; this.torso.rotation.y = -0.08 * sw;
      this.head.rotation.x = 0.04 + 0.13 * beat; this.head.rotation.y = 0;
      if (st === 1) {
        // Hands in the air, swaying with the hips.
        al = ar = Math.PI * 0.86 - 0.12 * beat; alz = 0.28 + 0.12 * sw; arz = -0.28 + 0.12 * sw; el = er = -0.35 - 0.25 * beat;
        this.head.rotation.x = -0.12 + 0.1 * beat;
      } else if (st === 2) {
        // Side steps: a foot out every other beat, the arms loose with it.
        this.legL.rotation.z = -0.16 * Math.max(0, sw); this.legR.rotation.z = 0.16 * Math.max(0, -sw);
        al = -0.35 - 0.25 * up; ar = -0.35 - 0.25 * (1 - up); alz = 0.18; arz = -0.18; el = er = -1.25;
      } else if (st === 3) {
        // A twist from the waist, a finger up on the strong beats.
        this.torso.rotation.y = 0.32 * sw;
        al = -0.6 + 0.2 * sw; alz = 0.2; el = -1.4;
        const pt = Math.max(0, Math.sin(Math.PI * b * 0.25));
        ar = -0.6 - 2.1 * pt * pt; arz = -0.15; er = -1.3 + 1.0 * pt * pt;
      } else if (st === 4) {
        // At the decks: both hands on them, nodding; one to the headphones
        // every few bars.
        this.torso.rotation.x = 0.18; this.head.rotation.x = 0.2 + 0.18 * beat;
        this.hips.rotation.z *= 0.4; this.torso.rotation.y *= 0.4;
        const cue = Math.sin(Math.PI * b / 16) > 0.55;
        al = -0.75 - 0.08 * beat; alz = 0.16; el = -0.75;
        if (cue) { ar = -2.55; arz = -0.55; er = -2.35; this.head.rotation.z = 0.18; }
        else { ar = -0.75 + 0.12 * Math.sin(Math.PI * b * 2); arz = -0.16; er = -0.7; }
      } else {
        // Elbows bent, pumping in turn on the beat.
        al = -0.55 - 0.55 * up; ar = -0.55 - 0.55 * (1 - up); alz = 0.22; arz = -0.22; el = er = -1.55;
      }
    } else if (state === 'kneel') {
      // On one knee by someone lying there, hands on the chest, pressing.
      const pump = Math.max(0, Math.sin(performance.now() * 0.011)) * 0.14;
      this.hips.position.y = 0.5;
      this.hips.rotation.x = 0.15; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.legL.rotation.x = -1.45; this.kneeL.rotation.x = 1.5;
      this.legR.rotation.x = -0.05; this.kneeR.rotation.x = 1.55;
      this.legL.rotation.z = this.legR.rotation.z = 0;
      this.torso.rotation.x = 0.55 + pump;
      al = ar = -0.7 + pump * 0.5; alz = 0.12; arz = -0.12; el = er = -0.08;
      this.head.rotation.x = 0.25;
    } else if (state === 'loot') {
      // Down on one knee by a body, going through its pockets (punchT 0 → 1):
      // down, the right hand in the jacket then the trousers, the left
      // braced on the knee, the hand coming up with what it found, up.
      const k = punchT, a = Math.min(1, k / 0.16), b = Math.max(0, (k - 0.88) / 0.12);
      const e = a * a * (3 - 2 * a) * (1 - b * b * (3 - 2 * b));
      const ck = this.animClock || 0, r = Math.sin(ck * 13), r2 = Math.sin(ck * 7.3);
      this.hips.position.y = 0.95 - 0.45 * e;
      this.hips.rotation.x = 0.15 * e; this.hips.rotation.y = 0; this.torso.rotation.y = 0.1 * e * r2;
      this.legL.rotation.x = -1.45 * e; this.kneeL.rotation.x = 0.03 + 1.47 * e;
      this.legR.rotation.x = -0.05 * e; this.kneeR.rotation.x = 0.03 + 1.52 * e;
      this.legL.rotation.z = this.legR.rotation.z = 0;
      this.torso.rotation.x = (0.62 + 0.05 * r2) * e;
      const low = k > 0.42 ? 1 : 0;
      if (k > 0.66 && k < 0.88) { ar = -1.15 * e; arz = -0.25; er = -1.75 * e; this.head.rotation.x = 0.1; }
      else { ar = (-0.85 - 0.3 * low + 0.12 * r) * e; arz = -0.12 + 0.08 * low; er = (-0.45 + 0.2 * low + 0.22 * r) * e - 0.08; this.head.rotation.x = 0.42 * e; }
      al = -0.6 * e; alz = 0.2; el = -1.2 * e - 0.1;
    } else if (state === 'tuck') {
      // Balled up for a roll: knees to the chest, head down, arms in.
      this.hips.position.y = 0.5; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.legL.rotation.x = this.legR.rotation.x = -1.95;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 2.35;
      this.legL.rotation.z = -0.08; this.legR.rotation.z = 0.08;
      this.hips.rotation.x = 0.55; this.torso.rotation.x = 0.55; this.head.rotation.x = 0.55;
      al = ar = -0.7; el = er = -1.7; alz = 0.25; arz = -0.25;
    } else if (state === 'shove') {
      // Both hands thrust out from the chest, the body behind them.
      const k = Math.min(1, (this.shoveK = (this.lastState === 'shove' ? (this.shoveK || 0) + dt * 5 : 0))), e = Math.sin(Math.min(1, k * 1.4) * Math.PI * 0.5);
      al = ar = -0.9 - 0.65 * e; alz = 0.15; arz = -0.15; el = er = -1.4 * (1 - e) - 0.1;
      this.torso.rotation.x = 0.1 + 0.2 * e;
      this.legL.rotation.x = -0.35 * e; this.kneeL.rotation.x = 0.2 * e; this.legR.rotation.x = 0.25 * e;
    } else if (state === 'bise') {
      // La bise: leaning in, cheek to one cheek then the other, a hand on
      // the other's arm.
      const t = (this.greetC = this.lastState === 'bise' ? (this.greetC || 0) + dt : 0);
      const env = Math.min(1, t * 4, Math.max(0, (1.65 - t) * 4)); // (cut short by the end of the greeting)
      const side = t < 0.8 ? 1 : -1, sw = Math.min(1, Math.abs(t - 0.8) * 6);
      this.torso.rotation.x = 0.2 * env;
      this.head.rotation.y = side * 0.75 * env * sw;
      this.head.rotation.x = 0.12 * env;
      ar = -0.55 * env; arz = 0.25 * env; er = -0.6 * env;
    } else if (state === 'shake') {
      // A handshake: the right hand out, pumped twice.
      const t = (this.greetC = this.lastState === 'shake' ? (this.greetC || 0) + dt : 0);
      const env = Math.min(1, t * 4, Math.max(0, (1.65 - t) * 4));
      ar = -0.8 * env + (t > 0.3 && t < 1.1 ? Math.sin(t * 15) * 0.1 : 0); arz = 0.12 * env; er = -0.45 * env;
      this.torso.rotation.x = 0.06 * env;
    } else if (state === 'wrest') {
      // Two people fighting over a gun: both hands on it at chest height,
      // pulled this way and that.
      const t = (this.wrestC = this.lastState === 'wrest' ? (this.wrestC || 0) + dt : 0);
      const yank = Math.sin(t * 13), pull = Math.sin(t * 7.3);
      ar = al = -1.25 + pull * 0.12; er = el = -0.55 - yank * 0.15; arz = 0.32; alz = -0.32;
      this.torso.rotation.y = yank * 0.28; this.torso.rotation.x = -0.08 + pull * 0.06;
      this.hips.rotation.y = -yank * 0.1;
      this.legL.rotation.x += -0.2; this.legR.rotation.x += 0.25; this.kneeL.rotation.x += 0.2; this.kneeR.rotation.x += 0.15;
    } else if (state === 'throwG') {
      // An overarm lob (a cop's tear gas canister): cocked behind the head,
      // whipped over, the other arm out in front.
      const t = (this.throwC = this.lastState === 'throwG' ? (this.throwC || 0) + dt : 0);
      if (t < 0.5) { const k = smooth(t / 0.4); ar = -3.3 * k; er = -1.5 * k; this.torso.rotation.y = -0.4 * k; }
      else if (t < 0.64) { const k = smooth((t - 0.5) / 0.14); ar = -3.3 + 2.1 * k; er = -1.5 + 1.4 * k; this.torso.rotation.y = -0.4 + 0.7 * k; this.torso.rotation.x = 0.15 * k; }
      else { const k = smooth((t - 0.64) / 0.25); ar = -1.2 + 0.8 * k; er = -0.1 - 0.2 * k; this.torso.rotation.y = 0.3 * (1 - k); this.torso.rotation.x = 0.15 * (1 - k); }
      arz = -0.15; al = -1.0; alz = 0.15; el = -0.3;
    } else if (state === 'surf') {
      // Riding on a car's roof: feet apart, knees bent, arms out for
      // balance, the body leaning into the pulls of the car.
      const la = clamp((this.surfLat || 0) * 0.05, -0.35, 0.35), lo = clamp((this.surfLon || 0) * 0.04, -0.3, 0.3);
      const sw = Math.sin(this.animClock * 2.3) * 0.05;
      this.hips.position.y = 0.8;
      this.hips.rotation.x = 0.2 - lo; this.hips.rotation.z = la + sw;
      this.torso.rotation.x = 0.15 - lo * 0.5; this.torso.rotation.z = la * 0.6 - sw;
      this.legL.rotation.x = this.legR.rotation.x = -0.55;
      this.legL.rotation.z = 0.28; this.legR.rotation.z = -0.28;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 1.0;
      al = -0.25 + sw; ar = -0.25 - sw; alz = 1.25 + la; arz = -1.25 + la; el = er = -0.25;
    } else if (state === 'bouleAim' || state === 'boule') {
      // Pétanque: feet together in the circle, knees bent, the boule held
      // low in front; then swung back and lobbed underarm, palm down, the
      // arm following through, and up again.
      const t = (this.bouleC = this.lastState === 'boule' ? (this.bouleC || 0) + dt : 0);
      const sway = state === 'bouleAim' ? Math.sin(this.animClock * 1.7) * 0.04 : 0;
      let arm = -0.55 + sway, bend = 1, ex = -0.15;
      if (state === 'boule') {
        if (t < 0.3) arm = -0.55 + 1.3 * smooth(t / 0.3);
        else if (t < 0.55) { const k = smooth((t - 0.3) / 0.25); arm = 0.75 - 2.25 * k; ex = -0.15 + 0.1 * k; }
        else { const k = smooth(Math.min(1, (t - 0.55) / 0.6)); arm = -1.5 + 0.9 * k; ex = -0.05 - 0.15 * k; bend = 1 - 0.7 * smooth(Math.min(1, (t - 0.6) / 0.7)); }
      }
      this.hips.position.y = 0.95 - 0.2 * bend;
      this.legL.rotation.x = this.legR.rotation.x = -0.75 * bend;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 1.35 * bend;
      this.legL.rotation.z = 0.04; this.legR.rotation.z = -0.04;
      this.hips.rotation.x = 0.3 * bend; this.torso.rotation.x = 0.25 * bend + (state === 'boule' && t > 0.3 && t < 0.8 ? 0.1 : 0);
      this.hips.rotation.y = 0; this.torso.rotation.y = state === 'boule' && t < 0.4 ? -0.12 * smooth(t / 0.3) : 0;
      this.head.rotation.x = -0.15 * bend;
      ar = arm; arz = -0.06; er = ex;
      al = -0.35; alz = 0.35; el = -0.6;
    } else if (state === 'measure') {
      // Crouched over the jack: the right hand reaching down to the
      // boules (measuring, picking one up), the left forearm on the knee.
      const t = this.animClock;
      this.hips.position.y = 0.55;
      this.legL.rotation.x = -1.35; this.legR.rotation.x = -1.1;
      this.kneeL.rotation.x = 2.1; this.kneeR.rotation.x = 1.9;
      this.legL.rotation.z = 0.12; this.legR.rotation.z = -0.12;
      this.hips.rotation.x = 0.5; this.torso.rotation.x = 0.45; this.hips.rotation.y = 0; this.torso.rotation.y = 0;
      this.head.rotation.x = 0.35;
      ar = -0.75 + Math.sin(t * 2.3) * 0.08; arz = -0.1; er = -0.15 + Math.sin(t * 3.1) * 0.08;
      al = -0.9; alz = 0.25; el = -1.0;
    } else if (state === 'crouch') {
      this.hips.position.y = 0.55;
      this.legL.rotation.x = this.legR.rotation.x = -1.3;
      this.kneeL.rotation.x = this.kneeR.rotation.x = 2.1;
      this.hips.rotation.x = 0.45;
      al = ar = Math.PI * 0.9; alz = 0.35; arz = -0.35; el = er = -1.1;
    }
    if (state === 'prone' || state === 'proneAim' || state === 'proneDown' || state === 'proneDive') {
      // Down on the belly (entities/player.js, prone): the body laid flat
      // face down round the belly (the root), the head up to see ahead.
      // 'prone' crawls (arms reaching in turn, a knee drawn up the side),
      // 'proneAim' rests on the elbows with the gun out in both hands,
      // 'proneDown' goes from standing to flat (punchT 0 → 1, played
      // backwards to get up), 'proneDive' is the dive through the air.
      const k = state === 'proneDown' || state === 'proneDive' ? Math.min(1, Math.max(0, punchT || 0)) : 1;
      this.hips.rotation.set(0, 0, 0); this.torso.rotation.set(0, 0, 0); this.head.rotation.y = 0;
      this.legL.rotation.z = 0.08; this.legR.rotation.z = -0.08;
      this.legL.rotation.x = this.legR.rotation.x = -0.03; this.kneeL.rotation.x = this.kneeR.rotation.x = 0.04;
      this.hips.position.y = 0.95;
      let tilt = Math.PI / 2, lift = 0.11;
      if (state === 'proneAim') {
        // Up on the elbows (the chest arched up off the ground), the gun
        // out level in front.
        this.torso.rotation.x = -0.28; lift = 0.12;
        ar = -Math.PI + 0.32; arz = -0.08; er = -0.42;
        al = -Math.PI + 0.42; alz = 0.42; el = -0.62;
        this.head.rotation.x = -1.05;
        this.legL.rotation.z = 0.26; this.legR.rotation.z = -0.2;
      } else if (state === 'prone') {
        const cr = speed > 0.05 ? 1 : 0, s2 = Math.sin(this.animClock * 5.2 * Math.min(1.4, speed / 0.7 + 0.3)) * cr;
        const up = Math.max(0, s2), dn = Math.max(0, -s2);
        // Forearms flat on the ground ahead, the elbows pulling in turn
        // (upper arm + elbow = the forearm's angle, kept along the ground);
        // the leg on the other side drawn up along the ground pushes.
        al = -2.05 - 0.4 * up; ar = -2.05 - 0.4 * dn; alz = 0.32; arz = -0.32;
        el = -2.95 - al; er = -2.95 - ar;
        this.torso.rotation.x = -0.08;
        this.legL.rotation.z = 0.1 + 0.7 * dn; this.kneeL.rotation.x = 0.1 + 0.55 * dn;
        this.legR.rotation.z = -0.1 - 0.7 * up; this.kneeR.rotation.x = 0.1 + 0.55 * up;
        this.hips.rotation.y = 0.08 * s2; this.torso.rotation.y = -0.06 * s2;
        this.head.rotation.x = -0.95;
      } else if (state === 'proneDive') {
        // Thrown forward flat, arms out ahead to take the landing.
        tilt = 0.6 + (Math.PI / 2 - 0.6) * k; lift = 0.11;
        al = ar = -2.7; alz = 0.3; arz = -0.3; el = er = -0.5;
        this.legL.rotation.x = 0.25 * (1 - k); this.legR.rotation.x = -0.15 * (1 - k);
        this.kneeL.rotation.x = 0.5 * (1 - k); this.kneeR.rotation.x = 0.3 * (1 - k) + 0.1;
        this.head.rotation.x = -0.8 * k;
      } else {
        // Standing → kneeling (first half) → flat (second half).
        const a = Math.min(1, k * 2), b = Math.max(0, k * 2 - 1);
        const sa = a * a * (3 - 2 * a), sb = b * b * (3 - 2 * b);
        tilt = (Math.PI / 2) * sb; lift = 0.11 * sb;
        this.hips.position.y = 0.95 - 0.4 * sa * (1 - sb);
        this.legL.rotation.x = -1.2 * sa * (1 - sb); this.legR.rotation.x = -0.3 * sa * (1 - sb);
        this.kneeL.rotation.x = 1.9 * sa * (1 - sb) + 0.06; this.kneeR.rotation.x = 1.6 * sa * (1 - sb) + 0.06;
        this.torso.rotation.x = 0.35 * sa * (1 - sb);
        al = -1.0 - 1.05 * sb; ar = -1.0 - 1.05 * sb; alz = 0.3; arz = -0.3; el = er = -0.9 - 0.0 * sb;
        this.head.rotation.x = -0.95 * sb;
      }
      this.body.rotation.x = tilt;
      // (the feet back behind the root, so he lies centred on it)
      this.body.position.y = lift;
      this.body.position.z = -0.95 * Math.sin(tilt);
      this.proneBody = true;
    } else if (this.proneBody) { this.proneBody = false; this.body.position.z = 0; }
    if (state === 'downed' || state === 'downedAim' || state === 'downedCrawl' || state === 'downedGive' || state === 'downedDrag') {
      // Shot down but alive (systems/downed.js): on the back, the hips on
      // the root, the feet towards the heading (the shooter), the chest
      // propped up on the left elbow. 'downed' presses the wound, 'downedAim'
      // points the gun between the feet, 'downedCrawl' pushes back with the
      // heels on both elbows, 'downedGive' holds up an open hand (the gun
      // let go), 'downedDrag' hangs from the collar of whoever pulls him.
      const t = this.animClock, br = Math.sin(t * 2.1) * 0.03;
      this.hips.rotation.set(0, 0, 0); this.hips.position.y = 0.95;
      this.torso.rotation.y = 0; this.torso.rotation.z = 0; this.head.rotation.y = 0;
      this.legL.rotation.z = 0.12; this.legR.rotation.z = -0.1;
      // (the left knee drawn up, the right leg out)
      this.legL.rotation.x = -0.55 + br; this.kneeL.rotation.x = 1.05 - br;
      this.legR.rotation.x = -0.08; this.kneeR.rotation.x = 0.12;
      let up = 0.7;
      // The propping arm: elbow on the ground behind the shoulder, forearm along it.
      al = 1.0; alz = 0.28; el = -1.75;
      if (state === 'downedAim') {
        ar = -0.62 + br * 0.5; arz = -0.06; er = -0.05;
        this.head.rotation.x = 0.62;
      } else if (state === 'downedCrawl') {
        // Heels dug in, a leg drawn up and pushed out in turn.
        const s2 = Math.sin(t * 4.4), a = Math.max(0, s2), b = Math.max(0, -s2);
        up = 0.62;
        this.legL.rotation.x = -0.25 - 0.75 * a; this.kneeL.rotation.x = 0.3 + 1.3 * a;
        this.legR.rotation.x = -0.25 - 0.75 * b; this.kneeR.rotation.x = 0.3 + 1.3 * b;
        ar = 1.0; arz = -0.28; er = -1.75;
        this.torso.rotation.z = 0.05 * s2;
        this.head.rotation.x = 0.55;
      } else if (state === 'downedGive') {
        // The free hand up, open, towards the gun on him.
        ar = -2.15 + br; arz = -0.22; er = -0.35;
        this.head.rotation.x = 0.6;
      } else if (state === 'downedDrag') {
        // Taken by the collar: the chest pulled up, arms trailing, legs out.
        up = 0.5;
        al = 0.55; alz = 0.4; el = -0.35; ar = 0.55; arz = -0.4; er = -0.35;
        this.legL.rotation.x = -0.12; this.kneeL.rotation.x = 0.2;
        this.head.rotation.x = 0.25 + br;
      } else {
        // A hand pressed on the belly, the head rolling.
        up = 0.6 + br;
        ar = -0.35; arz = 0.55; er = -1.65;
        this.head.rotation.x = 0.45; this.head.rotation.y = Math.sin(t * 0.7) * 0.25;
      }
      // (sat up round the hips: the head and the arms hang from them, the
      // legs kept along the ground)
      this.hips.rotation.x = up; this.torso.rotation.x += 0.06;
      this.legL.rotation.x -= up; this.legR.rotation.x -= up;
      this.body.rotation.set(-Math.PI / 2, 0, 0);
      this.body.position.set(0, 0.12, 0.95);
      this.downBody = true;
    } else if (this.downBody) { this.downBody = false; this.body.rotation.set(0, 0, 0); this.body.position.set(0, 0, 0); }
    if (state === 'swim' || state === 'tread' || state === 'climb' || state === 'dive') {
      // In the water: front crawl (body flat, arms windmilling, legs
      // fluttering), treading water upright, climbing a ladder, diving.
      const t = performance.now() * 0.001;
      this.hips.rotation.y = 0; this.torso.rotation.y = 0; this.hips.rotation.x = 0;
      this.legL.rotation.z = this.legR.rotation.z = 0;
      if (state === 'swim') {
        const w = t * (speed > 2 ? 7.5 : 5);
        this.body.rotation.x = 1.38; this.body.position.y = 0;
        al = -Math.PI + ((w % (Math.PI * 2)) - Math.PI) * 1.0; ar = -Math.PI + (((w + Math.PI) % (Math.PI * 2)) - Math.PI) * 1.0;
        alz = 0.25; arz = -0.25; el = er = -0.25;
        this.legL.rotation.x = Math.sin(t * 11) * 0.35; this.legR.rotation.x = -Math.sin(t * 11) * 0.35;
        this.kneeL.rotation.x = this.kneeR.rotation.x = 0.15;
        this.head.rotation.x = -0.7 + Math.max(0, Math.sin(w)) * 0.2;
        this.head.rotation.y = Math.sin(w) * 0.35;
      } else if (state === 'tread') {
        this.body.rotation.x = 0.1; this.body.position.y = 0;
        al = -0.6 + Math.sin(t * 3) * 0.3; ar = -0.6 - Math.sin(t * 3) * 0.3; alz = 0.9; arz = -0.9; el = er = -0.6;
        this.legL.rotation.x = Math.sin(t * 2.6) * 0.5 - 0.2; this.legR.rotation.x = -Math.sin(t * 2.6) * 0.5 - 0.2;
        this.kneeL.rotation.x = 0.6 + Math.sin(t * 2.6) * 0.3; this.kneeR.rotation.x = 0.6 - Math.sin(t * 2.6) * 0.3;
        this.hips.position.y = 0.95;
      } else if (state === 'climb') {
        const k = Math.sin(t * 6);
        this.body.rotation.x = 0; this.body.position.y = 0;
        al = Math.PI * 0.85 + k * 0.25; ar = Math.PI * 0.85 - k * 0.25; alz = 0.15; arz = -0.15; el = er = -0.4;
        this.legL.rotation.x = -0.6 + k * 0.5; this.legR.rotation.x = -0.6 - k * 0.5;
        this.kneeL.rotation.x = 0.9 - k * 0.4; this.kneeR.rotation.x = 0.9 + k * 0.4;
      } else {
        this.body.rotation.x = Math.min(1.9, punchT * 2.2); this.body.position.y = 0;
        al = ar = Math.PI * 0.95; alz = 0.1; arz = -0.1; el = er = 0;
        this.legL.rotation.x = this.legR.rotation.x = 0.1; this.kneeL.rotation.x = this.kneeR.rotation.x = 0.05;
      }
    }
    if (state === 'skyfall' || state === 'canopy') {
      // Out of the helicopter (systems/parachute.js).
      const t = performance.now() * 0.001, k = Math.min(1, Math.max(0, punchT));
      const mix = (a, b, u) => a + (b - a) * u;
      this.hips.rotation.y = 0; this.torso.rotation.y = 0; this.hips.rotation.x = 0; this.head.rotation.y = 0;
      this.hips.position.y = 0.95;
      if (state === 'skyfall') {
        // Belly to earth, back arched, arms out and up, knees bent; k 0
        // flat, 1 diving head down with the arms swept back.
        const fl = Math.sin(t * 9) * 0.035;
        this.body.rotation.x = mix(1.5, 1.95, k); this.body.position.y = 0;
        this.torso.rotation.x = -0.25 * (1 - k);
        this.head.rotation.x = mix(-0.85, -0.4, k);
        al = mix(0.2, 0.35, k) + fl; ar = mix(0.2, 0.35, k) - fl;
        alz = mix(1.42, 0.2, k); arz = -alz; el = er = mix(-1.35, -0.1, k);
        this.legL.rotation.x = mix(0.3, 0.05, k) + fl; this.legR.rotation.x = mix(0.3, 0.05, k) - fl;
        this.legL.rotation.z = mix(0.2, 0.04, k); this.legR.rotation.z = -this.legL.rotation.z;
        this.kneeL.rotation.x = this.kneeR.rotation.x = mix(1.15, 0.15, k);
      } else {
        // Hanging in the harness: hands up on the toggles (one pulled down
        // to turn, both for the flare), the legs dangling; k the opening
        // (from flat to upright).
        const L = this.paraL || 0, R = this.paraR || 0, sw = Math.sin(t * 1.3) * 0.06;
        this.body.rotation.x = mix(1.0, 0.04, k); this.body.position.y = 0;
        al = mix(2.85, 0.1, L); ar = mix(2.85, 0.1, R); alz = mix(0.3, 0.38, L); arz = -mix(0.3, 0.38, R);
        el = mix(-0.35, -1.2, L); er = mix(-0.35, -1.2, R);
        this.legL.rotation.x = -0.22 + sw; this.legR.rotation.x = -0.12 - sw;
        this.kneeL.rotation.x = 0.3; this.kneeR.rotation.x = 0.22;
        this.head.rotation.x = 0.12;
      }
    }
    if (this.umbrella && this.umbrella.visible) {
      if (state === 'walk' || state === 'idle' || state === 'run' || state === 'phone') {
        al = -0.3; alz = 0.1; el = -1.0;
        // (held into the wind: systems/wind.js)
        const wt = this.umbTilt;
        this.umbrella.rotation.x = -this.hips.rotation.x + (wt ? wt.x : 0);
        this.umbrella.rotation.z = wt ? wt.z : 0;
      } else this.umbrella.visible = false;
    }
    // Hand in hand: that arm a little out towards the other, the hands
    // swinging together.
    // (the rig's arm on that side of the body: an avatar plays the rig
    // mirrored, entities/avatar.js, so it takes the other one)
    const hw = this.holdHand && (state === 'walk' || state === 'idle') ? this.holdHand * (this.avatar && this.avatar.tpl.mirror ? -1 : 1) : 0;
    if (hw && hw !== this.holdSide) { this.holdSide = hw; this.holdK = 0; }
    this.holdK = (this.holdK || 0) + ((hw ? 1 : 0) - (this.holdK || 0)) * Math.min(1, dt * 6);
    if (this.holdK > 0.01) {
      const k = this.holdK, sw = s * amp * 0.18;
      if (this.holdSide < 0) { al += (-0.12 + sw - al) * k; alz += (-0.2 - alz) * k; el += (-0.22 - el) * k; }
      else { ar += (-0.12 - sw - ar) * k; arz += (0.2 - arz) * k; er += (-0.22 - er) * k; }
    }
    // Pushing a pram: both hands forward on the bar, a slight lean.
    if (this.pushPram && state !== 'dead' && state !== 'hands' && state !== 'measure' && state !== 'jump') {
      al = ar = -0.55; el = er = -0.5; alz = 0.06; arz = -0.06;
      this.torso.rotation.x = run ? 0.18 : 0.07;
    }
    // Pulling a wheeled case with the spatial left hand (the rig's armR;
    // an avatar plays the rig mirrored, so its armL): the arm a little back.
    if (this.pullCase && (state === 'walk' || state === 'idle' || state === 'run')) {
      const mv = speed > 0.25 ? 1 : 0;
      if (this.avatar && this.avatar.tpl.mirror) { al = 0.3 * mv + 0.05; alz = -0.16; el = -0.1 - 0.25 * (1 - mv); }
      else { ar = 0.3 * mv + 0.05; arz = 0.16; er = -0.1 - 0.25 * (1 - mv); }
    }
    const fk = this.hitAmount();
    if (fk > 0.001) {
      // The simple body takes the flinch on the torso and head.
      this.torso.rotation.x += this.hit.lz * fk * 0.35; this.torso.rotation.z -= this.hit.lx * fk * 0.35;
      this.head.rotation.x += this.hit.lz * fk * 0.25;
    }
    this.armL.rotation.x = al; this.armR.rotation.x = ar;
    this.armL.rotation.z = alz; this.armR.rotation.z = arz;
    this.elbowL.rotation.x = el; this.elbowR.rotation.x = er;
    // (a jerrycan tips forward in the hand to pour)
    const tilt = state === 'pour' ? 1.75 : 0;
    if (this.gun.rotation.x !== tilt) this.gun.rotation.x = tilt;
    const cigOn = state === 'smoke';
    if (cigOn && !this.cigMesh) {
      this.cigMesh = cigMesh();
      this.cigMesh.position.set(0.012, -0.3, 0.03);
      this.cigMesh.rotation.x = Math.PI / 2;
      this.elbowR.add(this.cigMesh);
      if (this.avatar) this.avatar.hold(true);
    }
    if (this.cigMesh) this.cigMesh.visible = cigOn;
    const cupOn = state === 'cup' || ((state === 'boule' || state === 'bouleAim') && !!this.cupMesh);
    if (cupOn && !this.cupMesh) {
      this.cupMesh = new THREE.Mesh(cupGeo(), BODY_MAT);
      this.cupMesh.userData.shared = true;
      this.cupMesh.position.set(0, -0.3, 0.035);
      this.cupMesh.rotation.x = -Math.PI / 2; // (upright with the forearm level)
      this.elbowR.add(this.cupMesh);
      if (this.avatar) this.avatar.hold(true);
    }
    if (this.cupMesh) this.cupMesh.visible = cupOn && !this.bouleGone;
    // (a box of pralines in the hand: h.pkg, shown in the 'give' pose)
    const pkgOn = !!this.pkg && state === 'give';
    if (pkgOn && !this.pkgMesh) {
      this.pkgMesh = pkgMesh();
      this.pkgMesh.position.set(0, -0.31, 0.06);
      this.elbowR.add(this.pkgMesh);
      if (this.avatar) this.avatar.hold(true);
    }
    if (this.pkgMesh) this.pkgMesh.visible = pkgOn;
    const phoneOn = state === 'phone' || state === 'photo' || state === 'selfie' || (state === 'drive' && !!this.drivePhone);
    if (phoneOn && !this.phoneMesh) {
      this.phoneMesh = phoneMesh();
      this.phoneMesh.position.set(0, -0.27, 0);
      this.elbowR.add(this.phoneMesh);
    }
    if (this.phoneMesh) {
      this.phoneMesh.visible = phoneOn;
      this.phoneMesh.rotation.y = state === 'selfie' ? Math.PI : 0; // screen towards the face
    }
    this.lastState = state;
    if (this.avatarName) updateAvatar(this);
  }
}

const UMB_COLORS = [0x15161a, 0x15161a, 0x15161a, 0x1d2b4d, 0x5a1622, 0xa8222a, 0x24452f, 0xc9b48a, 0x3a3f46, 0x6b2a5e];
const UMB_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0, side: THREE.DoubleSide });
const UMB_GEO = {};
function umbrellaGeo(color, inside = false) {
  const key = inside ? color + ':in' : color;
  if (UMB_GEO[key]) return UMB_GEO[key];
  // Eight flat panels, a shaft, a wooden handle and the ferrule on top;
  // turned inside out, the panels thrown up into a cup round the ferrule,
  // the ribs splayed.
  const canopy = inside
    ? lathe([[0.001, 0.2], [0.12, 0.23], [0.22, 0.33], [0.3, 0.46], [0.36, 0.56]], 8)
    : lathe([[0.001, 0.2], [0.17, 0.185], [0.33, 0.13], [0.47, 0.04], [0.52, -0.02]], 8);
  const parts = [
    part(canopy, color, 0, 0.78, 0),
    part(BASE.cyl, 0x2a2a2a, 0, 0.46, 0, 0.011, 0.86, 0.011),
    part(BASE.cyl, 0x3a2414, 0, -0.03, 0, 0.02, 0.13, 0.02),
    part(BASE.cyl, 0x9a9a9a, 0, 1.0, 0, 0.008, 0.06, 0.008),
  ];
  canopy.dispose();
  UMB_GEO[key] = mergeParts(parts);
  for (const p of parts) p.dispose();
  return UMB_GEO[key];
}

// Smartphone in the right hand (calls, photos, selfies), made on first use.
let PHONE_GEO = null;
// A lit cigarette: white paper, a glowing tip.
let CIG_GEO = null;
const CIG_TIP = new THREE.MeshStandardMaterial({ color: 0x401008, emissive: 0xff5a1a, emissiveIntensity: 2.2, roughness: 0.8 });
let HELMET = null;
const HELMET_VISOR = new THREE.MeshStandardMaterial({ color: 0x0c0f13, roughness: 0.04, metalness: 0.85 });
function helmetGeo() {
  if (HELMET) return HELMET;
  // Shell: a sphere drawn down past the chin, a little longer than wide.
  const shell = new THREE.SphereGeometry(1, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.86);
  shell.scale(0.132, 0.15, 0.152);
  // The visor: a band of a slightly larger sphere across the face.
  const visor = new THREE.SphereGeometry(1, 18, 6, Math.PI * 0.18, Math.PI * 0.64, Math.PI * 0.42, Math.PI * 0.2);
  visor.scale(0.136, 0.154, 0.156);
  for (const gg of [shell, visor]) gg.userData.shared = true;
  HELMET = { shell, visor };
  return HELMET;
}

// The balaclava: a knit sock over the head down to the neck, open on the
// eyes only (a band left out in front).
let MASK = null;
const MASK_MAT = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.97 });
function maskGeo() {
  if (MASK) return MASK;
  // Pieces of a unit sphere: the crown, the band round the eyes (open in
  // front), the lower face; then pulled in below the jaw into a neck.
  const top = new THREE.SphereGeometry(1, 22, 8, 0, Math.PI * 2, 0, Math.PI * 0.43);
  const band = new THREE.SphereGeometry(1, 18, 2, Math.PI * 0.68, Math.PI * 1.64, Math.PI * 0.43, Math.PI * 0.055);
  const low = new THREE.SphereGeometry(1, 22, 10, 0, Math.PI * 2, Math.PI * 0.485, Math.PI * 0.5);
  for (const g of [top, band, low]) {
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const k = Math.min(1, Math.max(0, (-y - 0.25) / 0.75));
      const t = k * k * (3 - 2 * k);
      // (the neck: narrower and a little behind the chin, carried down)
      // (deeper in front, over the nose and chin; taller over the hair)
      const zz = z * (z > 0 ? 0.152 : 0.13) * (1 - 0.3 * t) - 0.07 * t * 0.13;
      P.setXYZ(i, x * 0.12 * (1 - 0.4 * t), (y - 0.45 * t) * (y > 0 ? 0.158 : 0.14), zz);
    }
    g.computeVertexNormals();
  }
  MASK = mergeGeometries([top, band, low]);
  MASK.userData.shared = true;
  return MASK;
}

// Carried bags. Rig positions: 'side' on the torso (handbag under the left
// arm, strap to the right shoulder), 'handL' on the left forearm (a paper
// bag by its handles), 'back' only on an avatar.
const CARRY_GEOS = new Map();
function carryGeo(kind, col) {
  const key = kind + col;
  if (CARRY_GEOS.has(key)) return CARRY_GEOS.get(key);
  const B = BASE, d = shade(col, 0.8);
  let g;
  if (kind === 'back') {
    g = mergeParts([
      part(B.box, col, 0, 0, 0, 0.26, 0.34, 0.13),
      part(B.sphereLo, col, 0, 0.165, 0, 0.13, 0.045, 0.065),
      part(B.box, d, 0, -0.07, -0.07, 0.19, 0.14, 0.03),
      part(B.box, shade(col, 0.6), 0, 0.2, 0.02, 0.05, 0.03, 0.012),
    ]);
  } else if (kind === 'side') {
    g = mergeParts([
      part(B.box, col, 0, 0, 0, 0.075, 0.19, 0.25),
      part(B.box, d, 0.04, 0.04, 0, 0.006, 0.07, 0.23),
      part(B.box, 0xb8a46a, 0.043, 0.02, 0, 0.004, 0.02, 0.03),
      part(B.box, d, 0.012, 0.3, 0, 0.008, 0.42, 0.024, 0, 0, -0.12),
    ]);
  } else if (kind === 'duffel') {
    // A black holdall across the back: a long soft body, end caps, a zip
    // and two strap loops over the shoulders.
    g = mergeParts([
      part(B.cyl, col, 0, 0, 0, 0.17, 0.62, 0.15, 0, 0, Math.PI / 2),
      part(B.sphereLo, col, 0.31, 0, 0, 0.05, 0.16, 0.14),
      part(B.sphereLo, col, -0.31, 0, 0, 0.05, 0.16, 0.14),
      part(B.box, shade(col, 0.55), 0, 0.15, 0.04, 0.5, 0.012, 0.012),
      part(B.box, shade(col, 1.6), 0.24, 0.15, 0.04, 0.03, 0.02, 0.02),
      part(B.box, d, 0.1, 0.14, -0.1, 0.035, 0.008, 0.3, 0.35, 0, 0),
      part(B.box, d, -0.1, 0.14, -0.1, 0.035, 0.008, 0.3, 0.35, 0, 0),
    ]);
  } else if (kind === 'guitar') {
    // An acoustic guitar, flat in xy, the neck along -x, tilted up.
    g = mergeParts([
      part(B.sphere, col, 0.1, 0, 0, 0.19, 0.19, 0.05),
      part(B.sphere, col, -0.12, 0, 0, 0.15, 0.145, 0.05),
      part(B.sphere, 0xd9a865, 0.1, 0, 0.004, 0.185, 0.185, 0.05),
      part(B.sphere, 0xd9a865, -0.12, 0, 0.004, 0.145, 0.14, 0.05),
      part(B.cyl, 0x1a120c, -0.04, 0, 0.05, 0.045, 0.004, 0.045, Math.PI / 2, 0, 0),
      part(B.box, 0x3a2414, 0.16, 0, 0.053, 0.03, 0.12, 0.012),
      part(B.box, 0x5a3820, -0.52, 0, 0.03, 0.56, 0.05, 0.03),
      part(B.box, 0x2a1a10, -0.86, 0, 0.025, 0.15, 0.065, 0.02),
    ]);
    g.rotateZ(-0.45);
  } else {
    // (paper bag: body, folded top edge, two cord handles up to the fist)
    g = mergeParts([
      part(B.box, col, 0, -0.2, 0, 0.11, 0.3, 0.28),
      part(B.box, shade(col, 0.9), 0, -0.052, 0, 0.112, 0.012, 0.282),
      part(B.box, 0x2a2a2a, 0, 0.0, 0.05, 0.008, 0.11, 0.008, 0.45, 0, 0),
      part(B.box, 0x2a2a2a, 0, 0.0, -0.05, 0.008, 0.11, 0.008, -0.45, 0, 0),
    ]);
  }
  g.userData.shared = true;
  CARRY_GEOS.set(key, g);
  return g;
}
// Where each sits in the rig, and (y on the chest bone, so lower) on an avatar.
const CARRY_AT = {
  back: { rig: null, av: [0, -0.1, -0.19] },
  side: { rig: [-0.21, 0.08, 0.03], av: [-0.21, -0.34, 0.02] },
  handL: { rig: [0, -0.33, 0.0], av: [0, -0.33, 0.0] },
  guitar: { rig: [0.0, 0.12, 0.17], av: [0.0, -0.31, 0.17] },
  duffel: { rig: [0, 0.36, -0.24], av: [0, -0.06, -0.27] },
};
function carryItem(slot, col, rigParent) {
  const m = new THREE.Mesh(carryGeo(slot, col), BODY_MAT);
  m.castShadow = true; m.userData.shared = true;
  const at = CARRY_AT[slot];
  if (rigParent && at.rig) { rigParent.add(m); m.position.fromArray(at.rig); }
  return { slot, mesh: m, rigParent, at, col };
}

// A handbag let go (systems/belongings.js): its strap no longer pulled
// up to a shoulder, folded over the top instead of standing out stiff.
export function looseCarryGeo(slot, col) {
  if (slot !== 'side' || col == null) return null;
  const key = 'loose' + slot + col;
  if (CARRY_GEOS.has(key)) return CARRY_GEOS.get(key);
  const B = BASE, d = shade(col, 0.8);
  const g = mergeParts([
    part(B.box, col, 0, 0, 0, 0.075, 0.19, 0.25),
    part(B.box, d, 0.04, 0.04, 0, 0.006, 0.07, 0.23),
    part(B.box, 0xb8a46a, 0.043, 0.02, 0, 0.004, 0.02, 0.03),
    part(B.box, d, 0.012, 0.1, 0.0, 0.05, 0.008, 0.024, 0, 0, 0.3),
    part(B.box, d, -0.02, 0.098, 0.07, 0.07, 0.008, 0.024, 0, 0.5, -0.2),
    part(B.box, d, 0.02, 0.098, -0.07, 0.07, 0.008, 0.024, 0, -0.4, 0.2),
  ]);
  g.userData.shared = true;
  CARRY_GEOS.set(key, g);
  return g;
}

// A takeaway coffee: paper cup, brown sleeve, white lid (shared, batched).
let CUP_GEO = null;
export function cupGeo() {
  if (!CUP_GEO) {
    CUP_GEO = mergeParts([
      part(BASE.cyl, 0xf1ede4, 0, 0, 0, 0.036, 0.12, 0.036),
      part(BASE.cyl, 0x8a5a33, 0, -0.005, 0, 0.038, 0.05, 0.038),
      part(BASE.cyl, 0xfafafa, 0, 0.064, 0, 0.039, 0.012, 0.039),
      part(BASE.cyl, 0xfafafa, 0, 0.074, 0.012, 0.012, 0.012, 0.012),
    ]);
    CUP_GEO.userData.shared = true;
  }
  return CUP_GEO;
}

function cigMesh() {
  if (!CIG_GEO) CIG_GEO = mergeParts([part(BASE.cyl, 0xf2efe6, 0, 0, 0, 0.0045, 0.07, 0.0045), part(BASE.cyl, 0xc08a50, 0, -0.03, 0, 0.0047, 0.018, 0.0047)]);
  const m = new THREE.Mesh(CIG_GEO, BODY_MAT);
  const tip = new THREE.Mesh(BASE.cyl, CIG_TIP);
  tip.scale.set(0.0046, 0.006, 0.0046); tip.position.y = 0.037;
  m.add(tip);
  return m;
}

// A box of pralines: cream board, a rose band round it, a gold seal.
let PKG_GEO = null;
function pkgMesh() {
  if (!PKG_GEO) {
    PKG_GEO = mergeParts([
      part(BASE.box, 0xe9dfcf, 0, 0, 0, 0.17, 0.11, 0.055),
      part(BASE.box, 0xc2185b, 0, 0, 0, 0.03, 0.114, 0.059),
      part(BASE.box, 0xc2185b, 0, 0, 0, 0.174, 0.024, 0.059),
      part(BASE.box, 0xc9a13b, 0, 0, 0.031, 0.034, 0.028, 0.004),
    ]);
  }
  const m = new THREE.Mesh(PKG_GEO, BODY_MAT);
  m.castShadow = true;
  return m;
}

function phoneMesh() {
  if (!PHONE_GEO) {
    PHONE_GEO = mergeParts([
      part(BASE.box, 0x17171c, 0, -0.06, 0.035, 0.07, 0.145, 0.011),
      part(BASE.box, 0x3d6fc4, 0, -0.06, 0.0415, 0.062, 0.13, 0.002),
      part(BASE.box, 0x050505, 0.018, -0.115, 0.0285, 0.016, 0.016, 0.003),
    ]);
  }
  const m = new THREE.Mesh(PHONE_GEO, BODY_MAT);
  m.castShadow = true;
  return m;
}

// Other weapons in the hand, same axes as the pistol (barrel along −y, top +z).
const GUN_GEOS = {};
// Where each gun's barrel ends (y along the forearm, z above it), for the
// suppressor screwed on it: [tip y, z, suppressor length, radius].
const SUP_AT = { pistol: [-0.22, 0.045, 0.15, 0.016], smg: [-0.3, 0.05, 0.17, 0.018], long: [-0.56, 0.06, 0.2, 0.019], sniper: [-0.72, 0.06, 0.22, 0.02] };

// Where the accessories go on each gun (systems/gunMods.js), same axes:
// light under the barrel [y, z], sight on top [y, z], the long magazine's
// box [y, z, depth], the front grip [y, z].
const MOD_AT = {
  pistol: { light: [-0.165, 0.0], mag: [-0.02, -0.075, 0.05] },
  smg: { light: [-0.19, 0.005], sight: [-0.1, 0.092], mag: [-0.06, -0.13, 0.07], grip: [-0.18, -0.02] },
  long: { light: [-0.36, 0.022], sight: [-0.13, 0.112], mag: [-0.1, -0.11, 0.07], grip: [-0.3, -0.008] },
  sniper: { mag: [-0.1, -0.11, 0.06], grip: [-0.33, -0.008] },
};
const TINT_LIN = new Map();
function modGun(kind) {
  const [base, key] = kind.split(':');
  const B = BASE, at = MOD_AT[base] || {}, parts = [];
  let g0 = gunGeo(base);
  // The finish: the dark metal and polymer take the colour, shade kept.
  const tint = TINTS[+(key.match(/\d+/) || [0])[0]];
  if (tint && tint.color) {
    g0 = g0.clone();
    if (!TINT_LIN.has(tint.color)) TINT_LIN.set(tint.color, new THREE.Color(tint.color));
    const c = TINT_LIN.get(tint.color), col = g0.attributes.color.array, ro = g0.attributes.aRough && g0.attributes.aRough.array;
    for (let i = 0, v = 0; i < col.length; i += 3, v++) {
      const l = (col[i] + col[i + 1] + col[i + 2]) / 3;
      if (l > 0.035) continue; // (the blue scope lens, a yellow body: left alone)
      const k = 0.7 + l * 14;
      col[i] = c.r * k; col[i + 1] = c.g * k; col[i + 2] = c.b * k;
      if (ro) ro[v] = tint.rough;
    }
  }
  parts.push(g0);
  if (key.includes('S') && SUP_AT[base]) {
    const [y, z, len, r] = SUP_AT[base];
    parts.push(part(B.cyl, 0x151515, 0, y - len / 2, z, r, len, r), part(B.cyl, 0x262626, 0, y - 0.012, z, r * 1.12, 0.022, r * 1.12), part(B.cyl, 0x262626, 0, y - len + 0.008, z, r * 1.06, 0.016, r * 1.06));
  }
  if (key.includes('L') && at.light) {
    // A tactical light: body on a rail clamp, a pale lens at the front.
    const [y, z] = at.light;
    parts.push(part(B.box, 0x1c1c1c, 0, y + 0.01, z + 0.018, 0.016, 0.03, 0.012), part(B.cyl, 0x202020, 0, y, z, 0.016, 0.07, 0.016), part(B.cyl, 0x2a2a2a, 0, y - 0.035, z, 0.019, 0.016, 0.019), part(B.cyl, 0xf2f5ff, 0, y - 0.044, z, 0.015, 0.003, 0.015));
  }
  if (key.includes('D') && at.sight) {
    // A red dot: low mount, a short tube, the glass with its red point.
    const [y, z] = at.sight;
    parts.push(part(B.box, 0x1a1a1a, 0, y, z - 0.016, 0.022, 0.05, 0.012), part(B.box, 0x161616, 0, y - 0.005, z + 0.006, 0.03, 0.02, 0.034), part(B.box, 0x161616, 0, y + 0.02, z + 0.006, 0.03, 0.012, 0.034),
      part(B.box, 0x22313a, 0, y + 0.0075, z + 0.006, 0.024, 0.004, 0.026), part(B.box, 0xff2a1a, 0, y + 0.006, z + 0.006, 0.004, 0.002, 0.004));
  }
  if (key.includes('M') && at.mag) {
    // The long magazine sticking out below the short one.
    const [y, z, d] = at.mag;
    parts.push(part(B.box, 0x161616, 0, y, z, base === 'pistol' ? 0.026 : 0.034, base === 'pistol' ? 0.042 : 0.055, d), part(B.box, 0x2a2a2a, 0, y, z - d / 2 - 0.004, base === 'pistol' ? 0.03 : 0.038, base === 'pistol' ? 0.046 : 0.06, 0.01));
  }
  if (key.includes('G') && at.grip) {
    const [y, z] = at.grip;
    parts.push(part(B.box, 0x1a1a1a, 0, y, z + 0.01, 0.026, 0.05, 0.012), part(B.cyl, 0x1e1e1e, 0, y, z - 0.035, 0.014, 0.065, 0.014, Math.PI / 2, 0, 0));
  }
  return mergeParts(parts);
}

export function gunGeo(kind) {
  if (GUN_GEOS[kind]) return GUN_GEOS[kind];
  if (kind.includes(':')) return (GUN_GEOS[kind] = modGun(kind));
  if (kind.endsWith('S') && SUP_AT[kind.slice(0, -1)]) {
    const base = kind.slice(0, -1), [y, z, len, r] = SUP_AT[base];
    GUN_GEOS[kind] = mergeParts([
      gunGeo(base),
      part(BASE.cyl, 0x151515, 0, y - len / 2, z, r, len, r),
      part(BASE.cyl, 0x262626, 0, y - 0.012, z, r * 1.12, 0.022, r * 1.12),
      part(BASE.cyl, 0x262626, 0, y - len + 0.008, z, r * 1.06, 0.016, r * 1.06),
    ]);
    return GUN_GEOS[kind];
  }
  const B = BASE, k = 0x1b1b1b, k2 = 0x2a2a2a;
  const long = (len, extra = []) => mergeParts([
    part(B.box, 0x1a1a1a, 0, -0.02, 0.0, 0.03, 0.05, 0.1),
    part(B.box, k, 0, 0.1, 0.035, 0.035, 0.2, 0.075),
    part(B.box, k2, 0, -0.14, 0.05, 0.045, 0.3, 0.07),
    part(B.box, k, 0, -0.1, -0.03, 0.028, 0.07, 0.11),
    part(B.cyl, 0x0d0d0d, 0, -0.3 - len / 2, 0.06, 0.012, len, 0.012),
    ...extra,
  ]);
  if (kind === 'smg') {
    GUN_GEOS[kind] = mergeParts([
      part(B.box, 0x1a1a1a, 0, -0.02, 0.0, 0.03, 0.05, 0.1),
      part(B.box, k2, 0, -0.1, 0.045, 0.04, 0.24, 0.06),
      part(B.box, k, 0, -0.06, -0.04, 0.025, 0.045, 0.13),
      part(B.cyl, 0x0d0d0d, 0, -0.26, 0.05, 0.01, 0.08, 0.01),
    ]);
  } else if (kind === 'long') GUN_GEOS[kind] = long(0.26);
  else if (kind === 'sniper') {
    GUN_GEOS[kind] = long(0.42, [
      part(B.cyl, 0x111111, 0, -0.14, 0.11, 0.022, 0.2, 0.022),
      part(B.cyl, 0x3a5a7a, 0, -0.245, 0.11, 0.018, 0.01, 0.018),
    ]);
  } else if (kind === 'bat') {
    // Wooden bat: grip in the fist, barrel thickening beyond it.
    GUN_GEOS[kind] = mergeParts([
      part(B.cyl, 0x2a2420, 0, 0.02, 0.0, 0.019, 0.08, 0.019),
      part(B.cyl, 0x9c7248, 0, -0.17, 0.0, 0.017, 0.3, 0.017),
      part(B.cyl, 0xa77a4c, 0, -0.5, 0.0, 0.03, 0.38, 0.03),
      part(B.sphereLo, 0xa77a4c, 0, -0.69, 0.0, 0.03, 0.02, 0.03),
    ]);
  } else if (kind === 'knife') {
    GUN_GEOS[kind] = mergeParts([
      part(B.box, 0x3a2418, 0, -0.01, 0.0, 0.018, 0.11, 0.024),
      part(B.box, 0xb8bcc2, 0, -0.06, 0.0, 0.02, 0.012, 0.03),
      part(B.box, 0xd4d8dc, 0, -0.15, 0.004, 0.004, 0.17, 0.024),
    ]);
  } else if (kind === 'baton') {
    GUN_GEOS[kind] = mergeParts([
      part(B.cyl, 0x141414, 0, 0.02, 0.0, 0.02, 0.1, 0.02),
      part(B.cyl, 0x1e1e1e, 0, -0.26, 0.0, 0.016, 0.52, 0.016),
    ]);
  } else if (kind === 'grenade') {
    GUN_GEOS[kind] = mergeParts([
      part(B.sphereLo, 0x4a5a2a, 0, -0.06, 0.03, 0.045, 0.055, 0.045),
      part(B.box, 0x8a8a8a, 0, -0.01, 0.06, 0.012, 0.05, 0.012),
      part(B.cyl, 0xb0b0b0, 0.025, -0.0, 0.055, 0.012, 0.004, 0.012, 0, 0, Math.PI / 2),
    ]);
  } else if (kind === 'jerrycan') {
    // A red 10 L petrol can held by its top handle (body hanging below the
    // hand, spout at the front top corner, stamped X on the sides).
    GUN_GEOS[kind] = mergeParts([
      part(B.box, 0x9e1b12, 0, -0.2, 0.0, 0.11, 0.33, 0.25),
      part(B.box, 0x8a170f, 0, -0.2, 0.0, 0.118, 0.012, 0.23, 0.95, 0, 0),
      part(B.box, 0x8a170f, 0, -0.2, 0.0, 0.118, 0.012, 0.23, -0.95, 0, 0),
      part(B.box, 0x7c140d, 0, -0.012, -0.02, 0.03, 0.022, 0.16),
      part(B.box, 0x7c140d, 0, -0.03, -0.09, 0.03, 0.04, 0.02),
      part(B.box, 0x7c140d, 0, -0.03, 0.05, 0.03, 0.04, 0.02),
      part(B.cyl, 0x6d120c, 0, -0.04, 0.12, 0.022, 0.06, 0.022, 0.7, 0, 0),
      part(B.cyl, 0x1a1a1a, 0, -0.02, 0.14, 0.024, 0.02, 0.024, 0.7, 0, 0),
    ]);
  } else if (kind === 'taser') {
    // An electric pulse pistol: black grip, yellow body, the black dart
    // cartridge at the front.
    GUN_GEOS[kind] = mergeParts([
      part(B.box, 0x1a1a1a, 0, -0.02, 0.0, 0.032, 0.05, 0.1),
      part(B.box, 0xd9c21c, 0, -0.1, 0.045, 0.04, 0.17, 0.06),
      part(B.box, 0x151515, 0, -0.2, 0.045, 0.046, 0.04, 0.066),
      part(B.box, 0x2a2a2a, 0, -0.06, -0.02, 0.012, 0.04, 0.04),
    ]);
  } else if (kind === 'c4') {
    // A block of plastic explosive held in the palm: off-white putty wrapped
    // in grey tape, the detonator box on top with its stub aerial.
    GUN_GEOS[kind] = mergeParts([
      part(B.box, 0xe4dcc4, 0, -0.06, 0.03, 0.05, 0.11, 0.075),
      part(B.box, 0x6b6e72, 0, -0.035, 0.03, 0.054, 0.018, 0.079),
      part(B.box, 0x6b6e72, 0, -0.09, 0.03, 0.054, 0.018, 0.079),
      part(B.box, 0x1b1b1b, 0.03, -0.06, 0.03, 0.02, 0.05, 0.045),
      part(B.cyl, 0x111111, 0.036, -0.005, 0.045, 0.003, 0.06, 0.003),
      part(B.sphereLo, 0xd01a12, 0.041, -0.05, 0.012, 0.006, 0.006, 0.006),
    ]);
  } else if (kind === 'molotov') {
    GUN_GEOS[kind] = mergeParts([
      part(B.cyl, 0x2f5a2a, 0, -0.08, 0.03, 0.035, 0.17, 0.035),
      part(B.cyl, 0x2f5a2a, 0, -0.2, 0.03, 0.014, 0.07, 0.014),
      part(B.sphereLo, 0xff8a2a, 0, -0.25, 0.03, 0.022, 0.035, 0.022),
    ]);
  } else {
    gunMesh();
    GUN_GEOS[kind] = GUN_GEO;
  }
  return GUN_GEOS[kind];
}

// A leather hip holster, the pistol's grip and the back of its slide
// standing out of it (barrel down, slide forwards, grip to the back).
let HOLSTER_GEO = null;
function holsterGeo() {
  if (!HOLSTER_GEO) {
    const B = BASE;
    HOLSTER_GEO = mergeParts([
      part(B.box, 0x24170f, 0, -0.1, 0.035, 0.044, 0.17, 0.062),
      part(B.box, 0x1c120c, 0, 0.0, 0.0, 0.05, 0.045, 0.03),
      part(B.box, 0x232323, 0, 0.02, 0.04, 0.03, 0.05, 0.046),
      part(B.box, 0x1a1a1a, 0, 0.03, -0.015, 0.028, 0.045, 0.08, -0.35, 0, 0),
    ]);
  }
  return HOLSTER_GEO;
}

let GUN_GEO = null;
function gunMesh() {
  if (!GUN_GEO) {
    // Grip in the hand, slide and barrel along the forearm (−y), so the
    // pistol points forward when the arm is raised.
    GUN_GEO = mergeParts([
      part(BASE.box, 0x1a1a1a, 0, -0.02, 0.0, 0.03, 0.05, 0.1),
      part(BASE.box, 0x232323, 0, -0.1, 0.04, 0.032, 0.2, 0.045),
      part(BASE.cyl, 0x0d0d0d, 0, -0.21, 0.045, 0.008, 0.02, 0.008),
    ]);
  }
  const m = new THREE.Mesh(GUN_GEO, BODY_MAT);
  m.castShadow = true;
  m.userData.shared = true; // cached geometries, never disposed with a body
  return m;
}
