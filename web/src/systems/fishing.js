// Fishing, as GTA 6 has it: from the parapet of a quai over the Rhône or
// the Saône, a rod (Caperlan, from the Decathlon of the Presqu'île during
// its real hours, or from one of the anglers on the quais), a float, the
// wait, the bite, the strike, and the fight: the reel held in while the fish
// tires, let go when it runs (the line snaps if pulled too hard), the rod
// held against it (Q/D) when it pulls to one side; then up the quai wall at
// the end of the line. The real fish of the two rivers (roach, bream,
// perch, chub, barbel, carp, zander, pike and the wels catfish, two metres
// and more in the Rhône), the Lyon catch (a hire e-scooter, an old shoe),
// kept in the keepnet or let go; sold to the fishmonger of the
// Saint-Antoine market in the morning.
//   Controls: E at a parapet starts (the rod out); the click held charges
//   the cast, let go casts; the click strikes when the float goes under;
//   the click held reels in; Q/D hold the rod over; F (or Z/S while
//   waiting) puts the rod away; on a fish landed, E keeps it, F lets it go.
// The anglers: now and then, one or two on the parapets near the player,
// a rod out, a float on the water, catching a roach now and then; they talk,
// sell a rod (E), and drop it if threatened.

import * as THREE from 'three';
import { T } from '../world/grid.js';
import { WATER_Y, riverAt, RIVERS } from '../world/riverScene.js';
import { parseHours, isOpen } from '../world/openingHours.js';
import { buildKickScooter } from '../entities/kickScooterModel.js';
import { Ped } from './peds.js';
import { randomOutfit } from '../entities/humanoid.js';
import { WEATHER } from './weather.js';
import { clamp, lerp, dist, dampAngle, rand, formatMoney } from '../util.js';

const ROD_LEN = 3.0, BUTT = 0.42;
const ROD_PRICE = 39, ANGLER_PRICE = 60;
const BAG_N = 6, BAG_KG = 30;
const RINGS = 10, SIDES = 6;
const LINE_N = 22;
const MAX_LINE = 75; // metres on the reel

// The rivers' fish: weight range (kg), length factor (cm = k·∛g), power,
// how long they fight, price per kilo at the fishmonger (under the
// counter: anglers may not sell their catch), legal size (cm), when and
// where they bite (weights for the Saône, the Rhône, day / dusk / night).
export const FISH = [
  { id: 'gardon', name: 'Gardon', art: 'un', kg: [0.1, 0.55], k: 0.4, pow: 0.3, stam: 3, eur: 2, w: { saone: 9, rhone: 5 }, t: [1, 1, 0.3], back: 0x5c6a6a, belly: 0xe2e4dc, fin: 0xc4502e, eye: 0xd03020 },
  { id: 'breme', name: 'Brème', art: 'une', kg: [0.4, 4], k: 0.4, pow: 0.45, stam: 6, eur: 1.5, w: { saone: 7, rhone: 3 }, t: [0.7, 1.2, 0.8], back: 0x4a4636, belly: 0xb8a878, fin: 0x3a3a34, deep: 1.7 },
  { id: 'perche', name: 'Perche', art: 'une', kg: [0.15, 1.4], k: 0.4, pow: 0.5, stam: 4, eur: 16, w: { saone: 5, rhone: 3 }, t: [1.2, 1, 0.2], back: 0x3f5a2e, belly: 0xe4dcc0, fin: 0xd2582a, bars: 1 },
  { id: 'chevesne', name: 'Chevesne', art: 'un', kg: [0.3, 2.5], k: 0.4, pow: 0.55, stam: 5, eur: 1, w: { saone: 4, rhone: 6 }, t: [1, 1, 0.4], back: 0x3c4a50, belly: 0xdad8cc, fin: 0x8a5a44 },
  { id: 'barbeau', name: 'Barbeau', art: 'un', kg: [0.5, 4], k: 0.47, pow: 0.7, stam: 9, eur: 2, w: { saone: 1, rhone: 5 }, t: [0.6, 1.2, 1], back: 0x6a5a3a, belly: 0xd8c8a0, fin: 0x9a6a3a, barbels: 0.06 },
  { id: 'carpe', name: 'Carpe commune', art: 'une', kg: [1.5, 18], k: 0.37, pow: 0.75, stam: 16, eur: 3, w: { saone: 5, rhone: 3 }, t: [0.8, 1.2, 1], back: 0x5a4a24, belly: 0xd8b058, fin: 0x6a4a2a, deep: 1.35, scales: 1 },
  { id: 'sandre', name: 'Sandre', art: 'un', kg: [0.8, 6], k: 0.45, pow: 0.6, stam: 8, eur: 14, size: 50, w: { saone: 4, rhone: 2 }, t: [0.4, 1.6, 1.4], back: 0x50584a, belly: 0xe8e8e0, fin: 0x5a6050, bars: 0.6 },
  { id: 'brochet', name: 'Brochet', art: 'un', kg: [1, 10], k: 0.5, pow: 0.8, stam: 9, eur: 9, size: 60, w: { saone: 3, rhone: 1 }, t: [1.2, 1.1, 0.3], back: 0x3e5a2c, belly: 0xe4e2c4, fin: 0x7a6a2a, spots: 1, long: 1.25 },
  { id: 'silure', name: 'Silure glane', art: 'un', kg: [4, 75], k: 0.53, pow: 1, stam: 30, eur: 4, w: { saone: 1.2, rhone: 1.6 }, t: [0.25, 1, 2.2], back: 0x2e3228, belly: 0xc8c4a8, fin: 0x26281e, silure: 1 },
];
// What else comes up from the bottom of Lyon's rivers.
const JUNK = [
  { id: 'trottinette', name: 'Trottinette en libre-service', kg: [16, 22], w: 0.35, say: 'Une trottinette de location, jetée du quai. Le fleuve en rend des dizaines par an.' },
  { id: 'chaussure', name: 'Vieille chaussure', kg: [0.4, 0.9], w: 0.5, say: 'Une vieille chaussure. Le Rhône rend ce qu’on lui donne.' },
];

const ROD_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.25 });
const REEL_MAT = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.3, metalness: 0.7 });
const LINE_MAT = new THREE.LineBasicMaterial({ color: 0xdfe6e8, transparent: true, opacity: 0.55, depthWrite: false });
const FLOAT_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, emissive: 0x3a0800, emissiveIntensity: 0.25 });
const FISH_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.12 });
const JUNK_MAT = new THREE.MeshStandardMaterial({ color: 0x55664a, roughness: 0.92, metalness: 0.1 });
const SHOE_MAT = new THREE.MeshStandardMaterial({ color: 0x2e2a26, roughness: 0.95 });

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _u = new THREE.Vector3(), _t = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

