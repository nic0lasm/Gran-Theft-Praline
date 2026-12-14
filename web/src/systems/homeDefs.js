// Ordinary buildings of the city: many street doors lead to these shared
// interiors. An apartment building (the hall, the lift, and a flat on the
// third floor where everything can be used) in two decors, and a Lyon
// "bouchon" with its counter, its regulars, table football, darts and a
// jukebox. Layout in local metres: x across, z from the door inwards.

import * as THREE from 'three';
import { tileTexture, woodTexture, tex } from '../world/brands.js';
import { rand } from '../util.js';
import { table, chair, dining, shelf, toilets, propGroup, coffeeCup, laptop, hangGarment, revealPralines, OUTFITS } from './interiorDefs.js';

export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  return tex(c);
}

export function textBoard(lines, opts = {}) {
  const { w = 512, h = 384, bg = '#2b2b2b', fg = '#f5f5f5', title = null, titleColor = '#ffd54f', font = 26 } = opts;
  return canvasTex(w, h, (x) => {
    x.fillStyle = bg; x.fillRect(0, 0, w, h);
    let y = 20;
    if (title) {
      x.fillStyle = titleColor; x.font = `bold ${font + 8}px Georgia, serif`; x.textAlign = 'center'; x.textBaseline = 'top';
      x.fillText(title, w / 2, y); y += font + 26;
    }
    x.fillStyle = fg; x.font = `${font}px Georgia, serif`; x.textAlign = 'left'; x.textBaseline = 'top';
    for (const l of lines) { x.fillText(l, 24, y); y += font + 10; }
  });
}

// ---- Street fronts ----------------------------------------------------------
const DOOR_COLORS = ['#23402f', '#5a1d1d', '#1f2f4a', '#6b4a2b', '#1b1b1b', '#3f5560'];

// A Lyon carriage door: two leaves with panels, a fanlight, brass, number.
export function carriageDoor(v) {
  return canvasTex(256, 400, (c, w, h) => {
    c.fillStyle = '#cbbfa8'; c.fillRect(0, 0, w, h); // stone surround
    c.fillStyle = 'rgba(0,0,0,0.12)'; for (let y = 0; y < h; y += 38) c.fillRect(0, y, w, 2);
    const x0 = 22, x1 = w - 22, top = 26, spring = 120;
    // Arched fanlight.
    c.fillStyle = '#1a2026';
    c.beginPath(); c.moveTo(x0, spring); c.quadraticCurveTo(w / 2, top - 6, x1, spring); c.lineTo(x1, h); c.lineTo(x0, h); c.closePath(); c.fill();
    c.strokeStyle = '#2b2b2b'; c.lineWidth = 3;
    for (let k = 1; k < 6; k++) { c.beginPath(); c.moveTo(w / 2, spring); c.lineTo(x0 + (x1 - x0) * k / 6, top + 30); c.stroke(); }
    c.fillStyle = 'rgba(255,214,150,0.25)'; c.fillRect(x0, top + 30, x1 - x0, spring - top - 30);
    // Leaves.
    const col = DOOR_COLORS[v % DOOR_COLORS.length];
    c.fillStyle = col; c.fillRect(x0, spring, x1 - x0, h - spring);
    c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(w / 2, spring); c.lineTo(w / 2, h); c.stroke();
    for (const lx of [x0 + 10, w / 2 + 10]) {
      const lw = (x1 - x0) / 2 - 20;
      for (const [py, ph] of [[spring + 14, 110], [spring + 140, 120]]) {
        c.strokeStyle = 'rgba(0,0,0,0.4)'; c.strokeRect(lx, py, lw, ph);
        c.strokeStyle = 'rgba(255,255,255,0.12)'; c.strokeRect(lx + 4, py + 4, lw - 8, ph - 8);
      }
    }
    // Brass knob, letter slot, digicode, number plate.
    c.fillStyle = '#c9a646';
    c.beginPath(); c.arc(w / 2, spring + 140, 7, 0, Math.PI * 2); c.fill();
    c.fillRect(w / 2 + 18, spring + 118, 36, 6);
    c.fillStyle = '#3a3a3a'; c.fillRect(x1 + 4, spring + 60, 14, 26);
    c.fillStyle = '#1e3a64'; c.fillRect(w / 2 - 22, 4, 44, 18);
    c.fillStyle = '#fff'; c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(3 + v * 7), w / 2, 13);
  });
}

// A bistro front: wooden frame, warm-lit glass, checked half-curtains, door.
export function bistroFront() {
  const draw = (lit) => (c, w, h) => {
    c.fillStyle = lit ? '#000' : '#4a1410'; c.fillRect(0, 0, w, h);
    const panes = [[18, 150, 150], [w - 168, 150, 150]];
    for (const [x, pw] of panes) {
      const g = c.createLinearGradient(0, 40, 0, 250);
      g.addColorStop(0, lit ? '#ffcf7a' : '#5b4a36'); g.addColorStop(1, lit ? '#b8732e' : '#2e241b');
      c.fillStyle = g; c.fillRect(x, 40, pw, 200);
      if (!lit) {
        // Curtain on a brass rod, checks.
        for (let i = 0; i < pw / 12; i++) for (let j = 0; j < 6; j++) { c.fillStyle = (i + j) % 2 ? '#c62828' : '#f2ece0'; c.fillRect(x + i * 12, 150 + j * 12, 12, 12); }
        c.fillStyle = '#b08d57'; c.fillRect(x - 4, 146, pw + 8, 5);
        c.fillStyle = '#f5e7c8'; c.font = 'italic 22px Georgia, serif'; c.textAlign = 'center';
        c.fillText(x < w / 2 ? 'Mâchons' : 'Vins du pays', x + pw / 2, 90);
      }
      c.fillStyle = lit ? '#000' : '#3b0f0c'; c.fillRect(x, 238, pw, 26);
    }
    // Door with a glass top.
    const dx = w / 2 - 44;
    c.fillStyle = lit ? '#000' : '#3b0f0c'; c.fillRect(dx, 30, 88, h - 30);
    c.fillStyle = lit ? '#ffc56b' : '#6a5440'; c.fillRect(dx + 10, 44, 68, 120);
    if (!lit) { for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#c62828' : '#f2ece0'; c.fillRect(dx + 10 + i * 11.3, 110 + j * 13, 11.3, 13); } c.fillStyle = '#c9a646'; c.fillRect(dx + 70, 180, 6, 28); }
    if (!lit) { c.strokeStyle = '#1e0806'; c.lineWidth = 4; c.strokeRect(2, 2, w - 4, h - 4); }
  };
  return { map: canvasTex(400, 256, draw(false)), emissiveMap: canvasTex(400, 256, draw(true)) };
}

// A framed abstract painting.
export function painting(B, x, y, z, w, h, rotY, seed) {
  const t = canvasTex(256, Math.round(256 * h / w), (c, cw, ch) => {
    const pal = [['#e63946', '#f1faee', '#a8dadc', '#457b9d', '#1d3557'], ['#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51'], ['#f2e8cf', '#a7c957', '#6a994e', '#386641', '#bc4749']][seed % 3];
    c.fillStyle = pal[0]; c.fillRect(0, 0, cw, ch);
    let r = seed * 9301 + 49297;
    const rnd = () => { r = (r * 9301 + 49297) % 233280; return r / 233280; };
    for (let k = 0; k < 14; k++) {
      c.fillStyle = pal[1 + Math.floor(rnd() * 4)];
      c.globalAlpha = 0.6 + rnd() * 0.4;
      if (rnd() < 0.5) { c.beginPath(); c.arc(rnd() * cw, rnd() * ch, 10 + rnd() * 60, 0, Math.PI * 2); c.fill(); }
      else c.fillRect(rnd() * cw, rnd() * ch, 20 + rnd() * 120, 8 + rnd() * 60);
    }
    c.globalAlpha = 1;
  });
  const fx = Math.sin(rotY) * 0.02, fz = Math.cos(rotY) * 0.02;
  B.plane(x - fx * 0.5, y, z - fz * 0.5, w + 0.08, h + 0.08, rotY, B.mat(0x2a1d14, { roughness: 0.5 }));
  B.plane(x, y, z, w, h, rotY, new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 }));
}

export function windowView(B, sys, x, y, z, w, h, rotY) {
  B.plane(x, y, z, w, h, rotY, new THREE.MeshBasicMaterial({ map: sys.streetTex, fog: false }));
  const fx = Math.sin(rotY) * 0.03, fz = Math.cos(rotY) * 0.03;
  const frame = B.mat(0xf5f5f5, { roughness: 0.4 });
  // Cross bars of the French window.
  B.plane(x + fx, y, z + fz, 0.06, h, rotY, frame);
  B.plane(x + fx, y + h * 0.15, z + fz, w, 0.05, rotY, frame);
  B.act({ x: x + Math.sin(rotY) * 0.9, z: z + Math.cos(rotY) * 0.9, r: 0.9, label: 'Regarder par la fenêtre', act: (s) => s.game.hud.toast(rand.pick([
    'Vue sur les toits de la Presqu’île, Fourvière tout là-haut.',
    'En bas, un livreur à vélo grille un feu rouge.',
    'Un voisin d’en face arrose ses géraniums en peignoir.',
    'Des pigeons se disputent un morceau de praline sur le balcon.',
  ])) });
}

