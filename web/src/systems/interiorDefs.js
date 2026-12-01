// The shops around Place Bellecour, fitted out inside: layout (local metres,
// x across, z from the door inwards), staff, customers and everything the
// player can do with E. The street positions are the nearest facades to the
// real shops around Bellecour and rue de la République.

import * as THREE from 'three';
import { PLAYER_OUTFIT, Humanoid } from '../entities/humanoid.js';
import { tileTexture, woodTexture, menuBoardTexture, posterTexture, signTexture, tex } from '../world/brands.js';
import { makeRng, rand, formatMoney, dist } from '../util.js';

// ---- Shared furniture ------------------------------------------------------
function table(B, x, z, top = 0xd8d2c8, leg = 0x333333, w = 1, d = 1) {
  B.box(x + 0.05, z + 0.05, x + w - 0.05, z + d - 0.05, 0.73, 0.77, B.mat(top, { roughness: 0.4 }), 'obst');
  B.box(x + 0.07, z + 0.07, x + w - 0.07, z + d - 0.07, 0.7, 0.73, B.mat(leg, { metalness: 0.5, roughness: 0.4 }), null, false);
  const legM = B.mat(leg, { metalness: 0.5 });
  const posts = w >= 2 ? [x + w * 0.25, x + w * 0.75] : [x + w / 2];
  for (const px of posts) {
    B.cyl(px, z + d / 2, 0.04, 0, 0.7, legM, null, 10);
    B.cyl(px, z + d / 2, 0.24, 0, 0.025, legM, null, 20);
  }
}

// back: +1 the backrest is on the +z side, -1 on the -z side, 0 a stool.
// Chairs are loose: push them, knock them over, throw them, sit on them.
function chair(B, x, z, color = 0x6d4c41, back = 0) {
  const m = B.mat(color, { roughness: 0.55 }), legM = B.mat(0x333333, { metalness: 0.5 });
  const hy = back ? 0.45 : 0.235;
  const g = new THREE.Group();
  const add = (w, h, d, px, py, pz, mat) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); b.position.set(px, py - hy, pz); g.add(b); };
  add(0.44, 0.05, 0.44, 0, 0.445, 0, m);
  for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) add(0.036, 0.42, 0.036, dx, 0.21, dz, legM);
  if (back) {
    add(0.4, 0.28, 0.05, 0, 0.76, -0.2, m);
    for (const dx of [-0.18, 0.18]) add(0.036, 0.15, 0.036, dx, 0.545, -0.2, legM);
  }
  g.position.set(x, hy, z);
  if (back > 0) g.rotation.y = Math.PI;
  const up = new THREE.Vector3();
  return B.prop(g, { half: [0.22, hy, 0.22], mass: 5, name: back ? 'une chaise' : 'un tabouret', color, data: { stool: !back },
    use: {
      label: (ps, p) => (up.set(0, 1, 0).applyQuaternion(p.obj.quaternion).y < 0.8 ? 'Relever la chaise' : 'S’asseoir'),
      act: (sys, p) => {
        if (up.set(0, 1, 0).applyQuaternion(p.obj.quaternion).y < 0.8) {
          const e = new THREE.Euler().setFromQuaternion(p.obj.quaternion, 'YXZ');
          p.obj.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), e.y);
          p.obj.position.y = p.half.y;
          p.awake = false;
          sys.game.hud.toast('Chaise relevée. Le manager apprécie.');
        } else sys.sitOn(p);
      },
    } });
}

// Things left on tables: each is a loose object (origin at its centre).
function propGroup(B, x, y, z, rot, hy, build) {
  const g = new THREE.Group();
  const add = (geo, mat, px, py, pz, rx = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(px, py - hy, pz);
    m.rotation.x = rx;
    g.add(m);
    return m;
  };
  build(add);
  g.position.set(x, y + hy, z);
  g.rotation.y = rot;
  return g;
}

const SCREENS = [
  'Un mail : « Votre colis est bloqué à Vénissieux, payez 1,99 € ». Arnaque.',
  'Un tableur intitulé « budget pralines 2027 ».',
  'Une vidéo de chats. Vous en regardez trois.',
  'Le site de l’OL : défaite 2-1. Le propriétaire soupire à côté.',
  'Un CV : « Maîtrise avancée de PowerPoint ».',
  'Une carte des traboules du Vieux Lyon, très annotée.',
  'Un forum : « Comment rendre une praline encore plus rose ? »',
];

function mcdoTray(B, x, z, rot = 0) {
  const fries = [];
  const g = propGroup(B, x, 0.77, z, rot, 0.06, (add) => {
    add(new THREE.BoxGeometry(0.46, 0.02, 0.34), B.mat(0xa31515, { roughness: 0.45 }), 0, 0.01, 0);
    add(new THREE.BoxGeometry(0.4, 0.003, 0.28), B.mat(0xf3ead2, { roughness: 0.9 }), 0, 0.022, 0);
    fries.push(add(new THREE.BoxGeometry(0.085, 0.1, 0.045), B.mat(0xda291c), 0.05, 0.075, -0.07));
    for (let k = 0; k < 7; k++) fries.push(add(new THREE.BoxGeometry(0.009, 0.07, 0.009), B.mat(0xf2c14e), 0.05 + (k - 3) * 0.011, 0.14 + (k % 3) * 0.008, -0.07 + (k % 2) * 0.01));
    add(new THREE.BoxGeometry(0.12, 0.065, 0.12), B.mat(0xf3e9d2), 0.11, 0.055, 0.07);
    add(new THREE.BoxGeometry(0.06, 0.004, 0.08), B.mat(0xfafafa), -0.09, 0.025, 0.09);
  });
  B.prop(g, { half: [0.23, 0.06, 0.17], mass: 0.8, name: 'le plateau', color: 0xa31515,
    use: { label: 'Finir les frites de quelqu’un', cond: (ps, p) => !p.data.eaten, act: (sys, p) => {
      p.data.eaten = true;
      for (const f of fries) f.visible = false;
      sys.doAction('Miam, des frites froides…', 1.6, () => sys.heal(8, 'Frites froides avalées (+8 santé).'), { sound: () => sys.game.audio.gulp() });
    } } });
  // The soda next to it.
  const cx = x + Math.cos(rot) * -0.33, cz = z - Math.sin(rot) * -0.33;
  const cup = propGroup(B, cx, 0.77, cz, 0, 0.11, (add) => {
    add(new THREE.CylinderGeometry(0.045, 0.034, 0.16, 14), B.mat(0xfafafa), 0, 0.08, 0);
    add(new THREE.CylinderGeometry(0.046, 0.046, 0.035, 14), B.mat(0xda291c), 0, 0.11, 0);
    add(new THREE.CylinderGeometry(0.047, 0.047, 0.012, 14), B.mat(0xffffff, { roughness: 0.3 }), 0, 0.166, 0);
    add(new THREE.CylinderGeometry(0.004, 0.004, 0.12, 6), B.mat(0xffc72c), 0.01, 0.21, 0);
  });
  B.prop(cup, { half: [0.047, 0.11, 0.047], mass: 0.3, name: 'le gobelet', color: 0xda291c,
    use: { label: 'Finir le soda', cond: (ps, p) => !p.data.empty, act: (sys, p) => {
      p.data.empty = true;
      sys.doAction('Slurp…', 1.2, () => { sys.game.player.stamina = 1; sys.game.hud.toast('Soda fini : endurance au maximum.'); }, { sound: () => sys.game.audio.gulp() });
    } } });
}

function coffeeCup(B, x, z, y = 0.77) {
  const g = propGroup(B, x, y, z, 0, 0.08, (add) => {
    add(new THREE.CylinderGeometry(0.042, 0.032, 0.15, 16), B.mat(0xfafafa, { roughness: 0.5 }), 0, 0.075, 0);
    add(new THREE.CylinderGeometry(0.043, 0.04, 0.05, 16), B.mat(0x8d6e4f, { roughness: 0.9 }), 0, 0.08, 0);
    add(new THREE.CylinderGeometry(0.044, 0.044, 0.014, 16), B.mat(0xfafafa, { roughness: 0.3 }), 0, 0.157, 0);
    add(new THREE.CylinderGeometry(0.017, 0.017, 0.003, 12), B.mat(0x00704a), 0, 0.11, 0.043, Math.PI / 2);
  });
  B.prop(g, { half: [0.044, 0.08, 0.044], mass: 0.3, name: 'un gobelet de café', color: 0x8d6e4f,
    use: { label: 'Boire le café de quelqu’un', cond: (ps, p) => !p.data.empty, act: (sys, p) => {
      p.data.empty = true;
      sys.doAction('Gloups…', 1.2, () => { sys.heal(5, 'Café encore chaud (+5 santé).'); sys.game.player.stamina = 1; }, { sound: () => sys.game.audio.gulp() });
    } } });
}

function laptop(B, x, z, rot = 0, y = 0.77) {
  const alu = B.mat(0xb8bcc0, { metalness: 0.7, roughness: 0.3 });
  const g = propGroup(B, x, y, z, rot, 0.11, (add) => {
    add(new THREE.BoxGeometry(0.33, 0.014, 0.23), alu, 0, 0.007, 0);
    const lid = add(new THREE.BoxGeometry(0.33, 0.22, 0.008), alu, 0, 0.115, 0.125, -0.28);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.19), B.mat(0x9fc3e8, { emissive: 0x6d93c0, emissiveIntensity: 0.9, roughness: 0.2 }));
    scr.position.set(0, 0, -0.005);
    scr.rotation.y = Math.PI;
    lid.add(scr);
  });
  B.prop(g, { half: [0.165, 0.11, 0.13], mass: 1.5, name: 'un ordinateur portable', color: 0xb8bcc0, data: { hp: 12 },
    use: { label: 'Jeter un œil à l’écran', act: (sys) => sys.game.hud.toast(SCREENS[Math.floor(rand() * SCREENS.length)]) } });
}

