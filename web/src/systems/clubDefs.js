// The night club: one room shared by the city's real clubs (their doors on
// their real fronts, nightlife.js keeps their hours, bouncer and queue).
// A dark room 22 × 20 m: the cloakroom by the door, the bar along the right
// wall, the VIP corner up on the left, the dance floor in the middle (LED
// tiles), the DJ on a stage at the back before an LED wall, speaker stacks,
// moving heads and lasers from the truss, a mirror ball. Everything that
// moves follows the beat of what the club plays (nightlife.beat).

import * as THREE from 'three';
import { tileTexture } from '../world/brands.js';
import { rand, dist, makeRng } from '../util.js';
import { chair, propGroup } from './interiorDefs.js';
import { inst, menu, consume } from './quartierDefs.js';
import { pastryGeos } from './quartierDefs.js';

const W = 22, D = 20, H = 5.2;
// The dance floor (local frame: x across, z in from the door).
export const FLOOR = { x0: -6, x1: 4, z0: 7, z1: 15 };
const FX = 10, FZ = 8; // LED tiles

// Party colours, picked by the bar.
const HUES = [[1, 0.05, 0.6], [0.1, 0.35, 1], [0.6, 0.1, 1], [0, 0.9, 0.8], [1, 0.45, 0.05], [0.95, 0.85, 1]];

const BAR_MENU = [
  { label: 'Shot de vodka', price: 6, drunk: 22, drink: true, msg: 'Cul sec. Ça brûle, puis ça réchauffe.' },
  { label: 'Mojito', price: 11, drunk: 14, heal: 4, drink: true, msg: 'Menthe, citron vert, glace pilée : la soirée commence.' },
  { label: 'Bière pression', price: 7, drunk: 12, drink: true, msg: 'Une pinte tiède, à 7 €. C’est la nuit, ici.' },
  { label: 'Canette énergisante', price: 5, stamina: true, drink: true, msg: 'Le cœur s’emballe, les jambes repartent.' },
  { label: 'Verre d’eau', price: 0, sober: true, drink: true, msg: 'Un verre d’eau. Le barman lève les yeux au ciel.' },
  { label: 'Tournée pour la piste (60 €)', price: 60, act: (s) => {
    const g = s.game;
    g.nightlife.cheer(s, 'Tournée générale ! La piste lève les bras vers le bar.');
  } },
  { label: 'Bouteille au carré VIP (150 €)', price: 150, act: (s) => {
    const g = s.game;
    s.flags.vip = s.visit;
    g.hud.toast('Une bouteille arrive au carré VIP, cierge magique planté dans le bouchon. La table est à vous.');
    g.stats.clubVip = (g.stats.clubVip || 0) + 1;
  } },
];

const POSTERS = [['SAMEDI', 'Techno jusqu’au bout de la nuit'], ['JEUDI', 'Soirée étudiante, entrée 5 € avant 1 h']];

