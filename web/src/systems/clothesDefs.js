// The clothes shop: one room shared by the city's real clothes and shoe
// shops (the OSM fronts of kind clothes or shoes, realShops.js; a door on
// each one's real front, open at its real hours; women's, children's and
// bridal shops left as fronts). Rails of shirts along one wall, folded
// piles on the tables, a wall of shoes, two fitting rooms at the back with
// a long mirror, the till, a guard and the anti-theft gates at the door.
// What each shop sells, and at what price, is the wardrobe's
// (systems/wardrobe.js): a chain store, a designer label, a thrift shop,
// an army surplus, a shoe shop or a hatter.
// Layout in local metres: x across, z from the door in.

import * as THREE from 'three';
import { woodTexture } from '../world/brands.js';
import { rand, makeRng } from '../util.js';
import { table, hangGarment, mannequin, STAFF } from './interiorDefs.js';
import { inst, glowMat } from './quartierDefs.js';
import { canvasTex } from './homeDefs.js';

const W = 10, D = 14, H = 3.4;
// Where he stands to try things on: before the long mirror at the back,
// facing the room (the eye stands before him, wardrobe.js).
export const FIT = { x: 0.4, z: 11.9, heading: Math.PI };
export const TILL = { x: 3.3, z: 10.7 };

const SHIRTS = [0xefeee8, 0x19191c, 0x48668f, 0x9c1f1d, 0x2c5a3a, 0x76787b, 0x1f2a40, 0x5a1720, 0xb8892a, 0x565a3c, 0xa8c8e8, 0x0b8c8a];
const TROUSERS = [0x1c1d21, 0x7891b4, 0xbfa77f, 0x66644a, 0x5e6064, 0x3a4a6a, 0x5c3d28];

function clothesShop() {
  return {
    id: 'vetements', brand: 'vetements', size: [W, D], height: H, generic: 'vetements', gates: true, noKit: true,
    posters: [['Nouvelle collection', 'Automne-hiver'], ['Soldes', 'Dès le 7 janvier'], ['Retouches', 'Ourlets offerts'], ['Carte fidélité', '−10 % dès le 3e achat']],
    welcome: 'Portants, piles de pulls, un mur de chaussures. Les cabines d’essayage sont au fond.',
    onEnter(s) { if (s.game.wardrobe) s.game.wardrobe.enterShop(s); },
    onLeave(s) { if (s.game.wardrobe) s.game.wardrobe.leaveShop(s); },
    build(B) { build(B); },
  };
}

