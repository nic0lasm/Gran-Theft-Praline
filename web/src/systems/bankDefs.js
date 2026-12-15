// The bank branch: one room shared by the city's real banks (the OSM fronts
// of kind bank, realShops.js: a door on each one's real front, open at its
// real hours). The hall with its waiting chairs and cash machine, two
// tellers behind glass, the manager's glass office, and at the back the
// strongroom behind a round steel door. The door has a time lock, as in
// real French branches: the manager types the code, then it counts down
// before it lets go (or it is drilled, slower and louder). Inside, three
// trolleys of notes to stuff into a holdall. The bag on his back, the dye
// packs and the getaway are bankJob.js's.
// Layout in local metres: x across, z from the door in.

import * as THREE from 'three';
import { tileTexture } from '../world/brands.js';
import { rand, dist, dampAngle, formatMoney } from '../util.js';
import { chair, STAFF } from './interiorDefs.js';
import { inst, glass, glowMat } from './quartierDefs.js';
import { canvasTex } from './homeDefs.js';

const W = 16, D = 20, H = 3.8;
const VZ = 14; // the strongroom wall (its cells z 14..15)
// The keypad of the time lock, on the wall right of the door; where the
// manager stands to type the code.
const KEY = { x: 1.75, z: VZ - 0.62 };
// The manager's way from his desk to the keypad (through his office door).
const LEAD_PATH = [{ x: 5.6, z: 11.7 }, { x: 3.2, z: 12.0 }, { x: KEY.x, z: KEY.z }];
export const TIMELOCK = 25, DRILL = 30;
const TROLLEYS = [{ x: -2.6, z: 17.3 }, { x: 0, z: 18.7 }, { x: 2.6, z: 17.3 }];
const GRAB = 5; // seconds to empty a trolley into the bag
// How long an emptied strongroom stays empty (game seconds).
export const REFILL = 1800;

// What moves, found again by update().
function bank() {
  const L = { pivot: null, screen: null, trolleys: [], openK: 0, phase: 'shut', lockT: 0, held: 0, lastSec: -1, lead: null, drillT: 0 };
  return {
    id: 'banque', brand: 'banque', size: [W, D], height: H, generic: 'banque', noKit: true,
    posters: [['Prêt immobilier', 'Taux fixe, parlons-en'], ['Épargne', 'Livret jeune 3 %'], ['Assurance', 'Votre habitation protégée'], ['Carte Premier', 'Sans frais à l’étranger']],
    welcome: 'Marbre, plantes vertes et vitres blindées. Au fond, la porte ronde de la salle des coffres.',
    onEnter(s) { enter(s, L); },
    onLeave(s) { s.game.hud.timer(null); s.game.hud.progress(null); },
    update(s, dt) { update(s, dt, L); },
    build(B) { build(B, L); },
    L,
  };
}

// ---- Building ---------------------------------------------------------------
function keypadTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return { c, t };
}

function drawKeypad(K, text, color) {
  const x = K.c.getContext('2d'), w = K.c.width, h = K.c.height;
  x.fillStyle = '#06130b'; x.fillRect(0, 0, w, h);
  x.fillStyle = color; x.font = 'bold 54px "Courier New", monospace'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, w / 2, h / 2 + 2);
  K.t.needsUpdate = true;
}

function boxesTexture() {
  return canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = '#7d848b'; c.fillRect(0, 0, w, h);
    const nx = 8, ny = 10, bw = w / nx, bh = h / ny;
    let n = 101;
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const x0 = i * bw, y0 = j * bh;
        const gr = c.createLinearGradient(x0, y0, x0 + bw, y0 + bh);
        gr.addColorStop(0, '#b9c0c6'); gr.addColorStop(1, '#8f979e');
        c.fillStyle = gr; c.fillRect(x0 + 2, y0 + 2, bw - 4, bh - 4);
        c.fillStyle = '#5b6168'; c.fillRect(x0 + bw / 2 - 6, y0 + bh / 2 - 3, 12, 6); // (the lock)
        c.fillStyle = '#3a3f44'; c.font = '11px Helvetica, Arial'; c.textAlign = 'center';
        c.fillText(String(n++), x0 + bw / 2, y0 + 13);
      }
    }
  });
}

