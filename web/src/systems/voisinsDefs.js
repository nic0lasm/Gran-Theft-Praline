// The shops next to the Fnac on the north side of Place Bellecour: a
// Sephora (perfume walls, testers, the Beauty Hub), an Orange shop (the
// queue ticket, the advisers, phones and the TV corner) and a Courir
// (sneaker walls, try-on benches, the stock room). Layout in local metres:
// x across, z from the door inwards.

import * as THREE from 'three';
import { tileTexture, woodTexture } from '../world/brands.js';
import { rand, makeRng } from '../util.js';
import { canvasTex } from './homeDefs.js';
import { chair, screen, productMenu } from './interiorDefs.js';
import { inst, hplane, glowMat } from './quartierDefs.js';
import { bookcase, hangSign, textTex, UNIT } from './fnacDefs.js';

const wrapped = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const buyMenu = (s, title, sub, items) => s.game.hud.shop(title, sub, items.map((it) => ({
  label: it.label, price: it.price,
  action: () => { const ok = s.buy(it.price, () => (it.act ? it.act(s) : s.game.hud.toast(it.msg || `${it.label} : acheté.`)))(); if (ok) s.game.hud.closeShop(); return ok; },
})).concat(items.some((it) => it.steal) ? [{ label: 'Glisser un article dans votre poche (vol)', price: 0, action: () => { const it = items.find((i) => i.steal); s.game.hud.closeShop(); s.steal({ name: it.steal, value: it.price }); return true; } }] : []));

function stripesTex(a = '#0b0b0b', b = '#ffffff', n = 16) {
  return wrapped(canvasTex(256, 64, (c, w, h) => {
    for (let k = 0; k < n; k++) { c.fillStyle = k % 2 ? b : a; c.fillRect((k * w) / n, 0, w / n + 1, h); }
  }));
}

// A mirror framed with bulbs (make-up stations).
function bulbMirror(B, x, y, z, w, h, rot) {
  B.plane(x, y, z, w + 0.12, h + 0.12, rot, B.mat(0x111111));
  const fx = Math.sin(rot) * 0.01, fz = Math.cos(rot) * 0.01;
  B.plane(x + fx, y, z + fz, w, h, rot, new THREE.MeshStandardMaterial({ color: 0xdfe6ea, metalness: 1, roughness: 0.03 }));
  const bulbs = [];
  const ax = Math.cos(rot), az = -Math.sin(rot);
  for (let k = 0; k <= 4; k++) for (const s of [-1, 1]) bulbs.push({ x: x + ax * s * (w / 2 + 0.03) + fx * 2, y: y - h / 2 + (k * h) / 4, z: z + az * s * (w / 2 + 0.03) + fz * 2, c: 0xffffff });
  inst(B, new THREE.SphereGeometry(0.03, 10, 8), bulbs, { mat: new THREE.MeshBasicMaterial({ color: 0xfff3d6 }), cast: false });
}

// Shoes on little wall shelves (face: +1 → towards +x, -1 → towards -x).
function sneakerWall(B, x, z0, z1, face, seed, rows = 5) {
  const rng = makeRng(seed);
  const soles = [], uppers = [], shelves = [];
  for (let r = 0; r < rows; r++) {
    const y = 0.55 + r * 0.42;
    for (let z = z0 + 0.3; z < z1 - 0.2; z += 0.42) {
      shelves.push({ x: x + face * 0.14, y, z, sx: 0.28, sy: 0.02, sz: 0.34, c: 0xf2f2f2 });
      const col = `hsl(${Math.floor(rng() * 360)},${rng() < 0.3 ? 5 : 60}%,${rng() < 0.3 ? 92 : 30 + rng() * 40}%)`;
      soles.push({ x: x + face * 0.15, y: y + 0.03, z, ry: face > 0 ? Math.PI / 2 : -Math.PI / 2, sx: 0.1, sy: 0.035, sz: 0.28, c: rng() < 0.7 ? 0xfafafa : 0x222222 });
      uppers.push({ x: x + face * 0.15, y: y + 0.085, z: z, ry: face > 0 ? Math.PI / 2 : -Math.PI / 2, rx: Math.PI / 2, sx: 1, sy: 1, sz: 1, c: col });
    }
  }
  inst(B, UNIT, shelves, { rough: 0.3 });
  inst(B, UNIT, soles, { rough: 0.6 });
  const g = new THREE.CapsuleGeometry(0.045, 0.14, 4, 10);
  g.scale(1.05, 1, 0.75);
  inst(B, g, uppers, { rough: 0.55 });
}