// A T-shirt silhouette, shoulders at y = 0, hanging down; long = coat.
let SHIRT = null;
function shirtGeos() {
  if (SHIRT) return SHIRT;
  const s = new THREE.Shape();
  s.moveTo(-0.08, 0); s.lineTo(-0.2, -0.03); s.lineTo(-0.29, -0.13); s.lineTo(-0.25, -0.24); s.lineTo(-0.19, -0.2);
  s.lineTo(-0.19, -0.66); s.lineTo(0.19, -0.66); s.lineTo(0.19, -0.2); s.lineTo(0.25, -0.24); s.lineTo(0.29, -0.13);
  s.lineTo(0.2, -0.03); s.lineTo(0.08, 0); s.quadraticCurveTo(0, -0.07, -0.08, 0);
  const opts = { depth: 0.02, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 1, curveSegments: 4 };
  const shirt = new THREE.ExtrudeGeometry(s, opts);
  shirt.translate(0, 0, -0.01);
  const coat = shirt.clone();
  coat.scale(1, 1.45, 1.3);
  const hanger = new THREE.TorusGeometry(0.2, 0.008, 4, 12, Math.PI * 0.8);
  hanger.rotateZ(Math.PI * 0.1);
  hanger.scale(1, 0.35, 1);
  SHIRT = { shirt, coat, hanger };
  return SHIRT;
}

function hangGarment(B, x, y, z, rotY, color, long = false) {
  const G = shirtGeos();
  const m = new THREE.Mesh(long ? G.coat : G.shirt, B.mat(color, { roughness: 0.85 }));
  m.position.set(x, y, z);
  m.rotation.y = rotY;
  m.castShadow = true;
  B.group.add(m);
  const h = new THREE.Mesh(G.hanger, B.mat(0x5d4037, { roughness: 0.5 }));
  h.position.set(x, y + 0.01, z);
  h.rotation.y = rotY;
  B.group.add(h);
}

// Shop mannequin: a faceless figure in the shop's clothes.
function mannequin(B, x, z, heading, outfit) {
  const h = new Humanoid({ skin: 0xe9e6e1, hair: 0xe9e6e1, hairStyle: 'bald', shoes: 0xdcdcdc, hat: null, mannequin: true, legs: 'pants', sleeves: 'long', ...outfit });
  h.animate(0.016, 0, 'idle');
  h.root.position.set(x, 0.12, z);
  h.root.rotation.y = heading;
  h.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  B.group.add(h.root);
  return h;
}

// A table with two chairs and two seats for customers.
function dining(B, x, z, top, chairCol) {
  table(B, x, z, top);
  chair(B, x + 0.5, z - 0.35, chairCol, -1);
  chair(B, x + 0.5, z + 1.35, chairCol, 1);
  B.seat(x + 0.5, z - 0.35, 0);
  B.seat(x + 0.5, z + 1.35, Math.PI);
}

const PRODUCT_NAMES = { appart1: 'un livre', appart2: 'un livre', bouchon: 'une bouteille', fnac: 'un livre', monoprix: 'un produit', hm: 'un vêtement', tourisme: 'une brochure', mcdo: 'une boîte', starbucks: 'un paquet de café', boulange: 'un pot de confiture', pharmacie: 'une boîte de médicaments', tabac: 'un paquet de chewing-gums', fitness: 'une barre protéinée', loft: 'un livre', haussmann: 'un livre ancien', studio: 'un manuel de droit' };

// Shelving with products (instanced coloured boxes; knocked off one by one).
function shelf(B, x0, z0, x1, z1, h, palette, seed = 1, frame = 0xf0f0f0) {
  B.box(x0 + 0.05, z0 + 0.05, x1 - 0.05, z1 - 0.05, 0, 0.12, B.mat(0x888888), 'obst');
  const rng = makeRng(seed);
  const alongX = x1 - x0 >= z1 - z0;
  const len = alongX ? x1 - x0 : z1 - z0;
  B.box(alongX ? x0 : (x0 + x1) / 2 - 0.04, alongX ? (z0 + z1) / 2 - 0.04 : z0, alongX ? x1 : (x0 + x1) / 2 + 0.04, alongX ? (z0 + z1) / 2 + 0.04 : z1, 0, h, B.mat(frame));
  const levels = Math.floor(h / 0.45);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const n = Math.ceil(len / 0.3) * levels * 2;
  const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), n);
  const m = new THREE.Matrix4(), c = new THREE.Color();
  let k = 0;
  for (let lv = 0; lv < levels; lv++) {
    const y = 0.15 + lv * 0.45;
    B.box(alongX ? x0 : x0 + 0.05, alongX ? z0 + 0.05 : z0, alongX ? x1 : x1 - 0.05, alongX ? z1 - 0.05 : z1, y - 0.03, y, B.mat(frame), null, false);
    for (const side of [-1, 1]) {
      for (let a = 0.15; a < len - 0.1 && k < n; a += 0.28 + rng() * 0.08) {
        const hh = 0.18 + rng() * 0.2, ww = 0.15 + rng() * 0.1;
        const px = alongX ? x0 + a : (x0 + x1) / 2 + side * 0.25;
        const pz = alongX ? (z0 + z1) / 2 + side * 0.25 : z0 + a;
        m.makeScale(ww, hh, 0.22);
        m.setPosition(px, y + hh / 2, pz);
        im.setMatrixAt(k, m);
        im.setColorAt(k, c.set(palette[Math.floor(rng() * palette.length)]).offsetHSL(0, 0, (rng() - 0.5) * 0.15));
        B.products.push({ im, i: k++, x: px, y: y + hh / 2, z: pz, w: ww, h: hh, d: 0.22, color: c.getHex(), name: PRODUCT_NAMES[B.def.id] || 'un article', fragile: !!B.def.fragileProducts });
      }
    }
  }
  im.count = k;
  im.castShadow = true;
  B.group.add(im);
}

// Toilets: a locked door (code on the receipt), stalls, sinks, a dryer.
// zone: {x0, x1, z0, z1} interior cells; door: {z (wall row), x0, x1}.
function toilets(B, zone, door, opts = {}) {
  const tiles = new THREE.MeshStandardMaterial({ map: tileTexture('#f4f4f4', '#e3e6ea', 6), roughness: 0.3 });
  const wall = B.mat(opts.wall || 0xe9ecef);
  B.wallX(door.z, zone.x0, zone.x1, wall, [[door.x0, door.x1]]);
  // The door itself (locked until opened).
  const panel = B.box(door.x0 + 0.05, door.z + 0.42, door.x1 - 0.05, door.z + 0.58, 0, 2.45, B.mat(opts.doorColor || 0x6d4c41), null);
  B.solid(door.x0, door.z, door.x1, door.z + 1, 'wall');
  const sign = B.plane((door.x0 + door.x1) / 2, 2.0, door.z + 0.35, 0.5, 0.5, Math.PI, new THREE.MeshStandardMaterial({ map: signLabel('WC') }));
  sign.rotation.y = Math.PI;
  const state = { open: false };
  B.act({
    x: (door.x0 + door.x1) / 2, z: door.z - 0.7, r: 1.4,
    cond: () => !state.open,
    label: (s) => (s.flags.receipt ? 'Toilettes : taper le code du ticket' : 'Toilettes (code sur le ticket) : forcer la porte'),
    act: (s) => {
      const openIt = () => { state.open = true; panel.visible = false; B.open(door.x0, door.z, door.x1, door.z + 1); };
      if (s.flags.receipt) { s.game.audio.beep(); s.game.hud.toast(`Code ${opts.code || '4521'} : la porte s’ouvre.`); openIt(); return; }
      s.doAction('Vous forcez la porte des toilettes…', 2, () => {
        openIt();
        s.game.audio.punch();
        s.game.hud.toast(`${opts.staff || 'Un employé'} : « Hé ! Les toilettes, c’est pour les clients ! »`);
      }, { anim: 'punch' });
    },
  });
  // Floor tiles.
  const f = new THREE.Mesh(new THREE.PlaneGeometry(zone.x1 - zone.x0, zone.z1 - zone.z0), tiles);
  f.rotation.x = -Math.PI / 2;
  f.position.set((zone.x0 + zone.x1) / 2, 0.006, (zone.z0 + zone.z1) / 2);
  B.group.add(f);
  // Stalls along the back wall.
  const porcelain = B.mat(0xffffff, { roughness: 0.2 });
  const stalls = opts.stalls || [];
  stalls.forEach((st, i) => {
    if (st.wall !== undefined) B.wallZ(st.wall, zone.z1 - 3, zone.z1, B.mat(0x8d99a6), [], 2.2);
    B.box(st.x - 0.25, zone.z1 - 0.75, st.x + 0.25, zone.z1 - 0.05, 0, 0.42, porcelain);
    B.box(st.x - 0.3, zone.z1 - 0.3, st.x + 0.3, zone.z1 - 0.05, 0.42, 0.85, porcelain);
    B.act({
      x: st.x, z: zone.z1 - 1.3, r: 1.1, label: 'Utiliser les toilettes',
      act: (s) => {
        const pl = s.game.player;
        pl.x = B.ox + st.x; pl.z = B.oz + zone.z1 - 0.9;
        s.flags.washed = false;
        s.doAction('Occupé…', 4, () => {
          s.game.audio.flush();
          const roll = rand();
          if (roll < 0.2) s.game.hud.toast('Plus de papier toilette… Vous improvisez. (+5 santé)');
          else s.game.hud.toast('Ahhh… ça va beaucoup mieux. (+10 santé)');
          s.heal(roll < 0.2 ? 5 : 10);
        }, { anim: 'sit', heading: Math.PI, tick: (dt, k) => { if (k > 0.5 && !s._farted && rand() < 0.02) { s._farted = true; s.game.audio.fart(); } }, sound: () => { s._farted = false; } });
      },
    });
  });
  // Sinks and mirror on a side wall.
  const sx = opts.sinkWall === 'east' ? zone.x1 - 0.6 : zone.x0 + 0.6;
  for (let i = 0; i < (opts.sinks || 2); i++) {
    const z = zone.z0 + 0.8 + i * 1.2;
    B.box(sx - 0.3, z - 0.35, sx + 0.3, z + 0.35, 0.8, 0.95, porcelain);
    B.solid(Math.floor(sx), Math.floor(z), Math.floor(sx) + 1, Math.floor(z) + 1, 'obst');
  }
  const mirror = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1), new THREE.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 1, roughness: 0.02 }));
  mirror.position.set(opts.sinkWall === 'east' ? zone.x1 - 0.02 : zone.x0 + 0.02, 1.7, zone.z0 + 1.4);
  mirror.rotation.y = opts.sinkWall === 'east' ? -Math.PI / 2 : Math.PI / 2;
  B.group.add(mirror);
  const ax = opts.sinkWall === 'east' ? zone.x1 - 1.6 : zone.x0 + 1.6;
  B.act({
    x: ax, z: zone.z0 + 1.2, r: 1.2, label: 'Se laver les mains',
    act: (s) => s.doAction('Savon, eau tiède…', 2, () => { s.flags.washed = true; s.game.hud.toast('Mains propres. Votre mère serait fière.'); }, { heading: opts.sinkWall === 'east' ? Math.PI / 2 : -Math.PI / 2, sound: () => s.game.audio.noiseBurst(2, 2500, 0.08) }),
  });
  B.box(sx - 0.15, zone.z0 + 3.0, sx + 0.15, zone.z0 + 3.4, 1.3, 1.6, B.mat(0xb0bec5, { metalness: 0.8, roughness: 0.3 }));
  B.act({
    x: ax, z: zone.z0 + 3.2, r: 1.0, label: 'Sèche-mains',
    act: (s) => s.doAction('VRRRRRRRR…', 2.5, () => s.game.hud.toast('Mains sèches (enfin, presque).'), { sound: () => s.game.audio.dryer() }),
  });
  return state;
}

