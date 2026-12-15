// More places of the story with their insides: the Pralus shop of rue de
// Brest (the real chocolatier, with a stockroom and a safe behind the
// "Réserve" door), the hospital where you wake up after a bad day, and the police
// station where you can turn yourself in, or take back what was seized.
// Layout in local metres: x across, z from the door inwards.

import * as THREE from 'three';
import { T } from '../world/grid.js';
import { Vehicle } from '../entities/vehicle.js';
import { tileTexture, posterTexture } from '../world/brands.js';
import { rand, formatMoney } from '../util.js';
import { PLAYER_OUTFIT, COP_OUTFIT } from '../entities/humanoid.js';
import { canvasTex, painting } from './homeDefs.js';
import { chair, shelf, propGroup, revealPralines, laptop, coffeeCup, hangGarment } from './interiorDefs.js';
import { inst, hplane, glowMat, repeatTex, glass, menu, pastryGeos } from './quartierDefs.js';
import { onSeat, cat, walkCat } from './appartDefs.js';
import { neonTexture, drawNews, gunShape, concreteTexture, brickTexture, stripes } from './lieuxDefs.js';
import { WEAPONS } from './weapons.js';
import { copyMods } from './gunMods.js';

// The Baron's colour, as in missions.js (his vans are recognised by it).
const BARON_GREEN = 0x1f3d2b;
const wrapped = (t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const toWorld = (s, x, z) => ({ x: s.current.B.ox + x, z: s.current.B.oz + z });
const wantedAt = (s, level) => { const d = s.current.door; s.game.police.setWanted(Math.max(s.game.police.wanted, level), d.x, d.z); };

// A live canvas on a plane (screens, displays): returns { c, ctx, tex, mesh }.
function screenPlane(B, x, y, z, w, h, rotY, cw, ch, k = 0.9) {
  const c = document.createElement('canvas');
  c.width = cw; c.height = ch;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = B.plane(x, y, z, w, h, rotY, new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: k }));
  return { c, ctx: c.getContext('2d'), tex, mesh };
}

function marbleTexture(base = '#f4f1ec', vein = 'rgba(120,110,100,0.35)', gold = 'rgba(201,162,39,0.55)') {
  return wrapped(canvasTex(512, 512, (c, w, h) => {
    c.fillStyle = base; c.fillRect(0, 0, w, h);
    for (let k = 0; k < 900; k++) { c.fillStyle = `rgba(0,0,0,${rand() * 0.03})`; c.fillRect(rand() * w, rand() * h, 3, 3); }
    for (let k = 0; k < 14; k++) {
      c.strokeStyle = k % 4 === 0 ? gold : vein; c.lineWidth = rand.range(0.6, 2.2);
      c.beginPath();
      let x = rand() * w, y = 0;
      c.moveTo(x, y);
      while (y < h) { x += rand.range(-30, 30); y += rand.range(20, 50); c.lineTo(x, y); }
      c.stroke();
    }
    c.strokeStyle = 'rgba(0,0,0,0.12)'; c.lineWidth = 2; c.strokeRect(0, 0, w, h);
  }));
}

function sign(B, x, y, z, w, h, rotY, text, bg, fg, font = 'bold 30px Helvetica, Arial, sans-serif') {
  const t = canvasTex(Math.round(256 * w / h), 256, (c, cw, ch) => {
    c.fillStyle = bg; c.fillRect(0, 0, cw, ch);
    c.fillStyle = fg; c.font = font.replace(/\d+px/, `${Math.round(ch * 0.42)}px`); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, cw / 2, ch / 2 + 4);
  });
  return B.plane(x, y, z, w, h, rotY, new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.45, roughness: 0.5 }));
}

// ============================================================================
// ---- Pralus, 32 rue de Brest ------------------------------------------------
// ============================================================================
// The real chocolatier's shop (lettering only, no logo). Facts on the history
// panel from the house's own site: founded in Roanne in 1948 by Auguste
// Pralus, Praluline created in 1955.
const PRALUS_MENU = [
  { label: 'Praluline, la brioche aux pralines roses', price: 12, heal: 30, msg: 'Une Praluline encore tiède : la brioche fond, les pralines croquent (+30 santé).' },
  { label: 'Sachet de pralines roses', price: 8, heal: 10, msg: 'Amandes et noisettes enrobées de sucre rose, croquantes (+10 santé).' },
  { label: 'Barre Infernale', price: 16, heal: 20, msg: 'Praliné, noisettes et chocolat : un lingot. Il en reste la moitié pour plus tard (+20 santé).' },
  { label: 'Chocolat chaud', price: 5, heal: 8, drink: true, msg: 'Épais, presque trop. Parfait pour décembre (+8 santé).' },
];

const PRALUS_TASTE = [
  'Un morceau de Praluline : brioche filante, pralines croquantes. Vous comprenez pourquoi Lulu en vend jusqu’à Hong Kong.',
  'La vendeuse vous tend un carré de chocolat noir. Puissant, presque fumé.',
  'Une praline rose. Le sucre craque, l’amande est grillée juste ce qu’il faut.',
];

const PRALUS_MAILS = [
  '« De : Logistique Roanne. Le fourgon blindé passera jeudi vers 15 h pour la recette des fêtes. Préparez les sacs. »',
  '« De : la responsable. Rappel : la porte de la réserve reste FERMÉE. Encore un vol à l’étalage samedi. »',
  '« De : Commandes entreprises. 300 Pralulines pour un comité d’entreprise, livraison le 18. »',
  '« De : le commissariat. Suite au braquage, nous vous conseillons d’équiper la boutique d’un sas. »',
];

function historyTexture() {
  return canvasTex(256, 320, (c, w, h) => {
    c.fillStyle = '#f3ead8'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#2b1810'; c.lineWidth = 10; c.strokeRect(5, 5, w - 10, h - 10);
    c.fillStyle = '#2b1810'; c.textAlign = 'center';
    c.font = 'bold 26px Georgia, serif'; c.fillText('PRALUS', w / 2, 52);
    c.font = 'italic 15px Georgia, serif'; c.fillText('Depuis 1948', w / 2, 76);
    c.font = '14px Georgia, serif';
    ['1948 : Auguste Pralus ouvre', 'sa pâtisserie à Roanne.', '', '1955 : naissance de la', 'Praluline, brioche aux', 'pralines roses.', '', 'Recette inchangée', 'depuis.'].forEach((l, i) => c.fillText(l, w / 2, 112 + i * 20));
    c.fillStyle = '#d81b60'; for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(w / 2 - 54 + k * 18, h - 28, 5, 0, Math.PI * 2); c.fill(); }
  });
}

function pralusCctv(B, s, t) {
  const { ctx: c, c: cv } = B.cctv, w = cv.width, h = cv.height;
  if (B.camerasDown) {
    c.fillStyle = '#0d47a1'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff'; c.font = 'bold 34px monospace'; c.textAlign = 'center'; c.fillText('PAS DE SIGNAL', w / 2, h / 2 + 10);
    c.textAlign = 'left';
  } else {
    const names = ['CAM 1 BOUTIQUE', 'CAM 2 CAISSE', 'CAM 3 ENTRÉE', 'CAM 4 RÉSERVE'];
    for (let k = 0; k < 4; k++) {
      const x0 = (k % 2) * w / 2, y0 = Math.floor(k / 2) * h / 2;
      c.fillStyle = '#20262b'; c.fillRect(x0, y0, w / 2, h / 2);
      c.fillStyle = '#3c454c'; c.fillRect(x0 + 10, y0 + h / 2 - 50, w / 2 - 20, 40);
      c.fillStyle = '#56616a'; for (let q = 0; q < 3; q++) c.fillRect(x0 + 30 + q * 70, y0 + 40 + ((q + k) % 2) * 10, 30, h / 2 - 100);
      // A moving silhouette (customers, or you).
      const px = x0 + 40 + ((t * 30 + k * 60) % (w / 2 - 80));
      c.fillStyle = k === 3 ? '#64b5f6' : '#9aa5ad';
      c.beginPath(); c.arc(px, y0 + 70, 8, 0, Math.PI * 2); c.fill(); c.fillRect(px - 8, y0 + 78, 16, 30);
      for (let q = 0; q < 80; q++) { c.fillStyle = `rgba(255,255,255,${rand() * 0.08})`; c.fillRect(x0 + rand() * w / 2, y0 + rand() * h / 2, 2, 1); }
      c.fillStyle = '#e8f5e9'; c.font = '13px monospace'; c.fillText(names[k], x0 + 8, y0 + 18);
      if (Math.floor(t * 2) % 2) { c.fillStyle = '#e53935'; c.beginPath(); c.arc(x0 + w / 2 - 16, y0 + 14, 5, 0, Math.PI * 2); c.fill(); }
      c.strokeStyle = '#000'; c.lineWidth = 3; c.strokeRect(x0, y0, w / 2, h / 2);
    }
  }
  B.cctv.tex.needsUpdate = true;
  void s;
}

function pralusCameras(s, B) {
  const g = s.game;
  if (B.camerasDown) { g.hud.toast('L’enregistreur est déjà débranché : les écrans affichent « pas de signal ».'); return; }
  s.doAction('Vous débranchez l’enregistreur…', 2.5, () => {
    B.camerasDown = true;
    for (const c of B.cameras) c.alive = false;
    g.hud.toast('Caméras coupées : si la police vient, elle n’aura pas d’images.');
    pralusSpotted(s, B);
  }, { anim: 'work', heading: -Math.PI / 2 });
}

// The staff or the guard caught you in the stockroom.
function pralusSpotted(s, B) {
  const w = s.watched();
  if (!w) return false;
  for (const n of s.npcs) if (n.role === 'guard' && !n.ped.dead) n.state = 'hostile';
  s.game.hud.toast(`${w.name || 'Le vigile'} : « Hé ! La réserve, c’est interdit au public ! »`);
  B.spotted = true;
  return true;
}

function crackSafe(s, B) {
  const g = s.game;
  if (B.safeOpen) { g.hud.toast('Le coffre est vide. Vous avez déjà tout pris.'); return; }
  if (pralusSpotted(s, B)) return;
  const back = onSeat(s, 6.5, 14.25, 0);
  const zones = [[0.3, 0.38], [0.56, 0.63], [0.72, 0.78]];
  let fails = 0;
  g.hud.toast('Oreille collée au coffre, vous tournez la molette… (E au déclic)');
  const dial = (i) => s.doMeter(`Combinaison ${i + 1} / 3 : attendez le déclic`, 0.85 + i * 0.2, zones[i], (res) => {
    if (res === 'parfait') g.audio.click();
    else { fails++; g.audio.beep(); }
    if (fails === 2 && !B.alarmRang) {
      B.alarmRang = true;
      g.audio.alarm();
      s.alarm(2, 'coffre');
      g.hud.toast('BIIIIP ! Mauvaise combinaison : l’alarme du coffre se déclenche !');
    }
    if (i < 2) { dial(i + 1); return; }
    back();
    B.safeOpen = true;
    s.flags.pralusSafeAt = g.time;
    g.stats.robberies = (g.stats.robberies || 0) + 1;
    const amount = Math.max(600, rand.int(2200, 3400) - fails * 500);
    for (let k = 0; k < 5; k++) {
      const p = toWorld(s, 5.9 + k * 0.28, 14.1 + rand.range(-0.2, 0.2));
      g.pickups.spawn('cash', p.x, p.z, { amount: Math.round(amount / 5), ttl: 90 });
    }
    if (fails === 0) g.hud.toast(`Clic, clic, clac : le coffre s’ouvre sans un bruit. ${formatMoney(amount)} de recette du week-end !`);
    else if (fails === 1) { wantedAt(s, 1); g.hud.toast(`Le coffre cède (${formatMoney(amount)}), mais une alarme silencieuse clignote…`); }
    else { wantedAt(s, 3); g.hud.toast(`Le coffre est ouvert (${formatMoney(amount)}) et toute la police de Lyon arrive !`); }
  }, { anim: 'crouch', heading: 0 });
  dial(0);
}

function orderBook(s) {
  const g = s.game;
  g.hud.shop('Registre des commandes de Noël', '« Commandez vos Pralulines pour les fêtes. » Le carnet est ouvert sur le comptoir.', [
    { label: 'Lire les commandes', price: 0, action: () => { g.hud.closeShop(); g.hud.toast(rand.pick(['« 40 Pralulines, cabinet d’avocats, quai de la Pêcherie, le 22. » Lulu adorerait cette liste.', '« 12 coffrets, livraison au palais de la Bourse. » Livraison… intéressante.', '« Barres Infernales × 60, comité d’entreprise, enlèvement le 18. »'])); return true; } },
    { label: 'Photographier la page (pour Lulu)', price: 0, action: () => {
      g.hud.closeShop();
      if (s.watched()) { g.hud.toast('La vendeuse referme le carnet : « Ce n’est pas pour les clients, monsieur. »'); return true; }
      if (!s.flags.pralusOrders) { s.flags.pralusOrders = true; g.addMoney(150); g.hud.toast('Clic. Une liste de clients riches, adresses comprises. Lulu vous vire 150 € pour la photo.'); }
      else g.hud.toast('Lulu a déjà la liste.');
      return true;
    } },
  ]);
}

