// Bicycles: Lyon's Vélo'v (the grey step-through hire bike with its red
// mudguards and front carrier) and a plain town bike in the owner's colour.
// Wheels spin, the bars turn about the head tube, the cranks turn with the
// pedals kept level; the rider's feet follow the pedals (Vehicle.seat).
//
// Bike space: x across (+ left), y up from the road, z forwards.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_MAT, batchLamps } from './carModels.js';

export const BIKE = {
  R: 0.335, // wheel radius (26 inch)
  ZF: 0.54, ZR: -0.54, // axles
  STEER_Z: 0.4, // head tube: the bars, fork and front wheel turn about it
  BB: { y: 0.3, z: -0.03 }, // bottom bracket
  CRANK: 0.17,
  PEDAL_X: 0.13,
  SADDLE: { y: 0.88, z: -0.27 },
};
const { R, ZF, ZR, STEER_Z, BB, CRANK, PEDAL_X } = BIKE;

const MAT = {
  red: new THREE.MeshStandardMaterial({ color: 0xc8102e, roughness: 0.42, metalness: 0.1 }),
  black: new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: 0.55, metalness: 0.2 }),
  saddle: new THREE.MeshStandardMaterial({ color: 0x1b1b1d, roughness: 0.7 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xa9aeb4, roughness: 0.32, metalness: 0.85 }),
  grey: new THREE.MeshStandardMaterial({ color: 0x55595e, roughness: 0.5, metalness: 0.4 }),
};

