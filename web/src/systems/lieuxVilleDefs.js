// More places of the story with their insides: the Maison Sucrerouge (the
// rival's luxury boutique, with an office and a safe behind the "Privé"
// door), the hospital where you wake up after a bad day, and the police
// station where you can turn yourself in, or take back what was seized.
// Layout in local metres: x across, z from the door inwards.

import * as THREE from 'three';
import { tileTexture, posterTexture } from '../world/brands.js';
import { rand, formatMoney } from '../util.js';
import { PLAYER_OUTFIT, COP_OUTFIT } from '../entities/humanoid.js';
import { canvasTex, painting } from './homeDefs.js';
import { chair, shelf, propGroup, revealPralines, laptop, coffeeCup, hangGarment } from './interiorDefs.js';
import { inst, hplane, glowMat, repeatTex, glass, menu, pastryGeos } from './quartierDefs.js';
import { onSeat } from './appartDefs.js';
import { neonTexture, drawNews, gunShape } from './lieuxDefs.js';
import { WEAPONS } from './weapons.js';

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
// ---- Maison Sucrerouge ------------------------------------------------------
// ============================================================================
const SR_MENU = [
  { label: 'Ballotin de 12 pralines roses', price: 39, heal: 8, msg: 'Joli ruban, pralines fades. Tatie avait raison : ça a un goût de colle (+8 santé).' },
  { label: 'Coffret Prestige « Rose de Lyon »', price: 149, heal: 15, msg: 'Un coffret doré à l’or fin… et toujours ce goût de colorant. Au moins la boîte est belle (+15 santé).' },
  { label: 'Chocolat chaud Sucrerouge', price: 12, heal: 6, drink: true, msg: 'Trop sucré. Beaucoup trop sucré (+6 santé).' },
];

const SR_TASTE = [
  'Sucre, colorant E-124 et un arrière-goût de colle. Tatie avait raison.',
  'La vendeuse vous regarde mâcher. Vous souriez poliment. C’est atroce.',
  'Dur comme du gravier. Une dent a failli y rester.',
];

const SR_MAILS = [
  '« De : Mme Sucrerouge. Objet : URGENT. Rachetez TOUTES les amandes de Valence avant Tatie Rose. Peu importe le prix. »',
  '« De : le chauffeur. Le fourgon blindé fera le tour de la Presqu’île avec la Praline d’Or. Personne n’osera l’attaquer. »',
  '« De : le chimiste. Madame, sans la page manquante de la recette, nos pralines resteront fades. Il faut la vanille de Tatie. »',
  '« De : Mme Sucrerouge. Le commissaire a reçu son chèque. Les plaintes de la vieille pâtissière seront classées. »',
];

function srPortraitTexture() {
  return canvasTex(256, 320, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#3a0d22'); gr.addColorStop(1, '#14050c');
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.fillStyle = '#ad1457'; c.beginPath(); c.ellipse(w / 2, 150, 78, 92, 0, 0, Math.PI * 2); c.fill(); // big pink hair
    c.fillStyle = '#f1c9a5'; c.beginPath(); c.ellipse(w / 2, 160, 44, 56, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#1a1a1a'; c.fillRect(w / 2 - 26, 148, 18, 4); c.fillRect(w / 2 + 8, 148, 18, 4); // haughty eyes
    c.fillStyle = '#c2185b'; c.fillRect(w / 2 - 14, 188, 28, 6);
    c.fillStyle = '#111'; c.beginPath(); c.moveTo(40, h); c.quadraticCurveTo(w / 2, 200, w - 40, h); c.fill();
    c.fillStyle = '#fafafa'; for (let k = 0; k < 13; k++) { c.beginPath(); c.arc(w / 2 - 48 + k * 8, 232 + Math.sin(k / 12 * Math.PI) * 18, 4, 0, Math.PI * 2); c.fill(); } // pearls
    c.strokeStyle = '#c9a227'; c.lineWidth = 14; c.strokeRect(7, 7, w - 14, h - 14);
    c.fillStyle = '#c9a227'; c.font = 'italic 16px Georgia, serif'; c.textAlign = 'center'; c.fillText('Mme Sucrerouge, fondatrice', w / 2, h - 22);
  });
}

