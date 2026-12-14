// The jeweller's: one room shared by the city's real jewellers and
// watchmakers (the OSM fronts of kind jewelry or watches, realShops.js: a
// door on each one's real front, open at its real hours). Glass-topped
// display counters along the walls, an island of diamonds in the middle,
// the watch counter at the back where the two sellers stand, and a guard by
// the door. The smash and grab of the films and of GTA: a blow of the gun
// butt and the glass gives, the rings, chains and watches swept into a
// satchel, the alarm bell ringing and the police a few seconds away. Some
// shops have a fog cannon on the ceiling, as many real French jewellers do:
// a few seconds after the alarm the room fills with a thick white fog.
// The take, the fence and the getaway are jewelJob.js's.
// Layout in local metres: x across, z from the door in.

import * as THREE from 'three';
import { tileTexture } from '../world/brands.js';
import { rand, dist, hashString, formatMoney } from '../util.js';
import { chair } from './interiorDefs.js';
import { inst, glass, glowMat } from './quartierDefs.js';
import { canvasTex } from './homeDefs.js';

const W = 9, D = 12, H = 3.3;
const TOP = 0.93; // the velvet trays
const GLASS_H = 0.3;
// The display counters: centre, size (w across x, d along z), what lies in
// them, where he stands to break them (side: the way he faces).
const CASES = [
  { x: -3.55, z: 3.1, w: 0.7, d: 1.8, kind: 'rings', face: -Math.PI / 2 },
  { x: -3.55, z: 5.3, w: 0.7, d: 1.8, kind: 'chains', face: -Math.PI / 2 },
  { x: -3.55, z: 7.5, w: 0.7, d: 1.8, kind: 'rings', face: -Math.PI / 2 },
  { x: 3.55, z: 3.1, w: 0.7, d: 1.8, kind: 'watches', face: Math.PI / 2 },
  { x: 3.55, z: 5.3, w: 0.7, d: 1.8, kind: 'chains', face: Math.PI / 2 },
  { x: 3.55, z: 7.5, w: 0.7, d: 1.8, kind: 'watches', face: Math.PI / 2 },
  { x: 0, z: 5.2, w: 1.3, d: 1.3, kind: 'gems', face: 0 },
  { x: -1.45, z: 9.4, w: 1.9, d: 0.7, kind: 'rings', face: 0 },
  { x: 1.45, z: 9.4, w: 1.9, d: 0.7, kind: 'watches', face: 0 },
];
// What each kind is worth to the shop (the fence pays a part, jewelJob.js).
const VALUE = { rings: [2000, 4000], chains: [2400, 4800], watches: [3200, 6400], gems: [6000, 10000] };
const SMASH = 0.62; // the blow, seconds (the glass gives at SMASH_AT of it)
const SMASH_AT = 0.56;
const GRAB = 1.5; // sweeping a counter into the satchel
// How long a robbed shop stays bare (game seconds).
export const REFILL = 1800;
// The fog cannon: how long after the alarm it fires, how long it pours.
const FOG_DELAY = 5, FOG_POUR = 12;
const FOGGER = { x: 0, y: H - 0.18, z: 2.2 };
const NO_FOG = -99;

const _m = new THREE.Matrix4(), _z = new THREE.Matrix4().makeScale(0, 0, 0);
const _v = new THREE.Vector3();
const STILL = { vx: 0, vz: 0 };

function jeweller() {
  const L = { cases: [], ims: [], bell: false, bellT: 0, ring: 0, fogT: NO_FOG, fogD: 0, hinted: false, told: false };
  return {
    id: 'bijouterie', brand: 'bijouterie', size: [W, D], height: H, generic: 'bijouterie', noKit: true,
    posters: [['Bagues de fiançailles', 'Or 18 carats, diamants'], ['Montres', 'Révision offerte'], ['Créoles', 'Argent massif'], ['Rachat d’or', 'Estimation gratuite']],
    welcome: 'Velours bleu nuit, spots dorés, et sous les vitrines, des bagues et des montres à des prix à quatre chiffres.',
    onEnter(s) { enter(s, L); },
    onLeave(s) { leave(s, L); },
    onShot(s, point) { return shot(s, L, point); },
    update(s, dt) { update(s, dt, L); },
    build(B) { build(B, L); },
    L,
  };
}

