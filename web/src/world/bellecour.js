// Place Bellecour, the spawn point, built to its real proportions: the
// 312 x 200 m square of red gravel, the equestrian statue of Louis XIV on
// its marble pedestal (louisXIV.js), the Saint-Exupéry column, the tourist
// office pavilion, the exhibition hall, kiosks and glazed café rooms
// (bellecourKiosks.js), the playground (bellecourPlayground.js), the winter big wheel, the metro entrances, the trees
// and lawns, candelabra lamps, benches, bins and fountains, and the traffic
// lights of the streets round it (bellecourSignals.js), the furniture of
// its pavements (bellecourStreet.js), its defibrillators, heritage panel,
// e-scooter and delivery bays, textile container and motorbike posts
// (publicKit.js), the plane trees, lamps, metro access
// and TCL lift of its wide east pavement. All but the wheel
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
import { buildArcadePavilion } from './arcadePavilion.js';
import { buildLouisXIV, buildPedestal, PEDESTAL_TOP } from './louisXIV.js';
import { buildSaintExupery } from './saintExupery.js';
import { buildWheel } from './bellecourWheel.js';
import { buildFete } from './feteLumieres.js';
import { buildPerimeter } from './fetePerimeter.js';
import { buildPublicKit } from './publicKit.js';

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

// ---- Louis XIV on horseback (Lemot, 1825; louisXIV.js) ---------------------
function statueLouisXIV(world, cx, cz) {
  const g = world.grid, scene = world.scene;
  const iron = MAT.iron(), gold = MAT.gold();
  const grp = new THREE.Group();
  grp.add(buildPedestal());
  const horse = buildLouisXIV();
  horse.position.y = PEDESTAL_TOP;
  horse.rotation.y = -Math.PI / 2; // turned towards Fourvière, west
  grp.add(horse);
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
  g.fillRect(cx - 6.3, cz - 4.1, cx + 6.3, cz + 4.1, T.OBST);
  g.fillRect(cx - rw, cz - rd - 0.5, cx + rw, cz - rd + 0.5, T.OBST);
  g.fillRect(cx - rw, cz + rd - 0.5, cx + rw, cz + rd + 0.5, T.OBST);
  g.fillRect(cx - rw - 0.5, cz - rd, cx - rw + 0.5, cz + rd, T.OBST);
  g.fillRect(cx + rw - 0.5, cz - rd, cx + rw + 0.5, cz + rd, T.OBST);
  // Floodlights at the corners, for the night.
  return grp;
}