// A glass globe on a cord: lit with the room (the light switch dims it).
export function pendant(B, x, z, drop = 0.7) {
  B.cyl(x, z, 0.008, B.H - drop, B.H, B.mat(0x222222), null, 4);
  const globe = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), B.panelMat);
  globe.position.set(x, B.H - drop - 0.1, z);
  B.group.add(globe);
}

// Ride between the hall and the flat.
function ride(s, x, z, heading, label) {
  const g = s.game, B = s.current.B, pl = g.player;
  g.audio.chime();
  s.doAction(label, 1.6, () => {
    g.hud.fade(0.7, () => {
      pl.x = B.ox + x; pl.z = B.oz + z; pl.heading = heading;
      g.cam.yaw = heading + Math.PI;
      g.audio.chime();
    });
  });
}

const TV_CHANNELS = [
  ['LYON TV — INFOS', '#0d47a1', 'Vols de pralines en série sur la Presqu’île'],
  ['OL TV', '#1a237e', 'Résumé : OL 3 – 1 Saint-Étienne, la Croix-Rousse en fête'],
  ['MÉTÉO', '#00838f', 'Demain sur Lyon : brouillard sur la Saône, 9 °C'],
  ['CUISINE', '#e65100', 'La tarte aux pralines roses, pas à pas'],
  ['FAITS DIVERS', '#6a1b9a', 'Le grand banditisme lyonnais, 50 ans d’histoire'],
  ['TÉLÉ-ACHAT', '#c2185b', 'Le couteau qui coupe même les quenelles congelées'],
];

function drawTV(ctx, w, h, ch) {
  const [name, col, text] = TV_CHANNELS[ch % TV_CHANNELS.length];
  const gr = ctx.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, col); gr.addColorStop(1, '#000');
  ctx.fillStyle = gr; ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  ctx.beginPath(); ctx.arc(w * 0.72, h * 0.42, h * 0.3, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `bold ${Math.round(h * 0.11)}px sans-serif`; ctx.fillText(name, 14, h * 0.16);
  ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, h * 0.74, w, h * 0.2);
  ctx.fillStyle = '#fff'; ctx.font = `${Math.round(h * 0.075)}px sans-serif`;
  ctx.fillText(text.slice(0, 38), 12, h * 0.86);
}

const MAIL = [
  'Une facture d’électricité. Vous la remettez dans la boîte du voisin.',
  'Une convocation du service de probation. Vous la rangez sous une pile de factures.',
  'Un prospectus : « Pizza Gone, 2 achetées = 1 offerte ».',
  'Un avis de passage : votre colis attend au relais… depuis trois semaines.',
  'Une lettre du syndic : « Merci de ne plus garer les vélos dans le hall. »',
  'Le journal de quartier : « Fête des Lumières, tout le programme ».',
];

const NOTICES = [
  'Réunion de copropriété jeudi 19 h. Ordre du jour : les pigeons.',
  'Perdu : chat roux répondant (parfois) au nom de Gnafron.',
  'Qui a mangé mes pralines dans le local à vélos ? Je sais qui c’est.',
  'Ascenseur réparé ! Merci de ne plus sauter dedans.',
];

// The flat's cat: wanders, sleeps, purrs.
export function makeCat(B, color) {
  const g = new THREE.Group();
  const fur = B.mat(color, { roughness: 0.9 });
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), fur);
  body.scale.set(0.11, 0.1, 0.22); body.position.y = 0.2;
  g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), fur);
  head.position.set(0, 0.3, 0.22);
  g.add(head);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.06, 6), fur);
    ear.position.set(s * 0.04, 0.38, 0.22);
    g.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), B.mat(0x9ccc65, { emissive: 0x33691e, emissiveIntensity: 0.6 }));
    eye.position.set(s * 0.03, 0.315, 0.29);
    g.add(eye);
  }
  const legs = [];
  for (const [lx, lz] of [[-0.06, 0.13], [0.06, 0.13], [-0.06, -0.13], [0.06, -0.13]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.018, 0.16, 6), fur);
    leg.position.set(lx, 0.08, lz);
    g.add(leg); legs.push(leg);
  }
  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.012, 0.28, 6), fur);
  tail.position.set(0, 0.32, -0.3); tail.rotation.x = -0.7;
  g.add(tail);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  B.group.add(g);
  return { obj: g, legs, tail, x: -3, z: 24, tx: -3, tz: 24, t: 2, heading: 0, walk: 0 };
}

