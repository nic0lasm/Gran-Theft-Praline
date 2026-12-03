// Place Bellecour, the spawn point, built to its real proportions: the
// 312 x 200 m square of red gravel, the equestrian statue of Louis XIV with
// the Rhône and Saône allegories, the Saint-Exupéry column, the tourist
// office pavilion, the exhibition hall, kiosks and glazed café rooms
// (bellecourKiosks.js), the playground (bellecourPlayground.js), the winter big wheel, the metro entrances, the trees
// and lawns, candelabra lamps, benches, bins and fountains, and the traffic
// lights of the streets round it (bellecourSignals.js) and the furniture of
// its pavements (bellecourStreet.js). All but the wheel
// stand where they do on the real square, relative to its edges (bellecourPlace.json from the Métropole's tree inventory and
// ground map, osmBellecourPlace.json from OpenStreetMap; see
// tools/city/web_bellecour_place.py).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { T } from './grid.js';
import { makeSignTexture } from './textures.js';
import place from './bellecourPlace.json';
import osmPlace from './osmBellecourPlace.json';
import { buildKiosks } from './bellecourKiosks.js';
import { buildPlayground } from './bellecourPlayground.js';
import { planSignals } from './bellecourSignals.js';
import { planStreet, planVelov, buildBoard } from './bellecourStreet.js';
import { buildHoarding } from './hoarding.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

function placed(geo, x, y, z, rx = 0, ry = 0, rz = 0, s = null) {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), s || V(1, 1, 1));
  g.applyMatrix4(m);
  return g;
}

function meshOf(geos, mat, cast = true) {
  const m = new THREE.Mesh(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g))), mat);
  m.castShadow = cast;
  m.receiveShadow = true;
  return m;
}

export const MAT = {
  bronze: () => new THREE.MeshStandardMaterial({ color: 0x4a4636, metalness: 0.85, roughness: 0.38 }),
  marble: () => new THREE.MeshStandardMaterial({ color: 0xebe6da, roughness: 0.55 }),
  stone: () => new THREE.MeshStandardMaterial({ color: 0xd9cdb4, roughness: 0.8 }),
  iron: () => new THREE.MeshStandardMaterial({ color: 0x1d2420, metalness: 0.6, roughness: 0.45 }),
  gold: () => new THREE.MeshStandardMaterial({ color: 0xd8b04a, metalness: 1, roughness: 0.25 }),
  glass: () => new THREE.MeshStandardMaterial({ color: 0x9fc4d4, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.35, depthWrite: false }),
};

// ---- Louis XIV on horseback (bronze, after Lemot) --------------------------
function equestrian(bronze) {
  const geos = [];
  const cap = (r, len, x, y, z, rx, ry, rz) => geos.push(placed(new THREE.CapsuleGeometry(r, len, 6, 12), x, y, z, rx, ry, rz));
  const cyl = (r0, r1, h, x, y, z, rx = 0, ry = 0, rz = 0) => geos.push(placed(new THREE.CylinderGeometry(r0, r1, h, 10), x, y, z, rx, ry, rz));
  const sph = (r, x, y, z, sx = 1, sy = 1, sz = 1) => geos.push(placed(new THREE.SphereGeometry(r, 14, 10), x, y, z, 0, 0, 0, V(sx, sy, sz)));
  // Horse: barrel, chest, croup (the horse walks towards +Z).
  cap(0.78, 1.7, 0, 2.55, 0, Math.PI / 2, 0, 0);
  sph(0.9, 0, 2.65, 1.05, 1, 1.05, 1);
  sph(0.92, 0, 2.7, -1.1, 1.05, 1, 1.1);
  // Neck and head, proudly raised.
  cap(0.42, 1.0, 0, 3.55, 1.75, -0.65, 0, 0);
  cap(0.26, 0.75, 0, 3.95, 2.55, -1.75, 0, 0);
  sph(0.18, 0.12, 4.2, 2.25); sph(0.18, -0.12, 4.2, 2.25);
  // Mane.
  geos.push(placed(new THREE.BoxGeometry(0.12, 0.35, 1.2), 0, 3.95, 1.45, -0.65, 0, 0));
  // Legs: front left raised (passage), the others planted.
  const leg = (x, z, raised) => {
    if (raised) {
      cap(0.15, 0.75, x, 2.15, z + 0.35, -1.1, 0, 0);
      cap(0.12, 0.6, x, 1.75, z + 0.75, 0.3, 0, 0);
      cyl(0.16, 0.18, 0.18, x, 1.5, z + 0.7);
    } else {
      cap(0.17, 0.9, x, 1.5, z, 0, 0, 0);
      cap(0.12, 0.7, x, 0.55, z, 0, 0, 0);
      cyl(0.16, 0.19, 0.18, x, 0.1, z);
    }
  };
  leg(0.38, 1.1, true); leg(-0.38, 1.15, false); leg(0.38, -1.25, false); leg(-0.38, -1.25, false);
  // Tail.
  cap(0.16, 0.9, 0, 2.35, -1.95, 0.5, 0, 0);
  cap(0.14, 0.7, 0, 1.75, -2.2, 0.15, 0, 0);
  // The king: legs astride, torso, mantle, wig, laurel, baton pointed forward.
  cap(0.2, 0.7, 0.62, 2.85, 0.25, 0.25, 0, 0.25);
  cap(0.2, 0.7, -0.62, 2.85, 0.25, 0.25, 0, -0.25);
  cap(0.36, 0.55, 0, 3.75, 0.05, 0.05, 0, 0);
  geos.push(placed(new THREE.ConeGeometry(0.85, 1.4, 12, 1, true), 0, 3.55, -0.25, 0.35, 0, 0));
  sph(0.27, 0, 4.48, 0.1);
  sph(0.33, 0, 4.4, -0.05, 1.1, 1.25, 0.95); // the long curled wig
  cap(0.1, 0.55, 0.45, 4.05, 0.45, -1.15, 0, -0.35); // right arm and baton
  cyl(0.04, 0.05, 0.75, 0.62, 4.32, 0.98, -1.35, 0, 0);
  cap(0.1, 0.5, -0.42, 3.85, 0.3, -0.6, 0, 0.3); // left arm on the reins
  const m = meshOf(geos, bronze);
  return m;
}