function signLabel(text, bg = '#263238', fg = '#fff') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = fg; ctx.font = 'bold 56px Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 68);
  return tex(c);
}

function screen(B, x, y, z, w, h, rotY, draw) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = Math.round((256 * h) / w);
  draw(c.getContext('2d'), c.width, c.height);
  const t = tex(c);
  const m = B.plane(x, y, z, w, h, rotY, new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.9 }));
  return m;
}

// Buy-or-steal menu for an item on display.
function productMenu(s, item, onBuy) {
  const g = s.game;
  g.hud.shop(item.name, item.desc || 'En rayon.', [
    { label: `Acheter`, price: item.price, action: () => { const ok = s.buy(item.price, () => (onBuy ? onBuy() : g.hud.toast(`${item.name} acheté.`)))(); if (ok) g.hud.closeShop(); return ok; } },
    { label: 'Le glisser dans votre poche (vol)', price: 0, action: () => { g.hud.closeShop(); s.steal({ name: item.name, value: item.price }); return true; } },
  ]);
}

const STAFF = {
  mcdo: { sleeves: 'short', jacket: null, bag: null, legs: 'pants', top: 0x2b2b2b, bottom: 0x1a1a1a, hat: 0xda291c },
  manager: { jacket: 0x22252b, bag: null, legs: 'pants', top: 0xf5f5f5, bottom: 0x1a1a1a, hat: null },
  starbucks: { jacket: null, bag: null, legs: 'pants', top: 0x00704a, bottom: 0x222222, hat: null },
  fnac: { jacket: null, bag: null, legs: 'pants', top: 0x1a1a1a, bottom: 0x2a2a2a, hat: null },
  hm: { jacket: null, bag: null, legs: 'pants', top: 0x111111, bottom: 0x222222, hat: null },
  monoprix: { jacket: null, bag: null, legs: 'pants', top: 0xe2001a, bottom: 0x222222, hat: null },
  guard: { hairStyle: 'buzz', jacket: null, bag: null, legs: 'pants', top: 0x0d0d0d, bottom: 0x0d0d0d, hat: null, shoes: 0x111111 },
  tourisme: { jacket: null, bag: null, legs: 'pants', top: 0xd6001c, bottom: 0x263238, hat: null },
};

export const UNIFORM_MCDO = { skin: 0xe8b996, hair: 0x2b1d14, top: 0x2b2b2b, bottom: 0x1a1a1a, shoes: 0x111111, hat: 0xda291c, sleeves: 'short', legs: 'pants' };

export const OUTFITS = [
  { id: 'nicolito', label: 'Votre sweat rose (gratuit)', price: 0, outfit: PLAYER_OUTFIT },
  { id: 'jean', label: 'Veste en jean et chino beige', price: 40, outfit: { ...PLAYER_OUTFIT, hood: false, top: 0xf0ede6, jacket: 0x4a6a96, bottom: 0xc8b48a, shoes: 0x6d4c41 } },
  { id: 'costume', label: 'Costume noir, très « affaires »', price: 90, outfit: { ...PLAYER_OUTFIT, hood: false, top: 0xf4f4f4, jacket: 0x1b1b22, bottom: 0x1b1b22, shoes: 0x111111 } },
  { id: 'jogging', label: 'Survêtement gris', price: 30, outfit: { ...PLAYER_OUTFIT, top: 0x8a8f95, bottom: 0x8a8f95 } },
  { id: 'doudoune', label: 'Doudoune jaune et bonnet', price: 60, outfit: { ...PLAYER_OUTFIT, hood: false, top: 0x222831, jacket: 0xf2c200, bottom: 0x222831, hat: 0x222831 } },
  { id: 'hawai', label: 'Chemise hawaïenne', price: 25, outfit: { ...PLAYER_OUTFIT, hood: false, sleeves: 'short', top: 0x00a3a3, bottom: 0xe8e0cf, legs: 'shorts' } },
];

// Hints from the Wi-Fi, the guide book, the tourist office: the nearest
// hidden pralines are marked on the minimap.
function revealPralines(s, n, source) {
  const g = s.game, door = s.current.door;
  const left = g.pickups.pralines.filter((p) => p.active && !g.pickups.hints.includes(p));
  left.sort((a, b) => dist(a.x, a.z, door.x, door.z) - dist(b.x, b.z, door.x, door.z));
  const pick = left.slice(0, n);
  if (!pick.length) { g.hud.toast(`${source} : plus aucune praline à révéler !`); return; }
  g.pickups.hints.push(...pick);
  const p = pick[0];
  const d = Math.round(dist(p.x, p.z, door.x, door.z));
  const a = Math.atan2(p.x - door.x, -(p.z - door.z));
  const dirs = ['au nord', 'au nord-est', 'à l’est', 'au sud-est', 'au sud', 'au sud-ouest', 'à l’ouest', 'au nord-ouest'];
  const dir = dirs[Math.round(((a + Math.PI * 2) % (Math.PI * 2)) / (Math.PI / 4)) % 8];
  g.hud.toast(`${source} : ${pick.length} praline(s) cachée(s) marquée(s) sur la minicarte, la plus proche à ~${d} m ${dir}.`);
}

function orderSystem(s, dt) {
  for (const o of s.orders) {
    if (!o.ready && s.game.time >= o.readyAt) {
      o.ready = true;
      s.game.audio.chime();
      s.game.hud.toast(o.call || `Commande n°${o.n} prête au comptoir de retrait !`);
    }
  }
  void dt;
}