function srCctv(B, s, t) {
  const { ctx: c, c: cv } = B.cctv, w = cv.width, h = cv.height;
  if (B.camerasDown) {
    c.fillStyle = '#0d47a1'; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff'; c.font = 'bold 34px monospace'; c.textAlign = 'center'; c.fillText('PAS DE SIGNAL', w / 2, h / 2 + 10);
    c.textAlign = 'left';
  } else {
    const names = ['CAM 1 BOUTIQUE', 'CAM 2 CAISSE', 'CAM 3 ENTRÉE', 'CAM 4 BUREAU'];
    for (let k = 0; k < 4; k++) {
      const x0 = (k % 2) * w / 2, y0 = Math.floor(k / 2) * h / 2;
      c.fillStyle = '#20262b'; c.fillRect(x0, y0, w / 2, h / 2);
      c.fillStyle = '#3c454c'; c.fillRect(x0 + 10, y0 + h / 2 - 50, w / 2 - 20, 40);
      c.fillStyle = '#56616a'; for (let q = 0; q < 3; q++) c.fillRect(x0 + 30 + q * 70, y0 + 40 + ((q + k) % 2) * 10, 30, h / 2 - 100);
      // A moving silhouette (customers, or you).
      const px = x0 + 40 + ((t * 30 + k * 60) % (w / 2 - 80));
      c.fillStyle = k === 3 ? '#e0559a' : '#9aa5ad';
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

function srCameras(s, B) {
  const g = s.game;
  if (B.camerasDown) { g.hud.toast('L’enregistreur est déjà débranché : les écrans affichent « pas de signal ».'); return; }
  s.doAction('Vous débranchez l’enregistreur…', 2.5, () => {
    B.camerasDown = true;
    for (const c of B.cameras) c.alive = false;
    g.hud.toast('Caméras coupées : si la police vient, elle n’aura pas d’images.');
    srSpotted(s, B);
  }, { anim: 'work', heading: -Math.PI / 2 });
}

// The staff or the guard caught you in the private area.
function srSpotted(s, B) {
  const w = s.watched();
  if (!w) return false;
  for (const n of s.npcs) if (n.role === 'guard' && !n.ped.dead) n.state = 'hostile';
  s.game.hud.toast(`${w.name || 'Le vigile'} : « Hé ! Vous n’avez rien à faire ici ! »`);
  B.spotted = true;
  return true;
}

function crackSafe(s, B) {
  const g = s.game;
  if (B.safeOpen) { g.hud.toast('Le coffre est vide. Mme Sucrerouge va faire une crise.'); return; }
  if (srSpotted(s, B)) return;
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
    s.flags.srSafeAt = g.time;
    g.stats.robberies = (g.stats.robberies || 0) + 1;
    const amount = Math.max(600, rand.int(2200, 3400) - fails * 500);
    for (let k = 0; k < 5; k++) {
      const p = toWorld(s, 5.9 + k * 0.28, 14.1 + rand.range(-0.2, 0.2));
      g.pickups.spawn('cash', p.x, p.z, { amount: Math.round(amount / 5), ttl: 90 });
    }
    if (fails === 0) g.hud.toast(`Clic, clic, clac : le coffre s’ouvre sans un bruit. ${formatMoney(amount)} en liasses roses !`);
    else if (fails === 1) { wantedAt(s, 1); g.hud.toast(`Le coffre cède (${formatMoney(amount)}), mais une alarme silencieuse clignote…`); }
    else { wantedAt(s, 3); g.hud.toast(`Le coffre est ouvert (${formatMoney(amount)}) et toute la police de Lyon arrive !`); }
  }, { anim: 'crouch', heading: 0 });
  dial(0);
}

function guestBook(s) {
  const g = s.game;
  g.hud.shop('Livre d’or de la Maison Sucrerouge', '« Laissez un mot à Madame. » Le stylo est en or (et attaché).', [
    { label: 'Écrire « Délicieux, comme toujours ! »', price: 0, action: () => { g.hud.closeShop(); g.hud.toast('Vous mentez avec un aplomb remarquable.'); return true; } },
    { label: 'Écrire « Vive Tatie Rose ! »', price: 0, action: () => { g.hud.closeShop(); g.hud.toast('Le vigile vous fusille du regard. Une cliente pouffe de rire.'); return true; } },
    { label: 'Dessiner une moustache sur la photo de Madame', price: 0, action: () => {
      g.hud.closeShop();
      if (s.watched()) { for (const n of s.npcs) if (n.role === 'guard' && !n.ped.dead) n.state = 'hostile'; g.hud.toast('Le vigile : « Vandale ! » Il fonce sur vous.'); }
      else g.hud.toast('Une belle moustache en guidon de vélo. Personne n’a rien vu.');
      return true;
    } },
  ]);
}

function sucrerouge() {
  return {
    id: 'sucrerouge', brand: 'sucrerouge', size: [16, 16], height: 4.2,
    street: { poi: 'sucrerouge', width: 8 },
    welcome: 'marbre, dorures et pralines fades. Au fond, la porte « Privé » mène au bureau de Madame.',
    onEnter(s) {
      const B = s.current.B;
      B.spotted = false;
      B.camerasDown = false;
      for (const c of B.cameras) if (c.mesh.parent) c.alive = true;
      if (B.safeOpen && s.game.time - (s.flags.srSafeAt || 0) > 900) { B.safeOpen = false; B.alarmRang = false; }
    },
    update(s, dt) {
      const B = s.current.B, g = s.game, pl = g.player;
      B.safeDoor.rotation.y = THREE.MathUtils.damp(B.safeDoor.rotation.y, B.safeOpen ? -1.9 : 0, 3, dt);
      B.cctvT -= dt;
      if (B.cctvT <= 0) { B.cctvT = 0.15; srCctv(B, s, s.time); }
      for (let i = 0; i < B.crystals.length; i++) B.crystals[i].rotation.y += dt * (0.3 + i * 0.05);
      // Sneaking into the private area.
      if (!B.spotted && !s.alarmed && pl.z - B.oz > 9.7 && !pl.busy) srSpotted(s, B);
    },
    build(B, sys) {
      const { W, D, H } = B;
      B.shell({ floor: marbleTexture(), floorTile: 4, floorRough: 0.12, wall: 0x161414, frame: 0xc9a227, ceiling: 0x1b1517, panels: false });
      const black = B.mat(0x141213, { roughness: 0.25, metalness: 0.2 }), gold = B.mat(0xc9a227, { metalness: 0.9, roughness: 0.25 });
      const pink = B.mat(0xad1457, { roughness: 0.4 }), velvet = B.mat(0x880e4f, { roughness: 1 });
      // Gold lines along the black walls, mirrors between them.
      for (const sx of [-1, 1]) {
        for (const y of [1.0, 3.3]) B.box(sx * (W / 2 - 0.02), 0, sx * W / 2, D, y, y + 0.04, gold, null, false);
        // A lit niche with a prestige box on show.
        const x = sx * (W / 2 - 0.03);
        B.plane(x, 2.0, 8.0, 1.1, 1.6, -sx * Math.PI / 2, gold);
        B.plane(x - sx * 0.01, 2.0, 8.0, 0.96, 1.46, -sx * Math.PI / 2, new THREE.MeshStandardMaterial({ color: 0xffd6e6, emissive: 0xff8fc0, emissiveIntensity: 0.55, roughness: 0.6 }));
        B.box(x - sx * 0.3, 7.6, x, 8.4, 1.4, 1.44, gold, null, false);
        const gift = propGroup(B, x - sx * 0.16, 1.44, 8.0, 0.3 * sx, 0.1, (add) => {
          add(new THREE.BoxGeometry(0.28, 0.2, 0.28), pink, 0, 0.1, 0);
          add(new THREE.BoxGeometry(0.29, 0.03, 0.06), gold, 0, 0.2, 0);
          add(new THREE.BoxGeometry(0.06, 0.03, 0.29), gold, 0, 0.2, 0);
        });
        B.group.add(gift);
      }
      // Pink damask on the walls of Madame's office.
      const damask = wrapped(canvasTex(128, 128, (c, w, h) => {
        c.fillStyle = '#4a0f2a'; c.fillRect(0, 0, w, h);
        c.fillStyle = 'rgba(201,162,39,0.22)';
        for (const [cx, cy] of [[w / 2, h / 2], [0, 0], [w, 0], [0, h], [w, h]]) {
          c.beginPath(); c.ellipse(cx, cy, 10, 22, 0, 0, Math.PI * 2); c.fill();
          c.beginPath(); c.ellipse(cx, cy, 22, 6, 0, 0, Math.PI * 2); c.fill();
        }
      }));
      const wp = (rx, ry) => { const t = damask.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); return new THREE.MeshStandardMaterial({ map: t, roughness: 0.9 }); };
      for (const sx of [-1, 1]) B.plane(sx * (W / 2 - 0.015), H / 2, 12.8, 6.4, H, -sx * Math.PI / 2, wp(11, 7));
      B.plane(0, H / 2, D - 0.015, W, H, Math.PI, wp(27, 7));
      B.plane(-1.5, H / 2, 9.62, 13, H, 0, wp(22, 7));
      B.plane(7, H / 2, 9.62, 2, H, 0, wp(3.4, 7));
      B.crystals = [];
      for (const [x, z] of [[0, 2.8], [0, 6.4], [0, 12.8]]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 8, 32), gold);
        ring.rotation.x = Math.PI / 2; ring.position.set(x, H - 0.75, z); B.group.add(ring);
        B.box(x - 0.01, z - 0.01, x + 0.01, z + 0.01, H - 0.75, H, gold, null, false);
        const grp = new THREE.Group();
        grp.position.set(x, H - 0.75, z);
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), new THREE.MeshStandardMaterial({ color: 0xffe4ef, emissive: 0xff8fc0, emissiveIntensity: 1.1, roughness: 0.05, metalness: 0.2 }));
          cr.scale.y = 1.8;
          cr.position.set(Math.cos(a) * 0.55, -0.12 - (k % 2) * 0.1, Math.sin(a) * 0.55);
          grp.add(cr);
        }
        B.group.add(grp);
        B.crystals.push(grp);
      }

      // -- Shelves of boxes, the portrait, the guest book.
      shelf(B, -8, 1.5, -7, 6.5, 2.4, ['#ad1457', '#111111', '#c9a227', '#f8bbd0', '#880e4f'], 91, 0x141213);
      shelf(B, 7, 1.5, 8, 6.5, 2.4, ['#111111', '#ad1457', '#c9a227', '#880e4f', '#f8bbd0'], 92, 0x141213);
      B.plane(-W / 2 + 0.05, 3.2, 4.0, 1.15, 1.4, Math.PI / 2, new THREE.MeshStandardMaterial({ map: srPortraitTexture(), roughness: 0.5 }));
      B.act({ x: -6.6, z: 4.0, r: 0.9, label: 'Admirer le portrait de Mme Sucrerouge', act: (s) => s.game.hud.toast('Mme Sucrerouge, perles et cheveux roses, toise ses clients depuis 1998. Le cadre est en or massif. Le sourire, non.') });
      B.box(5.35, 2.05, 5.85, 2.55, 0, 1.05, black, null);
      const book = propGroup(B, 5.6, 1.05, 2.3, 0, 0.03, (add) => { add(new THREE.BoxGeometry(0.42, 0.04, 0.3), B.mat(0xf5ecd7), 0, 0.02, 0, -0.25); add(new THREE.BoxGeometry(0.44, 0.03, 0.32), pink, 0, 0.0, 0, -0.25); });
      B.group.add(book);
      B.solid(5, 2, 6, 3);
      B.act({ x: 5.6, z: 1.35, r: 0.75, label: 'Signer le livre d’or', act: (s) => guestBook(s) });

      // -- The island: pralines under glass bells.
      B.box(-2, 3.6, 2, 5.4, 0, 0.9, black, null);
      B.box(-2.04, 3.56, 2.04, 5.44, 0.9, 0.94, B.mat(0x0d0b0c, { roughness: 0.08, metalness: 0.3 }), null, false);
      B.box(-2.06, 3.54, 2.06, 5.46, 0.86, 0.9, gold, null, false);
      B.solid(-2, 3, 2, 6);
      const bell = new THREE.SphereGeometry(0.27, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      const pr = [];
      for (let k = 0; k < 5; k++) {
        const x = -1.6 + k * 0.8, z = 4.5;
        B.cyl(x, z, 0.3, 0.94, 0.96, gold, null, 24);
        const b = new THREE.Mesh(bell, glass(0.22)); b.position.set(x, 0.96, z); b.scale.y = 1.4; B.group.add(b);
        const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), gold); knob.position.set(x, 1.34, z); B.group.add(knob);
        for (let lv = 0; lv < 3; lv++) for (let q = 0; q < (3 - lv) * 3; q++) {
          const a = (q / ((3 - lv) * 3)) * Math.PI * 2, r = (2 - lv) * 0.06;
          pr.push({ x: x + Math.cos(a) * r, y: 1.0 + lv * 0.055, z: z + Math.sin(a) * r, sx: 0.03, sy: 0.026, sz: 0.03, c: k % 2 ? 0xd81b60 : 0xec407a });
        }
      }
      inst(B, pastryGeos().ball, pr, { rough: 0.2 });
      B.act({ x: 0, z: 2.75, r: 0.9, label: 'Goûter une praline Sucrerouge (dégustation)', act: (s) => { s.heal(1); s.game.hud.toast(rand.pick(SR_TASTE)); } });

      // -- Counter, cashier, guard.
      B.box(-4, 7.1, 4, 7.9, 0, 1.0, black, null);
      B.box(-4.03, 7.07, 4.03, 7.93, 1.0, 1.05, B.mat(0xf4f1ec, { roughness: 0.1 }), null, false);
      B.box(-4, 7.08, 4, 7.12, 0.1, 0.95, gold, null, false);
      B.solid(-4, 7, 4, 8);
      for (let k = 0; k < 6; k++) {
        const box = propGroup(B, -3.4 + k * 0.5, 1.05, 7.45, 0.1 * k, 0.05, (add) => { add(new THREE.BoxGeometry(0.3, 0.1, 0.22), k % 2 ? pink : black, 0, 0.05, 0); add(new THREE.BoxGeometry(0.31, 0.02, 0.05), gold, 0, 0.1, 0); });
        B.group.add(box);
      }
      const till = B.till({ x: 2.6, z: 7.5, cash: [500, 1200] });
      B.npc('cashier', 1.6, 8.5, Math.PI, { name: 'Bérénice, la vendeuse', till, outfit: { female: true, hairStyle: 'bun', hair: 0x2b1d14, top: 0x111111, jacket: 0xad1457, bottom: 0x111111, legs: 'skirt', hat: null, bag: null } });
      B.npc('guard', -5.2, 1.6, Math.PI / 2, { name: 'Le vigile', outfit: { top: 0x111111, jacket: 0x111111, bottom: 0x111111, hat: null, hairStyle: 'buzz', build: 1.12 } });
      B.npc('customer', 3.5, 3.0, -0.5, { outfit: { female: true, jacket: 0xf5f5f5, bag: 0xc9a227 } });
      B.npc('customer', -3.2, 5.8, 0.4);
      for (const [x, z] of [[-3.5, 2.5], [3.5, 5.6], [-4.5, 6.2], [4.2, 2.2], [0, 6.4]]) B.spot(x, z);
      B.act({ x: -1.0, z: 6.5, r: 0.8, label: 'Acheter (ballotins, coffrets)', act: (s) => menu(s, 'Maison Sucrerouge', 'Pralines de luxe. Le prix, c’est pour l’emballage.', SR_MENU, 'Bérénice') });

      // -- The "Privé" partition.
      B.wallX(9, -W / 2, W / 2, black, [[5, 6]]);
      sign(B, 5.5, 2.62, 9.37, 0.9, 0.26, Math.PI, 'PRIVÉ', '#111', '#c9a227');
      for (const x of [5.03, 5.97]) B.box(x - 0.03, 9.36, x + 0.03, 9.64, 0, 2.5, gold, null, false);
      B.box(5, 9.36, 6, 9.64, 2.47, 2.53, gold, null, false);
      B.plane(0, 2.8, 9.37, 3.4, 0.85, Math.PI, glowMat(neonTexture('Sucrerouge', '#ff4fa3'), 1.3));

      // -- Office: security desk, stock, Madame's desk, the recipe, the safe.
      B.box(-7.95, 10.2, -7.05, 12.6, 0.72, 0.76, black, null);
      B.box(-7.9, 10.3, -7.1, 10.4, 0, 0.72, black, null, false);
      B.box(-7.9, 12.4, -7.1, 12.5, 0, 0.72, black, null, false);
      B.solid(-8, 10, -7, 13);
      B.box(-7.98, 10.3, -7.92, 12.5, 0.9, 2.1, B.mat(0x0a0a0a), null, false);
      B.cctv = screenPlane(B, -7.9, 1.5, 11.4, 2.0, 1.1, Math.PI / 2, 512, 288, 0.95);
      B.cctvT = 0;
      chair(B, -6.5, 11.4, 0x111111, 0);
      B.act({ x: -6.3, z: 12.1, r: 0.8, label: (s) => (s.current.B.camerasDown ? 'Les caméras sont coupées' : 'Couper les caméras de surveillance'), act: (s) => srCameras(s, B) });
      // Stock of pralines (some with Tatie's labels on them).
      const crates = [];
      for (let k = 0; k < 18; k++) crates.push({ x: -7.5 + (k % 3) * 0.75, y: 0.22 + Math.floor(k / 9) * 0.45, z: 13.8 + (Math.floor(k / 3) % 3) * 0.7, sx: 0.66, sy: 0.42, sz: 0.6, c: [0xad1457, 0xf8bbd0, 0xd7a86e][k % 3] });
      inst(B, pastryGeos().box, crates, { rough: 0.8 });
      B.solid(-8, 13, -5, 16);
      B.act({ x: -4.4, z: 14.5, r: 0.85, label: 'Fouiller les cartons de pralines', act: (s) => {
        const g = s.game;
        if (srSpotted(s, B)) return;
        if (s.flags.srCratesAt && g.time - s.flags.srCratesAt < 300) { g.hud.toast('Vous avez déjà vidé les cartons intéressants.'); return; }
        s.doAction('Vous ouvrez les cartons…', 2.5, () => {
          s.flags.srCratesAt = g.time;
          g.addMoney(90);
          g.hud.toast('Des ballotins étiquetés « Tatie Rose » ! Volés, évidemment. Vous en revendez au coin de la rue : +90 €.');
        }, { anim: 'crouch', heading: -Math.PI / 2 });
      } });
      // Madame's desk.
      const wood = B.mat(0x2a1a14, { roughness: 0.35 });
      B.box(-1.8, 12.6, 1.8, 13.5, 0.74, 0.8, wood, null);
      for (const x of [-1.7, 1.7]) B.box(x - 0.06, 12.65, x + 0.06, 13.45, 0, 0.74, gold, null, false);
      B.solid(-2, 12, 2, 14);
      laptop(B, 0, 13.0, Math.PI, 0.8);
      B.box(-1.4, 12.9, -1.1, 13.2, 0.8, 0.86, gold, null, false);
      const throne = propGroup(B, 0, 0, 14.25, 0, 0, (add) => {
        add(new THREE.BoxGeometry(0.8, 0.5, 0.7), velvet, 0, 0.25, 0);
        add(new THREE.BoxGeometry(0.8, 1.1, 0.14), velvet, 0, 0.8, 0.3);
        for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.1, 0.25, 0.7), gold, sx * 0.42, 0.6, 0);
      });
      B.group.add(throne);
      B.act({ x: 0, z: 11.8, r: 0.9, label: 'Lire les mails de Mme Sucrerouge', act: (s) => {
        const g = s.game;
        if (srSpotted(s, B)) return;
        s.doAction('Vous fouillez la messagerie…', 2, () => {
          B.mail = ((B.mail ?? -1) + 1) % SR_MAILS.length;
          g.hud.toast(SR_MAILS[B.mail]);
          if (B.mail === 3 && g.phone && !s.flags.srMailText) { s.flags.srMailText = true; g.phone.text('Tatie Rose', 'Le commissaire est payé par les Sucrerouge ?! Je m’en doutais. Garde ça pour toi, mon chéri.'); }
        }, { anim: 'work', heading: Math.PI });
      } });
      // The recipe page under glass.
      B.plane(-3, 1.8, 15.94, 0.62, 0.82, Math.PI, gold);
      B.plane(-3, 1.8, 15.93, 0.52, 0.72, Math.PI, new THREE.MeshStandardMaterial({ map: canvasTex(128, 176, (c, w, h) => {
        c.fillStyle = '#f3e7c9'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#5d4037'; c.font = 'italic 11px Georgia, serif';
        ['Pralines roses', '(Tatie Rose, 1962)', '', 'amandes de Valence', 'sucre cuit au cuivre', 'une pointe de carmin', 'enrober deux fois', '…'].forEach((l, i) => c.fillText(l, 10, 22 + i * 18));
        c.strokeStyle = 'rgba(0,0,0,0.25)'; c.beginPath(); c.moveTo(w - 4, 0); for (let y = 0; y < h; y += 8) c.lineTo(w - 4 - (y % 16 ? 4 : 0), y); c.stroke();
      }), roughness: 0.8 }));
      B.act({ x: -3, z: 15.0, r: 0.75, label: 'Photographier la page volée de la recette', act: (s) => {
        const g = s.game;
        if (srSpotted(s, B)) return;
        s.doAction('Clic !', 1.4, () => {
          if (!s.flags.srRecipe) {
            s.flags.srRecipe = true;
            g.addMoney(250);
            g.hud.toast('La page de Tatie, encadrée comme un trophée ! Vous l’envoyez à Tatie : elle vous vire 250 € « pour le courage ».');
            if (g.phone) g.phone.text('Tatie Rose', 'Mon écriture ! Ma page ! Ces voleurs l’ont encadrée ?! Merci mon chéri, je t’ai fait un virement.');
          } else g.hud.toast('Encore une photo de la recette. Tatie a déjà la sienne.');
        }, { anim: 'photo', heading: Math.PI, sound: () => g.audio.click() });
      } });
      // The safe.
      B.box(5.3, 15.05, 7.7, 15.95, 0, 2.1, B.mat(0x4a5058, { metalness: 0.45, roughness: 0.4 }), null);
      B.solid(5, 15, 8, 16);
      inst(B, pastryGeos().box, Array.from({ length: 12 }, (_, k) => ({ x: 5.8 + (k % 4) * 0.42, y: 0.45 + Math.floor(k / 4) * 0.5, z: 15.4, sx: 0.36, sy: 0.14, sz: 0.4, c: k % 3 ? 0xf8bbd0 : 0xc9a227 })), { rough: 0.4, metal: 0.3 });
      B.safeDoor = new THREE.Group();
      B.safeDoor.position.set(5.4, 0, 15.0);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.95, 0.14), B.mat(0x6b737c, { metalness: 0.45, roughness: 0.35 }));
      leaf.position.set(1.1, 1.05, -0.07); leaf.castShadow = true; B.safeDoor.add(leaf);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 8, 24), gold);
      wheel.position.set(1.1, 1.05, -0.16); B.safeDoor.add(wheel);
      for (let k = 0; k < 3; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.03, 0.03), gold); sp.rotation.z = (k / 3) * Math.PI; sp.position.copy(wheel.position); B.safeDoor.add(sp); }
      const dialM = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 20), B.mat(0x111111, { metalness: 0.6 }));
      dialM.rotation.x = Math.PI / 2; dialM.position.set(1.7, 1.25, -0.16); B.safeDoor.add(dialM);
      B.group.add(B.safeDoor);
      B.safeOpen = false;
      B.act({ x: 6.5, z: 14.2, r: 0.85, label: (s) => (s.current.B.safeOpen ? 'Le coffre-fort (vide)' : 'Percer le coffre-fort'), act: (s) => crackSafe(s, B) });
      // A pink velvet sofa, a painting, the neon logo.
      B.box(7.2, 10.5, 7.98, 13.0, 0, 0.45, velvet, null);
      B.box(7.7, 10.5, 7.98, 13.0, 0.45, 1.0, velvet, null, false);
      B.solid(7, 10, 8, 13);
      painting(B, 7.96, 2.4, 11.7, 1.4, 1.0, -Math.PI / 2, 7);
      B.plane(2.6, 2.6, 15.93, 2.4, 0.6, Math.PI, glowMat(neonTexture('Madame', '#ff4fa3'), 1.2));
      hplane(B, 0, 0.006, 13.2, 5, 3.4, new THREE.MeshStandardMaterial({ map: canvasTex(128, 96, (c, w, h) => { c.fillStyle = '#5c0a2e'; c.fillRect(0, 0, w, h); c.strokeStyle = '#c9a227'; c.lineWidth = 4; c.strokeRect(6, 6, w - 12, h - 12); }), roughness: 1 }));

      B.light(0, 3.6, 0xffe2ee, 34);
      B.light(0, 7.2, 0xfff0e0, 22);
      B.light(0, 13, 0xffd6e6, 36);
      void sys;
    },
  };
}