// A seated river god (the Rhône) or goddess (the Saône), bronze.
function riverFigure(bronze, female) {
  const geos = [];
  geos.push(placed(new THREE.CapsuleGeometry(0.4, 0.6, 6, 10), 0, 1.0, 0, -0.25, 0, 0));
  geos.push(placed(new THREE.SphereGeometry(0.24, 12, 10), 0, 1.75, 0.08));
  if (female) geos.push(placed(new THREE.SphereGeometry(0.27, 12, 10), 0, 1.72, -0.06, 0, 0, 0, V(1, 1.2, 1)));
  else geos.push(placed(new THREE.SphereGeometry(0.22, 10, 8), 0, 1.5, 0.22, 0, 0, 0, V(1, 1.3, 0.8))); // beard
  geos.push(placed(new THREE.CapsuleGeometry(0.18, 0.8, 6, 10), 0.25, 0.45, 0.55, Math.PI / 2.3, 0, 0));
  geos.push(placed(new THREE.CapsuleGeometry(0.18, 0.8, 6, 10), -0.25, 0.4, 0.45, Math.PI / 2.1, 0.2, 0));
  geos.push(placed(new THREE.CapsuleGeometry(0.12, 0.6, 6, 10), 0.45, 1.15, 0.2, -0.6, 0, -0.3));
  // The urn pouring the river, and a rudder / horn of plenty.
  geos.push(placed(new THREE.SphereGeometry(0.32, 12, 10), -0.55, 0.55, 0.3, 0, 0, 0.6, V(1, 1.2, 1)));
  geos.push(placed(new THREE.ConeGeometry(0.22, 0.9, 10), 0.7, 0.7, 0.6, 1.2, 0, -0.4));
  return meshOf(geos, bronze);
}