// A round tube from a to b.
function tube(r, a, b, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const len = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
  g.applyQuaternion(q);
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
// A tube along a smooth curve through points.
function bent(r, pts, seg = 20) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), seg, r, 8, false);
}
function placed(g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  g.scale(sx, sy, sz);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}
// An arc of a tube round the x axis at (y, z), from angle a0 over da
// (angle 0 = straight up, growing towards the back): mudguards.
function guard(r, tr, y, z, a0, da, sx = 1) {
  const g = new THREE.TorusGeometry(r, tr, 6, 18, da);
  g.scale(1, 1, sx);
  // Torus in the xy plane from +x: turn it into the yz plane, starting up.
  g.rotateY(-Math.PI / 2);
  g.rotateX(-Math.PI / 2 - a0);
  g.translate(0, y, z);
  return g;
}
const merge = (list) => (list.length ? mergeGeometries(list.map((x) => (x.index ? x.toNonIndexed() : x)).map((x) => { for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal') x.deleteAttribute(k); return x; })) : null);

const SHAPES = {};
function shape(velov) {
  const key = velov ? 'velov' : 'velo';
  if (SHAPES[key]) return SHAPES[key];
  const paint = [], red = [], black = [], alu = [], saddle = [], grey = [];
  const accent = velov ? red : paint;
  // Frame. The Vélo'v: one fat curved tube from the head down to the
  // cranks (step-through); the town bike: a lower top tube too.
  const fr = velov ? 0.034 : 0.022;
  paint.push(bent(fr, [[0, 0.9, 0.37], [0, 0.66, 0.27], [0, 0.42, 0.12], [0, BB.y + 0.02, BB.z + 0.03]]));
  if (!velov) paint.push(tube(0.018, [0, 0.86, 0.35], [0, 0.74, -0.2]));
  // Seat tube, seat stays, chain stays.
  paint.push(tube(fr * 0.85, [0, BB.y, BB.z], [0, 0.78, -0.21]));
  for (const s of [1, -1]) {
    paint.push(tube(0.013, [0, 0.74, -0.2], [s * 0.055, R, ZR]));
    paint.push(tube(0.014, [0, BB.y, BB.z], [s * 0.055, R, ZR]));
  }
  // Head tube (the bars group holds the fork and the stem).
  paint.push(tube(fr * 0.95, [0, 0.74, 0.39], [0, 0.94, 0.36]));
  // Bottom bracket shell.
  paint.push(placed(new THREE.CylinderGeometry(0.03, 0.03, 0.09, 10), 0, BB.y, BB.z, 0, 0, Math.PI / 2));
  // Seat post and saddle.
  alu.push(tube(0.014, [0, 0.76, -0.205], [0, BIKE.SADDLE.y - 0.04, BIKE.SADDLE.z + 0.01]));
  saddle.push(placed(new THREE.SphereGeometry(1, 14, 8), 0, BIKE.SADDLE.y - 0.02, BIKE.SADDLE.z - 0.02, 0, 0, 0, 0.085, 0.035, 0.14));
  saddle.push(placed(new THREE.SphereGeometry(1, 10, 6), 0, BIKE.SADDLE.y - 0.02, BIKE.SADDLE.z + 0.11, 0, 0, 0, 0.035, 0.025, 0.08));
  // Rear mudguard and the rack-less tail with its lamp; chain case.
  accent.push(guard(R + 0.04, 0.03, R, ZR, -0.35, 2.0, 1.4));
  black.push(placed(new THREE.BoxGeometry(0.012, 0.09, 0.58), -0.075, (BB.y + R) / 2 + 0.01, (BB.z + ZR) / 2, 0, 0, 0));
  black.push(placed(new THREE.CylinderGeometry(0.105, 0.105, 0.014, 20), -0.075, BB.y, BB.z, 0, 0, Math.PI / 2));
  // Kickstand folded along the left chain stay.
  black.push(tube(0.009, [0.06, BB.y - 0.02, BB.z - 0.1], [0.07, 0.2, -0.35]));
  // Hubs (spokes are in the wheel).
  // Steering: fork, stem, swept-back bars, grips, front mudguard, front
  // carrier (Vélo'v: the red bag holder), headlamp.
  const bPaint = [], bRed = [], bBlack = [], bAlu = [], bHead = [];
  const o = -STEER_Z;
  const bAccent = velov ? bRed : bPaint;
  for (const s of [1, -1]) bPaint.push(tube(0.014, [s * 0.05, 0.75, 0.38 + o], [s * 0.05, R, ZF + o]));
  bPaint.push(tube(0.016, [-0.05, 0.75, 0.38 + o], [0.05, 0.75, 0.38 + o]));
  bAlu.push(tube(0.016, [0, 0.93, 0.36 + o], [0, 1.02, 0.4 + o]));
  bAlu.push(bent(0.012, [[-0.27, 1.03, 0.24 + o], [-0.2, 1.035, 0.34 + o], [0, 1.03, 0.41 + o], [0.2, 1.035, 0.34 + o], [0.27, 1.03, 0.24 + o]], 16));
  for (const s of [1, -1]) {
    bBlack.push(placed(new THREE.CylinderGeometry(0.019, 0.019, 0.1, 10), s * 0.285, 1.03, 0.22 + o, 0, s * 0.6, Math.PI / 2));
    bBlack.push(placed(new THREE.BoxGeometry(0.11, 0.008, 0.018), s * 0.22, 1.045, 0.28 + o, 0, s * 0.5, 0)); // brake levers
  }
  bAccent.push(guard(R + 0.04, 0.03, R, ZF + o, -1.0, 1.75, 1.4));
  if (velov) {
    // Front carrier on the head tube: a frame with a red panel, the lamp under it.
    bBlack.push(placed(new THREE.BoxGeometry(0.34, 0.02, 0.3), 0, 0.88, 0.55 + o));
    bRed.push(placed(new THREE.BoxGeometry(0.34, 0.1, 0.015), 0, 0.93, 0.7 + o));
    for (const s of [1, -1]) bRed.push(placed(new THREE.BoxGeometry(0.015, 0.1, 0.3), s * 0.165, 0.93, 0.55 + o));
    bBlack.push(tube(0.01, [0, 0.88, 0.42 + o], [0, 0.78, 0.4 + o]));
    bHead.push(placed(new THREE.SphereGeometry(1, 12, 8), 0, 0.84, 0.71 + o, 0, 0, 0, 0.045, 0.03, 0.02));
  } else {
    bHead.push(placed(new THREE.SphereGeometry(1, 12, 8), 0, 0.9, 0.44 + o, 0, 0, 0, 0.035, 0.03, 0.025));
  }
  const tl = [placed(new THREE.BoxGeometry(0.06, 0.03, 0.02), 0, 0.555, ZR - 0.335, -0.5, 0, 0)];
  // Wheels: tyre, rim, 32 spokes, hub.
  const tyre = new THREE.TorusGeometry(R - 0.018, 0.02, 8, 36); tyre.rotateY(Math.PI / 2);
  const rim = new THREE.TorusGeometry(R - 0.04, 0.009, 6, 36); rim.rotateY(Math.PI / 2);
  const spokes = [];
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2, s = i % 2 ? 1 : -1;
    spokes.push(tube(0.0016, [s * 0.03, 0, 0], [0, Math.cos(a) * (R - 0.045), Math.sin(a) * (R - 0.045)], 3));
  }
  spokes.push(placed(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 10), 0, 0, 0, 0, 0, Math.PI / 2));
  // Cranks: chainring on the right (−x), two arms; pedals apart (kept level).
  const crank = [placed(new THREE.CylinderGeometry(0.095, 0.095, 0.006, 24), -0.06, 0, 0, 0, 0, Math.PI / 2),
    tube(0.012, [-0.085, 0, 0], [-0.085, -CRANK, 0]), tube(0.012, [0.085, 0, 0], [0.085, CRANK, 0]),
    placed(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8), 0, 0, 0, 0, 0, Math.PI / 2)];
  const pedal = placed(new THREE.BoxGeometry(0.085, 0.022, 0.075), 0, 0, 0);
  SHAPES[key] = {
    paint: merge(paint), red: merge(red), black: merge(black), alu: merge(alu), saddle: merge(saddle), grey: merge(grey), tl: merge(tl),
    bPaint: merge(bPaint), bRed: merge(bRed), bBlack: merge(bBlack), bAlu: merge(bAlu), bHead: merge(bHead),
    tyre: merge([tyre]), rim: merge([rim]), spokes: merge(spokes), crank: merge(crank), pedal: merge([pedal]),
  };
  for (const g of Object.values(SHAPES[key])) if (g) g.userData.shared = true;
  return SHAPES[key];
}

export function buildBicycle(paintMat, velov = false) {
  const S = shape(velov);
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  const bars = new THREE.Group();
  bars.position.set(0, 0, STEER_Z);
  const mk = (geo, mat, parent, cast = true) => {
    if (!geo) return null;
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const headMat = new THREE.MeshStandardMaterial({ color: 0xe8ecef, emissive: 0xfff4d6, emissiveIntensity: 0.2, roughness: 0.1, metalness: 0.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8c0612, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.15 });
  batchLamps(headMat, tailMat, 'plain');
  const parts = [
    mk(S.paint, paintMat, chassis), mk(S.red, MAT.red, chassis), mk(S.black, MAT.black, chassis), mk(S.alu, MAT.alu, chassis),
    mk(S.saddle, MAT.saddle, chassis), mk(S.tl, tailMat, chassis, false),
    mk(S.bPaint, paintMat, bars), mk(S.bRed, MAT.red, bars), mk(S.bBlack, MAT.black, bars), mk(S.bAlu, MAT.alu, bars), mk(S.bHead, headMat, bars, false),
  ].filter(Boolean);
  chassis.add(bars);
  // Cranks and pedals.
  const crank = new THREE.Group();
  crank.position.set(0, BB.y, BB.z);
  mk(S.crank, MAT.alu, crank);
  const pedals = [];
  for (const s of [-1, 1]) {
    const p = new THREE.Group();
    p.position.set(s * PEDAL_X, s < 0 ? -CRANK : CRANK, 0);
    mk(S.pedal, MAT.black, p);
    crank.add(p);
    pedals.push(p);
  }
  chassis.add(crank);
  // Wheels: the front one turns with the bars.
  const wheels = [], frontWheels = [bars];
  for (const z of [ZF, ZR]) {
    const holder = new THREE.Group();
    holder.position.set(0, R, z > 0 ? STEER_Z : z);
    const spin = new THREE.Group();
    if (z > 0) spin.position.z = ZF - STEER_Z;
    const t = new THREE.Mesh(S.tyre, CAR_MAT.tyre);
    t.castShadow = true;
    spin.add(t, new THREE.Mesh(S.rim, MAT.alu), new THREE.Mesh(S.spokes, MAT.alu));
    holder.add(spin);
    g.add(holder);
    wheels.push(spin);
    if (z > 0) frontWheels.push(holder);
  }
  const seats = [{ x: 0, y: BIKE.SADDLE.y + 0.1, z: BIKE.SADDLE.z }];
  return { group: g, chassis, parts, headMat, tailMat, lightA: null, lightB: null, wheels, frontWheels, wheelR: R, seats, crank, pedals };
}