function updateCat(s, dt) {
  const B = s.current.B, cat = B.cat;
  if (!cat) return;
  cat.t -= dt;
  const dx = cat.tx - cat.x, dz = cat.tz - cat.z, d = Math.hypot(dx, dz);
  if (d > 0.1 && cat.t <= 0) {
    const nx = cat.x + (dx / d) * 0.6 * dt, nz = cat.z + (dz / d) * 0.6 * dt;
    if (B.grid.blocked(B.ox + nx, B.oz + nz)) { cat.t = 1; cat.tx = cat.x; cat.tz = cat.z; }
    else { cat.x = nx; cat.z = nz; cat.heading = Math.atan2(dx, dz); cat.walk += dt * 9; }
  } else if (cat.t <= 0) {
    cat.t = rand.range(3, 9);
    for (let k = 0; k < 10; k++) {
      const tx = rand.range(-6.5, 1.5), tz = rand.range(11.5, 29.5);
      if (!B.grid.blocked(B.ox + tx, B.oz + tz)) { cat.tx = tx; cat.tz = tz; break; }
    }
  }
  cat.obj.position.set(cat.x, 0, cat.z);
  cat.obj.rotation.y = cat.heading;
  const moving = d > 0.1 && cat.t <= 0;
  cat.legs.forEach((l, i) => { l.rotation.x = moving ? Math.sin(cat.walk + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.5 : 0; });
  cat.tail.rotation.z = Math.sin(s.game.time * 2) * 0.3;
  cat.act.x = cat.x; cat.act.z = cat.z;
}

function apartment(v) {
  const pal = v === 0
    ? { wall: 0xf1ebe0, sofa: 0x3f5a6b, parquet: '#a0703f', duvet: 0x7d93ad, kitchen: 0xf3f3f3, cat: 0xd9822b, chair: 0x2f3e46, rug: ['#8c3b2e', '#d9b26f'] }
    : { wall: 0xe9eef2, sofa: 0x8a6a4f, parquet: '#7a5232', duvet: 0xc77d5a, kitchen: 0x37474f, cat: 0x2b2b2b, chair: 0xd7ccc8, rug: ['#2e4a62', '#c9c1b0'] };
  return {
    id: v === 0 ? 'appart1' : 'appart2', brand: 'immeuble', size: [14, 30], height: 3.4, home: true, noPosters: true, generic: 'immeuble',
    welcome: 'Le hall de l’immeuble. L’ascenseur mène au 3e… et la porte de l’appartement n’est pas fermée.',
    build(B, sys) {
      const H = B.H;
      const parquet = woodTexture(pal.parquet);
      B.shell({ floor: parquet, floorTile: 2.2, wall: pal.wall, frame: 0x3e2a1e, signInside: false, panels: false });
      const wallMat = B.mat(pal.wall, { roughness: 0.85 });
      const wood = B.mat(0x6d4c41, { roughness: 0.6 }), dark = B.mat(0x1c1c1c, { roughness: 0.4 });
      const steel = B.mat(0xb0b6ba, { metalness: 0.8, roughness: 0.3 }), porcelain = B.mat(0xffffff, { roughness: 0.2 });
      const floorPlane = (x0, z0, x1, z1, map, rough = 0.4) => {
        const f = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new THREE.MeshStandardMaterial({ map, roughness: rough }));
        map.repeat.set((x1 - x0) / 2, (z1 - z0) / 2);
        f.rotation.x = -Math.PI / 2;
        f.position.set((x0 + x1) / 2, 0.005, (z0 + z1) / 2);
        f.receiveShadow = true;
        B.group.add(f);
      };
      // ---- Hall ----------------------------------------------------------
      floorPlane(-7, 0, 7, 8.5, tileTexture('#ddd6c6', '#a89f8c', 4), 0.3);
      B.box(-7, 8.5, 7, 9.2, 0, H, wallMat, 'wall');
      // Lift doors on both sides of the floor slab.
      for (const [z, rot] of [[8.48, Math.PI], [9.22, 0]]) {
        B.plane(-0.48, 1.1, z, 0.94, 2.2, rot, steel);
        B.plane(0.48, 1.1, z, 0.94, 2.2, rot, steel);
        B.plane(0, 2.32, z + (rot ? -0.005 : 0.005), 0.5, 0.16, rot, B.mat(0x111111, { emissive: 0xff6f00, emissiveIntensity: 0.6 }));
        B.plane(1.3, 1.2, z, 0.12, 0.25, rot, B.mat(0x9e9e9e, { metalness: 0.6, emissive: 0x2196f3, emissiveIntensity: 0.3 }));
      }
      B.act({ x: 0, z: 7.6, r: 1.2, label: 'Prendre l’ascenseur (3e étage)', act: (s) => ride(s, 0, 10.2, 0, 'Ding… l’ascenseur monte au 3e.') });
      B.act({ x: 0, z: 10.0, r: 1.0, label: 'Ascenseur : redescendre au hall', act: (s) => ride(s, 0, 7.3, Math.PI, 'L’ascenseur descend…') });
      // Mailboxes.
      const brass = B.mat(0x9c7a3c, { metalness: 0.7, roughness: 0.35 });
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
        B.box(-7, 1.5 + i * 0.4, -6.86, 1.88 + i * 0.4, 1.1 + j * 0.3, 1.37 + j * 0.3, brass, null, false);
        B.box(-6.87, 1.66 + i * 0.4, -6.85, 1.72 + i * 0.4, 1.18 + j * 0.3, 1.2 + j * 0.3, dark, null, false);
      }
      B.solid(-7, 1.5, -6.6, 3.2, 'obst');
      B.act({ x: -6.1, z: 2.3, r: 1.0, label: 'Relever le courrier', act: (s) => {
        if (!s.flags.cheque && rand() < 0.25) { s.flags.cheque = true; s.game.addMoney(20); s.game.audio.cash(); s.game.hud.toast('Une enveloppe sans nom, vingt euros dedans et un mot de Lulu : « Pour le métro. » +20 €'); return; }
        s.game.hud.toast(rand.pick(MAIL));
      } });
      // Notice board.
      B.plane(6.98, 1.65, 1.5, 1.0, 0.75, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: textBoard(NOTICES.map((n) => '• ' + n.slice(0, 34) + '…'), { bg: '#c9a46b', fg: '#2b1d0e', title: 'COPROPRIÉTÉ', titleColor: '#5d1010', font: 20 }) }));
      B.act({ x: 6.2, z: 1.5, r: 0.9, label: 'Lire le panneau de la copropriété', act: (s) => s.game.hud.toast(rand.pick(NOTICES)) });
      // Staircase.
      const stone = B.mat(0xcfc6b4, { roughness: 0.7 });
      for (let i = 0; i < 15; i++) B.box(4.6, 3 + i * 0.36, 6.95, 3.36 + i * 0.36, 0, 0.18 * (i + 1), stone, null, i < 5);
      B.solid(4.6, 3, 7, 8.5, 'obst');
      for (let i = 0; i < 6; i++) B.cyl(4.55, 3.2 + i * 1.0, 0.025, 0.18 * (i * 2.8 + 1), 0.18 * (i * 2.8 + 1) + 0.95, dark, null, 6);
      B.act({ x: 4.0, z: 3.4, r: 0.9, label: 'Monter à pied (3e étage)', act: (s) => {
        s.doAction('Les marches… trois étages…', 3, () => { s.game.player.stamina = 0.15; ride(s, 0, 10.2, 0, 'Essoufflé, vous arrivez au 3e.'); }, { anim: 'run' });
      } });
      B.light(0, 4, 0xfff0d8, 22);
      // ---- The flat -------------------------------------------------------
      // Entrance: console with a pocket tray, coat rack.
      B.box(-6.95, 9.6, -6.4, 10.9, 0.78, 0.82, wood, 'obst');
      for (const z of [9.7, 10.8]) B.box(-6.9, z - 0.03, -6.86, z + 0.03, 0, 0.78, wood, null, false);
      B.prop(propGroup(B, -6.68, 0.82, 10.2, 0, 0.025, (add) => add(new THREE.CylinderGeometry(0.11, 0.08, 0.05, 16), B.mat(0x8d6e63), 0, 0.025, 0)), { half: [0.11, 0.025, 0.11], mass: 0.4, name: 'le vide-poche',
        use: { label: 'Fouiller le vide-poche', cond: (ps, p) => !p.data.done, act: (s, p) => { p.data.done = true; s.game.addMoney(5); s.game.audio.cash(); s.game.hud.toast('Des clés, un ticket de métro et 5 € en pièces.'); } } });
      B.cyl(6.4, 10.0, 0.03, 0, 1.85, wood, 'obst', 8);
      for (let k = 0; k < 3; k++) hangGarment(B, 6.4 + Math.cos(k * 2.1) * 0.12, 1.78, 10.0 + Math.sin(k * 2.1) * 0.12, k * 2.1, [0x4e342e, 0x263238, 0x8d1c1c][k], true);
      // Interior walls: living/kitchen | bedroom | bathroom.
      B.wallX(20, -7, 7, wallMat, [[-3, -2], [4, 5]]);
      B.wallZ(2, 20.5, 30, wallMat);
      // Living room.
      const rug = canvasTex(256, 192, (c, w, h) => {
        c.fillStyle = pal.rug[0]; c.fillRect(0, 0, w, h);
        c.strokeStyle = pal.rug[1]; c.lineWidth = 6; c.strokeRect(12, 12, w - 24, h - 24);
        for (let k = 0; k < 6; k++) { c.beginPath(); c.moveTo(w / 2, 30 + k * 4); c.lineTo(w - 40 - k * 6, h / 2); c.lineTo(w / 2, h - 30 - k * 4); c.lineTo(40 + k * 6, h / 2); c.closePath(); c.stroke(); }
      });
      const rugM = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.4), new THREE.MeshStandardMaterial({ map: rug, roughness: 1 }));
      rugM.rotation.x = -Math.PI / 2; rugM.position.set(-3.6, 0.008, 15.5); rugM.receiveShadow = true;
      B.group.add(rugM);
      // TV with channels, console.
      B.box(-7, 14.5, -6.5, 16.5, 0, 0.5, dark, 'obst');
      B.box(-6.98, 14.75, -6.9, 16.25, 0.95, 1.85, B.mat(0x0d0d0d, { roughness: 0.3 }));
      const tvC = document.createElement('canvas'); tvC.width = 320; tvC.height = 180;
      const tvT = tex(tvC);
      const tvState = { ch: 0 };
      const drawCh = () => { drawTV(tvC.getContext('2d'), 320, 180, tvState.ch); tvT.needsUpdate = true; };
      drawCh();
      B.plane(-6.89, 1.4, 15.5, 1.42, 0.82, Math.PI / 2, new THREE.MeshStandardMaterial({ map: tvT, emissive: 0xffffff, emissiveMap: tvT, emissiveIntensity: 0.85 }));
      const zap = (s) => { tvState.ch++; drawCh(); s.game.audio.click(); s.game.hud.toast(`Chaîne ${tvState.ch % TV_CHANNELS.length + 1} : ${TV_CHANNELS[tvState.ch % TV_CHANNELS.length][2]}`); };
      B.act({ x: -6.0, z: 13.6, r: 1.0, label: 'Télé : changer de chaîne', act: zap });
      B.box(-6.85, 16.0, -6.6, 16.3, 0.5, 0.56, B.mat(0xfafafa, { roughness: 0.3 }), null, false);
      B.act({ x: -6.0, z: 17.3, r: 1.0, label: 'Jouer à la console', act: (s) => consoleGame(s) });
      // Sofa facing the TV, cushions to throw.
      const sofa = B.mat(pal.sofa, { roughness: 0.9 });
      B.box(-2.95, 14.0, -2.05, 17.0, 0, 0.42, sofa, 'obst');
      for (let k = 0; k < 3; k++) B.box(-2.93, 14.02 + k, -2.3, 14.98 + k, 0.42, 0.53, sofa);
      B.box(-2.3, 14.0, -2.05, 17.0, 0.42, 0.98, sofa);
      B.box(-2.95, 13.75, -2.05, 14.0, 0, 0.66, sofa, 'obst');
      B.box(-2.95, 17.0, -2.05, 17.25, 0, 0.66, sofa, 'obst');
      for (const z of [14.5, 15.5, 16.5]) B.act({ x: -3.5, z, r: 0.6, label: 'S’asseoir dans le canapé', act: (s) => s.sitAt(-2.55, z, -Math.PI / 2) });
      for (const [z, c] of [[14.4, 0xffc107], [16.6, 0xe0e0e0]]) {
        const cu = B.prop(propGroup(B, -2.45, 0.53, z, 0, 0.2, (add) => add(new THREE.BoxGeometry(0.12, 0.4, 0.4), B.mat(c, { roughness: 1 }), 0, 0.2, 0)), { half: [0.06, 0.2, 0.2], mass: 0.4, name: 'un coussin' });
        cu.obj.rotation.z = 0.25;
      }
      // Coffee table: magazines, remote, mug.
      B.box(-4.95, 14.6, -4.1, 16.4, 0.38, 0.42, B.mat(0x5d4037, { roughness: 0.4 }), 'obst');
      for (const [x, z] of [[-4.9, 14.65], [-4.2, 14.65], [-4.9, 16.3], [-4.2, 16.3]]) B.box(x, z, x + 0.05, z + 0.05, 0, 0.38, dark, null, false);
      for (const [x, z, c, r] of [[-4.6, 15.0, 0xc62828, 0.2], [-4.5, 15.1, 0x1565c0, -0.3]]) {
        B.prop(propGroup(B, x, 0.42, z, r, 0.006, (add) => add(new THREE.BoxGeometry(0.21, 0.012, 0.29), B.mat(c, { roughness: 0.5 }), 0, 0.006, 0)), { half: [0.105, 0.006, 0.145], mass: 0.2, name: 'un magazine',
          use: { label: 'Feuilleter le magazine', act: (s) => s.game.hud.toast(rand.pick(['« Lyon Mag : les 10 meilleures pralines de la ville »', '« Spécial OL : le mercato »', '« Recettes : la quenelle sans stress »'])) } });
      }
      B.prop(propGroup(B, -4.45, 0.42, 15.9, 0.4, 0.011, (add) => add(new THREE.BoxGeometry(0.05, 0.022, 0.17), dark, 0, 0.011, 0)), { half: [0.025, 0.011, 0.085], mass: 0.15, name: 'la télécommande',
        use: { label: 'Zapper avec la télécommande', act: zap } });
      coffeeCup(B, -4.4, 16.2, 0.42);
      // Bookshelf full of books (they fall), window, lamp, paintings.
      shelf(B, -6.9, 19.3, -4.3, 19.9, 2.0, [0x8d1c1c, 0x1b5e20, 0x0d47a1, 0xf9a825, 0x4e342e, 0xeceff1, 0x6a1b9a], 7 + v, 0x5d4037);
      windowView(B, sys, -6.98, 1.65, 12.2, 1.4, 1.5, Math.PI / 2);
      B.cyl(-1.2, 18.7, 0.02, 0, 1.6, dark, null, 6);
      B.cyl(-1.2, 18.7, 0.14, 0, 0.03, dark, null, 16);
      const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.28, 18, 1, true), B.mat(0xfff3d6, { emissive: 0xffd28a, emissiveIntensity: 0.7, side: THREE.DoubleSide }));
      shade.position.set(-1.2, 1.62, 18.7);
      B.group.add(shade);
      painting(B, -6.98, 1.8, 18.0, 1.0, 0.75, Math.PI / 2, 1 + v);
      painting(B, 0, 2.0, 20.38, 1.4, 0.9, Math.PI, 2 + v);
      B.light(-3, 15, 0xffe8c8, 26);
      // ---- Kitchen --------------------------------------------------------
      floorPlane(1, 11, 7, 20, tileTexture('#e8e3d9', '#cfc7b8', 6), 0.25);
      const cab = B.mat(pal.kitchen, { roughness: 0.4 }), worktop = B.mat(0x3e3a36, { roughness: 0.25 });
      B.box(6.3, 11.4, 7, 18.3, 0, 0.88, cab, 'obst');
      B.box(6.2, 11.4, 7, 18.3, 0.88, 0.92, worktop);
      B.box(6.65, 11.4, 7, 16.4, 1.5, 2.2, cab);
      for (let z = 11.9; z < 16.4; z += 0.9) B.box(6.63, z - 0.2, 6.65, z + 0.2, 1.82, 1.86, steel, null, false);
      // Sink.
      B.box(6.35, 12.85, 6.85, 13.55, 0.86, 0.93, steel);
      B.cyl(6.88, 13.2, 0.02, 0.92, 1.22, steel, null, 8);
      B.box(6.6, 13.17, 6.88, 13.23, 1.18, 1.22, steel, null, false);
      B.act({ x: 5.7, z: 13.2, r: 0.9, label: 'Faire la vaisselle', act: (s) => s.doAction('Éponge, mousse, rinçage…', 3, () => s.game.hud.toast('La vaisselle est faite. Personne ne vous dira merci.'), { heading: Math.PI / 2, sound: () => s.game.audio.noiseBurst(3, 2500, 0.08) }) });
      // Hob and oven.
      B.box(6.32, 14.75, 6.96, 15.65, 0.925, 0.945, dark);
      for (const [dx, dz] of [[-0.15, -0.2], [0.15, -0.2], [-0.15, 0.2], [0.15, 0.2]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.008, 4, 20), B.mat(0x555555, { metalness: 0.5 }));
        ring.rotation.x = Math.PI / 2; ring.position.set(6.64 + dx, 0.95, 15.2 + dz);
        B.group.add(ring);
      }
      B.plane(6.29, 0.45, 15.2, 0.8, 0.55, -Math.PI / 2, B.mat(0x111111, { roughness: 0.1, metalness: 0.4 }));
      B.act({ x: 5.7, z: 15.2, r: 0.9, label: 'Cuisiner une tarte aux pralines', act: (s) => {
        s.game.audio.sizzle(2);
        s.doMeter('La tarte dore… sortez-la au bon moment !', 0.24, [0.6, 0.78], (res) => {
          if (res === 'parfait') s.heal(40, 'Tarte aux pralines parfaite, rose et fondante (+40 santé).');
          else if (res === 'tôt') s.heal(15, 'Pas assez cuite, mais ça se mange (+15 santé).');
          else { s.heal(5, 'Carbonisée. L’alarme incendie hurle (+5 santé).'); s.game.audio.alarm(); }
        });
      } });
      // Coffee machine, microwave.
      B.box(6.5, 11.95, 6.88, 12.35, 0.92, 1.32, dark);
      B.act({ x: 5.7, z: 12.15, r: 0.7, label: 'Se faire un café', act: (s) => s.doAction('Pschhh… le café coule.', 2.4, () => { s.game.player.stamina = 1; s.game.hud.toast('Un serré. Endurance au maximum.'); }, { heading: Math.PI / 2, sound: () => s.game.audio.noiseBurst(2.2, 1200, 0.1) }) });
      B.box(6.4, 16.8, 6.95, 17.6, 0.92, 1.26, steel);
      B.plane(6.39, 1.09, 17.15, 0.38, 0.24, -Math.PI / 2, B.mat(0x101010, { roughness: 0.1 }));
      B.act({ x: 5.7, z: 17.2, r: 0.8, label: 'Réchauffer les restes au micro-ondes', act: (s) => s.doAction('Vrrrrr…', 3, () => { s.game.audio.beep(); s.heal(15, 'Gratin dauphinois réchauffé (+15 santé).'); }, { heading: Math.PI / 2, sound: () => s.game.audio.noiseBurst(3, 300, 0.08) }) });
      // Fridge with a door that opens.
      const fridgeMat = B.mat(0xe8e8e8, { roughness: 0.3, metalness: 0.2 });
      B.box(6.25, 18.35, 7.0, 19.3, 0, 1.95, fridgeMat, 'obst');
      const inside = B.plane(6.24, 1.0, 18.82, 0.86, 1.8, -Math.PI / 2, B.mat(0xffffff, { emissive: 0xe3f2fd, emissiveIntensity: 0.9 }));
      inside.visible = false;
      for (let k = 0; k < 6; k++) B.box(6.3, 18.45 + (k % 3) * 0.28, 6.45, 18.65 + (k % 3) * 0.28, 0.5 + Math.floor(k / 3) * 0.6, 0.65 + Math.floor(k / 3) * 0.6, B.mat([0xfff176, 0xef5350, 0x81c784, 0xffffff, 0x8d6e63, 0x4fc3f7][k]), null, false);
      const hinge = new THREE.Group();
      hinge.position.set(6.2, 0, 18.35);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.93, 0.95), fridgeMat);
      door.position.set(0, 0.98, 0.475);
      door.castShadow = true;
      hinge.add(door);
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.5, 0.03), steel);
      handle.position.set(-0.04, 1.1, 0.85);
      hinge.add(handle);
      B.group.add(hinge);
      const fridge = { open: false, k: 0 };
      B.fridge = { fridge, hinge, inside };
      B.act({ x: 5.5, z: 18.85, r: 0.9, cond: () => !fridge.open, label: 'Ouvrir le frigo', act: (s) => { fridge.open = true; inside.visible = true; s.game.audio.door(); } });
      B.act({ x: 5.5, z: 18.85, r: 0.9, cond: () => fridge.open, label: 'Se servir dans le frigo', act: (s) => {
        const it = rand.pick([['un yaourt à la praline', 10], ['un bout de saint-marcellin', 8], ['une part de tarte d’hier', 15], ['des cornichons (beurk)', 1], ['une bière bien fraîche', 0]]);
        s.doAction(`Vous prenez ${it[0]}…`, 1.5, () => {
          if (it[1]) s.heal(it[1], `Miam, ${it[0]} (+${it[1]} santé).`);
          else { s.game.player.stamina = 1; s.game.cam.drunk = 8; s.game.hud.toast('Une bière bien fraîche. La pièce tangue un peu.'); }
          fridge.open = false; inside.visible = false; s.game.audio.door();
        }, { heading: Math.PI / 2 });
      } });
      // Kitchen table: plates, glasses, apples.
      table(B, 2.6, 14.2, 0xfafafa, 0x333333, 1.2, 1.2);
      chair(B, 3.2, 13.85, pal.chair, -1);
      chair(B, 3.2, 15.75, pal.chair, 1);
      for (const [x, z] of [[2.95, 14.55], [3.45, 15.05]]) {
        B.prop(propGroup(B, x, 0.77, z, 0, 0.01, (add) => add(new THREE.CylinderGeometry(0.12, 0.1, 0.02, 20), porcelain, 0, 0.01, 0)), { half: [0.12, 0.01, 0.12], mass: 0.4, name: 'une assiette', fragile: true, color: 0xffffff });
        B.prop(propGroup(B, x + 0.18, 0.77, z - 0.12, 0, 0.05, (add) => add(new THREE.CylinderGeometry(0.035, 0.03, 0.1, 12), new THREE.MeshStandardMaterial({ color: 0xd6eaf8, transparent: true, opacity: 0.45, roughness: 0.05 }), 0, 0.05, 0)), { half: [0.035, 0.05, 0.035], mass: 0.2, name: 'un verre', fragile: true, color: 0xd6eaf8 });
      }
      for (let k = 0; k < 3; k++) {
        B.prop(propGroup(B, 3.2 + k * 0.09, 0.77, 14.75 + (k % 2) * 0.08, 0, 0.04, (add) => add(new THREE.SphereGeometry(0.042, 10, 8), B.mat(k === 1 ? 0x9ccc65 : 0xc62828, { roughness: 0.4 }), 0, 0.04, 0)), { half: [0.04, 0.04, 0.04], mass: 0.15, name: 'une pomme',
          use: { label: 'Croquer la pomme', act: (s, p) => { s.game.props.breakProp(B, p); s.heal(3, 'Croc ! (+3 santé)'); } } });
      }
      // ---- Bedroom --------------------------------------------------------
      B.box(-6.9, 25.6, -4.9, 29.9, 0, 0.35, wood, 'obst');
      B.box(-6.9, 29.75, -4.9, 29.95, 0.35, 1.15, wood);
      B.box(-6.85, 25.65, -4.95, 29.75, 0.35, 0.55, B.mat(0xf5f5f5, { roughness: 0.9 }));
      B.box(-6.88, 25.62, -4.92, 28.6, 0.55, 0.63, B.mat(pal.duvet, { roughness: 0.95 }));
      for (const x of [-6.4, -5.4]) B.prop(propGroup(B, x, 0.55, 29.3, 0, 0.07, (add) => add(new THREE.BoxGeometry(0.6, 0.14, 0.38), B.mat(0xffffff, { roughness: 1 }), 0, 0.07, 0)), { half: [0.3, 0.07, 0.19], mass: 0.5, name: 'un oreiller' });
      B.act({ x: -3.8, z: 27.4, r: 1.1, label: 'Dormir jusqu’au matin (sauvegarde)', act: (s) => sleep(s, -5.9, 27.4) });
      B.box(-4.75, 29.2, -4.3, 29.8, 0, 0.55, wood, 'obst');
      B.cyl(-4.52, 29.5, 0.08, 0.55, 0.58, dark, null, 12);
      const ls = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.18, 16, 1, true), B.mat(0xfff3d6, { emissive: 0xffd28a, emissiveIntensity: 0.6, side: THREE.DoubleSide }));
      ls.position.set(-4.52, 0.9, 29.5);
      B.group.add(ls);
      B.cyl(-4.52, 29.5, 0.012, 0.58, 0.82, dark, null, 6);
      B.prop(propGroup(B, -4.55, 0.55, 29.3, Math.PI, 0.04, (add) => {
        add(new THREE.BoxGeometry(0.13, 0.08, 0.06), dark, 0, 0.04, 0);
        add(new THREE.PlaneGeometry(0.1, 0.04), B.mat(0x000000, { emissive: 0xff1744, emissiveIntensity: 1.2 }), 0, 0.045, 0.031);
      }), { half: [0.065, 0.04, 0.03], mass: 0.2, name: 'le réveil',
        use: { label: 'Regarder le réveil', act: (s) => { const t = s.game.sky.time, h = Math.floor(t), m = Math.floor((t - h) * 60); s.game.hud.toast(`Le réveil affiche ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}.`); } } });
      // Wardrobe: every outfit is yours at home.
      B.box(1.4, 21.0, 2.35, 23.8, 0, 2.3, wood, 'obst');
      B.box(1.38, 22.38, 1.4, 22.42, 0.2, 2.1, dark, null, false);
      B.act({ x: 0.7, z: 22.4, r: 1.0, label: 'Garde-robe : changer de tenue', act: (s) => wardrobe(s) });
      // Desk with a computer.
      B.box(-6.95, 21.0, -6.15, 22.8, 0.72, 0.76, wood, 'obst');
      for (const z of [21.05, 22.7]) B.box(-6.9, z, -6.85, z + 0.05, 0, 0.72, dark, null, false);
      laptop(B, -6.5, 21.9, -Math.PI / 2, 0.76);
      chair(B, -5.6, 21.9, pal.chair, 0);
      B.act({ x: -5.5, z: 21.4, r: 0.8, label: 'Allumer l’ordinateur', act: (s) => computer(s) });
      windowView(B, sys, -6.98, 1.65, 24.2, 1.3, 1.5, Math.PI / 2);
      painting(B, -5.9, 1.75, 29.97, 1.2, 0.7, Math.PI, 3 + v);
      const cat = makeCat(B, pal.cat);
      cat.act = B.act({ x: cat.x, z: cat.z, r: 0.9, label: 'Caresser le chat', act: (s) => {
        s.game.audio.noiseBurst(1.6, 140, 0.12, 0.9);
        s.heal(2, rand.pick(['Ronron… Le chat se frotte contre vos jambes (+2 santé).', 'Le chat vous mordille la main, puis ronronne (+2 santé).', 'Le chat se roule sur le dos. C’est un piège, mais c’est mignon (+2 santé).']));
      } });
      B.cat = cat;
      B.light(-3, 25, 0xffe2c0, 20);
      // ---- Bathroom -------------------------------------------------------
      floorPlane(2.6, 20.6, 7, 30, tileTexture('#e3f2fd', '#bbdefb', 6), 0.2);
      B.box(6.25, 29.2, 6.75, 29.95, 0, 0.42, porcelain);
      B.box(6.2, 29.62, 6.8, 29.95, 0.42, 0.85, porcelain);
      B.act({ x: 6.4, z: 28.0, r: 0.9, label: 'Utiliser les toilettes', act: (s) => {
        const pl = s.game.player;
        pl.x = B.ox + 6.5; pl.z = B.oz + 29.1;
        s.doAction('Occupé…', 4, () => { s.game.audio.flush(); s.heal(10, 'Ahhh… (+10 santé)'); s.flags.washed = false; }, { anim: 'sit', heading: Math.PI });
      } });
      B.box(5.4, 21.0, 7.0, 22.6, 0, 0.08, porcelain, null, false);
      B.plane(5.4, 1.1, 21.8, 1.6, 2.1, Math.PI / 2, new THREE.MeshStandardMaterial({ color: 0xd6eaf8, transparent: true, opacity: 0.25, roughness: 0.05, side: THREE.DoubleSide }));
      B.cyl(6.85, 21.8, 0.012, 0.08, 2.1, steel, null, 6);
      B.cyl(6.75, 21.8, 0.09, 2.05, 2.1, steel, null, 16);
      B.act({ x: 4.7, z: 21.8, r: 0.9, label: 'Prendre une douche', act: (s) => {
        const pl = s.game.player;
        pl.x = B.ox + 6.2; pl.z = B.oz + 21.8;
        s.game.audio.noiseBurst(5, 3000, 0.1, 0.4);
        s.doAction('Douche bien chaude…', 5, () => { s.flags.washed = true; s.game.player.stains.clear(); s.game.audio.melody(); s.game.hud.toast('Tout propre ! Vous chantez faux, mais avec conviction.'); }, {
          anim: 'idle', heading: -Math.PI / 2,
          tick: (dt) => { if (rand() < dt * 6) s.game.effects.tyreSmoke(new THREE.Vector3(B.ox + 6.2 + rand.range(-0.4, 0.4), 1.6 + rand(), B.oz + 21.8 + rand.range(-0.4, 0.4))); },
        });
      } });
      B.box(2.62, 25.0, 2.98, 25.8, 0.8, 0.92, porcelain, 'obst');
      B.cyl(2.7, 25.4, 0.015, 0.92, 1.1, steel, null, 6);
      const mirror = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.9), new THREE.MeshStandardMaterial({ color: 0xc9d6dc, metalness: 0.55, roughness: 0.12, emissive: 0x31393d, emissiveIntensity: 0.6 }));
      mirror.position.set(2.62, 1.6, 25.4); mirror.rotation.y = Math.PI / 2;
      B.group.add(mirror);
      B.act({ x: 3.8, z: 25.4, r: 0.8, label: 'Se brosser les dents', act: (s) => s.doAction('Brosse, brosse, brosse…', 3, () => { s.flags.washed = true; s.game.hud.toast('Haleine fraîche, mains lavées. Prêt à affronter Lyon.'); }, { heading: -Math.PI / 2, sound: () => s.game.audio.noiseBurst(3, 4000, 0.06, 0.6, 'highpass') }) });
      B.prop(propGroup(B, 2.82, 0.92, 25.65, 0.5, 0.05, (add) => {
        add(new THREE.SphereGeometry(0.05, 12, 10), B.mat(0xffeb3b, { roughness: 0.4 }), 0, 0.04, 0);
        add(new THREE.SphereGeometry(0.03, 10, 8), B.mat(0xffeb3b, { roughness: 0.4 }), 0, 0.09, 0.03);
        add(new THREE.ConeGeometry(0.012, 0.03, 6), B.mat(0xff6f00), 0, 0.09, 0.065, Math.PI / 2);
      }), { half: [0.05, 0.05, 0.06], mass: 0.1, name: 'le canard en plastique', use: { label: 'Faire couiner le canard', act: (s) => { s.game.audio.tone(1400, 0.15, 0.08, 'square', 0, 500); s.game.audio.tone(1100, 0.12, 0.06, 'square', 0.15, 300); } } });
      B.box(6.4, 24.1, 7.0, 24.8, 0, 0.85, porcelain, 'obst');
      const porthole = new THREE.Mesh(new THREE.CircleGeometry(0.2, 24), B.mat(0x263238, { roughness: 0.1, metalness: 0.5 }));
      porthole.position.set(6.39, 0.45, 24.45); porthole.rotation.y = -Math.PI / 2;
      B.group.add(porthole);
      B.act({ x: 5.7, z: 24.45, r: 0.8, label: 'Lancer une machine', act: (s) => s.doAction('Lessive, programme 40°…', 2, () => { s.game.audio.noiseBurst(6, 120, 0.15); s.game.hud.toast('La machine tourne. Ça vibre jusque dans le salon.'); }, { heading: Math.PI / 2 }) });
      for (const [x, z] of [[0, 4], [-3, 15], [-3, 25], [4, 15], [4.8, 25]]) pendant(B, x, z);
      B.spot(0, 5);
    },
    update(s, dt) {
      const B = s.current.B, pl = s.game.player;
      updateCat(s, dt);
      // The fridge door swings and closes itself when you walk away.
      const f = B.fridge;
      if (f.fridge.open && Math.hypot(pl.x - B.ox - 5.5, pl.z - B.oz - 18.85) > 2.2) { f.fridge.open = false; f.inside.visible = false; }
      f.fridge.k += ((f.fridge.open ? 1 : 0) - f.fridge.k) * Math.min(1, dt * 6);
      f.hinge.rotation.y = -1.75 * f.fridge.k;
    },
  };
}

