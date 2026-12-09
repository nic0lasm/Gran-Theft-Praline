// Skateboards: a maple deck with its kicktails up at both ends, black grip
// tape on top, a printed underside in the paint, two aluminium trucks and
// four urethane wheels. Everything sits on the chassis so the board pops
// up whole on an ollie (Vehicle.visuals); the rider stands across it
// (humanoid 'skate').
//
// Board space: x across (+ left), y up from the road, z forwards.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const SKATE = {
  R: 0.027, // wheel radius (54 mm)
  ZT: 0.235, // trucks ±
  DECK: 0.1, // deck top
  LEN: 0.8, WID: 0.205,
};
const { R, ZT, DECK, LEN, WID } = SKATE;

export const SKATE_MATS = {
  grip: new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.95 }),
  wood: new THREE.MeshStandardMaterial({ color: 0xc9a46c, roughness: 0.7 }),
  alu: new THREE.MeshStandardMaterial({ color: 0xa9aeb3, roughness: 0.35, metalness: 0.85 }),
  wheel: new THREE.MeshStandardMaterial({ color: 0xe9e2cf, roughness: 0.55 }),
};

const clean = (g) => { g = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k); return g; };
const merge = (list) => mergeGeometries(list.map(clean));

// The deck's outline in plan, rounded nose and tail, as a slab of a given
// thickness with both ends bent up.
function deckGeo(th, y0) {
  const s = new THREE.Shape(), hw = WID / 2, hl = LEN / 2, rr = hw * 0.98;
  s.moveTo(-hw, -hl + rr);
  s.lineTo(-hw, hl - rr);
  s.absarc(0, hl - rr, rr, Math.PI, 0, true);
  s.lineTo(hw, -hl + rr);
  s.absarc(0, -hl + rr, rr, 0, -Math.PI, true);
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false, curveSegments: 10 });
  g.rotateX(Math.PI / 2); // (shape y → z, extruded down)
  g.translate(0, y0, 0);
  // Kicktails: beyond the trucks the deck bends up.
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i), over = Math.abs(z) - (ZT + 0.03);
    if (over > 0) p.setY(i, p.getY(i) + over * 0.42);
  }
  g.computeVertexNormals();
  return g;
}

let S = null;
function shape() {
  if (S) return S;
  const wood = deckGeo(0.011, DECK - 0.002);
  const grip = deckGeo(0.0015, DECK + 0.0005);
  grip.scale(0.985, 1, 0.985);
  const under = deckGeo(0.001, DECK - 0.0125);
  // Trucks: baseplate, kingpin block, hanger with its axle.
  const trucks = [];
  for (const z of [ZT, -ZT]) {
    const base = new THREE.BoxGeometry(0.06, 0.012, 0.09); base.translate(0, DECK - 0.019, z);
    const king = new THREE.CylinderGeometry(0.016, 0.02, 0.03, 8); king.translate(0, DECK - 0.038, z - Math.sign(z) * 0.012);
    const hanger = new THREE.BoxGeometry(0.15, 0.022, 0.03); hanger.translate(0, R + 0.012, z);
    const axle = new THREE.CylinderGeometry(0.004, 0.004, 0.2, 6); axle.rotateZ(Math.PI / 2); axle.translate(0, R, z);
    trucks.push(base, king, hanger, axle);
  }
  const wheel = new THREE.CylinderGeometry(R, R, 0.034, 14); wheel.rotateZ(Math.PI / 2);
  S = { wood: clean(wood), grip: clean(grip), under: clean(under), trucks: merge(trucks), wheel: clean(wheel) };
  return S;
}

export function buildSkateboard(paintMat) {
  const S = shape();
  const g = new THREE.Group();
  const chassis = new THREE.Group();
  g.add(chassis);
  const mk = (geo, mat, parent) => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const parts = [mk(S.wood, SKATE_MATS.wood, chassis), mk(S.grip, SKATE_MATS.grip, chassis), mk(S.under, paintMat, chassis), mk(S.trucks, SKATE_MATS.alu, chassis)];
  const wheels = [], frontWheels = [];
  for (const z of [ZT, -ZT]) {
    const holder = new THREE.Group();
    holder.position.set(0, R, z);
    for (const x of [-0.088, 0.088]) {
      const spin = new THREE.Group();
      spin.position.x = x;
      const w = new THREE.Mesh(S.wheel, SKATE_MATS.wheel);
      w.castShadow = true;
      spin.add(w);
      holder.add(spin);
      wheels.push(spin);
    }
    chassis.add(holder);
  }
  // (standing on the deck: Vehicle.seat drops the root half a metre below)
  const seats = [{ x: 0, y: DECK + 0.5, z: 0 }];
  return { group: g, chassis, parts, headMat: null, tailMat: null, lightA: null, lightB: null, wheels, frontWheels, wheelR: R, seats };
}
