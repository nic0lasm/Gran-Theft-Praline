// Boats on the Rhône and the Saône: procedural hulls (V sections, raked
// bow), runabout, semi-rigid, jet-ski, river police launch and the big
// sightseeing boat; arcade physics with thrust, keel grip, planing, banking
// into turns, bobbing on the chop, the current, wakes to jump.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, rand, wrapAngle } from '../util.js';
import { WATER_Y } from '../world/riverScene.js';

export const BOAT_TYPES = {
  horsbord: { name: 'Hors-bord', the: 'le hors-bord', len: 6.4, wid: 2.4, hgt: 1.45, maxSpeed: 27, accel: 7.5, turn: 0.9, grip: 2.6, health: 650, plane: 0.5 },
  semirigide: { name: 'Semi-rigide', the: 'le semi-rigide', len: 5.8, wid: 2.5, hgt: 1.6, maxSpeed: 22, accel: 6.8, turn: 1.0, grip: 3.0, health: 750, plane: 0.45 },
  jetski: { name: 'Jet-ski', the: 'le jet-ski', len: 3.2, wid: 1.2, hgt: 1.1, maxSpeed: 25, accel: 9.5, turn: 1.5, grip: 2.0, health: 320, plane: 0.3, bike: true },
  vedette: { name: 'Vedette de police', the: 'la vedette de police', len: 9.6, wid: 3.1, hgt: 2.7, maxSpeed: 24, accel: 5.8, turn: 0.75, grip: 3.2, health: 1600, plane: 0.55, police: true },
  mouche: { name: 'Bateau-promenade', the: 'le bateau-promenade', len: 28, wid: 6.4, hgt: 3.0, maxSpeed: 6.5, accel: 0.8, turn: 0.2, grip: 5, health: 6000, plane: 0, big: true },
};

const PAINTS = [0xf4f4f0, 0xf4f4f0, 0xb71c1c, 0x0d47a1, 0x1b1b1b, 0xf9a825, 0x00838f];
const STRIPES = [0x0d47a1, 0xb71c1c, 0x1b1b1b, 0x00838f, 0xc62828];