function pralus() {
  return {
    id: 'pralus', brand: 'pralus', size: [16, 16], height: 4.2,
    street: { poi: 'pralus', width: 6.2, exact: true },
    welcome: 'bois sombre, pyramides de Pralulines et pralines roses. Au fond, la porte de la réserve.',
    onEnter(s) {
      const B = s.current.B;
      B.spotted = false;
      B.camerasDown = false;
      for (const c of B.cameras) if (c.mesh.parent) c.alive = true;
      if (B.safeOpen && s.game.time - (s.flags.pralusSafeAt || 0) > 900) { B.safeOpen = false; B.alarmRang = false; }
    },
    update(s, dt) {
      const B = s.current.B, g = s.game, pl = g.player;
      B.safeDoor.rotation.y = THREE.MathUtils.damp(B.safeDoor.rotation.y, B.safeOpen ? -1.9 : 0, 3, dt);
      B.cctvT -= dt;
      if (B.cctvT <= 0) { B.cctvT = 0.15; pralusCctv(B, s, s.time); }
      // Sneaking into the stockroom.
      if (!B.spotted && !s.alarmed && pl.z - B.oz > 9.7 && !pl.busy) pralusSpotted(s, B);
    },
    build(B, sys) {
      const { W, D, H } = B;
      B.shell({ floor: marbleTexture('#ece4d6', 'rgba(110,90,70,0.3)', 'rgba(120,90,60,0.25)'), floorTile: 4, floorRough: 0.18, wall: 0x3b2417, frame: 0x2b1810, ceiling: 0xf3ead8, panels: false });
      const choc = B.mat(0x2b1810, { roughness: 0.4 }), cream = B.mat(0xf3ead8, { roughness: 0.6 });
      const brass = B.mat(0xb8955a, { metalness: 0.8, roughness: 0.3 }), pink = B.mat(0xd81b60, { roughness: 0.35 });
      const leather = B.mat(0x4e2a1a, { roughness: 0.7 });
      // Cream bands along the chocolate walls, lit niches with gift boxes.
      for (const sx of [-1, 1]) {
        for (const y of [1.0, 3.3]) B.box(sx * (W / 2 - 0.02), 0, sx * W / 2, D, y, y + 0.04, brass, null, false);
        const x = sx * (W / 2 - 0.03);
        B.plane(x, 2.0, 8.0, 1.1, 1.6, -sx * Math.PI / 2, brass);
        B.plane(x - sx * 0.01, 2.0, 8.0, 0.96, 1.46, -sx * Math.PI / 2, new THREE.MeshStandardMaterial({ color: 0xfff1dc, emissive: 0xffd9a0, emissiveIntensity: 0.5, roughness: 0.6 }));
        B.box(x - sx * 0.3, 7.6, x, 8.4, 1.4, 1.44, brass, null, false);
        const gift = propGroup(B, x - sx * 0.16, 1.44, 8.0, 0.3 * sx, 0.1, (add) => {
          add(new THREE.BoxGeometry(0.28, 0.2, 0.28), choc, 0, 0.1, 0);
          add(new THREE.BoxGeometry(0.29, 0.03, 0.06), pink, 0, 0.2, 0);
          add(new THREE.BoxGeometry(0.06, 0.03, 0.29), pink, 0, 0.2, 0);
        });
        B.group.add(gift);
      }
      // Beige walls in the stockroom.
      const back = new THREE.MeshStandardMaterial({ color: 0xcfc4b2, roughness: 0.95 });
      for (const sx of [-1, 1]) B.plane(sx * (W / 2 - 0.015), H / 2, 12.8, 6.4, H, -sx * Math.PI / 2, back);
      B.plane(0, H / 2, D - 0.015, W, H, Math.PI, back);
      B.plane(-1.5, H / 2, 9.62, 13, H, 0, back);
      B.plane(7, H / 2, 9.62, 2, H, 0, back);
      // Pendant lights.
      for (const [x, z] of [[-3, 2.8], [3, 2.8], [0, 6.4], [0, 12.8]]) {
        B.box(x - 0.01, z - 0.01, x + 0.01, z + 0.01, H - 0.9, H, B.mat(0x111111), null, false);
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.24, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x2b1810, side: THREE.DoubleSide, roughness: 0.5 }));
        shade.position.set(x, H - 0.98, z); B.group.add(shade);
        const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshStandardMaterial({ color: 0xfff3e0, emissive: 0xffd9a0, emissiveIntensity: 1.6 }));
        bulb.position.set(x, H - 1.08, z); B.group.add(bulb);
      }

      // -- Shelves of boxes and tablets, the house's history, the order book.
      shelf(B, -8, 1.5, -7, 6.5, 2.4, ['#2b1810', '#f3ead8', '#d81b60', '#6d4c41', '#b8955a'], 91, 0x2b1810);
      shelf(B, 7, 1.5, 8, 6.5, 2.4, ['#f3ead8', '#2b1810', '#6d4c41', '#d81b60', '#b8955a'], 92, 0x2b1810);
      B.plane(-W / 2 + 0.05, 3.2, 4.0, 1.15, 1.4, Math.PI / 2, new THREE.MeshStandardMaterial({ map: historyTexture(), roughness: 0.6 }));
      B.act({ x: -6.6, z: 4.0, r: 0.9, label: 'Lire l’histoire de la maison', act: (s) => s.game.hud.toast('Roanne, 1948 : Auguste Pralus ouvre sa pâtisserie. En 1955, il glisse des pralines roses dans une pâte à brioche : la Praluline. La recette n’a pas changé.') });
      B.box(5.35, 2.05, 5.85, 2.55, 0, 1.05, choc, null);
      const book = propGroup(B, 5.6, 1.05, 2.3, 0, 0.03, (add) => { add(new THREE.BoxGeometry(0.42, 0.04, 0.3), B.mat(0xf5ecd7), 0, 0.02, 0, -0.25); add(new THREE.BoxGeometry(0.44, 0.03, 0.32), choc, 0, 0.0, 0, -0.25); });
      B.group.add(book);
      B.solid(5, 2, 6, 3);
      B.act({ x: 5.6, z: 1.35, r: 0.75, label: 'Feuilleter le registre des commandes', act: (s) => orderBook(s) });

      // -- The island: Pralulines on stands.
      B.box(-2, 3.6, 2, 5.4, 0, 0.9, choc, null);
      B.box(-2.04, 3.56, 2.04, 5.44, 0.9, 0.94, cream, null, false);
      B.solid(-2, 3, 2, 6);
      const loaves = [], bits = [];
      for (let k = 0; k < 5; k++) {
        const x = -1.6 + k * 0.8, z = 4.5;
        B.cyl(x, z, 0.26, 0.94, 0.96, brass, null, 24);
        for (let q = 0; q < (k % 2 ? 2 : 3); q++) {
          const lx = x + (q - 1) * 0.12, ly = 1.04 + (q === 1 && k % 2 === 0 ? 0.1 : 0), lz = z + (q % 2 ? 0.08 : -0.06);
          loaves.push({ x: lx, y: ly, z: lz, sx: 0.12, sy: 0.08, sz: 0.12, c: 0xc98a3c });
          for (let b = 0; b < 9; b++) {
            const a = b * 2.4, r = 0.03 + (b % 3) * 0.03;
            bits.push({ x: lx + Math.cos(a) * r, y: ly + 0.06 - (b % 3) * 0.012, z: lz + Math.sin(a) * r, sx: 0.016, sy: 0.012, sz: 0.016, c: b % 2 ? 0xd81b60 : 0xec407a });
          }
        }
      }
      inst(B, pastryGeos().ball, loaves, { rough: 0.6 });
      inst(B, pastryGeos().ball, bits, { rough: 0.3 });
      B.act({ x: 0, z: 2.75, r: 0.9, label: 'Goûter (dégustation)', act: (s) => { s.heal(2); s.game.hud.toast(rand.pick(PRALUS_TASTE)); } });

      // -- Counter, shop assistant, guard.
      B.box(-4, 7.1, 4, 7.9, 0, 1.0, choc, null);
      B.box(-4.03, 7.07, 4.03, 7.93, 1.0, 1.05, cream, null, false);
      B.box(-4, 7.08, 4, 7.12, 0.1, 0.95, brass, null, false);
      B.solid(-4, 7, 4, 8);
      for (let k = 0; k < 6; k++) {
        const box = propGroup(B, -3.4 + k * 0.5, 1.05, 7.45, 0.1 * k, 0.05, (add) => { add(new THREE.BoxGeometry(0.3, 0.1, 0.22), k % 2 ? cream : choc, 0, 0.05, 0); add(new THREE.BoxGeometry(0.31, 0.02, 0.05), pink, 0, 0.1, 0); });
        B.group.add(box);
      }
      const till = B.till({ x: 2.6, z: 7.5, cash: [500, 1200] });
      B.npc('cashier', 1.6, 8.5, Math.PI, { name: 'La vendeuse', till, outfit: { female: true, hairStyle: 'bun', hair: 0x2b1d14, top: 0xf5efe6, jacket: 0x3b2417, bottom: 0x2b1d14, legs: 'skirt', hat: null, bag: null } });
      B.npc('guard', -5.2, 1.6, Math.PI / 2, { name: 'Le vigile', outfit: { top: 0x111111, jacket: 0x111111, bottom: 0x111111, hat: null, hairStyle: 'buzz', build: 1.12 } });
      B.npc('customer', 3.5, 3.0, -0.5, { outfit: { female: true, jacket: 0x5d4037, bag: 0x2b1810 } });
      B.npc('customer', -3.2, 5.8, 0.4);
      for (const [x, z] of [[-3.5, 2.5], [3.5, 5.6], [-4.5, 6.2], [4.2, 2.2], [0, 6.4]]) B.spot(x, z);
      B.act({ x: -1.0, z: 6.5, r: 0.8, label: 'Acheter (Praluline, pralines roses, chocolats)', act: (s) => menu(s, 'Pralus', 'Pâtissier chocolatier depuis 1948.', PRALUS_MENU, 'La vendeuse') });
      B.act({ x: -3.2, z: 6.5, r: 0.8, label: 'Rafler les ballotins du comptoir', act: (s) => {
        const g = s.game;
        if (s.flags.pralusCounterAt && g.time - s.flags.pralusCounterAt < 240) { g.hud.toast('Le comptoir est vide : la vendeuse a tout rangé.'); return; }
        s.doAction('Vous glissez des boîtes sous votre veste…', 1.8, () => {
          s.flags.pralusCounterAt = g.time;
          g.stock.add(4);
          if (s.watched()) { g.hud.toast(`La vendeuse : « Au voleur ! » Vous filez avec 4 boîtes (stock : ${g.stock.count}).`); s.alarm(1, 'vol'); wantedAt(s, 1); }
          else g.hud.toast(`Personne n’a rien vu : 4 boîtes de pralines de plus à revendre (stock : ${g.stock.count}).`);
        }, { anim: 'work', heading: 0 });
      } });

      // -- The stockroom partition.
      B.wallX(9, -W / 2, W / 2, choc, [[5, 6]]);
      sign(B, 5.5, 2.62, 9.37, 1.2, 0.26, Math.PI, 'RÉSERVE', '#2b1810', '#f3ead8');
      for (const x of [5.03, 5.97]) B.box(x - 0.03, 9.36, x + 0.03, 9.64, 0, 2.5, brass, null, false);
      B.box(5, 9.36, 6, 9.64, 2.47, 2.53, brass, null, false);
      sign(B, 0, 2.8, 9.37, 3.4, 0.7, Math.PI, 'PRALUS', '#2b1810', '#f3ead8', 'bold 30px Georgia, serif');

      // -- Stockroom: security desk, cartons, the manager's desk, the safe.
      B.box(-7.95, 10.2, -7.05, 12.6, 0.72, 0.76, choc, null);
      B.box(-7.9, 10.3, -7.1, 10.4, 0, 0.72, choc, null, false);
      B.box(-7.9, 12.4, -7.1, 12.5, 0, 0.72, choc, null, false);
      B.solid(-8, 10, -7, 13);
      B.box(-7.98, 10.3, -7.92, 12.5, 0.9, 2.1, B.mat(0x0a0a0a), null, false);
      B.cctv = screenPlane(B, -7.9, 1.5, 11.4, 2.0, 1.1, Math.PI / 2, 512, 288, 0.95);
      B.cctvT = 0;
      chair(B, -6.5, 11.4, 0x111111, 0);
      B.act({ x: -6.3, z: 12.1, r: 0.8, label: (s) => (s.current.B.camerasDown ? 'Les caméras sont coupées' : 'Couper les caméras de surveillance'), act: (s) => pralusCameras(s, B) });
      const crates = [];
      for (let k = 0; k < 18; k++) crates.push({ x: -7.5 + (k % 3) * 0.75, y: 0.22 + Math.floor(k / 9) * 0.45, z: 13.8 + (Math.floor(k / 3) % 3) * 0.7, sx: 0.66, sy: 0.42, sz: 0.6, c: [0xb98a5a, 0xc89d6e, 0xf3ead8][k % 3] });
      inst(B, pastryGeos().box, crates, { rough: 0.8 });
      B.solid(-8, 13, -5, 16);
      B.act({ x: -4.4, z: 14.5, r: 0.85, label: 'Rafler des cartons de pralines', act: (s) => {
        const g = s.game;
        if (pralusSpotted(s, B)) return;
        if (s.flags.pralusCratesAt && g.time - s.flags.pralusCratesAt < 300) { g.hud.toast('Vous avez déjà pris ce que vous pouviez porter.'); return; }
        s.doAction('Vous chargez les cartons…', 2.5, () => {
          s.flags.pralusCratesAt = g.time;
          g.stock.add(10);
          g.hud.toast(`Deux cartons de pralines roses et de Pralulines : 10 boîtes pour Lulu (stock : ${g.stock.count}).`);
        }, { anim: 'crouch', heading: -Math.PI / 2 });
      } });
      // The manager's desk.
      const wood = B.mat(0x2a1a14, { roughness: 0.35 });
      B.box(-1.8, 12.6, 1.8, 13.5, 0.74, 0.8, wood, null);
      for (const x of [-1.7, 1.7]) B.box(x - 0.06, 12.65, x + 0.06, 13.45, 0, 0.74, choc, null, false);
      B.solid(-2, 12, 2, 14);
      laptop(B, 0, 13.0, Math.PI, 0.8);
      const seat = propGroup(B, 0, 0, 14.25, 0, 0, (add) => {
        add(new THREE.BoxGeometry(0.6, 0.1, 0.6), B.mat(0x111111), 0, 0.48, 0);
        add(new THREE.BoxGeometry(0.6, 0.7, 0.08), B.mat(0x111111), 0, 0.9, 0.28);
        add(new THREE.CylinderGeometry(0.04, 0.04, 0.45, 8), B.mat(0x555555, { metalness: 0.6 }), 0, 0.22, 0);
      });
      B.group.add(seat);
      B.act({ x: 0, z: 11.8, r: 0.9, label: 'Lire les mails de la responsable', act: (s) => {
        const g = s.game;
        if (pralusSpotted(s, B)) return;
        s.doAction('Vous fouillez la messagerie…', 2, () => {
          B.mail = ((B.mail ?? -1) + 1) % PRALUS_MAILS.length;
          g.hud.toast(PRALUS_MAILS[B.mail]);
          if (B.mail === 0 && g.phone && !s.flags.pralusMailText) { s.flags.pralusMailText = true; g.phone.text('Lulu', 'Un fourgon blindé, jeudi 15 h ? Note bien ça. On en reparlera.'); }
        }, { anim: 'work', heading: Math.PI });
      } });
      // A Praluline poster.
      B.plane(-3, 1.8, 15.94, 0.62, 0.82, Math.PI, choc);
      B.plane(-3, 1.8, 15.93, 0.52, 0.72, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(128, 176, (c, w, h) => {
        c.fillStyle = '#f3ead8'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#c98a3c'; c.beginPath(); c.ellipse(w / 2, 86, 40, 28, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#d81b60'; for (let k = 0; k < 14; k++) { c.beginPath(); c.arc(w / 2 - 30 + (k * 23) % 60, 72 + (k * 13) % 28, 4, 0, Math.PI * 2); c.fill(); }
        c.fillStyle = '#2b1810'; c.font = 'bold 15px Georgia, serif'; c.textAlign = 'center'; c.fillText('PRALULINE', w / 2, 30); c.font = 'italic 11px Georgia, serif'; c.fillText('depuis 1955', w / 2, 140);
      }), roughness: 0.8 }));
      // The safe.
      B.box(5.3, 15.05, 7.7, 15.95, 0, 2.1, B.mat(0x4a5058, { metalness: 0.45, roughness: 0.4 }), null);
      B.solid(5, 15, 8, 16);
      inst(B, pastryGeos().box, Array.from({ length: 12 }, (_, k) => ({ x: 5.8 + (k % 4) * 0.42, y: 0.45 + Math.floor(k / 4) * 0.5, z: 15.4, sx: 0.36, sy: 0.14, sz: 0.4, c: k % 3 ? 0x8bc34a : 0xd7a86e })), { rough: 0.4, metal: 0.3 });
      B.safeDoor = new THREE.Group();
      B.safeDoor.position.set(5.4, 0, 15.0);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.95, 0.14), B.mat(0x6b737c, { metalness: 0.45, roughness: 0.35 }));
      leaf.position.set(1.1, 1.05, -0.07); leaf.castShadow = true; B.safeDoor.add(leaf);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 8, 24), brass);
      wheel.position.set(1.1, 1.05, -0.16); B.safeDoor.add(wheel);
      for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.03), brass); sp.rotation.z = (k / 3) * Math.PI; sp.position.copy(wheel.position); B.safeDoor.add(sp); }
      const dialM = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 20), B.mat(0x111111, { metalness: 0.6 }));
      dialM.rotation.x = Math.PI / 2; dialM.position.set(1.7, 1.25, -0.16); B.safeDoor.add(dialM);
      B.group.add(B.safeDoor);
      B.safeOpen = false;
      B.act({ x: 6.5, z: 14.2, r: 0.85, label: (s) => (s.current.B.safeOpen ? 'Le coffre-fort (vide)' : 'Percer le coffre-fort'), act: (s) => crackSafe(s, B) });
      // Staff corner: a leather bench and a painting.
      B.box(7.2, 10.5, 7.98, 13.0, 0, 0.45, leather, null);
      B.box(7.7, 10.5, 7.98, 13.0, 0.45, 1.0, leather, null, false);
      B.solid(7, 10, 8, 13);
      painting(B, 7.96, 2.4, 11.7, 1.4, 1.0, -Math.PI / 2, 7);

      B.light(0, 3.6, 0xffe9cf, 34);
      B.light(0, 7.2, 0xfff0e0, 22);
      B.light(0, 13, 0xfff6e8, 30);
      void sys;
    },
  };
}

// ============================================================================
// ---- Hôpital -------------------------------------------------------------------
// ============================================================================
const DOCTOR_OUTFIT = { ...PLAYER_OUTFIT, role: 'coat', hood: false, top: 0x81d4fa, jacket: 0xf5f5f5, bottom: 0x81d4fa, shoes: 0xffffff };
const SCRUBS = { role: 'scrubs', top: 0x81d4fa, jacket: null, bottom: 0x81d4fa, legs: 'pants', hat: null, bag: null, shoes: 0xffffff };
const COAT = { role: 'coat', top: 0x81d4fa, jacket: 0xf5f5f5, bottom: 0x37474f, legs: 'pants', hat: null, bag: null };

const VENDING = [
  { label: 'Café du distributeur', price: 2, heal: 3, drink: true, stamina: true, msg: 'Un café tiède au goût de carton. Mais il réveille (+3 santé).' },
  { label: 'Barre chocolatée', price: 2, heal: 8 },
  { label: 'Bouteille d’eau', price: 1, heal: 4, drink: true, sober: true },
];

const PHARMA = [
  { label: 'Trousse de soins (+50 santé)', price: 25, heal: 50, msg: 'Pansements, désinfectant, et un sourire de l’interne (+50 santé).' },
  { label: 'Vitamines (endurance pleine)', price: 8, stamina: true, msg: 'Des vitamines effervescentes. Vous voilà plein d’énergie.' },
  { label: 'Paracétamol (+15 santé)', price: 4, heal: 15 },
];

