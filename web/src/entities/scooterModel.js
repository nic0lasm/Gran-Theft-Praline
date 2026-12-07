// Scooter: the 125 cm³ maxi-scooter seen all over Lyon. Front shield and
// handlebar cover, step-through floor, a rounded rear body under a two-level
// saddle, the engine and swinging arm on the left, the exhaust on the right,
// 12-inch wheels. Every shell is lofted from a few cross-sections, so the
// panels flow into each other like moulded plastic.
//
// Scooter space: x across (right +), y up from the road, z forwards.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_MAT, plateMaterial, batchLamps } from './carModels.js';

const R = 0.24; // wheel radius
const ZF = 0.64, ZR = -0.64; // axles
const STEER_Z = 0.55; // steering axis: bars, fork and front wheel turn about it

// Smooth curve through keys [[t, v], ...] (Catmull-Rom tangents).
function spline(keys) {
  const n = keys.length;
  const m = keys.map((k, i) => {
    const a = keys[Math.max(0, i - 1)], b = keys[Math.min(n - 1, i + 1)];
    return (b[1] - a[1]) / Math.max(1e-6, b[0] - a[0]);
  });
  return (t) => {
    if (t <= keys[0][0]) return keys[0][1];
    if (t >= keys[n - 1][0]) return keys[n - 1][1];
    let i = 0;
    while (keys[i + 1][0] < t) i++;
    const [t0, v0] = keys[i], [t1, v1] = keys[i + 1], h = t1 - t0, s = (t - t0) / h;
    const s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * h * m[i] + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * h * m[i + 1];
  };
}

// Closed loft. `keys` along the axis t: {t, a, b, c, d, e}: centre (a, b)
// in the section plane, half sizes c (first section axis) and d (second),
// superellipse exponent e. place(t, u, v) maps to x, y, z.
function loft(keys, place, steps = 24, around = 20) {
  const ts = keys.map((k) => k.t);
  const f = {};
  for (const p of ['a', 'b', 'c', 'd', 'e']) f[p] = spline(keys.map((k) => [k.t, k[p] ?? 2.6]));
  const t0 = ts[0], t1 = ts[ts.length - 1];
  const P = [];
  const rows = [];
  for (let i = 0; i <= steps; i++) {
    const t = t0 + ((t1 - t0) * i) / steps;
    const a = f.a(t), b = f.b(t), c = Math.max(0.002, f.c(t)), d = Math.max(0.002, f.d(t)), e = f.e(t);
    const row = [];
    for (let j = 0; j < around; j++) {
      const th = (j / around) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
      const u = a + c * Math.sign(cs) * Math.pow(Math.abs(cs), 2 / e), v = b + d * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / e);
      row.push(place(t, u, v));
    }
    rows.push(row);
  }
  for (const row of rows) for (const p of row) P.push(...p);
  const idx = [];
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < around; j++) {
      const j2 = (j + 1) % around, A = i * around + j, B = i * around + j2, C = (i + 1) * around + j, D = (i + 1) * around + j2;
      idx.push(A, C, B, B, C, D);
    }
  }
  // End caps: a fan to the centre of each end section.
  for (const [i, flip] of [[0, true], [steps, false]]) {
    const c = rows[i].reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / around);
    const ci = P.length / 3;
    P.push(...c);
    for (let j = 0; j < around; j++) {
      const A = i * around + j, B = i * around + ((j + 1) % around);
      if (flip) idx.push(ci, B, A); else idx.push(ci, A, B);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // Outward normals whichever way the sections run.
  const p = g.attributes.position, n = g.attributes.normal;
  const box = new THREE.Box3().setFromBufferAttribute(p), mid = box.getCenter(new THREE.Vector3());
  let dot = 0;
  for (let k = 0; k < p.count; k += 7) dot += (p.getX(k) - mid.x) * n.getX(k) + (p.getY(k) - mid.y) * n.getY(k) + (p.getZ(k) - mid.z) * n.getZ(k);
  if (dot < 0) {
    for (let k = 0; k < idx.length; k += 3) { const t = idx[k + 1]; idx[k + 1] = idx[k + 2]; idx[k + 2] = t; }
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g.toNonIndexed();
}

// Along z: sections across (x, y). Keys {z, y (centre), w (half width), h (half height), e}.
const loftZ = (keys, x0 = 0, steps, around) => loft(keys.map((k) => ({ t: k.z, a: x0, b: k.y, c: k.w, d: k.h, e: k.e })), (t, u, v) => [u, v, t], steps, around);
// Up y: sections across (x, z). Keys {y, z (centre), w (half width), d (half depth), e}.
const loftY = (keys, steps, around) => loft(keys.map((k) => ({ t: k.y, a: 0, b: k.z, c: k.w, d: k.d, e: k.e })), (t, u, v) => [u, t, v], steps, around);

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
function placed(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  let g = geo.clone();
  if (g.index) g = g.toNonIndexed();
  if (g.attributes.uv) g.deleteAttribute('uv');
  _e.set(rx, ry, rz); _q.setFromEuler(_e);
  return g.applyMatrix4(_m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz)));
}
const cyl = (r0, r1, len, seg = 12) => new THREE.CylinderGeometry(r0, r1, len, seg);
// A tube between two points.
function tube(r, a, b, seg = 10) {
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const g = cyl(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  return g.toNonIndexed();
}

// Small wheel: tyre with a rounded profile, black rim with five spokes.
let WHEEL = null;
function wheelGeos() {
  if (WHEEL) return WHEEL;
  const w = 0.11, ri = R * 0.6;
  const prof = [[ri, -w / 2], [R - 0.035, -w / 2], [R - 0.008, -w / 2 + 0.02], [R, 0], [R - 0.008, w / 2 - 0.02], [R - 0.035, w / 2], [ri, w / 2]];
  const tyre = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 28);
  tyre.rotateZ(Math.PI / 2);
  const parts = [placed(new THREE.CylinderGeometry(ri, ri, w * 0.8, 22, 1, true), 0, 0, 0, 0, 0, Math.PI / 2)];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    parts.push(placed(new THREE.BoxGeometry(0.02, ri * 0.9, 0.035), w * 0.25, Math.cos(a) * ri * 0.5, Math.sin(a) * ri * 0.5, a, 0, 0));
  }
  parts.push(placed(cyl(0.045, 0.05, w * 0.9, 12), 0, 0, 0, 0, 0, Math.PI / 2));
  // Brake disc on the left of the front wheel (also drawn on the rear: hidden by the arm).
  parts.push(placed(cyl(R * 0.55, R * 0.55, 0.006, 24), -w * 0.42, 0, 0, 0, 0, Math.PI / 2));
  WHEEL = { tyre, rim: mergeGeometries(parts) };
  return WHEEL;
}