// ============================================================================
// ---- Sephora -------------------------------------------------------------------
const PERFUMES = [
  ['« Praline Noire »', 'notes de noisette grillée, de vanille… et de fumée de bouchon.'],
  ['« Brume de Saône »', 'frais, aquatique, avec un fond de quai mouillé.'],
  ['« Nuit de Fourvière »', 'encens, cire de cierge, et une pointe de mystère.'],
  ['« Rose des Pentes »', 'rose poudrée, comme un après-midi à la Croix-Rousse.'],
];

function sephora() {
  return {
    id: 'sephora', brand: 'sephora', size: [12, 16], height: 4, gates: true, fragileProducts: true,
    street: { x: 43.0, z: 209.4, nx: -0.702, nz: 0.712, width: 9 }, // 1 rue Stella
    productName: 'un flacon de parfum',
    welcome: 'Sephora : testeurs en libre accès, Beauty Hub au fond à droite.',
    posters: [['Nouveau parfum', '« Praline Noire »'], ['Beauty Hub', 'Maquillage offert dès 30 €'], ['Soin', 'Peau de pêche garantie'], ['Fête des Lumières', 'Coffrets cadeaux']],
    build(B) {
      const stripes = stripesTex(); stripes.repeat.set(8, 1);
      B.shell({ floor: tileTexture('#f6f6f6', '#efefef', 4, 'rgba(0,0,0,0.06)'), floorTile: 3, floorRough: 0.15, wall: 0xffffff, frame: 0x0b0b0b,
        backWallMat: new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.5 }) });
      const black = B.mat(0x0b0b0b, { roughness: 0.35 }), white = B.mat(0xfafafa, { roughness: 0.35 });
      const glassy = new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0.25 });
      // Perfume walls, by brand blocks, lit from above.
      bookcase(B, -6, 1.5, -5.4, 12.5, 2.3, { sides: 1, frame: 0x0b0b0b, palette: ['#f8e6c8', '#e8c9a0', '#c48b9f', '#2b2b2b', '#e0e0e0', '#9fc3d8', '#d4af37'], bookH: [0.1, 0.17], spine: [0.05, 0.08], depth: [0.05, 0.08], pitch: 0.36, name: 'un flacon de parfum', fragile: true, mat: glassy, seed: 501 });
      bookcase(B, 5.4, 1.5, 6, 12.5, 2.3, { sides: -1, frame: 0x0b0b0b, palette: ['#b71c1c', '#ad1457', '#6a1b9a', '#d81b60', '#ffccbc', '#3e2723', '#f8bbd0'], bookH: [0.06, 0.12], spine: [0.025, 0.05], depth: [0.03, 0.06], pitch: 0.3, name: 'un rouge à lèvres', seed: 502 });
      for (const [x, rot, t] of [[-5.38, Math.PI / 2, 'PARFUMS'], [5.38, -Math.PI / 2, 'MAQUILLAGE']]) B.plane(x, 2.75, 7, 4, 0.36, rot, glowMat(textTex(t, '#0b0b0b', '#ffffff', 512, 48, '$px Georgia, serif'), 0.4));
      // Centre gondolas with testers.
      for (const [x, seed] of [[-2.6, 503], [1.4, 504]]) {
        bookcase(B, x, 3, x + 1.2, 10.5, 1.25, { frame: 0xfafafa, palette: ['#f5f5f5', '#212121', '#d4af37', '#f8bbd0', '#90caf9'], bookH: [0.08, 0.15], spine: [0.04, 0.07], depth: [0.05, 0.08], pitch: 0.3, name: 'un produit de beauté', fragile: true, mat: glassy, seed });
        B.box(x - 0.02, 2.98, x + 1.22, 10.52, 1.25, 1.3, black);
      }
      PERFUMES.forEach(([name, notes], i) => {
        const x = i < 2 ? -2.0 : 2.0, z = 4 + (i % 2) * 4.5;
        B.cyl(x, z, 0.035, 1.3, 1.42, glassy, null, 12);
        B.act({ x: i < 2 ? -3.3 : 3.3, z, r: 0.9, label: `Tester le parfum ${name}`, act: (s) => {
          s._spritz = (s._spritz || 0) + 1;
          s.game.audio.noiseBurst(0.3, 5000, 0.12, 0.6, 'highpass');
          s.game.hud.toast(s._spritz > 3 ? `Pschitt ! ${name}. Vous sentez tellement fort que la vendeuse tousse.` : `Pschitt ! ${name} : ${notes}`);
        } });
      });
      B.act({ x: 0, z: 2.4, r: 1.0, label: 'Parfums et maquillage : acheter', act: (s) => buyMenu(s, 'Sephora', 'Les incontournables.', [
        { label: 'Eau de parfum « Praline Noire » 50 ml', price: 98, steal: 'un flacon de parfum' },
        { label: 'Mascara volume XXL', price: 29 },
        { label: 'Palette « Lumières de Lyon »', price: 52 },
        { label: 'Rouge à lèvres « Rose Praline »', price: 24 },
      ]) });
      // Beauty Hub: make-up chair, bulb mirror.
      B.box(2.5, 13.6, 5.8, 14.2, 0, 0.9, white, 'obst');
      bulbMirror(B, 4.1, 1.7, 14.22, 1.6, 1.0, 0);
      inst(B, new THREE.CylinderGeometry(0.012, 0.012, 0.12, 8), Array.from({ length: 14 }, (_, i) => ({ x: 2.8 + i * 0.2, y: 0.96, z: 13.8, c: ['#212121', '#d4af37', '#ad1457'][i % 3] })), { rough: 0.3 });
      B.cyl(4.1, 12.6, 0.25, 0, 0.75, black, 'obst', 16);
      B.cyl(4.1, 12.6, 0.3, 0.75, 0.85, B.mat(0x111111, { roughness: 0.6 }), null, 18);
      hangSign(B, 4.1, 12.4, 'BEAUTY HUB', { w: 2, bg: '#0b0b0b', fg: '#ffffff' });
      B.act({ x: 4.1, z: 11.6, r: 0.9, label: 'Se faire maquiller au Beauty Hub (20 €)', act: (s) => productMenu(s, { name: 'Séance maquillage', price: 20, desc: 'Teint, regard, et une touche de rose praline.' }, () => s.doAction('Pinceau, poudre, mascara…', 6, () => s.game.hud.toast(rand.pick(['Magnifique. Le vigile ne vous reconnaît plus.', 'Smoky eyes parfaits. Prêt pour la Fête des Lumières.', 'Un peu trop de blush. On dirait une praline.'])), { anim: 'sit', heading: 0 })) });
      // A make-up mirror on the right wall.
      bulbMirror(B, 5.36, 1.6, 13.4, 0.9, 0.7, -Math.PI / 2);
      B.act({ x: 4.6, z: 13.0, r: 0.6, label: 'Essayer un rouge à lèvres devant le miroir', act: (s) => s.doAction('Un peu de rouge…', 2, () => s.game.hud.toast('« Rose Praline » : ça vous va très bien.'), { anim: 'selfie', heading: Math.PI / 2 }) });
      // Till (back left).
      B.box(-5, 13, -1.5, 14, 0, 1.0, black, 'obst');
      B.box(-5.05, 12.95, -1.45, 14.05, 1.0, 1.04, white);
      B.box(-3.5, 13.4, -3.0, 13.6, 1.04, 1.35, B.mat(0x222222));
      const t = B.till({ x: -3.25, z: 12.3, cash: [300, 750] });
      B.npc('cashier', -3.25, 14.7, Math.PI, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x0b0b0b, bottom: 0x0b0b0b, hat: null }, till: t, name: 'Camille, à la caisse' });
      B.act({ x: -2.0, z: 12.3, r: 0.8, label: 'Demander un échantillon gratuit', cond: (s) => !s.flags.sample, act: (s) => { s.flags.sample = true; s.heal(4, 'Un échantillon de crème : peau de bébé. (+4 santé)'); } });
      B.npc('seller', -3.8, 6.5, Math.PI / 2, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x0b0b0b, bottom: 0x0b0b0b, hat: null }, name: 'Inès, conseillère beauté' });
      B.npc('seller', 4.6, 12.6, -Math.PI / 2, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x0b0b0b, bottom: 0x0b0b0b, hat: null }, name: 'Léo, maquilleur' });
      B.npc('guard', 2.6, 1.8, Math.PI, { outfit: { hairStyle: 'buzz', jacket: null, bag: null, legs: 'pants', top: 0x0d0d0d, bottom: 0x0d0d0d, hat: null, shoes: 0x111111 }, name: 'Le vigile' });
      for (const [x, z] of [[-4.4, 4], [0, 8], [3.6, 6]]) B.npc('customer', x, z, rand() * 6);
      for (const [x, z] of [[-4.4, 4], [-4.4, 9], [0, 4], [0, 9], [3.6, 5], [3.6, 10], [0, 12]]) B.spot(x, z);
      B.light(-3, 6, 0xffffff, 32); B.light(3, 6, 0xffffff, 32); B.light(0, 13, 0xfff4ec, 28);
    },
  };
}