function build(B, L) {
  B.shell({ floor: tileTexture('#ece8e0', '#dcd6cb', 6), floorTile: 3, wall: 0xf3f1ec, frame: 0x30343a, ceiling: 0xf6f6f4 });
  const wood = B.mat(0x6b4a33, { roughness: 0.45 }), white = B.mat(0xfafafa, { roughness: 0.3 }), dark = B.mat(0x24282d, { roughness: 0.45 });
  const steel = B.mat(0x9aa1a8, { metalness: 0.75, roughness: 0.32 }), steelDark = B.mat(0x5d636a, { metalness: 0.7, roughness: 0.4 });
  const plexi = glass(0.16);
  // -- The hall: waiting chairs, a plant, leaflets, the number screen.
  for (let k = 0; k < 4; k++) chair(B, -6.6 + k * 0.62, 5.2, 0x2f4f6f, 1);
  B.box(-7.6, 3.4, -7.0, 4.0, 0, 0.45, B.mat(0x8d6e63), 'obst');
  B.cyl(-7.3, 3.7, 0.38, 0.45, 1.5, B.mat(0x2e7d32, { roughness: 0.8 }), null, 8);
  B.box(-1.2, 4.6, 1.2, 5.0, 0, 1.15, wood, 'obst');
  const leaflets = [];
  for (let k = 0; k < 8; k++) leaflets.push({ x: -1.0 + (k % 4) * 0.66, y: 1.22, z: 4.8, rx: -0.3, sx: 0.2, sy: 0.28, sz: 0.01, c: rand.pick([0x1565c0, 0xffffff, 0xc62828, 0x00897b]) });
  inst(B, new THREE.BoxGeometry(1, 1, 1), leaflets, { rough: 0.6 });
  const welcome = canvasTex(512, 128, (c, w, h) => {
    c.fillStyle = '#0b2545'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff'; c.font = 'bold 34px Helvetica, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('Guichet 1 · Guichet 2', w / 2, 44);
    c.font = '24px Helvetica, Arial'; c.fillStyle = '#9ec5ff';
    c.fillText('Prenez un ticket, on vous appelle', w / 2, 92);
  });
  B.plane(-1, 2.75, 9.95, 2.2, 0.55, Math.PI, glowMat(welcome, 0.6));
  // A cash machine in the left wall.
  B.box(-8, 2.2, -7.55, 3.0, 0, 1.75, dark, 'obst');
  B.box(-7.56, 2.35, -7.54, 2.85, 1.05, 1.45, B.mat(0x0d47a1, { emissive: 0x1e88e5, emissiveIntensity: 0.5 }), null, false);
  // -- The counter: two tellers behind bulletproof glass.
  B.box(-5, 10, 4, 11, 0, 1.05, wood, 'obst');
  B.box(-5.05, 9.95, 4.05, 11.05, 1.05, 1.1, white, null, false);
  B.plane(-0.5, 1.95, 10.02, 9, 1.7, 0, plexi);
  B.box(-5.05, 9.98, 4.05, 10.08, 2.8, 2.9, dark, null, false);
  for (const [i, x] of [-3, 0.5].entries()) {
    B.box(x - 0.3, 10.5, x + 0.3, 10.55, 1.15, 1.5, B.mat(0x111111, { emissive: 0x263238, emissiveIntensity: 0.4 }), null, false);
    B.box(x - 0.25, 10.15, x + 0.25, 10.4, 1.1, 1.13, dark, null, false); // (the cash tray under the glass)
    B.till({ x, z: 11.5, cash: [700, 1600], bold: false });
    const n = canvasTex(128, 64, (c, w, h) => { c.fillStyle = '#0b2545'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 30px Helvetica, Arial'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(`${i + 1}`, w / 2, h / 2); });
    B.plane(x, 2.62, 9.97, 0.36, 0.18, Math.PI, glowMat(n, 0.6));
  }
  // (the staff's way round the counter: a low gate on the left)
  B.box(-8, 10.4, -6.5, 10.5, 0, 0.9, wood, null, false);
  // -- The manager's glass office on the right, its door on the staff side.
  const pane = glass(0.2), frame = B.mat(0x3a3f45, { metalness: 0.5, roughness: 0.4 });
  B.solid(4, 6, 5, 11, 'wall');
  B.solid(4, 12.4, 5, 13.9, 'wall');
  B.solid(5, 6, 8, 7, 'wall');
  B.plane(4.5, 1.75, 8.5, 5, 3.5, Math.PI / 2, pane);
  B.plane(6.5, 1.75, 6.5, 3, 3.5, 0, pane);
  for (const z of [6, 8.5, 11]) B.box(4.45, z - 0.04, 4.55, z + 0.04, 0, H, frame, null, false);
  B.box(4.45, 12.4, 4.55, 13.9, 0, H, B.mat(0xf3f1ec, { roughness: 0.85 }), null, false);
  B.box(4.45, 11, 4.55, 12.4, 2.4, H, frame, null, false);
  B.box(5.4, 8.6, 7.4, 9.5, 0, 0.76, wood, 'obst');
  B.box(5.6, 9.0, 6.1, 9.4, 0.76, 1.1, B.mat(0x111111, { emissive: 0x263238, emissiveIntensity: 0.3 }), null, false);
  chair(B, 6.4, 8.0, 0x1b1b1b, 1);
  B.box(7.5, 11.5, 8, 13.8, 0, 2.1, wood, 'obst'); // (filing cabinet)
  // -- The strongroom: steel walls, a round door on the wall at z 14.
  B.wallX(VZ, -8, 8, steelDark, [[-1.15, 1.15]]);
  B.solid(-1.15, VZ, 1.15, VZ + 1, 'wall'); // (shut: opened by open())
  B.box(-5.3, VZ + 0.6, -5, D, 0, H, steelDark);
  B.box(5, VZ + 0.6, 5.3, D, 0, H, steelDark);
  B.solid(-8, VZ + 1, -5, D, 'wall');
  B.solid(5, VZ + 1, 8, D, 'wall');
  const boxes = boxesTexture();
  B.plane(-4.98, 1.6, 17.3, 5, 3.2, Math.PI / 2, new THREE.MeshStandardMaterial({ map: boxes, metalness: 0.5, roughness: 0.4 }));
  B.plane(4.98, 1.6, 17.3, 5, 3.2, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: boxes, metalness: 0.5, roughness: 0.4 }));
  B.plane(0, 1.6, D - 0.02, 9.9, 3.2, Math.PI, new THREE.MeshStandardMaterial({ map: boxes, metalness: 0.5, roughness: 0.4 }));
  // The opening in the wall is square: a steel plate round the door fills
  // its corners.
  const plate = new THREE.Shape();
  plate.moveTo(-1.15, 0); plate.lineTo(1.15, 0); plate.lineTo(1.15, 2.5); plate.lineTo(-1.15, 2.5); plate.lineTo(-1.15, 0);
  const hole = new THREE.Path();
  hole.absarc(0, 1.25, 1.06, 0, Math.PI * 2, true);
  plate.holes.push(hole);
  const pm = new THREE.Mesh(new THREE.ExtrudeGeometry(plate, { depth: 0.2, bevelEnabled: false, curveSegments: 40 }), steelDark);
  pm.position.set(0, 0, VZ + 0.4);
  pm.receiveShadow = true;
  B.group.add(pm);
  // The door frame (a thick ring on the wall) and the door on its hinge.
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.14, 10, 40), steel);
  ring.position.set(0, 1.25, VZ + 0.38);
  B.group.add(ring);
  const pivot = new THREE.Group();
  pivot.position.set(1.12, 0, VZ + 0.3);
  const door = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.08, 0.5, 40), steel);
  door.rotation.x = Math.PI / 2;
  door.position.set(-1.12, 1.25, -0.05);
  door.castShadow = true;
  pivot.add(door);
  const face = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.04, 32), steelDark);
  face.rotation.x = Math.PI / 2;
  face.position.set(-1.12, 1.25, -0.32);
  pivot.add(face);
  // (the wheel: hub and three spokes with knobs)
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.14, 16), steel);
  hub.rotation.x = Math.PI / 2; hub.position.set(-1.12, 1.25, -0.4);
  pivot.add(hub);
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI * 2 / 3;
    const sp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.62, 0.05), steel);
    sp.position.set(-1.12 + Math.sin(a) * 0.31, 1.25 + Math.cos(a) * 0.31, -0.45); sp.rotation.z = -a;
    pivot.add(sp);
    const kn = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), steel);
    kn.position.set(-1.12 + Math.sin(a) * 0.62, 1.25 + Math.cos(a) * 0.62, -0.45);
    pivot.add(kn);
  }
  // (the hinges and the bolts round the rim)
  for (const y of [0.55, 1.95]) { const hg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.32, 12), steelDark); hg.position.set(0, y, 0); pivot.add(hg); }
  for (let k = 0; k < 10; k++) {
    const a = k * Math.PI / 5;
    const bt = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 10), steel);
    bt.position.set(-1.12 + Math.cos(a) * 0.95, 1.25 + Math.sin(a) * 0.95, -0.15);
    bt.rotation.z = a + Math.PI / 2;
    pivot.add(bt);
  }
  B.group.add(pivot);
  L.pivot = pivot;
  // The keypad and its little screen.
  B.box(KEY.x - 0.17, VZ + 0.36, KEY.x + 0.17, VZ + 0.4, 1.15, 1.6, dark, null, false);
  L.keypad = keypadTexture();
  drawKeypad(L.keypad, '— — — —', '#4caf50');
  B.plane(KEY.x, 1.5, VZ + 0.355, 0.28, 0.14, Math.PI, new THREE.MeshStandardMaterial({ map: L.keypad.t, emissive: 0xffffff, emissiveMap: L.keypad.t, emissiveIntensity: 0.8 }));
  // The trolleys of notes.
  const geo = new THREE.BoxGeometry(1, 1, 1);
  for (const t of TROLLEYS) {
    B.box(t.x - 0.45, t.z - 0.3, t.x + 0.45, t.z + 0.3, 0.12, 0.95, steel, 'obst');
    for (const [dx, dz] of [[-0.38, -0.24], [0.38, -0.24], [-0.38, 0.24], [0.38, 0.24]]) B.cyl(t.x + dx, t.z + dz, 0.05, 0, 0.12, dark, null, 8);
    const items = [];
    // (bundles of 50s and 20s, banded, stacked five high, front first)
    for (let y = 4; y >= 0; y--) for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
      items.push({ x: t.x - 0.3 + i * 0.2, y: 1.0 + y * 0.05, z: t.z - 0.18 + j * 0.18, sx: 0.17, sy: 0.045, sz: 0.08, ry: rand.range(-0.06, 0.06), c: (i + j + y) % 3 ? 0x9ccf9a : 0xd7c48e });
    }
    const im = inst(B, geo, items, { rough: 0.85 });
    L.trolleys.push({ ...t, im, full: items.length, empty: false });
    B.act({ x: t.x, z: t.z - 0.8, r: 0.9, cond: () => L.phase === 'open' && !L.trolleys.find((q) => q.x === t.x && q.z === t.z).empty, label: () => 'Remplir le sac de billets', act: (s) => grab(s, L, L.trolleys.find((q) => q.x === t.x && q.z === t.z)) });
  }
  // The drill, when there is nobody left to type the code.
  B.act({ x: 0, z: VZ - 0.7, r: 1.1, cond: (s) => L.phase === 'shut' && !managerUp(s), label: () => `Percer la serrure du coffre (${DRILL} s, perceuse du local technique)`, act: (s) => drill(s, L) });
  // A block of plastic on the lock (systems/charges.js): G from a safe
  // distance and the door is torn off its hinge.
  B.act({ x: 0, z: VZ - 0.7, r: 1.1, cond: (s) => L.phase === 'shut' && !L.charge && s.game.player.hasWeapon('c4'), label: () => 'Coller un pain de plastic sur la serrure du coffre', act: (s) => plantCharge(s, L) });
  // The lights: the hall, the counter, the strongroom.
  B.light(0, 4, 0xfff4e6, 30);
  B.light(0, 10.5, 0xfff4e6, 26);
  B.light(0, 17.5, 0xe8f0ff, 24);
  // People: the guard by the door, two tellers, the manager, customers.
  B.npc('guard', -6.4, 1.9, 0.5, { outfit: STAFF.guard, name: 'Le vigile' });
  B.npc('cashier', -3, 11.8, Math.PI, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0xe3ecf5, bottom: 0x263238, hat: null }, till: B.tills[0], name: 'La guichetière' });
  B.npc('cashier', 0.5, 11.8, Math.PI, { outfit: { jacket: 0x2a3048, bag: null, legs: 'pants', top: 0xf5f5f5, bottom: 0x2a3048, hat: null }, till: B.tills[1], name: 'Le guichetier' });
  B.npc('manager', 6.4, 10.3, Math.PI, { outfit: STAFF.manager, name: 'Le directeur d’agence', data: { bankManager: true } });
  B.npc('customer', -2.5, 7.5, Math.PI);
  B.npc('customer', 1.8, 8.2, Math.PI);
  B.npc('customer', -5.6, 3.6, 0);
  B.npc('customer', 2.5, 3.2, -0.5);
  for (const [x, z] of [[-3, 7.5], [0.5, 8], [-5.5, 6.8], [2.8, 5.5], [-0.5, 2.8], [-4.5, 2.6]]) B.spot(x, z);
}