// ============================================================================
// ---- Hôpital -------------------------------------------------------------------
// ============================================================================
const DOCTOR_OUTFIT = { ...PLAYER_OUTFIT, hood: false, top: 0x81d4fa, jacket: 0xf5f5f5, bottom: 0x81d4fa, shoes: 0xffffff };
const SCRUBS = { top: 0x81d4fa, jacket: null, bottom: 0x81d4fa, legs: 'pants', hat: null, bag: null, shoes: 0xffffff };
const COAT = { top: 0x81d4fa, jacket: 0xf5f5f5, bottom: 0x37474f, legs: 'pants', hat: null, bag: null };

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
      'Diagnostic : trop de courses-poursuites. Ordonnance : des tartes de Tatie (santé pleine).',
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
        'Le patient : « Les pralines Sucrerouge… trois d’un coup… plus jamais. »',
        'Le patient ronfle. Sur sa table de nuit, une boîte de pralines Tatie Rose.',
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
    if (color === '#e0559a') { c.beginPath(); c.arc(x + 75, 82, 29, Math.PI, 0); c.fill(); } // the hood
    c.fillStyle = '#222'; c.font = '12px Helvetica, Arial, sans-serif'; c.fillText(who, x + 75, 176);
    c.fillStyle = '#f9a825'; c.font = '20px sans-serif'; c.fillText('★'.repeat(stars) || '—', x + 75, 204);
  };
  poster(16, 'AVIS DE RECHERCHE', 'Le coursier au scooter', '#455a64', 2);
  poster(182, 'AVIS DE RECHERCHE', 'Le chauffeur du fourgon', '#263238', 3);
  const st = Math.max(g.police.wanted, Math.min(5, Math.floor((g.stats.robberies || 0) / 2) + ((g.stats.copKills || 0) ? 2 : 0)));
  poster(348, st ? 'RECHERCHÉ' : 'PORTRAIT-ROBOT', 'Jeune homme en sweat rose', '#e0559a', st);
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
          { label: 'Porter plainte contre les Sucrerouge', price: 0, action: () => {
            g.hud.closeShop();
            g.hud.toast('« Vol de pralines à l’échelle de la ville ? » L’agent soupire. « Plainte n° 4 812. Elle rejoindra les autres. »');
            if (!s.flags.plainteAt || g.time - s.flags.plainteAt > 300) { s.flags.plainteAt = g.time; setTimeout(() => { if (s.current) revealPralines(s, 1, 'La carte des signalements'); }, 1800); }
            return true;
          } },
          { label: 'Récupérer vos armes saisies', price: 300, action: () => { g.hud.closeShop(); evidence(s, B, false); return true; } },
          { label: 'Demander le chemin de la Maison Sucrerouge', price: 0, action: () => { g.hud.closeShop(); const p = g.world.pois.sucrerouge; if (p) { g.hud.waypoint = { x: p.x, z: p.z }; } g.hud.toast('L’agent pointe la carte : « Vers Bellecour. » Point placé sur votre GPS.'); return true; } },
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
        'Un monsieur menotté : « J’ai rien fait, j’étais juste rose de colère ! »',
        'Une dame : « Paraît que les Sucrerouge arrosent le commissaire… »',
      ])) });
      B.board = screenPlane(B, W / 2 - 0.05, 1.9, 3.0, 2.4, 1.15, -Math.PI / 2, 512, 240, 0.15);
      B.act({ x: 6.5, z: 3.0, r: 0.9, label: 'Lire les avis de recherche', act: (s) => {
        const g = s.game;
        wantedBoard(B, g);
        g.hud.toast(g.police.wanted ? 'Votre portrait-robot est au milieu du tableau. Ressemblant, en plus.' : 'Un portrait-robot d’un « jeune homme en sweat rose ». Ça pourrait être n’importe qui.');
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
      // Cells: two, behind bars (z 11), a bench in each, one prisoner.
      const bars = [];
      for (let x = -7.9; x < -2; x += 0.16) bars.push({ x, y: H / 2, z: 11.05, sx: 1, sy: H, sz: 1, c: 0x546e7a });
      inst(B, new THREE.CylinderGeometry(0.018, 0.018, 1, 6), bars, { metal: 0.7, rough: 0.35 });
      B.box(-8, 10.98, -2, 11.12, 1.05, 1.1, steel, null, false);
      B.box(-2.1, 11, -1.9, D, 0, H, wallM, null, false);
      B.box(-5.1, 11, -4.9, D, 0, H, wallM, null, false);
      B.solid(-8, 11, -2, D);
      for (const x0 of [-7.9, -4.9]) { B.box(x0, 14.8, x0 + 2.8, 15.4, 0.42, 0.48, grey, null); B.box(x0 + 1.9, 12, x0 + 2.6, 12.6, 0, 0.4, B.mat(0xeeeeee), null, false); }
      B.npc('customer', -6.5, 15.0, Math.PI, { sit: true, name: 'Gnafron', outfit: { beard: true, hairStyle: 'curly', jacket: 0x5d4037, top: 0x8d6e63, hat: 0x3e2723 } });
      B.act({ x: -6.5, z: 10.3, r: 0.9, label: 'Parler au prisonnier', act: (s) => {
        const g = s.game;
        g.hud.toast(rand.pick([
          'Gnafron : « Ivresse sur la voie publique ? Moi ? J’étais juste… joyeux. »',
          'Gnafron : « Les Sucrerouge ? Leur entrepôt du quai est plein de caisses roses. Je dis ça, je dis rien. »',
          'Gnafron : « Glisse-moi un beignet et je te dis où j’ai vu une praline rose. »',
        ]));
        if (!s.flags.gnafronAt || g.time - s.flags.gnafronAt > 360) { s.flags.gnafronAt = g.time; setTimeout(() => { if (s.current) revealPralines(s, 1, 'Gnafron'); }, 2200); }
      } });
      // Inspectors' desk, files, mugshot wall.
      B.box(-0.9, 12.6, 0.9, 13.4, 0.72, 0.76, B.mat(0x795548), null);
      B.solid(-1, 12, 1, 14);
      laptop(B, 0, 13.0, Math.PI, 0.76);
      inst(B, pastryGeos().box, Array.from({ length: 6 }, (_, k) => ({ x: -0.7 + (k % 2) * 0.25, y: 0.8 + Math.floor(k / 2) * 0.035, z: 12.85, sx: 0.22, sy: 0.03, sz: 0.3, c: [0xf9a825, 0x90caf9, 0xef9a9a][k % 3] })));
      B.act({ x: 0, z: 11.9, r: 0.8, label: 'Fouiller les dossiers des inspecteurs', act: (s) => {
        const g = s.game;
        if (s.watched()) { g.hud.toast('« Vous cherchez quelque chose ? » Vous faites semblant de lire l’heure.'); return; }
        s.doAction('Vous feuilletez les dossiers…', 2.5, () => g.hud.toast(rand.pick([
          'Dossier « SUCREROUGE » : 4 811 plaintes, toutes classées sans suite. Un chèque rose est agrafé dessus.',
          'Dossier « SWEAT ROSE » : « suspect insaisissable, aime les traboules ». Flatteur.',
          'Rapport : « fourgon blindé Sucrerouge, escorte refusée par Madame elle-même ». Intéressant…',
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

export const LIEUX_VILLE = [sucrerouge(), hopital(), commissariat()];