// ---- Building ---------------------------------------------------------------
// Where the jewels lie in a counter of each kind: lists of instances for the
// rings (metal), the chains (metal), the gems, the watch faces (metal) and
// the straps (leather or steel).
const GOLD = [0xd8b04a, 0xe2b860, 0xe8c9a8, 0xdfe3e8, 0xcfd4da];
const GEMS = [0xffffff, 0xffffff, 0xf2f6ff, 0xc8102e, 0x1f4fd0, 0x0f9d58];
function jewelsOf(c) {
  const rings = [], chains = [], gems = [], faces = [], straps = [];
  const x0 = c.x - c.w / 2 + 0.08, z0 = c.z - c.d / 2 + 0.08, wx = c.w - 0.16, dz = c.d - 0.16;
  const along = c.d > c.w; // the long side of the counter
  const y = TOP + 0.02;
  if (c.kind === 'rings') {
    // Rows of rings standing in the slots of velvet ridges, a stone on most.
    const n = Math.floor((along ? dz : wx) / 0.075), rows = 3;
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, v = (r + 0.5) / rows;
      const x = along ? x0 + v * wx : x0 + u * wx, z = along ? z0 + u * dz : z0 + v * dz;
      const ry = along ? Math.PI / 2 : 0;
      rings.push({ x, y: y + 0.016, z, ry, c: rand.pick(GOLD) });
      if (rand() < 0.75) gems.push({ x, y: y + 0.036, z, ry: rand() * 3, sx: 0.8, sy: 1, sz: 0.8, c: rand.pick(GEMS) });
    }
  } else if (c.kind === 'chains') {
    // Necklaces laid out in loops on the velvet, a pendant at the bottom of
    // each; bracelets between them.
    const n = Math.floor((along ? dz : wx) / 0.22);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const x = along ? x0 + wx * 0.42 : x0 + u * wx, z = along ? z0 + u * dz : z0 + dz * 0.42;
      const col = rand.pick(GOLD);
      chains.push({ x, y: y + 0.004, z, rx: Math.PI / 2, sx: 1, sy: 1.25, sz: 1, ry: 0, c: col });
      const px = along ? x - 0.09 : x, pz = along ? z : z - 0.09;
      gems.push({ x: px, y: y + 0.01, z: pz, sx: 1.3, sy: 1.6, sz: 1.3, c: rand.pick(GEMS) });
      const bx = along ? x0 + wx * 0.85 : x, bz = along ? z : z0 + dz * 0.85;
      rings.push({ x: bx, y: y + 0.005, z: bz, rx: Math.PI / 2, sx: 2.4, sy: 2.4, sz: 1.2, c: rand.pick(GOLD) });
    }
  } else if (c.kind === 'watches') {
    // Watches on little cushions, faces up and tilted to the glass.
    const n = Math.floor((along ? dz : wx) / 0.16), rows = 2;
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n, v = (r + 0.5) / rows;
      const x = along ? x0 + v * wx : x0 + u * wx, z = along ? z0 + u * dz : z0 + v * dz;
      const ry = along ? Math.PI / 2 : 0;
      const steel = rand() < 0.5;
      faces.push({ x, y: y + 0.045, z, rx: -0.35, ry, c: steel ? 0xd8dde2 : 0xd8b04a });
      straps.push({ x, y: y + 0.02, z, ry, sx: 0.034, sy: 0.04, sz: 0.11, c: steel ? 0xbfc5cb : rand.pick([0x3b2416, 0x1a1a1a, 0x5a3a22]) });
    }
  } else {
    // The island: loose diamonds on white pads, solitaires, a tiara.
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const x = x0 + (i + 0.5) / 5 * wx, z = z0 + (j + 0.5) / 5 * dz;
      if ((i + j) % 2) gems.push({ x, y: y + 0.012, z, ry: rand() * 3, sx: 1.4, sy: 1.1, sz: 1.4, c: rand.pick([0xffffff, 0xffffff, 0xeef3ff]) });
      else { rings.push({ x, y: y + 0.016, z, ry: rand() * 3, c: rand.pick(GOLD) }); gems.push({ x, y: y + 0.038, z, sx: 1.1, sy: 1.3, sz: 1.1, c: 0xffffff }); }
    }
  }
  return { rings, chains, gems, faces, straps };
}