// ---- The visit ----------------------------------------------------------------
function managerOf(s) {
  return s.npcs.find((n) => n.data && n.data.bankManager) || null;
}

function managerUp(s) {
  const n = managerOf(s);
  return !!n && !n.ped.dead && !n.ped.removed && n.state !== 'flee';
}

function setDoor(L, k) {
  L.openK = k;
  L.pivot.rotation.y = 1.95 * (1 - Math.pow(1 - k, 2));
}

function enter(s, L) {
  const g = s.game, shop = s.current, B = shop.B;
  L.phase = 'shut'; L.held = 0; L.lockT = 0; L.lastSec = -1; L.lead = null; L.drillT = 0; L.hintT = 0; L.blown = false; L.charge = null;
  setDoor(L, 0);
  B.solid(-1.15, VZ, 1.15, VZ + 1, 'wall');
  // (emptied not long ago: the strongroom stands open and bare)
  const robbed = shop.vaultAt !== undefined && g.time - shop.vaultAt < REFILL;
  for (const t of L.trolleys) { t.empty = robbed; t.im.count = robbed ? 0 : t.full; }
  if (robbed) { L.phase = 'open'; setDoor(L, 1); B.open(-1.15, VZ, 1.15, VZ + 1); }
  drawKeypad(L.keypad, robbed ? 'OUVERT' : '— — — —', robbed ? '#ffb300' : '#4caf50');
  const m = managerOf(s);
  if (m) m.ped.speaker = 'Le directeur';
  if (!g.stats.bankTold) { g.stats.bankTold = 1; g.hud.toast('Une agence bancaire. Au fond, la salle des coffres : seul le directeur a le code, et la porte est temporisée.'); }
}