// ============================================================================
export const INTERIORS = [
  // ---- McDonald's (north side of Bellecour, near rue de la République) -----
  {
    id: 'mcdo', brand: 'mcdo', size: [22, 20], height: 4.2,
    street: { x: -30, z: 276, width: 9 },
    welcome: 'McDonald’s Bellecour : commandez à la borne, et pas de bêtises.',
    build(B) {
      B.shell({ floor: tileTexture('#d6d1c8', '#c4beb3', 8), floorTile: 4, wall: 0xf3efe7, frame: 0x27251f,
        sideWallMat: new THREE.MeshStandardMaterial({ map: (() => { const t = woodTexture('#9c6b3f'); t.repeat.set(6, 2); return t; })(), roughness: 0.7 }) });
      const red = B.mat(0xda291c, { roughness: 0.5 }), steel = B.mat(0xb7bcc0, { metalness: 0.8, roughness: 0.35 });
      // Dining room.
      for (const x of [-4, 3, 7]) for (const z of [3, 6]) dining(B, x, z, 0xe9e2d0, 0xda291c);
      dining(B, -4, 8, 0xe9e2d0, 0xffc72c);
      for (const [x, z, r] of [[3.6, 3.5, 0.2], [7.4, 6.5, 2.9], [-3.4, 8.5, -0.3], [-3.4, 3.5, 3.3]]) mcdoTray(B, x, z, r);
      // A long bench along the west wall... with tables.
      for (const z of [2, 4, 6]) {
        table(B, -10, z, 0xe9e2d0);
        B.box(-10.95, z, -10.55, z + 1, 0.42, 0.5, B.mat(0xffc72c));
        B.box(-11, z, -10.94, z + 1, 0.5, 1.05, B.mat(0xe0a800));
        B.seat(-10.6, z + 0.5, Math.PI / 2);
      }
      mcdoTray(B, -9.45, 4.5, Math.PI / 2);
      // Front counter with tills, pickup counter, menu boards.
      B.box(-5, 12, 5, 13, 0, 1.05, red, 'obst');
      B.box(-5.05, 11.95, 5.05, 13.05, 1.05, 1.1, steel);
      B.box(7, 12, 10, 13, 0, 1.05, red, 'obst');
      B.box(6.95, 11.95, 10.05, 13.05, 1.05, 1.1, steel);
      B.solid(10, 12, 11, 13, 'wall');
      B.box(10, 12, 11, 13, 0, 1.1, red);
      for (const x of [-3.5, -0.5, 2.5]) B.box(x - 0.25, 12.3, x + 0.25, 12.5, 1.1, 1.45, B.mat(0x222222));
      const board = menuBoardTexture([['Big Mac', '5,90 €', '#c8802e'], ['Best Of', '9,90 €', '#d79a3c'], ['McFlurry', '3,90 €', '#f2efe6'], ['Nuggets', '6,20 €', '#d9a441']]);
      B.plane(-0.5, 3.35, 13.2, 8.5, 1.3, Math.PI, new THREE.MeshStandardMaterial({ map: board, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.9 }));
      screen(B, 8.5, 2.7, 13.05, 2.4, 0.8, Math.PI, (ctx, w, h) => {
        ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffc72c'; ctx.font = 'bold 22px sans-serif'; ctx.fillText('PRÊT', 12, 26);
        ctx.fillStyle = '#fff'; ctx.font = 'bold 26px sans-serif'; ctx.fillText('118   142   167', 12, 62);
      });
      // Order kiosks along the east wall.
      for (const z of [7, 9]) {
        B.box(10.3, z + 0.25, 10.8, z + 0.75, 0, 1.9, B.mat(0x1a1a1a), 'obst');
        screen(B, 10.28, 1.35, z + 0.5, 0.42, 0.7, -Math.PI / 2, (ctx, w, h) => {
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#da291c'; ctx.fillRect(0, 0, w, h * 0.18);
          ctx.fillStyle = '#ffc72c'; ctx.font = 'bold 60px sans-serif'; ctx.fillText('M', w / 2 - 22, h * 0.17);
          for (let k = 0; k < 6; k++) { ctx.fillStyle = ['#c8802e', '#d9a441', '#f2efe6'][k % 3]; ctx.fillRect(20 + (k % 2) * 120, 110 + Math.floor(k / 2) * 110, 100, 90); }
        });
        B.act({ x: 9.4, z: z + 0.5, r: 1.1, label: 'Commander à la borne', act: (s) => mcdoMenu(s) });
      }
      // Drinks fountain.
      B.box(10.2, 4, 10.9, 5, 0, 1.6, B.mat(0x37474f, { metalness: 0.5 }), 'obst');
      B.box(10.15, 4.1, 10.2, 4.9, 0.9, 1.4, B.mat(0xda291c, { emissive: 0xda291c, emissiveIntensity: 0.4 }));
      B.act({ x: 9.4, z: 4.5, r: 1.1, label: (s) => (s.flags.receipt ? 'Remplir votre gobelet' : 'Fontaine à soda (gobelet avec un menu)'), act: (s) => {
        if (!s.flags.receipt) { s.game.hud.toast('Il faut un gobelet : commandez un menu à la borne.'); return; }
        s.doAction('Glou glou glou…', 2, () => { s.game.player.stamina = 1; s.game.audio.gulp(); s.game.hud.toast('Soda bien frais : endurance au maximum.'); }, { heading: Math.PI / 2, sound: () => s.game.audio.noiseBurst(2, 600, 0.12) });
      } });
      B.act({ x: 8.5, z: 11.3, r: 1.3, cond: (s) => s.orders.some((o) => o.ready && o.shop === 'mcdo'), label: (s) => `Récupérer la commande n°${s.orders.find((o) => o.ready && o.shop === 'mcdo').n}`, act: (s) => {
        const o = s.orders.find((q) => q.ready && q.shop === 'mcdo');
        s.orders.splice(s.orders.indexOf(o), 1);
        s.doAction(`Vous mangez : ${o.name}…`, 3.5, () => { s.heal(o.heal, `${o.name} avalé (+${o.heal} santé).${o.toy ? ' Le jouet du Happy Meal : une praline en plastique !' : ''}`); }, { sound: () => s.game.audio.gulp() });
      } });
      // Kitchen (behind the counter).
      B.box(-5, 19, -2, 20, 0, 0.95, steel, 'obst');
      B.box(-4.9, 19.1, -2.1, 19.9, 0.95, 0.98, B.mat(0x2a2a2a, { metalness: 0.6, roughness: 0.6 }));
      B.box(-1, 19, 1, 20, 0, 1.2, steel, 'obst');
      B.box(2, 19, 4, 20, 0, 0.95, steel, 'obst');
      B.box(2.1, 19.1, 3.9, 19.9, 0.7, 0.92, B.mat(0xd4a017, { emissive: 0x6a4a00, emissiveIntensity: 0.3 }));
      B.box(-3, 15, 2, 16, 0, 0.95, steel, 'obst');
      B.box(8, 19, 10, 20, 0, 2.0, B.mat(0x607d8b, { metalness: 0.6 }), 'obst');
      B.plane(-0.5, 2.4, 19.95, 5, 0.6, Math.PI, new THREE.MeshStandardMaterial({ map: signTex('CUISINE — PERSONNEL UNIQUEMENT', '#da291c'), emissive: 0x222222 }));
      // Toilets in the north-west corner.
      toilets(B, { x0: -11, x1: -6, z0: 11, z1: 20 }, { z: 10, x0: -10, x1: -8 }, { stalls: [{ x: -10 }, { x: -7, wall: -9 }], staff: 'Le manager', code: '4521' });
      B.wallZ(-6, 10, 20, B.mat(0xf3efe7));
      // Staff and customers.
      const t1 = B.till({ x: -3.5, z: 11.3, cash: [300, 700] });
      const t2 = B.till({ x: -0.5, z: 11.3, cash: [250, 600] });
      B.npc('cashier', -3.5, 13.6, Math.PI, { outfit: STAFF.mcdo, till: t1, name: 'Kevin, l’équipier' });
      B.npc('cashier', -0.5, 13.6, Math.PI, { outfit: STAFF.mcdo, till: t2, name: 'Inès, l’équipière' });
      B.npc('cook', 4.8, 18.3, 0, { outfit: STAFF.mcdo, anim: 'work', name: 'le cuisinier' });
      B.npc('manager', 6, 16, -Math.PI / 2, { outfit: STAFF.manager, name: 'Le manager' });
      B.npc('customer', 3.5, 2.65, 0, { sit: true });
      B.npc('customer', 7.5, 7.35, Math.PI, { sit: true });
      B.npc('customer', -10.6, 4.5, Math.PI / 2, { sit: true });
      B.npc('customer', 9.3, 9.5, Math.PI / 2);
      B.npc('customer', -1, 10.5, 0);
      for (const [x, z] of [[-1, 10.5], [2, 10.5], [9, 8], [0, 5], [5, 9], [-7, 9]]) B.spot(x, z);
      B.light(0, 6, 0xfff1dc, 35); B.light(0, 16, 0xffffff, 30); B.light(-8.5, 15, 0xeef4ff, 20);
      // Kitchen jobs.
      B.act({ x: 9, z: 18.2, r: 1.2, label: (s) => (s.flags.uniform ? 'Remettre vos vêtements' : 'Enfiler l’uniforme McDonald’s (casier)'), act: (s) => {
        const pl = s.game.player;
        s.doAction('Vous vous changez…', 2, () => {
          s.flags.uniform = !s.flags.uniform;
          if (s.flags.uniform) { s.prevOutfit = pl.outfit || PLAYER_OUTFIT; pl.setOutfit(UNIFORM_MCDO); s.game.hud.toast('Uniforme enfilé. Au boulot : grill, pain, sauce, et on sert !'); }
          else pl.setOutfit(s.prevOutfit || PLAYER_OUTFIT);
        });
      } });
      const kitchenOk = (s) => { if (!s.flags.uniform) { s.game.hud.toast('Le manager : « Sans uniforme, pas de cuisine ! » (casier du personnel)'); return false; } return true; };
      B.act({ x: -3.5, z: 18.2, r: 1.2, cond: (s) => (s.burger || 0) === 0, label: '1. Cuire les steaks', act: (s) => {
        if (!kitchenOk(s)) return;
        s.game.audio.sizzle(4);
        s.doMeter('Cuisson des steaks : retirez-les au bon moment', 0.24, [0.62, 0.8], (res) => {
          s.burgerScore = res === 'parfait' ? 2 : 0;
          s.game.hud.toast(res === 'parfait' ? 'Steaks parfaits !' : res === 'tôt' ? 'Un peu saignants…' : 'Cramés ! Le client va adorer…');
          s.burger = 1;
        });
      } });
      B.act({ x: 0, z: 18.2, r: 1.1, cond: (s) => s.burger === 1, label: '2. Toaster les pains', act: (s) => {
        s.doAction('Les pains toastent…', 2.2, () => { s.burger = 2; s.game.hud.toast('Pains dorés.'); });
      } });
      B.act({ x: -0.5, z: 16.7, r: 1.2, cond: (s) => s.burger === 2, label: '3. Assembler : la sauce !', act: (s) => {
        s.doMeter('Dosez la sauce (ni trop, ni trop peu)', 0.38, [0.42, 0.58], (res) => {
          s.burgerScore += res === 'parfait' ? 1 : 0;
          s.burger = 3;
          s.game.hud.toast(res === 'parfait' ? 'Sauce dosée au millimètre.' : 'Un peu de sauce partout…');
        });
      } });
      B.act({ x: 6, z: 13.8, r: 1.2, cond: (s) => s.burger === 3, label: '4. Servir le burger au comptoir', act: (s) => {
        const stars = 1 + (s.burgerScore || 0);
        const pay = 4 + stars * 3;
        s.burger = 0;
        s.game.addMoney(pay);
        s.game.stats.burgers = (s.game.stats.burgers || 0) + 1;
        s.game.hud.toast(`Burger servi ! Note du client : ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)} — salaire +${formatMoney(pay)}`);
      } });
      B.act({ x: 3, z: 18.2, r: 1.0, cond: (s) => !s.burger, label: 'Faire des frites', act: (s) => {
        if (!kitchenOk(s)) return;
        s.game.audio.sizzle(3);
        s.doMeter('Les frites dorent…', 0.28, [0.55, 0.75], (res) => {
          if (res === 'parfait') { s.game.addMoney(4); s.game.hud.toast('Frites parfaites, bien salées (+4 €).'); }
          else s.game.hud.toast(res === 'tôt' ? 'Frites molles. Le manager soupire.' : 'Frites carbonisées. Ça sent le brûlé.');
        });
      } });
    },
    update(s) {
      orderSystem(s);
      const pl = s.game.player, B = s.current.B;
      if (!s.flags.uniform && pl.z - B.oz > 13.2 && !s.kitchenYelled) {
        s.kitchenYelled = true;
        s.game.hud.toast('Le manager : « Hé ! Interdit au public en cuisine ! »');
      }
      if (pl.z - B.oz < 12) s.kitchenYelled = false;
    },
  },

  // ---- Starbucks (Place Bellecour, east side) ------------------------------
  {
    id: 'starbucks', brand: 'starbucks', size: [16, 14], height: 3.8,
    street: { x: 80, z: 335, width: 8 },
    welcome: 'Starbucks Bellecour : « C’est à quel prénom ? »',
    build(B) {
      B.shell({ floor: (() => { const t = woodTexture('#7a5232'); return t; })(), floorTile: 3, wall: 0xe8e0d2, frame: 0x1e3932,
        backWallMat: new THREE.MeshStandardMaterial({ color: 0x1e3932, roughness: 0.8 }) });
      const wood = B.mat(0x5d4037, { roughness: 0.6 }), steel = B.mat(0xb0b6ba, { metalness: 0.8, roughness: 0.3 });
      // Bar.
      B.box(-4, 8, 6, 9, 0, 1.05, wood, 'obst');
      B.box(-4.05, 7.95, 6.05, 9.05, 1.05, 1.1, B.mat(0x2b2b2b, { roughness: 0.3 }));
      B.solid(-5, 8, -4, 9, 'wall'); B.box(-5, 8, -4, 9, 0, 1.1, wood);
      // Pastry display (glass) and espresso machines.
      B.box(1, 8.1, 3, 8.6, 1.1, 1.5, new THREE.MeshStandardMaterial({ color: 0xcfe8ee, transparent: true, opacity: 0.35, roughness: 0.05 }));
      for (let k = 0; k < 6; k++) B.box(1.15 + k * 0.3, 8.2, 1.35 + k * 0.3, 8.45, 1.12, 1.22, B.mat([0xc68642, 0x8d5524, 0xf1c27d][k % 3]));
      B.box(-4, 12, 6, 13, 0, 0.95, wood, 'obst');
      for (const x of [-2, 1]) B.box(x, 12.2, x + 1.2, 12.8, 0.95, 1.55, steel);
      const board = menuBoardTexture([['Caramel Macchiato', '5,90 €', '#c8a27a'], ['Frappuccino', '6,20 €', '#e8d8c8'], ['Cookie', '2,90 €', '#a0703a']], '#1e3932', '#fff', '#d4e9e2');
      B.plane(1, 2.75, 13.25, 6, 1.1, Math.PI, new THREE.MeshStandardMaterial({ map: board, emissive: 0xffffff, emissiveMap: board, emissiveIntensity: 0.7 }));
      // Seating: tables, armchairs, the communal table with laptops.
      for (const [x, z] of [[-6, 2], [-6, 5], [5, 2], [5, 5]]) dining(B, x, z, 0x6d4c41, 0x3e2723);
      table(B, -2, 4, 0x8d6e63, 0x333333, 4, 1);
      coffeeCup(B, -5.6, 2.4); coffeeCup(B, -5.35, 2.6); coffeeCup(B, 5.6, 5.65); coffeeCup(B, -0.92, 4.5);
      laptop(B, 5.45, 5.3, Math.PI); laptop(B, -1.3, 4.45); laptop(B, 0.9, 4.45);
      // Pendant lamps over the bar.
      for (const x of [-2.5, 0, 2.5, 5]) {
        B.cyl(x, 8.5, 0.006, 2.3, 3.8, B.mat(0x111111), null, 4);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.26, 20, 1, true), B.mat(0x1e3932, { side: THREE.DoubleSide, roughness: 0.4, metalness: 0.3 }));
        shade.position.set(x, 2.25, 8.5);
        B.group.add(shade);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), B.mat(0xffe0a0, { emissive: 0xffc46b, emissiveIntensity: 2.2 }));
        bulb.position.set(x, 2.13, 8.5);
        B.group.add(bulb);
      }
      for (const x of [-1.5, 0.5]) { chair(B, x, 3.6, 0x3e2723); B.seat(x, 3.6, 0); }
      B.box(-1.2, 4.3, -0.6, 4.7, 0.78, 0.8, B.mat(0x9e9e9e, { metalness: 0.7 }));
      screen(B, -0.9, 0.95, 4.71, 0.55, 0.32, 0, (ctx, w, h) => { ctx.fillStyle = '#e8f0fe'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#1a73e8'; ctx.fillRect(10, 10, w - 20, 20); ctx.fillStyle = '#555'; for (let k = 0; k < 5; k++) ctx.fillRect(10, 45 + k * 16, w - 40 - (k % 2) * 60, 7); });
      for (const z of [2, 5]) { B.box(6.7, z, 7.8, z + 1, 0, 0.45, B.mat(0x6d4c41), 'obst'); B.box(7.6, z, 7.95, z + 1, 0.45, 1.0, B.mat(0x6d4c41)); B.seat(7.2, z + 0.5, -Math.PI / 2); }
      // Toilets (west, behind a door near the bar).
      toilets(B, { x0: -8, x1: -5, z0: 10, z1: 14 }, { z: 9, x0: -7, x1: -6 }, { stalls: [{ x: -6.5 }], sinks: 1, sinkWall: 'west', staff: 'La barista', code: '1971' });
      B.wallZ(-5, 9, 14, B.mat(0xe8e0d2));
      // People.
      const till = B.till({ x: -1.5, z: 7.3, cash: [150, 400] });
      B.npc('cashier', -1.5, 9.6, Math.PI, { outfit: STAFF.starbucks, till, name: 'La barista' });
      B.npc('barista', -1.4, 11.6, 0, { outfit: STAFF.starbucks, anim: 'work', name: 'Le barista' });
      B.npc('customer', -5.5, 1.65, 0, { sit: true });
      B.npc('customer', 0.5, 3.6, 0, { sit: true });
      B.npc('customer', 7.2, 5.5, -Math.PI / 2, { sit: true });
      B.npc('customer', 3, 7, 0);
      for (const [x, z] of [[3, 7], [-1.5, 6.8], [4.5, 6.6], [0, 1.5]]) B.spot(x, z);
      B.light(0, 4, 0xffe2b8, 28); B.light(1, 11, 0xffe2b8, 22); B.light(-6.5, 12, 0xeef4ff, 14);
      // Things to do.
      B.act({ x: -1.5, z: 7.1, r: 1.2, label: 'Commander au comptoir', act: (s) => starbucksMenu(s) });
      B.act({ x: 5, z: 7.1, r: 1.2, cond: (s) => s.orders.some((o) => o.ready && o.shop === 'starbucks'), label: (s) => `Récupérer « ${s.orders.find((o) => o.ready && o.shop === 'starbucks').name} »`, act: (s) => {
        const o = s.orders.find((q) => q.ready && q.shop === 'starbucks');
        s.orders.splice(s.orders.indexOf(o), 1);
        s.doAction(`Vous savourez votre ${o.name.toLowerCase()}…`, 3, () => { o.effect(); }, { sound: () => s.game.audio.gulp() });
      } });
      B.act({ x: 0.5, z: 7.2, r: 0.9, cond: (s) => !s.tipsTaken, label: 'Piquer la boîte à pourboires', act: (s) => {
        s.tipsTaken = true;
        const w = s.watched();
        const amount = Math.round(rand.range(8, 26));
        s.game.addMoney(amount);
        if (w) { s.game.hud.toast(`${w.name || 'La barista'} : « Hé ! Rendez ça ! » (+${amount} €)`); s.alarm(1, 'vol'); }
        else s.game.hud.toast(`+${amount} € de pourboires. Personne n’a rien vu.`);
      } });
      B.box(0.35, 8.35, 0.65, 8.65, 1.1, 1.35, new THREE.MeshStandardMaterial({ color: 0xd0f0f0, transparent: true, opacity: 0.5 }));
      B.act({ x: -0.5, z: 3.2, r: 1.1, label: 'Se connecter au Wi-Fi (forum des pralines)', act: (s) => s.doAction('Connexion au Wi-Fi…', 3, () => revealPralines(s, 1, 'Forum « Lyon Secret »'), { heading: 0 }) });
      B.act({ x: 6.6, z: 3.5, r: 1.0, label: 'S’affaler dans le fauteuil', act: (s) => {
        const pl = s.game.player; pl.x = B.ox + 7.2; pl.z = B.oz + 2.5;
        s.doAction('Petite pause…', 4, () => s.heal(8, 'Reposé. (+8 santé)'), { anim: 'sit', heading: -Math.PI / 2 });
      } });
    },
    update(s) { orderSystem(s); },
  },

  // ---- Fnac Bellecour (rue de la République) -------------------------------
  {
    id: 'fnac', brand: 'fnac', size: [24, 22], height: 4.5, gates: true,
    street: { x: 2, z: 110, width: 10 },
    welcome: 'Fnac Bellecour. Attention : portiques antivol à la sortie.',
    build(B) {
      B.shell({ floor: tileTexture('#3a3a3a', '#343434', 6, 'rgba(0,0,0,0.3)'), floorTile: 6, floorRough: 0.5, wall: 0xf5f5f5, frame: 0x1a1a1a });
      const yellow = B.mat(0xe1a925, { roughness: 0.5 }), black = B.mat(0x1a1a1a, { roughness: 0.6 });
      // Anti-theft gates.
      for (const x of [-1.6, 1.6]) { B.box(x - 0.1, 1.6, x + 0.1, 2.2, 0, 1.6, B.mat(0xdddddd, { metalness: 0.6 })); B.box(x - 0.06, 1.62, x + 0.06, 2.18, 1.6, 1.7, B.mat(0xff4040, { emissive: 0xff2020, emissiveIntensity: 0.8 })); }
      // Books and comics (west).
      for (const x of [-10, -7, -4]) shelf(B, x, 5, x + 1, 16, 1.9, ['#c62828', '#283593', '#2e7d32', '#f9a825', '#6a1b9a', '#eeeeee', '#37474f'], x * 13, 0xe1a925);
      B.plane(-7, 3.3, 4.6, 5.5, 0.6, Math.PI, new THREE.MeshStandardMaterial({ map: signTex('LIVRES · BD · MANGAS', '#1a1a1a', '#e1a925'), emissive: 0x111111 }));
      // Gaming (centre): two demo stations.
      for (const z of [7, 12]) {
        table(B, -1, z, 0x1a1a1a, 0x1a1a1a, 2, 1);
        B.box(-0.7, z + 0.6, 0.7, z + 0.7, 0.8, 1.6, black);
        screen(B, 0, 1.2, z + 0.58, 1.3, 0.75, Math.PI, (ctx, w, h) => {
          const gr = ctx.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#3a7bd5'); gr.addColorStop(1, '#00d2ff');
          ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
          ctx.fillStyle = '#444'; ctx.beginPath(); ctx.moveTo(w * 0.3, h); ctx.lineTo(w * 0.47, h * 0.45); ctx.lineTo(w * 0.53, h * 0.45); ctx.lineTo(w * 0.7, h); ctx.fill();
          ctx.fillStyle = '#e0559a'; ctx.fillRect(w * 0.45, h * 0.75, w * 0.1, h * 0.12);
          ctx.fillStyle = '#fff'; ctx.font = 'bold 14px sans-serif'; ctx.fillText('PRALINE RACING', 8, 18);
        });
        B.act({ x: 0, z: z - 0.6, r: 1.2, label: 'Essayer la console (démo)', act: (s) => s.doAction('Vous jouez à « Praline Racing »…', 5, () => {
          const r = rand();
          s.game.hud.toast(r < 0.3 ? 'Nouveau record de la borne ! Un vendeur applaudit.' : r < 0.7 ? 'Deuxième place. Le gamin d’à côté vous a battu.' : 'Vous avez fini dans le Rhône. Comme dans la vraie vie.');
        }, { heading: 0 }) });
      }
      // High-tech (east): headphones, phones, consoles.
      const items = [
        { x: 6, z: 7, name: 'Casque audio sans fil', price: 349 },
        { x: 9, z: 7, name: 'Smartphone dernier cri', price: 999 },
        { x: 6, z: 11, name: 'Console de jeux', price: 549 },
        { x: 9, z: 11, name: 'Appareil photo hybride', price: 799 },
      ];
      for (const it of items) {
        table(B, it.x, it.z, 0xffffff, 0x1a1a1a);
        for (let k = 0; k < 3; k++) B.box(it.x + 0.15 + k * 0.25, it.z + 0.35, it.x + 0.32 + k * 0.25, it.z + 0.65, 0.78, 0.85, B.mat([0x1a1a1a, 0xe0e0e0, 0x455a64][k]));
        B.act({ x: it.x + 0.5, z: it.z - 0.55, r: 1.0, label: `${it.name} (${formatMoney(it.price)})`, act: (s) => productMenu(s, it) });
      }
      B.plane(7.5, 3.3, 4.6, 5.5, 0.6, Math.PI, new THREE.MeshStandardMaterial({ map: signTex('SON · TÉLÉPHONIE · GAMING', '#1a1a1a', '#e1a925'), emissive: 0x111111 }));
      // Listening station.
      B.box(10.4, 14, 11, 16, 0, 1.2, black, 'obst');
      B.act({ x: 9.6, z: 15, r: 1.1, label: 'Écouter un casque (borne d’écoute)', act: (s) => s.doAction('♪ Vous écoutez les nouveautés…', 4, () => s.game.hud.toast('Pas mal, ce groupe lyonnais.'), { heading: Math.PI / 2, sound: () => s.game.audio.melody() }) });
      // Guide book: reveals pralines.
      B.act({ x: -2.5, z: 9, r: 1.1, label: 'Livre « Les pralines cachées de Lyon » (12 €)', act: (s) => productMenu(s, { name: 'Les pralines cachées de Lyon', price: 12, desc: 'Le guide qui révèle les cachettes.' }, () => revealPralines(s, 3, 'Le guide')) });
      // Checkouts at the back.
      B.box(-6, 18, 2, 19, 0, 1.05, yellow, 'obst');
      B.box(-6.05, 17.95, 2.05, 19.05, 1.05, 1.1, black);
      B.plane(-2, 3.3, 19.6, 4, 0.6, Math.PI, new THREE.MeshStandardMaterial({ map: signTex('CAISSES', '#e1a925', '#1a1a1a'), emissive: 0x332200 }));
      for (const x of [-4, 0]) B.box(x - 0.25, 18.3, x + 0.25, 18.5, 1.1, 1.45, B.mat(0x222222));
      const t1 = B.till({ x: -4, z: 17.3, cash: [400, 900] });
      const t2 = B.till({ x: 0, z: 17.3, cash: [400, 900] });
      B.npc('cashier', -4, 19.6, Math.PI, { outfit: STAFF.fnac, till: t1, name: 'La caissière' });
      B.npc('cashier', 0, 19.6, Math.PI, { outfit: STAFF.fnac, till: t2, name: 'Le caissier' });
      B.npc('seller', 7.5, 9.5, -Math.PI / 2, { outfit: STAFF.fnac, name: 'Le vendeur' });
      B.npc('guard', 2.8, 2.6, Math.PI, { outfit: STAFF.guard, name: 'Le vigile' });
      for (let k = 0; k < 4; k++) B.npc('customer', rand.range(-8, 8), rand.range(4, 15), rand() * 6);
      for (const [x, z] of [[-8.5, 8], [-5.5, 12], [0, 10], [5, 9], [8, 13], [-2, 16], [3, 15]]) B.spot(x, z);
      for (let k = 0; k < 3; k++) B.plane(-11 + 0.02, 2.6, 6 + k * 4, 2.4, 3.2, Math.PI / 2, new THREE.MeshStandardMaterial({ map: posterTexture(['TOP 20', 'NOUVEAUTÉS', 'PRIX LITTÉRAIRE'][k], 'Rayon livres', ['#c62828', '#283593', '#2e7d32'][k]) }));
      B.light(-6, 9, 0xffffff, 40); B.light(6, 9, 0xffffff, 40); B.light(-2, 17, 0xfff0dc, 30);
    },
  },

  // ---- H&M (rue de la République) ------------------------------------------
  {
    id: 'hm', brand: 'hm', size: [20, 18], height: 4.5, gates: true,
    street: { x: 22, z: 30, width: 9 },
    welcome: 'H&M : cabines d’essayage au fond à droite.',
    build(B) {
      B.shell({ floor: tileTexture('#ece9e4', '#e4e0da', 4), floorTile: 6, wall: 0xffffff, frame: 0xd8d8d8 });
      // Round racks of clothes.
      const racks = [[-6, 5], [-2, 5], [-6, 9], [-2, 9], [3, 5], [3, 9]];
      racks.forEach(([x, z], i) => {
        B.cyl(x + 0.5, z + 0.5, 0.06, 0, 1.4, B.mat(0xbdbdbd, { metalness: 0.8 }));
        B.cyl(x + 0.5, z + 0.5, 0.55, 1.35, 1.4, B.mat(0xbdbdbd, { metalness: 0.8 }), null, 20);
        B.solid(x, z, x + 1, z + 1);
        const pal = [[0xe0559a, 0xf48fb1, 0xffffff], [0x37474f, 0x546e7a, 0x90a4ae], [0xf5f5f5, 0xe0e0e0, 0x212121], [0x8d6e63, 0xa1887f, 0x5d4037], [0x1565c0, 0x42a5f5, 0x0d47a1], [0xfdd835, 0xfff59d, 0x37474f]][i % 6];
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * Math.PI * 2;
          hangGarment(B, x + 0.5 + Math.cos(a) * 0.5, 1.34, z + 0.5 + Math.sin(a) * 0.5, -a, pal[k % 3], i % 3 === 1);
        }
      });
      const goods = [
        { x: -6, z: 5, name: 'T-shirt basique', price: 10 }, { x: -2, z: 9, name: 'Jean slim', price: 30 },
        { x: 3, z: 5, name: 'Sweat à capuche', price: 25 }, { x: 3, z: 9, name: 'Sac en cuir (ou presque)', price: 40 },
      ];
      for (const it of goods) B.act({ x: it.x + 0.5, z: it.z - 0.4, r: 0.9, label: `${it.name} (${formatMoney(it.price)})`, act: (s) => productMenu(s, it) });
      // Mannequins by the door.
      for (const [x, top] of [[-4, 0xe50010], [4, 0x212121]]) {
        B.cyl(x, 1.9, 0.42, 0, 0.12, B.mat(0xe0e0e0, { roughness: 0.3 }), 'obst', 28);
        mannequin(B, x, 1.9, Math.PI + (x < 0 ? 0.4 : -0.4), { top, jacket: x > 0 ? 0x3e2723 : null, bottom: 0x263238, female: x < 0 });
      }
      B.act({ x: 4, z: 1.2, r: 0.9, label: 'Veste du mannequin (79 €)', act: (s) => productMenu(s, { name: 'Veste du mannequin', price: 79 }) });
      // Tables of folded clothes.
      for (const [x, z] of [[-9, 13], [-6, 13]]) {
        table(B, x, z, 0xfafafa, 0xbdbdbd, 2, 1);
        for (let k = 0; k < 4; k++) B.box(x + 0.2 + k * 0.42, z + 0.3, x + 0.55 + k * 0.42, z + 0.7, 0.78, 0.9, B.mat([0xe0559a, 0x90a4ae, 0xfff176, 0x81c784][k]));
      }
      // Fitting rooms (back right) with curtains and a big mirror.
      B.wallX(13, 4, 10, B.mat(0xf2f2f2), [[5, 6], [7, 8]], 2.6);
      for (const x of [5, 7]) B.box(x, 13.45, x + 1, 13.55, 0.3, 2.4, B.mat(0x9e9e9e, { roughness: 0.95 }));
      B.plane(7, 3.2, 12.9, 5, 0.5, Math.PI, new THREE.MeshStandardMaterial({ map: signTex('CABINES D’ESSAYAGE', '#ffffff', '#e50010'), emissive: 0x222222 }));
      B.act({ x: 6.5, z: 12.2, r: 1.4, label: 'Cabine d’essayage', act: (s) => fittingRoom(s) });
      const mirror = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2), new THREE.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 1, roughness: 0.02 }));
      mirror.position.set(9.97, 1.4, 10);
      mirror.rotation.y = -Math.PI / 2;
      B.group.add(mirror);
      B.act({ x: 9.2, z: 10, r: 1.0, label: 'Se regarder dans le miroir', act: (s) => s.game.hud.toast(rand.pick(['Toujours aussi beau, Nicolito.', 'Ce look… audacieux.', 'Vous vous faites un clin d’œil. Personne n’a vu (sauf tout le monde).'])) });
      // Checkout.
      B.box(-9, 15, -3, 16, 0, 1.05, B.mat(0xffffff), 'obst');
      B.box(-9.05, 14.95, -2.95, 16.05, 1.05, 1.1, B.mat(0x212121));
      const till = B.till({ x: -6, z: 14.3, cash: [300, 700] });
      B.npc('cashier', -6, 16.7, Math.PI, { outfit: STAFF.hm, till, name: 'La vendeuse' });
      B.npc('seller', 6.5, 11, Math.PI, { outfit: STAFF.hm, name: 'Le vendeur des cabines' });
      B.npc('guard', -2.8, 2.6, Math.PI, { outfit: STAFF.guard, name: 'Le vigile' });
      for (let k = 0; k < 4; k++) B.npc('customer', rand.range(-8, 8), rand.range(4, 12), rand() * 6);
      for (const [x, z] of [[-7.5, 7], [-3.5, 7], [1.5, 7], [5, 7], [-8, 12], [-4, 11.5], [3, 12]]) B.spot(x, z);
      for (let k = 0; k < 2; k++) B.plane(-9.98, 2.5, 5 + k * 5, 3, 3.5, Math.PI / 2, new THREE.MeshStandardMaterial({ map: posterTexture(['NOUVELLE COLLECTION', 'HIVER 2026'][k], 'H&M', ['#e50010', '#37474f'][k]) }));
      B.light(-4, 7, 0xffffff, 40); B.light(5, 8, 0xffffff, 35); B.light(-6, 15, 0xfff4e6, 25);
    },
  },

  // ---- Monoprix (south side of Bellecour) -----------------------------------
  {
    id: 'monoprix', brand: 'monoprix', size: [24, 20], height: 4,
    street: { x: -40, z: 513, width: 10 },
    welcome: 'Monoprix : prenez un panier, payez aux caisses automatiques.',
    build(B) {
      B.shell({ floor: tileTexture('#e9e7e1', '#dedbd3', 4), floorTile: 8, wall: 0xf7f5f0, frame: 0x333333 });
      // Aisles.
      const pal = [['#c62828', '#f9a825', '#2e7d32', '#ffffff'], ['#1565c0', '#e0e0e0', '#6a1b9a'], ['#8d6e63', '#ffcc80', '#a1887f'], ['#e0559a', '#f8bbd0', '#ad1457']];
      [-8, -4, 0, 4].forEach((x, i) => shelf(B, x, 6, x + 1, 15, 1.8, pal[i], 30 + i));
      // Fridges along the back.
      B.box(-11, 18.5, 11, 20, 0, 2.1, B.mat(0xeceff1, { metalness: 0.3 }), 'obst');
      B.box(-10.9, 18.45, 10.9, 18.5, 0.2, 2.0, new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x88c8ff, emissiveIntensity: 0.25, transparent: true, opacity: 0.6 }));
      shelf(B, -10, 18.6, 10, 19.4, 1.8, ['#ffffff', '#e3f2fd', '#ffe082', '#c8e6c9'], 77, 0xdddddd);
      // Fruit and vegetables by the door.
      for (const [x, c] of [[-6, 0xf9a825], [-4, 0xc62828], [0, 0x7cb342]]) {
        B.box(x, 4, x + 1, 5, 0, 0.8, B.mat(0x8d6e63), 'obst');
        B.box(x + 0.1, 4.1, x + 0.9, 4.9, 0.8, 0.95, B.mat(c, { roughness: 0.5 }));
      }
      const products = [
        { x: -7.5, z: 9, name: 'Sandwich jambon-beurre', price: 3.5, heal: 25 },
        { x: -3.5, z: 9, name: 'Salade lyonnaise', price: 5.9, heal: 30 },
        { x: 0.5, z: 12, name: 'Côtes-du-Rhône', price: 8.9, heal: 5, drunk: true },
        { x: 4.5, z: 9, name: 'Pralines roses', price: 4.2, heal: 15 },
        { x: -2, z: 17.6, name: 'Boisson énergisante', price: 2.1, heal: 0, stamina: true },
        { x: 5, z: 17.6, name: 'Saucisson de Lyon', price: 6.5, heal: 20 },
      ];
      for (const it of products) {
        B.act({ x: it.x + (it.z > 17 ? 0 : 0.95), z: it.z, r: 0.9, label: `Prendre : ${it.name} (${formatMoney(it.price).replace(/,00/, '')})`, act: (s) => {
          s.basket = s.basket || [];
          s.basket.push({ ...it, value: it.price });
          s.game.audio.click();
          s.game.hud.toast(`${it.name} dans le panier (${s.basket.length} article(s)).`);
        } });
      }
      // Self-checkouts (west) and a staffed till (east).
      for (const x of [-10, -8]) {
        B.box(x, 1.5, x + 1, 2.3, 0, 1.0, B.mat(0xffffff), 'obst');
        screen(B, x + 0.5, 1.3, 2.31, 0.4, 0.3, 0, (ctx, w, h) => { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#e2001a'; ctx.fillRect(0, 0, w, 30); ctx.fillStyle = '#111'; ctx.font = 'bold 20px sans-serif'; ctx.fillText('Scannez', 20, 90); });
      }
      B.act({ x: -8.5, z: 3, r: 1.3, label: (s) => (s.basket && s.basket.length ? `Caisse automatique (${s.basket.length} article(s))` : 'Caisse automatique (panier vide)'), act: (s) => selfCheckout(s) });
      B.box(6, 3, 10, 4, 0, 1.0, B.mat(0x424242), 'obst');
      B.box(5.95, 2.95, 10.05, 4.05, 1.0, 1.05, B.mat(0xe2001a));
      const till = B.till({ x: 8, z: 2.3, cash: [250, 600] });
      B.npc('cashier', 8, 4.7, Math.PI, { outfit: STAFF.monoprix, till, name: 'La caissière' });
      B.npc('guard', -2.5, 2.2, 0, { outfit: STAFF.guard, name: 'Le vigile' });
      B.npc('seller', 2.5, 16.5, Math.PI / 2, { outfit: STAFF.monoprix, anim: 'work', name: 'Le chef de rayon' });
      for (let k = 0; k < 5; k++) B.npc('customer', rand.range(-9, 9), rand.range(5, 16), rand() * 6);
      for (const [x, z] of [[-6, 8], [-2, 11], [2, 7], [6, 13], [-9.5, 12], [9, 9], [0, 17]]) B.spot(x, z);
      B.plane(0, 3.4, 15.6, 6, 0.6, Math.PI, new THREE.MeshStandardMaterial({ map: signTex('FRAIS · CRÈMERIE · BOISSONS', '#ffffff', '#111111'), emissive: 0x222222 }));
      B.light(-5, 8, 0xffffff, 40); B.light(5, 8, 0xffffff, 40); B.light(0, 16, 0xf0f8ff, 30);
    },
  },

  // ---- Office du Tourisme (the pavilion on Place Bellecour) -----------------
  {
    id: 'tourisme', brand: 'tourisme', size: [14, 10], height: 4,
    street: { at: 'pavilion' },
    welcome: 'Bienvenue à Lyon ! L’office du tourisme vous renseigne.',
    build(B) {
      B.shell({ floor: tileTexture('#d9d4ca', '#cfc9bd', 4), floorTile: 4, wall: 0xf6f3ee, frame: 0xd6001c });
      B.box(-4, 6, 4, 7, 0, 1.05, B.mat(0xd6001c), 'obst');
      B.box(-4.05, 5.95, 4.05, 7.05, 1.05, 1.1, B.mat(0xfafafa));
      // The big map of Lyon on the back wall.
      const map = document.createElement('canvas');
      map.width = 512; map.height = 320;
      const ctx = map.getContext('2d');
      ctx.fillStyle = '#f2eadb'; ctx.fillRect(0, 0, 512, 320);
      ctx.fillStyle = '#7fb2d8';
      ctx.beginPath(); ctx.moveTo(150, 0); ctx.bezierCurveTo(130, 120, 190, 200, 240, 320); ctx.lineTo(262, 320); ctx.bezierCurveTo(212, 200, 152, 120, 172, 0); ctx.fill();
      ctx.beginPath(); ctx.moveTo(360, 0); ctx.bezierCurveTo(330, 120, 300, 220, 262, 320); ctx.lineTo(292, 320); ctx.bezierCurveTo(332, 220, 362, 120, 392, 0); ctx.fill();
      ctx.fillStyle = '#c75b4a'; ctx.fillRect(225, 170, 40, 26);
      ctx.fillStyle = '#222'; ctx.font = 'bold 14px sans-serif'; ctx.fillText('Bellecour', 222, 214);
      ctx.fillText('Fourvière', 40, 120); ctx.fillText('Vieux Lyon', 60, 200); ctx.fillText('Part-Dieu', 420, 140); ctx.fillText('Croix-Rousse', 220, 30);
      ctx.fillStyle = '#d6001c'; ctx.font = 'bold 24px sans-serif'; ctx.fillText('LYON', 20, 300);
      B.plane(0, 2.3, 9.98, 6, 3.7, Math.PI, new THREE.MeshStandardMaterial({ map: tex(map) }));
      for (const x of [-6, 5]) shelf(B, x, 2, x + 1, 6, 1.6, ['#d6001c', '#ffffff', '#1565c0', '#fdd835'], x + 50, 0xffffff);
      const till = B.till({ x: 0, z: 5.3, cash: [80, 220] });
      B.npc('cashier', 0, 7.7, Math.PI, { outfit: STAFF.tourisme, till, name: 'L’hôtesse' });
      B.npc('customer', -2.5, 4, 0);
      B.npc('customer', 3, 3, -0.5);
      for (const [x, z] of [[-3, 3], [2, 4], [-4.5, 5], [4.5, 2]]) B.spot(x, z);
      B.light(0, 4, 0xffffff, 30);
      B.act({ x: -1.6, z: 5.3, r: 1.1, label: 'Plan de Lyon gratuit', act: (s) => { if (s.mapTaken) { s.game.hud.toast('Vous avez déjà un plan.'); return; } s.mapTaken = true; revealPralines(s, 1, 'Le plan de l’office'); } });
      B.act({ x: 0, z: 5.2, r: 1.0, label: (s) => (s.flags.cityCard ? 'Infos : la Fête des Lumières' : 'Lyon City Card : métro et grande roue à volonté (25 €)'), act: (s) => {
        if (s.flags.cityCard) { s.game.hud.toast('L’hôtesse : « La Fête des Lumières, c’est autour du 8 décembre. Mettez des lumignons aux fenêtres ! »'); return; }
        s.buy(25, () => { s.flags.cityCard = true; s.game.hud.toast('Lyon City Card achetée : métro et grande roue gratuits.'); })();
      } });
      B.act({ x: 1.6, z: 5.3, r: 1.0, label: 'Demander son chemin', act: (s) => s.game.hud.toast(rand.pick([
        'L’hôtesse : « La basilique ? Montez à Fourvière par la ficelle, au Vieux Lyon. »',
        'L’hôtesse : « Les traboules ? Il y en a partout sur la Presqu’île, cherchez les portes bleues. »',
        'L’hôtesse : « Le métro A et D, c’est juste là, sur la place. »',
        'L’hôtesse : « La statue ? Louis XIV, par Lemot. Les Lyonnais disent “le cheval de bronze”. »',
      ])) });
    },
  },
];