function heartMonitor(B, t) {
  const { ctx: c, c: cv } = B.ecg, w = cv.width, h = cv.height;
  c.fillStyle = '#031a0e'; c.fillRect(0, 0, w, h);
  c.strokeStyle = '#1b5e20'; c.lineWidth = 1;
  for (let x = 0; x < w; x += 16) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); }
  c.strokeStyle = '#69f0ae'; c.lineWidth = 3; c.beginPath();
  for (let x = 0; x < w; x++) {
    const ph = ((x / w) * 3 + t * 1.2) % 1;
    const y = ph > 0.42 && ph < 0.46 ? -60 : ph > 0.46 && ph < 0.5 ? 30 : ph > 0.6 && ph < 0.7 ? -10 * Math.sin((ph - 0.6) * 31) : 0;
    c.lineTo(x, h * 0.55 + y);
  }
  c.stroke();
  c.fillStyle = '#69f0ae'; c.font = 'bold 28px monospace'; c.fillText(`${72 + Math.round(Math.sin(t * 0.3) * 3)} bpm`, 10, 34);
  c.fillStyle = '#4fc3f7'; c.fillText('SpO2 98 %', w - 170, 34);
  B.ecg.tex.needsUpdate = true;
}

function ticketBoard(B, n) {
  const { ctx: c, c: cv } = B.ticket, w = cv.width, h = cv.height;
  c.fillStyle = '#101418'; c.fillRect(0, 0, w, h);
  c.fillStyle = '#ff5252'; c.font = 'bold 56px monospace'; c.textAlign = 'center';
  c.fillText(`N° ${String(n).padStart(3, '0')}`, w / 2, 70);
  c.fillStyle = '#b0bec5'; c.font = '22px Helvetica, Arial, sans-serif'; c.fillText('GUICHET 2 · URGENCES', w / 2, 110);
  c.textAlign = 'left';
  B.ticket.tex.needsUpdate = true;
}

function xrayTexture() {
  return canvasTex(160, 200, (c, w, h) => {
    c.fillStyle = '#0b0f14'; c.fillRect(0, 0, w, h);
    c.strokeStyle = 'rgba(220,235,255,0.85)'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(w / 2, 10); c.lineTo(w / 2, h - 10); c.stroke(); // spine
    for (let k = 0; k < 7; k++) { c.beginPath(); c.ellipse(w / 2, 40 + k * 16, 58 - k * 3, 10, 0, Math.PI * 1.05, Math.PI * 1.95); c.stroke(); }
    c.fillStyle = 'rgba(240,245,255,0.95)'; c.beginPath(); c.arc(w / 2 + 18, 152, 9, 0, Math.PI * 2); c.fill(); // a whole praline!
    c.fillStyle = '#e0f7fa'; c.font = 'bold 10px monospace'; c.fillText('PATIENT : X', 6, h - 6);
  });
}

function consult(s, B) {
  const g = s.game, pl = g.player;
  if (pl.health >= 100 && !(g.cam.drunk > 0)) { g.hud.toast('Le Dr Lumière : « Vous êtes en pleine forme. Revenez quand vous aurez mal quelque part. »'); return; }
  if (!s.buy(35, () => {})()) return;
  const back = onSeat(s, -5.0, 14.0, Math.PI / 2);
  s.doAction('Le Dr Lumière vous ausculte…', 4, () => {
    back();
    pl.health = 100; g.cam.drunk = 0;
    g.hud.toast(rand.pick([
      'Diagnostic : trop de courses-poursuites. Ordonnance : du repos, et changer de métier (santé pleine).',
      '« Dites 33. » Vous dites 33. Santé pleine, et une sucette en prime.',
      '« Évitez les balles, c’est mauvais pour la santé. » Santé pleine.',
    ]));
  }, { anim: 'sit', heading: Math.PI / 2, y: 0.35 });
}

function giveBlood(s) {
  const g = s.game, pl = g.player;
  if (s.flags.bloodAt && g.time - s.flags.bloodAt < 400) { g.hud.toast('L’infirmière : « Encore vous ? Revenez dans quelques semaines… enfin, minutes. »'); return; }
  if (pl.health < 45) { g.hud.toast('L’infirmière : « Vous êtes bien trop pâle pour donner votre sang ! »'); return; }
  const back = onSeat(s, 3.0, 16.4, Math.PI);
  s.doAction('Prise de sang… serrez le poing', 5, () => {
    back();
    s.flags.bloodAt = g.time;
    pl.health = Math.max(30, pl.health - 20);
    g.addMoney(40);
    g.hud.toast('Merci pour votre don ! Un jus d’orange, un biscuit et une indemnité de 40 € (−20 santé).');
  }, { anim: 'sit', heading: Math.PI });
}

function restBed(s) {
  const g = s.game, pl = g.player, B = s.current.B;
  if (g.police.wanted > 0) { g.hud.toast('Impossible de se reposer avec la police aux trousses.'); return; }
  const back = { x: pl.x, z: pl.z };
  pl.x = B.ox + 6.1; pl.z = B.oz + 16.0;
  s.doAction('Vous somnolez sous la perfusion…', 6, () => {
    pl.x = back.x; pl.z = back.z;
    pl.health = 100; pl.stamina = 1;
    g.sky.time = (g.sky.time + 2) % 24;
    g.hud.toast('Deux heures de sieste : santé pleine. L’infirmière vous réveille pour libérer le lit.');
  }, { anim: 'dead', heading: -Math.PI / 2, y: 0.74 });
}

function borrowCoat(s) {
  const g = s.game, pl = g.player;
  s.doAction('Vous enfilez une blouse…', 2, () => {
    pl.setOutfit(DOCTOR_OUTFIT);
    const w = s.watched();
    if (w) {
      g.hud.toast(`${w.name || 'Une infirmière'} : « Hé ! Rendez cette blouse ! »`);
      s.alarm(1, 'vol');
    } else if (g.police.wanted > 0) {
      g.police.setWanted(g.police.wanted - 1);
      g.hud.toast('En blouse blanche, vous passez pour un interne : la police perd votre signalement (−1 étoile).');
    } else g.hud.toast('« Docteur Nicolito ». Ça vous va bien.');
  }, { anim: 'work', heading: Math.PI / 2 });
}