// Saint-Exupéry and the Little Prince on their column (saintExupery.js),
// turned towards the middle of the square (a guess: no source says).
function petitPrince(world, x, z, look) {
  const m = buildSaintExupery();
  m.position.set(x, 0, z);
  m.rotation.y = Math.atan2(look.x - x, look.z - z);
  world.scene.add(m);
  world.grid.fillRect(x - 1.1, z - 1.1, x + 1.1, z + 1.1, T.OBST);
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

// The tourist office pavilion (arcadePavilion.js: arched bays in dressed
// stone under a flat roof, its door on the square). On 17
// October 2026 a fire gutted it; since then it has stood behind steel sheets
// more than three metres high, its top blackened, the gilt letters torn off
// its roof (Lyon Mag, 21 October and 3 November 2026). From that day of the
// game calendar it is shown so; `state` switches it.
function pavilion(world, x, z, w, d) {
  const x0 = x - w / 2, x1 = x + w / 2, z0 = z - d / 2, z1 = z + d / 2;
  // Its arches face the square and the sides; the annexe stands against
  // the south wall.
  const pv = buildArcadePavilion(world, [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }], 5.0, { blank: (e) => e.nz > 0.5 });
  const grp = new THREE.Group();
  // Inside, seen through the glass: a warm-lit counter.
  const inner = new THREE.Mesh(new THREE.BoxGeometry(w - 6, 1.1, 1), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.6 }));
  inner.position.set(0, 0.55, 1.5);
  grp.add(inner);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.42), new THREE.MeshStandardMaterial({
    map: makeSignTexture('LYON TOURISME', '#d6001c', '#ffffff', 768, 128, 'bold 80px system-ui, sans-serif'), emissive: 0xffffff, emissiveIntensity: 0.3,
  }));
  sign.material.emissiveMap = sign.material.map;
  sign.position.set(0, 4.62, -d / 2 - 0.05);
  sign.rotation.y = Math.PI;
  grp.add(sign);
  grp.position.set(x, 0, z);
  world.scene.add(grp);
  // After the fire: the steel sheets 1.8 m out (past the roof's overhang
  // and the flag mast), on three sides, returning to the pavilion's south
  // wall where its annexe stands; soot on the stone, the inside black.
  const R = 1.8;
  const hoard = buildHoarding([{ x: x0, z: z1 }, { x: x0 - R, z: z1 }, { x: x0 - R, z: z0 - R }, { x: x1 + R, z: z0 - R }, { x: x1 + R, z: z1 }, { x: x1, z: z1 }],
    { panels: [1, 2, 3], inside: { x, z } });
  world.scene.add(hoard);
  const M = pv.mats;
  const soot = M.wall.clone();
  soot.color.set(0x8f857b);
  soot.roughness = 0.95;
  const charred = new THREE.MeshStandardMaterial({ color: 0x1b1815, roughness: 0.95 });
  const charredIn = new THREE.MeshStandardMaterial({ color: 0x120f0d, roughness: 1, side: THREE.BackSide });
  const sootyBand = new THREE.MeshStandardMaterial({ map: sootMap(), color: 0x8a8076, roughness: 0.95 });
  const state = {
    burnt: null,
    update() {
      const burnt = ((world.sky && world.sky.date) || new Date()) >= PAVILION_FIRE;
      if (burnt === this.burnt) return;
      this.burnt = burnt;
      hoard.visible = burnt;
      sign.visible = inner.visible = !burnt;
      pv.walls.material = burnt ? soot : M.wall;
      pv.bands.material = burnt ? sootyBand : M.band;
      pv.frames.material = burnt ? charred : M.frame;
      pv.hall.material = burnt ? charredIn : M.hall;
      if (pv.glass) pv.glass.material = burnt ? charred : M.glass;
    },
  };
  state.update();
  if (state.burnt) world.grid.fillRect(x0 - R, z0 - R, x1 + R, z1, T.BUILD);
  world.grid.fillRect(x - w / 2 - 0.3, z - d / 2 - 0.3, x + w / 2 + 0.3, z + d / 2 + 0.3, T.BUILD);
  return { door: { x, z: z0 - 0.6, nx: 0, nz: -1 }, state };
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