function statueLouisXIV(world, cx, cz) {
  const g = world.grid, scene = world.scene;
  const bronze = MAT.bronze(), marble = MAT.marble(), iron = MAT.iron(), gold = MAT.gold();
  const grp = new THREE.Group();
  const geos = [];
  geos.push(placed(new THREE.BoxGeometry(12, 0.35, 8), 0, 0.175, 0));
  geos.push(placed(new THREE.BoxGeometry(11, 0.35, 7), 0, 0.525, 0));
  geos.push(placed(new THREE.BoxGeometry(8.2, 0.7, 4.6), 0, 1.05, 0));
  geos.push(placed(new THREE.BoxGeometry(7.4, 4.6, 3.8), 0, 3.7, 0));
  geos.push(placed(new THREE.BoxGeometry(8.2, 0.5, 4.6), 0, 6.15, 0));
  geos.push(placed(new THREE.BoxGeometry(7.8, 0.3, 4.2), 0, 6.55, 0));
  // Panels on the long sides.
  for (const s of [-1, 1]) geos.push(placed(new THREE.BoxGeometry(6.4, 3.6, 0.15), 0, 3.7, s * 1.95));
  grp.add(meshOf(geos, marble));
  // Bronze plaques with the dedication.
  const plaqueTex = makeSignTexture('LOUIS XIV', '#3b3a2a', '#e7d9a0', 512, 160, 'bold 72px Georgia, serif');
  for (const s of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.8), new THREE.MeshStandardMaterial({ map: plaqueTex, metalness: 0.7, roughness: 0.4 }));
    p.position.set(0, 4.1, s * 1.92);
    p.rotation.y = s > 0 ? 0 : Math.PI;
    grp.add(p);
  }
  const horse = equestrian(bronze);
  horse.position.y = 6.7;
  horse.rotation.y = Math.PI / 2; // facing the Rhône, as the king does
  horse.scale.setScalar(1.15);
  grp.add(horse);
  const rhone = riverFigure(bronze, false);
  rhone.position.set(5.2, 0.7, 0); rhone.rotation.y = Math.PI / 2;
  const saone = riverFigure(bronze, true);
  saone.position.set(-5.2, 0.7, 0); saone.rotation.y = -Math.PI / 2;
  grp.add(rhone, saone);
  // Railing with gilded spear tips around the monument.
  const rw = 10, rd = 7;
  const posts = [];
  const tips = [];
  for (let x = -rw; x <= rw; x += 0.5) { posts.push([x, -rd], [x, rd]); }
  for (let z = -rd + 0.5; z < rd; z += 0.5) { posts.push([-rw, z], [rw, z]); }
  const postGeo = new THREE.CylinderGeometry(0.03, 0.03, 1.3, 5); postGeo.translate(0, 0.65, 0);
  const tipGeo = new THREE.ConeGeometry(0.06, 0.18, 6); tipGeo.translate(0, 1.38, 0);
  const pi = new THREE.InstancedMesh(postGeo, iron, posts.length);
  const ti = new THREE.InstancedMesh(tipGeo, gold, posts.length);
  const mm = new THREE.Matrix4();
  posts.forEach(([x, z], i) => { mm.makeTranslation(x, 0, z); pi.setMatrixAt(i, mm); ti.setMatrixAt(i, mm); tips.push(i); });
  grp.add(pi, ti);
  const rails = [];
  for (const y of [0.15, 1.15]) {
    rails.push(placed(new THREE.BoxGeometry(rw * 2, 0.06, 0.06), 0, y, -rd), placed(new THREE.BoxGeometry(rw * 2, 0.06, 0.06), 0, y, rd));
    rails.push(placed(new THREE.BoxGeometry(0.06, 0.06, rd * 2), -rw, y, 0), placed(new THREE.BoxGeometry(0.06, 0.06, rd * 2), rw, y, 0));
  }
  grp.add(meshOf(rails, iron));
  grp.position.set(cx, 0, cz);
  scene.add(grp);
  // Collision: the pedestal and the railing.
  g.fillRect(cx - 6, cz - 4, cx + 6, cz + 4, T.OBST);
  g.fillRect(cx - rw, cz - rd - 0.5, cx + rw, cz - rd + 0.5, T.OBST);
  g.fillRect(cx - rw, cz + rd - 0.5, cx + rw, cz + rd + 0.5, T.OBST);
  g.fillRect(cx - rw - 0.5, cz - rd, cx - rw + 0.5, cz + rd, T.OBST);
  g.fillRect(cx + rw - 0.5, cz - rd, cx + rw + 0.5, cz + rd, T.OBST);
  // Floodlights at the corners, for the night.
  return grp;
}