// ---- Boutique Orange ------------------------------------------------------------
function orangeShop() {
  return {
    id: 'orange', brand: 'orange', size: [12, 14], height: 4,
    street: { x: -34.3, z: 332.5, nx: 0.342, nz: 0.94, width: 8 }, // 50 rue de la République
    productName: 'une coque de téléphone',
    welcome: 'Boutique Orange : prenez un ticket à la borne, un conseiller va vous appeler.',
    posters: [['Fibre', 'Jusqu’à 8 Gbit/s'], ['5G', 'Partout à Lyon'], ['Reprise', 'Votre ancien mobile'], ['Livebox', 'Nouvelle génération']],
    build(B) {
      const wood = new THREE.MeshStandardMaterial({ map: (() => { const t = woodTexture('#c49a6c'); t.repeat.set(4, 4); return t; })(), roughness: 0.55 });
      B.shell({ floor: tileTexture('#e9e5df', '#e3dfd8', 4, 'rgba(0,0,0,0.05)'), floorTile: 4, wall: 0xffffff, frame: 0x1a1a1a });
      const orange = B.mat(0xff7900, { roughness: 0.45 }), black = B.mat(0x111111, { roughness: 0.5 });
      // The queue ticket totem.
      B.box(3.6, 2.0, 4.4, 2.4, 0, 1.5, orange, 'obst');
      screen(B, 4.0, 1.2, 1.98, 0.5, 0.36, Math.PI, (c, w, h) => { c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#ff7900'; c.fillRect(0, 0, w, 28); c.fillStyle = '#111'; c.font = 'bold 18px sans-serif'; c.fillText('Bienvenue', 10, 20); c.fillText('Prendre un ticket', 10, 70); });
      B.act({ x: 4.0, z: 1.4, r: 0.8, label: (s) => (s.flags.orangeTicket ? `Ticket ${s.flags.orangeTicket.label} (patientez…)` : 'Prendre un ticket'), act: (s) => {
        if (s.flags.orangeTicket) { s.game.hud.toast(`Vous avez déjà le ticket ${s.flags.orangeTicket.label}. Patience.`); return; }
        const n = 30 + Math.floor(rand() * 60);
        s.flags.orangeTicket = { label: `A0${n}`, readyAt: s.game.time + 14 + rand() * 10, ready: false };
        s.game.audio.beep();
        s.game.hud.toast(`Ticket A0${n}. Temps d’attente estimé : « quelques minutes ».`);
      } });
      // Phones on wooden tables.
      for (const [x, z, name, price] of [[-3, 4, 'Smartphone 5G « Rhône »', 499], [0.6, 4, 'Smartphone reconditionné', 229], [-3, 7.6, 'Tablette 4G', 399], [0.6, 7.6, 'Montre connectée', 249]]) {
        B.box(x, z, x + 2.2, z + 1.1, 0.74, 0.8, wood, null);
        B.box(x + 0.2, z + 0.2, x + 2.0, z + 0.9, 0, 0.74, B.mat(0xf2f2f2), 'obst');
        const pts = [];
        for (let k = 0; k < 4; k++) pts.push([x + 0.35 + k * 0.5, z + 0.55, Math.PI]);
        const body = [], scr = [];
        pts.forEach(([px, pz], i) => {
          body.push({ x: px, y: 0.9, z: pz, rx: -0.4, sx: 0.075, sy: 0.155, sz: 0.008, c: [0x111111, 0xe0e0e0, 0x37474f, 0x9575cd][i] });
          scr.push({ x: px, y: 0.902, z: pz - 0.006, rx: -0.4, sx: 0.068, sy: 0.142, sz: 0.002, c: [0xff9e40, 0x4fc3f7, 0x81c784, 0xf06292][i] });
        });
        inst(B, UNIT, body, { rough: 0.3, metal: 0.4 });
        inst(B, UNIT, scr, { mat: new THREE.MeshBasicMaterial({ color: 0xffffff }) });
        B.act({ x: x + 1.1, z: z - 0.55, r: 0.9, label: `${name} (${price} €)`, act: (s) => productMenu(s, { name, price, desc: 'Avec forfait, il est moins cher. Sans forfait, il est plus cher. Logique.' }) });
      }
      // Accessories wall (left).
      bookcase(B, -6, 1.5, -5.4, 10.5, 2.2, { sides: 1, frame: 0xffffff, palette: ['#ff7900', '#111111', '#e0e0e0', '#1565c0', '#e91e63', '#2e7d32'], bookH: [0.14, 0.2], spine: [0.07, 0.1], depth: [0.02, 0.03], pitch: 0.34, name: 'une coque de téléphone', seed: 601 });
      B.plane(-5.38, 2.7, 6, 3.4, 0.32, Math.PI / 2, glowMat(textTex('ACCESSOIRES', '#ff7900', '#ffffff', 512, 48), 0.4));
      B.act({ x: -4.6, z: 6, r: 1.0, label: 'Accessoires : coques, chargeurs, écouteurs', act: (s) => buyMenu(s, 'Accessoires', 'Pour habiller et recharger votre mobile.', [
        { label: 'Coque transparente', price: 19, steal: 'une coque de téléphone' },
        { label: 'Chargeur rapide', price: 29 },
        { label: 'Écouteurs sans fil', price: 89 },
        { label: 'Verre trempé (posé)', price: 25, msg: 'Le conseiller le pose sans bulle. Un artiste.' },
      ]) });
      // TV corner (right): TV, the box, a sofa.
      B.box(5.4, 3.5, 6, 6.5, 0, 0.5, B.mat(0xf2f2f2), 'obst');
      B.box(5.94, 3.6, 6, 6.4, 1.0, 2.6, black);
      screen(B, 5.93, 1.8, 5, 2.6, 1.46, -Math.PI / 2, (c, w, h) => { const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#ff7900'); gr.addColorStop(1, '#3e1f00'); c.fillStyle = gr; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 22px sans-serif'; c.fillText('TV d’Orange', 14, 34); c.font = '14px sans-serif'; c.fillText('200 chaînes · replay · 4K', 14, 60); });
      B.box(5.5, 4.6, 5.8, 5.0, 0.5, 0.56, B.mat(0xfafafa));
      B.box(5.48, 4.75, 5.49, 4.85, 0.52, 0.54, B.mat(0xff7900, { emissive: 0xff7900, emissiveIntensity: 1 }));
      B.box(2.6, 4, 3.4, 6, 0, 0.42, B.mat(0x546e7a, { roughness: 0.9 }), 'obst');
      B.box(2.4, 4, 2.6, 6, 0, 0.85, B.mat(0x546e7a, { roughness: 0.9 }));
      B.act({ x: 3.8, z: 5, r: 0.8, label: 'Tester la TV d’Orange (canapé)', act: (s) => { s.sitAt(3.0, 5, Math.PI / 2); s.game.hud.toast(rand.pick(['Vous zappez : un match de l’OL en replay.', 'Une émission de cuisine : la quenelle parfaite.', 'Un documentaire sur les pigeons de Bellecour.'])); } });
      // Charging bar.
      B.box(-5.95, 11.5, -5.4, 12.8, 0.9, 1.0, B.mat(0xfafafa));
      inst(B, new THREE.CylinderGeometry(0.008, 0.008, 0.6, 6), [0, 1, 2, 3].map((k) => ({ x: -5.6, y: 0.7, z: 11.7 + k * 0.3, c: 0x111111 })), { rough: 0.5 });
      B.act({ x: -4.8, z: 12.1, r: 0.8, label: 'Recharger votre téléphone (gratuit)', act: (s) => s.doAction('Le téléphone charge…', 5, () => s.game.hud.toast('Batterie : 100 %. Merci Orange.'), { anim: 'phone', heading: -Math.PI / 2 }) });
      // The advisers' desks at the back.
      for (const [x, k] of [[-2.5, 1], [2.0, 2]]) {
        B.box(x - 0.9, 11, x + 0.9, 11.8, 0, 1.05, wood, 'obst');
        B.box(x - 0.95, 10.95, x + 0.95, 11.85, 1.05, 1.08, B.mat(0xfafafa));
        B.box(x - 0.2, 11.3, x + 0.2, 11.55, 1.08, 1.1, black);
        chair(B, x, 10.3, 0xff7900, 0);
        B.npc('seller', x, 12.5, Math.PI, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x111111, bottom: 0x263238, hat: null }, name: k === 1 ? 'Nadia, conseillère' : 'Thomas, conseiller' });
        B.act({ x, z: 9.8, r: 0.9, label: `Conseiller ${k}`, act: (s) => {
          const t = s.flags.orangeTicket;
          if (!t) { s.game.hud.toast(`${k === 1 ? 'Nadia' : 'Thomas'} : « Il faut d’abord prendre un ticket à l’entrée. »`); return; }
          if (!t.ready) { s.game.hud.toast(`${k === 1 ? 'Nadia' : 'Thomas'} : « Ce n’est pas encore votre tour (ticket ${t.label}). »`); return; }
          s.flags.orangeTicket = null;
          buyMenu(s, `Conseiller ${k}`, 'Que peut-on faire pour vous ?', [
            { label: 'Forfait 5G 100 Go (1er mois)', price: 20, msg: 'Forfait activé : vous captez la 5G jusque dans les traboules.' },
            { label: 'Changer l’écran de votre téléphone', price: 89, msg: 'Écran neuf, sans une rayure.' },
            { label: 'Nouvelle carte SIM', price: 10, msg: 'Nouvelle SIM. Nouveau départ.' },
          ]);
        } });
      }
      hangSign(B, -0.25, 10.4, 'ESPACE CONSEIL', { w: 2.4, bg: '#ff7900', fg: '#ffffff' });
      // Waiting bench.
      B.box(-5.9, 8.4, -5.3, 10.6, 0, 0.45, wood, 'obst');
      B.npc('customer', -5.5, 9.0, Math.PI / 2, { sit: true });
      B.npc('customer', -5.5, 10.0, Math.PI / 2, { sit: true });
      B.npc('seller', 3.0, 1.6, Math.PI, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0xff7900, bottom: 0x263238, hat: null }, name: 'Sami, à l’accueil' });
      for (const [x, z] of [[-1, 3], [1, 9.4]]) B.npc('customer', x, z, rand() * 6);
      for (const [x, z] of [[-1, 3], [1, 3], [-1, 6.6], [1.6, 6.6], [-0.2, 9.4], [3.6, 8.5]]) B.spot(x, z);
      B.light(-2.5, 5, 0xffffff, 30); B.light(2.5, 5, 0xffffff, 30); B.light(0, 11, 0xfff1e0, 26);
    },
    update(s) {
      const t = s.flags.orangeTicket;
      if (t && !t.ready && s.game.time >= t.readyAt) {
        t.ready = true;
        s.game.audio.chime();
        s.game.hud.toast(`« Ticket ${t.label}, au conseiller ${1 + Math.floor(rand() * 2)}, s’il vous plaît. »`);
      }
    },
  };
}