function sleep(s, x, z) {
  const g = s.game, pl = g.player;
  if (g.police.wanted > 0) { g.hud.toast('Impossible de dormir avec la police aux trousses.'); return; }
  pl.x = s.current.B.ox + x; pl.z = s.current.B.oz + z;
  s.doAction('Zzz…', 2.5, () => {
    g.hud.fade(1.4, () => {
      g.sky.time = 8;
      pl.x = s.current.B.ox - 3.5; pl.z = s.current.B.oz + z;
      pl.heading = -Math.PI / 2;
      pl.health = 100;
      pl.stamina = 1;
      g.persist();
      g.hud.toast('Bien dormi ! Il est 8 h. Partie sauvegardée.');
    });
  }, { anim: 'dead', y: 0.6, heading: Math.PI });
}

function wardrobe(s) {
  if (s.game.wardrobe) { s.game.wardrobe.openHome(s); return; }
  const g = s.game, pl = g.player;
  g.hud.shop('Garde-robe', 'Chez vous, tout est gratuit. Changer de tenue fait perdre la police de vue.', OUTFITS.map((o) => ({
    label: o.label.replace(/ \(gratuit\)/, ''), price: 0,
    action: () => {
      g.hud.closeShop();
      s.doAction('Vous vous changez…', 2, () => {
        pl.setOutfit(o.outfit);
        if (g.police.wanted > 0 && o.id !== 'nicolito') { g.police.setWanted(g.police.wanted - 1); g.hud.toast('Nouveau look : −1 étoile.'); }
        else g.hud.toast('Parfait.');
      });
      return true;
    },
  })));
}