const MAT = {
  teak: new THREE.MeshStandardMaterial({ color: 0x8a5a32, roughness: 0.55 }),
  vinyl: new THREE.MeshStandardMaterial({ color: 0xf1ece2, roughness: 0.6 }),
  vinylDark: new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6 }),
  black: new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.2 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xd8dde0, roughness: 0.25, metalness: 0.9 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x9fb8c8, roughness: 0.05, metalness: 0.1, transmission: 0, transparent: true, opacity: 0.38, depthWrite: false }),
  tubeGrey: new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.7 }),
  tubeOrange: new THREE.MeshStandardMaterial({ color: 0xe0601e, roughness: 0.7 }),
  red: new THREE.MeshStandardMaterial({ color: 0xff2020, emissive: 0xff1010, emissiveIntensity: 0.3 }),
  green: new THREE.MeshStandardMaterial({ color: 0x20ff40, emissive: 0x10ff30, emissiveIntensity: 0.3 }),
  white: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.2 }),
  blueLight: new THREE.MeshStandardMaterial({ color: 0x2050ff, emissive: 0x2050ff, emissiveIntensity: 0 }),
  burnt: new THREE.MeshStandardMaterial({ color: 0x1c1a18, roughness: 1 }),
  fender: new THREE.MeshStandardMaterial({ color: 0xf0f0f0, roughness: 0.6 }),
  flag: new THREE.MeshStandardMaterial({ color: 0x1f3f8f, roughness: 0.8, side: THREE.DoubleSide }),
};

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
function put(geo, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  return geo.applyMatrix4(_m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
}
const box = (w, h, d, x, y, z, rx, ry, rz) => put(new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz);
const cyl = (r0, r1, h, x, y, z, rx, ry, rz, seg = 10) => put(new THREE.CylinderGeometry(r0, r1, h, seg), x, y, z, rx, ry, rz);
function mesh(geos, mat, shadow = true) {
  const g = mergeGeometries(geos.map((q) => (q.index ? q.toNonIndexed() : q)));
  for (const q of geos) q.dispose();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}

// Half-width of the hull at u (0 stern → 1 bow).
function halfWidth(W, u, fine = 0.55) {
  if (u <= fine) return W / 2 * (0.92 + 0.08 * Math.min(1, u / 0.2));
  const t = (u - fine) / (1 - fine);
  return W / 2 * Math.max(0.015, Math.sqrt(Math.max(0, 1 - t * t)));
}

// V hull: stations along the length, each a section gunwale → chine → keel
// → chine → gunwale; the bow lifts and closes on a stem; a flat transom.
function hullGeometry(L, W, top, keel, deadrise, bowLift, fine = 0.55) {
  const NS = 18;
  const rows = [];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS, z = -L / 2 + u * L;
    const hw = halfWidth(W, u, fine);
    const lift = bowLift * Math.pow(Math.max(0, (u - 0.45) / 0.55), 2);
    const kY = keel + lift;
    const sheer = top + 0.12 * Math.pow(u, 3);
    const chY = Math.min(sheer - 0.12, kY + hw * deadrise);
    rows.push([[hw, sheer, z], [hw * 0.96, (sheer + chY) / 2, z], [hw * 0.9, chY, z], [0, kY, z], [-hw * 0.9, chY, z], [-hw * 0.96, (sheer + chY) / 2, z], [-hw, sheer, z]]);
  }
  const pos = [];
  const quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < NS; i++) {
    for (let j = 0; j < 6; j++) quad(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]);
  }
  // Transom.
  const t = rows[0];
  for (let j = 1; j < 6; j++) pos.push(...t[0], ...t[j + 1], ...t[j]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  // Make sure faces point outwards (flip if the first normal points in).
  const n = g.attributes.normal;
  if (n.getX(0) < 0) {
    for (let i = 0; i < pos.length; i += 9) { for (let k = 0; k < 3; k++) { const a = pos[i + 3 + k]; pos[i + 3 + k] = pos[i + 6 + k]; pos[i + 6 + k] = a; } }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return g;
}

// Deck plan (outline at the sheer), as a flat cap.
function deckGeometry(L, W, top, inset = 0, fine = 0.55, from = 0, to = 1) {
  const s = new THREE.Shape();
  const N = 16;
  const pts = [];
  for (let i = 0; i <= N; i++) { const u = from + (to - from) * (i / N); pts.push([halfWidth(W, u, fine) - inset, -L / 2 + u * L]); }
  s.moveTo(pts[0][0], -pts[0][1]);
  for (const p of pts) s.lineTo(p[0], -p[1]);
  for (let i = N; i >= 0; i--) s.lineTo(-pts[i][0], -pts[i][1]);
  s.closePath();
  const g = new THREE.ShapeGeometry(s, 2);
  g.rotateX(-Math.PI / 2);
  g.translate(0, top, 0);
  return g;
}

// Curve along the gunwale (for rub rails and inflatable tubes).
function gunwaleCurve(L, W, y, fine, closed, inset = 0) {
  const pts = [];
  const N = 20;
  for (let i = 0; i <= N; i++) { const u = 0.02 + 0.96 * (i / N); pts.push(new THREE.Vector3(halfWidth(W, u, fine) - inset, y + 0.12 * Math.pow(u, 3), -L / 2 + u * L)); }
  const back = pts.slice(0, -1).reverse().map((p) => new THREE.Vector3(-p.x, p.y, p.z));
  return new THREE.CatmullRomCurve3([...pts, ...back], closed);
}

function textTexture(text, bg, fg, w = 512, h = 96) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.font = `bold ${h * 0.62}px Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let POLICE_TEX = null, MOUCHE_TEX = null;

// Outboard motor at the transom.
function outboard(L, top, big = 1) {
  return [
    box(0.5 * big, 0.62 * big, 0.62 * big, 0, top + 0.28 * big, -L / 2 - 0.36 * big),
    box(0.14, 0.9, 0.2, 0, top - 0.45, -L / 2 - 0.42 * big),
    box(0.22, 0.12, 0.42, 0, top - 0.9, -L / 2 - 0.42 * big),
  ];
}

function buildModel(type, paint, stripe) {
  const d = BOAT_TYPES[type];
  const group = new THREE.Group();
  const chassis = new THREE.Group();
  group.add(chassis);
  const L = d.len, W = d.wid;
  const hullMat = new THREE.MeshPhysicalMaterial({ color: paint, roughness: 0.25, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.08 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: stripe, roughness: 0.35 });
  const parts = [], lights = {}, seats = [];
  const add = (m) => { chassis.add(m); parts.push(m); return m; };
  const navLights = (top, z, w) => {
    add(mesh([box(0.08, 0.06, 0.12, w * 0.45, top + 0.05, z)], MAT.red, false));
    add(mesh([box(0.08, 0.06, 0.12, -w * 0.45, top + 0.05, z)], MAT.green, false));
  };
  if (type === 'horsbord') {
    const top = 0.75, fine = 0.5;
    add(mesh([hullGeometry(L, W, top, -0.35, 0.42, 0.55, fine)], hullMat));
    add(mesh([new THREE.TubeGeometry(gunwaleCurve(L, W + 0.03, top - 0.06, fine, false), 60, 0.06, 5, false)], stripeMat));
    add(mesh([new THREE.TubeGeometry(gunwaleCurve(L, W + 0.02, top - 0.28, fine, false), 60, 0.035, 4, false)], stripeMat, false));
    add(mesh([deckGeometry(L, W, top + 0.005, 0.04, fine, 0.62, 1)], MAT.teak));
    add(mesh([deckGeometry(L, W, top - 0.32, 0.18, fine, 0.0, 0.64)], MAT.teak));
    // Windscreen, dashboard, wheel, seats, sun-pad, chrome rails.
    const wz = L * 0.12;
    const ws = [];
    for (let k = -3; k <= 3; k++) ws.push(box(W * 0.13, 0.5, 0.02, k * W * 0.125, top + 0.25, wz - Math.abs(k) * 0.07, -0.45, -k * 0.09, 0));
    add(mesh(ws, MAT.glass, false));
    add(mesh([box(W * 0.82, 0.3, 0.5, 0, top - 0.05, wz - 0.3)], MAT.vinylDark));
    add(mesh([new THREE.TorusGeometry(0.17, 0.02, 6, 16).rotateX(-0.6).translate(0.4, top + 0.18, wz - 0.62)], MAT.black, false));
    for (const sx of [0.42, -0.42]) {
      add(mesh([box(0.55, 0.2, 0.55, sx, top - 0.22, wz - 1.25), box(0.55, 0.55, 0.12, sx, top + 0.05, wz - 1.55, -0.12)], MAT.vinyl));
      seats.push({ x: sx, y: top - 0.12, z: wz - 1.2 });
    }
    add(mesh([box(W * 0.8, 0.28, 0.8, 0, top - 0.18, -L / 2 + 1.0), box(W * 0.8, 0.45, 0.14, 0, top + 0.05, -L / 2 + 1.45)], MAT.vinyl));
    seats.push({ x: 0.5, y: top - 0.04, z: -L / 2 + 1.05 }, { x: -0.5, y: top - 0.04, z: -L / 2 + 1.05 });
    add(mesh([new THREE.TubeGeometry(gunwaleCurve(L * 0.42, W * 0.6, top + 0.35, 0.2, false, 0), 30, 0.018, 4, false).translate(0, 0, L * 0.3)], MAT.steel, false));
    add(mesh(outboard(L, top, 1.1), MAT.black));
    navLights(top + 0.02, L * 0.35, W * 0.55);
    lights.stern = add(mesh([cyl(0.04, 0.04, 0.6, 0, top + 0.55, -L / 2 + 0.4)], MAT.white, false));
  } else if (type === 'semirigide') {
    const top = 0.55, fine = 0.6;
    add(mesh([hullGeometry(L, W * 0.86, top - 0.1, -0.3, 0.4, 0.4, fine)], MAT.vinylDark));
    add(mesh([new THREE.TubeGeometry(gunwaleCurve(L, W * 0.86, top + 0.08, fine, false, 0), 70, 0.27, 10, false)], paint === 0xf4f4f0 ? MAT.tubeGrey : MAT.tubeOrange));
    add(mesh([deckGeometry(L, W * 0.86, top - 0.16, 0.05, fine)], MAT.tubeGrey));
    // Centre console with a little screen, a jockey seat, the outboard.
    add(mesh([box(0.75, 0.85, 0.7, 0, top + 0.27, 0.2)], MAT.vinyl));
    add(mesh([box(0.72, 0.32, 0.02, 0, top + 0.83, 0.5, -0.35)], MAT.glass, false));
    add(mesh([new THREE.TorusGeometry(0.15, 0.02, 6, 14).rotateX(-0.7).translate(0, top + 0.72, -0.12)], MAT.black, false));
    add(mesh([box(0.6, 0.55, 0.55, 0, top + 0.12, -0.85), box(0.6, 0.12, 0.6, 0, top + 0.44, -0.85)], MAT.vinylDark));
    seats.push({ x: 0, y: top + 0.0, z: -0.5, stand: true }, { x: 0, y: top + 0.08, z: -0.95 }, { x: 0.6, y: top + 0.2, z: 1.3 }, { x: -0.6, y: top + 0.2, z: 1.3 });
    add(mesh(outboard(L, top, 1.0), MAT.black));
    navLights(top + 0.55, 0.55, 0.75);
    lights.stern = add(mesh([cyl(0.03, 0.03, 1.4, 0, top + 0.9, -0.9)], MAT.white, false));
  } else if (type === 'jetski') {
    const top = 0.5, fine = 0.45;
    add(mesh([hullGeometry(L, W, top, -0.25, 0.5, 0.25, fine)], hullMat));
    add(mesh([deckGeometry(L, W, top + 0.005, 0.02, fine)], stripeMat));
    add(mesh([box(0.42, 0.24, 1.35, 0, top + 0.13, -0.35), box(0.5, 0.3, 0.6, 0, top + 0.18, 0.6, -0.4)], MAT.vinylDark));
    add(mesh([box(0.72, 0.035, 0.035, 0, top + 0.55, 0.62), cyl(0.03, 0.03, 0.35, 0, top + 0.38, 0.65, -0.4)], MAT.black, false));
    seats.push({ x: 0, y: top + 0.24, z: -0.25, astride: true }, { x: 0, y: top + 0.24, z: -0.8, astride: true });
  } else if (type === 'vedette') {
    const top = 1.05, fine = 0.55;
    add(mesh([hullGeometry(L, W, top, -0.45, 0.35, 0.6, fine)], hullMat));
    add(mesh([new THREE.TubeGeometry(gunwaleCurve(L, W + 0.04, top - 0.3, fine, false), 70, 0.16, 6, false)], stripeMat));
    add(mesh([deckGeometry(L, W, top + 0.005, 0.03, fine)], MAT.tubeGrey));
    // Wheelhouse with its windows, POLICE boards, light bar, searchlight.
    const cz = 0.3, cl = 3.4, ch = 1.6;
    add(mesh([box(W * 0.78, ch, cl, 0, top + ch / 2, cz), box(W * 0.84, 0.1, cl + 0.4, 0, top + ch + 0.05, cz)], MAT.vinyl));
    add(mesh([box(W * 0.8, 0.6, 0.04, 0, top + 1.1, cz + cl / 2 + 0.01, -0.25), box(0.04, 0.55, cl * 0.8, W * 0.395, top + 1.1, cz), box(0.04, 0.55, cl * 0.8, -W * 0.395, top + 1.1, cz)], MAT.glass, false));
    if (!POLICE_TEX) POLICE_TEX = textTexture('POLICE', '#0d2a7a', '#ffffff');
    const board = new THREE.MeshStandardMaterial({ map: POLICE_TEX, roughness: 0.5 });
    for (const sd of [-1, 1]) add(mesh([put(new THREE.PlaneGeometry(2.6, 0.45), sd * (W / 2 + 0.03), top - 0.05, -0.4, 0, sd * Math.PI / 2, 0)], board, false));
    lights.bar = add(mesh([box(1.2, 0.14, 0.26, 0, top + ch + 0.18, cz + 0.6)], MAT.blueLight, false));
    add(mesh([cyl(0.04, 0.04, 1.4, 0.4, top + ch + 0.7, cz - 1.2), cyl(0.18, 0.15, 0.25, -0.5, top + ch + 0.25, cz + 1.2, Math.PI / 2)], MAT.steel, false));
    const fenders = [];
    for (let k = 0; k < 4; k++) for (const sd of [-1, 1]) fenders.push(cyl(0.11, 0.11, 0.55, sd * (W / 2 + 0.08), top - 0.35, -L / 2 + 1.6 + k * 1.6));
    add(mesh(fenders, MAT.fender, false));
    add(mesh([box(W * 0.8, 0.12, 0.6, 0, top - 0.6, -L / 2 - 0.25)], MAT.tubeGrey));
    seats.push({ x: 0.45, y: top + 0.15, z: cz + 0.6 }, { x: -0.45, y: top + 0.15, z: cz + 0.6 }, { x: 0.6, y: top + 0.25, z: -2.6, stand: true }, { x: -0.6, y: top + 0.25, z: -3.2, stand: true });
    navLights(top + ch, cz + 1.0, W * 0.8);
    lights.stern = add(mesh([cyl(0.04, 0.04, 0.3, 0, top + ch + 0.95, cz - 1.2)], MAT.white, false));
  } else {
    // Sightseeing boat: long and low, a glass-roofed saloon, a wheelhouse
    // forward, a sun deck aft with benches and a flag.
    const top = 1.0, fine = 0.82;
    add(mesh([hullGeometry(L, W, top, -0.9, 0.12, 0.5, fine)], hullMat));
    add(mesh([new THREE.TubeGeometry(gunwaleCurve(L, W + 0.05, top - 0.25, fine, false), 90, 0.12, 5, false)], stripeMat));
    add(mesh([deckGeometry(L, W, top + 0.005, 0.03, fine)], MAT.teak));
    const sz0 = -L * 0.28, sz1 = L * 0.3, sh = 2.0, sw = W - 0.7;
    add(mesh([box(sw, 0.7, sz1 - sz0, 0, top + 0.35, (sz0 + sz1) / 2)], stripeMat));
    const frame = [];
    for (let z = sz0; z <= sz1 + 0.01; z += (sz1 - sz0) / 12) {
      for (const sd of [-1, 1]) frame.push(box(0.08, sh - 0.7, 0.08, sd * sw / 2, top + 0.7 + (sh - 0.7) / 2, z));
      frame.push(box(0.06, 0.06, 0.06, 0, top + sh + 0.35, z), put(new THREE.TorusGeometry(sw / 2, 0.04, 4, 16, Math.PI), 0, top + sh - 0.05, z));
    }
    frame.push(box(0.06, 0.06, sz1 - sz0, 0, top + sh + sw / 2 - 0.05, (sz0 + sz1) / 2));
    add(mesh(frame, MAT.vinyl, false));
    const roof = new THREE.CylinderGeometry(sw / 2, sw / 2, sz1 - sz0, 16, 1, true, -Math.PI / 2, Math.PI);
    roof.rotateX(Math.PI / 2); roof.rotateZ(Math.PI / 2);
    roof.translate(0, top + sh - 0.05, (sz0 + sz1) / 2);
    add(mesh([roof, box(0.04, sh - 0.7, sz1 - sz0, sw / 2 - 0.02, top + 0.7 + (sh - 0.7) / 2, (sz0 + sz1) / 2), box(0.04, sh - 0.7, sz1 - sz0, -sw / 2 + 0.02, top + 0.7 + (sh - 0.7) / 2, (sz0 + sz1) / 2)], MAT.glass, false));
    // Saloon floor and rows of seats.
    const seatsG = [];
    for (let r = 0; r < 9; r++) for (const sd of [-1, 1]) seatsG.push(box(1.6, 0.45, 0.5, sd * 1.35, top + 0.3, sz0 + 1.2 + r * 1.65));
    add(mesh(seatsG, MAT.vinylDark, false));
    for (let r = 0; r < 9; r += 2) for (const sd of [-1, 1]) seats.push({ x: sd * 1.35 + (r % 4 ? 0.4 : -0.4), y: top + 0.55, z: sz0 + 1.2 + r * 1.65, passenger: true });
    // Wheelhouse forward.
    add(mesh([box(2.6, 2.4, 2.4, 0, top + 1.2, sz1 + 1.8), box(2.9, 0.12, 2.8, 0, top + 2.46, sz1 + 1.8)], MAT.vinyl));
    add(mesh([box(2.4, 0.8, 0.04, 0, top + 1.7, sz1 + 3.01), box(0.04, 0.7, 1.8, 1.31, top + 1.7, sz1 + 1.8), box(0.04, 0.7, 1.8, -1.31, top + 1.7, sz1 + 1.8)], MAT.glass, false));
    seats.unshift({ x: 0, y: top + 0.6, z: sz1 + 1.6 });
    // Sun deck aft.
    const aft = [];
    for (let r = 0; r < 3; r++) aft.push(box(W - 1.6, 0.4, 0.45, 0, top + 0.25, sz0 - 1.4 - r * 1.2));
    add(mesh(aft, MAT.teak, false));
    add(mesh([cyl(0.04, 0.04, 2.6, 0, top + 1.3, -L / 2 + 0.6)], MAT.steel, false));
    add(mesh([box(0.02, 0.6, 0.9, 0, top + 2.3, -L / 2 + 0.15)], MAT.flag, false));
    if (!MOUCHE_TEX) MOUCHE_TEX = textTexture('LA BELLE LYONNAISE', '#f4f1ea', '#1d3b6e', 1024, 96);
    const nb = new THREE.MeshStandardMaterial({ map: MOUCHE_TEX, roughness: 0.6 });
    for (const sd of [-1, 1]) add(mesh([put(new THREE.PlaneGeometry(6, 0.55), sd * (W / 2 + 0.02), top - 0.5, L * 0.18, 0, sd * Math.PI / 2, 0)], nb, false));
    navLights(top + 2.46, sz1 + 1.8, 2.8);
    lights.stern = add(mesh([cyl(0.04, 0.04, 0.4, 0, top + 2.8, -L / 2 + 0.6)], MAT.white, false));
  }
  return { group, chassis, parts, lights, seats, hullMat };
}

let nextId = 1;

const _pose = { h: 0, pitch: 0, roll: 0 };

export class Boat {
  constructor(type, x, z, heading, paint = null) {
    const def = BOAT_TYPES[type];
    this.isBoat = true;
    this.id = 'b' + nextId++;
    this.type = type;
    this.def = def;
    this.x = x; this.z = z; this.heading = heading;
    this.y = WATER_Y;
    this.vx = 0; this.vz = 0; this.yawRate = 0;
    this.health = def.health; this.maxHealth = def.health;
    this.driver = null; this.ai = null; this.dead = false; this.burnTimer = 0;
    this.throttle = 0; this.steerAngle = 0;
    this.halfL = def.len / 2; this.halfW = def.wid / 2;
    this.radius = Math.max(def.len, def.wid) / 2;
    this.pitch = 0; this.roll = 0; this.heave = 0; this.heaveV = 0; this.pitchV = 0; this.air = 0; this.vy = 0;
    this.paint = paint ?? (def.police ? 0xf4f4f0 : def.big ? 0xf4f1ea : rand.pick(PAINTS));
    const stripe = def.police ? 0x0d2a7a : def.big ? 0x1d3b6e : rand.pick(STRIPES.filter((c) => c !== this.paint));
    const m = buildModel(type, this.paint, stripe);
    this.mesh = m.group; this.chassis = m.chassis; this.parts = m.parts; this.lights = m.lights; this.seats = m.seats;
    this.hullMat = m.hullMat;
    this.police = !!def.police;
    this.sink = 0;
    this.sync();
  }

  get speed() { return Math.hypot(this.vx, this.vz); }
  get fwdX() { return Math.sin(this.heading); }
  get fwdZ() { return Math.cos(this.heading); }
  get forwardSpeed() { return this.vx * this.fwdX + this.vz * this.fwdZ; }

  sync() {
    this.mesh.position.set(this.x, this.y, this.z);
    this.mesh.rotation.set(0, this.heading, 0);
    this.chassis.rotation.set(-this.pitch, 0, this.roll);
  }

  // controls: {throttle -1..1, steer -1..1}; wave(x, z, t) gives the surface
  // height offset; flow, flowX: the current (m/s, along z and x).
  physics(dt, controls, env) {
    const d = this.def;
    if (this.dead) controls = { throttle: 0, steer: 0 };
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    // Relative to the water (the current carries everything downstream).
    const flowX = env.flowX || 0;
    const wvx = this.vx - flowX, wvz = this.vz - env.flow;
    let vF = wvx * fx + wvz * fz, vS = wvx * rx + wvz * rz;
    const th = clamp(controls.throttle, -1, 1);
    this.throttle = th;
    const sp01 = Math.min(1.2, Math.abs(vF) / d.maxSpeed);
    const inAir = this.air > 0;
    if (!inAir) {
      // Thrust (reverse is weaker), quadratic hull drag, keel grip.
      const thrust = th >= 0 ? th * d.accel : th * d.accel * 0.45;
      vF += thrust * dt;
      const drag = (0.12 + 0.88 * (d.accel / (d.maxSpeed * d.maxSpeed))) * vF * Math.abs(vF) + vF * 0.08;
      vF -= drag * dt;
      if (th === 0) vF *= Math.exp(-0.35 * dt);
      vS *= Math.exp(-d.grip * (0.6 + sp01) * dt);
    }
    // Turning: the rudder or the jet bites with water flow or thrust.
    const steer = clamp(controls.steer, -1, 1);
    this.steerAngle += (steer * 0.6 - this.steerAngle) * Math.min(1, dt * 6);
    const authority = Math.min(1.25, Math.abs(vF) / 6 + Math.abs(th) * 0.45);
    const dir = vF < -0.3 ? -1 : 1;
    let targetYaw = steer * d.turn * authority * dir * (1 - 0.3 * Math.min(1, sp01));
    // Left to the wind (no helm, hardly moving through the water), a hull
    // turns broadside to it (systems/waves.js drift).
    const wd = env.wind;
    if (wd && wd.u > 1 && steer === 0 && Math.abs(vF) < 2 && !d.big) {
      const rel = this.heading - Math.atan2(wd.wx, wd.wz);
      targetYaw += Math.sin(2 * rel) * 0.0016 * wd.u * wd.u * (1 - Math.abs(vF) / 2);
    }
    this.yawRate += (targetYaw - this.yawRate) * Math.min(1, dt * (inAir ? 0.5 : 3.2));
    // Back to world velocity along the old heading, then turn: the hull
    // keeps going its way for a moment (a slide the keel bleeds off).
    this.vx = fx * vF + rx * vS + flowX;
    this.vz = fz * vF + rz * vS + env.flow;
    this.heading = wrapAngle(this.heading + this.yawRate * dt);
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    // Vertical: float on the waves (the plane of the water under the hull:
    // systems/waves.js), planing lifts the hull, jumps off wakes.
    const po = env.pose ? env.pose(_pose) : null;
    const surf = WATER_Y + (po ? po.h : env.wave(this.x, this.z)) - this.sink;
    const lift = d.plane * Math.sin(Math.PI * Math.min(1, sp01 * 1.6)) * 0.18 + d.plane * sp01 * 0.08;
    if (inAir) {
      this.vy -= 13 * dt;
      this.heave += this.vy * dt;
      if (this.heave <= lift) { this.air = 0; this.landed = Math.abs(this.vy); this.vy = 0; this.heave = lift; this.heaveV = 0; }
    } else {
      this.heaveV += ((lift - this.heave) * 30 - this.heaveV * 6) * dt;
      this.heave += this.heaveV * dt;
    }
    this.y = surf + this.heave;
    // Pitch: bow up while climbing onto the plane, nose down when the
    // throttle is cut; roll into turns; the chop rocks everything.
    const hump = d.plane * (Math.sin(Math.PI * clamp(sp01 * 1.8, 0, 1)) * 0.14 + Math.max(0, th) * 0.03 - (th === 0 && vF > 4 ? 0.04 : 0));
    const wavePitch = po ? po.pitch : Math.atan2(env.wave(this.x + fx * this.halfL, this.z + fz * this.halfL) - env.wave(this.x - fx * this.halfL, this.z - fz * this.halfL), d.len);
    const pTarget = hump + wavePitch * (d.big ? 0.4 : 1);
    this.pitchV += ((pTarget - this.pitch) * 40 - this.pitchV * 7) * dt;
    this.pitch += this.pitchV * dt;
    const waveRoll = po ? po.roll : Math.atan2(env.wave(this.x + rx * this.halfW, this.z + rz * this.halfW) - env.wave(this.x - rx * this.halfW, this.z - rz * this.halfW), d.wid);
    // (and a gust heels it a little, more the lighter and higher it is)
    const heel = wd && wd.u > 2 ? clamp(-(wd.wx * rx + wd.wz * rz) * Math.abs(wd.wx * rx + wd.wz * rz) * 0.0009 * (d.big ? 0.15 : d.bike ? 1.4 : 1), -0.08, 0.08) : 0;
    const rTarget = clamp(-this.yawRate * Math.abs(vF) * 0.035 * (d.bike ? 1.8 : 1), -0.4, 0.4) + waveRoll * (d.big ? 0.3 : 0.8) + heel;
    this.roll += (rTarget - this.roll) * Math.min(1, dt * 4);
    this.sync();
  }

  // Hit by something (shots, rams, rocks).
  damage(amount) {
    if (this.dead) return;
    this.health -= amount;
    if (this.health <= 0) { this.health = 0; this.burnTimer = this.burnTimer || 4; }
  }

  dent() { /* fibreglass: no crumple */ }
  repairBody() { }
  setFlat() { }

  explode() {
    this.dead = true;
    this.health = 0;
    for (const p of this.parts) if (!p.material.transparent) p.material = MAT.burnt;
  }

  // Occupants sit (or stand) on the chassis, so they pitch and roll with it.
  seat(h, idx, dt = 0) {
    const s = this.seats[Math.min(idx, this.seats.length - 1)];
    const r = h.root;
    if (!s || (this.dead && this.sink > 1.5)) { r.visible = false; return; }
    if (r.parent !== this.chassis) this.chassis.add(r);
    r.visible = true;
    r.rotation.set(0, 0, 0);
    if (s.stand) {
      r.position.set(s.x, s.y, s.z);
      h.steer = idx === 0 ? this.steerAngle : 0;
      h.animate(dt, 0, idx === 0 ? 'drive' : 'idle');
      if (idx === 0) { h.hips.position.y = 0.95; h.legL.rotation.x = h.legR.rotation.x = 0; h.kneeL.rotation.x = h.kneeR.rotation.x = 0.12; }
      return;
    }
    r.position.set(s.x, s.y - 0.5 * r.scale.y, s.z);
    h.steer = idx === 0 ? this.steerAngle : 0;
    h.animate(dt, 0, idx === 0 ? 'drive' : 'sit');
    if (s.astride) { h.legL.rotation.z = 0.35; h.legR.rotation.z = -0.35; h.kneeL.rotation.x = h.kneeR.rotation.x = 1.4; h.legL.rotation.x = h.legR.rotation.x = -0.9; }
  }

  visuals(dt, night, time) {
    const on = !this.dead && !!this.driver;
    const k = night > 0.15 && on ? 2.5 : 0.25;
    MAT.red.emissiveIntensity = MAT.green.emissiveIntensity = MAT.white.emissiveIntensity = 0.3 + night * 2.2;
    if (this.lights.stern) this.lights.stern.visible = true;
    if (this.lights.bar) {
      const blink = this.siren ? (Math.floor(time * 6) % 2 ? 4 : 0.3) : 0;
      this.lights.bar.material = this.siren ? (this.barMat || (this.barMat = MAT.blueLight.clone())) : MAT.blueLight;
      if (this.barMat) this.barMat.emissiveIntensity = blink;
    }
    void k; void dt;
  }

  // Stand-in for the car API: where a person ends up when stepping off.
  doorPoint(side = 1) {
    const rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    const off = this.halfW + 0.9;
    return { x: this.x + rx * off * side, z: this.z + rz * off * side };
  }

  // Ray vs the boat's box (shots).
  rayHit(o, d, maxDist) {
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading);
    const lx = o.x - this.x, lz = o.z - this.z;
    const ox = lx * c + lz * s, oz = -lx * s + lz * c, oy = o.y - this.y;
    const dx = d.x * c + d.z * s, dz = -d.x * s + d.z * c, dy = d.y;
    const min = [-this.halfW, -0.2, -this.halfL], max = [this.halfW, this.def.hgt, this.halfL];
    const O = [ox, oy, oz], D = [dx, dy, dz];
    let t0 = 0, t1 = maxDist;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(D[k]) < 1e-8) { if (O[k] < min[k] || O[k] > max[k]) return -1; continue; }
      let a = (min[k] - O[k]) / D[k], b = (max[k] - O[k]) / D[k];
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) return -1;
    }
    return t0;
  }

  contains(x, z, r = 0) {
    const c = Math.cos(-this.heading), s = Math.sin(-this.heading);
    const lx = x - this.x, lz = z - this.z;
    const px = lx * c + lz * s, pz = -lx * s + lz * c;
    return Math.abs(px) <= this.halfW + r && Math.abs(pz) <= this.halfL + r;
  }

  // Corners of the hull footprint (world).
  corners() {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading), rx = Math.cos(this.heading), rz = -Math.sin(this.heading);
    const out = [];
    for (const [a, b] of [[this.halfL, 0], [this.halfL * 0.6, this.halfW], [this.halfL * 0.6, -this.halfW], [-this.halfL, this.halfW], [-this.halfL, -this.halfW], [0, this.halfW], [0, -this.halfW]]) {
      out.push({ x: this.x + fx * a + rx * b, z: this.z + fz * a + rz * b });
    }
    return out;
  }
}