// Saint-Exupéry seated on his column, the Little Prince behind him.
function petitPrince(world, x, z) {
  const stone = new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: 0.5 });
  const geos = [];
  geos.push(placed(new THREE.CylinderGeometry(1.4, 1.6, 0.6, 24), 0, 0.3, 0));
  geos.push(placed(new THREE.CylinderGeometry(0.75, 0.85, 5.6, 24), 0, 3.4, 0));
  geos.push(placed(new THREE.CylinderGeometry(1.0, 0.8, 0.35, 24), 0, 6.35, 0));
  // The aviator, sitting, looking at the city.
  geos.push(placed(new THREE.CapsuleGeometry(0.22, 0.45, 6, 10), 0, 6.95, -0.1, -0.15, 0, 0));
  geos.push(placed(new THREE.SphereGeometry(0.15, 12, 10), 0, 7.45, -0.05));
  geos.push(placed(new THREE.CapsuleGeometry(0.1, 0.45, 6, 8), 0.12, 6.65, 0.25, Math.PI / 2.2, 0, 0));
  geos.push(placed(new THREE.CapsuleGeometry(0.1, 0.45, 6, 8), -0.12, 6.65, 0.25, Math.PI / 2.2, 0, 0));
  // The Little Prince, standing, his scarf in the wind.
  geos.push(placed(new THREE.CapsuleGeometry(0.11, 0.35, 6, 8), 0.1, 6.9, -0.6));
  geos.push(placed(new THREE.SphereGeometry(0.1, 10, 8), 0.1, 7.25, -0.6));
  geos.push(placed(new THREE.BoxGeometry(0.5, 0.05, 0.08), 0.35, 7.12, -0.6, 0, 0, 0.2));
  const m = meshOf(geos, stone);
  m.position.set(x, 0, z);
  world.scene.add(m);
  world.grid.fillCircle(x, z, 1.7, T.OBST);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.4), new THREE.MeshStandardMaterial({ map: makeSignTexture('ANTOINE DE SAINT-EXUPÉRY', '#2e2b25', '#e7d9a0', 512, 128, 'bold 40px Georgia, serif') }));
  plaque.position.set(x, 1.3, z + 0.86);
  world.scene.add(plaque);
}

// Soot on the pavilion's stone after the fire: dark plumes licking up the
// piers from the gutted openings, black under the roof's edge (box faces,
// uv v 0 at the foot, 1 at the top).
let SOOT = null;
function sootMap() {
  if (SOOT) return SOOT;
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
  const top = x.createLinearGradient(0, 0, 0, S * 0.95);
  top.addColorStop(0, 'rgba(18,15,13,0.94)'); top.addColorStop(0.6, 'rgba(25,21,18,0.62)'); top.addColorStop(1, 'rgba(30,26,22,0)');
  x.fillStyle = top; x.fillRect(0, 0, S, S);
  let k = 7;
  const r = () => ((k = (k * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 28; i++) {
    const px = r() * S, w = 10 + r() * 40, y1 = S * (0.45 + r() * 0.45);
    const g = x.createLinearGradient(0, 0, 0, y1);
    g.addColorStop(0, 'rgba(15,12,10,0.5)'); g.addColorStop(1, 'rgba(15,12,10,0)');
    x.fillStyle = g;
    x.beginPath(); x.ellipse(px, y1 * 0.45, w, y1 * 0.55, 0, 0, Math.PI * 2); x.fill();
  }
  SOOT = new THREE.CanvasTexture(c);
  SOOT.colorSpace = THREE.SRGBColorSpace;
  return SOOT;
}

// The day the tourist office pavilion burned (game calendar).
export const PAVILION_FIRE = new Date('2026-10-17T14:30:00');

// The tourist office pavilion (glass between stone piers, flat roof). On 17
// October 2026 a fire gutted it; since then it has stood behind steel sheets
// more than three metres high, its top blackened, the gilt letters torn off
// its roof (Lyon Mag, 21 October and 3 November 2026). From that day of the
// game calendar it is shown so; `state` switches it.
function pavilion(world, x, z, w, d) {
  const stone = MAT.stone(), glass = MAT.glass();
  const geos = [];
  geos.push(placed(new THREE.BoxGeometry(w + 0.6, 0.3, d + 0.6), 0, 0.15, 0));
  for (let k = 0; k <= 6; k++) {
    const px = -w / 2 + (k * w) / 6;
    geos.push(placed(new THREE.BoxGeometry(0.5, 4.2, 0.5), px, 2.4, -d / 2), placed(new THREE.BoxGeometry(0.5, 4.2, 0.5), px, 2.4, d / 2));
  }
  for (const s of [-1, 1]) for (let k = 1; k < 3; k++) geos.push(placed(new THREE.BoxGeometry(0.5, 4.2, 0.5), s * w / 2, 2.4, -d / 2 + (k * d) / 3));
  const grp = new THREE.Group();
  const piers = meshOf(geos, stone);
  grp.add(piers);
  const roof = meshOf([placed(new THREE.BoxGeometry(w + 2.4, 0.5, d + 2.4), 0, 4.65, 0)], stone);
  grp.add(roof);
  const box = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 4.1, d - 0.1), glass);
  box.position.y = 2.35;
  grp.add(box);
  // Inside, seen through the glass: a warm-lit counter.
  const inner = new THREE.Mesh(new THREE.BoxGeometry(w - 1, 1.1, 1), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6 }));
  inner.position.set(0, 0.55, 0);
  grp.add(inner);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.9), new THREE.MeshStandardMaterial({
    map: makeSignTexture('LYON TOURISME', '#d6001c', '#ffffff', 768, 128, 'bold 80px system-ui, sans-serif'), emissive: 0xffffff, emissiveIntensity: 0.3,
  }));
  sign.material.emissiveMap = sign.material.map;
  sign.position.set(0, 4.65, d / 2 + 1.22);
  grp.add(sign);
  grp.position.set(x, 0, z);
  world.scene.add(grp);
  // After the fire: the steel sheets 1.8 m out (past the roof's overhang
  // and the flag mast), on three sides, returning to the pavilion's south
  // wall where its annexe stands; soot on the stone, the inside black.
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2, R = 1.8;
  const hoard = buildHoarding([{ x: x0, z: z1 }, { x: x0 - R, z: z1 }, { x: x0 - R, z: z0 - R }, { x: x1 + R, z: z0 - R }, { x: x1 + R, z: z1 }, { x: x1, z: z1 }],
    { panels: [1, 2, 3], inside: { x, z } });
  world.scene.add(hoard);
  const soot = new THREE.MeshStandardMaterial({ color: 0xd9cdb4, map: sootMap(), roughness: 0.95 });
  const charred = new THREE.MeshStandardMaterial({ color: 0x1b1815, roughness: 0.95 });
  const sootyRoof = new THREE.MeshStandardMaterial({ color: 0x4a443d, roughness: 0.95 });
  const state = {
    burnt: null,
    update() {
      const burnt = ((world.sky && world.sky.date) || new Date()) >= PAVILION_FIRE;
      if (burnt === this.burnt) return;
      this.burnt = burnt;
      hoard.visible = burnt;
      sign.visible = inner.visible = !burnt;
      box.material = burnt ? charred : glass;
      piers.material = burnt ? soot : stone;
      roof.material = burnt ? sootyRoof : stone;
    },
  };
  state.update();
  if (state.burnt) world.grid.fillRect(x0 - R, z0 - R, x1 + R, z1, T.BUILD);
  world.grid.fillRect(x - w / 2 - 0.3, z - d / 2 - 0.3, x + w / 2 + 0.3, z + d / 2 + 0.3, T.BUILD);
  return { door: { x, z: z + d / 2 + 0.6, nx: 0, nz: 1 }, state };
}