function computer(s) {
  const g = s.game;
  g.hud.shop('Ordinateur', 'Le Wi-Fi du voisin s’appelle « Praline_Box_42 ».', [
    { label: 'Forum « Pralines de Lyon » : chercher des indices', price: 0, action: () => { g.hud.closeShop(); s.doAction('Vous lisez le forum…', 2.5, () => revealPralines(s, 2, 'Forum')); return true; } },
    { label: 'Regarder des vidéos de chats (+5 santé)', price: 0, action: () => { g.hud.closeShop(); s.doAction('Une vidéo… puis dix…', 3, () => s.heal(5, 'L’âme apaisée (+5 santé).')); return true; } },
    { label: 'Parier 10 € sur le prochain match de l’OL', price: 10, action: () => {
      if (g.money < 10) { g.hud.toast('Pas assez d’argent.'); return false; }
      g.addMoney(-10); g.hud.closeShop();
      if (rand() < 0.45) { g.addMoney(25); g.audio.cash(); g.hud.toast('Gagné ! L’OL l’emporte 2-0. +25 €'); } else { g.audio.fail(); g.hud.toast('Perdu. Match nul 0-0 sous la pluie.'); }
      return true;
    } },
  ]);
}

function consoleGame(s) {
  const g = s.game;
  let lap = 0, good = 0;
  const turn = () => s.doMeter(`Course de karts : virage ${lap + 1}/3, freinez au bon moment !`, 0.5, [0.5, 0.66], (res) => {
    lap++;
    if (res === 'parfait') good++;
    if (lap < 3) { turn(); return; }
    if (good === 3) { g.audio.pass(); g.hud.toast('Première place ! Le record du salon est battu.'); }
    else if (good > 0) g.hud.toast(`${good} virage(s) réussi(s) sur 3 : ${4 - good}e place.`);
    else { g.audio.fail(); g.hud.toast('Dernière place. Vous accusez la manette.'); }
  });
  turn();
}