function build(B) {
  const floor = woodTexture('#9a7550');
  B.shell({ floor, floorTile: 1.8, floorRough: 0.55, wall: 0xf3f0ea, frame: 0x22252a, ceiling: 0xf6f4f0, panels: false });
  const black = B.mat(0x1d1f22, { metalness: 0.6, roughness: 0.4 }), oak = B.mat(0xb48a5a, { roughness: 0.55 });
  const white = B.mat(0xf6f6f4, { roughness: 0.5 });
  // Track lights.
  const spot = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3e0, emissiveIntensity: 1.3 });
  const spots = [];
  for (const x of [-2.6, 0, 2.6]) for (let z = 1.8; z < D - 1; z += 2.2) spots.push({ x, y: H - 0.005, z, rx: Math.PI / 2, sx: 0.1, sy: 0.1, sz: 1 });
  inst(B, new THREE.CircleGeometry(1, 12), spots, { mat: spot, cast: false });
  for (const x of [-2.6, 0, 2.6]) B.box(x - 0.02, 1.2, x + 0.02, D - 1.2, H - 0.05, H - 0.02, black, null, false);
  // The anti-theft gates either side of the door.
  for (const x of [-0.95, 0.95]) {
    B.box(x - 0.04, 0.6, x + 0.04, 1.05, 0, 1.55, white, null);
    B.box(x - 0.05, 0.58, x + 0.05, 0.62, 0, 1.56, B.mat(0x9aa0a6, { metalness: 0.6 }), null, false);
    B.box(x - 0.05, 1.03, x + 0.05, 1.07, 0, 1.56, B.mat(0x9aa0a6, { metalness: 0.6 }), null, false);
  }
  // Left wall: two rails of shirts and trousers on hangers.
  B.box(-W / 2 + 0.02, 1.6, -W / 2 + 0.06, 10.6, 1.74, 1.78, black, null, false);
  B.box(-W / 2 + 0.02, 1.6, -W / 2 + 0.06, 10.6, 0.98, 1.02, black, null, false);
  B.solid(-W / 2, 1.6, -W / 2 + 0.75, 10.6);
  const rng = makeRng(731);
  for (let z = 1.8; z < 10.5; z += 0.26) {
    hangGarment(B, -W / 2 + 0.36, 1.74, z, Math.PI / 2, SHIRTS[Math.floor(rng() * SHIRTS.length)], false);
    if (rng() < 0.8) hangGarment(B, -W / 2 + 0.36, 1.0, z + 0.1, Math.PI / 2, TROUSERS[Math.floor(rng() * TROUSERS.length)], false);
  }
  // Right wall: cubbies of folded jumpers, then the shoe wall.
  B.box(W / 2 - 0.5, 1.6, W / 2, 7.4, 0, 2.3, oak, 'obst');
  const piles = [];
  for (let z = 1.75; z < 7.3; z += 0.62) for (const y of [0.5, 1.05, 1.6]) {
    const c = SHIRTS[Math.floor(rng() * SHIRTS.length)];
    const n = 2 + Math.floor(rng() * 4);
    for (let k = 0; k < n; k++) piles.push({ x: W / 2 - 0.27, y: y + 0.04 + k * 0.06, z: z + 0.28, sx: 0.36, sy: 0.055, sz: 0.4, c });
  }
  const pileIm = inst(B, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), piles, { mat: new THREE.MeshStandardMaterial({ roughness: 0.95 }), cast: false });
  void pileIm;
  for (let z = 1.6; z < 7.5; z += 0.62) B.box(W / 2 - 0.5, z - 0.02, W / 2, z + 0.02, 0, 2.3, white, null, false);
  for (const y of [0.45, 1.0, 1.55, 2.1]) B.box(W / 2 - 0.5, 1.6, W / 2 - 0.02, 7.4, y - 0.02, y, white, null, false);
  // The shoes: shelves of pairs, a bench to try them on.
  B.box(W / 2 - 0.35, 7.8, W / 2, 10.6, 0, 2.4, white, 'obst');
  const shoes = [];
  const SH = [0x1a1a18, 0xeeeeea, 0xa81c1c, 0x8f9398, 0x8e5f34, 0x4a1c1c, 0x1d1f22];
  for (let y = 0.4; y < 2.3; y += 0.38) for (let z = 8.0; z < 10.4; z += 0.34) {
    const c = SH[Math.floor(rng() * SH.length)];
    for (const dz of [-0.05, 0.05]) shoes.push({ x: W / 2 - 0.48, y: y + 0.035, z: z + dz, sx: 0.26, sy: 0.07, sz: 0.09, c });
  }
  for (let y = 0.4; y < 2.3; y += 0.38) B.box(W / 2 - 0.65, 7.8, W / 2 - 0.35, 10.6, y - 0.02, y, white, null, false);
  inst(B, new THREE.BoxGeometry(1, 1, 1), shoes, { mat: new THREE.MeshStandardMaterial({ roughness: 0.45 }), cast: false });
  B.box(2.6, 8.4, 3.4, 10.0, 0, 0.45, B.mat(0x3b3f46, { roughness: 0.8 }), 'obst');
  B.seat(3.0, 9.2, Math.PI / 2);
  // Tables of folded clothes in the middle.
  for (const [x, z] of [[-1.6, 3.6], [0.4, 6.4]]) {
    table(B, x, z, 0xc9a77c, 0x222222, 1.8, 1);
    const fold = [];
    for (let k = 0; k < 4; k++) {
      const c = (k % 2 ? TROUSERS : SHIRTS)[Math.floor(rng() * 6)];
      for (let j = 0; j < 3 + (k % 2); j++) fold.push({ x: x + 0.28 + k * 0.42, y: 0.78 + j * 0.055, z: z + 0.5, sx: 0.34, sy: 0.05, sz: 0.38, c });
    }
    inst(B, new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), fold, { mat: new THREE.MeshStandardMaterial({ roughness: 0.95 }), cast: false });
  }
  // A round rack of jackets.
  B.cyl(-1.0, 8.6, 0.05, 0, 1.45, black);
  B.cyl(-1.0, 8.6, 0.5, 1.4, 1.45, black, null, 20);
  B.solid(-1.5, 8.1, -0.5, 9.1);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    hangGarment(B, -1.0 + Math.cos(a) * 0.48, 1.4, 8.6 + Math.sin(a) * 0.48, -a, [0x2b2d31, 0x4a3b2c, 0x1f2a40, 0x565a3c][k % 4], true);
  }
  // Mannequins in the window.
  mannequin(B, -3.2, 1.2, Math.PI + 0.35, { top: 0xefeee8, jacket: 0x1f2a40, bottom: 0xbfa77f });
  mannequin(B, 3.2, 1.2, Math.PI - 0.35, { top: 0x9c1f1d, bottom: 0x1c1d21 });
  for (const x of [-3.2, 3.2]) B.cyl(x, 1.2, 0.36, 0, 0.12, white, 'obst', 24);
  // The fitting rooms: two cubicles at the back left, grey curtains.
  const part = B.mat(0xe6e2da, { roughness: 0.8 });
  B.box(-W / 2, 12.2, -1.1, 12.28, 0, 2.5, part, 'obst');
  B.box(-3.1, 12.28, -3.02, D, 0, 2.5, part, 'obst');
  B.box(-1.18, 12.28, -1.1, D, 0, 2.5, part, 'obst');
  const curtain = B.mat(0x55585e, { roughness: 1 });
  for (const x0 of [-W / 2 + 0.1, -3.0]) {
    for (let k = 0; k < 5; k++) B.box(x0 + 0.1 + k * 0.32, 12.1, x0 + 0.34 + k * 0.32, 12.16 + (k % 2) * 0.05, 0.25, 2.38, curtain, null, false);
  }
  B.box(-W / 2, 12.08, -1.1, 12.12, 2.4, 2.44, black, null, false);
  B.plane(-3.05, 2.85, 12.15, 2.4, 0.5, 0, glowMat(canvasTex(512, 100, (c, w, h) => {
    c.fillStyle = '#1d1f22'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#f3f0ea'; c.font = 'bold 46px Helvetica, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('CABINES', w / 2, h / 2);
  }), 0.35));
  // The long mirror behind where he tries things on.
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.3), new THREE.MeshStandardMaterial({ color: 0xa9b6bd, metalness: 0.35, roughness: 0.12, emissive: 0x3a4246 }));
  mirror.position.set(FIT.x, 1.35, D - 0.06);
  mirror.rotation.y = Math.PI;
  B.group.add(mirror);
  B.box(FIT.x - 1.15, D - 0.05, FIT.x + 1.15, D, 0.18, 2.55, B.mat(0x2a2c30, { metalness: 0.4 }), null, false);
  B.act({ x: FIT.x, z: FIT.z - 0.2, r: 1.3, label: (s) => s.game.wardrobe ? s.game.wardrobe.fitLabel(s) : 'Essayer des vêtements', act: (s) => s.game.wardrobe && s.game.wardrobe.openShop(s) });
  B.act({ x: -2.05, z: 11.6, r: 1.0, label: 'Essayer des vêtements en cabine', act: (s) => s.game.wardrobe && s.game.wardrobe.openShop(s) });
  // The till.
  B.box(2.0, 11.2, 4.7, 11.95, 0, 1.02, oak, 'obst');
  B.box(1.97, 11.17, 4.73, 11.98, 1.02, 1.06, black, null, false);
  B.box(3.0, 11.4, 3.5, 11.75, 1.06, 1.3, B.mat(0x222222, { roughness: 0.4 }), null, false);
  const till = B.till({ x: 3.3, z: 11.55, cash: [250, 900] });
  B.act({ x: TILL.x, z: TILL.z, r: 1.0, cond: (s) => !!(s.game.wardrobe && s.game.wardrobe.unpaidTotal()), label: (s) => s.game.wardrobe.payLabel(), act: (s) => s.game.wardrobe.payAll(s) });
  // Bags behind the till.
  for (let k = 0; k < 6; k++) B.box(2.3 + k * 0.35, 12.5, 2.58 + k * 0.35, 12.62, 1.0, 1.36, B.mat(0xe9e3d6, { roughness: 0.9 }), null, false);
  B.box(2.0, 12.4, 4.7, 12.75, 0.98, 1.0, white, null, false);
  B.light(0, 3, 0xfff2de, 24);
  B.light(0, 8, 0xfff2de, 26);
  B.light(1.5, 12, 0xfff2de, 20);
  // Staff and customers.
  B.npc('guard', -3.6, 2.3, 0.4, { outfit: STAFF.guard, name: 'Le vigile' });
  B.npc('cashier', 3.3, 12.35, Math.PI, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x1d1f22, bottom: 0x1d1f22, hat: null }, till, name: 'La vendeuse' });
  B.npc('seller', -0.6, 10.2, Math.PI * 0.8, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0xefeee8, bottom: 0x1d1f22, hat: null }, name: 'Le vendeur' });
  B.npc('customer', -3.9, 5.4, -Math.PI / 2);
  B.npc('customer', 3.8, 4.4, Math.PI / 2);
  for (const [x, z] of [[-3.6, 4], [-3.6, 8], [-0.6, 5.2], [2.2, 3.4], [3.6, 9.4], [1.6, 7.9], [-2.2, 10.2]]) B.spot(x, z);
  void rand;
}

export const CLOTHES = clothesShop();