// The broken glass of a counter: its four sides standing with jagged tops,
// a few teeth left along the edges of the top.
function brokenGeo(c) {
  const parts = [];
  const side = (len, rotY, ox, oz) => {
    const sh = new THREE.Shape();
    sh.moveTo(-len / 2, 0);
    sh.lineTo(len / 2, 0);
    let x = len / 2;
    sh.lineTo(x, GLASS_H * rand.range(0.45, 0.9));
    while (x > -len / 2 + 0.06) {
      x -= rand.range(0.04, 0.12);
      sh.lineTo(Math.max(-len / 2, x), GLASS_H * rand.range(0.15, 0.95));
    }
    sh.lineTo(-len / 2, GLASS_H * rand.range(0.4, 0.9));
    sh.lineTo(-len / 2, 0);
    const g = new THREE.ShapeGeometry(sh);
    g.rotateY(rotY);
    g.translate(ox, TOP, oz);
    parts.push(g);
  };
  side(c.w, 0, c.x, c.z - c.d / 2);
  side(c.w, Math.PI, c.x, c.z + c.d / 2);
  side(c.d, Math.PI / 2, c.x - c.w / 2, c.z);
  side(c.d, -Math.PI / 2, c.x + c.w / 2, c.z);
  // (merge by hand: positions, normals, uvs, indices)
  let nv = 0, ni = 0;
  for (const g of parts) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = new Uint16Array(ni);
  let ov = 0, oi = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array, ov * 3);
    nor.set(g.attributes.normal.array, ov * 3);
    for (let k = 0; k < g.index.count; k++) idx[oi + k] = g.index.array[k] + ov;
    ov += g.attributes.position.count; oi += g.index.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function logoTexture() {
  return canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#141a26'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#c9a75a'; c.lineWidth = 3; c.strokeRect(10, 10, w - 20, h - 20);
    c.fillStyle = '#d9bf78'; c.font = 'italic 52px Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('Joaillerie', w / 2, h / 2 - 6);
    c.font = '18px Georgia, serif'; c.fillText('HORLOGERIE · ORFÈVRERIE', w / 2, h - 26);
  });
}