// The winter big wheel: rotates, its gondolas stay level, bulbs at night.
function bigWheel(world, x, z) {
  const R = 25, H = R + 4;
  const steel = new THREE.MeshStandardMaterial({ color: 0xf0f0f0, metalness: 0.5, roughness: 0.35 });
  const grp = new THREE.Group();
  grp.position.set(x, 0, z);
  // A-frame legs (the wheel turns in the YZ plane, facing the square).
  const legs = [];
  for (const sx of [-1.6, 1.6]) {
    for (const sz of [-1, 1]) {
      const len = Math.hypot(H, 6.5);
      legs.push(placed(new THREE.CylinderGeometry(0.35, 0.45, len, 8), sx, H / 2, sz * 3.25, Math.atan2(-sz * 6.5, H), 0, 0));
    }
  }
  legs.push(placed(new THREE.BoxGeometry(4.6, 1, 16), 0, 0.5, 0));
  grp.add(meshOf(legs, steel));
  const wheel = new THREE.Group();
  wheel.position.y = H;
  const parts = [];
  for (const sx of [-1.4, 1.4]) {
    parts.push(placed(new THREE.TorusGeometry(R, 0.22, 6, 96), sx, 0, 0, 0, Math.PI / 2, 0));
    parts.push(placed(new THREE.TorusGeometry(R * 0.55, 0.12, 6, 64), sx, 0, 0, 0, Math.PI / 2, 0));
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      parts.push(placed(new THREE.CylinderGeometry(0.07, 0.07, R, 4), sx, Math.cos(a) * R / 2, Math.sin(a) * R / 2, a, 0, 0));
    }
  }
  parts.push(placed(new THREE.CylinderGeometry(1, 1, 3.6, 16), 0, 0, 0, 0, 0, Math.PI / 2));
  wheel.add(meshOf(parts, steel));
  // Bulbs on the rim.
  const bulbMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0 });
  const N = 144;
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 6, 4), bulbMat, N * 2);
  const m = new THREE.Matrix4();
  const col = new THREE.Color();
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    for (const [j, sx] of [[0, -1.55], [1, 1.55]]) {
      m.makeTranslation(sx, Math.sin(a) * R, Math.cos(a) * R);
      bulbs.setMatrixAt(i * 2 + j, m);
      bulbs.setColorAt(i * 2 + j, col.setHSL((i / N) * 3 % 1, 0.9, 0.6));
    }
  }
  wheel.add(bulbs);
  grp.add(wheel);
  // Gondolas.
  const gondolas = [];
  const gMat = [0xd32f2f, 0x1976d2, 0xfbc02d, 0x388e3c].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5 }));
  const glassMat = MAT.glass();
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const gg = new THREE.Group();
    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.8), gMat[k % 4]);
    cab.position.y = -1.6;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.2, 1.9), gMat[k % 4]);
    roof.position.y = -0.3;
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.0, 1.7), glassMat);
    win.position.y = -0.85;
    const hang = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 4), steel);
    hang.position.y = -0.1;
    gg.add(cab, roof, win, hang);
    gg.userData.a = a;
    gg.position.set(0, Math.sin(a) * R, Math.cos(a) * R);
    wheel.add(gg);
    gondolas.push(gg);
  }
  grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  world.scene.add(grp);
  world.grid.fillRect(x - 2.6, z - 8.5, x + 2.6, z + 8.5, T.OBST);
  // Ticket booth.
  const booth = new THREE.Mesh(new THREE.BoxGeometry(2.2, 2.6, 2.2), new THREE.MeshStandardMaterial({ color: 0x8e1b3a, roughness: 0.6 }));
  booth.position.set(x - 6, 1.3, z + 10);
  booth.castShadow = true;
  const bsign = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.5), new THREE.MeshStandardMaterial({ map: makeSignTexture('GRANDE ROUE', '#8e1b3a', '#ffe082', 512, 128, 'bold 64px Georgia, serif'), emissive: 0xffffff, emissiveIntensity: 0.3 }));
  bsign.material.emissiveMap = bsign.material.map;
  bsign.position.set(x - 6, 2.4, z + 11.12);
  world.scene.add(booth, bsign);
  world.grid.fillRect(x - 7.1, z + 8.9, x - 4.9, z + 11.1, T.OBST);
  const state = { R, H, wheel, gondolas, bulbs, bulbMat, angle: 0, x, z, booth: { x: x - 6, z: z + 12 } };
  state.gondolaWorld = (k, out) => {
    const a = gondolas[k].userData.a + state.angle;
    return out.set(x, H + Math.sin(a) * R - 1.0, z + Math.cos(a) * R);
  };
  state.update = (dt, time, night) => {
    state.angle += dt * 0.045;
    wheel.rotation.x = -state.angle;
    for (const gg of gondolas) gg.rotation.x = state.angle;
    bulbMat.emissiveIntensity = night * 2.2;
    if (night > 0.2) bulbMat.emissive.setHSL((time * 0.05) % 1, 0.8, 0.55);
  };
  return state;
}