function hopital() {
  return {
    id: 'hopital', brand: 'hopital', size: [16, 18], height: 3.6,
    street: { poi: 'hopital', width: 8 },
    welcome: 'accueil des urgences, salle d’attente et, derrière, les consultations et les chambres.',
    onEnter(s) { const B = s.current.B; B.ticketT = 0; },
    update(s, dt) {
      const B = s.current.B, g = s.game;
      B.ecgT -= dt;
      if (B.ecgT <= 0) { B.ecgT = 0.06; heartMonitor(B, s.time); }
      if (Math.floor(s.time * 1.2) !== B.beat) { B.beat = Math.floor(s.time * 1.2); if (Math.hypot(g.player.x - B.ox - 5, g.player.z - B.oz - 12) < 5) g.audio.tone(980, 0.06, 0.015); }
      B.ticketT -= dt;
      if (B.ticketT <= 0) { B.ticketT = 22; B.ticketN++; ticketBoard(B, B.ticketN); if (s.time > 1) g.audio.chime(); }
      B.tvT -= dt;
      if (B.tvT <= 0) { B.tvT = 0.1; drawNews(B.tv.ctx, 512, 288, g, s.time); B.tv.tex.needsUpdate = true; }
    },
    build(B, sys) {
      const { W, D, H } = B;
      B.shell({ floor: tileTexture('#dfe7ea', '#d3dde1', 4, 'rgba(0,0,0,0.06)'), floorTile: 2, floorRough: 0.25, wall: 0xf2f5f6, frame: 0xc62828, ceiling: 0xf7f9fa });
      const white = B.mat(0xfafafa, { roughness: 0.5 }), blue = B.mat(0x4fa3d1, { roughness: 0.5 }), steel = B.mat(0xb0bec5, { metalness: 0.7, roughness: 0.3 });
      const wallM = B.mat(0xf2f5f6, { roughness: 0.85 });
      // A blue band along the walls, floor guide lines.
      for (const sx of [-1, 1]) B.box(sx * (W / 2 - 0.02), 0, sx * W / 2, D, 0.9, 1.05, blue, null, false);
      for (const [x, c] of [[-0.3, 0xe53935], [0.3, 0x43a047]]) B.box(x - 0.06, 1.0, x + 0.06, 9, 0.003, 0.006, B.mat(c), null, false);

      // -- Reception (right) with the ticket display.
      B.box(2.2, 3.1, 6.2, 3.9, 0, 1.1, white, null);
      B.box(2.15, 3.05, 6.25, 3.95, 1.1, 1.14, B.mat(0x90a4ae, { roughness: 0.3 }), null, false);
      B.box(2.2, 3.08, 6.2, 3.12, 0.1, 1.0, blue, null, false);
      B.solid(2, 3, 7, 4);
      B.box(2.6, 3.4, 5.8, 3.5, 2.05, 2.95, B.mat(0xeceff1), null, false);
      for (const x of [2.7, 5.7]) B.box(x - 0.03, 3.42, x + 0.03, 3.48, 1.14, 2.05, steel, null, false);
      sign(B, 3.25, 2.5, 3.38, 1.2, 0.36, Math.PI, 'URGENCES', '#c62828', '#fff');
      laptop(B, 3.2, 3.5, Math.PI, 1.14);
      B.npc('cashier', 4.2, 4.6, Math.PI, { name: 'L’infirmière d’accueil', till: B.till({ x: 5.2, z: 3.5, cash: [40, 120] }), outfit: { female: true, ...SCRUBS, hairStyle: 'ponytail' } });
      B.ticket = screenPlane(B, 5.0, 2.5, 3.38, 1.1, 0.55, Math.PI, 256, 128, 0.9);
      B.ticketN = 40 + Math.floor(rand() * 20);
      ticketBoard(B, B.ticketN);
      B.act({ x: 4.2, z: 2.3, r: 0.9, label: 'Accueil : demander une consultation', act: (s) => s.game.hud.toast(`L’infirmière : « Le Dr Lumière consulte au fond à gauche. 35 €, carte Vitale pas obligatoire. » Votre numéro : ${B.ticketN + 3}.`) });

      // -- Waiting room (left): rows of chairs, the TV, patients.
      for (const z of [2.2, 3.8, 5.4]) {
        B.box(-6.4, z - 0.25, -2.2, z + 0.25, 0.42, 0.47, B.mat(0x26a69a, { roughness: 0.6 }), null);
        B.box(-6.4, z + 0.18, -2.2, z + 0.25, 0.47, 0.85, B.mat(0x26a69a, { roughness: 0.6 }), null, false);
        for (const x of [-6.2, -4.3, -2.4]) B.box(x - 0.03, z - 0.2, x + 0.03, z + 0.2, 0, 0.42, steel, null, false);
        B.solid(-7, z - 0.25, -2, z + 0.25);
      }
      B.npc('customer', -5.6, 1.85, 0, { sit: true, outfit: { jacket: 0x6d4c41, hat: null } });
      B.npc('customer', -3.2, 3.45, 0, { sit: true, outfit: { female: true, jacket: 0x7e57c2 } });
      B.npc('customer', -4.4, 5.05, 0, { sit: true });
      B.tv = screenPlane(B, -W / 2 + 0.06, 2.4, 4.0, 1.6, 0.9, Math.PI / 2, 512, 288, 0.85);
      B.box(-W / 2, 3.2, -W / 2 + 0.05, 4.8, 1.9, 2.9, B.mat(0x111111), null, false);
      B.tvT = 0;
      B.act({ x: -1.6, z: 3.0, r: 0.8, label: 'S’asseoir en salle d’attente', act: (s) => s.sitAt(-1.6, 3.0, -Math.PI / 2) });
      // Vending machine (front right), water fountain, posters.
      B.box(6.9, 6.1, 7.95, 7.1, 0, 1.9, B.mat(0xc62828, { roughness: 0.4 }), null);
      B.plane(6.89, 1.25, 6.6, 0.8, 1.0, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(128, 160, (c, w, h) => { c.fillStyle = '#263238'; c.fillRect(0, 0, w, h); for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) { c.fillStyle = ['#ffca28', '#8d6e63', '#e53935', '#42a5f5'][(r + k) % 4]; c.fillRect(10 + k * 28, 12 + r * 36, 20, 26); } }), emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.2 }));
      B.solid(7, 6, 8, 7);
      B.act({ x: 6.1, z: 6.6, r: 0.75, label: 'Distributeur (café, barres, eau)', act: (s) => menu(s, 'Distributeur', 'Il avale une pièce sur trois.', VENDING) });
      for (let k = 0; k < 3; k++) painting(B, 7.96, 2.3, 1.4 + k * 1.3, 0.6, 0.8, -Math.PI / 2, 30 + k);

      // -- Partition with the corridor door; consultation (left), ward (right).
      B.wallX(9, -W / 2, W / 2, wallM, [[-1, 1]]);
      sign(B, 0, 2.75, 9.37, 2.0, 0.3, Math.PI, 'CONSULTATIONS · CHAMBRES', '#1565c0', '#fff');
      [['Lavez-vous les mains', '30 secondes, savon', '#00897b', -6.4], ['Vaccination', 'Parlez-en à votre médecin', '#1e88e5', -4.6], ['Don du sang', 'Une heure, trois vies', '#c62828', 3.4], ['Urgences', 'Ne venez pas pour un rhume', '#ef6c00', 5.2]].forEach(([t, sub, c, x]) => {
        const pt = posterTexture(t, sub, c);
        B.plane(x, 1.7, 9.37, 0.75, 1.0, Math.PI, new THREE.MeshStandardMaterial({ map: pt, emissive: 0xffffff, emissiveMap: pt, emissiveIntensity: 0.3, roughness: 0.5 }));
      });
      B.wallZ(-2, 9, D, wallM, [[11, 12.5]]);
      B.wallZ(1, 9, D, wallM, [[11, 12.5]]);
      // Consultation room.
      B.box(-6.0, 13.4, -4.0, 14.6, 0, 0.62, steel, null);
      B.box(-6.0, 13.4, -4.0, 14.6, 0.62, 0.72, B.mat(0x90caf9, { roughness: 0.8 }), null, false);
      B.box(-6.05, 13.45, -5.55, 14.55, 0.72, 0.85, white, null, false);
      B.solid(-6, 13, -4, 15);
      B.npc('manager', -3.4, 15.6, -Math.PI / 2, { name: 'Le Dr Lumière', outfit: { ...COAT, hairStyle: 'short', hair: 0x9e9e9e } });
      B.act({ x: -3.6, z: 14.0, r: 0.85, label: 'Consultation du Dr Lumière (35 €)', act: (s) => consult(s, B) });
      // Curtain on its rail, a stool, the glass cabinet.
      B.box(-7.9, 12.68, -3.6, 12.72, 2.4, 2.43, steel, null, false);
      const curtain = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.9, 16, 1), new THREE.MeshStandardMaterial({ color: 0xa5d6a7, roughness: 0.9, side: THREE.DoubleSide }));
      const cp = curtain.geometry.attributes.position;
      for (let i = 0; i < cp.count; i++) cp.setZ(i, Math.sin(cp.getX(i) * 9) * 0.06);
      curtain.geometry.computeVertexNormals();
      curtain.position.set(-6.8, 1.42, 12.7);
      B.group.add(curtain);
      const stool = propGroup(B, -3.9, 0, 13.2, 0, 0, (add) => {
        add(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 16), B.mat(0x263238), 0, 0.55, 0);
        add(new THREE.CylinderGeometry(0.025, 0.025, 0.5, 8), steel, 0, 0.28, 0);
        add(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 5), steel, 0, 0.03, 0);
      });
      B.group.add(stool);
      const cab = B.mat(0xeceff1);
      B.box(-7.98, 14.6, -7.6, 15.9, 0, 0.6, cab, null);
      B.box(-7.98, 14.6, -7.94, 15.9, 0.6, 1.9, cab, null, false);
      B.box(-7.98, 14.6, -7.6, 15.9, 1.86, 1.9, cab, null, false);
      for (const z of [14.6, 15.86]) B.box(-7.98, z, -7.6, z + 0.04, 0.6, 1.86, cab, null, false);
      for (const y of [1.0, 1.4]) B.box(-7.94, 14.64, -7.62, 15.86, y - 0.015, y, cab, null, false);
      B.plane(-7.59, 1.23, 15.25, 1.22, 1.24, Math.PI / 2, glass(0.22));
      inst(B, pastryGeos().box, Array.from({ length: 18 }, (_, k) => { const sy = 0.12 + (k % 2) * 0.06; return { x: -7.78, y: [0.6, 1.0, 1.4][Math.floor(k / 6)] + sy / 2, z: 14.75 + (k % 6) * 0.2, sx: 0.2, sy, sz: 0.12, c: [0xffffff, 0xbbdefb, 0xffcdd2][k % 3] }; }), { rough: 0.6 });
      B.solid(-8, 14, -7, 16);
      // Desk, eye chart, scale, skeleton, X-ray light box.
      B.box(-6.9, 16.3, -5.1, 17.0, 0.72, 0.76, white, null);
      B.solid(-7, 16, -5, 17);
      laptop(B, -6.0, 16.6, 0, 0.76);
      B.plane(-W / 2 + 0.04, 1.8, 11.4, 0.6, 0.85, Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(120, 170, (c, w, h) => {
        c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.textAlign = 'center';
        ['E', 'P R', 'T O Z', 'L P E D', 'P E C F D', 'E D F C Z P'].forEach((l, i) => { c.font = `bold ${34 - i * 5}px monospace`; c.fillText(l, w / 2, 34 + i * 25); });
      }), roughness: 0.8 }));
      B.act({ x: -6.2, z: 11.4, r: 0.75, label: 'Test de vue', act: (s) => s.game.hud.toast(rand.pick(['« E… P R… T O Z… » Dix dixièmes. Parfait pour viser.', 'La dernière ligne dit « P R A L I N E ». Bizarre, ce tableau.'])) });
      B.box(-3.2, 10.3, -2.7, 10.8, 0, 0.08, white, null, false);
      B.act({ x: -3.0, z: 10.9, r: 0.6, label: 'Monter sur la balance', act: (s) => { const f = s.game.stats.fitness || 0; s.game.hud.toast(`La balance affiche ${Math.round(74 - f * 0.08)} kg. ${f > 20 ? 'Les séances de sport paient !' : 'Moins de tartes, peut-être ?'}`); } });
      const bone = B.mat(0xf1ead6, { roughness: 0.6 });
      const skel = propGroup(B, -6.6, 0, 10.4, 0.6, 0, (add) => {
        add(new THREE.CylinderGeometry(0.02, 0.02, 1.7, 6), steel, 0, 0.85, 0);
        add(new THREE.SphereGeometry(0.1, 12, 10), bone, 0, 1.62, 0);
        for (let k = 0; k < 6; k++) add(new THREE.TorusGeometry(0.12 - k * 0.008, 0.012, 4, 14, Math.PI), bone, 0, 1.38 - k * 0.06, 0.0, Math.PI / 2);
        add(new THREE.BoxGeometry(0.28, 0.08, 0.1), bone, 0, 0.98, 0);
        for (const sx of [-1, 1]) { add(new THREE.CylinderGeometry(0.018, 0.018, 0.8, 6), bone, sx * 0.08, 0.55, 0); add(new THREE.CylinderGeometry(0.015, 0.015, 0.6, 6), bone, sx * 0.2, 1.15, 0); }
      });
      B.group.add(skel);
      B.plane(-4.2, 1.7, D - 0.04, 0.75, 0.95, Math.PI, new THREE.MeshStandardMaterial({ map: xrayTexture(), emissive: 0xffffff, emissiveMap: xrayTexture(), emissiveIntensity: 0.8 }));
      B.act({ x: -4.2, z: D - 0.9, r: 0.75, label: 'Examiner la radio', act: (s) => {
        const g = s.game;
        g.hud.toast('Une praline entière, avalée de travers ! Le Dr Lumière l’a notée : « trouvée près de… »');
        if (!s.flags.xrayAt || g.time - s.flags.xrayAt > 300) { s.flags.xrayAt = g.time; setTimeout(() => { if (s.current) revealPralines(s, 1, 'Le dossier médical'); }, 1500); }
      } });
      // Ward: two beds, the monitor, the drip, the blood donation chair.
      for (const [z, busy] of [[11.9, true], [16.0, false]]) {
        B.box(5.5, z - 1.0, 7.9, z + 1.0, 0, 0.5, steel, null);
        B.box(5.55, z - 0.95, 7.85, z + 0.95, 0.5, 0.62, B.mat(0xffffff, { roughness: 0.9 }), null, false);
        B.box(7.75, z - 0.95, 7.95, z + 0.95, 0.5, 1.15, steel, null, false);
        B.box(5.56, z - 0.94, 7.3, z + 0.94, 0.62, 0.66, B.mat(0x90caf9, { roughness: 1 }), null, false);
        const pillow = new THREE.Mesh(pastryGeos().ball, B.mat(0xffffff, { roughness: 1 }));
        pillow.scale.set(0.2, 0.07, 0.34); pillow.position.set(7.5, 0.68, z); B.group.add(pillow);
        B.solid(5, z - 1, 8, z + 1);
        const drip = propGroup(B, 5.2, 0, z + 0.9, 0, 0, (add) => {
          add(new THREE.CylinderGeometry(0.015, 0.015, 1.9, 6), steel, 0, 0.95, 0);
          add(new THREE.BoxGeometry(0.12, 0.2, 0.04), B.mat(0xe3f2fd, { transparent: true, opacity: 0.7 }), 0, 1.75, 0);
          add(new THREE.CylinderGeometry(0.2, 0.2, 0.03, 12), steel, 0, 0.02, 0);
        });
        B.group.add(drip);
        if (busy) B.npc('customer', 6.0, z, -Math.PI / 2, { sit: true, anim: 'dead', y: 0.74, name: 'Un patient', outfit: { top: 0xb3e5fc, jacket: null, bottom: 0xb3e5fc, hat: null, bag: null } });
      }
      B.ecg = screenPlane(B, 7.89, 1.75, 13.9, 0.8, 0.5, -Math.PI / 2, 256, 160, 1.0);
      B.box(7.9, 13.45, 7.98, 14.35, 1.45, 2.05, B.mat(0x263238), null, false);
      B.ecgT = 0; B.beat = 0;
      B.act({ x: 4.6, z: 16.0, r: 0.9, label: 'Se reposer dans le lit libre', act: (s) => restBed(s) });
      B.act({ x: 4.6, z: 11.9, r: 0.8, label: 'Parler au patient', act: (s) => s.game.hud.toast(rand.pick([
        'Le patient : « Renversé par une voiture rose… Elle roulait sur le trottoir ! » Il vous regarde bizarrement.',
        'Le patient : « Le convoyeur de fonds ? C’est moi. Ils ont fait sauter le fourgon. Pour des pralines ! »',
        'Le patient ronfle. Sur sa table de nuit, une Praluline entamée.',
      ])) });
      B.box(2.6, 16.1, 3.4, 16.9, 0, 0.45, B.mat(0x1565c0, { roughness: 0.6 }), null);
      B.box(2.6, 16.75, 3.4, 16.9, 0.45, 1.15, B.mat(0x1565c0, { roughness: 0.6 }), null, false);
      B.solid(2, 16, 4, 17);
      B.act({ x: 3.0, z: 15.3, r: 0.8, label: 'Donner son sang (indemnité 40 €)', act: (s) => giveBlood(s) });
      B.npc('cashier', 3.9, 13.3, -Math.PI / 2, { name: 'L’infirmier', outfit: SCRUBS });
      // Corridor: the coat rack, the defibrillator, the pharmacy hatch.
      for (let k = 0; k < 3; k++) hangGarment(B, 1.2, 1.85, 13.6 + k * 0.35, -Math.PI / 2, 0xf5f5f5, true);
      B.box(1.17, 13.4, 1.23, 14.6, 1.88, 1.92, steel, null, false);
      for (const z of [13.4, 14.6]) B.box(1.17, z - 0.02, 1.4, z + 0.02, 1.88, 1.92, steel, null, false);
      B.act({ x: 0.2, z: 14.0, r: 0.7, label: 'Emprunter une blouse de médecin', act: (s) => borrowCoat(s) });
      B.box(-1.4, 14.7, -1.28, 15.2, 1.2, 1.6, B.mat(0x43a047), null, false);
      B.plane(-1.27, 1.48, 14.95, 0.3, 0.12, Math.PI / 2, B.mat(0xffffff, { emissive: 0x69f0ae, emissiveIntensity: 0.4 }));
      B.act({ x: -0.6, z: 14.95, r: 0.6, label: 'Toucher au défibrillateur', act: (s) => {
        const g = s.game;
        g.audio.noiseBurst(0.3, 3000, 0.3, 0.6, 'highpass');
        g.cam.shake = 0.4;
        g.player.health = Math.max(5, g.player.health - 5);
        g.hud.toast('BZZZT ! « Ne touchez pas à ça ! » crie l’infirmier depuis la chambre (−5 santé).');
      } });
      // The pharmacy hatch closes the end of the corridor.
      B.box(-1.4, D - 1.9, 1.4, D - 1.6, 0, 1.05, white, null);
      B.box(-1.4, D - 1.95, 1.4, D - 1.55, 1.05, 1.09, B.mat(0x90a4ae, { roughness: 0.3 }), null, false);
      B.box(-1.4, D - 1.77, 1.4, D - 1.73, 1.09, 2.35, glass(0.2), null, false);
      B.box(-1.4, D - 1.95, 1.4, D - 1.55, 2.35, 2.75, B.mat(0x2e7d32), null, false);
      sign(B, 0, 2.55, D - 1.97, 1.6, 0.3, Math.PI, 'PHARMACIE', '#2e7d32', '#fff');
      B.solid(-1, D - 2, 1, D - 1);
      B.box(-1.4, D - 0.32, 1.4, D, 0, 2.2, B.mat(0xeceff1), null, false);
      for (let k = 0; k < 4; k++) B.box(-1.4, D - 0.42, 1.4, D - 0.32, 0.5 + k * 0.45, 0.53 + k * 0.45, B.mat(0xffffff), null, false);
      inst(B, pastryGeos().box, Array.from({ length: 44 }, (_, k) => ({ x: -1.25 + (k % 11) * 0.25, y: 0.6 + Math.floor(k / 11) * 0.45, z: D - 0.38, sx: 0.12 + (k % 3) * 0.03, sy: 0.14 + (k % 2) * 0.05, sz: 0.08, c: [0xffffff, 0xc8e6c9, 0xbbdefb, 0xffcdd2, 0xfff9c4][k % 5] })), { rough: 0.6 });
      B.npc('cashier', 0, D - 1.0, Math.PI, { name: 'Le pharmacien', outfit: COAT });
      B.act({ x: 0, z: D - 2.5, r: 0.8, label: 'Pharmacie de l’hôpital', act: (s) => menu(s, 'Pharmacie de l’hôpital', 'Sans ordonnance, mais avec le sourire.', PHARMA, 'Le pharmacien') });

      B.light(-1, 4.5, 0xf4fbff, 32);
      B.light(-4.5, 14, 0xf4fbff, 22);
      B.light(5, 14, 0xf4fbff, 22);
      for (const [x, z] of [[-1, 6.5], [1.2, 2], [-1.5, 7.5], [0, 12], [0, 15.5]]) B.spot(x, z);
      void sys;
    },
  };
}

// ============================================================================
// ---- Commissariat ---------------------------------------------------------------
// ============================================================================
const isCop = (n) => n.name && /^(Agent|Brigadier|Lieutenant)/.test(n.name);

function wantedBoard(B, g) {
  const { ctx: c, c: cv } = B.board, w = cv.width, h = cv.height;
  c.fillStyle = '#c8b28a'; c.fillRect(0, 0, w, h);
  const poster = (x, title, who, color, stars) => {
    c.fillStyle = '#f5ecd2'; c.fillRect(x, 14, 150, 210);
    c.fillStyle = '#b71c1c'; c.font = 'bold 15px Helvetica, Arial, sans-serif'; c.textAlign = 'center'; c.fillText(title, x + 75, 34);
    c.fillStyle = '#ddd'; c.fillRect(x + 25, 44, 100, 110);
    c.fillStyle = '#e8b996'; c.beginPath(); c.arc(x + 75, 88, 24, 0, Math.PI * 2); c.fill();
    c.fillStyle = color; c.beginPath(); c.moveTo(x + 35, 154); c.quadraticCurveTo(x + 75, 104, x + 115, 154); c.fill();
    if (color === '#a8c8e8') { c.fillStyle = '#5a3d2b'; c.beginPath(); c.arc(x + 75, 84, 25, Math.PI, 0); c.fill(); c.fillStyle = 'rgba(70,50,40,0.35)'; c.beginPath(); c.arc(x + 75, 96, 18, 0, Math.PI); c.fill(); } // short brown hair, three days' beard
    c.fillStyle = '#222'; c.font = '12px Helvetica, Arial, sans-serif'; c.fillText(who, x + 75, 176);
    c.fillStyle = '#f9a825'; c.font = '20px sans-serif'; c.fillText('★'.repeat(stars) || '—', x + 75, 204);
  };
  poster(16, 'AVIS DE RECHERCHE', 'Le coursier au scooter', '#455a64', 2);
  poster(182, 'AVIS DE RECHERCHE', 'Le chauffeur du fourgon', '#263238', 3);
  const st = Math.max(g.police.wanted, Math.min(5, Math.floor((g.stats.robberies || 0) / 2) + ((g.stats.copKills || 0) ? 2 : 0)));
  poster(348, st ? 'RECHERCHÉ' : 'PORTRAIT-ROBOT', 'Trentenaire, chemise bleue', '#a8c8e8', st);
  c.textAlign = 'left';
  B.board.tex.needsUpdate = true;
}

function surrender(s, B) {
  const g = s.game, n = g.police.wanted;
  if (!n) { g.hud.toast('L’agent : « Vous n’êtes pas recherché. Circulez. »'); return; }
  if (s.alarmed) return;
  const fine = 100 + 120 * n;
  s.doAction('Vous posez les mains sur le comptoir…', 2.5, () => {
    const paid = Math.min(g.money, fine);
    g.money -= paid;
    g.police.reset();
    B.copT = 0;
    g.hud.toast(`Vous vous êtes rendu : amende de ${formatMoney(paid)}, et vous gardez vos armes. L’agent : « Que je ne vous revoie pas. »`);
    g.persist();
  }, { anim: 'hands', heading: 0 });
}

function evidence(s, B, steal) {
  const g = s.game, pl = g.player, conf = g.confiscated || {};
  const ids = Object.keys(conf).filter((id) => WEAPONS[id] && id !== 'fists');
  if (!ids.length) { g.hud.toast(steal ? 'Le casier des scellés ne contient rien à vous.' : 'L’agent : « Aucun objet saisi à votre nom. »'); return; }
  const give = () => {
    for (const id of ids) {
      if (pl.ammo[id]) pl.ammo[id].reserve += (conf[id].clip || 0) + (conf[id].reserve || 0);
      else pl.ammo[id] = { clip: conf[id].clip || 0, reserve: conf[id].reserve || 0 };
      copyMods(conf[id], pl.ammo[id]);
    }
    if (pl.weapon === 'fists') pl.weapon = ids[0];
    g.confiscated = {};
    showSeized(B, g);
    g.persist();
  };
  const names = ids.map((id) => WEAPONS[id].name).join(', ');
  if (!steal) {
    if (!s.buy(300, give)()) return;
    g.hud.toast(`Restitution des scellés (300 €) : ${names}. Signez ici, et ici.`);
    return;
  }
  if (s.watched()) { s.alarm(2, 'scellés'); wantedAt(s, 2); g.hud.toast('« Hé ! Il fouille les scellés ! » Tous les agents dégainent.'); return; }
  s.doAction('Vous forcez le casier des scellés…', 3, () => {
    if (s.watched()) { s.alarm(2, 'scellés'); wantedAt(s, 2); g.hud.toast('Pris la main dans le casier ! Les agents dégainent.'); return; }
    give();
    g.hud.toast(`Vous récupérez vos armes en douce : ${names}.`);
  }, { anim: 'crouch', heading: Math.PI / 2 });
}

// The player's seized weapons lie on the evidence table, in bags.
function showSeized(B, g) {
  B.seized.clear();
  const ids = Object.keys(g.confiscated || {}).filter((id) => WEAPONS[id] && id !== 'fists');
  const metal = B.mat(0x2b2b2b, { metalness: 0.7, roughness: 0.35 }), grip = B.mat(0x4e342e, { roughness: 0.7 });
  ids.forEach((id, k) => {
    const gun = gunShape(id, metal, grip);
    gun.rotation.set(-Math.PI / 2, 0, 0.3 * k);
    gun.scale.setScalar(1.5);
    gun.position.set(4.95, 0.86, 11.5 + k * 0.42);
    B.seized.add(gun);
  });
}