// The manager walks to the keypad, a gun at his back.
function leadThink(s, n, dt) {
  const g = s.game, p = n.ped, B = s.current.B, L = s.current.def.L;
  const pl = g.player;
  if (n.leadI < LEAD_PATH.length) {
    const w = LEAD_PATH[n.leadI];
    const arrived = s.moveNpc(n, B.ox + w.x, B.oz + w.z, 1.25, dt);
    if (arrived || dist(p.x, p.z, B.ox + w.x, B.oz + w.z) < 0.3) n.leadI++;
    n.stuck = p.speed === 0 ? (n.stuck || 0) + dt : 0;
    if (n.stuck > 2.5) { p.x = B.ox + w.x; p.z = B.oz + w.z; n.leadI++; n.stuck = 0; }
    return p.speed > 0 ? 'walk' : 'hands';
  }
  // At the keypad: the code, then down on his knees.
  p.speed = 0;
  p.heading = dampAngle(p.heading, 0, 8, dt);
  n.typeT = (n.typeT || 0) + dt;
  if (n.typeT > 0.4 && L.phase === 'lead' && Math.floor(n.typeT * 4) !== n.beep) { n.beep = Math.floor(n.typeT * 4); g.audio.tone(1200 + (n.beep % 4) * 150, 0.07, 0.05, 'square'); drawKeypad(L.keypad, '* '.repeat(Math.min(4, n.beep)).trim() || '—', '#4caf50'); }
  if (n.typeT > 2.6 && L.phase === 'lead') startLock(s, L);
  if (n.typeT > 3.2) { n.think = null; n.state = 'cower'; p.state = 'cower'; p.heistLead = false; }
  void pl;
  return 'atm';
}