function build(B, L) {
  B.shell({ floor: tileTexture('#efe9df', '#e3dccf', 4), floorTile: 2.5, wall: 0x1d2433, frame: 0x1c1c22, ceiling: 0xf3efe6, panels: false });
  const lacquer = B.mat(0x161b26, { roughness: 0.35 }), brass = B.mat(0xc9a75a, { metalness: 0.85, roughness: 0.3 });
  const velvet = B.mat(0x13233f, { roughness: 0.95 }), ivory = B.mat(0xf1ece2, { roughness: 0.6 });
  const plexi = glass(0.13), shardMat = glass(0.24);
  // The ceiling: a soft cove, rows of small warm spots.
  const spot = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff1d6, emissiveIntensity: 1.4 });
  const spots = [];
  for (let x = -3; x <= 3; x += 1.5) for (let z = 2; z < D - 1; z += 2) spots.push({ x, y: H - 0.005, z, rx: Math.PI / 2, sx: 0.12, sy: 0.12, sz: 1 });
  inst(B, new THREE.CircleGeometry(1, 12), spots, { mat: spot, cast: false });
  // The fog cannon over the door, a grille on a white box.
  B.box(FOGGER.x - 0.35, FOGGER.z - 0.15, FOGGER.x + 0.35, FOGGER.z + 0.15, H - 0.28, H, B.mat(0xe8e8e8, { roughness: 0.6 }), null, false);
  B.box(FOGGER.x - 0.28, FOGGER.z - 0.16, FOGGER.x + 0.28, FOGGER.z - 0.15, H - 0.24, H - 0.06, B.mat(0x555555, { roughness: 0.7 }), null, false);
  // The counters: lacquered bases with a brass rim, velvet trays, glass.
  const geos = { ring: new THREE.TorusGeometry(0.016, 0.0045, 6, 16), chain: new THREE.TorusGeometry(0.075, 0.003, 4, 32), gem: new THREE.OctahedronGeometry(0.011), face: new THREE.CylinderGeometry(0.019, 0.019, 0.009, 16), strap: new THREE.BoxGeometry(1, 1, 1) };
  const metal = new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 1 });
  const gemMat = new THREE.MeshStandardMaterial({ roughness: 0.03, metalness: 0.25, emissive: 0x2a2a2a });
  const strapMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.2 });
  const all = { ring: [], chain: [], gem: [], face: [], strap: [] };
  for (const c of CASES) {
    const x0 = c.x - c.w / 2, x1 = c.x + c.w / 2, z0 = c.z - c.d / 2, z1 = c.z + c.d / 2;
    B.box(x0 + 0.04, z0 + 0.04, x1 - 0.04, z1 - 0.04, 0, 0.1, B.mat(0x0b0e14), null, false); // (the recessed plinth)
    B.box(x0, z0, x1, z1, 0.1, TOP - 0.03, lacquer, 'obst');
    B.box(x0 - 0.01, z0 - 0.01, x1 + 0.01, z1 + 0.01, TOP - 0.03, TOP, brass, null, false);
    B.box(x0 + 0.03, z0 + 0.03, x1 - 0.03, z1 - 0.03, TOP, TOP + 0.012, velvet, null, false);
    if (c.kind === 'watches') for (let k = 0; k < 2; k++) {
      // (the cushions in two rows)
      const along = c.d > c.w;
      const ax = along ? x0 + 0.08 + (k + 0.5) / 2 * (c.w - 0.16) : c.x, az = along ? c.z : z0 + 0.08 + (k + 0.5) / 2 * (c.d - 0.16);
      const lx = along ? 0.12 : c.w - 0.2, lz = along ? c.d - 0.2 : 0.12;
      B.box(ax - lx / 2, az - lz / 2, ax + lx / 2, az + lz / 2, TOP + 0.012, TOP + 0.04, ivory, null, false);
    }
    const intact = new THREE.Mesh(new THREE.BoxGeometry(c.w - 0.02, GLASS_H, c.d - 0.02), plexi);
    intact.position.set(c.x, TOP + GLASS_H / 2, c.z);
    B.group.add(intact);
    const broken = new THREE.Mesh(brokenGeo(c), shardMat);
    broken.visible = false;
    B.group.add(broken);
    const J = jewelsOf(c);
    const mine = { ring: [], chain: [], gem: [], face: [], strap: [] };
    for (const [k, list] of [['ring', J.rings], ['chain', J.chains], ['gem', J.gems], ['face', J.faces], ['strap', J.straps]]) {
      for (const it of list) { mine[k].push(all[k].length); all[k].push(it); }
    }
    const value = Math.round(rand.range(...VALUE[c.kind]) / 50) * 50;
    const C = { ...c, intact, broken, mine, value, state: 'intact', n: 0 };
    L.cases.push(C);
    // He stands before the counter, facing it.
    const sx = c.face === 0 ? c.x : c.x - Math.sin(c.face) * (c.w / 2 + 0.45), sz = c.face === 0 ? z0 - 0.45 : c.z;
    C.stand = { x: sx, z: sz };
    B.act({ x: sx, z: sz, r: 0.95, cond: () => C.state === 'intact', label: () => 'Briser la vitrine', act: (s) => smash(s, L, C) });
    B.act({ x: sx, z: sz, r: 0.95, cond: () => C.state === 'broken', label: () => `Rafler ${C.kind === 'watches' ? 'les montres' : C.kind === 'chains' ? 'les colliers' : C.kind === 'gems' ? 'les diamants' : 'les bagues'} (≈ ${formatMoney(C.value)})`, act: (s) => grab(s, L, C) });
  }
  L.ims = [
    { key: 'ring', im: inst(B, geos.ring, all.ring, { mat: metal }) },
    { key: 'chain', im: inst(B, geos.chain, all.chain, { mat: metal }) },
    { key: 'gem', im: inst(B, geos.gem, all.gem, { mat: gemMat }) },
    { key: 'face', im: inst(B, geos.face, all.face, { mat: metal }) },
    { key: 'strap', im: inst(B, geos.strap, all.strap, { mat: strapMat }) },
  ];
  // (each instance's matrix, to put the jewels back when the shop restocks)
  for (const e of L.ims) { e.rest = []; for (let i = 0; i < e.im.count; i++) { e.im.getMatrixAt(i, _m); e.rest.push(_m.clone()); } }
  // A low gate between the two back counters: the staff side.
  B.box(-0.5, 9.3, 0.5, 9.4, 0, 0.95, lacquer, 'obst');
  // The back wall: lit cabinets of silverware and boxes, the shop's name.
  for (const x of [-3.2, -1.1, 1.1, 3.2]) {
    B.box(x - 0.9, D - 0.45, x + 0.9, D, 0, 2.4, lacquer, 'obst');
    for (const y of [1.0, 1.45, 1.9]) {
      B.box(x - 0.82, D - 0.42, x + 0.82, D - 0.05, y - 0.015, y, B.mat(0xfff4dd, { emissive: 0xffe6b8, emissiveIntensity: 0.35 }), null, false);
      const boxes = [];
      for (let k = 0; k < 5; k++) boxes.push({ x: x - 0.64 + k * 0.32, y: y + 0.04, z: D - 0.24, sx: 0.12, sy: 0.08, sz: 0.12, c: rand.pick([0x8b1a2b, 0x13233f, 0xf1ece2, 0x1b1b1b]) });
      inst(B, new THREE.BoxGeometry(1, 1, 1), boxes, { rough: 0.6 });
    }
    B.plane(x, 1.45, D - 0.46, 1.7, 1.2, Math.PI, plexi);
  }
  B.plane(0, 2.85, D - 0.02, 2.6, 0.65, Math.PI, glowMat(logoTexture(), 0.5));
  // A tall mirror on the left, two velvet stools for the customers.
  B.box(-W / 2, 1.3, -W / 2 + 0.05, 2.1, 0.3, 2.3, B.mat(0xdfe6ea, { metalness: 0.95, roughness: 0.05 }), null, false);
  chair(B, -3.1, 9.5, 0x13233f, 0);
  chair(B, 3.1, 9.5, 0x13233f, 0);
  // A plant by the door, the till on the back counter.
  B.cyl(3.7, 1.0, 0.25, 0, 0.45, B.mat(0x2b2b2b), 'obst', 12);
  B.cyl(3.7, 1.0, 0.32, 0.45, 1.4, B.mat(0x2e7d32, { roughness: 0.8 }), null, 8);
  B.box(1.0, 9.2, 1.4, 9.5, TOP, TOP + 0.14, B.mat(0x222222, { roughness: 0.5 }), null, false);
  B.till({ x: 1.45, z: 10.2, cash: [400, 1100], bold: false });
  // The lights: warm, low on the counters.
  B.light(0, 3, 0xfff0d8, 24);
  B.light(0, 6.5, 0xfff0d8, 26);
  B.light(0, 10, 0xfff0d8, 22);
  // People: a guard by the door, two sellers behind the back counters,
  // customers at the glass.
  B.npc('guard', -3.3, 1.3, 0.6, { outfit: { hairStyle: 'buzz', jacket: 0x111111, bag: null, legs: 'pants', top: 0xf5f5f5, bottom: 0x111111, hat: null, shoes: 0x111111 }, name: 'Le vigile' });
  B.npc('cashier', 1.45, 10.4, Math.PI, { outfit: { jacket: 0x13233f, bag: null, legs: 'pants', top: 0xf5f5f5, bottom: 0x13233f, hat: null }, till: B.tills[0], name: 'Le bijoutier' });
  B.npc('seller', -1.45, 10.4, Math.PI, { outfit: { jacket: 0x22252b, bag: null, legs: 'skirt', top: 0xf1ece2, bottom: 0x22252b, hat: null }, name: 'La vendeuse' });
  B.npc('customer', -2.5, 5.3, -Math.PI / 2);
  B.npc('customer', 0, 3.9, 0);
  B.npc('customer', 2.5, 7.5, Math.PI / 2);
  for (const [x, z] of [[-2.4, 3.1], [-2.4, 7.5], [2.4, 3.1], [2.4, 6.4], [0, 3.6], [-1.4, 8.4], [1.4, 8.4], [-0.9, 1.8]]) B.spot(x, z);
}