function commissariat() {
  return {
    id: 'commissariat', brand: 'commissariat', size: [16, 16], height: 3.6, noKit: false,
    street: { poi: 'commissariat', width: 8 },
    welcome: 'accueil du public, cellules de garde à vue et salle des scellés. Pas de bêtises ici.',
    onEnter(s) {
      const B = s.current.B, g = s.game;
      B.copT = 0;
      wantedBoard(B, g);
      showSeized(B, g);
      if (g.police.wanted > 0) setTimeout(() => { if (s.current && s.current.B === B && g.police.wanted > 0) g.hud.toast('L’agent d’accueil : « Vous ! Au comptoir, les mains bien visibles ! » (E au comptoir : se rendre)'); }, 1200);
    },
    update(s, dt) {
      const B = s.current.B, g = s.game;
      // Wanted and not surrendering: the officers lose patience.
      if (g.police.wanted > 0 && !s.alarmed && !g.player.busy) {
        B.copT += dt;
        if (B.copT > 10) { s.alarm(2, 'recherché'); g.hud.toast('Les agents dégainent : « Police ! Ne bougez plus ! »'); }
      }
      // When it goes wrong, these officers have guns.
      for (const n of s.npcs) {
        if (isCop(n) && n.state === 'hostile' && n.role !== 'cop') { n.role = 'cop'; n.shootCd = rand.range(0.8, 1.6); }
      }
      if (s.alarmed && g.police.wanted < 2) wantedAt(s, 2);
      B.cofT -= dt;
    },
    build(B, sys) {
      const { W, D, H } = B;
      B.shell({ floor: tileTexture('#c9cfd6', '#bcc3cb', 4, 'rgba(0,0,0,0.1)'), floorTile: 2, floorRough: 0.4, wall: 0xe8eaee, frame: 0x1a237e, ceiling: 0xf0f1f3 });
      const navy = B.mat(0x1a237e, { roughness: 0.5 }), grey = B.mat(0x9e9e9e, { roughness: 0.6 }), steel = B.mat(0x78909c, { metalness: 0.7, roughness: 0.35 });
      const wallM = B.mat(0xe8eaee, { roughness: 0.85 });
      for (const sx of [-1, 1]) B.box(sx * (W / 2 - 0.02), 0, sx * W / 2, D, 1.0, 1.15, navy, null, false);
      // French flag and the "Police nationale" plaque.
      for (const [k, c] of [[0, 0x0055a4], [1, 0xffffff], [2, 0xef4135]]) B.plane(-7.95, 2.7, 6.5 + k * 0.35, 0.35, 0.7, Math.PI / 2, B.mat(c, { side: THREE.DoubleSide }));
      sign(B, 0, 2.78, 4.93, 3.2, 0.42, Math.PI, 'POLICE NATIONALE · ACCUEIL', '#1a237e', '#fff');

      // -- Front desk behind glass.
      B.box(-3, 5.0, 3, 5.9, 0, 1.1, B.mat(0x37474f, { roughness: 0.5 }), null);
      B.box(-3.05, 4.95, 3.05, 5.95, 1.1, 1.15, B.mat(0xcfd8dc, { roughness: 0.4 }), null, false);
      B.box(-3, 4.98, 3, 5.02, 1.15, 2.4, glass(0.18), null, false);
      B.box(-3, 4.95, 3, 5.95, 2.4, 2.5, navy, null, false);
      B.solid(-3, 5, 3, 6);
      laptop(B, -1.2, 5.5, Math.PI, 1.15);
      coffeeCup(B, 1.4, 5.6, 1.15);
      B.npc('guard', 0, 6.6, Math.PI, { name: 'Agent Dupuis', outfit: COP_OUTFIT });
      B.npc('guard', -5.6, 7.4, Math.PI * 0.75, { name: 'Brigadier Cassagne', outfit: COP_OUTFIT });
      B.act({ x: 0, z: 4.2, r: 1.0, label: (s) => (s.game.police.wanted > 0 ? 'Se rendre (amende réduite, vous gardez vos armes)' : 'Accueil : porter plainte, objets saisis'), act: (s) => {
        const g = s.game;
        if (g.police.wanted > 0) { surrender(s, B); return; }
        g.hud.shop('Accueil du commissariat', 'L’agent Dupuis tape avec deux doigts.', [
          { label: 'Porter plainte pour un vol de pralines', price: 0, action: () => {
            g.hud.closeShop();
            g.hud.toast('« Encore des pralines ? Ça fait la cinquième boutique cette semaine. » L’agent ne lève pas les yeux. « Plainte n° 4 812. »');
            if (!s.flags.plainteAt || g.time - s.flags.plainteAt > 300) { s.flags.plainteAt = g.time; setTimeout(() => { if (s.current) revealPralines(s, 1, 'La carte des signalements'); }, 1800); }
            return true;
          } },
          { label: 'Récupérer vos armes saisies', price: 300, action: () => { g.hud.closeShop(); evidence(s, B, false); return true; } },
          { label: 'Demander le chemin de la boutique Pralus', price: 0, action: () => { g.hud.closeShop(); const p = g.world.pois.pralus; if (p) { g.hud.waypoint = { x: p.x, z: p.z }; } g.hud.toast('L’agent vous dévisage : « 32 rue de Brest. Pourquoi ? » Point placé sur votre GPS.'); return true; } },
        ]);
      } });

      // -- Waiting bench and the wanted board.
      B.box(-7.95, 1.2, -7.4, 4.8, 0.42, 0.48, B.mat(0x546e7a), null);
      B.box(-7.98, 1.2, -7.9, 4.8, 0.48, 1.0, B.mat(0x546e7a), null, false);
      B.solid(-8, 1, -7, 5);
      B.npc('customer', -7.6, 1.9, Math.PI / 2, { sit: true, outfit: { jacket: 0x3e2723, hat: 0x212121 } });
      B.npc('customer', -7.6, 3.9, Math.PI / 2, { sit: true, outfit: { female: true, jacket: 0xf48fb1 } });
      B.act({ x: -6.6, z: 2.9, r: 0.8, label: 'Discuter avec les gens qui attendent', act: (s) => s.game.hud.toast(rand.pick([
        'Une dame : « On m’a volé mon vélo. Et mes pralines. Les pralines, surtout. »',
        'Un monsieur menotté : « J’ai rien fait. Demandez à mon avocat. »',
        'Une dame : « Paraît que des policiers touchent de l’argent d’un certain Baron… »',
      ])) });
      B.board = screenPlane(B, W / 2 - 0.05, 1.9, 3.0, 2.4, 1.15, -Math.PI / 2, 512, 240, 0.15);
      B.act({ x: 6.5, z: 3.0, r: 0.9, label: 'Lire les avis de recherche', act: (s) => {
        const g = s.game;
        wantedBoard(B, g);
        g.hud.toast(g.police.wanted ? 'Votre portrait-robot est au milieu du tableau. Ressemblant, en plus.' : 'Un portrait-robot d’un « homme d’une trentaine d’années, chemise bleu clair, barbe de trois jours ». Ça pourrait être n’importe qui.');
      } });
      // Coffee corner with the brigade's doughnuts.
      B.box(5.6, 6.6, 7.95, 7.5, 0.85, 0.9, B.mat(0x8d6e63), null);
      B.box(5.7, 6.7, 7.9, 7.4, 0, 0.85, B.mat(0x6d4c41), null, false);
      B.solid(5, 6, 8, 8);
      B.box(7.2, 6.8, 7.7, 7.3, 0.9, 1.35, B.mat(0x212121, { metalness: 0.5 }), null, false);
      const dough = [];
      for (let k = 0; k < 8; k++) dough.push({ x: 6.0 + (k % 4) * 0.12, y: 0.93, z: 6.95 + Math.floor(k / 4) * 0.12, rx: Math.PI / 2, sx: 1, sy: 1, sz: 1, c: [0xf8bbd0, 0x8d6e63, 0xffe082][k % 3] });
      inst(B, new THREE.TorusGeometry(0.045, 0.022, 6, 12), dough, { rough: 0.6 });
      B.box(5.9, 6.85, 6.5, 7.25, 0.9, 0.92, B.mat(0xffffff), null, false);
      B.act({ x: 6.6, z: 5.6, r: 0.8, label: 'Piquer un beignet de la brigade', act: (s) => {
        const g = s.game;
        if (s.watched()) { g.hud.toast('Le brigadier : « Touche pas aux beignets, toi. » Il ne rigole pas.'); return; }
        s.heal(10, 'Un beignet à la praline, encore moelleux. Le crime parfait (+10 santé).');
      } });

      // -- Partition, cells (left), the inspectors' desk, the evidence cage (right).
      B.wallX(9, -W / 2, W / 2, wallM, [[-1, 1]]);
      sign(B, 0, 2.75, 9.37, 2.0, 0.3, Math.PI, 'ACCÈS RÉSERVÉ', '#b71c1c', '#fff');
      // Cells: two, behind bars (z 11.5), a bench in each, one prisoner. The
      // right one is his in garde à vue (systems/custody.js): walkable inside
      // (x -5..-2, z 12..15), its barred door at x -4.95..-4.05 swings out.
      const bars = [];
      for (let x = -7.9; x < -2; x += 0.16) if (x < -4.98 || x > -4.02) bars.push({ x, y: H / 2, z: 11.5, sx: 1, sy: H, sz: 1, c: 0x546e7a });
      inst(B, new THREE.CylinderGeometry(0.018, 0.018, 1, 6), bars, { metal: 0.7, rough: 0.35 });
      B.box(-8, 11.43, -4.98, 11.57, 1.05, 1.1, steel, null, false);
      B.box(-4.02, 11.43, -2, 11.57, 1.05, 1.1, steel, null, false);
      B.box(-2.1, 11.5, -1.9, D, 0, H, wallM, null, false);
      B.box(-5.1, 11.5, -4.9, D, 0, H, wallM, null, false);
      B.solid(-8, 11, -2, 12); // (the bars)
      B.solid(-8, 12, -5, D); // (the other cell, its prisoner)
      B.solid(-2, 11, -1, D); // (the wall to the inspectors')
      B.solid(-5, 15, -2, D); // (the bench)
      B.solid(-3, 12, -2, 13); // (the bowl)
      {
        const door = new THREE.Group(), dm = B.mat(0x546e7a, { metalness: 0.7, roughness: 0.35 });
        door.position.set(-4.95, 0, 11.5);
        for (let k = 0; k < 6; k++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, H, 6), dm); b.position.set(0.06 + k * 0.16, H / 2, 0); door.add(b); }
        for (const y of [0.08, 1.07, H - 0.12]) { const r = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.05), dm); r.position.set(0.45, y, 0); door.add(r); }
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.08), B.mat(0x37474f, { metalness: 0.6 }));
        lock.position.set(0.84, 1.07, 0);
        door.add(lock);
        B.group.add(door);
        B.cellDoor = door;
      }
      // In garde à vue (systems/custody.js): his rights at the bars, the
      // bench, the man in the next cell through the wall.
      const inCell = (s) => !!(s.game.custody && s.game.custody.inCell);
      B.act({ x: -4.35, z: 12.4, r: 0.75, cond: inCell, label: 'Appeler le brigadier : vos droits', act: (s) => s.game.custody.rights() });
      B.act({ x: -3.5, z: 14.4, r: 0.8, cond: inCell, label: 'S’allonger sur le banc (attendre l’audition)', act: (s) => s.game.custody.lieDown() });
      B.act({ x: -4.68, z: 13.7, r: 0.5, cond: inCell, label: 'Parler au voisin à travers le mur', act: (s) => s.game.custody.neighbour() });
      for (const x0 of [-7.9, -4.9]) { B.box(x0, 14.8, x0 + 2.8, 15.4, 0.42, 0.48, grey, null); B.box(x0 + 2.0, 12.1, x0 + 2.6, 12.7, 0, 0.4, B.mat(0xeeeeee), null, false); }
      B.npc('customer', -6.5, 15.0, Math.PI, { sit: true, name: 'Le détenu', outfit: { beard: true, hairStyle: 'curly', jacket: 0x5d4037, top: 0x8d6e63, hat: 0x3e2723 } });
      B.act({ x: -6.5, z: 10.3, r: 0.9, label: 'Parler au prisonnier', act: (s) => {
        const g = s.game;
        g.hud.toast(rand.pick([
          'Le détenu : « Recel ? Moi ? Je vendais des chocolats sur le marché. Avec facture. Presque. »',
          'Le détenu : « Le Baron ? Ses camionnettes vertes déchargent à l’entrepôt du quai. Je dis ça, je dis rien. »',
          'Le détenu : « Glisse-moi une cigarette et je te dis où mon équipe a planqué un sachet en 2009. »',
        ]));
        if (!s.flags.detenuAt || g.time - s.flags.detenuAt > 360) { s.flags.detenuAt = g.time; setTimeout(() => { if (s.current) revealPralines(s, 1, 'Le détenu'); }, 2200); }
      } });
      // Inspectors' desk, files, mugshot wall.
      B.box(-0.9, 12.6, 0.9, 13.4, 0.72, 0.76, B.mat(0x795548), null);
      B.solid(-1, 12, 1, 14);
      laptop(B, 0, 13.0, Math.PI, 0.76);
      // (the hearing: his chair, hers)
      // (fixed to the floor: nothing to throw)
      const seatM = B.mat(0x263238, { roughness: 0.6 }), legM = B.mat(0x444a4e, { metalness: 0.6, roughness: 0.4 });
      for (const [cz, bz] of [[11.72, -1], [14.38, 1]]) {
        B.box(-0.22, cz - 0.22, 0.22, cz + 0.22, 0.42, 0.47, seatM, null, false);
        B.box(-0.2, cz + bz * 0.2 - 0.025, 0.2, cz + bz * 0.2 + 0.025, 0.47, 0.9, seatM, null, false);
        for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) B.box(dx - 0.018, cz + dz - 0.018, dx + 0.018, cz + dz + 0.018, 0, 0.42, legM, null, false);
      }
      inst(B, pastryGeos().box, Array.from({ length: 6 }, (_, k) => ({ x: -0.7 + (k % 2) * 0.25, y: 0.8 + Math.floor(k / 2) * 0.035, z: 12.85, sx: 0.22, sy: 0.03, sz: 0.3, c: [0xf9a825, 0x90caf9, 0xef9a9a][k % 3] })));
      B.act({ x: 0, z: 11.9, r: 0.8, label: 'Fouiller les dossiers des inspecteurs', act: (s) => {
        const g = s.game;
        if (s.watched()) { g.hud.toast('« Vous cherchez quelque chose ? » Vous faites semblant de lire l’heure.'); return; }
        s.doAction('Vous feuilletez les dossiers…', 2.5, () => g.hud.toast(rand.pick([
          'Dossier « LE BARON » : 31 plaintes, toutes classées sans suite. Le nom du commissaire de la brigade du Rhône est au bas de chaque page.',
          'Dossier « CHEMISE BLEUE » : « suspect insaisissable, aime les traboules ». Flatteur.',
          'Rapport : « braquage Pralus, rue de Brest : un homme seul, armé, chemise bleue ». Il serait temps d’en changer.',
        ])), { anim: 'work', heading: 0 });
      } });
      B.plane(0, 1.4, D - 0.04, 1.6, 2.2, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(160, 220, (c, w, h) => {
        c.fillStyle = '#eceff1'; c.fillRect(0, 0, w, h);
        c.strokeStyle = '#37474f'; c.fillStyle = '#37474f'; c.font = '10px monospace';
        for (let k = 0; k <= 10; k++) { const y = h - 10 - k * 19; c.beginPath(); c.moveTo(0, y); c.lineTo(k % 2 ? 20 : 34, y); c.stroke(); c.fillText(`${100 + k * 10}`, 36, y + 3); }
      }), roughness: 0.8 }));
      B.act({ x: 0, z: D - 0.9, r: 0.7, label: 'Poser devant la toise', act: (s) => {
        const g = s.game;
        g.audio.click();
        g.cam.shake = 0.05;
        g.hud.toast('Flash ! « De face… de profil… » Votre plus beau profil, pour l’album de la police.');
      } });
      // Evidence cage (right): wire mesh, shelves, the lockers.
      const mesh = canvasTex(64, 64, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = '#90a4ae'; c.lineWidth = 7; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke(); });
      mesh.wrapS = mesh.wrapT = THREE.RepeatWrapping;
      const cage = new THREE.MeshStandardMaterial({ map: repeatTex(mesh, 72, 32), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.6 });
      B.wallZ(2, 9, D, cage, [[11, 12]]);
      sign(B, 2.38, 2.3, 11.5, 1.0, 0.24, -Math.PI / 2, 'SCELLÉS', '#37474f', '#fff');
      shelf(B, 7, 10.5, 8, 15.5, 2.0, ['#a1887f', '#8d6e63', '#bcaaa4', '#d7ccc8'], 55, 0x78909c);
      B.box(3.6, 15.3, 6.6, 15.95, 0, 1.9, B.mat(0x607d8b, { metalness: 0.5, roughness: 0.4 }), null);
      for (let k = 0; k < 6; k++) B.box(3.65 + k * 0.5, 15.28, 4.05 + k * 0.5, 15.3, 0.2, 1.8, B.mat(0x546e7a, { metalness: 0.5 }), null, false);
      B.solid(3, 15, 7, 16);
      B.act({ x: 5.1, z: 14.4, r: 0.9, label: 'Forcer le casier des scellés', act: (s) => evidence(s, B, true) });
      B.box(4.5, 11.2, 6.5, 12.2, 0.78, 0.82, steel, null);
      for (const [x, z] of [[4.55, 11.25], [6.45, 11.25], [4.55, 12.15], [6.45, 12.15]]) B.box(x - 0.02, z - 0.02, x + 0.02, z + 0.02, 0, 0.78, steel, null, false);
      B.solid(4, 11, 7, 13);
      inst(B, pastryGeos().box, Array.from({ length: 6 }, (_, k) => ({ x: 5.65 + (k % 2) * 0.45, y: 0.86, z: 11.45 + Math.floor(k / 2) * 0.3, ry: k * 0.4, sx: 0.3, sy: 0.06, sz: 0.22, c: [0xfff9c4, 0xe3f2fd, 0xffffff][k % 3] })), { rough: 0.3 });
      B.seized = new THREE.Group();
      B.group.add(B.seized);
      B.act({ x: 3.5, z: 11.7, r: 0.7, label: 'Regarder la table des scellés', act: (s) => {
        const ids = Object.keys(s.game.confiscated || {}).filter((id) => WEAPONS[id] && id !== 'fists');
        s.game.hud.toast(ids.length ? `Sur la table, sous plastique : ${ids.map((id) => WEAPONS[id].name).join(', ')}. Les vôtres.` : 'Un vélo rose, trois scooters, des pralines « pièces à conviction »… rien à vous.');
      } });

      B.light(0, 3.5, 0xf2f6ff, 30);
      B.light(-4.5, 13, 0xe8eeff, 16);
      B.light(3.5, 13, 0xf2f6ff, 22);
      for (const [x, z] of [[-3, 2.5], [3, 3], [-4.5, 6.5], [4, 6]]) B.spot(x, z);
      B.copT = 0; B.cofT = 0;
      void sys;
    },
  };
}