function startLock(s, L) {
  const g = s.game, shop = s.current;
  L.phase = 'lock'; L.lockT = TIMELOCK; L.lastSec = -1;
  const m = managerOf(s);
  if (m && g.speech) g.speech.say(m.ped, 'bankLock', { cd: 0, force: true });
  g.hud.toast(`Temporisation lancée : la porte du coffre s’ouvre dans ${TIMELOCK} secondes. L’alarme silencieuse est partie.`);
  silentAlarm(s, shop);
  if (g.partner) g.partner.say('joBankLock', true, 3);
}

// The vault's silent alarm: three stars, the police on the way.
function silentAlarm(s, shop) {
  const g = s.game;
  s.alarm(2, 'coffre');
  if (g.police.wanted < 3) g.police.setWanted(3, shop.door.x, shop.door.z);
  s.copsT = 0; // (they need a moment to get here: the first car in 18 s)
}

function drill(s, L) {
  const g = s.game, shop = s.current;
  L.phase = 'drill';
  silentAlarm(s, shop);
  g.hud.toast('La perceuse mord dans l’acier. Ça va faire du bruit…');
  s.doAction('Perçage de la serrure du coffre…', DRILL, () => openVault(s, L), {
    anim: 'work', heading: 0,
    tick: (dt) => {
      L.drillT -= dt;
      if (L.drillT <= 0) {
        L.drillT = 0.12;
        const B = s.current.B;
        g.effects.sparks(new THREE.Vector3(B.ox + 0.75, 1.25, B.oz + VZ - 0.15), 0xffc46b, 3, 1.4, 0.8);
        g.audio.noiseBurst(0.14, 3200 + rand() * 900, 0.07, 2, 'bandpass');
      }
    },
  });
}