// ---- The visit ----------------------------------------------------------------
function setCase(L, C, state) {
  C.state = state;
  C.intact.visible = state === 'intact';
  C.broken.visible = state !== 'intact';
  const show = state !== 'empty';
  for (const e of L.ims) {
    for (const i of C.mine[e.key]) e.im.setMatrixAt(i, show ? e.rest[i] : _z);
    if (C.mine[e.key].length) e.im.instanceMatrix.needsUpdate = true;
  }
}

function enter(s, L) {
  const g = s.game, shop = s.current;
  L.bell = false; L.bellT = 0; L.ring = 0; L.fogT = NO_FOG; L.fogD = 0; L.hinted = false; L.told = false;
  // (robbed not long ago: the counters as they were left, still broken)
  const st = shop.jewelState && g.time - shop.jewelState.at < REFILL ? shop.jewelState.cases : null;
  L.cases.forEach((C, i) => setCase(L, C, st ? st[i] : 'intact'));
  // (some shops have a fog cannon: four in ten, always the same ones)
  if (shop.jewel && shop.jewel.fogger === undefined) shop.jewel.fogger = hashString(shop.jewel.name + shop.door.x.toFixed(0)) % 10 < 4;
  if (!g.stats.jewelTold) { g.stats.jewelTold = 1; g.hud.toast('Une bijouterie. Un coup de crosse dans une vitrine et les bijoux sont à vous… mais l’alarme part avec, et la police arrive vite.'); }
}