// ============================================================================
// ---- Entrepôt du quai -----------------------------------------------------------
// ============================================================================
// A corrugated rolling shutter (street front and loading docks).
export function shutterTexture(opts = {}) {
  return canvasTex(512, 512, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#9aa3aa'); gr.addColorStop(1, '#7d868d');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 14) {
      c.fillStyle = 'rgba(255,255,255,0.22)'; c.fillRect(0, y, w, 3);
      c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0, y + 10, w, 3);
    }
    for (let k = 0; k < 40; k++) { c.fillStyle = `rgba(90,60,30,${rand() * 0.12})`; c.fillRect(rand() * w, rand() * h, rand() * 40, rand() * 8); } // rust
    // Hazard stripes at the bottom bar.
    for (let x = -40; x < w; x += 40) { c.fillStyle = '#f9a825'; c.beginPath(); c.moveTo(x, h); c.lineTo(x + 20, h); c.lineTo(x + 40, h - 22); c.lineTo(x + 20, h - 22); c.fill(); }
    c.fillStyle = '#212121'; c.fillRect(0, h - 26, w, 4);
    if (opts.door) {
      // The wicket door you actually walk through.
      const x0 = w / 2 - 70, x1 = w / 2 + 70, y0 = h - 300;
      c.fillStyle = '#6f787f'; c.fillRect(x0, y0, x1 - x0, h - 26 - y0);
      c.strokeStyle = '#3b4247'; c.lineWidth = 6; c.strokeRect(x0, y0, x1 - x0, h - 26 - y0);
      c.fillStyle = '#212121'; c.fillRect(x1 - 30, y0 + 140, 14, 30);
    }
    if (opts.label) {
      c.fillStyle = 'rgba(255,255,255,0.85)'; c.font = 'bold 64px "Courier New", monospace'; c.textAlign = 'center';
      c.fillText(opts.label, w / 2, 110);
    }
    if (opts.tag) {
      c.save(); c.translate(w * 0.72, h * 0.42); c.rotate(-0.12);
      c.fillStyle = '#e0559a'; c.font = 'italic bold 54px Georgia, serif'; c.textAlign = 'center'; c.fillText(opts.tag, 0, 0);
      c.restore();
    }
  });
}

// The quay behind the loading docks: the Rhône, a barge, the far bank.
function quayView() {
  return canvasTex(512, 384, (c, w, h) => {
    const sky = c.createLinearGradient(0, 0, 0, h * 0.5);
    sky.addColorStop(0, '#8ec5ea'); sky.addColorStop(1, '#dcefff');
    c.fillStyle = sky; c.fillRect(0, 0, w, h * 0.5);
    const cols = ['#e8c39e', '#f2d7b6', '#d9a679', '#f0e0c8', '#e3b48c', '#cfa07a'];
    for (let x = 0; x < w; x += 34) {
      const bh = 60 + (x * 7) % 50;
      c.fillStyle = cols[(x / 34) % cols.length | 0]; c.fillRect(x, h * 0.5 - bh, 34, bh);
      c.fillStyle = '#2c3e50'; for (let y = h * 0.5 - bh + 10; y < h * 0.5 - 8; y += 16) for (let k = 0; k < 3; k++) c.fillRect(x + 5 + k * 10, y, 5, 8);
      c.fillStyle = '#a0522d'; c.fillRect(x, h * 0.5 - bh - 6, 34, 6);
    }
    const water = c.createLinearGradient(0, h * 0.5, 0, h * 0.8);
    water.addColorStop(0, '#4f7f95'); water.addColorStop(1, '#2f5566');
    c.fillStyle = water; c.fillRect(0, h * 0.5, w, h * 0.3);
    c.fillStyle = 'rgba(255,255,255,0.25)'; for (let k = 0; k < 60; k++) c.fillRect(rand() * w, h * 0.5 + rand() * h * 0.3, 10 + rand() * 20, 1.5);
    // A barge.
    c.fillStyle = '#263238'; c.fillRect(w * 0.2, h * 0.6, w * 0.5, 22);
    c.fillStyle = '#b71c1c'; c.fillRect(w * 0.2, h * 0.6 + 16, w * 0.5, 6);
    c.fillStyle = '#eceff1'; c.fillRect(w * 0.6, h * 0.6 - 26, 50, 26);
    c.fillStyle = '#e0559a'; for (let k = 0; k < 6; k++) c.fillRect(w * 0.22 + k * 34, h * 0.6 - 14, 30, 14);
    // The quay paving and its bollards.
    c.fillStyle = '#9e9387'; c.fillRect(0, h * 0.8, w, h * 0.2);
    c.strokeStyle = 'rgba(0,0,0,0.15)'; for (let x = 0; x < w; x += 24) { c.beginPath(); c.moveTo(x, h * 0.8); c.lineTo(x - 30, h); c.stroke(); }
    c.fillStyle = '#333'; for (let x = 40; x < w; x += 140) c.fillRect(x, h * 0.8 - 14, 14, 18);
  });
}

function rack(B, x0, z0, x1, z1, seed, colors) {
  const steel = B.mat(0x1565c0, { metalness: 0.5, roughness: 0.45 }), beam = B.mat(0xef6c00, { metalness: 0.4, roughness: 0.5 });
  const alongZ = z1 - z0 > x1 - x0, L = alongZ ? z1 - z0 : x1 - x0, bays = Math.max(1, Math.round(L / 2.6)), bay = L / bays;
  const posts = [], beams = [], pallets = [], cargo = [];
  const rng = (k) => { const v = Math.sin(seed * 91.7 + k * 12.9898) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i <= bays; i++) {
    const t = (alongZ ? z0 : x0) + i * bay;
    for (const e of [0, 1]) {
      const a = alongZ ? (e ? x1 - 0.06 : x0 + 0.06) : t, b = alongZ ? t : (e ? z1 - 0.06 : z0 + 0.06);
      posts.push({ x: a, y: 2.75, z: b, sx: 0.09, sy: 5.5, sz: 0.09, c: 0x1565c0 });
    }
  }
  let k = 0;
  for (const y of [0.0, 1.6, 3.2, 4.8]) {
    for (const e of [0, 1]) {
      if (y > 0) beams.push(alongZ ? { x: e ? x1 - 0.06 : x0 + 0.06, y, z: (z0 + z1) / 2, sx: 0.07, sy: 0.12, sz: L, c: 0xef6c00 } : { x: (x0 + x1) / 2, y, z: e ? z1 - 0.06 : z0 + 0.06, sx: L, sy: 0.12, sz: 0.07, c: 0xef6c00 });
    }
    for (let i = 0; i < bays; i++) {
      k++;
      if (rng(k) < 0.12) continue; // an empty slot
      const t = (alongZ ? z0 : x0) + (i + 0.5) * bay;
      const cx = alongZ ? (x0 + x1) / 2 : t, cz = alongZ ? t : (z0 + z1) / 2;
      const pw = Math.min(1.0, (alongZ ? x1 - x0 : z1 - z0) - 0.2);
      pallets.push({ x: cx, y: y + 0.13, z: cz, sx: alongZ ? pw : bay - 0.4, sy: 0.13, sz: alongZ ? bay - 0.4 : pw, c: 0xb08850 });
      const n = 2 + Math.floor(rng(k + 50) * 3);
      for (let q = 0; q < n; q++) {
        const hgt = 0.35 + rng(k * 3 + q) * 0.5;
        cargo.push({ x: cx + (alongZ ? (rng(k + q) - 0.5) * 0.2 : (q - (n - 1) / 2) * (bay - 0.5) / n), y: y + 0.2 + hgt / 2, z: cz + (alongZ ? (q - (n - 1) / 2) * (bay - 0.5) / n : (rng(k + q) - 0.5) * 0.2), sx: alongZ ? pw * 0.9 : (bay - 0.6) / n, sy: hgt, sz: alongZ ? (bay - 0.6) / n : pw * 0.9, c: colors[Math.floor(rng(k * 7 + q) * colors.length)] });
      }
    }
  }
  const box = pastryGeos().box;
  inst(B, box, posts, { metal: 0.5, rough: 0.45 });
  inst(B, box, beams, { metal: 0.4, rough: 0.5 });
  inst(B, box, pallets, { rough: 0.9 });
  inst(B, box, cargo, { rough: 0.85 });
  B.solid(x0, z0, x1, z1);
  void steel; void beam;
}

function forklift(B) {
  const g = new THREE.Group();
  const yellow = B.mat(0xf9a825, { roughness: 0.45, metalness: 0.2 }), black = B.mat(0x212121, { roughness: 0.6 }), grey = B.mat(0x546e7a, { metalness: 0.6, roughness: 0.4 });
  const add = (geo, mat, x, y, z, parent = g) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m; };
  add(new THREE.BoxGeometry(1.1, 0.7, 1.7), yellow, 0, 0.6, 0);
  add(new THREE.BoxGeometry(1.1, 0.75, 0.5), black, 0, 0.75, -0.85); // counterweight
  add(new THREE.BoxGeometry(0.5, 0.12, 0.5), black, 0, 1.0, -0.25); // seat
  add(new THREE.BoxGeometry(0.5, 0.5, 0.1), black, 0, 1.25, -0.5);
  add(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 16), black, 0, 1.25, 0.35).rotation.x = -0.9; // steering wheel
  for (const [x, z] of [[-0.5, -0.65], [0.5, -0.65], [-0.5, 0.65], [0.5, 0.65]]) add(new THREE.BoxGeometry(0.06, 1.4, 0.06), black, x, 1.65, z);
  add(new THREE.BoxGeometry(1.1, 0.06, 1.4), black, 0, 2.35, 0);
  for (const [x, z, r] of [[-0.58, 0.55, 0.3], [0.58, 0.55, 0.3], [-0.58, -0.6, 0.24], [0.58, -0.6, 0.24]]) {
    add(new THREE.CylinderGeometry(r, r, 0.22, 16), black, x, r, z).rotation.z = Math.PI / 2;
  }
  for (const x of [-0.38, 0.38]) add(new THREE.BoxGeometry(0.08, 2.3, 0.1), grey, x, 1.15, 0.95);
  // The moving part: inner mast, carriage, forks (and a pallet during the job).
  const lift = new THREE.Group();
  lift.position.set(0, 0, 1.0);
  g.add(lift);
  for (const x of [-0.3, 0.3]) add(new THREE.BoxGeometry(0.07, 2.2, 0.08), grey, x, 1.2, 0.02, lift);
  add(new THREE.BoxGeometry(0.9, 0.4, 0.05), black, 0, 0.35, 0.08, lift);
  for (const x of [-0.25, 0.25]) add(new THREE.BoxGeometry(0.1, 0.05, 1.1), grey, x, 0.15, 0.6, lift);
  const pallet = new THREE.Group();
  add(new THREE.BoxGeometry(1.0, 0.13, 1.1), B.mat(0xb08850, { roughness: 0.9 }), 0, 0.25, 0.65, pallet);
  add(new THREE.BoxGeometry(0.9, 0.6, 1.0), B.mat(0xc8a46b, { roughness: 0.9 }), 0, 0.62, 0.65, pallet);
  add(new THREE.BoxGeometry(0.92, 0.04, 1.02), B.mat(0xe0559a, { roughness: 0.6 }), 0, 0.75, 0.65, pallet);
  pallet.visible = false;
  lift.add(pallet);
  return { g, lift, pallet };
}

function forkJob(s, B) {
  const g = s.game;
  if (s.flags.forkAt && g.time - s.flags.forkAt < 240) { g.hud.toast('Dédé, le contremaître : « Plus de palettes pour l’instant. Repasse plus tard ! »'); return; }
  if (!B.clockedIn && s.watched()) { g.hud.toast('Dédé : « Hé ! Tu pointes d’abord, à la pointeuse près de l’entrée ! »'); return; }
  const back = onSeat(s, 4.0, 10.2, -Math.PI / 2);
  const levels = [[1.6, 'bas'], [3.2, 'milieu'], [4.8, 'haut']];
  let ok = 0;
  B.forkOn = true;
  B.fork.pallet.visible = true;
  g.hud.toast('Vous montez sur le chariot élévateur. Levez les fourches juste à hauteur de l’étagère (E).');
  const step = (i) => {
    const c = levels[i][0] / 5;
    s.doMeter(`Palette ${i + 1} / 3 : fourches au niveau ${levels[i][1]}`, 0.42, [c - 0.04, c + 0.04], (res) => {
      if (res === 'parfait') { ok++; g.audio.click(); g.hud.toast('Clac : la palette glisse pile sur les lisses.'); }
      else { g.audio.crash(3); g.cam.shake = 0.3; g.hud.toast(res === 'tôt' ? 'Trop bas ! La palette tape la lisse et deux cartons tombent.' : 'Trop haut ! Les cartons dégringolent du sommet.'); }
      if (i < 2) { step(i + 1); return; }
      back();
      B.forkOn = false;
      B.fork.pallet.visible = false;
      s.flags.forkAt = g.time;
      const pay = B.clockedIn ? ok * 30 + (ok === 3 ? 30 : 0) : 0;
      if (pay) g.addMoney(pay);
      g.hud.toast(B.clockedIn ? `Fin de la tournée : ${ok} / 3 palettes bien rangées. Dédé vous paie ${formatMoney(pay)}.` : `${ok} / 3 palettes rangées… sans avoir pointé : pas de paie.`);
    }, { anim: 'sit', heading: -Math.PI / 2, y: 0.55 });
  };
  step(0);
}

function cageGate(s, B) {
  const g = s.game;
  if (B.gateOpen) { g.hud.toast('La grille est ouverte.'); return; }
  const w = s.watched();
  if (w) { g.hud.toast(`${w.name || 'Le vigile'} : « Tu cherches quelque chose, toi ? Dégage de cette grille. »`); return; }
  s.doMeter('Vous crochetez le cadenas…', 0.75, [0.6, 0.7], (res) => {
    if (res !== 'parfait') { g.audio.beep(); g.hud.toast('Le crochet ripe. Le cadenas tient bon (réessayez).'); return; }
    if (s.watched()) { srAlarm(s, 'Le vigile vous a vu forcer la grille !'); return; }
    B.gateOpen = true;
    B.grid.fillRect(B.ox + 5, B.oz + 14, B.ox + 7, B.oz + 15, T.OPEN);
    g.audio.click();
    g.hud.toast('Clic. La grille de la cage du Baron s’ouvre en grinçant.');
  }, { anim: 'crouch', heading: 0 });
}

function srAlarm(s, msg) {
  for (const n of s.npcs) if (n.role === 'guard' && !n.ped.dead) n.state = 'hostile';
  s.alarm(1, 'vol');
  wantedAt(s, 1);
  s.game.hud.toast(msg);
}