const MAT = {
  seat: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.55, metalness: 0.05 }),
  mat: new THREE.MeshStandardMaterial({ color: 0x232426, roughness: 0.9 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x3c3f44, roughness: 0.45, metalness: 0.7 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xd08a1a, emissive: 0x6a3a00, emissiveIntensity: 0.3, roughness: 0.2 }),
};

// The scooter's shape, built once and drawn by every scooter (one copy in
// memory and in the batches).
let SHAPE = null;
function scooterShape() {
  if (SHAPE) return SHAPE;
  const paint = [], dark = [], metal = [], chrome = [], trim = [], tl = [], amber = [];

  // Front shield: a deep cowl from the floor up to the steering head.
  paint.push(loftY([
    { y: 0.26, z: 0.36, w: 0.15, d: 0.09, e: 2.6 },
    { y: 0.45, z: 0.41, w: 0.2, d: 0.11, e: 2.8 },
    { y: 0.7, z: 0.46, w: 0.23, d: 0.11, e: 3 },
    { y: 0.9, z: 0.49, w: 0.2, d: 0.09, e: 2.8 },
    { y: 0.98, z: 0.49, w: 0.12, d: 0.06, e: 2.4 },
  ], 16, 24));
  // Its inner face (the rider's side) in black plastic.
  trim.push(loftY([
    { y: 0.3, z: 0.31, w: 0.13, d: 0.03, e: 3 },
    { y: 0.6, z: 0.35, w: 0.19, d: 0.035, e: 3.2 },
    { y: 0.88, z: 0.4, w: 0.17, d: 0.03, e: 3 },
  ], 8, 20));
  // Step-through floor: painted sides, ribbed rubber mat on top.
  paint.push(loftZ([
    { z: -0.14, y: 0.3, w: 0.15, h: 0.05, e: 4 },
    { z: 0.1, y: 0.29, w: 0.155, h: 0.05, e: 4 },
    { z: 0.36, y: 0.3, w: 0.15, h: 0.05, e: 4 },
  ], 0, 8, 20));
  for (let k = 0; k < 6; k++) dark.push(placed(new THREE.BoxGeometry(0.26, 0.012, 0.035), 0, 0.349, -0.08 + k * 0.075));
  // Rear body over the engine, tapering to the tail.
  paint.push(loftZ([
    { z: -0.95, y: 0.72, w: 0.05, h: 0.05, e: 2.4 },
    { z: -0.86, y: 0.7, w: 0.11, h: 0.11, e: 2.6 },
    { z: -0.62, y: 0.62, w: 0.17, h: 0.19, e: 3 },
    { z: -0.35, y: 0.56, w: 0.175, h: 0.22, e: 3 },
    { z: -0.14, y: 0.52, w: 0.15, h: 0.2, e: 3 },
  ], 0, 22, 24));
  // Two-level saddle: rider in front, passenger a step higher.
  dark.push(placed(loftZ([
    { z: -0.9, y: 0.8, w: 0.06, h: 0.03, e: 2.4 },
    { z: -0.82, y: 0.83, w: 0.12, h: 0.055, e: 2.6 },
    { z: -0.62, y: 0.845, w: 0.15, h: 0.06, e: 2.8 },
    { z: -0.52, y: 0.82, w: 0.16, h: 0.055, e: 2.8 },
    { z: -0.3, y: 0.79, w: 0.17, h: 0.055, e: 2.8 },
    { z: -0.12, y: 0.74, w: 0.12, h: 0.05, e: 2.6 },
  ], 0, 20, 22), 0, 0, 0));
  // Grab rail round the back of the saddle.
  for (const s of [1, -1]) dark.push(tube(0.014, [s * 0.15, 0.8, -0.5], [s * 0.12, 0.8, -0.86]));
  dark.push(placed(new THREE.TorusGeometry(0.12, 0.014, 6, 12, Math.PI), 0, 0.8, -0.86, Math.PI / 2, 0, Math.PI));
  // Engine and swinging arm on the left, the exhaust on the right, the shock.
  metal.push(loftZ([
    { z: -0.8, y: 0.26, w: 0.05, h: 0.07, e: 2.6 },
    { z: -0.62, y: 0.25, w: 0.07, h: 0.08, e: 3 },
    { z: -0.3, y: 0.3, w: 0.08, h: 0.12, e: 3 },
    { z: -0.15, y: 0.34, w: 0.07, h: 0.08, e: 2.6 },
  ], -0.1, 12, 16));
  metal.push(tube(0.022, [-0.12, 0.3, -0.72], [-0.12, 0.6, -0.55]));
  chrome.push(tube(0.028, [-0.12, 0.38, -0.68], [-0.12, 0.52, -0.6]));
  metal.push(tube(0.022, [0.13, 0.24, -0.25], [0.15, 0.3, -0.45]));
  metal.push(loftZ([
    { z: -0.88, y: 0.36, w: 0.045, h: 0.045, e: 2.2 },
    { z: -0.75, y: 0.34, w: 0.055, h: 0.055, e: 2.2 },
    { z: -0.48, y: 0.31, w: 0.055, h: 0.055, e: 2.2 },
    { z: -0.42, y: 0.3, w: 0.04, h: 0.04, e: 2.2 },
  ], 0.16, 10, 14));
  dark.push(placed(cyl(0.025, 0.025, 0.03, 10), 0.16, 0.36, -0.9, Math.PI / 2, 0, 0));
  trim.push(loftZ([
    { z: -0.8, y: 0.39, w: 0.012, h: 0.035, e: 3 },
    { z: -0.55, y: 0.36, w: 0.014, h: 0.04, e: 3 },
  ], 0.215, 6, 12));
  // Rear mudguard over the wheel, plate holder under the tail.
  trim.push(placed(new THREE.TorusGeometry(R + 0.04, 0.035, 8, 16, 1.4), 0, R, ZR, 0, Math.PI / 2, 2.0, 1, 1, 1.3));
  trim.push(placed(new THREE.BoxGeometry(0.2, 0.012, 0.14), 0, 0.6, -0.97, -0.5, 0, 0));
  // Tail light and indicators.
  tl.push(placed(new THREE.SphereGeometry(1, 14, 10), 0, 0.71, -0.945, 0, 0, 0, 0.075, 0.035, 0.03));
  for (const s of [1, -1]) {
    amber.push(placed(new THREE.SphereGeometry(1, 10, 8), s * 0.1, 0.66, -0.9, 0, 0, 0, 0.03, 0.018, 0.025));
    amber.push(placed(new THREE.SphereGeometry(1, 10, 8), s * 0.17, 0.84, 0.55, 0, 0, 0, 0.03, 0.018, 0.03));
    // Passenger footrests folded against the body.
    dark.push(placed(new THREE.BoxGeometry(0.03, 0.02, 0.09), s * 0.2, 0.4, -0.2));
  }

  // Steering: handlebar cover with the headlight, bars, grips, mirrors,
  // fork and mudguard, all turning about the steering column.
  const bPaint = [], bDark = [], bChrome = [], bHead = [];
  const o = -STEER_Z;
  bPaint.push(placed(loftZ([
    { z: 0.36, y: 1.02, w: 0.1, h: 0.05, e: 2.6 },
    { z: 0.46, y: 1.04, w: 0.19, h: 0.07, e: 3 },
    { z: 0.56, y: 1.02, w: 0.17, h: 0.065, e: 2.8 },
    { z: 0.62, y: 0.99, w: 0.11, h: 0.045, e: 2.4 },
  ], 0, 12, 20), 0, 0, o));
  bHead.push(placed(new THREE.SphereGeometry(1, 16, 10), 0, 1.0, 0.615 + o, 0, 0, 0, 0.1, 0.035, 0.03));
  bDark.push(placed(new THREE.BoxGeometry(0.12, 0.05, 0.07), 0, 1.09, 0.42 + o, -0.5, 0, 0)); // dashboard
  bChrome.push(placed(cyl(0.012, 0.012, 0.62, 10), 0, 1.04, 0.43 + o, 0, 0, Math.PI / 2));
  for (const s of [1, -1]) {
    bDark.push(placed(cyl(0.018, 0.018, 0.12, 10), s * 0.32, 1.04, 0.43 + o, 0, 0, Math.PI / 2));
    bChrome.push(placed(new THREE.BoxGeometry(0.15, 0.008, 0.02), s * 0.3, 1.06, 0.48 + o, 0, s * 0.25, 0)); // brake lever
    bDark.push(tube(0.008, [s * 0.2, 1.08, 0.44 + o], [s * 0.27, 1.21, 0.42 + o], 6));
    bDark.push(placed(new THREE.SphereGeometry(1, 12, 8), s * 0.29, 1.24, 0.42 + o, 0, s * 0.2, s * 0.15, 0.075, 0.045, 0.018));
    bChrome.push(placed(new THREE.SphereGeometry(1, 12, 8), s * 0.29, 1.24, 0.403 + o, 0, s * 0.2, s * 0.15, 0.066, 0.038, 0.004));
    // Fork legs.
    bChrome.push(tube(0.02, [s * 0.075, R, ZF + o], [s * 0.065, 0.62, 0.53 + o]));
  }
  // Front mudguard hugging the tyre.
  bPaint.push(placed(new THREE.TorusGeometry(R + 0.045, 0.04, 8, 18, 1.5), 0, R, ZF + o, 0, Math.PI / 2, 0.85, 1, 1, 1.5));
  const merge = (list) => (list.length ? mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { if (x.attributes.uv) x.deleteAttribute('uv'); return x; })) : null);
  SHAPE = {
    paint: merge(paint), dark: merge([...dark, ...trim]), metal: merge(metal), chrome: merge(chrome), tl: merge(tl), amber: merge(amber),
    bPaint: merge(bPaint), bDark: merge(bDark), bChrome: merge(bChrome), bHead: merge(bHead), plate: new THREE.PlaneGeometry(0.21, 0.13),
  };
  return SHAPE;
}