// ---- Courir ---------------------------------------------------------------------------
function courir() {
  return {
    id: 'courir', brand: 'courir', size: [12, 16], height: 4.2,
    street: { x: -9.6, z: 96.8, nx: -0.384, nz: 0.924, width: 9 }, // 25 rue Palais Grillet
    productName: 'une basket',
    welcome: 'Courir : demandez votre pointure, on va voir en réserve.',
    posters: [['Running', 'Nouvelle collection'], ['Rétro', 'Les classiques sont de retour'], ['-30 %', 'Sur la 2e paire'], ['Lyon', 'Run in Lyon : on y sera']],
    build(B) {
      const concrete = tileTexture('#8a8a88', '#858583', 2, 'rgba(0,0,0,0.12)');
      B.shell({ floor: concrete, floorTile: 4, floorRough: 0.7, wall: 0x2b2b2b, frame: 0x1d1d1b, ceiling: 0x1d1d1b });
      const black = B.mat(0x1d1d1b, { roughness: 0.5 }), white = B.mat(0xf2f2f2, { roughness: 0.4 }), red = B.mat(0xe30613, { roughness: 0.5 });
      sneakerWall(B, -6, 1.2, 12.5, 1, 701);
      sneakerWall(B, 6, 1.2, 12.5, -1, 702);
      for (const [x, rot, t] of [[-5.98, Math.PI / 2, 'RUNNING · TRAINING'], [5.98, -Math.PI / 2, 'LIFESTYLE · RÉTRO']]) B.plane(x, 3.1, 7, 4.4, 0.4, rot, glowMat(textTex(t, '#1d1d1b', '#ffffff', 512, 48, 'italic 900 $px "Arial Black", Helvetica, sans-serif'), 0.4));
      // Featured pairs on podiums by the door.
      for (const [x, z, c] of [[-2.2, 2.6, 0xe30613], [2.2, 2.6, 0x1565c0]]) {
        B.cyl(x, z, 0.45, 0, 0.6, white, 'obst', 24);
        B.box(x - 0.06, z - 0.14, x + 0.06, z + 0.14, 0.6, 0.64, B.mat(0xfafafa));
        B.box(x - 0.05, z - 0.11, x + 0.05, z + 0.11, 0.64, 0.72, B.mat(c));
      }
      B.act({ x: 0, z: 2.6, r: 1.2, label: 'Acheter des baskets', act: (s) => buyMenu(s, 'Courir', 'Les nouveautés de la saison.', [
        { label: 'Baskets de running « Gone Runner »', price: 110, steal: 'une paire de baskets', act: (ss) => { ss.game.stats.sneakers = 1; ss.game.hud.toast('Vous les enfilez tout de suite : vous courez plus vite !'); } },
        { label: 'Baskets montantes rétro', price: 130, msg: 'Classe. Les pigeons de Bellecour vous respectent.' },
        { label: 'Chaussettes de sport (lot de 3)', price: 9, msg: 'Trois paires. Une sera perdue dans la semaine.' },
      ]) });
      // Try-on benches with floor mirrors.
      for (const z of [5.5, 9.0]) {
        B.box(-1.5, z, 1.5, z + 0.6, 0, 0.45, B.mat(0x5d4037, { roughness: 0.7 }), 'obst');
        B.box(-1.4, z + 1.5, -0.6, z + 1.55, 0, 0.45, B.mat(0xdfe6ea, { metalness: 1, roughness: 0.04 }));
        B.box(0.6, z + 1.5, 1.4, z + 1.55, 0, 0.45, B.mat(0xdfe6ea, { metalness: 1, roughness: 0.04 }));
      }
      inst(B, UNIT, [[-1, 5.8, 0x1d1d1b], [0.2, 5.8, 0xfafafa], [1.1, 9.3, 0xe30613]].map(([x, z, c]) => ({ x, y: 0.5, z, sx: 0.32, sy: 0.12, sz: 0.2, c })), { rough: 0.8 });
      B.act({ x: 0, z: 4.9, r: 0.9, label: 'Essayer une paire (sur le banc)', act: (s) => { s.sitAt(0, 5.6, Math.PI); s.game.hud.toast(rand.pick(['Elles serrent un peu. « Ça va se faire », dit le vendeur.', 'Parfaites. Vous faites trois pas devant le miroir, très fier.', 'Trop grandes. Vous ressemblez à un clown.'])); } });
      B.box(-0.3, 8.85, 0.3, 9.0, 0.45, 0.47, B.mat(0x9e9e9e, { metalness: 0.7 }));
      B.act({ x: 0, z: 8.4, r: 0.8, label: 'Mesurer votre pointure', act: (s) => s.doAction('Le vendeur mesure votre pied…', 2, () => s.game.hud.toast(`Vous faites du ${rand.pick(['41', '42 et demi', '43', '44', '45'])}. Le pied gauche est plus grand. C’est normal, paraît-il.`), { anim: 'sit', heading: Math.PI }) });
      // A short test track.
      hplane(B, -4.2, 0.012, 7.5, 1.2, 7, new THREE.MeshStandardMaterial({ map: canvasTex(64, 256, (c, w, h) => { c.fillStyle = '#c1440e'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.fillRect(2, 0, 3, h); c.fillRect(w - 5, 0, 3, h); for (let y = 20; y < h; y += 60) c.fillRect(0, y, w, 3); }), roughness: 0.9 }));
      B.act({ x: -4.2, z: 4.4, r: 0.8, label: 'Faire un sprint d’essai sur la piste', act: (s) => s.doAction('Vous sprintez sur place…', 3, () => s.game.hud.toast(s.game.stats.sneakers ? 'Avec vos Gone Runner, vous volez !' : 'Pas mal. Avec des Gone Runner, ce serait mieux.'), { anim: 'run', speed: 6, heading: 0 }) });
      // Till and stock room at the back.
      B.box(-3, 13, 2, 14, 0, 1.0, black, 'obst');
      B.box(-3.05, 12.95, 2.05, 14.05, 1.0, 1.04, red);
      B.box(-1.0, 13.4, -0.5, 13.6, 1.04, 1.35, B.mat(0x222222));
      const t = B.till({ x: -0.75, z: 12.3, cash: [250, 650] });
      B.npc('cashier', -0.75, 14.7, Math.PI, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x1d1d1b, bottom: 0x1d1d1b, hat: 0xe30613 }, till: t, name: 'Rayan, à la caisse' });
      B.plane(4.2, 1.15, 15.98, 1.2, 2.3, Math.PI, B.mat(0x3a3a3a));
      B.plane(4.2, 2.5, 15.97, 1.2, 0.22, Math.PI, glowMat(textTex('RÉSERVE — PERSONNEL', '#e30613', '#ffffff', 256, 48), 0.5));
      B.act({ x: 4.2, z: 14.9, r: 0.9, label: 'Demander votre pointure en réserve', act: (s) => s.doAction('Le vendeur part en réserve…', 5, () => s.game.hud.toast(rand.pick(['Il revient : « On n’a plus que du 46. »', 'Il revient avec la bonne paire, et une autre « au cas où ».', 'Il ne revient pas. On raconte qu’il est toujours en réserve.'])), { anim: 'idle', heading: 0 }) });
      for (const [x, z, h] of [[-3.6, 7, Math.PI / 2], [3.6, 9, -Math.PI / 2]]) B.npc('seller', x, z, h, { outfit: { jacket: null, bag: null, legs: 'pants', top: 0x1d1d1b, bottom: 0x1d1d1b, hat: null }, name: x < 0 ? 'Mehdi, vendeur' : 'Lucie, vendeuse' });
      B.npc('customer', 0.6, 9.3, 0, { sit: true });
      for (const [x, z] of [[-2.5, 11], [2.5, 4.5]]) B.npc('customer', x, z, rand() * 6);
      for (const [x, z] of [[-4.6, 3], [-4.6, 11], [4.6, 3], [4.6, 11], [-2.5, 11], [2.5, 7.6]]) B.spot(x, z);
      B.light(-3, 6, 0xffffff, 32); B.light(3, 6, 0xffffff, 32); B.light(0, 12.5, 0xffffff, 28);
    },
  };
}

export const VOISINS = [sephora(), orangeShop(), courir()];