// Metro entrance: stair well, glass canopy, red "M" totem (lines A and D).
export function metroEntrance(world, x, z, rotY, name) {
  const grp = new THREE.Group();
  const iron = MAT.iron();
  const geos = [];
  geos.push(placed(new THREE.BoxGeometry(3.4, 1.0, 0.15), 0, 0.5, -2.6), placed(new THREE.BoxGeometry(0.15, 1.0, 5.2), -1.7, 0.5, 0), placed(new THREE.BoxGeometry(0.15, 1.0, 5.2), 1.7, 0.5, 0));
  for (const sx of [-1.6, 1.6]) for (const sz of [-2.5, 0, 2.5]) geos.push(placed(new THREE.BoxGeometry(0.1, 2.6, 0.1), sx, 1.3, sz));
  grp.add(meshOf(geos, iron));
  const hole = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 5), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 1 }));
  hole.rotation.x = -Math.PI / 2;
  hole.position.y = 0.02;
  grp.add(hole);
  for (let k = 0; k < 6; k++) {
    const st = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.06, 0.3), new THREE.MeshStandardMaterial({ color: 0x55585c }));
    st.position.set(0, 0.03, -2 + k * 0.75);
    grp.add(st);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.08, 5.4), MAT.glass());
  canopy.position.y = 2.65;
  grp.add(canopy);
  const totem = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.12), new THREE.MeshStandardMaterial({
    map: makeSignTexture('M', '#d6001c', '#ffffff', 128, 128, 'bold 96px system-ui, sans-serif'), emissive: 0xffffff, emissiveIntensity: 0.4,
  }));
  totem.material.emissiveMap = totem.material.map;
  totem.position.set(1.9, 3.1, 2.7);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.7, 6), iron);
  pole.position.set(1.9, 1.35, 2.7);
  const label = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.4), new THREE.MeshStandardMaterial({ map: makeSignTexture(name.toUpperCase() + '  A · D', '#1b1b1b', '#ffffff', 512, 96, 'bold 52px system-ui, sans-serif') }));
  label.position.set(0, 2.85, 2.72);
  grp.add(totem, pole, label);
  grp.position.set(x, 0, z);
  grp.rotation.y = rotY;
  grp.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  world.scene.add(grp);
  // Collision: the well (approximate, rotation is a multiple of 90°).
  const sw = Math.abs(Math.sin(rotY)) > 0.5;
  const hx = sw ? 2.7 : 1.8, hz = sw ? 1.8 : 2.7;
  world.grid.fillRect(x - hx, z - hz, x + hx, z + hz, T.OBST);
  // The entrance point: in front of the stairs.
  return { x: x + Math.sin(rotY) * 3.6, z: z + Math.cos(rotY) * 3.6, ry: rotY, name };
}