function ledTexture(w, h) {
  const data = new Uint8Array(w * h * 4);
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

function club() {
  // What moves, found again by update().
  const L = { floor: null, wall: null, beams: [], lasers: [], ball: null, flecks: null, lastBeat: -1, lastHalf: -1, hue: 0, strobe: 0 };
  return {
    id: 'club', brand: 'club', size: [W, D], height: H, generic: 'club', club: true, noKit: true, posters: POSTERS,
    welcome: 'Les basses dans le ventre, la piste, le bar, le carré VIP. Danser : E sur la piste.',
    update(s, dt) { update(s, dt, L); },
    build(B) { build(B, L); },
  };
}

function build(B, L) {
  // (its own numbers: the shared ones must not move at load, see util.rand)
  const R = makeRng(7331);
  B.shell({ floor: tileTexture('#121114', '#17151a', 10, 'rgba(255,255,255,0.05)'), floorTile: 3, floorRough: 0.22, wall: 0x17121d, frame: 0x0c0c0c, panels: false, ceiling: 0x060608, signInside: false });
  const black = B.mat(0x0b0b0d, { roughness: 0.55 }), velvet = B.mat(0x3a0c22, { roughness: 0.9 }), chrome = B.mat(0xd8d8de, { metalness: 0.95, roughness: 0.18 });
  const steel = B.mat(0x2a2a2e, { metalness: 0.8, roughness: 0.35 }), wood = B.mat(0x24160f, { roughness: 0.4 });
  // A closed front: the street only through the door.
  B.box(-W / 2 - 0.3, 0, -1.15, 0.32, 0, H, black); B.solid(-W / 2, 0, -1.15, 0.32, 'wall');
  B.box(1.15, 0, W / 2 + 0.3, 0.32, 0, H, black); B.solid(1.15, 0, W / 2, 0.32, 'wall');
  B.box(-1.15, 0, 1.15, 0.32, 2.6, H, black, null, false);
  // Neon strip along the walls at the ceiling.
  const neon = new THREE.MeshStandardMaterial({ color: 0x220018, emissive: 0xff2a9a, emissiveIntensity: 1.6 });
  L.neon = neon;
  B.box(-W / 2 + 0.02, 0.4, -W / 2 + 0.07, D - 0.1, H - 0.35, H - 0.3, neon, null, false);
  B.box(W / 2 - 0.07, 0.4, W / 2 - 0.02, D - 0.1, H - 0.35, H - 0.3, neon, null, false);

  // Cloakroom by the door, on the left.
  B.box(-8.4, 0.9, -8.0, 3.4, 0, 1.08, wood, 'obst');
  B.box(-8.45, 0.85, -7.95, 3.45, 1.08, 1.12, chrome, null, false);
  B.cyl(-10.4, 2.1, 0.02, 1.9, 1.94, chrome).rotation.x = Math.PI / 2;
  const coats = [];
  for (let k = 0; k < 14; k++) coats.push({ x: -10.4 + R.range(-0.05, 0.05), y: 1.45, z: 0.9 + k * 0.17, sx: 0.08, sy: 0.85, sz: 0.5, c: R.pick([0x1b1b1b, 0x3e2723, 0x263238, 0x4a148c, 0x37474f, 0x5d4037, 0x1a237e]) });
  inst(B, pastryGeos().box, coats, { rough: 0.9 });
  B.npc('manager', -9.4, 2.2, Math.PI / 2, { name: 'La fille du vestiaire', anim: 'idle', outfit: { female: true, top: 0x111111, bottom: 0x111111, jacket: null, bag: null, legs: 'pants', hat: null, hairStyle: 'ponytail' } });
  B.act({ x: -7.3, z: 2.2, r: 1.1, label: 'Laisser son manteau au vestiaire (2 €)', act: (s) => {
    const g = s.game;
    if (g.money < 2) { g.hud.toast('« 2 €, le vestiaire. Sinon gardez-le sur le dos. »'); return; }
    g.addMoney(-2); g.audio.cash();
    g.hud.toast('Ticket n° ' + R.int(100, 499) + '. « Ne le perdez pas, hein. »');
  } });
  // The security man inside, by the door.
  B.npc('guard', 2.4, 2.4, 0, { name: 'La sécurité', outfit: { top: 0x111111, jacket: 0x0b0b0b, bottom: 0x111111, legs: 'pants', hat: null, bag: null, hairStyle: 'bald', beard: true } });

  // The dance floor: LED tiles, a step up.
  const { x0, x1, z0, z1 } = FLOOR;
  L.floor = ledTexture(FX, FZ);
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: 0xffffff, emissiveMap: L.floor, emissiveIntensity: 1.1, roughness: 0.18, metalness: 0.2 });
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), floorMat);
  fl.rotation.x = -Math.PI / 2; fl.position.set((x0 + x1) / 2, 0.035, (z0 + z1) / 2);
  B.group.add(fl);
  // (the joints between the tiles)
  const joints = [];
  for (let i = 0; i <= FX; i++) joints.push({ x: x0 + i * (x1 - x0) / FX, y: 0.04, z: (z0 + z1) / 2, sx: 0.03, sy: 0.01, sz: z1 - z0, c: 0x050505 });
  for (let j = 0; j <= FZ; j++) joints.push({ x: (x0 + x1) / 2, y: 0.04, z: z0 + j * (z1 - z0) / FZ, sx: x1 - x0, sy: 0.01, sz: 0.03, c: 0x050505 });
  inst(B, pastryGeos().box, joints, { rough: 0.5, cast: false });
  B.box(x0 - 0.08, z0 - 0.08, x1 + 0.08, z0, 0, 0.035, chrome, null, false);
  B.box(x0 - 0.08, z1, x1 + 0.08, z1 + 0.08, 0, 0.035, chrome, null, false);
  B.act({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, r: 4.2, label: 'Danser', act: (s) => s.game.nightlife.dance(s) });

  // The stage at the back: DJ desk, decks, speaker stacks, LED wall.
  B.box(-4.2, 16.3, 2.2, D, 0, 0.6, black, 'obst');
  B.box(-4.2, 16.25, 2.2, 16.32, 0.05, 0.12, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x00e5ff, emissiveIntensity: 1.2 }), null, false);
  B.box(-3.0, 16.5, 1.0, 17.25, 0.6, 1.55, steel, null, false);
  B.box(-3.05, 16.45, 1.05, 16.5, 0.65, 1.5, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xffffff, emissiveIntensity: 0.25, map: deskFront(), emissiveMap: deskFront() }), null, false);
  for (const x of [-2.3, 0.3]) {
    B.box(x - 0.36, 16.6, x + 0.36, 17.15, 1.55, 1.62, B.mat(0x1d1d22, { metalness: 0.4, roughness: 0.4 }), null, false);
    B.cyl(x, 16.88, 0.16, 1.62, 1.64, B.mat(0x0a0a0a, { roughness: 0.3 }), null, 24);
  }
  B.box(-1.25, 16.62, -0.75, 17.12, 1.55, 1.64, B.mat(0x26262c, { metalness: 0.5 }), null, false);
  B.box(-1.3, 16.85, -0.7, 17.15, 1.64, 1.66, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0x76ff03, emissiveIntensity: 0.9 }), null, false);
  B.npc('regular', -1, 17.9, Math.PI, { name: 'Le DJ', anim: 'dance', style: 4, y: 0.6, outfit: { top: 0x101010, bottom: 0x1b1b1b, jacket: null, bag: null, legs: 'pants', hat: 0x111111, sleeves: 'short' } });
  for (const x of [-5.6, 3.6]) {
    B.box(x - 0.75, 16.8, x + 0.75, 18.4, 0, 2.7, black, 'obst');
    for (const [y, r] of [[0.55, 0.38], [1.4, 0.38], [2.2, 0.18], [2.45, 0.08]]) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(r, 24), B.mat(0x161616, { roughness: 0.8 }));
      c.position.set(x, y, 16.79); c.rotation.y = Math.PI;
      B.group.add(c);
    }
  }
  L.wall = ledTexture(48, 16);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: L.wall, emissiveIntensity: 1.3, roughness: 0.6 });
  B.plane(-1, 2.95, D - 0.06, 12, 3.6, Math.PI, wallMat);

  // The bar along the right wall.
  B.box(6.6, 3.5, 7.4, 14.5, 0, 1.08, wood, 'obst');
  B.box(6.5, 3.4, 7.5, 14.6, 1.08, 1.14, B.mat(0x101014, { metalness: 0.6, roughness: 0.15 }), null, false);
  B.box(6.58, 3.5, 6.6, 14.5, 0.08, 0.13, new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xff2a9a, emissiveIntensity: 1.4 }), null, false);
  B.box(10.3, 3.5, 11, 14.5, 0, 0.95, black, 'obst');
  const glow = new THREE.MeshStandardMaterial({ color: 0x221a10, emissive: 0xffb36b, emissiveIntensity: 0.6 });
  B.box(10.96, 3.5, 11, 14.5, 1.2, 3.2, glow, null, false);
  const bottles = [], necks = [];
  for (const y of [1.25, 1.9, 2.55]) {
    B.box(10.55, 3.5, 11, 14.5, y - 0.03, y, B.mat(0xe0e0e0, { metalness: 0.2, roughness: 0.1, transparent: true, opacity: 0.5 }), null, false);
    for (let z = 3.7; z < 14.4; z += 0.16 + R() * 0.06) {
      const c = R.pick([0x1b5e20, 0x4a0e1c, 0xc9b037, 0x5d4037, 0x0d47a1, 0xeeeeee, 0x8d6e63, 0xd84315, 0x6a1b9a]);
      const hh = R.range(0.24, 0.32);
      bottles.push({ x: 10.75, y: y + hh / 2, z, sx: 0.04, sy: hh, sz: 0.04, c });
      necks.push({ x: 10.75, y: y + hh + 0.05, z, sx: 0.014, sy: 0.1, sz: 0.014, c });
    }
  }
  inst(B, pastryGeos().cyl, bottles, { rough: 0.12, metal: 0.1, emissive: 0x2a1a0a });
  inst(B, pastryGeos().cyl, necks, { rough: 0.12 });
  const till = B.till({ x: 7.0, z: 9.4, cash: [300, 900] });
  B.box(6.8, 9.25, 7.2, 9.55, 1.14, 1.3, black);
  B.npc('cashier', 8.6, 9.4, -Math.PI / 2, { till, name: 'Le barman', outfit: { top: 0x0d0d0d, bottom: 0x111111, jacket: null, bag: null, legs: 'pants', hat: null, sleeves: 'short', stubble: true } });
  B.npc('regular', 8.6, 5.6, -Math.PI / 2, { name: 'La barmaid', anim: 'work', outfit: { female: true, top: 0x0d0d0d, bottom: 0x111111, jacket: null, bag: null, legs: 'pants', hat: null, sleeves: 'short', hairStyle: 'bun' } });
  for (const z of [5.2, 6.4, 10.8, 12.0, 13.2]) chair(B, 6.05, z, 0x1a1a1a, 0);
  B.npc('customer', 6.05, 6.4, -Math.PI / 2, { sit: true });
  B.npc('customer', 6.05, 12.0, -Math.PI / 2, { sit: true, outfit: { female: true } });
  B.npc('regular', 5.7, 8.1, -Math.PI / 2 - 0.5, { anim: 'talk', name: 'Un fêtard' });
  B.npc('regular', 5.6, 13.9, -Math.PI / 2 + 0.4, { anim: 'talk', name: 'Une fêtarde', outfit: { female: true } });
  for (const z of [6.9, 11.4]) B.act({ x: 5.9, z, r: 1.2, label: 'Commander au bar', act: (s) => menu(s, 'Au bar', 'Le barman se penche : « Qu’est-ce que je te sers ? »', BAR_MENU, 'Le barman') });

  // The VIP corner on the left: a step up, banquettes, a rope.
  B.box(-W / 2, 9.4, -7.6, 18.6, 0, 0.22, B.mat(0x140c12, { roughness: 0.4 }), null, false);
  B.box(-W / 2, 9.8, -10.2, 18.2, 0, 0.62, velvet, 'obst');
  B.box(-W / 2, 9.8, -10.75, 18.2, 0.62, 1.25, velvet, null, false);
  for (const z of [11.6, 16.0]) {
    B.box(-9.6, z - 0.5, -8.7, z + 0.5, 0, 0.45, black, 'obst');
    B.box(-9.65, z - 0.55, -8.65, z + 0.55, 0.45, 0.48, B.mat(0x0f0f12, { metalness: 0.6, roughness: 0.12 }), null, false);
    B.prop(propGroup(B, -9.15, 0.48, z, 0, 0.16, (add) => {
      add(new THREE.CylinderGeometry(0.13, 0.1, 0.24, 16), chrome, 0, 0.12, 0);
      add(new THREE.CylinderGeometry(0.035, 0.04, 0.3, 10), B.mat(0x0b3d1b, { roughness: 0.15 }), 0.02, 0.2, 0.02);
    }), { half: [0.13, 0.16, 0.13], mass: 2.5, name: 'un seau à champagne', color: 0xd8d8de });
  }
  for (const z of [9.8, 18.2]) {
    B.cyl(-7.6, z, 0.035, 0, 0.95, chrome, 'obst', 10);
    B.cyl(-7.6, z, 0.16, 0, 0.03, chrome, null, 16);
  }
  const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(-7.6, 0.9, 9.8), new THREE.Vector3(-7.6, 0.55, 14), new THREE.Vector3(-7.6, 0.9, 18.2)), 16, 0.025, 6), B.mat(0x8b0000, { roughness: 0.7 }));
  B.group.add(rope);
  B.solid(-7.8, 10.0, -7.4, 18.0);
  B.npc('customer', -10.0, 11.0, Math.PI / 2, { sit: true, outfit: { female: true } });
  B.npc('customer', -10.0, 12.3, Math.PI / 2, { sit: true });
  B.npc('customer', -10.0, 16.6, Math.PI / 2, { sit: true });
  B.act({ x: -7.0, z: 14, r: 1.2, label: (s) => (s.flags.vip === s.visit ? 'S’installer au carré VIP' : 'Le carré VIP (une bouteille au bar)'), act: (s) => {
    const g = s.game;
    if (s.flags.vip !== s.visit) { g.hud.toast('Le videur du carré : « Ici c’est table avec bouteille. Voyez au bar. »'); return; }
    s.sitAt(-10.0, 14.2, Math.PI / 2);
    g.cam.drunk = Math.max(g.cam.drunk || 0, 25);
    g.hud.toast('Vous vous enfoncez dans la banquette, une coupe à la main. Le carré vous regarde avec envie.');
  } });

  // Truss, moving heads and their beams, lasers, the mirror ball.
  for (const z of [8, 14]) B.box(-7, z - 0.12, 5, z + 0.12, H - 0.75, H - 0.55, steel, null, false);
  for (const x of [-7, 5]) B.box(x - 0.12, 7.9, x + 0.12, 14.1, H - 0.75, H - 0.55, steel, null, false);
  const coneGeo = new THREE.ConeGeometry(0.9, 4.2, 18, 1, true);
  coneGeo.translate(0, -2.1, 0);
  for (let i = 0; i < 6; i++) {
    const x = -6 + (i % 3) * 5, z = i < 3 ? 8 : 14;
    const head = new THREE.Group();
    head.position.set(x, H - 0.85, z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.28), black);
    head.add(body);
    const mat = new THREE.MeshBasicMaterial({ color: 0xff00aa, transparent: true, opacity: 0.075, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const beam = new THREE.Mesh(coneGeo, mat);
    beam.position.y = -0.15;
    head.add(beam);
    B.group.add(head);
    L.beams.push({ head, mat, ph: i * 1.1 });
  }
  const laserGeo = new THREE.CylinderGeometry(0.008, 0.008, 14, 4, 1, true);
  laserGeo.translate(0, 7, 0);
  for (let i = 0; i < 5; i++) {
    const p = new THREE.Group();
    p.position.set(-1 + (i - 2) * 0.5, 2.0, 16.9);
    const mat = new THREE.MeshBasicMaterial({ color: 0x22ff44, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const m = new THREE.Mesh(laserGeo, mat);
    m.rotation.x = -Math.PI / 2 - 0.12;
    p.add(m);
    B.group.add(p);
    L.lasers.push({ g: p, m, mat, i });
  }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.36, 20, 14), new THREE.MeshStandardMaterial({ color: 0xbfc4cc, metalness: 1, roughness: 0.12, emissive: 0xffffff, emissiveMap: ballFlecks(), emissiveIntensity: 0.8, map: ballFlecks() }));
  ball.position.set(-1, H - 0.95, 11);
  B.group.add(ball);
  B.cyl(-1, 11, 0.01, H - 0.6, H, chrome, null, 6);
  L.ball = ball;
  // Flecks of the ball on the walls and floor: a few small spots turning.
  const fleckGeo = new THREE.CircleGeometry(0.06, 8);
  const fleckMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const im = new THREE.InstancedMesh(fleckGeo, fleckMat, 90);
  im.frustumCulled = false;
  L.flecks = { im, list: Array.from({ length: 90 }, () => ({ a: R() * Math.PI * 2, y: R.range(0.1, 4.6), r: R.range(5, 9.5) })) };
  B.group.add(im);
  // Lights of the room: coloured, thrown about by update().
  B.light(-1, 9, 0xff2a9a, 46);
  B.light(-1, 14, 0x3050ff, 46);
  B.light(8.2, 9, 0xffa860, 28);
  // Where the dancers are.
  const taken = [];
  for (let k = 0, tries = 0; k < 16 && tries < 400; tries++) {
    const x = R.range(x0 + 0.6, x1 - 0.6), z = R.range(z0 + 0.6, z1 - 0.6);
    if (taken.some((t) => dist(t.x, t.z, x, z) < 1.05)) continue;
    taken.push({ x, z });
    k++;
    B.npc('customer', x, z, Math.atan2(-1 - x, 18 - z) + R.range(-0.6, 0.6), { dance: true, outfit: R() < 0.5 ? { female: true, bag: null, shopping: null } : { bag: null, shopping: null } });
  }
}