function signTex(text, bg, fg = '#fff') {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 112;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, 1024, 112);
  ctx.fillStyle = fg; ctx.font = 'bold 56px Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 512, 60);
  return tex(c);
}

// ---- Menus ---------------------------------------------------------------
function mcdoMenu(s) {
  const g = s.game;
  const order = (name, heal, toy = false) => () => {
    const n = 100 + Math.floor(rand() * 899);
    s.orders.push({ shop: 'mcdo', n, name, heal, toy, readyAt: g.time + 7 });
    g.hud.toast(`Commande n°${n} : ${name}. Ticket : code des toilettes 4521.`);
  };
  g.hud.shop('Borne de commande', 'Sur place. Paiement sans contact. Votre commande sera prête au comptoir de retrait.', [
    { label: 'Menu Best Of Big Mac (+60 santé)', price: 9.9, action: s.buy(9.9, order('Menu Big Mac', 60)) },
    { label: '9 Chicken McNuggets (+40 santé)', price: 6.2, action: s.buy(6.2, order('9 McNuggets', 40)) },
    { label: 'Happy Meal, avec un jouet (+30 santé)', price: 5.5, action: s.buy(5.5, order('Happy Meal', 30, true)) },
    { label: 'McFlurry (+15 santé)', price: 3.9, action: s.buy(3.9, order('McFlurry', 15)) },
    { label: 'Petit café (+5 santé)', price: 1.5, action: s.buy(1.5, order('Petit café', 5)) },
  ]);
}