function leave(s, L) {
  const g = s.game, shop = s.current;
  g.hud.timer(null); g.hud.progress(null);
  if (L.cases.some((C) => C.state !== 'intact')) shop.jewelState = { at: g.time, cases: L.cases.map((C) => C.state) };
  L.bell = false; L.fogT = NO_FOG;
}

// A blow on a counter: the arm up, then down on the glass.
function smash(s, L, C) {
  const g = s.game, pl = g.player;
  if (C.state !== 'intact' || s.action) return;
  let hit = false;
  pl.busyK = 0;
  s.doAction(pl.weapon === 'fists' ? 'Coup de poing dans la vitrine…' : 'Coup de crosse dans la vitrine…', SMASH, () => { pl.busyK = 0; }, {
    anim: 'smash', heading: C.face,
    tick: (dt, k) => {
      pl.busyK = k; pl.busyGun = true;
      if (!hit && k >= SMASH_AT) { hit = true; breakCase(s, L, C, true); }
    },
  });
}

// The glass gives (a blow, or a bullet): the shards, the noise, the alarm.
function breakCase(s, L, C, blow) {
  const g = s.game, B = s.current.B, pl = g.player;
  if (C.state !== 'intact') return;
  setCase(L, C, 'broken');
  const wx = B.ox + C.x, wz = B.oz + C.z;
  g.audio.glass(wx, wz);
  g.audio.noiseBurst(0.35, 5200, 0.16, 0.9, 'highpass');
  if (blow) g.cam.shake = Math.max(g.cam.shake || 0, 0.12);
  // The top falls in a shower of glass, most of it on the velvet and the floor round the counter.
  // (windowShatter throws 34 bits each: four showers along the counter)
  for (let k = 0; k < 4; k++) {
    const ox = rand.range(-1, 1), oz = rand.range(-1, 1);
    g.effects.windowShatter(STILL, wx + ox * C.w * 0.3, TOP + GLASS_H, wz + oz * C.d * 0.3, ox * 0.6, oz * 0.6);
  }
  // (bare fists on glass: it cuts)
  if (blow && pl.weapon === 'fists') { pl.health = Math.max(1, pl.health - 4); g.hud.toast('Le verre vous entaille la main.'); }
  // The staff plead, the customers run, and the bell goes.
  const seller = s.npcs.find((n) => (n.role === 'cashier' || n.role === 'seller') && !n.ped.dead);
  if (seller && g.speech) g.speech.say(seller.ped, 'jewelPlead', { cd: 4, force: true });
  s.alarm(2, 'vitrine');
  if (!L.bell) alarmBell(s, L);
  else if (g.partner && rand() < 0.4) g.partner.say('joJewelMore', false, 5);
}