// A TCL lift down to the metro: a glass cage in a steel frame under a
// flat roof, the doors to local +z, the red "M" over them.
export function metroLift(world, x, z, rotY) {
  const grp = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x3a3e42, metalness: 0.7, roughness: 0.4 });
  const W = 2.2, Dp = 2.2, Hh = 3.0, geos = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) geos.push(placed(new THREE.BoxGeometry(0.12, Hh, 0.12), (sx * W) / 2, Hh / 2, (sz * Dp) / 2));
  for (const y of [0.06, Hh - 0.15]) {
    geos.push(placed(new THREE.BoxGeometry(W, 0.12, 0.1), 0, y, -Dp / 2), placed(new THREE.BoxGeometry(W, 0.12, 0.1), 0, y, Dp / 2));
    geos.push(placed(new THREE.BoxGeometry(0.1, 0.12, Dp), -W / 2, y, 0), placed(new THREE.BoxGeometry(0.1, 0.12, Dp), W / 2, y, 0));
  }
  // The roof slab and the fascia over the doors, the doors' frame and the
  // call panel.
  geos.push(placed(new THREE.BoxGeometry(W + 0.5, 0.14, Dp + 0.5), 0, Hh + 0.07, 0));
  geos.push(placed(new THREE.BoxGeometry(0.06, 2.1, 0.08), -0.5, 1.05, Dp / 2 + 0.02), placed(new THREE.BoxGeometry(0.06, 2.1, 0.08), 0.5, 1.05, Dp / 2 + 0.02));
  geos.push(placed(new THREE.BoxGeometry(1.06, 0.08, 0.08), 0, 2.12, Dp / 2 + 0.02), placed(new THREE.BoxGeometry(0.03, 2.0, 0.02), 0, 1.06, Dp / 2 + 0.04));
  geos.push(placed(new THREE.BoxGeometry(0.16, 0.3, 0.06), 0.8, 1.15, Dp / 2 + 0.06));
  grp.add(meshOf(geos, steel));
  const glass = [];
  glass.push(placed(new THREE.BoxGeometry(W - 0.1, Hh - 0.3, 0.02), 0, Hh / 2, -Dp / 2));
  glass.push(placed(new THREE.BoxGeometry(0.02, Hh - 0.3, Dp - 0.1), -W / 2, Hh / 2, 0), placed(new THREE.BoxGeometry(0.02, Hh - 0.3, Dp - 0.1), W / 2, Hh / 2, 0));
  glass.push(placed(new THREE.BoxGeometry(W - 0.1, Hh - 0.3, 0.02), 0, Hh / 2, Dp / 2));
  grp.add(meshOf(glass, MAT.glass(), false));
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), new THREE.MeshStandardMaterial({
    map: makeSignTexture('M', '#d6001c', '#ffffff', 128, 128, 'bold 96px system-ui, sans-serif'), emissive: 0xffffff, emissiveIntensity: 0.3,
  }));
  plate.material.emissiveMap = plate.material.map;
  plate.position.set(-0.7, 2.55, Dp / 2 + 0.07);
  grp.add(plate);
  grp.position.set(x, 0, z);
  grp.rotation.y = rotY;
  world.scene.add(grp);
  world.grid.fillRect(x - W / 2 - 0.15, z - Dp / 2 - 0.15, x + W / 2 + 0.15, z + Dp / 2 + 0.15, T.OBST);
  return { x, z, ry: rotY };
}