function deskFront() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#0a0a0a'; x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#ffffff'; x.font = 'bold 30px Impact, Helvetica, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('LIVE · DJ SET', 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let flecksTex = null;
function ballFlecks() {
  if (flecksTex) return flecksTex;
  const R = makeRng(99);
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#202024'; x.fillRect(0, 0, 128, 64);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 8; j++) { const v = 60 + Math.floor(R() * 195); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(i * 8 + 1, j * 8 + 1, 6, 6); }
  flecksTex = new THREE.CanvasTexture(c);
  flecksTex.colorSpace = THREE.SRGBColorSpace;
  return flecksTex;
}

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1), _e = new THREE.Euler(), _c = new THREE.Color();

function update(s, dt, L) {
  const g = s.game, NL = g.nightlife, B = s.current.B;
  const beat = NL.beat, bar = Math.floor(beat / 4), t = s.time;
  const hb = Math.floor(beat), half = Math.floor(beat * 2);
  const k = Math.abs(Math.sin(Math.PI * beat)), kick = Math.pow(1 - (beat - hb), 3);
  const drop = NL.drop; // (0..1, the big moments of the track)
  if (bar !== L.lastBar) { L.lastBar = bar; if (bar % 4 === 0) L.hue = (L.hue + 1 + Math.floor(rand() * 3)) % HUES.length; }
  const H1 = HUES[L.hue], H2 = HUES[(L.hue + 2) % HUES.length];
  // The LED floor: a pattern per bar, a step per beat.
  if (hb !== L.lastBeat && L.floor) {
    L.lastBeat = hb;
    const d = L.floor.image.data, mode = bar % 4;
    for (let j = 0; j < FZ; j++) for (let i = 0; i < FX; i++) {
      let on;
      if (mode === 0) on = (i + j + hb) % 2 === 0;
      else if (mode === 1) on = Math.abs(i - 4.5) + Math.abs(j - 3.5) < ((hb % 4) + 1) * 2 && Math.abs(i - 4.5) + Math.abs(j - 3.5) >= (hb % 4) * 2;
      else if (mode === 2) on = rand() < 0.35;
      else on = (i + hb) % 5 === 0 || (j + hb) % 4 === 0;
      const c = (i + j) % 2 ? H1 : H2, v = on ? 255 : 18;
      const o = (j * FX + i) * 4;
      d[o] = c[0] * v; d[o + 1] = c[1] * v; d[o + 2] = c[2] * v; d[o + 3] = 255;
    }
    L.floor.needsUpdate = true;
  }
  // The LED wall: bars of an equaliser, or a wave, refreshed on half beats.
  if (half !== L.lastHalf && L.wall) {
    L.lastHalf = half;
    const d = L.wall.image.data, w = 48, h = 16, mode = (bar >> 1) % 3;
    for (let i = 0; i < w; i++) {
      const lv = mode === 0 ? Math.floor(h * (0.25 + 0.7 * Math.abs(Math.sin(i * 0.7 + half * 1.3)) * (0.5 + 0.5 * k)))
        : mode === 1 ? Math.floor(h / 2 + Math.sin(i * 0.35 + half * 0.8) * h * 0.4) : 0;
      for (let j = 0; j < h; j++) {
        let on;
        if (mode === 0) on = j < lv;
        else if (mode === 1) on = Math.abs(j - lv) < 2;
        else on = ((i >> 2) + (j >> 2) + half) % 2 === 0;
        const c = mode === 0 && j > 12 ? [1, 1, 1] : j > 7 ? H2 : H1;
        const o = (j * w + i) * 4, v = on ? 255 : 8;
        d[o] = c[0] * v; d[o + 1] = c[1] * v; d[o + 2] = c[2] * v; d[o + 3] = 255;
      }
    }
    L.wall.needsUpdate = true;
  }
  // Moving heads: sweeping, their beams in the bar's colours, harder on drops.
  for (const b of L.beams) {
    const a = t * (0.6 + drop * 0.8) + b.ph;
    b.head.rotation.set(0.55 * Math.sin(a), 0, 0.55 * Math.cos(a * 1.3));
    const c = b.ph % 2.2 < 1.1 ? H1 : H2;
    b.mat.color.setRGB(c[0], c[1], c[2]);
    b.mat.opacity = 0.05 + 0.05 * kick + 0.04 * drop;
  }
  // Lasers: on the drops, fanning out and sweeping.
  for (const l of L.lasers) {
    l.m.visible = drop > 0.3;
    l.g.rotation.y = (l.i - 2) * 0.22 + Math.sin(t * 1.7 + l.i) * 0.35;
    l.g.rotation.x = Math.sin(t * 2.3) * 0.12;
    l.mat.opacity = 0.35 + 0.3 * kick;
  }
  // The mirror ball and its flecks.
  if (L.ball) L.ball.rotation.y += dt * 0.6;
  if (L.flecks) {
    const F = L.flecks, cx = -1, cz = 11;
    F.list.forEach((f, i) => {
      const a = f.a + t * 0.6;
      let x = cx + Math.cos(a) * f.r, z = cz + Math.sin(a) * f.r;
      x = Math.max(-W / 2 + 0.05, Math.min(W / 2 - 0.05, x)); z = Math.max(0.4, Math.min(D - 0.05, z));
      const onWall = Math.abs(x) >= W / 2 - 0.06 || z >= D - 0.06;
      const y = onWall ? f.y : 0.06;
      _e.set(onWall ? 0 : -Math.PI / 2, onWall ? (Math.abs(x) >= W / 2 - 0.06 ? -Math.sign(x) * Math.PI / 2 : Math.PI) : 0, 0);
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), _s);
      F.im.setMatrixAt(i, _m);
    });
    F.im.instanceMatrix.needsUpdate = true;
  }
  // The room's lights: the bar's colours, thrown on the kick.
  const pool = s.lightPool;
  if (!B.lightsOff) {
    const strobe = drop > 0.6 && half % 2 === 0 ? 1 : 0;
    for (let i = 0; i < 2; i++) {
      const c = i ? H2 : H1;
      pool[i].color.setRGB(c[0], c[1], c[2]);
      pool[i].intensity = 46 * 0.3 * (0.45 + 0.75 * kick + strobe * 0.8);
    }
  }
  if (L.neon) L.neon.emissive.setRGB(H1[0], H1[1], H1[2]);
  // The dancers on the beat; those near the player dancing turn to him.
  const pl = g.player, dancing = pl.busy && pl.busyAnim === 'dance';
  for (const n of s.npcs) {
    const h = n.ped.h;
    if (n.state === 'dance' || n.anim === 'dance') h.danceBeat = beat + (h.danceOff || 0);
    if (n.state === 'dance') {
      const near = dancing && dist(n.ped.x, n.ped.z, pl.x, pl.z) < (NL.hype > 6 ? 4.5 : 2.6);
      n.face = near ? { x: pl.x, z: pl.z } : null;
      if (NL.hype > 10 && near) h.danceStyle = 1;
    }
  }
  if (dancing) pl.h.danceBeat = beat;
  void consume;
}

export const CLUB = club();