function plantCharge(s, L) {
  const g = s.game;
  s.doAction('Le pain de plastic contre la serrure…', 2.2, () => {
    const B = s.current.B;
    if (!g.charges || L.phase !== 'shut') return;
    L.charge = g.charges.plantAt(B.ox + 0.42, 1.52, B.oz + VZ - 0.05, 0, -1, () => blowVault(s, L));
    if (L.charge) g.hud.toast('Charge posée sur la serrure. Mettez-vous à l’abri dans le hall, puis G.');
  }, { anim: 'work', heading: 0 });
}

// The door blown off its hinge: open at once, the loud alarm, a share of
// the notes in the first trolley singed.
function blowVault(s, L) {
  const g = s.game, shop = s.current;
  L.charge = null;
  if (L.phase === 'open' || L.phase === 'opening') return;
  if (s.action && L.phase === 'drill') s.action = null;
  L.blown = true;
  L.phase = 'opening'; L.openT = 1.6;
  drawKeypad(L.keypad, 'ERREUR', '#ff5252');
  g.hud.timer(null);
  silentAlarm(s, shop);
  s.alarm(3, 'explosion');
  g.cam.shake = Math.max(g.cam.shake || 0, 0.5);
  const B = shop.B;
  g.effects.sparks(new THREE.Vector3(B.ox + 0.6, 1.25, B.oz + VZ), 0xffc46b, 18, 3, 1.4);
  g.hud.toast('La porte du coffre est arrachée. Les billets du premier chariot ont un peu roussi…');
}

function openVault(s, L) {
  const g = s.game;
  if (L.phase === 'open' || L.phase === 'opening') return;
  L.phase = 'opening'; L.openT = 0;
  drawKeypad(L.keypad, 'OUVERT', '#ffb300');
  g.audio.noiseBurst(0.6, 180, 0.35, 0.7);
  g.audio.tone(55, 1.2, 0.12, 'sine', 0, -15);
  g.cam.shake = Math.max(g.cam.shake || 0, 0.12);
  g.hud.toast('Les pênes se rétractent… la porte du coffre pivote.');
  if (g.partner) g.partner.say('joBankOpen', true, 3);
}