// A camera mapped on (or within 2.5 m of) the wall of a building of the
// square, as those round Le Rectangle: on the nearest wall, a metre under
// its top, looking out.
function wallCamera(f, walls, inside) {
  let best = null;
  for (const w of walls) {
    if (w.h < 3) continue;
    const pts = w.pts;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j], b = pts[i], ex = b.x - a.x, ez = b.z - a.z, l2 = ex * ex + ez * ez;
      if (l2 < 1) continue;
      const u = Math.max(0.05, Math.min(0.95, ((f.x - a.x) * ex + (f.z - a.z) * ez) / l2));
      const px = a.x + u * ex, pz = a.z + u * ez, d = Math.hypot(f.x - px, f.z - pz);
      if (d < 2.5 && (!best || d < best.d)) best = { d, px, pz, ex, ez, h: w.h };
    }
  }
  if (!best) return f;
  const l = Math.hypot(best.ex, best.ez);
  let nx = best.ez / l, nz = -best.ex / l;
  if (inside(best.px + nx * 0.5, best.pz + nz * 0.5, 0)) { nx = -nx; nz = -nz; }
  // (A shared wall between two parts of a building: no outside.)
  if (inside(best.px + nx * 0.5, best.pz + nz * 0.5, 0)) return f;
  return { ...f, x: best.px + nx * 0.02, z: best.pz + nz * 0.02, ry: Math.atan2(nx, nz), wallY: best.h - 1 };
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
  petitPrince(world, col.x, col.z, at({ s: 0.5, t: 0.5 }));
  const pv = place.pavilion, pc = at(pv);
  const pavi = pavilion(world, pc.x, pc.z, pv.w, pv.d);
  out.pavilion = pavi.door;
  out.animated.push(pavi.state);
  const wheelAt = { x: p.x1 - 26, z: p.z0 + 46 };
  // The winter big wheel (bellecourWheel.js), in its season and hours.
  out.wheel = buildWheel(world, wheelAt.x, wheelAt.z, T);
  out.animated.push(out.wheel);
  // The Fête des Lumières on the square, 5 to 8 December (feteLumieres.js):
  // Twist & Shine west of the statue, Mission Lumignons in the east half,
  // La Pause Bellecour, the info point and Handi-Accueil by the south side.
  out.fete = buildFete(world, T, { prismsAt: { x: -135, z: 365 }, systemAt: { x: -5, z: 393 }, standAt: { x: -32, z: 386 },
    pauseAt: { x: 25, z: 478 }, infoAt: { x: -10, z: 476 } });
  out.animated.push(out.fete);
  // Its security perimeter over the Presqu'île, up in the evenings.
  out.perimeter = buildPerimeter(world, T);
  out.animated.push(out.perimeter);
  // Metro entrances: stairs north to south on the square's south side,
  // west to east by the north-east corner (as the game's line runs).
  const metroAt = osmPlace.metro.map(at);
  out.metro = metroAt.map((e, i) => metroEntrance(world, e.x, e.z, osmPlace.metro[i].t < 0.5 ? Math.PI / 2 : Math.PI, 'Bellecour'));
  // The east pavement (world.js: as wide as in Lyon). Its real things stand
  // at their distance from the kerb (the inventory, OpenStreetMap): the
  // access in the middle of it, its stairs going down from the roadway's
  // side, and the TCL lift further south.
  const D = world.district, kerbX = D.EAST_ST[1], walk = place.walk || {}, osmWalk = osmPlace.walk || {};
  const walkAt = (w) => ({ x: kerbX + w.d, z: at({ s: 0, t: w.t }).z });
  const onWalk = (x, z) => g.type(x, z) === T.OPEN && x > kerbX + 0.6 && x < kerbX + D.EAST_WALK - 0.6;
  for (const w of walk.metro || []) {
    const q = walkAt(w);
    if (!onWalk(q.x, q.z)) continue;
    metroAt.push(q);
    out.metro.push(metroEntrance(world, q.x, q.z, -Math.PI / 2, 'Bellecour'));
  }
  out.lifts = (osmWalk.lift || []).map(walkAt).filter((q) => onWalk(q.x, q.z)).map((q) => metroLift(world, q.x, q.z, -Math.PI / 2));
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
    Math.abs(x - wheelAt.x) < 6 + r && Math.abs(z - wheelAt.z) < 13 + r ||
    Math.abs(x - wheelAt.x + 6) < 1.3 + r && Math.abs(z - wheelAt.z - 10) < 1.1 + r ||
    metroAt.some((m) => Math.hypot(x - m.x, z - m.z) < 3 + r) ||
    out.lifts.some((m) => Math.abs(x - m.x) < 1.2 + r && Math.abs(z - m.z) < 1.2 + r);
  // The trees: genus, height and crown of the inventory.
  const trees = [];
  for (const t of place.trees) {
    const q = at(t);
    if (clear(q.x, q.z, 1)) continue;
    // (the lime trees of the south part mostly in a cast-iron grate, as the
    // inventory gives them; the others in the bare gravel)
    trees.push({ x: Math.min(p.x1 - 1, Math.max(p.x0 + 1, q.x)), z: Math.min(p.z1 - 1, Math.max(p.z0 + 1, q.z)), species: t.g || '', height: t.h || 0, crown: t.c || 0, pit: t.gr ? 'grate' : 'soil' });
  }
  // The shrubs (OpenStreetMap: pomegranates by the north-west corner):
  // small trees, bare in winter like the others.
  for (const f of osmPlace.furniture) {
    if (f.kind !== 'shrub') continue;
    const q = at(f);
    if (!clear(q.x, q.z, 0.5)) trees.push({ ...q, species: f.genus || '', height: 2.6, crown: 2, shrub: true, pit: 'soil' });
  }
  // The row of plane trees along the east pavement, the young ones in
  // their iron guards (one fell on the game's rue de la Barre: left out),
  // each in its pit of bare soil unless the inventory gives it a grate.
  const guards = [];
  for (const w of walk.trees || []) {
    const q = walkAt(w);
    if (!onWalk(q.x, q.z) || clear(q.x, q.z, 0.6)) continue;
    trees.push({ ...q, species: w.g || '', height: w.h || 0, crown: w.c || 0, pit: w.grate ? 'grate' : 'soil' });
    if (w.corset) guards.push(q);
  }
  world.addTrees(trees);
  // The candelabra, and the lamps of the east pavement (moved along it off
  // the game's rue de la Barre when they fall on it).
  const walkLamps = (osmWalk.lamps || []).map(walkAt).map((l) => {
    const dz = [0, 1, -1, 2, -2, 3, -3].find((o) => onWalk(l.x, l.z + o) && !clear(l.x, l.z + o, 0.5));
    return dz === undefined ? null : { x: l.x, z: l.z + dz };
  }).filter(Boolean);
  world.addLamps(osmPlace.lamps.map(at).filter((l) => !clear(l.x, l.z, 0.5)).concat(walkLamps));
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
  // book box, the stone blocks, the glass bins, the video surveillance
  // cameras (on their lamp post or their own mast), the metro's dry riser
  // inlets and the measuring station on its lamp post, for the street
  // furniture to build with its own (streetFurniture.js). The toilets standing in a
  // building of their own leave their cabin out.
  // (The defibrillators, the heritage panel, the e-scooter and delivery
  // bays, the textile container and the motorbike posts: publicKit.js.)
  const KIT = new Set(['aed', 'panel', 'scooters', 'delivery', 'textile', 'motoposts']);
  world.extraFurniture = osmPlace.furniture.filter((f) => !KIT.has(f.kind)).map((f) => ({ kind: f.kind, ...at(f), ry: f.r, m: f.m, c: f.c, lamp: f.lamp }))
    .map((f) => (f.kind === 'camera' && !f.lamp ? wallCamera(f, out.kiosks.walls, out.kiosks.blocks) : f))
    .filter((f) => f.kind !== 'shrub' && (f.wallY || !clear(f.x, f.z, 0.5)) && !(f.kind === 'toilet' && out.kiosks.toilets.some((t) => Math.hypot(t.x - f.x, t.z - f.z) < 0.01)))
    .concat(out.kiosks.furniture);
  // The furniture of the pavements round the square, the Vélo'v stations
  // and the stops' passenger information boards (bellecourStreet.js), each
  // with the name of the nearest stop.
  const taken = (x, z, r) => clear(x, z, r) || world.extraFurniture.some((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < (r + 0.6) ** 2);
  // The motorbike bays, for the traffic to park scooters in (and the
  // delivery bays to keep clear of); those of the slice too
  // (world.planSliceKit, as its small equipment, built here with the
  // square's).
  world.motoBays = (osmPlace.motos || []).map(at).concat(world.sliceMotos || []);
  const street = planStreet(world, at, [...(place.street || []), ...(osmPlace.street || [])], taken);
  const velov = planVelov(world, at, place.velov || [], taken);
  const stops = street.filter((f) => f.name && (f.kind === 'shelter' || f.kind === 'stop'));
  out.boards = street.filter((f) => f.kind === 'board').map((f) => {
    if (g.type(f.x, f.z) !== T.ROAD) g.set(g.ix(f.x), g.iz(f.z), T.OBST);
    const d = (o) => Math.hypot(o.x - f.x, o.z - f.z);
    const stop = stops.reduce((b, o) => (!b || d(o) < d(b) ? o : b), null);
    return buildBoard(world, f.x, f.z, f.ry, stop && d(stop) < 40 ? stop.name : 'Bellecour');
  }).concat((world.sliceBoards || []).map((f) => {
    if (g.type(f.x, f.z) !== T.ROAD) g.set(g.ix(f.x), g.iz(f.z), T.OBST);
    return buildBoard(world, f.x, f.z, f.ry, f.name);
  }));
  out.animated.push(...out.boards);
  out.street = street;
  out.kit = buildPublicKit(world, {
    square: osmPlace.furniture.filter((f) => KIT.has(f.kind)).map((f) => ({ ...f, ...at(f) })),
    street: street.filter((f) => KIT.has(f.kind)).concat(world.sliceKit || []), statue: { x: cx, z: cz }, clear: taken, guards,
  });
  world.extraFurniture = world.extraFurniture.concat(street.filter((f) => f.kind !== 'board' && !KIT.has(f.kind)), velov);
  world.realMeters = street.some((f) => f.kind === 'meter');
  return out;
}