function stealCrate(s, B) {
  const g = s.game;
  if (B.crates <= 0) { g.hud.toast('Il ne reste que des caisses vides et du papier bulle.'); return; }
  if (s.watched()) { srAlarm(s, 'Le vigile : « Au voleur ! » Il fonce sur vous.'); return; }
  s.doAction('Vous ouvrez une caisse du Baron…', 2.2, () => {
    B.crates--;
    B.crateMesh.count = Math.max(0, B.crateMesh.count - 4);
    g.stock.add(3);
    g.hud.toast(rand.pick([
      'Des vraies, encore dans leurs boîtes : le Baron les a volées à un de vos acheteurs. 3 boîtes pour Lulu.',
      'Sous des fausses pralines au colorant, trois boîtes authentiques. Vous les gardez pour Lulu.',
      'Des pralines roses par cartons entiers. Vous en chargez trois boîtes.',
    ]) + ` (stock : ${g.stock.count})`);
    if (s.watched()) srAlarm(s, 'Pris la main dans la caisse ! Le vigile arrive.');
  }, { anim: 'crouch', heading: Math.PI / 2 });
}

function goldCrate(s, B) {
  const g = s.game;
  if (B.goldOpen) { g.hud.toast('La caisse est vide : vous avez déjà pris le plan et les bouteilles.'); return; }
  s.doMeter('Pied-de-biche sous le couvercle…', 0.9, [0.45, 0.6], (res) => {
    if (res !== 'parfait') { g.audio.beep(); g.hud.toast('Le pied-de-biche glisse. Ça fait un boucan de tous les diables.'); if (s.watched()) srAlarm(s, 'Le vigile a entendu !'); return; }
    B.goldOpen = true;
    g.audio.click();
    g.hud.toast('Dans la caisse : six bouteilles de champagne volées et le plan de tournée du fourgon blindé, annoté au feutre vert. Le Baron le guette aussi.');
    if (!s.flags.goldPlan) {
      s.flags.goldPlan = true;
      g.addMoney(240);
      if (g.phone) g.phone.text('Lulu', 'Le Baron s’intéresse au fourgon ? Il faudra passer avant lui. Et le champagne, je te le reprends : 240 €, c’est viré.');
      setTimeout(() => { if (s.current) revealPralines(s, 2, 'Le plan de tournée'); }, 1600);
    }
  }, { anim: 'crouch', heading: Math.PI / 2 });
}

function stealVan(s, B) {
  const g = s.game;
  if (!B.van.visible) { g.hud.toast('La place du fourgon est vide (c’est vous qui l’avez pris).'); return; }
  if (!B.dockOpen) { g.hud.toast('Le rideau du quai est baissé : ouvrez-le d’abord (boîtier vert au fond).'); return; }
  if (s.watched()) srAlarm(s, 'Le vigile : « Hé ! Descends de ce fourgon ! »');
  s.doAction('Vous trafiquez les fils sous le volant…', 3, () => {
    s.flags.vanAt = g.time;
    B.van.visible = false;
    s.leave(true);
    const v = g.phone && g.phone.spawnNear('utilitaire', BARON_GREEN);
    if (v) {
      g.player.enterVehicle(v);
    }
    g.police.setWanted(Math.max(g.police.wanted, 2), g.player.x, g.player.z);
    g.hud.toast('Vous défoncez la sortie du quai au volant de la camionnette du Baron ! Semez la police.');
  }, { anim: 'work', heading: Math.PI / 2 });
}