// ---- Bouchon lyonnais -----------------------------------------------------
const BOUCHON_MENU = [
  { label: 'Tablier de sapeur, pommes vapeur', price: 14, heal: 45 },
  { label: 'Quenelle de brochet, sauce Nantua', price: 12, heal: 40 },
  { label: 'Saucisson brioché', price: 9, heal: 25 },
  { label: 'Cervelle de canut', price: 6, heal: 15 },
  { label: 'Tarte aux pralines', price: 6, heal: 15, stamina: true },
  { label: 'Pot de Côtes-du-Rhône (46 cl)', price: 9, drunk: 25 },
  { label: 'Petit café', price: 2, stamina: true },
];

function bouchonMenu(s) {
  const g = s.game;
  g.hud.shop('Le mâchon du jour', 'Le patron : « On mange quoi, mon gone ? »', BOUCHON_MENU.map((m) => ({
    label: m.label, price: m.price,
    action: () => {
      if (g.money < m.price) { g.hud.toast('Le patron : « Pas de sous, pas de quenelle. »'); g.audio.fail(); return false; }
      g.addMoney(-m.price); g.audio.cash(); g.hud.closeShop();
      s.flags.receipt = true;
      s.doAction(m.drunk ? 'Glou glou…' : 'Vous mangez au comptoir…', m.drunk ? 2 : 3.5, () => {
        if (m.heal) s.heal(m.heal);
        if (m.stamina) g.player.stamina = 1;
        if (m.drunk) g.cam.drunk = m.drunk;
        g.hud.toast(m.drunk ? 'Un pot de Côtes. Le sol tangue un peu.' : `${m.label} : un régal${m.heal ? ` (+${m.heal} santé)` : ''}.`);
      }, { sound: () => g.audio.gulp() });
      return true;
    },
  })));
}