function starbucksMenu(s) {
  const g = s.game, pl = g.player;
  const names = ['Nicoletto', 'Nicolatte', 'Niko-Lito', 'Nicolas Lito', 'Nicoleta', 'Mikolito'];
  const order = (name, effect) => () => {
    const who = rand.pick(names);
    s.orders.push({ shop: 'starbucks', name, effect, readyAt: g.time + 6, call: `Le barista : « Un ${name.toLowerCase()} pour… ${who} ? » (c’est vous)` });
    g.hud.toast(`« C’est à quel prénom ? » — « Nicolito. » Il écrit : « ${who} ».`);
  };
  g.hud.shop('Starbucks', 'Toutes les boissons existent aussi en taille Venti.', [
    { label: 'Caramel Macchiato (endurance au max)', price: 5.9, action: s.buy(5.9, order('Caramel Macchiato', () => { pl.stamina = 1; s.game.hud.toast('Caféine : vous pourriez courir jusqu’à Fourvière.'); })) },
    { label: 'Frappuccino (+20 santé)', price: 6.2, action: s.buy(6.2, order('Frappuccino', () => s.heal(20, 'Frappuccino : +20 santé.'))) },
    { label: 'Cookie (+10 santé)', price: 2.9, action: s.buy(2.9, order('Cookie', () => s.heal(10, 'Cookie : +10 santé.'))) },
  ]);
}