function grab(s, L, t) {
  const g = s.game, B = s.current.B;
  if (!t || t.empty) return;
  // (blown open: the notes nearest the door singed, a fifth lost)
  const amount = Math.round(rand.range(6000, 11000) * (L.blown && t === L.trolleys[0] ? 0.8 : 1) / 50) * 50;
  const heading = Math.atan2(t.x - (g.player.x - B.ox), t.z - (g.player.z - B.oz));
  g.audio.noiseBurst(0.3, 600, 0.08);
  s.doAction('Les liasses dans le sac…', GRAB, () => {
    t.empty = true; t.im.count = 0;
    // (one bundle in four, give or take, hides a dye pack)
    const dye = rand() < 0.3;
    g.bankJob.add(amount, dye, s.current);
    if (L.trolleys.every((q) => q.empty)) {
      s.current.vaultAt = g.time;
      g.hud.toast(`Le coffre est vide. ${formatMoney(g.bankJob.bag.cash)} dans le sac : il reste à sortir… et à semer la police.`);
      if (g.partner) g.partner.say('joBankGo', true, 3);
    }
  }, {
    anim: 'work', heading,
    tick: (dt, k) => {
      t.im.count = Math.max(0, Math.round(t.full * (1 - k)));
      if (rand() < dt * 5) g.audio.noiseBurst(0.08, 1800, 0.03, 1.5, 'bandpass');
    },
  });
}

// ---- Every frame -----------------------------------------------------------------
function update(s, dt, L) {
  const g = s.game, pl = g.player, B = s.current.B, shop = s.current;
  const m = managerOf(s);
  // The manager held at gunpoint: a moment in the sights and he gives in.
  if (L.phase === 'shut' && m && !m.ped.dead && !m.think) {
    const p = m.ped;
    const aimed = g.input.aiming() && pl.weapon !== 'fists' && !pl.busy && pl.aimTarget && pl.aimTarget.target === p && dist(p.x, p.z, pl.x, pl.z) < 9;
    L.held = aimed ? L.held + dt : Math.max(0, L.held - dt * 0.6);
    if (aimed) g.hud.progress('Le directeur d’agence… (gardez-le en joue)', L.held / 1.3);
    else if (L.held > 0) g.hud.progress(null);
    if (L.held >= 1.3) {
      L.held = 0; g.hud.progress(null);
      L.phase = 'lead';
      m.state = 'lead'; p.state = 'lead'; p.heistLead = true;
      m.think = leadThink; m.leadI = 0; m.typeT = 0; m.beep = -1;
      if (g.speech) g.speech.say(p, 'bankManagerGive', { cd: 0, force: true });
      s.alarm(2, 'braquage');
      g.hud.toast('Le directeur vous mène au coffre. Suivez-le jusqu’au clavier.');
    }
  }
  // (the manager shot or gone mid-way: the code is lost, the drill remains)
  if (L.phase === 'lead' && (!m || m.ped.dead || m.ped.removed)) { L.phase = 'shut'; g.hud.toast('Le directeur ne tapera plus le code. Reste la perceuse du local technique, devant la porte.'); }
  if (L.phase === 'drill' && !s.action) L.phase = 'shut';
  // The time lock counting down on its little screen.
  if (L.phase === 'lock') {
    L.lockT -= dt;
    const sec = Math.max(0, Math.ceil(L.lockT));
    g.hud.timer(L.lockT);
    if (sec !== L.lastSec) {
      L.lastSec = sec;
      drawKeypad(L.keypad, `00:${String(sec).padStart(2, '0')}`, '#ff5252');
      if (sec > 0 && dist(pl.x, pl.z, B.ox + KEY.x, B.oz + KEY.z) < 14) g.audio.tone(sec <= 5 ? 1500 : 1000, 0.06, 0.04, 'square');
    }
    if (L.lockT <= 0) { g.hud.timer(null); openVault(s, L); }
  }
  // The door swinging open.
  if (L.phase === 'opening') {
    L.openT += dt;
    setDoor(L, Math.min(1, L.openT / 2.6));
    if (L.openT >= 2.6) { L.phase = 'open'; B.open(-1.15, VZ, 1.15, VZ + 1); }
  }
  // A word the first time he stands before the shut door.
  if (L.phase === 'shut' && !L.hinted && dist(pl.x, pl.z, B.ox, B.oz + VZ - 0.8) < 2.2) {
    L.hinted = true;
    g.hud.toast(managerUp(s) ? 'Porte temporisée : il faut le code du directeur. Tenez-le en joue pour qu’il vous y conduise.' : 'Porte temporisée et plus personne pour le code : la perceuse du local technique fera l’affaire.');
  }
  void shop;
}

export const BANK = bank();