export function buildScooter(paintMat) {
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  const S = scooterShape();
  const bars = new THREE.Group();
  bars.position.set(0, 0, STEER_Z);
  const mk = (geo, mat, parent, cast = true) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const headMat = new THREE.MeshStandardMaterial({ color: 0xd6dbe2, emissive: 0xfff1c0, emissiveIntensity: 0.2, roughness: 0.08, metalness: 0.7 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8c0612, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.15 });
  batchLamps(headMat, tailMat, 'plain');
  const parts = [
    mk(S.paint, paintMat, chassis), mk(S.dark, MAT.seat, chassis), mk(S.metal, MAT.metal, chassis), mk(S.chrome, CAR_MAT.chrome, chassis),
    mk(S.tl, tailMat, chassis, false), mk(S.amber, MAT.amber, chassis, false),
    mk(S.bPaint, paintMat, bars), mk(S.bDark, MAT.seat, bars), mk(S.bChrome, CAR_MAT.chrome, bars), mk(S.bHead, headMat, bars, false),
  ].filter(Boolean);
  chassis.add(bars);
  const plate = new THREE.Mesh(S.plate, plateMaterial());
  plate.position.set(0, 0.55, -1.01); plate.rotation.set(-0.5, Math.PI, 0);
  chassis.add(plate);

  // Wheels: the front one turns with the bars.
  const wg = wheelGeos();
  const wheels = [], frontWheels = [bars];
  for (const z of [ZF, ZR]) {
    const holder = new THREE.Group();
    holder.position.set(0, R, z > 0 ? STEER_Z : z);
    const spin = new THREE.Group();
    if (z > 0) spin.position.z = ZF - STEER_Z;
    const tyre = new THREE.Mesh(wg.tyre, CAR_MAT.tyre), rim = new THREE.Mesh(wg.rim, MAT.metal);
    tyre.castShadow = true;
    spin.add(tyre, rim);
    holder.add(spin);
    g.add(holder);
    wheels.push(spin);
    if (z > 0) frontWheels.push(holder);
  }
  return { group: g, chassis, parts, headMat, tailMat, lightA: null, lightB: null, wheels, frontWheels, wheelR: R };
}