// Lyon candelabra: dark green cast iron, lantern on top.
export function lampGeometries() {
  const post = mergeGeometries([
    placed(new THREE.CylinderGeometry(0.28, 0.34, 0.6, 8), 0, 0.3, 0),
    placed(new THREE.CylinderGeometry(0.11, 0.17, 3.8, 8), 0, 2.5, 0),
    placed(new THREE.TorusGeometry(0.16, 0.035, 4, 10), 0, 1.4, 0, Math.PI / 2),
    placed(new THREE.CylinderGeometry(0.07, 0.1, 0.9, 8), 0, 4.8, 0),
    placed(new THREE.CylinderGeometry(0.34, 0.2, 0.18, 6), 0, 5.3, 0),
    placed(new THREE.ConeGeometry(0.42, 0.45, 6), 0, 6.35, 0),
    placed(new THREE.SphereGeometry(0.08, 6, 4), 0, 6.65, 0),
  ].map((g) => g.toNonIndexed()));
  const glass = new THREE.CylinderGeometry(0.36, 0.27, 0.8, 6);
  glass.translate(0, 5.8, 0);
  return { post, glass };
}

export function buildBellecour(world) {
  const g = world.grid, p = world.plaza;
  // Real place on the square (s west to east, t north to south) -> game.
  const at = (o) => ({ x: p.x0 + o.s * (p.x1 - p.x0), z: p.z0 + o.t * (p.z1 - p.z0) });
  const st = at(osmPlace.statue);
  const cx = Math.round(st.x), cz = Math.round(st.z);
  world.bellecourCenter = { x: cx, z: cz };
  const out = { animated: [] };
  // The lawns, cell by cell.
  const [cols, rows] = place.grid, cw = (p.x1 - p.x0) / cols, ch = (p.z1 - p.z0) / rows;
  for (const [r, c0, c1] of place.lawn) g.fillRect(p.x0 + c0 * cw, p.z0 + r * ch, p.x0 + (c1 + 1) * cw, p.z0 + (r + 1) * ch, T.GRASS);
  // Monuments and buildings, then what keeps clear of them.
  statueLouisXIV(world, cx, cz);
  const col = at(osmPlace.column);
  petitPrince(world, col.x, col.z);
  const pv = place.pavilion, pc = at(pv);
  const pavi = pavilion(world, pc.x, pc.z, pv.w, pv.d);
  out.pavilion = pavi.door;
  out.animated.push(pavi.state);
  const wheelAt = { x: p.x1 - 26, z: p.z0 + 46 };
  out.wheel = bigWheel(world, wheelAt.x, wheelAt.z);
  out.animated.push(out.wheel);
  // Metro entrances: stairs north to south on the square's south side,
  // west to east by the north-east corner (as the game's line runs).
  const metroAt = osmPlace.metro.map(at);
  out.metro = metroAt.map((e, i) => metroEntrance(world, e.x, e.z, osmPlace.metro[i].t < 0.5 ? Math.PI / 2 : Math.PI, 'Bellecour'));
  // The exhibition hall, the kiosks, the florist, the bike shop in the
  // pavilion's annexe, the toilets, the flag mast (bellecourKiosks.js).
  const toiletsAt = osmPlace.furniture.filter((f) => f.kind === 'toilet').map(at);
  out.kiosks = buildKiosks(world, at, {
    buildings: place.buildings || [], kiosks: osmPlace.kiosks || [], flags: osmPlace.flags || [], toilets: toiletsAt,
    pav: { x0: pc.x - pv.w / 2, x1: pc.x + pv.w / 2, z0: pc.z - pv.d / 2, z1: pc.z + pv.d / 2 },
  });
  // Since the fire the tourist office receives visitors in Le Rectangle,
  // the twin pavilion (Minformer, 26 October 2026).
  if (pavi.state.burnt && out.kiosks.hallDoor) out.pavilion = out.kiosks.hallDoor;
  // The real traffic lights on the streets round the square, for the street
  // furniture to build (bellecourSignals.js).
  out.signals = planSignals(world, at, osmPlace.signals);
  // The playground: its fences through the real gates, its equipment
  // (bellecourPlayground.js).
  out.playground = buildPlayground(world, at, osmPlace.playground, osmPlace.furniture.filter((f) => f.kind === 'fountain').map(at));
  const clear = (x, z, r) =>
    out.kiosks.blocks(x, z, r) ||
    Math.abs(x - pc.x) < pv.w / 2 + r && Math.abs(z - pc.z) < pv.d / 2 + r ||
    Math.abs(x - cx) < 10 + r && Math.abs(z - cz) < 7 + r ||
    Math.abs(x - wheelAt.x) < 2.5 + r && Math.abs(z - wheelAt.z) < 8 + r ||
    metroAt.some((m) => Math.hypot(x - m.x, z - m.z) < 3 + r);
  // The trees: genus, height and crown of the inventory.
  const trees = [];
  for (const t of place.trees) {
    const q = at(t);
    if (clear(q.x, q.z, 1)) continue;
    trees.push({ x: Math.min(p.x1 - 1, Math.max(p.x0 + 1, q.x)), z: Math.min(p.z1 - 1, Math.max(p.z0 + 1, q.z)), species: t.g || '', height: t.h || 0, crown: t.c || 0 });
  }
  world.addTrees(trees);
  // The candelabra.
  world.addLamps(osmPlace.lamps.map(at).filter((l) => !clear(l.x, l.z, 0.5)));
  // The benches (stone blocks or wooden with a backrest), each with its
  // trunk-free spot.
  const benches = [];
  for (const b of osmPlace.benches) {
    const q = at(b);
    if (clear(q.x, q.z, 0.5) || trees.some((t) => (t.x - q.x) ** 2 + (t.z - q.z) ** 2 < 0.8)) continue;
    benches.push({ ...q, ry: b.r, stone: !!b.k });
  }
  world.addBenches(benches);
  // Litter bins, drinking fountains, the public toilets, bike hoops, the
  // book box, the stone blocks and the glass bins, for the street furniture
  // to build with its own (streetFurniture.js). The toilets standing in a
  // building of their own leave their cabin out.
  world.extraFurniture = osmPlace.furniture.map((f) => ({ kind: f.kind, ...at(f), ry: f.r, m: f.m }))
    .filter((f) => !clear(f.x, f.z, 0.5) && !(f.kind === 'toilet' && out.kiosks.toilets.some((t) => Math.hypot(t.x - f.x, t.z - f.z) < 0.01)))
    .concat(out.kiosks.furniture);
  // The furniture of the pavements round the square, the Vélo'v stations
  // and the stops' passenger information boards (bellecourStreet.js), each
  // with the name of the nearest stop.
  const taken = (x, z, r) => clear(x, z, r) || world.extraFurniture.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < (r + 0.6) ** 2);
  const street = planStreet(world, at, [...(place.street || []), ...(osmPlace.street || [])], taken);
  const velov = planVelov(world, at, place.velov || [], taken);
  const stops = street.filter((f) => f.name && (f.kind === 'shelter' || f.kind === 'stop'));
  out.boards = street.filter((f) => f.kind === 'board').map((f) => {
    if (g.type(f.x, f.z) !== T.ROAD) g.set(g.ix(f.x), g.iz(f.z), T.OBST);
    const d = (o) => Math.hypot(o.x - f.x, o.z - f.z);
    const stop = stops.reduce((b, o) => (!b || d(o) < d(b) ? o : b), null);
    return buildBoard(world, f.x, f.z, f.ry, stop && d(stop) < 40 ? stop.name : 'Bellecour');
  });
  out.animated.push(...out.boards);
  out.street = street;
  world.extraFurniture = world.extraFurniture.concat(street.filter((f) => f.kind !== 'board'), velov);
  return out;
}
