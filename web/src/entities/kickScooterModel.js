// Electric kick scooters: the hire ones left all over Lyon's pavements
// (a broad deck over two small solid wheels, the battery under it, a
// tall stem with a lamp and a little screen, a kickstand), in the hire
// firms' colours, no names. The bars and front wheel turn about the
// stem; the rider stands on the deck (Vehicle.scootPose).
//
// Scooter space: x across (+ left), y up from the road, z forwards.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_MAT, batchLamps } from './carModels.js';

export const KICK = {
  R: 0.125, // wheel radius (10 inch)
  ZF: 0.43, ZR: -0.42,
  STEER_Z: 0.4,
  DECK: 0.19, // deck top
  BARS: 1.08,
};
const { R, ZF, ZR, STEER_Z, DECK, BARS } = KICK;

const MAT = {
  black: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.6, metalness: 0.2 }),
  grip: new THREE.MeshStandardMaterial({ color: 0x0f0f10, roughness: 0.85 }),
  alu: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.8 }),
  screen: new THREE.MeshStandardMaterial({ color: 0x0a1012, emissive: 0x2a6f8a, emissiveIntensity: 0.6, roughness: 0.2 }),
};

function tube(r, a, b, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b);
  const g = new THREE.CylinderGeometry(r, r, A.distanceTo(B), seg, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}
function box(w, h, d, x, y, z, rx = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return g;
}
const clean = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };
const merge = (list) => mergeGeometries(list.map(clean));

let S = null;
function shape() {
  if (S) return S;
  // Body (in the paint): the deck with its rounded nose and tail, the
  // stem's lower collar, the rear mudguard.
  const deck = new THREE.CapsuleGeometry(0.085, 0.6, 4, 10);
  deck.rotateX(Math.PI / 2); deck.scale(1, 0.55, 1); deck.translate(0, DECK - 0.03, -0.02);
  const paint = merge([
    deck,
    tube(0.032, [0, DECK + 0.02, STEER_Z - 0.06], [0, 0.42, STEER_Z + 0.02]),
    box(0.1, 0.02, 0.24, 0, R * 2 + 0.03, ZR - 0.02, 0.18),
  ]);
  // Black: grip tape on the deck, battery pan, kickstand, the stem.
  const black = merge([
    box(0.15, 0.006, 0.56, 0, DECK + 0.004, -0.02),
    box(0.13, 0.05, 0.5, 0, DECK - 0.08, -0.02),
    tube(0.012, [-0.07, DECK - 0.09, -0.12], [-0.16, 0.02, -0.18]),
  ]);
  // Bars (turn with the steering): stem, handlebar, grips, lamp, screen.
  const stem = merge([tube(0.022, [0, 0.42, 0.02], [0, BARS - 0.04, -0.04])]);
  const bars = merge([tube(0.014, [-0.26, BARS, -0.05], [0.26, BARS, -0.05])]);
  const grips = merge([tube(0.019, [-0.27, BARS, -0.05], [-0.17, BARS, -0.05]), tube(0.019, [0.17, BARS, -0.05], [0.27, BARS, -0.05])]);
  const head = merge([box(0.06, 0.04, 0.03, 0, BARS - 0.12, 0.0)]);
  const screen = merge([box(0.07, 0.012, 0.05, 0, BARS + 0.012, -0.06, -0.35)]);
  const fork = merge([tube(0.012, [0.035, 0.42, 0.02], [0.035, R, ZF - STEER_Z]), tube(0.012, [-0.035, 0.42, 0.02], [-0.035, R, ZF - STEER_Z])]);
  const tl = merge([box(0.06, 0.02, 0.012, 0, R * 2 + 0.02, ZR - 0.15, 0.18)]);
  const tyre = new THREE.TorusGeometry(R - 0.03, 0.03, 8, 20); tyre.rotateY(Math.PI / 2);
  const hub = new THREE.CylinderGeometry(R - 0.045, R - 0.045, 0.04, 14); hub.rotateZ(Math.PI / 2);
  S = { paint, black, stem, bars, grips, head, screen, fork, tl, tyre: clean(tyre), hub: clean(hub) };
  return S;
}

export function buildKickScooter(paintMat) {
  const S = shape();
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  const steer = new THREE.Group();
  steer.position.set(0, 0, STEER_Z);
  const mk = (geo, mat, parent, cast = true) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = cast; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const headMat = new THREE.MeshStandardMaterial({ color: 0xe8ecef, emissive: 0xfff4d6, emissiveIntensity: 0.2, roughness: 0.1, metalness: 0.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0x8c0612, emissive: 0xff1010, emissiveIntensity: 0.3, roughness: 0.15 });
  batchLamps(headMat, tailMat, 'plain');
  const parts = [
    mk(S.paint, paintMat, chassis), mk(S.black, MAT.black, chassis), mk(S.tl, tailMat, chassis, false),
    mk(S.stem, paintMat, steer), mk(S.bars, MAT.black, steer), mk(S.grips, MAT.grip, steer), mk(S.head, headMat, steer, false),
    mk(S.screen, MAT.screen, steer, false), mk(S.fork, MAT.alu, steer),
  ];
  chassis.add(steer);
  const wheels = [], frontWheels = [steer];
  for (const z of [ZF, ZR]) {
    const holder = new THREE.Group();
    holder.position.set(0, R, z > 0 ? STEER_Z : z);
    const spin = new THREE.Group();
    if (z > 0) spin.position.z = ZF - STEER_Z;
    const t = new THREE.Mesh(S.tyre, CAR_MAT.tyre);
    t.castShadow = true;
    spin.add(t, new THREE.Mesh(S.hub, MAT.black));
    holder.add(spin);
    g.add(holder);
    wheels.push(spin);
    if (z > 0) frontWheels.push(holder);
  }
  // (standing on the deck: Vehicle.seat drops the root half a metre below)
  const seats = [{ x: 0, y: DECK + 0.5, z: -0.12 }];
  return { group: g, chassis, parts, headMat, tailMat, lightA: null, lightB: null, wheels, frontWheels, wheelR: R, seats };
}

export const KICK_MATS = MAT;