// The shop's alarm: a bell over the door, the security company on the
// phone to the police at once; the fog cannon a few seconds later.
function alarmBell(s, L) {
  const g = s.game, shop = s.current;
  L.bell = true; L.bellT = 0;
  if (g.police.wanted < 2) g.police.setWanted(2, shop.door.x, shop.door.z);
  s.copsT = 0; s.witnessT = -1;
  if (shop.jewel && shop.jewel.fogger) L.fogT = FOG_DELAY;
  g.hud.toast(`L’alarme hurle : la police sera là dans une vingtaine de secondes. Raflez ce que vous pouvez !`);
  if (g.partner) g.partner.say('joJewelBell', true, 3);
}

function grab(s, L, C) {
  const g = s.game;
  if (C.state !== 'broken' || s.action) return;
  const lists = L.ims.map((e) => ({ e, ids: C.mine[e.key] }));
  const total = lists.reduce((a, l) => a + l.ids.length, 0);
  let gone = 0;
  g.audio.noiseBurst(0.2, 2600, 0.05, 1.2, 'bandpass');
  s.doAction('Les bijoux dans la sacoche…', GRAB, () => {
    setCase(L, C, 'empty');
    g.jewelJob.add(C.value, C.kind, s.current);
    if (g.racket) g.racket.robbed(s.current);
    if (L.cases.every((q) => q.state === 'empty')) {
      g.hud.toast(`Toutes les vitrines sont vides. ${formatMoney(g.jewelJob.pouch.value)} de bijoux dans la sacoche : il reste à sortir… et à semer la police.`);
      if (g.partner) g.partner.say('joJewelGo', true, 3);
    }
  }, {
    anim: 'work', heading: C.face,
    tick: (dt, k) => {
      // (the counter empties under his hands, a handful at a time)
      const want = Math.floor(total * Math.min(1, k * 1.1));
      while (gone < want) {
        let n = gone;
        for (const l of lists) {
          if (n < l.ids.length) { l.e.im.setMatrixAt(l.ids[n], _z); l.e.im.instanceMatrix.needsUpdate = true; break; }
          n -= l.ids.length;
        }
        gone++;
      }
      if (rand() < dt * 7) g.audio.noiseBurst(0.06, 3800 + rand() * 1500, 0.025, 2, 'bandpass');
    },
  });
}