// ---- Geometry -----------------------------------------------------------
// The rod: rings along its length (cork grip, the reel seat, the blank),
// moved every frame as it bends.
function rodGeometry() {
  const n = RINGS * SIDES;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const idx = [];
  const cork = new THREE.Color(0xb48a5c), seat = new THREE.Color(0x1a1a1c), blank = new THREE.Color(0x23262d), tip = new THREE.Color(0xe8e2d8);
  for (let i = 0; i < RINGS; i++) {
    const s = i / (RINGS - 1);
    const c = s < 0.1 ? cork : s < 0.16 ? seat : s > 0.95 ? tip : blank;
    for (let j = 0; j < SIDES; j++) { const k = (i * SIDES + j) * 3; col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b; }
    if (i < RINGS - 1) for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j, b = i * SIDES + ((j + 1) % SIDES), c2 = a + SIDES, d = b + SIDES;
      idx.push(a, c2, b, b, c2, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
// Ring radius along the rod (s 0 butt .. 1 tip).
const rodR = (s) => (s < 0.1 ? 0.017 : lerp(0.0105, 0.0022, Math.pow((s - 0.1) / 0.9, 0.8)));
// Ring position along the rod (from the butt, metres).
const rodS = (s) => s * (ROD_LEN + BUTT);

let FLOAT_GEO = null;
function floatGeometry() {
  if (FLOAT_GEO) return FLOAT_GEO;
  const parts = [];
  const add = (geo, color) => {
    const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
    parts.push(geo.index ? geo.toNonIndexed() : geo);
  };
  // A pear-shaped float: white under the water line, an orange top and a
  // thin antenna.
  add(new THREE.SphereGeometry(0.045, 10, 5, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 1.6, 1), 0xf2f0e8);
  add(new THREE.SphereGeometry(0.045, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.9, 1), 0xff5a14);
  add(new THREE.CylinderGeometry(0.006, 0.008, 0.16, 5).translate(0, 0.1, 0), 0xff7a1a);
  add(new THREE.CylinderGeometry(0.009, 0.009, 0.03, 5).translate(0, 0.19, 0), 0xffe23a);
  const out = new THREE.BufferGeometry();
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const P = new Float32Array(total * 3), C = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) { P.set(p.attributes.position.array, o * 3); C.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
  out.setAttribute('position', new THREE.BufferAttribute(P, 3));
  out.setAttribute('color', new THREE.BufferAttribute(C, 3));
  out.computeVertexNormals();
  FLOAT_GEO = out;
  return out;
}

// A fish one metre long along +x (head at +x), its back up: a body of
// revolution pressed flat, the tail fin, the dorsal, the belly fins,
// coloured dark on the back, pale on the belly (bars for the perch and the
// zander, spots for the pike, barbels for the barbel and the catfish).
const FISH_GEOS = {};
export function fishGeometry(sp) {
  if (FISH_GEOS[sp.id]) return FISH_GEOS[sp.id];
  const long = sp.long || (sp.silure ? 1.15 : 1), deep = sp.deep || 1;
  const body = new THREE.SphereGeometry(0.5, 22, 12);
  const P = body.attributes.position;
  const col = new Float32Array(P.count * 3);
  const back = new THREE.Color(sp.back), belly = new THREE.Color(sp.belly), c = new THREE.Color();
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const t = x + 0.5; // 0 tail .. 1 head
    // Height and width along the body: full at two thirds towards the head,
    // a narrow wrist before the tail, a rounded (or flat, catfish) head.
    const prof = Math.pow(Math.sin(Math.PI * Math.pow(clamp(t, 0, 1), sp.silure ? 1.6 : 1.25)), 0.75);
    const hgt = (sp.silure ? 0.16 : 0.24 * deep / long) * (0.18 + 0.82 * prof);
    const wid = (sp.silure ? (0.11 + 0.1 * t * t) : 0.09 / long) * (0.25 + 0.75 * prof);
    y = y * 2 * hgt; z = z * 2 * wid;
    if (sp.silure && t > 0.75) y = y * (y > 0 ? 0.75 : 1); // the flat broad head
    P.setXYZ(i, x, y, z);
    // Colour: back to belly, with bars or spots.
    const up = clamp(0.5 + y / (2 * hgt + 1e-6) * 1.6, 0, 1);
    c.copy(belly).lerp(back, Math.pow(up, 0.8));
    if (sp.bars && up > 0.45 && Math.sin(t * Math.PI * 14) > 0.35) c.multiplyScalar(1 - 0.45 * sp.bars);
    if (sp.spots && up > 0.3 && Math.sin(t * 61 + y * 140) * Math.sin(z * 120 + t * 23) > 0.55) c.lerp(new THREE.Color(0xd8d49a), 0.6);
    if (sp.silure && Math.sin(t * 37 + z * 90) * Math.sin(y * 70) > 0.5) c.multiplyScalar(0.72);
    if (t > 0.86 && Math.abs(z) > wid * 0.55 && Math.abs(y - hgt * 0.25) < hgt * 0.25 && t < 0.93) c.setHex(sp.eye || 0x101010);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  body.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const parts = [body.toNonIndexed()];
  const fin = new THREE.Color(sp.fin);
  const tri = (pts) => {
    const g = new THREE.BufferGeometry();
    const a = [];
    for (const p of pts) a.push(...p);
    g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3));
    const cc = new Float32Array(pts.length * 3);
    for (let i = 0; i < pts.length; i++) { cc[i * 3] = fin.r; cc[i * 3 + 1] = fin.g; cc[i * 3 + 2] = fin.b; }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    parts.push(g);
  };
  const H = sp.silure ? 0.1 : 0.2 * deep / long;
  // Tail fin (forked, both faces), dorsal, the pair of pelvic fins.
  const tl = sp.silure ? 0.05 : 0.12;
  for (const s of [1, -1]) {
    tri([[-0.48, 0, 0], [-0.5 - tl, H * 0.9 * s, 0.002 * s], [-0.5 - tl * 0.55, 0, 0]]);
    tri([[-0.48, 0, 0], [-0.5 - tl * 0.55, 0, 0], [-0.5 - tl, H * 0.9 * s, -0.002 * s]]);
  }
  if (sp.silure) {
    // the long anal fin under the tail half, a tiny dorsal
    tri([[-0.46, -0.03, 0], [0.12, -0.05, 0], [-0.46, -0.1, 0]]);
    tri([[-0.46, -0.03, 0], [-0.46, -0.1, 0], [0.12, -0.05, 0]]);
    tri([[0.18, 0.07, 0], [0.24, 0.12, 0], [0.28, 0.08, 0]]);
    tri([[0.18, 0.07, 0], [0.28, 0.08, 0], [0.24, 0.12, 0]]);
  } else {
    const d0 = sp.id === 'brochet' ? -0.32 : -0.05, d1 = sp.id === 'brochet' ? -0.18 : 0.22;
    const dh = sp.bars ? 0.13 : 0.09;
    tri([[d0, H * 0.82, 0], [lerp(d0, d1, 0.3), H * 0.82 + dh, 0], [d1, H * 0.92, 0]]);
    tri([[d0, H * 0.82, 0], [d1, H * 0.92, 0], [lerp(d0, d1, 0.3), H * 0.82 + dh, 0]]);
    for (const s of [1, -1]) {
      tri([[0.05, -H * 0.7, 0.02 * s], [-0.04, -H * 0.7 - 0.07, 0.04 * s], [-0.02, -H * 0.72, 0.015 * s]]);
      tri([[0.05, -H * 0.7, 0.02 * s], [-0.02, -H * 0.72, 0.015 * s], [-0.04, -H * 0.7 - 0.07, 0.04 * s]]);
    }
  }
  if (sp.barbels || sp.silure) {
    const L = sp.silure ? 0.3 : sp.barbels;
    for (const s of [1, -1]) {
      const cyl = new THREE.CylinderGeometry(0.003, 0.006, L, 4).rotateZ(Math.PI / 2 + 0.5).rotateY(-0.5 * s).translate(0.5 + L * 0.3, -0.01, (0.06 + L * 0.2) * s);
      const cc = new Float32Array(cyl.attributes.position.count * 3).fill(0.12);
      cyl.setAttribute('color', new THREE.BufferAttribute(cc, 3));
      parts.push(cyl.toNonIndexed());
    }
  }
  const out = new THREE.BufferGeometry();
  let total = 0;
  for (const p of parts) total += p.attributes.position.count;
  const PP = new Float32Array(total * 3), CC = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    PP.set(p.attributes.position.array, o * 3);
    CC.set(p.attributes.color.array, o * 3);
    o += p.attributes.position.count;
  }
  out.setAttribute('position', new THREE.BufferAttribute(PP, 3));
  out.setAttribute('color', new THREE.BufferAttribute(CC, 3));
  out.computeVertexNormals();
  out.userData.shared = true;
  FISH_GEOS[sp.id] = out;
  return out;
}

// Copies for the warmup (render/warmup.js): the same materials.
export function fishWarmMeshes() {
  const t = new Tackle(null);
  return [t.rod, t.reel, t.line, t.float, new THREE.Mesh(fishGeometry(FISH[0]), FISH_MAT), new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), JUNK_MAT), new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), SHOE_MAT)];
}

// ---- The tackle: rod, reel, line, float (the player's or an angler's) -----
class Tackle {
  constructor(scene) {
    this.rod = new THREE.Mesh(rodGeometry(), ROD_MAT);
    this.rod.castShadow = true;
    this.reel = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10).rotateZ(Math.PI / 2), REEL_MAT);
    this.reel.castShadow = true;
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(LINE_N * 3), 3));
    this.line = new THREE.Line(lg, LINE_MAT);
    this.float = new THREE.Mesh(floatGeometry(), FLOAT_MAT);
    for (const m of [this.rod, this.reel, this.line, this.float]) {
      m.frustumCulled = false; m.userData.noBatch = true; m.userData.noChunk = true; m.userData.noOcclude = true;
      m.matrixAutoUpdate = m !== this.rod && m !== this.line;
      m.visible = false;
      if (scene) scene.add(m);
    }
    this.rod.matrixAutoUpdate = false; this.line.matrixAutoUpdate = false;
    this.tip = new THREE.Vector3();
    this.shown = false;
  }

  dispose(scene) {
    for (const m of [this.rod, this.reel, this.line, this.float]) scene.remove(m);
    this.rod.geometry.dispose(); this.line.geometry.dispose();
  }

  show(on, floatOn = on) {
    this.rod.visible = this.reel.visible = on;
    this.line.visible = on && floatOn;
    this.float.visible = floatOn;
    this.shown = on;
  }

  // grip: the hand (world); yaw, pitch: the rod's way; pull: the point the
  // line goes to (or null: the line hangs from the tip), tension 0..1 bends
  // the rod towards it; spin turns the reel.
  pose(grip, yaw, pitch, end, tension, spin = 0, slack = 0.3) {
    const cp = Math.cos(pitch);
    const dx = Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = Math.cos(yaw) * cp;
    // The bend: towards the line, across the rod.
    let bx = 0, by = -1, bz = 0;
    if (end) { bx = end.x - grip.x; by = end.y - grip.y; bz = end.z - grip.z; }
    const along = bx * dx + by * dy + bz * dz;
    bx -= along * dx; by -= along * dy; bz -= along * dz;
    const bl = Math.hypot(bx, by, bz) || 1;
    bx /= bl; by /= bl; bz /= bl;
    const bend = 0.12 + 1.35 * clamp(tension, 0, 1.2);
    const P = this.rod.geometry.attributes.position.array;
    let px = 0, py = 0, pz = 0;
    for (let i = 0; i < RINGS; i++) {
      const s = i / (RINGS - 1), L = rodS(s) - BUTT;
      const off = L > 0 ? bend * Math.pow(L / ROD_LEN, 2.2) : 0;
      // (the bent rod is shorter along its first line)
      const back = L > 0 ? 0.18 * off * off / ROD_LEN : 0;
      const cx = grip.x + dx * (L - back) + bx * off, cy = grip.y + dy * (L - back) + by * off, cz = grip.z + dz * (L - back) + bz * off;
      // the ring's frame: tangent from the last centre
      let tx = dx, ty = dy, tz = dz;
      if (i > 0) { tx = cx - px; ty = cy - py; tz = cz - pz; const tl = Math.hypot(tx, ty, tz) || 1; tx /= tl; ty /= tl; tz /= tl; }
      _t.set(tx, ty, tz);
      _u.crossVectors(_t, UP); if (_u.lengthSq() < 1e-6) _u.set(1, 0, 0); _u.normalize();
      _w.crossVectors(_u, _t);
      const r = rodR(s);
      for (let j = 0; j < SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2, ca = Math.cos(a) * r, sa = Math.sin(a) * r;
        const k = (i * SIDES + j) * 3;
        P[k] = cx + _u.x * ca + _w.x * sa; P[k + 1] = cy + _u.y * ca + _w.y * sa; P[k + 2] = cz + _u.z * ca + _w.z * sa;
      }
      px = cx; py = cy; pz = cz;
    }
    this.tip.set(px, py, pz);
    const geo = this.rod.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    // The reel under the rod, just in front of the grip.
    this.reel.position.set(grip.x + dx * 0.16 - _w.x * 0, grip.y + dy * 0.16 - 0.055, grip.z + dz * 0.16);
    this.reel.rotation.set(spin, yaw, 0, 'YXZ');
    // The line: a sagging curve from the tip to the end.
    const L = this.line.geometry.attributes.position.array;
    if (end) {
      const span = Math.hypot(end.x - px, end.y - py, end.z - pz);
      const sag = clamp(slack, 0, 1) * Math.min(3, span * 0.09);
      for (let i = 0; i < LINE_N; i++) {
        const s = i / (LINE_N - 1);
        L[i * 3] = lerp(px, end.x, s);
        L[i * 3 + 1] = lerp(py, end.y, s) - sag * 4 * s * (1 - s);
        L[i * 3 + 2] = lerp(pz, end.z, s);
      }
    } else {
      // (hanging, the float at the end of a metre of line)
      for (let i = 0; i < LINE_N; i++) { const s = i / (LINE_N - 1); L[i * 3] = px; L[i * 3 + 1] = py - s * 1.1; L[i * 3 + 2] = pz; }
    }
    this.line.geometry.attributes.position.needsUpdate = true;
    this.line.geometry.computeBoundingSphere();
  }
}