function entrepot() {
  return {
    id: 'entrepot', brand: 'entrepot', size: [22, 24], height: 7,
    street: { poi: 'entrepot', facade: 'warehouse', width: 6 },
    welcome: 'racks de palettes, chariot élévateur, et au fond la cage grillagée où le Baron stocke sa marchandise. Le disjoncteur est près de l’entrée.',
    onEnter(s) {
      const B = s.current.B, g = s.game;
      B.gateOpen = false;
      B.grid.fillRect(B.ox + 5, B.oz + 14, B.ox + 7, B.oz + 15, T.OBST);
      B.crates = 3;
      B.crateMesh.count = B.crateTotal;
      B.clockedIn = false;
      B.dede = null;
      B.van.visible = !(s.flags.vanAt && g.time - s.flags.vanAt < 600);
    },
    update(s, dt) {
      const B = s.current.B;
      walkCat(s, dt);
      const lift = s.meter && B.forkOn ? Math.min(1, s.meter.k) * 5 - 0.15 : 0;
      B.fork.lift.position.y = THREE.MathUtils.damp(B.fork.lift.position.y, Math.max(0, lift), 12, dt);
      B.gate.rotation.y = THREE.MathUtils.damp(B.gate.rotation.y, B.gateOpen ? -1.7 : 0, 3, dt);
      for (const sh of B.shutters) {
        const k = THREE.MathUtils.damp(sh.scale.y, B.dockOpen ? 0.12 : 1, 1.6, dt);
        sh.scale.y = k; sh.position.y = 3.6 - 1.8 * k;
      }
      dedeRounds(s, B, dt);
      const on = !B.lightsOff;
      B.lampMat.emissiveIntensity = on ? 2.2 : 0.05;
      B.emergency.emissiveIntensity = on ? 0.4 : 1.6 + Math.sin(s.time * 4) * 0.4;
    },
    build(B, sys) {
      const { W, D, H } = B;
      const brick = brickTexture(); brick.repeat.set(9, 3);
      B.shell({ floor: concreteTexture(), floorTile: 3, floorRough: 0.85, wallMat: B.mat(0xffffff, { map: brick, roughness: 0.95 }), frame: 0x5d4037, ceiling: 0x2b2e31, panels: false, signInside: true });
      const steel = B.mat(0x37474f, { metalness: 0.6, roughness: 0.4 }), yellow = B.mat(0xfbc02d, { roughness: 0.5 });
      const hazard = stripes('#fbc02d', '#212121', 12);
      // Painted lower band, floor markings.
      for (const sx of [-1, 1]) B.box(sx * (W / 2 - 0.02), 0, sx * W / 2, D, 0, 1.2, B.mat(0x546e7a, { roughness: 0.8 }), null, false);
      for (const x of [-3.0, 3.0]) B.box(x - 0.06, 1.5, x + 0.06, D - 2, 0.003, 0.006, yellow, null, false);
      B.box(-W / 2, D - 2.1, W / 2, D - 1.95, 0.003, 0.006, yellow, null, false);
      // Columns and roof trusses.
      for (const z of [6, 12, 18]) {
        for (const x of [-5, 5]) {
          B.box(x - 0.15, z - 0.15, x + 0.15, z + 0.15, 0, H, steel, 'obst');
          const band = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.0, 0.32), new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.6 }));
          band.position.set(x, 0.5, z); B.group.add(band);
        }
        B.box(-W / 2, z - 0.12, W / 2, z + 0.12, H - 0.5, H - 0.3, steel, null, false);
        const diag = [];
        for (let x = -W / 2 + 1; x < W / 2; x += 2) diag.push({ x, y: H - 0.9, z, rz: (x / 2) % 2 ? 0.7 : -0.7, sx: 0.06, sy: 1.2, sz: 0.06, c: 0x37474f });
        inst(B, pastryGeos().box, diag, { metal: 0.6, rough: 0.4 });
        B.box(-W / 2, z - 0.06, W / 2, z + 0.06, H - 1.4, H - 1.3, steel, null, false);
      }
      // Industrial pendant lamps.
      B.lampMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d6, emissiveIntensity: 2.2 });
      const shadeMat = B.mat(0x2e4d3a, { metalness: 0.5, roughness: 0.4, side: THREE.DoubleSide });
      for (const z of [3.5, 9, 15, 21]) {
        for (const x of [-6.5, 0, 6.5]) {
          B.box(x - 0.01, z - 0.01, x + 0.01, z + 0.01, H - 1.8, H, steel, null, false);
          const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.5, 0.4, 20, 1, true), shadeMat);
          shade.position.set(x, H - 2.0, z); B.group.add(shade);
          const bulb = new THREE.Mesh(new THREE.CircleGeometry(0.32, 20), B.lampMat);
          bulb.rotation.x = Math.PI / 2; bulb.position.set(x, H - 2.15, z); B.group.add(bulb);
        }
      }
      B.emergency = new THREE.MeshStandardMaterial({ color: 0xff5252, emissive: 0xff1744, emissiveIntensity: 0.4 });
      for (const [x, z] of [[-10.9, 12], [10.9, 12], [0, D - 0.05]]) {
        const e = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.14, 0.1), B.emergency);
        e.position.set(x, 4.2, z); if (Math.abs(x) > 10) e.rotation.y = Math.PI / 2; B.group.add(e);
      }

      // -- Foreman's office (front left): low wall, glass, a roof.
      const office = B.mat(0xcfd8dc, { roughness: 0.7 }), frameM = B.mat(0x455a64, { metalness: 0.4 });
      B.wallX(6, -W / 2, -5.4, office, [], 1.1);
      B.wallZ(-6, 0, 7, office, [[2, 4]], 1.1);
      const og = glass(0.25);
      B.box(-W / 2, 6.4, -5.4, 6.6, 1.1, 2.7, og, null, false);
      B.box(-5.6, 0, -5.4, 2, 1.1, 2.7, og, null, false);
      B.box(-5.6, 4, -5.4, 6.6, 1.1, 2.7, og, null, false);
      B.box(-5.62, 2, -5.38, 4, 2.3, 2.7, office, null, false);
      for (const z of [0.05, 1, 2, 4, 5.2, 6.5]) B.box(-5.63, z - 0.03, -5.37, z + 0.03, 1.1, 2.7, frameM, null, false);
      for (const x of [-10, -8.5, -7, -5.5]) B.box(x - 0.03, 6.37, x + 0.03, 6.63, 1.1, 2.7, frameM, null, false);
      B.box(-W / 2, 0, -5.4, 6.6, 2.7, 2.85, office, null);
      B.plane(-8.2, 2.69, 3.3, 1.4, 0.2, 0, new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf1f8ff, emissiveIntensity: 1.4, side: THREE.DoubleSide })).rotation.x = Math.PI / 2;
      sign(B, -8.2, 2.35, 6.37, 2.2, 0.32, Math.PI, 'BUREAU · CONTREMAÎTRE', '#455a64', '#fff');
      // Desk along the wall, the logbook, radio, coffee, petty cash.
      B.box(-10.95, 1.3, -10.05, 4.3, 0.74, 0.78, B.mat(0x8d6e63), null);
      for (const z of [1.35, 4.25]) B.box(-10.9, z - 0.03, -10.1, z + 0.03, 0, 0.74, frameM, null, false);
      B.solid(-11, 1, -10, 5);
      laptop(B, -10.5, 3.0, Math.PI / 2, 0.78);
      coffeeCup(B, -10.4, 3.8, 0.78);
      const book = propGroup(B, -10.45, 0.78, 2.1, 0.2, 0.02, (add) => { add(new THREE.BoxGeometry(0.3, 0.04, 0.42), B.mat(0x1b5e20), 0, 0.02, 0); add(new THREE.BoxGeometry(0.28, 0.01, 0.4), B.mat(0xfafafa), 0, 0.045, 0); });
      B.group.add(book);
      const radio = propGroup(B, -10.5, 0.78, 1.6, 0.3, 0.09, (add) => { add(new THREE.BoxGeometry(0.34, 0.18, 0.12), B.mat(0xc62828), 0, 0.09, 0); add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14), B.mat(0x212121), -0.08, 0.1, 0.065, Math.PI / 2); });
      B.group.add(radio);
      chair(B, -9.5, 2.8, 0x37474f, 0);
      B.box(-10.95, 5.2, -10.2, 6.35, 0, 1.3, B.mat(0x78909c, { metalness: 0.4 }), null);
      for (let k = 0; k < 3; k++) B.box(-10.2, 5.3, -10.18, 6.25, 0.2 + k * 0.4, 0.22 + k * 0.4, B.mat(0x37474f), null, false);
      B.solid(-11, 5, -10, 6);
      const cash = propGroup(B, -10.55, 1.3, 5.75, 0.2, 0.06, (add) => add(new THREE.BoxGeometry(0.34, 0.12, 0.24), B.mat(0x1565c0, { metalness: 0.5 }), 0, 0.06, 0));
      B.group.add(cash);
      B.plane(-10.97, 1.75, 3.0, 0.55, 0.75, Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(110, 150, (c, w, h) => {
        c.fillStyle = '#fff'; c.fillRect(0, 0, w, h); c.fillStyle = '#5d4037'; c.fillRect(0, 0, w, 60);
        c.fillStyle = '#fff'; c.font = 'bold 11px sans-serif'; c.fillText('TRANSPORTS', 8, 22); c.fillText('GONE & FILS', 8, 40);
        c.fillStyle = '#333'; c.font = '9px sans-serif'; c.fillText('DÉCEMBRE', 8, 76);
        for (let d = 0; d < 31; d++) { c.fillText(String(d + 1), 8 + (d % 7) * 14, 92 + Math.floor(d / 7) * 12); }
        c.strokeStyle = '#e53935'; c.lineWidth = 2; c.beginPath(); c.arc(8 + 1 * 14 + 4, 92 + 1 * 12 - 3, 6, 0, Math.PI * 2); c.stroke();
      }), roughness: 0.8 }));
      B.npc('manager', -7.0, 4.6, 0, { name: 'Dédé, le contremaître', outfit: { role: 'worker', top: 0x5d4037, jacket: 0xef6c00, bottom: 0x263238, hat: 0x1565c0, beard: true, build: 1.15 } });
      B.act({ x: -9.4, z: 2.1, r: 0.8, label: 'Lire le registre des livraisons', act: (s) => {
        const g = s.game;
        if (s.watched()) { g.hud.toast('Dédé : « Touche pas au registre, toi. »'); return; }
        s.doAction('Vous feuilletez le registre…', 2.2, () => {
          g.hud.toast(rand.pick([
            '« Lundi : 40 cartons de pralines, Roanne → boutiques de Lyon. Déchargement 6 h. » Bon à savoir.',
            '« Mardi : une caisse scellée, NE PAS OUVRIR, à garder dans la cage. Signé : A. C. » Le Baron.',
            '« Mercredi : 12 cartons « confiserie », destinataire une société au nom illisible. » Les fausses pralines du Baron.',
          ]));
          if (!s.flags.registreAt || g.time - s.flags.registreAt > 300) { s.flags.registreAt = g.time; setTimeout(() => { if (s.current) revealPralines(s, 1, 'Le registre'); }, 1500); }
        }, { anim: 'work', heading: -Math.PI / 2 });
      } });
      B.act({ x: -9.4, z: 1.4, r: 0.6, label: 'Allumer la radio du bureau', act: (s) => { s.game.audio.melody(); s.game.hud.toast(rand.pick(['Radio Gone FM : « … et maintenant, un vieux tube de Mâchon Records ! »', 'Radio Gone FM : « Bouchons sur le pont Lafayette, évitez les quais. »'])); } });
      B.act({ x: -9.4, z: 3.8, r: 0.6, label: 'Se servir un café', act: (s) => s.heal(5, 'Un café de chantier, noir comme le Rhône la nuit (+5 santé).') });
      B.act({ x: -9.6, z: 5.6, r: 0.7, label: 'Forcer la petite caisse', act: (s) => {
        const g = s.game;
        if (s.flags.pettyAt && g.time - s.flags.pettyAt < 600) { g.hud.toast('La petite caisse est vide.'); return; }
        if (s.watched()) { srAlarm(s, 'Dédé : « Au voleur ! » Le vigile accourt.'); return; }
        s.doMeter('Tournevis dans la serrure…', 0.8, [0.5, 0.62], (res) => {
          if (res !== 'parfait') { g.audio.beep(); g.hud.toast('Le tournevis dérape. Réessayez, en silence.'); return; }
          s.flags.pettyAt = g.time;
          const n = rand.int(180, 420);
          g.addMoney(n);
          g.hud.toast(`La petite caisse cède : ${formatMoney(n)} et un ticket de PMU perdant.`);
          if (s.watched()) srAlarm(s, 'Dédé vous a vu !');
        }, { anim: 'crouch', heading: -Math.PI / 2 });
      } });

      // -- Entrance: time clock, breaker panel, packing table, the cat.
      B.box(W / 2 - 0.12, 2.0, W / 2, 2.5, 1.2, 1.6, B.mat(0x9e9e9e, { metalness: 0.4 }), null, false);
      B.plane(W / 2 - 0.125, 1.45, 2.25, 0.3, 0.12, -Math.PI / 2, glowMat(canvasTex(128, 48, (c, w, h) => { c.fillStyle = '#0b2e13'; c.fillRect(0, 0, w, h); c.fillStyle = '#69f0ae'; c.font = 'bold 30px monospace'; c.fillText('06:00', 14, 36); }), 1.2));
      B.act({ x: W / 2 - 0.9, z: 2.25, r: 0.75, label: (s) => (s.current.B.clockedIn ? 'Vous avez pointé (équipe de nuit)' : 'Pointer : job de cariste'), act: (s) => {
        B.clockedIn = true; s.game.audio.beep();
        s.game.hud.toast('Bip ! Vous voilà intérimaire. Le chariot élévateur jaune vous attend au milieu du dépôt.');
      } });
      B.box(W / 2 - 0.25, 4.0, W / 2, 5.0, 1.0, 2.2, B.mat(0x78909c, { metalness: 0.5, roughness: 0.4 }), null, false);
      B.plane(W / 2 - 0.26, 1.85, 4.5, 0.6, 0.25, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(128, 48, (c, w, h) => { c.fillStyle = '#fbc02d'; c.fillRect(0, 0, w, h); c.fillStyle = '#111'; c.font = 'bold 20px sans-serif'; c.fillText('⚡ DANGER', 10, 32); }), roughness: 0.6 }));
      B.act({ x: W / 2 - 0.9, z: 4.5, r: 0.75, label: (s) => (s.current.B.lightsOff ? 'Remettre le courant' : 'Couper le courant (disjoncteur)'), act: (s) => {
        s.setLights(B.lightsOff);
        if (B.lightsOff) s.game.hud.toast('Clac ! Tout le dépôt plonge dans le noir. Seules les veilleuses rouges clignotent.');
      } });
      B.box(2.4, 4.1, 4.8, 4.9, 0.85, 0.9, B.mat(0x8d6e63, { roughness: 0.8 }), null);
      for (const [x, z] of [[2.5, 4.2], [4.7, 4.2], [2.5, 4.8], [4.7, 4.8]]) B.box(x - 0.03, z - 0.03, x + 0.03, z + 0.03, 0, 0.85, frameM, null, false);
      B.solid(2, 4, 5, 5);
      inst(B, pastryGeos().box, [
        { x: 3.0, y: 1.05, z: 4.5, sx: 0.5, sy: 0.3, sz: 0.4, c: 0xc8a46b }, { x: 3.7, y: 0.98, z: 4.4, sx: 0.4, sy: 0.16, sz: 0.3, c: 0xe0559a },
        { x: 4.3, y: 0.95, z: 4.6, sx: 0.18, sy: 0.1, sz: 0.18, c: 0xb0bec5 },
      ], { rough: 0.8 });
      B.npc('cook', 3.6, 5.5, Math.PI, { name: 'Momo, le manutentionnaire', anim: 'work', outfit: { role: 'worker', top: 0x37474f, jacket: 0xef6c00, bottom: 0x263238, hat: 0x212121 } });
      B.act({ x: 3.6, z: 3.3, r: 0.8, label: 'Aider Momo à emballer des cartons', act: (s) => {
        const g = s.game;
        if (s.flags.packAt && g.time - s.flags.packAt < 180) { g.hud.toast('Momo : « Merci, c’est bon pour aujourd’hui ! »'); return; }
        s.doAction('Scotch, carton, étiquette…', 4, () => { s.flags.packAt = g.time; g.addMoney(15); g.hud.toast('Momo vous glisse 15 € : « T’es plus rapide que le stagiaire. »'); }, { anim: 'work', heading: Math.PI, sound: () => g.audio.noiseBurst(0.4, 2500, 0.08) });
      } });
      for (const [x, z, r] of [[-1.2, 2.4, 0.3], [-0.6, 2.8, -0.2], [-0.9, 2.6, 0.1]]) {
        B.prop(propGroup(B, x, 0, z, r, 0.2, (add) => add(new THREE.BoxGeometry(0.5, 0.4, 0.4), B.mat(0xc8a46b, { roughness: 0.9 }), 0, 0.2, 0)), { half: [0.25, 0.2, 0.2], mass: 3, name: 'un carton', color: 0xc8a46b });
      }
      cat(B, 0x3e2723, -4, 4, 1.5, 8);

      // -- Pallet racks.
      const cardboard = [0xc8a46b, 0xb8935a, 0xd7b98e, 0xe0559a, 0x90a4ae, 0xeeeeee];
      rack(B, -W / 2, 8, -9.6, 21, 3, cardboard);
      rack(B, -1.2, 6.5, 1.2, 18.5, 5, cardboard);
      rack(B, 9.6, 5.5, W / 2, 13, 7, cardboard);
      sign(B, 0, 6.2, 6.47, 1.6, 0.4, Math.PI, 'ALLÉE B', '#1565c0', '#fff');
      sign(B, -10.3, 6.2, 7.97, 1.2, 0.4, Math.PI, 'ALLÉE A', '#1565c0', '#fff');
      sign(B, 10.3, 6.2, 5.47, 1.2, 0.4, Math.PI, 'ALLÉE C', '#1565c0', '#fff');
      B.npc('cook', -8.6, 15.0, -Math.PI / 2, { name: 'Lulu, la cariste', anim: 'work', outfit: { role: 'worker', female: true, top: 0x37474f, jacket: 0xfbc02d, bottom: 0x263238, hairStyle: 'ponytail', hat: null } });
      B.act({ x: -8.4, z: 11.5, r: 0.9, label: 'Fouiller les cartons de l’allée A', act: (s) => rackSearch(s) });
      B.act({ x: 2.0, z: 16.5, r: 0.9, label: 'Fouiller les cartons de l’allée B', act: (s) => rackSearch(s) });
      B.act({ x: 8.6, z: 7.0, r: 0.9, label: 'Fouiller les cartons de l’allée C', act: (s) => rackSearch(s) });

      // -- The forklift, in front of aisle B.
      B.fork = forklift(B);
      B.fork.g.position.set(3.75, 0, 10.2);
      B.fork.g.rotation.y = -Math.PI / 2;
      B.group.add(B.fork.g);
      B.solid(2, 9, 5, 11);
      B.act({ x: 5.4, z: 10.2, r: 0.9, label: 'Conduire le chariot élévateur (ranger des palettes)', act: (s) => forkJob(s, B) });

      // -- The Baron's cage (back right).
      const mesh = canvasTex(64, 64, (c, w, h) => { c.clearRect(0, 0, w, h); c.strokeStyle = '#9e9e9e'; c.lineWidth = 7; c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke(); });
      mesh.wrapS = mesh.wrapT = THREE.RepeatWrapping;
      const cageM = new THREE.MeshStandardMaterial({ map: repeatTex(mesh, 60, 30), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.6 });
      // Wire mesh: solid, but the guard sees through it.
      B.box(4.4, 14.4, 5, 14.6, 0, 4, cageM, null, false);
      B.box(7, 14.4, W / 2, 14.6, 0, 4, cageM, null, false);
      B.box(4.4, 14.4, 4.6, 21.6, 0, 4, cageM, null, false);
      B.box(4.4, 21.4, W / 2, 21.6, 0, 4, cageM, null, false);
      B.solid(4, 14, 5, 15); B.solid(7, 14, W / 2, 15); B.solid(4, 14, 5, 22); B.solid(4, 21, W / 2, 22);
      for (const [x, z] of [[4.5, 14.5], [W / 2 - 0.05, 14.5], [4.5, 21.5]]) B.box(x - 0.05, z - 0.05, x + 0.05, z + 0.05, 0, 4, steel, null, false);
      B.gate = new THREE.Group();
      B.gate.position.set(5, 0, 14.5);
      const gateLeaf = new THREE.Mesh(new THREE.BoxGeometry(2, 3.2, 0.08), new THREE.MeshStandardMaterial({ map: repeatTex(mesh, 16, 26), transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, metalness: 0.6 }));
      gateLeaf.position.set(1, 1.7, 0); B.gate.add(gateLeaf);
      const gframe = new THREE.Mesh(new THREE.BoxGeometry(2, 0.06, 0.06), steel); gframe.position.set(1, 3.3, 0); B.gate.add(gframe);
      const lock = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.06), B.mat(0xfbc02d, { metalness: 0.7 })); lock.position.set(1.9, 1.1, -0.06); B.gate.add(lock);
      B.group.add(B.gate);
      B.solid(5, 14, 7, 15);
      sign(B, 8.2, 3.6, 14.37, 3.2, 0.5, Math.PI, 'PRIVÉ · ACCÈS INTERDIT', '#1f3d2b', '#fff');
      B.act({ x: 6.6, z: 13.3, r: 0.8, label: (s) => (s.current.B.gateOpen ? 'La grille de la cage est ouverte' : 'Crocheter le cadenas de la cage'), act: (s) => cageGate(s, B) });
      // The Baron's crates on pallets, the sealed crate.
      const crates = [];
      for (let st = 0; st < 3; st++) {
        for (let k = 0; k < 4; k++) crates.push({ x: 6.2 + st * 1.6, y: 0.35 + Math.floor(k / 2) * 0.55, z: 19.6 + (k % 2) * 0.6, sx: 1.1, sy: 0.5, sz: 0.55, c: k % 2 ? 0x2e5a3e : 0x1f3d2b });
      }
      inst(B, pastryGeos().box, Array.from({ length: 3 }, (_, st) => ({ x: 6.2 + st * 1.6, y: 0.07, z: 19.9, sx: 1.2, sy: 0.14, sz: 1.3, c: 0xb08850 })), { rough: 0.9 });
      B.crateMesh = inst(B, pastryGeos().box, crates, { rough: 0.7 });
      B.crateTotal = crates.length;
      for (let st = 0; st < 3; st++) sign(B, 6.2 + st * 1.6, 0.95, 19.27, 0.9, 0.2, Math.PI, 'FRAGILE · CONFISERIE', '#1f3d2b', '#fff');
      B.solid(5.5, 19, W / 2 - 0.5, 21);
      const gold = B.mat(0x5d4a36, { roughness: 0.8 });
      B.box(9.6, 15.4, 10.7, 16.4, 0, 0.8, gold, null);
      B.goldLid = B.box(9.6, 15.4, 10.7, 16.4, 0.8, 0.86, gold, null, false);
      B.solid(9, 15, 11, 17);
      sign(B, 9.58, 0.45, 15.9, 0.8, 0.18, -Math.PI / 2, 'NE PAS OUVRIR · Mme S.', '#111', '#c9a227');
      B.act({ x: 6.5, z: 18.3, r: 0.9, label: 'Voler une caisse de pralines', cond: (s) => s.current.B.gateOpen, act: (s) => stealCrate(s, B) });
      B.act({ x: 8.7, z: 15.9, r: 0.8, label: 'Ouvrir la caisse scellée (pied-de-biche)', cond: (s) => s.current.B.gateOpen, act: (s) => goldCrate(s, B) });
      B.npc('guard', 1.8, 20.2, Math.PI / 2, { name: 'Le vigile', outfit: { top: 0x111111, jacket: 0x263238, bottom: 0x111111, hat: 0x111111, build: 1.15 } });

      // -- Loading docks (back wall): two shutters, the quay behind, the van.
      const view = quayView();
      B.shutters = [];
      B.dockOpen = false;
      for (const [x, label] of [[-6, 'QUAI 1'], [0, 'QUAI 2']]) {
        B.plane(x, 1.8, D - 0.02, 4, 3.6, Math.PI, new THREE.MeshBasicMaterial({ map: view }));
        const sh = B.plane(x, 1.8, D - 0.05, 4, 3.6, Math.PI, new THREE.MeshStandardMaterial({ map: shutterTexture({ label }), roughness: 0.5, metalness: 0.3 }));
        B.shutters.push(sh);
        B.box(x - 2.15, D - 0.25, x + 2.15, D, 3.6, 4.0, steel, null, false);
        for (const sx of [-1, 1]) B.box(x + sx * 2.1 - 0.06, D - 0.25, x + sx * 2.1 + 0.06, D, 0, 3.6, steel, null, false);
        const bump = new THREE.Mesh(new THREE.BoxGeometry(4, 0.16, 0.25), new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.6 }));
        bump.position.set(x, 0.08, D - 0.4); B.group.add(bump);
      }
      B.box(-3.25, D - 0.18, -2.75, D, 1.1, 1.6, B.mat(0x2e7d32), null, false);
      B.act({ x: -3.0, z: D - 1.0, r: 0.75, label: (s) => (s.current.B.dockOpen ? 'Fermer les rideaux du quai' : 'Ouvrir les rideaux du quai'), act: (s) => {
        B.dockOpen = !B.dockOpen;
        s.game.audio.noiseBurst(2.2, 600, 0.12);
        s.game.hud.toast(B.dockOpen ? 'Les rideaux métalliques remontent en grinçant : le quai, le Rhône, une péniche chargée de conteneurs.' : 'Les rideaux redescendent.');
      } });
      const van = new Vehicle('utilitaire', 0, 0, 0, BARON_GREEN);
      B.van = van.mesh;
      B.van.position.set(-6, 0, 19.3);
      B.van.rotation.y = Math.PI;
      B.group.add(B.van);
      B.plane(-7.03, 1.5, 19.3, 3.0, 0.6, -Math.PI / 2, new THREE.MeshStandardMaterial({ map: canvasTex(512, 102, (c, w, h) => { c.fillStyle = '#1f3d2b'; c.fillRect(0, 0, w, h); c.fillStyle = '#fff'; c.font = 'bold 50px Georgia, serif'; c.textAlign = 'center'; c.fillText('Castagne Import-Export', w / 2, 66); }), roughness: 0.5 }));
      B.solid(-7, 16, -5, 22);
      B.act({ x: -4.4, z: 18.0, r: 0.9, label: 'Voler la camionnette du Baron', act: (s) => stealVan(s, B) });

      B.light(0, 5, 0xfff1dc, 46);
      B.light(-2, 13, 0xfff1dc, 46);
      B.light(3, 19.5, 0xfff1dc, 40);
      for (const [x, z] of [[-3, 7], [3, 4], [-6, 10], [6, 12]]) B.spot(x, z);
      void sys;
    },
  };
}

// Cut the power and Dédé leaves his office to reset the breaker (and the
// office is yours for half a minute).
function dedeRounds(s, B, dt) {
  const g = s.game;
  if (!B.dede) {
    const n = s.npcs.find((q) => q.name && q.name.startsWith('Dédé'));
    if (!n || n.ped.dead || n.state !== 'post' || !B.lightsOff) return;
    B.dede = { n, home: { ...n.home }, path: [[-4.8, 3.0], [9.9, 4.5]], wait: 20 };
    g.hud.toast('Dédé : « Qui a touché au disjoncteur, encore ?! » Il sort du bureau en râlant.');
  }
  const d = B.dede, n = d.n;
  if (n.ped.dead || n.state !== 'post') { B.dede = null; return; }
  const [tx, tz] = d.path[0] || [];
  if (tx !== undefined) {
    n.home = { x: B.ox + tx, z: B.oz + tz, heading: Math.PI / 2 };
    if (Math.hypot(n.ped.x - n.home.x, n.ped.z - n.home.z) < 0.5) {
      if (d.path.length > 1) d.path.shift();
      else if (d.back) { n.home = d.home; B.dede = null; }
      else {
        d.wait -= dt;
        if (d.wait <= 0 || !B.lightsOff) {
          if (B.lightsOff) { s.setLights(true); g.hud.toast('Dédé remet le courant : « Fichus plombs ! »'); }
          d.back = true;
          d.path = [[-4.8, 3.0], [d.home.x - B.ox, d.home.z - B.oz]];
        }
      }
    }
  }
}

function rackSearch(s) {
  const g = s.game;
  if (s.flags.rackAt && g.time - s.flags.rackAt < 45) { g.hud.toast('Encore des cartons de vis et de rouleaux de scotch.'); return; }
  s.doAction('Vous fouillez les cartons…', 2, () => {
    s.flags.rackAt = g.time;
    const r = rand();
    if (r < 0.3) { g.addMoney(rand.int(5, 30)); g.hud.toast('Une enveloppe oubliée dans un carton : quelques billets !'); }
    else if (r < 0.5) { s.heal(10, 'Un carton de barres chocolatées « échantillons ». Vous en goûtez une (+10 santé).'); }
    else if (r < 0.65) { revealPralines(s, 1, 'Un bon de livraison'); }
    else g.hud.toast(rand.pick(['Des guirlandes de Noël, des boules et un Père Noël gonflable.', 'Des fausses boîtes de pralines, encore à plat, par centaines. L’imprimeur a fait du bon travail.', 'Un ballon de l’OL dédicacé… par quelqu’un qui écrit mal.']));
  }, { anim: 'work', heading: 0 });
}

export const LIEUX_VILLE = [pralus(), hopital(), commissariat(), entrepot()];