function babyfoot(s) {
  const g = s.game;
  if (g.money < 2) { g.hud.toast('Il faut 2 € pour la partie.'); return; }
  g.addMoney(-2); g.audio.cash();
  let you = 0, them = 0;
  const round = () => s.doMeter(`Baby-foot ${you} – ${them} : tirez au bon moment !`, 0.55, [0.44, 0.6], (res) => {
    if (res === 'parfait') { you++; g.audio.punch(); }
    else if (rand() < 0.65) them++;
    else you++;
    if (you >= 3 || them >= 3) {
      if (you > them) { g.addMoney(6); g.audio.pass(); g.hud.toast(`Gagné ${you}–${them} ! Le perdant paie la tournée : +6 €.`); }
      else { g.audio.fail(); g.hud.toast(`Perdu ${you}–${them}. « Pas de pissette ! » proteste quelqu’un.`); }
      return;
    }
    round();
  });
  round();
}

function darts(s, B) {
  const g = s.game;
  let n = 0, total = 0;
  const one = () => s.doMeter(`Fléchette ${n + 1}/3 : lâchez au centre`, 0.6, [0.47, 0.55], (res) => {
    const pts = res === 'parfait' ? 50 : rand.int(1, 20) * (rand() < 0.2 ? 3 : 1);
    total += pts; n++;
    const a = rand() * Math.PI * 2, r = res === 'parfait' ? 0.01 : 0.04 + rand() * 0.14;
    const dart = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.003, 0.12, 6), B.mat(0xffd600));
    dart.rotation.z = Math.PI / 2;
    dart.position.set(8.9, 1.73 + Math.sin(a) * r, 6 + Math.cos(a) * r);
    B.group.add(dart);
    B.darts.push(dart);
    while (B.darts.length > 6) B.darts.shift().removeFromParent();
    g.audio.punch();
    if (n < 3) { one(); return; }
    s.flags.dartsBest = Math.max(s.flags.dartsBest || 0, total);
    g.hud.toast(`${total} points ! Meilleur score : ${s.flags.dartsBest}.${total >= 120 ? ' Les habitués applaudissent.' : ''}`);
  });
  one();
}

const SONGS = ['« Le Gone de la Croix-Rousse »', '« Quenelle Blues »', '« Les Pralines roses »', '« Fourvière by Night »', '« Valse des Canuts »'];

function bottleGroup(B, x, y, z, color) {
  return propGroup(B, x, y, z, 0, 0.16, (add) => {
    add(new THREE.CylinderGeometry(0.036, 0.036, 0.2, 12), B.mat(color, { roughness: 0.15, metalness: 0.1 }), 0, 0.1, 0);
    add(new THREE.CylinderGeometry(0.013, 0.03, 0.1, 10), B.mat(color, { roughness: 0.15 }), 0, 0.25, 0);
    add(new THREE.CylinderGeometry(0.037, 0.037, 0.07, 12), B.mat(0xf5ecd7, { roughness: 0.8 }), 0, 0.1, 0);
  });
}