// ---- Spots ------------------------------------------------------------------
// At a parapet over the river: from (x, z) along the heading (or a little
// to either side), a wall at most two metres thick, then river water.
export function parapetSpot(grid, x, z, heading, spread = 0.7) {
  for (const a of [0, 0.35, -0.35, 0.7, -0.7]) {
    if (Math.abs(a) > spread) continue;
    const h = heading + a, dx = Math.sin(h), dz = Math.cos(h);
    let wall = 0, ok = false;
    for (let d = 0.25; d <= 3; d += 0.25) {
      const t = grid.type(x + dx * d, z + dz * d);
      if (t === T.BUILD || t === T.OBST) { wall += 0.25; if (wall > 2.1) break; continue; }
      if (t === T.WATER) { ok = wall > 0 && !!riverAt(x + dx * (d + 3), z + dz * (d + 3), 1) && !!riverAt(x + dx * (d + 12), z + dz * (d + 12), 1); if (ok) return { heading: h, edge: d }; break; }
      if (wall > 0) break; // (a wall with ground behind: not a parapet)
    }
  }
  return null;
}

function weightedPick(list, wf) {
  let tot = 0;
  for (const it of list) tot += wf(it);
  let r = rand() * tot;
  for (const it of list) { r -= wf(it); if (r <= 0) return it; }
  return list[list.length - 1];
}

const lenCm = (sp, kg) => Math.round(sp.k * 100 * Math.cbrt(kg));

// ---- The system -------------------------------------------------------------
export class Fishing {
  constructor(game) {
    this.game = game;
    this.rod = false; // he owns one
    this.bag = []; // kept fish: { id, name, kg, cm }
    this.tackle = new Tackle(game.scene);
    this.fishMesh = new THREE.Mesh(fishGeometry(FISH[0]), FISH_MAT);
    this.fishMesh.castShadow = true;
    this.fishMesh.visible = false;
    this.fishMesh.userData.noBatch = true; this.fishMesh.userData.noChunk = true;
    game.scene.add(this.fishMesh);
    this.junk = {};
    this.anglers = [];
    this.angCd = 6;
    this.grip = new THREE.Vector3();
    this.end = new THREE.Vector3();
    this.drops = []; // rods lying on the ground (an angler's, dropped)
    this.records = {};
    this.el = null;
    this.tipped = false;
  }

  reset() {
    const pl = this.game.player;
    if (pl.fish) this.stop(true);
    for (const a of this.anglers.slice()) this.removeAngler(a);
    this.anglers = [];
    for (const d of this.drops) this.game.scene.remove(d.mesh);
    this.drops = [];
    this.panel(null);
  }

  load(data) {
    this.rod = !!(data && data.rod);
    this.bag = (data && data.bag) || [];
    this.records = (data && data.records) || {};
  }
  store() { return { rod: this.rod, bag: this.bag, records: this.records }; }

  // ---- The HUD panel --------------------------------------------------------
  panel(S) {
    const g = this.game;
    if (!this.el) {
      if (!S) return;
      const el = document.createElement('div');
      el.id = 'fishing';
      el.innerHTML = '<div class="title"></div><div class="track"><div class="zone"></div><div class="fill"></div></div><div class="meta"></div><div class="keys"></div>';
      g.hud.el.root.appendChild(el);
      this.el = el;
      this.elTitle = el.querySelector('.title'); this.elFill = el.querySelector('.fill');
      this.elTrack = el.querySelector('.track'); this.elMeta = el.querySelector('.meta'); this.elKeys = el.querySelector('.keys');
      this.last = {};
    }
    if (!S) { if (this.el.style.display !== 'none') this.el.style.display = 'none'; return; }
    if (this.el.style.display !== 'block') this.el.style.display = 'block';
    const set = (k, el, v, html) => { if (this.last[k] !== v) { this.last[k] = v; if (html) el.innerHTML = v; else el.textContent = v; } };
    set('t', this.elTitle, S.title);
    set('m', this.elMeta, S.meta || '');
    set('k', this.elKeys, S.keys || '', true);
    const bar = S.bar == null ? 'none' : 'block';
    if (this.elTrack.style.display !== bar) this.elTrack.style.display = bar;
    if (S.bar != null) {
      const w = `${(clamp(S.bar, 0, 1) * 100).toFixed(1)}%`;
      if (this.last.w !== w) { this.last.w = w; this.elFill.style.width = w; }
      const cls = S.danger ? 'fill danger' : S.cast ? 'fill cast' : 'fill';
      if (this.last.c !== cls) { this.last.c = cls; this.elFill.className = cls; }
      const z = S.cast ? 'none' : 'block';
      if (this.last.z !== z) { this.last.z = z; this.elTrack.querySelector('.zone').style.display = z; }
    }
  }

  // ---- Every frame ----------------------------------------------------------
  update(dt) {
    const g = this.game, pl = g.player;
    this.updateAnglers(dt);
    this.updateDrops();
    if (this.anglers.length && g.weapons && g.time - (g.weapons.lastShotT ?? -99) < 0.3) this.scare(pl.x, pl.z);
    if (pl.fish) {
      // Taken out of it: a blow, a fall, a car, a door, death, the police.
      if (pl.dead || pl.rag || pl.getup || pl.vehicle || g.interior || pl.swim || pl.sky || pl.cuffs || pl.cuffed) this.stop(true);
      else this.hud(pl.fish);
      return;
    }
    this.panel(null);
    if (pl.dead || pl.vehicle || g.interior || pl.swim || pl.sky || pl.rag || pl.getup || pl.prone || pl.climb || pl.dive || pl.cuffs || pl.cuffed) return;
    this.decathlon();
    if (g.hud.helpLocked || pl.speed > 2.5) return;
    // At a parapet with a rod: E starts.
    if ((this.spotT = (this.spotT || 0) - dt) <= 0) { this.spotT = 0.15; this.spot = parapetSpot(g.grid, pl.x, pl.z, pl.heading); }
    if (!this.spot) return;
    if (!this.rod) {
      if (!this.tipped && this.anglers.length === 0) {
        this.tipped = true;
        g.hud.toast('Pour pêcher ici, il faut une canne : Decathlon en vend (Presqu’île), ou un pêcheur du quai vous cédera la sienne.');
      }
      return;
    }
    g.hud.help(g.police.wanted > 0 ? 'Pas le moment de pêcher : la police vous cherche.' : 'E : pêcher');
    if (g.police.wanted === 0 && g.input.take('KeyE')) this.start(this.spot);
  }

  // The Decathlon of the Presqu'île (its real front and hours): a rod at
  // the till by the door.
  decathlon() {
    const g = this.game, pl = g.player;
    if (!this.shop) {
      const f = (g.world.realFronts || []).find((r) => r.name === 'Decathlon');
      if (!f) { this.shop = { none: true }; return; }
      const tx = f.nz, tz = -f.nx, e = f.door || 0;
      this.shop = { x: f.x + tx * e + f.nx * 1.3, z: f.z + tz * e + f.nz * 1.3, week: parseHours(f.hours) };
    }
    const S = this.shop;
    if (S.none || this.rod || Math.abs(pl.x - S.x) + Math.abs(pl.z - S.z) > 2.2 || g.hud.helpLocked) return;
    const open = !S.week || isOpen(S.week, g.sky.weekday, g.sky.time);
    if (!open) { g.hud.help('Decathlon — fermé (lun.-sam. 10 h – 19 h 30)'); return; }
    g.hud.help(`E : acheter une canne à pêche et un moulinet (${ROD_PRICE} €) — Decathlon`);
    if (g.input.take('KeyE')) {
      if (g.money < ROD_PRICE) { g.hud.toast('Pas assez d’argent.'); return; }
      g.addMoney(-ROD_PRICE);
      this.rod = true;
      g.audio.shopBell(S.x, S.z);
      g.hud.toast('Canne télescopique, moulinet, flotteurs, hameçons et asticots. Allez au bord d’un quai et appuyez sur E.');
    }
  }