// A bullet into a counter breaks it too.
function shot(s, L, point) {
  const B = s.current.B, lx = point.x - B.ox, lz = point.z - B.oz;
  if (point.y > TOP + GLASS_H + 0.05) return false;
  for (const C of L.cases) {
    if (C.state !== 'intact') continue;
    if (Math.abs(lx - C.x) < C.w / 2 + 0.15 && Math.abs(lz - C.z) < C.d / 2 + 0.15) { breakCase(s, L, C, false); return true; }
  }
  return false;
}

// ---- Every frame -----------------------------------------------------------------
function update(s, dt, L) {
  const g = s.game, pl = g.player, B = s.current.B;
  // The bell ringing, and the seconds before the police come in.
  if (L.bell) {
    L.bellT += dt;
    L.ring -= dt;
    if (L.ring <= 0) { L.ring = 0.11; g.audio.tone(L.flip ? 2300 : 2550, 0.09, 0.022, 'square'); L.flip = !L.flip; }
    if (s.copWaves === 0 && g.police.wanted > 0) g.hud.timer(Math.max(0, 18 - s.copsT));
    else g.hud.timer(null);
  }
  // The fog cannon: a few seconds after the alarm, white fog pours from the
  // ceiling and fills the room; it hangs there a long while.
  if (L.fogT > -FOG_POUR) {
    const was = L.fogT;
    L.fogT -= dt;
    if (was > 0 && L.fogT <= 0) {
      g.audio.noiseBurst(FOG_POUR, 900, 0.12, 0.4);
      g.hud.toast('Le canon à brouillard se déclenche : la boutique se remplit de fumée blanche !');
      if (g.partner) g.partner.say('joJewelFog', true, 3);
    }
    if (L.fogT <= 0 && L.fogT > -FOG_POUR) {
      L.fogD -= dt;
      while (L.fogD <= 0) { L.fogD += 0.16; fogPuff(g, B); }
    }
  }
  // A word the first time he stands at a counter with nothing in his hand.
  if (!L.hinted && !L.bell) {
    const near = L.cases.find((C) => C.state === 'intact' && dist(pl.x, pl.z, B.ox + C.stand.x, B.oz + C.stand.z) < 1.2);
    if (near) { L.hinted = true; g.hud.toast('E : briser la vitrine (à la crosse, ou au poing). Une balle dedans fait aussi l’affaire.'); }
  }
}

// One cloud of the fog cannon: out of the nozzle, spreading low and wide,
// lingering.
function fogPuff(g, B) {
  const m = g.effects.sprite(0xe4e6e8, 0, false, true), mat = m.material;
  _v.set(B.ox + FOGGER.x + rand.range(-0.2, 0.2), FOGGER.y - 0.1, B.oz + FOGGER.z + 0.1);
  m.position.copy(_v);
  const vx = rand.range(-2.2, 2.2), vz = rand.range(0.6, 3.8), vy = rand.range(-1.6, -0.4), life = rand.range(14, 20);
  const p = m.position;
  g.effects.add(m, life, (it, k, dt) => {
    const age = (1 - k) * life, slow = Math.exp(-age * 0.55);
    p.x += vx * slow * dt; p.z += vz * slow * dt; p.y = Math.max(0.6, p.y + vy * slow * dt);
    // (kept inside the room)
    p.x = Math.max(B.ox - W / 2 + 0.6, Math.min(B.ox + W / 2 - 0.6, p.x));
    p.z = Math.max(B.oz + 0.6, Math.min(B.oz + D - 0.6, p.z));
    m.scale.setScalar(1 + Math.min(1, age / 3) * 3.2);
    mat.opacity = 0.26 * Math.min(1, age * 2) * Math.min(1, k * 4);
  });
}

export const JEWEL = jeweller();