function bouchon() {
  return {
    id: 'bouchon', brand: 'bouchon', size: [18, 16], height: 3.6, generic: 'bouchon',
    welcome: 'Un vrai bouchon : nappes à carreaux, pots de Côtes et habitués au comptoir.',
    build(B) {
      B.shell({ floor: tileTexture('#b5653f', '#9c5434', 5), floorTile: 3, wall: 0xefe3c8, frame: 0x4e342e, signInside: false, panels: false, ceiling: 0xe9dcc0 });
      const wood = B.mat(0x5d3a24, { roughness: 0.55 }), dark = B.mat(0x1c1c1c, { roughness: 0.4 });
      // Old oak beams across the ceiling, warm pendant lamps.
      const beam = B.mat(0x4a2f1d, { roughness: 0.8 });
      for (let z = 1.2; z < 16; z += 1.6) B.box(-9, z - 0.11, 9, z + 0.11, B.H - 0.24, B.H, beam, null, false);
      for (const [x, z] of [[-6.5, 3.5], [-3, 3.5], [1, 3.5], [-6.5, 7.5], [-3, 7.5], [1, 7.5], [1.5, 11], [6, 6]]) pendant(B, x, z, 0.9);
      // Half curtains in red and white checks behind the window.
      const check = tileTexture('#c62828', '#f5f5f5', 10);
      check.repeat.set(4, 1);
      const curtain = new THREE.MeshStandardMaterial({ map: check, roughness: 1, side: THREE.DoubleSide });
      for (const [a, b] of [[-9, -1.2], [1.2, 9]]) B.plane((a + b) / 2, 1.35, 0.06, b - a, 0.7, 0, curtain);
      B.box(-9, 0.04, 9, 0.07, 1.71, 1.74, B.mat(0xb08d57, { metalness: 0.7, roughness: 0.3 }), null, false);
      // Wood panelling.
      for (const side of [-1, 1]) B.box(side * 9 - (side > 0 ? 0.04 : 0), 0.3, side * 9 + (side < 0 ? 0.04 : 0), 16, 0, 1.25, wood, null, false);
      B.box(-9, 15.96, 9, 16, 0, 1.25, wood, null, false);
      // The counter, bottles behind, beer taps.
      B.box(-3, 11.5, 6, 12.5, 0, 1.05, wood, 'obst');
      B.box(-3.05, 11.45, 6.05, 12.55, 1.05, 1.1, B.mat(0x9e9e9e, { metalness: 0.8, roughness: 0.25 }));
      for (const x of [3.5, 4, 4.5]) { B.cyl(x, 12.1, 0.025, 1.1, 1.5, B.mat(0xd4af37, { metalness: 0.9, roughness: 0.2 }), null, 8); B.box(x - 0.03, 11.95, x + 0.03, 12.1, 1.42, 1.48, dark, null, false); }
      for (let lv = 0; lv < 3; lv++) {
        B.box(-3, 15.55, 6, 16, 1.2 + lv * 0.55, 1.24 + lv * 0.55, wood);
        for (let k = 0; k < 13; k++) {
          const x = -2.6 + k * 0.68 + (lv % 2) * 0.2;
          if (x > 5.8) continue;
          const col = [0x4a0e1c, 0x1b3d1b, 0x5c4033, 0xc9b037][(k + lv) % 4];
          B.prop(bottleGroup(B, x, 1.24 + lv * 0.55, 15.78, col), { half: [0.037, 0.16, 0.037], mass: 0.8, name: 'une bouteille de Côtes-du-Rhône', fragile: true, color: col,
            use: { label: 'Boire au goulot', cond: (ps, p) => !p.data.empty, act: (s, p) => { p.data.empty = true; s.doAction('Glou glou glou…', 1.8, () => {
              s.game.cam.drunk = 20; s.game.player.stamina = 1;
              const w = s.watched();
              if (w) { s.game.hud.toast(`${w.name || 'Le patron'} : « Hé ! Ça se paie, ça ! »`); s.alarm(1, 'vol'); }
              else s.game.hud.toast('Personne n’a rien vu. Le sol tangue un peu.');
            }); } } });
        }
      }
      // Pass-through to the kitchen.
      B.plane(-1, 2.6, 15.98, 2.2, 0.8, Math.PI, B.mat(0x2b2b2b, { emissive: 0x442200, emissiveIntensity: 0.4 }));
      // Chalkboard menu.
      B.plane(-8.97, 2.2, 6, 1.6, 1.2, Math.PI / 2, new THREE.MeshStandardMaterial({ map: textBoard(BOUCHON_MENU.map((m) => `${m.label.slice(0, 26)}  ${m.price} €`), { w: 512, h: 400, bg: '#1e2a24', fg: '#f5f5f5', title: 'LE MÂCHON', titleColor: '#ffd54f', font: 20 }), roughness: 0.9 }));
      // Tables with checked cloths, bottles, glasses, bread.
      const cloth = tileTexture('#c62828', '#f5f5f5', 8);
      const clothMat = new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.9 });
      const tables = [[-7.5, 3], [-7.5, 7], [-4, 3], [-4, 7], [0.5, 3], [0.5, 7]];
      tables.forEach(([x, z], i) => {
        dining(B, x, z, 0xf5f5f5, 0x5d3a24);
        const c = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), clothMat);
        c.rotation.x = -Math.PI / 2; c.position.set(x + 0.5, 0.775, z + 0.5);
        B.group.add(c);
        if (i % 2 === 0) B.prop(bottleGroup(B, x + 0.35, 0.77, z + 0.45, 0x4a0e1c), { half: [0.037, 0.16, 0.037], mass: 0.8, name: 'un pot de Côtes', fragile: true, color: 0x4a0e1c,
          use: { label: 'Finir le pot', cond: (ps, p) => !p.data.empty, act: (s, p) => { p.data.empty = true; s.doAction('Glou glou…', 1.5, () => { s.game.cam.drunk = 15; s.game.hud.toast('Fin de pot. Les murs ondulent.'); }); } } });
        for (const dz of [0.25, 0.75]) B.prop(propGroup(B, x + 0.6, 0.77, z + dz, 0, 0.05, (add) => {
          add(new THREE.CylinderGeometry(0.03, 0.02, 0.06, 12), new THREE.MeshStandardMaterial({ color: 0xd6eaf8, transparent: true, opacity: 0.4, roughness: 0.05 }), 0, 0.07, 0);
          add(new THREE.CylinderGeometry(0.003, 0.003, 0.05, 6), new THREE.MeshStandardMaterial({ color: 0xd6eaf8, transparent: true, opacity: 0.5 }), 0, 0.02, 0);
        }), { half: [0.03, 0.05, 0.03], mass: 0.15, name: 'un verre à vin', fragile: true, color: 0xd6eaf8 });
        if (i % 3 === 1) B.prop(propGroup(B, x + 0.3, 0.77, z + 0.7, 0.3, 0.04, (add) => {
          add(new THREE.CylinderGeometry(0.1, 0.08, 0.06, 14), B.mat(0xa1887f, { roughness: 1 }), 0, 0.03, 0);
          for (let k = 0; k < 3; k++) add(new THREE.CapsuleGeometry(0.025, 0.08, 4, 8), B.mat(0xd7a65f, { roughness: 0.9 }), (k - 1) * 0.05, 0.07, 0, Math.PI / 2);
        }), { half: [0.1, 0.04, 0.1], mass: 0.3, name: 'la corbeille à pain', use: { label: 'Manger du pain', cond: (ps, p) => !p.data.eaten, act: (s, p) => { p.data.eaten = true; s.heal(4, 'Du pain frais (+4 santé).'); } } });
      });
      // Table football.
      B.box(5.0, 1.4, 7.6, 2.8, 0.72, 0.8, B.mat(0x2e7d32, { roughness: 0.6 }), 'obst');
      B.box(5.0, 1.35, 7.6, 1.4, 0.75, 1.05, wood);
      B.box(5.0, 2.8, 7.6, 2.85, 0.75, 1.05, wood);
      for (const [x, z] of [[5.05, 1.45], [7.5, 1.45], [5.05, 2.7], [7.5, 2.7]]) B.box(x, z, x + 0.05, z + 0.05, 0, 0.75, wood, null, false);
      for (let r = 0; r < 6; r++) {
        const x = 5.25 + r * 0.42;
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.9, 6), B.mat(0xb0b6ba, { metalness: 0.9, roughness: 0.3 }));
        rod.rotation.x = Math.PI / 2; rod.position.set(x, 1.0, 2.1);
        B.group.add(rod);
        for (let k = 0; k < 3; k++) B.box(x - 0.03, 1.7 + k * 0.4, x + 0.03, 1.76 + k * 0.4, 0.82, 1.03, B.mat(r % 2 ? 0xc62828 : 0x1565c0), null, false);
      }
      B.act({ x: 6.3, z: 3.5, r: 1.0, label: 'Jouer au baby-foot (2 €)', act: (s) => babyfoot(s) });
      // Darts.
      const board = canvasTex(256, 256, (c) => {
        c.fillStyle = '#111'; c.beginPath(); c.arc(128, 128, 126, 0, Math.PI * 2); c.fill();
        for (let k = 0; k < 20; k++) {
          for (const [r0, r1, ca, cb] of [[30, 90, '#f5e6c8', '#111'], [90, 100, '#c62828', '#2e7d32'], [100, 112, '#f5e6c8', '#111'], [20, 30, '#c62828', '#2e7d32']]) {
            c.fillStyle = k % 2 ? ca : cb;
            c.beginPath(); c.arc(128, 128, r1, (k / 20) * Math.PI * 2, ((k + 1) / 20) * Math.PI * 2); c.arc(128, 128, r0, ((k + 1) / 20) * Math.PI * 2, (k / 20) * Math.PI * 2, true); c.fill();
          }
        }
        c.fillStyle = '#2e7d32'; c.beginPath(); c.arc(128, 128, 20, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#c62828'; c.beginPath(); c.arc(128, 128, 9, 0, Math.PI * 2); c.fill();
      });
      const db = new THREE.Mesh(new THREE.CircleGeometry(0.23, 40), new THREE.MeshStandardMaterial({ map: board, roughness: 0.8 }));
      db.position.set(8.95, 1.73, 6); db.rotation.y = -Math.PI / 2;
      B.group.add(db);
      B.box(8.96, 5.7, 9, 6.3, 1.43, 2.03, wood, null, false);
      B.darts = [];
      B.act({ x: 6.6, z: 6, r: 1.0, label: 'Lancer 3 fléchettes', act: (s) => darts(s, B) });
      // Jukebox.
      B.box(-8.95, 0.9, -8.35, 1.9, 0, 1.6, B.mat(0x8d1c1c, { roughness: 0.3, metalness: 0.3 }), 'obst');
      const jb = canvasTex(128, 192, (c, w, h) => {
        const gr = c.createLinearGradient(0, 0, 0, h);
        ['#ff1744', '#ffea00', '#00e5ff', '#d500f9'].forEach((col, i) => gr.addColorStop(i / 3, col));
        c.fillStyle = gr; c.fillRect(0, 0, w, h);
        c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(16, 70, w - 32, 70);
      });
      B.plane(-8.34, 1.0, 1.4, 0.9, 1.2, Math.PI / 2, new THREE.MeshStandardMaterial({ map: jb, emissive: 0xffffff, emissiveMap: jb, emissiveIntensity: 0.7 }));
      B.act({ x: -7.6, z: 1.4, r: 0.9, label: 'Jukebox : mettre une chanson (1 €)', act: (s) => {
        if (s.game.money < 1) { s.game.hud.toast('Il faut 1 €.'); return; }
        s.game.addMoney(-1); s.game.audio.melody();
        s.game.hud.toast(`Le jukebox joue ${rand.pick(SONGS)}. Le patron chantonne.`);
      } });
      // Order at the counter, the till, the staff, the regulars.
      B.act({ x: 0.5, z: 10.6, r: 1.2, label: 'Commander au comptoir', act: (s) => bouchonMenu(s) });
      const t1 = B.till({ x: 2.2, z: 11.0, cash: [180, 450] });
      B.box(2.0, 11.6, 2.4, 11.95, 1.1, 1.35, dark);
      B.npc('cashier', 2.2, 13.2, Math.PI, { till: t1, name: 'Jojo, le patron', outfit: { top: 0xf5f5f5, bottom: 0x1a1a1a, jacket: null, bag: null, legs: 'pants', hat: null, beard: true } });
      B.npc('manager', -1, 13.5, Math.PI, { name: 'Mado, la serveuse', outfit: { female: true, top: 0x1a1a1a, bottom: 0x1a1a1a, jacket: null, bag: null, legs: 'skirt', hat: null } });
      B.npc('customer', -7.0, 2.65, 0, { sit: true });
      B.npc('customer', 1.0, 8.35, Math.PI, { sit: true });
      B.npc('customer', -3.5, 2.65, 0, { sit: true });
      B.npc('customer', 4.5, 10.6, Math.PI);
      for (const [x, z] of [[-2, 9.5], [3, 9.6], [-6, 9], [2.5, 5]]) B.spot(x, z);
      // Toilets in the back corner.
      toilets(B, { x0: -9, x1: -5, z0: 12, z1: 16 }, { z: 11, x0: -8, x1: -7 }, { stalls: [{ x: -6.5 }], staff: 'Le patron', code: '1664', sinks: 1, sinkWall: 'west' });
      B.wallZ(-5, 11, 16, B.mat(0xefe3c8));
      B.light(-4, 5, 0xffd9a8, 30); B.light(3, 6, 0xffd9a8, 26); B.light(1, 13, 0xffe0b0, 22);
    },
  };
}

export const GENERIC = [apartment(0), apartment(1), bouchon()];

export const BOUCHON_NAMES = ['Chez Mémé Paulette', 'Le Bouchon des Canuts', 'Le Gone Gourmand', 'Chez Jojo', 'La Quenelle Dorée', 'Le Mâchon de la Ficelle', 'Aux Trois Pralines', 'Le Petit Guignol', 'Chez Gnafron', 'Le Tablier Rouge'];