  // ---- Fishing ----------------------------------------------------------------
  start(spot) {
    const g = this.game, pl = g.player;
    pl.heading = spot.heading;
    pl.speed = 0; pl.vx = pl.vz = 0;
    pl.fish = { st: 'ready', t: 0, power: 0, edge: spot.edge, lean: 0, pitch: 0.7, tension: 0, spin: 0, slack: 0.6 };
    this.tackle.show(true, false);
    g.audio.click();
    if (!g.stats.fishTip) {
      g.stats.fishTip = 1;
      g.hud.toast('Pêche : clic maintenu pour doser le lancer, relâchez pour lancer. Quand le flotteur plonge : clic pour ferrer !');
    }
  }

  stop(quiet = false) {
    const g = this.game, pl = g.player, F = pl.fish;
    if (!F) return;
    if (F.st === 'fight' && !quiet) g.hud.toast('Vous coupez la ligne.');
    pl.fish = null;
    this.tackle.show(false);
    this.fishMesh.visible = false;
    for (const k in this.junk) this.junk[k].visible = false;
    pl.h.fishPose = null;
    this.dropHands(pl.h);
    this.panel(null);
  }

  // Where the rod is held: in front of the belly, a little to his right;
  // up by the shoulder when swung back to cast (k 0..1).
  handPos(pl, out, k = 0) {
    const f = pl.heading, fx = Math.sin(f), fz = Math.cos(f), rx = -Math.cos(f), rz = Math.sin(f);
    const fw = lerp(0.36, 0.08, k), rt = lerp(0.13, 0.2, k), up = lerp(1.0, 1.42, k);
    return out.set(pl.x + fx * fw + rx * rt, (pl.y || 0) + up, pl.z + fz * fw + rz * rt);
  }

  // The hands of the body (avatar.js hands(): two-bone reach): one on the
  // grip, the other on the reel's handle (turning it when he reels in), or
  // both under the fish held up.
  holdHands(h, grip, yaw, pitch, reel, spin, fish) {
    const pts = h.fishPts || (h.fishPts = [new THREE.Vector3(), new THREE.Vector3()]);
    if (fish) {
      const a = fish.rotation.y, L = fish.scale.x;
      const ax = Math.cos(a), az = -Math.sin(a);
      pts[0].set(fish.position.x + ax * L * 0.28, fish.position.y - 0.03, fish.position.z + az * L * 0.28);
      pts[1].set(fish.position.x - ax * L * 0.22, fish.position.y - 0.03, fish.position.z - az * L * 0.22);
    } else {
      const cp = Math.cos(pitch), dx = Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = Math.cos(yaw) * cp;
      // (the reel hangs under the rod, its handle on his left)
      const lx = Math.cos(yaw), lz = -Math.sin(yaw);
      pts[0].set(grip.x, grip.y - 0.02, grip.z);
      const r = 0.06, c = reel ? Math.cos(spin) * r : 0, sn = reel ? Math.sin(spin) * r : -r * 0.5;
      pts[1].set(grip.x + dx * 0.16 + lx * 0.1 + dx * c, grip.y + dy * 0.16 - 0.07 + sn, grip.z + dz * 0.16 + lz * 0.1 + dz * c);
    }
    h.grip = pts; h.gripPair = true; h.gripFish = true;
  }

  dropHands(h) { if (h && h.gripFish) { h.grip = null; h.gripPair = false; h.gripFish = false; } }

  // The river under a point (for the drift and the species).
  riverOf(x, z) { return riverAt(x, z, 0) || riverAt(x, z, -2) || RIVERS[1]; }

  updatePlayer(pl, dt) {
    const g = this.game, F = pl.fish, input = g.input;
    if (!F) return false;
    F.t += dt;
    const hold = input.firing() || input.key('Space');
    const click = (input.clicked & 1) !== 0 || input.hit('Space');
    const axis = input.axis();
    // Q/D hold the rod over to one side (in the fight), else nothing.
    F.lean = lerp(F.lean, F.st === 'fight' ? axis.x : 0, Math.min(1, dt * 5));
    const quit = input.hit('KeyF') || ((F.st === 'ready' || F.st === 'wait') && Math.abs(axis.y) > 0.5 && F.t > 0.4);
    if (quit && F.st !== 'landed') { this.stop(); pl.h.animate(dt, 0, 'idle'); return true; }
    switch (F.st) {
      case 'ready': {
        // Charging the cast: the rod goes back over the shoulder.
        if (hold) { F.power = Math.min(1, F.power + dt / 1.1); F.charging = true; }
        else if (F.charging) { F.charging = false; this.cast(pl, F); }
        F.pitch = lerp(F.pitch, F.charging ? 0.75 + 1.25 * F.power : 0.7, Math.min(1, dt * 10));
        break;
      }
      case 'cast': {
        // Whipped forward; the float flies out from the tip.
        const k = F.t / 0.5;
        F.pitch = k < 1 ? lerp(2.0, 0.35, Math.pow(k, 0.6)) : lerp(F.pitch, 0.55, Math.min(1, dt * 3));
        if (!F.fly && F.t > 0.22) { F.fly = { t: 0, x0: this.tackle.tip.x, y0: this.tackle.tip.y, z0: this.tackle.tip.z }; g.audio.noiseBurst(0.5, 2600, 0.05, 0.6, 'highpass'); }
        if (F.fly) {
          const Fl = F.fly;
          Fl.t += dt;
          const u = clamp(Fl.t / F.flyT, 0, 1);
          F.bx = lerp(Fl.x0, F.tx, u); F.bz = lerp(Fl.z0, F.tz, u);
          F.by = lerp(Fl.y0, WATER_Y, u) + Math.sin(Math.PI * u) * (2.5 + F.flyT * 3);
          if (u >= 1) this.landFloat(pl, F);
        }
        break;
      }
      case 'wait': this.waitBite(pl, F, dt, click); break;
      case 'bite': {
        // The float pulled under: strike now.
        F.by = lerp(F.by, WATER_Y - 0.35, Math.min(1, dt * 10));
        F.bx += F.dx * dt * 0.6; F.bz += F.dz * dt * 0.6;
        if (click) this.hook(pl, F);
        else if ((F.win -= dt) <= 0) {
          F.st = 'wait'; F.biteT = rand.range(6, 18); F.nib = rand.int(0, 2);
          F.by = WATER_Y;
          if (rand() < 0.45) { F.bait = false; g.hud.toast('Raté ! Le poisson a mangé l’appât. Relancez (F puis E, ou attendez pour rien).'); }
          else g.hud.toast('Raté ! Trop lent à ferrer.');
        }
        break;
      }
      case 'fight': this.fight(pl, F, dt, hold); break;
      case 'lift': {
        // Hoisted up the quai wall on the line.
        const u = clamp(F.t / F.liftT, 0, 1);
        const top = this.handPos(pl, _v);
        F.fx = lerp(F.lx0, top.x, u); F.fz = lerp(F.lz0, top.z, u);
        F.fy = lerp(WATER_Y, top.y - 0.1, u * u);
        F.pitch = lerp(F.pitch, 1.35, Math.min(1, dt * 4));
        F.tension = lerp(F.tension, 0.55, Math.min(1, dt * 4));
        if (u >= 1) this.landed(pl, F);
        break;
      }
      case 'landed': {
        F.pitch = lerp(F.pitch, 0.25, Math.min(1, dt * 4));
        F.tension = lerp(F.tension, 0, Math.min(1, dt * 4));
        if (F.t > 0.6 && input.take('KeyE')) this.keep(pl, F);
        else if (F.t > 0.6 && input.take('KeyF')) this.release(pl, F);
        break;
      }
      case 'snap': {
        F.pitch = lerp(F.pitch, 0.6, Math.min(1, dt * 3));
        F.tension = lerp(F.tension, 0, Math.min(1, dt * 8));
        if (F.t > 1.2) this.toReady(F);
        break;
      }
    }
    this.pose(pl, F, dt);
    return true;
  }

  toReady(F) {
    F.st = 'ready'; F.t = 0; F.power = 0; F.charging = false; F.fly = null; F.fish = null; F.bait = true; F.tension = 0;
    this.tackle.show(true, false);
    this.fishMesh.visible = false;
    for (const k in this.junk) this.junk[k].visible = false;
  }

  cast(pl, F) {
    const g = this.game, h = pl.heading, dx = Math.sin(h), dz = Math.cos(h);
    // Out over the water, as far as the cast was charged (and still over it).
    let d = F.edge + 5 + F.power * 26;
    const side = rand.range(-1.5, 1.5);
    let tx = 0, tz = 0;
    for (; d > F.edge + 2; d -= 1) {
      tx = pl.x + dx * d - dz * side; tz = pl.z + dz * d + dx * side;
      if (riverAt(tx, tz, 1.5)) break;
    }
    F.st = 'cast'; F.t = 0; F.tx = tx; F.tz = tz; F.flyT = 0.45 + d * 0.025; F.fly = null; F.bait = F.bait !== false;
    F.bx = this.tackle.tip.x; F.by = this.tackle.tip.y; F.bz = this.tackle.tip.z;
    this.tackle.show(true, true);
    pl.h.fishPose = { cast: 1 };
  }