function fittingRoom(s) {
  const g = s.game, pl = g.player;
  g.hud.shop('Cabine d’essayage', 'Un nouveau look… et la police ne vous reconnaît plus.', OUTFITS.map((o) => ({
    label: o.label, price: (g.save.outfits || []).includes(o.id) ? 0 : o.price,
    action: () => {
      const owned = g.save.outfits || (g.save.outfits = []);
      const price = owned.includes(o.id) ? 0 : o.price;
      if (g.money < price) { g.hud.toast('Pas assez d’argent.'); g.audio.fail(); return false; }
      g.addMoney(-price);
      if (price && !owned.includes(o.id)) owned.push(o.id); // it waits in the wardrobe of the hideout
      if (price) g.audio.cash();
      g.hud.closeShop();
      s.doAction('Vous vous changez dans la cabine…', 2.5, () => {
        pl.setOutfit(o.outfit);
        s.flags.uniform = false;
        if (g.police.wanted > 0 && o.id !== 'nicolito') {
          g.police.setWanted(g.police.wanted - 1);
          g.hud.toast('Nouveau look : la police a perdu votre signalement (−1 étoile).');
        } else g.hud.toast('Ça vous va très bien.');
      });
      return true;
    },
  })));
}

function selfCheckout(s) {
  const g = s.game, b = s.basket || [];
  if (!b.length) { g.hud.toast('La caisse : « Veuillez scanner votre premier article. »'); return; }
  const total = Math.round(b.reduce((t, it) => t + it.price, 0) * 100) / 100;
  const consume = () => {
    for (const it of b) {
      if (it.heal) s.heal(it.heal);
      if (it.stamina) g.player.stamina = 1;
    }
    const drunk = b.some((it) => it.drunk);
    g.hud.toast(`Courses consommées : ${b.map((it) => it.name).join(', ')}.${drunk ? ' Le Côtes-du-Rhône vous monte un peu à la tête.' : ''}`);
    s.basket = [];
  };
  g.hud.shop('Caisse automatique', `${b.length} article(s) dans le panier.`, [
    { label: 'Scanner et payer', price: total, action: () => {
      const ok = s.buy(total, () => {
        if (rand() < 0.25) g.hud.toast('« Article inattendu dans la zone d’ensachage. » Un employé vient valider…');
        consume();
      })();
      if (ok) g.hud.closeShop();
      return ok;
    } },
    { label: '« Oublier » de scanner (vol)', price: 0, action: () => {
      g.hud.closeShop();
      if (rand() < 0.45 || s.watched()) {
        g.hud.toast('Contrôle aléatoire ! Le vigile a vu les articles non scannés.');
        for (const n of s.npcs) if (n.role === 'guard' && !n.ped.dead) n.state = 'hostile';
        s.alarm(1, 'vol');
        g.police.setWanted(Math.max(g.police.wanted, 1), s.current.door.x, s.current.door.z);
      } else g.hud.toast('Personne n’a rien vu…');
      consume();
      return true;
    } },
  ]);
}

export { revealPralines, signTexture, table, chair, dining, shelf, screen, toilets, propGroup, coffeeCup, laptop, signLabel, hangGarment, mannequin };