  landFloat(pl, F) {
    const g = this.game;
    F.st = 'wait'; F.t = 0; F.fly = null;
    F.bx = F.tx; F.bz = F.tz; F.by = WATER_Y;
    F.ax = F.tx; F.az = F.tz; // (where it fell: the drift is held near)
    if (g.river) g.river.splash(F.tx, F.tz, 0.18);
    // The bite to come: sooner at dawn and dusk, slower in the cold heart of
    // the day, a little sooner far out; no bait, no bite.
    const t = g.sky.time, dusk = (t > 6.5 && t < 9.5) || (t > 16 && t < 19.5);
    F.biteT = rand.range(7, 26) * (dusk ? 0.65 : 1) * (1 - 0.25 * F.power) * (WEATHER.rain > 0.3 ? 0.85 : 1);
    if (!F.bait) F.biteT = 1e9;
    F.nib = rand.int(0, 3); F.nibT = 0; F.nibbing = 0;
    const R = this.riverOf(F.bx, F.bz), p = R.frame.project(F.bx, F.bz), a = R.frame.at(p.u);
    F.river = R; F.dx = a.tx * R.flow * 0.18; F.dz = a.tz * R.flow * 0.18;
  }

  waitBite(pl, F, dt, click) {
    const g = this.game;
    // The float rides the ripples and drifts with the current, a few metres.
    const bob = Math.sin(g.time * 2.3) * 0.012 + Math.sin(g.time * 3.7 + 1) * 0.006;
    if (dist(F.bx, F.bz, F.ax, F.az) < 7) { F.bx += F.dx * dt; F.bz += F.dz * dt; }
    let dip = 0;
    if (F.nibbing > 0) { F.nibbing -= dt; dip = Math.sin((0.35 - F.nibbing) / 0.35 * Math.PI) * 0.06; }
    F.by = WATER_Y + bob - dip;
    F.biteT -= dt;
    if (F.nib > 0 && F.biteT < F.nib * 2.2 && F.nibbing <= 0 && rand() < dt * 1.2) {
      F.nib--; F.nibbing = 0.35;
      if (g.river && g.river.foam) g.river.foam.emit(F.bx, F.bz, { size: 0.25, grow: 0.8, life: 1.4, alpha: 0.5 });
      g.audio.tone(180, 0.08, 0.04, 'sine', 0, -60);
    }
    if (click && F.t > 0.3) {
      // Struck at nothing: the fish near is frightened off.
      F.biteT = Math.max(F.biteT, rand.range(5, 10));
      F.pitch = 1.1;
      if (F.nibbing > 0 || F.biteT < 6) g.hud.toast('Trop tôt ! Attendez que le flotteur plonge.');
    }
    if (F.biteT <= 0) {
      F.st = 'bite'; F.t = 0;
      F.fish = this.pickFish(F);
      F.win = F.fish.junk ? 1.6 : F.fish.sp.id === 'silure' ? 1.25 : 0.85;
      if (g.river && g.river.foam) g.river.foam.emit(F.bx, F.bz, { size: 0.55, grow: 1.2, life: 2, alpha: 0.75 });
      g.audio.tone(140, 0.18, 0.08, 'sine', 0, -70);
      g.audio.splash(0.15);
    }
  }

  // What has taken the bait: by river, hour and luck.
  pickFish(F) {
    const g = this.game, t = g.sky.time, river = F.river ? F.river.id : 'saone';
    const part = t > 21 || t < 6 ? 2 : (t > 6 && t < 9) || (t > 16.5 && t < 21) ? 1 : 0;
    if (rand() < 0.05) {
      const j = weightedPick(JUNK, (q) => q.w);
      return { junk: j, kg: rand.range(j.kg[0], j.kg[1]), stamina: 1, pow: 0.15, name: j.name };
    }
    const sp = weightedPick(FISH, (s) => (s.w[river] || 1) * s.t[part] * (s.id === 'silure' && F.power > 0.6 ? 1.6 : 1));
    const kg = sp.kg[0] + (sp.kg[1] - sp.kg[0]) * Math.pow(rand(), 2.4);
    return { sp, kg, stamina: 1, pow: sp.pow, name: sp.name };
  }

  hook(pl, F) {
    const g = this.game, f = F.fish;
    F.st = 'fight'; F.t = 0;
    // The fish's own place: under the float, and its line out.
    F.fx = F.bx; F.fz = F.bz; F.fy = WATER_Y;
    F.runT = 0.5; F.runDir = rand() < 0.5 ? -1 : 1; F.run = 1; F.restT = 0;
    F.snapT = 0; F.slackT = 0;
    const size = f.junk ? 0.3 : clamp(Math.log2(1 + f.kg) / Math.log2(1 + 30), 0.08, 1.15);
    f.size = size;
    f.stamina = 1;
    f.drain = f.junk ? 1 : 1 / (f.sp.stam * (0.55 + 0.9 * size));
    F.pitch = 1.25;
    g.audio.tone(320, 0.06, 0.06, 'square');
    g.hud.toast(f.junk ? 'Ferré ! C’est lourd… et ça ne se débat pas.' : size > 0.75 ? 'Ferré ! Un très gros poisson !' : 'Ferré !');
    if (pl.h.flinch) pl.h.flinch(Math.sin(pl.heading), Math.cos(pl.heading), 0.25, 'chest', pl.heading);
  }

  // The fight: the fish runs and rests; held in, the reel brings it closer
  // and loads the line; let go, the fish takes line against the drag.
  fight(pl, F, dt, hold) {
    const g = this.game, f = F.fish;
    const ox = F.fx - pl.x, oz = F.fz - pl.z, D = Math.hypot(ox, oz) || 1;
    const ux = ox / D, uz = oz / D; // out from him to the fish
    // Runs and rests (a tired fish runs less and less).
    if (f.junk) { F.run = 0.25; }
    else if (F.runT > 0) {
      F.runT -= dt;
      if (F.runT <= 0) { F.restT = rand.range(1.2, 3.2) * (1.4 - 0.6 * f.stamina); F.run = 0; }
    } else if ((F.restT -= dt) <= 0) {
      F.runT = rand.range(0.8, 2.4) * (0.4 + 0.6 * f.stamina) * (0.7 + 0.5 * f.size);
      F.run = 0.55 + 0.45 * rand();
      F.runDir = rand() < 0.65 ? -F.runDir : F.runDir;
      if (f.size > 0.5 && D < 30) this.thrash(F, 0.6 * f.size);
    }
    const pull = (f.junk ? 0.55 * (0.4 + 0.02 * f.kg) : f.pow * (0.35 + 0.65 * f.stamina) * (0.35 + 0.75 * f.size)) * (0.3 + 0.7 * F.run);
    // The rod held against the side the fish pulls to takes part of it;
    // held the same way, it adds.
    const counter = -F.lean * F.runDir; // (+1: well against)
    const eff = pull * (1 - 0.32 * clamp(counter, -0.6, 1));
    let target;
    if (hold) {
      target = 0.22 + eff * 1.05;
      // (a fresh fish holds its ground, a running one takes line anyway)
      const resist = f.junk ? 0 : (0.25 + 1.9 * f.size) * f.stamina * (0.35 + 0.65 * F.run);
      const reel = (f.junk ? 0.9 : 2.4) * clamp(1.15 - eff, 0.15, 1) - resist;
      F.fx -= ux * reel * dt; F.fz -= uz * reel * dt;
      F.spin += dt * 14;
      if ((F.clickT = (F.clickT || 0) - dt) <= 0) { F.clickT = 0.07; g.audio.tone(2400 + rand() * 300, 0.012, 0.018, 'square'); }
    } else {
      target = 0.08 + eff * 0.42;
      // (against the drag)
      const give = eff * (f.junk ? 0.2 : 3.4) * (0.5 + 0.5 * F.run);
      F.fx += ux * give * dt; F.fz += uz * give * dt;
      if (F.run > 0.4 && (F.clickT = (F.clickT || 0) - dt) <= 0) { F.clickT = 0.05; g.audio.tone(1500 + rand() * 200, 0.02, 0.02, 'sawtooth'); }
    }
    // Across: the fish swims to its side while it runs (along the river).
    if (!f.junk) {
      const sx = -uz * F.runDir, sz = ux * F.runDir;
      const sw = F.run * (1.4 + 1.8 * f.size) * f.stamina;
      F.fx += sx * sw * dt; F.fz += sz * sw * dt;
    }
    // Kept over the water: the wall and the far bank stop it.
    if (!riverAt(F.fx, F.fz, 0.5)) {
      const nx = pl.x + ux * Math.max(F.edge + 2.5, D), nz = pl.z + uz * Math.max(F.edge + 2.5, D);
      if (riverAt(nx, nz, 0.5)) { F.fx = lerp(F.fx, nx, 0.5); F.fz = lerp(F.fz, nz, 0.5); }
      else { F.fx -= (F.fx - pl.x) * 0.02; F.fz -= (F.fz - pl.z) * 0.02; }
    }
    F.tension = lerp(F.tension, target, Math.min(1, dt * 7));
    // Tired by the line's load.
    f.stamina = Math.max(0, f.stamina - dt * f.drain * (0.25 + 1.2 * F.tension));
    F.pitch = lerp(F.pitch, 0.95 + 0.35 * clamp(F.tension, 0, 1), Math.min(1, dt * 4));
    F.slack = clamp(0.5 - F.tension, 0, 0.5);
    // Too much: the line goes; too little, too long: the hook comes out.
    if (F.tension > 1) {
      F.snapT += dt;
      if ((F.creakT = (F.creakT || 0) - dt) <= 0) { F.creakT = 0.12; g.audio.tone(90 + rand() * 30, 0.1, 0.05, 'sawtooth'); }
      if (F.snapT > 0.5) { this.lost(pl, F, 'snap'); return; }
    } else F.snapT = Math.max(0, F.snapT - dt * 2);
    if (!f.junk && F.tension < 0.1 && f.stamina > 0.15) { F.slackT += dt; if (F.slackT > 2.8) { this.lost(pl, F, 'slack'); return; } } else F.slackT = 0;
    const out = Math.hypot(F.fx - pl.x, F.fz - pl.z);
    if (out > MAX_LINE) { this.lost(pl, F, 'out'); return; }
    // Swirls where the line goes in, a splash now and then near the end.
    if ((F.swirlT = (F.swirlT || 0) - dt) <= 0) {
      F.swirlT = 0.35 + rand() * 0.4;
      if (g.river && g.river.foam) g.river.foam.emit(F.fx, F.fz, { size: 0.3 + 0.5 * f.size * F.run, grow: 1, life: 1.6, alpha: 0.6 });
    }
    if (out < F.edge + 6 && !f.junk && F.run > 0.5 && rand() < dt * 1.5) this.thrash(F, 0.35 + 0.4 * f.size);
    F.fy = WATER_Y;
    // At the foot of the wall: up he comes.
    if (out < F.edge + 1.2 + 0.6 * f.size) {
      F.st = 'lift'; F.t = 0; F.lx0 = F.fx; F.lz0 = F.fz;
      F.liftT = f.junk ? 2.2 : 1.1 + 0.9 * f.size;
      this.showCatch(f);
      g.audio.splash(0.3 + 0.3 * f.size);
      if (g.river) g.river.splash(F.fx, F.fz, 0.25 + 0.4 * f.size);
    }
  }

  thrash(F, k) {
    const g = this.game;
    if (g.river) g.river.splash(F.fx, F.fz, k);
  }

  lost(pl, F, why) {
    const g = this.game;
    F.st = 'snap'; F.t = 0;
    this.tackle.show(true, false);
    if (why === 'snap') { g.audio.tone(900, 0.05, 0.08, 'square'); g.hud.toast(F.fish.junk ? 'La ligne casse sous le poids !' : 'Clac ! La ligne a cassé. Relâchez quand le poisson tire.'); }
    else if (why === 'out') g.hud.toast('Toute la ligne est partie… et le poisson avec.');
    else g.hud.toast('Le poisson s’est décroché. Gardez la ligne tendue.');
    g.stats.fishLost = (g.stats.fishLost || 0) + 1;
  }

  showCatch(f) {
    if (f.junk) {
      let m = this.junk[f.junk.id];
      if (!m) {
        if (f.junk.id === 'trottinette') {
          const S = buildKickScooter(JUNK_MAT);
          m = S.group;
          m.traverse((o) => { if (o.isMesh) { o.material = JUNK_MAT; o.userData.noBatch = true; o.userData.noChunk = true; } });
        } else {
          m = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.29).translate(0, 0, 0), SHOE_MAT);
          m.userData.noBatch = true; m.userData.noChunk = true;
        }
        this.game.scene.add(m);
        this.junk[f.junk.id] = m;
      }
      m.visible = true;
      this.held = m;
    } else {
      this.fishMesh.geometry = fishGeometry(f.sp);
      const L = lenCm(f.sp, f.kg) / 100;
      this.fishMesh.scale.setScalar(L);
      this.fishMesh.visible = true;
      this.held = this.fishMesh;
    }
  }

  landed(pl, F) {
    const g = this.game, f = F.fish;
    F.st = 'landed'; F.t = 0;
    this.tackle.show(true, false);
    if (f.junk) {
      g.hud.big(f.name, `${f.kg.toFixed(1)} kg`, 3);
      g.hud.toast(f.junk.say);
      g.stats.fishJunk = (g.stats.fishJunk || 0) + 1;
      F.keepable = false;
      return;
    }
    const cm = lenCm(f.sp, f.kg), best = this.records[f.sp.id] || 0;
    f.cm = cm;
    const rec = f.kg > best;
    if (rec) this.records[f.sp.id] = +f.kg.toFixed(2);
    g.stats.fishCaught = (g.stats.fishCaught || 0) + 1;
    if (f.kg > (g.stats.fishBestKg || 0)) { g.stats.fishBestKg = +f.kg.toFixed(2); g.stats.fishBest = f.sp.name; }
    const under = f.sp.size && cm < f.sp.size;
    f.under = under;
    g.hud.big(f.sp.name, `${f.kg < 1 ? Math.round(f.kg * 1000) + ' g' : f.kg.toFixed(1).replace('.', ',') + ' kg'} · ${cm} cm${rec ? ' · record personnel !' : ''}`, 3.5);
    if (under) g.hud.toast(`Sous la taille légale (${f.sp.size} cm pour ${f.sp.art === 'un' ? 'le' : 'la'} ${f.sp.name.toLowerCase()}) : à remettre à l’eau.`);
    if (f.sp.id === 'silure' && f.kg > 25) g.hud.toast('Un monstre du Rhône ! Les silures dépassent deux mètres ici.');
    g.audio.pass();
    const bagKg = this.bag.reduce((a, b) => a + b.kg, 0);
    F.keepable = this.bag.length < BAG_N && bagKg + f.kg <= BAG_KG;
    // A crowd likes a big fish.
    if (f.size > 0.6 && g.peds) for (const q of g.peds.list) {
      if (q.dead || q.cop || q.brain || q.persistent || q.state !== 'wander' || dist(q.x, q.z, pl.x, pl.z) > 14) continue;
      if (rand() < 0.5) { q.releaseActivity && q.releaseActivity(); q.state = 'watch'; q.faceP = pl; q.timer = rand.range(3, 7); q.speed = 0; }
    }
  }

  keep(pl, F) {
    const g = this.game, f = F.fish;
    if (f.junk) {
      g.hud.toast('Vous posez ça le long du parapet. Les services de la ville le ramasseront.');
      this.toReady(F);
      return;
    }
    if (f.kg > BAG_KG) {
      // Too big for any keepnet: the photo with the beast, then back it goes.
      g.stats.fishPhotos = (g.stats.fishPhotos || 0) + 1;
      g.audio.tone(2200, 0.05, 0.05, 'square');
      if (g.viral) g.viral.filmed('fish', pl.x, pl.z);
      g.hud.toast(`Photo souvenir avec ${f.sp.art === 'un' ? 'le' : 'la'} ${f.sp.name.toLowerCase()}, puis vous le remettez à l’eau.`);
      this.release(pl, F, true);
      return;
    }
    if (!F.keepable) { g.hud.toast(`La bourriche est pleine (${BAG_N} poissons, ${BAG_KG} kg au plus) : relâchez-le (F).`); return; }
    this.bag.push({ id: f.sp.id, name: f.sp.name, kg: +f.kg.toFixed(2), cm: f.cm, under: !!f.under });
    g.hud.toast(`${f.sp.name} dans la bourriche (${this.bag.length}/${BAG_N}). Le poissonnier du marché Saint-Antoine rachète la pêche le matin.`);
    g.audio.pickup();
    this.toReady(F);
  }

  release(pl, F, quiet = false) {
    const g = this.game, f = F.fish;
    const fx = pl.x + Math.sin(pl.heading) * (F.edge + 1.5), fz = pl.z + Math.cos(pl.heading) * (F.edge + 1.5);
    if (g.river) g.river.splash(fx, fz, f.junk ? 0.8 : 0.3 + 0.4 * (f.size || 0.2));
    if (!f.junk) { g.stats.fishReleased = (g.stats.fishReleased || 0) + 1; if (!quiet) g.hud.toast(`${f.sp.name} remis à l’eau.`); }
    else g.hud.toast('Vous le rendez au fleuve…');
    this.toReady(F);
  }

  // His body, the rod, the line and the float, each frame.
  pose(pl, F, dt) {
    const h = pl.h;
    F.spin = (F.spin || 0);
    const st = F.st;
    h.fishPose = {
      cast: st === 'ready' ? (F.charging ? clamp((F.pitch - 0.7) / 1.25, 0, 1) : 0) : st === 'cast' ? clamp(1 - F.t / 0.35, 0, 1) : 0,
      reel: st === 'fight' && (this.game.input.firing() || this.game.input.key('Space')) ? 1 : 0,
      lean: F.lean, spin: F.spin, show: st === 'landed' ? 1 : 0, up: clamp((F.pitch - 0.6) / 0.8, 0, 1),
    };
    h.animate(dt, 0, 'fish');
    h.root.position.set(pl.x, pl.y || 0, pl.z);
    h.root.rotation.set(0, pl.heading, 0, 'YXZ');
    h.gun.visible = false;
    pl.speed = 0;
    const grip = this.handPos(pl, this.grip, h.fishPose.cast);
    const yaw = pl.heading + F.lean * 0.5;
    let end = null;
    if (st === 'cast' && F.fly) end = this.end.set(F.bx, F.by, F.bz);
    else if (st === 'wait' || st === 'bite') end = this.end.set(F.bx, F.by + 0.18, F.bz);
    else if (st === 'fight' || st === 'lift') end = this.end.set(F.fx, F.fy + (st === 'lift' ? 0.15 : 0), F.fz);
    const T = st === 'fight' || st === 'lift' ? F.tension : st === 'bite' ? 0.25 : 0.03;
    this.tackle.pose(grip, yaw, F.pitch, end, T, F.spin, st === 'fight' ? F.slack : st === 'cast' ? 0.05 : 0.35);
    const fl = this.tackle.float;
    if (st === 'wait' || st === 'bite' || (st === 'cast' && F.fly)) { fl.visible = true; fl.position.set(F.bx, F.by, F.bz); fl.rotation.set(st === 'bite' ? 0.6 : Math.sin(this.game.time * 1.7) * 0.08, 0, 0); }
    else if (st === 'fight') { fl.visible = true; fl.position.set(F.fx + 0.3, WATER_Y - 0.05, F.fz); }
    else fl.visible = false;
    this.tackle.line.visible = !!end;
    // (the rod laid against the parapet while he holds the catch up)
    this.tackle.rod.visible = this.tackle.reel.visible = st !== 'landed';
    this.holdHands(h, grip, yaw, F.pitch, h.fishPose.reel, F.spin, st === 'landed' && this.held === this.fishMesh ? this.fishMesh : null);
    if (st === 'landed' && this.held !== this.fishMesh) this.dropHands(h);
    // The catch, hoisted on the line then held up in both hands.
    const m = this.held;
    if (m && (st === 'lift' || st === 'landed')) {
      const t = this.game.time;
      if (st === 'lift') {
        m.position.set(F.fx, F.fy - (F.fish.junk ? 0.4 : 0.05), F.fz);
        m.rotation.set(0, pl.heading + Math.sin(t * 9) * 0.4, Math.PI / 2 + Math.sin(t * 13) * 0.3, 'YXZ');
      } else {
        const f = pl.heading, fx = Math.sin(f), fz = Math.cos(f);
        m.position.set(pl.x + fx * 0.45, (pl.y || 0) + (F.fish.junk ? 0.7 : 1.18), pl.z + fz * 0.45);
        // (across his chest, head to his left, flapping now and then)
        const flap = F.fish.junk ? 0 : Math.max(0, Math.sin(t * 2.1)) ** 6 * Math.sin(t * 30) * 0.25;
        m.rotation.set(flap, f, F.fish.junk ? 0 : 0.18 + flap * 0.5, 'YXZ');
      }
    }
  }

  // The panel: what the line is doing.
  hud(F) {
    const g = this.game, f = F.fish;
    const kbd = (k) => `<kbd>${k}</kbd>`;
    let S = null;
    if (F.st === 'ready') S = { title: 'Pêche', bar: F.charging ? F.power : null, cast: true, meta: F.charging ? `Lancer : ${Math.round(5 + F.power * 26)} m` : (this.bag.length ? `Bourriche : ${this.bag.length}/${BAG_N}` : ''), keys: `${kbd('Clic')} maintenu : doser, relâcher : lancer · ${kbd('F')} ranger la canne` };
    else if (F.st === 'cast') S = { title: 'Pêche', meta: 'Lancer…' };
    else if (F.st === 'wait') S = { title: 'Pêche', meta: F.bait === false ? 'Plus d’appât : relancez (F puis E).' : 'Surveillez le flotteur…', keys: `${kbd('Clic')} quand il plonge : ferrer · ${kbd('F')} ranger` };
    else if (F.st === 'bite') S = { title: 'Ça mord !', meta: 'Ferrez !', keys: `${kbd('Clic')} : ferrer !` };
    else if (F.st === 'fight') {
      const out = Math.round(Math.hypot(F.fx - g.player.x, F.fz - g.player.z));
      const side = F.run > 0.4 && !f.junk ? (F.runDir > 0 ? 'Il tire à gauche → tenez la canne à droite (D)' : 'Il tire à droite → tenez la canne à gauche (Q)') : f.stamina < 0.25 ? 'Il fatigue : moulinez !' : '';
      S = { title: F.tension > 0.85 ? 'Attention, la ligne va casser !' : f.junk ? 'Ça résiste… sans bouger' : 'Combat', bar: F.tension / 1.05, danger: F.tension > 0.85, meta: `${out} m de ligne · ${side}`, keys: `${kbd('Clic')} maintenu : mouliner, relâcher quand il tire · ${kbd('Q')}/${kbd('D')} tenir la canne · ${kbd('F')} couper` };
    } else if (F.st === 'lift') S = { title: 'Au sec…', meta: '' };
    else if (F.st === 'landed') S = f.junk
      ? { title: f.name, meta: `${f.kg.toFixed(1)} kg`, keys: `${kbd('E')} le poser là · ${kbd('F')} le rendre au fleuve` }
      : { title: `${f.sp.name} — ${f.kg < 1 ? Math.round(f.kg * 1000) + ' g' : f.kg.toFixed(1).replace('.', ',') + ' kg'}, ${f.cm} cm`, meta: f.kg > BAG_KG ? 'Trop gros pour la bourriche' : f.under ? `Sous la taille légale (${f.sp.size} cm)` : `Vaut ${formatMoney(Math.round(f.kg * f.sp.eur))} chez le poissonnier`, keys: `${f.kg > BAG_KG ? `${kbd('E')} photo souvenir, puis à l’eau` : F.keepable ? `${kbd('E')} garder` : 'Bourriche pleine'} · ${kbd('F')} relâcher` };
    else if (F.st === 'snap') S = { title: 'Pêche', meta: '' };
    this.panel(S);
    g.hud.help('');
  }

  // ---- Selling: the fish stall of the Saint-Antoine market --------------------
  // (market.js asks for the line and the price at its fish stall)
  saleOffer() {
    if (!this.bag.length) return null;
    let eur = 0, kg = 0;
    for (const b of this.bag) { const sp = FISH.find((s) => s.id === b.id); eur += b.kg * (sp ? sp.eur : 1) * (b.under ? 0.6 : 1); kg += b.kg; }
    return { n: this.bag.length, kg, eur: Math.max(1, Math.round(eur)) };
  }
  sell() {
    const g = this.game, o = this.saleOffer();
    if (!o) return;
    g.addMoney(o.eur);
    g.stats.fishSold = (g.stats.fishSold || 0) + o.eur;
    this.bag = [];
    g.hud.toast(`Le poissonnier vous rachète ${o.n} poisson${o.n > 1 ? 's' : ''} (${o.kg.toFixed(1).replace('.', ',')} kg) sous le comptoir : ${formatMoney(o.eur)}.`);
  }

  // ---- The anglers on the quais -----------------------------------------------
  updateAnglers(dt) {
    const g = this.game, pl = g.player;
    for (let i = this.anglers.length - 1; i >= 0; i--) {
      const p = this.anglers[i], A = p.angler;
      const far = Math.abs(A.x - pl.x) + Math.abs(A.z - pl.z) > 220;
      if (p.removed || far || (A.fled && dist(p.x, p.z, pl.x, pl.z) > 90)) { this.removeAngler(p); this.anglers.splice(i, 1); continue; }
      if (p.dead || p.rag || p.downed) { if (!A.fled) this.dropRod(p); continue; }
      if (A.fled) continue;
      this.poseAngler(p, dt);
    }
    if (g.interior) return;
    if ((this.angCd -= dt) <= 0) {
      this.angCd = rand.range(6, 14);
      const t = g.sky.time, day = t > 6.5 && t < 20.5;
      const want = (day ? 2 : 1) - (WEATHER.rain > 0.4 ? 1 : 0);
      let live = 0;
      for (const p of this.anglers) if (!p.angler.fled) live++;
      if (live < want && g.police.wanted === 0) this.spawnAngler();
    }
    // Talking to the one near: E buys his rod (no rod yet), else a word.
    if (pl.vehicle || pl.dead || pl.fish || g.hud.helpLocked) return;
    let near = null;
    for (const p of this.anglers) if (!p.angler.fled && !p.dead && dist(p.x, p.z, pl.x, pl.z) < 2.2) { near = p; break; }
    if (!near) return;
    const A = near.angler;
    if (!A.hello) { A.hello = true; if (g.speech) g.speech.say(near, 'anglerHello', { cd: 20 }); }
    if (!this.rod) {
      g.hud.help(`E : lui racheter sa canne (${ANGLER_PRICE} €)`);
      if (g.input.take('KeyE')) {
        if (g.money < ANGLER_PRICE) { g.hud.toast('Pas assez d’argent.'); return; }
        g.addMoney(-ANGLER_PRICE);
        this.rod = true;
        if (g.speech) g.speech.say(near, 'anglerSell', { force: true });
        g.hud.toast('Il vous cède sa canne : « J’en ai une autre dans le coffre. » Trouvez votre coin de parapet et appuyez sur E.');
        // (he packs up and goes)
        A.fled = true; A.tackle.show(false);
        this.dropHands(near.h); near.brain = null; near.persistent = false; near.state = 'wander';
      }
    } else if (!A.talked) {
      g.hud.help('E : parler au pêcheur');
      if (g.input.take('KeyE')) { A.talked = true; if (g.speech) g.speech.say(near, 'anglerTip', { force: true }); }
    }
  }

  spawnAngler() {
    const g = this.game, pl = g.player, grid = g.grid;
    for (let k = 0; k < 50; k++) {
      const a = rand() * Math.PI * 2, r = rand.range(22, 85);
      const x = Math.round((pl.x + Math.sin(a) * r) * 2) / 2 + 0.25, z = Math.round((pl.z + Math.cos(a) * r) * 2) / 2 + 0.25;
      const t = grid.type(x, z);
      if (t === T.BUILD || t === T.WATER || t === T.OBST || t === T.ROAD || !grid.reachable(x, z)) continue;
      if (grid.distB && grid.distB(x, z) > 1.2) continue;
      let spot = null;
      for (let i = 0; i < 12 && !spot; i++) spot = parapetSpot(grid, x, z, (i / 12) * Math.PI * 2, 0);
      if (!spot || spot.edge > 1.6) continue;
      if (this.anglers.some((p) => dist(p.angler.x, p.angler.z, x, z) < 14)) continue;
      const d = dist(x, z, pl.x, pl.z);
      if (d < 50 && g.traffic && g.traffic.inView({ x, z }, d)) continue;
      const o = { ...randomOutfit(), handbag: null, shopping: null, bag: null, hat: rand() < 0.6 ? (rand() < 0.5 ? 'cap' : 'beanie') : null };
      if (o.female && rand() < 0.75) o.female = false;
      let p;
      try { p = new Ped(g, x, z, { outfit: o, persistent: true, name: 'Pêcheur' }); } catch (e) { return; }
      p.heading = spot.heading;
      p.brain = anglerBrain;
      const tk = new Tackle(g.scene);
      tk.show(true, true);
      p.angler = { x, z, h: spot.heading, edge: spot.edge, tackle: tk, bx: 0, bz: 0, catchT: rand.range(25, 80), fightT: 0, showT: 0, fled: false, pitch: 0.55 };
      const R = this.riverOf(x + Math.sin(spot.heading) * 10, z + Math.cos(spot.heading) * 10);
      const fl = 8 + rand() * 12;
      p.angler.bx = x + Math.sin(spot.heading) * (spot.edge + fl); p.angler.bz = z + Math.cos(spot.heading) * (spot.edge + fl);
      p.angler.river = R;
      g.peds.list.push(p);
      this.anglers.push(p);
      return;
    }
  }

  removeAngler(p) {
    const g = this.game;
    if (p.angler && p.angler.tackle) { p.angler.tackle.dispose(g.scene); p.angler.tackle = null; }
    if (p.angler && p.angler.fish) { g.scene.remove(p.angler.fish); p.angler.fish = null; }
    if (!p.removed && p.brain === anglerBrain) { p.remove(); const i = g.peds.list.indexOf(p); if (i >= 0) g.peds.list.splice(i, 1); }
  }

  // Frightened or threatened: he drops the rod and runs.
  dropRod(p) {
    const g = this.game, A = p.angler;
    if (A.fled) return;
    A.fled = true;
    this.dropHands(p.h);
    if (A.tackle) A.tackle.show(false);
    if (A.fish) A.fish.visible = false;
    const m = new THREE.Mesh(rodGeometry(), ROD_MAT);
    m.userData.noBatch = true; m.userData.noChunk = true;
    m.frustumCulled = false;
    const tk = { rod: m, reel: new THREE.Object3D(), line: { geometry: { attributes: { position: { array: new Float32Array(LINE_N * 3) } }, computeBoundingSphere() {} } } };
    // (lying along the parapet)
    const x = A.x - Math.cos(A.h) * 0.4, z = A.z + Math.sin(A.h) * 0.4;
    Tackle.prototype.pose.call(Object.assign(tk, { tip: new THREE.Vector3() }), new THREE.Vector3(x, 0.03, z), A.h + Math.PI / 2, -0.01, null, 0, 0);
    g.scene.add(m);
    this.drops.push({ mesh: m, x, z });
    if (!p.dead && !p.rag) {
      p.brain = null; p.persistent = false;
      p.state = 'flee'; p.threat = { x: g.player.x, z: g.player.z }; p.timer = 10;
      if (g.speech) g.speech.say(p, 'aimed', { cd: 2, force: true });
    }
  }

  updateDrops() {
    const g = this.game, pl = g.player;
    if (!this.drops.length) return;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      const dd = Math.abs(d.x - pl.x) + Math.abs(d.z - pl.z);
      if (dd > 200) { g.scene.remove(d.mesh); d.mesh.geometry.dispose(); this.drops.splice(i, 1); continue; }
      if (dd < 1.8 && !pl.vehicle && !pl.dead && !this.rod && !g.hud.helpLocked) {
        g.hud.help('E : ramasser la canne à pêche');
        if (g.input.take('KeyE')) {
          this.rod = true;
          g.scene.remove(d.mesh); d.mesh.geometry.dispose(); this.drops.splice(i, 1);
          g.audio.pickup();
          g.hud.toast('Une canne à pêche, avec son moulinet. Au bord d’un quai : E pour pêcher.');
        }
      }
    }
  }

  // An angler's rod, line and float, and his catches now and then.
  poseAngler(p, dt) {
    const g = this.game, A = p.angler, pl = g.player;
    const d = Math.abs(p.x - pl.x) + Math.abs(p.z - pl.z);
    const tk = A.tackle;
    if (!tk) return;
    // Far: the tackle hidden (a few pixels), no work.
    const show = d < 120;
    if (show !== tk.shown) tk.show(show, show);
    if (!show) return;
    const t = g.time;
    let T = 0.03, end;
    if (A.fightT > 0) {
      A.fightT -= dt;
      A.pitch = lerp(A.pitch, 1.15 + 0.15 * Math.sin(t * 3), Math.min(1, dt * 4));
      T = 0.35 + 0.2 * Math.sin(t * 5);
      // (the fish comes in)
      A.bx = lerp(A.bx, A.x + Math.sin(A.h) * (A.edge + 1), dt * 0.25); A.bz = lerp(A.bz, A.z + Math.cos(A.h) * (A.edge + 1), dt * 0.25);
      end = this.end.set(A.bx, WATER_Y, A.bz);
      if (rand() < dt * 2 && g.river && g.river.foam && d < 60) g.river.foam.emit(A.bx, A.bz, { size: 0.3, grow: 1, life: 1.4, alpha: 0.6 });
      if (A.fightT <= 0) {
        // Up it comes: a roach, a bream, a perch; shown, then let go.
        A.showT = 3.5;
        const sp = weightedPick(FISH.slice(0, 4), (s) => s.w.saone);
        if (!A.fish) { A.fish = new THREE.Mesh(fishGeometry(sp), FISH_MAT); A.fish.userData.noBatch = true; A.fish.userData.noChunk = true; g.scene.add(A.fish); }
        A.fish.geometry = fishGeometry(sp);
        A.fish.scale.setScalar(lenCm(sp, rand.range(sp.kg[0], Math.min(sp.kg[1], 1.2))) / 100);
        A.fish.visible = true;
        if (g.speech && d < 30) g.speech.say(p, 'anglerCatch', { cd: 6 });
      }
    } else if (A.showT > 0) {
      A.showT -= dt;
      A.pitch = lerp(A.pitch, 0.25, Math.min(1, dt * 4));
      end = null;
      const f = A.h, fx = Math.sin(f), fz = Math.cos(f);
      A.fish.position.set(p.x + fx * 0.42, 1.15, p.z + fz * 0.42);
      A.fish.rotation.set(Math.max(0, Math.sin(t * 2.1)) ** 6 * Math.sin(t * 30) * 0.25, f, 0.18, 'YXZ');
      if (A.showT <= 0) {
        A.fish.visible = false;
        if (g.river && d < 80) g.river.splash(A.x + fx * (A.edge + 1.5), A.z + fz * (A.edge + 1.5), 0.25);
        A.catchT = rand.range(40, 120);
        const fl = 8 + rand() * 12;
        A.bx = A.x + fx * (A.edge + fl); A.bz = A.z + fz * (A.edge + fl);
      }
    } else {
      A.pitch = lerp(A.pitch, 0.55, Math.min(1, dt * 2));
      end = this.end.set(A.bx, WATER_Y + Math.sin(t * 2.3 + A.x) * 0.012 + 0.18, A.bz);
      if ((A.catchT -= dt) <= 0) A.fightT = rand.range(5, 10);
    }
    p.h.fishPose = { cast: 0, reel: A.fightT > 0 ? 1 : 0, lean: 0, spin: t * 10, show: A.showT > 0 ? 1 : 0, up: clamp((A.pitch - 0.6) / 0.8, 0, 1) };
    const grip = this.handPos(p, this.grip);
    tk.pose(grip, A.h, A.pitch, end, T, A.fightT > 0 ? t * 12 : 0, A.fightT > 0 ? 0.05 : 0.35);
    tk.rod.visible = tk.reel.visible = A.showT <= 0;
    if (d < 40) this.holdHands(p.h, grip, A.h, A.pitch, A.fightT > 0, t * 10, A.showT > 0 && A.fish ? A.fish : null);
    else this.dropHands(p.h);
    tk.float.visible = A.showT <= 0;
    if (tk.float.visible) tk.float.position.set(A.bx, WATER_Y + Math.sin(t * 2.3 + A.x) * 0.012 - (A.fightT > 0 ? 0.3 : 0), A.bz);
    tk.line.visible = !!end;
  }

  // Shots near: anglers within 40 m drop everything and run.
  scare(x, z) { for (const p of this.anglers) if (!p.angler.fled && dist(p.x, p.z, x, z) < 40) this.dropRod(p); }
}

function anglerBrain(p, dt) {
  const g = p.game, A = p.angler;
  if (p.state === 'hands' || A.scared) { g.fishing.dropRod(p); return; }
  p.speed = 0;
  p.heading = dampAngle(p.heading, A.h, 6, dt);
  p.x = A.x; p.z = A.z;
  p.anim = 'fish';
}
